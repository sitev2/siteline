// FPV drones: the maps. Three free-flight maps (Bando, Skyline, Valley), three race circuits (Meadow Cup, Hangar,
// Canyon Run), and every map of the rest of the game for free flight (built from world.js's grid).
// All our own designs. Built from simple shapes so the host, the players' games and the checks share them:
//   solids: { t: 'box' (turned about Y by ry), 'cyl', 'cone', 'sph', 'cap' (capsule a → b) , mat, nocol, novis }
//   ground: a height field (map.height(x, z) sampled every map.res metres), waters: [{ y, x0, z0, x1, z1 }]
//   trees, gates (race order; gate 0 is the start/finish line), spawns (launch pads), deco (drawn only), rotors.
import { hash2, World } from './world.js';
import { MAPS, resolveMap, isDmMap } from './maps.js';
import { gateFrame, MapCollider, GridCollider, DRONE, groundHeight } from './dronephys.js';
import { buildRoad, indexRoad, roadNear, roadAt, yawOf } from './cdphys.js';

// ---------- noise ----------
function vnoise(x, z, seed = 0) {
  const xi = Math.floor(x), zi = Math.floor(z), xf = x - xi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf), s = seed * 131;
  const a = hash2(xi + s, zi), b = hash2(xi + 1 + s, zi), c = hash2(xi + s, zi + 1), d = hash2(xi + 1 + s, zi + 1);
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v;
}
export function fbm(x, z, oct = 4, seed = 0) {
  let s = 0, a = 0.5, f = 1;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, z * f, seed + i); f *= 2.03; a *= 0.5; }
  return s / (1 - Math.pow(0.5, oct));
}
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
let seedN = 1;
const rnd = () => hash2(seedN++ * 7 + 3, seedN * 13 + 1);

// ---------- building blocks ----------
function begin(o) {
  seedN = o.seed || 1;
  return { solids: [], trees: [], gates: [], spawns: [], deco: [], rotors: [], waters: [], ...o };
}
// box standing on y0 (x, z = its middle), turned ry about Y
const box = (m, x, y0, z, sx, sy, sz, mat, ry = 0, o = {}) => { m.solids.push({ t: 'box', x, y: y0 + sy / 2, z, sx, sy, sz, ry, mat, ...o }); };
const cyl = (m, x, y0, z, r, h, mat, o = {}) => { m.solids.push({ t: 'cyl', x, z, y0, y1: y0 + h, r, mat, ...o }); };
const cone = (m, x, y0, z, r, h, mat, o = {}) => { m.solids.push({ t: 'cone', x, z, y0, y1: y0 + h, r, mat, ...o }); };
const sph = (m, x, y, z, r, mat, o = {}) => { m.solids.push({ t: 'sph', x, y, z, r, mat, ...o }); };
const cap = (m, a, b, r, mat, o = {}) => { m.solids.push({ t: 'cap', a, b, r, mat, ...o }); };
const deco = (m, kind, o) => { m.deco.push({ kind, ...o }); };
const gh = (m, x, z) => (m.height ? m.height(x, z) : 0);
// the lowest ground under something sx × sz: what stands on a slope starts there, or its downhill side hangs in the air
// (check_drones.mjs looks for that)
function lowest(m, x, z, sx, sz = sx, ry = 0) {
  const c = Math.cos(ry), s = Math.sin(ry); let y = Infinity;
  for (let i = 0; i <= 6; i++) for (let k = 0; k <= 6; k++) { const lx = (i / 6 - 0.5) * sx, lz = (k / 6 - 0.5) * sz; y = Math.min(y, gh(m, x + lx * c + lz * s, z - lx * s + lz * c)); }
  return y;
}

// a tree: pine (cone canopy), leaf (round crown) or dead (bare)
function tree(m, x, z, h, kind = 'pine') {
  const y = gh(m, x, z);
  const r = kind === 'pine' ? h * 0.22 : h * 0.3;
  m.trees.push({ x, y, z, h, r, kind, tint: rnd() });
  cap(m, [x, y, z], [x, y + h * (kind === 'dead' ? 0.9 : 0.45), z], Math.max(0.15, h * 0.03), 'bark', { novis: true });
  if (kind === 'pine') cone(m, x, y + h * 0.2, z, r * 0.8, h * 0.8, 'leaf', { novis: true });
  else if (kind === 'leaf') sph(m, x, y + h * 0.62, z, r * 0.85, 'leaf', { novis: true });
}

// a launch pad (spawn)
function pad(m, x, z, yaw, y = null) {
  const g = y == null ? gh(m, x, z) : y;
  m.spawns.push({ x, y: g + 0.08 + DRONE.r + 0.02, z, yaw });
  deco(m, 'pad', { x, y: g, z, yaw });
}

// a race gate. (x, y, z) the middle of the opening, yaw the way through it, pitch -π/2 = a dive gate (fly down
// through it). kind: square | arch | ring | led. w, h: the opening. stand: legs down to the ground.
function gate(m, x, y, z, yaw, o = {}) {
  const kind = o.kind || 'square', pitch = o.pitch || 0;
  const w = o.w || (kind === 'ring' ? 4.2 : 3.6), h = o.h || (kind === 'arch' ? 3.4 : kind === 'ring' ? 4.2 : 2.6);
  const { n, u, v } = gateFrame(yaw, pitch);
  const g = { i: m.gates.length, kind, c: [x, y, z], n, u, v, yaw, pitch, hw: w / 2, hh: h / 2, color: o.color || null };
  const R = kind === 'led' ? 0.11 : 0.14;
  const P = (a, b) => [x + u[0] * a + v[0] * b, y + u[1] * a + v[1] * b, z + u[2] * a + v[2] * b];
  if (kind === 'ring') {
    g.rad = w / 2;
    const N = 20;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
      cap(m, P(Math.cos(a0) * (g.rad + R), Math.sin(a0) * (g.rad + R)), P(Math.cos(a1) * (g.rad + R), Math.sin(a1) * (g.rad + R)), R, 'gate', { novis: true });
    }
  } else if (kind === 'arch') {
    // (x, y, z) is still the middle: the arch's feet are hh below it
    g.arch = true;
    const N = 12, hw = g.hw + R, H = h + R;
    let prev = P(-hw, -g.hh);
    for (let k = 1; k <= N; k++) {
      const a = Math.PI - (k / N) * Math.PI, p = P(Math.cos(a) * hw, -g.hh + Math.sin(a) * H);
      cap(m, prev, p, R * 1.6, 'gate', { novis: true });
      prev = p;
    }
  } else {
    const hw = g.hw + R, hh = g.hh + R;
    const c = [P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh)];
    for (let k = 0; k < 4; k++) cap(m, c[k], c[(k + 1) % 4], R, 'gate', { novis: true });
  }
  // legs down to the ground (upright gates that float above it, and dive gates on a scaffold)
  if (o.stand !== false) {
    const legs = pitch ? [P(-g.hw - R, -g.hh - R), P(g.hw + R, -g.hh - R), P(g.hw + R, g.hh + R), P(-g.hw - R, g.hh + R)]
      : kind === 'ring' ? [P(0, -g.rad - R)] : kind === 'arch' ? [P(-g.hw - R, -g.hh), P(g.hw + R, -g.hh)] : [P(-g.hw - R, -g.hh - R), P(g.hw + R, -g.hh - R)];
    g.legs = [];
    for (const p of legs) {
      const floor = o.floor != null ? o.floor : gh(m, p[0], p[2]);
      if (p[1] - floor > 0.15) { cap(m, [p[0], floor, p[2]], p, 0.07, 'steel', { novis: true }); g.legs.push([p[0], floor, p[2], p[1]]); }
    }
  }
  m.gates.push(g);
  return g;
}
const yawTo = (ax, az, bx, bz) => Math.atan2(-(bx - ax), -(bz - az));
// a line of gates: each faces the way from the one before to the one after
function course(m, list, floorOf = null) {
  const pts = list.map(e => ({ ...e }));
  for (let i = 0; i < pts.length; i++) {
    const e = pts[i];
    if (e.yaw == null) {
      const a = pts[(i - 1 + pts.length) % pts.length], b = pts[(i + 1) % pts.length];
      const y1 = yawTo(a.x, a.z, e.x, e.z), y2 = yawTo(e.x, e.z, b.x, b.z);
      let d = y2 - y1; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
      e.yaw = y1 + d / 2;
    }
    const base = floorOf ? floorOf(e.x, e.z) : gh(m, e.x, e.z);
    gate(m, e.x, base + e.up, e.z, e.yaw, e);
  }
}

// a building (box) with a flat roof and a few things on top
function building(m, x, z, sx, sz, h, mat, ry = 0, top = true) {
  const y = gh(m, x, z);
  box(m, x, y - 1, z, sx, h + 1, sz, mat, ry);
  box(m, x, y + h, z, sx + 0.3, 0.5, sz + 0.3, 'parapet', ry);
  if (!top) return;
  const c = Math.cos(ry), s = Math.sin(ry);
  const at = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
  const n = 1 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const [px, pz] = at((rnd() - 0.5) * (sx - 5), (rnd() - 0.5) * (sz - 5));
    if (rnd() < 0.35) { cyl(m, px, y + h + 0.5, pz, 1.4, 3.2, 'tank'); cone(m, px, y + h + 3.7, pz, 1.5, 0.9, 'tank'); }
    else box(m, px, y + h + 0.5, pz, 2 + rnd() * 2.5, 1.4 + rnd(), 1.6 + rnd() * 2, 'unit', ry);
  }
  if (rnd() < 0.4) { const [px, pz] = at((rnd() - 0.5) * (sx - 3), (rnd() - 0.5) * (sz - 3)); cap(m, [px, y + h + 0.5, pz], [px, y + h + 6 + rnd() * 8, pz], 0.07, 'steel'); }
}
// a gabled house: walls (collide), a roof drawn as a prism (collides up to its middle, plus its ridge)
function house(m, x, z, sx, sz, h, ry, wall = 'plaster', roof = 'tiles') {
  const y = gh(m, x, z) - 0.5, foot = lowest(m, x, z, sx + 1, sz + 1, ry) - 0.4;
  box(m, x, y, z, sx, h + 0.5, sz, wall, ry);
  box(m, x, foot, z, sx + 0.3, y + 0.8 - foot, sz + 0.3, 'stone', ry);      // (a stone base down to the lowest corner)
  const rh = Math.min(sx, sz) * 0.42;
  deco(m, 'roof', { x, y: y + h + 0.5, z, sx: sx + 0.8, sz: sz + 0.8, h: rh, ry, mat: roof, wall, base: y + 0.8 });
  box(m, x, y + h + 0.5, z, sx * 0.6, rh * 0.5, sz + 0.6, roof, ry, { novis: true });
  const c = Math.cos(ry), s = Math.sin(ry), L = (sz + 0.8) / 2;
  cap(m, [x - s * L, y + h + 0.5 + rh * 0.95, z - c * L], [x + s * L, y + h + 0.5 + rh * 0.95, z + c * L], 0.2, roof, { novis: true });
  if (wall === 'plaster') box(m, x + c * sx * 0.2 - s * sz * 0.28, y + h + 0.5, z - s * sx * 0.2 - c * sz * 0.28, 0.8, rh + 0.7, 0.8, 'brick', ry);      // (the chimney)
}
// a lattice tower (pylons, crane masts): 4 legs + braces
function lattice(m, x, z, y0, h, base, top, mat = 'steel', r = 0.12, bands = 6) {
  const corner = (k, t) => { const s = lerp(base, top, t) / 2, a = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k]; return [x + a[0] * s, y0 + h * t, z + a[1] * s]; };
  for (let k = 0; k < 4; k++) cap(m, corner(k, 0), corner(k, 1), r, mat);
  for (let b = 1; b <= bands; b++) {
    const t0 = (b - 1) / bands, t1 = b / bands;
    for (let k = 0; k < 4; k++) {
      cap(m, corner(k, t1), corner((k + 1) % 4, t1), r * 0.6, mat);
      cap(m, corner(k, t0), corner((k + 1) % 4, t1), r * 0.45, mat);
    }
  }
}
// an open concrete frame (no walls): columns and floor slabs, with holes in the slabs
function frame(m, x0, z0, nx, nz, bay, floors, fh, mat = 'concrete', holes = []) {
  const W = nx * bay, D = nz * bay, y = gh(m, x0 + W / 2, z0 + D / 2);
  for (let i = 0; i <= nx; i++) for (let k = 0; k <= nz; k++) box(m, x0 + i * bay, y - 0.5, z0 + k * bay, 0.6, floors * fh + 0.5, 0.6, mat);
  for (let f = 1; f <= floors; f++) {
    for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
      if (holes.some(hh => hh[0] === i && hh[1] === k && (hh[2] == null || hh[2] === f))) continue;
      box(m, x0 + (i + 0.5) * bay, y + f * fh - 0.35, z0 + (k + 0.5) * bay, bay + 0.6, 0.35, bay + 0.6, mat);
    }
  }
}

