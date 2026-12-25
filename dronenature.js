// The drone maps' nature (v15.8): the ground, cliffs, trees, grass and water, drawn from Medium effects up (Low keeps the
// plain ones of droneview.js / dronemodels.js). Drawn only: what a drone can hit is unchanged (dronemaps.js).
//   buildGround   grass, earth, sand, rock and snow blended pixel by pixel (by slope, height and patches), and
//                 "displacement": steep ground is cut up finer and pushed INTO the hill by up to ~0.9 m, in ledges and
//                 cracks, so a cliff has a rough edge against the sky. Never outwards: nothing sticks out that a drone
//                 would fly through, and flat ground stays exactly where the drones land.
//   buildTrees    alpha-cut leaves and fir branches on a few hundred thousand cards, all copies of four trees (instancing),
//                 that sway and let the sun shine through them
//   buildBlades   blades of grass and flowers round the camera (High and Medium)
//   buildWater    moving ripples, clear at the edge and dark where it is deep, foam, and a mirror (High) or the sky in it
import * as THREE from 'three';
import { surface, leafTex, noiseTex, CELL } from './dronetex.js';
import { GLSL } from './dronelook.js';
import { roadNear } from './cdphys.js';
import { fbm } from './dronemaps.js';
import { hash2 } from './world.js';

