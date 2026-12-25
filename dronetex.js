// The drone maps' textures, all worked out in code (v15.8, owner's list: "procedural textures, displacement, alpha cut foliage").
// Most are PACKED: one picture holds everything a surface needs, so a phone looks it up once per pixel:
//   r = how light or dark (0.5 = the material's own colour), g = how much of its second colour (mortar, rust, moss, stains),
//   b, a = which way the surface leans there (the relief: light catches bricks, cracks and ripples).
// dronelook.js reads them (DM_DET, DM_TRI, the ground). They are kept for the whole visit; nothing here needs the graphics chip.
import * as THREE from 'three';

// ---------- numbers ----------
function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// adds smooth noise with px × py cells across a tile that repeats without a seam
function octave(out, S, px, py, amp, seed) {
  const R = rng(seed), L = new Float32Array(px * py);
  for (let i = 0; i < L.length; i++) L[i] = R();
  const xi = new Int32Array(S), xb = new Int32Array(S), xf = new Float32Array(S);
  for (let i = 0; i < S; i++) { const f = i / S * px, k = Math.floor(f), t = f - k; xi[i] = k; xb[i] = (k + 1) % px; xf[i] = t * t * (3 - 2 * t); }
  // (each row of cells is spread over the width once, then the picture's rows are blended between two of them)
  let A = new Float32Array(S), B = new Float32Array(S), at = -1;
  const row = (o, k) => { const r = k % py * px; for (let i = 0; i < S; i++) { const a = L[r + xi[i]]; o[i] = a + (L[r + xb[i]] - a) * xf[i]; } };
  for (let j = 0, o = 0; j < S; j++) {
    const f = j / S * py, k = Math.floor(f), t = f - k, v = t * t * (3 - 2 * t);
    if (k !== at) { if (at === k - 1 && at >= 0) { const c = A; A = B; B = c; } else row(A, k); row(B, k + 1); at = k; }
    for (let i = 0; i < S; i++, o++) out[o] += (A[i] + (B[i] - A[i]) * v) * amp;
  }
}
// layered noise 0…1: px × py cells for the coarsest layer, each next one twice as fine
export function clouds(S, px, oct, seed, py = px, gain = 0.5) {
  const out = new Float32Array(S * S);
  let a = 1, sum = 0;
  for (let o = 0; o < oct; o++) { const x = px << o, y = py << o; if (x > S / 2 || y > S / 2) break; octave(out, S, x, y, a, seed + o * 17); sum += a; a *= gain; }
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}
// scattered points: how far each pixel is from the nearest (near) and from the border between two (edge), and whose it is (id)
// (wander: how far their borders stray from straight lines, in cells: cracks, not honeycomb)
function cells(S, n, seed, ny = n, wander = 0) {
  const R = rng(seed), X = new Float32Array(n * ny), Y = new Float32Array(n * ny), I = new Float32Array(n * ny);
  for (let k = 0; k < X.length; k++) { X[k] = R(); Y[k] = R(); I[k] = R(); }
  const wa = wander ? clouds(S, n * 2, 4, seed + 7, ny * 2) : null, wb = wander ? clouds(S, n * 2, 4, seed + 8, ny * 2) : null;
  const near = new Float32Array(S * S), edge = new Float32Array(S * S), id = new Float32Array(S * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const fx = i / S * n + (wa ? (wa[j * S + i] - 0.5) * wander + n : 0), fy = j / S * ny + (wb ? (wb[j * S + i] - 0.5) * wander + ny : 0), cx = Math.floor(fx), cy = Math.floor(fy);
    let d1 = 9, d2 = 9, w = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const k = ((cy + b + ny) % ny) * n + (cx + a + n) % n, dx = cx + a + X[k] - fx, dy = cy + b + Y[k] - fy, d = dx * dx + dy * dy;
      if (d < d1) { d2 = d1; d1 = d; w = I[k]; } else if (d < d2) d2 = d;
    }
    const o = j * S + i;
    near[o] = Math.sqrt(d1); edge[o] = Math.sqrt(d2) - near[o]; id[o] = w;
  }
  return { near, edge, id };
}
const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
const step = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// ---------- packing ----------
// (how sharp a picture stays when seen from the side: the dearest thing about these maps on a phone, so Medium gets less)
const aniso = (r, most) => r ? Math.min(most, r.capabilities.getMaxAnisotropy()) : 1;
// light(o), second(o) 0…1 and the relief h (a field; bump = how strong) → one picture
function pack(S, light, second, h, bump, renderer) {
  const d = new Uint8Array(S * S * 4), k = bump * S / 256;
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const o = j * S + i, l = j * S + (i + S - 1) % S, r = j * S + (i + 1) % S, u = ((j + S - 1) % S) * S + i, v = ((j + 1) % S) * S + i;
    let nx = (h[l] - h[r]) * k, ny = (h[u] - h[v]) * k;
    const n = Math.sqrt(nx * nx + ny * ny + 1); nx /= n; ny /= n;
    d[o * 4] = clamp(light[o]) * 255; d[o * 4 + 1] = clamp(second[o]) * 255;
    d[o * 4 + 2] = (nx * 0.5 + 0.5) * 255; d[o * 4 + 3] = (ny * 0.5 + 0.5) * 255;
  }
  return finish(d, S, S, renderer);
}
function finish(d, w, h, renderer) {
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.anisotropy = aniso(renderer, w >= 512 ? 4 : 2);
  t.needsUpdate = true;
  return t;
}
const F = (S) => new Float32Array(S * S);
const each = (S, fn) => { for (let j = 0, o = 0; j < S; j++) for (let i = 0; i < S; i++, o++) fn(o, i / S, j / S); };

