// The gloves: every gloved hand in the game (first person, other players, the Backrooms' rubber gloves), sculpted in code.
//
// A glove is modelled as a set of tapered bones (finger joints, the bones of the palm, the ball of the thumb) wrapped in
// one smooth skin: skin() below is the distance to it, and surface() turns that into a mesh once, the first time a pose
// is needed (kept in `cache`). The fingers never move by themselves: a hand is one of a few fixed POSES, chosen by what
// it holds, so nothing can crumple or poke through while the hands travel (anim.js / models.js move whole hands only).
//
// A hand's own space (the same as always, so every animation fits): the grip it holds runs along y through the middle,
// the fingers wrap round the front (-z) and the back of the right hand faces +x. Left hands are the mirror image.
import * as THREE from 'three';
import { GLOVE_FITS } from './glovefits.js';

// ---------- small vector helpers (plain arrays) ----------
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = a => Math.hypot(a[0], a[1], a[2]);
const unit = a => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
// turn v the way that takes direction a to direction b
function carry(v, a, b) {
  const ax = cross(a, b), s = len(ax), c = dot(a, b);
  if (s < 1e-6) return v;
  const k = [ax[0] / s, ax[1] / s, ax[2] / s], kv = cross(k, v), kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

// ---------- the hand's build (metres, gloved) ----------
// knuckles, from the wrist: [towards the thumb, towards the fingers, towards the back of the hand]
const KNUCKLE = [[0.0305, 0.086, 0], [0.0105, 0.0905, 0.0025], [-0.0100, 0.0865, 0.0015], [-0.0290, 0.077, -0.002]];
const BONES = [[0.043, 0.028, 0.020], [0.047, 0.030, 0.021], [0.044, 0.028, 0.021], [0.035, 0.022, 0.018]];     // finger joint lengths
const THICK = [[0.0110, 0.0094, 0.0084, 0.0072], [0.0114, 0.0101, 0.0094, 0.0084], [0.0110, 0.0098, 0.0091, 0.0081], [0.0099, 0.0088, 0.0082, 0.0073]];
const THUMB = { len: [0.042, 0.032, 0.024], thick: [0.0160, 0.0126, 0.0108, 0.0090] };

// ---------- poses ----------
// wrist, f (from the wrist to the knuckles), n (the way the palm faces), reach(i): the directions of finger i's three
// joints, thumb: where it starts (like KNUCKLE) and its three directions.
// Every pose keeps the same bone lengths, so it is always the same hand.
// a hand on a gun: the numbers from glovefits.js: 0–2 the wrist, 3–5 f, 6–8 n, then for each finger its spread and how far its
// three joints curl (4 × 4), then the thumb's three directions as [towards the thumb, forwards, the palm's way]
const AT = [0.021, 0.018, -0.009];
function fitPose(a) {
  const f = unit([a[3], a[4], a[5]]), n = unit(add([a[6], a[7], a[8]], f, -(a[6] * f[0] + a[7] * f[1] + a[8] * f[2])));
  return curled([a[0], a[1], a[2]], f, n, i => [a[9 + i * 4], a[10 + i * 4], a[11 + i * 4], a[12 + i * 4]], AT, [0, 3, 6].map(j => [a[25 + j], a[26 + j], a[27 + j]]));
}
// fingers by their angles: finger(i) = [spread towards the thumb, curl of each joint]
function curled(wrist, f, n, finger, at, thumb) {
  const s = cross(f, n);
  return {
    wrist, f, n,
    reach: i => { const [sp, ...c] = finger(i), d = unit(add(f, s, sp)); let t = 0; return c.map(b => { t += b; return add(add([0, 0, 0], d, Math.cos(t)), n, Math.sin(t)); }); },
    thumb: { at, dirs: thumb.map(([a, b, c]) => add(add(add([0, 0, 0], s, a), f, b), n, c)) },
  };
}
// hands that hold nothing: palm down once they are turned for swimming, working or hanging by your side.
// angles: how far each finger's three joints curl; spread: the gaps between them; thumb: [towards the thumb side, forwards, down]
const openPose = (angles, spread, at, thumb) => () => curled([0.037, -0.041, 0.066], unit([0, 0.44, -0.90]), [-1, 0, 0], i => [spread * (1.4 - i), ...angles[i]], at, thumb);
// both hands under the bomb, thumbs up its sides (its underside is 3 cm above the hand's middle, its side 4 cm out)
const trayPose = () => ({
  wrist: [0.012, 0.002, 0.088], f: unit([0, 0.10, -1]), n: [0, 1, 0],
  reach: i => [[0.02 * (1.5 - i), 0.02, -1], [0, 0.10, -1], [0, 0.16, -1]],
  thumb: { at: [0.024, 0.024, -0.004], dirs: [[0.62, 0.32, -0.72], [0.12, 0.80, -0.58], [-0.04, 0.88, -0.46]] },
});
const POSES = {
  fit: fitPose, tray: trayPose,
  relax: openPose([[0.30, 0.42, 0.25], [0.40, 0.48, 0.3], [0.48, 0.52, 0.3], [0.55, 0.52, 0.3]], 0.04, [0.021, 0.018, -0.009], [[0.55, 0.72, 0.42], [0.20, 0.90, 0.38], [0.0, 0.94, 0.34]]),
  flat: openPose([[0.04, 0.10, 0.06], [0.05, 0.10, 0.06], [0.06, 0.11, 0.06], [0.07, 0.12, 0.06]], 0.015, [0.021, 0.018, -0.006], [[0.64, 0.74, 0.18], [0.26, 0.96, 0.06], [0.06, 1, 0.02]]),
  hook: openPose([[0.80, 1.30, 0.80], [0.85, 1.30, 0.80], [0.87, 1.30, 0.80], [0.90, 1.30, 0.80]], 0.005, [0.021, 0.018, -0.008], [[0.50, 0.66, 0.56], [-0.10, 0.60, 0.80], [-0.55, 0.45, 0.70]]),
};

function buildPose(def) {
  const f = def.f, n = unit(add(def.n, f, -dot(def.n, f))), s = cross(f, n), W = def.wrist;
  const at = ([a, b, c]) => add(add(add(W, s, a), f, b), n, -c);
  const fingers = KNUCKLE.map((k, i) => {
    const pts = [at(k)], dirs = def.reach(i).map(unit);
    dirs.forEach((d, j) => pts.push(add(pts[j], d, BONES[i][j])));
    return { pts, dirs, r: THICK[i] };
  });
  const T = def.thumb, tp = [at(T.at)], td = T.dirs.map(unit);
  td.forEach((d, j) => tp.push(add(tp[j], d, THUMB.len[j])));
  return { W, f, n, s, at, fingers, thumb: { pts: tp, dirs: td, r: THUMB.thick } };
}

// ---------- the skin ----------
// a tapered bone from a to b; pal = the way its palm side faces, v0 = how far along the finger it starts
const bone = (a, b, ra, rb, pal, v0 = 0) => { const d = sub(b, a); return { a, d, i: 1 / Math.max(1e-9, dot(d, d)), ra, dr: rb - ra, pal, v0, l: len(d) }; };
function makeSkin(P) {
  const palm = [], near = [], ends = [], n = P.n, at = P.at;
  // the four bones of the palm, fanned out from the wrist, and the heel of the hand
  const root = [[0.0095, 0.004, 0.001], [0.0035, 0.003, 0.002], [-0.0035, 0.003, 0.002], [-0.0095, 0.004, 0]];
  P.fingers.forEach((F, i) => palm.push(bone(at(root[i]), F.pts[0], 0.0124, F.r[0] + 0.0012, n)));
  palm.push(bone(at([-0.017, 0.016, -0.007]), at([-0.024, 0.056, -0.005]), 0.0135, 0.0110, n));
  // the ball of the thumb and the web up to the first finger
  const T = P.thumb;
  palm.push(bone(T.pts[0], T.pts[1], T.r[0], T.r[1] + 0.0010, n));
  palm.push(bone(add(T.pts[0], sub(T.pts[1], T.pts[0]), 0.62), add(P.fingers[0].pts[0], P.f, -0.022), 0.0090, 0.0100, n));
  palm.push(bone(at([0, -0.010, 0]), at([0, 0.008, 0]), 0.0178, 0.0195, n));
  // fingers: the first joint grows out of the palm, the rest only touches what it meets
  const chain = (F, first) => {
    let pal = unit(add(n, F.dirs[0], -dot(n, F.dirs[0]))), v = 0;
    const out = F.dirs.map((d, j) => {
      if (j) pal = carry(pal, F.dirs[j - 1], d);
      const o = bone(F.pts[j], F.pts[j + 1], F.r[j], F.r[j + 1], pal, v); v += o.l;
      return o;
    });
    if (first) near.push(out[0]);
    ends.push([out[1], out[2]]);
    return out;
  };
  const fingers = P.fingers.map(F => chain(F, true)), thumb = chain(T, false);
  return { palm, near, ends, fingers, thumb, all: palm.concat(near, ...ends) };
}
// Distance to the skin. This runs a hundred thousand times for one glove, so the bones are laid out as plain numbers (9 each:
// start, direction, 1 / length², radius, how the radius changes) and a point only looks at the ones near it: near() picks those
// for everything within `reach` of a spot (every bone nearer than the nearest one plus what that spot's surroundings can hide)
const K_PALM = 0.013, K_NEAR = 0.0035, K_WEB = 0.007, K_JOINT = 0.002, K_END = 0.0035;
class Field {
  constructor(S) {
    const all = this.all = [...S.palm, ...S.near, ...S.ends.flat()];
    this.np = S.palm.length; this.nn = this.np + S.near.length;
    this.pair = S.ends.length && S.ends[0].length > 1;
    this.B = new Float64Array(all.length * 9);
    all.forEach((o, i) => this.B.set([o.a[0], o.a[1], o.a[2], o.d[0], o.d[1], o.d[2], o.i, o.ra, o.dr], i * 9));
    this.every = new Uint8Array(all.length).map((_, i) => i);
    this.tmp = new Float64Array(all.length);
  }
  near(x, y, z, reach, from = this.every) {
    const { B, tmp, np } = this, n = from.length; let m = 1, c = 0;
    for (let i = 0; i < n; i++) { const d = tmp[i] = boneAt(B, from[i] * 9, x, y, z); if (d < m) m = d; }
    // (a palm bone melts into its neighbours from further away than the fingers do)
    const far = m + 2 * reach + K_PALM + 0.001, lim = m + 2 * reach + K_WEB + 0.001;
    for (let i = 0; i < n; i++) if (tmp[i] < (from[i] < np ? far : lim)) c++;
    const L = new Uint8Array(c); c = 0;
    for (let i = 0; i < n; i++) if (tmp[i] < (from[i] < np ? far : lim)) L[c++] = from[i];
    return L;
  }
  at(L, x, y, z) {
    const { B, np, nn, pair } = this, n = L.length;
    let d = 1, g = 1, i = 0, h;
    for (; i < n && L[i] < np; i++) { const e = boneAt(B, L[i] * 9, x, y, z); h = K_PALM - Math.abs(d - e); d = d < e ? d : e; if (h > 0) d -= h * h * (0.25 / K_PALM); }
    for (; i < n && L[i] < nn; i++) { const e = boneAt(B, L[i] * 9, x, y, z); h = K_NEAR - Math.abs(g - e); g = g < e ? g : e; if (h > 0) g -= h * h * (0.25 / K_NEAR); }
    h = K_WEB - Math.abs(d - g); d = d < g ? d : g; if (h > 0) d -= h * h * (0.25 / K_WEB);
    // the ends of the fingers come in pairs (second and last joint)
    for (; i < n; i++) {
      let e = boneAt(B, L[i] * 9, x, y, z);
      if (pair && i + 1 < n && ((L[i] - nn) & 1) === 0 && L[i + 1] === L[i] + 1) { const f = boneAt(B, L[++i] * 9, x, y, z); h = K_JOINT - Math.abs(e - f); e = e < f ? e : f; if (h > 0) e -= h * h * (0.25 / K_JOINT); }
      h = K_END - Math.abs(d - e); d = d < e ? d : e; if (h > 0) d -= h * h * (0.25 / K_END);
    }
    return d;
  }
}
function boneAt(B, o, x, y, z) {
  const dx = B[o + 3], dy = B[o + 4], dz = B[o + 5];
  x -= B[o]; y -= B[o + 1]; z -= B[o + 2];
  let t = (x * dx + y * dy + z * dz) * B[o + 6];
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  x -= dx * t; y -= dy * t; z -= dz * t;
  return Math.sqrt(x * x + y * y + z * z) - B[o + 7] - B[o + 8] * t;
}
// (for the tools: the distance to all of a skin's bones, or some of them)
const skinDist = (S, x, y, z) => { const F = new Field(S); return F.at(F.every, x, y, z); };

// The padding: a moulded guard over the knuckles, a plate on the back of each finger joint and a flat one on the back of the
// hand. Each is a slice of the skin itself, a little thicker, so it follows the glove exactly.
const PAD = [[0.0033, 0.0030, 0.0070], [0.0017, 0.0014, 0]];      // guard, plates: how thick, how round the edge, how far its bones melt together
function makePads(P, S, full) {
  const guard = [], plates = [], up = o => [-o.pal[0], -o.pal[1], -o.pal[2]], back = [-P.n[0], -P.n[1], -P.n[2]];
  const top = P.fingers.map((F, i) => {
    const b = unit(add(back, up(S.fingers[i][0]))), c = add(F.pts[0], b, 0.0095);
    guard.push(bone(add(c, P.f, -0.0060), add(c, F.dirs[0], 0.0060), 0.0098, 0.0094, P.n));
    return c;
  });
  for (let i = 0; i < 3; i++) guard.push(bone(add(top[i], P.f, -0.0015), add(top[i + 1], P.f, -0.0015), 0.0100, 0.0100, P.n));
  if (full) {
    const plate = (o, a, b, w) => { const u = up(o), r = o.ra; plates.push(bone(add(add(o.a, o.d, a), u, r * 0.92), add(add(o.a, o.d, b), u, (r + o.dr) * 0.92), r * w, (r + o.dr) * w, o.pal)); };
    S.fingers.forEach(F => { plate(F[0], 0.60, 0.82, 0.74); plate(F[1], 0.26, 0.74, 0.74); });
    plate(S.thumb[1], 0.22, 0.74, 0.70);
    plates.push(bone(P.at([0.0035, 0.0545, 0.0160]), P.at([0.001, 0.0320, 0.0170]), 0.0145, 0.0088, P.n));
  }
  const F = new Field({ palm: [], near: guard, ends: plates.map(p => [p]) }), ng = guard.length, B = F.B, tot = B.length / 9;
  return {
    all: guard.concat(plates),
    // the pads that matter within `reach` of a spot
    near(x, y, z, reach) { const L = []; for (let i = 0; i < tot; i++) if (boneAt(B, i * 9, x, y, z) < 2 * reach + PAD[0][2]) L.push(i); return L; },
    // s = how far the point is from the glove's skin
    dist(L, s, x, y, z) {
      let g = 1, p = 1;
      for (let q = 0; q < L.length; q++) { const i = L[q], d = boneAt(B, i * 9, x, y, z); if (i < ng) g = smin(g, d, PAD[0][2]); else if (d < p) p = d; }
      // (the edges slope down into the glove at 45°)
      return Math.min(smax(s - PAD[0][0], (s + g) * 0.707, PAD[0][1]), smax(s - PAD[1][0], (s + p) * 0.707, PAD[1][1]));
    },
  };
}

// ---------- distance → mesh ("surface nets": one point per crossed cell, then pulled exactly on to the skin) ----------
// F = the glove's Field, pads = its padding (null: the glove itself). Works in blocks of 4 × 4 × 4 cells; most of them are
// nowhere near the skin and are skipped after one look
// (a generator, like toGeometry and build: it stops for a breath now and then, so warmGloves can spread the work over many frames)
function* surface(F, pads, lo, hi, cell) {
  const Q = 4, half = cell * (Q - 1) / 2, reach = half * 1.74 + 0.0015 + (pads ? 0.004 : 0);
  const [nx, ny, nz] = [0, 1, 2].map(a => Math.ceil(((hi[a] - lo[a]) / cell + 1) / Q) * Q), nxy = nx * ny;
  const D = new Float32Array(nxy * nz), bx = nx / Q, by = ny / Q, sets = new Array(bx * by * nz / Q), pset = new Array(sets.length), empty = new Uint8Array(sets.length), clear = (half + cell) * 1.74 + 0.0015, every = F.every;
  for (let k0 = 0, b = 0; k0 < nz; k0 += Q) for (let j0 = 0; j0 < ny; j0 += Q, yield) for (let i0 = 0; i0 < nx; i0 += Q, b++) {
    const cx = lo[0] + i0 * cell + half, cy = lo[1] + j0 * cell + half, cz = lo[2] + k0 * cell + half;
    const K = pads ? pset[b] = pads.near(cx, cy, cz, reach) : null;
    let d = K && !K.length ? 1 : F.at(every, cx, cy, cz); if (K && K.length) d = pads.dist(K, d, cx, cy, cz);
    const far = d > reach || d < -reach, L = far ? null : F.near(cx, cy, cz, reach);
    sets[b] = L; empty[b] = d > clear || d < -clear ? 1 : 0;
    for (let k = k0; k < k0 + Q; k++) for (let j = j0; j < j0 + Q; j++) for (let i = i0; i < i0 + Q; i++) {
      if (far) { D[i + nx * j + nxy * k] = d; continue; }
      const x = lo[0] + i * cell, y = lo[1] + j * cell, z = lo[2] + k * cell, s = F.at(L, x, y, z);
      D[i + nx * j + nxy * k] = K ? pads.dist(K, s, x, y, z) : s;
    }
  }
  const vert = new Int32Array(nxy * nz).fill(-1), P = [], own = [], v = new Float64Array(8);
  for (let k = 0; k < nz - 1; k += 1) { if ((k & 7) === 7) yield; for (let j = 0; j < ny - 1; j++) for (let i = 0, o = nx * j + nxy * k; i < nx - 1; i++, o++) {
    if (!(i & 3) && empty[(i >> 2) + bx * ((j >> 2) + by * (k >> 2))]) { i += 3; o += 3; continue; }      // (far from the skin)
    let m = 0;
    for (let c = 0; c < 8; c++) { v[c] = D[o + (c & 1) + (c & 2 ? nx : 0) + (c & 4 ? nxy : 0)]; if (v[c] < 0) m |= 1 << c; }
    if (m === 0 || m === 255) continue;
    let sx = 0, sy = 0, sz = 0, q = 0;
    for (let e = 0; e < 24; e += 2) {
      const a = EDGE[e], b = EDGE[e + 1];
      if (((m >> a) & 1) === ((m >> b) & 1)) continue;
      const t = v[a] / (v[a] - v[b]);
      sx += (a & 1) + ((b & 1) - (a & 1)) * t; sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t; sz += (a >> 2) + ((b >> 2) - (a >> 2)) * t; q++;
    }
    vert[o] = P.length / 3;
    P.push(lo[0] + (i + sx / q) * cell, lo[1] + (j + sy / q) * cell, lo[2] + (k + sz / q) * cell);
    own.push(((i / Q) | 0) + bx * (((j / Q) | 0) + by * ((k / Q) | 0)));
  }
  }
  // pull every point on to the skin and take its normal there; the padding's underside, inside the glove, is left out
  const n = P.length / 3, N = new Float32Array(P.length), h = 0.0006, ok = new Uint8Array(n).fill(1);
  yield;
  for (let i = 0; i < n; i++) {
    if ((i & 127) === 127) yield;
    let x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2], gx = 0, gy = 0, gz = 0;
    const L = F.near(x, y, z, cell, sets[own[i]] || every), K = pset[own[i]];
    if (pads && F.at(L, x, y, z) < -0.0022) { ok[i] = 0; continue; }
    for (let r = 0; r < 2; r++) {
      let a = F.at(L, x + h, y - h, z - h), b = F.at(L, x - h, y - h, z + h), c = F.at(L, x - h, y + h, z - h), e = F.at(L, x + h, y + h, z + h);
      if (pads) { a = pads.dist(K, a, x + h, y - h, z - h); b = pads.dist(K, b, x - h, y - h, z + h); c = pads.dist(K, c, x - h, y + h, z - h); e = pads.dist(K, e, x + h, y + h, z + h); }
      gx = a - b - c + e; gy = -a - b + c + e; gz = -a + b - c + e;
      const l = Math.sqrt(gx * gx + gy * gy + gz * gz) || 1, d = clamp((a + b + c + e) / 4, -cell, cell);
      gx /= l; gy /= l; gz /= l; x -= gx * d; y -= gy * d; z -= gz * d;
    }
    P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; N[i * 3] = gx; N[i * 3 + 1] = gy; N[i * 3 + 2] = gz;
  }
  const I = [], quad = (a, b, c, d, flip) => { if (!(ok[a] & ok[b] & ok[c] & ok[d])) return; if (flip) I.push(a, c, b, a, d, c); else I.push(a, b, c, a, c, d); };
  for (let k = 1; k < nz - 1; k++) { if ((k & 7) === 7) yield; for (let j = 1; j < ny - 1; j++) for (let i = 1, o = 1 + nx * j + nxy * k; i < nx - 1; i++, o++) {
    if (!(i & 3) && empty[(i >> 2) + bx * ((j >> 2) + by * (k >> 2))]) { i += 3; o += 3; continue; }
    const s = D[o] < 0;
    if (s !== D[o + 1] < 0) quad(vert[o - nx - nxy], vert[o - nxy], vert[o], vert[o - nx], !s);
    if (s !== D[o + nx] < 0) quad(vert[o - 1 - nxy], vert[o - 1], vert[o], vert[o - nxy], !s);
    if (s !== D[o + nxy] < 0) quad(vert[o - 1 - nx], vert[o - nx], vert[o], vert[o - 1], !s);
  }
  }
  return { P, N, I };
}
const EDGE = [0, 1, 2, 3, 4, 5, 6, 7, 0, 2, 1, 3, 4, 6, 5, 7, 0, 4, 1, 5, 2, 6, 3, 7];