const COL = (h) => new THREE.Color(h);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const sst = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- the ground ----------
// palettes: grass a, grass b, dry grass, earth, rock, rock's other colour · how its parts are shared out (KIND in the shader)
const GROUNDS = {
  grass: { kind: 0, c: ['#55722f', '#7b8c40', '#a59a5a', '#7c6a4c', '#8b867c', '#6a6b52'] },
  cart: { kind: 0, c: ['#4f6d2d', '#768a3e', '#a39857', '#857153', '#8c867a', '#69694f'] },
  desert: { kind: 1, c: ['#dcb583', '#c99b6a', '#e9cb9b', '#a87048', '#bd6f45', '#7f4029'] },
  yard: { kind: 2, c: ['#586a34', '#737c42', '#988f60', '#7b7162', '#a19c90', '#5f5d4d'] },
};
const GROUND_PARS = /* glsl */`
uniform sampler2D uG0, uG1, uG2; uniform vec3 uGc[6]; uniform vec4 uGk;      // snow line, rock's size, blades' reach, -
varying vec4 vMix;      // earth, ploughed field, wet, bare (no grass)
`;
const GROUND_COLOUR = /* glsl */`
{
  vec3 p = vDmW;
  vec4 n1 = texture2D(uNz, p.xz / 173.0), n2 = texture2D(uNz, p.xz / 39.0 + 0.3), n3 = texture2D(uNz, p.xz / 9.0 + 0.6);
  float big = n1.r * 0.55 + n2.g * 0.45, fine = n2.b * 0.5 + n3.r * 0.5, up = dmN.y;
  float dist = distance(p, cameraPosition);
  vec4 T = texture2D(uG0, p.xz / 2.9), T2 = texture2D(uG0, p.zx / 11.3 + 0.4);
  vec3 c; vec2 nn; float ph = T.r;
  #if G_KIND != 1
  // (a slope: turf and noise laid on the way it faces, or they are drawn out into long smears)
  vec4 s1 = n3, s2 = T;
  if (up < 0.88) {
    float side = smoothstep(-0.12, 0.12, abs(dmN.x) - abs(dmN.z));
    s1 = mix(texture2D(uNz, p.xy / 17.0), texture2D(uNz, p.zy / 17.0), side); s2 = mix(texture2D(uG0, p.xy / 3.4), texture2D(uG0, p.zy / 3.4), side);
    T = mix(T, s2, smoothstep(0.88, 0.76, up));
  }
  #endif
  #if G_KIND == 0
    // meadow: two greens in big soft patches, dry stalks, earth where it is worn, ploughed or by the water
    c = mix(uGc[0], uGc[1], smoothstep(0.38, 0.62, big)); c = mix(c, uGc[2], (T.g * 0.35 + 0.65 * smoothstep(0.55, 0.75, n2.r)) * smoothstep(0.4, 0.7, fine) * 0.6);
    c *= 0.42 + 0.72 * T.r + 0.5 * T2.r;
    c *= 1.0 - 0.27 * (1.0 - smoothstep(uGk.z * 0.45, uGk.z, dist)) * (1.0 - vMix.w);      // (the shade between the blades of grass)
    nn = (T.ba * 2.0 - 1.0) * 0.9;
    float e = smoothstep(0.34, 0.62, vMix.x + (fine - 0.5) * 0.5 + (0.5 - T.r) * 0.35);
    vec4 E = texture2D(uG1, p.xz / 3.4);
    vec3 ec = mix(uGc[3], uGc[3] * vec3(1.25, 1.2, 1.12), E.g) * (E.r * 2.0) * (0.82 + 0.36 * n2.r);
    float row = sin((p.z + p.x * 0.05) * 2.2) * 0.5 + 0.5; ec *= mix(1.0, 0.72 + 0.45 * row, vMix.y);
    c = mix(c, ec, e); nn = mix(nn, (E.ba * 2.0 - 1.0) * 1.1 + vec2(0.0, vMix.y * cos((p.z + p.x * 0.05) * 2.2) * 0.8), e);
  #elif G_KIND == 1
    vec4 E = texture2D(uG1, p.xz / 3.8);
    c = mix(uGc[0], uGc[1], smoothstep(0.3, 0.7, big)); c = mix(c, uGc[2], smoothstep(0.5, 0.8, fine) * 0.5) * (T.r * 1.5 + T2.r * 0.55);
    nn = (T.ba * 2.0 - 1.0) * (0.35 + 0.6 * n2.g);
    float e = smoothstep(0.45, 0.75, vMix.x + (n2.b - 0.5) * 0.7 + (E.r - 0.5) * 0.5);
    c = mix(c, mix(uGc[3], uGc[0], 0.35) * E.r * 2.0, e); nn = mix(nn, (E.ba * 2.0 - 1.0) * 1.2, e);
  #else
    // an old yard: broken slabs, weeds and earth taking it back
    vec4 E = texture2D(uG1, p.xz / 4.2);
    float weeds = smoothstep(0.47, 0.6, big * 0.62 + fine * 0.38 + E.g * 0.16 + (T.r - 0.5) * 0.16);
    c = uGc[4] * E.r * 2.0 * (0.72 + 0.5 * n1.g); c = mix(c, uGc[5], E.g * 0.55); c *= 1.0 - 0.32 * smoothstep(0.62, 0.72, n2.g);
    vec3 gc = mix(uGc[0], uGc[1], smoothstep(0.35, 0.65, n2.r)); gc = mix(gc, uGc[2], T.g * 0.6 + 0.3 * n3.g) * (0.45 + 0.75 * T.r + 0.4 * T2.r);
    c = mix(c, gc, weeds); nn = mix((E.ba * 2.0 - 1.0) * 1.1, (T.ba * 2.0 - 1.0) * 0.9, weeds);
    float hills = smoothstep(1.2, 4.0, p.y); c = mix(c, gc, hills * 0.85);
  #endif
  dmNn = normalize(dmN + vec3(nn.x, 0.0, nn.y));
  // rock where it is steep, laid on from three sides
  float w = smoothstep(0.22, 0.4, 1.0 - up + (fine - 0.5) * 0.12 + (0.45 - T.r) * 0.07);
  #if G_KIND == 1
  w = max(w, smoothstep(0.1, 0.24, 1.0 - up + (n2.b - 0.6) * 0.1) * smoothstep(1.0, 4.0, p.y));
  #endif
  if (w > 0.003) {
    vec4 K; vec3 kn; vec3 q = p / uGk.y; dmTri(uG2, q, dmN, 1.25, K, kn);
    #if G_KIND == 1
      // beds of stone, each its own red, wandering a little; dark streaks where water ran down
      float y = p.y + (n2.r - 0.5) * 3.2 + (n1.g - 0.5) * 7.0;
      float b1 = texture2D(uNz, vec2(y * 0.043, 0.37)).r, b2 = texture2D(uNz, vec2(y * 0.17, 0.71)).g;
      vec3 rc = mix(uGc[5], uGc[4], smoothstep(0.3, 0.62, b1)); rc = mix(rc, uGc[0], smoothstep(0.56, 0.74, b1) * 0.75); rc *= 0.72 + 0.56 * b2;
      float run = texture2D(uNz, vec2((p.x + p.z) * 0.045, p.y * 0.006)).b; rc *= 1.0 - 0.34 * smoothstep(0.72, 0.9, run) * (1.0 - up);
    #else
      vec3 rc = mix(uGc[4], uGc[5], K.g * 0.55 + 0.3 * n2.g) * (0.78 + 0.44 * n1.r);
      rc *= 0.26 + 2.9 * K.r * K.r;
      // grass on its ledges and in its hollows, with an edge you can see
      float mt = (up - 0.62) * 1.6 + (s1.r - 0.5) * 1.5 + (s1.b - 0.5) * 0.8 + (n2.g - 0.5) * 1.1 + (0.5 - K.r) * 1.3, ms = smoothstep(-0.04, 0.07, mt);
      rc *= 1.0 - 0.34 * smoothstep(-0.2, -0.02, mt) * (1.0 - ms);      // (the shade where the turf starts)
      vec3 mc = mix(uGc[0], uGc[1], smoothstep(0.35, 0.65, s1.g)) * (0.3 + 1.0 * s2.r); mc = mix(mc, uGc[2] * (0.5 + 0.8 * s2.r), s2.g * 0.45);
      rc = mix(rc, mc / max(K.r * 2.0, 0.3), ms * 0.92);
    #endif
    rc *= K.r * 2.0;
    // the same picture once more: finer right in front of the camera (High), much bigger far off, where it would show its repeats
    // (in between it counts for nothing, so the change of size is never seen)
    { bool off = dist > 70.0; float k = off ? smoothstep(70.0, 150.0, dist) : 1.0 - smoothstep(35.0, 70.0, dist);
      #ifndef DM_HI
      if (!off) k = 0.0;
      #endif
      if (k > 0.004) { vec4 K2; vec3 k2; dmTri(uG2, q * (off ? 0.19 : 4.3) + 0.37, dmN, off ? 1.6 : 1.0, K2, k2); kn = normalize(kn + (k2 - dmN) * k); rc *= mix(1.0, off ? (0.45 + 1.1 * K2.r) / (0.55 + 0.9 * K.r) : 0.55 + 0.9 * K2.r, k); } }
    c = mix(c, rc, w); dmNn = normalize(mix(dmNn, kn, w));
  }
  #if G_KIND == 0
  float sn = smoothstep(uGk.x, uGk.x + 9.0, p.y + (fine - 0.5) * 9.0) * smoothstep(0.42, 0.7, up + (T.r - 0.5) * 0.2);
  c = mix(c, vec3(0.86, 0.89, 0.93) * (0.9 + 0.2 * n3.r), sn);
  #endif
  float wet = vMix.z * smoothstep(0.35, 0.65, vMix.z + (fine - 0.5) * 0.4); c *= 1.0 - 0.45 * wet;
  dmGl = max(dmGl, wet * 0.1);
  diffuseColor.rgb = c;
}
`;
export function buildGround(group, md, look, hi) {
  const m = md.map, gr = m.ground, P = GROUNDS[m.groundMat] || GROUNDS.grass, { nx, nz, res } = gr, H = gr.h, r = look.r;
  const at = (i, k) => H[clamp(k, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
  // what each point is made of
  const mix = new Float32Array(nx * nz * 4), steep = new Float32Array(nx * nz), field = m.deco.filter(d => d.kind === 'field' && d.y1 == null);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const x = i * res, z = k * res, o = k * nx + i, h = H[o], sl = Math.hypot(at(i + 1, k) - at(i - 1, k), at(i, k + 1) - at(i, k - 1)) / (2 * res);
    let earth = 0, plough = 0, wet = 0, bare = 0;
    for (const w of m.waters) if (x > w.x0 - 1 && x < w.x1 + 1 && z >= w.z0 - 1 && z <= w.z1 + 1) { earth = Math.max(earth, 1 - sst(0.3, 2.2, h - w.y)); wet = Math.max(wet, 1 - sst(0.05, 0.9, h - w.y)); }
    if (m.riverX && Math.abs(x - m.riverX(z)) < 15) earth = Math.max(earth, 0.35);
    if (field.some(d => x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1)) { const k = 1 - sst(0.4, 0.7, sl); earth = Math.max(earth, k); plough = k; bare = k; }
    if (m.road) { const n = roadNear(m.road, x, z); if (n) { const e = Math.abs(n.d) - m.road.w / 2; if (e < 3.6) { earth = Math.max(earth, e < 0.6 ? 0.95 : 0.95 * (1 - (e - 0.6) / 3)); bare = Math.max(bare, 1 - sst(0.4, 1.8, e)); } } }
    for (const s of m.spawns) { const d = Math.hypot(s.x - x, s.z - z); if (d < 4) { earth = Math.max(earth, 0.62 * (1 - d / 4)); bare = Math.max(bare, d < 2.4 ? 1 : 0); } }
    if (m.groundMat === 'desert') earth = sst(0.18, 0.5, sl) * 0.6 + 0.25 * fbm(x / 14, z / 14, 2, 31);
    mix[o * 4] = earth; mix[o * 4 + 1] = plough; mix[o * 4 + 2] = wet; mix[o * 4 + 3] = bare;
    steep[o] = sl;
  }
  // steep squares are cut into N × N and pushed in; at every corner they share with a gentle square the push is nothing,
  // so no gap opens
  const N = hi ? 5 : 3, cut = (i, k) => Math.max(steep[k * nx + i], steep[k * nx + i + 1], steep[(k + 1) * nx + i], steep[(k + 1) * nx + i + 1]) > 1.1;
  const isCut = new Uint8Array((nx - 1) * (nz - 1)), CQ = (i, k) => (i < 0 || k < 0 || i >= nx - 1 || k >= nz - 1 ? 0 : isCut[k * (nx - 1) + i]);
  for (let k = 0; k < nz - 1; k++) for (let i = 0; i < nx - 1; i++) isCut[k * (nx - 1) + i] = cut(i, k) ? 1 : 0;
  const push = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) push[k * nx + i] = CQ(i - 1, k - 1) && CQ(i, k - 1) && CQ(i - 1, k) && CQ(i, k) ? sst(1.05, 1.9, steep[k * nx + i]) : 0;
  // (smooth normals of the land itself: which way "into the hill" is, and the light on gentle ground)
  const NX = new Float32Array(nx * nz), NZ = new Float32Array(nx * nz), NY = new Float32Array(nx * nz);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const a = (at(i - 1, k) - at(i + 1, k)) / (2 * res), b = (at(i, k - 1) - at(i, k + 1)) / (2 * res), l = Math.hypot(a, 1, b), o = k * nx + i; NX[o] = a / l; NY[o] = 1 / l; NZ[o] = b / l; }
  const red = m.groundMat === 'desert';
  const depth = (x, y, z) => {
    // ledges (beds of different hardness), then broken-out lumps and cracks: 0 … 1
    const yy = y + (fbm(x / 9, z / 9, 2, 41) - 0.5) * 2.4, b = red ? 1.9 : 3.1, t = yy / b, f = t - Math.floor(t), bed = hash2(Math.floor(t) * 3 + 11, 5);
    const ledge = sst(0, 0.16, f) * (1 - sst(0.72, 1, f)) * (0.35 + 0.65 * bed);
    const lump = fbm(x / 3.1 + y / 5, z / 3.1 - y / 6.5, 3, 47);
    return clamp((1 - ledge) * (red ? 0.62 : 0.4) + (lump - 0.32) * (red ? 0.75 : 1.05), 0, 1);
  };
  // in pieces of 40 × 40 squares, so what is behind you isn't drawn
  const mt = look.dress(new THREE.MeshLambertMaterial(), { code: {
    key: 'ground' + P.kind, defs: [`G_KIND ${P.kind}`], pars: GROUND_PARS, vpars: 'attribute vec4 aMix; varying vec4 vMix;', vmain: 'vMix = aMix;', colour: GROUND_COLOUR,
    uniforms: { uG0: { value: surface(red ? 'sand' : 'turf', r, hi) }, uG1: { value: surface(P.kind === 2 ? 'yard' : 'dirt', r, hi) }, uG2: { value: surface('rock', r, hi) }, uGc: { value: P.c.map(COL) }, uGk: { value: new THREE.Vector4(m.id === 'valley' ? 60 : 999, red ? 8 : 9, P.kind === 0 ? (hi ? 46 : 26) : 1, 0) } } } });
  const PIECE = 40;
  for (let pk = 0; pk < nz - 1; pk += PIECE) for (let pi = 0; pi < nx - 1; pi += PIECE) {
    const pos = [], nor = [], mx = [], idx = [], far = [], seen = new Map(), soft = [];
    const vert = (a, b) => {      // (a, b: in Nths of a square, over the whole land)
      const key = b * (nx * N + 1) + a; let v = seen.get(key);
      if (v != null) return v;
      const i = Math.min(nx - 2, Math.floor(a / N)), k = Math.min(nz - 2, Math.floor(b / N)), u = a / N - i, w = b / N - k, o = k * nx + i, o2 = o + nx;
      // on the same two triangles as the plain square (and as the shape drones hit)
      const f = (A) => u + w <= 1 ? A[o] + (A[o + 1] - A[o]) * u + (A[o2] - A[o]) * w : A[o2 + 1] + (A[o2] - A[o2 + 1]) * (1 - u) + (A[o + 1] - A[o2 + 1]) * (1 - w);
      let x = a / N * res, y = f(H), z = b / N * res; const p = f(push), n = [f(NX), f(NY), f(NZ)], l = Math.hypot(...n);
      if (p > 0) { const d = p * (red ? 0.95 : 0.85) * depth(x, y, z) / l; x -= n[0] * d; y -= n[1] * d * 0.5; z -= n[2] * d; }
      v = pos.length / 3; pos.push(x, y, z); nor.push(n[0] / l, n[1] / l, n[2] / l); soft.push(p > 0 ? 1 : 0);
      for (let j = 0; j < 4; j++) { let s = 0; for (const [oo, ww] of [[o, (1 - u) * (1 - w)], [o + 1, u * (1 - w)], [o2, (1 - u) * w], [o2 + 1, u * w]]) s += mix[oo * 4 + j] * ww; mx.push(s); }
      seen.set(key, v); return v;
    };
    for (let k = pk; k < Math.min(nz - 1, pk + PIECE); k++) for (let i = pi; i < Math.min(nx - 1, pi + PIECE); i++) {
      const st = CQ(i, k) ? 1 : N, rim = i === pi || k === pk || i === pi + PIECE - 1 || k === pk + PIECE - 1;
      for (let b = 0; b < N; b += st) for (let a = 0; a < N; a += st) {
        const A = i * N + a, B = k * N + b, p = vert(A, B), q = vert(A + st, B), s = vert(A, B + st), t = vert(A + st, B + st);
        idx.push(p, s, q, q, s, t); if (rim || st === N) far.push(p, s, q, q, s, t);
      }
      // (from far away the cut squares are drawn whole again, except along the piece's rim, so it still fits its neighbours)
      if (!rim && st === 1) { const A = i * N, B = k * N, p = vert(A, B), q = vert(A + N, B), s = vert(A, B + N), t = vert(A + N, B + N); far.push(p, s, q, q, s, t); }
    }
    // (cut-up rock: its own normals, from its triangles)
    const acc = new Float32Array(pos.length);
    for (let j = 0; j < idx.length; j += 3) {
      const a = idx[j] * 3, b = idx[j + 1] * 3, c = idx[j + 2] * 3; if (!soft[a / 3] && !soft[b / 3] && !soft[c / 3]) continue;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const X = uy * vz - uz * vy, Y = uz * vx - ux * vz, Z = ux * vy - uy * vx;
      for (const o of [a, b, c]) { acc[o] += X; acc[o + 1] += Y; acc[o + 2] += Z; }
    }
    for (let j = 0; j < soft.length; j++) if (soft[j]) { const l = Math.hypot(acc[j * 3], acc[j * 3 + 1], acc[j * 3 + 2]) || 1; for (let c = 0; c < 3; c++) nor[j * 3 + c] = acc[j * 3 + c] / l; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(mx, 4)); g.setIndex(idx);
    const me = new THREE.Mesh(g, mt); me.receiveShadow = true; group.add(me);
    if (far.length < idx.length) {
      const g2 = new THREE.BufferGeometry(); for (const a of ['position', 'normal', 'aMix']) g2.setAttribute(a, g.attributes[a]); g2.setIndex(far);
      const plain = new THREE.Mesh(g2, mt); plain.receiveShadow = true; plain.visible = false; plain.userData.noBake = true; group.add(plain); g.computeBoundingSphere();
      look.lod.push({ fine: me, plain, x: g.boundingSphere.center.x, z: g.boundingSphere.center.z, r: g.boundingSphere.radius * 0.7 });
    }
  }
  land(group, m, mt, at);
  return { mix, steep };
}
// the country goes on past the map's edge (seen only from high up): the edge's own height, rolling down into low hills
function land(group, m, mt, at) {
  const { nx, nz, res } = m.ground, W = (nx - 1) * res, D = (nz - 1) * res, OUT = [0, 6, 16, 34, 62, 105, 170, 270, 420, 640, 1000], ring = [];
  const st = 3;
  for (let i = 0; i < nx - 1; i += st) ring.push([i, 0, 0, -1]); ring.push([nx - 1, 0, 0, -1]);
  for (const a of [0.25, 0.5, 0.75]) ring.push([nx - 1, 0, Math.sin(a * Math.PI / 2), -Math.cos(a * Math.PI / 2)]);
  for (let k = 0; k < nz - 1; k += st) ring.push([nx - 1, k, 1, 0]); ring.push([nx - 1, nz - 1, 1, 0]);
  for (const a of [0.25, 0.5, 0.75]) ring.push([nx - 1, nz - 1, Math.cos(a * Math.PI / 2), Math.sin(a * Math.PI / 2)]);
  for (let i = nx - 1; i > 0; i -= st) ring.push([i, nz - 1, 0, 1]); ring.push([0, nz - 1, 0, 1]);
  for (const a of [0.25, 0.5, 0.75]) ring.push([0, nz - 1, -Math.sin(a * Math.PI / 2), Math.cos(a * Math.PI / 2)]);
  for (let k = nz - 1; k > 0; k -= st) ring.push([0, k, -1, 0]); ring.push([0, 0, -1, 0]);
  for (const a of [0.25, 0.5, 0.75]) ring.push([0, 0, -Math.cos(a * Math.PI / 2), -Math.sin(a * Math.PI / 2)]);
  const n = ring.length, pos = [], mx = [], idx = [], red = m.groundMat === 'desert', flat = m.groundMat === 'yard' ? 4 : red ? 34 : 24;
  for (let q = 0; q < OUT.length; q++) for (let j = 0; j < n; j++) {
    const [i, k, dx, dz] = ring[j], d = OUT[q], x = i * res + dx * d, z = k * res + dz * d, h0 = at(i, k), t = sst(0, 260, d);
    const roll = (fbm(x / 210 + 40, z / 210 + 40, 4, 61) - 0.4) * (red ? 90 : m.groundMat === 'yard' ? 22 : 110) + flat;
    pos.push(x, h0 * (1 - t) + roll * t + (q ? (fbm(x / 34 + 9, z / 34 + 9, 3, 67) - 0.5) * Math.min(1, d / 30) * (red ? 9 : 6) : 0), z); mx.push(red ? 0.2 : 0, 0, 0, 0);
    if (q) { const a = (q - 1) * n + j, b = (q - 1) * n + (j + 1) % n, c = q * n + j, e = q * n + (j + 1) % n; idx.push(a, b, c, b, e, c); }
  }
  void W; void D;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aMix', new THREE.Float32BufferAttribute(mx, 4)); g.setIndex(idx); g.computeVertexNormals();
  const me = new THREE.Mesh(g, mt); me.userData.noBake = true; group.add(me);
}