// ---------- what each surface is like ----------
// every maker fills light (L), second colour (G) and relief (H); the last number is the relief's strength
const MAKE = {
  // cast concrete: broad stains, pores, faint shutter-board lines, a few hairline cracks
  concrete(S, L, G, H) {
    const a = clouds(S, 3, 6, 11), b = clouds(S, 2, 3, 23), f = clouds(S, 64, 2, 31), c = cells(S, 3, 5, 3, 1.6), run = clouds(S, 24, 3, 41, 2);
    each(S, (o, u, v) => {
      const pore = f[o] > 0.8 ? (f[o] - 0.8) * 4 : 0, crack = c.edge[o] < 0.011 && b[o] > 0.58 ? 1 : 0, seam = Math.min(Math.abs((v * 4) % 1 - 0.5), 1) > 0.488 ? 1 : 0;
      L[o] = 0.5 + (a[o] - 0.5) * 0.34 - pore * 0.12 - crack * 0.2 - seam * 0.07 + (f[o] - 0.5) * 0.05;
      G[o] = step(0.52, 0.8, b[o] * 0.6 + run[o] * 0.45) * 0.7;
      H[o] = a[o] * 1.1 - pore * 1.2 - crack * 1.6 - seam * 0.8 + f[o] * 0.25;
    });
    return 2.2;
  },
  // bricks: 4 wide, 13 courses to a tile of 1 m (laid out for a 3 m tile: 12 × 39); each its own shade, mortar set back
  brick(S, L, G, H) {
    const rows = 40, cols = 12, a = clouds(S, 8, 5, 3), b = clouds(S, 3, 3, 9), f = clouds(S, 60, 2, 13), R = rng(77);
    const shade = Array.from({ length: rows * cols }, () => R()), dent = Array.from({ length: rows * cols }, () => R());
    each(S, (o, u, v) => {
      const y = v * rows + (a[o] - 0.5) * 0.12, r = Math.floor(y) % rows, x = u * cols + (r % 2 ? 0.5 : 0) + (a[o] - 0.5) * 0.06, c = Math.floor(x) % cols, k = ((r + rows) % rows) * cols + (c + cols) % cols;
      const fx = x - Math.floor(x), fy = y - Math.floor(y), e = Math.min(Math.min(fx, 1 - fx) * 3.2, Math.min(fy, 1 - fy));
      const m = 1 - step(0.06, 0.15, e + (f[o] - 0.5) * 0.06), old = shade[k] > 0.93 ? 0.6 : 0;
      G[o] = Math.max(m * 0.9, old * (1 - m) * 0.4);
      L[o] = 0.5 + (shade[k] - 0.5) * 0.34 * (1 - m) + (a[o] - 0.5) * 0.24 + (b[o] - 0.5) * 0.22 - (f[o] > 0.75 ? 0.06 : 0);
      H[o] = step(0.04, 0.24, e) * (1.4 + dent[k] * 0.5) + f[o] * 0.35 + a[o] * 0.4;
    });
    return 2.6;
  },
  // painted steel: brush marks, scratches, rust coming through in patches (second colour)
  metal(S, L, G, H) {
    const a = clouds(S, 4, 5, 7), b = clouds(S, 3, 6, 19), f = clouds(S, 90, 1, 29, 6), g = clouds(S, 40, 2, 37);
    each(S, (o) => {
      const rust = step(0.61, 0.7, b[o] + (g[o] - 0.5) * 0.2);
      G[o] = rust; L[o] = 0.5 + (a[o] - 0.5) * 0.14 + (f[o] - 0.5) * 0.08 + rust * (g[o] - 0.5) * 0.3;
      H[o] = f[o] * 0.12 + a[o] * 0.25 - rust * 0.35 + rust * g[o] * 0.9;
    });
    return 1.8;
  },
  // corrugated sheet: eight waves, streaks of rust running down
  corr(S, L, G, H) {
    const b = clouds(S, 5, 5, 43), run = clouds(S, 32, 3, 47, 2), g = clouds(S, 40, 2, 53);
    each(S, (o, u, v) => {
      const w = 0.5 + 0.5 * Math.cos(u * Math.PI * 2 * 10), seam = Math.abs(v - 0.5) < 0.006 ? 1 : 0;
      const rust = step(0.55, 0.75, b[o] * 0.55 + run[o] * 0.5 + (seam ? 0.1 : 0));
      G[o] = rust * 0.85; L[o] = 0.44 + w * 0.1 + (b[o] - 0.5) * 0.12 + rust * (g[o] - 0.5) * 0.25 - seam * 0.14;
      H[o] = w * 2.6 + rust * g[o] * 0.4 - seam * 0.6;
    });
    return 1.7;
  },
  // squared stone in courses, each stone its own width and face
  blocks(S, L, G, H) {
    const rows = 7, a = clouds(S, 6, 6, 61), f = clouds(S, 48, 2, 67), b = clouds(S, 3, 4, 71), R = rng(5), C = [];
    for (let r = 0; r < rows; r++) { const cut = []; let x = R() * 0.2; const x0 = x; while (x < 1 + x0 - 0.1) { cut.push(x % 1); x += 0.16 + R() * 0.16; } cut.sort((p, q) => p - q); C.push(cut.map(c => [c, R()])); }
    each(S, (o, u, v) => {
      const y = v * rows + (a[o] - 0.5) * 0.1, r = ((Math.floor(y) % rows) + rows) % rows, fy = y - Math.floor(y), cut = C[r], x = u + (a[o] - 0.5) * 0.012;
      let k = cut.length - 1; for (let i = 0; i < cut.length; i++) if (cut[i][0] <= x) k = i;
      if (x < cut[0][0]) k = cut.length - 1;
      const c0 = cut[k][0], c1 = cut[(k + 1) % cut.length][0], dx = Math.min(((x - c0) % 1 + 1) % 1, ((c1 - x) % 1 + 1) % 1) * rows;
      const e = Math.min(dx, fy, 1 - fy), m = 1 - step(0.02, 0.09, e);
      G[o] = Math.max(m * 0.75, step(0.6, 0.8, b[o]) * 0.5);
      L[o] = 0.5 + (cut[k][1] - 0.5) * 0.24 * (1 - m) + (a[o] - 0.5) * 0.3 - m * 0.12;
      H[o] = step(0.0, 0.2, e) * 1.7 + a[o] * 1.2 + f[o] * 0.3;
    });
    return 2.4;
  },
  // boards standing side by side, with grain and gaps
  planks(S, L, G, H) {
    const n = 8, g = clouds(S, 64, 3, 81, 4), a = clouds(S, 6, 4, 83), R = rng(9), sh = Array.from({ length: n }, () => R());
    each(S, (o, u) => {
      const x = u * n, k = Math.floor(x) % n, f = x - Math.floor(x), e = Math.min(f, 1 - f), gap = 1 - step(0.015, 0.05, e);
      L[o] = 0.5 + (sh[k] - 0.5) * 0.26 + (g[o] - 0.5) * 0.34 - gap * 0.35; G[o] = step(0.55, 0.8, a[o]) * 0.7;
      H[o] = g[o] * 0.8 - gap * 2 + sh[k] * 0.5;
    });
    return 1.8;
  },
  // plaster: almost smooth, trowel marks, old patches where it has come away
  plaster(S, L, G, H) {
    const a = clouds(S, 5, 5, 91), b = clouds(S, 3, 6, 97), f = clouds(S, 60, 2, 101), run = clouds(S, 20, 3, 103, 2);
    each(S, (o) => {
      const off = step(0.68, 0.7, b[o]);
      G[o] = Math.max(off * 0.8, step(0.6, 0.85, run[o]) * 0.35);
      L[o] = 0.5 + (a[o] - 0.5) * 0.16 + (f[o] - 0.5) * 0.05 - off * 0.05; H[o] = a[o] * 0.8 + f[o] * 0.2 - off * 0.9;
    });
    return 1.6;
  },
  // round clay tiles in overlapping rows
  tiles(S, L, G, H) {
    const cols = 8, rows = 6, a = clouds(S, 6, 5, 111), b = clouds(S, 3, 4, 113), R = rng(15), sh = Array.from({ length: cols * rows }, () => R());
    each(S, (o, u, v) => {
      const y = v * rows, r = Math.floor(y) % rows, fy = y - Math.floor(y), x = u * cols, c = Math.floor(x) % cols, fx = x - Math.floor(x);
      const w = Math.sqrt(Math.max(0, 1 - Math.pow(fx * 2 - 1, 2))), lip = step(0, 0.14, fy);
      L[o] = 0.36 + w * 0.16 + (sh[r * cols + c] - 0.5) * 0.28 + (a[o] - 0.5) * 0.2 - (1 - lip) * 0.2; G[o] = step(0.55, 0.8, b[o]) * 0.6;
      H[o] = w * 2.4 + (1 - fy) * 1.2 * lip + a[o] * 0.3;
    });
    return 1.6;
  },
  // rock for every way round (dronelook.js lays it on from three sides): beds lying on each other, joints, chips
  rock(S, L, G, H) {
    const a = clouds(S, 3, 7, 121), bed = clouds(S, 2, 7, 127, 7, 0.62), f = clouds(S, 40, 3, 131), c = cells(S, 3, 133, 7, 2.2), c2 = cells(S, 9, 139, 16, 2), w = clouds(S, 4, 4, 141);
    each(S, (o) => {
      // (joints open only here and there; the beds stand out as little ledges)
      const cr = (1 - step(0.0, 0.05, c.edge[o])) * step(0.42, 0.6, w[o]), ch = (1 - step(0.0, 0.07, c2.edge[o])) * step(0.5, 0.7, a[o]), rid = 1 - Math.abs(a[o] * 2 - 1), y = bed[o] * 7, ledge = step(0.1, 0.45, y - Math.floor(y));
      L[o] = 0.5 + (bed[o] - 0.5) * 0.5 + (c.id[o] - 0.5) * 0.1 + (rid - 0.72) * 0.26 - cr * 0.16 - ch * 0.05 + (f[o] - 0.5) * 0.14 + (ledge - 0.5) * 0.05;
      G[o] = step(0.48, 0.75, a[o] * 0.6 + bed[o] * 0.4);
      H[o] = bed[o] * 3 + ledge * 0.5 + rid * 1.9 + c.id[o] * 0.8 - cr * 1.1 - ch * 0.35 + f[o] * 0.6;
    });
    return 2.1;
  },
  // asphalt: chippings in tar, worn lanes, cracks filled in again (second colour = dark tar)
  asphalt(S, L, G, H) {
    const f = clouds(S, 170, 1, 151), g = clouds(S, 90, 2, 157), a = clouds(S, 3, 4, 163), c = cells(S, 2, 167, 2, 2.4), w = clouds(S, 3, 5, 171);
    each(S, (o) => {
      const crack = (1 - step(0.004, 0.012, c.edge[o])) * step(0.6, 0.64, w[o]), chip = f[o] > 0.74 ? 1 : 0;
      L[o] = 0.47 + (a[o] - 0.5) * 0.2 + chip * 0.1 + (g[o] - 0.5) * 0.12; G[o] = Math.max(crack * 0.8, step(0.66, 0.68, w[o]) * 0.16);
      H[o] = f[o] * 0.5 + g[o] * 0.3 - crack * 0.7;
    });
    return 1.3;
  },
  // paving: slabs three by three, some a little sunk
  slabs(S, L, G, H) {
    const n = 4, a = clouds(S, 5, 5, 181), f = clouds(S, 64, 2, 187), b = clouds(S, 3, 4, 191), R = rng(21), sh = Array.from({ length: n * n }, () => R());
    each(S, (o, u, v) => {
      const x = u * n, y = v * n, k = (Math.floor(y) % n) * n + Math.floor(x) % n, fx = x % 1, fy = y % 1, e = Math.min(fx, 1 - fx, fy, 1 - fy), m = 1 - step(0.01, 0.03, e);
      L[o] = 0.5 + (sh[k] - 0.5) * 0.12 + (a[o] - 0.5) * 0.2 + (f[o] - 0.5) * 0.08 - m * 0.22; G[o] = Math.max(m * 0.5, step(0.62, 0.8, b[o]) * 0.5);
      H[o] = step(0, 0.05, e) * 0.9 + sh[k] * 0.4 + f[o] * 0.3;
    });
    return 1.8;
  },
  // turf seen from above: tufts lying this way and that, a few dry stalks (second colour)
  turf(S, L, G, H) {
    // (drawn stalk by stalk, the taller over the shorter: thousands of short strokes lying this way and that)
    const e = clouds(S, 5, 4, 219), a = clouds(S, 4, 4, 201), R = rng(211), k = S / 512, n = 30000;
    L.fill(0.2); H.fill(0);
    for (let i = 0; i < n; i++) {
      const x0 = R() * S, y0 = R() * S, q = (Math.floor(y0) * S + Math.floor(x0)), an = a[q] * 9 + (R() - 0.5) * 2.4, len = (9 + R() * 17) * k, top = i / n * 0.6 + R() * 0.4, dry = R() < 0.1 + step(0.45, 0.7, e[q]) * 0.35 ? 1 : 0, tone = 0.3 + top * 0.36 + (R() - 0.5) * 0.12, cx = Math.cos(an), cy = Math.sin(an), cv = (R() - 0.5) * 0.8;
      for (let t = 0; t <= len; t++) {
        const f = t / len, bend = cv * f * f * len * 0.5, x = ((Math.floor(x0 + cx * t - cy * bend) % S) + S) % S, y = ((Math.floor(y0 + cy * t + cx * bend) % S) + S) % S, o = y * S + x, h = top * (0.35 + 0.65 * Math.sin(Math.min(1, f + 0.25) * Math.PI));
        if (h < H[o]) continue;
        H[o] = h; L[o] = tone * (0.62 + 0.5 * f); G[o] = dry * 0.9;
        if (f < 0.75) { const o2 = y * S + (x + 1) % S; if (h > H[o2]) { H[o2] = h * 0.96; L[o2] = tone * (0.55 + 0.45 * f); G[o2] = dry * 0.9; } }
      }
    }
    return 2.6;
  },
  // earth with stones in it
  dirt(S, L, G, H) {
    const a = clouds(S, 5, 7, 221), c = cells(S, 11, 223, 11, 1.1), c2 = cells(S, 30, 227, 30, 1), f = clouds(S, 64, 3, 229), cl = clouds(S, 14, 4, 233), w = clouds(S, 3, 4, 237);
    each(S, (o) => {
      // (a few stones pressed into it, more in some places than others; clods between)
      const many = step(0.42, 0.66, w[o]), s1 = c.id[o] > 0.9 - many * 0.12 ? 1 - step(0.14, 0.3, c.near[o]) : 0, s2 = c2.id[o] > 0.86 - many * 0.3 ? 1 - step(0.14, 0.34, c2.near[o]) : 0, st = Math.max(s1, s2 * 0.7);
      L[o] = 0.5 + (a[o] - 0.5) * 0.4 + (cl[o] - 0.5) * 0.3 + st * (0.04 + c2.id[o] * 0.12) + (f[o] - 0.5) * 0.14; G[o] = st * 0.7;
      H[o] = a[o] * 1.4 + cl[o] * 1.6 + s1 * 1.1 + s2 * 0.6 + f[o] * 0.5;
    });
    return 1.7;
  },
  // sand blown into ripples
  sand(S, L, G, H) {
    const a = clouds(S, 4, 4, 231), f = clouds(S, 100, 1, 233), b = clouds(S, 3, 4, 239), c = cells(S, 26, 241);
    each(S, (o, u, v) => {
      const ph = (v * 15 + (a[o] - 0.5) * 3.2) * Math.PI * 2, w = Math.pow(0.5 + 0.5 * Math.sin(ph + Math.sin(ph) * 0.35), 1.3), k = step(0.35, 0.65, b[o]);
      const peb = c.id[o] > 0.86 ? 1 - step(0.1, 0.24, c.near[o]) : 0;
      L[o] = 0.47 + (w - 0.5) * 0.1 * k + (f[o] - 0.5) * 0.09 + (a[o] - 0.5) * 0.14 + peb * 0.06; G[o] = peb * 0.7;
      H[o] = w * 1.7 * k + f[o] * 0.25 + peb * 1.6;
    });
    return 1.6;
  },
  // an old yard: cast slabs, broken, with moss and weeds in the joints (second colour)
  yard(S, L, G, H) {
    const n = 2, a = clouds(S, 4, 6, 251), f = clouds(S, 80, 2, 257), c = cells(S, 4, 263, 4, 1.9), w = clouds(S, 9, 5, 269), b = clouds(S, 3, 4, 271);
    each(S, (o, u, v) => {
      const fx = (u * n) % 1, fy = (v * n) % 1, e = Math.min(fx, 1 - fx, fy, 1 - fy) + (w[o] - 0.5) * 0.02, joint = 1 - step(0.006, 0.02, e), cr = 1 - step(0.008, 0.035, c.edge[o] + (w[o] - 0.5) * 0.03), k = Math.max(joint, cr * step(0.4, 0.55, b[o]));
      L[o] = 0.5 + (a[o] - 0.5) * 0.36 + (f[o] - 0.5) * 0.12 - k * 0.24 + (c.id[o] - 0.5) * 0.08; G[o] = clamp(k * 0.8 + step(0.56, 0.75, w[o] * 0.5 + b[o] * 0.5) * 0.7);
      H[o] = a[o] * 1.2 + c.id[o] * 0.7 - k * 1.9 + f[o] * 0.35;
    });
    return 2;
  },
  // ground-down concrete (the hangar): cast in bays, tyre marks, drips of oil
  screed(S, L, G, H) {
    const a = clouds(S, 3, 6, 281), f = clouds(S, 90, 1, 283), b = clouds(S, 4, 5, 287), t = clouds(S, 3, 5, 293, 22);
    each(S, (o, u, v) => {
      const e = Math.min(u, 1 - u, v, 1 - v), j = 1 - step(0.002, 0.008, e);
      L[o] = 0.5 + (a[o] - 0.5) * 0.26 + (f[o] - 0.5) * 0.05 - j * 0.3 - step(0.6, 0.75, t[o]) * 0.09; G[o] = step(0.64, 0.8, b[o]) * 0.5 + j * 0.4;
      H[o] = a[o] * 0.35 + f[o] * 0.06 - j * 0.8;
    });
    return 1.2;
  },
  bark(S, L, G, H) {
    const a = clouds(S, 12, 5, 301, 3), c = cells(S, 9, 307, 3, 0.9), f = clouds(S, 60, 2, 311, 20);
    each(S, (o) => { const g = 1 - step(0, 0.2, c.edge[o]); L[o] = 0.5 + (a[o] - 0.5) * 0.5 - g * 0.25 + (f[o] - 0.5) * 0.16; G[o] = step(0.6, 0.85, a[o]); H[o] = a[o] * 2 - g * 2.2 + f[o] * 0.5; });
    return 2.2;
  },
  // the skin of water: only the relief is used
  waves(S, L, G, H) {
    const a = clouds(S, 5, 5, 321, 7), b = clouds(S, 9, 4, 331, 6);
    each(S, (o) => { H[o] = (1 - Math.abs(a[o] * 2 - 1)) * 2.2 + b[o] * 1.6; L[o] = a[o]; G[o] = b[o]; });
    return 1.5;
  },
};
const kept = new Map();
// kind = a key of MAKE; hi = 512 pixels a tile, else 256
export function surface(kind, renderer, hi) {
  const S = hi ? 512 : 256, key = kind + S;
  if (!kept.has(key)) { const L = F(S), G = F(S), H = F(S), bump = MAKE[kind](S, L, G, H); kept.set(key, pack(S, L, G, H, bump, renderer)); }
  return kept.get(key);
}
// four plain noises in one picture (clouds, mist, the big light and dark patches): r broad, g another, b lumpy, a fine
export function noiseTex(renderer) {
  if (kept.has('noise')) return kept.get('noise');
  const S = 256, a = clouds(S, 4, 6, 401), b = clouds(S, 4, 6, 409), c = clouds(S, 6, 5, 419), e = clouds(S, 32, 3, 421), d = new Uint8Array(S * S * 4);
  for (let o = 0; o < S * S; o++) { d[o * 4] = a[o] * 255; d[o * 4 + 1] = b[o] * 255; d[o * 4 + 2] = (1 - Math.abs(c[o] * 2 - 1)) * 255; d[o * 4 + 3] = e[o] * 255; }
  const t = finish(d, S, S, null); kept.set('noise', t); return t;
}

