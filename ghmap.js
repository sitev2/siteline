// Green Hills (owner's design, Nov 2026; built in stages): a Backrooms level after the Poolrooms. A huge, open land of
// plain smooth green hills under a bright noon sky, and nothing alive: winding grey roads, stop signs, white picket
// fences, a water tower on a hill, and cream-walled, red-roofed houses with small windows in a grid. You start on a road
// at the west edge of the hills; the way out is a single door standing alone on the farthest hilltop, far to the east.
// Our own design, after the owner's two reference photos (nothing copied); every piece of it is made here in code.
//
// ONE fixed layout (the same seed every game); the variant is the difficulty, which only decides how many of the
// houses stand (fewer on Hard: ghHouses). Every house has the same plan (HOUSE): two storeys of plain rooms and exactly
// two closets, one downstairs and one upstairs, in the same spot.
//
// The land is 3 km long (x, west → east) and 1 km wide (z). The ground's height is a grid every 2 m (`plan.H`, read with
// heightAt: smooth hills summed from round bumps, then the roads, the houses' pads, the water tower's and the door's
// hilltops flattened into it); World uses it as `def.ground`. Round the edge more hills are drawn (baseAt) that you
// can't reach. The World keeps only the cells with something in them (`sparse`).

import { CELL } from './world.js';

export const GH = {
  W: 3000, D: 1000,        // the land you can walk on (m)
  step: 2,                 // the height grid's spacing (m)
  roadW: 5,                // a road's width
  plinth: 0.3,             // a house's floor stands this high over the flattened ground round it
  storey: 3,               // floor to floor
  slab: 0.25,              // a floor's thickness
  wallTop: 6,              // the walls' top over the ground floor (the roof sits on it)
  fenceH: 0.95,            // a picket fence (too high to step over; there is no jumping here)
};

// Every house's plan, in its own frame: u runs along the front (0 … 10, left to right as you face the front door),
// w runs from the front wall (0) to the back wall (8). Walls fill whole 0.5 m cells. Downstairs: a hall up the middle
// with the stairs on its left, the living room (left) and the kitchen (right). Upstairs: a landing, a walkway beside
// the stair hole (with a railing), two bedrooms. The closets (1 × 1 m inside, a 1 m door facing the front) are at the
// back of the hall, one on each floor, in the same spot in every house.
export const HOUSE = {
  w: 10, d: 8,
  door: { u0: 4.5, u1: 5.5 },                                       // the front door, in the front wall (w 0 … 0.5)
  closet: { u0: 5.5, u1: 6.5, w0: 6.5, w1: 7.5 },                   // inside a closet
  closetDoor: { u0: 5.5, u1: 6.5, w0: 6, w1: 6.5 },                 // its door (faces the front: −w)
  stairs: { u0: 3.5, u1: 5, w0: 1, w1: 5, steps: 8 },               // up towards the back (1.5 m wide)
  hole: { u0: 3.5, u1: 5, w0: 0.5, w1: 4.5 },                       // the stair hole in the upper floor (starts before the
                                                                    // first step: head room all the way up)
  // the inside walls of each floor (solid stretches; the gaps between them are doorways)
  walls: [
    [{ u0: 3, u1: 3.5, w0: 0.5, w1: 5.5 }, { u0: 3, u1: 3.5, w0: 6.5, w1: 7.5 },          // hall | living room (doorway w 5.5 … 6.5)
      { u0: 6.5, u1: 7, w0: 0.5, w1: 2 }, { u0: 6.5, u1: 7, w0: 3, w1: 7.5 },              // hall | kitchen (doorway w 2 … 3)
      { u0: 5, u1: 5.5, w0: 6, w1: 7.5 }],                                                 // the closet's side
    [{ u0: 3, u1: 3.5, w0: 0.5, w1: 5.5 }, { u0: 3, u1: 3.5, w0: 6.5, w1: 7.5 },          // landing | left bedroom
      { u0: 6.5, u1: 7, w0: 0.5, w1: 1 }, { u0: 6.5, u1: 7, w0: 2, w1: 7.5 },              // walkway | right bedroom (doorway w 1 … 2)
      { u0: 5, u1: 5.5, w0: 6, w1: 7.5 }],
  ],
  rails: [{ u0: 5, u1: 5.5, w0: 0.5, w1: 4.5 }],                                         // beside the stair hole (upstairs)
  // small windows in a grid (their middles; 0.6 m wide, 0.8 m tall, sill 1 m over the floor): front / back by u,
  // the two sides by w; [ground floor, upper floor]
  windows: {
    front: [[1.2, 2.3, 7.7, 8.8], [1.2, 2.3, 5.75, 7.7, 8.8]],
    back: [[1.2, 2.3, 4.2, 7.7, 8.8], [1.2, 2.3, 4.2, 7.7, 8.8]],
    left: [[1.6, 3.2, 4.8, 6.4], [1.6, 3.2, 4.8, 6.4]],
    right: [[1.6, 3.2, 4.8, 6.4], [1.6, 3.2, 4.8, 6.4]],
  },
  win: { w: 0.6, h: 0.8, sill: 1 },
};

// how many of the houses stand, by difficulty (ghHouses: a house stands if its rank is under this; the first house of
// every hamlet always stands)
export const GH_LEVELS = {
  easy: { houses: 1 },
  normal: { houses: 0.72 },
  hard: { houses: 0.45 },
};
export const ghLevel = (v) => (GH_LEVELS[v] ? v : 'normal');

