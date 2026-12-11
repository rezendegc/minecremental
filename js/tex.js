'use strict';
// Minecremental - procedural 16x16 pixel-art textures (original art, deterministic).

const TEX_NAMES = [
  'none', 'bedrock', 'grass_top', 'grass_side', 'dirt', 'oak_top', 'oak_side', 'oak_leaves', 'stone', 'coal_ore',
  'flower', 'sand', 'podzol_top', 'podzol_side', 'pine_top', 'pine_side', 'pine_leaves', 'gravel', 'mossy_cobble',
  'copper_ore', 'brown_mushroom', 'dune_sand', 'sandstone_top', 'sandstone_side', 'clay', 'cactus_top', 'cactus_side',
  'coral', 'iron_ore', 'shell', 'mycelium_top', 'mycelium_side', 'stem_top', 'stem_side', 'red_cap', 'glowmoss',
  'grotto_stone', 'gold_ore', 'snow', 'snow_side', 'permafrost', 'packed_ice', 'frost_top', 'frost_side',
  'frost_leaves', 'fossil', 'tundra_stone', 'sapphire_ore', 'quartz_sand', 'amethyst', 'quartz', 'geode',
  'diamond_ore', 'calcite', 'crystalwood_top', 'crystalwood_side', 'loam_top', 'loam_side', 'loam', 'ironwood_top',
  'ironwood_side', 'heartwood', 'ancient_leaves', 'moss_rock', 'emerald_ore', 'spirit_bloom', 'ash', 'ember_sand',
  'obsidian', 'ash_stone', 'charred_top', 'charred_side', 'ember_crystal', 'void_sand', 'void_stone', 'starmetal_ore',
  'void_crystal', 'voidbark_top', 'voidbark_side', 'barrier_thorn', 'barrier_dune', 'barrier_basalt_top',
  'barrier_basalt', 'barrier_crystal', 'barrier_frost', 'barrier_glass', 'barrier_obsidian', 'barrier_void',
  'trader_top', 'trader_side', 'rail', 'lift', 'tnt_top', 'tnt_side', 'drill_top', 'drill_side', 'waystone_top',
  'waystone_side', 'treasure_top', 'treasure_side', 'meteorite', 'heart', 'seal_a', 'seal_p', 'seal_s', 'seal_c',
  'planks', 'cobble', 'glass', 'lantern', 'amber', 'rail_curve',
  'crack0', 'crack1', 'crack2', 'crack3', 'crack4', 'crack5', 'crack6', 'crack7', 'crack8', 'crack9'
];