// ---------- leaves ----------
// one picture with four cut-outs (2 × 2): two clumps of leaves, a fir branch, a dry bush. r = light / dark, g = young or
// dry (second colour), a = the cut. Smaller copies for far away are made here too, each cut again so that as much of it
// stays as in the big one: left to the graphics chip, far trees would lose their leaves and go bald.
export const CELL = { leafA: [0, 0], leafB: [1, 0], fir: [0, 1], dry: [1, 1] };
export function leafTex(renderer, hi) {
  const key = 'leaf' + (hi ? 1 : 0);
  if (kept.has(key)) return kept.get(key);
  const S = hi ? 512 : 256, c = document.createElement('canvas'); c.width = c.height = S * 2;
  const g = c.getContext('2d', { willReadFrequently: true }), R = rng(33), T = S;      // (drawn twice as big, then halved: soft edges)
  const cell = (cx, cy, fn) => { g.save(); g.beginPath(); g.rect(cx * T, cy * T, T, T); g.clip(); g.translate(cx * T, cy * T); g.scale(T, T); fn(); g.restore(); };
  const tone = (v, y) => `rgb(${Math.round(clamp(v) * 255)},${Math.round(clamp(y) * 255)},0)`;
  const leaf = (x, y, a, len, wid, v, y2) => {
    g.save(); g.translate(x, y); g.rotate(a);
    g.fillStyle = tone(v, y2); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.45, -wid, len, 0); g.quadraticCurveTo(len * 0.45, wid, 0, 0); g.fill();
    g.fillStyle = tone(v * 0.8, y2); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(len * 0.45, wid, len, 0); g.quadraticCurveTo(len * 0.5, wid * 0.1, 0, 0); g.fill();
    g.restore();
  };
  for (const [cx, seed] of [[0, 1], [1, 2]]) cell(cx, 0, () => {
    // twigs from the middle outwards, leaves along them: dark ones at the back first
    const twigs = [];
    for (let k = 0; k < 19; k++) { const a = k / 19 * Math.PI * 2 + R() * 0.5 + seed, l = 0.2 + R() * 0.25; twigs.push([a, l]); }
    for (let lay = 0; lay < 3; lay++) for (const [a0, l] of twigs) {
      const n = 8;
      for (let i = 0; i < n; i++) {
        const t = (i + R()) / n, a = a0 + (R() - 0.5) * 0.3, x = 0.5 + Math.cos(a) * l * t, y = 0.5 + Math.sin(a) * l * t;
        const len = 0.055 + R() * 0.035;
        leaf(x, y, a + (R() - 0.5) * 2.2, len, len * 0.42, 0.27 + lay * 0.1 + R() * 0.16, R() * R());
      }
    }
  });
  cell(0, 1, () => {
    // a fir branch: the stem from the trunk side (left) to the tip (right), side twigs, needles
    g.lineCap = 'round';
    const needles = (x0, y0, x1, y1, len, v) => {
      const L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / 0.0085), a = Math.atan2(y1 - y0, x1 - x0);
      g.strokeStyle = tone(0.17, 0.6); g.lineWidth = 0.007; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
        const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, b = a + s * (0.6 + R() * 0.4), l = len * (0.7 + R() * 0.5) * (1 - t * 0.4);
        g.strokeStyle = tone(v + t * 0.1 + R() * 0.16, R() * 0.5 + t * 0.4); g.lineWidth = 0.0065; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(b) * l, y + Math.sin(b) * l); g.stroke();
      }
    };
    // (side twigs well apart, long near the trunk and short at the tip, so light gets through between them)
    for (let k = 0; k < 9; k++) for (const s of [-1, 1]) {
      const t = 0.05 + (k + (s > 0 ? 0.5 : 0)) / 9.5 * 0.84, L = (0.47 - Math.max(0, t - 0.12) * 0.42) * (0.82 + R() * 0.3), a = s * (0.98 - t * 0.3 + (R() - 0.5) * 0.18), x1 = Math.min(0.985, t + Math.cos(a) * L), y1 = clamp(0.5 + Math.sin(a) * L, 0.03, 0.97);
      needles(t, 0.5, x1, y1, 0.036, 0.26 + R() * 0.06);
      for (const f of [0.45, 0.72]) { const x = t + (x1 - t) * f, y = 0.5 + (y1 - 0.5) * f, b = a - s * 0.75; needles(x, y, Math.min(0.985, x + Math.cos(b) * L * 0.26), clamp(y + Math.sin(b) * L * 0.26, 0.03, 0.97), 0.03, 0.32); }
    }
    needles(0, 0.5, 0.97, 0.5, 0.045, 0.36);
  });
  cell(1, 1, () => {
    // a dry bush: many thin stems fanning up from the bottom middle, small leaves near the ends
    g.lineCap = 'round';
    for (let k = 0; k < 46; k++) {
      const a = -Math.PI / 2 + (R() - 0.5) * 2.3, l = 0.5 + R() * 0.4, x0 = 0.5 + (R() - 0.5) * 0.14, x1 = clamp(x0 + Math.cos(a) * l * 0.75, 0.04, 0.96), y1 = clamp(0.98 + Math.sin(a) * l, 0.05, 0.96), v = 0.28 + R() * 0.25;
      g.strokeStyle = tone(v, 0.7 + R() * 0.3); g.lineWidth = 0.011; g.beginPath(); g.moveTo(x0, 1); g.quadraticCurveTo(x0 + (x1 - x0) * 0.3, y1 * 0.4 + 0.6, x1, y1); g.stroke();
      for (let i = 0; i < 9; i++) { const t = 0.45 + R() * 0.55; leaf(x0 + (x1 - x0) * t + (R() - 0.5) * 0.05, 1 + (y1 - 1) * t + (R() - 0.5) * 0.05, R() * 6.3, 0.04 + R() * 0.03, 0.012, v + 0.1 + R() * 0.15, R()); }
    }
  });
  // down to S pixels, colour spread out under the cut (so no dark rims), then the smaller copies
  const h = document.createElement('canvas'); h.width = h.height = S;
  const hg = h.getContext('2d', { willReadFrequently: true }); hg.imageSmoothingQuality = 'high'; hg.drawImage(c, 0, 0, S, S);
  const src = hg.getImageData(0, 0, S, S).data, top = new Uint8Array(src.length);
  // (canvas rows run down, a texture's up: turned over here, so cell [x, 0] is the picture's upper half and "up" in it is up)
  for (let j = 0; j < S; j++) top.set(src.subarray((S - 1 - j) * S * 4, (S - j) * S * 4), j * S * 4);
  const spread = (d, w) => {
    for (let pass = 0; pass < 6; pass++) {
      const from = d.slice();
      for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 4; if (from[o + 3] > 8 || from[o] + from[o + 1] > 0) continue;
        let r = 0, y = 0, n = 0;
        for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= w || z >= w) continue; const q = (z * w + x) * 4; if (from[q] + from[q + 1] > 0) { r += from[q]; y += from[q + 1]; n++; } }
        if (n) { d[o] = r / n; d[o + 1] = y / n; }
      }
    }
    for (let o = 0; o < d.length; o += 4) if (d[o] + d[o + 1] === 0) { d[o] = 92; d[o + 1] = 70; }
  };
  spread(top, S);
  const share = (d, k, cut) => { let n = 0; for (let o = 3; o < d.length; o += 4) if (d[o] * k > cut) n++; return n / (d.length / 4); };
  const want = share(top, 1, 127), mips = [{ data: top, width: S, height: S }];
  for (let w = S / 2, prev = top; w >= 1; w /= 2) {
    const d = new Uint8Array(w * w * 4), p = w * 2;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) for (let k = 0; k < 4; k++) {
      const o = (j * 2 * p + i * 2) * 4 + k; d[(j * w + i) * 4 + k] = (prev[o] + prev[o + 4] + prev[o + p * 4] + prev[o + p * 4 + 4] + 2) >> 2;
    }
    prev = d;
    let lo = 0.5, hi2 = 8; for (let k = 0; k < 14; k++) { const m = (lo + hi2) / 2; if (share(d, m, 127) < want) lo = m; else hi2 = m; }
    const out = d.slice(); if (w > 2) for (let o = 3; o < out.length; o += 4) out[o] = Math.min(255, out[o] * lo);
    mips.push({ data: out, width: w, height: w });
  }
  const t = new THREE.DataTexture(top, S, S, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.mipmaps = mips; t.generateMipmaps = false;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = aniso(renderer, 4); t.needsUpdate = true;
  kept.set(key, t);
  return t;
}

