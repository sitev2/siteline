// Checks the gloves (gloves.js) on every gun, with no browser: node check_gloves.mjs [gun] (a gun's id prints its details)
// node check_gloves.mjs --fit [gun …] works out how the hands hold every gun (or those) and writes glovefits.js (~2 minutes for all)
//   the first finger really is on the trigger (touching its front face, through the trigger guard, across the middle),
//   no finger, thumb or palm goes through the gun (a glove may press in by a couple of millimetres, as soft things do),
//   fingers and thumb never sink into each other, every glove is closed and the right way out, and the shared numbers
//   (triangles, time to build) stay small. High and Low model detail, both hands, first person and other players.
import { register } from 'node:module';
const THREE_URL = new URL('./three.module.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(THREE_URL)}, shortCircuit: true } : n(s, c); }`));
// tiny stand-ins for the page: the models paint their textures on canvases, which are not needed here
const ctx2d = new Proxy({}, { get: (t, k) => {
  if (k === 'measureText') return () => ({ width: 10 });
  if (k === 'createImageData' || k === 'getImageData') return (w, h) => ({ data: new Uint8ClampedArray((w | 0 || 1) * (h | 0 || 1) * 4), width: w, height: h });
  if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop() {} });
  return k in t ? t[k] : () => {};
}, set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {} }) };

const THREE = await import('three');
const M = await import('./models.js');
const A = await import('./anim.js');
const G = await import('./gloves.js');
const { WEAPONS } = await import('./weapons.js');
const { GLOVE_FITS } = await import('./glovefits.js');

const args = process.argv.slice(2), FIT = args.includes('--fit'), PART = args.includes('--part'), names = args.filter(a => a[0] !== '-'), only = !FIT || PART ? names[0] : null;
const PRESS = 2.5, TOUCH = 1.2;       // mm: how far a glove may press into a gun; how far the finger may be from the trigger's face
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } };
const mm = v => (v * 1000).toFixed(1);

// The gun as a solid: how far a point (in the hand's space) is outside it (+) or inside it (-), from a 1 mm grid. The guns are
// many overlapping closed parts, so "inside" is counted along each axis (in and out crossings) and two of the three must agree
const LO = [-0.075, -0.095, -0.140], DIM = [150, 190, 260], MM = 0.001;
class Solid {
  constructor(T) {
    const [nx, ny, nz] = DIM, st = [1, nx, nx * ny], N = nx * ny * nz, votes = new Uint8Array(N);
    for (let axis = 0; axis < 3; axis++) {
      const A = (axis + 1) % 3, C = (axis + 2) % 3, rays = new Map(), o = 1.3e-6;
      for (let i = 0; i < T.length; i += 9) {
        const ax = T[i + A], ay = T[i + C], bx = T[i + 3 + A], by = T[i + 3 + C], cx = T[i + 6 + A], cy = T[i + 6 + C];
        const s = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
        if (Math.abs(s) < 1e-14) continue;
        const at = (v, k) => (v - LO[k]) / MM - 0.5;
        const i0 = Math.max(0, Math.ceil(at(Math.min(ax, bx, cx), A) - 0.01)), i1 = Math.min(DIM[A] - 1, Math.floor(at(Math.max(ax, bx, cx), A) + 0.01));
        const j0 = Math.max(0, Math.ceil(at(Math.min(ay, by, cy), C) - 0.01)), j1 = Math.min(DIM[C] - 1, Math.floor(at(Math.max(ay, by, cy), C) + 0.01));
        for (let u = i0; u <= i1; u++) for (let v = j0; v <= j1; v++) {
          const px = LO[A] + (u + 0.5) * MM + o, py = LO[C] + (v + 0.5) * MM + o * 0.7;
          const w2 = (bx - ax) * (py - ay) - (by - ay) * (px - ax), w0 = (cx - bx) * (py - by) - (cy - by) * (px - bx), w1 = (ax - cx) * (py - cy) - (ay - cy) * (px - cx);
          if ((w0 < 0 || w1 < 0 || w2 < 0) && (w0 > 0 || w1 > 0 || w2 > 0)) continue;
          const k = u * 1024 + v; let R = rays.get(k); if (!R) rays.set(k, R = []);
          R.push([(T[i + axis] * w0 + T[i + 3 + axis] * w1 + T[i + 6 + axis] * w2) / s, s > 0 ? -1 : 1]);
        }
      }
      for (const [k, R] of rays) {
        R.sort((p, q) => p[0] - q[0]);
        const u = Math.floor(k / 1024), v = k % 1024, base = u * st[A] + v * st[C];
        let w = 0;
        for (let h = 0; h < R.length - 1; h++) {
          w += R[h][1]; if (w <= 0) continue;
          const g0 = Math.max(0, Math.ceil((R[h][0] - LO[axis]) / MM - 0.5)), g1 = Math.min(DIM[axis] - 1, Math.floor((R[h + 1][0] - LO[axis]) / MM - 0.5));
          for (let g = g0; g <= g1; g++) votes[base + g * st[axis]] |= 1 << axis;
        }
      }
    }
    const isIn = new Uint8Array(N); for (let i = 0; i < N; i++) isIn[i] = [0, 0, 0, 1, 0, 1, 1, 1][votes[i]];
    // exact distances on the grid (Felzenszwalb), out of the solid and into it
    const edt = want => {
      const D = new Float32Array(N); for (let i = 0; i < N; i++) D[i] = isIn[i] === want ? 0 : 1e6;
      const m = Math.max(...DIM), f = new Float64Array(m), V = new Int32Array(m), z = new Float64Array(m + 1);
      for (let a = 0; a < 3; a++) {
        const A = (a + 1) % 3, C = (a + 2) % 3, n = DIM[a], s = st[a];
        for (let u = 0; u < DIM[A]; u++) for (let v = 0; v < DIM[C]; v++) {
          const base = u * st[A] + v * st[C]; for (let q = 0; q < n; q++) f[q] = D[base + q * s];
          let k = 0; V[0] = 0; z[0] = -Infinity; z[1] = Infinity;
          for (let q = 1; q < n; q++) {
            let x; do { const r = V[k]; x = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r); } while (x <= z[k] && --k > -1);
            k++; V[k] = q; z[k] = x; z[k + 1] = Infinity;
          }
          k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const d = q - V[k]; D[base + q * s] = Math.min(1e6, d * d + f[V[k]]); }
        }
      }
      return D;
    };
    const o = edt(1), n = edt(0); this.d = new Float32Array(N);
    for (let i = 0; i < N; i++) this.d[i] = (Math.sqrt(o[i]) - Math.sqrt(n[i]) + (isIn[i] ? 0.5 : -0.5)) * MM;
    this.st = st;
  }
  at(x, y, z) {
    const { d, st } = this;
    const c = (v, k) => { const t = (v - LO[k]) / MM - 0.5; return t < 0 ? 0 : t > DIM[k] - 1.001 ? DIM[k] - 1.001 : t; };
    const X = c(x, 0), Y = c(y, 1), Z = c(z, 2), i = X | 0, j = Y | 0, k = Z | 0, a = X - i, b = Y - j, e = Z - k, o = i + j * st[1] + k * st[2];
    const l = q => (d[q] * (1 - a) + d[q + 1] * a) * (1 - b) + (d[q + st[1]] * (1 - a) + d[q + st[1] + 1] * a) * b;
    return l(o) * (1 - e) + l(o + st[2]) * e;
  }
}

