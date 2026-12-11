'use strict';
// Three.js renderer: chunk meshes (face culling + baked ambient occlusion), avatars, carts, particles, sky.
const R = {
  scene: null, camera: null, renderer: null, atlas: null, tex: null, mats: null,
  meshes: new Map(), dirty: new Set(), dist: 6, avatars: new Map(), carts: new Map(), parts: [], fuses: [],
  shake: 0, dayT: 0.3, tileColor: [],

  init(canvas) {
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    r.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5)); r.setSize(innerWidth, innerHeight, false);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.08, 1200);
    this.scene.fog = new THREE.Fog(0xbfe0ff, 40, this.dist * CH);
    this.atlas = makeAtlas();
    const t = this.tex = new THREE.CanvasTexture(this.atlas.canvas);
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
    if ('colorSpace' in t) t.colorSpace = THREE.SRGBColorSpace;
    this.mats = {
      solid: new THREE.MeshBasicMaterial({ map: t, vertexColors: true }),
      cut: new THREE.MeshBasicMaterial({ map: t, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }),
    };
    // average colour per tile (for particles)
    const ctx = this.atlas.canvas.getContext('2d');
    for (const name of TEX_NAMES) {
      const i = this.atlas.index[name], d = ctx.getImageData((i % 16) * 16, Math.floor(i / 16) * 16, 16, 16).data;
      let rr = 0, g = 0, b = 0, n = 0; for (let k = 0; k < d.length; k += 4) if (d[k + 3] > 100) { rr += d[k]; g += d[k + 1]; b += d[k + 2]; n++; }
      this.tileColor[i] = n ? new THREE.Color(rr / n / 255, g / n / 255, b / n / 255) : new THREE.Color(1, 1, 1);
    }
    // crack overlay + selection box
    this.crackTex = [];
    for (let i = 0; i < 10; i++) { const c = document.createElement('canvas'); c.width = c.height = 16; const j = this.atlas.index['crack' + i]; c.getContext('2d').drawImage(this.atlas.canvas, (j % 16) * 16, Math.floor(j / 16) * 16, 16, 16, 0, 0, 16, 16); const tx = new THREE.CanvasTexture(c); tx.magFilter = tx.minFilter = THREE.NearestFilter; tx.generateMipmaps = false; this.crackTex.push(tx); }
    this.xrayInit();
    this.crack = new THREE.Mesh(new THREE.BoxGeometry(1.004, 1.004, 1.004), new THREE.MeshBasicMaterial({ map: this.crackTex[0], transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    this.crack.visible = false; this.scene.add(this.crack);
    this.sel = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.005, 1.005, 1.005)), new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.6 }));
    this.sel.visible = false; this.scene.add(this.sel);
    this.makeSky();
    this.makeBeacon();
    // particles
    this.pGeo = new THREE.BufferGeometry(); this.pMax = 1500;
    this.pPos = new Float32Array(this.pMax * 3); this.pCol = new Float32Array(this.pMax * 3);
    this.pGeo.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3)); this.pGeo.setAttribute('color', new THREE.BufferAttribute(this.pCol, 3));
    this.pts = new THREE.Points(this.pGeo, new THREE.PointsMaterial({ size: 0.12, vertexColors: true })); this.pts.frustumCulled = false; this.scene.add(this.pts);
    World.onChange = (cx, cz) => { if (this.meshes.has(cx + ',' + cz)) this.dirty.add(cx + ',' + cz); };
    addEventListener('resize', () => { r.setSize(innerWidth, innerHeight, false); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); });
  },
  makeSky() {
    // gradient dome: zenith = sky colour, horizon = fog colour (so fogged terrain melts into it)
    const dg = new THREE.SphereGeometry(800, 24, 12), dc = new Float32Array(dg.attributes.position.count * 3);
    dg.setAttribute('color', new THREE.BufferAttribute(dc, 3));
    this.dome = new THREE.Mesh(dg, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    this.dome.renderOrder = -10; this.scene.add(this.dome);
    const sGeo = new THREE.BufferGeometry(), n = 900, p = new Float32Array(n * 3), rnd = rng(7);
    for (let i = 0; i < n; i++) { const u = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - u * u); p[i * 3] = Math.cos(a) * s * 500; p[i * 3 + 1] = Math.abs(u) * 500; p[i * 3 + 2] = Math.sin(a) * s * 500; }
    sGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.stars = new THREE.Points(sGeo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: false, fog: false, transparent: true, opacity: 0 }));
    this.scene.add(this.stars);
    this.sun = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshBasicMaterial({ color: 0xfff3a0, fog: false }));
    this.moon = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshBasicMaterial({ color: 0xdde4ff, fog: false }));
    this.scene.add(this.sun, this.moon);
    // blocky clouds
    const cg = new THREE.Group(), cm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, fog: false }), cr = rng(3);
    for (let i = 0; i < 70; i++) { const w = 8 + cr() * 24, d = 8 + cr() * 18, m = new THREE.Mesh(new THREE.BoxGeometry(w, 3, d), cm); m.position.set((cr() - 0.5) * 900, 92, (cr() - 0.5) * 900); cg.add(m); }
    this.clouds = cg; this.scene.add(cg);
  },
  makeBeacon() {
    const g = new THREE.BoxGeometry(1.2, 600, 1.2);
    this.beacon = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xff3366, transparent: true, opacity: 0.55, fog: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.beacon.position.set(HEART_POS.x + 0.5, 330, HEART_POS.z + 0.5); this.scene.add(this.beacon);
    this.homeBeacon = new THREE.Mesh(new THREE.BoxGeometry(0.6, 300, 0.6), new THREE.MeshBasicMaterial({ color: 0xffd34a, transparent: true, opacity: 0.35, fog: false, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.homeBeacon.position.set(TRADER.x + 0.5, 176, TRADER.z + 0.5); this.scene.add(this.homeBeacon);
  },

  // ---------- chunk meshing ----------
  tileUV(name) { const i = this.atlas.index[name] ?? 0, s = 1 / 16, rows = this.atlas.canvas.height / 16; return [(i % 16) * s, 1 - (Math.floor(i / 16) + 1) / rows, (i % 16 + 1) * s, 1 - Math.floor(i / 16) / rows]; },
  buildChunk(cx, cz) {
    const k = cx + ',' + cz, a = World.chunk(cx, cz);
    // make sure the 4 neighbours exist so edge faces cull correctly
    World.chunk(cx + 1, cz); World.chunk(cx - 1, cz); World.chunk(cx, cz + 1); World.chunk(cx, cz - 1);
    const x0 = cx * CH, z0 = cz * CH;
    const O = { p: [], u: [], c: [], i: [] }, T = { p: [], u: [], c: [], i: [] };
    const get = (x, y, z) => { if (y < 0) return 1; if (y >= WORLD_H) return 0; const lx = x - x0, lz = z - z0; if (lx >= 0 && lx < CH && lz >= 0 && lz < CH) return a[(y * CH + lz) * CH + lx]; return World.get(x, y, z); };
    const opq = id => id && BLOCKS[id].solid && !BLOCKS[id].trans ? 1 : 0;
    const uvc = this.uvCache || (this.uvCache = {});
    const uv = n => uvc[n] || (uvc[n] = this.tileUV(n));
    for (let y = 0; y < WORLD_H; y++) for (let lz = 0; lz < CH; lz++) for (let lx = 0; lx < CH; lx++) {
      const id = a[(y * CH + lz) * CH + lx]; if (!id) continue;
      const b = BLOCKS[id], x = x0 + lx, z = z0 + lz, M = b.trans || b.rail || b.lift ? T : O;
      if (b.plant) { this.cross(M, x, y, z, uv(b.tex[1])); continue; }
      if (b.rail) { this.rail(M, x, y, z, uv, get); continue; }
      for (let f = 0; f < 6; f++) {
        const [dx, dy, dz] = FACES[f].n, nb = get(x + dx, y + dy, z + dz);
        if (nb && (opq(nb) || (nb === id && b.trans))) continue;
        const t = uv(f === 2 ? b.tex[0] : f === 3 ? b.tex[2] : b.tex[1]);
        this.face(M, f, x, y, z, t, b.glow, get);
      }
    }
    const old = this.meshes.get(k);
    if (old) { for (const m of old) { this.scene.remove(m); m.geometry.dispose(); } }
    const ms = [];
    for (const [D, mat] of [[O, this.mats.solid], [T, this.mats.cut]]) {
      if (!D.i.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(D.p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(D.u, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(D.c, 3));
      g.setIndex(D.i); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); this.scene.add(m); ms.push(m);
    }
    this.meshes.set(k, ms);
  },
  face(M, f, x, y, z, t, glow, get) {
    const F = FACES[f], base = M.p.length / 3, shade = F.s;
    const solid = (X, Y, Z) => { const id = get(X, Y, Z); return id && BLOCKS[id].solid && !BLOCKS[id].trans ? 1 : 0; };
    const ao = [];
    for (let v = 0; v < 4; v++) {
      const c = F.v[v];
      M.p.push(x + c[0], y + c[1], z + c[2]);
      let l = shade;
      if (!glow) { // classic voxel AO: two side neighbours and the corner, in the layer the face looks into
        const [s1, s2, cc] = F.ao[v];
        const a1 = solid(x + s1[0], y + s1[1], z + s1[2]), a2 = solid(x + s2[0], y + s2[1], z + s2[2]), a3 = solid(x + cc[0], y + cc[1], z + cc[2]);
        const o = a1 && a2 ? 3 : a1 + a2 + a3; ao.push(o); l *= 1 - o * 0.18;
      } else { l = 1; ao.push(0); }
      M.c.push(l, l, l);
    }
    M.u.push(t[0], t[1], t[2], t[1], t[2], t[3], t[0], t[3]);
    // flip quad diagonal to avoid AO anisotropy
    if (ao[0] + ao[2] > ao[1] + ao[3]) M.i.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
    else M.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  },
  cross(M, x, y, z, t) {
    for (const [ax, az, bx, bz] of [[0.15, 0.15, 0.85, 0.85], [0.15, 0.85, 0.85, 0.15]]) {
      const base = M.p.length / 3;
      M.p.push(x + ax, y, z + az, x + bx, y, z + bz, x + bx, y + 1, z + bz, x + ax, y + 1, z + az);
      M.u.push(t[0], t[1], t[2], t[1], t[2], t[3], t[0], t[3]); M.c.push(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
      M.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  },
  // rail shape from its neighbours: straight, curve or ramp (a rail one block up in a straight direction)
  rail(M, x, y, z, uv, get) {
    const isR = id => id && (BLOCKS[id].rail || BLOCKS[id].lift);
    // N, E, S, W
    const D = [[0, -1], [1, 0], [0, 1], [-1, 0]], c = [0, 0, 0, 0], up = [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      const [dx, dz] = D[i];
      if (isR(get(x + dx, y, z + dz))) c[i] = 1;
      else if (isR(get(x + dx, y + 1, z + dz))) c[i] = up[i] = 1;
      else if (isR(get(x + dx, y - 1, z + dz))) c[i] = 1;
    }
    const ns = c[0] || c[2], ew = c[1] || c[3];
    // curves: texture joins image-bottom + image-right; rotation k puts them at (S,E) (W,S) (N,W) (E,N)
    if (ns && ew && !(c[0] && c[2]) && !(c[1] && c[3])) {
      const k = c[2] && c[1] ? 0 : c[3] && c[2] ? 1 : c[0] && c[3] ? 2 : 3;
      return this.flat(M, x, y, z, uv('rail_curve'), k);
    }
    // straight: along z unless only east/west neighbours (or a full east-west line)
    const alongX = ew && !(c[0] && c[2]) && (!ns || (c[1] && c[3]));
    const lift = alongX ? (up[1] ? 1 : up[3] ? 3 : -1) : (up[0] ? 0 : up[2] ? 2 : -1);
    this.flat(M, x, y, z, uv('rail'), alongX ? 1 : 0, lift);
  },
  // flat quad on top of a cell; k = quarter turns of the texture; rise = side (0 N,1 E,2 S,3 W) raised one block (ramp)
  flat(M, x, y, z, t, k = 0, rise = -1) {
    const base = M.p.length / 3, h = y + 0.06;
    // vertices: SW, SE, NE, NW
    const hs = [h, h, h, h], side = [[2, 3], [1, 2], [0, 1], [0, 3]];
    if (rise >= 0) for (const v of side[rise]) hs[v] += 1;
    M.p.push(x, hs[0], z + 1, x + 1, hs[1], z + 1, x + 1, hs[2], z, x, hs[3], z);
    const C = [[t[0], t[1]], [t[2], t[1]], [t[2], t[3]], [t[0], t[3]]];
    for (let i = 0; i < 4; i++) M.u.push(...C[(i + k) % 4]);
    M.c.push(1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1);
    M.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  },
  // load / unload chunks around the camera, a few per frame (closest first)
  stream(px, pz) {
    const pcx = Math.floor(px / CH), pcz = Math.floor(pz / CH), D = this.dist;
    let built = 0;
    for (const k of this.dirty) { const [a, b] = k.split(',').map(Number); this.buildChunk(a, b); this.dirty.delete(k); if (++built >= 4) break; }
    const want = [];
    for (let dz = -D; dz <= D; dz++) for (let dx = -D; dx <= D; dx++) { if (dx * dx + dz * dz > D * D + 1) continue; const k = (pcx + dx) + ',' + (pcz + dz); if (!this.meshes.has(k)) want.push([dx * dx + dz * dz, pcx + dx, pcz + dz]); }
    want.sort((a, b) => a[0] - b[0]);
    const t0 = performance.now();
    for (const [, a, b] of want) { this.buildChunk(a, b); if (performance.now() - t0 > 9) break; }
    for (const [k, ms] of this.meshes) {
      const [a, b] = k.split(',').map(Number);
      if ((a - pcx) ** 2 + (b - pcz) ** 2 > (D + 2) ** 2) { for (const m of ms) { this.scene.remove(m); m.geometry.dispose(); } this.meshes.delete(k); }
    }
  },
  clearChunks() { for (const ms of this.meshes.values()) for (const m of ms) { this.scene.remove(m); m.geometry.dispose(); } this.meshes.clear(); this.dirty.clear(); },

  // ---------- avatars ----------
  avatar(num, name) {
    let A = this.avatars.get(num); if (A) return A;
    const col = new THREE.Color().setHSL((num * 0.27) % 1, 0.6, 0.5), skin = 0xe0b08a;
    const g = new THREE.Group(), box = (w, h, d, c, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); g.add(m); return m; };
    const head = box(0.5, 0.5, 0.5, skin, 0, 1.55, 0);
    box(0.08, 0.08, 0.02, 0x222222, -0.11, 1.58, -0.26); box(0.08, 0.08, 0.02, 0x222222, 0.11, 1.58, -0.26);
    box(0.52, 0.16, 0.52, col.clone().multiplyScalar(0.6), 0, 1.78, 0); // hat
    box(0.5, 0.7, 0.28, col, 0, 0.95, 0);
    const armL = box(0.2, 0.7, 0.2, col.clone().multiplyScalar(0.8), -0.35, 0.95, 0), armR = box(0.2, 0.7, 0.2, col.clone().multiplyScalar(0.8), 0.35, 0.95, 0);
    const legL = box(0.22, 0.6, 0.24, 0x2b3a67, -0.12, 0.3, 0), legR = box(0.22, 0.6, 0.24, 0x2b3a67, 0.12, 0.3, 0);
    const tool = box(0.08, 0.5, 0.08, 0x8b5a2b, 0.35, 0.7, -0.25);
    // name tag
    const c = document.createElement('canvas'); c.width = 256; c.height = 48; const x = c.getContext('2d');
    x.fillStyle = 'rgba(0,0,0,0.45)'; x.fillRect(0, 0, 256, 48); x.font = 'bold 30px monospace'; x.fillStyle = '#fff'; x.textAlign = 'center'; x.fillText(name, 128, 34);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false })); tag.scale.set(1.6, 0.3, 1); tag.position.y = 2.2; g.add(tag);
    this.scene.add(g);
    A = { g, head, armL, armR, legL, legR, tool, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, yaw: 0, pitch: 0, walk: 0, name };
    this.avatars.set(num, A); return A;
  },
  removeAvatar(num) { const A = this.avatars.get(num); if (A) { this.scene.remove(A.g); this.avatars.delete(num); } },

  // ---------- carts ----------
  cartMesh() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 0.9), new THREE.MeshBasicMaterial({ color: 0x5a5f66 })); body.position.y = 0.35; g.add(body);
    const inner = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.42, 0.75), new THREE.MeshBasicMaterial({ color: 0x2a2d31 })); inner.position.y = 0.45; g.add(inner);
    const load = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.3, 0.7), new THREE.MeshBasicMaterial({ color: 0x9a7b4f })); load.position.y = 0.55; g.add(load); g.userData.load = load;
    for (const [x, z] of [[-0.35, -0.3], [0.35, -0.3], [-0.35, 0.3], [0.35, 0.3]]) { const w = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, 0.22), new THREE.MeshBasicMaterial({ color: 0x222222 })); w.position.set(x * 1.3, 0.12, z); g.add(w); }
    this.scene.add(g); return g;
  },
  setCarts(list) {
    const ids = new Set();
    for (const [id, owner, x, y, z, moving, n] of list) {
      ids.add(id); let c = this.carts.get(id);
      if (!c) { c = { id, g: this.cartMesh(), owner, home: [x, y, z], pts: null, T: 0, t: 0, dir: 0 }; this.carts.set(id, c); }
      c.owner = owner; c.home = [x, y, z]; c.n = n; if (!moving) { c.pts = null; c.dir = 0; }
    }
    for (const [id, c] of this.carts) if (!ids.has(id)) { this.scene.remove(c.g); this.carts.delete(id); }
  },
  cartAt(c) { // position along the corner path
    if (!c.pts || !c.dir) return c.home.map((v, i) => v + (i === 1 ? 0 : 0.5));
    let f = Math.min(1, c.t / c.T); if (c.dir < 0) f = 1 - f;
    const P = c.pts; let total = 0; const seg = [];
    for (let i = 1; i < P.length; i++) { const d = Math.abs(P[i][0] - P[i - 1][0]) + Math.abs(P[i][1] - P[i - 1][1]) + Math.abs(P[i][2] - P[i - 1][2]); seg.push(d); total += d; }
    let want = f * total;
    for (let i = 0; i < seg.length; i++) { if (want <= seg[i] || i === seg.length - 1) { const u = seg[i] ? Math.min(1, want / seg[i]) : 0, a = P[i], b = P[i + 1]; return [a[0] + (b[0] - a[0]) * u + 0.5, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u + 0.5]; } want -= seg[i]; }
    return [P[0][0] + 0.5, P[0][1], P[0][2] + 0.5];
  },

  // ---------- particles & effects ----------
  burst(x, y, z, bid, n = 14) {
    const b = BLOCKS[bid]; if (!b) return; const col = this.tileColor[this.atlas.index[b.tex[1]]] || new THREE.Color(1, 1, 1);
    for (let i = 0; i < n; i++) this.parts.push({ x: x + Math.random(), y: y + Math.random(), z: z + Math.random(), vx: (Math.random() - 0.5) * 4, vy: Math.random() * 4, vz: (Math.random() - 0.5) * 4, life: 0.6 + Math.random() * 0.5, c: col });
  },
  sparkle(x, y, z, color, n = 30, spd = 5) { const c = new THREE.Color(color); for (let i = 0; i < n; i++) this.parts.push({ x, y, z, vx: (Math.random() - 0.5) * spd, vy: Math.random() * spd, vz: (Math.random() - 0.5) * spd, life: 0.8 + Math.random() * 0.7, c, g: 0.3 }); },
  boom(x, y, z, r) {
    this.shake = 0.6;
    const c1 = new THREE.Color(0xffaa33), c2 = new THREE.Color(0x555555);
    for (let i = 0; i < 160; i++) { const a = Math.random() * 6.28, u = Math.random() * 2 - 1, s = 3 + Math.random() * 8, q = Math.sqrt(1 - u * u); this.parts.push({ x: x + 0.5, y: y + 0.5, z: z + 0.5, vx: Math.cos(a) * q * s, vy: u * s + 2, vz: Math.sin(a) * q * s, life: 0.5 + Math.random() * 0.8, c: Math.random() < 0.5 ? c1 : c2 }); }
  },
  updateParts(dt) {
    let n = 0;
    for (const p of this.parts) { p.life -= dt; p.vy -= 12 * (p.g ?? 1) * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; }
    this.parts = this.parts.filter(p => p.life > 0);
    if (this.parts.length > this.pMax) this.parts.splice(0, this.parts.length - this.pMax);
    for (const p of this.parts) { this.pPos[n * 3] = p.x; this.pPos[n * 3 + 1] = p.y; this.pPos[n * 3 + 2] = p.z; this.pCol[n * 3] = p.c.r; this.pCol[n * 3 + 1] = p.c.g; this.pCol[n * 3 + 2] = p.c.b; n++; }
    this.pGeo.setDrawRange(0, n); this.pGeo.attributes.position.needsUpdate = true; this.pGeo.attributes.color.needsUpdate = true;
  },
  fuse(x, y, z, d) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(1.02, 1.02, 1.02), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
    m.position.set(x + 0.5, y + 0.5, z + 0.5); this.scene.add(m); this.fuses.push({ m, t: d });
  },

  // ---------- frame ----------
  // ---------- x-ray (Prospector's Eye: ores; Resonance: chisel blocks) ----------
  // Client-side only: the world is deterministic, so each client scans its own copy (no network).
  xrayInit() {
    const geo = new THREE.BoxGeometry(0.62, 0.62, 0.62);
    const mat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.6, depthTest: false, depthWrite: false, fog: false });
    this.xray = new THREE.InstancedMesh(geo, mat, 1500); this.xray.renderOrder = 999; this.xray.count = 0; this.xray.frustumCulled = false;
    this.xray.setColorAt(0, new THREE.Color(1, 1, 1)); this.scene.add(this.xray);
    this.xrayT = 0; this.xrayAt = null;
    // marker colour per block: the most saturated pixel of its texture (the ore speck, not the stone around it)
    const ctx = this.atlas.canvas.getContext('2d'); this.xrayCol = {};
    // ores, and chisel blocks worth finding (not the cheap surface flowers and mushrooms)
    const want = id => { const b = BLOCKS[id]; return b && b.value > 0 && (ORE_SET.has(id) || (b.tool === 'c' && !(b.plant && b.value < 20))); };
    for (const b of BLOCKS) if (b && want(b.id)) {
      const name = b.tex[1] || b.tex[0], i = this.atlas.index[name]; if (i === undefined) continue;
      const d = ctx.getImageData((i % 16) * 16, Math.floor(i / 16) * 16, 16, 16).data; let best = 0, col = new THREE.Color(1, 1, 0.6);
      for (let k = 0; k < d.length; k += 4) { if (d[k + 3] < 100) continue; const c = new THREE.Color(d[k] / 255, d[k + 1] / 255, d[k + 2] / 255), hsl = {}; c.getHSL(hsl); const s = hsl.l > 0.15 && hsl.l < 0.8 ? hsl.s + 0.01 : 0; if (s > best) { best = s; col = c; } }
      { const hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h, Math.min(1, hsl.s * 1.3), Math.max(0.5, Math.min(0.7, hsl.l))); }   // bright enough to read through walls
      this.xrayCol[b.id] = col;
    }
  },
  xrayStep(dt, me) {
    if (!this.xray) return;
    const st = me && me.C ? skillStats(me.C.skills) : {}, rOre = st.xray || 0, rCh = st.cxray || 0;
    if (!rOre && !rCh) { this.xray.count = 0; return; }
    this.xray.material.opacity = 0.75 + 0.15 * Math.sin(performance.now() / 300);
    this.xrayT -= dt;
    const px = Math.floor(me.x), py = Math.floor(me.y + 1), pz = Math.floor(me.z), a = this.xrayAt;
    const moved = !a || Math.abs(a[0] - px) + Math.abs(a[1] - py) + Math.abs(a[2] - pz) >= 2;
    if (this.xrayT > 0 && !moved) return;
    this.xrayT = 1; this.xrayAt = [px, py, pz];
    const R = Math.max(rOre, rCh), found = [];
    for (let y = Math.max(0, py - R); y <= Math.min(WORLD_H - 1, py + R); y++) for (let z = pz - R; z <= pz + R; z++) for (let x = px - R; x <= px + R; x++) {
      const id = World.get(x, y, z); if (!id || !this.xrayCol[id]) continue;
      const d2 = (x - px) ** 2 + (y - py) ** 2 + (z - pz) ** 2, r = ORE_SET.has(id) ? rOre : rCh;
      if (d2 <= r * r) found.push([d2, x, y, z, id]);
    }
    found.sort((p, q) => p[0] - q[0]);
    const n = Math.min(found.length, 1500), m = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { const [, x, y, z, id] = found[i]; m.makeTranslation(x + 0.5, y + 0.5, z + 0.5); this.xray.setMatrixAt(i, m); this.xray.setColorAt(i, this.xrayCol[id]); }
    this.xray.count = n; this.xray.instanceMatrix.needsUpdate = true; if (this.xray.instanceColor) this.xray.instanceColor.needsUpdate = true;
  },
  frame(dt, me) {
    this.xrayStep(dt, me);
    const cam = this.camera;
    // sky colour follows the ring you're in, darkened at night
    this.dayT = (this.dayT + dt / 600) % 1;
    const ring = me ? ringAt(Math.floor(me.x), Math.floor(me.z), World.seed).ring : 0, info = RINGS[ring];
    const sunA = this.dayT * Math.PI * 2, sunH = Math.sin(sunA), day = Math.max(0.25, Math.min(1, 0.55 + sunH * 0.9));
    const sky = new THREE.Color(info.sky).multiplyScalar(day), fog = new THREE.Color(info.fog).multiplyScalar(day);
    if (!this.skyCol) this.skyCol = sky.clone(); this.skyCol.lerp(sky, Math.min(1, dt * 1.5));
    if (!this.fogCol) this.fogCol = fog.clone(); this.fogCol.lerp(fog, Math.min(1, dt * 1.5));
    this.scene.fog.color.copy(this.fogCol);
    this.scene.background = this.fogCol;
    { const p = this.dome.geometry.attributes.position, c = this.dome.geometry.attributes.color; for (let i = 0; i < p.count; i++) { const h = Math.max(0, p.getY(i) / 800), k = Math.min(1, h * 2.2); c.setXYZ(i, this.fogCol.r + (this.skyCol.r - this.fogCol.r) * k, this.fogCol.g + (this.skyCol.g - this.fogCol.g) * k, this.fogCol.b + (this.skyCol.b - this.fogCol.b) * k); } c.needsUpdate = true; this.dome.position.copy(this.camera.position); }
    const lum = 0.35 + 0.65 * day; this.mats.solid.color.setScalar(lum); this.mats.cut.color.setScalar(lum);
    this.stars.material.opacity = Math.max(0, 0.9 - day * 1.2);
    const cp = cam.position;
    this.stars.position.copy(cp); this.sun.position.set(cp.x + Math.cos(sunA) * 400, cp.y + Math.sin(sunA) * 400, cp.z); this.sun.lookAt(cp);
    this.moon.position.set(cp.x - Math.cos(sunA) * 400, cp.y - Math.sin(sunA) * 400, cp.z); this.moon.lookAt(cp);
    this.clouds.position.x = (performance.now() / 1000 * 1.2) % 300; this.clouds.position.z = 0;
    this.beacon.material.opacity = 0.35 + Math.sin(performance.now() / 300) * 0.15; this.beacon.visible = World.sealsLeft >= 0;
    // avatars
    for (const A of this.avatars.values()) {
      const k = Math.min(1, dt * 10), mv = Math.hypot(A.tx - A.x, A.tz - A.z);
      A.x += (A.tx - A.x) * k; A.y += (A.ty - A.y) * k; A.z += (A.tz - A.z) * k;
      A.g.position.set(A.x, A.y, A.z); A.g.rotation.y = -A.yaw; A.head.rotation.x = -A.pitch;
      A.walk += mv * 8; const sw = Math.sin(A.walk) * Math.min(1, mv * 6) * 0.7;
      A.legL.rotation.x = sw; A.legR.rotation.x = -sw; A.armL.rotation.x = -sw;
      A.armR.rotation.x = A.mining > 0 ? Math.sin(performance.now() / 70) * 0.8 - 0.8 : sw; A.mining = Math.max(0, (A.mining || 0) - dt);
    }
    // carts
    for (const c of this.carts.values()) {
      if (c.dir) c.t = Math.min(c.T, c.t + dt);
      const p = this.cartAt(c); c.g.position.set(p[0], p[1], p[2]); c.g.userData.load.visible = (c.n || 0) > 0 && c.dir >= 0;
    }
    for (const f of this.fuses) { f.t -= dt; f.m.material.opacity = (Math.sin(f.t * 18) > 0 ? 0.55 : 0); if (f.t <= 0) { this.scene.remove(f.m); } }
    this.fuses = this.fuses.filter(f => f.t > 0);
    this.updateParts(dt);
    if (this.shake > 0) { this.shake -= dt; cam.position.x += (Math.random() - 0.5) * this.shake * 0.4; cam.position.y += (Math.random() - 0.5) * this.shake * 0.4; }
    this.renderer.render(this.scene, cam);
  },
};
// faces: 0 +x, 1 -x, 2 +y (top), 3 -y (bottom), 4 +z, 5 -z. v: corner offsets (CCW from outside). s: directional shade.
const FACES = (() => {
  const F = [
    { n: [1, 0, 0], v: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], s: 0.8 },
    { n: [-1, 0, 0], v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], s: 0.8 },
    { n: [0, 1, 0], v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]], s: 1.0 },
    { n: [0, -1, 0], v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], s: 0.5 },
    { n: [0, 0, 1], v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], s: 0.9 },
    { n: [0, 0, -1], v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]], s: 0.7 },
  ];
  // AO sample offsets for each vertex: neighbours in the plane in front of the face
  for (const f of F) {
    f.ao = f.v.map(c => {
      const o = c.map((v, i) => f.n[i] !== 0 ? (f.n[i] > 0 ? 1 : -1) : (v ? 1 : -1));
      // the two tangential axes
      const ax = [0, 1, 2].filter(i => f.n[i] === 0);
      const s1 = [0, 0, 0], s2 = [0, 0, 0], cc = [0, 0, 0];
      for (let i = 0; i < 3; i++) if (f.n[i] !== 0) s1[i] = s2[i] = cc[i] = f.n[i];
      s1[ax[0]] = o[ax[0]]; s2[ax[1]] = o[ax[1]]; cc[ax[0]] = o[ax[0]]; cc[ax[1]] = o[ax[1]];
      return [s1, s2, cc];
    });
  }
  return F;
})();