// a seeded random number generator (the layout is the same every game)
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// (only + − × ÷ and sqrt in anything that decides where things go: they give the same answer in every browser and on
// the home server; Math.hypot, sin, cos… may differ in the last digit from one engine to another)
const len2 = (x, z) => Math.sqrt(x * x + z * z);
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---------- the hills: round bumps summed ----------
// Each bump is h·(1 − s)³ inside its ellipse (s = how far out, squared): a round top and sides that run out smoothly.
// Spread on a jittered grid well past the land's edge (the far hills). The west edge is the plain where the hills begin;
// the door's hill in the far east is the tallest of all.
const BUCKET = 256;
let HILLS = null;
function hills() {
  if (HILLS) return HILLS;
  const R = rng(9137), { W, D } = GH, list = [];
  // (owner: "nice and round, not bumps": separate round mounds on a loose grid, each a smooth dome; the main road winds
  // between them, so any that would sit on it are moved off to its side, their foot a few metres from its edge)
  const road = spline(mainCtrl(), 8);
  const X0 = -4200, X1 = W + 4200, Z0 = -4200, Z1 = D + 4200, SP = 150;
  for (let gz = Z0; gz < Z1; gz += SP) for (let gx = X0; gx < X1; gx += SP) {
    let x = gx + (R() - 0.5) * SP * 0.6, z = gz + (R() - 0.5) * SP * 0.6;
    // (the plain at the west edge has low swells only; past the door's hill the land settles lower again)
    const amp = (0.25 + 0.75 * smooth(30, 320, x)) * (1 - 0.45 * smooth(W - 120, W + 500, x));
    const r = 58 + R() * 34, rx = r * (0.9 + R() * 0.2), rz = r * (0.9 + R() * 0.2), a = R() * Math.PI, side = R() < 0.5 ? 1 : -1;
    let h = r * (0.22 + R() * 0.16) * amp;
    if (x > -300 && x < W + 300) {
      for (let pass = 0; pass < 3 && h > 0; pass++) {
        let best = null;
        for (const p of road) { const d = len2(p[0] - x, p[1] - z); if (!best || d < best.d) best = { d, p }; }
        const need = Math.max(rx, rz) + 7;
        if (best.d >= need) break;
        let dx = x - best.p[0], dz = z - best.p[1], L = len2(dx, dz);
        if (L < 1) { dx = side; dz = 0; L = 1; }
        x = best.p[0] + dx / L * need; z = best.p[1] + dz / L * need;
        if (pass === 2) h = 0;           // (squeezed between bends: no hill here)
      }
    }
    if (h > 0) list.push({ x, z, h, rx, rz, c: Math.cos(a), s: Math.sin(a), r: Math.max(rx, rz) });
  }
  // the farthest hilltop (the door stands on it): tall and wide, so it is seen from far off
  list.push({ x: W - 150, z: D / 2 + 30, h: 64, rx: 210, rz: 190, c: 1, s: 0, r: 210, door: true });
  const buckets = new Map();
  for (const b of list) {
    for (let bz = Math.floor((b.z - b.r) / BUCKET); bz <= Math.floor((b.z + b.r) / BUCKET); bz++) {
      for (let bx = Math.floor((b.x - b.r) / BUCKET); bx <= Math.floor((b.x + b.r) / BUCKET); bx++) {
        const k = bx * 65536 + bz;
        if (!buckets.has(k)) buckets.set(k, []);
        buckets.get(k).push(b);
      }
    }
  }
  HILLS = { list, buckets };
  return HILLS;
}
// a round hill: a dome with a rounded top whose sides run out smoothly into the land (h · (1 − 3d² + 2d³), d = 0 at the
// top, 1 at the foot)
function bump(b, x, z) {
  const dx = x - b.x, dz = z - b.z, u = (dx * b.c + dz * b.s) / b.rx, v = (-dx * b.s + dz * b.c) / b.rz, s = u * u + v * v;
  if (s >= 1) return 0;
  const d = Math.sqrt(s);
  return b.h * (1 - d * d * (3 - 2 * d));
}
// a long, gentle swell under everything
const swell = (x, z) => 9 + 3 * Math.sin(x / 530 + 1.3) * Math.sin(z / 410 + 0.4) + 2 * Math.sin((x + z) / 770 + 2.1);
// the main road's bends (the hills are laid out round it)
function mainCtrl() {
  const R = rng(4712), { W, D } = GH, ctrl = [[-140, D / 2 + 40], [-20, D / 2 + 20]];
  let cz = D / 2;
  for (let x = 220; x < W - 300; x += 210 + R() * 60) { cz = Math.max(260, Math.min(D - 260, cz + (R() - 0.5) * 340)); ctrl.push([x, cz]); }
  ctrl.push([W - 300, D / 2 + 30]);
  return ctrl;
}

// the natural ground (no roads or houses): used out past the edge of the land, and to start the grid
export function baseAt(x, z) {
  const { buckets } = hills();
  const list = buckets.get(Math.floor(x / BUCKET) * 65536 + Math.floor(z / BUCKET));
  let h = swell(x, z);
  if (list) for (const b of list) h += bump(b, x, z);
  return h;
}