// the gun's triangles in a hand's space (at: where the hand's middle is on the gun, q: how the hand is turned)
function gunTris(gun, at, q, mirror) {
  const inv = new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)).invert(), out = [], v = new THREE.Vector3(), M = new THREE.Matrix4();
  const walk = (o, m) => {
    if (!o.visible) return;
    if (o.isMesh) {
      const p = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : p.count;
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, I ? I.getX(i) : i).applyMatrix4(m); out.push(mirror ? -v.x : v.x, v.y, v.z); }
    }
    for (const c of o.children) { c.updateMatrix(); walk(c, new THREE.Matrix4().multiplyMatrices(m, c.matrix)); }
  };
  M.copy(inv);
  const own = gun.visible; gun.visible = true;
  walk({ visible: true, children: gun.children }, M);
  gun.visible = own;
  return new Float32Array(out);
}

const T3 = G.__test, WEAPON_IDS = Object.keys(WEAPONS);
// a gun in your hands at rest, and one hand's own space on it: the gun's triangles there (a left hand's space is mirrored
// to look like a right one), and where its trigger is
function posed(id, st = {}) {
  const vm = M.makeViewModel(id, 'atk'), d = vm.userData;
  for (let i = 0; i < 40; i++) A.poseViewModel(vm, { reload: -1, shell: -1, fireT: 9, hold: [0, 0, 0, 0], dt: 0.05, bolt: -1, pump: -1, ...st });
  d.gun.updateMatrix();
  return vm;
}
function handSpace(vm, side) {
  const d = vm.userData, h = d['hand' + side], sd = side === 'R' ? 1 : -1, inv = d.gun.matrix.clone().invert();
  const at = h.position.clone().applyMatrix4(inv), q = d.gun.quaternion.clone().invert().multiply(h.quaternion), T = gunTris(d.gun, at, q, sd < 0);
  if (sd < 0) for (let i = 0; i < T.length; i += 9) for (let k = 0; k < 3; k++) { const t = T[i + 3 + k]; T[i + 3 + k] = T[i + 6 + k]; T[i + 6 + k] = t; }
  const t = side === 'R' && d.parts.trig ? d.parts.trig.clone().sub(at).applyQuaternion(q.clone().invert()) : null;
  return { T, sd, trig: t && [t.x, t.y, t.z], h, at, q };
}

