'use strict';
// Bump on every deploy: build.ps1 copies it into index.html's ?v= script links (cache busting), and host and
// friends must match (checked on join), so a stale cached copy gives a clear message instead of a join loop.
const GAME_VERSION = 10;
// Minecremental — pure data and formulas. No DOM. Loaded first.
const SAVE_KEY = 'minecremental_save_v1';
function saveKeyFor(n) { return n > 1 ? SAVE_KEY + '_s' + n : SAVE_KEY; }
const PEER_PREFIX = 'minecremental-';
const WORLD_H = 64, CH = 16;            // world height, chunk size (x/z)
const BUILD_MAX = 56;                    // players can't place blocks above this y (barriers reach 63)
const SEED_DEFAULT = 1337;

// ---------- deterministic rng / hash / noise ----------
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }
function hash3(x, y, z, s) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + s * 1274126177) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296;
}
function hash2(x, z, s) { return hash3(x, 0, z, s); }
const smooth = t => t * t * (3 - 2 * t);
function vnoise2(x, z, s) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = smooth(x - xi), zf = smooth(z - zi);
  const a = hash2(xi, zi, s), b = hash2(xi + 1, zi, s), c = hash2(xi, zi + 1, s), d = hash2(xi + 1, zi + 1, s);
  return (a + (b - a) * xf) + ((c + (d - c) * xf) - (a + (b - a) * xf)) * zf;
}
function fbm2(x, z, s, oct = 4) { let v = 0, a = 0.5, f = 1, n = 0; for (let i = 0; i < oct; i++) { v += a * vnoise2(x * f, z * f, s + i * 17); n += a; a *= 0.5; f *= 2; } return v / n; }
function vnoise3(x, y, z, s) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z), xf = smooth(x - xi), yf = smooth(y - yi), zf = smooth(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz, s);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), xf), L(c(0, 1, 0), c(1, 1, 0), xf), yf), L(L(c(0, 0, 1), c(1, 0, 1), xf), L(c(0, 1, 1), c(1, 1, 1), xf), yf), zf);
}

// ---------- tool lines ----------
// a = axe, p = pickaxe, s = shovel, c = chisel (the 4th line: crystals, fungi, ice, fossils — the "jeweler")
const LINES = ['a', 'p', 's', 'c'];
const LINE_NAME = { a: 'Axe', p: 'Pickaxe', s: 'Shovel', c: 'Chisel' };
const LINE_ICON = { a: '🪓', p: '⛏️', s: '🥄', c: '🔨' };
const TIER_NAME = ['Hand', 'Wood', 'Stone', 'Copper', 'Iron', 'Gold', 'Diamond', 'Prism', 'Voidsteel'];
const TIER_COLOR = ['#c8a27a', '#9b7442', '#8a8a8a', '#d2783c', '#d8d8d8', '#f5d33a', '#4fe0e0', '#e070ff', '#5a2a9a'];
const MAX_TIER = 8;