// ============================================================================================
// the maps
// ============================================================================================
const LOOKS = {
  overcast: { sky: ['#7d8c9c', '#cfd5d8'], fog: '#c3c9cc', fogFar: 330, sun: '#fff4e4', sunI: 1.7, sunDir: [0.4, 0.75, 0.3], hemi: ['#dfe7ee', '#6e6a60', 1.5], amb: 'industrial' },
  clear: { sky: ['#3f86d6', '#dceaf5'], fog: '#d5e3ee', fogFar: 520, sun: '#fff2dc', sunI: 2.6, sunDir: [-0.45, 0.62, 0.35], hemi: ['#d4e6ff', '#8a7d68', 1.25], amb: 'village' },
  valley: { sky: ['#4a8fd8', '#e6eef0'], fog: '#cfdde4', fogFar: 600, sun: '#fff0d4', sunI: 2.7, sunDir: [0.5, 0.55, -0.4], hemi: ['#d2e6ff', '#6c7a4a', 1.3], amb: 'snow' },
  meadow: { sky: ['#4b92dc', '#e2eef4'], fog: '#d8e6ec', fogFar: 420, sun: '#fff3dc', sunI: 2.6, sunDir: [-0.3, 0.7, 0.45], hemi: ['#d4e8ff', '#6f8048', 1.3], amb: 'village' },
  hangar: { sky: ['#20242a', '#2b3038'], fog: '#1d2126', fogFar: 260, sun: '#e8eeff', sunI: 0.9, sunDir: [0.2, 1, 0.1], hemi: ['#9aa6b8', '#3a3a3a', 1.6], amb: 'industrial', indoor: true },
  ridge: { sky: ['#4a8ed8', '#e4eef2'], fog: '#d6e4ea', fogFar: 560, sun: '#fff1d8', sunI: 2.7, sunDir: [-0.5, 0.6, 0.35], hemi: ['#d4e8ff', '#6d7c48', 1.3], amb: 'village' },
  canyon: { sky: ['#5b8fcf', '#f3dcc0'], fog: '#e8d2b6', fogFar: 600, sun: '#fff0d8', sunI: 2.8, sunDir: [0.55, 0.5, 0.3], hemi: ['#cfe0ff', '#9a6a44', 1.3], amb: 'desert' },
};

// ---------- Bando: an abandoned factory yard ----------
function bando() {
  const m = begin({ id: 'bando', name: 'Bando', kind: 'free', seed: 11, size: [260, 260], ceil: 95, res: 2, look: LOOKS.overcast,
    desc: 'An empty factory yard: a roofless hall, a concrete frame, a chimney and a water tower to dive.',
    groundMat: 'yard' });
  m.height = (x, z) => {
    const edge = Math.min(x, z, 260 - x, 260 - z);
    return 0.35 * (fbm(x / 22, z / 22, 3, 2) - 0.5) + 7 * (1 - sstep(4, 30, edge));
  };
  // the big hall: 80 × 40, 14 m tall, walls full of window holes, half its roof gone
  const X0 = 70, X1 = 150, Z0 = 60, Z1 = 100, H = 14, T = 0.7;
  for (const zw of [Z0, Z1]) {
    // the low wall (0–3 m) with gaps knocked through under some windows, piers between the windows, the wall above them
    const gaps = zw === Z0 ? [98] : [82, 130];
    let from = X0 - T / 2;
    for (const g of [...gaps, Infinity]) {
      const to = Math.min(g - 3, X1 + T / 2);
      if (to > from) box(m, (from + to) / 2, -0.5, zw, to - from, 3.5, T, 'brick');
      from = g + 3;
    }
    box(m, (X0 + X1) / 2, 10, zw, X1 - X0 + T, H - 10, T, 'brick');
    for (let x = X0; x <= X1; x += 8) box(m, x, 3, zw, 2, 7, T, 'brick');
  }
  for (const xw of [X0, X1]) {
    box(m, xw, -0.5, Z0 + 7.5, T, H + 0.5, 15, 'brick');
    box(m, xw, -0.5, Z1 - 7.5, T, H + 0.5, 15, 'brick');
    box(m, xw, 9.5, (Z0 + Z1) / 2, T, H - 9.5, 10.5, 'brick');
  }
  // roof trusses every 10 m, roof sheets on some bays, columns down the middle
  for (let x = X0 + 10; x < X1; x += 10) {
    cap(m, [x, H, Z0], [x, H, Z1], 0.25, 'rust');
    cap(m, [x, H, Z0], [x, H + 4, (Z0 + Z1) / 2], 0.18, 'rust');
    cap(m, [x, H + 4, (Z0 + Z1) / 2], [x, H, Z1], 0.18, 'rust');
    cyl(m, x, -0.5, (Z0 + Z1) / 2, 0.4, H + 4.5, 'rust');
  }
  for (const [a, b] of [[X0, X0 + 20], [X0 + 40, X0 + 50], [X1 - 10, X1]]) {
    for (const side of [0, 1]) {
      const z0 = side ? (Z0 + Z1) / 2 : Z0, z1 = side ? Z1 : (Z0 + Z1) / 2;
      if (a === X0 + 40 && side === 1) continue;
      deco(m, 'sheet', { x0: a, x1: b, z0, z1, y0: side ? H + 4 : H, y1: side ? H : H + 4 });
      // the sheet as collision: a thin sloping slab made of steps
      for (let k = 0; k < 6; k++) {
        const t = (k + 0.5) / 6, zz = lerp(z0, z1, t), yy = lerp(side ? H + 4 : H, side ? H : H + 4, t);
        box(m, (a + b) / 2, yy - 0.1, zz, b - a, 0.25, (z1 - z0) / 6 + 0.1, 'sheet', 0, { novis: true });
      }
    }
  }
  // a mezzanine inside, along the north wall
  box(m, 92, 6, 66.5, 36, 0.4, 12, 'concrete');
  for (let x = 76; x <= 108; x += 8) cyl(m, x, -0.5, 72, 0.3, 6.5, 'rust');
  deco(m, 'rail', { a: [74, 7.2, 72.5], b: [110, 7.2, 72.5] });
  cap(m, [74, 7.2, 72.5], [110, 7.2, 72.5], 0.05, 'rust', { novis: true });

  // the skeleton: a 4-storey concrete frame with holes in the floors
  frame(m, 172, 136, 4, 3, 6, 4, 4, 'concrete', [[0, 0], [3, 2, 2], [1, 2, 3], [2, 1, 4], [3, 0, 1]]);
  cyl(m, 178, 16.05, 145, 2.2, 4, 'tank'); cone(m, 178, 20.05, 145, 2.4, 1.2, 'tank');
  // the chimney
  cyl(m, 118, -1, 182, 3, 49, 'brick'); cyl(m, 118, 44, 182, 3.4, 2, 'concrete');
  // two tanks with a pipe rack running from them to the hall
  cyl(m, 36, -1, 150, 8, 12, 'rust'); cyl(m, 36, -1, 182, 6, 15, 'rust');
  for (let z = 100; z <= 150; z += 12.5) {
    box(m, 56, -0.5, z, 0.5, 8, 0.5, 'steel'); box(m, 60, -0.5, z, 0.5, 8, 0.5, 'steel');
    box(m, 58, 7.5, z, 4.8, 0.4, 0.5, 'steel');
  }
  cap(m, [57, 8.4, 100], [57, 8.4, 152], 0.45, 'pipe'); cap(m, [59, 8.3, 100], [59, 8.3, 152], 0.3, 'pipe');
  cap(m, [57, 8.4, 152], [44, 8.4, 152], 0.45, 'pipe'); cap(m, [57, 8.4, 100], [X0, 8.4, 100 - 4], 0.45, 'pipe');
  cap(m, [59, 8.3, 100], [X0, 8.3, 97], 0.3, 'pipe');
  // the water tower: four legs, a tank on top
  const wx = 205, wz = 55;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) cap(m, [wx + a * 5.07, -0.5, wz + b * 5.07], [wx + a * 2.6, 17, wz + b * 2.6], 0.3, 'rust');
  for (const yy of [6, 12]) { const s = lerp(5, 2.6, yy / 17); for (const [a, b, c, d] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) cap(m, [wx + a * s, yy, wz + b * s], [wx + c * s, yy, wz + d * s], 0.14, 'rust'); }
  cyl(m, wx, 17, wz, 4.2, 6, 'tank'); cone(m, wx, 23, wz, 4.5, 2.5, 'tank');
  // shipping containers
  const cols = ['cont1', 'cont2', 'cont3', 'cont4'];
  for (const [x, z, ry, n] of [[176, 92, 0, 3], [176, 98.5, 0, 2], [188, 106, 0.4, 1], [196, 88, Math.PI / 2, 2], [168, 110, 1.2, 1], [208, 112, 0.1, 3]]) {
    const y = lowest(m, x, z, 12, 2.45, ry) - 0.03;
    for (let k = 0; k < n; k++) box(m, x, y + k * 2.6, z, 12, 2.6, 2.45, cols[Math.floor(rnd() * 4)], ry + (rnd() - 0.5) * 0.06);
  }
  // power pylons with lines across the yard
  for (const [x, z] of [[20, 30], [130, 24], [240, 30]]) { const y = lowest(m, x, z, 7.4) - 0.3, up = gh(m, x, z) - 0.5 - y; lattice(m, x, z, y, 30 + up, 7, 1.6, 'steel', 0.14, 7); box(m, x, 27, z, 1, 0.6, 12, 'steel'); }
  deco(m, 'wires', { pts: [[20, 27.6, 24], [130, 27.6, 18], [240, 27.6, 24]] });
  deco(m, 'wires', { pts: [[20, 27.6, 36], [130, 27.6, 30], [240, 27.6, 36]] });
  // broken walls and rubble
  for (let i = 0; i < 14; i++) {
    const x = 20 + rnd() * 220, z = 115 + rnd() * 110;
    if (Math.hypot(x - 118, z - 182) < 12 || (x > 160 && x < 210 && z > 130 && z < 165) || (x > 25 && x < 50 && z > 135 && z < 195) || z > 212) continue;
    box(m, x, gh(m, x, z) - 0.5, z, 4 + rnd() * 9, 1.5 + rnd() * 3.5, 0.5, 'concrete', rnd() * 3);
  }
  for (let i = 0; i < 30; i++) {
    const x = 8 + rnd() * 244, z = 8 + rnd() * 244;
    if ((x > 60 && x < 230 && z > 40 && z < 200) || (x > 30 && x < 75 && z > 215)) continue;
    tree(m, x, z, 7 + rnd() * 7, rnd() < 0.3 ? 'dead' : 'leaf');
  }
  for (let i = 0; i < 6; i++) pad(m, 40 + i * 5, 228, 0);
  return m;
}