// ---------- roads ----------
// a smooth line through the points (Catmull-Rom), every `step` m: [[x, z], ...]
function spline(ctrl, step = 2) {
  const out = [];
  for (let i = 0; i < ctrl.length - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const len = len2(p2[0] - p1[0], p2[1] - p1[1]), n = Math.max(2, Math.ceil(len / step * 1.3));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  out.push(ctrl[ctrl.length - 1].slice());
  // even spacing
  const even = [out[0]];
  let acc = 0;
  for (let i = 1; i < out.length; i++) {
    const a = out[i - 1], b = out[i], d = len2(b[0] - a[0], b[1] - a[1]);
    let t = step - acc;
    while (t <= d) { even.push([a[0] + (b[0] - a[0]) * t / d, a[1] + (b[1] - a[1]) * t / d]); t += step; }
    acc = d - (t - step);
  }
  const last = out[out.length - 1], e = even[even.length - 1];
  if (len2(last[0] - e[0], last[1] - e[1]) > 0.5) even.push(last);
  return even;
}
// smooth a list of numbers (three passes of a moving average ±r)
function smoothList(v, r) {
  let a = v.slice();
  for (let pass = 0; pass < 3; pass++) {
    const b = new Array(a.length);
    for (let i = 0; i < a.length; i++) { let s = 0, n = 0; for (let k = Math.max(0, i - r); k <= Math.min(a.length - 1, i + r); k++) { s += a[k]; n++; } b[i] = s / n; }
    a = b;
  }
  return a;
}

// ---------- the whole layout (made once; the difficulty only picks which houses stand) ----------
let LAYOUT = null;
function layout() {
  if (LAYOUT) return LAYOUT;
  const T0 = Date.now();
  const { W, D, step } = GH, R = rng(4711);
  const nx = Math.round(W / step) + 1, nz = Math.round(D / step) + 1;
  const H = new Float32Array(nx * nz);
  // 1. the natural hills
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) H[iz * nx + ix] = swell(ix * step, iz * step);
  for (const b of hills().list) {
    const ix0 = Math.max(0, Math.floor((b.x - b.r) / step)), ix1 = Math.min(nx - 1, Math.ceil((b.x + b.r) / step));
    const iz0 = Math.max(0, Math.floor((b.z - b.r) / step)), iz1 = Math.min(nz - 1, Math.ceil((b.z + b.r) / step));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) H[iz * nx + ix] += bump(b, ix * step, iz * step);
  }
  const natural = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, x / step)), fz = Math.max(0, Math.min(nz - 1.001, z / step));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i = iz * nx + ix;
    return (H[i] * (1 - tx) + H[i + 1] * tx) * (1 - tz) + (H[i + nx] * (1 - tx) + H[i + nx + 1] * tx) * tz;
  };

  // 2. the roads: one main road winding east from the plain to the foot of the door's hill, and side roads off it
  //    that end among a few houses. A road's height follows the hills, smoothed, so it cuts through the tops a little
  //    and rides over the dips.
  const roads = [];
  const mainPts = spline(mainCtrl(), 2);
  const addRoad = (pts, main, join) => {
    const ys = smoothList(pts.map(p => (p[0] < 0 ? baseAt(p[0], p[1]) : natural(p[0], p[1]))), 12).map(y => Math.round(y * 1e4) / 1e4);
    // a side road starts at the main road's own height
    if (join != null) for (let i = 0; i < Math.min(ys.length, 20); i++) { const k = smooth(0, 19, i); ys[i] = join * (1 - k) + ys[i] * k; }
    const road = { main, pts: pts.map((p, i) => [p[0], p[1], ys[i]]), w: GH.roadW };
    // the length along it at each point
    road.len = [0];
    for (let i = 1; i < road.pts.length; i++) road.len.push(road.len[i - 1] + len2(road.pts[i][0] - road.pts[i - 1][0], road.pts[i][1] - road.pts[i - 1][1]));
    roads.push(road);
    return road;
  };
  // the water tower's hill: about halfway, 150 m off the main road on the side with more room (added before the
  // roads take their heights from the hills)
  const towerHill = (() => {
    let i = 0;
    while (i < mainPts.length - 1 && mainPts[i][0] < 1480) i++;
    const a = mainPts[i - 1], b = mainPts[i], d = len2(b[0] - a[0], b[1] - a[1]) || 1, lx = (b[1] - a[1]) / d, lz = -(b[0] - a[0]) / d;
    const sd = b[1] + lz * 150 > 90 && b[1] + lz * 150 < D - 90 ? 1 : -1;
    return { x: b[0] + sd * lx * 150, z: b[1] + sd * lz * 150, h: 24, rx: 115, rz: 100, c: 0.8, s: 0.6, r: 115 };
  })();
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) H[iz * nx + ix] += bump(towerHill, ix * step, iz * step);
  // (to a tenth of a millimetre: the same in every browser and on the home server, whatever their sin and cos round to)
  for (let i = 0; i < H.length; i++) H[i] = Math.round(H[i] * 1e4) / 1e4;
  const main = addRoad(mainPts, true, null);
  // the point at length s along a road, its direction and its left-hand side
  const at = (road, s) => {
    const L = road.len, n = L.length;
    let i = 1;
    while (i < n - 1 && L[i] < s) i++;
    const a = road.pts[i - 1], b = road.pts[i], t = Math.max(0, Math.min(1, (s - L[i - 1]) / Math.max(1e-6, L[i] - L[i - 1])));
    const dx = b[0] - a[0], dz = b[1] - a[1], d = len2(dx, dz) || 1;
    return { x: a[0] + dx * t, z: a[1] + dz * t, y: a[2] + (b[2] - a[2]) * t, dx: dx / d, dz: dz / d, lx: dz / d, lz: -dx / d };
  };
  // side roads: every so often, off to the north or the south, curving a little, ending in a turning circle
  const junctions = [];
  let side = R() < 0.5 ? 1 : -1;
  for (let s = 330; s < main.len[main.len.length - 1] - 400; s += 380 + R() * 160) {
    const p = at(main, s), len = 170 + R() * 190;
    if (p.z + side * p.lz * len > D - 90 || p.z + side * p.lz * len < 90) side = -side;
    const bend = (R() - 0.5) * 0.9;
    const c = [[p.x, p.z]];
    let x = p.x, z = p.z, dx = side * p.lx, dz = side * p.lz;
    for (let k = 1; k <= 4; k++) {
      const a = bend * 0.35 * k, ca = Math.cos(a), sa = Math.sin(a);
      const ex = dx * ca - dz * sa, ez = dx * sa + dz * ca;
      x += ex * len / 4; z += ez * len / 4;
      c.push([Math.max(70, Math.min(GH.W - 70, x)), Math.max(70, Math.min(D - 70, z))]);
    }
    const r = addRoad(spline(c, 2), false, p.y);
    junctions.push({ road: r, at: p });
    side = -side;
  }

  // the roads' segments in 32 m buckets (how far is the nearest road?)
  const RB = 32, rb = new Map();
  roads.forEach((road, ri) => {
    for (let i = 1; i < road.pts.length; i++) {
      const a = road.pts[i - 1], b = road.pts[i];
      const bx0 = Math.floor((Math.min(a[0], b[0]) - 34) / RB), bx1 = Math.floor((Math.max(a[0], b[0]) + 34) / RB);
      const bz0 = Math.floor((Math.min(a[1], b[1]) - 34) / RB), bz1 = Math.floor((Math.max(a[1], b[1]) + 34) / RB);
      for (let bz = bz0; bz <= bz1; bz++) for (let bx = bx0; bx <= bx1; bx++) {
        const k = bx * 65536 + bz;
        if (!rb.has(k)) rb.set(k, []);
        rb.get(k).push([ri, i]);
      }
    }
  });
  // the nearest road within 34 m: { d, y (the road's height there), ri } (d = Infinity if none)
  const roadNear = (x, z) => {
    const list = rb.get(Math.floor(x / RB) * 65536 + Math.floor(z / RB));
    let best = { d: Infinity, y: 0, ri: -1 };
    if (!list) return best;
    for (const [ri, i] of list) {
      const a = roads[ri].pts[i - 1], b = roads[ri].pts[i], ex = b[0] - a[0], ez = b[1] - a[1];
      const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1)));
      const d = len2(x - a[0] - ex * t, z - a[1] - ez * t);
      if (d < best.d) best = { d, y: a[2] + (b[2] - a[2]) * t, ri };
    }
    return best;
  };
  // carve the roads into the hills: flat across the road and a shoulder, then a smooth bank back to the hillside
  // (wider where the cut or the fill is deeper)
  const hw = GH.roadW / 2;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    const x = ix * step, z = iz * step, r = roadNear(x, z);
    if (r.d > 34) continue;
    const i = iz * nx + ix, dh = r.y - H[i], bank = Math.min(26, 6 + Math.abs(dh) * 1.9);
    const w = r.d <= hw + 0.6 ? 1 : 1 - smooth(hw + 0.6, hw + 0.6 + bank, r.d);
    H[i] += dh * w;
  }

  // 3. the houses: in little hamlets along the main road (both sides, facing it), at the ends of the side roads, and a
  //    few on their own out on the hills. Each faces one of the four ways (walls on the 0.5 m grid).
  const houses = [];
  const HW = HOUSE.w, HD = HOUSE.d;
  const frame = (ox, oz, f) => ({ ox, oz, f, ud: [f[1], -f[0]], wd: [-f[0], -f[1]] });
  const aabb = (h) => {
    const pts = [[0, 0], [HW, 0], [0, HD], [HW, HD]].map(([u, w]) => [h.ox + u * h.ud[0] + w * h.wd[0], h.oz + u * h.ud[1] + w * h.wd[1]]);
    return { x0: Math.min(...pts.map(p => p[0])), x1: Math.max(...pts.map(p => p[0])), z0: Math.min(...pts.map(p => p[1])), z1: Math.max(...pts.map(p => p[1])) };
  };
  const snap = v => Math.round(v / CELL) * CELL;
  const doorAt = { x: W - 150, z: D / 2 + 30 };
  // (the main road comes onto the land from the plain beyond its west edge: s0 = where it is 34 m in)
  let s0 = 0;
  while (at(main, s0).x < 34) s0 += 1;
  const startAt = at(main, s0);
  // try to put a house with its front door's middle at (cx, cz), facing f (the way out of its front door)
  const tryHouse = (cx, cz, f, rank, why) => {
    const ud = [f[1], -f[0]], wd = [-f[0], -f[1]];
    const ox = snap(cx - ud[0] * HW / 2), oz = snap(cz - ud[1] * HW / 2);
    const h = { ...frame(ox, oz, f), rank, why };
    Object.assign(h, aabb(h));
    if (h.x0 < 50 || h.z0 < 50 || h.x1 > W - 50 || h.z1 > D - 50) return null;
    if (len2((h.x0 + h.x1) / 2 - doorAt.x, (h.z0 + h.z1) / 2 - doorAt.z) < 140) return null;
    if (len2((h.x0 + h.x1) / 2 - startAt.x, (h.z0 + h.z1) / 2 - startAt.z) < 40) return null;
    if (len2((h.x0 + h.x1) / 2 - towerHill.x, (h.z0 + h.z1) / 2 - towerHill.z) < 55) return null;
    for (const o of houses) if (h.x0 < o.x1 + 9 && h.x1 > o.x0 - 9 && h.z0 < o.z1 + 9 && h.z1 > o.z0 - 9) return null;
    // clear of every road (the front yard and a bit more), and not on too steep a slope
    let lo = Infinity, hi = -Infinity;
    for (let z = h.z0 - 3; z <= h.z1 + 3; z += 2) for (let x = h.x0 - 3; x <= h.x1 + 3; x += 2) {
      if (roadNear(x, z).d < hw + 3.5) return null;
      const y = natural(x, z); lo = Math.min(lo, y); hi = Math.max(hi, y);
    }
    if (hi - lo > 7) return null;
    houses.push(h);
    return h;
  };
  const axisOf = (x, z) => (Math.abs(x) > Math.abs(z) ? [Math.sign(x), 0] : [0, Math.sign(z)]);
  const hamlets = [];
  // along the main road: every 200–260 m, 2–4 houses, set back from the road and facing it
  for (let s = s0 + 110; s < main.len[main.len.length - 1] - 120; s += 200 + R() * 60) {
    const n = 2 + Math.floor(R() * 3), sideA = R() < 0.5 ? 1 : -1, ham = [];
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 26 + (R() - 0.5) * 6, sd = k % 2 ? -sideA : sideA;
      const p = at(main, s + off), back = hw + 10 + R() * 6;
      const f = axisOf(-sd * p.lx, -sd * p.lz);
      const h = tryHouse(p.x + sd * p.lx * back, p.z + sd * p.lz * back, f, ham.length ? R() : 0, 'road');
      if (h) ham.push(h);
    }
    if (ham.length) hamlets.push(ham);
  }
  // at the far ends of the side roads: 2–3 houses round the end
  for (const j of junctions) {
    const road = j.road, L = road.len[road.len.length - 1], ham = [];
    for (const [s, sd] of [[L - 8, 1], [L - 8, -1], [L - 34, 1], [L - 34, -1]]) {
      if (ham.length >= 3) break;
      const p = at(road, s), back = hw + 10;
      const h = tryHouse(p.x + sd * p.lx * back, p.z + sd * p.lz * back, axisOf(-sd * p.lx, -sd * p.lz), ham.length ? R() : 0, 'side');
      if (h) ham.push(h);
    }
    if (ham.length) hamlets.push(ham);
  }
  // a few on their own, out on the hills, facing any way
  for (let tries = 0, n = 0; tries < 400 && n < 14; tries++) {
    const x = 160 + R() * (W - 420), z = 80 + R() * (D - 160);
    if (roadNear(x, z).d < 60 || houses.some(o => len2((o.x0 + o.x1) / 2 - x, (o.z0 + o.z1) / 2 - z) < 90)) continue;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    if (tryHouse(x, z, dirs[Math.floor(R() * 4)], R(), 'lone')) n++;
  }
  // each house: its floor height (the ground round it is flattened just under it: the pad), its paint
  const WALLS = ['#fbf0d6', '#fdf3dc', '#f8ebcd', '#fff6e2', '#f6e8c8'], ROOFS = ['#a8443a', '#b04a3c', '#9c3f36', '#b5523f', '#a34a40'];
  houses.forEach((h, id) => {
    h.id = id;
    let s = 0, n = 0;
    for (let z = h.z0; z <= h.z1; z += 2) for (let x = h.x0; x <= h.x1; x += 2) { s += H[Math.round(z / step) * nx + Math.round(x / step)]; n++; }
    h.b = Math.round((s / n + GH.plinth) * 20) / 20;
    h.wall = WALLS[Math.floor(R() * WALLS.length)];
    h.roof = ROOFS[Math.floor(R() * ROOFS.length)];
  });
  // flatten a pad: fully flat to `y` inside the rectangle grown by `full` m, blending back to the hills over `blend` m
  const pad = (x0, z0, x1, z1, y, full, blend) => {
    const ix0 = Math.max(0, Math.floor((x0 - full - blend) / step)), ix1 = Math.min(nx - 1, Math.ceil((x1 + full + blend) / step));
    const iz0 = Math.max(0, Math.floor((z0 - full - blend) / step)), iz1 = Math.min(nz - 1, Math.ceil((z1 + full + blend) / step));
    for (let iz = iz0; iz <= iz1; iz++) for (let ix = ix0; ix <= ix1; ix++) {
      const x = ix * step, z = iz * step, dx = Math.max(0, x0 - x, x - x1), dz = Math.max(0, z0 - z, z - z1), d = len2(dx, dz);
      const w = d <= full ? 1 : 1 - smooth(full, full + blend, d), i = iz * nx + ix;
      H[i] += (y - H[i]) * w;
    }
  };
  for (const h of houses) pad(h.x0, h.z0, h.x1, h.z1, h.b - GH.plinth, 2.5, 11);

  // 4. the water tower, on its hill about halfway; the door on the farthest hilltop (each on a small flat top)
  const top = (cx, cz, r) => {
    let best = null;
    for (let z = cz - r; z <= cz + r; z += 4) for (let x = cx - r; x <= cx + r; x += 4) {
      if (x < 40 || z < 40 || x > W - 40 || z > D - 40) continue;
      const y = H[Math.round(z / step) * nx + Math.round(x / step)];
      if (!best || y > best.y) best = { x, z, y };
    }
    return best;
  };
  const tw = top(towerHill.x, towerHill.z, 50);
  const tower = { x: snap(tw.x) + 0.25, z: snap(tw.z) + 0.25, y: Math.round(tw.y * 20) / 20 };
  pad(tower.x - 4, tower.z - 4, tower.x + 4, tower.z + 4, tower.y, 3, 14);
  const dt = top(doorAt.x, doorAt.z, 60);
  const door = { X: snap(dt.x), Z: snap(dt.z), y: Math.round(dt.y * 20) / 20, nx: -1, nz: 0 };
  door.x = door.X + 0.25; door.z = door.Z;
  pad(door.x - 2, door.z - 2, door.x + 2, door.z + 2, door.y, 3, 18);

  // 5. white picket fences: round some houses' yards (a gate in front of the door), and along stretches of the main road
  const fences = [];
  for (const h of houses) {
    if (R() > 0.5) continue;
    // the yard in the house's own frame: 4 m out at the sides and the back, 5 m in front, a 2 m gate at the door
    const L = (u, w) => [h.ox + u * h.ud[0] + w * h.wd[0], h.oz + u * h.ud[1] + w * h.wd[1]];
    const ring = [[[4, -5], [-4, -5], [-4, HD + 4], [HW + 4, HD + 4], [HW + 4, -5], [6, -5]]].map(r => r.map(([u, w]) => L(u, w)))[0];
    const ok = ring.every(([x, z]) => x > 30 && z > 30 && x < W - 30 && z < D - 30 && roadNear(x, z).d > hw + 2)
      && sampleLine(ring, 1).every(([x, z]) => roadNear(x, z).d > hw + 2 && !houses.some(o => o !== h && x > o.x0 - 3 && x < o.x1 + 3 && z > o.z0 - 3 && z < o.z1 + 3));
    if (ok) { fences.push({ pts: ring, yard: h.id }); h.yard = true; }
  }
  const mainLen = main.len[main.len.length - 1];
  for (let k = 0; k < 7; k++) {
    const f0 = s0 + 160 + R() * (mainLen - s0 - 460), len = 70 + R() * 110, sd = R() < 0.5 ? 1 : -1;
    let cur = [];
    const flush = () => { if (cur.length > 8) fences.push({ pts: cur, road: true }); cur = []; };
    for (let s = f0; s < Math.min(mainLen - 60, f0 + len); s += 2) {
      const p = at(main, s), x = p.x + sd * p.lx * (hw + 4), z = p.z + sd * p.lz * (hw + 4);
      const r = roadNear(x, z);
      const clear = r.d > hw + 2.5 && !houses.some(o => x > o.x0 - 6 && x < o.x1 + 6 && z > o.z0 - 6 && z < o.z1 + 6)
        && !fences.some(f => f.yard != null && near(f.pts, x, z, 3));
      if (clear) cur.push([x, z]); else flush();
    }
    flush();
  }

  // 5b. golf carts (v5.4, owner's request): only a few, parked beside houses that stand at every difficulty (the
  //     first of a hamlet), at least 330 m apart, none near the start; beside the house's left (else right) wall —
  //     outside its yard's fence if it has one — facing the way its front door faces (ghcart.js drives them)
  const carts = [];
  const fencePts = fences.map(f => sampleLine(f.pts, 0.5));
  const clearSpot = (x, z, yaw) => {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    for (const k of [-1.1, 0, 1.1]) {
      const cx = x + fx * k, cz = z + fz * k;
      if (roadNear(cx, cz).d < hw + 1.5) return false;
      if (houses.some(o => cx > o.x0 - 1.2 && cx < o.x1 + 1.2 && cz > o.z0 - 1.2 && cz < o.z1 + 1.2)) return false;
      if (fencePts.some(P => P.some(p => len2(p[0] - cx, p[1] - cz) < 1.3))) return false;
      if (len2(cx - tower.x, cz - tower.z) < 6) return false;
    }
    return true;
  };
  for (const h of [...houses].sort((p, q) => p.x0 - q.x0)) {
    if (h.rank !== 0 || h.why === 'lone' || h.x0 < 320 || h.x0 > W - 260) continue;
    const yaw = Math.atan2(-h.f[0], -h.f[1]), out = h.yard ? 5.6 : 2.3;
    for (const u of [-out, HW + out]) {
      const x = h.ox + u * h.ud[0] + 3.5 * h.wd[0], z = h.oz + u * h.ud[1] + 3.5 * h.wd[1];
      if (carts.some(c => len2(c.x - x, c.z - z) < 330) || !clearSpot(x, z, yaw)) continue;
      carts.push({ x, z, yaw, house: h.id });
      break;
    }
  }
  // 6. stop signs: where each side road meets the main road (on its right, facing the cars coming out) and at the main
  //    road's end, below the door's hill
  const signs = [];
  for (const j of junctions) {
    const p = at(j.road, 10), x = p.x + p.lx * (hw + 0.9), z = p.z + p.lz * (hw + 0.9);
    signs.push({ x, z, yaw: Math.atan2(p.dx, p.dz) });
  }
  { const p = at(main, mainLen - 4); signs.push({ x: p.x - p.lx * (hw + 0.9), z: p.z - p.lz * (hw + 0.9), yaw: Math.atan2(-p.dx, -p.dz) }); }

  // 7. the start: six spots on the main road at the west edge, facing east along it
  const spawns = [];
  for (let k = 0; k < 6; k++) {
    const p = at(main, s0 + 6 - Math.floor(k / 2) * 3.2), sd = k % 2 ? 1 : -1;
    spawns.push({ x: p.x + p.lx * sd * 1.2, z: p.z + p.lz * sd * 1.2, yaw: Math.atan2(-p.dx, -p.dz) });
  }

  const heightAt = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.0001, x / step)), fz = Math.max(0, Math.min(nz - 1.0001, z / step));
    const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz, i = iz * nx + ix;
    return (H[i] * (1 - tx) + H[i + 1] * tx) * (1 - tz) + (H[i + nx] * (1 - tx) + H[i + nx + 1] * tx) * tz;
  };
  for (const s of signs) s.y = heightAt(s.x, s.z);
  for (const s of spawns) s.y = heightAt(s.x, s.z);
  for (const c of carts) c.y = heightAt(c.x, c.z);
  for (const f of fences) f.ys = f.pts.map(([x, z]) => heightAt(x, z));
  // (out past the land's edge, for the picture: the natural hills with the main road's last stretch carved in)
  const outsideAt = (x, z) => {
    let y = baseAt(x, z);
    const r = roadNear(x, z);
    if (r.d < 34) { const dh = r.y - y, bank = Math.min(26, 6 + Math.abs(dh) * 1.9); y += dh * (r.d <= hw + 0.6 ? 1 : 1 - smooth(hw + 0.6, hw + 0.6 + bank, r.d)); }
    return y;
  };
  LAYOUT = { nx, nz, H, roads, junctions, houses, hamlets, fences, signs, tower, door, spawns, carts, heightAt, outsideAt, roadNear, towerHill, ms: Date.now() - T0 };
  return LAYOUT;
}
// points every `d` m along a closed-or-open polyline
function sampleLine(pts, d) {
  const out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = len2(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / d));
    for (let k = 0; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
  }
  return out;
}
const near = (pts, x, z, r) => sampleLine(pts, 1).some(p => len2(p[0] - x, p[1] - z) < r);

