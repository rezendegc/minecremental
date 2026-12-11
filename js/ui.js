'use strict';
// HUD, hotbar, panels (shop, skills, ledger, map, waystones, help), chat, toasts. Every action is sent as an intent.
const $ = id => document.getElementById(id);
const UI = {
  panel: null, typing: false, icons: {}, ledgerData: null, skillPan: null,

  onInit() { $('title').style.display = 'none'; $('game').style.display = 'block'; this.log('Welcome to <b>Minecremental</b>! Press <b>H</b> for help.', '#9f9', true); },
  hotItem() { return Me.hotList[Me.hot] || 0; },
  icon(id) {
    if (this.icons[id]) return this.icons[id];
    let c;
    if (id === CART_ITEM) { c = document.createElement('canvas'); c.width = c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#5a5f66'; x.fillRect(4, 10, 24, 14); x.fillStyle = '#2a2d31'; x.fillRect(7, 12, 18, 6); x.fillStyle = '#111'; x.fillRect(6, 24, 6, 5); x.fillRect(20, 24, 6, 5); }
    else { const b = BLOCKS[id]; c = blockIcon(R.atlas, b.tex[0], b.tex[1]); }
    return this.icons[id] = c.toDataURL();
  },
  refresh(first) {
    const C = Me.C; if (!C) return;
    // hotbar: placeable things you own (items first, then blocks by count)
    const list = [];
    if (C.items[CART_ITEM]) list.push(CART_ITEM);
    for (const k of [B.rail, B.lift, B.tnt, B.drill, B.waystone]) if (C.items[k]) list.push(k);
    const blocks = Object.keys(C.bag).map(Number).filter(k => !BLOCKS[k].noPlace).sort((a, b) => C.bag[b] - C.bag[a]);
    for (const k of blocks) list.push(k);
    const prev = this.hotItem();
    Me.hotList = list.slice(0, 9);
    const pi = Me.hotList.indexOf(prev); if (pi >= 0) Me.hot = pi; else if (Me.hot >= Me.hotList.length) Me.hot = 0;
    let h = '';
    for (let i = 0; i < 9; i++) {
      const id = Me.hotList[i], n = id ? (C.items[id] ?? C.bag[id] ?? 0) : 0;
      h += '<div class="slot' + (i === Me.hot ? ' sel' : '') + '">' + (id ? '<img src="' + this.icon(id) + '"><span>' + n + '</span>' : '') + '<i>' + (i + 1) + '</i></div>';
    }
    $('hotbar').innerHTML = h;
    const used = Object.values(C.bag).reduce((a, b) => a + b, 0);
    const L = levelFor(C.life), next = levelGold(L + 1), cur = levelGold(L);
    $('stats').innerHTML =
      '<div class="gold">🪙 ' + fmt(C.gold) + '</div>' +
      '<div>⭐ Lv ' + L + ' <span class="xp"><b style="width:' + Math.min(100, (C.life - cur) / Math.max(1, next - cur) * 100) + '%"></b></span>' + (Me.sp > 0 ? ' <span class="sp">' + Me.sp + ' SP (K)</span>' : '') + '</div>' +
      '<div class="' + (used >= Me.bagMax ? 'full' : '') + '">🎒 ' + used + ' / ' + Me.bagMax + '</div>' +
      '<div class="tools">' + LINES.map(l => '<span style="color:' + TIER_COLOR[C.tools[l]] + '" title="' + TIER_NAME[C.tools[l]] + ' ' + LINE_NAME[l] + '">' + LINE_ICON[l] + (C.tools[l] ? C.tools[l] : '–') + '</span>').join(' ') + '</div>';
    this.refreshPanel();
  },
  hud(dt) {
    if (!Me.C) return;
    const r = ringAt(Math.floor(Me.x), Math.floor(Me.z), World.seed);
    $('where').innerHTML = RINGS[r.ring].name + ' · ' + Math.floor(Me.x) + ', ' + Math.floor(Me.y) + ', ' + Math.floor(Me.z) + ' · ' + Math.round(r.d) + 'm from home';
    const res = Math.max(0, Client.reserve), f = res / BAL.reserve;
    $('reserve').innerHTML = '<div class="rlabel">WORLD RESERVE</div><div class="rnum">' + res.toLocaleString('en-US') + '</div><div class="rbar"><b style="width:' + (f * 100) + '%"></b></div>';
    $('event').innerHTML = Client.event ? '🎉 ' + Client.event.name + ' — ' + Client.event.desc : '';
    // compass to the Heart
    const ang = Math.atan2(HEART_POS.z - Me.z, HEART_POS.x - Me.x), rel = ang - (Me.yaw - Math.PI / 2);
    const homeAng = Math.atan2(-Me.z, -Me.x), relH = homeAng - (Me.yaw - Math.PI / 2);
    $('compass').innerHTML = '<span style="transform:rotate(' + rel + 'rad)">➤</span> Heart ' + fmt(Math.hypot(HEART_POS.x - Me.x, HEART_POS.z - Me.z)) + 'm &nbsp; <span style="color:#ffd34a;transform:rotate(' + relH + 'rad)">➤</span> Home';
    $('net').textContent = Net.isHost ? (Net.online ? 'Room ' + Net.code + ' · ↑' + (Net.rate / 1024).toFixed(1) + ' KB/s' + (Host.lastSaveAt ? ' · saved ' + Math.round((Date.now() - Host.lastSaveAt) / 1000) + 's ago' : '') : 'Solo (offline)') : 'Room ' + Net.code;
    this.toastTick(dt);
  },
  hostTime() { return (Net.isHost ? Host.S.time : (Me.mtBase || 0) + (performance.now() - (Me.mtAt || 0)) / 1000); },
  team() {
    let h = '';
    for (const [n, t] of Client.team) h += '<div' + (n === Me.num ? ' class="me"' : '') + '><b>' + esc(t.name) + '</b> Lv' + t.lvl + ' · 🪙' + fmt(t.gold) + ' · 📦' + fmt(t.sold || 0) + '<br>' + LINES.map(l => '<span style="color:' + TIER_COLOR[t.tools[l]] + '">' + LINE_ICON[l] + (t.tools[l] || '–') + '</span>').join(' ') + '</div>';
    $('team').innerHTML = h;
  },
  hint(s, bad) { const e = $('hint'); if (e._s !== s) { e._s = s; e.textContent = s; e.className = bad ? 'bad' : ''; } },
  log(s, c, html) {
    const d = document.createElement('div'); d.style.color = c || '#fff'; if (html) d.innerHTML = s; else d.textContent = s;
    const L = $('log'); L.appendChild(d); while (L.children.length > 8) L.removeChild(L.firstChild);
    setTimeout(() => d.classList.add('old'), 12000);
  },
  toasts: [],
  toast(s, c) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = s; d.style.color = c || '#fff'; $('toasts').appendChild(d); setTimeout(() => d.remove(), 2600); },
  floatText(s, c) { this.toast(s, c); },
  toastTick() { },
  banner(a, b) { const e = $('banner'); e.innerHTML = '<div>' + a + '</div><small>' + (b || '') + '</small>'; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); },
  disconnected(why) { $('disc').style.display = 'flex'; $('discMsg').textContent = why; document.exitPointerLock && document.exitPointerLock(); },

  // ---------- panels ----------
  open(name) {
    if (this.panel === name) return this.close();
    this.panel = name; $('panel').style.display = 'block'; document.exitPointerLock && document.exitPointerLock();
    if (name === 'ledger') Net.send({ t: 'ledger' });
    this.refreshPanel();
  },
  close() { this.panel = null; $('panel').style.display = 'none'; $('panelBody').innerHTML = ''; },
  refreshPanel() {
    if (!this.panel || !Me.C) return;
    const f = this['p_' + this.panel]; if (!f) return;
    const body = $('panelBody'), sc = body.scrollTop;
    const html = f.call(this); if (html !== undefined) { body.innerHTML = html; body.scrollTop = sc; }
    if (this.panel === 'skills') this.drawSkills();
    if (this.panel === 'map') this.drawMap();
  },
  btn(label, price, act, extra = '') {
    const ok = price <= Me.C.gold && price < Infinity;
    return '<button class="buy ' + (ok ? '' : 'no') + '" data-act=\'' + JSON.stringify(act) + '\'' + extra + '>' + label + '<br><b>' + (price === Infinity ? 'MAX' : '🪙 ' + fmt(price)) + '</b></button>';
  },
  p_shop() {
    const C = Me.C, P = Me.prices;
    let h = '<h2>🛒 Shop <small>🪙 ' + fmt(C.gold) + '</small></h2><div class="tip">Tools never break. Each tool tier you own in one line makes the OTHER lines ×' + BAL.specMul + ' pricier — specialise with your friends, or pay up!</div><h3>Tools</h3><div class="grid">';
    for (const l of LINES) {
      const t = C.tools[l];
      h += '<div class="card"><img src="' + toolIcon(l, TIER_COLOR[Math.max(1, t)]).toDataURL() + '"><div><b>' + (t ? TIER_NAME[t] : 'No') + ' ' + LINE_NAME[l] + '</b> <small>sharpness ' + C.sharp[l] + ' (×' + Math.pow(1 + BAL.sharpGain, C.sharp[l]).toFixed(1) + ')</small><br><small>' + LINE_DESC[l] + '</small></div>' +
        this.btn(t < MAX_TIER ? 'Craft ' + TIER_NAME[t + 1] : 'Maxed', P['tool_' + l], { t: 'buy', k: 'tool', line: l }) +
        (t ? this.btn('Sharpen ×' + (1 + BAL.sharpGain).toFixed(2) + ' speed', P['sharp_' + l], { t: 'buy', k: 'sharp', line: l }) : '') + '</div>';
    }
    h += '</div><h3>Gear</h3><div class="grid">';
    h += '<div class="card"><div><b>Bigger Bag</b><br><small>+' + BAL.bagStep + ' slots (now ' + Me.bagMax + ')</small></div>' + this.btn('Upgrade', P.bag, { t: 'buy', k: 'bag' }) + '</div>';
    h += '<div class="card"><div><b>TNT ×3</b><br><small>Blasts blocks up to your best tool tier. Can\'t break barriers.</small></div>' + this.btn('Buy', P.tnt, { t: 'buy', k: 'tnt' }) + '</div>';
    h += '<div class="card"><div><b>Waystone</b><br><small>Place it; anyone can teleport to it (F).</small></div>' + this.btn('Buy', P.way, { t: 'buy', k: 'way' }) + '</div>';
    h += '</div><h3>Automation</h3><div class="grid">';
    h += '<div class="card"><div><b>Minecart</b> <small>(' + C.cartN + ' owned)</small><br><small>Comes with 32 rails. Rails must end within 3 blocks of the Trader.</small></div>' + this.btn('Buy cart', P.cart, { t: 'buy', k: 'cart' }) + '</div>';
    if (C.cartN) {
      h += '<div class="card"><div><b>Cart Speed</b><br><small>' + P.spd.toFixed(1) + ' blocks/s</small></div>' + this.btn('Upgrade', P.cartSpd, { t: 'buy', k: 'cartSpd' }) + '</div>';
      h += '<div class="card"><div><b>Cart Capacity</b><br><small>' + P.cap + ' blocks</small></div>' + this.btn('Upgrade', P.cartCap, { t: 'buy', k: 'cartCap' }) + '</div>';
      h += '<div class="card"><div><b>Rails ×16</b></div>' + this.btn('Buy', P.rail, { t: 'buy', k: 'rail' }) + '</div>';
      h += '<div class="card"><div><b>Cart Lifts ×4</b><br><small>An elevator for carts. Stack lifts in a column (from a mine shaft up to the surface). A cart rides it from a rail beside any lift (or on top of the column) to a rail beside another lift. You can climb lifts too (space/shift).</small></div>' + this.btn('Buy', P.lift, { t: 'buy', k: 'lift' }) + '</div>';
      h += '<div class="card"><div><b>Auto-Drill</b> <small>(' + C.drillN + ' owned)</small><br><small>Place on a block (ores!) to mine it forever. Feeds an idle cart on a rail next to it.</small></div>' + this.btn('Buy', P.drill, { t: 'buy', k: 'drill' }) + '</div>';
      if (C.drillN) h += '<div class="card"><div><b>Drill Speed</b><br><small>level ' + C.drillL + '</small></div>' + this.btn('Upgrade', P.drillRate, { t: 'buy', k: 'drillRate' }) + '</div>';
    }
    h += '</div>';
    return h;
  },
  p_skills() {
    const C = Me.C;
    return '<h2>🌳 Skill Tree <small>' + Me.sp + ' SP available</small></h2><div class="tip">Skill points: 1 per level, 2 per region discovered, 1 per 5 codex entries. Keystones (big nodes) exclude their twin. Drag to pan. <button data-act=\'{"t":"respec"}\'>Respec (🪙 ' + fmt(Me.prices.respec) + ')</button></div><div class="skillwrap"><canvas id="skillCv" width="1100" height="680"></canvas><div id="skillTip"></div></div>';
  },
  drawSkills() {
    const cv = $('skillCv'); if (!cv) return; const x = cv.getContext('2d'), C = Me.C, S = 52, ox = cv.width / 2 + (this.pan ? this.pan[0] : 0), oy = cv.height / 2 + (this.pan ? this.pan[1] : 0);
    x.clearRect(0, 0, cv.width, cv.height);
    const pos = s => [ox + s.x * S * 1.35, oy + s.y * S * 1.0];
    x.lineWidth = 3;
    for (const s of SKILLS) for (const r of s.req) { const a = pos(s), b = pos(SKILL_BY_ID[r]); x.strokeStyle = (C.skills[r] ? (C.skills[s.id] ? '#ffd34a' : '#8a7a4a') : '#444'); x.beginPath(); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); x.stroke(); }
    this.skillHit = [];
    for (const s of SKILLS) {
      const [px, py] = pos(s), lv = C.skills[s.id] || 0, why = skillCanLearn(C.skills, s.id, Me.sp), key = !!s.ex, r = key ? 22 : 16;
      x.fillStyle = lv >= s.max ? '#c9a227' : lv ? '#6b5a1e' : why === '' ? '#2f6b2f' : why === 'exclusive' ? '#4a1a1a' : '#2a2a2a';
      x.strokeStyle = why === '' ? '#7f7' : lv ? '#ffd34a' : '#666';
      x.beginPath(); if (key) { x.moveTo(px, py - r); x.lineTo(px + r, py); x.lineTo(px, py + r); x.lineTo(px - r, py); x.closePath(); } else x.rect(px - r, py - r, r * 2, r * 2); x.fill(); x.stroke();
      x.fillStyle = '#fff'; x.font = 'bold 11px monospace'; x.textAlign = 'center'; x.fillText(lv + '/' + s.max, px, py + 4);
      x.font = '10px monospace'; x.fillStyle = '#ddd'; x.fillText(s.name, px, py + r + 12);
      this.skillHit.push([px, py, r, s]);
    }
    if (!cv._wired) {
      cv._wired = true; let drag = null, moved = false;
      cv.onmousedown = e => { drag = [e.clientX, e.clientY]; moved = false; };
      cv.onmousemove = e => {
        const rc = cv.getBoundingClientRect(), mx = (e.clientX - rc.left) * cv.width / rc.width, my = (e.clientY - rc.top) * cv.height / rc.height;
        if (drag) { const dx = e.clientX - drag[0], dy = e.clientY - drag[1]; if (Math.abs(dx) + Math.abs(dy) > 3) { moved = true; this.pan = [(this.pan ? this.pan[0] : 0) + dx, (this.pan ? this.pan[1] : 0) + dy]; drag = [e.clientX, e.clientY]; this.drawSkills(); } }
        const h = this.skillHit.find(([px, py, r]) => Math.abs(mx - px) < r + 4 && Math.abs(my - py) < r + 4), tip = $('skillTip');
        if (h) { const s = h[3], lv = Me.C.skills[s.id] || 0, why = skillCanLearn(Me.C.skills, s.id, Me.sp); tip.style.display = 'block'; tip.style.left = (e.clientX - rc.left + 14) + 'px'; tip.style.top = (e.clientY - rc.top + 10) + 'px'; tip.innerHTML = '<b>' + s.name + '</b> (' + lv + '/' + s.max + ')' + (s.ex ? ' <i>KEYSTONE</i>' : '') + '<br>' + s.desc + '<br><small>Cost ' + s.cost + ' SP/level' + (why ? ' — ' + why : ' — click to learn') + '</small>'; }
        else tip.style.display = 'none';
      };
      cv.onmouseup = e => { drag = null; if (moved) return; const rc = cv.getBoundingClientRect(), mx = (e.clientX - rc.left) * cv.width / rc.width, my = (e.clientY - rc.top) * cv.height / rc.height; const h = this.skillHit.find(([px, py, r]) => Math.abs(mx - px) < r + 4 && Math.abs(my - py) < r + 4); if (h) { Net.send({ t: 'learn', id: h[3].id }); Sfx.click(); } };
      cv.onmouseleave = () => { drag = null; $('skillTip').style.display = 'none'; };
    }
  },
  p_ledger() {
    const d = this.ledgerData; if (!d) return '<h2>📒 Ledger</h2>Loading…';
    const rows = d.l.slice().sort((a, b) => b[1] - a[1]), total = rows.reduce((a, r) => a + r[1], 0) || 1;
    let h = '<h2>📒 Ledger <small>World reserve: ' + Math.max(0, d.r).toLocaleString('en-US') + ' / ' + BAL.reserve.toLocaleString('en-US') + ' blocks left</small></h2><table class="ledger"><tr><th>Miner</th><th>Blocks sold</th><th>Share</th><th>Gold from sales</th><th>Lifetime gold</th></tr>';
    for (const r of rows) h += '<tr><td>' + esc(r[0]) + '</td><td>' + r[1].toLocaleString('en-US') + '</td><td><span class="bar"><b style="width:' + (r[1] / total * 100) + '%"></b></span> ' + Math.round(r[1] / total * 100) + '%</td><td>🪙 ' + fmt(r[2]) + '</td><td>🪙 ' + fmt(r[4]) + '</td></tr>';
    h += '</table><h3>By block</h3><table class="ledger"><tr><th>Block</th>' + rows.map(r => '<th>' + esc(r[0]) + '</th>').join('') + '<th>Market</th></tr>';
    const ids = new Set(); for (const r of rows) for (const k in r[3]) ids.add(+k);
    for (const id of [...ids].sort((a, b) => a - b)) {
      const m = Client.market[id] ?? 1;
      h += '<tr><td><img class="ic" src="' + this.icon(id) + '"> ' + BLOCKS[id].name + '</td>' + rows.map(r => '<td>' + (r[3][id] || 0).toLocaleString('en-US') + '</td>').join('') + '<td style="color:' + (m < 0.8 ? '#f88' : m < 1 ? '#fd8' : '#8f8') + '">' + Math.round(m * 100) + '%</td></tr>';
    }
    return h + '</table><div class="tip">Market: every block type loses value as it\'s sold and recovers over time. Spread out over different blocks!</div>';
  },
  p_codex() {
    const C = Me.C; let h = '<h2>📖 Codex <small>' + C.codexN + ' entries · +' + (C.codexN * 2) + '% to all sales</small></h2><div class="codex">';
    for (const b of BLOCKS) if (b && b.value && !BARRIERS.includes(b.id) && b.id !== B.treasure && b.id !== B.meteor) h += '<div class="' + (C.codex[b.id] ? 'got' : '') + '" title="' + b.name + '"><img src="' + this.icon(b.id) + '"><small>' + (C.codex[b.id] ? b.name : '???') + '</small></div>';
    return h + '</div><div class="tip">Sell a block type for the first time to add it to your codex.</div>';
  },
  p_map() { return '<h2>🗺 Map <small>rings around home · the red beacon is the Heart</small></h2><canvas id="mapCv" width="640" height="640"></canvas>'; },
  drawMap() {
    const cv = $('mapCv'); if (!cv) return; const x = cv.getContext('2d'), W = cv.width, sc = W / 2 / 1600;
    x.fillStyle = '#000'; x.fillRect(0, 0, W, W);
    const cols = ['#5cb73a', '#2f6b3a', '#e6d28a', '#8a5aa8', '#e8f2fa', '#b8a0e8', '#2f5a2f', '#6a5a5a', '#3a1a5a'];
    for (let i = RINGS.length - 1; i >= 0; i--) { x.fillStyle = cols[i]; x.beginPath(); x.arc(W / 2, W / 2, (i < RINGS.length - 1 ? RINGS[i + 1].r : 1600) * sc, 0, 7); x.fill(); x.strokeStyle = '#000'; x.lineWidth = 2; x.stroke(); }
    x.font = '11px monospace'; x.fillStyle = '#000'; x.textAlign = 'center';
    for (let i = 0; i < RINGS.length; i++) { const r = i ? (RINGS[i].r + (RINGS[i + 1] ? RINGS[i + 1].r : 1600)) / 2 : 0; x.fillStyle = i >= 6 ? '#fff' : '#000'; x.fillText(RINGS[i].name, W / 2, W / 2 - r * sc + 4); }
    const pt = (px, pz, c, s) => { x.fillStyle = c; x.fillRect(W / 2 + px * sc - s / 2, W / 2 + pz * sc - s / 2, s, s); };
    pt(HEART_POS.x, HEART_POS.z, '#ff3366', 10); pt(0, 0, '#ffd34a', 8);
    for (const w of Client.ways) pt(w.x, w.z, '#7ff', 6);
    for (const A of R.avatars.values()) pt(A.x, A.z, '#fff', 6);
    pt(Me.x, Me.z, '#f00', 7);
  },
  p_ways() {
    let h = '<h2>🌀 Waystones</h2><div class="tip">Teleport to any waystone the team has placed. Buy them in the shop.</div><div class="grid">';
    Client.ways.forEach((w, i) => { h += '<div class="card"><div><b>' + esc(w.name) + '</b><br><small>by ' + esc(w.owner) + ' · ' + w.x + ', ' + w.z + '</small></div><button class="buy" data-act=\'{"t":"way","i":' + i + '}\'>Teleport</button></div>'; });
    return h + '</div>';
  },
  p_help() {
    return '<h2>❓ How to play</h2><div class="help">' +
      '<p><b>Mine</b> blocks (hold left mouse), carry them home and <b>sell</b> them at the Trader (right-click it) at spawn — follow the golden beam. Buy better <b>tools</b> to mine harder blocks faster.</p>' +
      '<p><b>Hand</b> mines dirt, grass, logs and leaves (slowly). <b>Axe</b>: wood. <b>Pickaxe</b>: stone & ores. <b>Shovel</b>: dirt, sand, gravel, snow, ash. <b>Chisel</b>: crystals, mushrooms, ice, fossils, flowers.</p>' +
      '<p>The world is made of <b>rings</b>. Between rings stand walls up to the sky that only one tool line can cut: Thornwood (Axe), Compacted Dune (Shovel), Basalt (Pickaxe), Crystal Thicket (Chisel)… Each player should specialise. Once someone cuts a tunnel, everyone can walk through.</p>' +
      '<p><b>World Reserve:</b> the world only holds so many blocks. Every block anyone sells counts down. When it reaches zero… well. There\'s also a red beam at the far edge of the world.</p>' +
      '<p><b>Automation:</b> buy a cart, lay rails from your mine to within 3 blocks of the Trader, place the cart on a rail (select it in the hotbar, right-click the rail) and right-click the cart to load your bag and send it. Aim at a cart to see whether its route reaches the Trader. Rails connect sideways and up or down one block, and turn corners by themselves. <b>Cart Lifts</b> are elevators: stack them in a column, and a cart rides from a rail beside (or on top of) one lift to a rail beside another. Shift+right-click picks a cart up; the rail under a cart can\'t be broken until you do. Auto-Drills placed next to the cart\'s rail feed it forever.</p>' +
      '<p><b>Keys:</b> WASD move · Space jump · Shift sprint · 1-9 / wheel hotbar · Right-click place/use · B shop · K skills · L ledger · C codex · M map · F waystones · V sell remotely (skill) · T / Enter chat · H help · Esc close / pause (mouse sensitivity slider is on the pause screen)</p>' +
      '<p><b>Surprises:</b> golden blocks, buried treasure, random events, team combos (mine at the same time as friends for bonus gold), market prices that drift…</p></div>';
  },

  // ---------- input ----------
  bind() {
    document.addEventListener('click', e => {
      const a = e.target.closest('[data-act]'); if (!a) return;
      const m = JSON.parse(a.dataset.act); Net.send(m); Sfx.click();
      if (m.t === 'way') this.close();
    });
    $('panelX').onclick = () => this.close();
    const chat = $('chatIn');
    chat.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.key === 'Enter') { const s = chat.value.trim(); if (s) Net.send({ t: 'chat', s }); chat.value = ''; chat.blur(); }
      if (e.key === 'Escape') { chat.value = ''; chat.blur(); }
    });
    chat.addEventListener('focus', () => { this.typing = true; chat.classList.add('on'); });
    chat.addEventListener('blur', () => { this.typing = false; chat.classList.remove('on'); });
  },
};
const LINE_DESC = { a: 'Logs, leaves, cactus, giant stems.', p: 'Stone, ores, obsidian.', s: 'Dirt, sand, gravel, clay, snow, ash.', c: 'Crystals, mushrooms, ice, fossils, flowers.' };