// ---------- Skyline: city blocks ----------
function skyline() {
  const N = 5, BLK = 56, ST = 18, S = N * (BLK + ST) + ST;
  const m = begin({ id: 'skyline', name: 'Skyline', kind: 'free', seed: 23, size: [S, S], ceil: 150, res: 4, look: LOOKS.clear,
    desc: 'City blocks: towers with a sky bridge, a crane over a building site, a car park and a railway on stilts.',
    groundMat: 'city', streets: { n: N, blk: BLK, st: ST } });
  const o = i => ST + i * (BLK + ST);          // a block's west / north edge
  const FAC = ['facade1', 'facade2', 'facade3', 'facade4'];
  const special = { '1,1': 'twins', '3,1': 'garage', '2,2': 'park', '1,3': 'site', '3,3': 'spire' };
  for (let i = 0; i < N; i++) for (let k = 0; k < N; k++) {
    const x0 = o(i) + 3, z0 = o(k) + 3, w = BLK - 6, cx = x0 + w / 2, cz = z0 + w / 2;
    const sp = special[`${i},${k}`];
    if (sp === 'twins') {
      building(m, cx - 13, cz, 18, 20, 96, 'facade2', 0, false);
      building(m, cx + 13, cz, 18, 20, 88, 'facade2', 0, false);
      box(m, cx, 60, cz, 8.2, 5, 6, 'glass');           // the sky bridge (fly under it, or over it)
      cap(m, [cx - 13, 96.5, cz], [cx - 13, 118, cz], 0.18, 'steel');
    } else if (sp === 'garage') {
      // a car park: open floors on columns
      for (let f = 0; f < 6; f++) box(m, cx, f * 3.6 + 3.2, cz, w - 4, 0.4, w - 14, 'concrete');
      for (let a = -2; a <= 2; a++) for (let b = -1; b <= 1; b++) box(m, cx + a * (w - 6) / 4, -0.5, cz + b * (w - 16) / 2, 0.7, 6 * 3.6 + 4, 0.7, 'concrete');
      for (let f = 1; f < 7; f++) for (const s of [-1, 1]) box(m, cx, f * 3.6 - 0.4, cz + s * ((w - 14) / 2 - 0.1), w - 4, 0.9, 0.25, 'parapet');
      deco(m, 'cars', { x: cx, z: cz, w: w - 6, d: w - 16, floors: 6, fh: 3.6 });
    } else if (sp === 'park') {
      for (let t = 0; t < 26; t++) {
        const x = x0 + 3 + rnd() * (w - 6), z = z0 + 3 + rnd() * (w - 6);
        if (Math.hypot(x - cx, z - cz) < 11 || (z > cz + 10 && Math.abs(x - cx) < 17)) continue;
        tree(m, x, z, 8 + rnd() * 6, 'leaf');
      }
      cyl(m, cx, 0, cz, 4.5, 0.8, 'stone'); cyl(m, cx, 0.8, cz, 0.6, 2.6, 'stone'); sph(m, cx, 3.6, cz, 1.1, 'stone');
      deco(m, 'pond', { x: cx, z: cz, r: 4 });
      for (let a = 0; a < 6; a++) pad(m, cx - 12.5 + a * 5, cz + 16, 0);
    } else if (sp === 'site') {
      // a building going up: a tall concrete frame and a tower crane
      frame(m, x0 + 4, z0 + 4, 3, 3, 8, 9, 3.6, 'concrete', [[1, 1, 9], [0, 2, 8], [2, 0, 9], [2, 2, 7], [0, 0, 9]]);
      const mx = x0 + w - 8, mz = z0 + w - 8;
      lattice(m, mx, mz, -0.5, 66, 2.2, 2.2, 'crane', 0.12, 22);
      cap(m, [mx, 66, mz], [mx - 48, 66, mz], 0.35, 'crane'); cap(m, [mx, 66, mz + 1.1], [mx - 48, 66, mz + 1.1], 0.2, 'crane');
      cap(m, [mx, 66, mz], [mx + 14, 66, mz], 0.4, 'crane');
      box(m, mx + 11, 63.5, mz, 4, 2.6, 2.5, 'concrete');
      cap(m, [mx, 72, mz], [mx - 46, 66.4, mz], 0.06, 'steel'); cap(m, [mx, 72, mz], [mx + 13, 66.4, mz], 0.06, 'steel');
      box(m, mx - 0.1, 64, mz, 3, 2.5, 2.6, 'cab');
      deco(m, 'hook', { x: mx - 30, y0: 66, y1: 30, z: mz });
      cap(m, [mx - 30, 66, mz], [mx - 30, 30, mz], 0.05, 'steel', { novis: true });
      box(m, mx - 30, 28.6, mz, 1.2, 1.4, 1.2, 'cont1');
    } else if (sp === 'spire') {
      building(m, cx, cz, 26, 26, 112, 'facade3', 0, false);
      building(m, cx, cz, 16, 16, 128, 'glass', 0, false);
      cap(m, [cx, 128.5, cz], [cx, 146, cz], 0.35, 'steel');
    } else {
      // ordinary block: one to four buildings
      const split = rnd();
      const parts = split < 0.3 ? [[0, 0, 1, 1]] : split < 0.65 ? [[0, 0, 0.5, 1], [0.5, 0, 1, 1]] : [[0, 0, 0.5, 0.5], [0.5, 0, 1, 0.5], [0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1]];
      for (const [a, b, c, d] of parts) {
        const bw = (c - a) * w - 3, bd = (d - b) * w - 3;
        const h = 9 + Math.floor(rnd() * 14) * 4 + (i === 2 || k === 2 ? 12 : 0);
        building(m, x0 + (a + c) / 2 * w, z0 + (b + d) / 2 * w, bw, bd, h, FAC[Math.floor(rnd() * 4)]);
      }
    }
  }
  // a railway on stilts along one street
  const rz = o(3) - ST / 2;
  for (let x = 6; x <= S - 6; x += 16) { box(m, x, -0.5, rz, 1.2, 9.5, 1.6, 'concrete'); }
  box(m, S / 2, 9, rz, S - 4, 1.2, 6, 'concrete');
  box(m, S / 2, 10.2, rz - 2.9, S - 4, 1, 0.25, 'parapet'); box(m, S / 2, 10.2, rz + 2.9, S - 4, 1, 0.25, 'parapet');
  deco(m, 'train', { x: S * 0.3, y: 10.2, z: rz });
  box(m, S * 0.3, 10.2, rz, 40, 3.4, 3, 'train', 0, { novis: true });
  // street lamps
  for (let i = 0; i <= N; i++) for (let k = 0; k < N * 3; k++) {
    const x = o(i) - ST / 2 - 7.5, z = ST + k * (BLK + ST) / 3 + 10;
    if (Math.abs(z - rz) < 6) continue;
    cap(m, [x, 0, z], [x, 7, z], 0.1, 'steel'); deco(m, 'lamp', { x, y: 7, z });
  }
  return m;
}

// ---------- Valley: hills, a river, woods ----------
function valley() {
  const S = 400;
  const m = begin({ id: 'valley', name: 'Valley', kind: 'free', seed: 37, size: [S, S], ceil: 170, res: 2, look: LOOKS.valley,
    desc: 'A green valley: a river with a waterfall, a stone bridge, a farm, wind turbines on the ridge and a rock arch.',
    groundMat: 'grass' });
  const riverX = z => 190 + 46 * Math.sin(z / 75) + 14 * Math.sin(z / 23 + 1);
  const STEP = 110;              // the waterfall: upstream (z < STEP) the valley floor is higher
  m.riverX = riverX;
  m.height = (x, z) => {
    const edge = Math.min(x, z, S - x, S - z);
    const rx = riverX(z), d = Math.abs(x - rx);
    const up = 13 * sstep(STEP + 4, STEP - 4, z);
    let h = up + 8 * (fbm(x / 90, z / 90, 4, 5) - 0.4) + 22 * sstep(30, 140, d) * fbm(x / 60 + 7, z / 60, 3, 9);
    h += 4 * sstep(14, 40, d);
    if (d < 13) h = lerp(h, up - 1.8, sstep(13, 6, d));       // the river bed
    // a lake in a bowl
    const ld = Math.hypot(x - 300, z - 300);
    if (ld < 55) h = lerp(h, -2.5, sstep(55, 30, ld));
    h += 85 * (1 - sstep(10, 75, edge)) * (0.6 + 0.4 * fbm(x / 40, z / 40, 3, 3));
    return h;
  };
  m.waters.push({ y: 0.6, x0: 0, z0: STEP, x1: S, z1: S });
  m.waters.push({ y: 13.4, x0: 0, z0: 0, x1: S, z1: STEP });
  deco(m, 'fall', { x: riverX(STEP), z: STEP, y0: 0.6, y1: 13.4, w: 18 });
  // the stone bridge over the river
  const bz = 200, bx = riverX(bz);
  const deckY = gh(m, bx + 30, bz) + 0.5;
  box(m, bx, deckY + 6, bz, 44, 1.2, 6, 'stone', 0.0);
  for (const s of [-1, 1]) { box(m, bx + s * 9, -2, bz, 3, deckY + 8, 6, 'stone'); box(m, bx + s * 22, -2, bz, 3, deckY + 8, 6.4, 'stone'); }
  box(m, bx, deckY + 7.2, bz - 2.8, 44, 1, 0.4, 'stone'); box(m, bx, deckY + 7.2, bz + 2.8, 44, 1, 0.4, 'stone');
  // the farm: a barn, a house, a silo, fields
  const fx = 110, fz = 300;
  house(m, fx, fz, 14, 22, 7, 0.3, 'barn', 'tin');
  house(m, fx + 26, fz + 14, 9, 11, 5.5, 0.3, 'plaster', 'tiles');
  cyl(m, fx - 14, gh(m, fx - 14, fz - 10) - 1, fz - 10, 3, 17, 'silo'); sph(m, fx - 14, gh(m, fx - 14, fz - 10) + 16, fz - 10, 3, 'silo');
  for (let a = 0; a < 6; a++) pad(m, fx + 8 + a * 5, fz - 22, Math.PI * 0.85);
  deco(m, 'field', { x0: 82, z0: 321, x1: 150, z1: 335 });      // (the mountain starts right behind it)
  // wind turbines on the eastern ridge (the blades spin and are solid)
  for (const z of [120, 190, 260]) {
    const x = 330 + (z % 3) * 4, y = gh(m, x, z);
    const foot = lowest(m, x, z, 2.8) - 1;
    cyl(m, x, foot, z, 1.3, y + 56 - foot, 'white');
    box(m, x, y + 56, z, 2.4, 2.6, 6.5, 'white', Math.PI / 2 + 0.25);
    m.rotors.push({ x, y: y + 57.3, z, yaw: Math.PI / 2 + 0.25, len: 24, hub: 3.7, speed: 0.9 + (z % 7) * 0.05 });
  }
  // a rock arch on the west slopes
  const ax = 70, az = 150, ag = gh(m, ax, az);
  for (let k = 0; k <= 14; k++) {
    const a = (k / 14) * Math.PI, r = 4.2 - Math.sin(a) * 1.6;
    sph(m, ax + Math.cos(a) * 14, ag + Math.sin(a) * 16 + 1, az + Math.sin(k * 1.7) * 0.8, r, 'rock');
  }
  // rocks
  for (let i = 0; i < 40; i++) { const x = 15 + rnd() * 370, z = 15 + rnd() * 370; if (Math.abs(x - riverX(z)) < 16) continue; const r = 1 + rnd() * 2.6; if (Math.hypot(x - fx, z - fz) < 15 || Math.hypot(x - fx - 26, z - fz - 14) < 9) continue; sph(m, x, gh(m, x, z) + 0.4, z, r, 'rock'); }
  // woods: pines on the slopes, round trees by the water
  let n = 0;
  for (let i = 0; i < 1400 && n < 520; i++) {
    const x = 8 + rnd() * (S - 16), z = 8 + rnd() * (S - 16);
    const d = Math.abs(x - riverX(z));
    if (d < 15 || Math.hypot(x - 300, z - 300) < 48 || (x > 50 && x < 160 && z > 270 && z < 380) || Math.hypot(x - bx, z - bz) < 30 || Math.hypot(x - ax, z - az) < 22 || x > 312 && x < 352 && z > 100 && z < 280) continue;
    const dens = fbm(x / 50, z / 50, 3, 17);
    if (dens < 0.48) continue;
    tree(m, x, z, 9 + rnd() * 9, d < 40 && rnd() < 0.6 ? 'leaf' : 'pine');
    n++;
  }
  return m;
}