const joined = (...t) => { const T = new Float32Array(t.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of t) { T.set(a, o); o += a.length; } return T; };
// a sniper's bolt: the hand rides on the knob, so in its own space the rest of the gun moves. All those guns at once, from the
// bolt lifted to all the way back, and the knob's middle
const STROKE = [0.20, 0.25, 0.31, 0.36, 0.44];
function boltSpace(id) {
  const all = STROKE.map(k => { const vm = posed(id, { bolt: k }), s = handSpace(vm, 'R'); s.vm = vm; return s; }), q = all[4].q.clone().invert();
  const k = new THREE.Vector3(-0.012, 0.022, -0.028).applyQuaternion(q);      // (`off` in anim.js: the hand's place from the knob)
  return { T: joined(...all.map(s => s.T)), knob: [k.x, k.y, k.z], vm: all[4].vm };
}

// ---------- --fit: work out how each hand holds each gun ----------
// All the hand's numbers (where the wrist is, how the palm is turned, how each finger bends) are searched together with CMA-ES
// for the hold that costs least: nothing in the gun, fingers closed on it, the first finger's pad on the trigger, fingers side
// by side, bent the way real ones bend, close to an ordinary hold. Every search is seeded: the same gun gives the same hold.
const R2 = (v, x) => (v > 0 ? v * v * x : 0), H2 = (v, x, lin) => (v <= 0 ? 0 : v < lin ? v * v * x : x * lin * (2 * v - lin));      // (H2: straight on from `lin`, so far away still pulls)
function cma(cost, x0, step, gens, rnd) {
  const n = x0.length, lam = 14 + ((3 * Math.log(n)) | 0), mu = lam >> 1, w = Array.from({ length: mu }, (_, i) => Math.log(mu + 0.5) - Math.log(i + 1)), sw = w.reduce((a, b) => a + b); w.forEach((v, i) => { w[i] = v / sw; });
  const me = 1 / w.reduce((a, b) => a + b * b, 0), cc = (4 + me / n) / (n + 4 + 2 * me / n), cs = (me + 2) / (n + me + 5), c1 = 2 / ((n + 1.3) ** 2 + me), cmu = Math.min(1 - c1, 2 * (me - 2 + 1 / me) / ((n + 2) ** 2 + me)), ds = 1 + 2 * Math.max(0, Math.sqrt((me - 1) / (n + 1)) - 1) + cs, chi = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2831853 * rnd());
  let m = x0.slice(), sg = 1, ps = new Array(n).fill(0), pc = new Array(n).fill(0), best = [cost(m), m.slice()];
  const C = m.map((_, i) => m.map((_, j) => (i === j ? step[i] ** 2 : 0))), L = C.map(r => r.slice());
  const chol = () => { for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let t = C[i][j]; for (let k = 0; k < j; k++) t -= L[i][k] * L[j][k]; if (i === j) L[i][i] = Math.sqrt(Math.max(t, 1e-18)); else L[i][j] = t / L[j][j]; } };
  chol();
  for (let g = 0; g < gens; g++) {
    if (g % 6 === 0) chol();
    const pop = [];
    for (let k = 0; k < lam; k++) {
      const z = m.map(gauss), y = m.map((_, i) => { let t = 0; for (let j = 0; j <= i; j++) t += L[i][j] * z[j]; return t; }), x = m.map((v, i) => v + sg * y[i]);
      pop.push([cost(x), x, y, z]);
    }
    pop.sort((a, b) => a[0] - b[0]);
    if (pop[0][0] < best[0]) best = [pop[0][0], pop[0][1].slice()];
    const yw = m.map((_, i) => pop.slice(0, mu).reduce((t, p, k) => t + w[k] * p[2][i], 0)), zw = m.map((_, i) => pop.slice(0, mu).reduce((t, p, k) => t + w[k] * p[3][i], 0));
    m = m.map((v, i) => v + sg * yw[i]);
    ps = ps.map((v, i) => (1 - cs) * v + Math.sqrt(cs * (2 - cs) * me) * zw[i]);
    const pl = Math.hypot(...ps), hs = pl / Math.sqrt(1 - (1 - cs) ** (2 * (g + 1))) / chi < 1.4 + 2 / (n + 1) ? 1 : 0;
    pc = pc.map((v, i) => (1 - cc) * v + hs * Math.sqrt(cc * (2 - cc) * me) * yw[i]);
    for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) { let t = 0; for (let k = 0; k < mu; k++) t += w[k] * pop[k][2][i] * pop[k][2][j]; C[i][j] = C[j][i] = (1 - c1 - cmu) * C[i][j] + c1 * (pc[i] * pc[j] + (1 - hs) * cc * (2 - cc) * C[i][j]) + cmu * t; }
    sg = Math.min(4, sg * Math.exp((cs / ds) * (pl / chi - 1)));
  }
  return best;
}
const vAdd = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k], vDot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], vUnit = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
const vCross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const turn = (v, k, a) => { const c = Math.cos(a), s = Math.sin(a), x = vCross(k, v), d = vDot(k, v) * (1 - c); return [0, 1, 2].map(i => v[i] * c + x[i] * s + k[i] * d); };
// an ordinary hold of each kind: wrist, f, n, the fingers [spread, curls], the thumb [first direction, bends of the other two joints]
const HOLDS = {
  grip: { W: [0.037, -0.029, 0.066], f: [-0.03, 0.31, -0.95], n: [-1, 0, 0.06], F: [0, 0.75, 1.05, 0.6], T: [[0.70, 0.52, 0.45], 0.55, 0.35], move: [0.010, 0.016, 0.014], tilt: 0.20 },
  under: { W: [0.046, -0.036, 0.062], f: [-0.10, 0.36, -0.93], n: [-1, 0, -0.10], F: [0, 0.55, 0.85, 0.5], T: [[0.80, 0.30, 0.50], 0.35, 0.25], move: [0.016, 0.006, 0.016], tilt: 0.22 },
  bolt: { W: [0.044, -0.034, 0.066], f: [-0.03, 0.31, -0.95], n: [-1, 0, 0.06], F: [0, 1.0, 1.15, 0.65], T: [[0.70, 0.52, 0.45], 0.55, 0.35], move: [0.014, 0.014, 0.014], tilt: 0.25 },
  cup: { W: [0.060, -0.050, 0.046], f: [-0.30, 0.42, -0.86], n: [-0.94, -0.30, 0], F: [0, 0.65, 0.85, 0.5], T: [[0.74, 0.55, 0.38], 0.35, 0.20], move: [0.016, 0.014, 0.016], tilt: 0.25 },
};
const NORMAL_T = vUnit([0.62, 0.62, 0.48]);
function holdOf(kind, x) {
  // x: move 3, turn 3, then per finger spread + 3 curls, then the thumb: 2 for its first direction, the way it bends, 2 bends
  const H = HOLDS[kind], rot = v => turn(turn(turn(v, [1, 0, 0], x[3]), [0, 1, 0], x[4]), [0, 0, 1], x[5]);
  const f = vUnit(rot(H.f)), n0 = rot(H.n), n = vUnit(vAdd(n0, f, -vDot(n0, f))), W = vAdd(rot(H.W), x);
  const t0 = vUnit(H.T[0]), e1 = vUnit(vCross(t0, [0, 0, 1])), e2 = vCross(t0, e1), d0 = vUnit(vAdd(vAdd(t0, e1, x[22]), e2, x[23]));
  // the thumb bends towards the fingers and the palm's side
  const to = [-0.35, 0.45, 0.82], hin = turn(vUnit(vCross(d0, to)), d0, x[24]), d1 = turn(d0, hin, x[25]), d2 = turn(d1, hin, x[26]);
  return [...W, ...f, ...n, ...x.slice(6, 22), ...d0, ...d1, ...d2];
}
function fitHand(kind, solid, trig, seed, knob = null) {
  const H = HOLDS[kind], M1 = 1000, F0 = i => (i === 0 && trig ? [0.05, 0.35, 0.75, 0.45] : H.F);
  const x0 = [0, 0, 0, 0, 0, 0, ...[0, 1, 2, 3].flatMap(F0), 0, 0, 0, H.T[1], H.T[2]], step = [0.006, 0.010, 0.008, 0.10, 0.10, 0.10, ...Array(4).fill([0.05, 0.25, 0.25, 0.15]).flat(), 0.2, 0.2, 0.25, 0.2, 0.2];
  const PRESSED = 0.0007;
  let hard = 1;       // (the search starts with a gun that is soft to push through, so a finger can find its way round a guard)
  const cost = (x, log) => {
    let c0 = 0; const mark = log ? n => { log.push(`${n} ${(c - c0).toFixed(1)}`); c0 = c; } : null;
    const P = T3.buildPose(T3.POSES.fit(holdOf(kind, x))), S = T3.makeSkin(P);
    let c = 0;
    const along = (b, t) => [b.a[0] + b.d[0] * t, b.a[1] + b.d[1] * t, b.a[2] + b.d[2] * t], gap = (b, t) => { const p = along(b, t); return (solid.at(...p) - b.ra - b.dr * t) * M1; };
    // the palm: never in the gun, but close against it
    S.palm.forEach((b, i) => { let near = 9; for (const t of [0, 0.25, 0.5, 0.75, 1]) { const g = gap(b, t); c += R2(-g + 1.0, 6 * hard); if (t > 0.3) near = Math.min(near, g); } if (!knob && (i < 3 || i === 6)) c += R2(near - 0.5, 0.10); });
    if (log) mark('palm');
    S.fingers.forEach((F, i) => {
      const on = i === 0 && trig;
      F.forEach((b, j) => {
        let near = 30;
        for (const t of [0.1, 0.35, 0.6, 0.8, 1]) { const g = gap(b, t); c += R2(-g - PRESSED * M1 + (j ? 0 : 0.6), (j ? 7 : 5) * hard); near = Math.min(near, g); }
        if (j && !on && !knob) c += Math.min(R2(near, 0.9), 12 + near);        // closed on the gun
      });
      const [sp, a, m, d] = x.slice(6 + i * 4, 10 + i * 4), y = F0(i);
      // the way fingers bend
      c += R2(-a + 0.02, 400) + R2(a - 1.55, 400) + R2(-m + 0.05, 400) + R2(m - 1.75, 400) + R2(-d + 0.02, 400) + R2(d - 1.05, 400) + R2(Math.abs(sp) - (on ? 0.22 : 0.10), 500);
      c += (d - 0.55 * m) ** 2 * (on ? 3 : 6) + ((a - y[1]) ** 2 + (m - y[2]) ** 2) * 0.5 + sp * sp * 20;
      if (log) mark('finger' + i);
      if (i > (trig ? 1 : 0)) for (let k = 1; k < 4; k++) c += (x[6 + i * 4 + k] - x[2 + i * 4 + k]) ** 2 * 8;      // like its neighbour
    });
    if (trig) {
      // the pad of the last joint across the front of the trigger
      const b = S.fingers[0][2], t = Math.max(0.2, Math.min(1, -b.a[0] / (b.d[0] || -1e-9))), p = along(b, t), r = b.ra + b.dr * t;
      c += R2(Math.abs(p[1] - trig[1]) * M1 - 1.0, 5) + ((p[2] + r - trig[2]) * M1 + 0.2) ** 2 * 14 + R2(Math.abs(p[0]) * M1, 6) + R2(0.42 - t, 900) + R2(t - 0.72, 900);
      const d = vUnit(b.d); c += R2(d[0] + 0.86, 60) + d[1] ** 2 * 25;
    }
    if (log) mark('trigger');
    // side by side, not through each other: fingers, then the thumb
    const two = (p, q, slack, k) => { for (const s of [0.15, 0.5, 0.95]) for (const t of [0.15, 0.5, 0.95]) { const u = along(p, s), v = along(q, t); c += R2((p.ra + p.dr * s + q.ra + q.dr * t - Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2])) * M1 - slack, k); } };
    for (let i = 0; i < 3; i++) for (let j = 1; j < 3; j++) { two(S.fingers[i][j], S.fingers[i + 1][j], 1.2, 3); two(S.fingers[i][j], S.fingers[i + 1][3 - j], 1.2, 3); }
    for (let i = trig ? 1 : 0; i < 3; i++) for (const j of [1, 2]) {      // (no gaps)
      const p = S.fingers[i][j], q = S.fingers[i + 1][j], u = along(p, 0.6), v = along(q, 0.6);
      c += Math.min(R2((Math.hypot(u[0] - v[0], u[1] - v[1], u[2] - v[2]) - p.ra - q.ra) * M1, 0.5), 20);
    }
    for (const F of S.fingers) for (const b of F) { two(S.thumb[1], b, 1, 3); two(S.thumb[2], b, 1, 3); }
    if (log) mark('apart');
    S.thumb.forEach((b, j) => {
      if (!j) return;
      let near = 30; for (const t of [0, 0.25, 0.5, 0.75, 1]) { const g = gap(b, t); c += R2(-g - PRESSED * M1, 7 * hard); near = Math.min(near, g); }
      if (!knob) c += Math.min(R2(near, 0.5), 8 + near) * (kind === 'cup' ? 0.6 : 1);
    });
    // round the back of a grip and forwards along its far side
    if (kind !== 'under' && !knob) c += R2(P.thumb.dirs[2][2] + 0.75, 60) + R2(P.thumb.dirs[1][2] + 0.35, 25) + R2(P.thumb.dirs[2][1] - 0.35, 30);
    if (kind === 'grip') c += Math.max(0, P.thumb.pts[3][0] * M1 + 12) * 0.9;
    // (the support thumb on a pistol lies straight along the gun)
    if (knob) {
      // the knob between the ends of the first finger and the thumb
      const off = (b, t) => { const p = along(b, t); return (Math.hypot(p[0] - knob[0], p[1] - knob[1], p[2] - knob[2]) - b.ra - b.dr * t) * M1 - 9; };
      c += H2(Math.abs(off(S.fingers[0][2], 0.5)), 0.6, 12) + H2(Math.abs(off(S.thumb[2], 0.55)), 0.6, 12);
    } else c += kind === 'cup' ? (x[25] ** 2 + x[26] ** 2) * 25 + R2(P.thumb.dirs[1][2] + 0.80, 60) + R2((P.thumb.pts[3][2] + 0.030) * M1, 0.08) : H2(gap(S.thumb[2], 0.9), 0.25, 6) + H2(gap(S.thumb[2], 0.3) - 1, 0.12, 6) + H2(gap(S.thumb[1], 0.5) - 3, 0.06, 6);
    const d0 = P.thumb.dirs[0], base = vDot(vUnit([vDot(d0, P.s), vDot(d0, P.f), vDot(d0, P.n)]), NORMAL_T);
    c += R2(0.80 - base, 900) + (x[24] ** 2) * 2 + R2(Math.abs(x[24]) - 0.7, 300) + R2(-x[25], 300) + R2(x[25] - 1.0, 300) + R2(-x[26] - 0.05, 300) + R2(x[26] - 1.1, 300) + (x[25] ** 2 + x[26] ** 2) * 0.6;
    if (log) mark('thumb');
    // near the ordinary hold
    for (let i = 0; i < 3; i++) c += (x[i] / H.move[i]) ** 2 * 0.8 + (x[3 + i] / H.tilt) ** 2 * 1.6;
    if (log) mark('hold');
    return c;
  };
  let best = null;
  for (let r = 0; r < 6; r++) {
    let z = seed * 7919 + r * 104729 + 1; const rnd = () => (z = (z * 48271) % 2147483647) / 2147483647;
    const s = x0.map((v, i) => v + (r ? step[i] * (rnd() - 0.5) * 2 : 0)), soft = r % 3;
    let at = s; for (const [k, g] of [[], [[0.01, 250], [0.15, 250]], [[0.002, 300], [0.05, 250]]][soft]) { hard = k; at = cma(cost, at, step.map(v => v * (hard < 0.02 ? 1 : 0.5)), g, rnd)[1]; }
    hard = 1; const got = cma(cost, at, step.map(v => v * (soft ? 0.4 : 1)), soft ? 600 : 800, rnd);
    if (!best || got[0] < best[0]) best = got;
  }
  // the thumb once more on its own, from all sorts of starts (it has to find its way round the back of the grip), then everything together
  for (let round = 0; round < 2; round++) {
    const base = best[1], tries = [];
    for (let r = 0; r < 14; r++) {
      let z = seed * 6007 + round * 977 + r * 50021 + 3; const rnd = () => (z = (z * 48271) % 2147483647) / 2147483647, full = v => [...base.slice(0, 22), ...v];
      let v = [(rnd() - 0.5) * 1.2, (rnd() - 0.5) * 1.2, (rnd() - 0.5) * 1.0, rnd() * 0.9, rnd() * 0.9];
      for (const [k, g] of [[0.01, 40], [0.1, 40], [1, 90]]) { hard = k; v = cma(w => cost(full(w)), v, [0.25, 0.25, 0.25, 0.25, 0.25].map(s => s * (k < 1 ? 1 : 0.4)), g, rnd)[1]; }
      hard = 1; tries.push([cost(full(v)), full(v)]);
    }
    tries.sort((a, b) => a[0] - b[0]);
    for (const t of tries.slice(0, 2)) { let z = 99 + round; const got = cma(cost, t[1], step.map(v => v * 0.3), 350, () => (z = (z * 48271) % 2147483647) / 2147483647); if (got[0] < best[0]) best = got; }
  }
  best = cma(cost, best[1], step.map(v => v * 0.08), 500, (() => { let z = 4242; return () => (z = (z * 48271) % 2147483647) / 2147483647; })());
  const parts = []; cost(best[1], parts);
  return { cost: best[0], parts: parts.join(', '), m: holdOf(kind, best[1]).map((v, i) => +v.toFixed(i < 3 ? 5 : 4)), x: best[1] };
}
function fitGun(id) {
  // (the plainer gun of Low detail counts as well: the hands have to clear both)
  M.setModelDetail('low'); const low = posed(id);
  M.setModelDetail('high');
  const vm = posed(id), u = vm.userData.parts, out = {}, both = (...t) => new Solid(joined(...t));
  const R = handSpace(vm, 'R'), a = fitHand('grip', both(R.T, handSpace(low, 'R').T), R.trig, 1);
  out[id + 'R'] = a.m;
  let say = `${id}: right ${a.cost.toFixed(1)}${only ? ` (${a.parts})` : ''}`;
  if (vm.userData.handL.visible) {
    // the left hand meets the right one too: its glove counts as part of the gun
    const L = handSpace(vm, 'L'), g = G.makeGlove({ pose: 'fit', m: a.m, side: 1, colors: {}, hi: true }).children[0].geometry, p = g.attributes.position, I = g.index, inv = new THREE.Matrix4().compose(L.at, L.q, new THREE.Vector3(1, 1, 1)).invert(), v = new THREE.Vector3(), T = [];
    for (let i = 0; i < I.count; i += 3) for (const k of [0, 2, 1]) { v.fromBufferAttribute(p, I.getX(i + k)).applyQuaternion(R.q).add(R.at).applyMatrix4(inv); T.push(-v.x, v.y, v.z); }
    const kind = u.foreKind === 'cup' ? 'cup' : u.foreKind === 'vgrip' ? 'grip' : 'under', b = fitHand(kind, both(L.T, handSpace(low, 'L').T, T), null, 2);
    out[id + 'L'] = b.m; say += `, left (${kind}) ${b.cost.toFixed(1)}${only ? ` (${b.parts})` : ''}`;
  }
  if (u.bolt) {
    const hi = boltSpace(id); M.setModelDetail('low'); const lo = boltSpace(id); M.setModelDetail('high');
    const b = fitHand('bolt', both(hi.T, lo.T), null, 3, hi.knob);
    out[id + 'B'] = b.m; say += `, bolt ${b.cost.toFixed(1)}${only ? ` (${b.parts})` : ''}`;
  }
  return { out, say };
}