// ---------- trees ----------
// the shapes are built once: cards of leaves (their light worked out as if the crown were one soft ball), a dark heart so
// you don't see straight through, and a trunk. A tree keeps the size of the shape a drone hits.
class Cards {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  // a card with its corner at a, along u and v; nf(x, y, z) gives the normal; shade 0…1 darkens
  quad(a, u, v, cell, nf, shade, bend = null) {
    const o = this.p.length / 3, S = bend ? 2 : 1, [cx, cy] = CELL[cell];
    for (let s = 0; s <= S; s++) for (let t = 0; t <= 1; t++) {
      const f = s / S, q = [0, 1, 2].map(j => a[j] + u[j] * f + v[j] * t); if (bend) q[1] -= bend * f * f;
      const n = nf(...q), l = Math.hypot(...n) || 1, k = typeof shade === 'function' ? shade(...q) : shade;
      this.p.push(...q); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.uv.push((cx + 0.01 + f * 0.98) / 2, (1 - cy + 0.01 + t * 0.98) / 2); this.c.push(k, k, k);
      if (s && t) this.i.push(o + s * 2 - 2, o + s * 2, o + s * 2 - 1, o + s * 2 - 1, o + s * 2, o + s * 2 + 1);
    }
  }
  // a plain solid piece in the leaves' own mesh (its picture: a spot in the middle of a leaf cluster)
  solid(g, shade) {
    g = g.index ? g.toNonIndexed() : g; const o = this.p.length / 3, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) { this.p.push(p.getX(i), p.getY(i), p.getZ(i)); this.n.push(n.getX(i), n.getY(i), n.getZ(i)); this.uv.push(0.25, 0.75); this.c.push(shade, shade, shade); this.i.push(o + i); }
  }
  geo() {
    const g = new THREE.BufferGeometry(), f = (a, n) => new THREE.Float32BufferAttribute(a, n);
    g.setAttribute('position', f(this.p, 3)); g.setAttribute('normal', f(this.n, 3)); g.setAttribute('uv', f(this.uv, 2)); g.setAttribute('color', f(this.c, 3)); g.setIndex(this.i); g.computeBoundingSphere();
    return g;
  }
}
// fir: whorls of drooping branches, wide at the bottom, each a bent card; radius 1 at y ≈ 0.14, top at y 1
function firGeo(tiers, per, seed) {
  const C = new Cards(), R = rng(seed);
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1), y = 0.13 + f * 0.8, r = (1 - f) ** 0.86 * 0.97 + 0.07, n = Math.max(3, Math.round(per * (0.55 + 0.45 * (1 - f))));
    for (let j = 0; j < n; j++) {
      const a = (j + R() * 0.55) / n * Math.PI * 2 + k * 1.3, L = r * (0.86 + R() * 0.28), w = L * 0.78 * (1 + R() * 0.2) * (per < 7 ? 1.2 : 1), ca = Math.cos(a), sa = Math.sin(a), rise = 0.012 + f * 0.05;
      // (leaning a little about its own length, so a tree seen from the side is not all edges)
      const tw = ((j + k) % 2 ? 1 : -1) * (0.35 + R() * 0.55), vx = -sa * w * Math.cos(tw), vz = ca * w * Math.cos(tw), vy = w * Math.sin(tw) * 0.22;
      C.quad([ca * 0.02 - vx / 2, y - vy / 2, sa * 0.02 - vz / 2], [ca * L, rise, sa * L], [vx, vy, vz], 'fir', (x, yy, z) => [x * 0.9, 0.55 + f * 0.25, z * 0.9], (x, yy, z) => 0.5 + 0.62 * Math.min(1, Math.hypot(x, z) / Math.max(0.12, r)), 0.055 + 0.075 * (1 - f));
    }
  }
  // the tip: two crossed cards standing up
  for (const a of [0.4, 1.97]) C.quad([-Math.cos(a) * 0.1, 0.84, -Math.sin(a) * 0.1], [0, 0.19, 0], [Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2], 'fir', (x, y, z) => [x * 3, 0.6, z * 3], 1);
  C.solid(new THREE.ConeGeometry(tiers > 12 ? 0.36 : 0.27, 0.8, 7, 1, true).translate(0, 0.52, 0), 0.5);
  return C.geo();
}
// a broad crown: clusters of leaves over a few overlapping balls; radius 1 about y 0
function crownGeo(n, size, seed) {
  const C = new Cards(), R = rng(seed), balls = [[0, 0.16, 0, 0.7], [0.4, -0.16, 0.18, 0.54], [-0.4, -0.1, 0.2, 0.54], [0.04, -0.18, -0.44, 0.54], [0.12, 0.46, 0.06, 0.44], [-0.2, 0.28, -0.25, 0.46]];
  for (const [i, b] of balls.entries()) {
    const m = Math.round(n * b[3] * b[3] / 1.76);
    for (let j = 0; j < m; j++) {
      const y = 1 - (j + 0.5) / m * 2 * 0.93, r = Math.sqrt(1 - y * y), a = j * 2.39996 + i, d = [Math.cos(a) * r, y, Math.sin(a) * r], k = b[3] * (0.8 + R() * 0.2);
      const c = [b[0] + d[0] * k, b[1] + d[1] * k, b[2] + d[2] * k];
      if (balls.some((q, h) => h !== i && Math.hypot(c[0] - q[0], c[1] - q[1], c[2] - q[2]) < q[3] * 0.72)) continue;
      // a card lying roughly on the ball, tipped and spun at random
      const nrm = new THREE.Vector3(d[0] + (R() - 0.5) * 1.1, d[1] + (R() - 0.5) * 1.1, d[2] + (R() - 0.5) * 1.1).normalize(), t = new THREE.Vector3(R() - 0.5, R() - 0.5, R() - 0.5).cross(nrm).normalize(), u = new THREE.Vector3().crossVectors(nrm, t), s = size * (0.8 + R() * 0.45);
      C.quad([0, 1, 2].map(q => c[q] - (t.getComponent(q) + u.getComponent(q)) * s / 2), t.toArray().map(v => v * s), u.toArray().map(v => v * s), R() < 0.5 ? 'leafA' : 'leafB', (x, yy, z) => [x + d[0] * 0.5, yy + 0.25 + d[1] * 0.4, z + d[2] * 0.5], (x, yy, z) => 0.5 + 0.5 * clamp(Math.hypot(x, yy, z) * 0.75 + yy * 0.32, 0, 1.1));
    }
  }
  C.solid(new THREE.IcosahedronGeometry(n > 150 ? 0.56 : 0.46, 1).scale(1.05, 0.95, 1.05), n > 150 ? 0.42 : 0.56);
  return C.geo();
}
// a low bush: crossed cards standing in the ground
function bushGeo(cell, n, seed) {
  const C = new Cards(), R = rng(seed);
  for (let k = 0; k < n; k++) { const a = k / n * Math.PI + R() * 0.3, w = 1.9, ca = Math.cos(a), sa = Math.sin(a), ox = (R() - 0.5) * 0.4, oz = (R() - 0.5) * 0.4; C.quad([ox - ca * w / 2, cell === 'dry' ? -0.1 : -0.35, oz - sa * w / 2], [ca * w, 0, sa * w], [(R() - 0.5) * 0.3, cell === 'dry' ? 1.35 : 1.7, (R() - 0.5) * 0.3], cell, (x, y, z) => [x * 0.6, 0.9, z * 0.6], (x, y) => 0.55 + 0.5 * clamp(y, 0, 1)); }
  return C.geo();
}
function trunkGeo() {
  const g = new THREE.CylinderGeometry(0.3, 1, 1, 8, 3), p = g.attributes.position, uv = g.attributes.uv; g.translate(0, 0.5, 0);
  for (let i = 0; i < p.count; i++) { const y = p.getY(i), k = 1 + 0.55 * (1 - sst(0, 0.12, y)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); uv.setXY(i, uv.getX(i) * 1.4, uv.getY(i) * 7); }
  return g;
}
const UP = new THREE.Vector3(0, 1, 0);
// how much deeper a trunk goes on a slope, so its downhill side doesn't hang in the air (steep ground is pushed in as well)
export function sunk(m, t, r) {
  if (!m.ground) return 0;
  const { nx, nz, res, h } = m.ground, i = clamp(Math.floor(t.x / res), 0, nx - 2), k = clamp(Math.floor(t.z / res), 0, nz - 2), o = k * nx + i;
  const sl = Math.hypot(h[o + 1] - h[o], h[o + nx] - h[o]) / res;
  return Math.min(2.5, sl * r * 1.7 + (sl > 0.95 ? 1 : 0));
}
export function buildTrees(group, m, look, hi, cells = 90) {
  const map = leafTex(look.r, hi), a2c = look.G.aa === 'msaa';
  const leafM = (c2, tr) => { const mt = new THREE.MeshLambertMaterial({ map, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5 }); mt.alphaToCoverage = a2c; return look.dress(mt, { leaf: tr, c2 }); };
  const firM = leafM('#d8d890', 0.35), crownM = leafM('#e2d878', 0.5), barkM = look.mat('bark');
  const fir = firGeo(hi ? 17 : 12, hi ? 9 : 6, 7), crown = crownGeo(hi ? 240 : 96, hi ? 0.45 : 0.66, 3), trunk = trunkGeo();
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color(), v = new THREE.Vector3(), s = new THREE.Vector3();
  // by squares of the map: only those in sight are drawn
  const boxes = new Map();
  for (const t of m.trees) { if (t.kind === 'dead') continue; const k = `${Math.floor(t.x / cells)},${Math.floor(t.z / cells)}`; if (!boxes.has(k)) boxes.set(k, []); boxes.get(k).push(t); }
  const put = (geo, mt, list, fn) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mt, list.length); list.forEach((t, i) => { fn(t, i); im.setMatrixAt(i, m4); im.setColorAt(i, c); });
    im.computeBoundingSphere(); im.receiveShadow = true; group.add(im);
  };
  for (const list of boxes.values()) {
    put(trunk, barkM, list, (t) => { const th = t.h * (t.kind === 'pine' ? 0.8 : 0.62), tr = Math.max(0.13, t.h * (t.kind === 'pine' ? 0.02 : 0.026)), sink = 0.3 + sunk(m, t, tr); m4.compose(v.set(t.x, t.y - sink, t.z), q.setFromAxisAngle(UP, t.tint * 6), s.set(tr, th + sink, tr)); c.setScalar(0.8 + t.tint * 0.35); });
    put(fir, firM, list.filter(t => t.kind === 'pine'), (t) => { const h = hash2(Math.round(t.x * 7), Math.round(t.z * 7)); m4.compose(v.set(t.x, t.y, t.z), q.setFromEuler(e.set((h - 0.5) * 0.06, t.tint * 19, (t.tint - 0.5) * 0.06)), s.set(t.r * 1.02, t.h * 1.02, t.r * 1.02)); c.setHSL(0.265 + t.tint * 0.05, 0.3 + h * 0.12, 0.2 + t.tint * 0.07); });
    put(crown, crownM, list.filter(t => t.kind !== 'pine'), (t) => { const h = hash2(Math.round(t.x * 7), Math.round(t.z * 7)); m4.compose(v.set(t.x, t.y + t.h * 0.62, t.z), q.setFromEuler(e.set((h - 0.5) * 0.25, t.tint * 13, (t.tint - 0.5) * 0.25)), s.set(t.r * 1.04, t.r * (0.9 + h * 0.12), t.r * 1.04)); c.setHSL(0.21 + t.tint * 0.075, 0.36 + h * 0.14, 0.24 + t.tint * 0.08); });
  }
  return { leafM };
}
// bushes on open ground, away from pads, gates, water and roads (and dry ones in the canyon and the old yard)
export function buildBushes(group, m, look, hi, info, leafM) {
  if (!m.ground) return;
  const { nx, nz, res, h } = m.ground, [W, D] = m.size, dry = m.groundMat === 'desert', yard = m.groundMat === 'yard', n = Math.round((hi ? 900 : 420) * Math.min(2, W * D / 90000) * (dry ? 0.5 : yard ? 0.6 : 1)), pts = [[], []];
  const gates = m.gates.map(g => g.c), box = m.solids.filter(s => s.t === 'box' && !s.novis && s.y - s.sy / 2 < 40);
  for (let i = 0, got = 0; i < n * 5 && got < n; i++) {
    const x = 3 + hash2(i, 71) * (W - 6), z = 3 + hash2(i, 113) * (D - 6), a = Math.round(x / res), b = Math.round(z / res), o = b * nx + a; if (a >= nx || b >= nz) continue;
    if (info.steep[o] > 0.75 || info.mix[o * 4 + 1] > 0.1 || info.mix[o * 4 + 2] > 0.05 || info.mix[o * 4 + 3] > 0.05 || h[o] > 58) continue;
    if (fbm(x / 24, z / 24, 2, 53) < (dry ? 0.35 : 0.47)) continue;
    if (m.riverX && Math.abs(x - m.riverX(z)) < 16) continue;
    if (m.spawns.some(s => Math.hypot(s.x - x, s.z - z) < 7) || gates.some(g => Math.hypot(g[0] - x, g[2] - z) < 8)) continue;
    const R = (s) => Math.max(s.sx, s.sz) / 2 + 1; if (box.some(s => Math.abs(s.x - x) < R(s) && Math.abs(s.z - z) < R(s))) continue;
    pts[dry || hash2(i, 7) < (yard ? 0.6 : 0.25) ? 1 : 0].push([x, h[o], z, hash2(i, 9)]); got++;
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), v = new THREE.Vector3(), s = new THREE.Vector3();
  [[bushGeo('leafA', hi ? 5 : 3, 5), leafM('#e0d070', 0.6), 0.55, 0.23], [bushGeo('dry', hi ? 4 : 3, 9), leafM('#e8c878', 0.5), 0.5, 0.12]].forEach(([g, mt, sz, hue], j) => {
    if (!pts[j].length) return;
    const im = new THREE.InstancedMesh(g, mt, pts[j].length);
    pts[j].forEach(([x, y, z, k], i) => { const r = sz * (0.55 + k * 0.8); m4.compose(v.set(x, y - 0.05, z), q.setFromAxisAngle(UP, k * 17), s.set(r, r * (0.8 + hash2(i, 3) * 0.5), r)); im.setMatrixAt(i, m4); im.setColorAt(i, c.setHSL(hue + k * 0.03, 0.36, (j ? 0.4 : 0.24) + hash2(i, 5) * 0.08)); });
    im.computeBoundingSphere(); im.receiveShadow = true; group.add(im);
  });
}