// ---------- house fronts ----------
// 4 floors × 4 bays of windows (14 m): r light / dark, g = glass, b, a the relief. The glass itself (its reflection, the rooms
// behind it, blinds, who has the light on) is worked out per window in dronelook.js (DM_FRONT), so no two buildings match.
export function frontTex(style, renderer, hi) {
  const S = 512, key = 'front' + style + (hi ? 1 : 0);
  if (kept.has(key)) return kept.get(key);
  const L = F(S), G = F(S), H = F(S), a = clouds(S, 6, 5, 501 + style), f = clouds(S, 80, 2, 507), run = clouds(S, 32, 3, 509, 3);
  // [window's left, right, bottom, top inside its bay (0…1); mullions; pier relief; bands]
  const W = [[0.16, 0.84, 0.2, 0.8, 1, 0.5], [0.05, 0.95, 0.24, 0.92, 2, 0.2], [0.24, 0.76, 0.16, 0.84, 1, 0.9], [0.03, 0.97, 0.05, 0.97, 1, 0]][style];
  each(S, (o, u, v) => {
    const x = (u * 4) % 1, y = (v * 4) % 1, d = Math.min(x - W[0], W[1] - x, y - W[2], W[3] - y), inside = step(-0.004, 0.004, d);
    let bar = 1 - step(0.018, 0.026, d);                        // the frame
    for (let k = 1; k <= W[4]; k++) bar = Math.max(bar, 1 - step(0.009, 0.015, Math.abs(x - (W[0] + (W[1] - W[0]) * k / (W[4] + 1)))));
    const glass = inside * (1 - bar), sill = Math.abs(y - W[2] + 0.02) < 0.02 && x > W[0] - 0.03 && x < W[1] + 0.03 ? 1 : 0, band = W[5] < 0.3 ? 0 : 1 - step(0.0, 0.02, Math.abs(y - 0.02));
    G[o] = glass;
    L[o] = glass ? 0.5 : inside ? 0.26 : 0.5 + (a[o] - 0.5) * 0.14 + (f[o] - 0.5) * 0.05 - step(0.62, 0.85, run[o]) * 0.1 * (y < W[2] ? 1.4 : 0.6) + sill * 0.12 - band * 0.08;
    H[o] = (inside ? -3 + bar * 1.4 : W[5] * 0.6 + sill * 1.6 + band * 0.8) + (glass ? 0 : f[o] * 0.2);
  });
  const t = pack(S, L, G, H, 1.1, renderer); kept.set(key, t); return t;
}