// ---------- mesh → geometry: shading, seams and grain ----------
// color = the shade in the creases (how much of the glove itself is close in front of the point); uv = [across the seam
// between the leather palm (0) and the fabric back (1), along it]; uv1 = the grain, laid flat on the glove from the side
// each triangle faces; mirror = a left hand
function* toGeometry(Q, P, F, mirror, seams) {
  const n = Q.P.length / 3, shade = new Float32Array(n), U = new Float32Array(n * 2), all = F.all, [wx, wy, wz] = P.W, [fx, fy, fz] = P.f;
  for (let i = 0; i < n; i++) {
    if ((i & 255) === 255) yield;
    const x = Q.P[i * 3], y = Q.P[i * 3 + 1], z = Q.P[i * 3 + 2], a = Q.N[i * 3], b = Q.N[i * 3 + 1], c = Q.N[i * 3 + 2];
    if (!a && !b && !c) continue;
    const L = F.near(x, y, z, 0.010);
    let o = 0;
    for (let r = 0; r < 3; r++) { const h = AO[r * 2]; o += Math.max(0, h - F.at(L, x + a * h, y + b * h, z + c * h)) * AO[r * 2 + 1]; }
    shade[i] = clamp(1 - o, 0.28, 1);
    if (!seams) continue;
    let sw = 0, su = 0, sv = 0;
    for (let q = 0; q < L.length; q++) {
      const B = all[L[q]], d = B.d, px = x - B.a[0], py = y - B.a[1], pz = z - B.a[2];
      const t = clamp((px * d[0] + py * d[1] + pz * d[2]) * B.i, 0, 1), qx = px - d[0] * t, qy = py - d[1] * t, qz = pz - d[2] * t, l = Math.sqrt(qx * qx + qy * qy + qz * qz);
      const e = Math.max(0, l - B.ra - B.dr * t) + 0.0022, w = 1 / (e * e * e);
      sw += w; su += w * (qx * B.pal[0] + qy * B.pal[1] + qz * B.pal[2]) / Math.max(l, 1e-5); sv += w * (B.v0 + B.l * t);
    }
    // (the leather stops short of the wrist: all fabric there, under the cuff)
    const u = 0.5 - 0.5 * su / sw, w = smooth(0.026, 0.010, (x - wx) * fx + (y - wy) * fy + (z - wz) * fz);
    U[i * 2] = clamp(u + (0.9 - u) * w, 0.002, 0.998); U[i * 2 + 1] = sv / sw / 0.0046;
  }
  // Where two joints disagree about which side is which there would be specks: those spots take the average of what is round
  // them (only those: a seam that runs true stays as it is)
  if (seams) {
    let S = U.slice(); const I = Q.I;
    for (let r = 0; r < 6; r++) {
      yield;
      const A = new Float32Array(n * 3);
      for (let t = 0; t < I.length; t++) { const a = I[t], b = I[t % 3 === 2 ? t - 2 : t + 1]; A[a * 3] += S[b * 2]; A[a * 3 + 1] += S[b * 2 + 1]; A[a * 3 + 2]++; }
      for (let i = 0; i < n; i++) if (A[i * 3 + 2]) { const k = 0.6 / A[i * 3 + 2]; S[i * 2] = S[i * 2] * 0.4 + A[i * 3] * k; S[i * 2 + 1] = S[i * 2 + 1] * 0.4 + A[i * 3 + 1] * k; }
    }
    for (let i = 0; i < n * 2; i += 2) { const w = smooth(0.05, 0.16, Math.abs(S[i] - U[i])); U[i] += (S[i] - U[i]) * w; U[i + 1] += (S[i + 1] - U[i + 1]) * w; }
  }
  yield;
  const map = new Int32Array(n * 3).fill(-1), pos = [], nor = [], uv = [], uv1 = [], col = [], idx = [], m = mirror ? -1 : 1;
  const point = (i, ax) => {
    const k = i * 3 + ax;
    if (map[k] >= 0) return map[k];
    const j = map[k] = pos.length / 3, o = i * 3;
    pos.push(Q.P[o] * m, Q.P[o + 1], Q.P[o + 2]); nor.push(Q.N[o] * m, Q.N[o + 1], Q.N[o + 2]);
    uv.push(U[i * 2], U[i * 2 + 1]); uv1.push(Q.P[o + (ax + 1) % 3] / 0.012, Q.P[o + (ax + 2) % 3] / 0.012);
    col.push(shade[i], shade[i], shade[i]);
    return j;
  };
  for (let t = 0; t < Q.I.length; t += 3) {
    if (t % 3072 === 3069) yield;
    const a = Q.I[t], b = Q.I[t + 1], c = Q.I[t + 2], N = Q.N, X = Math.abs(N[a * 3] + N[b * 3] + N[c * 3]), Y = Math.abs(N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1]), Z = Math.abs(N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2]);
    const ax = X >= Y && X >= Z ? 0 : Y >= Z ? 1 : 2;
    if (mirror) idx.push(point(a, ax), point(c, ax), point(b, ax)); else idx.push(point(a, ax), point(b, ax), point(c, ax));
  }
  yield;
  const g = new THREE.BufferGeometry(), A = (a, k) => new THREE.BufferAttribute(new Float32Array(a), k);
  g.setAttribute('position', A(pos, 3)); g.setAttribute('normal', A(nor, 3)); g.setAttribute('uv', A(uv, 2)); g.setAttribute('uv1', A(uv1, 2)); g.setAttribute('color', A(col, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

const AO = [0.003, 55, 0.008, 28, 0.016, 14];

// ---------- what it is made of ----------
const TEX = new Map(), MATS = new Map(), GEO = new Map();
const tone = (hex, k) => { const c = new THREE.Color(hex); c.r = Math.min(1, c.r * k); c.g = Math.min(1, c.g * k); c.b = Math.min(1, c.b * k); return '#' + c.getHexString(); };
// across the seam: the leather palm, a stitched edge, the fabric back (one row of stitches every 4.6 mm)
function seamTexture(c) {
  const key = c.leather + c.fabric + c.stitch;
  if (TEX.has(key)) return TEX.get(key);
  const cv = document.createElement('canvas'), w = cv.width = 256, h = cv.height = 32, g = cv.getContext('2d');
  g.fillStyle = c.fabric; g.fillRect(0, 0, w, h);
  g.fillStyle = c.leather; g.fillRect(0, 0, w * 0.44, h);
  const edge = (x, d, a) => { const G = g.createLinearGradient(x, 0, x + d, 0); G.addColorStop(0, `rgba(0,0,0,${a})`); G.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = G; g.fillRect(Math.min(x, x + d), 0, Math.abs(d), h); };
  edge(w * 0.44, w * 0.05, 0.6); edge(w * 0.44, -w * 0.02, 0.35);
  g.strokeStyle = c.stitch; g.lineWidth = 4; g.lineCap = 'round';
  g.beginPath(); g.moveTo(w * 0.395, 7); g.lineTo(w * 0.395, 25); g.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  TEX.set(key, t);
  return t;
}
// the grain: a fine twill with a few creases (a bump map, High detail only; repeats every 12 mm)
function grainTexture() {
  if (TEX.has('grain')) return TEX.get('grain');
  const n = 64, d = new Uint8Array(n * n * 4);
  let seed = 4127; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (x + y) % 8, v = 0.55 + 0.3 * Math.sin(k / 8 * Math.PI * 2) + 0.15 * (((x >> 2) + (y >> 2)) % 2) + (rnd() - 0.5) * 0.25, i = (y * n + x) * 4;
    d[i] = d[i + 1] = d[i + 2] = Math.round(255 * clamp(v, 0, 1)); d[i + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.channel = 1;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  TEX.set('grain', t);
  return t;
}
function material(key, hi, make) {
  key += '|' + hi;
  if (!MATS.has(key)) { const o = make(); MATS.set(key, hi ? new THREE.MeshStandardMaterial(o) : new THREE.MeshLambertMaterial({ color: o.color ?? 0xffffff, map: o.map || null, vertexColors: !!o.vertexColors })); }
  return MATS.get(key);
}
// c = a team's colours (TEAM_COLORS in models.js); rubber = the plain black gloves of the Backrooms' suits
function palette(c, rubber) {
  if (rubber) return { rubber };
  return { fabric: c.glove, leather: tone(c.glove, 0.42), stitch: tone(c.glove, 1.9), pad: c.gloveTrim, band: tone(c.gloveTrim, 0.8), tab: c.accent || c.gloveTrim };
}
const matsOf = (p, hi) => (p.rubber
  ? { skin: material('rub' + p.rubber, hi, () => ({ color: p.rubber, roughness: 0.42, vertexColors: true })) }
  : {
    skin: material('skin' + p.fabric + p.leather, hi, () => ({ map: seamTexture(p), roughness: 0.86, vertexColors: true, bumpMap: grainTexture(), bumpScale: 0.5 })),
    pad: material('pad' + p.pad, hi, () => ({ color: p.pad, roughness: 0.55, vertexColors: true })),
    cloth: material('cloth' + p.fabric, hi, () => ({ color: p.fabric, roughness: 0.9 })),
    band: material('band' + p.band, hi, () => ({ color: p.band, roughness: 0.7 })),
    tab: material('tab' + p.tab, hi, () => ({ color: p.tab, roughness: 0.65 })),
  });

// ---------- a glove ----------
// side: 1 right, -1 left. pose: see POSES (m = the numbers of a 'fit'). rubber: a colour = a plain rubber glove. size: 'near' (your own hands),
// 'far' (other players). The result's userData: wrist (where the forearm ends), out (the way the forearm leaves it), back
// (the way the back of the hand faces)
const CELL = { near: [0.0040, 0.0060], far: [0.0068, 0.0090] };
const keyOf = (side, pose, m, size, hi, rubber) => [side, pose, size, hi, !!rubber, JSON.stringify(m || 0, (k, v) => (typeof v === 'number' ? +v.toFixed(4) : v))].join('|');
function sculpt(...a) {
  const key = keyOf(...a);
  if (!GEO.has(key)) for (const _ of build(key, ...a));
  return GEO.get(key);
}
function* build(key, side, pose, m, size, hi, rubber) {
  const out = yield* sculptPose(buildPose(POSES[pose](m || {})), side, size, hi, rubber);
  if (!GEO.has(key)) GEO.set(key, out);
}
function* sculptPose(P, side, size, hi, rubber) {
  const S = makeSkin(P), F = new Field(S), cell = CELL[size][hi ? 0 : 1], box = (bones, r) => {
    const lo = [9, 9, 9], hi = [-9, -9, -9];
    for (const b of bones) for (const q of [b.a, add(b.a, b.d)]) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], q[a] - b.ra - r); hi[a] = Math.max(hi[a], q[a] + b.ra + r); }
    return [lo, hi];
  };
  const out = { P, S, skin: yield* toGeometry(yield* surface(F, null, ...box(S.all, 0.010), cell), P, F, side < 0, true), pads: null };
  if (!rubber) {
    const K = makePads(P, S, size === 'near' && hi);
    out.pads = yield* toGeometry(yield* surface(F, K, ...box(K.all, 0.006), cell * (size === 'near' ? 0.68 : 0.75)), P, F, side < 0, false);
  }
  return out;
}
// Gloves are built the first time they are needed (30 ms or so each on a computer, more on a phone). This builds them ahead of
// time, a few ms a frame, so nothing stutters: first your own two (one pair for every gun, with joints) and the pair other players
// reload with, then the ones they wear on each gun. Call the function it returns once a frame with how many ms it may take; it returns true once done
export function warmGloves(hi) {
  const first = ['ak47', 'm4a4', 'awp', 'deagle', 'm4a1s', 'glock', 'usp', 'mp9', 'mac10'], gun = k => { const i = first.indexOf(k.slice(0, -1)); return i < 0 ? 99 : i; };
  const todo = ['near', 'far'].flatMap(size => [1, -1].map(side => { const key = rigKey(side, hi, size); return [key, () => buildRig(key, side, hi, size)]; }));
  for (const k of Object.keys(GLOVE_FITS).filter(k => /[RL]$/.test(k)).sort((a, b) => gun(a) - gun(b))) {      // (the guns people buy most come first)
    const o = [k.endsWith('L') ? -1 : 1, 'fit', GLOVE_FITS[k], 'far', hi, null], key = keyOf(...o); todo.push([key, () => build(key, ...o)]);
  }
  let at = 0, work = null;
  return ms => {
    const t0 = performance.now();
    while (at < todo.length) {
      if (!work) { if (GEO.has(todo[at][0])) { at++; continue; } work = todo[at][1](); }
      if (work.next().done) { work = null; at++; }
      if (performance.now() - t0 > ms) return false;
    }
    return true;
  };
}
const flip = (v, side) => new THREE.Vector3(v[0] * side, v[1], v[2]);
export function makeGlove({ side = 1, pose = 'relax', m = null, colors, rubber = null, size = 'near', hi = true }) {
  const G = sculpt(side, pose, m, size, hi, rubber), M = matsOf(palette(colors || {}, rubber), hi), g = new THREE.Group();
  g.add(new THREE.Mesh(G.skin, M.skin));
  if (G.pads) g.add(new THREE.Mesh(G.pads, M.pad));
  g.userData = { wrist: flip(G.P.W, side), out: flip(G.P.f, side).negate(), back: flip(G.P.n, side).negate() };
  return g;
}
// a glove turned so that its fingers point along F and its palm faces N (both unit vectors at right angles); the wrist is the
// group's middle
export function laidGlove(opts, F, N) {
  const o = makeGlove(opts), g = new THREE.Group(), { out, back, wrist } = o.userData, B = (f, n) => new THREE.Matrix4().makeBasis(f, n, new THREE.Vector3().crossVectors(f, n));
  o.quaternion.setFromRotationMatrix(B(F, N).multiply(B(out.clone().negate(), back.clone().negate()).transpose()));
  o.position.copy(wrist).applyQuaternion(o.quaternion).negate();
  g.add(o);
  return g;
}
// the glove a hand wears to hold a gun: its fit is looked up in glovefits.js (weapon + 'R' / 'L'; made by
// `node check_gloves.mjs --fit`), so the fingers close on that gun's own shape and the first finger lies on its trigger
// (hold 'B' = the right hand on a sniper's bolt instead of its grip)
export function gunGlove({ weapon, side, hold = side > 0 ? 'R' : 'L', ...rest }) {
  const m = weapon === 'c4' ? null : GLOVE_FITS[weapon + hold] || GLOVE_FITS['m4a4' + hold];
  return makeGlove({ side, pose: m ? 'fit' : 'tray', m, ...rest });
}