// the houses that stand at this difficulty: the first of every hamlet always, the rest by rank
export function ghHouses(level) {
  const L = layout(), k = GH_LEVELS[ghLevel(level)].houses;
  return L.houses.filter(h => h.rank < k || h.rank === 0);
}

// a point of a house's own frame (u along the front, w into it) in the world
export const hx = (h, u, w) => h.ox + u * h.ud[0] + w * h.wd[0];
export const hz = (h, u, w) => h.oz + u * h.ud[1] + w * h.wd[1];
// a rectangle of the house's frame as a world rectangle { x0, z0, x1, z1 }
export function hrect(h, r) {
  const xa = hx(h, r.u0, r.w0), xb = hx(h, r.u1, r.w1), za = hz(h, r.u0, r.w0), zb = hz(h, r.u1, r.w1);
  return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), z0: Math.min(za, zb), z1: Math.max(za, zb) };
}
// which house (and floor: 0 / 1) a point is inside, or null
export function houseAt(plan, x, z, y) {
  for (const h of plan.houses) {
    if (x > h.x0 && x < h.x1 && z > h.z0 && z < h.z1 && y > h.b - 0.5 && y < h.b + GH.wallTop) return { h, floor: y > h.b + GH.storey - 0.6 ? 1 : 0 };
  }
  return null;
}

