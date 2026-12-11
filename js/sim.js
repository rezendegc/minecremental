'use strict';
// Balance simulator: the real Host runs headless; bots mine the real generated world, walk home (timed), sell,
// buy upgrades (greedy, payback-based), learn skills, lay carts and drills. Reports purchase gaps ("am I stuck?"),
// the World Reserve countdown and progression milestones.
const BLINE = ['a', 's', 'p', 'c', 'a', 's', 'p', 'c'];   // which line cuts barrier k (needs tier k+1)
const Sim = {
  run(o) {
    o = Object.assign({ bots: 4, hours: 8, seed: 12345, specs: ['a', 'p', 's', 'c'], dt: 0.5, apm: 1 }, o || {});
    Host.headless = true; Host.init(newSave(o.seed)); Host.hooks = {};
    const S = this.S = { t: 0, bots: [], buys: [], reserve: [], end: null, ringT: {}, tierT: {}, events: [] };
    // carts in the sim run on an abstract rail line from the site to the trader
    Host.cartPath = (x, y, z) => ({ pts: [[x, y, z], [0, 25, 0]], len: Math.max(12, Math.hypot(x, z) * 1.15) });
    Host.hooks.end = () => { if (!S.end) S.end = S.t; };
    Host.hooks.buy = (P, k, line, p) => { const b = P.bot; S.buys.push([S.t, b.i, k + (line ? '_' + line : ''), p]); b.gaps.push(S.t - b.lastBuy); b.lastBuy = S.t; };
    for (let i = 0; i < o.bots; i++) {
      const P = Host.join('bot' + i, 'Bot' + i + '_' + (o.specs[i] || 'x'));
      const b = { i, P, C: P.C, spec: o.specs[i % o.specs.length], busy: 0, bag: 0, site: null, col: null, lastBuy: 0, gaps: [], cart: null, ways: {}, drillsPlaced: 0 };
      P.bot = b; S.bots.push(b);
    }
    const end = o.hours * 3600;
    while (S.t < end && !S.end) {
      S.t += o.dt; Host.tick(o.dt);
      for (const b of S.bots) if (S.t >= b.busy) this.act(b, o);
      if (Math.round(S.t) % 60 === 0 && Math.abs(S.t - Math.round(S.t)) < 1e-6) S.reserve.push([S.t, Host.save.reserve, S.bots.map(b => b.C.life)]);
    }
    return this.report(o);
  },
  can(C, bid) { return Host.mineTimeFor(C, bid) < Infinity; },
  access(r) { for (let k = 0; k < r; k++) if (!this.S.bots.some(b => b.C.tools[BLINE[k]] >= k + 1)) return false; return true; },
  // blocks the bot can dig in this column, top-down, stopping at the first one it can't break
  column(b, x, z) {
    const out = []; let started = false, skips = 0;
    for (let y = WORLD_H - 1; y > 1; y--) {
      const id = World.get(x, y, z); if (!id) { if (started && out.length > 18) break; continue; }
      if (BLOCKS[id].tool === 'x' || BARRIERS.includes(id)) break;
      if (!this.can(b.C, id)) { if (BLOCKS[id].plant) continue; if (++skips > 3) break; out.push([x, y, z, -1]); continue; } // go around via caves / a friend's pit (costs time)
      started = true; out.push([x, y, z, id]); if (out.length > 28) break;
    }
    while (out.length && out[out.length - 1][3] === -1) out.pop(); // nothing worth going around for
    return out;
  },
  ringMid(r) { return r === 0 ? 40 : r < RINGS.length - 1 ? (RINGS[r].r + RINGS[r + 1].r) / 2 : RINGS[r].r + 60; },
  // value per second of a site's columns (sampled), including the trip home per bag
  scoreRing(b, r) {
    const d = this.ringMid(r), a = b.i * 1.7 + r * 0.9 + (b.picks || 0) * 0.37;
    const x0 = Math.round(Math.cos(a) * d), z0 = Math.round(Math.sin(a) * d);
    let v = 0, t = 0, n = 0; const st = Host.stats(b.C);
    for (let k = 0; k < 8; k++) { const col = this.column(b, x0 + k * 3, z0 + k * 2); for (const [, , , id] of col) { if (id === -1) { t += 5; continue; } if (BLOCKS[id].value) { v += Host.blockValue(b.C, id, st); n++; } t += Host.mineTimeFor(b.C, id) + 0.45; } }
    if (!n) return { score: 0, x0, z0, d };
    const cap = Host.bagMax(b.C), trip = this.trip(b, d);
    // gold per second over one bag: fill it (cap blocks) then make the trip home and back
    return { score: cap * (v / n) / (cap * (t / n) + trip), x0, z0, d, rate: v / t };
  },
  trip(b, d) { const spd = BAL.walk * (1 + (Host.stats(b.C).walk || 0)); return d / spd * (b.ways[this.ringOf(d)] ? 0.1 : 1) + d / spd + 4; },
  ringOf(d) { let r = 0; for (let i = 1; i < RINGS.length; i++) if (d >= RINGS[i].r) r = i; return r; },
  pickSite(b) {
    let best = null;
    for (let r = 0; r < RINGS.length; r++) {
      if (!this.access(r)) break;
      const s = this.scoreRing(b, r); s.r = r;
      if (!best || s.score > best.score * 1.05) best = s;
    }
    b.site = best; b.colI = 0; b.col = []; b.picks = (b.picks || 0) + 1;
    const P = b.P; Host.act(P.pid, { t: 'p', p: [best.x0, 40, best.z0, 0, 0] });
    if (!this.S.ringT[best.r]) this.S.ringT[best.r] = this.S.t;
    // travel to the new site
    b.busy = this.S.t + best.d / (BAL.walk * (1 + (Host.stats(b.C).walk || 0)));
    this.placeCart(b);
  },
  nextCol(b) {
    const s = b.site, k = b.colI++, side = 24, x = s.x0 + (k % side) - side / 2, z = s.z0 + Math.floor(k / side) % side - side / 2;
    if (k > side * side) { this.pickSite(b); return; }
    b.col = this.column(b, x, z);
  },
  act(b, o) {
    const C = b.C, P = b.P, S = this.S;
    // barrier duty: if the team is walled in and nobody owns the line that cuts it, the richest bot takes it on
    let L = b.spec;
    { let r = 1; while (r < RINGS.length && this.access(r)) r++; const k = r - 1;
      if (k < BLINE.length && !S.bots.some(o => o.spec === BLINE[k])) { const rich = S.bots.reduce((a, o) => o.C.life > a.C.life ? o : a); if (rich === b && C.tools[BLINE[k]] < k + 1) L = BLINE[k]; } }
    this.shop(b); this.skills(b);
    if (!b.site || S.t - (b.siteAt || 0) > 300) { b.siteAt = S.t; this.pickSite(b); return; }
    const used = Host.bagUsed(C), cap = Host.bagMax(C);
    if (used >= cap) return this.sellTrip(b);
    // sell early (like a player would) when recall is ready and the bag can pay for the next goal or a cheaper upgrade
    if (used > 8 && S.t - (b.lastSellCheck || 0) > 15) {
      b.lastSellCheck = S.t;
      const st = Host.stats(C), cd = 90 * Math.max(0.2, 1 - (st.recall || 0));
      if (S.t - C.recallAt >= cd) {
        let bv = 0; for (const k in C.bag) if (BLOCKS[k].value) bv += Host.blockValue(C, +k, st) * C.bag[k];
        const goal = Host.price(C, 'tool', b.spec), cheap = Math.min(Host.price(C, 'sharp', b.spec), Host.price(C, 'bag'));
        if (C.gold + bv >= goal || (C.gold < cheap && C.gold + bv >= cheap)) return this.sellTrip(b);
      }
    }
    if (!b.col.length) { this.nextCol(b); b.busy = S.t + 0.6; return; }
    const [x, y, z, id] = b.col.shift();
    if (id === -1) { b.busy = S.t + 5; return; }
    if (World.get(x, y, z) !== id) return;     // already gone (scoop/vein)
    const t = Host.mineTimeFor(C, id); if (t === Infinity) { b.col = []; return; }
    P.x = x + 0.5; P.y = y; P.z = z + 0.5;
    Host.act(P.pid, { t: 'mine', x, y, z });
    b.busy = S.t + (t + 0.45) / o.apm;
  },
  sellTrip(b) {
    const C = b.C, P = b.P, S = this.S, d = b.site.d;
    // a cart at the site takes the bag if it's idle
    if (b.cart) { const c = Host.save.carts.find(c => c.id === b.cart); if (c && c.state === 'idle') { Host.act(P.pid, { t: 'cartGo', id: c.id }); if (Host.bagUsed(C) < Host.bagMax(C) * 0.5) { b.busy = S.t + 2; return; } } }
    // drop non-sellables (building blocks) to make room
    for (const k in C.bag) if (!BLOCKS[k].value) delete C.bag[k];
    const spd = BAL.walk * (1 + (Host.stats(C).walk || 0));
    let go = d / spd;
    const st = Host.stats(C), cd = 90 * Math.max(0.2, 1 - (st.recall || 0));
    if (S.t - C.recallAt >= cd) { C.recallAt = Host.S.time; go = 2; }
    P.x = 0.5; P.y = 26; P.z = 0.5; Host.act(P.pid, { t: 'sell' });
    const back = b.ways[b.site.r] ? 3 : d / spd;
    b.busy = S.t + go + back + 4;
  },
  placeCart(b) {
    const C = b.C; if (!b.site) return;
    if (b.cart) { if (b.cartRing === b.site.r) return; const c = Host.save.carts.find(c => c.id === b.cart); if (c && c.state === 'idle') Host.act(b.P.pid, { t: 'cartTake', id: c.id }); else return; b.cart = null; Host.addItem(C, B.rail, b.railsLaid || 0); }
    if (!(C.items[CART_ITEM] > 0)) return;
    const need = Math.ceil(b.site.d * 1.15); if ((C.items[B.rail] || 0) < need) return;
    C.items[B.rail] -= need; b.railsLaid = need; b.cartRing = b.site.r;
    const x = b.site.x0, z = b.site.z0, y = 30;
    Host.save.carts.push({ id: Host.S.cartId, owner: C.name, x, y, z, state: 'idle', load: {}, n: 0, t: 0 }); b.cart = Host.S.cartId++; C.items[CART_ITEM]--;
    b.busy += need * 0.25; // laying rails takes time
    // move drills next to the cart: drills mine the best thing the bot can mine in this ring
    for (const d of Host.save.drills) if (d.owner === C.name) { d.x = x + 1; d.y = y; d.z = z; d.under = this.bestDrill(b); }
  },
  bestDrill(b) {
    const r = b.site.r; let best = 0, bv = 0;
    const cand = [...ORE_TABLE[r].filter((v, i) => i % 2 === 0), RINGS[r].surf, RINGS[r].stone, RINGS[r].sub];
    for (const id of cand) if (this.can(b.C, id) && BLOCKS[id].value / Math.max(0.5, BLOCKS[id].hard) > bv) { bv = BLOCKS[id].value / Math.max(0.5, BLOCKS[id].hard); best = id; }
    return best;
  },
  // shopping like a player: the next tier of my main tool is the goal; meanwhile buy any small upgrade that costs
  // at most ~4 minutes of income, unless the goal itself is less than 2 minutes away.
  shop(b) {
    const C = b.C, P = b.P, S = this.S;
    // barrier duty: if the team is walled in and nobody owns the line that cuts it, the richest bot takes it on
    let L = b.spec;
    { let r = 1; while (r < RINGS.length && this.access(r)) r++; const k = r - 1;
      if (k < BLINE.length && !S.bots.some(o => o.spec === BLINE[k])) { const rich = S.bots.reduce((a, o) => o.C.life > a.C.life ? o : a); if (rich === b && C.tools[BLINE[k]] < k + 1) L = BLINE[k]; } }
    // income estimate (gold/s) from lifetime gold over the last ~3 minutes
    b.hist = b.hist || []; b.hist.push([S.t, C.life]); while (b.hist.length > 2 && S.t - b.hist[0][0] > 600) b.hist.shift();
    const inc = Math.max(0.3, (C.life - b.hist[0][1]) / Math.max(30, S.t - b.hist[0][0]));
    // "stuck" = nothing in the shop is affordable right now (the real never-feel-stuck metric)
    { let cheapest = Infinity; for (const l of LINES) { cheapest = Math.min(cheapest, Host.price(C, 'sharp', l), Host.price(C, 'tool', l)); } cheapest = Math.min(cheapest, Host.price(C, 'bag'), Host.price(C, 'tnt'), C.cartN ? Host.price(C, 'cartSpd') : Infinity);
      if (cheapest > C.gold) { if (b.stuckAt == null) b.stuckAt = S.t; b.stuckMax = Math.max(b.stuckMax || 0, S.t - b.stuckAt); } else b.stuckAt = null; }
    for (let guard = 0; guard < 30; guard++) {
      const goal = C.tools[L] < MAX_TIER ? Host.price(C, 'tool', L) : Infinity;
      if (goal <= C.gold) { Host.act(P.pid, { t: 'buy', k: 'tool', line: L }); continue; }
      if ((goal - C.gold) / inc < 120) return;
      const opts = [['sharp', L], ['bag']];
      for (const l of LINES) if (l !== L && C.tools[l] < 2) opts.push(['tool', l]);
      if (C.tools[L] >= 2 && C.cartN < 2) opts.push(['cart']);
      if (C.cartN) { opts.push(['cartSpd'], ['cartCap']); if (b.site && (C.items[B.rail] || 0) < b.site.d * 1.2 && !b.cart) opts.push(['rail']); }
      if (C.cartN && C.tools[L] >= 3) opts.push(['drill']);
      if (C.drillN) opts.push(['drillRate']);
      if (b.site && b.site.d > 140 && !b.ways[b.site.r]) opts.push(['way']);
      let best = null, bp = Infinity;
      for (const [k, line] of opts) { const p = Host.price(C, k, line); if (p < bp) { bp = p; best = [k, line]; } }
      if (!best || bp > C.gold || bp > inc * 240 || bp > goal * 0.12) return;
      const [k, line] = best;
      Host.act(P.pid, { t: 'buy', k, line });
      if (k === 'way' && b.site) b.ways[b.site.r] = 1;
      if (k === 'rail' || k === 'cart') this.placeCart(b);
      if (k === 'drill') { Host.save.drills.push({ id: Host.S.cartId++, owner: C.name, x: b.site ? b.site.x0 + 1 : 0, y: 30, z: b.site ? b.site.z0 : 0, under: b.site ? this.bestDrill(b) : 0, acc: 0, buf: 0 }); Host.addItem(C, B.drill, -1); }
    }
  },
  skills(b) {
    const C = b.C, L = b.spec;
    const order = ['root', L + '1', 'm1', L + '1', L + '1', 'x1', 'm2', L + '2', L + '3', 'l1', 'l3', L + '4', 'm3', 't3', L + '5', 'm4', 'l2', 'l4', 'x4', 'm7', 'l5', 'm8', 'x2', 'x3', 'x5', 't1', 'e1', 'l7', L + '1', L + '1', 'm1', 'm1', 'm1', 'm1', 'm2', 'm2', 'x1', 'x1', 'l2', 'l2', 'l7', 'l7', L + '2', L + '2', L + '3', L + '3', 'm3', 'm3', 'l1', 'l1', 'm8', 'm8', 't1', 't1', 't2', 'e2', 'e3', 'm5', 'x4'];
    for (let g = 0; g < 10; g++) {
      const sp = spTotal(C) - spSpent(C.skills); if (sp <= 0) return;
      const id = order.find(id => skillCanLearn(C.skills, id, sp) === '');
      if (!id) return; Host.act(b.P.pid, { t: 'learn', id });
    }
  },
  report(o) {
    const S = this.S, R = { end: S.end, t: S.t, bots: [], ringT: S.ringT, reserve: S.reserve, buys: S.buys };
    for (const b of S.bots) {
      const g = b.gaps.slice().sort((a, b) => a - b), q = p => g.length ? g[Math.min(g.length - 1, Math.floor(p * g.length))] : 0;
      // gaps by phase
      const ph = [[0, 3600], [3600, 3 * 3600], [3 * 3600, 99 * 3600]].map(([a, z]) => { const gg = S.buys.filter(x => x[1] === b.i && x[0] >= a && x[0] < z); const d = []; for (let i = 1; i < gg.length; i++) d.push(gg[i][0] - gg[i - 1][0]); d.sort((x, y) => x - y); return d.length ? [d[Math.floor(d.length / 2)], d[Math.floor(d.length * 0.95)] || d[d.length - 1], d[d.length - 1], d.length] : [0, 0, 0, 0]; });
      R.bots.push({ name: b.C.name, gold: b.C.gold, life: b.C.life, tools: { ...b.C.tools }, sold: b.C.soldN, buys: g.length, med: q(0.5), p95: q(0.95), max: g[g.length - 1] || 0, ph, lvl: levelFor(b.C.life), codex: b.C.codexN, skills: spSpent(b.C.skills), cartN: b.C.cartN, drillN: b.C.drillN, stuckMax: Math.round(b.stuckMax || 0) });
    }
    return R;
  },
};