// ---------- Meadow Cup: the beginners' circuit on a field ----------
function meadow() {
  const S = 240;
  const m = begin({ id: 'meadow', name: 'Meadow Cup', kind: 'race', seed: 51, size: [S, S], ceil: 80, res: 2, look: LOOKS.meadow,
    desc: 'A grass field with flags and tents. Wide gates, a ring, an arch and one dive gate on a tower.', groundMat: 'grass' });
  m.height = (x, z) => 1.4 * (fbm(x / 45, z / 45, 3, 21) - 0.5) + 14 * (1 - sstep(4, 34, Math.min(x, z, S - x, S - z)));
  course(m, [
    { x: 120, z: 188, up: 1.8, kind: 'arch', w: 6, h: 4.2, yaw: 0, color: 'start' },
    { x: 120, z: 148, up: 1.7 },
    { x: 134, z: 110, up: 4, h: 2.8 },
    { x: 166, z: 80, up: 4.6, kind: 'ring' },
    { x: 196, z: 58, up: 2.2, kind: 'arch' },
    { x: 172, z: 30, up: 1.9 },
    { x: 130, z: 36, up: 9, pitch: -Math.PI / 2, yaw: Math.PI / 2, w: 3.6, h: 3.6 },
    { x: 98, z: 60, up: 1.6 },
    { x: 72, z: 92, up: 1.9, kind: 'arch' },
    { x: 58, z: 132, up: 3.2, kind: 'ring' },
    { x: 66, z: 176, up: 2.2 },
    { x: 92, z: 208, up: 1.9, yaw: -Math.PI / 2 - 0.35 },
  ]);
  // the dive gate stands on a scaffold tower: platform under it is open
  // flags at the turns, tents and banners by the start
  for (const [x, z] of [[205, 40], [52, 112], [80, 222], [150, 24], [40, 150]]) deco(m, 'flag', { x, y: gh(m, x, z), z, c: rnd() });
  for (const [x, z] of [[150, 205], [160, 205], [170, 205]]) { box(m, x, gh(m, x, z) - 0.3, z, 7, 2.8, 5, 'tent', 0, { novis: true }); deco(m, 'tent', { x, y: gh(m, x, z), z, c: rnd() }); }
  for (let z = 152; z <= 184; z += 8) for (const s of [-1, 1]) deco(m, 'banner', { x: 120 + s * 8, y: gh(m, 120 + s * 8, z), z, ry: s * Math.PI / 2 });
  for (let i = 0; i < 18; i++) {
    const x = 30 + rnd() * 180, z = 30 + rnd() * 180;
    if (m.gates.some(g => Math.hypot(g.c[0] - x, g.c[2] - z) < 14) || Math.hypot(x - 120, z - 205) < 22) continue;
    const y = lowest(m, x, z, 1.5) - 0.05;
    cyl(m, x, y, z, 0.75, gh(m, x, z) + 1.2 - y, 'hay');
  }
  for (let i = 0; i < 60; i++) {
    const x = 6 + rnd() * (S - 12), z = 6 + rnd() * (S - 12);
    if (x > 30 && x < 215 && z > 14 && z < 228) continue;
    tree(m, x, z, 8 + rnd() * 8, rnd() < 0.5 ? 'leaf' : 'pine');
  }
  for (let i = 0; i < 6; i++) pad(m, 108 + i * 4.8, 202, 0);
  return m;
}

// ---------- Hangar: an indoor circuit ----------
function hangar() {
  const W = 150, D = 72, H = 24;
  const m = begin({ id: 'hangar', name: 'Hangar', kind: 'race', seed: 67, size: [W, D], ceil: H, hardCeil: true, res: 4, look: LOOKS.hangar,
    desc: 'A huge aircraft hangar at night: glowing gates under a wing, over a crane beam, through a tunnel of containers.',
    groundMat: 'hangar', indoor: { W, D, H } });
  // a cargo plane (our own shape): fuselage, wings, engines, tail
  const px = 46, pz = 40;
  cap(m, [px - 17, 3.8, pz], [px + 15, 3.8, pz], 2.4, 'plane');
  sph(m, px + 16, 3.6, pz, 2.2, 'plane');
  box(m, px, 5.2, pz, 4.8, 0.5, 40, 'plane');
  for (const s of [-1, 1]) { cap(m, [px - 3, 4.2, pz + s * 9], [px + 3.5, 4.2, pz + s * 9], 1, 'engine'); deco(m, 'prop', { x: px + 3.8, y: 4.2, z: pz + s * 9 }); }
  box(m, px - 16, 5.5, pz, 3.2, 6, 0.5, 'plane');
  box(m, px - 16, 6.5, pz, 2.6, 0.35, 14, 'plane');
  for (const [x, z] of [[px + 12, pz], [px - 2, pz - 4], [px - 2, pz + 4]]) cap(m, [x, 0, z], [x, 2, z], 0.25, 'steel');
  // a small jet
  const jx = 108, jz = 16;
  cap(m, [jx - 9, 2.4, jz], [jx + 9, 2.4, jz], 1.3, 'white'); sph(m, jx + 9.6, 2.3, jz, 1.2, 'white');
  box(m, jx - 1, 1.8, jz, 3, 0.3, 16, 'white'); box(m, jx - 9, 3.4, jz, 2.2, 3.2, 0.3, 'white');
  // racks along the north wall
  for (let x = 66; x <= 140; x += 22) { box(m, x, 0, 3.2, 18, 8, 2.4, 'rack'); deco(m, 'boxes', { x, z: 3.2, w: 18, d: 2.4, h: 8 }); }
  // the overhead crane beam across the middle
  box(m, 82, 18, D / 2, 2.2, 1.6, D, 'crane');
  box(m, 82, 16.2, 30, 2.6, 1.8, 3, 'cab');
  // a tunnel of containers (two rows of two, a roof across)
  for (let x = 102; x <= 124; x += 12.2) {
    for (const z of [54.2, 65.8]) { box(m, x, 0, z, 12, 2.6, 2.45, x > 110 ? 'cont2' : 'cont1'); box(m, x, 2.6, z, 12, 2.6, 2.45, 'cont3'); }
  }
  for (let x = 98; x <= 128; x += 2.5) box(m, x, 5.2, 60, 2.44, 2.6, 14.1, 'cont4');
  // the catwalk along the south wall
  box(m, 75, 9.6, 69, 130, 0.4, 5.8, 'grate');
  for (let x = 12; x <= 138; x += 14) cap(m, [x, 0, 66.3], [x, 9.6, 66.3], 0.15, 'steel');
  cap(m, [10, 11, 66.2], [140, 11, 66.2], 0.05, 'steel');
  deco(m, 'rail', { a: [10, 11, 66.2], b: [140, 11, 66.2] });
  // the gates (glowing LEDs)
  course(m, [
    { x: 16, z: 40, up: 2.4, kind: 'led', yaw: 0, color: 'start', w: 4.4, h: 3 },
    { x: 26, z: 14, up: 2.6, kind: 'led' },
    { x: 44, z: 24, up: 2.1, kind: 'led' },
    { x: 72, z: 30, up: 7, kind: 'led' },
    { x: 92, z: 36, up: 21.4, kind: 'led', yaw: -Math.PI / 2 },
    { x: 114, z: 40, up: 12, kind: 'led', pitch: -Math.PI / 2, yaw: -Math.PI / 2, w: 3.8, h: 3.8 },
    { x: 136, z: 50, up: 3, kind: 'ring', w: 4 },
    { x: 112, z: 60, up: 2.2, kind: 'led', yaw: Math.PI / 2 },
    { x: 78, z: 66, up: 5, kind: 'led', yaw: Math.PI / 2 },
    { x: 48, z: 67.5, up: 11.6, kind: 'led', yaw: Math.PI / 2, floor: 10, h: 2.6 },
    { x: 24, z: 60, up: 4, kind: 'led' },
  ]);
  // lamps under the roof
  for (let x = 12; x < W; x += 22) for (let z = 12; z < D; z += 24) deco(m, 'hlamp', { x, y: H - 1.5, z });
  for (let i = 0; i < 6; i++) pad(m, 8 + i * 4, 50, 0);
  return m;
}