// ---------- blocks ----------
// tool: h = anything, a/p/s/c = that line, x = unbreakable. tier = min tool tier (0 = hand works, slowly).
// hard = seconds to mine with a tool of exactly the block's tier. value = base gold when sold.
// tex: one name or [top, side, bottom]. f: flags — P plant (cross, no collision), T transparent (leaves), R rail, L lift, N not placeable, G glow
const B = {};
const BLOCKS = [];
function blk(id, key, name, tool, tier, hard, value, tex, f = '') {
  const t = Array.isArray(tex) ? tex : [tex, tex, tex];
  BLOCKS[id] = { id, key, name, tool, tier, hard, value, tex: t, plant: f.includes('P'), trans: f.includes('T') || f.includes('P'), rail: f.includes('R'), lift: f.includes('L'), noPlace: f.includes('N'), glow: f.includes('G'), solid: !f.includes('P') && !f.includes('R') && !f.includes('L') };
  B[key] = id;
}
blk(0, 'air', 'Air', 'x', 0, 0, 0, 'none', 'PN');
blk(1, 'bedrock', 'Bedrock', 'x', 99, 0, 0, 'bedrock', 'N');
// Ring 0 — Meadow
blk(2, 'grass', 'Grass', 's', 0, 0.5, 1, ['grass_top', 'grass_side', 'dirt']);
blk(3, 'dirt', 'Dirt', 's', 0, 0.5, 1, 'dirt');
blk(4, 'oak', 'Oak Log', 'a', 0, 0.9, 2, ['oak_top', 'oak_side', 'oak_top']);
blk(5, 'oakleaf', 'Oak Leaves', 'a', 0, 0.2, 0.5, 'oak_leaves', 'T');
blk(6, 'stone', 'Stone', 'p', 1, 0.8, 3, 'stone');
blk(7, 'coal', 'Coal Ore', 'p', 1, 1.0, 9, 'coal_ore');
blk(8, 'flower', 'Wildflower', 'c', 0, 0.1, 2, 'flower', 'P');
blk(9, 'sand', 'Sand', 's', 1, 0.5, 2, 'sand');
// Ring 1 — Pine Forest
blk(10, 'podzol', 'Podzol', 's', 1, 0.6, 4, ['podzol_top', 'podzol_side', 'dirt']);
blk(11, 'pine', 'Pine Log', 'a', 2, 1.0, 10, ['pine_top', 'pine_side', 'pine_top']);
blk(12, 'pineleaf', 'Pine Needles', 'a', 1, 0.25, 3, 'pine_leaves', 'T');
blk(13, 'gravel', 'Gravel', 's', 2, 0.6, 9, 'gravel');
blk(14, 'mossy', 'Mossy Cobble', 'p', 2, 0.9, 11, 'mossy_cobble');
blk(15, 'copper', 'Copper Ore', 'p', 2, 1.2, 30, 'copper_ore');
blk(16, 'shroom', 'Brown Mushroom', 'c', 1, 0.2, 12, 'brown_mushroom', 'P');
// Ring 2 — Dune Coast
blk(17, 'dune', 'Dune Sand', 's', 2, 0.6, 14, 'dune_sand');
blk(18, 'sandstone', 'Sandstone', 'p', 2, 0.9, 16, ['sandstone_top', 'sandstone_side', 'sandstone_top']);
blk(19, 'clay', 'Clay', 's', 3, 0.8, 40, 'clay');
blk(20, 'cactus', 'Cactus', 'a', 2, 0.9, 42, ['cactus_top', 'cactus_side', 'cactus_top']);
blk(21, 'coral', 'Sun Coral', 'c', 3, 0.7, 55, 'coral', 'P');
blk(22, 'iron', 'Iron Ore', 'p', 3, 1.3, 70, 'iron_ore');
blk(23, 'shell', 'Seashell Block', 'c', 2, 0.6, 18, 'shell');
// Ring 3 — Mushroom Grotto
blk(24, 'mycelium', 'Mycelium', 's', 3, 0.7, 50, ['mycelium_top', 'mycelium_side', 'dirt']);
blk(25, 'stem', 'Giant Stem', 'a', 3, 1.0, 55, ['stem_top', 'stem_side', 'stem_top']);
blk(26, 'redcap', 'Red Cap', 'c', 4, 0.8, 230, 'red_cap');
blk(27, 'glowmoss', 'Glowmoss', 'c', 3, 0.6, 240, 'glowmoss', 'G');
blk(28, 'grotstone', 'Grotto Stone', 'p', 3, 1.0, 45, 'grotto_stone');
blk(29, 'gold', 'Gold Ore', 'p', 4, 1.4, 200, 'gold_ore');
// Ring 4 — Frozen Tundra
blk(30, 'snow', 'Snow', 's', 4, 0.6, 140, ['snow', 'snow_side', 'dirt']);
blk(31, 'permafrost', 'Permafrost', 's', 5, 0.9, 420, 'permafrost');
blk(32, 'ice', 'Packed Ice', 'c', 5, 0.8, 450, 'packed_ice');
blk(33, 'frost', 'Frost Pine', 'a', 5, 1.1, 440, ['frost_top', 'frost_side', 'frost_top']);
blk(34, 'frostleaf', 'Frost Needles', 'a', 4, 0.3, 130, 'frost_leaves', 'T');
blk(35, 'fossil', 'Fossil', 'c', 4, 1.0, 520, 'fossil');
blk(36, 'tundrastone', 'Tundra Stone', 'p', 4, 1.1, 150, 'tundra_stone');
blk(37, 'sapphire', 'Sapphire Ore', 'p', 5, 1.5, 600, 'sapphire_ore');
// Ring 5 — Crystal Caverns
blk(38, 'quartzsand', 'Quartz Sand', 's', 5, 0.7, 500, 'quartz_sand');
blk(39, 'amethyst', 'Amethyst', 'c', 6, 0.9, 1500, 'amethyst', 'G');
blk(40, 'quartz', 'Quartz Block', 'c', 5, 0.8, 520, 'quartz');
blk(41, 'geode', 'Geode', 'c', 6, 1.4, 2600, 'geode');
blk(42, 'diamond', 'Diamond Ore', 'p', 6, 1.6, 2000, 'diamond_ore');
blk(43, 'calcite', 'Calcite', 'p', 5, 1.1, 480, 'calcite');
blk(44, 'crystalwood', 'Crystalwood', 'a', 5, 1.2, 1400, ['crystalwood_top', 'crystalwood_side', 'crystalwood_top']);
// Ring 6 — Ancient Forest
blk(45, 'loam', 'Ancient Loam', 's', 6, 0.8, 1500, ['loam_top', 'loam_side', 'loam']);
blk(46, 'ironwood', 'Ironwood', 'a', 7, 1.3, 4800, ['ironwood_top', 'ironwood_side', 'ironwood_top']);
blk(47, 'heartwood', 'Heartwood', 'a', 7, 1.6, 6500, 'heartwood', 'G');
blk(48, 'ancientleaf', 'Ancient Canopy', 'a', 6, 0.3, 900, 'ancient_leaves', 'T');
blk(49, 'mossrock', 'Moss Rock', 'p', 6, 1.2, 1400, 'moss_rock');
blk(50, 'emerald', 'Emerald Ore', 'p', 7, 1.7, 6000, 'emerald_ore');
blk(51, 'spiritbloom', 'Spirit Bloom', 'c', 6, 0.6, 5200, 'spirit_bloom', 'PG');
// Ring 7 — Ash Desert
blk(52, 'ash', 'Ash', 's', 7, 0.8, 4500, 'ash');
blk(53, 'embersand', 'Ember Sand', 's', 8, 1.0, 15000, 'ember_sand', 'G');
blk(54, 'obsidian', 'Obsidian', 'p', 8, 2.0, 16000, 'obsidian');
blk(55, 'ashstone', 'Ash Stone', 'p', 7, 1.3, 4600, 'ash_stone');
blk(56, 'charred', 'Charred Log', 'a', 7, 1.2, 15500, ['charred_top', 'charred_side', 'charred_top']);
blk(57, 'embercrystal', 'Ember Crystal', 'c', 7, 1.1, 17000, 'ember_crystal', 'G');
// Ring 8 — Void Reach
blk(58, 'voidsand', 'Void Sand', 's', 8, 1.1, 40000, 'void_sand');
blk(59, 'voidstone', 'Void Stone', 'p', 8, 1.5, 38000, 'void_stone');
blk(60, 'starmetal', 'Starmetal Ore', 'p', 8, 2.0, 120000, 'starmetal_ore', 'G');
blk(61, 'voidcrystal', 'Void Crystal', 'c', 8, 1.4, 110000, 'void_crystal', 'G');
blk(62, 'voidbark', 'Void Bark', 'a', 8, 1.4, 42000, ['voidbark_top', 'voidbark_side', 'voidbark_top']);
// Barriers between rings (reach the sky; only the right tool line + tier cuts through; TNT can't)
blk(63, 'b0', 'Thornwood Hedge', 'a', 1, 1.2, 3, 'barrier_thorn', 'T');
blk(64, 'b1', 'Compacted Dune', 's', 2, 1.2, 12, 'barrier_dune');
blk(65, 'b2', 'Basalt Pillar', 'p', 3, 1.4, 40, ['barrier_basalt_top', 'barrier_basalt', 'barrier_basalt_top']);
blk(66, 'b3', 'Crystal Thicket', 'c', 4, 1.4, 130, 'barrier_crystal', 'TG');
blk(67, 'b4', 'Frostbark Wall', 'a', 5, 1.5, 420, 'barrier_frost');
blk(68, 'b5', 'Fused Glass Sand', 's', 6, 1.6, 1400, 'barrier_glass', 'T');
blk(69, 'b6', 'Obsidian Bulwark', 'p', 7, 1.8, 4500, 'barrier_obsidian');
blk(70, 'b7', 'Void Lattice', 'c', 8, 2.0, 16000, 'barrier_void', 'TG');
// Specials
blk(71, 'trader', 'Trader', 'x', 99, 0, 0, ['trader_top', 'trader_side', 'trader_top'], 'N');
blk(72, 'rail', 'Rail', 'h', 0, 0.1, 0, 'rail', 'R');
blk(73, 'lift', 'Cart Lift', 'h', 0, 0.2, 0, 'lift', 'L');
blk(74, 'tnt', 'TNT', 'h', 0, 0.1, 0, ['tnt_top', 'tnt_side', 'tnt_top']);
blk(75, 'drill', 'Auto-Drill', 'h', 0, 0.5, 0, ['drill_top', 'drill_side', 'drill_top']);
blk(76, 'waystone', 'Waystone', 'h', 0, 0.5, 0, ['waystone_top', 'waystone_side', 'waystone_top'], 'G');
blk(77, 'treasure', 'Buried Treasure', 's', 1, 1.0, 250, ['treasure_top', 'treasure_side', 'treasure_top']);
blk(78, 'meteor', 'Meteorite', 'p', 2, 1.5, 400, 'meteorite', 'G');
blk(79, 'heart', 'The Heart', 'x', 99, 0, 0, 'heart', 'NG');
blk(80, 'seal_a', 'Seal of Bark', 'a', 8, 6, 0, 'seal_a', 'NG');
blk(81, 'seal_p', 'Seal of Stone', 'p', 8, 6, 0, 'seal_p', 'NG');
blk(82, 'seal_s', 'Seal of Sand', 's', 8, 6, 0, 'seal_s', 'NG');
blk(83, 'seal_c', 'Seal of Glass', 'c', 8, 6, 0, 'seal_c', 'NG');
blk(84, 'planks', 'Planks', 'a', 0, 0.6, 0, 'planks');
blk(85, 'cobble', 'Cobblestone', 'p', 1, 0.8, 0, 'cobble');
blk(86, 'glass', 'Glass', 'c', 0, 0.2, 0, 'glass', 'T');
blk(87, 'lantern', 'Lantern Block', 'h', 0, 0.2, 0, 'lantern', 'G');
blk(88, 'amber', 'Amber Vein', 'c', 1, 0.8, 7, 'amber');
const NBLOCK = BLOCKS.length;
// blocks that are machines/items (go to "items" in the bag rather than being sold)
const ITEM_BLOCKS = new Set([B.rail, B.lift, B.tnt, B.drill, B.waystone]);
// blocks whose mining puts something in the bag (so they can't be mined with a full bag)
function needsBagSpace(bid) { return !(ITEM_BLOCKS.has(bid) || bid === B.treasure || bid === B.meteor || bid === B.heart || (bid >= B.seal_a && bid <= B.seal_c)); }
// Mining-ring scaling for meteors / treasure (their value scales with the ring they're found in)
const SCALED_VALUE = new Set([B.treasure, B.meteor]);

