'use strict';
// The ending. (Spoilers live here — don't read it if you want the surprise.)
const Ending = {
  on: false, t: 0, m: null, cv: null, x: null, parts: [], clicks: 0, gold: 0,

  start(m) {
    if (this.on) return;
    this.on = true; this.t = 0; this.m = m; this.parts = []; this.gold = 0; this.clicks = 0;
    UI.close(); document.exitPointerLock && document.exitPointerLock();
    this.cv = $('endCv'); this.cv.style.display = 'block'; this.x = this.cv.getContext('2d');
    this.resize(); addEventListener('resize', () => this.resize());
    this.camY = Me.y + EYE; R.shake = 3; Sfx.boom(0);
    UI.banner('THE LAST BLOCK', m.by + ' took it.');
    $('hud').style.opacity = 0; $('pause').style.display = 'none';
    this.music();
  },
  resize() { if (!this.cv) return; this.cv.width = innerWidth; this.cv.height = innerHeight; },
  music() { // a little descending-then-rising theme
    const N = [659, 587, 523, 494, 523, 587, 659, 784, 659, 523, 440, 392, 440, 523, 659, 880];
    N.forEach((f, i) => Sfx.tone(f, 0.5, 'triangle', 0.08, 1 + i * 0.45));
  },
  // camera control during the first act (called from the main loop instead of the player camera)
  camera(cam, dt) {
    const t = this.t;
    if (t < 4) { cam.position.set(Me.x, Me.y + EYE, Me.z); return; }
    const k = Math.min(1, (t - 4) / 9);
    this.camY += dt * (8 + k * k * 900);
    cam.position.set(Me.x, this.camY, Me.z); cam.rotation.set(-Math.PI / 2 * Math.min(1, (t - 4) / 2), 0, 0, 'YXZ');
    R.scene.fog.near = 100 + k * 600; R.scene.fog.far = 300 + k * 2000; cam.far = 5000; cam.updateProjectionMatrix();
    R.dist = Math.min(10, 6 + Math.floor(k * 4));
  },
  cube(cx, cy, s, a, cracks) { // pixel-art isometric grass block
    const x = this.x; x.save(); x.globalAlpha = a; x.translate(cx, cy);
    const P = (pts, c) => { x.fillStyle = c; x.beginPath(); x.moveTo(pts[0][0] * s, pts[0][1] * s); for (const p of pts) x.lineTo(p[0] * s, p[1] * s); x.closePath(); x.fill(); };
    P([[0, -1], [1, -0.5], [0, 0], [-1, -0.5]], '#5cb73a');
    P([[-1, -0.5], [0, 0], [0, 1.1], [-1, 0.6]], '#7a5230');
    P([[1, -0.5], [0, 0], [0, 1.1], [1, 0.6]], '#5e3e22');
    P([[-1, -0.5], [0, 0], [0, 0.22], [-1, -0.28]], '#4aa02e'); P([[1, -0.5], [0, 0], [0, 0.22], [1, -0.28]], '#3d8a26');
    // pixel speckles
    const r = rng(5); x.fillStyle = 'rgba(0,0,0,0.15)';
    for (let i = 0; i < 40; i++) { const u = r() * 2 - 1, v = r(); x.fillRect(u * s * 0.95, (-0.5 + v * 1.0 + Math.abs(u) * 0.5) * s * 0.9 + s * 0.15, s / 14, s / 14); }
    x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = Math.max(1, s / 40);
    for (let i = 0; i < cracks * 3; i++) { const a0 = r() * 6.28, l = s * (0.2 + r() * 0.5); x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(a0) * l, Math.sin(a0) * l * 0.8); x.stroke(); }
    x.restore();
  },
  cursor(px, py, down) { // a big chunky pixel hand
    const x = this.x, s = 6, H = ['..XX......', '.XWWX.....', '.XWWX.....', '.XWWXXX...', '.XWWXWWXX.', 'XXWWXWWXWX', 'XWWWWWWWWX', 'XWWWWWWWWX', '.XWWWWWWX.', '..XWWWWX..', '..XXXXXX..'];
    for (let j = 0; j < H.length; j++) for (let i = 0; i < H[j].length; i++) { const c = H[j][i]; if (c === '.') continue; x.fillStyle = c === 'X' ? '#000' : down ? '#ddd' : '#fff'; x.fillRect(px + i * s, py + j * s + (down ? 4 : 0), s, s); }
  },
  text(s, X, Y, size, col, align = 'center', a = 1) { const x = this.x; x.globalAlpha = a; x.font = 'bold ' + size + 'px "Courier New", monospace'; x.textAlign = align; x.fillStyle = '#000'; x.fillText(s, X + size / 10, Y + size / 10); x.fillStyle = col; x.fillText(s, X, Y); x.globalAlpha = 1; },
  frame(dt) {
    if (!this.on) return;
    this.t += dt; const t = this.t, x = this.x, W = this.cv.width, H = this.cv.height, cx = W / 2, cy = H / 2;
    x.clearRect(0, 0, W, H);
    if (t < 1.2) { x.fillStyle = 'rgba(255,255,255,' + (1 - t / 1.2) + ')'; x.fillRect(0, 0, W, H); return; }
    if (t < 13) { // the camera is flying away; darken the edges
      const a = Math.max(0, (t - 10) / 3); x.fillStyle = 'rgba(0,0,0,' + a + ')'; x.fillRect(0, 0, W, H);
      if (t > 5 && t < 10) this.text('…what were we even mining?', cx, H - 80, 22, '#fff', 'center', Math.min(1, (t - 5)) * Math.min(1, 10 - t));
      return;
    }
    // ACT II — it was a block all along
    x.fillStyle = '#1b1d26'; x.fillRect(0, 0, W, H);
    // a fake incremental game UI around it
    const ui = Math.min(1, (t - 13) / 2);
    x.globalAlpha = ui; x.fillStyle = '#2b2f3d'; x.fillRect(0, 0, W, 54); x.fillRect(W - 260, 54, 260, H - 54); x.globalAlpha = 1;
    this.text('🪙 ' + this.gold + ' gold', 20, 36, 24, '#ffd34a', 'left', ui);
    this.text('BLOCKCLICKER ∞', W / 2, 36, 22, '#9fb4ff', 'center', ui);
    this.text('UPGRADES', W - 130, 90, 18, '#fff', 'center', ui);
    const up = ['Better Cursor', 'Auto-Clicker', 'Bigger Universe', 'Hire Miners (4)'];
    up.forEach((s, i) => { x.globalAlpha = ui * (this.gold >= 1 && i === 2 ? 1 : 0.45); x.fillStyle = '#3a4054'; x.fillRect(W - 240, 110 + i * 64, 220, 52); this.text(s, W - 130, 133 + i * 64, 15, '#fff', 'center', x.globalAlpha); this.text('🪙 ' + [10, 50, 1, 1e6][i], W - 130, 152 + i * 64, 13, '#ffd34a', 'center', x.globalAlpha); });
    x.globalAlpha = 1;
    const bx = (W - 260) / 2, by = cy, size = Math.min(W, H) * 0.12;
    // the world (as a block) — your world
    if (t < 22) {
      const grow = Math.min(1, (t - 13) / 2.5), cracks = this.clicks;
      this.cube(bx, by, size * grow, 1, cracks);
      this.text('World #' + (World.seed % 100000), bx, by + size * 1.6, 16, '#aaa', 'center', grow);
      if (t > 14.5) {
        // the hand arrives and clicks three times
        const ht = t - 14.5, tx = bx - 10, ty = by - 20;
        const hx = ht < 2 ? W + 40 + (tx - W - 40) * Math.min(1, ht / 2) : tx, hy = ht < 2 ? H + 40 + (ty - H - 40) * Math.min(1, ht / 2) : ty;
        const ph = ht - 2, down = ph > 0 && (ph % 1.2) < 0.25;
        if (ph > 0 && Math.floor(ph / 1.2) + 1 > this.clicks && this.clicks < 3) { this.clicks++; Sfx.dig('p', 1); }
        if (this.clicks >= 3 && ph > 3.6 && !this.broke) { this.broke = true; this.gold = 1; Sfx.dig('s', 1.5); Sfx.coin(); for (let i = 0; i < 80; i++) this.parts.push({ x: bx, y: by, vx: (Math.random() - 0.5) * 600, vy: -Math.random() * 500, c: ['#5cb73a', '#7a5230', '#5e3e22'][i % 3], l: 1.5 }); this.popAt = t; }
        if (!this.broke) this.cursor(hx, hy, down); else this.cursor(tx + (t - this.popAt) * 60, ty - 40, false);
      }
    }
    for (const p of this.parts) { p.vy += 900 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.l -= dt; x.fillStyle = p.c; x.fillRect(p.x, p.y, 8, 8); }
    this.parts = this.parts.filter(p => p.l > 0);
    if (this.broke) {
      const pt = t - this.popAt;
      this.text('+1 World', bx, by - 40 - pt * 30, 34, '#ffd34a', 'center', Math.max(0, 1 - pt / 3));
      if (pt > 2.5) this.text('Only 1 gold? Meh.', bx, by + size * 2.2, 20, '#ccc', 'center', Math.min(1, (pt - 2.5)) * Math.max(0, Math.min(1, 7 - pt)));
      if (pt > 4.5 && pt < 7.5) { const s = Math.min(1, (pt - 4.5) / 0.6); this.cube(bx, by, size * s, 1, 0); this.text('World #' + ((World.seed + 1) % 100000), bx, by + size * 1.6, 16, '#aaa', 'center', s); }
      if (pt > 7.5) this.credits(pt - 7.5, W, H);
    }
  },
  credits(t, W, H) {
    const x = this.x, m = this.m;
    x.fillStyle = 'rgba(0,0,0,' + Math.min(0.92, t / 2) + ')'; x.fillRect(0, 0, W, H);
    const lines = [
      ['MINECREMENTAL', 54, '#ffd34a'], ['', 20], ['Your whole world sold for 1 gold.', 22, '#fff'], ['Somewhere, a much bigger miner is already clicking the next one.', 18, '#aaa'], ['', 30],
      ['— THE MINERS —', 24, '#9fb4ff'], ['', 10],
      ...m.st.sort((a, b) => (b[6] || 0) - (a[6] || 0)).flatMap(s => [[s[0], 28, '#fff'], ['Lv ' + s[4] + ' · ' + (s[6] || 0).toLocaleString('en-US') + ' blocks sold · ' + fmt(s[1]) + ' lifetime gold · ' + s[3] + ' codex · ' + fmtTime(s[5]) + ' played', 16, '#bbb'], ['', 14]]),
      ['', 20], ['The last block was taken by ' + m.by, 20, '#f9a'], ['World time: ' + fmtTime(m.time || 0), 16, '#aaa'], ['', 40],
      ['Thanks for playing.', 30, '#ffd34a'], ['', 16], ['(click anywhere to keep exploring)', 16, '#888'],
    ];
    let y = H + 40 - t * 55; const total = lines.length * 34;
    if (y + total < H * 0.75) y = H * 0.75 - total;
    for (const [s, size, c] of lines) { if (s) this.text(s, W / 2, y, size, c || '#fff'); y += size + 14; }
    if (!this.cv.onclick && t > 4) this.cv.onclick = () => this.stop();
  },
  stop() { this.on = false; this.cv.style.display = 'none'; this.cv.onclick = null; $('hud').style.opacity = 1; R.dist = 6; R.scene.fog.near = 40; R.scene.fog.far = R.dist * CH; UI.log('The world is spent — but you can keep building in it.', '#ffd34a'); },
};