// ---------------------------------------------------------------- helpers
function _rng(name) {
  let s = 2463534242;
  for (let i = 0; i < name.length; i++) s = (Math.imul(s, 31) + name.charCodeAt(i)) >>> 0;
  s = (s ^ 0x9e3779b9) >>> 0;
  if (!s) s = 1;
  return function () {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}
function _rgb(c) {
  if (typeof c !== 'string') return c;
  c = c.replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  const n = parseInt(c, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function _sh(c, f) { c = _rgb(c); return [c[0] * f, c[1] * f, c[2] * f]; }
function _mix(a, b, k) {
  a = _rgb(a); b = _rgb(b);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
function _lite(c, k) { return _mix(c, [255, 255, 255], k === undefined ? 0.5 : k); }
function _newTex() { return { d: new Uint8ClampedArray(1024) }; }
function _px(t, x, y, c, a) {
  if (x < 0 || x > 15 || y < 0 || y > 15) return;
  const i = (y * 16 + x) * 4;
  c = _rgb(c);
  t.d[i] = c[0]; t.d[i + 1] = c[1]; t.d[i + 2] = c[2];
  t.d[i + 3] = a === undefined ? 255 : a;
}
function _clr(t, x, y) { if (x >= 0 && x < 16 && y >= 0 && y < 16) t.d[(y * 16 + x) * 4 + 3] = 0; }
function _edge(x, y) { return Math.min(x, y, 15 - x, 15 - y); }
function _each(fn) { for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) fn(x, y); }
function _fill(t, r, base, v) {
  base = _rgb(base);
  _each(function (x, y) {
    const f = 1 + (r() * 2 - 1) * v;
    _px(t, x, y, [base[0] * f, base[1] * f, base[2] * f]);
  });
}
function _spk(t, r, n, c) { for (let i = 0; i < n; i++) _px(t, (r() * 16) | 0, (r() * 16) | 0, c); }
function _noise(base, v) { return function (t, r) { _fill(t, r, base, v); }; }
function _stone(base) {
  return function (t, r) { _fill(t, r, base, 0.09); _spk(t, r, 6, _sh(base, 0.78)); _spk(t, r, 4, _sh(base, 1.18)); };
}
function _speck(base, v, n, c, n2, c2) {
  return function (t, r) {
    _fill(t, r, base, v); _spk(t, r, n, c);
    if (n2) _spk(t, r, n2, c2);
  };
}
// sprite from rows of chars, bottom-aligned, '.' = transparent
function _spr(t, r, rows, pal) {
  const off = 16 - rows.length;
  rows.forEach(function (s, j) {
    for (let x = 0; x < s.length && x < 16; x++) {
      const p = pal[s[x]];
      if (p) _px(t, x, off + j, _sh(p, 1 + (r() - 0.5) * 0.14));
    }
  });
}
function _sprite(rows, pal) { return function (t, r) { _spr(t, r, rows, pal); }; }

function _logSide(base) {
  return function (t, r) {
    const cf = [];
    for (let x = 0; x < 16; x++) cf.push(x > 0 && r() < 0.4 ? cf[x - 1] : 0.78 + r() * 0.42);
    _each(function (x, y) { _px(t, x, y, _sh(base, cf[x] * (1 + (r() - 0.5) * 0.1))); });
    const kx = 2 + ((r() * 11) | 0), ky = 3 + ((r() * 9) | 0);
    _px(t, kx, ky, _sh(base, 0.55)); _px(t, kx + 1, ky, _sh(base, 0.65)); _px(t, kx, ky + 1, _sh(base, 0.7));
  };
}
function _logTop(light, bark) {
  return function (t, r) {
    _each(function (x, y) {
      const dx = x - 7.5, dy = y - 7.5, m = Math.max(Math.abs(dx), Math.abs(dy));
      let c;
      if (m > 6.5) c = _sh(bark, 0.8 + r() * 0.35);
      else {
        const d = Math.hypot(dx, dy);
        c = (Math.floor(d * 0.9) % 2) ? _sh(light, 0.78) : light;
        if (d < 1.3) c = _sh(light, 0.65);
        c = _sh(c, 1 + (r() - 0.5) * 0.12);
      }
      _px(t, x, y, c);
    });
  };
}
function _topSide(dirt, top, depth) {
  return function (t, r) {
    _fill(t, r, dirt, 0.12);
    _spk(t, r, 5, _sh(dirt, 0.72));
    for (let x = 0; x < 16; x++) {
      const h = (depth || 3) + ((r() * 2) | 0);
      for (let y = 0; y < h; y++) _px(t, x, y, _sh(top, 1 + (r() - 0.5) * 0.24));
      if (r() < 0.35) _px(t, x, h, _sh(top, 0.9));
    }
  };
}
function _leaves(base, v, hole) {
  return function (t, r) {
    _fill(t, r, base, v || 0.18);
    _each(function (x, y) {
      const q = r();
      if (q < 0.12) _px(t, x, y, _sh(base, 0.68));
      else if (q > 0.93) _px(t, x, y, _lite(base, 0.25));
      if (r() < (hole === undefined ? 0.25 : hole)) _clr(t, x, y);
    });
  };
}
function _bricks(t, r, base, mortar, v, bh, bw) {
  bh = bh || 5; bw = bw || 8;
  const cs = {};
  _each(function (x, y) {
    const row = Math.floor(y / bh), xx = x + ((row * 3) % bw), cell = row * 8 + Math.floor(xx / bw);
    if (cs[cell] === undefined) cs[cell] = 0.85 + r() * 0.3;
    if (y % bh === 0 || xx % bw === 0) _px(t, x, y, _sh(mortar, 1 + (r() - 0.5) * 0.1));
    else _px(t, x, y, _sh(base, cs[cell] * (1 + (r() - 0.5) * 2 * v)));
  });
}
function _ore(stoneFn, color, n) {
  return function (t, r) {
    stoneFn(t, r);
    const c = _rgb(color), cnt = (n || 4) + ((r() * 3) | 0);
    for (let k = 0; k < cnt; k++) {
      const cx = 1 + ((r() * 13) | 0), cy = 1 + ((r() * 13) | 0), m = 1 + ((r() * 3) | 0);
      for (let i = 0; i < m; i++) _px(t, cx + ((r() * 3) | 0) - 1, cy + ((r() * 3) | 0) - 1, _sh(c, 0.85 + r() * 0.3));
      _px(t, cx, cy, _lite(c, 0.55));
    }
  };
}
function _crystal(base, hi, v) {
  return function (t, r) {
    const bands = [0.82, 1, 1.22];
    _each(function (x, y) {
      _px(t, x, y, _sh(base, bands[Math.floor((x * 2 + y) / 5) % 3] * (1 + (r() - 0.5) * (v || 0.12))));
    });
    for (let i = 0; i < 6; i++) _px(t, (r() * 16) | 0, (r() * 16) | 0, hi);
  };
}
function _planks(t, r, base) {
  _each(function (x, y) {
    const row = y >> 2, dark = (y % 4 === 3) || x === ((row * 7 + 4) % 16);
    _px(t, x, y, dark ? _sh(base, 0.6) : _sh(base, 1 + (r() - 0.5) * 0.14 + ((x + row) % 3 === 0 ? 0.04 : 0)));
  });
}
function _glass(tint, frame, thick, alpha) {
  return function (t, r) {
    _each(function (x, y) {
      if (_edge(x, y) < thick) _px(t, x, y, _sh(frame, 0.9 + r() * 0.2));
      else {
        const s = x + y;
        if ((s === 7 || s === 8 || s === 13) && x > 1 && x < 14) _px(t, x, y, [255, 255, 255], 175);
        else _px(t, x, y, tint, alpha);
      }
    });
  };
}
function _seal(base, glow, glyph) {
  return function (t, r) {
    _fill(t, r, base, 0.1);
    _each(function (x, y) {
      const m = _edge(x, y);
      if (m === 0) _px(t, x, y, _sh(base, 0.4));
      else if (m === 1) _px(t, x, y, _mix(base, glow, 0.6));
      else if (m === 2) _px(t, x, y, _sh(base, 0.7));
    });
    glyph.forEach(function (s, j) {
      for (let i = 0; i < s.length; i++) if (s[i] === '#') _px(t, 3 + i, 4 + j, _sh(glow, 0.92 + r() * 0.16));
    });
  };
}
function _obs(rim) {
  return function (t, r) {
    _fill(t, r, '#1a1226', 0.2);
    _each(function (x, y) {
      if ((x + y) % 7 === 3 && r() < 0.65) _px(t, x, y, '#6a44a8');
      if (rim && _edge(x, y) === 0) _px(t, x, y, '#0c0816');
    });
    _spk(t, r, 3, '#a888e8');
  };
}
function _lattice(c, node) {
  return function (t, r) {
    _each(function (x, y) {
      const bar = (x % 8 < 2) || (y % 8 < 2) || (((x - y + 16) % 8) === 0);
      if (!bar) return;
      _px(t, x, y, _sh(c, 0.85 + r() * 0.3));
      if (x % 8 === 0 && y % 8 === 0) _px(t, x, y, node);
      if (x % 8 === 1 && y % 8 === 1) _px(t, x, y, _lite(c, 0.6));
    });
  };
}
function _crack(n) {
  return function (t) {
    const r = _rng('crackbase'), dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    const ws = [], pts = [];
    for (let w = 0; w < 8; w++) ws.push({ x: 7 + ((r() * 2) | 0), y: 7 + ((r() * 2) | 0), d: dirs[w] });
    for (let s = 0; s < 15; s++) {
      ws.forEach(function (w) {
        pts.push([w.x, w.y]);
        w.x += w.d[0]; w.y += w.d[1];
        if (r() < 0.4) { if (r() < 0.5) w.x += r() < 0.5 ? 1 : -1; else w.y += r() < 0.5 ? 1 : -1; }
      });
    }
    const cnt = Math.min(pts.length, 4 + n * 13);
    for (let i = 0; i < cnt; i++) _px(t, pts[i][0], pts[i][1], [24, 22, 26], i % 5 === 4 ? 150 : 225);
  };
}

// ---------------------------------------------------------------- sprites
const _SP_FLOWER = ['.....RRRR.....', '....RRYYRR....', '....RRYYRR....', '.....RRRR.....', '......gg......',
  '......gg......', '..gg..gg......', '...ggggg......', '......gg.gg...', '......ggggg...', '......gg......', '......gg......'];
const _SP_MUSH = ['.....bbbb.......', '...bbbbbbbb.....', '..bbBbbbbBbb....', '..bbbbbbbbbb....', '....s.ss.s......',
  '.....ssss.......', '.....ssss.......', '.....ssss.......', '.....ssss.......'];
const _SP_CORAL = ['..c...c...c.....', '..c..cc...cc....', '..cc.cc..cc.....', '...cccc.cc......', '...Cccccc.......',
  '....ccccc.......', '.....ccc........', '.....ccc........', '.....ccc........', '....ccccc.......'];
const _SP_BLOOM = ['.......w........', '......wcw.......', '....w.wcw.w.....', '...wcwwcwwcw....', '....wcccccw.....',
  '.....wcccw......', '......ccc.......', '.......g........', '.......g........', '.....g.g.g......', '......ggg.......', '.......g........'];

const _GLY_A = ['....##....', '...####...', '..#.##.#..', '....##....', '..#.##.#..', '...####...', '....##....', '....##....'];
const _GLY_P = ['..######..', '.#......#.', '....##....', '....##....', '....##....', '....##....', '....##....', '....##....'];
const _GLY_S = ['....##....', '...#..#...', '..#.##.#..', '.#.#..#.#.', '..#.##.#..', '...#..#...', '....##....', '....##....'];
const _GLY_C = ['#........#', '.#......#.', '..#....#..', '...####...', '...####...', '..#....#..', '.#......#.', '#........#'];
const _TNT_T = ['###', '.#.', '.#.', '.#.', '.#.'], _TNT_N = ['#.#', '###', '###', '#.#', '#.#'];

// ---------------------------------------------------------------- table
const _G = {
  none: function () {},
  bedrock: function (t, r) {
    _fill(t, r, '#2c2c30', 0.38); _spk(t, r, 12, '#0e0e10'); _spk(t, r, 8, '#4c4c54');
  },
  grass_top: _speck('#5fa83a', 0.12, 10, '#4a8a2c', 8, '#7cc850'),
  grass_side: _topSide('#8a5c36', '#5fa83a'),
  dirt: _speck('#8a5c36', 0.12, 8, '#6a4326', 5, '#a47448'),
  oak_top: _logTop('#b88a4e', '#6e4a26'),
  oak_side: _logSide('#6e4a26'),
  oak_leaves: _leaves('#3f8a2c'),
  stone: _stone('#8a8a8e'),
  coal_ore: _ore(_stone('#8a8a8e'), '#1e1e22'),
  flower: _sprite(_SP_FLOWER, { R: '#d8344a', Y: '#ffd23a', g: '#3c8a2c' }),
  sand: _speck('#e0d08a', 0.06, 8, '#c8b870', 6, '#f0e4a8'),
  podzol_top: _speck('#6a4a2a', 0.12, 12, '#a8682a', 6, '#4a3018'),
  podzol_side: _topSide('#8a5c36', '#7a4e26'),
  pine_top: _logTop('#a07a46', '#4e3420'),
  pine_side: _logSide('#4e3420'),
  pine_leaves: _leaves('#245a34'),
  gravel: function (t, r) {
    _fill(t, r, '#8e8a86', 0.2);
    for (let i = 0; i < 9; i++) {
      const x = (r() * 15) | 0, y = (r() * 15) | 0, c = r() < 0.5 ? '#5e5a58' : '#b4b0aa';
      _px(t, x, y, c); _px(t, x + 1, y, c); if (r() < 0.5) _px(t, x, y + 1, c);
    }
  },
  mossy_cobble: function (t, r) {
    _bricks(t, r, '#808084', '#4c4c50', 0.08);
    for (let i = 0; i < 14; i++) _px(t, (r() * 16) | 0, (r() * 16) | 0, _sh('#4e8a3a', 0.8 + r() * 0.4));
  },
  copper_ore: _ore(_stone('#8a8a8e'), '#d9803f'),
  amber: _ore(_stone('#8a8a8e'), '#ffb020', 5),
  brown_mushroom: _sprite(_SP_MUSH, { b: '#7a4a28', B: '#a8703c', s: '#d8c8a8' }),
  dune_sand: function (t, r) {
    _each(function (x, y) { _px(t, x, y, _sh('#e8d58f', (((x + (y >> 1)) % 6) === 0 ? 0.94 : 1) * (1 + (r() - 0.5) * 0.1))); });
  },
  sandstone_top: _speck('#dcc680', 0.06, 8, '#c4ac66', 5, '#ecdca0'),
  sandstone_side: function (t, r) {
    _each(function (x, y) {
      const b = (y % 6 === 3) ? 0.82 : (y % 6 === 4 ? 0.92 : 1);
      _px(t, x, y, _sh('#d4bc78', b * (1 + (r() - 0.5) * 0.1)));
    });
  },
  clay: _speck('#a3a8b5', 0.05, 6, '#8c92a2', 4, '#b8bdc8'),
  cactus_top: function (t, r) {
    _each(function (x, y) {
      const m = _edge(x, y), c = (m === 0) ? '#245a24' : ((x === 7 || x === 8 || y === 7 || y === 8) ? '#2c7030' : '#3c8a3c');
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.15));
    });
    _spk(t, r, 5, '#d8e8a0');
  },
  cactus_side: function (t, r) {
    _each(function (x, y) { _px(t, x, y, _sh('#3c8a3c', ((x % 4 === 0) ? 0.72 : 1) * (1 + (r() - 0.5) * 0.14))); });
    for (let i = 0; i < 8; i++) _px(t, 1 + 4 * ((r() * 4) | 0) + 0, (r() * 16) | 0, '#e0eca8');
  },
  coral: _sprite(_SP_CORAL, { c: '#e0508a', C: '#ff90b8' }),
  iron_ore: _ore(_stone('#a09a88'), '#d8a888'),
  shell: function (t, r) {
    const cols = ['#f0e4d4', '#e0a8b0', '#d8c4a8'];
    _each(function (x, y) {
      const d = Math.hypot(x - 7.5, y - 15);
      _px(t, x, y, _sh(cols[Math.floor(d * 0.8) % 3], 1 + (r() - 0.5) * 0.1));
    });
  },
  mycelium_top: _speck('#6e4a7a', 0.1, 12, '#a080b0', 6, '#4a2e56'),
  mycelium_side: _topSide('#8a5c36', '#7a5a8e'),
  stem_top: _logTop('#d8d0c0', '#a89c88'),
  stem_side: _logSide('#d4ccbc'),
  red_cap: function (t, r) {
    _fill(t, r, '#b82a2a', 0.1);
    [[3, 3], [10, 2], [6, 8], [12, 9], [2, 12], [9, 13]].forEach(function (p) {
      _px(t, p[0], p[1], '#f4f0e8'); _px(t, p[0] + 1, p[1], '#f4f0e8'); _px(t, p[0], p[1] + 1, '#e0dcd0'); _px(t, p[0] + 1, p[1] + 1, '#e0dcd0');
    });
  },
  glowmoss: _speck('#22a88a', 0.18, 10, '#a0ffe0', 8, '#0e6a5a'),
  grotto_stone: _stone('#5e5568'),
  gold_ore: _ore(_stone('#5e5568'), '#f5c842'),
  snow: _speck('#f2f6fa', 0.03, 6, '#d4e4f4', 3, '#ffffff'),
  snow_side: _topSide('#8a5c36', '#f2f6fa', 4),
  permafrost: _speck('#6f7f92', 0.1, 8, '#a8c8e0', 5, '#4e5c6e'),
  packed_ice: function (t, r) {
    _each(function (x, y) { _px(t, x, y, _sh('#9fd0f0', (((x + y) % 6 < 2) ? 1.12 : 0.95) * (1 + (r() - 0.5) * 0.08))); });
    _spk(t, r, 4, '#e8f6ff');
  },
  frost_top: _logTop('#cfe4f2', '#8fb2c8'),
  frost_side: _logSide('#a9c8dc'),
  frost_leaves: function (t, r) { _leaves('#bfe0ee', 0.12, 0.25)(t, r); _spk(t, r, 8, '#ffffff'); },
  fossil: function (t, r) {
    _stone('#9aa0aa')(t, r);
    const bone = function (x, y) { _px(t, x, y, _sh('#e8e0c8', 0.9 + r() * 0.2)); };
    for (let x = 3; x <= 12; x++) bone(x, 8);
    bone(2, 7); bone(2, 9); bone(13, 7); bone(13, 9);
    [4, 7, 10].forEach(function (x) { bone(x, 7); bone(x, 6); bone(x + 1, 5); bone(x, 9); bone(x, 10); bone(x + 1, 11); });
  },
  tundra_stone: _stone('#8a96a4'),
  sapphire_ore: _ore(_stone('#8a96a4'), '#3a6ae0'),
  quartz_sand: _speck('#d8c8e8', 0.06, 8, '#bca8d4', 5, '#f0e8fa'),
  amethyst: _crystal('#9a4fd8', '#f0d0ff'),
  quartz: function (t, r) {
    _fill(t, r, '#f0eaf4', 0.04);
    for (let i = 0; i < 3; i++) { let x = (r() * 16) | 0; for (let y = 0; y < 16; y++) { _px(t, x, y, '#d8cce4'); if (r() < 0.4) x += r() < 0.5 ? 1 : -1; } }
  },
  geode: function (t, r) {
    _each(function (x, y) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      let c;
      if (d > 5.6) c = _sh('#7a7580', 0.85 + r() * 0.3);
      else if (d > 2.6) c = _sh('#a050e0', ((x + y) % 3 === 0 ? 1.2 : 0.9) * (1 + (r() - 0.5) * 0.1));
      else c = _lite('#c080ff', 0.2 + r() * 0.3);
      _px(t, x, y, c);
    });
  },
  diamond_ore: _ore(_stone('#8a8090'), '#5ae8e0'),
  calcite: function (t, r) {
    _each(function (x, y) { _px(t, x, y, _sh('#ece6d6', (((x * 3 + y) % 11 === 0) ? 0.93 : 1) * (1 + (r() - 0.5) * 0.06))); });
  },
  crystalwood_top: _logTop('#e0c8f0', '#9a7ab8'),
  crystalwood_side: function (t, r) { _logSide('#b898d0')(t, r); _spk(t, r, 6, '#f4e8ff'); },
  loam_top: _speck('#4b6a2a', 0.12, 8, '#6a8a3a', 6, '#34481c'),
  loam_side: _topSide('#5a3e24', '#4b7a2e'),
  loam: _speck('#5a3e24', 0.12, 7, '#3e2916', 4, '#7a5a38'),
  ironwood_top: _logTop('#6b655e', '#3c3733'),
  ironwood_side: _logSide('#46413c'),
  heartwood: function (t, r) {
    _each(function (x, y) { _px(t, x, y, _sh('#e89a1a', (x % 3 === 0 && r() < 0.8 ? 1.25 : 1) * (1 + (r() - 0.5) * 0.18))); });
    _spk(t, r, 8, '#ffe070');
  },
  ancient_leaves: _leaves('#1e6a34', 0.2, 0.22),
  moss_rock: function (t, r) {
    _stone('#6a7a5a')(t, r);
    for (let i = 0; i < 16; i++) _px(t, (r() * 16) | 0, (r() * 16) | 0, _sh('#4aa040', 0.8 + r() * 0.4));
  },
  emerald_ore: _ore(_stone('#6a7468'), '#30d870'),
  spirit_bloom: _sprite(_SP_BLOOM, { w: '#f0ffff', c: '#40e8d8', g: '#2a9a6a' }),
  ash: _speck('#8e8e92', 0.15, 8, '#b4b4b8', 6, '#66666a'),
  ember_sand: function (t, r) {
    _fill(t, r, '#4a3028', 0.15);
    _spk(t, r, 14, '#ff8a20'); _spk(t, r, 6, '#ffd860');
  },
  obsidian: _obs(false),
  ash_stone: function (t, r) { _stone('#545458')(t, r); _spk(t, r, 5, '#34343a'); },
  charred_top: _logTop('#3a3030', '#1c1616'),
  charred_side: function (t, r) { _logSide('#2a2222')(t, r); _spk(t, r, 4, '#ff6a20'); },
  ember_crystal: _crystal('#e8501a', '#ffd060'),
  void_sand: function (t, r) { _fill(t, r, '#2a1f45', 0.14); _spk(t, r, 6, '#cfe0ff'); },
  void_stone: function (t, r) { _stone('#1a1030')(t, r); _spk(t, r, 3, '#8a70c8'); },
  starmetal_ore: _ore(_stone('#1a1030'), '#c8e8ff', 6),
  void_crystal: _crystal('#c02ae0', '#ffb0ff', 0.14),
  voidbark_top: _logTop('#3a2a5a', '#150e28'),
  voidbark_side: _logSide('#2a1c44'),
  barrier_thorn: function (t, r) {
    _fill(t, r, '#1f4d24', 0.25);
    _each(function (x, y) { if ((x + y * 2) % 7 === 0) _px(t, x, y, '#10300f'); });
    _each(function (x, y) { if (r() < 0.2 && _edge(x, y) > 0) _clr(t, x, y); });
    for (let i = 0; i < 9; i++) {
      const x = (r() * 15) | 0, y = (r() * 15) | 0;
      _px(t, x, y, '#c8302a'); _px(t, x + 1, y - 1, '#ff7060');
    }
  },
  barrier_dune: function (t, r) {
    _each(function (x, y) {
      const dk = ((y + (x >> 2)) % 4 === 0);
      _px(t, x, y, _sh('#c8aa6a', (dk ? 0.78 : 1) * (1 + (r() - 0.5) * 0.1)));
    });
  },
  barrier_basalt_top: function (t, r) {
    _each(function (x, y) {
      const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), q = Math.max(dx * 0.866 + dy * 0.5, dy);
      let c;
      if (q > 7.4) c = '#1c1c20'; else if (q > 6.2) c = '#26262a'; else c = '#44444c';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.14));
    });
  },
  barrier_basalt: function (t, r) {
    _each(function (x, y) {
      let c = '#3a3a40';
      if (x === 0 || x === 8) c = '#1e1e22'; else if (x === 1 || x === 9) c = '#54545c';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.16));
    });
  },
  barrier_crystal: function (t, r) {
    _crystal('#30c8e0', '#e8ffff', 0.1)(t, r);
    for (let i = 0; i < 6; i++) {
      const x = 1 + ((r() * 13) | 0), y = 1 + ((r() * 13) | 0);
      _clr(t, x, y); _clr(t, x + 1, y); _clr(t, x, y + 1); _clr(t, x + 1, y + 1);
    }
  },
  barrier_frost: function (t, r) { _logSide('#b4d6ea')(t, r); _spk(t, r, 14, '#ffffff'); },
  barrier_glass: _glass('#bfe9ff', '#8ac0e0', 2, 60),
  barrier_obsidian: _obs(true),
  barrier_void: _lattice('#c02ae0', '#ffe0ff'),
  trader_top: function (t, r) { _planks(t, r, '#a87840'); },
  trader_side: function (t, r) {
    _planks(t, r, '#9a6a34');
    for (let y = 0; y < 3; y++) for (let x = 0; x < 16; x++) _px(t, x, y, (x >> 1) % 2 ? '#f0ece0' : '#c8382e', 255);
    for (let x = 0; x < 16; x++) _px(t, x, 3, '#4a2c12');
    _each(function (x, y) {
      const d = Math.hypot(x - 7.5, y - 9.5);
      if (d <= 4.4) _px(t, x, y, d > 3.4 ? '#c89420' : ((x + y < 15) ? '#ffe060' : '#f0c438'));
    });
    for (let y = 7; y <= 12; y++) _px(t, 7, y, '#a87810');
    _px(t, 8, 7, '#a87810'); _px(t, 6, 8, '#a87810'); _px(t, 8, 11, '#a87810'); _px(t, 6, 11, '#a87810');
  },
  rail: function (t, r) {
    [1, 5, 9, 13].forEach(function (sy) {
      for (let x = 2; x <= 13; x++) for (let dy = 0; dy < 2; dy++) _px(t, x, sy + dy, _sh('#8a5a2a', (dy ? 0.8 : 1) * (1 + (r() - 0.5) * 0.14)));
    });
    for (let y = 0; y < 16; y++) {
      [3, 4, 11, 12].forEach(function (x) { _px(t, x, y, _sh('#9a9ea6', ((x === 3 || x === 11) ? 1.15 : 0.7) * (1 + (r() - 0.5) * 0.08))); });
    }
  },
  // quarter-circle rail joining the bottom edge and the right edge (pivot at the bottom-right corner)
  rail_curve: function (t, r) {
    _each(function (x, y) {
      const dx = 16 - (x + 0.5), dy = 16 - (y + 0.5), d = Math.hypot(dx, dy), a = Math.atan2(dy, dx);
      // ties: short radial planks every 22.5 degrees, spanning the track
      const tie = Math.abs(((a / (Math.PI / 8)) % 1 + 1) % 1 - 0.5) > 0.32;
      if (tie && d > 2.5 && d < 14.5) _px(t, x, y, _sh('#8a5a2a', 1 + (r() - 0.5) * 0.14));
    });
    _each(function (x, y) {
      const d = Math.hypot(16 - (x + 0.5), 16 - (y + 0.5));
      if (Math.abs(d - 12.5) < 1 || Math.abs(d - 4.5) < 1) _px(t, x, y, _sh('#9a9ea6', (d % 8 > 4 ? 1.15 : 0.8) * (1 + (r() - 0.5) * 0.08)));
    });
  },
  lift: function (t, r) {
    for (let y = 0; y < 16; y++) {
      [0, 1, 14, 15].forEach(function (x) { _px(t, x, y, _sh('#8a8e98', ((x === 0 || x === 14) ? 1.2 : 0.7) * (1 + (r() - 0.5) * 0.08))); });
      if (y % 4 === 1 || y % 4 === 2) for (let x = 2; x <= 13; x++) _px(t, x, y, _sh('#9a9ea8', (y % 4 === 1 ? 1.1 : 0.7) * (1 + (r() - 0.5) * 0.06)));
    }
  },
  tnt_top: function (t, r) {
    _each(function (x, y) {
      const m = _edge(x, y);
      _px(t, x, y, _sh(m === 0 ? '#8a2020' : (m === 1 ? '#d84040' : '#c03030'), 1 + (r() - 0.5) * 0.1));
    });
    [[7, 7], [8, 7], [7, 8], [8, 8]].forEach(function (p) { _px(t, p[0], p[1], '#222226'); });
    _px(t, 9, 6, '#d8c090'); _px(t, 10, 5, '#d8c090'); _px(t, 10, 4, '#ff9a20'); _px(t, 11, 4, '#ffe040'); _px(t, 11, 3, '#ffc030');
  },
  tnt_side: function (t, r) {
    _fill(t, r, '#c03030', 0.08);
    _each(function (x, y) {
      if (y % 4 === 0 && (y < 5 || y > 11)) _px(t, x, y, '#8a2020');
      if (y >= 5 && y <= 11) _px(t, x, y, _sh('#f0ece4', 1 + (r() - 0.5) * 0.06));
    });
    const L = [_TNT_T, _TNT_N, _TNT_T];
    L.forEach(function (g, k) {
      g.forEach(function (row, j) { for (let i = 0; i < 3; i++) if (row[i] === '#') _px(t, 2 + k * 4 + i, 6 + j, '#2a2024'); });
    });
  },
  drill_top: function (t, r) {
    _each(function (x, y) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      let c = _edge(x, y) === 0 ? '#3a3c42' : '#7c8088';
      if (d < 4.4) c = d < 2.6 ? '#101214' : '#2a2c30';
      if (d < 4.4 && d >= 2.6 && (x + y) % 4 === 0) c = '#5a5e66';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.1));
    });
    [[2, 2], [13, 2], [2, 13], [13, 13]].forEach(function (p) { _px(t, p[0], p[1], '#c8ccd4'); });
  },
  drill_side: function (t, r) {
    _each(function (x, y) {
      let c = '#7c8088';
      if (_edge(x, y) === 0) c = '#3a3c42'; else if (y === 2 || y === 14) c = '#585c64';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.1));
    });
    for (let y = 3; y <= 13; y++) {
      const hw = Math.max(0, Math.round(4 - (y - 3) * 0.38));
      for (let x = 0; x < 16; x++) if (Math.abs(x - 7.5) <= hw + 0.5) _px(t, x, y, ((x + y) % 3 === 0) ? '#d8dce4' : '#8a909a');
    }
    _px(t, 7, 13, '#3a3c42'); _px(t, 8, 13, '#3a3c42');
  },
  waystone_top: function (t, r) {
    _each(function (x, y) {
      const d = Math.hypot(x - 7.5, y - 7.5);
      let c = _edge(x, y) === 0 ? '#3c4252' : '#6a7488';
      if (d < 1.6) c = '#d8ffff'; else if (d > 3.2 && d < 4.7) c = '#5af0ff';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.1));
    });
  },
  waystone_side: function (t, r) {
    _bricks(t, r, '#6a7488', '#3c4252', 0.07);
    for (let y = 2; y <= 13; y++) if (y % 3 !== 0) { _px(t, 7, y, '#5af0ff'); _px(t, 8, y, '#b8ffff'); }
    _px(t, 5, 6, '#5af0ff'); _px(t, 10, 9, '#5af0ff'); _px(t, 6, 6, '#5af0ff'); _px(t, 9, 9, '#5af0ff');
  },
  treasure_top: function (t, r) {
    _each(function (x, y) {
      let c = _edge(x, y) === 0 ? '#4a2c12' : '#8a5a2a';
      if ((x === 7 || x === 8) && _edge(x, y) > 0) c = '#e8b830';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.14));
    });
  },
  treasure_side: function (t, r) {
    _each(function (x, y) {
      let c = _edge(x, y) === 0 ? '#4a2c12' : '#8a5a2a';
      if (y === 5) c = '#3a2008';
      if ((x === 2 || x === 13) && _edge(x, y) > 0) c = '#e8b830';
      if (x >= 6 && x <= 9 && y >= 4 && y <= 8) c = (x + y < 14) ? '#ffe060' : '#d8a420';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.12));
    });
    _px(t, 7, 6, '#2a1804'); _px(t, 8, 6, '#2a1804'); _px(t, 7, 7, '#2a1804');
  },
  meteorite: function (t, r) {
    _fill(t, r, '#33302f', 0.25);
    for (let k = 0; k < 6; k++) {
      let x = (r() * 14) | 0, y = (r() * 14) | 0;
      for (let i = 0; i < 3; i++) { _px(t, x, y, i === 1 ? '#ffd060' : '#ff7a1a'); x += r() < 0.5 ? 1 : 0; y += r() < 0.5 ? 1 : 0; }
    }
    _spk(t, r, 5, '#6e6a68');
  },
  heart: function (t, r) {
    _each(function (x, y) {
      const dx = x - 7.5, dy = y - 7.5, d = Math.hypot(dx, dy), m = Math.max(Math.abs(dx), Math.abs(dy));
      let c;
      if (m > 6.5) c = '#3a0a12';
      else if (m > 5.5) c = '#7a1020';
      else if (d < 2.2) c = '#fff0f0';
      else if (d < 4) c = (Math.floor(d) % 2) ? '#ff4060' : '#ff2a4a';
      else c = (Math.floor(d) % 2) ? '#b0122e' : '#8a0c22';
      if ((x === y || x + y === 15) && d > 4.2 && m <= 5.5) c = '#5a0818';
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.1));
    });
  },
  seal_a: _seal('#4a6a30', '#6aff5a', _GLY_A),
  seal_p: _seal('#6a6a70', '#e0e0f0', _GLY_P),
  seal_s: _seal('#c8a848', '#fff060', _GLY_S),
  seal_c: _seal('#3a8aa0', '#60f8ff', _GLY_C),
  planks: function (t, r) { _planks(t, r, '#b8894a'); },
  cobble: function (t, r) { _bricks(t, r, '#808084', '#4c4c50', 0.08); },
  glass: _glass('#dff4ff', '#bfe0f0', 1, 22),
  lantern: function (t, r) {
    _each(function (x, y) {
      const m = _edge(x, y), d = Math.hypot(x - 7.5, y - 7.5);
      let c;
      if (m === 0) c = '#2a2a30'; else if (m === 1) c = '#55555c';
      else if (x === 5 || x === 10) c = '#6a4a20';
      else c = _mix('#fffbd0', '#ffa818', Math.min(1, d / 7));
      _px(t, x, y, _sh(c, 1 + (r() - 0.5) * 0.06));
    });
  }
};
for (let i = 0; i < 10; i++) _G['crack' + i] = _crack(i);