// ---------- rings (biomes) ----------
// Every ring is a full circle around spawn. Between rings stands a barrier that reaches the sky.
const RINGS = [
  { name: 'Meadow', r: 0, surf: B.grass, sub: B.dirt, stone: B.stone, sky: 0x8fc8ff, fog: 0xbfe0ff, grassTint: '#5cb73a' },
  { name: 'Pine Forest', r: 110, surf: B.podzol, sub: B.dirt, stone: B.mossy, sky: 0x7fb4e6, fog: 0xa8cce6 },
  { name: 'Dune Coast', r: 230, surf: B.dune, sub: B.sand, stone: B.sandstone, sky: 0x9fd8ff, fog: 0xf0e6c0 },
  { name: 'Mushroom Grotto', r: 370, surf: B.mycelium, sub: B.dirt, stone: B.grotstone, sky: 0x9a7ab8, fog: 0xa48ac0 },
  { name: 'Frozen Tundra', r: 530, surf: B.snow, sub: B.permafrost, stone: B.tundrastone, sky: 0xcfe4f5, fog: 0xe8f2fa },
  { name: 'Crystal Caverns', r: 710, surf: B.quartzsand, sub: B.quartzsand, stone: B.calcite, sky: 0xb8a0e8, fog: 0xd0c0f0 },
  { name: 'Ancient Forest', r: 910, surf: B.loam, sub: B.loam, stone: B.mossrock, sky: 0x5f9a6a, fog: 0x6f9a7a },
  { name: 'Ash Desert', r: 1130, surf: B.ash, sub: B.ash, stone: B.ashstone, sky: 0x8a5a4a, fog: 0x9a6a5a },
  { name: 'Void Reach', r: 1370, surf: B.voidsand, sub: B.voidsand, stone: B.voidstone, sky: 0x1a0a2a, fog: 0x2a1a3a },
];
const BARRIER_W = 5;                       // barrier thickness (blocks)
const BARRIERS = [B.b0, B.b1, B.b2, B.b3, B.b4, B.b5, B.b6, B.b7];
const STONE_SET = new Set([B.stone, B.mossy, B.sandstone, B.grotstone, B.tundrastone, B.calcite, B.mossrock, B.ashstone, B.voidstone, B.cobble]);
const HEART_POS = { x: 1480, z: 0 };       // the end of the world (ring 8)
// ring boundary wobbles with angle so the walls look organic; returns {ring, barrier (index or -1)}
function ringAt(x, z, seed) {
  const d = Math.sqrt(x * x + z * z);
  const a = Math.atan2(z, x);
  const w = (vnoise2(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + 10, seed + 99) - 0.5) * 24;
  let ring = 0, barrier = -1;
  for (let i = 1; i < RINGS.length; i++) {
    const R = RINGS[i].r + w * (i / 3 + 0.5);
    if (d >= R) ring = i;
    if (Math.abs(d - R) < BARRIER_W / 2) barrier = i - 1;
  }
  return { ring, barrier, d };
}

