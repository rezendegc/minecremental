'use strict';
// Deterministic, infinite voxel world. Chunks (16×64×16) are generated on demand from the seed; only player edits
// are stored, saved and sent over the network. Every peer generates identical terrain.
const World = {
  seed: SEED_DEFAULT,
  chunks: new Map(),       // "cx,cz" -> Uint8Array(16*16*64)
  edits: new Map(),        // packed key -> block id
  onChange: null,          // (cx, cz) => void, set by the renderer
  sealsLeft: 4,

  reset(seed) { this.seed = seed; this.chunks.clear(); this.edits.clear(); this.colCache.clear(); },
  key(x, y, z) { return ((x + 32768) * 65536 + (z + 32768)) * 64 + y; },
  unkey(k) { const y = k % 64; k = (k - y) / 64; const z = k % 65536 - 32768; const x = (k - (z + 32768)) / 65536 - 32768; return [x, y, z]; },
  idx(lx, y, lz) { return (y * CH + lz) * CH + lx; },

  get(x, y, z) {
    if (y < 0) return B.bedrock; if (y >= WORLD_H) return 0;
    const cx = Math.floor(x / CH), cz = Math.floor(z / CH);
    const c = this.chunk(cx, cz);
    return c[this.idx(x - cx * CH, y, z - cz * CH)];
  },
  // the generated (unedited) block — used to know what a drill sits on etc.
  set(x, y, z, id) {
    if (y < 0 || y >= WORLD_H) return;
    this.edits.set(this.key(x, y, z), id);
    const cx = Math.floor(x / CH), cz = Math.floor(z / CH), k = cx + ',' + cz;
    const c = this.chunks.get(k);
    if (c) c[this.idx(x - cx * CH, y, z - cz * CH)] = id;
    if (this.onChange) {
      this.onChange(cx, cz);
      const lx = x - cx * CH, lz = z - cz * CH;
      if (lx === 0) this.onChange(cx - 1, cz); if (lx === CH - 1) this.onChange(cx + 1, cz);
      if (lz === 0) this.onChange(cx, cz - 1); if (lz === CH - 1) this.onChange(cx, cz + 1);
    }
  },
  loaded(cx, cz) { return this.chunks.has(cx + ',' + cz); },
  chunk(cx, cz) {
    const k = cx + ',' + cz; let c = this.chunks.get(k);
    if (!c) {
      if (this.chunks.size > 2500) this.trim(cx, cz);
      c = this.gen(cx, cz); this.chunks.set(k, c);
    }
    return c;
  },
  trim(cx, cz) { // drop far chunk data (edits are kept separately, so it regenerates identically)
    for (const k of this.chunks.keys()) { const [a, b] = k.split(',').map(Number); if (Math.abs(a - cx) > 12 || Math.abs(b - cz) > 12) this.chunks.delete(k); }
  },
  editList() { const a = []; for (const [k, v] of this.edits) a.push(k, v); return a; },
  loadEdits(a) { for (let i = 0; i < a.length; i += 2) this.edits.set(a[i], a[i + 1]); this.chunks.clear(); },

  // ---------- terrain ----------
  colCache: new Map(),
  col(x, z) {
    const k = x * 100003 + z; let c = this.colCache.get(k);
    if (c) return c;
    if (this.colCache.size > 60000) this.colCache.clear();
    const s = this.seed, R = ringAt(x, z, s), ring = R.ring, info = RINGS[ring];
    let n = fbm2(x / 70, z / 70, s, 4), h;
    switch (ring) {
      case 2: h = 22 + n * 10 + Math.sin(x / 9 + Math.sin(z / 23) * 2) * 2.5; break;               // dunes
      case 4: h = 22 + n * 22; break;                                                              // tundra hills
      case 5: h = 20 + n * 16 + Math.max(0, fbm2(x / 30, z / 30, s + 3, 2) - 0.6) * 40; break;    // crystal spires
      case 7: h = 23 + n * 6; break;                                                               // flat ash
      case 8: h = 18 + n * 26 + Math.max(0, fbm2(x / 40, z / 40, s + 8, 2) - 0.55) * 30; break;   // void cliffs
      default: h = 21 + n * 16;
    }
    // flat base around spawn and around the Heart
    const d0 = R.d; if (d0 < 22) { const t = Math.max(0, (d0 - 10) / 12); h = 24 * (1 - t) + h * t; }
    const dh = Math.hypot(x - HEART_POS.x, z - HEART_POS.z); if (dh < 20) { const t = Math.max(0, (dh - 8) / 12); h = 26 * (1 - t) + h * t; }
    h = Math.max(4, Math.min(50, Math.floor(h)));
    let surf = info.surf, sub = info.sub;
    if (ring === 0 && n < 0.32 && d0 > 30) { surf = B.sand; sub = B.sand; }
    if (ring === 1 && fbm2(x / 20, z / 20, s + 4, 2) > 0.66) { surf = B.gravel; sub = B.gravel; }
    if (ring === 2 && fbm2(x / 18, z / 18, s + 5, 2) > 0.64) { sub = B.clay; }
    if (ring === 4 && fbm2(x / 25, z / 25, s + 6, 2) > 0.62) { surf = B.ice; }
    if (ring === 7 && fbm2(x / 22, z / 22, s + 7, 2) > 0.6) { surf = B.embersand; sub = B.embersand; }
    c = { ring, barrier: R.barrier, h, surf, sub, stone: info.stone, d: d0 };
    this.colCache.set(k, c);
    return c;
  },

  gen(cx, cz) {
    const a = new Uint8Array(CH * CH * WORLD_H), s = this.seed, x0 = cx * CH, z0 = cz * CH;
    const put = (x, y, z, id, over) => { // over: may overwrite solid blocks
      const lx = x - x0, lz = z - z0; if (lx < 0 || lz < 0 || lx >= CH || lz >= CH || y < 1 || y >= WORLD_H) return;
      const i = this.idx(lx, y, lz); if (over || a[i] === 0) a[i] = id;
    };
    for (let lz = 0; lz < CH; lz++) for (let lx = 0; lx < CH; lx++) {
      const x = x0 + lx, z = z0 + lz, c = this.col(x, z);
      a[this.idx(lx, 0, lz)] = B.bedrock;
      if (c.barrier >= 0) { const bid = BARRIERS[c.barrier]; for (let y = 1; y < WORLD_H; y++) a[this.idx(lx, y, lz)] = bid; continue; }
      for (let y = 1; y <= c.h; y++) {
        let id;
        if (y === c.h) id = c.surf; else if (y > c.h - 4) id = c.sub; else id = c.stone;
        if (y < c.h - 3) {
          // caves
          if (y > 3 && vnoise3(x / 14, y / 9, z / 14, s + 11) > 0.74) { id = 0; }
          else id = this.ore(x, y, z, c.ring, id);
        } else if (id === c.sub && c.ring <= 2 && hash3(x, y, z, s + 21) < 0.004) id = B.treasure;
        a[this.idx(lx, y, lz)] = id;
      }
    }
    // surface features: trees & plants, scanning a margin so trees crossing the chunk edge appear in both chunks
    const M = 4;
    for (let z = z0 - M; z < z0 + CH + M; z++) for (let x = x0 - M; x < x0 + CH + M; x++) {
      const c = this.col(x, z); if (c.barrier >= 0 || c.d < 14) continue;
      const r = hash2(x, z, s + 5), y = c.h + 1;
      if (c.surf === B.ice || c.surf === B.gravel) continue;
      this.feature(c.ring, r, x, y, z, put, hash2(x, z, s + 6));
    }
    // spawn base and the Heart shrine
    if (Math.abs(cx) <= 1 && Math.abs(cz) <= 1) this.base(put);
    if (Math.abs(x0 + 8 - HEART_POS.x) < 32 && Math.abs(z0 + 8 - HEART_POS.z) < 32) this.shrine(put);
    // apply edits for this chunk
    if (this.edits.size) {
      for (let lz = 0; lz < CH; lz++) for (let lx = 0; lx < CH; lx++) {
        const base = ((x0 + lx + 32768) * 65536 + (z0 + lz + 32768)) * 64;
        for (let y = 0; y < WORLD_H; y++) { const e = this.edits.get(base + y); if (e !== undefined) a[this.idx(lx, y, lz)] = e; }
      }
    }
    return a;
  },
  ore(x, y, z, ring, id) {
    const s = this.seed, T = ORE_TABLE[ring];
    for (let i = 0; i < T.length; i += 2) {
      const p = T[i + 1] * (1 + (WORLD_H - y) / 64);
      if (hash3(x >> 1, y >> 1, z >> 1, s + 31 + i) < p && hash3(x, y, z, s + 41 + i) < 0.65) return T[i];
    }
    return id;
  },
  feature(ring, r, x, y, z, put, r2) {
    const tree = (log, leaf, hgt, rad, top) => {
      for (let i = 0; i < hgt; i++) put(x, y + i, z, log, true);
      if (!leaf) return;
      for (let dy = -2; dy <= 1 + (top || 0); dy++) {
        const rr = dy >= 1 ? rad - 1 : rad;
        for (let dx = -rr; dx <= rr; dx++) for (let dz = -rr; dz <= rr; dz++) {
          if (Math.abs(dx) + Math.abs(dz) > rr * 1.6 || (dx === 0 && dz === 0 && dy < 1)) continue;
          if (hash3(x + dx, y + dy, z + dz, this.seed) < 0.12) continue;
          put(x + dx, y + hgt + dy - 1, z + dz, leaf);
        }
      }
    };
    const spike = (id, hgt) => { for (let i = 0; i < hgt; i++) put(x, y + i, z, id, true); };
    switch (ring) {
      case 0: if (r < 0.022) tree(B.oak, B.oakleaf, 4 + (r2 * 3 | 0), 2); else if (r < 0.06) put(x, y, z, B.flower); break;
      case 1: if (r < 0.04) { // pine: tall, cone of needles
        const h = 6 + (r2 * 5 | 0); for (let i = 0; i < h; i++) put(x, y + i, z, B.pine, true);
        for (let i = 2; i <= h; i++) { const rr = Math.max(0, Math.floor((h - i) / 2.5)); for (let dx = -rr; dx <= rr; dx++) for (let dz = -rr; dz <= rr; dz++) if (Math.abs(dx) + Math.abs(dz) <= rr + 0.5) put(x + dx, y + i, z + dz, B.pineleaf); }
        put(x, y + h, z, B.pineleaf);
      } else if (r < 0.05) put(x, y, z, B.shroom); break;
      case 2: if (r < 0.008) spike(B.cactus, 2 + (r2 * 3 | 0)); else if (r < 0.025) put(x, y, z, B.coral); else if (r < 0.03) put(x, y - 1, z, B.shell, true); break;
      case 3: if (r < 0.006) { // giant mushroom
        const h = 5 + (r2 * 4 | 0); for (let i = 0; i < h; i++) put(x, y + i, z, B.stem, true);
        for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) { const d = dx * dx + dz * dz; if (d <= 10) put(x + dx, y + h, z + dz, B.redcap); if (d > 4 && d <= 10) put(x + dx, y + h - 1, z + dz, B.redcap); }
      } else if (r < 0.03) put(x, y - 1, z, B.glowmoss, true); break;
      case 4: if (r < 0.025) tree(B.frost, B.frostleaf, 5 + (r2 * 4 | 0), 2, 1); else if (r < 0.022) put(x, y - 1, z, B.fossil, true); break;
      case 5: if (r < 0.01) tree(B.crystalwood, B.quartz, 5 + (r2 * 3 | 0), 2); else if (r < 0.02) spike(B.amethyst, 1 + (r2 * 4 | 0)); break;
      case 6: if (r < 0.016) { // ancient giant with a heartwood core
        const h = 9 + (r2 * 6 | 0); tree(B.ironwood, B.ancientleaf, h, 4, 1); put(x, y + (h >> 1), z, B.heartwood, true);
      } else if (r < 0.035) put(x, y, z, B.spiritbloom); break;
      case 7: if (r < 0.006) { spike(B.charred, 3 + (r2 * 4 | 0)); if (r2 > 0.5) put(x + 1, y + 2, z, B.charred, true); } else if (r < 0.016) spike(B.embercrystal, 1 + (r2 * 2 | 0)); break;
      case 8: if (r < 0.004) tree(B.voidbark, B.voidcrystal, 6 + (r2 * 4 | 0), 1); else if (r < 0.016) spike(B.voidcrystal, 1 + (r2 * 4 | 0)); break;
    }
  },
  base(put) {
    const y = 24;
    for (let x = -5; x <= 5; x++) for (let z = -5; z <= 5; z++) { put(x, y, z, B.planks, true); for (let k = 1; k < 6; k++) put(x, y + k, z, 0, true); }
    put(0, y + 1, 0, B.trader, true);
    for (const [x, z] of [[-5, -5], [5, -5], [-5, 5], [5, 5]]) { put(x, y + 1, z, B.cobble, true); put(x, y + 2, z, B.lantern, true); }
  },
  shrine(put) {
    const { x: hx, z: hz } = HEART_POS, y = 26;
    for (let x = -7; x <= 7; x++) for (let z = -7; z <= 7; z++) { if (x * x + z * z > 52) continue; put(hx + x, y, hz + z, B.voidstone, true); for (let k = 1; k < 10; k++) put(hx + x, y + k, hz + z, 0, true); }
    for (let k = 1; k <= 2; k++) put(hx, y + k, hz, B.obsidian, true);
    put(hx, y + 3, hz, B.heart, true);
    put(hx + 1, y + 3, hz, B.seal_a, true); put(hx - 1, y + 3, hz, B.seal_p, true);
    put(hx, y + 3, hz + 1, B.seal_s, true); put(hx, y + 3, hz - 1, B.seal_c, true);
    for (const [x, z] of [[-6, 0], [6, 0], [0, -6], [0, 6]]) for (let k = 1; k <= 4; k++) put(hx + x, y + k, hz + z, k === 4 ? B.lantern : B.obsidian, true);
  },
  surfaceY(x, z) { for (let y = WORLD_H - 1; y > 0; y--) { const b = this.get(x, y, z); if (b && BLOCKS[b].solid) return y + 1; } return 1; },
};
// ores per ring: [blockId, probability, ...] — checked in order. Every ring buries some of its wood too (old trunks),
// so the axe line always has work underground as well.
const ORE_TABLE = [
  [B.coal, 0.03, B.amber, 0.025, B.oak, 0.012],
  [B.copper, 0.022, B.coal, 0.018, B.amber, 0.02, B.pine, 0.015],
  [B.iron, 0.02, B.copper, 0.015, B.shell, 0.01, B.cactus, 0.012],
  [B.gold, 0.018, B.iron, 0.015, B.glowmoss, 0.02, B.stem, 0.015],
  [B.sapphire, 0.018, B.fossil, 0.02, B.gold, 0.012, B.ice, 0.02, B.frost, 0.015],
  [B.diamond, 0.016, B.geode, 0.008, B.amethyst, 0.025, B.quartz, 0.03, B.crystalwood, 0.015],
  [B.emerald, 0.018, B.diamond, 0.01, B.heartwood, 0.008, B.ironwood, 0.015, B.spiritbloom, 0],
  [B.obsidian, 0.03, B.embercrystal, 0.02, B.emerald, 0.01, B.charred, 0.015],
  [B.starmetal, 0.018, B.voidcrystal, 0.022, B.obsidian, 0.02, B.voidbark, 0.015],
];
