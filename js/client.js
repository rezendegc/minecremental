'use strict';
// Client side: applies host messages, runs the local first-person player (movement is client-side, sent at ~7/s),
// mining progress (predicted locally, confirmed by the host) and placing.
const Me = {
  x: 0.5, y: 30, z: 0.5, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, ground: false, num: 0, name: '',
  C: null, sp: 0, bagMax: 24, prices: {}, keys: {}, mouse: { l: false, r: false }, hot: 0, hotList: [],
  target: null, mineProg: 0, mineKey: null, sendAcc: 0, lastSent: '', ready: false, locked: false, spawnWait: 0,
};
const Client = {
  team: new Map(), ways: [], market: {}, event: null, reserve: BAL.reserve, drills: [], seals: 4, ended: 0,

  onMsg(m) {
    switch (m.t) {
      case 'version': Net.badVersion = m.v; try { Net.hostConn.close(); } catch (_) { } Client.onDisconnect(); break;
      case 'init':
        if (m.v !== GAME_VERSION) { Net.badVersion = m.v || 'older'; try { Net.hostConn.close(); } catch (_) { } Client.onDisconnect(); break; }
        World.reset(m.seed); World.loadEdits(m.edits); World.sealsLeft = m.seals; this.seals = m.seals;
        if (window.R && R.scene) R.clearChunks();
        Me.num = m.you; Me.name = m.name; [Me.x, Me.y, Me.z] = m.pos; Me.vy = 0; Me.ready = true; Me.spawnWait = 1.5;
        this.ended = m.ended; this.event = m.event; this.market = m.market || {}; this.ways = m.ways || []; this.reserve = m.reserve ?? BAL.reserve;
        UI.onInit(); break;
      case 'e': for (let i = 0; i < m.l.length; i += 4) { const [x, y, z, id] = [m.l[i], m.l[i + 1], m.l[i + 2], m.l[i + 3]]; const old = World.get(x, y, z); if (old !== id) { if (!id && old && Math.hypot(x - Me.x, y - Me.y, z - Me.z) < 40) { R.burst(x, y, z, old); Sfx.dig(BLOCKS[old].tool, 0.4); } World.set(x, y, z, id); } } break;
      case 'P': for (const [n, x, y, z, yaw, pitch, held] of m.l) { if (n === Me.num) continue; const A = R.avatar(n, (this.team.get(n) || {}).name || '?'); A.tx = x / 10; A.ty = y / 10; A.tz = z / 10; A.yaw = yaw / 100; A.pitch = pitch / 100; A.mining = held ? 0.3 : A.mining; } break;
      case 'gone': R.removeAvatar(m.n); this.team.delete(m.n); UI.team(); break;
      case 'me': {
        const first = !Me.C; Me.C = m.c; Me.mtBase = m.mt; Me.mtAt = performance.now(); Me.sp = m.sp; Me.bagMax = m.bagMax; Me.prices = m.prices;
        UI.refresh(first); break;
      }
      case 'team': this.team.clear(); for (const r of m.l) this.team.set(r[0], { name: r[1], gold: r[2], tools: { a: r[3], p: r[4], s: r[5], c: r[6] }, lvl: r[7], sold: r[8] }); UI.team();
        for (const [n, A] of [...R.avatars]) if (this.team.has(n) && A.name !== this.team.get(n).name) { // re-make with the right name tag, same place
          R.removeAvatar(n); const N = R.avatar(n, this.team.get(n).name); for (const k of ['x', 'y', 'z', 'tx', 'ty', 'tz', 'yaw', 'pitch']) N[k] = A[k];
        }
        break;
      case 'tp': [Me.x, Me.y, Me.z] = m.p; Me.vx = Me.vy = Me.vz = 0; Sfx.tp(); Me.spawnWait = 0.6; break;
      case 'carts': R.setCarts(m.l); break;
      case 'cartGo': { const c = R.carts.get(m.id); if (c) { const p = []; for (let i = 0; i < m.pts.length; i += 3) p.push([m.pts[i], m.pts[i + 1], m.pts[i + 2]]); c.pts = p; c.T = m.T; c.t = 0; c.dir = 1; c.n = m.n; } break; }
      case 'cartBack': { const c = R.carts.get(m.id); if (c) { c.t = 0; c.dir = -1; c.n = 0; } break; }
      case 'cartIdle': { const c = R.carts.get(m.id); if (c) { c.dir = 0; c.pts = null; } break; }
      case 'drills': this.drills = m.l; break;
      case 'ways': this.ways = m.l; UI.refreshPanel(); break;
      case 'mk': this.market = m.m; UI.refreshPanel(); break;
      case 'rs': this.reserve = m.r; break;
      case 'event': this.event = m.e; if (m.e) { UI.banner('🎉 ' + m.e.name, m.e.desc); Sfx.event(); } break;
      case 'ledger': UI.ledgerData = m; UI.refreshPanel(); break;
      case 'end': Ending.start(m); break;
      case 'fx': for (const e of m.l) this.fx(e); break;
    }
  },
  fx(e) {
    const mine = e.n === Me.num;
    switch (e.k) {
      case 'log': UI.log(e.s, e.c); break;
      case 'chat': UI.log('<b>' + esc((this.team.get(e.n) || {}).name || (e.n === Me.num ? Me.name : '?')) + ':</b> ' + esc(e.s), '#fff', true); break;
      case 'sold': if (mine) { UI.toast('Sold ' + e.c + ' blocks for ' + fmt(e.g) + ' gold!', '#ffd34a'); Sfx.coin(); R.sparkle(TRADER.x + 0.5, TRADER.y + 1.5, TRADER.z + 0.5, 0xffd34a, 40); } break;
      case 'cartSold': { const c = R.carts.get(e.id); if (c && c.owner === Me.name) { UI.toast('🚃 Cart sold its load for ' + fmt(e.g) + ' gold', '#ffd34a'); Sfx.coin(); } break; }
      case 'gold': R.sparkle(e.x + 0.5, e.y + 0.5, e.z + 0.5, 0xffd700, 60, 7); if (mine) Sfx.golden(); break;
      case 'pop': R.sparkle(e.x + 0.5, e.y + 0.5, e.z + 0.5, e.c || 0xffffff, 25); UI.floatText(e.s, e.c); break;
      case 'lvl': if (mine) { UI.banner('⭐ Level ' + e.l, 'You earned a skill point — press K'); Sfx.level(); } break;
      case 'tool': if (mine) Sfx.level(); break;
      case 'ring': if (mine) { UI.banner('🌍 ' + RINGS[e.r].name, 'New region discovered! +2 skill points'); Sfx.event(); } break;
      case 'fuse': R.fuse(e.x, e.y, e.z, e.d); Sfx.fuse(); break;
      case 'boom': R.boom(e.x, e.y, e.z, e.r); Sfx.boom(Math.hypot(e.x - Me.x, e.y - Me.y, e.z - Me.z)); break;
      case 'meteor': R.sparkle(e.x + 0.5, e.y + 1, e.z + 0.5, 0xff7733, 80, 10); Sfx.boom(Math.hypot(e.x - Me.x, e.z - Me.z) + 10); break;
      case 'seal': this.seals = e.left; Sfx.boom(30); UI.banner(e.left ? '💥 A Seal shatters' : '💔 The Heart is exposed', e.left ? e.left + ' seals remain at the edge of the world' : 'Someone must strike it...'); break;
    }
  },
  onDisconnect() {
    if (Ending.on || this.discShown) return;
    if (Net.badVersion) { this.discShown = true; return UI.disconnected('Version mismatch: the host runs v' + Net.badVersion + ', you run v' + GAME_VERSION + '. Both of you press Ctrl+F5 (or Ctrl+Shift+R) to load the latest game, then join again.'); }
    UI.disconnected(Net.kicked ? 'You were kicked from the world.' : 'Disconnected from the host.');
  },
};
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