// ---------- balance ----------
const BAL = {
  toolBase: 30,          // cost of a Wood tool
  toolGrowth: 7,         // each tier costs ×7 (tuned by sim.html: see docs/BALANCE.md)
  specMul: 1.18,         // each tool tier you own in OTHER lines makes this line ×1.18 pricier (specialise or pay)
  sharpBase: 0.025,       // sharpen cost = sharpBase × next-tier price × sharpGrowth^(levels bought at this tier)
  sharpGrowth: 1.12, sharpGain: 0.06,  // each level: ×1.06 speed (compounding)
  bagBase: 24, bagStep: 12, bagCost: 15, bagGrowth: 1.55,
  walk: 4.3, sprint: 6.2,
  handMul: 3.5,          // hand is 3.5× slower than a tool
  softMul: 3,            // any tool breaks soft blocks of its tier, 3× slower
  graceTiers: 2, graceMul: 3,   // a tool 1-2 tiers too low still mines its line's blocks at 3×2^gap the time
  tierSpeed: 1.45,       // a tool mines blocks below its tier faster: time × 1.45^(blockTier - toolTier)
  goldenChance: 1 / 350, goldenMul: 15,
  levelBase: 25, levelGrowth: 1.6,   // level L needs lifetime gold ≥ levelBase × levelGrowth^(L-1)
  cartBase: 120, cartGrowth: 2.4,
  cartSpd: 4, cartSpdGrowth: 1.18, cartSpdCost: 100, cartSpdCostG: 1.9,
  cartCap: 48, cartCapStep: 0.5, cartCapCost: 100, cartCapCostG: 1.85,
  railCost: 1, liftCost: 15,
  drillBase: 1500, drillGrowth: 2.8, drillRate: 0.25, drillRateG: 1.2, drillRateCost: 800, drillRateCostG: 2.1,
  tntBase: 12, tntGrowth: 2.6, tntRadius: 2.2,
  waystoneBase: 250, waystoneGrowth: 2.2,
  market: { drop: 0.0025, floor: 0.45, recover: 0.012 },  // each sold unit lowers that block's price by 0.25% of base (to 45%); recovers 1.2%/s
  combo: { window: 4, perPlayer: 0.15 },                // other players mining within 4s → +15% each
  saveEvery: 10,
  reserve: 750000,      // THE WORLD RESERVE: total blocks the world will ever sell. Each block sold counts down; at 0 the world ends. Tuned by sim.html for ~5h with 4 players.
};
// formulas
function toolPrice(line, tier, tools) {
  let other = 0; for (const l of LINES) if (l !== line) other += tools[l] || 0;
  return Math.round(BAL.toolBase * Math.pow(BAL.toolGrowth, tier - 1) * Math.pow(BAL.specMul, other));
}
// sharpening: price is relative to the NEXT tier of that tool and climbs ×sharpGrowth per level bought at this tier (resets when you craft a tier); the speed bonus is permanent and compounds.
function sharpPrice(line, tools, lvlThisTier) { const t = tools[line] || 0; return Math.round(Math.max(15, BAL.sharpBase * toolPrice(line, Math.min(MAX_TIER, t + 1), tools) * (t >= MAX_TIER ? 3 : 1)) * Math.pow(BAL.sharpGrowth, lvlThisTier)); }
function bagCap(n, bonus) { return Math.round((BAL.bagBase + BAL.bagStep * n) * (1 + bonus)); }
function bagPrice(n) { return Math.round(BAL.bagCost * Math.pow(BAL.bagGrowth, n) * (1 + n * 0.3)); }
function levelFor(life) { return life < BAL.levelBase ? 1 : 1 + Math.floor(Math.log(life / BAL.levelBase) / Math.log(BAL.levelGrowth)) + 1; }
function levelGold(L) { return L <= 1 ? 0 : BAL.levelBase * Math.pow(BAL.levelGrowth, L - 2); }
function cartPrice(n) { return Math.round(BAL.cartBase * Math.pow(BAL.cartGrowth, n)); }
function drillPrice(n) { return Math.round(BAL.drillBase * Math.pow(BAL.drillGrowth, n)); }
function tntPrice(maxTier) { return Math.round(BAL.tntBase * Math.pow(BAL.tntGrowth, Math.max(0, maxTier - 1))); }
function waystonePrice(n) { return Math.round(BAL.waystoneBase * Math.pow(BAL.waystoneGrowth, n)); }
function upPrice(base, g, lvl) { return Math.round(base * Math.pow(g, lvl)); }
// mining time in seconds (Infinity = can't). tools = {a,p,s,c}, st = player stats from skills
function mineTime(bid, tools, st, sharp) {
  const b = BLOCKS[bid]; if (!b || b.tool === 'x' || bid === 0) return Infinity;
  if (b.tool === 'h') return b.hard;
  const t = tools[b.tool] || 0;
  let time;
  if (t >= b.tier && t > 0) time = b.hard * Math.pow(BAL.tierSpeed, b.tier - t) / Math.pow(1 + BAL.sharpGain, sharp ? sharp[b.tool] || 0 : 0);
  else if (b.tier === 0) time = b.hard * BAL.handMul;
  // under-tiered (by up to 2) but the right line: possible, painfully slow — so nobody is hard-locked out of digging. Barriers stay strict.
  else if (t > 0 && b.tier - t <= BAL.graceTiers && !BARRIERS.includes(bid)) time = b.hard * BAL.graceMul * Math.pow(2, b.tier - t);
  // a chisel chips through plain stone of its tier (3× slower) — crystals live inside rock
  else if (b.tool === 'p' && STONE_SET.has(bid) && (tools.c || 0) >= b.tier) time = b.hard * BAL.softMul * Math.pow(BAL.tierSpeed, b.tier - tools.c);
  // soft blocks (dirt-likes and leaves) give way to ANY tool of a high enough tier, 3× slower — like any tool breaks dirt
  else if ((b.tool === 's' || (b.tool === 'a' && b.trans)) && !BARRIERS.includes(bid) && Math.max(tools.a || 0, tools.p || 0, tools.s || 0, tools.c || 0) >= b.tier) time = b.hard * BAL.softMul * Math.pow(BAL.tierSpeed, b.tier - Math.max(tools.a || 0, tools.p || 0, tools.s || 0, tools.c || 0));
  else return Infinity;
  const sk = st ? (st['spd_' + b.tool] || 0) + (st.spd || 0) : 0;
  return Math.max(0.06, time / (1 + sk));
}
function fmt(n) {
  if (n === Infinity) return '∞';
  n = Math.floor(n);
  if (n < 1e4) return '' + n;
  const u = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx'];
  let i = 0; while (n >= 1000 && i < u.length - 1) { n /= 1000; i++; }
  return n.toFixed(n < 10 ? 2 : n < 100 ? 1 : 0) + u[i];
}
function fmtTime(s) { s = Math.round(s); if (s < 60) return s + 's'; if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's'; return Math.floor(s / 3600) + 'h ' + Math.floor(s % 3600 / 60) + 'm'; }