const NAMES = ['first finger', 'middle finger', 'ring finger', 'little finger', 'thumb', 'palm'];
let slowest = 0, most = 0;
function hand(id, vm, side, detail, view) {
  const { T, sd, h, trig: t } = side === 'B' ? { ...boltSpace(id), sd: 1, h: vm.userData.handB, trig: null } : handSpace(vm, side);
  const m = GLOVE_FITS[id + side], pose = m ? 'fit' : 'tray', S = T3.makeSkin(T3.buildPose(T3.POSES[pose](m)));
  const skin = h.children[0].geometry, p = skin.attributes.position, n = p.count, solid = new Solid(T);
  const deep = [0, 0, 0, 0, 0, 0], at = [];
  const chains = [...S.fingers, S.thumb];
  for (let i = 0; i < n; i++) {
    const v = [p.getX(i) * sd, p.getY(i), p.getZ(i)], q = -solid.at(...v);
    if (q <= 0) continue;
    let part = 5, m = Infinity;
    const dist = b => { const x = v[0] - b.a[0], y = v[1] - b.a[1], z = v[2] - b.a[2], t = Math.max(0, Math.min(1, (x * b.d[0] + y * b.d[1] + z * b.d[2]) * b.i)); return Math.hypot(x - b.d[0] * t, y - b.d[1] * t, z - b.d[2] * t) - b.ra - b.dr * t; };
    chains.forEach((c, k) => c.forEach((b, j) => { const e = dist(b); if (e < m) { m = e; part = k === 4 && !j ? 5 : k; } }));
    S.palm.forEach(b => { const e = dist(b); if (e < m - 0.001) { m = e; part = 5; } });
    if (q > deep[part]) { deep[part] = q; at[part] = v; }
  }
  const say = deep.map((v, k) => (v > 0.0005 ? `${NAMES[k]} ${mm(v)}${!PART ? ` at ${at[k].map(mm)}` : ''}` : null)).filter(Boolean).join(', ') || 'clear';
  deep.forEach((v, k) => ok(v * 1000 <= PRESS, `${id} ${detail} ${side}: ${NAMES[k]} is ${mm(v)} mm into the gun at ${at[k] && at[k].map(mm)}`));
  let trig = '';
  if (t) {
    // the trigger's front face: how far the finger's skin is from it, straight across the blade
    const tip = S.fingers[0][2];
    const gap = Math.min(...[-0.002, 0, 0.002].map(x => Math.abs(T3.skinDist({ palm: [], near: [], ends: [[tip]] }, x, t[1], t[2]))));
    const ends = [tip.a[0], tip.a[0] + tip.d[0]], z = tip.a[2] + tip.d[2] * ((0 - tip.a[0]) / tip.d[0]);
    ok(gap * 1000 <= TOUCH, `${id} ${detail}: the finger is ${mm(gap)} mm from the trigger`);
    ok(ends[0] > 0.004 && ends[1] < -0.003, `${id} ${detail}: the finger doesn't reach across the trigger (${ends.map(mm)})`);
    ok(z < t[2], `${id} ${detail}: the finger is behind the trigger`);
    trig = ` | trigger: ${mm(gap)} mm`;
  }
  // fingers against each other (their middles must be a glove's thickness apart, less a squash)
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) for (const x of chains[a].slice(1)) for (const y of chains[b].slice(1)) for (const s of [0.3, 0.6, 1]) for (const r of [0.3, 0.6, 1]) {
    const e = Math.hypot(...[0, 1, 2].map(k => x.a[k] + x.d[k] * s - y.a[k] - y.d[k] * r)), need = x.ra + x.dr * s + y.ra + y.dr * r;
    ok(need - e < 0.0045, `${id} ${detail} ${side}: ${NAMES[a]} and ${NAMES[b]} are ${mm(need - e)} mm into each other`);
  }
  if (view && (detail === 'high' || !PART)) console.log(`${id.padEnd(7)} ${detail.padEnd(4)} ${side} into the gun: ${say}${trig}`);
}
function closed(id, h) {
  for (const o of h.children) {
    const g = o.geometry, I = g.index, p = g.attributes.position, nn = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), q = new THREE.Vector3();
    let wrong = 0;
    for (let i = 0; i < I.count; i += 3) {
      a.fromBufferAttribute(p, I.getX(i)); b.fromBufferAttribute(p, I.getX(i + 1)).sub(a); c.fromBufferAttribute(p, I.getX(i + 2)).sub(a); b.cross(c);
      q.fromBufferAttribute(nn, I.getX(i)); if (b.dot(q) < 0 && b.length() > 1e-7) wrong++;
    }
    ok(wrong < I.count / 3 * 0.02, `${id}: ${wrong} of ${I.count / 3} triangles face the wrong way`);
    for (const k of ['position', 'normal', 'uv', 'color']) ok(!g.attributes[k].array.some(v => !Number.isFinite(v)), `${id}: bad numbers in ${k}`);
  }
}
const size = h => h.children.reduce((t, o) => t + o.geometry.index.count / 3, 0);