// ---------- blades of grass and flowers ----------
// a patch of blades (a square "tile"), drawn once for each square of the ground round the camera; the squares stay put in
// the world, only the list of them changes as you fly. Everything else (height, colour, wind) is worked out on the chip.
// (tile size, blades in it, from, to (m), a blade's width)
const RINGS = { high: [[3, 420, 0, 14, 0.026], [6, 620, 13, 30, 0.05], [12, 900, 28, 54, 0.11]], medium: [[3, 170, 0, 11, 0.04], [6, 230, 11, 27, 0.08]] };
const BLADE_PARS = /* glsl */`
uniform sampler2D uHt, uMx; uniform vec4 uGf, uRg; uniform vec3 uGc[6]; uniform sampler2D uNz;      // land: points across, down, spacing · ring: tile, from, to, width
attribute vec4 aB, aS; attribute vec2 aT; varying vec4 vBl;
float bdH(vec2 p) { vec2 f = clamp(p / uGf.z, vec2(0.0), uGf.xy - 1.001); ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float a = texelFetch(uHt, i, 0).r, b = texelFetch(uHt, i + ivec2(1, 0), 0).r, c = texelFetch(uHt, i + ivec2(0, 1), 0).r, d = texelFetch(uHt, i + ivec2(1, 1), 0).r;
  return t.x + t.y <= 1.0 ? a + (b - a) * t.x + (c - a) * t.y : d + (c - d) * (1.0 - t.x) + (b - d) * (1.0 - t.y); }
float bdR(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;
const BLADE_MAIN = /* glsl */`
{
  vec2 q = aB.xy; float hv = bdR(aT * 0.37 + 11.0); int fv = int(hv * 8.0);
  if ((fv & 1) == 1) q.x = 1.0 - q.x; if ((fv & 2) == 2) q.y = 1.0 - q.y; if ((fv & 4) == 4) q = q.yx;
  vec2 o = aT + q * uRg.x; float d = distance(o, cameraPosition.xz), rr = fract(aB.z + hv * 7.31);
  float keep = (uRg.y > 0.0 ? smoothstep(uRg.y - 2.0, uRg.y + 1.5, d) : 1.0) * (1.0 - smoothstep(uRg.z - uRg.z * 0.22, uRg.z, d));
  vec4 mx = texture2D(uMx, (o / uGf.z + 0.5) / uGf.xy);
  vec4 n1 = textureLod(uNz, o / 173.0, 0.0), n2 = textureLod(uNz, o / 39.0 + 0.3, 0.0), n3 = textureLod(uNz, o / 9.0 + 0.6, 0.0);
  float s = smoothstep(rr * 0.85, rr * 0.85 + 0.15, keep) * step(rr * 0.8 + 0.12, mx.a);
  float gy = bdH(o), t = aS.y, tt = t; float fl = step(aB.w, 0.05 * smoothstep(0.55, 0.7, n2.b)) * step(uRg.z, 32.0);
  if (uRg.z > 32.0 && t < 0.5) t = 0.0;                                   // (the far ring's blades have one row less)
  if (fl > 0.5) t = t < 0.1 ? 0.0 : t < 0.5 ? 0.9 : t < 0.9 ? 0.95 : 1.0;      // (a flower: a thin stem, a small head)
  // gusts run over the grass
  float gust = smoothstep(0.4, 0.68, textureLod(uNz, o * 0.013 - vec2(0.9, 0.35) * uTn.y * 0.022, 0.0).r);
  float la = 0.35 + aS.z * 0.55 + gust * 0.6 + sin(uTn.y * 3.1 + aB.z * 50.0 + o.x * 0.6) * (0.05 + gust * 0.09); la *= 1.0 - fl * 0.6;
  float H = mix(0.2, 0.46, aS.z) * (0.6 + 0.75 * n2.r) * (1.0 + fl * 0.35) * s; vec2 arc = vec2(1.0 - cos(la * t), sin(la * t)) / la * H;
  float an = 0.5 + (n2.g - 0.5) * 3.0 + (aB.w * 37.0 - floor(aB.w * 37.0) - 0.5) * 1.6; vec2 L = vec2(cos(an), sin(an)), S = vec2(-L.y, L.x);
  float w = max(uRg.w, d * 0.0026) * (fl > 0.5 ? (tt < 0.7 ? 0.3 : 1.7) : 1.0 - t * t * 0.7) * 0.5 * (0.7 + 0.6 * aS.w);
  transformed = vec3(o.x + L.x * arc.x + S.x * aS.x * w, gy - 0.03 + arc.y, o.y + L.y * arc.x + S.y * aS.x * w);
  if (s < 0.02) transformed = vec3(o.x, gy - 1.0, o.y);
  objectNormal = normalize(vec3(L.x * 0.35 * t, 1.0, L.y * 0.35 * t));
  float big = n1.r * 0.55 + n2.g * 0.45, fine = n2.b * 0.5 + n3.r * 0.5;
  vec3 c = mix(uGc[0], uGc[1], smoothstep(0.38, 0.62, big)); c = mix(c, uGc[2], 0.65 * smoothstep(0.55, 0.75, n2.r) * smoothstep(0.4, 0.7, fine) * 0.6);
  c = mix(c, uGc[2] * 1.1, step(0.86, fract(aB.z * 13.7)) * 0.6) * mix(0.58, 1.5, t) * mix(0.82, 1.18, aS.w);
  if (fl > 0.5 && tt > 0.7) { float k = bdR(floor(o * 0.12) + 3.0); c = k < 0.4 ? vec3(0.95, 0.93, 0.85) : k < 0.7 ? vec3(0.95, 0.72, 0.1) : k < 0.85 ? vec3(0.42, 0.3, 0.85) : vec3(0.85, 0.16, 0.12); }
  vBl = vec4(c, t);
}
`;
const ROWS = [[-1, 0], [1, 0], [-1, 0.45], [1, 0.45], [-1, 0.8], [1, 0.8], [0, 1]];
export function buildBlades(group, md, look, hi, info) {
  const m = md.map, { nx, nz, res, h } = m.ground, P = GROUNDS[m.groundMat]; if (!P || P.kind === 1) return;
  const yard = P.kind === 2, M = new Uint8Array(nx * nz * 4), N = noiseTex(look.r).image.data;
  const noise = (u, v, c) => { u = (u - Math.floor(u)) * 256; v = (v - Math.floor(v)) * 256; return N[((Math.floor(v) & 255) * 256 + (Math.floor(u) & 255)) * 4 + c] / 255; };
  const box = m.solids.filter(s => (s.t === 'box' || s.t === 'cyl') && !s.novis && !s.nocol);
  for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
    const o = k * nx + i, x = i * res, z = k * res; let a = 1 - sst(0.75, 1.0, info.steep[o]);
    a *= 1 - sst(0.35, 0.75, info.mix[o * 4]); a *= 1 - info.mix[o * 4 + 3]; if (info.mix[o * 4 + 2] > 0.3 || h[o] > 60) a = 0;
    // (the old yard: where the ground's shader lets the weeds in, the same sum as there)
    if (yard) { const big = noise(x / 173, z / 173, 0) * 0.55 + noise(x / 39 + 0.3, z / 39 + 0.3, 1) * 0.45, fine = noise(x / 39 + 0.3, z / 39 + 0.3, 2) * 0.5 + noise(x / 9 + 0.6, z / 9 + 0.6, 0) * 0.5; a *= Math.max(sst(0.49, 0.6, big * 0.62 + fine * 0.38 + 0.03), sst(1.2, 4, h[o]) * 0.85); }
    if (i === 0 || k === 0 || i === nx - 1 || k === nz - 1) a = 0;
    M[o * 4 + 3] = a * 255;
  }
  for (const s of box) { const r = s.t === 'cyl' ? s.r : Math.max(s.sx, s.sz) / 2, y0 = s.t === 'cyl' ? s.y0 : s.y - s.sy / 2, c = Math.cos(s.ry || 0), n = Math.sin(s.ry || 0); for (let k = Math.max(0, Math.floor((s.z - r) / res)); k <= Math.min(nz - 1, Math.ceil((s.z + r) / res)); k++) for (let i = Math.max(0, Math.floor((s.x - r) / res)); i <= Math.min(nx - 1, Math.ceil((s.x + r) / res)); i++) { const o = k * nx + i, dx = i * res - s.x, dz = k * res - s.z; if (y0 > h[o] + 1.5) continue; if (s.t === 'cyl' ? Math.hypot(dx, dz) < s.r + 0.5 : Math.abs(dx * c - dz * n) < s.sx / 2 + 0.6 && Math.abs(dx * n + dz * c) < s.sz / 2 + 0.6) M[o * 4 + 3] = 0; } }
  const ht = new THREE.DataTexture(new Float32Array(h), nx, nz, THREE.RedFormat, THREE.FloatType); ht.minFilter = ht.magFilter = THREE.NearestFilter; ht.needsUpdate = true;
  const mx = new THREE.DataTexture(M, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType); mx.minFilter = mx.magFilter = THREE.LinearFilter; mx.needsUpdate = true;
  const rings = RINGS[hi ? 'high' : 'medium'].map(([tile, n, from, to, w], ri) => {
    const R = rng(ri * 91 + 5), B = [], S = [], I = [], g = Math.ceil(Math.sqrt(n));
    for (let b = 0; b < n; b++) { const x = (b % g + R()) / g, z = (Math.floor(b / g) + R()) / Math.ceil(n / g), z1 = R(), z2 = R(), z3 = R(), z4 = R(); for (const [a, t] of ri < 2 ? ROWS : ROWS.slice(2)) { B.push(x, z, z1, z2); S.push(a, t, z3, z4); } const V = ri < 2 ? 7 : 5, o = b * V; for (let e = 0; e < V - 3; e += 2) I.push(o + e, o + e + 1, o + e + 2, o + e + 1, o + e + 3, o + e + 2); I.push(o + V - 3, o + V - 2, o + V - 1); }
    const geo = new THREE.InstancedBufferGeometry(), max = Math.ceil((to * 2 / tile + 2) ** 2);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(B.length / 4 * 3), 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(B.length / 4 * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); geo.setAttribute('aB', new THREE.Float32BufferAttribute(B, 4)); geo.setAttribute('aS', new THREE.Float32BufferAttribute(S, 4)); geo.setIndex(I);
    const tiles = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); tiles.setUsage(THREE.DynamicDrawUsage); geo.setAttribute('aT', tiles); geo.instanceCount = 0;
    const mt = look.dress(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), { code: { key: 'blade', defs: ['DM_LEAFY'], uniforms: { uHt: { value: ht }, uMx: { value: mx }, uGf: { value: new THREE.Vector4(nx, nz, res, 0) }, uRg: { value: new THREE.Vector4(tile, from, to, w) }, uGc: { value: P.c.map(COL) } },
      vpars: 'uniform vec4 uTn;\n' + BLADE_PARS, vmain: BLADE_MAIN, pars: 'varying vec4 vBl;\n', colour: 'dmN = normalize(vDmN); dmNn = dmN; diffuseColor.rgb = vBl.rgb; dmTr = 0.55 * vBl.a;\n' } });
    const me = new THREE.Mesh(geo, mt); me.frustumCulled = false; me.receiveShadow = false; me.userData.noBake = true; me.userData.blades = true; group.add(me);
    return { tile, from, to, me, tiles, max };
  });
  const fr = new THREE.Frustum(), pm = new THREE.Matrix4(), sp = new THREE.Sphere();
  look.blades.push(...rings.map(r => r.me));
  look.extra.push((dt, t, cam) => {
    if (!cam) return;
    cam.updateMatrixWorld(); fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
    const { x, y, z } = cam.position, i0 = clamp(Math.round(x / res), 0, nx - 1), k0 = clamp(Math.round(z / res), 0, nz - 1), high = y - h[k0 * nx + i0];
    for (const r of rings) {
      let n = 0; const T = r.tile, a = r.tiles.array, half = T * 0.71 + 1;
      if (high < r.to + 25) for (let k = Math.floor((z - r.to) / T); k <= Math.floor((z + r.to) / T); k++) for (let i = Math.floor((x - r.to) / T); i <= Math.floor((x + r.to) / T); i++) {
        const cx = (i + 0.5) * T, cz = (k + 0.5) * T; if (cx < 0 || cz < 0 || cx > (nx - 1) * res || cz > (nz - 1) * res) continue;
        const d = Math.hypot(cx - x, cz - z); if (d - half > r.to || (r.from && d + half < r.from - 2)) continue;
        const hh = h[clamp(Math.round(cz / res), 0, nz - 1) * nx + clamp(Math.round(cx / res), 0, nx - 1)];
        sp.center.set(cx, hh, cz); sp.radius = T * 0.75 + 2; if (Math.abs(hh - y) > r.to + 10 || !fr.intersectsSphere(sp)) continue;
        if (n < r.max) { a[n * 2] = i * T; a[n * 2 + 1] = k * T; n++; }
      }
      r.me.geometry.instanceCount = n; r.me.visible = n > 0; r.tiles.needsUpdate = true;
    }
  });
}

// ---------- water ----------
export function buildWater(group, md, look, hi) {
  const m = md.map; if (!m.waters.length || !m.ground) return;
  const { nx, nz, res, h } = m.ground, r = look.r, fall = m.deco.find(d => d.kind === 'fall');
  const dt = new Uint8Array(nx * nz); m.waters.forEach(w => { for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) { const z = k * res, o = k * nx + i; if (z >= w.z0 - 0.1 && z <= w.z1) dt[o] = clamp((w.y - h[o]) / 4 * 200 + 55, 0, 255); } });
  const depth = new THREE.DataTexture(dt, nx, nz, THREE.RedFormat, THREE.UnsignedByteType); depth.minFilter = depth.magFilter = THREE.LinearFilter; depth.unpackAlignment = 1; depth.needsUpdate = true;
  for (const w of m.waters) {
    // (only the squares with water in them: the rest of the sheet lies under the ground)
    const pos = [], idx = [], C = 10; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let z = w.z0; z < w.z1; z += C) for (let x = w.x0; x < w.x1; x += C) {
      const X = Math.min(w.x1, x + C), Z = Math.min(w.z1, z + C); let wet = false;
      for (let b = Math.floor(z / res) - 1; b <= Math.ceil(Z / res) + 1 && !wet; b++) for (let a = Math.floor(x / res) - 1; a <= Math.ceil(X / res) + 1; a++) if (h[clamp(b, 0, nz - 1) * nx + clamp(a, 0, nx - 1)] < w.y) { wet = true; break; }
      if (!wet) continue;
      const o = pos.length / 3; pos.push(x, w.y, z, X, w.y, z, x, w.y, Z, X, w.y, Z); idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
      x0 = Math.min(x0, x); x1 = Math.max(x1, X); z0 = Math.min(z0, z); z1 = Math.max(z1, Z);
    }
    if (!pos.length) continue;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setIndex(idx);
    const mir = hi ? look.addMirror(w.y, { size: 0.5, near: 170, box: [x0, z0, x1, z1] }) : null;
    const own = { uWv: { value: surface('waves', r, hi) }, uDp: { value: depth }, uDk: { value: new THREE.Vector4(1 / nx, 1 / nz, res, m.riverX ? 1 : 0) }, uFl: { value: new THREE.Vector4(fall ? fall.x : 0, fall ? fall.z : -9999, fall ? fall.w : 0, 0) }, uMir: { value: mir ? mir.rt.texture : null }, uMm: { value: mir ? mir.matrix : new THREE.Matrix4() }, uOn: { value: 0 } };
    const mt = new THREE.ShaderMaterial({ transparent: true, uniforms: { ...look.U, ...own }, defines: { ...(hi ? { DM_HI: 1, MIR: 1 } : {}) },
      vertexShader: 'varying vec3 vDmW; varying vec3 vDmN; void main() { vDmW = position; vDmN = vec3(0.0, 1.0, 0.0); gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${GLSL.PARS}${GLSL.LIT}${GLSL.CLOUDS}
        uniform sampler2D uWv, uDp; uniform vec4 uDk, uFl;
        #ifdef MIR
        uniform sampler2D uMir; uniform mat4 uMm; uniform float uOn;
        #endif
        void main() {
          vec2 p = vDmW.xz; float t = uTn.y, dp = (texture2D(uDp, (p / uDk.z + 0.5) * uDk.xy).r * 255.0 - 55.0) / 50.0;
          if (dp < -0.06) discard;
          vec3 v = vDmW - cameraPosition; float l = length(v); v /= l;
          // ripples: two sheets of them sliding over each other (down the river), a third from far off; foam and froth
          float run = uDk.w * smoothstep(3.2, 1.2, dp), fd = length((p - uFl.xy) * vec2(1.0, 1.3)), fr = (1.0 - smoothstep(0.0, 22.0, fd)) * step(uFl.y - 1.0, p.y);
          vec4 a = texture2D(uWv, p / 6.3 + vec2(0.012, -0.05 - run * 0.05) * t), b = texture2D(uWv, p.yx / 9.7 + vec2(-0.045 - run * 0.03, 0.02) * t), c = texture2D(uWv, p / 31.0 + vec2(0.006, -0.011) * t);
          vec2 n = ((a.ba + b.ab) - 1.0) * (0.75 + fr * 2.0) + (c.ba * 2.0 - 1.0) * 0.8; n *= mix(1.0, 0.35, smoothstep(20.0, 220.0, l));
          vec3 N = normalize(vec3(n.x * 0.2, 1.0, n.y * 0.2)), R = reflect(v, N); R.y = abs(R.y);
          float f = 0.03 + 0.97 * pow(1.0 - max(dot(-v, N), 0.0), 5.0), sun = dmSun(vDmW, vec3(0.0, 1.0, 0.0)), open = dmOpen(vDmW, vec3(0.0, 1.0, 0.0));
          vec3 sky = dmSky(R);
          #ifdef MIR
          vec4 q = uMm * vec4(vDmW, 1.0); vec3 m = texture2D(uMir, clamp(q.xy / q.w + n * 0.035, 0.002, 0.998)).rgb; sky = mix(sky, m, uOn);
          #else
          sky *= mix(0.25, 1.0, smoothstep(0.0, 0.35, R.y + (open - 0.6)));
          #endif
          // what comes up from below: green over the gravel, dark where it is deep
          float deep = 1.0 - exp(-max(dp, 0.0) * 0.85); vec3 body = mix(vec3(0.095, 0.19, 0.145), vec3(0.012, 0.078, 0.092), deep) * (0.35 + 0.75 * sun) * open * 1.5;
          vec3 col = mix(body, sky, f); float al = clamp(max(f, 0.12 + deep * 0.86), 0.0, 1.0);
          col += uSunL * pow(max(dot(R, uSunD), 0.0), 420.0) * 9.0 * sun + uSunL * pow(max(dot(R, uSunD), 0.0), 40.0) * 0.12 * sun;
          float edge = 1.0 - smoothstep(0.02, 0.34, dp), fm = smoothstep(0.52, 0.82, a.g * 0.6 + b.r * 0.55 + edge * 0.16 + fr * 0.4 + (texture2D(uNz, p / 23.0 + t * 0.004).r - 0.5) * 0.8) * max(edge * 0.6, fr);
          col = mix(col, vec3(0.8, 0.86, 0.88) * (0.45 + 0.6 * sun), fm); al = max(al, fm); al *= smoothstep(-0.06, 0.05, dp);
          vec4 fog = dmFog(vDmW); gl_FragColor = vec4(dmTone(mix(col, fog.rgb, fog.a)), al);
          #include <colorspace_fragment>
        }` });
    const me = new THREE.Mesh(g, mt); me.renderOrder = 1; group.add(me);
    if (mir) { mir.hide.push(me); look.waters.push([mir, me]); look.pre.push(() => { own.uOn.value = mir.on ? 1 : 0; }); }
  }
  for (const [mir] of look.waters) for (const [, me] of look.waters) if (!mir.hide.includes(me)) mir.hide.push(me);
}
// the waterfall: sheets of falling water, foam at its foot
export function buildFall(group, d, look) {
  const h = d.y1 - d.y0 + 1, mt = (k) => new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { ...look.U, uK: { value: k } }, vertexShader: 'varying vec3 vDmW; varying vec2 vU; void main() { vU = uv; vDmW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vDmW, 1.0); }',
    fragmentShader: `${GLSL.PARS} uniform float uK; varying vec2 vU;
      void main() { float t = uTn.y, x = vU.x * 1.9 + uK * 0.37, y = vU.y; float sp = 0.42 + uK * 0.1;
        float a = texture2D(uNz, vec2(x * 1.6, y * 0.16 + t * sp * 0.5)).r, b = texture2D(uNz, vec2(x * 3.4 + 0.3, y * 0.3 + t * sp)).a, c = texture2D(uNz, vec2(x * 0.8, y * 0.5 + t * sp * 0.8)).b;
        float w = a * 0.55 + b * 0.55 + c * 0.2, al = smoothstep(0.42 + uK * 0.08, 0.78, w + (1.0 - y) * 0.16) * smoothstep(0.0, 0.05, vU.x + a * 0.05 - 0.03) * smoothstep(0.0, 0.05, 1.0 - vU.x + b * 0.05 - 0.03) * smoothstep(1.0, 0.96, y);
        vec3 col = mix(vec3(0.3, 0.42, 0.46), vec3(0.86, 0.92, 0.95), smoothstep(0.5, 0.85, w)); vec4 fog = dmFog(vDmW);
        gl_FragColor = vec4(dmTone(mix(col, fog.rgb, fog.a)), al * (0.92 - uK * 0.25));
        #include <colorspace_fragment>
      }` });
  for (const [k, z, dx] of [[0, 1.0, 0], [1, 1.7, 0.6]]) {
    // (bending over the edge: straight down only from a little below it)
    const g = new THREE.PlaneGeometry(d.w - k * 1.6, h, 1, 10), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const f = p.getY(i) / h + 0.5; p.setZ(i, (1 - f) * 1.5 - 2.2 * sst(0.86, 1, f)); }
    const me = new THREE.Mesh(g, mt(k)); me.position.set(d.x + dx, (d.y0 + d.y1) / 2, d.z + z); me.renderOrder = 2; group.add(me);
  }
  // spray: soft puffs that drift and fade
  const n = look.hi ? 9 : 5, puffs = [], tex = puffTex();
  for (let i = 0; i < n; i++) { const s = new THREE.Sprite(look.dress(new THREE.SpriteMaterial({ map: tex, color: '#e6eef0', transparent: true, depthWrite: false, opacity: 0.2 }))); s.renderOrder = 3; group.add(s); puffs.push(s); }
  look.extra.push((dt, t) => puffs.forEach((s, i) => { const f = (t * 0.13 + i / n) % 1, a = hash2(i, 4) - 0.5; s.position.set(d.x + a * d.w * 1.1, d.y0 + 0.5 + f * 5, d.z + 2.5 + f * 5 + hash2(i, 8) * 2); s.scale.setScalar(4 + f * 7); s.material.opacity = 0.24 * Math.sin(f * Math.PI); }));
}
let puffT = null;
function puffTex() {
  if (puffT) return puffT;
  const S = 64, a = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const r = Math.hypot(x - 31.5, y - 31.5) / 32, o = (y * S + x) * 4; a[o] = a[o + 1] = a[o + 2] = 255; a[o + 3] = 255 * clamp((1 - sst(0, 1, r)) * (0.35 + 1.1 * fbm(x / 11, y / 11, 3, 7)), 0, 1); }
  puffT = new THREE.DataTexture(a, S, S); puffT.minFilter = puffT.magFilter = THREE.LinearFilter; puffT.needsUpdate = true;
  return puffT;
}
// a rock: a round lump with flat broken sides and hollows
export function boulder(r, seed) {
  const g0 = new THREE.IcosahedronGeometry(1, r > 1.5 ? 5 : 3), p = g0.attributes.position, seen = new Map(), pos = [], idx = [], R = rng(Math.round(seed * 97)), cuts = [];
  for (let i = 0; i < 7; i++) cuts.push([new THREE.Vector3(R() - 0.5, R() - 0.4, R() - 0.5).normalize(), 0.72 + R() * 0.2]);
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const key = `${Math.round(v.x * 4e3)},${Math.round(v.y * 4e3)},${Math.round(v.z * 4e3)}`; let o = seen.get(key);
    if (o == null) {
      let k = 0.9 + 0.22 * (fbm(v.x * 1.7 + 9 + seed % 50, v.y * 1.7 + v.z * 1.3 + 9, 3, 5) - 0.4); for (const [n, c] of cuts) { const q = v.dot(n); if (q > 0.05) k = Math.min(k, c / q * 0.98 + 0.02); }
      o = pos.length / 3; pos.push(v.x * k * r, v.y * k * r * 0.95, v.z * k * r); seen.set(key, o);
    }
    idx.push(o);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