// ---------- Canyon Run: a loop through a desert gorge ----------
function canyon() {
  const S = 440, C = 220;
  const m = begin({ id: 'canyon', name: 'Canyon Run', kind: 'race', seed: 89, size: [S, S], ceil: 130, res: 2, look: LOOKS.canyon,
    desc: 'A long, fast loop through a desert gorge: a rock arch, a rock tunnel and an old trestle bridge.', groundMat: 'desert' });
  const loop = [];
  const R = (th) => 140 + 22 * Math.sin(3 * th + 0.4) + 12 * Math.cos(5 * th + 1);
  for (let i = 0; i < 360; i++) { const th = (i / 360) * Math.PI * 2; loop.push([C + R(th) * Math.cos(th), C + R(th) * Math.sin(th), th]); }
  const width = (th) => 32 + 8 * Math.sin(4 * th + 2) + 50 * Math.exp(-((((th - Math.PI / 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI) ** 2) / 0.06);
  // distance from a point to the loop (and where along it)
  const grid = new Map(), GS = 20;
  loop.forEach((p, i) => { const k = `${Math.floor(p[0] / GS)},${Math.floor(p[1] / GS)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const near = (x, z) => {
    let best = 1e9, bi = 0;
    const gx = Math.floor(x / GS), gz = Math.floor(z / GS);
    for (let r = 1; r <= 4 && best > ((r - 1) * GS) ** 2; r++) {
      for (let a = gx - r; a <= gx + r; a++) for (let b = gz - r; b <= gz + r; b++) {
        for (const i of grid.get(`${a},${b}`) || []) { const p = loop[i], d = (p[0] - x) ** 2 + (p[1] - z) ** 2; if (d < best) { best = d; bi = i; } }
      }
    }
    return [Math.sqrt(best), bi];
  };
  m.loop = loop;
  m.height = (x, z) => {
    const [d, i] = near(x, z), th = loop[i][2], w = width(th) / 2;
    const plateau = 34 + 6 * fbm(x / 70, z / 70, 3, 4) + 30 * (1 - sstep(5, 45, Math.min(x, z, S - x, S - z)));
    const t = (d - w) / 9;
    // terraced walls
    const wall = sstep(0, 1, t) * 0.75 + 0.25 * sstep(0.6, 1.8, t);
    const floor = 1.2 * fbm(x / 25, z / 25, 2, 8) + (d < w * 0.35 ? -0.4 : 0);
    return lerp(floor, plateau, Math.min(1, wall));
  };
  const at = (th) => { const i = Math.round(((th % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) / (Math.PI * 2) * 360) % 360; return loop[i]; };
  const dirAt = (th) => { const a = at(th - 0.01), b = at(th + 0.01); return yawTo(a[0], a[1], b[0], b[1]); };
  // gates along the loop (the way round: growing th)
  const list = [];
  const kinds = ['arch', 'square', 'ring', 'square', 'arch', 'square', 'ring', 'square', 'arch', 'square', 'ring', 'square', 'square', 'ring'];
  const N = 14, th0 = Math.PI / 2;
  for (let k = 0; k < N; k++) {
    const th = th0 + (k / N) * Math.PI * 2, p = at(th);
    const e = { x: p[0], z: p[1], yaw: dirAt(th), up: k === 0 ? 2.2 : 2.4 + (k % 3) * 1.6, kind: k === 0 ? 'arch' : kinds[k], w: k === 0 ? 7 : 5, h: k === 0 ? 5 : 3.4 };
    if (e.kind === 'ring') { e.w = 5.4; e.up = 4 + (k % 2) * 2; }
    if (k === 0) e.color = 'start';
    list.push(e);
  }
  course(m, list);
  // a natural rock arch over gate 3
  const g3 = m.gates[3], a3 = g3.c;
  for (let k = 0; k <= 16; k++) {
    const a = (k / 16) * Math.PI, r = 3.6 - Math.sin(a) * 1.2;
    const lx = Math.cos(a) * 13, ly = Math.sin(a) * 15;
    sph(m, a3[0] + g3.u[0] * lx + g3.n[0] * 4, gh(m, a3[0], a3[2]) + ly + 1.5, a3[2] + g3.u[2] * lx + g3.n[2] * 4, r, 'rock');
  }
  // a rock roof over the gorge (a tunnel) by gate 6, and the trestle bridge by gate 10
  const g6 = m.gates[6];
  for (let s = -22; s <= 22; s += 5.5) {
    const cx = g6.c[0] + g6.n[0] * s, cz = g6.c[2] + g6.n[2] * s;
    box(m, cx, 13 + Math.sin(s) * 0.8, cz, 70, 26, 6, 'rock', g6.yaw);
  }
  const g10 = m.gates[10], tb = 26;
  for (let s = -33.75; s <= 34; s += 7.5) {
    const cx = g10.c[0] + g10.n[0] * 10 + g10.u[0] * s, cz = g10.c[2] + g10.n[2] * 10 + g10.u[2] * s, y0 = gh(m, cx, cz);
    if (tb - y0 > 1) {
      cap(m, [cx, lowest(m, cx, cz, 1) - 0.3, cz], [cx, tb, cz], 0.35, 'wood');
      for (const s2 of [-2.5, 2.5]) { const ax = cx + g10.n[0] * s2, az = cz + g10.n[2] * s2, ay = Math.min(tb - 0.5, lowest(m, ax, az, 0.8) - 0.3); cap(m, [ax, ay, az], [cx, tb, cz], 0.25, 'wood'); }
    }
  }
  box(m, g10.c[0] + g10.n[0] * 10, tb, g10.c[2] + g10.n[2] * 10, 2.8, 1, 74, 'wood', g10.yaw + Math.PI / 2);
  // boulders and dead trees in the gorge (away from the gates)
  for (let i = 0; i < 90; i++) {
    const th = rnd() * Math.PI * 2, p = at(th), w = width(th) / 2;
    const off = (rnd() - 0.5) * w * 1.6, dx = Math.cos(th) * off, dz = Math.sin(th) * off;
    const x = p[0] + dx, z = p[1] + dz;
    if (m.gates.some(g => Math.hypot(g.c[0] - x, g.c[2] - z) < 16)) continue;
    if (rnd() < 0.7) sph(m, x, gh(m, x, z), z, 1 + rnd() * 2.2, 'rock'); else tree(m, x, z, 5 + rnd() * 4, 'dead');
  }
  // the start: pads in the wide basin, behind gate 0
  const g0 = m.gates[0];
  for (let i = 0; i < 6; i++) {
    const s = (i - 2.5) * 5, x = g0.c[0] - g0.n[0] * 14 + g0.u[0] * s, z = g0.c[2] - g0.n[2] * 14 + g0.u[2] * s;
    pad(m, x, z, g0.yaw);
  }
  return m;
}

// ---------- Laser Arena: Laser drones' own map (laserhost.js, dronelaser.js) ----------
// A neon-lit stadium at dusk (our own design). The arena (x 0–100, z 0–100): 6 m walls with an energy barrier above them up
// to the sky's edge (26 m), and cover to dodge round — a glowing core tower with a wide top and a ring above it to fly
// through, two bridges, container stacks, pylons, an open concrete frame, hovering platforms, goal arches, low barriers.
// Its east side is a building with a big screen on the roof and, behind a long glass window, the WAITING ROOM (x 102–140,
// z 30–70, ceiling 10 m): where you fly while you wait for a round, when you're out and don't want to watch, and between
// rounds. Lasers stop at the glass and the barrier. Outside, drawn only: crowd stands under canopies, floodlight towers and
// a city skyline in the haze.
export const LZ_ARENA = { x0: 0, x1: 100, z0: 0, z1: 100 };
const NEON = { cyan: '#38f2ff', orange: '#ff8a2a', pink: '#ff3fb4', lime: '#a8ff4a' };
const neon = (m, a, b, c, r = 0.06) => { if (Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.05) deco(m, 'neon', { a, b, c, r }); };
const ring = (m, x, y, z, R, c, o = {}) => deco(m, 'torus', { x, y, z, R, r: o.r || 0.07, c, ax: o.ax || 'y', spin: o.spin || 0 });
const neonRect = (m, x0, z0, x1, z1, y, c, r) => { neon(m, [x0, y, z0], [x1, y, z0], c, r); neon(m, [x1, y, z0], [x1, y, z1], c, r); neon(m, [x1, y, z1], [x0, y, z1], c, r); neon(m, [x0, y, z1], [x0, y, z0], c, r); };
// a start bay round the pad at (x, z) that faces (fx, fz); BAY: half its width, how far its side walls go back and
// forward, where its shield stands and half the shield's length (long enough that nobody sees the pad past its end)
export const BAY = { w: 3.5, back: -1.6, front: 3.9, at: 7.6, half: 7.4, h: 4.6, shield: 5.2 };
function startBay(m, x, z, fx, fz) {
  const B = BAY, rx = -fz, rz = fx, P = (f, r) => [x + fx * f + rx * r, z + fz * f + rz * r];
  const along = Math.atan2(-fz, fx), across = Math.atan2(-rz, rx);       // (a box's long side runs along x turned by ry)
  const wall = (f0, r0, f1, r1, h, ry) => {
    const a = P(f0, r0), b = P(f1, r1), cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    box(m, cx, 0, cz, L, h, 0.5, 'arenapanel', ry); box(m, cx, 0, cz, L + 0.06, 0.6, 0.56, 'hazard', ry, { nocol: true });
    neon(m, [a[0], h + 0.05, a[1]], [b[0], h + 0.05, b[1]], NEON.cyan, 0.06);
  };
  for (const s of [-1, 1]) wall(B.back, s * B.w, B.front, s * B.w, B.h, along);
  wall(B.at, -B.half, B.at, B.half, B.shield, across);
  // arrows on the shield, pointing to the two ways out
  const face = B.at - 0.3, dot = (r, y) => { const p = P(face, r); return [p[0], y, p[1]]; };
  neon(m, dot(-B.half, B.shield - 0.2), dot(B.half, B.shield - 0.2), NEON.cyan, 0.05);
  for (const s of [-1, 1]) for (const r of [1.1, 2.2, 3.3]) { neon(m, dot(s * r, 1.5), dot(s * (r + 0.7), 2.2), NEON.orange, 0.05); neon(m, dot(s * r, 2.9), dot(s * (r + 0.7), 2.2), NEON.orange, 0.05); }
  const mid = (B.front + B.at) / 2, at = (f, r, y) => { const p = P(f, r); return [p[0], y, p[1]]; };
  return [
    [at(mid, 0, 1.6), at(mid, -B.half - 2, 2)], [at(mid, 0, 1.6), at(mid, B.half + 2, 2)],
    [at(1, 0, B.shield + 2.4), at(B.at + 3, 0, B.shield + 2.4)], [at(-4, 0, 2.5)],
  ];
}
function laserarena() {
  const look = { sky: ['#131a3e', '#f08a5c'], fog: '#3b3352', fogFar: 520, sun: '#ffb27a', sunI: 1.6, sunDir: [-0.5, 0.42, 0.55], hemi: ['#a9b6ff', '#4a3a44', 1.45], amb: 'industrial' };
  const m = begin({ id: 'laserarena', name: 'Laser Arena', kind: 'laser', seed: 97, size: [140, 100], ceil: 26, look, groundMat: 'arena',
    desc: 'A neon stadium at dusk: cover to dodge round, a ring to fly through, and a waiting room behind glass.' });
  const W = 6;              // the arena walls' height (the barrier above them goes on up to the sky's edge)
  // ---- the arena's walls: panels, a hazard band at the foot, neon along the top, the barrier above ----
  box(m, -1, 0, 50, 2, W, 104, 'arenapanel'); box(m, 50, 0, -1, 104, W, 2, 'arenapanel'); box(m, 50, 0, 101, 104, W, 2, 'arenapanel');
  box(m, 0.05, 0, 50, 0.1, 0.9, 100, 'hazard', 0, { nocol: true }); box(m, 50, 0, 0.05, 100, 0.9, 0.1, 'hazard', 0, { nocol: true }); box(m, 50, 0, 99.95, 100, 0.9, 0.1, 'hazard', 0, { nocol: true });
  neon(m, [0.12, W - 0.1, 0], [0.12, W - 0.1, 100], NEON.cyan); neon(m, [0, W - 0.1, 0.12], [100, W - 0.1, 0.12], NEON.cyan); neon(m, [0, W - 0.1, 99.88], [100, W - 0.1, 99.88], NEON.cyan);
  neon(m, [0.12, 1.05, 0], [0.12, 1.05, 100], NEON.orange, 0.04); neon(m, [0, 1.05, 0.12], [100, 1.05, 0.12], NEON.orange, 0.04); neon(m, [0, 1.05, 99.88], [100, 1.05, 99.88], NEON.orange, 0.04);
  deco(m, 'field', { x0: 0.02, z0: 0, x1: 0.02, z1: 100, y0: W, y1: 26 });
  deco(m, 'field', { x0: 0, z0: 0.02, x1: 100, z1: 0.02, y0: W, y1: 26 });
  deco(m, 'field', { x0: 0, z0: 99.98, x1: 100, z1: 99.98, y0: W, y1: 26 });
  // ---- the east building: two solid blocks, the waiting room between them, a roof, the window, a big screen ----
  box(m, 120, 0, 15, 40, 10.6, 30, 'arenapanel'); box(m, 120, 0, 85, 40, 10.6, 30, 'arenapanel');
  box(m, 101, 0, 32, 2, 10.6, 4, 'arenapanel'); box(m, 101, 0, 68, 2, 10.6, 4, 'arenapanel');
  box(m, 101, 0, 50, 2, 2, 32, 'arenapanel'); box(m, 101, 8, 50, 2, 2.6, 32, 'arenapanel');
  box(m, 121, 10, 50, 42, 0.6, 42, 'arenapanel'); box(m, 141, 0, 50, 2, 10.6, 104, 'arenapanel');
  box(m, 101, 2, 50, 0.3, 6, 32, 'glass', 0, { novis: true });
  deco(m, 'glass', { x: 101, y0: 2, y1: 8, z0: 34, z1: 66 });
  box(m, 101, 10.6, 50, 2, 26 - 10.6, 100, 'glass', 0, { novis: true });      // (the barrier above the building)
  deco(m, 'field', { x0: 99.98, z0: 0, x1: 99.98, z1: 100, y0: 10.6, y1: 26 });
  box(m, 99.95, 0, 15, 0.1, 0.9, 30, 'hazard', 0, { nocol: true }); box(m, 99.95, 0, 85, 0.1, 0.9, 30, 'hazard', 0, { nocol: true });
  neon(m, [99.88, 10.45, 0], [99.88, 10.45, 100], NEON.cyan);
  for (const z of [30, 70]) neon(m, [99.88, 0, z], [99.88, 10.45, z], NEON.cyan, 0.05);
  neonRect(m, 99.86, 34, 99.86, 66, 2, NEON.pink, 0.07); neonRect(m, 99.86, 34, 99.86, 66, 8, NEON.pink, 0.07);
  neon(m, [99.86, 2, 34], [99.86, 8, 34], NEON.pink, 0.07); neon(m, [99.86, 2, 66], [99.86, 8, 66], NEON.pink, 0.07);
  deco(m, 'screen', { x: 99.85, y: 9.25, z: 50, w: 13, h: 1.5, ry: -Math.PI / 2, title: 'WAITING ROOM', small: true });
  // the big screen on the roof (above the barrier's foot: out of reach)
  box(m, 106, 10.6, 50, 1.2, 1.6, 24, 'steel'); box(m, 105, 12, 50, 0.8, 9.4, 33, 'arenapanel');
  deco(m, 'screen', { x: 104.55, y: 16.7, z: 50, w: 32, h: 8.6, ry: -Math.PI / 2, title: 'LASER ARENA', sub: 'LAST DRONE FLYING WINS' });
  neonRect(m, 104.5, 33.5, 104.5, 66.5, 12, NEON.orange, 0.08); neonRect(m, 104.5, 33.5, 104.5, 66.5, 21.4, NEON.orange, 0.08);
  neon(m, [104.5, 12, 33.5], [104.5, 21.4, 33.5], NEON.orange, 0.08); neon(m, [104.5, 12, 66.5], [104.5, 21.4, 66.5], NEON.orange, 0.08);
  for (const [x, z] of [[112, 6], [134, 6], [112, 94], [134, 94]]) { cap(m, [x, 10.6, z], [x, 17, z], 0.08, 'steel'); deco(m, 'beacon', { x, y: 17.2, z }); }
  // ---- the waiting room: a carpet, lamps, pink neon, a screen, benches, a hologram ----
  deco(m, 'carpet', { x0: 102, z0: 30, x1: 140, z1: 70 });
  for (const [x, z] of [[110, 40], [110, 60], [128, 40], [128, 60], [119, 50]]) deco(m, 'clamp', { x, y: 9.98, z });
  neon(m, [102, 9.85, 30.15], [140, 9.85, 30.15], NEON.pink); neon(m, [102, 9.85, 69.85], [140, 9.85, 69.85], NEON.pink); neon(m, [139.85, 9.85, 30], [139.85, 9.85, 70], NEON.pink);
  neon(m, [102, 0.2, 30.15], [140, 0.2, 30.15], NEON.cyan, 0.04); neon(m, [102, 0.2, 69.85], [140, 0.2, 69.85], NEON.cyan, 0.04); neon(m, [139.85, 0.2, 30], [139.85, 0.2, 70], NEON.cyan, 0.04);
  box(m, 139.6, 2.5, 50, 0.4, 5.6, 18, 'arenapanel');
  deco(m, 'screen', { x: 139.35, y: 5.3, z: 50, w: 17, h: 5, ry: -Math.PI / 2, title: 'WAITING ROOM', sub: 'THE NEXT ROUND STARTS SOON' });
  for (const z of [32.2, 67.8]) for (const x of [110, 124]) { box(m, x, 0, z, 8, 0.45, 1.3, 'steel'); box(m, x, 0.45, z, 8, 0.12, 1.4, 'seat'); }
  box(m, 136, 0, 36, 4, 1.4, 5, 'wood'); box(m, 136.5, 1.4, 36, 2.6, 1.2, 3.6, 'wood'); box(m, 136, 0, 64, 5, 2.4, 2.5, 'cont2');
  ring(m, 121, 4.6, 50, 1.8, NEON.cyan, { ax: 'x', spin: 0.7, r: 0.06 }); ring(m, 121, 4.6, 50, 1.2, NEON.pink, { ax: 'z', spin: -1.1, r: 0.05 });
  cyl(m, 121, 0, 50, 0.9, 0.5, 'steel'); ring(m, 121, 0.52, 50, 0.8, NEON.cyan, { r: 0.04 });
  // ---- the core: a tower with a wide top, glowing bands, and a ring above it to fly through ----
  cyl(m, 50, -0.2, 50, 3.2, 14.2, 'arenapanel'); cyl(m, 50, 14, 50, 7, 0.7, 'steel');
  for (const y of [3, 7, 11]) ring(m, 50, y, 50, 3.27, NEON.cyan, { r: 0.07 });
  ring(m, 50, 14.35, 50, 7.03, NEON.orange, { r: 0.09 }); ring(m, 50, 13.96, 50, 5.6, NEON.pink, { r: 0.06 });
  deco(m, 'glow', { x: 50, y: 13.6, z: 50, s: 14, c: NEON.pink });
  { const R = 4.2, cy = 20.6, N = 24;
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2, a1 = ((k + 1) / N) * Math.PI * 2;
      cap(m, [50, cy + Math.sin(a0) * R, 50 + Math.cos(a0) * R], [50, cy + Math.sin(a1) * R, 50 + Math.cos(a1) * R], 0.24, 'neonring', { novis: true });
    }
    ring(m, 50, cy, 50, R, NEON.pink, { ax: 'x', r: 0.22 }); ring(m, 50, cy, 50, R - 0.32, NEON.cyan, { ax: 'x', r: 0.05 });
    cap(m, [50, 14.7, 50], [50, cy - R - 0.2, 50], 0.12, 'steel'); }
  // ---- two bridges, glowing underneath ----
  for (const z of [22, 78]) {
    box(m, 50, 9, z, 64, 0.8, 4, 'steel'); box(m, 50, 9.8, z - 1.9, 64, 0.9, 0.2, 'steel'); box(m, 50, 9.8, z + 1.9, 64, 0.9, 0.2, 'steel');
    for (const x of [26, 74]) { cyl(m, x, 0, z, 0.6, 9, 'arenapanel'); ring(m, x, 4.5, z, 0.64, NEON.orange, { r: 0.05 }); }
    neon(m, [18, 8.96, z - 2], [82, 8.96, z - 2], NEON.cyan); neon(m, [18, 8.96, z + 2], [82, 8.96, z + 2], NEON.cyan);
  }
  // ---- container stacks (the top one turned a little) ----
  const stack = (x, z, ry, a, b) => { box(m, x, 0, z, 12, 2.6, 2.45, a, ry); box(m, x, 2.6, z, 12, 2.6, 2.45, b, ry + 0.12); };
  stack(28, 42, 0.5, 'cont1', 'cont3'); stack(72, 58, 0.5, 'cont2', 'cont4'); stack(32, 66, -0.9, 'cont4', 'cont1'); stack(68, 34, -0.9, 'cont3', 'cont2');
  // ---- pylons near three corners ----
  for (const [x, z] of [[15, 15], [15, 85], [85, 85]]) {
    cyl(m, x, 0, z, 1.3, 18, 'arenapanel'); cone(m, x, 18, z, 1.4, 1.6, 'steel');
    for (const y of [6, 12, 17.6]) ring(m, x, y, z, 1.34, NEON.orange, { r: 0.06 });
    deco(m, 'beacon', { x, y: 19.8, z });
  }
  // ---- an open concrete frame in the south-east corner: 3 floors, holes in the slabs to fly up through ----
  frame(m, 80, 5, 2, 2, 6, 3, 4, 'concrete', [[0, 0, 2], [1, 1, 1], [1, 0, 3]]);
  for (const y of [4, 8, 12]) neonRect(m, 79.66, 4.66, 92.34, 17.34, y - 0.38, NEON.lime, 0.05);
  box(m, 86, 0, 4.6, 12.6, 0.9, 0.1, 'hazard', 0, { nocol: true });
  // ---- goal arches at each end ----
  for (const z of [6, 94]) {
    box(m, 44, 0, z, 1, 8, 1, 'steel'); box(m, 56, 0, z, 1, 8, 1, 'steel'); box(m, 50, 8, z, 13, 1, 1, 'steel');
    neon(m, [44.55, 0.3, z], [44.55, 7.95, z], NEON.orange); neon(m, [55.45, 0.3, z], [55.45, 7.95, z], NEON.orange); neon(m, [44.55, 7.95, z], [55.45, 7.95, z], NEON.orange);
  }
  // ---- hovering platforms, glowing underneath ----
  for (const [x, y, z] of [[24, 13, 54], [76, 13, 46], [50, 19, 30], [50, 19, 70]]) {
    box(m, x, y, z, 6, 0.8, 6, 'arenapanel');
    neonRect(m, x - 3, z - 3, x + 3, z + 3, y + 0.8, NEON.cyan, 0.05); neonRect(m, x - 2.2, z - 2.2, x + 2.2, z + 2.2, y - 0.03, NEON.cyan, 0.06);
    deco(m, 'glow', { x, y: y - 0.6, z, s: 9, c: NEON.cyan });
  }
  // ---- low barriers to duck behind ----
  for (const [x, z, ry] of [[40, 60, 0], [60, 40, 0], [12, 50, Math.PI / 2], [88, 50, Math.PI / 2]]) box(m, x, 0, z, 8, 3, 0.8, 'hazard', ry);
  // ---- the pads: six round the arena facing the middle (one each at the start of a round), six in the waiting room ----
  // Each arena pad stands in a START BAY (owner's request, v16.2: "make the spawn less visible"): a wall on each side and
  // a shield in front, no roof. No pad sees another one; you fly out left or right behind the shield (the arrows), over
  // the top or out of the open back. `ways` = those ways out, for the bots (points one after the other).
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6, x = 50 + Math.cos(a) * 36, z = 50 + Math.sin(a) * 36;
    pad(m, x, z, yawTo(x, z, 50, 50)); deco(m, 'floorring', { x, z, r0: 1.45, r1: 1.62, c: NEON.cyan });
    m.spawns[m.spawns.length - 1].ways = startBay(m, x, z, -Math.cos(a), -Math.sin(a));
  }
  const n = m.spawns.length;
  for (const z of [42, 58]) for (const x of [114, 121, 128]) { pad(m, x, z, yawTo(x, z, 100, z)); deco(m, 'floorring', { x, z, r0: 1.45, r1: 1.62, c: NEON.pink }); }
  m.room = { x0: 102, x1: 140, z0: 30, z1: 70, spawns: m.spawns.splice(n) };

  // ---- outside (drawn only, nothing collides): stands with a crowd, canopies, floodlight towers, a city skyline ----
  const from = m.solids.length;
  const stands = (along, a0, a1, out) => {
    // along 'z' = stands west of the arena (rows going out to -x); 'x' = south (out = -1) or north (out = +1)
    for (let i = 0; i < 8; i++) {
      const d = 2 + (i + 0.5) * 2.6, top = W + 0.4 + i * 1.3, mid = (a0 + a1) / 2, len = a1 - a0;
      if (along === 'z') box(m, -d, 0, mid, 2.6, top, len, 'crowd');
      else box(m, mid, 0, out < 0 ? -d : 100 + d, len, top, 2.6, 'crowd');
    }
    const cd = 2 + 8 * 2.6 / 2 + 1.3, ch = W + 0.4 + 7 * 1.3 + 4;
    if (along === 'z') { box(m, -cd, ch, (a0 + a1) / 2, 24, 0.5, a1 - a0, 'tin'); for (let z = a0 + 6; z < a1; z += 16) cap(m, [-22.5, 0, z], [-22.5, ch, z], 0.35, 'steel'); neon(m, [-cd + 12, ch, a0], [-cd + 12, ch, a1], NEON.cyan, 0.08); }
    else {
      const zc = out < 0 ? -cd : 100 + cd, zb = out < 0 ? -22.5 : 122.5, zf = out < 0 ? -cd + 12 : 100 + cd - 12;
      box(m, (a0 + a1) / 2, ch, zc, a1 - a0, 0.5, 24, 'tin');
      for (let x = a0 + 6; x < a1; x += 16) cap(m, [x, 0, zb], [x, ch, zb], 0.35, 'steel');
      neon(m, [a0, ch, zf], [a1, ch, zf], NEON.cyan, 0.08);
    }
  };
  stands('z', -2, 102); stands('x', -2, 142, -1); stands('x', -2, 142, 1);
  for (const [x, z] of [[-16, -16], [-16, 116], [156, -16], [156, 116]]) {
    lattice(m, x, z, 0, 36, 3.2, 1.3, 'steel', 0.16, 8);
    box(m, x, 36, z, 6, 3, 1.2, 'steel', yawTo(x, z, 50, 50));
    deco(m, 'flood', { x, y: 37.5, z, tx: 50, ty: 0, tz: 50 });
  }
  // the city round about, in the dusk haze
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2 + rnd() * 0.06, r = 210 + rnd() * 140, x = 70 + Math.cos(a) * r, z = 50 + Math.sin(a) * r;
    const h = 22 + rnd() * rnd() * 110, sx = 14 + rnd() * 22, sz = 14 + rnd() * 22, mat = ['facade1', 'facade2', 'facade3', 'glass', 'facade2'][Math.floor(rnd() * 5)];
    box(m, x, 0, z, sx, h, sz, mat, a);
    if (h > 70 && rnd() < 0.7) { cap(m, [x, h, z], [x, h + 12, z], 0.3, 'steel'); deco(m, 'beacon', { x, y: h + 12.3, z }); }
  }
  deco(m, 'apron', {});
  for (let i = from; i < m.solids.length; i++) m.solids[i].nocol = true;
  return m;
}

// ---------- Ridgeway: Carts vs Drones (cdhost.js / cdclient.js) ----------
// A long country road winding west → east through green hills (~1.4 km): the cart team drives it from the start arch to
// the finish arch; the drone team launches from pads beside it. Two short tunnels and a covered bridge give the carts
// a little cover; farms, hay bales, woods and rocks round about. Our own design.
export const CD_MAP = 'cartrun';
const CD_CTRL = [[60, 230], [140, 220], [200, 150], [280, 110], [350, 160], [340, 260], [390, 340], [480, 350], [530, 270], [490, 180],
  [540, 100], [630, 90], [700, 160], [690, 260], [740, 330], [820, 320]];
function cartrun() {
  const W = 880, D = 440;
  const m = begin({ id: 'cartrun', name: 'Ridgeway', kind: 'cart', seed: 71, size: [W, D], ceil: 140, res: 2, look: LOOKS.ridge,
    desc: 'A long country road through green hills: tunnels, a covered bridge, farms and woods.', groundMat: 'cart' });
  const road = indexRoad(buildRoad(CD_CTRL, 9), 72);
  const hw = road.w / 2;
  const H0 = (x, z) => {
    const edge = Math.min(x, z, W - x, D - z);
    return 16 * (fbm(x / 130, z / 130, 4, 3) - 0.42) + 7 * fbm(x / 46 + 3, z / 46, 3, 8)
      + 55 * (1 - sstep(8, 75, edge)) * (0.6 + 0.4 * fbm(x / 40, z / 40, 3, 5));
  };
  // the road's own height: the hills under it, smoothed over ±40 m (gentle climbs and dips, no bumps)
  const raw = road.pts.map(p => H0(p[0], p[1]));
  for (let i = 0; i < raw.length; i++) {
    let s = 0, n = 0;
    for (let k = -20; k <= 20; k++) { const j = Math.max(0, Math.min(raw.length - 1, i + k)); s += raw[j]; n++; }
    road.y[i] = s / n;
  }
  m.road = road;
  m.height = (x, z) => {
    const h = H0(x, z), n = roadNear(road, x, z);
    if (!n) return h;
    return lerp(n.y, h, sstep(hw + 1.5, hw + 16, Math.abs(n.d)));
  };
  const rp = (s, d = 0) => { const a = roadAt(road, s); return { x: a.x - a.dz * d, z: a.z + a.dx * d, y: a.y, dx: a.dx, dz: a.dz, yaw: yawOf(a.dx, a.dz) }; };
  // where the carts line up (two a row, behind the start arch), the start line, the finish line, the checkpoints
  m.cdStart = [];
  for (let r = 0; r < 4; r++) for (const d of [-2.2, 2.2]) { const p = rp(30 - r * 7, d); m.cdStart.push({ x: p.x, z: p.z, yaw: p.yaw }); }
  m.cdStartS = 36; m.cdFinishS = Math.floor(road.L - 40);
  m.cdCps = [];
  for (let s = 150; s < m.cdFinishS - 60; s += 140) m.cdCps.push(s);
  // what nothing else may stand on
  const keep = [];                     // [x, z, r]
  const clearOfRoad = (x, z, extra) => { const n = roadNear(road, x, z); return !n || Math.abs(n.d) > hw + extra; };
  const freeSpot = (x, z, r) => keep.every(k => Math.hypot(x - k[0], z - k[1]) > r + k[2]);
  // the arches (start / finish) and checkpoint posts: drawn by droneview (deco 'cdarch' / 'cdpost'), their legs collide
  const arch = (s, label, c) => {
    const p = rp(s);
    deco(m, 'cdarch', { x: p.x, z: p.z, y: p.y, yaw: p.yaw, w: road.w + 3, label, c });
    for (const sg of [-1, 1]) { const q = rp(s, sg * (hw + 1.5)); box(m, q.x, gh(m, q.x, q.z) - 0.5, q.z, 0.7, 7.5, 0.7, 'steel', p.yaw, { novis: true }); }
    keep.push([p.x, p.z, 12]);
  };
  arch(m.cdStartS, 'START', '#ffffff'); arch(m.cdFinishS, 'FINISH', '#ffd23a');
  for (const s of m.cdCps) for (const sg of [-1, 1]) { const q = rp(s, sg * (hw + 1.2)); deco(m, 'cdpost', { x: q.x, z: q.z, y: gh(m, q.x, q.z), yaw: q.yaw, sg }); keep.push([q.x, q.z, 3]); }
  // tunnels and a covered bridge: walls along both sides of the road and a roof over it (cover from the drones)
  const tunnel = (s0, s1, mat, roofMat, h = 5.2) => {
    for (let s = s0; s < s1; s += 4) {
      const a = rp(s + 2), y = a.y;
      for (const sg of [-1, 1]) { const q = rp(s + 2, sg * (hw + 1.1)); box(m, q.x, y - 1, q.z, 1.2, h + 1, 4.6, mat, a.yaw); }
      box(m, a.x, y + h, a.z, road.w + 3.4, 0.8, 4.6, roofMat, a.yaw);
    }
    for (let s = s0; s <= s1; s += 6) { const a = rp(s); keep.push([a.x, a.z, 10]); }
    m.cdCover = m.cdCover || []; m.cdCover.push([s0, s1]);
  };
  const L = road.L;
  tunnel(Math.round(L * 0.27), Math.round(L * 0.27) + 36, 'stone', 'stone');
  tunnel(Math.round(L * 0.58), Math.round(L * 0.58) + 28, 'wood', 'tin', 4.8);
  tunnel(Math.round(L * 0.83), Math.round(L * 0.83) + 30, 'concrete', 'concrete');
  // drone launch pads beside the road, every ~70 m, either side (drones start and come back on them: cdhost.js)
  m.cdPads = [];
  for (let s = 110, k = 0; s < L - 50; s += 70, k++) {
    for (let t = 0; t < 6; t++) {
      const side = (k + t) % 2 ? 1 : -1, d = side * (26 + ((k * 7 + t * 3) % 11));
      const q = rp(s + t * 4, d);
      if (q.x < 20 || q.z < 20 || q.x > W - 20 || q.z > D - 20 || !clearOfRoad(q.x, q.z, 14) || !freeSpot(q.x, q.z, 8)) continue;
      const toward = rp(Math.max(0, s - 40));
      pad(m, q.x, q.z, yawTo(q.x, q.z, toward.x, toward.z));
      m.cdPads.push({ ...m.spawns[m.spawns.length - 1], s: s + t * 4 });
      keep.push([q.x, q.z, 6]);
      break;
    }
  }
  // farms by the road: a barn, a farmhouse, a silo; hay bales (round, they collide) along the verges
  const farm = (s, side) => {
    const q = rp(s, side * 34);
    if (!clearOfRoad(q.x, q.z, 24) || !freeSpot(q.x, q.z, 20)) return;
    house(m, q.x, q.z, 12, 18, 6.5, q.yaw, 'barn', 'tin');
    const h2 = rp(s + 22, side * 30);
    if (clearOfRoad(h2.x, h2.z, 20)) house(m, h2.x, h2.z, 8, 10, 5, h2.yaw + Math.PI / 2, 'plaster', 'tiles');
    const si = rp(s - 14, side * 32);
    cyl(m, si.x, gh(m, si.x, si.z) - 1, si.z, 2.6, 14, 'silo'); sph(m, si.x, gh(m, si.x, si.z) + 13, si.z, 2.6, 'silo');
    keep.push([q.x, q.z, 22], [h2.x, h2.z, 10], [si.x, si.z, 5]);
  };
  farm(L * 0.12, 1); farm(L * 0.44, -1); farm(L * 0.7, 1);
  for (let s = 70; s < L - 60; s += 37) {
    if (hash2(s, 9) < 0.55) continue;
    const side = hash2(s, 3) < 0.5 ? -1 : 1, q = rp(s, side * (hw + 2.6 + hash2(s, 5) * 3));
    if (!freeSpot(q.x, q.z, 3)) continue;
    const g = gh(m, q.x, q.z);
    cap(m, [q.x - 0.6, g + 0.75, q.z], [q.x + 0.6, g + 0.75, q.z], 0.75, 'hay');
    keep.push([q.x, q.z, 2]);
  }
  // fences along a few stretches (drawn only: rails)
  for (let s = 40; s < L - 40; s += 6) {
    if (fbm(s / 90, 3, 2, 21) < 0.55) continue;
    for (const sg of [-1, 1]) {
      const a = rp(s, sg * (hw + 4.2)), b = rp(s + 6, sg * (hw + 4.2));
      if (!freeSpot(a.x, a.z, 1)) continue;
      const ya = gh(m, a.x, a.z), yb = gh(m, b.x, b.z);
      deco(m, 'rail', { a: [a.x, ya + 0.95, a.z], b: [b.x, yb + 0.95, b.z] }); deco(m, 'rail', { a: [a.x, ya + 0.5, a.z], b: [b.x, yb + 0.5, b.z] });
      box(m, a.x, ya - 0.2, a.z, 0.14, 1.25, 0.14, 'wood', a.yaw);
    }
  }
  // rocks, then woods (dense in patches, never on the road or its verge)
  for (let i = 0; i < 70; i++) {
    const x = 20 + rnd() * (W - 40), z = 20 + rnd() * (D - 40);
    if (!clearOfRoad(x, z, 9) || !freeSpot(x, z, 4)) continue;
    sph(m, x, gh(m, x, z) + 0.3, z, 1 + rnd() * 2.4, 'rock');
  }
  let n = 0;
  for (let i = 0; i < 5000 && n < 650; i++) {
    const x = 10 + rnd() * (W - 20), z = 10 + rnd() * (D - 20);
    if (!clearOfRoad(x, z, 7) || !freeSpot(x, z, 3)) continue;
    const dens = fbm(x / 60, z / 60, 3, 17), near = roadNear(road, x, z);
    if (dens < (near && Math.abs(near.d) < 30 ? 0.52 : 0.47)) continue;
    tree(m, x, z, 8 + rnd() * 9, rnd() < 0.35 ? 'leaf' : 'pine');
    n++;
  }
  return m;
}

// ---------- the list ----------
const BUILD = { bando, skyline, valley, meadow, hangar, canyon, laserarena, cartrun };
export const DRONE_MAPS = {
  bando: { name: 'Bando', kind: 'free', desc: 'An empty factory yard: a roofless hall, a concrete frame, a chimney and a water tower.' },
  skyline: { name: 'Skyline', kind: 'free', desc: 'City blocks: towers with a sky bridge, a crane, a car park and a railway on stilts.' },
  valley: { name: 'Valley', kind: 'free', desc: 'A river with a waterfall, a stone bridge, a farm, wind turbines and a rock arch.' },
  meadow: { name: 'Meadow Cup', kind: 'race', desc: 'Beginners\' circuit on a field: wide gates, a ring and a dive gate on a tower.' },
  hangar: { name: 'Hangar', kind: 'race', desc: 'Indoor circuit at night: under a wing, over a crane beam, through containers.' },
  canyon: { name: 'Canyon Run', kind: 'race', desc: 'A long, fast loop through a desert gorge: a rock arch, a tunnel, a trestle bridge.' },
  // (Laser drones' own map: only that mode uses it, never offered for free flight or races)
  laserarena: { name: 'Laser Arena', kind: 'laser', desc: 'A walled arena with cover to dodge round, and a waiting room behind glass.' },
  // (Carts vs Drones' own map: only that mode uses it)
  cartrun: { name: 'Ridgeway', kind: 'cart', desc: 'A long country road through green hills: tunnels, a covered bridge, farms and woods.' },
};
export const LASER_MAP = 'laserarena';
// is a point inside the waiting room (Laser Arena)?
export function inRoom(md, x, z) { const r = md.map && md.map.room; return !!r && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1; }
// the game's other maps, for free flight
const OTHER = { arena: 'The Pool Hall', pool: 'The Poolrooms', garage: 'The Garage' };
export function existingMaps() {
  return [...Object.keys(MAPS), ...Object.keys(OTHER)].map(id => ({ id, name: OTHER[id] || MAPS[id].name, kind: 'map', dm: isDmMap(id) }));
}
export const isDroneMapId = (id) => [DRONE_MAPS, MAPS, OTHER].some(t => Object.hasOwn(t, id));      // (own names only: not 'constructor')
export const droneKind = (id) => (DRONE_MAPS[id] ? DRONE_MAPS[id].kind : 'free');
export function droneMapName(id) { return DRONE_MAPS[id] ? DRONE_MAPS[id].name : OTHER[id] || (MAPS[id] ? MAPS[id].name : id); }

// Build a map (for the game, the host, or the checks). Returns
// { id, name, kind, map (drone map) | world (other map), col (collider), spawns, gates }
const built = new Map();
export function loadDroneMap(id) {
  if (built.has(id)) return built.get(id);
  let out;
  if (BUILD[id]) {
    const m = BUILD[id]();
    if (m.height) {
      const res = m.res || 2, nx = Math.ceil(m.size[0] / res) + 1, nz = Math.ceil(m.size[1] / res) + 1;
      const h = new Float32Array(nx * nz);
      for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) h[k * nx + i] = m.height(i * res, k * res);
      m.ground = { res, nx, nz, h };
    }
    // (spawn pads sit on the sampled ground, not the exact sum)
    if (m.ground) for (const s of m.spawns) { const g = groundHeight(m.ground, s.x, s.z); s.y = g + 0.1 + DRONE.r + 0.02; }
    for (const d of m.deco) if (d.kind === 'pad' && m.ground) d.y = groundHeight(m.ground, d.x, d.z);
    out = { id, name: m.name, kind: m.kind, map: m, col: new MapCollider(m), spawns: m.spawns, gates: m.gates, size: m.size, room: m.room ? m.room.spawns : null };
  } else {
    // one of the game's other maps: the world.js grid, its spawn points lifted onto the floor
    const variant = isDmMap(id) ? 'large' : id === 'pool' || id === 'garage' ? 'normal' : undefined;
    const world = new World(resolveMap(id, variant));
    const col = new GridCollider(world);
    const spawns = [];
    const pts = [...(world.spawns.dm || []), ...(world.spawns.atk || []), ...(world.spawns.def || [])];
    if (!pts.length) pts.push({ x: world.width / 2, z: world.depth / 2, yaw: 0 });
    for (const s of pts) {
      const y = floorAt(world, s.x, s.z);
      if (y == null) continue;
      if (spawns.some(o => Math.hypot(o.x - s.x, o.z - s.z) < 1.2)) continue;
      spawns.push({ x: s.x, y: y + DRONE.r + 0.05, z: s.z, yaw: Number.isFinite(s.yaw) ? s.yaw : 0 });
    }
    // (few spawn points, e.g. Sandbar, Piazza and Summit: more pads round them, on the same floor)
    for (let ring = 1; ring <= 3 && spawns.length < 6; ring++) {
      for (const s of [...spawns]) {
        for (let k = 0; k < 8 && spawns.length < 6; k++) {
          const a = (k / 8) * Math.PI * 2, x = s.x + Math.cos(a) * 2.5 * ring, z = s.z + Math.sin(a) * 2.5 * ring, y = floorAt(world, x, z);
          if (y == null || Math.abs(y + DRONE.r + 0.05 - s.y) > 0.3 || spawns.some(o => Math.hypot(o.x - x, o.z - z) < 2) || !col.free(x, s.y, z, DRONE.r) || !col.free(x, s.y + 1.5, z, 0.3)) continue;
          spawns.push({ x, y: s.y, z, yaw: s.yaw });
        }
      }
    }
    out = { id, name: droneMapName(id), kind: 'free', world, variant, col, spawns, gates: [], size: [world.width, world.depth] };
  }
  built.set(id, out);
  return out;
}
// the lowest floor with 1.5 m of room above it (the ground floor of a building, a deck in the Poolrooms)
function floorAt(world, x, z) {
  const ix = Math.floor(x / 0.5), iz = Math.floor(z / 0.5);
  const spans = world.cellSpans(ix, iz).filter(s => s.y1 > -5).sort((a, b) => a.y0 - b.y0);
  let y = 0;
  for (const s of spans) {
    if (s.y0 - y >= 1.5 && y >= 0) return y;
    y = Math.max(y, s.y1);
  }
  return y < 60 ? y : null;
}

// a spawn pad for player number `slot`, and the place to start again after a crash in a race
export function spawnFor(md, slot) {
  const s = md.spawns[((slot % md.spawns.length) + md.spawns.length) % md.spawns.length] || { x: md.size[0] / 2, y: 2, z: md.size[1] / 2, yaw: 0 };
  return { ...s };
}
export function gateRespawn(md, i) {
  const g = md.gates[i];
  if (!g) return null;
  const nx = md.gates[(i + 1) % md.gates.length] || g;
  const x = g.c[0] + g.n[0] * 3, z = g.c[2] + g.n[2] * 3;
  const y = Math.max(g.c[1] + g.n[1] * 3, md.col.heightAt(x, z) + 1.2);
  return { x, y, z, yaw: yawTo(x, z, nx.c[0], nx.c[2]), air: true };
}
