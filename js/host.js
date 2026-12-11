'use strict';
// The authoritative game: runs in the host's browser (and headless in the simulator).
// Clients send intents; the host validates, changes the world/save and sends small updates.
const TRADER = { x: 0, y: 25, z: 0 };
const SPAWN = { x: 0.5, y: 26, z: -3.5 };

function newSave(seed) {
  return { v: 1, seed: seed || (Math.random() * 1e9 | 0), code: null, edits: [], chars: {}, carts: [], drills: [], ways: [], market: {}, seals: 4, ended: 0, time: 0, reserve: BAL.reserve, created: Date.now(), updated: Date.now() };
}
function newChar(name) {
  return {
    name, gold: 0, life: 0, tools: { a: 0, p: 0, s: 0, c: 0 }, sharp: { a: 0, p: 0, s: 0, c: 0 }, sharpT: { a: 0, p: 0, s: 0, c: 0 }, bagN: 0, bag: {}, items: {},
    skills: {}, rings: 1, codex: {}, codexN: 0, pos: null, cartN: 0, cartSpdL: 0, cartCapL: 0, drillN: 0, drillL: 0, wayN: 0,
    mined: 0, played: 0, sold: {}, soldN: 0, soldGold: 0,
  };
}
function migrateSave(s) {
  if (!s || typeof s !== 'object') return newSave();
  const d = newSave(s.seed);
  for (const k in d) if (s[k] === undefined) s[k] = d[k];
  for (const n in s.chars) { const c = s.chars[n], dc = newChar(n); for (const k in dc) if (c[k] === undefined) c[k] = dc[k]; }
  return s;
}

