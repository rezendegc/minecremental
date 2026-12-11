'use strict';
// Title screen (save slots, host / continue / join), the frame loop and input.
const Main = {
  slot: +(localStorage.getItem('minecremental_slot') || 1),
  init() {
    $('ver').textContent = 'Version ' + GAME_VERSION + ' — host and friends must match.';
    $('name').value = localStorage.getItem('minecremental_name') || '';
    this.slots();
    $('btnHost').onclick = () => this.host(false);
    $('btnNew').onclick = () => { if (!localStorage.getItem(saveKeyFor(this.slot)) || confirm('Start a NEW world in slot ' + this.slot + '? The old one is overwritten.')) this.host(true); };
    $('btnJoin').onclick = () => this.join();
    $('btnExport').onclick = () => { const s = localStorage.getItem(saveKeyFor(this.slot)); if (!s) return alert('This slot is empty.'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s], { type: 'application/json' })); a.download = 'minecremental-slot' + this.slot + '.json'; a.click(); };
    $('btnImport').onclick = () => $('file').click();
    $('file').onchange = e => { const f = e.target.files[0]; if (!f) return; f.text().then(t => { try { JSON.parse(t); localStorage.setItem(saveKeyFor(this.slot), t); this.slots(); alert('Imported into slot ' + this.slot); } catch (_) { alert('Not a valid save file.'); } }); };
    $('code').addEventListener('keydown', e => { if (e.key === 'Enter') this.join(); });
    $('discBtn').onclick = () => location.reload();
  },
  slots() {
    let h = '';
    for (let i = 1; i <= 4; i++) {
      let info = 'empty'; const s = localStorage.getItem(saveKeyFor(i));
      if (s) try { const d = JSON.parse(s); info = Object.keys(d.chars).length + ' miners · ' + (d.reserve ?? '?').toLocaleString('en-US') + ' left · ' + new Date(d.updated).toLocaleDateString() + (d.ended ? ' · ENDED' : ''); } catch (_) { info = 'corrupt'; }
      h += '<div class="slotRow' + (i === this.slot ? ' on' : '') + '" data-slot="' + i + '"><b>Slot ' + i + '</b> <small>' + info + '</small></div>';
    }
    $('slots').innerHTML = h;
    for (const el of document.querySelectorAll('.slotRow')) el.onclick = () => { this.slot = +el.dataset.slot; localStorage.setItem('minecremental_slot', this.slot); this.slots(); };
    $('btnHost').textContent = localStorage.getItem(saveKeyFor(this.slot)) ? 'Continue & host' : 'Create world & host';
  },
  name() { const n = ($('name').value || '').trim().slice(0, 16) || 'Miner' + (Math.random() * 100 | 0); localStorage.setItem('minecremental_name', n); return n; },
  start() { R.init($('cv')); UI.bind(); this.input(); this.last = performance.now(); requestAnimationFrame(t => this.loop(t)); },
  host(fresh) {
    const name = this.name(); let save = null;
    if (!fresh) try { save = JSON.parse(localStorage.getItem(saveKeyFor(this.slot))); } catch (_) { }
    if (!save) save = newSave();
    Host.saveKey = saveKeyFor(this.slot);
    $('status').textContent = 'Starting world…';
    Host.init(save);
    const go = () => { this.start(); Host.join('host', name); startHostLoop(); Host.saveNow(); };
    Net.startHost(save.code || Net.randomCode(), (ok, why) => { if (!ok) { UI.log(why, '#fb8'); } go(); if (ok) UI.log('Room code: <b>' + Net.code + '</b> — friends join with it.', '#ffd34a', true); });
  },
  join() {
    const code = ($('code').value || '').trim().toUpperCase(); if (code.length < 4) return $('status').textContent = 'Enter the room code from your host.';
    const name = this.name(); $('status').textContent = 'Connecting to ' + code + '…';
    Net.join(code, (ok, why) => { if (!ok) { $('status').textContent = why; return; } this.start(); Net.send({ t: 'hello', name, v: GAME_VERSION }); });
  },

  // ---------- input ----------
  input() {
    const cv = $('cv');
    // raw (unaccelerated) mouse input avoids the browser's pointer-lock jumps; fall back where unsupported
    const lock = () => { try { const p = cv.requestPointerLock({ unadjustedMovement: true }); if (p && p.catch) p.catch(() => cv.requestPointerLock()); } catch (e) { cv.requestPointerLock(); } };
    cv.addEventListener('click', () => { if (!UI.panel && !Ending.on && document.pointerLockElement !== cv) lock(); });
    document.addEventListener('pointerlockchange', () => { Me.locked = document.pointerLockElement === cv; Me.lockAt = performance.now(); $('pause').style.display = Me.locked || UI.panel || Ending.on ? 'none' : 'flex'; });
    // mouse sensitivity (saved per browser)
    Me.sens = Math.max(0.2, Math.min(3, +localStorage.getItem('minecremental_sens') || 1));
    const sens = $('sens'), showSens = () => { $('sensVal').textContent = Me.sens.toFixed(2) + '×'; };
    sens.value = Me.sens; showSens();
    sens.addEventListener('input', () => { Me.sens = +sens.value; localStorage.setItem('minecremental_sens', Me.sens); showSens(); });
    $('sensRow').addEventListener('click', e => e.stopPropagation());
    // look; drop the bogus spikes some browsers send on fast flicks (one huge, often reversed, jump)
    let avg = 0;
    document.addEventListener('mousemove', e => {
      if (!Me.locked) return;
      const dx = e.movementX, dy = e.movementY, m = Math.abs(dx) + Math.abs(dy);
      if (performance.now() - (Me.lockAt || 0) < 80) return;      // first events after locking are often garbage
      const spike = m > 300 && m > 6 * (avg + 20);               // far larger than recent movement
      avg = spike ? avg * 0.5 + m * 0.5 : avg * 0.7 + m * 0.3;     // a real fast flick passes from its 2nd event on
      if (spike) return;
      const k = 0.0025 * Me.sens;
      Me.yaw += dx * k; Me.pitch = Math.max(-1.55, Math.min(1.55, Me.pitch - dy * k));
    });
    cv.addEventListener('mousedown', e => { if (!Me.locked) return; if (e.button === 0) Me.mouse.l = true; if (e.button === 2) rightClick(e.shiftKey); });
    addEventListener('mouseup', e => { if (e.button === 0) Me.mouse.l = false; });
    cv.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('wheel', e => { if (!Me.locked || !Me.hotList.length) return; Me.hot = (Me.hot + (e.deltaY > 0 ? 1 : -1) + Me.hotList.length) % Me.hotList.length; UI.refresh(); });
    addEventListener('keydown', e => {
      if (UI.typing) return;
      Me.keys[e.code] = true;
      const k = e.code;
      if (k.startsWith('Digit')) { const i = +k.slice(5) - 1; if (i >= 0 && i < 9) { Me.hot = i; UI.refresh(); } }
      const P = { KeyB: 'shop', KeyK: 'skills', KeyL: 'ledger', KeyM: 'map', KeyF: 'ways', KeyH: 'help', KeyC: 'codex' }[k];
      if (P) { UI.open(P); e.preventDefault(); }
      if (k === 'Escape' && UI.panel) UI.close();
      if (k === 'KeyV') Net.send({ t: 'sell', remote: 1 });
      if (k === 'KeyT' || k === 'Enter') { e.preventDefault(); document.exitPointerLock && document.exitPointerLock(); $('chatIn').focus(); }
      if (k === 'Tab') e.preventDefault();
    });
    addEventListener('keyup', e => { Me.keys[e.code] = false; });
    addEventListener('blur', () => { Me.keys = {}; Me.mouse.l = false; });
    $('pause').onclick = () => lock();
  },
  loop(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000); this.last = now;
    requestAnimationFrame(t => this.loop(t));
    if (!Me.ready) return;
    if (!Ending.on) playerStep(dt);
    interactStep(dt);
    const cam = R.camera;
    if (Ending.on) { Ending.camera(cam, dt); Ending.frame(dt); }
    else { cam.position.set(Me.x, Me.y + EYE, Me.z); cam.rotation.set(Me.pitch, -Me.yaw, 0, 'YXZ'); }
    R.stream(Me.x, Me.z);
    R.frame(dt, Me);
    this.hudAcc = (this.hudAcc || 0) + dt; if (this.hudAcc > 0.2) { this.hudAcc = 0; UI.hud(dt); }
    // fps meter
    this.fc = (this.fc || 0) + 1; this.ft = (this.ft || 0) + dt; if (this.ft > 1) { $('fps').textContent = this.fc + ' fps'; this.fc = 0; this.ft = 0; }
  },
};
addEventListener('load', () => Main.init());
