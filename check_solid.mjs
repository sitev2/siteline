// Shared by check_gloves.mjs and check_anim.mjs (no browser): stand-ins for the page, so the game's models can be built in Node,
// and guns as solids, so hands can be measured against them. Import it before the game's own files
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

// The gun as a solid: how far a point (in the hand's space, or any other) is outside it (+) or inside it (-), from a 1 mm grid (or the box asked for). The guns are
// many overlapping closed parts, so "inside" is counted along each axis (in and out crossings) and two of the three must agree
export const HAND_BOX = [[-0.075, -0.095, -0.140], [150, 190, 260], 0.001];
export class Solid {
  constructor(T, [LO, DIM, MM] = HAND_BOX) {
    Object.assign(this, { LO, DIM, MM });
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
    const { d, st, LO, DIM, MM } = this;
    const c = (v, k) => { const t = (v - LO[k]) / MM - 0.5; return t < 0 ? 0 : t > DIM[k] - 1.001 ? DIM[k] - 1.001 : t; };
    const X = c(x, 0), Y = c(y, 1), Z = c(z, 2), i = X | 0, j = Y | 0, k = Z | 0, a = X - i, b = Y - j, e = Z - k, o = i + j * st[1] + k * st[2];
    const l = q => (d[q] * (1 - a) + d[q + 1] * a) * (1 - b) + (d[q + st[1]] * (1 - a) + d[q + st[1] + 1] * a) * b;
    return l(o) * (1 - e) + l(o + st[2]) * e;
  }
}