const Host = {
  save: null, S: null, headless: false, hooks: null, saveKey: null,

  init(save) {
    this.save = migrateSave(save);
    World.reset(this.save.seed); World.loadEdits(this.save.edits); World.sealsLeft = this.save.seals;
    this.S = {
      time: this.save.time || 0, players: new Map(), nextNum: 1, edits: [], fx: [], saveAcc: 0, posAcc: 0, teamAcc: 0, cartId: 1,
      tnt: [], event: null, eventAt: 240 + Math.random() * 180, lastMine: new Map(), marketDirty: false, cartsDirty: true,
    };
    for (const c of this.save.carts) { c.state = 'idle'; c.t = 0; c.path = null; this.S.cartId = Math.max(this.S.cartId, c.id + 1); }
    for (const d of this.save.drills) d.acc = d.acc || 0;
  },

  // ---------- players ----------
  join(pid, name) {
    name = String(name || 'Miner').slice(0, 16) || 'Miner';
    for (const P of this.S.players.values()) if (P.name === name && P.pid !== pid) name = name + '2';
    let C = this.save.chars[name];
    if (!C) { C = newChar(name); this.save.chars[name] = C; }
    const pos = C.pos || [SPAWN.x + (Math.random() * 2 - 1), SPAWN.y, SPAWN.z];
    const P = { pid, num: this.S.nextNum++, name, C, x: pos[0], y: pos[1], z: pos[2], yaw: 0, pitch: 0, dirty: true, meDirty: true, held: 0 };
    this.S.players.set(pid, P);
    for (const Q of this.S.players.values()) Q.dirty = true; // the newcomer needs everyone's position once
    this.send(pid, { t: 'init', v: GAME_VERSION, seed: this.save.seed, edits: World.editList(), you: P.num, name, pos: [P.x, P.y, P.z], seals: World.sealsLeft, ended: this.save.ended, reserve: this.save.reserve, event: this.S.event, market: this.save.market, ways: this.save.ways });
    this.sendCarts(pid); this.sendDrills(pid);
    this.log(name + ' joined the world.', '#9f9');
    this.teamDirty = true;
    return P;
  },
  onLeave(pid) {
    const P = this.S.players.get(pid); if (!P) return;
    P.C.pos = [P.x, P.y, P.z]; this.S.players.delete(pid);
    this.broadcast({ t: 'gone', n: P.num }); this.log(P.name + ' left.', '#fb9'); this.teamDirty = true;
  },
  onMsg(pid, m) { this.act(pid, m); },
  stats(C) { const st = skillStats(C.skills); return st; },

  act(pid, m) {
    if (!m || typeof m !== 'object') return;
    if (m.t === 'hello') { if (m.v !== GAME_VERSION) return this.send(pid, { t: 'version', v: GAME_VERSION }); return this.join(pid, m.name); }
    const P = this.S.players.get(pid); if (!P) return;
    const C = P.C;
    switch (m.t) {
      case 'p': {
        const a = m.p; if (!Array.isArray(a) || a.length < 5) return;
        P.x = +a[0] || 0; P.y = +a[1] || 0; P.z = +a[2] || 0; P.yaw = +a[3] || 0; P.pitch = +a[4] || 0; P.held = a[5] | 0; P.dirty = true;
        const R = ringAt(Math.floor(P.x), Math.floor(P.z), this.save.seed).ring;
        if (R + 1 > C.rings) { C.rings = R + 1; P.meDirty = true; this.log('🌍 ' + P.name + ' discovered the ' + RINGS[R].name + '! (+2 skill points)', '#8ff'); this.fx({ k: 'ring', n: P.num, r: R }); if (this.hooks && this.hooks.ring) this.hooks.ring(P, R); }
        break;
      }
      case 'mine': return this.mine(P, m.x | 0, m.y | 0, m.z | 0);
      case 'place': return this.place(P, m.x | 0, m.y | 0, m.z | 0, m.b | 0);
      case 'sell': return this.sell(P, !!m.remote);
      case 'buy': return this.buy(P, m);
      case 'learn': return this.learn(P, m.id);
      case 'respec': return this.respec(P);
      case 'ignite': return this.ignite(P, m.x | 0, m.y | 0, m.z | 0);
      case 'cartPlace': return this.cartPlace(P, m.x | 0, m.y | 0, m.z | 0);
      case 'cartGo': return this.cartGo(P, m.id | 0);
      case 'cartTake': return this.cartTake(P, m.id | 0);
      case 'drillTake': return this.drillTake(P, m.id | 0);
      case 'way': return this.way(P, m.i | 0);
      case 'gift': return this.gift(P, m);
      case 'ledger': return this.send(pid, { t: 'ledger', l: Object.values(this.save.chars).map(c => [c.name, c.soldN, Math.round(c.soldGold), c.sold, Math.round(c.life)]), r: this.save.reserve });
      case 'chat': { const s = String(m.s || '').slice(0, 160); if (s) this.fx({ k: 'chat', n: P.num, s }); return; }
    }
  },

  reach(P, x, y, z, r = 7.5) { return Math.hypot(P.x - (x + 0.5), P.y + 1.5 - (y + 0.5), P.z - (z + 0.5)) <= r; },
  bagUsed(C) { let n = 0; for (const k in C.bag) n += C.bag[k]; return n; },
  bagMax(C) { const st = this.stats(C); return bagCap(C.bagN, st.bag || 0); },
  addBag(C, bid, n) {
    const free = this.bagMax(C) - this.bagUsed(C), k = Math.min(n, Math.max(0, free));
    if (k > 0) C.bag[bid] = (C.bag[bid] || 0) + k;
    return k;
  },
  addItem(C, bid, n) { C.items[bid] = (C.items[bid] || 0) + n; if (C.items[bid] <= 0) delete C.items[bid]; },
  gainGold(P, g, why) {
    if (!(g > 0)) return;
    P.C.gold += g; P.C.life += g; P.meDirty = true; this.teamDirty = true;
    const before = P.C.lvl || 1, L = levelFor(P.C.life);
    if (L > before) { P.C.lvl = L; this.fx({ k: 'lvl', n: P.num, l: L }); this.log('⭐ ' + P.name + ' reached level ' + L + '!', '#ff8'); }
    if (why) this.tell(P, why);
  },
  mineTimeFor(C, bid) {
    if (bid >= B.seal_a && bid <= B.seal_c) return (C.tools[BLOCKS[bid].tool] || 0) >= 8 ? 6 : Infinity;
    if (bid === B.heart) return World.sealsLeft <= 0 ? 8 : Infinity;
    let t = mineTime(bid, C.tools, this.stats(C), C.sharp);
    if (this.S.event && this.S.event.id === 'frenzy') t /= 1.5;
    return t;
  },
  maxTier(C) { return Math.max(C.tools.a, C.tools.p, C.tools.s, C.tools.c); },
  // value one block sells for, for this character (before market/event multipliers)
  blockValue(C, bid, st) {
    const b = BLOCKS[bid]; let v = b.value;
    st = st || this.stats(C);
    v *= 1 + (st.sell || 0) + (st['val_' + b.tool] || 0);
    if (st.pride && b.tool !== 'h') { const best = LINES.reduce((a, l) => C.tools[l] > C.tools[a] ? l : a, 'a'); if (b.tool === best) v *= 1.25; }
    if (st.leafBonus && b.trans && b.tool === 'a') v *= 1 + st.leafBonus;
    v *= 1 + 0.02 * (C.codexN || 0);
    return v;
  },
  market(bid) { const m = this.save.market[bid]; return m === undefined ? 1 : m; },

  // ---------- mining ----------
  mine(P, x, y, z) {
    const C = P.C, bid = World.get(x, y, z);
    if (!bid || !this.reach(P, x, y, z, 8)) return this.fix(P, x, y, z);
    if (this.mineTimeFor(C, bid) === Infinity) return this.fix(P, x, y, z);
    if (bid === B.rail && this.save.carts.some(c => c.x === x && c.y === y && c.z === z)) { this.tell(P, 'A cart sits on this rail. Shift+right-click the cart to pick it up first.', '#fb8'); return this.fix(P, x, y, z); }
    if (needsBagSpace(bid) && this.bagUsed(C) >= this.bagMax(C)) { this.tell(P, 'Bag full! Sell at the Trader.', '#f88'); return this.fix(P, x, y, z); }
    const st = this.stats(C), b = BLOCKS[bid];
    if (bid === B.heart) return this.theEnd(P);
    this.breakBlock(P, x, y, z, bid, st, true);
    const now = this.S.time; this.S.lastMine.set(P.pid, now);
    // area / chain effects
    const extra = [];
    if (b.tool === 'a' && st.timber && !b.trans) { let n = st.timber; for (let k = 1; k <= 24 && n > 0; k++) { const id = World.get(x, y + k, z); if (id !== bid) break; extra.push([x, y + k, z]); n--; } }
    if (b.tool === 'p' && st.vein && ORE_SET.has(bid)) {
      const seen = new Set([World.key(x, y, z)]), q = [[x, y, z]]; let n = st.vein;
      while (q.length && n > 0) { const [a, c, d] = q.shift(); for (const [dx, dy, dz] of DIR6) { const X = a + dx, Y = c + dy, Z = d + dz, k = World.key(X, Y, Z); if (seen.has(k)) continue; seen.add(k); if (World.get(X, Y, Z) === bid && n > 0) { extra.push([X, Y, Z]); q.push([X, Y, Z]); n--; } } }
    }
    if (b.tool === 'p' && st.tunnel) { const id = World.get(x, y - 1, z); if (id && this.mineTimeFor(C, id) < Infinity && BLOCKS[id].tool === 'p') extra.push([x, y - 1, z]); }
    if (b.tool === 's' && st.scoop) {
      const r = st.scoop >= 2 ? [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [dx, dz] of r) if (World.get(x + dx, y, z + dz) === bid) extra.push([x + dx, y, z + dz]);
      if (st.scoop >= 3) for (const [dx, dz] of [[0, 0], ...r]) if (World.get(x + dx, y - 1, z + dz) === bid) extra.push([x + dx, y - 1, z + dz]);
    }
    // chain effects stop when the bag is full (no block is ever destroyed for nothing)
    let nx = 0;
    for (const [X, Y, Z] of extra) { const id = World.get(X, Y, Z); if (needsBagSpace(id) && this.bagUsed(C) >= this.bagMax(C)) break; this.breakBlock(P, X, Y, Z, id, st, false); nx++; }
    // team combo: teammates who mined in the last few seconds
    let mates = 0; for (const [pid, t] of this.S.lastMine) if (pid !== P.pid && now - t < BAL.combo.window && this.S.players.has(pid)) mates++;
    if (mates) { const bonus = this.blockValue(C, bid, st) * mates * (BAL.combo.perPlayer + (st.combo || 0)) * (1 + nx); this.gainGold(P, bonus); P.combo = mates; }
    C.mined += 1 + nx; P.meDirty = true;
  },
  breakBlock(P, x, y, z, bid, st, main) {
    const C = P.C, b = BLOCKS[bid];
    World.set(x, y, z, 0); this.edit(x, y, z, 0);
    // plants on top fall off
    const up = World.get(x, y + 1, z); if (up && (BLOCKS[up].plant || BLOCKS[up].rail)) { World.set(x, y + 1, z, 0); this.edit(x, y + 1, z, 0); if (BLOCKS[up].rail) this.addItem(C, up, 1); }
    if (bid >= B.seal_a && bid <= B.seal_c) { World.sealsLeft--; this.save.seals = World.sealsLeft; this.log('💥 ' + P.name + ' broke the ' + b.name + '! ' + (World.sealsLeft ? World.sealsLeft + ' seals remain.' : 'The Heart is exposed...'), '#f8f'); this.fx({ k: 'seal', left: World.sealsLeft }); return; }
    if (ITEM_BLOCKS.has(bid)) { // machines/items go back to your pocket
      this.addItem(C, bid, 1); P.meDirty = true;
      if (bid === B.drill) this.save.drills = this.save.drills.filter(d => !(d.x === x && d.y === y && d.z === z)), this.sendDrills();
      if (bid === B.waystone) { this.save.ways = this.save.ways.filter(w => !(w.x === x && w.y === y && w.z === z)); this.broadcast({ t: 'ways', l: this.save.ways }); }
      if (bid === B.rail || bid === B.lift) this.checkCarts();
      return;
    }
    if (bid === B.treasure || bid === B.meteor) {
      const ring = ringAt(x, z, this.save.seed).ring, v = b.value * Math.pow(3.4, ring) * (1 + (st.sell || 0));
      this.gainGold(P, v); this.fx({ k: 'pop', x, y, z, s: '+' + fmt(v) + 'g', c: '#ffd700' });
      this.log((bid === B.treasure ? '💰 ' + P.name + ' dug up buried treasure: ' : '☄️ ' + P.name + ' cracked a meteorite: ') + fmt(v) + ' gold!', '#ffd700');
      return;
    }
    if (!b.value) { if (main) { if (this.addBag(C, bid, 1) === 0) this.tell(P, 'Bag full!', '#f88'); } return; } // building blocks: keep
    let n = 1;
    if (b.tool === 'p' && ORE_SET.has(bid) && Math.random() < (st.fortune || 0)) n++;
    if (b.tool === 'a' && !b.trans && Math.random() < (st.resin || 0)) n++;
    if ((bid === B.geode || b.glow && b.tool === 'c') && st.geode) n += st.geode;
    if (b.tool === 's' && Math.random() < (st.sift || 0)) this.gainGold(P, this.blockValue(C, bid, st) * 10);
    const got = this.addBag(C, bid, n);
    if (got === 0 && main) this.tell(P, 'Bag full! Sell at the Trader.', '#f88');
    // golden blocks and flawless cuts pay instantly
    const gch = BAL.goldenChance * (1 + (st.golden || 0)) * (b.tool === 's' && st.treasure ? 1 + st.treasure * 0.5 : 1);
    if (Math.random() < gch) { const v = this.blockValue(C, bid, st) * BAL.goldenMul; this.gainGold(P, v); this.fx({ k: 'gold', x, y, z, n: P.num, v }); this.log('✨ ' + P.name + ' found a GOLDEN ' + b.name + '! +' + fmt(v) + 'g', '#ffd700'); }
    if (b.tool === 'c' && Math.random() < (st.crit || 0)) { const v = this.blockValue(C, bid, st) * ((st.critMul ? 6 : 4) - 1); this.gainGold(P, v); this.fx({ k: 'pop', x, y, z, s: 'FLAWLESS +' + fmt(v), c: '#8ff' }); }
  },
  fix(P, x, y, z) { this.send(P.pid, { t: 'e', l: [x, y, z, World.get(x, y, z)] }); },
  edit(x, y, z, id) { this.S.edits.push(x, y, z, id); },

  place(P, x, y, z, bid) {
    const C = P.C, b = BLOCKS[bid];
    if (!b || b.noPlace || bid === 0 || y < 1 || y > BUILD_MAX || !this.reach(P, x, y, z, 8)) return this.fix(P, x, y, z);
    const cur = World.get(x, y, z); if (cur && !BLOCKS[cur].plant) return this.fix(P, x, y, z);
    const isItem = ITEM_BLOCKS.has(bid);
    if (isItem ? !(C.items[bid] > 0) : !(C.bag[bid] > 0)) return this.fix(P, x, y, z);
    if (b.rail) { const below = World.get(x, y - 1, z); if (!below || !BLOCKS[below].solid) { if (!(below && BLOCKS[below].lift)) return this.fix(P, x, y, z); } }
    if (isItem) this.addItem(C, bid, -1); else { C.bag[bid]--; if (!C.bag[bid]) delete C.bag[bid]; }
    World.set(x, y, z, bid); this.edit(x, y, z, bid); P.meDirty = true;
    if (bid === B.drill) {
      const under = World.get(x, y - 1, z);
      this.save.drills.push({ id: this.S.cartId++, owner: C.name, x, y, z, under, acc: 0, buf: 0 }); this.sendDrills();
      if (!under || !BLOCKS[under].value || this.mineTimeFor(C, under) === Infinity) this.tell(P, 'The drill can\'t work here: place it on top of a block your tools can mine (ores are best!).', '#fb8');
      else this.tell(P, 'Auto-Drill set on ' + BLOCKS[under].name + '. Put a cart on a rail next to it to ship automatically.', '#8f8');
    }
    if (bid === B.waystone) { this.save.ways.push({ x, y, z, owner: C.name, name: RINGS[ringAt(x, z, this.save.seed).ring].name + ' #' + (this.save.ways.length + 1) }); this.broadcast({ t: 'ways', l: this.save.ways }); }
    if (bid === B.tnt) this.tell(P, 'TNT placed. Left-click it to light the fuse!', '#fa8');
    if (bid === B.rail || bid === B.lift) this.checkCarts();
  },

  // ---------- trading ----------
  sell(P, remote) {
    const C = P.C, st = this.stats(C);
    const near = Math.hypot(P.x - TRADER.x - 0.5, P.z - TRADER.z - 0.5) < 9 && Math.abs(P.y - TRADER.y) < 6;
    if (!near && !(remote && st.remote)) return this.tell(P, 'Walk to the Trader at spawn to sell.', '#fb8');
    const mul = near ? 1 : st.remote;
    let total = 0, n = 0; this.mLoss = 0;
    for (const k in C.bag) {
      const bid = +k, cnt = C.bag[k], b = BLOCKS[bid]; if (!b.value) continue;
      total += this.sellUnits(P, bid, cnt, st) * mul; n += cnt; delete C.bag[k];
    }
    if (!n) return this.tell(P, 'Nothing to sell. Go mine something!', '#ccc');
    if (this.mLoss > 0.05 * (total + this.mLoss)) this.tell(P, '📉 Market: ' + Math.round(100 * this.mLoss / (total + this.mLoss)) + '% (' + fmt(this.mLoss) + 'g) lost to falling prices. Selling lots of one block lowers its price for a minute or so. Mix your blocks!', '#fd8');
    this.gainGold(P, total); this.tithe(P, total, st);
    this.fx({ k: 'sold', n: P.num, g: total, c: n });
    P.meDirty = true;
    if (this.hooks && this.hooks.sell) this.hooks.sell(P, total);
  },
  // value of cnt units sold now; applies market drift, codex, events
  sellUnits(P, bid, cnt, st, cartMul) {
    const C = P ? P.C : null, v = this.blockValue(C, bid, st);
    let m = this.market(bid), total = 0;
    const drop = BAL.market.drop * (1 - (st.market || 0));
    // integrate the falling price over the units sold (geometric-ish)
    const steps = Math.min(cnt, 40), per = cnt / steps;
    for (let i = 0; i < steps; i++) { total += v * m * per; m = Math.max(BAL.market.floor, m - drop * per); }
    this.save.market[bid] = m; this.S.marketDirty = true;
    this.mLoss = (this.mLoss || 0) + Math.max(0, v * cnt - total);   // gold the market drift cost this sale (shown to the seller)
    if (this.S.event && this.S.event.id === 'rush') total *= 2;
    if (cartMul) total *= cartMul;
    if (C && !C.codex[bid]) { C.codex[bid] = 1; C.codexN++; this.tell(P, '📖 New codex entry: ' + BLOCKS[bid].name + ' (+2% to all sales' + (C.codexN % 5 === 0 ? ', +1 skill point' : '') + ')', '#bdf'); }
    // ledger + the world reserve countdown
    if (C) { C.sold[bid] = (C.sold[bid] || 0) + cnt; C.soldN += cnt; C.soldGold += total; }
    this.save.reserve -= cnt; this.reserveDirty = true;
    if (this.save.reserve <= 0 && !this.save.ended) { this.save.reserve = 0; this.S.endPending = P && P.pid ? P : ([...this.S.players.values()][0] || { name: C ? C.name : '?' }); }
    return total;
  },
  tithe(P, total, st) {
    if (!st.tithe) return;
    for (const Q of this.S.players.values()) if (Q !== P) { Q.C.gold += total * st.tithe; Q.C.life += total * st.tithe; Q.meDirty = true; }
  },
  disc(C, kind) { const st = this.stats(C); let d = 1 - (st.disc || 0); if (this.S.event && this.S.event.id === 'fair') d *= 0.7; if (kind === 'tnt') d *= 1 - (st.tntDisc || 0); if (kind === 'way') d *= 1 - (st.wayDisc || 0); return d; },
  price(C, k, line) {
    const st = this.stats(C);
    switch (k) {
      case 'tool': { if (C.tools[line] >= MAX_TIER) return Infinity; let p = toolPrice(line, C.tools[line] + 1, C.tools); if (st.jack) p = toolPrice(line, C.tools[line] + 1, {}) * Math.sqrt(p / toolPrice(line, C.tools[line] + 1, {})); return Math.round(p * this.disc(C)); }
      case 'sharp': return C.tools[line] ? Math.round(sharpPrice(line, C.tools, C.sharp[line]) * this.disc(C)) : Infinity;
      case 'bag': return Math.round(bagPrice(C.bagN) * this.disc(C));
      case 'cart': return Math.round(cartPrice(C.cartN) * this.disc(C));
      case 'cartSpd': return Math.round(upPrice(BAL.cartSpdCost, BAL.cartSpdCostG, C.cartSpdL) * this.disc(C));
      case 'cartCap': return Math.round(upPrice(BAL.cartCapCost, BAL.cartCapCostG, C.cartCapL) * this.disc(C));
      case 'rail': return Math.round(BAL.railCost * 16 * this.disc(C));
      case 'lift': return Math.round(BAL.liftCost * 4 * this.disc(C));
      case 'drill': return Math.round(drillPrice(C.drillN) * this.disc(C));
      case 'drillRate': return Math.round(upPrice(BAL.drillRateCost, BAL.drillRateCostG, C.drillL) * this.disc(C));
      case 'tnt': return Math.round(tntPrice(this.maxTier(C)) * 3 * this.disc(C, 'tnt'));
      case 'way': return Math.round(waystonePrice(C.wayN) * this.disc(C, 'way'));
    }
    return Infinity;
  },
  buy(P, m) {
    const C = P.C, k = m.k, line = LINES.includes(m.line) ? m.line : null;
    if ((k === 'tool' || k === 'sharp') && !line) return;
    if (k === 'cartSpd' || k === 'cartCap' || k === 'rail' || k === 'lift') { if (!C.cartN) return this.tell(P, 'Buy your first cart first.', '#fb8'); }
    if (k === 'drillRate' && !C.drillN) return this.tell(P, 'Buy an Auto-Drill first.', '#fb8');
    const p = this.price(C, k, line);
    if (!(p < Infinity)) return;
    if (C.gold < p) return this.tell(P, 'Not enough gold (' + fmt(p) + ' needed).', '#f88');
    C.gold -= p; P.meDirty = true; this.teamDirty = true;
    switch (k) {
      case 'tool': C.tools[line]++; C.sharpT[line] = 0; this.log('🛠 ' + P.name + ' crafted a ' + TIER_NAME[C.tools[line]] + ' ' + LINE_NAME[line] + '!', TIER_COLOR[C.tools[line]]); this.fx({ k: 'tool', n: P.num }); break;
      case 'sharp': C.sharp[line]++; C.sharpT[line]++; break;
      case 'bag': C.bagN++; break;
      case 'cart': C.cartN++; this.addItem(C, CART_ITEM, 1); this.addItem(C, B.rail, 32); this.tell(P, 'You got a cart and 32 rails! Lay rails from your mine to the Trader, place the cart (it sits on a rail) and click it to ship your bag.', '#8f8'); break;
      case 'cartSpd': C.cartSpdL++; break;
      case 'cartCap': C.cartCapL++; break;
      case 'rail': this.addItem(C, B.rail, 16); break;
      case 'lift': this.addItem(C, B.lift, 4); break;
      case 'drill': C.drillN++; this.addItem(C, B.drill, 1); break;
      case 'drillRate': C.drillL++; break;
      case 'tnt': this.addItem(C, B.tnt, 3); break;
      case 'way': C.wayN++; this.addItem(C, B.waystone, 1); break;
    }
    if (this.hooks && this.hooks.buy) this.hooks.buy(P, k, line, p);
  },
  learn(P, id) {
    const C = P.C, sp = spTotal(C) - spSpent(C.skills), why = skillCanLearn(C.skills, id, sp);
    if (why) return this.tell(P, 'Can\'t learn: ' + why, '#f88');
    C.skills[id] = (C.skills[id] || 0) + 1; P.meDirty = true;
    if (this.hooks && this.hooks.learn) this.hooks.learn(P, id);
  },
  respec(P) {
    const C = P.C, cost = Math.round(50 * Math.pow(spSpent(C.skills) + 1, 2.2));
    if (C.gold < cost) return this.tell(P, 'A respec costs ' + fmt(cost) + ' gold.', '#f88');
    C.gold -= cost; C.skills = {}; P.meDirty = true; this.tell(P, 'Skill points refunded.', '#8f8');
  },
  gift(P, m) {
    const Q = [...this.S.players.values()].find(q => q.num === (m.n | 0)); const g = Math.floor(+m.g || 0);
    if (!Q || Q === P || g <= 0 || g > P.C.gold) return;
    P.C.gold -= g; Q.C.gold += g; P.meDirty = Q.meDirty = true; this.log('🎁 ' + P.name + ' gave ' + fmt(g) + ' gold to ' + Q.name + '.', '#fd8');
  },
  way(P, i) { const w = this.save.ways[i]; if (!w) return; this.tp(P, w.x + 0.5, w.y + 1, w.z + 0.5); },
  tp(P, x, y, z) { P.x = x; P.y = y; P.z = z; this.send(P.pid, { t: 'tp', p: [x, y, z] }); },

  // ---------- TNT ----------
  ignite(P, x, y, z) {
    if (World.get(x, y, z) !== B.tnt || this.S.tnt.some(t => t.x === x && t.y === y && t.z === z)) return;
    this.S.tnt.push({ x, y, z, t: 2.5, owner: P.C.name }); this.fx({ k: 'fuse', x, y, z, d: 2.5 });
  },
  explode(T) {
    const P = [...this.S.players.values()].find(p => p.C.name === T.owner) || null;
    const C = P ? P.C : this.save.chars[T.owner]; if (!C) return;
    const st = this.stats(C), r = BAL.tntRadius + (st.tntR || 0), R = Math.ceil(r), maxT = this.maxTier(C) + (st.tntTier || 0);
    const salv = 0.4 + (st.salvage || 0);
    World.set(T.x, T.y, T.z, 0); this.edit(T.x, T.y, T.z, 0);
    let gold = 0, got = 0;
    for (let dx = -R; dx <= R; dx++) for (let dy = -R; dy <= R; dy++) for (let dz = -R; dz <= R; dz++) {
      if (dx * dx + dy * dy + dz * dz > r * r) continue;
      const x = T.x + dx, y = T.y + dy, z = T.z + dz, id = World.get(x, y, z); if (!id) continue;
      const b = BLOCKS[id];
      if (b.tool === 'x' || BARRIERS.includes(id) || ITEM_BLOCKS.has(id) && id !== B.tnt || id === B.rail) continue;
      if (id === B.tnt) { if (st.chain && !this.S.tnt.some(t => t.x === x && t.y === y && t.z === z)) this.S.tnt.push({ x, y, z, t: 0.4, owner: T.owner }); continue; }
      if (b.tier > maxT) continue;
      World.set(x, y, z, 0); this.edit(x, y, z, 0);
      if (b.value && Math.random() < salv) { if (P) { if (this.addBag(C, id, 1)) got++; else gold += this.blockValue(C, id, st) * 0.5; } }
    }
    if (P) { if (gold) this.gainGold(P, gold); P.meDirty = true; }
    this.fx({ k: 'boom', x: T.x, y: T.y, z: T.z, r });
  },

  // ---------- carts ----------
  cartPlace(P, x, y, z) {
    const C = P.C; if (!(C.items[CART_ITEM] > 0)) return this.tell(P, 'You have no cart. Buy one in the shop (B).', '#fb8');
    const id = World.get(x, y, z); if (id !== B.rail) return this.tell(P, 'Carts go on rails.', '#fb8');
    if (this.save.carts.some(c => c.x === x && c.y === y && c.z === z)) return;
    this.addItem(C, CART_ITEM, -1);
    this.save.carts.push({ id: this.S.cartId++, owner: C.name, x, y, z, state: 'idle', load: {}, n: 0, t: 0 });
    P.meDirty = true; this.sendCarts();
    const path = this.cartPath(x, y, z);
    this.tell(P, path ? 'Cart placed. Its route to the Trader is ' + path.len + ' blocks. Click it to load your bag and send it!' : 'Cart placed, but its rails don\'t reach the Trader yet (end a rail within 3 blocks of the Trader).', path ? '#8f8' : '#fb8');
  },
  cartTake(P, id) {
    const c = this.save.carts.find(c => c.id === id); if (!c || c.owner !== P.C.name || c.state !== 'idle') return;
    for (const k in c.load) this.addBag(P.C, +k, c.load[k]);
    this.save.carts = this.save.carts.filter(q => q !== c); this.addItem(P.C, CART_ITEM, 1); P.meDirty = true; this.sendCarts();
  },
  cartCap(C) { const st = this.stats(C); return Math.round(BAL.cartCap * (1 + C.cartCapL * BAL.cartCapStep) * (1 + (st.cartCap || 0))); },
  cartSpeed(C) { const st = this.stats(C); return BAL.cartSpd * Math.pow(BAL.cartSpdGrowth, C.cartSpdL) * (1 + (st.cartSpd || 0)); },
  cartGo(P, id) {
    const c = this.save.carts.find(c => c.id === id); if (!c) return;
    if (c.state !== 'idle') return this.tell(P, 'That cart is on a trip.', '#ccc');
    const C = this.save.chars[c.owner]; if (!C) return;
    // whoever clicks loads their bag into it (sales go to the cart owner, so share with friends!)
    const cap = this.cartCap(C); let room = cap - c.n;
    for (const k in P.C.bag) { if (room <= 0) break; const bid = +k; if (!BLOCKS[bid].value) continue; const take = Math.min(room, P.C.bag[k]); c.load[bid] = (c.load[bid] || 0) + take; c.n += take; room -= take; P.C.bag[k] -= take; if (!P.C.bag[k]) delete P.C.bag[k]; }
    P.meDirty = true;
    if (!c.n) return this.tell(P, 'The cart is empty: carry some blocks and click it to load them.', '#ccc');
    this.dispatch(c, P);
  },
  dispatch(c, P) {
    const path = this.cartPath(c.x, c.y, c.z);
    if (!path) { if (P) this.tell(P, 'No rail route to the Trader! The rails must end within 3 blocks of the Trader.', '#f88'); return false; }
    const C = this.save.chars[c.owner];
    c.state = 'go'; c.path = path.pts; c.len = path.len; c.T = path.len / this.cartSpeed(C); c.t = 0;
    this.broadcast({ t: 'cartGo', id: c.id, pts: path.pts.flat(), T: c.T, n: c.n });
    return true;
  },
  // BFS along rails/lifts from the cart to a rail near the Trader. Returns corner points (compact) and the length.
  cartPath(x, y, z) {
    const key = (a, b, c) => World.key(a, b, c), prev = new Map(), q = [[x, y, z]]; prev.set(key(x, y, z), null);
    const ok = (a, b, c) => { const id = World.get(a, b, c); return id === B.rail || id === B.lift; };
    let end = null, it = 0;
    while (q.length && it++ < 40000) {
      const cur = q.shift(), [a, b, c] = cur;
      if (Math.abs(a - TRADER.x) <= 3 && Math.abs(c - TRADER.z) <= 3 && Math.abs(b - TRADER.y) <= 2 && World.get(a, b, c) === B.rail) { end = cur; break; }
      const nb = [];
      for (const [dx, dz] of DIR4) for (const dy of [0, 1, -1]) nb.push([a + dx, b + dy, c + dz]);
      if (World.get(a, b, c) === B.lift || World.get(a, b - 1, c) === B.lift) { nb.push([a, b + 1, c], [a, b - 1, c]); }
      for (const n of nb) { const k = key(n[0], n[1], n[2]); if (prev.has(k) || !ok(n[0], n[1], n[2])) continue; prev.set(k, cur); q.push(n); }
    }
    if (!end) return null;
    const pts = []; let cur = end; while (cur) { pts.push(cur); cur = prev.get(key(cur[0], cur[1], cur[2])); }
    pts.reverse();
    const len = pts.length - 1;
    // compress straight runs
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) { const a = pts[i - 1], b = pts[i], c = pts[i + 1]; if (b[0] - a[0] !== c[0] - b[0] || b[1] - a[1] !== c[1] - b[1] || b[2] - a[2] !== c[2] - b[2]) out.push(b); }
    if (pts.length > 1) out.push(pts[pts.length - 1]);
    return { pts: out, len: Math.max(1, len) };
  },
  checkCarts() { this.S.cartsDirty = true; },
  updateCarts(dt) {
    for (const c of this.save.carts) {
      const C = this.save.chars[c.owner]; if (!C) continue;
      if (c.state === 'idle') {
        const st = this.stats(C);
        if (st.autoCart && c.n >= this.cartCap(C) && (c.wait = (c.wait || 0) + dt) > 1) { c.wait = 0; this.dispatch(c, null); }
        continue;
      }
      c.t += dt;
      if (c.state === 'go' && c.t >= c.T) {
        const st = this.stats(C), P = [...this.S.players.values()].find(p => p.C === C) || { C, pid: null, num: 0, name: C.name, meDirty: false };
        let total = 0; for (const k in c.load) total += this.sellUnits(P.pid ? P : { C }, +k, c.load[k], st, 1 + (st.cartVal || 0));
        if (P.pid) { this.gainGold(P, total); this.tithe(P, total, st); } else { C.gold += total; C.life += total; }
        this.fx({ k: 'cartSold', id: c.id, g: total });
        if (this.hooks && this.hooks.cart) this.hooks.cart(C, total);
        c.load = {}; c.n = 0; c.state = 'back'; c.t = 0;
        this.broadcast({ t: 'cartBack', id: c.id, T: c.T });
      } else if (c.state === 'back' && c.t >= c.T) {
        c.state = 'idle'; c.t = 0; this.broadcast({ t: 'cartIdle', id: c.id });
      }
    }
  },
  // ---------- drills ----------
  updateDrills(dt) {
    for (const d of this.save.drills) {
      const C = this.save.chars[d.owner]; if (!C || !d.under || !BLOCKS[d.under].value || this.mineTimeFor(C, d.under) === Infinity) continue;
      const st = this.stats(C), b = BLOCKS[d.under];
      const rate = BAL.drillRate * Math.pow(BAL.drillRateG, C.drillL) * (1 + (st.drill || 0)) / Math.max(0.5, b.hard);
      d.acc += rate * dt;
      while (d.acc >= 1) {
        d.acc -= 1;
        // feed an idle cart on an adjacent rail, otherwise the internal hopper (64)
        const cart = this.save.carts.find(c => c.state === 'idle' && Math.abs(c.x - d.x) + Math.abs(c.z - d.z) <= 1 && Math.abs(c.y - d.y) <= 1 && c.n < this.cartCap(C));
        if (cart) { cart.load[d.under] = (cart.load[d.under] || 0) + 1; cart.n++; }
        else if (d.buf < 64) d.buf++;
      }
    }
  },
  drillTake(P, id) {
    const d = this.save.drills.find(d => d.id === id); if (!d || !d.buf) return;
    const got = this.addBag(P.C, d.under, d.buf); d.buf -= got; P.meDirty = true;
    this.tell(P, 'Collected ' + got + ' ' + BLOCKS[d.under].name + ' from the drill.', '#8f8');
  },
  sendCarts(pid) {
    const m = { t: 'carts', l: this.save.carts.map(c => [c.id, c.owner, c.x, c.y, c.z, c.state === 'idle' ? 0 : 1, c.n]) };
    if (pid) this.send(pid, m); else this.broadcast(m);
  },
  sendDrills(pid) { const m = { t: 'drills', l: this.save.drills.map(d => [d.id, d.owner, d.x, d.y, d.z]) }; if (pid) this.send(pid, m); else this.broadcast(m); },

  // ---------- events ----------
  updateEvents(dt) {
    const S = this.S;
    if (S.event) { S.event.left -= dt; if (S.event.id === 'meteor' && Math.random() < dt * 0.25) this.meteor(); if (S.event.left <= 0) { this.log('The ' + S.event.name + ' is over.', '#ccc'); S.event = null; this.broadcast({ t: 'event', e: null }); } return; }
    S.eventAt -= dt;
    if (S.eventAt <= 0 && S.players.size) {
      S.eventAt = 240 + Math.random() * 240;
      const e = EVENTS[Math.random() * EVENTS.length | 0];
      S.event = { id: e.id, name: e.name, desc: e.desc, left: e.dur, dur: e.dur };
      this.log('🎉 EVENT: ' + e.name + ' — ' + e.desc, '#ff0'); this.broadcast({ t: 'event', e: S.event });
    }
  },
  meteor() {
    const ps = [...this.S.players.values()]; if (!ps.length) return;
    const P = ps[Math.random() * ps.length | 0], x = Math.floor(P.x + (Math.random() * 30 - 15)), z = Math.floor(P.z + (Math.random() * 30 - 15));
    if (ringAt(x, z, this.save.seed).barrier >= 0) return;
    const y = World.surfaceY(x, z); if (y > BUILD_MAX) return;
    World.set(x, y, z, B.meteor); this.edit(x, y, z, B.meteor); this.fx({ k: 'meteor', x, y, z });
  },

  // ---------- the end ----------
  theEnd(P) {
    if (this.save.ended) return;
    this.save.ended = Date.now();
    const st = [...Object.values(this.save.chars)].map(C => [C.name, Math.round(C.life), C.mined, C.codexN, levelFor(C.life), Math.round(C.played || 0), C.soldN]);
    World.set(HEART_POS.x, 29, HEART_POS.z, 0); this.edit(HEART_POS.x, 29, HEART_POS.z, 0);
    this.broadcast({ t: 'end', by: P.name, st, time: this.S.time });
    if (this.hooks && this.hooks.end) this.hooks.end(P);
    this.saveNow();
  },

  // ---------- loop ----------
  tick(dt) {
    const S = this.S; S.time += dt; this.save.time = S.time;
    for (const P of S.players.values()) P.C.played = (P.C.played || 0) + dt;
    for (const T of S.tnt) T.t -= dt;
    const boom = S.tnt.filter(T => T.t <= 0); S.tnt = S.tnt.filter(T => T.t > 0); for (const T of boom) this.explode(T);
    this.updateCarts(dt); this.updateDrills(dt); this.updateEvents(dt);
    if (S.endPending) { const P = S.endPending; S.endPending = null; this.theEnd(P); }
    // market recovers toward 1
    const st = BAL.market.recover * dt;
    for (const k in this.save.market) { const m = this.save.market[k] + st; if (m >= 1) delete this.save.market[k]; else this.save.market[k] = m; }
    if (S.cartsDirty) { S.cartsDirty = false; }
    if (this.headless) return;
    Net.meter(dt);
    if (S.edits.length) { this.broadcast({ t: 'e', l: S.edits }); S.edits = []; }
    if (S.fx.length) { this.broadcast({ t: 'fx', l: S.fx }); S.fx = []; }
    S.posAcc += dt;
    if (S.posAcc >= 0.15) { // positions ~6.6/s, only rows that changed
      S.posAcc = 0; const l = [];
      for (const P of S.players.values()) if (P.dirty) { P.dirty = false; l.push([P.num, Math.round(P.x * 10), Math.round(P.y * 10), Math.round(P.z * 10), Math.round(P.yaw * 100), Math.round(P.pitch * 100), P.held]); }
      if (l.length) this.broadcast({ t: 'P', l });
      for (const P of S.players.values()) if (P.meDirty) { P.meDirty = false; this.send(P.pid, { t: 'me', c: P.C, sp: spTotal(P.C) - spSpent(P.C.skills), bagMax: this.bagMax(P.C), prices: this.prices(P.C), mt: S.time }); }
    }
    S.teamAcc += dt;
    if (S.teamAcc >= 1) {
      S.teamAcc = 0;
      if (this.teamDirty) { this.teamDirty = false; this.broadcast({ t: 'team', l: [...S.players.values()].map(P => [P.num, P.name, Math.round(P.C.gold), P.C.tools.a, P.C.tools.p, P.C.tools.s, P.C.tools.c, levelFor(P.C.life), P.C.soldN]) }); }
      if (this.reserveDirty) { this.reserveDirty = false; this.broadcast({ t: 'rs', r: this.save.reserve }); }
      if (S.marketDirty) { S.marketDirty = false; const mk = {}; for (const k in this.save.market) mk[k] = Math.round(this.save.market[k] * 100) / 100; this.broadcast({ t: 'mk', m: mk }); }
      // carts in transit: clients animate them from cartGo/cartBack; nothing to send per tick
    }
    S.saveAcc += dt;
    if (S.saveAcc >= BAL.saveEvery) { S.saveAcc = 0; this.saveNow(); }
  },
  prices(C) {
    const p = {}; for (const l of LINES) { p['tool_' + l] = this.price(C, 'tool', l); p['sharp_' + l] = this.price(C, 'sharp', l); }
    for (const k of ['bag', 'cart', 'cartSpd', 'cartCap', 'rail', 'lift', 'drill', 'drillRate', 'tnt', 'way']) p[k] = this.price(C, k);
    p.cap = this.cartCap(C); p.spd = this.cartSpeed(C); p.respec = Math.round(50 * Math.pow(spSpent(C.skills) + 1, 2.2));
    return p;
  },
  saveNow() {
    if (!this.save || this.headless) return;
    for (const P of this.S.players.values()) P.C.pos = [P.x, P.y, P.z];
    this.save.edits = World.editList(); this.save.updated = Date.now(); this.save.code = Net.code;
    try { localStorage.setItem(this.saveKey || SAVE_KEY, JSON.stringify(this.save)); this.lastSaveAt = Date.now(); }
    catch (e) { console.warn('save failed', e); }
  },

  // ---------- messaging ----------
  send(pid, m) { if (this.headless) return; if (pid === 'host') Client.onMsg(m); else Net.sendTo(pid, m); },
  broadcast(m) { if (this.headless) return; Client.onMsg(m); Net.broadcast(m); },
  fx(e) { if (!this.headless) this.S.fx.push(e); },
  log(s, c) { this.fx({ k: 'log', s, c }); },
  tell(P, s, c) { if (P && P.pid) this.send(P.pid, { t: 'fx', l: [{ k: 'log', s, c }] }); },
};
const DIR6 = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
const DIR4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const ORE_SET = new Set([B.coal, B.copper, B.iron, B.gold, B.sapphire, B.diamond, B.emerald, B.starmetal, B.obsidian]);
const CART_ITEM = 200; // pseudo item id for an unplaced cart