// ---------- procedural sound (WebAudio, no files) ----------
const Sfx = {
  ctx: null, vol: 0.35,
  ac() { if (!this.ctx) try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { } return this.ctx; },
  noise(dur, f, q, g, type = 'bandpass') {
    const c = this.ac(); if (!c) return; const n = c.sampleRate * dur, b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    const s = c.createBufferSource(); s.buffer = b; const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
    const gn = c.createGain(); gn.gain.value = g * this.vol; s.connect(fl).connect(gn).connect(c.destination); s.start();
  },
  tone(freq, dur, type = 'square', g = 0.15, when = 0, slide) {
    const c = this.ac(); if (!c) return; const o = c.createOscillator(), gn = c.createGain(), t = c.currentTime + when;
    o.type = type; o.frequency.setValueAtTime(freq, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    gn.gain.setValueAtTime(g * this.vol, t); gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
  },
  dig(tool, g) { const f = { a: 500, p: 1400, s: 300, c: 2600, h: 800 }[tool] || 800; this.noise(0.08, f * (0.85 + Math.random() * 0.3), 1.2, g); },
  place() { this.noise(0.07, 600, 1, 0.5); },
  coin() { this.tone(988, 0.08, 'square', 0.1); this.tone(1319, 0.25, 'square', 0.1, 0.08); },
  golden() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.18, 'triangle', 0.15, i * 0.07)); },
  level() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.2, 'square', 0.08, i * 0.09)); },
  event() { [392, 523, 659].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.12, i * 0.12)); },
  click() { this.tone(1200, 0.04, 'square', 0.05); },
  tp() { this.tone(300, 0.4, 'sine', 0.15, 0, 1200); },
  fuse() { this.noise(2.4, 4000, 0.5, 0.15, 'highpass'); },
  boom(dist) { const g = Math.max(0.05, 1 - (dist || 0) / 60); this.noise(1.2, 120, 0.7, 1.6 * g, 'lowpass'); this.tone(80, 0.8, 'sine', 0.4 * g, 0, 30); },
};