// ---------- local player ----------
const PW = 0.3, PH = 1.8, EYE = 1.62;
function solidAt(x, y, z) { const id = World.get(Math.floor(x), Math.floor(y), Math.floor(z)); return id && BLOCKS[id].solid; }
function collides(x, y, z) {
  for (const dx of [-PW, PW]) for (const dz of [-PW, PW]) for (const dy of [0, 0.9, PH - 0.01]) if (solidAt(x + dx, y + dy, z + dz)) return true;
  return false;
}
function onLift(x, y, z) { const id = World.get(Math.floor(x), Math.floor(y + 0.2), Math.floor(z)); return id && BLOCKS[id].lift; }
function playerStep(dt) {
  if (!Me.ready || !Me.C) return;
  if (Me.spawnWait > 0) { Me.spawnWait -= dt; if (!World.loaded(Math.floor(Me.x / CH), Math.floor(Me.z / CH))) return; if (collides(Me.x, Me.y, Me.z)) Me.y = World.surfaceY(Math.floor(Me.x), Math.floor(Me.z)); }
  const st = skillStats(Me.C.skills), K = Me.keys, typing = UI.typing;
  let fx = 0, fz = 0;
  if (!typing) { if (K.KeyW) fz -= 1; if (K.KeyS) fz += 1; if (K.KeyA) fx -= 1; if (K.KeyD) fx += 1; }
  const sprint = !typing && (K.ShiftLeft || K.ControlLeft);
  const spd = (sprint ? BAL.sprint : BAL.walk) * (1 + (st.walk || 0));
  const l = Math.hypot(fx, fz) || 1, s = Math.sin(Me.yaw), c = Math.cos(Me.yaw);
  const wx = (fx * c - fz * s) / l * spd, wz = (fx * s + fz * c) / l * spd;
  const acc = Me.ground ? 14 : 4;
  Me.vx += (wx - Me.vx) * Math.min(1, acc * dt); Me.vz += (wz - Me.vz) * Math.min(1, acc * dt);
  const lift = onLift(Me.x, Me.y, Me.z);
  if (lift) { Me.vy = !typing && K.Space ? 4 : (!typing && K.ShiftLeft ? -4 : 0); }
  else { Me.vy -= 28 * dt; if (Me.vy < -40) Me.vy = -40; }
  if (!typing && K.Space && Me.ground && !lift) { Me.vy = 9 * (1 + (st.jump || 0) * 0.5); Me.ground = false; }
  // axis-separated collision with auto step-up of 0.5 isn't needed for full blocks; plain AABB
  const mv = (ax, d) => {
    const p = { x: Me.x, y: Me.y, z: Me.z }; p[ax] += d;
    if (!collides(p.x, p.y, p.z)) { Me[ax] = p[ax]; return false; } return true;
  };
  const steps = Math.ceil(Math.max(Math.abs(Me.vx), Math.abs(Me.vy), Math.abs(Me.vz)) * dt / 0.4) || 1;
  for (let i = 0; i < steps; i++) {
    if (mv('x', Me.vx * dt / steps)) Me.vx = 0;
    if (mv('z', Me.vz * dt / steps)) Me.vz = 0;
    const down = Me.vy < 0;
    if (mv('y', Me.vy * dt / steps)) { if (down) Me.ground = true; Me.vy = 0; } else Me.ground = false;
  }
  if (Me.y < -10) { Me.y = World.surfaceY(Math.floor(Me.x), Math.floor(Me.z)) + 1; Me.vy = 0; }
  // send position when changed (~7/s)
  Me.sendAcc += dt;
  if (Me.sendAcc > 0.14) {
    Me.sendAcc = 0;
    const p = [Math.round(Me.x * 10) / 10, Math.round(Me.y * 10) / 10, Math.round(Me.z * 10) / 10, Math.round(Me.yaw * 100) / 100, Math.round(Me.pitch * 100) / 100, Me.mouse.l && Me.target ? 1 : 0];
    const k = p.join(); if (k !== Me.lastSent) { Me.lastSent = k; Net.send({ t: 'p', p }); }
  }
}
// voxel ray cast (Amanatides & Woo). Returns {x,y,z,id,nx,ny,nz} or null.
function raycast(ox, oy, oz, dx, dy, dz, max) {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
  const tdx = Math.abs(1 / dx), tdy = Math.abs(1 / dy), tdz = Math.abs(1 / dz);
  let tx = dx ? ((sx > 0 ? x + 1 - ox : ox - x) * tdx) : Infinity, ty = dy ? ((sy > 0 ? y + 1 - oy : oy - y) * tdy) : Infinity, tz = dz ? ((sz > 0 ? z + 1 - oz : oz - z) * tdz) : Infinity;
  let nx = 0, ny = 0, nz = 0, t = 0;
  while (t <= max) {
    const id = World.get(x, y, z);
    if (id && y >= 0) return { x, y, z, id, nx, ny, nz };
    if (tx < ty && tx < tz) { x += sx; t = tx; tx += tdx; nx = -sx; ny = 0; nz = 0; }
    else if (ty < tz) { y += sy; t = ty; ty += tdy; nx = 0; ny = -sy; nz = 0; }
    else { z += sz; t = tz; tz += tdz; nx = 0; ny = 0; nz = -sz; }
  }
  return null;
}
function lookDir() { const cp = Math.cos(Me.pitch); return [Math.sin(Me.yaw) * cp, Math.sin(Me.pitch), -Math.cos(Me.yaw) * cp]; }
function myMineTime(bid) {
  const C = Me.C; if (!C) return Infinity;
  if (bid >= B.seal_a && bid <= B.seal_c) return (C.tools[BLOCKS[bid].tool] || 0) >= 8 ? 6 : Infinity;
  if (bid === B.heart) return Client.seals <= 0 ? 8 : Infinity;
  let t = mineTime(bid, C.tools, skillStats(C.skills), C.sharp);
  if (Client.event && Client.event.id === 'frenzy') t /= 1.5;
  return t;
}
function interactStep(dt) {
  if (!Me.ready || !Me.C || UI.panel || Ending.on) { R.crack.visible = R.sel.visible = false; return; }
  const [dx, dy, dz] = lookDir(), hit = raycast(Me.x, Me.y + EYE, Me.z, dx, dy, dz, 6);
  Me.target = hit;
  if (!hit) { R.sel.visible = R.crack.visible = false; Me.mineProg = 0; UI.hint(''); return; }
  R.sel.visible = true; R.sel.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
  const b = BLOCKS[hit.id], t = myMineTime(hit.id);
  // hint line under the crosshair
  let h = b.name, cartRail = false, warn = false;
  if (hit.id === B.trader) h = 'Trader — right-click to sell your bag';
  else if (hit.id === B.tnt) h = 'TNT — left-click to light';
  else if (hit.id === B.drill) { const d = Client.drills.find(d => d[2] === hit.x && d[3] === hit.y && d[4] === hit.z); h = 'Auto-Drill' + (d ? ' (' + d[1] + ')' : '') + ' — right-click to collect'; }
  else if (hit.id === B.rail) {
    const c = [...R.carts.values()].find(c => c.home[0] === hit.x && c.home[1] === hit.y && c.home[2] === hit.z);
    if (c && c.dir) { h = 'Cart (' + c.owner + ') — on a trip, it comes back here'; cartRail = true; }
    else if (c) {
      cartRail = true;
      // route check (cached; rails can change)
      const k = hit.x + ',' + hit.y + ',' + hit.z;
      if (Me.routeKey !== k || performance.now() - (Me.routeAt || 0) > 1000) { Me.routeKey = k; Me.routeAt = performance.now(); const p = Host.cartPath(hit.x, hit.y, hit.z); Me.route = p ? p.len : 0; }
      h = Me.route ? 'Cart (' + c.owner + ', ' + (c.n || 0) + ' blocks · route ' + Me.route + ' blocks) — right-click: load your bag & send · shift+right-click: pick up'
        : 'Cart (' + c.owner + ') — ⚠ its rails don\'t reach the Trader yet: end a rail within 3 blocks of it · shift+right-click: pick up';
      warn = !Me.route;
    } else h = UI.hotItem() === CART_ITEM ? 'Rail — right-click to put your cart here' : 'Rail' + (Me.C.items[CART_ITEM] > 0 ? ' — select your cart in the hotbar, then right-click here' : '');
  }
  else if (hit.id === B.lift) h = 'Cart Lift — stack lifts into a column: carts ride between rails beside (or on top of) it';
  else if (t === Infinity) { h += b.tool === 'x' ? '' : ' — needs ' + TIER_NAME[b.tier] + ' ' + LINE_NAME[b.tool]; }
  else if (b.value) { const m = Client.market[hit.id] ?? 1; const v = b.value * m; h += ' · ' + (v < 10 ? v.toFixed(1).replace(/\.0$/, '') : fmt(v)) + 'g' + (m < 0.995 ? ' (market ' + Math.round(m * 100) + '%)' : ''); }
  // a full bag stops mining (anything that would go in the bag)
  const full = t < Infinity && needsBagSpace(hit.id) && Object.values(Me.C.bag).reduce((a, n) => a + n, 0) >= Me.bagMax;
  if (full) h = 'Bag full — sell at the Trader (or load a cart)';
  UI.hint(h, (t === Infinity && b.tool !== 'x') || full || warn);
  const key = hit.x + ',' + hit.y + ',' + hit.z;
  if (Me.mouse.l && hit.id === B.tnt) { Me.mouse.l = false; Net.send({ t: 'ignite', x: hit.x, y: hit.y, z: hit.z }); return; }
  if (Me.mouse.l && t < Infinity && !full && !cartRail) {   // the rail under a cart can't be mined
    if (Me.mineKey !== key) { Me.mineKey = key; Me.mineProg = 0; }
    Me.mineProg += dt / t;
    Me.digSfx = (Me.digSfx || 0) - dt; if (Me.digSfx <= 0) { Me.digSfx = 0.22; Sfx.dig(b.tool, 0.25); }
    R.crack.visible = true; R.crack.position.copy(R.sel.position);
    R.crack.material.map = R.crackTex[Math.min(9, Math.floor(Me.mineProg * 10))];
    if (Me.mineProg >= 1) {
      Me.mineProg = 0; Me.mineKey = null;
      Net.send({ t: 'mine', x: hit.x, y: hit.y, z: hit.z });
      // predict
      R.burst(hit.x, hit.y, hit.z, hit.id); Sfx.dig(b.tool, 0.7);
      if (!Net.isHost) World.set(hit.x, hit.y, hit.z, 0);
    }
  } else { Me.mineProg = Math.max(0, Me.mineProg - dt * 2); R.crack.visible = false; if (!Me.mouse.l && Me.mineKey !== key) Me.mineKey = null; }
}
function rightClick(shift) {
  const hit = Me.target; if (!hit || !Me.C) return;
  if (hit.id === B.trader) return Net.send({ t: 'sell' });
  if (hit.id === B.drill) { const d = Client.drills.find(d => d[2] === hit.x && d[3] === hit.y && d[4] === hit.z); if (d) return Net.send({ t: 'drillTake', id: d[0] }); }
  if (hit.id === B.waystone) return UI.open('ways');
  if (hit.id === B.rail) {
    const c = [...R.carts.values()].find(c => c.home[0] === hit.x && c.home[1] === hit.y && c.home[2] === hit.z);
    if (c && c.dir) return UI.toast('That cart is on a trip. It comes back here.', '#ccc');
    if (c) return Net.send({ t: shift ? 'cartTake' : 'cartGo', id: c.id });
    if (Me.C.items[CART_ITEM] > 0 && UI.hotItem() === CART_ITEM) return Net.send({ t: 'cartPlace', x: hit.x, y: hit.y, z: hit.z });
  }
  const sel = UI.hotItem();
  if (sel === CART_ITEM) return UI.toast('Carts go on rails: aim at a rail and right-click.', '#fb8');
  if (!sel) return;
  const px = hit.x + hit.nx, py = hit.y + hit.ny, pz = hit.z + hit.nz;
  const cur = World.get(px, py, pz); if (cur && !BLOCKS[cur].plant) return;
  if (BLOCKS[sel].rail) { const below = World.get(px, py - 1, pz); if (!below || !(BLOCKS[below].solid || BLOCKS[below].lift)) return UI.toast('Rails need solid ground (or a Cart Lift) under them.', '#fb8'); }
  // don't place inside yourself
  if (BLOCKS[sel].solid && px === Math.floor(Me.x) && pz === Math.floor(Me.z) && (py === Math.floor(Me.y) || py === Math.floor(Me.y + 1))) return;
  if (py > BUILD_MAX) return UI.toast('Too high to build here', '#f88');
  Net.send({ t: 'place', x: px, y: py, z: pz, b: sel });
  if (!Net.isHost) World.set(px, py, pz, sel);
  Sfx.place();
}