// the map definition (variant = the difficulty)
export function greenHillsMap(variant) {
  const level = ghLevel(variant), L = layout();
  const houses = ghHouses(level);
  const { W, D, storey: F, slab: SL, wallTop: TOP } = GH;
  const plan = {
    level, W, D, step: GH.step, nx: L.nx, nz: L.nz, H: L.H, heightAt: L.heightAt, outsideAt: L.outsideAt, roadNear: L.roadNear,
    roads: L.roads, houses, fences: L.fences.filter(f => f.yard == null || houses.some(h => h.id === f.yard)),
    signs: L.signs, tower: L.tower, door: L.door, spawns: L.spawns, closets: [],
    carts: L.carts.filter(c => houses.some(h => h.id === c.house)),
  };
  return {
    name: 'Green Hills', theme: 'greenhills', size: [W, D], massHeight: 0, sparse: true,
    ground: L.heightAt,
    gh: plan,
    build(b) {
      const put = (h, r, y0, y1, m) => { const q = hrect(h, r); b.add(q.x0, q.z0, q.x1, q.z1, y0, y1, m); };
      for (const h of houses) {
        const y = h.b, all = { u0: 0, u1: HOUSE.w, w0: 0, w1: HOUSE.d };
        // floors and the ceiling (the upper floor has the stair hole)
        put(h, all, y - 0.9, y, 'gh_floor');
        const hole = HOUSE.hole;
        for (const r of [{ u0: 0, u1: hole.u0, w0: 0, w1: HOUSE.d }, { u0: hole.u1, u1: HOUSE.w, w0: 0, w1: HOUSE.d }, { u0: hole.u0, u1: hole.u1, w0: 0, w1: hole.w0 }, { u0: hole.u0, u1: hole.u1, w0: hole.w1, w1: HOUSE.d }]) put(h, r, y + F - SL, y + F, 'gh_floor');
        put(h, all, y + TOP - 0.4, y + TOP, 'gh_ceiling');
        // the outside walls, with the front door's gap
        const D0 = HOUSE.door;
        put(h, { u0: 0, u1: 0.5, w0: 0, w1: HOUSE.d }, y, y + TOP, 'gh_wall');
        put(h, { u0: HOUSE.w - 0.5, u1: HOUSE.w, w0: 0, w1: HOUSE.d }, y, y + TOP, 'gh_wall');
        put(h, { u0: 0.5, u1: HOUSE.w - 0.5, w0: HOUSE.d - 0.5, w1: HOUSE.d }, y, y + TOP, 'gh_wall');
        put(h, { u0: 0.5, u1: D0.u0, w0: 0, w1: 0.5 }, y, y + TOP, 'gh_wall');
        put(h, { u0: D0.u1, u1: HOUSE.w - 0.5, w0: 0, w1: 0.5 }, y, y + TOP, 'gh_wall');
        put(h, { u0: D0.u0, u1: D0.u1, w0: 0, w1: 0.5 }, y + 2.2, y + TOP, 'gh_wall');
        // the inside walls of each floor, the railing round the stair hole
        HOUSE.walls.forEach((list, fl) => { for (const r of list) put(h, r, y + fl * F, y + fl * F + (fl ? TOP - F - 0.4 : F - SL), 'gh_wall'); });
        for (const r of HOUSE.rails) put(h, r, y + F, y + F + 1, '_rail');
        // the stairs: up towards the back, solid underneath
        const S = HOUSE.stairs;
        for (let k = 0; k < S.steps; k++) {
          const w0 = S.w0 + (S.w1 - S.w0) * k / S.steps, w1 = S.w0 + (S.w1 - S.w0) * (k + 1) / S.steps;
          put(h, { u0: S.u0, u1: S.u1, w0, w1 }, y, y + F * (k + 1) / S.steps, 'gh_stairs');
        }
        // the doors: the front door (it can be locked from inside) and the two closets
        const fd = hrect(h, { u0: D0.u0, u1: D0.u1, w0: 0, w1: 0.5 });
        b.door({ kind: 'way', v: h.ud[0] === 0, y, open: false, role: 'front', house: h.id }, fd.x0, fd.z0, fd.x1, fd.z1);
        for (let fl = 0; fl < 2; fl++) {
          const cd = hrect(h, HOUSE.closetDoor), ci = hrect(h, HOUSE.closet);
          b.door({ kind: 'way', v: h.ud[0] === 0, y: y + fl * F, open: false, role: 'closet', house: h.id, floor: fl, inside: { x: (ci.x0 + ci.x1) / 2, z: (ci.z0 + ci.z1) / 2 } }, cd.x0, cd.z0, cd.x1, cd.z1);
        }
      }
      // white picket fences (cells along the line; the fence follows the ground)
      for (const f of plan.fences) {
        const done = new Set();
        for (const [x, z] of sampleLine(f.pts, 0.2)) {
          const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL), k = iz * 100000 + ix;
          if (done.has(k)) continue;
          done.add(k);
          const g = L.heightAt(x, z);
          b.add(ix * CELL, iz * CELL, (ix + 1) * CELL, (iz + 1) * CELL, g - 0.4, g + GH.fenceH, '_fence');
        }
      }
      // stop signs' posts, the water tower's legs
      for (const s of plan.signs) { const ix = Math.floor(s.x / CELL), iz = Math.floor(s.z / CELL); b.add(ix * CELL, iz * CELL, (ix + 1) * CELL, (iz + 1) * CELL, s.y - 0.3, s.y + 2.6, '_post'); }
      const T = plan.tower;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const x = T.x + sx * 2.75, z = T.z + sz * 2.75, ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
        b.add(ix * CELL, iz * CELL, (ix + 1) * CELL, (iz + 1) * CELL, T.y - 0.5, T.y + 22, '_post');
      }
      b.add(T.x - 0.75, T.z - 0.75, T.x + 0.25, T.z + 0.25, T.y - 0.5, T.y + 22, '_post');      // (its middle pipe)
      // the way out: a door frame standing alone on the farthest hilltop, facing west (the way you come from)
      const Dr = plan.door, X = Dr.X, Z = Dr.Z, Y = Dr.y;
      b.add(X, Z - 1, X + 0.5, Z - 0.5, Y - 0.5, Y + 2.5, '_frame');
      b.add(X, Z + 0.5, X + 0.5, Z + 1, Y - 0.5, Y + 2.5, '_frame');
      b.add(X, Z - 0.5, X + 0.5, Z + 0.5, Y + 2.2, Y + 2.5, '_frame');
      b.door({ kind: 'way', v: true, y: Y, open: false, role: 'exit' }, X, Z - 0.5, X + 0.5, Z + 0.5);
      b.exit({ x: Dr.x, z: Dr.z, y: Y, nx: Dr.nx, nz: Dr.nz });
      for (const s of plan.spawns) b.wd.spawns.atk.push({ x: s.x, z: s.z, y: s.y, yaw: s.yaw });
    },
  };
}

// the closets of a built world: the door's index for each closet (in house order: downstairs, upstairs)
export function closetsOf(world) {
  const out = [];
  world.doors.forEach((d, i) => { if (d.role === 'closet') out.push({ door: i, house: d.house, floor: d.floor, x: d.inside.x, z: d.inside.z, y: d.y }); });
  return out;
}