// ---------- skill tree ----------
// Nodes on a grid (x, y) for the tree view. req: any ONE of these must have ≥1 level. ex: exclusive keystone partner.
// cost: SP per level. fx: stat → amount per level.
const SKILLS = [];
function sk(id, name, x, y, max, cost, fx, req = [], desc = '', ex = null) { SKILLS.push({ id, name, x, y, max, cost, fx, req, desc, ex }); }
// center
sk('root', 'Miner\'s Instinct', 0, 0, 1, 1, { spd: 0.05 }, [], '+5% mining speed. Every journey starts here.');
// --- Axe branch (north-west)
sk('a1', 'Sharp Edge', -2, -2, 5, 1, { spd_a: 0.1 }, ['root'], '+10% axe speed per level.');
sk('a2', 'Timber!', -3, -3, 3, 2, { timber: 1 }, ['a1'], 'Chopping a log also fells up to 3/6/9 logs above it.');
sk('a3', 'Leaf Blower', -4, -2, 2, 1, { leafBonus: 1 }, ['a1'], 'Leaves break instantly and sell for ×2/×3.');
sk('a4', 'Resin Tap', -2, -4, 3, 2, { resin: 0.06 }, ['a2'], '6% per level: logs drop a bonus log.');
sk('a5', 'Lumberjack', -4, -5, 1, 4, { timber: 6, spd_a: 0.25 }, ['a2', 'a4'], 'KEYSTONE: huge fells and +25% axe speed.', 'a6');
sk('a6', 'Forester', -2, -6, 1, 4, { val_a: 0.6 }, ['a2', 'a4'], 'KEYSTONE: everything you chop sells for +60%.', 'a5');
// --- Pickaxe branch (north-east)
sk('p1', 'Swing Speed', 2, -2, 5, 1, { spd_p: 0.1 }, ['root'], '+10% pickaxe speed per level.');
sk('p2', 'Vein Miner', 3, -3, 3, 2, { vein: 2 }, ['p1'], 'Breaking an ore also breaks up to 2/4/6 touching ores of the same kind.');
sk('p3', 'Fortune', 4, -2, 3, 2, { fortune: 0.1 }, ['p1'], '10% per level: ores drop double.');
sk('p4', 'Prospector\'s Eye', 2, -4, 2, 2, { xray: 8 }, ['p2', 'p3'], 'See ores through walls within 8/16 blocks.');
sk('p5', 'Tunneler', 4, -5, 1, 4, { tunnel: 1, spd_p: 0.2 }, ['p2', 'p4'], 'KEYSTONE: pickaxe digs a 1×2 tunnel (the block below/above too) and +20% speed.', 'p6');
sk('p6', 'Gem Hunter', 2, -6, 1, 4, { val_p: 0.6 }, ['p2', 'p4'], 'KEYSTONE: everything you pick sells for +60%.', 'p5');
// --- Shovel branch (south-west)
sk('s1', 'Dig Speed', -2, 2, 5, 1, { spd_s: 0.1 }, ['root'], '+10% shovel speed per level.');
sk('s2', 'Wide Scoop', -3, 3, 2, 3, { scoop: 1 }, ['s1'], 'Shovel digs a plus (+) shape / then a 3×3 of the same block.');
sk('s3', 'Sifter', -4, 2, 3, 2, { sift: 0.03 }, ['s1'], '3% per level: dirt-like blocks contain a nugget worth 10× the block.');
sk('s4', 'Treasure Nose', -2, 4, 2, 2, { treasure: 1 }, ['s2', 's3'], 'Buried treasure is twice/three times as common for you, and shows through walls.');
sk('s5', 'Excavator', -4, 5, 1, 4, { scoop: 1, spd_s: 0.2 }, ['s2', 's4'], 'KEYSTONE: even wider scoop and +20% speed.', 's6');
sk('s6', 'Sand Surfer', -2, 6, 1, 4, { val_s: 0.4, walk: 0.15 }, ['s2', 's4'], 'KEYSTONE: shoveled blocks sell +40%, and you run 15% faster.', 's5');
// --- Chisel branch (south-east)
sk('c1', 'Tap Speed', 2, 2, 5, 1, { spd_c: 0.1 }, ['root'], '+10% chisel speed per level.');
sk('c2', 'Resonance', 3, 3, 2, 2, { cxray: 10 }, ['c1'], 'Crystals hum: see chisel blocks through walls within 10/20.');
sk('c3', 'Perfect Strike', 4, 2, 3, 2, { crit: 0.08 }, ['c1'], '8% per level: a chiseled block is flawless and sells ×4.');
sk('c4', 'Geode Cracker', 2, 4, 2, 2, { geode: 1 }, ['c2', 'c3'], 'Geodes and crystals drop 1/2 bonus shards.');
sk('c5', 'Flawless Cut', 4, 5, 1, 4, { crit: 0.15, critMul: 2 }, ['c3', 'c4'], 'KEYSTONE: +15% flawless chance and flawless sells ×6.', 'c6');
sk('c6', 'Steady Hand', 2, 6, 1, 4, { val_c: 0.6 }, ['c3', 'c4'], 'KEYSTONE: everything you chisel sells for +60%.', 'c5');
// --- Merchant (west)
sk('m1', 'Haggler', -2, 0, 5, 1, { sell: 0.05 }, ['root'], '+5% sell price.');
sk('m2', 'Pocket Space', -4, 0, 5, 1, { bag: 0.15 }, ['m1'], '+15% bag capacity.');
sk('m3', 'Coupon Clipper', -3, 1, 3, 2, { disc: 0.05 }, ['m1'], '-5% gold costs.');
sk('m4', 'Market Sense', -5, 1, 1, 2, { market: 0.5 }, ['m2', 'm3'], 'Your sales push market prices down only half as much.');
sk('m5', 'Pocket Merchant', -6, 0, 1, 3, { remote: 0.6 }, ['m2'], 'Sell from anywhere (press V) for 60% of the price.');
sk('m6', 'Hoarder', -7, -1, 1, 5, { bag: 1, sell: -0.1 }, ['m4', 'm5'], 'KEYSTONE: double bag, -10% prices.', 'm7');
sk('m7', 'Tycoon', -7, 1, 1, 5, { sell: 0.3 }, ['m4', 'm5'], 'KEYSTONE: +30% sell price.', 'm6');
sk('m8', 'Golden Touch', -6, -2, 3, 3, { golden: 1 }, ['m4', 'm6', 'm7'], 'Golden blocks are 2×/3×/4× as common for you.');
// --- Logistics (east)
sk('l1', 'Rail Baron', 2, 0, 3, 1, { cartSpd: 0.15 }, ['root'], '+15% cart speed.');
sk('l2', 'Deep Wagons', 4, 0, 3, 1, { cartCap: 0.25 }, ['l1'], '+25% cart capacity.');
sk('l3', 'Auto-Dispatch', 3, 1, 1, 2, { autoCart: 1 }, ['l1'], 'Carts leave by themselves when full, and come back for more.');
sk('l4', 'Drill Tuning', 5, 1, 3, 2, { drill: 0.25 }, ['l2', 'l3'], '+25% Auto-Drill speed.');
sk('l5', 'Express Line', 6, 0, 1, 4, { cartSpd: 1.0 }, ['l2', 'l4'], 'KEYSTONE: carts twice as fast.', 'l6');
sk('l6', 'Freight Line', 6, 2, 1, 4, { cartCap: 1.5, cartVal: 0.2 }, ['l2', 'l4'], 'KEYSTONE: carts carry 2.5× and their cargo sells +20%.', 'l5');
sk('l7', 'Overclock', 7, 1, 3, 3, { drill: 0.5 }, ['l5', 'l6'], '+50% Auto-Drill speed.');
// --- Explosives (north)
sk('e1', 'Blasting Cap', 0, -2, 3, 1, { tntR: 0.6 }, ['root'], '+0.6 TNT radius.');
sk('e2', 'Cheap Powder', -1, -3, 3, 1, { tntDisc: 0.15 }, ['e1'], '-15% TNT price.');
sk('e3', 'Salvage', 1, -3, 3, 2, { salvage: 0.2 }, ['e1'], 'TNT collects 40% (+20%/lvl) of what it breaks into your bag.');
sk('e4', 'Chain Reaction', 0, -4, 1, 3, { chain: 1 }, ['e2', 'e3'], 'TNT ignites nearby TNT.');
sk('e5', 'Demolitionist', -1, -6, 1, 5, { tntTier: 2, tntR: 1 }, ['e4'], 'KEYSTONE: TNT breaks blocks 2 tiers above your best tool, +1 radius.', 'e6');
sk('e6', 'Surveyor', 1, -6, 1, 5, { salvage: 0.6 }, ['e4'], 'KEYSTONE: TNT salvage +60%.', 'e5');
// --- Explorer (south)
sk('x1', 'Sprint', 0, 2, 5, 1, { walk: 0.08 }, ['root'], '+8% move speed.');
sk('x2', 'Spring Legs', -1, 3, 2, 1, { jump: 0.2 }, ['x1'], 'Jump higher.');
sk('x3', 'Cartographer', 1, 3, 2, 1, { map: 1 }, ['x1'], 'Bigger minimap (M) and marks other players.');
sk('x4', 'Pack Mule', 0, 4, 2, 2, { bag: 0.15 }, ['x2', 'x3'], '+15% bag capacity per level.');
sk('x5', 'Waywalker', 0, 5, 1, 3, { wayDisc: 0.5 }, ['x4'], 'Waystones cost half.');
// --- Co-op (diagonals inside)
sk('t1', 'Rally Cry', -1, -1, 3, 1, { combo: 0.1 }, ['root'], 'Team combo: +10% extra per teammate mining near-simultaneously.');
sk('t2', 'Tithe', 1, -1, 3, 1, { tithe: 0.02 }, ['root'], 'Teammates get 2% of your sales as a gift (it doesn\'t cost you).');
sk('t3', 'Specialist\'s Pride', 1, 1, 1, 3, { pride: 1 }, ['root'], '+25% value for blocks of your highest tool line.');
sk('t4', 'Jack of All Trades', -1, 1, 1, 3, { jack: 1 }, ['root'], 'The specialisation penalty for owning several tool lines is halved.');
const SKILL_BY_ID = Object.fromEntries(SKILLS.map(s => [s.id, s]));
function skillStats(skills) {
  const st = {};
  for (const id in skills) { const s = SKILL_BY_ID[id]; if (!s) continue; for (const k in s.fx) st[k] = (st[k] || 0) + s.fx[k] * skills[id]; }
  return st;
}
function skillCanLearn(skills, id, sp) {
  const s = SKILL_BY_ID[id]; if (!s) return 'unknown';
  const lv = skills[id] || 0; if (lv >= s.max) return 'maxed';
  if (sp < s.cost) return 'need ' + s.cost + ' SP';
  if (s.req.length && !s.req.some(r => (skills[r] || 0) > 0)) return 'locked';
  if (s.ex && (skills[s.ex] || 0) > 0) return 'exclusive';
  return '';
}
function spTotal(C) { return (levelFor(C.life) - 1) + (C.rings || 1) * 2 + Math.floor((C.codexN || 0) / 5); }
function spSpent(skills) { let n = 0; for (const id in skills) n += (SKILL_BY_ID[id] ? SKILL_BY_ID[id].cost : 0) * skills[id]; return n; }

// ---------- random events ----------
const EVENTS = [
  { id: 'rush', name: 'Gold Rush', desc: 'All sales ×2!', dur: 60 },
  { id: 'meteor', name: 'Meteor Shower', desc: 'Meteorites are falling near players. Pickaxes ready!', dur: 30 },
  { id: 'frenzy', name: 'Mining Frenzy', desc: 'Everyone mines 50% faster!', dur: 45 },
  { id: 'fair', name: 'Trader\'s Fair', desc: 'All gold prices -30%!', dur: 60 },
];