// ---------------------------------------------------------------- atlas
function makeAtlas() {
  const count = TEX_NAMES.length, rows = Math.ceil(count / 16);
  let h = 1;
  while (h < rows * 16) h <<= 1;
  const canvas = document.createElement('canvas');
  canvas.width = 256; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const index = {};
  TEX_NAMES.forEach(function (name, i) {
    index[name] = i;
    const t = _newTex(), r = _rng(name), fn = _G[name];
    if (fn) fn(t, r, name);
    else _each(function (x, y) { _px(t, x, y, ((x >> 2) + (y >> 2)) % 2 ? '#ff00ff' : '#000000'); });
    ctx.putImageData(new ImageData(t.d, 16, 16), (i % 16) * 16, Math.floor(i / 16) * 16);
  });
  return { canvas: canvas, index: index, size: 16 };
}

// ---------------------------------------------------------------- icons
function toolIcon(line, color) {
  const t = _newTex(), H = _rgb(color), L = _lite(H, 0.45), D = _sh(H, 0.6);
  const hb = '#8a5a2b', hd = '#5e3b1a';
  const handle = function (x0, y0, n) {
    for (let i = 0; i < n; i++) { _px(t, x0 + i, y0 - i, hb); _px(t, x0 + i + 1, y0 - i, hd); }
  };
  const stencil = function (ox, oy, rows) {
    rows.forEach(function (s, j) {
      for (let i = 0; i < s.length; i++) {
        if (s[i] === 'H') _px(t, ox + i, oy + j, H);
        else if (s[i] === 'L') _px(t, ox + i, oy + j, L);
        else if (s[i] === 'D') _px(t, ox + i, oy + j, D);
      }
    });
  };
  if (line === 'a') {
    handle(2, 14, 10);
    stencil(8, 2, ['..LLH.', '.LHHHD', '.LHHHD', '..HHD.']);
  } else if (line === 'p') {
    handle(2, 14, 9);
    for (let k = -4; k <= 4; k++) {
      const b = Math.floor(k * k / 6), x = 10 + k - b, y = 5 + k + b;
      _px(t, x + 1, y - 1, L); _px(t, x, y, H);
      if (Math.abs(k) === 4) _px(t, x, y + 1, D);
    }
  } else if (line === 's') {
    handle(1, 15, 9);
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
      const dx = x - 11.5, dy = y - 4.5;
      if (Math.hypot(dx, dy) <= 2.8) _px(t, x, y, (dx + dy < -1) ? L : ((dx + dy > 1) ? D : H));
    }
  } else {
    handle(2, 14, 8);
    for (let y = 2; y <= 5; y++) for (let x = 8; x <= 13; x++) _px(t, x, y, y === 2 ? L : (y === 5 || x === 13 ? D : H));
    for (let i = 0; i < 7; i++) {
      const x = 13 - i, y = 14 - i;
      if (i < 3) { _px(t, x, y, hb); _px(t, x + 1, y, hd); }
      else { _px(t, x, y, i === 6 ? '#e8ecf4' : '#c0c4cc'); _px(t, x + 1, y, '#80848c'); }
    }
  }
  const c16 = document.createElement('canvas');
  c16.width = 16; c16.height = 16;
  c16.getContext('2d').putImageData(new ImageData(t.d, 16, 16), 0, 0);
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(c16, 0, 0, 32, 32);
  return c;
}

function blockIcon(atlas, texTop, texSide) {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 32;
  const ctx = c.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const idx = function (v) { return typeof v === 'string' ? atlas.index[v] : v; };
  const face = function (tex, a, b, cc, d, e, f, dark) {
    const tmp = document.createElement('canvas');
    tmp.width = 32; tmp.height = 32;
    const g = tmp.getContext('2d');
    g.imageSmoothingEnabled = false;
    g.setTransform(a, b, cc, d, e, f);
    g.drawImage(atlas.canvas, (tex % 16) * 16, Math.floor(tex / 16) * 16, 16, 16, 0, 0, 16, 16);
    if (dark) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = 'source-atop';
      g.fillStyle = 'rgba(0,0,0,' + dark + ')';
      g.fillRect(0, 0, 32, 32);
    }
    ctx.drawImage(tmp, 0, 0);
  };
  const top = idx(texTop), side = idx(texSide);
  face(side, 0.875, 0.4375, 0, 0.875, 2, 9, 0.2);      // left face
  face(side, 0.875, -0.4375, 0, 0.875, 16, 16, 0.4);   // right face
  face(top, 0.875, 0.4375, -0.875, 0.4375, 16, 2, 0);  // top face
  return c;
}