// ---------- your own two hands: a glove with joints ----------
// First-person hands move their fingers (letting go, reaching, closing on a magazine, a slide, a charging handle), so there is
// one glove per side, sculpted half open, with a bone in every joint. Bones only ever turn: no finger can stretch, crumple or
// fold the wrong way, whatever it is asked to do.
// Its own space: the wrist is the middle, the fingers point along +y, the palm faces +z (x is across: a right hand's thumb is
// at +x, a left hand's at -x). `fingers` = 25 numbers: spread and three curls for each finger (from the first), then the thumb's
// three directions as [towards the thumb, forwards, the palm's way] (the last 25 of a fit in glovefits.js).
const HALF = [0.21, 0.42, 0.55, 0.32, 0.07, 0.45, 0.60, 0.34, -0.07, 0.48, 0.58, 0.33, -0.21, 0.50, 0.52, 0.31, 0.66, 0.60, 0.40, 0.30, 0.84, 0.42, 0.10, 0.90, 0.40];
export const FINGERS = 25, RELAXED = [0.03, 0.30, 0.42, 0.25, 0.01, 0.40, 0.48, 0.30, -0.01, 0.48, 0.52, 0.30, -0.03, 0.55, 0.52, 0.30, 0.58, 0.70, 0.40, 0.22, 0.90, 0.36, 0.02, 0.94, 0.32];
const PALM = [[0, 0, 0], [0, 1, 0], [0, 0, 1]], JOINTS = 16;
const rigPose = a => buildPose(curled(...PALM, i => [a[i * 4], a[i * 4 + 1], a[i * 4 + 2], a[i * 4 + 3]], AT, [0, 3, 6].map(j => [a[16 + j], a[17 + j], a[18 + j]])));
// every joint's place and turn for those fingers, as 4 × 4 matrices (joint 0 is the palm, then three a finger, then the thumb's)
function joints(a, out) {
  const put = (k, x, y, z, o) => { const e = k * 16; for (let i = 0; i < 3; i++) { out[e + i] = x[i]; out[e + 4 + i] = y[i]; out[e + 8 + i] = z[i]; out[e + 12 + i] = o[i]; } out[e + 3] = out[e + 7] = out[e + 11] = 0; out[e + 15] = 1; };
  put(0, [1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]);
  for (let i = 0; i < 4; i++) {
    const sp = a[i * 4], l = Math.hypot(sp, 1), d = [sp / l, 1 / l, 0], h = [1 / l, -sp / l, 0], k = KNUCKLE[i]; let p = [k[0], k[1], -k[2]], t = 0;
    for (let j = 0; j < 3; j++) {
      t += a[i * 4 + 1 + j]; const c = Math.cos(t), s = Math.sin(t), y = [d[0] * c, d[1] * c, s];
      put(1 + i * 3 + j, h, y, [-d[0] * s, -d[1] * s, c], p); p = add(p, y, BONES[i][j]);
    }
  }
  let p = [AT[0], AT[1], -AT[2]], z = null, was = null;
  for (let j = 0; j < 3; j++) {
    const y = unit([a[16 + j * 3], a[17 + j * 3], a[18 + j * 3]]); z = was ? carry(z, was, y) : unit(add([0, 0, 1], y, -y[2])); was = y;
    put(13 + j, cross(y, z), y, z, p); p = add(p, y, THUMB.len[j]);
  }
  return out;
}
// which joints carry each point of the skin: the ones it lies on, shared smoothly where two meet
function* weigh(g, S, side) {
  const pos = g.attributes.position, n = pos.count, I = new Uint8Array(n * 4), W = new Float32Array(n * 4), B = [];
  S.palm.forEach((b, i) => B.push([b, i === 5 ? 13 : 0, i === 6 ? 13 : -1, i >= 5 && i <= 6 ? 0.0040 : 0.0026, -1]));
  S.fingers.forEach((F, i) => F.forEach((b, j) => B.push([b, 1 + i * 3 + j, -1, j ? 0.0013 : 0.0026, i])));
  S.thumb.forEach((b, j) => { if (j) B.push([b, 13 + j, -1, 0.0014, 4]); });
  const d = new Float64Array(B.length), w = new Float64Array(JOINTS);
  for (let i = 0; i < n; i++) {
    if ((i & 127) === 127) yield;
    const x = pos.getX(i) * side, y = pos.getY(i), z = pos.getZ(i); let m = 1, own = -1;
    for (let k = 0; k < B.length; k++) {
      const b = B[k][0], px = x - b.a[0], py = y - b.a[1], pz = z - b.a[2], t = clamp((px * b.d[0] + py * b.d[1] + pz * b.d[2]) * b.i, 0, 1);
      d[k] = Math.hypot(px - b.d[0] * t, py - b.d[1] * t, pz - b.d[2] * t) - b.ra - b.dr * t; B[k].t = t * b.l;
      if (d[k] < m) { m = d[k]; own = B[k][4]; }
    }
    w.fill(0);
    for (let k = 0; k < B.length; k++) {
      const [, j, j2, soft, f] = B[k];
      // (a neighbouring finger only has a say in the web between them)
      const e = Math.exp(-(d[k] - m + (f >= 0 && own >= 0 && f !== own ? 0.0022 + 0.30 * B[k].t : 0)) / soft);
      if (j2 >= 0) { w[j] += e * 0.5; w[j2] += e * 0.5; } else w[j] += e;
    }
    let sum = 0;
    for (let q = 0; q < 4; q++) { let b = 0; for (let k = 1; k < JOINTS; k++) if (w[k] > w[b]) b = k; I[i * 4 + q] = b; W[i * 4 + q] = w[b]; sum += w[b]; w[b] = 0; }
    for (let q = 0; q < 4; q++) W[i * 4 + q] /= sum;
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(I, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(W, 4));
}
const rigKey = (side, hi, size = 'near') => `rig|${side}|${hi}|${size}`;
function* buildRig(key, side, hi, size = 'near') {
  const out = yield* sculptPose(rigPose(HALF), side, size, hi, null);
  yield* weigh(out.skin, out.S, side); yield* weigh(out.pads, out.S, side);
  // the way back from each joint's half-open place
  const M = joints(HALF, new Float64Array(JOINTS * 16)); out.back = Array.from({ length: JOINTS }, (_, k) => new THREE.Matrix4().fromArray(M, k * 16).invert());
  if (!GEO.has(key)) GEO.set(key, out);
}
const FLIP = new THREE.Matrix4().makeScale(-1, 1, 1);
// (size 'far': other players' hands while they reload)
export function rigGlove({ side = 1, colors, hi = true, size = 'near' }) {
  const key = rigKey(side, hi, size); if (!GEO.has(key)) for (const _ of buildRig(key, side, hi, size));
  const G = GEO.get(key), M = matsOf(palette(colors || {}, null), hi), g = new THREE.Group(), bones = Array.from({ length: JOINTS }, () => new THREE.Bone()), sk = new THREE.Skeleton(bones, bones.map(() => new THREE.Matrix4()));
  for (const [geo, mat] of [[G.skin, M.skin], [G.pads, M.pad]]) {
    const o = new THREE.SkinnedMesh(geo, mat); o.bindMode = THREE.DetachedBindMode; o.bind(sk, new THREE.Matrix4()); o.frustumCulled = false; o.boundingSphere = geo.boundingSphere; g.add(o);
  }
  g.userData = { wrist: new THREE.Vector3(), out: new THREE.Vector3(0, -1, 0), back: new THREE.Vector3(0, 0, -1), side, bones, joints: new Float64Array(JOINTS * 16), from: G.back, fingers: null };
  bendFingers(g, RELAXED);
  return g;
}
export function bendFingers(g, a) {
  const u = g.userData, M = joints(a, u.joints);
  for (let k = 0; k < JOINTS; k++) { const m = u.bones[k].matrixWorld.fromArray(M, k * 16).multiply(u.from[k]); if (u.side < 0) m.premultiply(FLIP).multiply(FLIP); }
  u.fingers = a;
}

// a hold from glovefits.js as a jointed glove wants it (still a right hand's): where the wrist is, which way the palm points (f)
// and faces (n), and the fingers. 'R' / 'L' on a gun's grip and handguard, 'B' on a bolt, 'M' on a magazine, 'C' on a slide or handle
const TRAY = { wrist: [0.012, 0.002, 0.088], f: [0, 0.0995, -0.995], n: [0, 0.995, 0.0995], fingers: [0.03, -0.08, 0.08, 0.06, 0.01, -0.08, 0.08, 0.06, -0.01, -0.08, 0.08, 0.06, -0.03, -0.08, 0.08, 0.06, 0.62, 0.748, 0.247, 0.12, 0.657, 0.738, -0.04, 0.545, 0.83] };
export function gloveHold(weapon, hold) {
  if (weapon === 'c4') return TRAY;
  if (hold === 'I') return GLOVE_FITS[weapon + 'I'] ? { fingers: GLOVE_FITS[weapon + 'I'] } : null;      // (only the first finger: off the trigger, along the gun)
  const m = GLOVE_FITS[weapon + hold]; if (!m) return hold === 'R' || hold === 'L' ? gloveHold('m4a4', hold) : null;
  const f = unit(m.slice(3, 6)), n = m.slice(6, 9);
  return { wrist: m.slice(0, 3), f, n: unit(add(n, f, -dot(n, f))), fingers: m.slice(9) };
}

// The cuff: its own piece, because it follows the forearm, not the hand (so the wrist can bend). Its middle is the wrist,
// it opens along +y (towards the elbow), its strap closes on the back of the hand (+z).
const lathe = (key, pts, seg) => { if (!GEO.has(key + seg)) GEO.set(key + seg, new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg)); return GEO.get(key + seg); };
export function makeCuff({ colors, rubber = null, hi = true, k = 1 }) {
  const g = new THREE.Group(), M = matsOf(palette(colors || {}, rubber), hi), seg = hi ? 28 : 12, put = (geo, mat) => { const o = new THREE.Mesh(geo, mat); g.add(o); return o; };
  if (rubber) {
    put(lathe('cuffR', [[0.0215, -0.012], [0.0255, -0.006], [0.0280, 0.004], [0.0290, 0.018], [0.0310, 0.036], [0.0335, 0.050], [0.0352, 0.052], [0.0356, 0.055], [0.0340, 0.057], [0.0318, 0.054], [0.0300, 0.036], [0.0275, 0.015]], seg), rubberCuff(rubber, hi));
  } else {
    // a hem over the end of the glove, stretchy ribs, then the open end with its rolled edge
    const pts = [[0.0190, -0.0112], [0.0262, -0.0110], [0.0274, -0.0098], [0.0275, -0.0084], [0.0266, -0.0072]];
    if (hi) for (let i = 0; i <= 11; i++) pts.push([0.0260 + i * 0.00012 + (i % 2 ? 0.0005 : 0), -0.0060 + i * 0.0017]); else pts.push([0.0275, 0.012]);
    pts.push([0.0282, 0.0135], [0.0290, 0.0290], [0.0302, 0.0305], [0.0306, 0.0325], [0.0298, 0.0345], [0.0280, 0.0340], [0.0268, 0.0300], [0.0262, 0.0120]);
    put(lathe('cuff', pts, seg), M.cloth);
    // the strap: a band all the way round, its end lapped over the back of the wrist, with a pull tab
    put(lathe('band', [[0.0275, 0.0132], [0.0302, 0.0138], [0.0305, 0.0150], [0.0308, 0.0262], [0.0304, 0.0274], [0.0280, 0.0280]], seg), M.band);
    if (hi) {
      const lap = 'lap'; if (!GEO.has(lap)) GEO.set(lap, new THREE.LatheGeometry([[0.0300, 0.0150], [0.0320, 0.0155], [0.0322, 0.0165], [0.0324, 0.0248], [0.0321, 0.0258], [0.0302, 0.0262]].map(([r, y]) => new THREE.Vector2(r, y)), 12, -0.75, 1.75));
      put(GEO.get(lap), M.pad2 || M.band);
      const tab = 'tab'; if (!GEO.has(tab)) GEO.set(tab, new THREE.LatheGeometry([[0.0305, 0.0168], [0.0328, 0.0172], [0.0330, 0.0205], [0.0328, 0.0238], [0.0305, 0.0242]].map(([r, y]) => new THREE.Vector2(r, y)), 5, 0.92, 0.30));
      put(GEO.get(tab), M.tab);
    }
  }
  g.scale.set(k * 1.06, 1, k);
  return g;
}
const rubberCuff = (col, hi) => material('rubc' + col, hi, () => ({ color: col, roughness: 0.42 }));

// for check_gloves.mjs
export const __test = { buildPose, makeSkin, skinDist, Field, POSES, BONES, THICK, THUMB, KNUCKLE };