const ALL = [...Object.keys(WEAPONS), 'c4', 'spoon'];
if (!only) {
  // every gun in a process of its own, a few at a time
  const { spawn } = await import('node:child_process'), { cpus } = await import('node:os'), fs = await import('node:fs');
  const todo = ALL.filter(id => !FIT || (id !== 'c4' && (!names.length || names.includes(id)))), res = {}, me = new URL(import.meta.url).pathname;
  let slow = 0, tris = 0;
  const work = async () => {
    for (let id; (id = todo.shift());) await new Promise(done => {
      let out = ''; const p = spawn(process.execPath, [me, id, ...(FIT ? ['--fit'] : []), '--part'], { stdio: ['ignore', 'pipe', 'inherit'] });
      p.stdout.on('data', d => { out += d; });
      p.on('close', code => {
        res[id] = out; if (code) bad++;
        for (const l of out.split('\n')) { const r = /^#(\d+) (\d+)/.exec(l); if (r) { slow = Math.max(slow, +r[1]); tris = Math.max(tris, +r[2]); } }
        done();
      });
    });
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, cpus().length)) }, work));
  if (FIT) {
    const fits = Object.assign({}, GLOVE_FITS, ...ALL.filter(id => res[id]).map(id => JSON.parse(res[id].split('\n').find(l => l[0] === '{'))));
    console.log(ALL.map(id => (res[id] || '').split('\n')[0]).filter(Boolean).join('\n'));
    if (bad) process.exit(1);
    fs.writeFileSync(new URL('./glovefits.js', import.meta.url), `// How each hand holds each gun (see fitPose in gloves.js). Made by \`node check_gloves.mjs --fit\`: don't change it by hand,\n// run that again when a gun's grip, trigger or handguard changes (or for a new gun)\nexport const GLOVE_FITS = {\n${Object.entries(fits).map(([k, v]) => `  ${k}: [${v.join(', ')}],`).join('\n')}\n};\n`);
    process.exit(0);
  }
  for (const id of ALL) process.stdout.write(res[id].split('\n').filter(l => l && l[0] !== '#' && !/^THREE/.test(l)).map(l => l + '\n').join(''));
  console.log(`slowest first draw of a gun ${slow} ms (gun and both gloves, on this computer); most triangles in two gloves ${tris}`);
  console.log(bad ? `${bad} guns with problems` : 'all good');
  process.exit(bad ? 1 : 0);
}
if (FIT) {
  const { out, say } = fitGun(only); console.log(say); console.log(JSON.stringify(out));
  process.exit(0);
}
for (const id of [only]) {
  for (const detail of ['high', 'low']) {
    M.setModelDetail(detail);
    const t0 = performance.now(), vm = posed(id), ms = performance.now() - t0, d = vm.userData;
    hand(id, vm, 'R', detail, true);
    if (d.handL.visible) hand(id, vm, 'L', detail, true);
    if (d.handB) { hand(id, vm, 'B', detail, true); closed(id, d.handB); }
    closed(id, d.handR); closed(id, d.handL);
    const tris = size(d.handR) + size(d.handL);
    slowest = Math.max(slowest, ms); if (detail === 'high') most = Math.max(most, tris);
    ok(tris < (detail === 'high' ? 30000 : 12000), `${id} ${detail}: the hands have ${tris} triangles`);
    // the same on another player: every pose and gun, no errors
    const pm = M.makePlayerModel('def', 'Check', false);
    M.setModelWeapon(pm, id);
    for (const st of [{}, { use: true }, { swim: true, speed: 2 }, { climb: true, speed: 1 }]) for (let i = 0; i < 20; i++) M.animateModel(pm, 0.03, { speed: 0, pitch: 0, onGround: true, alive: true, ...st });
    for (const arm of [pm.armR, pm.armL]) ok(Number.isFinite(arm.hand.position.x + arm.hand.quaternion.w), `${id}: a player's hand is nowhere`);
  }
}
if (PART) console.log(`#${slowest.toFixed(0)} ${most}`);
else console.log(`first draw ${slowest.toFixed(0)} ms, ${most} triangles`, bad ? `\n${bad} problems` : '\nall good');
process.exit(bad ? 1 : 0);
