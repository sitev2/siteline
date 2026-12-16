// Blend In: the picture of a map (hdmaps.js), all made in code: the ground, the buildings round the edge (each with
// its own colour, windows, shutters, shop signs and roof), every prop (benches, stalls, trees, boats, the clock…),
// water, the sky and the light; then the things that move (pigeons, ducks, boats, the fountain, fire, snow, the clock's
// hands) and the round's own things (gems, smoke, the hunter's hint ring, your mines). Static parts are merged into a
// few meshes (one per material) with a colour per vertex, so a whole map is a handful of draw calls.
import * as THREE from 'three';
import { HD } from './hdlogic.js';

// ---------- small helpers ----------
const geoCache = new Map();
const GEO = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
const box = (w, h, d) => GEO(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (rt, rb, h, s = 12, open = false) => GEO(`c${rt},${rb},${h},${s},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, s, 1, open));
const sph = (r, ws = 12, hs = 9) => GEO(`s${r},${ws},${hs}`, () => new THREE.SphereGeometry(r, ws, hs));
const hemi = (r, ws = 14) => GEO(`h${r},${ws}`, () => new THREE.SphereGeometry(r, ws, 7, 0, Math.PI * 2, 0, Math.PI / 2));
const ico = (r, d = 1) => GEO(`i${r},${d}`, () => new THREE.IcosahedronGeometry(r, d));
const cone = (r, h, s = 12) => GEO(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s));
const tor = (r, t, rs = 6, ts = 16, arc = Math.PI * 2) => GEO(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc));
const lathe = (key, pts, s = 16) => GEO(`l${key}`, () => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), s));
const C = (hex) => new THREE.Color(hex);
const tone = (hex, k) => C(hex).multiplyScalar(k);
const mixc = (a, b, k) => C(a).lerp(C(b), k);
const _m = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Matrix3(), _p = new THREE.Vector3(), _c = new THREE.Color();
const mat4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz, 'YXZ')), _s.set(sx, sy, sz));
// a cheap repeatable random number (the same scene on every screen)
function rnd(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ---------- textures (drawn once, in metres: [texture, metres the picture covers]) ----------
function canvasTex(draw, size = 256, repeat = true, seed = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const r = rnd(seed * 977 + size);
  draw(g, size, r);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const speck = (g, S, r, n, amt, big = 3) => { for (let i = 0; i < n; i++) { const v = (r() - 0.5) * amt; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; const s = 1 + r() * big; g.fillRect(r() * S, r() * S, s, s); } };
const blot = (g, S, r, n, col, a0, a1, s0, s1) => { for (let i = 0; i < n; i++) { g.fillStyle = col.replace('A', (a0 + r() * (a1 - a0)).toFixed(3)); g.beginPath(); g.ellipse(r() * S, r() * S, s0 + r() * (s1 - s0), s0 + r() * (s1 - s0), r() * 3, 0, 7); g.fill(); } };
const TEX = {
  // ground (in colour)
  cobbles: [(g, S, r) => {
    g.fillStyle = '#6f6760'; g.fillRect(0, 0, S, S);
    const n = 12, w = S / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n + 1; x++) {
      const ox = (y % 2) * w / 2, cx = x * w + ox - w / 2 + (r() - 0.5) * 4, cy = y * w + w / 2 + (r() - 0.5) * 4;
      const v = 150 + r() * 50 | 0, tint = r();
      g.fillStyle = `rgb(${v + (tint > 0.7 ? 14 : 0)},${v - 6},${v - 18 - (tint < 0.3 ? 12 : 0)})`;
      g.beginPath(); g.ellipse(cx, cy, w * 0.44, w * 0.4, r(), 0, 7); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.beginPath(); g.ellipse(cx - w * 0.1, cy - w * 0.12, w * 0.2, w * 0.14, 0, 0, 7); g.fill();
      for (const dx of [-S, S]) { if ((dx < 0 && cx > w) || (dx > 0 && cx < S - w)) continue; g.fillStyle = `rgb(${v},${v - 6},${v - 18})`; g.beginPath(); g.ellipse(cx + dx, cy, w * 0.44, w * 0.4, 0, 0, 7); g.fill(); }
    }
    speck(g, S, r, 2500, 0.16);
  }, 2.4],
  slabs: [(g, S, r) => {
    g.fillStyle = '#b9b0a2'; g.fillRect(0, 0, S, S);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = (r() - 0.5) * 24; g.fillStyle = `rgb(${200 + v},${192 + v},${178 + v})`; g.fillRect(x * S / 4 + 2, y * S / 4 + 2, S / 4 - 4, S / 4 - 4); }
    speck(g, S, r, 3000, 0.12); blot(g, S, r, 6, 'rgba(60,50,40,A)', 0.03, 0.08, 10, 30);
  }, 3],
  quay: [(g, S, r) => {
    g.fillStyle = '#5e5a55'; g.fillRect(0, 0, S, S);
    let y = 0;
    while (y < S) { const h = S / 4; let x = (r() * S / 3) | 0; x -= S / 2; while (x < S) { const w = S / 3 + r() * S / 4, v = 120 + r() * 40 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 10})`; g.fillRect(x + 2, y + 2, w - 4, h - 4); g.fillRect(x + 2 + S, y + 2, w - 4, h - 4); x += w; } y += S / 4; }
    speck(g, S, r, 5000, 0.18); blot(g, S, r, 10, 'rgba(30,30,30,A)', 0.04, 0.1, 8, 26);
  }, 4],
  grass: [(g, S, r) => {
    g.fillStyle = '#4f7a34'; g.fillRect(0, 0, S, S);
    blot(g, S, r, 40, 'rgba(110,150,60,A)', 0.08, 0.2, 14, 50); blot(g, S, r, 30, 'rgba(40,70,25,A)', 0.08, 0.2, 10, 40);
    for (let i = 0; i < 9000; i++) { const x = r() * S, y = r() * S, l = 2 + r() * 5, v = r(); g.strokeStyle = v > 0.5 ? `rgba(150,190,80,${0.3 + r() * 0.3})` : `rgba(30,60,20,${0.3 + r() * 0.3})`; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 2, y - l); g.stroke(); }
  }, 3],
  gravel: [(g, S, r) => { g.fillStyle = '#b5a582'; g.fillRect(0, 0, S, S); speck(g, S, r, 9000, 0.35, 2.5); blot(g, S, r, 8, 'rgba(90,70,40,A)', 0.04, 0.1, 10, 30); }, 2],
  snow: [(g, S, r) => {
    g.fillStyle = '#e4ebf2'; g.fillRect(0, 0, S, S);
    blot(g, S, r, 40, 'rgba(180,195,215,A)', 0.08, 0.2, 10, 50); blot(g, S, r, 20, 'rgba(255,255,255,A)', 0.2, 0.5, 10, 40);
    speck(g, S, r, 4000, 0.12); for (let i = 0; i < 400; i++) { g.fillStyle = 'rgba(255,255,255,0.9)'; g.fillRect(r() * S, r() * S, 1, 1); }
  }, 4],
  trodden: [(g, S, r) => { g.fillStyle = '#c9cfd6'; g.fillRect(0, 0, S, S); blot(g, S, r, 30, 'rgba(140,145,150,A)', 0.1, 0.25, 6, 24); for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(120,125,135,0.25)'; g.beginPath(); g.ellipse(r() * S, r() * S, 5, 9, r() * 3, 0, 7); g.fill(); } speck(g, S, r, 3000, 0.12); }, 3],
  terrazzo: [(g, S, r) => {
    g.fillStyle = '#d8cdb8'; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 4000; i++) { const c = r(); g.fillStyle = c < 0.3 ? 'rgba(120,90,70,0.5)' : c < 0.6 ? 'rgba(250,245,235,0.7)' : c < 0.8 ? 'rgba(80,80,80,0.4)' : 'rgba(170,120,80,0.5)'; const s = 1 + r() * 3; g.fillRect(r() * S, r() * S, s, s); }
    g.strokeStyle = '#a9864a'; g.lineWidth = 3; g.strokeRect(1.5, 1.5, S - 3, S - 3);
    g.strokeStyle = 'rgba(169,134,74,0.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(S / 2, S * 0.3); g.lineTo(S * 0.7, S / 2); g.lineTo(S / 2, S * 0.7); g.lineTo(S * 0.3, S / 2); g.closePath(); g.stroke();
  }, 4],
  // walls and roofs (light grey, tinted by each building's colour)
  plaster: [(g, S, r) => { g.fillStyle = '#e8e6e2'; g.fillRect(0, 0, S, S); blot(g, S, r, 30, 'rgba(120,110,100,A)', 0.02, 0.06, 8, 40); speck(g, S, r, 4000, 0.08); for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(80,70,60,0.06)'; g.lineWidth = 2; g.beginPath(); const x = r() * S; g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 30, S); g.stroke(); } }, 4],
  stone: [(g, S, r) => { g.fillStyle = '#9a968e'; g.fillRect(0, 0, S, S); for (let y = 0; y < 6; y++) for (let x = 0; x < 4; x++) { const v = 200 + (r() - 0.5) * 30 | 0; g.fillStyle = `rgb(${v},${v - 3},${v - 9})`; g.fillRect(x * S / 4 + ((y % 2) * S / 8) + 2, y * S / 6 + 2, S / 4 - 4, S / 6 - 4); } speck(g, S, r, 3000, 0.1); }, 3],
  brick: [(g, S, r) => { g.fillStyle = '#b8b2aa'; g.fillRect(0, 0, S, S); const h = S / 16, w = S / 6; for (let y = 0; y < 16; y++) for (let x = -1; x < 7; x++) { const v = 150 + (r() - 0.5) * 50 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 8})`; g.fillRect(x * w + (y % 2) * w / 2 + 1.5, y * h + 1.5, w - 3, h - 3); } speck(g, S, r, 2000, 0.1); }, 2.4],
  logs: [(g, S, r) => { g.fillStyle = '#5a5048'; g.fillRect(0, 0, S, S); const n = 10, h = S / n; for (let y = 0; y < n; y++) { const gr = g.createLinearGradient(0, y * h, 0, y * h + h); gr.addColorStop(0, '#9a9088'); gr.addColorStop(0.4, '#d8d0c8'); gr.addColorStop(1, '#6a6058'); g.fillStyle = gr; g.fillRect(0, y * h + 1, S, h - 2); for (let i = 0; i < 12; i++) { g.strokeStyle = `rgba(60,50,40,${0.1 + r() * 0.15})`; g.beginPath(); const yy = y * h + 2 + r() * (h - 4); g.moveTo(0, yy); g.lineTo(S, yy + (r() - 0.5) * 3); g.stroke(); } } }, 2.5],
  tiles: [(g, S, r) => { g.fillStyle = '#7a706a'; g.fillRect(0, 0, S, S); const n = 8, w = S / n; for (let y = 0; y < n; y++) for (let x = -1; x <= n; x++) { const v = 205 + (r() - 0.5) * 40 | 0; g.fillStyle = `rgb(${v},${v - 4},${v - 8})`; const cx = x * w + (y % 2) * w / 2; g.beginPath(); g.moveTo(cx, y * w); g.lineTo(cx + w - 2, y * w); g.lineTo(cx + w - 2, y * w + w * 0.65); g.quadraticCurveTo(cx + w / 2, y * w + w + 2, cx, y * w + w * 0.65); g.closePath(); g.fill(); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(cx, y * w + w - 4, w, 3); } }, 2.2],
  sheet: [(g, S, r) => { g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, S, S); for (let x = 0; x < S; x += 16) { const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, '#9a9a9a'); gr.addColorStop(0.5, '#e8e8e8'); gr.addColorStop(1, '#9a9a9a'); g.fillStyle = gr; g.fillRect(x, 0, 16, S); } blot(g, S, r, 12, 'rgba(120,80,50,A)', 0.04, 0.12, 6, 20); }, 3],
  wood: [(g, S, r) => { g.fillStyle = '#c8b8a2'; g.fillRect(0, 0, S, S); const n = 8, w = S / n; for (let x = 0; x < n; x++) { const v = (r() - 0.5) * 30; g.fillStyle = `rgb(${200 + v},${188 + v},${170 + v})`; g.fillRect(x * w + 1, 0, w - 2, S); for (let i = 0; i < 6; i++) { g.strokeStyle = `rgba(90,70,50,${0.08 + r() * 0.12})`; g.beginPath(); const xx = x * w + 2 + r() * (w - 4); g.moveTo(xx, 0); g.lineTo(xx + (r() - 0.5) * 4, S); g.stroke(); } } }, 2],
};
const texCache = new Map();
function tex(name, lowRes) {
  const key = name + (lowRes ? 'L' : '');
  if (!texCache.has(key)) { const d = TEX[name]; texCache.set(key, [canvasTex(d[0], lowRes ? 256 : 512, true, name.length * 13), d[1]]); }
  return texCache.get(key);
}
// a sign: text on a coloured board
function signTex(text, bg, fg = '#f6eed8', w = 512, h = 128, font = 'bold 72px Georgia, serif') {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,240,200,0.55)'; g.lineWidth = 6; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = parseInt(font.match(/(\d+)px/)[1], 10);
  while (g.measureText(text).width > w - 50 && size > 20) { size -= 4; g.font = font.replace(/\d+px/, `${size}px`); }
  g.fillText(text, w / 2, h / 2 + 4);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
// a soft round puff (smoke, glow)
let puffT = null;
function puffTex() {
  if (puffT) return puffT;
  puffT = canvasTex((g, S) => { const gr = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.45, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, S, S); }, 128, false);
  return puffT;
}
let smokeT = null;
function smokeTex() {
  if (smokeT) return smokeT;
  smokeT = canvasTex((g, S, r) => {
    for (let i = 0; i < 26; i++) { const x = S / 2 + (r() - 0.5) * S * 0.45, y = S / 2 + (r() - 0.5) * S * 0.45, rr = S * (0.14 + r() * 0.16); const gr = g.createRadialGradient(x, y, 0, x, y, rr); const v = 200 + r() * 55 | 0; gr.addColorStop(0, `rgba(${v},${v},${v},0.55)`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`); g.fillStyle = gr; g.fillRect(0, 0, S, S); }
  }, 128, false, 5);
  return smokeT;
}

// ---------- merging many small parts into one mesh per material ----------
class Bucket {
  constructor(uvMetres = 0) { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.uvM = uvMetres; }
  // geo with the world matrix m, colour c (hex or Color)
  add(geo, c, m) {
    _n.getNormalMatrix(m);
    if (typeof c === 'string') _c.set(c); else _c.copy(c);
    const P = geo.attributes.position, N = geo.attributes.normal, idx = geo.index, n = idx ? idx.count : P.count;
    const uvM = this.uvM;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx.getX(k) : k;
      _p.fromBufferAttribute(P, i).applyMatrix4(m); this.pos.push(_p.x, _p.y, _p.z);
      const px = _p.x, py = _p.y, pz = _p.z;
      _p.fromBufferAttribute(N, i).applyMatrix3(_n).normalize(); this.nor.push(_p.x, _p.y, _p.z);
      this.col.push(_c.r, _c.g, _c.b);
      if (uvM) {
        // laid in world metres, on the side the face looks at
        const ax = Math.abs(_p.x), ay = Math.abs(_p.y), az = Math.abs(_p.z);
        if (ay >= ax && ay >= az) this.uv.push(px / uvM, pz / uvM);
        else if (ax >= az) this.uv.push(pz / uvM * (_p.x > 0 ? -1 : 1), py / uvM);
        else this.uv.push(px / uvM * (_p.z > 0 ? 1 : -1), py / uvM);
      }
    }
  }
  geometry() {
    if (!this.pos.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.uvM) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}
// a place to draw from: a prop's own frame (x across, z towards its front, y up), turned by rot
class Frame {
  constructor(B, x, y, z, rot = 0, s = 1) { this.B = B; this.rot = rot; this.m = mat4(x, y, z, 0, rot, 0, s, s, s); }
  // a point of this frame in the world
  world(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(this.m); }
  add(bucket, geo, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    _m2.multiplyMatrices(this.m, mat4(x, y, z, rx, ry, rz, sx, sy, sz));
    this.B.get(bucket).add(geo, c, _m2);
    return this;
  }
  // a box from (x0, y0, z0) to (x1, y1, z1) in this frame
  bx(bucket, c, x0, y0, z0, x1, y1, z1) { return this.add(bucket, box(1, 1, 1), c, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, 0, 0, Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0)); }
  // a rod from a to b (radius r)
  rod(bucket, c, a, b, r = 0.03, seg = 6) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz);
    if (l < 1e-4) return this;
    _q.setFromUnitVectors(_v.set(0, 1, 0), _p.set(dx / l, dy / l, dz / l));
    _m.compose(_s.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), _q, _v.set(r, l, r));
    _m2.multiplyMatrices(this.m, _m);
    this.B.get(bucket).add(cyl(1, 1, 1, seg), c, _m2);
    return this;
  }
}

// ---------- the props (each in its own frame: x across, z towards its front, y up) ----------
const IRON = '#2d3a33', BLACK = '#1e1f22', WOODC = '#9a6e45', WOODD = '#6e4a2c', STONEC = '#b8b0a2', BRASS = '#c9a24a';
const LEAF = ['#4f8a3a', '#5e9a3f', '#3f7a35', '#6aa648', '#467d2f'];
const FLOWERS = ['#e0405a', '#f2c230', '#f07aa8', '#9a5ad0', '#ffffff', '#f2843a'];
const FRUIT = [['#c8302a', '#d8402e'], ['#f2902a', '#e8802a'], ['#f2d040', '#e8c830'], ['#6aa83a', '#4a8a2a'], ['#8a3aa0', '#6a2a80'], ['#c88a4a', '#d8a060']];
const DRAW = {
  bench(F, p, X) {
    for (const sx of [-0.75, 0.75]) {
      F.bx('metal', IRON, sx - 0.04, 0, -0.22, sx + 0.04, 0.42, -0.14).bx('metal', IRON, sx - 0.04, 0, 0.14, sx + 0.04, 0.42, 0.22);
      F.bx('metal', IRON, sx - 0.04, 0.38, -0.24, sx + 0.04, 0.44, 0.24).rod('metal', IRON, [sx, 0.42, -0.2], [sx, 0.88, -0.3], 0.03);
    }
    for (let k = 0; k < 4; k++) F.bx('wood', mixc(WOODC, '#c8a070', (k % 2) * 0.2), -0.9, 0.42, -0.2 + k * 0.11, 0.9, 0.46, -0.12 + k * 0.11);
    for (let k = 0; k < 3; k++) F.add('wood', box(1.8, 0.09, 0.03), tone(WOODC, 0.95), 0, 0.58 + k * 0.12, -0.25 - k * 0.018, -0.15);
  },
  bench2(F) {
    for (const sx of [-1.6, 0, 1.6]) { F.bx('metal', IRON, sx - 0.05, 0, -0.5, sx + 0.05, 0.42, 0.5); F.bx('metal', IRON, sx - 0.05, 0.42, -0.06, sx + 0.05, 1.05, 0.06); }
    for (const sz of [-1, 1]) for (let k = 0; k < 4; k++) F.bx('wood', mixc(WOODC, '#c8a070', (k % 2) * 0.2), -1.8, 0.42, sz * (0.12 + k * 0.1), 1.8, 0.47, sz * (0.2 + k * 0.1));
    for (let k = 0; k < 4; k++) F.bx('wood', tone(WOODC, 0.9), -1.8, 0.58 + k * 0.12, -0.04, 1.8, 0.67 + k * 0.12, 0.04);
    F.bx('metal', BRASS, -1.82, 1.04, -0.05, 1.82, 1.08, 0.05);
  },
  lamp(F, p, X) {
    F.add('metal', cyl(0.16, 0.2, 0.35, 10), IRON, 0, 0.17, 0).add('metal', cyl(0.05, 0.07, 3.3, 8), IRON, 0, 1.95, 0).add('metal', tor(0.08, 0.025, 6, 10), IRON, 0, 0.5, 0, Math.PI / 2);
    F.add('metal', cyl(0.18, 0.1, 0.12, 8), IRON, 0, 3.62, 0).add('glow', cyl(0.15, 0.11, 0.42, 8), X.night ? '#ffe7a8' : '#fff2cf', 0, 3.89, 0).add('metal', cone(0.22, 0.24, 8), IRON, 0, 4.22, 0).add('metal', sph(0.04, 6, 4), IRON, 0, 4.36, 0);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; F.add('metal', box(0.02, 0.42, 0.02), IRON, Math.sin(a) * 0.15, 3.89, Math.cos(a) * 0.15); }
    if (p.winter) { F.add('leaf', tor(0.16, 0.06, 6, 12), '#2f6a3a', 0, 3.1, 0, Math.PI / 2); F.add('shiny', sph(0.06, 8, 6), '#c8282a', 0, 3.1, 0.18); F.add('paint', cone(0.2, 0.08, 8), '#ffffff', 0, 4.36, 0); }
  },
  tree(F, p, X) {
    const s = p.s || 1, r = X.r;
    F.add('wood', cyl(0.1 * s, 0.17 * s, 2.4 * s, 8), '#5a4232', 0, 1.2 * s + (p.planter ? 0.5 : 0), 0);
    F.rod('wood', '#5a4232', [0, 1.7 * s, 0], [0.5 * s, 2.5 * s, 0.2 * s], 0.06 * s).rod('wood', '#5a4232', [0, 1.9 * s, 0], [-0.45 * s, 2.6 * s, -0.25 * s], 0.05 * s);
    const n = 6 + (r() * 3 | 0), base = p.planter ? 0.5 : 0;
    for (let k = 0; k < n; k++) {
      const a = k / n * Math.PI * 2 + r(), d = (k === 0 ? 0 : 0.55 + r() * 0.45) * s, y = (2.9 + (k === 0 ? 0.6 : r() * 0.9)) * s + base;
      const rr = (0.85 + r() * 0.45) * s * (k === 0 ? 1.25 : 1);
      F.add('leaf', ico(1, 1), C(LEAF[(r() * LEAF.length) | 0]).multiplyScalar(0.85 + r() * 0.3), Math.sin(a) * d, y, Math.cos(a) * d, r() * 3, r() * 3, 0, rr, rr * (0.8 + r() * 0.25), rr);
    }
  },
  pine(F, p, X) {
    const s = p.s || 1, r = X.r, snow = X.theme === 'winter';
    F.add('wood', cyl(0.12 * s, 0.2 * s, 1.4 * s, 7), '#4a3424', 0, 0.7 * s, 0);
    for (let k = 0; k < 4; k++) {
      const y = (1.0 + k * 0.95) * s, rr = (1.6 - k * 0.32) * s, h = 1.6 * s, col = C('#2e5a3a').multiplyScalar(0.85 + r() * 0.3);
      F.add('leaf', cone(rr, h, 9), col, 0, y + h / 2, 0, 0, r() * 3, 0);
      if (snow) F.add('paint', cone(rr * 0.82, h * 0.42, 9), '#f2f6fa', 0, y + h * 0.86, 0, 0, r() * 3, 0);
    }
  },
  planter(F) { F.bx('stone', STONEC, -0.85, 0, -0.85, 0.85, 0.52, 0.85).bx('stone', tone(STONEC, 1.08), -0.92, 0.5, -0.92, 0.92, 0.6, 0.92).bx('paint', '#4a3626', -0.78, 0.52, -0.78, 0.78, 0.57, 0.78); },
  stall(F, p, X) {
    const col = p.col || '#c8402e', r = X.r;
    F.bx('wood', WOODC, -1.5, 0, -0.7, 1.5, 0.95, 0.7).bx('wood', tone(WOODC, 1.15), -1.55, 0.95, -0.75, 1.55, 1.02, 0.78);
    F.bx('paint', col, -1.5, 0.15, 0.71, 1.5, 0.8, 0.73);
    for (const sx of [-1.45, 1.45]) for (const sz of [-0.65, 0.65]) F.bx('wood', WOODD, sx - 0.04, 0, sz - 0.04, sx + 0.04, 2.35 + (sz < 0 ? 0.25 : 0), sz + 0.04);
    // a striped awning, sloping to the front
    for (let k = 0; k < 8; k++) F.add('paint', box(0.375, 0.03, 1.9), k % 2 ? '#f4efe4' : col, -1.5 + 0.1875 + k * 0.375, 2.48, 0.05, 0.22, 0, 0);
    for (let k = 0; k < 8; k++) F.add('paint', box(0.375, 0.22, 0.02), k % 2 ? '#f4efe4' : col, -1.5 + 0.1875 + k * 0.375, 2.18, 0.98, 0, 0, 0);
    // the goods: crates of fruit, loaves, cups
    const g = p.goods;
    if (g === 'cups') { for (let k = 0; k < 10; k++) F.add('shiny', cyl(0.045, 0.04, 0.1, 8), k % 2 ? '#f4efe4' : '#c8402e', -1.2 + k * 0.26, 1.07, 0.35); F.add('metal', cyl(0.22, 0.22, 0.5, 12), '#8a8a8a', 0.9, 1.27, -0.3); }
    else if (g === 'bread') { for (let k = 0; k < 9; k++) F.add('paint', sph(0.1, 8, 6), '#c8883a', -1.2 + k * 0.3, 1.08, 0.3 + (k % 2) * 0.1, 0, k, 0, 1.6, 0.8, 1); }
    else {
      for (let k = 0; k < 4; k++) {
        const fx = -1.1 + k * 0.73, fr = FRUIT[((g || 0) + k) % FRUIT.length];
        F.bx('wood', '#b8905a', fx - 0.32, 1.02, -0.15, fx + 0.32, 1.12, 0.55);
        for (let j = 0; j < 9; j++) F.add('shiny', sph(0.07, 8, 6), fr[j % 2], fx - 0.22 + (j % 3) * 0.22 + (r() - 0.5) * 0.04, 1.17 + (r() * 0.03), j / 3 * 0.22 - 0.05);
      }
      F.bx('wood', '#a07a4a', -1.3, 0, -1.25, -0.5, 0.45, -0.8).bx('wood', '#a07a4a', 0.6, 0, -1.25, 1.3, 0.45, -0.8);
    }
  },
  cart(F, p) {
    const col = p.col || '#f2a0b8';
    F.bx('shiny', col, -0.95, 0.35, -0.55, 0.95, 1.05, 0.55).bx('shiny', '#f4efe4', -0.98, 1.0, -0.58, 0.98, 1.1, 0.58).bx('shiny', '#f4efe4', -0.95, 0.35, 0.55, 0.95, 0.45, 0.57);
    for (const sx of [-0.65, 0.65]) { F.add('metal', tor(0.28, 0.05, 6, 16), BLACK, sx, 0.3, -0.58, 0, 0, 0); F.add('metal', cyl(0.05, 0.05, 0.08, 6), '#aaaaaa', sx, 0.3, -0.62, Math.PI / 2); }
    F.rod('metal', '#d8d8d8', [-1.0, 0.9, 0], [-1.35, 0.95, 0], 0.025).rod('metal', '#d8d8d8', [-1.35, 0.95, -0.3], [-1.35, 0.95, 0.3], 0.025);
    for (let k = 0; k < 4; k++) F.add('shiny', hemi(0.12, 10), ['#f6d0e0', '#f2e8c8', '#b8705a', '#c8e8c0'][k], -0.6 + k * 0.4, 1.1, 0.1);
    F.add('metal', cyl(0.025, 0.025, 1.6, 6), '#d8d8d8', 0.7, 1.9, -0.3);
    const um = lathe('cartUm', [[0, 0.45], [0.6, 0.15], [0.95, 0]], 12);
    F.add('paint', um, col, 0.7, 2.55, -0.3).add('paint', lathe('cartUm2', [[0.94, 0.0], [0.96, -0.08]], 12), '#f4efe4', 0.7, 2.55, -0.3);
  },
  kiosk(F, p, X) {
    const col = p.col || '#2a5a8a';
    F.bx('shiny', col, -1.6, 0, -1.4, 1.6, 2.7, 1.4).bx('shiny', tone(col, 0.75), -1.7, 2.7, -1.5, 1.7, 2.95, 1.5).bx('shiny', '#e8e2d2', -1.62, 0, 1.38, 1.62, 0.25, 1.42);
    F.bx('glow', '#fff1cf', -1.3, 1.05, 1.36, 1.3, 2.25, 1.4).bx('wood', WOODC, -1.45, 0.95, 1.36, 1.45, 1.05, 1.62);
    for (let k = 0; k < 6; k++) F.bx('paint', ['#e8e2d2', '#d84a3a', '#3a6ad8', '#f2c230', '#e8e2d2', '#4aa86a'][k], -1.25 + k * 0.42, 1.06, 1.45, -1.0 + k * 0.42, 1.09, 1.58);
    X.sign(F, p.sign || 'NEWS', col, 0, 2.83, 1.51, 2.6, 0.34);
  },
  table(F) {
    F.add('metal', cyl(0.24, 0.28, 0.04, 14), BLACK, 0, 0.02, 0).add('metal', cyl(0.035, 0.035, 0.74, 8), BLACK, 0, 0.39, 0).add('shiny', cyl(0.42, 0.42, 0.04, 18), '#e8e2d6', 0, 0.76, 0).add('metal', cyl(0.43, 0.43, 0.02, 18), '#8a8a8a', 0, 0.73, 0);
    F.add('shiny', cyl(0.04, 0.035, 0.08, 8), '#f4efe4', 0.12, 0.82, 0.08).add('shiny', cyl(0.06, 0.06, 0.012, 10), '#f4efe4', 0.12, 0.785, 0.08);
    for (const sz of [-1, 1]) {
      const z = sz * 0.72;
      for (const sx of [-0.18, 0.18]) for (const dz of [-0.17, 0.17]) F.add('metal', cyl(0.015, 0.015, 0.45, 5), BLACK, sx, 0.225, z + dz);
      F.bx('wood', '#8a5a3a', -0.21, 0.44, z - 0.2, 0.21, 0.48, z + 0.2);
      F.bx('wood', '#8a5a3a', -0.21, 0.5, z + sz * 0.18, 0.21, 0.88, z + sz * 0.21).rod('metal', BLACK, [-0.18, 0.45, z + sz * 0.19], [-0.18, 0.88, z + sz * 0.2], 0.015).rod('metal', BLACK, [0.18, 0.45, z + sz * 0.19], [0.18, 0.88, z + sz * 0.2], 0.015);
    }
  },
  umbrella(F, p) {
    F.add('metal', cyl(0.025, 0.025, 2.4, 6), '#d8d4c8', 0, 1.2, 0);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; F.add('paint', GEO('umb', () => { const g = new THREE.CylinderGeometry(0.02, 1.35, 0.45, 2, 1, true, 0, Math.PI / 4); return g; }), k % 2 ? (p.col || '#e8e2d2') : (p.col2 || '#7a3a1e'), 0, 2.45, 0, 0, a, 0); }
    F.add('paint', sph(0.05, 6, 4), '#d8d4c8', 0, 2.7, 0);
  },
  picnic(F) {
    F.bx('wood', '#a07548', -1.0, 0.72, -0.4, 1.0, 0.78, 0.4);
    for (const sz of [-0.65, 0.65]) F.bx('wood', '#946a40', -1.0, 0.42, sz - 0.14, 1.0, 0.47, sz + 0.14);
    for (const sx of [-0.75, 0.75]) { F.rod('wood', WOODD, [sx, 0, -0.75], [sx, 0.74, 0.0], 0.04).rod('wood', WOODD, [sx, 0, 0.75], [sx, 0.74, 0.0], 0.04); F.bx('wood', WOODD, sx - 0.04, 0.38, -0.8, sx + 0.04, 0.43, 0.8); }
  },
  notice(F, p, X) {
    for (const sx of [-0.88, 0.88]) F.bx('wood', WOODD, sx - 0.06, 0, -0.06, sx + 0.06, 2.15, 0.06);
    F.bx('wood', '#8a6a48', -0.95, 0.9, -0.05, 0.95, 2.0, 0.05).bx('paint', '#b89a72', -0.85, 0.98, 0.05, 0.85, 1.92, 0.06);
    F.add('wood', box(2.1, 0.05, 0.5), WOODD, 0, 2.18, 0, 0.25, 0, 0);
    const r = X.r;
    for (let k = 0; k < 9; k++) { const w = 0.2 + r() * 0.18, h = 0.24 + r() * 0.16; F.add('paint', box(w, h, 0.005), ['#f4f0e4', '#f8e8a0', '#f4c8d8', '#c8e0f4'][k % 4], -0.62 + (k % 4) * 0.4 + (r() - 0.5) * 0.08, 1.2 + Math.floor(k / 4) * 0.33 + (r() - 0.5) * 0.06, 0.065, 0, 0, (r() - 0.5) * 0.2); }
  },
  flowerbox(F, p, X) {
    F.bx('wood', '#7a5a3a', -1.0, 0, -0.35, 1.0, 0.48, 0.35).bx('paint', '#4a3626', -0.95, 0.48, -0.3, 0.95, 0.5, 0.3);
    flowers(F, X, -0.9, 0.9, -0.25, 0.25, 0.5, 14);
  },
  bed(F, p, X) {
    const w = p.w || 3;
    F.bx('stone', '#a89a88', -w / 2, 0, -0.8, w / 2, 0.3, 0.8).bx('paint', '#4a3626', -w / 2 + 0.1, 0.3, -0.7, w / 2 - 0.1, 0.33, 0.7);
    flowers(F, X, -w / 2 + 0.2, w / 2 - 0.2, -0.6, 0.6, 0.33, Math.round(w * 9));
  },
  bin(F) { F.add('shiny', cyl(0.24, 0.21, 0.85, 12), '#2f5a3a', 0, 0.425, 0).add('shiny', cyl(0.26, 0.26, 0.08, 12), '#24482e', 0, 0.89, 0).add('paint', cyl(0.1, 0.1, 0.02, 10), BLACK, 0, 0.94, 0); },
  bollard(F) { F.add('metal', cyl(0.13, 0.16, 0.65, 10), BLACK, 0, 0.32, 0).add('metal', sph(0.17, 10, 6), BLACK, 0, 0.68, 0, 0, 0, 0, 1, 0.6, 1).add('metal', cyl(0.2, 0.2, 0.06, 10), '#3a3a3a', 0, 0.55, 0); },
  busstop(F, p, X) {
    for (const sx of [-1.82, 1.82]) for (const sz of [-0.72, 0.15]) F.bx('metal', '#3a4a5a', sx - 0.05, 0, sz - 0.05, sx + 0.05, 2.45, sz + 0.05);
    F.bx('metal', '#3a4a5a', -1.95, 2.45, -0.85, 1.95, 2.55, 0.35);
    F.bx('glass', '#b8d8e8', -1.8, 0.15, -0.74, 1.8, 2.4, -0.7).bx('glass', '#b8d8e8', -1.84, 0.15, -0.7, -1.8, 2.4, 0.12).bx('glass', '#b8d8e8', 1.8, 0.15, -0.7, 1.84, 2.4, 0.12);
    F.bx('metal', '#3a4a5a', -1.2, 0.42, -0.6, 1.2, 0.48, -0.2).bx('metal', '#3a4a5a', -1.0, 0, -0.45, -0.95, 0.42, -0.35).bx('metal', '#3a4a5a', 0.95, 0, -0.45, 1.0, 0.42, -0.35);
    F.add('metal', cyl(0.04, 0.04, 2.6, 6), '#3a4a5a', 1.75, 1.3, 0.75);
    F.add('paint', cyl(0.22, 0.22, 0.04, 16), '#2a6ab8', 1.75, 2.45, 0.75, Math.PI / 2).add('paint', cyl(0.17, 0.17, 0.045, 16), '#f4f0e4', 1.75, 2.45, 0.75, Math.PI / 2);
    F.bx('paint', '#f4f0e4', 1.6, 1.2, 0.79, 1.9, 1.75, 0.81);
    X.sign(F, 'BUS', '#2a6ab8', 0, 2.5, 0.36, 1.2, 0.2);
  },
  crates(F, p, X) {
    const h = p.h || 1.3, n = Math.round(h / 1.3);
    for (let k = 0; k < n; k++) crate(F, 0, k * 1.3, 0, 1.3, k * 0.3 + p.x);
    if (n === 1 && X.theme === 'sunny' && X.map === 'harbour') for (let k = 0; k < 6; k++) F.add('shiny', sph(0.08, 8, 5), '#b8c4cc', -0.4 + (k % 3) * 0.4, 1.33, -0.2 + Math.floor(k / 3) * 0.35, 0, k, 0, 2.2, 0.6, 0.8);
  },
  barrels(F) { for (const sx of [-0.38, 0.38]) barrel(F, sx, 0, 0); },
  rope(F) { for (let k = 0; k < 5; k++) F.add('paint', tor(0.36 - k * 0.025, 0.05, 6, 20), '#c8b080', 0, 0.05 + k * 0.07, 0, Math.PI / 2); F.add('paint', cyl(0.25, 0.25, 0.02, 12), '#8a7a5a', 0, 0.36, 0); },
  netrack(F, p, X) {
    for (const sx of [-1.25, 0, 1.25]) F.bx('wood', WOODD, sx - 0.06, 0, -0.06, sx + 0.06, 1.95, 0.06);
    F.bx('wood', WOODD, -1.32, 1.85, -0.07, 1.32, 1.95, 0.07);
    F.add('net', box(2.4, 1.5, 0.02), '#4a6a5a', 0, 1.1, 0.04);
    const r = X.r;
    for (let k = 0; k < 10; k++) F.add('shiny', sph(0.07, 8, 6), k % 3 ? '#f2843a' : '#f4f0e4', -1.1 + k * 0.24, 1.8 - r() * 0.15, 0.08);
  },
  telescope(F) {
    F.add('metal', cyl(0.18, 0.22, 0.12, 10), '#3a6a5a', 0, 0.06, 0).add('metal', cyl(0.06, 0.08, 1.05, 8), '#3a6a5a', 0, 0.6, 0);
    F.add('shiny', box(0.34, 0.22, 0.3), '#3a8a6a', 0, 1.2, 0, -0.15).add('metal', cyl(0.06, 0.07, 0.2, 10), '#2a2a2a', -0.08, 1.24, -0.2, Math.PI / 2 - 0.15).add('metal', cyl(0.06, 0.07, 0.2, 10), '#2a2a2a', 0.08, 1.24, -0.2, Math.PI / 2 - 0.15);
    F.add('metal', cyl(0.035, 0.03, 0.08, 8), BLACK, -0.07, 1.25, 0.17, Math.PI / 2).add('metal', cyl(0.035, 0.03, 0.08, 8), BLACK, 0.07, 1.25, 0.17, Math.PI / 2);
  },
  crane(F) {
    const col = '#e0a52a';
    for (const sx of [-1.0, 1.0]) for (const sz of [-1.0, 1.0]) F.bx('metal', col, sx - 0.1, 0, sz - 0.1, sx + 0.1, 8.6, sz + 0.1);
    for (let y = 0.5; y < 8.6; y += 1.2) for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) { F.rod('metal', col, [a[0], y, a[1]], [b[0], y + 1.2, b[1]], 0.04); F.rod('metal', col, [a[0], y, a[1]], [b[0], y, b[1]], 0.05); }
    F.bx('stone', '#8a8a86', -1.3, 0, -1.3, 1.3, 0.3, 1.3);
  },
  statue(F) {
    F.bx('stone', '#c8c0b0', -0.9, 0, -0.9, 0.9, 0.3, 0.9).bx('stone', '#d4ccbc', -0.7, 0.3, -0.7, 0.7, 1.7, 0.7).bx('stone', '#c8c0b0', -0.82, 1.7, -0.82, 0.82, 1.85, 0.82);
    F.bx('metal', BRASS, -0.4, 1.0, 0.71, 0.4, 1.25, 0.72);
    // a bronze figure: a person holding up a lantern
    const B = '#7a5a2e', y0 = 1.85;
    F.add('metal', box(0.5, 0.08, 0.4), B, 0, y0 + 0.04, 0);
    F.rod('metal', B, [-0.1, y0, 0], [-0.12, y0 + 0.85, 0.02], 0.08).rod('metal', B, [0.1, y0, 0.05], [0.12, y0 + 0.85, 0.0], 0.08);
    F.add('metal', cyl(0.2, 0.16, 0.65, 10), B, 0, y0 + 1.15, 0).add('metal', cyl(0.3, 0.2, 0.5, 10), B, 0, y0 + 0.75, 0);
    F.add('metal', sph(0.13, 12, 9), B, 0, y0 + 1.66, 0.02);
    F.rod('metal', B, [-0.22, y0 + 1.4, 0], [-0.3, y0 + 0.95, 0.12], 0.05).rod('metal', B, [0.22, y0 + 1.4, 0], [0.38, y0 + 1.85, 0.1], 0.05).rod('metal', B, [0.38, y0 + 1.85, 0.1], [0.42, y0 + 2.25, 0.05], 0.045);
    F.add('metal', cyl(0.08, 0.06, 0.18, 6), B, 0.42, y0 + 2.4, 0.05).add('metal', cone(0.09, 0.1, 6), B, 0.42, y0 + 2.54, 0.05);
  },
  swings(F, p, X) {
    for (const sx of [-2.15, 2.15]) { F.rod('metal', '#c8402e', [sx, 0, -0.5], [sx, 2.55, 0], 0.06).rod('metal', '#c8402e', [sx, 0, 0.5], [sx, 2.55, 0], 0.06); }
    F.rod('metal', '#c8402e', [-2.2, 2.55, 0], [2.2, 2.55, 0], 0.07);
    X.swings.push({ F, x: p.x, z: p.z, rot: p.rot, seats: [-0.9, 0.9] });
  },
  slide(F) {
    F.rod('metal', '#3a7ac8', [-0.45, 0, -2.0], [-0.45, 2.0, -1.4], 0.04).rod('metal', '#3a7ac8', [0.45, 0, -2.0], [0.45, 2.0, -1.4], 0.04);
    for (let k = 0; k < 6; k++) F.rod('metal', '#d8d8d8', [-0.45, 0.3 + k * 0.3, -1.9 + k * 0.09], [0.45, 0.3 + k * 0.3, -1.9 + k * 0.09], 0.025);
    F.bx('wood', '#e0a52a', -0.55, 1.95, -1.45, 0.55, 2.05, -0.8);
    for (const sx of [-0.5, 0.5]) for (const sz of [-1.4, -0.85]) F.bx('metal', '#3a7ac8', sx - 0.03, 0, sz - 0.03, sx + 0.03, 2.6, sz + 0.03);
    F.add('shiny', box(0.7, 0.05, 3.2), '#e8402e', 0, 1.0, 0.65, -0.68).add('shiny', box(0.05, 0.22, 3.2), '#e8402e', -0.36, 1.1, 0.65, -0.68).add('shiny', box(0.05, 0.22, 3.2), '#e8402e', 0.36, 1.1, 0.65, -0.68);
  },
  chalet(F, p, X) {
    const col = p.col || '#c8402e';
    F.bx('logs', '#8a5a3a', -2.0, 0, -1.6, 2.0, 2.6, 1.3).bx('wood', '#6a4a2c', -1.9, 0.95, 1.3, 1.9, 1.05, 1.7);
    F.bx('glow', '#ffd9a0', -1.6, 1.08, 1.28, 1.6, 2.3, 1.31);
    for (const sx of [-1.95, 1.95]) F.bx('wood', '#4a3020', sx - 0.08, 0, 1.25, sx + 0.08, 2.65, 1.4);
    // a pitched roof with snow and a coloured trim
    for (const s of [-1, 1]) { F.add('wood', box(2.4, 0.12, 3.9), '#4a3020', s * 1.05, 3.05, -0.1, 0, 0, s * -0.55); F.add('paint', box(2.25, 0.12, 3.95), '#f4f8fc', s * 1.0, 3.17, -0.1, 0, 0, s * -0.55); }
    F.add('paint', box(4.3, 0.12, 0.08), col, 0, 2.6, 1.78).add('paint', box(0.1, 0.5, 0.1), col, 0, 3.4, 1.82);
    for (let k = 0; k < 9; k++) F.add('glow', sph(0.045, 6, 4), ['#ffd040', '#ff5a40', '#60d0ff', '#80ff80'][k % 4], -1.8 + k * 0.45, 2.55 - Math.sin(k / 8 * Math.PI) * 0.12, 1.8);
    const r = X.r;
    for (let k = 0; k < 7; k++) F.add('shiny', box(0.25 + r() * 0.15, 0.2 + r() * 0.15, 0.25), ['#c8402e', '#2e7a4a', '#f2c230', '#2e5aa8', '#f4f0e4'][k % 5], -1.5 + k * 0.5, 1.18, 1.45);
  },
  snowman(F) {
    F.add('paint', sph(0.5, 14, 10), '#f4f8fc', 0, 0.45, 0).add('paint', sph(0.36, 14, 10), '#f4f8fc', 0, 1.08, 0).add('paint', sph(0.26, 14, 10), '#f4f8fc', 0, 1.55, 0);
    for (const ex of [-0.09, 0.09]) F.add('paint', sph(0.03, 6, 4), BLACK, ex, 1.6, 0.23);
    F.add('paint', cone(0.035, 0.22, 7), '#f2843a', 0, 1.54, 0.33, Math.PI / 2);
    for (let k = 0; k < 3; k++) F.add('paint', sph(0.035, 6, 4), BLACK, 0, 0.95 + k * 0.14, 0.34 - Math.abs(k - 1) * 0.02);
    F.add('paint', tor(0.25, 0.06, 6, 14), '#c8282a', 0, 1.33, 0, Math.PI / 2).add('paint', box(0.1, 0.32, 0.05), '#c8282a', 0.15, 1.18, 0.22, 0, 0, 0.2);
    F.add('paint', cyl(0.17, 0.17, 0.25, 12), BLACK, 0, 1.86, 0).add('paint', cyl(0.27, 0.27, 0.03, 14), BLACK, 0, 1.74, 0);
    F.rod('wood', '#5a3a22', [0.3, 1.15, 0], [0.75, 1.45, 0.05], 0.02).rod('wood', '#5a3a22', [-0.3, 1.15, 0], [-0.72, 1.4, -0.05], 0.02);
  },
  logs(F) { F.add('wood', cyl(0.22, 0.24, 2.0, 10), '#6a4a2c', 0, 0.22, 0, 0, 0, Math.PI / 2); F.add('paint', cyl(0.2, 0.2, 2.02, 10), '#c8a070', 0, 0.22, 0, 0, 0, Math.PI / 2, 0.9, 1, 0.9); F.add('paint', box(1.9, 0.04, 0.32), '#f4f8fc', 0, 0.45, 0); },
  sled(F) { for (const sx of [-0.3, 0.3]) { F.bx('metal', '#3a3a3a', sx - 0.02, 0.02, -0.7, sx + 0.02, 0.06, 0.6); F.add('metal', tor(0.12, 0.02, 4, 8, Math.PI / 2), '#3a3a3a', sx, 0.15, 0.6, 0, Math.PI / 2); } F.bx('wood', '#b8402e', -0.35, 0.25, -0.65, 0.35, 0.3, 0.55); for (const sx of [-0.3, 0.3]) for (const sz of [-0.55, 0.45]) F.bx('wood', '#8a3020', sx - 0.03, 0.05, sz - 0.03, sx + 0.03, 0.25, sz + 0.03); },
  ticket(F) {
    F.bx('shiny', '#c83a2a', -0.4, 0, -0.28, 0.4, 1.75, 0.28).bx('shiny', '#2a2a2e', -0.42, 1.7, -0.3, 0.42, 1.8, 0.3);
    F.bx('glow', '#7ac8f0', -0.25, 1.05, 0.27, 0.25, 1.45, 0.29).bx('metal', '#c8c8c8', -0.25, 0.8, 0.27, 0.05, 0.95, 0.3).bx('paint', '#1a1a1a', 0.12, 0.82, 0.27, 0.28, 0.9, 0.3);
    for (let k = 0; k < 6; k++) F.add('shiny', cyl(0.025, 0.025, 0.02, 8), '#e8e2d2', -0.2 + (k % 3) * 0.08, 0.55 + Math.floor(k / 3) * 0.08, 0.29, Math.PI / 2);
    F.bx('glow', '#f4f0e4', -0.38, 1.82, 0.0, 0.38, 2.0, 0.02);
  },
  phone(F) {
    F.bx('shiny', '#2a5a8a', -0.42, 0.9, -0.22, 0.42, 2.1, -0.18).bx('shiny', '#2a5a8a', -0.42, 2.05, -0.22, 0.42, 2.1, 0.22);
    for (const sx of [-0.4, 0.4]) F.bx('glass', '#b8d8e8', sx - 0.02, 1.0, -0.2, sx + 0.02, 2.05, 0.2);
    F.bx('metal', '#3a3a3a', -0.15, 1.3, -0.18, 0.15, 1.7, -0.08).add('metal', box(0.05, 0.22, 0.05), BLACK, -0.12, 1.55, -0.04);
  },
  mapstand(F, p, X) {
    for (const sx of [-0.7, 0.7]) F.bx('metal', '#2a3a4a', sx - 0.05, 0, -0.05, sx + 0.05, 2.1, 0.05);
    F.bx('metal', '#2a3a4a', -0.75, 0.9, -0.08, 0.75, 2.05, 0.06);
    X.picture(F, X.mapTex(), 0, 1.47, 0.07, 1.36, 1.05);
  },
  trolley(F) {
    F.bx('metal', '#8a8a8a', -0.45, 0.25, -0.85, 0.45, 0.3, 0.85).rod('metal', '#8a8a8a', [-0.4, 0.3, -0.85], [-0.4, 1.05, -0.95], 0.025).rod('metal', '#8a8a8a', [0.4, 0.3, -0.85], [0.4, 1.05, -0.95], 0.025).rod('metal', '#8a8a8a', [-0.4, 1.05, -0.95], [0.4, 1.05, -0.95], 0.025);
    for (const sx of [-0.35, 0.35]) for (const sz of [-0.7, 0.7]) F.add('metal', cyl(0.1, 0.1, 0.06, 10), BLACK, sx, 0.11, sz, 0, 0, Math.PI / 2);
    F.bx('shiny', '#3a5a8a', -0.4, 0.3, -0.7, 0.4, 0.75, 0.05).bx('shiny', '#a83a3a', -0.35, 0.3, 0.1, 0.35, 0.65, 0.75).bx('shiny', '#d8b060', -0.3, 0.75, -0.6, 0.3, 1.0, -0.05);
  },
  pillar(F, p, X) {
    F.bx('stone', '#c8c0b0', -0.55, 0, -0.55, 0.55, 0.6, 0.55).add('metal', cyl(0.32, 0.36, 12.0, 16), '#4a5a5a', 0, 6.6, 0);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; F.add('metal', box(0.05, 11.8, 0.05), '#3a4848', Math.sin(a) * 0.34, 6.6, Math.cos(a) * 0.34, 0, a); }
    F.add('metal', cyl(0.62, 0.34, 0.8, 16), '#4a5a5a', 0, 13.0, 0).add('metal', tor(0.36, 0.05, 6, 16), BRASS, 0, 1.2, 0, Math.PI / 2);
  },
  clock(F, p, X) {
    F.bx('stone', '#c8c0b0', -1.6, 0, -1.6, 1.6, 0.4, 1.6).add('metal', cyl(0.8, 1.1, 2.4, 8), '#3a4a4a', 0, 1.6, 0).add('metal', cyl(0.9, 0.9, 0.12, 8), BRASS, 0, 2.85, 0);
    F.bx('metal', '#3a4a4a', -0.75, 2.9, -0.75, 0.75, 4.4, 0.75).add('metal', cone(1.05, 0.9, 4), '#2a3a3a', 0, 4.85, 0, 0, Math.PI / 4).add('metal', sph(0.12, 8, 6), BRASS, 0, 5.35, 0);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; X.clockAt(F, Math.sin(a) * 0.77, 3.65, Math.cos(a) * 0.77, 0.6, a); }
  },
  hedge(F, p, X) {
    const w = p.w || 4, r = X.r;
    F.bx('leaf', '#3f6e30', -w / 2, 0, -0.45, w / 2, 1.3, 0.45);
    for (let k = 0; k < w * 3; k++) F.add('leaf', ico(0.32, 0), C('#4a7d36').multiplyScalar(0.8 + r() * 0.35), -w / 2 + 0.2 + r() * (w - 0.4), 0.4 + r() * 0.95, (r() < 0.5 ? -1 : 1) * 0.42, r() * 3, r() * 3, 0);
  },
  boat() {},
  pigeons() {},
  well(F) { F.add('stone', cyl(0.9, 0.95, 0.9, 14), STONEC, 0, 0.45, 0).add('paint', cyl(0.72, 0.72, 0.02, 14), '#1a2a3a', 0, 0.8, 0); },
  fishstall(F, p, X) {
    F.bx('wood', '#e8e2d6', -1.6, 0, -0.8, 1.6, 0.95, 0.8).bx('shiny', '#d8e8f0', -1.55, 0.95, -0.7, 1.55, 1.05, 0.75);
    for (let k = 0; k < 7; k++) for (let j = 0; j < 2; j++) F.add('shiny', sph(0.1, 8, 5), j ? '#c8d0d8' : '#d89a8a', -1.3 + k * 0.42, 1.1, -0.2 + j * 0.45, 0, 0.3 * (k % 2), 0, 2.4, 0.55, 0.9);
    for (const sx of [-1.55, 1.55]) F.bx('wood', '#e8e2d6', sx - 0.05, 0, -0.75, sx + 0.05, 2.4, -0.65);
    for (let k = 0; k < 8; k++) F.add('paint', box(0.4, 0.03, 1.8), k % 2 ? '#f4f0e4' : '#2a6ab8', -1.6 + 0.2 + k * 0.4, 2.4, 0.15, 0.25, 0, 0);
    F.add('metal', cyl(0.12, 0.12, 0.05, 12), '#c8c8c8', 1.2, 1.25, 0.4).add('metal', box(0.04, 0.25, 0.04), '#c8c8c8', 1.2, 1.15, 0.4);
  },
};
function flowers(F, X, x0, x1, z0, z1, y, n) {
  const r = X.r;
  for (let k = 0; k < n; k++) {
    const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0), h = 0.12 + r() * 0.15;
    F.add('leaf', ico(0.09 + r() * 0.05, 0), '#4a8a3a', x, y + 0.06, z, r() * 3, r() * 3);
    F.add('paint', ico(0.055, 0), FLOWERS[(r() * FLOWERS.length) | 0], x + (r() - 0.5) * 0.06, y + h, z + (r() - 0.5) * 0.06, r() * 3, r() * 3);
  }
}
function crate(F, x, y, z, s, seed) {
  const c = mixc('#b08a58', '#8a6a42', (Math.sin(seed * 12.9) + 1) / 2);
  F.bx('wood', c, x - s / 2 + 0.03, y, z - s / 2 + 0.03, x + s / 2 - 0.03, y + s - 0.02, z + s / 2 - 0.03);
  const d = tone(c.getHexString ? `#${c.getHexString()}` : c, 0.72), e = 0.07;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) F.bx('wood', d, x + sx * s / 2 - e, y, z + sz * s / 2 - e, x + sx * s / 2 + e, y + s, z + sz * s / 2 + e);
  for (const yy of [y, y + s - 0.1]) { F.bx('wood', d, x - s / 2, yy, z - s / 2 - 0.01, x + s / 2, yy + 0.1, z - s / 2 + 0.04); F.bx('wood', d, x - s / 2, yy, z + s / 2 - 0.04, x + s / 2, yy + 0.1, z + s / 2 + 0.01); F.bx('wood', d, x - s / 2 - 0.01, yy, z - s / 2, x - s / 2 + 0.04, yy + 0.1, z + s / 2); F.bx('wood', d, x + s / 2 - 0.04, yy, z - s / 2, x + s / 2 + 0.01, yy + 0.1, z + s / 2); }
  F.rod('wood', d, [x - s / 2 + 0.05, y + 0.1, z + s / 2 + 0.01], [x + s / 2 - 0.05, y + s - 0.1, z + s / 2 + 0.01], 0.035);
}
function barrel(F, x, y, z) {
  const b = lathe('barrel', [[0, 0], [0.3, 0], [0.36, 0.25], [0.38, 0.5], [0.36, 0.75], [0.3, 1.0], [0, 1.0]], 14);
  F.add('wood', b, '#8a5a32', x, y, z);
  for (const h of [0.12, 0.38, 0.62, 0.88]) F.add('metal', tor(h === 0.38 || h === 0.62 ? 0.383 : 0.345, 0.018, 4, 18), '#3a3a3a', x, y + h, z, Math.PI / 2);
}

// ---------- buildings round the edge ----------
const SHUTTERS = ['#2f5a3a', '#3a5a7a', '#7a3a2e', '#5a4a3a', '#2e4a5a', '#6a6a3a'];
const ROOFS = ['#b8583a', '#a8503a', '#c06a48', '#9a4a34', '#b46040'];
// a roof shape: a triangle (z −d/2…d/2, peak h) pulled along x (−w/2…w/2), sides open
function prismGeo(w, d, h, over = 0) {
  const x0 = -w / 2 - over, x1 = w / 2 + over, z0 = -d / 2 - over, z1 = d / 2 + over;
  const g = new THREE.BufferGeometry();
  const p = [], n = [];
  const quad = (a, b, c, e, nn) => { for (const v of [a, b, c, a, c, e]) { p.push(...v); n.push(...nn); } };
  const s = Math.hypot(h, d / 2), ny = (d / 2) / s, nz = h / s;
  quad([x0, 0, z1], [x1, 0, z1], [x1, h, 0], [x0, h, 0], [0, ny, nz]);
  quad([x1, 0, z0], [x0, 0, z0], [x0, h, 0], [x1, h, 0], [0, ny, -nz]);
  quad([x0, -0.001, z0], [x1, -0.001, z0], [x1, -0.001, z1], [x0, -0.001, z1], [0, -1, 0]);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  return g;
}
// the two triangular ends of a roof
function gableGeo(d, h) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, d / 2, 0, h, 0, 0, 0, -d / 2], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0, 1, 0, 0], 3));
  return g;
}
function building(B, bd, X) {
  const { x0, z0, x1, z1, h, face, style, col, shop } = bd;
  const ew = face === 'n' || face === 's', w = ew ? x1 - x0 : z1 - z0, d = ew ? z1 - z0 : x1 - x0;
  const rot = face === 's' ? 0 : face === 'n' ? Math.PI : face === 'e' ? Math.PI / 2 : -Math.PI / 2;
  const F = new Frame(B, (x0 + x1) / 2, 0, (z0 + z1) / 2, rot);
  const r = X.r, fz = d / 2;
  const wallB = style === 'warehouse' ? 'brick' : style === 'lodge' ? 'logs' : style === 'hall' || style === 'tower' ? 'stone' : 'plaster';
  F.bx(wallB, col, -w / 2, 0, -d / 2, w / 2, h, d / 2);
  const trim = style === 'lodge' ? '#4a3020' : style === 'warehouse' ? '#d8cfc0' : '#f2ece0';
  const shut = SHUTTERS[(r() * SHUTTERS.length) | 0];
  // the ground floor: a shop front or a door between windows
  const gf = style === 'warehouse' ? 4.2 : 3.6;
  F.bx('stone', style === 'lodge' ? '#6a6460' : '#9a948a', -w / 2, 0, fz - 0.02, w / 2, 0.55, fz + 0.06);
  const win = (cx, y, ww, hh, sh = true, lit = false) => {
    F.bx('paint', trim, cx - ww / 2 - 0.09, y - 0.09, fz, cx + ww / 2 + 0.09, y + hh + 0.09, fz + 0.06);
    F.bx(lit ? 'glow' : 'glass', lit ? '#ffd9a0' : '#3a4a58', cx - ww / 2, y, fz + 0.01, cx + ww / 2, y + hh, fz + 0.065);
    F.bx('paint', trim, cx - 0.03, y, fz + 0.06, cx + 0.03, y + hh, fz + 0.09).bx('paint', trim, cx - ww / 2, y + hh * 0.62, fz + 0.06, cx + ww / 2, y + hh * 0.62 + 0.05, fz + 0.09);
    if (!lit && r() < 0.45) F.bx('paint', ['#e8dcc0', '#c8a8a0', '#b8c8d8', '#f0f0e8'][(r() * 4) | 0], cx - ww / 2 + 0.02, y + hh * 0.35, fz + 0.005, cx - ww / 2 + ww * 0.3, y + hh - 0.02, fz + 0.012);
    F.bx('stone', '#d8d0c0', cx - ww / 2 - 0.15, y - 0.16, fz, cx + ww / 2 + 0.15, y - 0.08, fz + 0.16);
    if (sh) for (const s of [-1, 1]) { F.bx('paint', shut, cx + s * (ww / 2 + 0.06), y - 0.02, fz + 0.06, cx + s * (ww / 2 + 0.06 + ww * 0.48), y + hh + 0.02, fz + 0.1); for (let k = 1; k < 6; k++) F.bx('paint', tone(shut, 0.75), cx + s * (ww / 2 + 0.1), y + k * hh / 6, fz + 0.1, cx + s * (ww / 2 + 0.02 + ww * 0.48), y + k * hh / 6 + 0.02, fz + 0.11); }
    if (style === 'lodge' && r() < 0.7) { F.bx('wood', '#5a3a22', cx - ww / 2 - 0.1, y - 0.42, fz, cx + ww / 2 + 0.1, y - 0.16, fz + 0.28); for (let k = 0; k < 5; k++) F.add('leaf', ico(0.12, 0), '#2e5a3a', cx - ww / 2 + k * ww / 4, y - 0.1, fz + 0.15); }
  };
  const bays = Math.max(2, Math.round(w / (style === 'hall' || style === 'tower' ? 2.8 : 2.4)));
  const bw = w / bays;
  if (shop) {
    const sw = Math.min(w - 1.6, 6.5);
    F.bx('paint', shop.col, -sw / 2 - 0.25, 0.55, fz, sw / 2 + 0.25, 3.35, fz + 0.12);
    F.bx('glass', '#2e3e4a', -sw / 2, 0.75, fz + 0.1, sw / 2 - 1.3, 2.6, fz + 0.14);
    F.bx('wood', tone(shop.col, 0.7), sw / 2 - 1.15, 0.55, fz + 0.1, sw / 2 - 0.15, 2.65, fz + 0.15).bx('glass', '#2e3e4a', sw / 2 - 1.0, 1.5, fz + 0.15, sw / 2 - 0.3, 2.45, fz + 0.16);
    X.sign(F, shop.name, shop.col, 0, 3.0, fz + 0.13, sw - 0.3, 0.55);
    if (style !== 'warehouse') {
      const n = Math.max(4, Math.round(sw / 0.5));
      for (let k = 0; k < n; k++) F.add('paint', box(sw / n, 0.03, 1.2), k % 2 ? '#f4efe4' : shop.col, -sw / 2 + (k + 0.5) * sw / n, 3.45, fz + 0.62, 0.42, 0, 0);
      for (let k = 0; k < n; k++) F.add('paint', box(sw / n, 0.2, 0.02), k % 2 ? '#f4efe4' : shop.col, -sw / 2 + (k + 0.5) * sw / n, 3.12, fz + 1.17);
    }
    // windows either side of the shop
    for (let k = 0; k < bays; k++) { const cx = -w / 2 + (k + 0.5) * bw; if (Math.abs(cx) < sw / 2 + 0.7) continue; win(cx, 1.1, Math.min(1.0, bw * 0.45), 1.6, false); }
  } else if (style === 'warehouse') {
    for (let k = 0; k < bays; k++) {
      const cx = -w / 2 + (k + 0.5) * bw;
      if (k % 2 === 0) { F.bx('wood', '#5a4030', cx - 1.0, 0.0, fz, cx + 1.0, 3.2, fz + 0.08); for (let j = 0; j < 6; j++) F.bx('wood', '#4a3424', cx - 1.0 + j * 0.4, 0, fz + 0.08, cx - 0.98 + j * 0.4, 3.2, fz + 0.1); F.rod('wood', '#4a3424', [cx - 0.95, 0.1, fz + 0.1], [cx + 0.95, 3.1, fz + 0.1], 0.04); F.bx('stone', '#b8b0a0', cx - 1.15, 3.2, fz, cx + 1.15, 3.45, fz + 0.12); }
      else win(cx, 1.4, 0.9, 1.4, false);
    }
  } else {
    const dx = (((bays / 2) | 0) + 0.5) * bw - w / 2;
    F.bx('wood', style === 'lodge' ? '#5a3a22' : tone(shut, 0.9), dx - 0.6, 0.55, fz + 0.02, dx + 0.6, 2.85, fz + 0.1).bx('paint', trim, dx - 0.72, 0.55, fz, dx + 0.72, 3.0, fz + 0.06);
    F.bx('glass', '#2e3e4a', dx - 0.4, 2.0, fz + 0.1, dx + 0.4, 2.6, fz + 0.11).add('metal', sph(0.04, 6, 4), BRASS, dx + 0.4, 1.6, fz + 0.12);
    F.bx('stone', '#a8a094', dx - 0.85, 0, fz, dx + 0.85, 0.16, fz + 0.45);
    for (let k = 0; k < bays; k++) { const cx = -w / 2 + (k + 0.5) * bw; if (Math.abs(cx - dx) < 0.9) continue; win(cx, 1.1, Math.min(1.05, bw * 0.45), 1.6, style === 'town' && r() < 0.6, style === 'lodge'); }
  }
  // the floors above
  const top = style === 'warehouse' ? h - 0.6 : h - 0.5;
  for (let y = gf + 0.6, f = 1; y + 1.8 < top; y += 3.1, f++) {
    F.bx('paint', trim, -w / 2, y - 0.45, fz, w / 2, y - 0.3, fz + 0.1);
    const tall = style === 'hall' || style === 'tower';
    const balcony = style === 'town' && f === 1 && r() < 0.5, lodgeB = style === 'lodge' && f === 1;
    for (let k = 0; k < bays; k++) {
      const cx = -w / 2 + (k + 0.5) * bw;
      if (tall) {
        F.bx('glass', '#344452', cx - 0.55, y, fz + 0.02, cx + 0.55, y + 2.0, fz + 0.04).add('glass', cyl(0.55, 0.55, 0.02, 14, false), '#344452', cx, y + 2.0, fz + 0.03, Math.PI / 2, 0, 0, 1, 1, 1);
        F.bx('stone', '#e8e0d0', cx - 0.7, y - 0.15, fz, cx + 0.7, y - 0.05, fz + 0.12);
        if (k > 0) F.bx('stone', '#d8d0c0', cx - bw / 2 - 0.2, 0.55, fz, cx - bw / 2 + 0.2, top, fz + 0.14);
      } else {
        win(cx, y, Math.min(style === 'warehouse' ? 0.9 : 1.0, bw * 0.42), style === 'warehouse' ? 1.3 : 1.65, style === 'town' && (k + f) % 3 !== 0, style === 'lodge' && r() < 0.4);
        if (balcony && (k === 0 || k === bays - 1 || bays < 4)) { F.bx('stone', '#d8d0c0', cx - 0.8, y - 0.2, fz, cx + 0.8, y - 0.05, fz + 0.75); for (let j = 0; j <= 8; j++) F.bx('metal', BLACK, cx - 0.78 + j * 0.195, y - 0.05, fz + 0.7, cx - 0.76 + j * 0.195, y + 0.85, fz + 0.72); F.bx('metal', BLACK, cx - 0.8, y + 0.85, fz + 0.66, cx + 0.8, y + 0.9, fz + 0.75); for (let j = 0; j < 4; j++) F.add('leaf', ico(0.12, 0), '#4a8a3a', cx - 0.5 + j * 0.33, y + 0.05, fz + 0.5); }
      }
    }
    if (lodgeB) {
      F.bx('wood', '#6a4428', -w / 2 + 0.3, y - 0.35, fz, w / 2 - 0.3, y - 0.2, fz + 1.1);
      for (let x = -w / 2 + 0.35; x < w / 2 - 0.3; x += 0.25) F.bx('wood', '#5a3a22', x, y - 0.2, fz + 1.02, x + 0.08, y + 0.75, fz + 1.08);
      F.bx('wood', '#5a3a22', -w / 2 + 0.3, y + 0.72, fz + 0.98, w / 2 - 0.3, y + 0.8, fz + 1.1);
      F.bx('paint', '#f4f8fc', -w / 2 + 0.3, y + 0.8, fz + 0.98, w / 2 - 0.3, y + 0.86, fz + 1.1);
    }
  }
  // the top: a cornice and a roof (pitched / flat with a balustrade / a pointed tower roof)
  F.bx(style === 'lodge' ? 'wood' : 'stone', style === 'lodge' ? '#4a3020' : '#ece4d4', -w / 2 - 0.05, h - 0.35, fz - 0.1, w / 2 + 0.05, h, fz + 0.28);
  if (style === 'hall') {
    F.bx('stone', '#d8d0c0', -w / 2, h, -d / 2, w / 2, h + 0.15, d / 2);
    for (let x = -w / 2 + 0.3; x < w / 2 - 0.2; x += 0.42) F.add('stone', cyl(0.09, 0.11, 0.65, 8), '#e8e0d0', x, h + 0.47, fz + 0.1);
    F.bx('stone', '#e8e0d0', -w / 2, h + 0.8, fz - 0.05, w / 2, h + 0.95, fz + 0.25);
    F.add('metal', cyl(0.035, 0.035, 3, 6), '#d8d8d8', 0, h + 2.4, fz - 1.5); X.flagAt(F, 0.02, h + 3.55, fz - 1.5, '#c8402e');
  } else if (style === 'tower') {
    F.bx('stone', '#d8d0c0', -w / 2, h, -d / 2, w / 2, h + 0.3, d / 2);
    const tw = Math.min(w, d) * 0.6;
    F.bx('stone', col, -tw / 2, h + 0.3, -tw / 2 + fz - d / 2 + 1, tw / 2, h + 5.5, tw / 2 + fz - d / 2 + 1);
    const cz = tw / 2 + fz - d / 2 + 1;
    F.add('metal', cone(tw * 0.78, 4.5, 4), '#4a6a6a', 0, h + 7.75, fz - d / 2 + 1, 0, Math.PI / 4).add('metal', sph(0.18, 8, 6), BRASS, 0, h + 10.1, fz - d / 2 + 1);
    X.clockAt(F, 0, h + 3.4, cz + 0.02, tw * 0.32, 0);
  } else if (style === 'warehouse') {
    const rh = d * 0.22;
    F.add('sheet', prismGeo(w, d, rh, 0.25), mixc(col, '#6a6a6a', 0.55), 0, h, 0);
    F.add(wallB, gableGeo(d, rh), col, w / 2, h, 0).add(wallB, gableGeo(d, rh), col, -w / 2, h, 0, 0, Math.PI, 0);
    F.bx('wood', '#4a3424', -0.12, h - 1.1, fz, 0.12, h - 0.9, fz + 1.4);
  } else {
    const rh = d * (style === 'lodge' ? 0.55 : 0.36), roofC = style === 'lodge' ? '#4a3a32' : ROOFS[(r() * ROOFS.length) | 0];
    F.add('tiles', prismGeo(w, d, rh, style === 'lodge' ? 0.6 : 0.3), roofC, 0, h, 0);
    if (style === 'lodge' || X.theme === 'winter') F.add('paint', prismGeo(w, d * 0.96, rh * 0.96, 0.5), '#f2f6fa', 0, h + 0.18, 0);
    F.add(wallB, gableGeo(d, rh), col, w / 2, h, 0).add(wallB, gableGeo(d, rh), col, -w / 2, h, 0, 0, Math.PI, 0);
    for (let k = 0; k < 1 + (w > 9 ? 1 : 0); k++) { const cx = -w / 2 + 1.2 + r() * (w - 2.4), cz = -d / 4 + r() * 0.8; F.bx('brick', '#a86a50', cx - 0.35, h + rh * 0.4, cz - 0.3, cx + 0.35, h + rh + 0.8, cz + 0.3).bx('stone', '#8a8078', cx - 0.42, h + rh + 0.8, cz - 0.37, cx + 0.42, h + rh + 0.92, cz + 0.37); }
  }
}

// ---------- the looks of each theme ----------
const THEME = {
  sunny: { sky: ['#4f8fd8', '#a9cdef', '#e8eef0'], fog: '#c9dbe8', fogFar: 230, sun: '#fff1d8', sunI: 2.6, sunDir: [-0.45, 0.82, 0.38], hemi: ['#dcebff', '#8a7a62'], hemiI: 1.05, amb: 0.18, env: { top: '#9cc4f0', mid: '#d8d8d0', low: '#6a6050' } },
  winter: { sky: ['#7a9cc4', '#c8d8e8', '#eef2f6'], fog: '#dce6ef', fogFar: 170, sun: '#ffeedd', sunI: 1.9, sunDir: [-0.55, 0.55, 0.62], hemi: ['#e8f0ff', '#a8b0bc'], hemiI: 1.25, amb: 0.22, env: { top: '#c8d8f0', mid: '#e8ecf0', low: '#b8c0c8' } },
  station: { sky: ['#6a9ad0', '#b8d4ee', '#e8eef0'], fog: '#c8c0b0', fogFar: 200, sun: '#fff0d8', sunI: 2.4, sunDir: [-0.3, 0.86, 0.4], hemi: ['#f4ead8', '#7a6a58'], hemiI: 0.95, amb: 0.24, env: { top: '#c8d8e8', mid: '#c8bca8', low: '#5a5048' } },
};
// which footstep sound a spot has (for the game): the ground of the map, wood on piers / the bridge, ice on the rink
export function hdSurface(map, x, z) {
  for (const p of map.props) {
    if (p.k === 'pier' && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return 'wood';
    if (p.k === 'bridge' && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return 'wood';
    if (p.k === 'rink' && x > p.x0 && x < p.x1 && z > p.z0 && z < p.z1) return 'tile';
    if (p.k === 'gazebo' && Math.hypot(x - p.x, z - p.z) < 3.8) return 'wood';
  }
  if (map.ground === 'grass') return map.paths.some(pa => nearPath(pa, x, z)) ? 'gravel' : 'grass';
  if (map.ground === 'snow') return 'snow';
  if (map.ground === 'terrazzo') return 'tile';
  return 'hard';
}
function nearPath(pa, x, z) {
  for (let i = 0; i + 1 < pa.pts.length; i++) {
    const [ax, az] = pa.pts[i], [bx, bz] = pa.pts[i + 1], dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    if (Math.hypot(ax + dx * t - x, az + dz * t - z) < pa.w / 2) return true;
  }
  return false;
}
// rounds a polygon's corners off (Chaikin)
function smoothLoop(pts, n = 3) {
  let p = pts;
  for (let k = 0; k < n; k++) { const q = []; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } p = q; }
  return p;
}
// moving water: a normal map of soft waves, drawn once
let waterN = null;
function waterNormals() {
  if (waterN) return waterN;
  const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'), img = g.createImageData(S, S), H = new Float32Array(S * S);
  const r = rnd(42), waves = [];
  for (let k = 0; k < 14; k++) waves.push([(1 + (r() * 6 | 0)) * (r() < 0.5 ? -1 : 1), (1 + (r() * 6 | 0)) * (r() < 0.5 ? -1 : 1), r() * 6.28, 0.4 + r()]);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let h = 0; for (const [a, b, ph, amp] of waves) h += Math.sin((a * x + b * y) / S * Math.PI * 2 + ph) * amp / Math.hypot(a, b); H[y * S + x] = h; }
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = H[y * S + ((x + 1) % S)] - H[y * S + ((x - 1 + S) % S)], dy = H[((y + 1) % S) * S + x] - H[((y - 1 + S) % S) * S + x];
    const nx = -dx * 2.2, ny = -dy * 2.2, nz = 1, l = Math.hypot(nx, ny, nz), i = (y * S + x) * 4;
    img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  waterN = new THREE.CanvasTexture(c); waterN.wrapS = waterN.wrapT = THREE.RepeatWrapping;
  return waterN;
}

// ---------- the scene ----------
// returns { group, fog, sun, update(dt, t, cam), setGems, gemBurst, addSmoke, setMines, mineBurst, showHint, tracer, poof, dispose }
export function buildHdScene(map, renderer, G, envTex = null) {
  const th = THEME[map.theme] || THEME.sunny;
  const lite = G.textures === 'low', lowRes = lite || G.textures === 'medium';
  const shadows = G.shadows !== 'off';
  const fancy = G.effects !== 'low';
  const detail = G.modelDetail !== 'low';
  const group = new THREE.Group();
  const disposables = [];
  const STD = (o) => lite ? new THREE.MeshLambertMaterial((({ roughness, metalness, envMap, envMapIntensity, normalMap, normalScale, ...rest }) => rest)(o)) : new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  const env = lite ? null : envTex;
  // the buckets (one mesh each)
  const UVM = { wood: 'wood', stone: 'stone', plaster: 'plaster', brick: 'brick', logs: 'logs', tiles: 'tiles', sheet: 'sheet' };
  const buckets = new Map();
  const B = { get(k) { if (!buckets.has(k)) buckets.set(k, new Bucket(UVM[k] ? tex(UVM[k], lowRes)[1] : k === 'net' ? 0.5 : 0)); return buckets.get(k); } };
  const netTex = () => canvasTex((g, S) => { g.clearRect(0, 0, S, S); g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 3; for (let k = 0; k <= S; k += S / 6) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } }, 128, true, 3);
  const MAT = {
    paint: () => STD({ vertexColors: true, roughness: 0.82 }),
    shiny: () => STD({ vertexColors: true, roughness: 0.38, metalness: 0.05, envMap: env, envMapIntensity: 0.6 }),
    metal: () => STD({ vertexColors: true, roughness: 0.42, metalness: 0.65, envMap: env, envMapIntensity: 1 }),
    glow: () => new THREE.MeshBasicMaterial({ vertexColors: true }),
    glass: () => STD({ vertexColors: true, roughness: 0.06, metalness: 0.5, envMap: env, envMapIntensity: 1.3 }),
    clear: () => STD({ vertexColors: true, roughness: 0.05, metalness: 0.2, envMap: env, transparent: true, opacity: 0.28, depthWrite: false }),
    leaf: () => STD({ vertexColors: true, roughness: 0.92, flatShading: true }),
    net: () => STD({ vertexColors: true, map: netTex(), alphaTest: 0.5, side: THREE.DoubleSide }),
  };
  for (const k of Object.keys(UVM)) MAT[k] = () => STD({ vertexColors: true, map: tex(UVM[k], lowRes)[0], roughness: k === 'sheet' ? 0.55 : 0.88, metalness: k === 'sheet' ? 0.25 : 0, envMap: k === 'sheet' ? env : null });
  const add = (o, cast = true, recv = true) => { o.castShadow = shadows && cast; o.receiveShadow = shadows && recv; group.add(o); return o; };

  // the helpers the props use
  const signs = [], clocks = [], flags = [], swings = [];
  const r = rnd(map.id.length * 131 + map.W * 7);
  let mapT = null;
  const X = {
    r, theme: map.theme, map: map.id, night: false, swings,
    sign(F, text, bg, x, y, z, w, h) {
      const t = signTex(text, bg, '#f6eed8', 512, Math.max(64, Math.round(512 * h / w / 16) * 16));
      disposables.push(t);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), STD({ map: t, roughness: 0.6 }));
      m.position.copy(F.world(x, y, z)); m.rotation.y = F.rot;
      add(m, false, true);
    },
    picture(F, t, x, y, z, w, h) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), STD({ map: t, roughness: 0.5 })); m.position.copy(F.world(x, y, z)); m.rotation.y = F.rot; add(m, false, true); },
    mapTex() {
      if (mapT) return mapT;
      mapT = canvasTex((g, S, rr) => {
        g.fillStyle = '#efe8d8'; g.fillRect(0, 0, S, S);
        g.fillStyle = '#bcd6a0'; for (let k = 0; k < 4; k++) g.fillRect(rr() * S, rr() * S, 30 + rr() * 50, 30 + rr() * 50);
        g.fillStyle = '#a8c8e8'; g.beginPath(); g.ellipse(S * 0.7, S * 0.75, 60, 30, 0.4, 0, 7); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = 7; for (let k = 0; k < 7; k++) { g.beginPath(); g.moveTo(0, rr() * S); g.lineTo(S, rr() * S); g.stroke(); g.beginPath(); g.moveTo(rr() * S, 0); g.lineTo(rr() * S, S); g.stroke(); }
        g.fillStyle = '#d8c8a8'; for (let k = 0; k < 30; k++) g.fillRect(rr() * S, rr() * S, 10 + rr() * 22, 10 + rr() * 22);
        g.fillStyle = '#c8402e'; g.beginPath(); g.arc(S / 2, S / 2, 8, 0, 7); g.fill();
        g.fillStyle = '#2a3a4a'; g.font = 'bold 22px sans-serif'; g.fillText('YOU ARE HERE', S / 2 - 70, S / 2 - 16);
      }, 256, false, 9);
      disposables.push(mapT);
      return mapT;
    },
    clockAt(F, x, y, z, rad, a = 0) { clocks.push({ pos: F.world(x, y, z), rot: F.rot + a, r: rad }); },
    flagAt(F, x, y, z, col) { flags.push({ pos: F.world(x, y, z), rot: F.rot, col }); },
  };

  // the ground, and paths on it
  const W = map.W, D = map.D;
  const [gT, gS] = tex(map.ground === 'quay' ? 'quay' : map.ground, lowRes);
  {
    const x0 = -60, x1 = W + 60, z0 = -60, z1 = map.ground === 'quay' ? 32 : map.indoor ? D : D + 60, zz0 = map.indoor ? 8.4 : z0;
    const geo = new THREE.PlaneGeometry(x1 - x0, z1 - zz0);
    geo.rotateX(-Math.PI / 2); geo.translate((x0 + x1) / 2, 0, (zz0 + z1) / 2);
    const uv = geo.attributes.uv, P = geo.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, P.getX(i) / gS, -P.getZ(i) / gS);
    add(new THREE.Mesh(geo, STD({ map: gT, roughness: map.ground === 'snow' ? 0.75 : map.ground === 'terrazzo' ? 0.35 : 0.92, envMap: map.ground === 'terrazzo' ? env : null, envMapIntensity: 0.4 })), false, true);
  }
  const pathTex = map.ground === 'cobbles' ? 'slabs' : map.ground === 'grass' ? 'gravel' : map.ground === 'snow' ? 'trodden' : null;
  if (pathTex) {
    const [pT, pS] = tex(pathTex, lowRes), pb = new Bucket(pS);
    for (const pa of map.paths) {
      for (let i = 0; i + 1 < pa.pts.length; i++) {
        const [ax, az] = pa.pts[i], [bx, bz] = pa.pts[i + 1], l = Math.hypot(bx - ax, bz - az);
        pb.add(GEO('pl', () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), '#ffffff', mat4((ax + bx) / 2, 0, (az + bz) / 2, 0, Math.atan2(bx - ax, bz - az), 0, pa.w, 1, l));
      }
      for (const [x, z] of pa.pts) pb.add(GEO('pc', () => new THREE.CircleGeometry(0.5, 20).rotateX(-Math.PI / 2)), '#ffffff', mat4(x, 0, z, 0, 0, 0, pa.w, 1, pa.w));
    }
    const pm = STD({ map: pT, vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    add(new THREE.Mesh(pb.geometry(), pm), false, true).position.y = 0.006;
  }

  // water
  const waterMats = [];
  const waterMat = (col, opacity = 0.92) => {
    const m = lite ? new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity }) : new THREE.MeshStandardMaterial({ color: col, roughness: 0.07, metalness: 0.1, envMap: env, envMapIntensity: 1.2, normalMap: waterNormals(), normalScale: new THREE.Vector2(0.35, 0.35), transparent: true, opacity });
    if (m.normalMap) { m.normalMap = m.normalMap.clone(); m.normalMap.needsUpdate = true; m.normalMap.repeat.set(1 / 7, 1 / 7); }
    waterMats.push(m);
    return m;
  };
  for (const w of map.water) {
    if (w.sea) {
      const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0), waterMat('#2a6a82', 0.97)), false, true);
      m.rotation.x = -Math.PI / 2; m.position.set((w.x0 + w.x1) / 2, -0.7, (w.z0 + w.z1) / 2);
      const bed = add(new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0), STD({ color: '#1e3a3e' })), false, false);
      bed.rotation.x = -Math.PI / 2; bed.position.set((w.x0 + w.x1) / 2, -3, (w.z0 + w.z1) / 2);
      // the quay's stone edge
      const F = new Frame(B, 0, 0, 0, 0);
      F.bx('stone', '#8a847a', -60, -2.6, 31.7, W + 60, 0.02, 32.05);
      F.bx('stone', '#b8b0a0', -60, -0.04, 31.6, W + 60, 0.06, 32.1);
    } else if (w.under) {
      const m = add(new THREE.Mesh(new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0), waterMat('#3a6a5a')), false, true);
      m.rotation.x = -Math.PI / 2; m.position.set((w.x0 + w.x1) / 2, 0.02, (w.z0 + w.z1) / 2);
    }
  }
  for (const p of map.props) if (p.k === 'pond') {
    const pts = smoothLoop(p.pts, 3);
    const sh = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geo = new THREE.ShapeGeometry(sh); geo.rotateX(-Math.PI / 2);
    add(new THREE.Mesh(geo, waterMat('#3a6a5a')), false, true).position.y = 0.035;
    const F = new Frame(B, 0, 0, 0, 0);
    for (let i = 0; i < pts.length; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], l = Math.hypot(bx - ax, bz - az);
      F.add('stone', box(1, 1, 1), mixc('#b8ae9c', '#8a8274', r()), (ax + bx) / 2, 0.14, (az + bz) / 2, 0, Math.atan2(bx - ax, bz - az), 0, 0.42, 0.28, l + 0.12);
    }
    // lily pads and reeds
    const cx = p.pts.reduce((s, q) => s + q[0], 0) / p.pts.length, cz = p.pts.reduce((s, q) => s + q[1], 0) / p.pts.length;
    for (let k = 0; k < 14; k++) { const a = r() * 6.28, d = 1.5 + r() * 3.2; F.add('leaf', cyl(0.28 + r() * 0.15, 0.28, 0.02, 9), '#4a8a3a', cx + Math.sin(a) * d, 0.05, cz + Math.cos(a) * d * 1.2); if (k % 4 === 0) F.add('paint', ico(0.06, 0), '#f4c8d8', cx + Math.sin(a) * d, 0.09, cz + Math.cos(a) * d * 1.2); }
    for (let k = 0; k < 18; k++) { const [x, z] = pts[(r() * pts.length) | 0], h = 0.6 + r() * 0.6; F.rod('leaf', '#6a8a3a', [x + (cx - x) * 0.04, 0.1, z + (cz - z) * 0.04], [x + (cx - x) * 0.04 + (r() - 0.5) * 0.2, h, z + (cz - z) * 0.04], 0.018, 4); F.add('paint', cyl(0.035, 0.035, 0.18, 6), '#6a4a2a', x + (cx - x) * 0.04, h - 0.05, z + (cz - z) * 0.04); }
  }

  // the buildings round the edge
  for (const bd of map.buildings) building(B, bd, X);

  // the props
  for (const p of map.props) {
    const D2 = DRAW[p.k];
    if (D2) D2(new Frame(B, p.x, 0, p.z, p.rot || 0), p, X);
  }

  // ---------- the props drawn as a whole ----------
  const movers = [];         // { update(dt, t) }
  const F0 = new Frame(B, 0, 0, 0, 0);
  const own = (buckets2, parent = group, cast = true) => {
    // builds the given buckets into meshes under a group (for parts that move)
    const g = new THREE.Group();
    for (const [k, bk] of buckets2) { const geo = bk.geometry(); if (!geo) continue; const m = new THREE.Mesh(geo, matFor(k)); m.castShadow = shadows && cast; m.receiveShadow = shadows; g.add(m); }
    parent.add(g);
    return g;
  };
  const matCache = new Map();
  const matFor = (k) => { if (!matCache.has(k)) matCache.set(k, MAT[k]()); return matCache.get(k); };
  const localB = () => { const m = new Map(); return { map: m, get(k) { if (!m.has(k)) m.set(k, new Bucket(UVM[k] ? tex(UVM[k], lowRes)[1] : 0)); return m.get(k); } }; };

  for (const p of map.props) {
    if (p.k === 'fountain') {
      const F = new Frame(B, p.x, 0, p.z, 0);
      const rim = lathe('fRim', [[3.0, 0], [3.25, 0], [3.25, 0.62], [3.35, 0.68], [3.35, 0.74], [2.85, 0.74], [2.85, 0.1], [0, 0.1]], 24);
      F.add('stone', rim, '#d4ccba', 0, 0, 0);
      F.add('stone', lathe('fCol', [[0, 0], [0.55, 0], [0.45, 0.3], [0.3, 0.5], [0.28, 1.6], [0.2, 1.9], [0, 1.9]], 14), '#d8d0be', 0, 0, 0);
      F.add('stone', lathe('fBowl', [[0.18, 0], [0.6, 0.12], [1.25, 0.35], [1.3, 0.42], [1.15, 0.44], [0.2, 0.22]], 18), '#d8d0be', 0, 1.55, 0);
      F.add('stone', lathe('fCol2', [[0, 0], [0.16, 0], [0.13, 0.9], [0.22, 1.0], [0, 1.05]], 10), '#d8d0be', 0, 1.95, 0);
      F.add('stone', lathe('fBowl2', [[0.1, 0], [0.4, 0.08], [0.7, 0.25], [0.62, 0.28], [0.12, 0.14]], 14), '#d8d0be', 0, 2.55, 0);
      F.add('metal', sph(0.12, 10, 8), BRASS, 0, 3.2, 0);
      const pool = add(new THREE.Mesh(new THREE.CircleGeometry(2.86, 32), waterMat('#4a8aa0', 0.85)), false, true); pool.rotation.x = -Math.PI / 2; pool.position.set(p.x, 0.55, p.z);
      const b1 = add(new THREE.Mesh(new THREE.CircleGeometry(1.15, 20), waterMat('#5a9ab0', 0.85)), false, false); b1.rotation.x = -Math.PI / 2; b1.position.set(p.x, 1.96, p.z);
      // falling water: rings of sheets round the bowls, scrolling
      if (fancy) {
        const ft = canvasTex((g, S, rr) => { g.clearRect(0, 0, S, S); for (let k = 0; k < 90; k++) { g.strokeStyle = `rgba(230,245,255,${0.15 + rr() * 0.35})`; g.lineWidth = 1 + rr() * 3; const x = rr() * S; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (rr() - 0.5) * 6, S); g.stroke(); } }, 128, true, 4);
        disposables.push(ft);
        const fm = new THREE.MeshBasicMaterial({ map: ft, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });
        const s1 = new THREE.Mesh(new THREE.CylinderGeometry(1.22, 1.45, 1.45, 24, 1, true), fm); s1.position.set(p.x, 1.25, p.z);
        const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.78, 0.6, 18, 1, true), fm); s2.position.set(p.x, 2.55, p.z);
        const jet = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.09, 0.7, 8, 1, true), fm); jet.position.set(p.x, 3.55, p.z);
        group.add(s1, s2, jet);
        movers.push({ update(dt, t) { ft.offset.y = -t * 1.6; jet.scale.y = 1 + Math.sin(t * 7) * 0.08; } });
      }
    } else if (p.k === 'pier') {
      const F = new Frame(B, 0, 0, 0, 0);
      const len = p.z1 - p.z0, wid = p.x1 - p.x0;
      for (let z = p.z0; z < p.z1 - 0.05; z += 0.3) F.bx('wood', mixc('#9a7a58', '#7a5a40', r()), p.x0, -0.09, z + 0.015, p.x1, 0.0, z + 0.285);
      for (const x of [p.x0 + 0.1, p.x1 - 0.1]) F.bx('wood', '#5a4232', x - 0.12, -0.35, p.z0, x + 0.12, 0.03, p.z1);
      for (let z = p.z0 + 1; z < p.z1; z += 2.4) for (const x of [p.x0 + 0.15, p.x1 - 0.15]) { F.add('wood', cyl(0.14, 0.15, 3.6, 8), '#4a3a2a', x, -1.7, z); F.add('wood', cyl(0.15, 0.15, 0.3, 8), '#6a5a48', x, 0.12, z); }
      if (wid > 3) for (let z = p.z0 + 2; z < p.z1; z += 2.4) F.add('wood', cyl(0.14, 0.15, 3.6, 8), '#4a3a2a', (p.x0 + p.x1) / 2, -1.7, z);
      void len;
    } else if (p.k === 'lighthouse') {
      const F = new Frame(B, p.x, 0, p.z, 0);
      for (let k = 0; k < 12; k++) F.add('stone', ico(1.0 + r() * 0.6, 0), mixc('#6a6a6a', '#8a8478', r()), (r() - 0.5) * 3.4, -0.4, (r() - 0.5) * 3.4, r() * 3, r() * 3);
      F.add('stone', cyl(1.45, 1.55, 0.6, 16), '#d8d4cc', 0, 0.3, 0);
      for (let k = 0; k < 5; k++) F.add('shiny', cyl(1.25 - (k + 1) * 0.08, 1.25 - k * 0.08, 2.0, 18), k % 2 ? '#c8302a' : '#f4f2ee', 0, 0.6 + k * 2 + 1, 0);
      F.add('metal', cyl(1.15, 1.15, 0.12, 18), BLACK, 0, 10.7, 0);
      for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28; F.add('metal', cyl(0.02, 0.02, 0.8, 4), BLACK, Math.sin(a) * 1.1, 11.1, Math.cos(a) * 1.1); }
      F.add('metal', tor(1.1, 0.03, 4, 24), BLACK, 0, 11.5, 0, Math.PI / 2);
      F.add('clear', cyl(0.65, 0.65, 1.1, 12), '#e8f0f0', 0, 11.35, 0).add('glow', sph(0.35, 10, 8), '#fff2c8', 0, 11.35, 0);
      F.add('metal', cone(0.85, 0.9, 12), '#c8302a', 0, 12.35, 0).add('metal', sph(0.1, 6, 4), BLACK, 0, 12.85, 0);
    } else if (p.k === 'craneArm') {
      const L = localB(), F = new Frame(L, 0, 0, 0, 0), col = '#e0a52a';
      F.bx('shiny', col, -1.4, 0, -1.4, 1.4, 1.8, 1.4).bx('glass', '#3a4a58', -1.35, 0.7, 1.38, 1.35, 1.6, 1.42).bx('shiny', tone(col, 0.8), -1.5, 1.8, -1.5, 1.5, 2.0, 1.5);
      for (const sx of [-0.45, 0.45]) { F.rod('metal', col, [sx, 1.6, 0.6], [sx * 0.3, 3.8, 16], 0.08); F.rod('metal', col, [sx, 2.4, 0.4], [sx * 0.3, 4.4, 16], 0.06); }
      for (let k = 0; k < 12; k++) { const z = 1 + k * 1.25, y = 1.6 + (z - 0.6) / 15.4 * 2.2; F.rod('metal', col, [-0.4 + k * 0.02, y, z], [0.4 - k * 0.02, y + 0.6, z + 1.25], 0.035); }
      F.bx('stone', '#7a7a76', -0.9, 0.3, -4.2, 0.9, 1.6, -2.6).rod('metal', col, [0, 1.6, -2.6], [0, 1.6, 0], 0.1);
      F.rod('metal', '#2a2a2a', [0, 4.0, 15.5], [0, -2.4, 15.5], 0.012).add('metal', box(0.25, 0.35, 0.15), '#2a2a2a', 0, -2.6, 15.5).add('metal', tor(0.12, 0.03, 4, 10, Math.PI * 1.4), '#5a5a5a', 0, -2.9, 15.5);
      const pivot = new THREE.Group(); pivot.position.set(p.x, 8.6, p.z); group.add(pivot);
      own(L.map, pivot);
      movers.push({ update(dt, t) { pivot.rotation.y = 0.6 + Math.sin(t * 0.05) * 0.9; } });
    } else if (p.k === 'railing') {
      // iron railings round the park, stone posts, the trees and town beyond
      const F = new Frame(B, 0, 0, 0, 0);
      const sides = [[[0.6, 0.6], [W - 0.6, 0.6]], [[W - 0.6, 0.6], [W - 0.6, D - 0.6]], [[W - 0.6, D - 0.6], [0.6, D - 0.6]], [[0.6, D - 0.6], [0.6, 0.6]]];
      const bars = [];
      for (const [[ax, az], [bx, bz]] of sides) {
        const l = Math.hypot(bx - ax, bz - az), n = Math.round(l / 3);
        for (let k = 0; k <= n; k++) { const x = ax + (bx - ax) * k / n, z = az + (bz - az) * k / n; F.bx('stone', '#c8c0b0', x - 0.25, 0, z - 0.25, x + 0.25, 1.9, z + 0.25).bx('stone', '#d8d0c0', x - 0.3, 1.9, z - 0.3, x + 0.3, 2.0, z + 0.3); }
        for (const y of [0.25, 1.55]) F.rod('metal', BLACK, [ax, y, az], [bx, y, bz], 0.03);
        for (let k = 0; k < l / 0.16; k++) bars.push([ax + (bx - ax) * k * 0.16 / l, az + (bz - az) * k * 0.16 / l]);
      }
      const bg = new THREE.CylinderGeometry(0.015, 0.015, 1.75, 4); bg.translate(0, 0.875, 0);
      const tip = new THREE.ConeGeometry(0.04, 0.14, 4); tip.translate(0, 1.82, 0);
      for (const geo of [bg, tip]) {
        const im = new THREE.InstancedMesh(geo, null, bars.length);
        const o = new THREE.Object3D();
        bars.forEach(([x, z], i) => { o.position.set(x, 0, z); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
        im.material = STD({ color: BLACK, roughness: 0.5, metalness: 0.6, envMap: env });
        add(im, shadows, false); disposables.push(geo);
      }
    } else if (p.k === 'bridge') {
      const F = new Frame(B, 0, 0, 0, 0);
      for (let z = p.z0 - 0.4; z < p.z1 + 0.4; z += 0.25) F.bx('wood', mixc('#a07a52', '#8a6440', r()), p.x0 + 0.1, 0.0, z, p.x1 - 0.1, 0.05, z + 0.22);
      for (const x of [p.x0, p.x1]) {
        for (let z = p.z0; z <= p.z1 + 0.01; z += (p.z1 - p.z0) / 6) F.bx('wood', '#6a4a2c', x - 0.08, 0, z - 0.08, x + 0.08, 1.05, z + 0.08);
        F.bx('wood', '#7a5434', x - 0.1, 0.95, p.z0, x + 0.1, 1.06, p.z1).bx('wood', '#7a5434', x - 0.04, 0.5, p.z0, x + 0.04, 0.58, p.z1);
      }
    } else if (p.k === 'gazebo') {
      const F = new Frame(B, p.x, 0, p.z, 0);
      F.add('wood', cyl(4.0, 4.1, 0.12, 6), '#8a6a48', 0, 0.02, 0, 0, Math.PI / 6);
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2 + Math.PI / 6, x = Math.sin(a) * 3.6, z = Math.cos(a) * 3.6, a2 = (k + 1) / 6 * Math.PI * 2 + Math.PI / 6, x2 = Math.sin(a2) * 3.6, z2 = Math.cos(a2) * 3.6;
        F.add('paint', cyl(0.12, 0.14, 3.0, 8), '#f4f2ec', x, 1.5, z);
        if (k !== 2 && k !== 5) { F.rod('paint', '#f4f2ec', [x, 0.9, z], [x2, 0.9, z2], 0.04); for (let j = 1; j < 8; j++) { const t = j / 8; F.rod('paint', '#f4f2ec', [x + (x2 - x) * t, 0.1, z + (z2 - z) * t], [x + (x2 - x) * t, 0.9, z + (z2 - z) * t], 0.02, 4); } }
        F.rod('paint', '#f4f2ec', [x, 2.9, z], [x2, 2.9, z2], 0.08);
      }
      F.add('metal', cone(4.6, 1.9, 6), '#3a6a5a', 0, 3.95, 0, 0, Math.PI / 6).add('paint', cyl(4.55, 4.55, 0.18, 6), '#f4f2ec', 0, 3.0, 0, 0, Math.PI / 6).add('metal', sph(0.18, 8, 6), BRASS, 0, 5.0, 0).add('metal', cone(0.06, 0.6, 6), BRASS, 0, 5.35, 0);
    } else if (p.k === 'sandpit') {
      const F = new Frame(B, p.x, 0, p.z, 0);
      F.bx('paint', '#e2cf9a', -2, 0, -2, 2, 0.12, 2);
      for (const [a, b, c, d] of [[-2.2, -2.2, 2.2, -2], [-2.2, 2, 2.2, 2.2], [-2.2, -2, -2, 2], [2, -2, 2.2, 2]]) F.bx('wood', '#8a6a48', a, 0, b, c, 0.3, d);
      F.add('shiny', cyl(0.12, 0.09, 0.18, 10), '#e8402e', 0.8, 0.21, -0.5).add('shiny', box(0.12, 0.02, 0.3), '#2a8ad8', -0.6, 0.13, 0.7, 0, 0.6, 0);
      F.add('paint', sph(0.5, 10, 6), '#d8c48a', -0.6, 0.05, -0.6, 0, 0, 0, 1, 0.45, 1);
    } else if (p.k === 'firwall') {
      // rows of firs down both sides and the forest beyond (one pine shape, drawn many times)
      const pts = [];
      for (const side of [0, 1]) for (let z = 4; z < D - 4; z += 2.2 + r() * 1.2) for (let k = 0; k < 5; k++) { const x = side ? W - 1.1 + k * 3.2 + r() : 1.1 - k * 3.2 - r(); pts.push([x, z + (r() - 0.5) * 1.5, 0.8 + r() * 0.6 + k * 0.12]); }
      forest(pts, true);
    } else if (p.k === 'bigtree') {
      const F = new Frame(B, p.x, 0, p.z, 0);
      F.add('wood', cyl(0.3, 0.4, 1.4, 8), '#4a3424', 0, 0.7, 0);
      for (let k = 0; k < 6; k++) { const y = 0.9 + k * 1.15, rr = 2.3 - k * 0.34, h = 2.0; F.add('leaf', cone(rr, h, 12), mixc('#1f4a2e', '#2e5a3a', r()), 0, y + h / 2, 0, 0, k, 0); F.add('paint', cone(rr * 0.8, h * 0.4, 12), '#f2f6fa', 0, y + h * 0.88, 0, 0, k, 0); }
      for (let k = 0; k < 46; k++) { const y = 1.1 + r() * 6.6, rr = (2.25 - (y - 0.9) / 1.15 * 0.34) * (1 - ((y - 0.9) % 1.15) / 2.0 * 0.9) + 0.05, a = r() * 6.28; F.add('shiny', sph(0.11, 8, 6), ['#c8282a', '#f2c230', '#2a6ab8', '#e8e8f0', '#8a2ab8'][k % 5], Math.sin(a) * rr, y, Math.cos(a) * rr); }
      for (let k = 0; k < 90; k++) { const t = k / 90, y = 1.0 + t * 6.8, rr = 2.3 * (1 - t * 0.85) * 0.95, a = t * 6.28 * 5; F.add('glow', sph(0.05, 5, 4), k % 2 ? '#ffe08a' : '#fff6d8', Math.sin(a) * rr, y, Math.cos(a) * rr); }
      F.add('glow', ico(0.32, 0), '#ffe060', 0, 8.95, 0).add('metal', cyl(0.04, 0.04, 0.4, 5), BRASS, 0, 8.6, 0);
      for (let k = 0; k < 9; k++) { const a = k / 9 * 6.28 + 0.3, d = 1.4 + r() * 0.3, s = 0.3 + r() * 0.25; F.add('shiny', box(s, s * 0.8, s), ['#c8282a', '#2e7a4a', '#2a6ab8', '#f2c230'][k % 4], Math.sin(a) * d, s * 0.4, Math.cos(a) * d, 0, a, 0); F.add('paint', box(s + 0.01, 0.05, 0.06), '#f4f0e4', Math.sin(a) * d, s * 0.8, Math.cos(a) * d, 0, a, 0); }
    } else if (p.k === 'rink') {
      const ice = add(new THREE.Mesh(new THREE.PlaneGeometry(p.x1 - p.x0 - 0.3, p.z1 - p.z0 - 0.3), STD({ color: '#d8ecf6', roughness: 0.08, metalness: 0.15, envMap: env, envMapIntensity: 1.2, polygonOffset: true, polygonOffsetFactor: -2 })), false, true);
      ice.rotation.x = -Math.PI / 2; ice.position.set((p.x0 + p.x1) / 2, 0.02, (p.z0 + p.z1) / 2);
      const F = new Frame(B, 0, 0, 0, 0);
      const seg = (ax, az, bx, bz) => { F.bx('shiny', '#f4f6f8', Math.min(ax, bx) - 0.1, 0, Math.min(az, bz) - 0.1, Math.max(ax, bx) + 0.1, 0.95, Math.max(az, bz) + 0.1); F.bx('shiny', '#c8302a', Math.min(ax, bx) - 0.12, 0.95, Math.min(az, bz) - 0.12, Math.max(ax, bx) + 0.12, 1.02, Math.max(az, bz) + 0.12); F.bx('shiny', '#2a5ab8', Math.min(ax, bx) - 0.11, 0.12, Math.min(az, bz) - 0.11, Math.max(ax, bx) + 0.11, 0.2, Math.max(az, bz) + 0.11); };
      const gs = p.gaps;
      const side = (s, a0, a1, fixed) => { const gp = gs.find(g => g[0] === s); const parts = gp ? [[a0, gp[1]], [gp[2], a1]] : [[a0, a1]]; for (const [a, b] of parts) if (s === 'n' || s === 's') seg(a, fixed, b, fixed); else seg(fixed, a, fixed, b); };
      side('n', p.x0, p.x1, p.z0 + 0.1); side('s', p.x0, p.x1, p.z1 - 0.1); side('w', p.z0, p.z1, p.x0 + 0.1); side('e', p.z0, p.z1, p.x1 - 0.1);
      for (let k = 0; k < 40; k++) { const x = p.x0 + 1 + r() * (p.x1 - p.x0 - 2), z = p.z0 + 1 + r() * (p.z1 - p.z0 - 2); F.add('glow', box(0.6 + r() * 1.4, 0.002, 0.015), '#ffffff', x, 0.025, z, 0, r() * 3, 0); }
    } else if (p.k === 'firepit') {
      const F = new Frame(B, p.x, 0, p.z, 0);
      for (let k = 0; k < 10; k++) { const a = k / 10 * 6.28; F.add('stone', ico(0.2, 0), mixc('#6a6a6a', '#8a8278', r()), Math.sin(a) * 0.55, 0.15, Math.cos(a) * 0.55, r() * 3, r() * 3, 0, 1.2, 0.9, 1); }
      for (let k = 0; k < 4; k++) F.add('wood', cyl(0.06, 0.07, 0.8, 6), '#3a2a1a', 0, 0.18, 0, 0.35, k * Math.PI / 2, Math.PI / 2 - 0.4);
      F.add('glow', cyl(0.38, 0.4, 0.06, 10), '#ff7a2a', 0, 0.06, 0);
      const fl = new THREE.Group(); fl.position.set(p.x, 0.15, p.z); group.add(fl);
      const fm = new THREE.MeshBasicMaterial({ color: '#ffb040', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
      const fm2 = new THREE.MeshBasicMaterial({ color: '#ff5a1a', transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
      const flames = [];
      for (let k = 0; k < 5; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 7), k % 2 ? fm2 : fm); const a = k / 5 * 6.28; c.position.set(Math.sin(a) * 0.12, 0.35, Math.cos(a) * 0.12); fl.add(c); flames.push(c); disposables.push(c.geometry); }
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex(), color: '#ff8a3a', transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false })); glow.scale.set(2.6, 2.6, 1); glow.position.y = 0.5; fl.add(glow);
      movers.push({ update(dt, t) { flames.forEach((c, k) => { const s = 0.75 + Math.sin(t * (9 + k) + k * 2) * 0.15 + Math.sin(t * 23 + k) * 0.08; c.scale.set(1, s, 1); c.position.y = 0.35 * s; c.rotation.y = t * 0.6 + k; }); glow.material.opacity = 0.45 + Math.sin(t * 13) * 0.08; } });
    } else if (p.k === 'lights') {
      const [ax, az] = p.from, [bx, bz] = p.to, ay = map.id === 'winter' && Math.hypot(ax - 29, az - 25) < 1 ? 7.2 : 4.0, by = 4.0;
      const F = new Frame(B, 0, 0, 0, 0);
      if (ay < 5) F.add('wood', cyl(0.07, 0.09, 4.1, 6), '#5a3e26', ax, 2.05, az);
      F.add('wood', cyl(0.07, 0.09, 4.1, 6), '#5a3e26', bx, 2.05, bz);
      const l = Math.hypot(bx - ax, bz - az), n = Math.max(4, Math.round(l / 0.6)), sag = 0.5 + l * 0.04;
      let prev = null;
      for (let k = 0; k <= n; k++) {
        const t = k / n, pt = [ax + (bx - ax) * t, ay + (by - ay) * t - Math.sin(t * Math.PI) * sag, az + (bz - az) * t];
        if (prev) F.rod('metal', '#2a2a2a', prev, pt, 0.008, 3);
        if (k > 0 && k < n) F.add('glow', sph(0.06, 6, 4), ['#ffd040', '#ff6a50', '#70d0ff', '#90ff90', '#fff2c8'][k % 5], pt[0], pt[1] - 0.07, pt[2]);
        prev = pt;
      }
    } else if (p.k === 'boat') {
      const L = localB(), F = new Frame(L, 0, 0, 0, 0), col = p.col || '#c8402e';
      const hull = lathe('hull', [[0, -0.55], [0.9, -0.45], [1.05, 0.0], [1.1, 0.35], [0, 0.35]], 14);
      F.add('shiny', hull, col, 0, 0, 0, 0, 0, 0, 1, 1, 3.0).add('wood', box(1.9, 0.06, 5.4), '#b89a70', 0, 0.3, 0).add('shiny', box(2.24, 0.12, 6.2), '#f4f2ec', 0, 0.37, 0, 0, 0, 0, 1, 1, 1);
      F.bx('shiny', '#f4f2ec', -0.7, 0.33, -1.6, 0.7, 1.6, 0.2).bx('glass', '#3a4a58', -0.6, 1.0, 0.18, 0.6, 1.4, 0.24).bx('shiny', tone(col, 0.8), -0.8, 1.6, -1.7, 0.8, 1.7, 0.3);
      F.add('metal', cyl(0.05, 0.06, 3.6, 6), '#d8d4cc', 0, 2.1, 0.9).rod('metal', '#d8d4cc', [0, 3.6, 0.9], [0, 1.2, 2.8], 0.012);
      F.add('shiny', tor(0.25, 0.06, 6, 12), '#f2843a', 0.75, 1.0, -0.6, 0, Math.PI / 2, 0);
      const g = new THREE.Group(); g.position.set(p.x, -0.75, p.z); g.rotation.y = p.rot || 0; group.add(g);
      own(L.map, g);
      const ph = r() * 6;
      movers.push({ update(dt, t) { g.position.y = -0.62 + Math.sin(t * 0.9 + ph) * 0.06; g.rotation.z = Math.sin(t * 0.7 + ph) * 0.035; g.rotation.x = Math.sin(t * 0.55 + ph * 2) * 0.02; } });
    } else if (p.k === 'trains') {
      trainHall(p);
    } else if (p.k === 'platform') {
      const F = new Frame(B, 0, 0, 0, 0);
      F.bx('stone', '#e8e2d6', 1, -0.02, p.z - 0.05, W - 1, 0.03, p.z + 0.55).bx('paint', '#f2c230', 1, 0.031, p.z + 0.62, W - 1, 0.034, p.z + 0.78);
      F.bx('stone', '#7a746a', 1, -1.2, p.z - 0.1, W - 1, 0.0, p.z + 0.02);
    } else if (p.k === 'departures') {
      departures(p);
    } else if (p.k === 'shopfront') {
      const F = new Frame(B, (p.x0 + p.x1) / 2, 0, p.z, Math.PI), w = p.x1 - p.x0;
      F.bx('paint', p.col, -w / 2, 0, 0, w / 2, 4.4, 0.25).bx('glow', '#fff0d0', -w / 2 + 0.5, 0.5, 0.2, w / 2 - 2.2, 3.0, 0.26).bx('glass', '#2e3e4a', w / 2 - 1.8, 0.0, 0.22, w / 2 - 0.4, 2.7, 0.27);
      for (let x = -w / 2 + 0.5; x < w / 2 - 2.2; x += 1.6) F.bx('paint', tone(p.col, 0.7), x - 0.05, 0.5, 0.25, x + 0.05, 3.0, 0.3);
      X.sign(F, p.name, tone(p.col, 0.8).getStyle(), 0, 3.6, 0.27, w - 1, 0.6);
      const r2 = rnd(p.x0 * 7);
      for (let k = 0; k < 12; k++) F.add('paint', box(0.35, 0.3, 0.3), p.name === 'BAKERY' ? '#c8883a' : FLOWERS[(r2() * FLOWERS.length) | 0], -w / 2 + 0.9 + r2() * (w - 3.4), 0.7 + (k % 3) * 0.5, 0.05);
    } else if (p.k === 'pigeons') {
      birds(p.x, p.z, 7, 'pigeon');
    } else if (p.k === 'ducks') {
      for (const [cx, cz] of p.pools) birds(cx, cz, 3, 'duck');
    }
  }
  if (map.indoor) stationShell();

  // ---------- parts drawn many times ----------
  function treeGeo(kind) {
    return GEO(`tree_${kind}`, () => {
      const L = new Bucket(0), F = new Frame({ get: () => L }, 0, 0, 0, 0);
      if (kind === 'pine' || kind === 'snowpine') {
        F.add('x', cyl(0.12, 0.2, 1.4, 6), '#4a3424', 0, 0.7, 0);
        for (let k = 0; k < 4; k++) { const y = 1.0 + k * 0.95, rr = 1.6 - k * 0.32; F.add('x', cone(rr, 1.6, 8), mixc('#24502e', '#2e5a3a', k / 4), 0, y + 0.8, 0, 0, k, 0); if (kind === 'snowpine') F.add('x', cone(rr * 0.8, 0.66, 8), '#eef3f8', 0, y + 1.38, 0, 0, k, 0); }
      } else {
        F.add('x', cyl(0.14, 0.22, 2.6, 6), '#5a4232', 0, 1.3, 0);
        const rr = rnd(7);
        for (let k = 0; k < 6; k++) { const a = k / 6 * 6.28, d = k ? 0.7 : 0, y = k ? 3.0 + rr() * 0.8 : 3.7; F.add('x', ico(k ? 1.0 : 1.3, 1), C(LEAF[k % LEAF.length]), Math.sin(a) * d, y, Math.cos(a) * d, rr(), rr(), 0); }
      }
      return L.geometry();
    });
  }
  function forest(pts, snow, kind) {
    const geo = treeGeo(kind || (snow ? 'snowpine' : 'pine'));
    const im = new THREE.InstancedMesh(geo, STD({ vertexColors: true, roughness: 0.9, flatShading: true }), pts.length);
    const o = new THREE.Object3D();
    pts.forEach(([x, z, s], i) => { o.position.set(x, 0, z); o.rotation.set(0, (x * 7 + z * 13) % 6.28, 0); o.scale.setScalar(s); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.computeBoundingSphere();
    add(im, true, false);
  }
  // pigeons pecking about (now and then they all flap up and land again) / ducks paddling round a pond
  function birds(cx, cz, n, kind) {
    if (!fancy && kind === 'pigeon') n = Math.min(n, 4);
    const geo = GEO(`bird_${kind}`, () => {
      const L = new Bucket(0), F = new Frame({ get: () => L }, 0, 0, 0, 0);
      if (kind === 'duck') {
        F.add('x', sph(0.16, 10, 7), '#8a6a4a', 0, 0.08, 0, 0, 0, 0, 0.75, 0.6, 1.2).add('x', sph(0.08, 8, 6), '#2a6a3a', 0, 0.22, 0.16).add('x', box(0.05, 0.025, 0.09), '#f2a030', 0, 0.21, 0.27).add('x', sph(0.07, 6, 5), '#5a4a3a', 0, 0.12, -0.18, 0.5, 0, 0, 0.8, 0.5, 1);
      } else {
        F.add('x', sph(0.09, 8, 6), '#8a8e98', 0, 0.12, 0, 0, 0, 0, 0.8, 0.75, 1.3).add('x', sph(0.05, 7, 5), '#6a7480', 0, 0.22, 0.09).add('x', box(0.018, 0.015, 0.04), '#3a3a3a', 0, 0.215, 0.145).add('x', box(0.1, 0.02, 0.12), '#5a5e68', 0, 0.12, -0.14, 0.3, 0, 0).add('x', sph(0.04, 6, 4), '#5a8a7a', 0, 0.18, 0.06);
        F.add('x', cyl(0.008, 0.008, 0.07, 3), '#c86a5a', -0.03, 0.035, 0).add('x', cyl(0.008, 0.008, 0.07, 3), '#c86a5a', 0.03, 0.035, 0);
      }
      return L.geometry();
    });
    const im = new THREE.InstancedMesh(geo, STD({ vertexColors: true, roughness: 0.8 }), n);
    im.frustumCulled = false;
    add(im, kind === 'pigeon', false);
    const rr = rnd(cx * 31 + cz);
    const B2 = [];
    for (let k = 0; k < n; k++) B2.push({ a: rr() * 6.28, d: kind === 'duck' ? 2.2 + rr() * 1.8 : 0.3 + rr() * 1.4, sp: (0.08 + rr() * 0.1) * (rr() < 0.5 ? -1 : 1), ph: rr() * 9, x: 0, z: 0, yaw: rr() * 6.28 });
    const o = new THREE.Object3D();
    let fly = -1, nextFly = 20 + rr() * 30;
    movers.push({ update(dt, t) {
      if (kind === 'pigeon') { if (fly < 0 && t > nextFly) { fly = 0; nextFly = t + 25 + rr() * 40; } if (fly >= 0) { fly += dt; if (fly > 3.2) fly = -1; } }
      B2.forEach((b, i) => {
        let y = 0, pitch = 0;
        if (kind === 'duck') { b.a += b.sp * dt * 0.6; b.x = cx + Math.sin(b.a) * b.d; b.z = cz + Math.cos(b.a) * b.d * 1.25; b.yaw = b.a + (b.sp > 0 ? Math.PI / 2 : -Math.PI / 2); y = 0.02 + Math.sin(t * 2 + b.ph) * 0.01; }
        else {
          const peck = Math.sin(t * 5 + b.ph) > 0.6;
          if (Math.sin(t * 0.4 + b.ph) > 0.7) { b.a += b.sp * dt * 3; b.yaw = b.a + Math.PI / 2 * Math.sign(b.sp); }
          b.x = cx + Math.sin(b.a) * b.d; b.z = cz + Math.cos(b.a) * b.d;
          pitch = peck ? 0.5 : 0;
          if (fly >= 0) { const k = Math.sin(Math.min(1, fly / 3.2) * Math.PI); y = k * (1.8 + (i % 3) * 0.4); b.x += Math.sin(b.ph) * k * 1.5; b.z += Math.cos(b.ph) * k * 1.5; pitch = -0.2; }
        }
        o.position.set(b.x, y, b.z); o.rotation.set(pitch, b.yaw, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
      });
      im.instanceMatrix.needsUpdate = true;
    } });
  }
  // the train in the station: carriages along the platform, the tracks below it
  function trainHall(p) {
    const F = new Frame(B, 0, 0, 0, 0), z = p.z;
    F.bx('stone', '#5a544c', 1, -1.25, 1, W - 1, -1.2, 8.4);
    for (const tz of [z, 1.6]) { for (const dz of [-0.72, 0.72]) F.bx('metal', '#8a8a8a', 1, -1.2, tz + dz - 0.04, W - 1, -1.05, tz + dz + 0.04); for (let x = 1.5; x < W - 1; x += 0.7) F.bx('wood', '#4a3a2e', x, -1.22, tz - 1.1, x + 0.24, -1.15, tz + 1.1); }
    const carL = 14.2, n = Math.floor((p.x1 - p.x0) / (carL + 0.6));
    for (let k = 0; k < n; k++) {
      const x0 = p.x0 + k * (carL + 0.6), x1 = x0 + carL, loco = k === n - 1;
      const body = loco ? '#2e5a8a' : '#2e5a4a', band = '#e8dcc0';
      F.bx('shiny', body, x0, -0.75, z - 1.45, x1, 2.6, z + 1.45).bx('shiny', band, x0, 0.85, z + 1.44, x1, 1.05, z + 1.47).bx('shiny', '#1e2a2a', x0, -0.95, z - 1.3, x1, -0.75, z + 1.3);
      F.add('metal', GEO('roof', () => new THREE.CylinderGeometry(1.5, 1.5, 1, 16, 1, false, 0, Math.PI)), '#6a6e70', (x0 + x1) / 2, 2.6, z, 0, 0, Math.PI / 2, 0.25, carL, 0.97);
      for (let x = x0 + 1.2; x < x1 - 1.0; x += 1.6) { const door = Math.abs(x - x0 - 2.0) < 0.8 || Math.abs(x - x1 + 2.4) < 0.8; if (door) { F.bx('shiny', tone(body, 0.75), x - 0.55, -0.6, z + 1.44, x + 0.55, 2.3, z + 1.48).bx('glass', '#2a3a44', x - 0.25, 1.2, z + 1.47, x + 0.25, 2.0, z + 1.5); } else F.bx(k % 2 ? 'glow' : 'glass', k % 2 ? '#f2e6c8' : '#2a3a44', x - 0.6, 1.25, z + 1.44, x + 0.6, 2.2, z + 1.5); }
      for (const bx of [x0 + 2.2, x1 - 2.2]) { F.bx('metal', '#2a2a2a', bx - 1.2, -1.15, z - 1.1, bx + 1.2, -0.75, z + 1.1); for (const dx of [-0.7, 0.7]) F.add('metal', cyl(0.42, 0.42, 0.12, 14), '#3a3a3a', bx + dx, -0.78, z + 0.78, Math.PI / 2); }
      if (k > 0) F.bx('paint', '#2a2a2a', x0 - 0.6, -0.4, z - 1.1, x0, 2.4, z + 1.1);
      if (loco) { F.add('shiny', GEO('nose', () => new THREE.SphereGeometry(1.5, 16, 10, 0, Math.PI, 0, Math.PI)), body, x1, 0.92, z, 0, Math.PI / 2, 0, 0.97, 1.13, 1.1); F.add('glow', sph(0.15, 8, 6), '#fff6d8', x1 + 1.35, 0.2, z + 0.8).add('glow', sph(0.15, 8, 6), '#fff6d8', x1 + 1.35, 0.2, z - 0.8).bx('glass', '#2a3a44', x1 + 0.3, 1.5, z - 1.0, x1 + 1.2, 2.2, z + 1.0); }
    }
  }
  // the departure board (the times change now and then)
  let boardTex = null, boardCtx = null, boardRows = null;
  const PLACES = ['Rivermouth', 'Ashby Cross', 'Northgate', 'Elmsworth', 'Kingsferry', 'Harrowmere', 'Lowdale', 'Saltwick', 'Brightmoor', 'Fenhollow', 'Oakbridge', 'Thornby'];
  function drawBoard(t) {
    if (!boardCtx) return;
    const g = boardCtx, S = boardCtx.canvas.width, H = boardCtx.canvas.height;
    g.fillStyle = '#14181c'; g.fillRect(0, 0, S, H);
    g.fillStyle = '#f2c230'; g.font = 'bold 44px monospace'; g.textBaseline = 'middle';
    g.fillText('DEPARTURES', 30, 40);
    g.font = '34px monospace';
    const base = 10 * 60 + Math.floor(t / 20) * 3;
    for (let i = 0; i < 6; i++) {
      const tm = base + i * 7 + (i * i) % 5, hh = String(Math.floor(tm / 60) % 24).padStart(2, '0'), mm = String(tm % 60).padStart(2, '0');
      const y = 100 + i * 52, place = PLACES[(Math.floor(t / 20) + i * 5) % PLACES.length];
      g.fillStyle = i % 2 ? '#e8d070' : '#f2c230'; g.fillText(`${hh}:${mm}`, 30, y); g.fillText(place.toUpperCase(), 170, y); g.fillText(String(1 + (i * 3 + Math.floor(t / 20)) % 4), S - 60, y);
      g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(20, y - 22, S - 40, 2);
    }
    boardTex.needsUpdate = true;
  }
  function departures(p) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 420;
    boardCtx = c.getContext('2d'); boardTex = new THREE.CanvasTexture(c); boardTex.colorSpace = THREE.SRGBColorSpace; disposables.push(boardTex);
    drawBoard(0);
    const w = p.w, h = w * 420 / 1024;
    const F = new Frame(B, p.x, 0, p.z, Math.PI);
    F.bx('metal', '#2a2e32', -w / 2 - 0.2, 5.0 - 0.2, -0.2, w / 2 + 0.2, 5.0 + h + 0.2, 0.15);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: boardTex }));
    m.position.copy(F.world(0, 5 + h / 2, 0.16)); m.rotation.y = Math.PI; group.add(m);
    let last = -1;
    movers.push({ update(dt, t) { const k = Math.floor(t / 20); if (k !== last) { last = k; drawBoard(t); } } });
  }
  // the station's walls (brick below, arched windows above) and its roof: steel arches and glass
  function stationShell() {
    const F = new Frame(B, 0, 0, 0, 0), Hh = 14;
    // the walls' inner faces
    F.bx('brick', '#9a5a44', 0, 0, 0, W, Hh, 1).bx('brick', '#9a5a44', 0, 0, D - 1, W, Hh, D).bx('brick', '#9a5a44', 0, 0, 0, 1, Hh, D).bx('brick', '#9a5a44', W - 1, 0, 0, W, Hh, D);
    for (const [x0, z0, x1, z1] of [[1, 1, W - 1, 1.05], [1, D - 1.05, W - 1, D - 1], [1, 1, 1.05, D - 1], [W - 1.05, 1, W - 1, D - 1]]) F.bx('stone', '#d8ccb4', x0, 4.4, z0, x1, 14, z1);
    F.bx('stone', '#c8bca4', 1, 4.2, 1, W - 1, 4.5, 1.15).bx('stone', '#c8bca4', 1, 4.2, D - 1.15, W - 1, 4.5, D - 1).bx('stone', '#c8bca4', 1, 4.2, 1, 1.15, 4.5, D - 1).bx('stone', '#c8bca4', W - 1.15, 4.2, 1, W - 1, 4.5, D - 1);
    // tall arched windows on the long walls (bright sky behind), pilasters between
    for (const [zw, rot] of [[1.06, 0], [D - 1.06, Math.PI]]) for (let x = 6; x < W - 2; x += 6) {
      const Fw = new Frame(B, x, 0, zw, rot);
      if (zw > 2 && Math.abs(x - 32) < 9) continue;
      Fw.bx('glow', '#dfeaf2', -1.6, 6.2, 0, 1.6, 11.2, 0.02).add('glow', cyl(1.6, 1.6, 0.02, 16, false), '#dfeaf2', 0, 11.2, 0.01, Math.PI / 2);
      for (let k = 1; k < 4; k++) Fw.bx('metal', '#3a4848', -1.6 + k * 0.8 - 0.03, 6.2, 0.02, -1.6 + k * 0.8 + 0.03, 12.6, 0.06);
      for (let k = 1; k < 5; k++) Fw.bx('metal', '#3a4848', -1.6, 6.2 + k * 1.2 - 0.03, 0.02, 1.6, 6.2 + k * 1.2 + 0.03, 0.06);
      Fw.bx('stone', '#c8bca4', -1.8, 6.0, 0, 1.8, 6.2, 0.2);
      Fw.bx('stone', '#c8bca4', -3.25, 0.4, 0, -2.75, 14, 0.25);
    }
    // the north end: a great glazed wall over the tracks; the south end: doors to the street
    for (const x of [1, W - 1]) { const Fe = new Frame(B, x === 1 ? 1.06 : W - 1.06, 0, D / 2, x === 1 ? Math.PI / 2 : -Math.PI / 2); for (let z = -D / 2 + 5; z < D / 2 - 3; z += 6) { Fe.bx('glow', '#dfeaf2', z - 1.4, 6.5, 0, z + 1.4, 11.5, 0.02); Fe.bx('metal', '#3a4848', z - 0.03, 6.5, 0.02, z + 0.03, 11.5, 0.06); Fe.bx('metal', '#3a4848', z - 1.4, 9.0, 0.02, z + 1.4, 9.06, 0.06); } }
    for (const x of [22, 42]) { const Fd = new Frame(B, x, 0, D - 1.06, Math.PI); Fd.bx('wood', '#5a3a22', -1.4, 0, 0, 1.4, 3.2, 0.12).bx('glass', '#2e3e4a', -1.2, 1.3, 0.1, -0.1, 3.0, 0.14).bx('glass', '#2e3e4a', 0.1, 1.3, 0.1, 1.2, 3.0, 0.14).bx('stone', '#c8bca4', -1.7, 3.2, 0, 1.7, 3.5, 0.2); X.sign(Fd, 'WAY OUT', '#1e3a5a', 0, 3.85, 0.21, 2.4, 0.45); }
    // the roof: a vault from wall to wall, ribs every 6 m, glass between
    const arc = (t) => { const a = Math.PI * t; return [1 + (D - 2) * t, Hh + Math.sin(a) * 7.5]; };
    const N = 18, ribs = [];
    for (let x = 2; x <= W - 2; x += 6) ribs.push(x);
    for (const x of ribs) for (let k = 0; k < N; k++) { const [z0, y0] = arc(k / N), [z1, y1] = arc((k + 1) / N); F.rod('metal', '#3a4848', [x, y0, z0], [x, y1, z1], 0.12, 6); if (k % 3 === 1) F.rod('metal', '#3a4848', [x, y0, z0], [x, y0 - 0.6, z0], 0.04, 4); }
    for (let k = 1; k < N; k += 2) { const [zz, yy] = arc(k / N); F.rod('metal', '#3a4848', [1, yy, zz], [W - 1, yy, zz], 0.06, 5); }
    // the ribs spring from the pillars' heads too
    for (const z of [14, 34]) for (let x = 8; x <= 56; x += 12) { const t = (z - 1) / (D - 2), [, yy] = arc(t); F.rod('metal', '#3a4848', [x, 13.4, z], [x - 3, yy, z], 0.08, 5).rod('metal', '#3a4848', [x, 13.4, z], [x + 3, yy, z], 0.08, 5); }
    const gl = new THREE.BufferGeometry(), gp = [], gn = [];
    for (let k = 0; k < N; k++) { const [z0, y0] = arc(k / N), [z1, y1] = arc((k + 1) / N), nz = -(y1 - y0), ny = z1 - z0, l = Math.hypot(nz, ny); for (const v of [[1, y0, z0], [W - 1, y0, z0], [W - 1, y1, z1], [1, y0, z0], [W - 1, y1, z1], [1, y1, z1]]) { gp.push(...v); gn.push(0, -ny / l, -nz / l); } }
    gl.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); gl.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3));
    const glass = new THREE.Mesh(gl, STD({ color: '#dceaf2', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, envMap: env }));
    glass.renderOrder = 2; group.add(glass);
    // hanging lamps
    for (let x = 8; x < W - 4; x += 12) for (const z of [19, 29]) { F.rod('metal', '#2a2a2a', [x, 12.5, z], [x, 7.4, z], 0.015, 3); F.add('metal', cone(0.45, 0.35, 12), '#2a3a3a', x, 7.3, z).add('glow', sph(0.22, 10, 8), '#ffe8b8', x, 7.05, z); }
  }

  // ---------- what lies beyond the edge (drawn simply, softened by the haze) ----------
  {
    const F = new Frame(B, 0, 0, 0, 0), rr = rnd(99 + map.W);
    const house = (x, z, w, d, h, rot, col, roofC) => { const Fh = new Frame(B, x, 0, z, rot); Fh.bx('plaster', col, -w / 2, 0, -d / 2, w / 2, h, d / 2); Fh.add('tiles', prismGeo(w, d, d * 0.35, 0.3), roofC, 0, h, 0); Fh.add('plaster', gableGeo(d, d * 0.35), col, w / 2, h, 0).add('plaster', gableGeo(d, d * 0.35), col, -w / 2, h, 0, 0, Math.PI, 0); for (let y = 2; y < h - 1; y += 3) for (let k = -w / 2 + 1.2; k < w / 2 - 0.8; k += 2.2) Fh.bx('glass', '#3a4a58', k - 0.4, y, d / 2, k + 0.4, y + 1.3, d / 2 + 0.03); };
    const ring = (gap, n, hs, cols, roofs) => {
      const pts = [];
      for (let k = 0; k < n; k++) {
        const side = k % 4, t = rr();
        let x, z, rot;
        const o = gap + rr() * 14;
        if (side === 0) { x = -10 + t * (W + 20); z = -o; rot = 0; } else if (side === 1) { x = -10 + t * (W + 20); z = D + o; rot = Math.PI; } else if (side === 2) { x = -o; z = -10 + t * (D + 20); rot = Math.PI / 2; } else { x = W + o; z = -10 + t * (D + 20); rot = -Math.PI / 2; }
        pts.push([x, z, rot]);
      }
      for (const [x, z, rot] of pts) house(x, z, 7 + rr() * 5, 7 + rr() * 3, hs[0] + rr() * (hs[1] - hs[0]), rot, cols[(rr() * cols.length) | 0], roofs[(rr() * roofs.length) | 0]);
    };
    if (map.id === 'market') {
      ring(9, 44, [12, 18], ['#e0c9a0', '#d8b090', '#c9b8a0', '#e8dcc6', '#b8c0c8', '#d4a882'], ROOFS);
      const Fc = new Frame(B, 30, 0, -22, 0); Fc.bx('stone', '#d8ccb4', -3, 0, -3, 3, 26, 3); Fc.add('metal', cone(4.4, 9, 4), '#4a6a6a', 0, 30.5, 0, 0, Math.PI / 4); X.clockAt(Fc, 0, 22, 3.02, 1.3, 0); Fc.add('metal', sph(0.3, 8, 6), BRASS, 0, 35.2, 0);
    } else if (map.id === 'harbour') {
      ring(9, 30, [10, 16], ['#d8cfb8', '#c9d4d8', '#e0c8a8', '#b8b0a0'], ROOFS);
      for (const [x, z, s, h] of [[-80, 200, 60, 24], [40, 240, 90, 34], [160, 210, 70, 20], [260, 160, 60, 28], [-150, 120, 50, 16]]) F.add('leaf', ico(1, 1), mixc('#5a7a4a', '#7a8a6a', rr()), x, -4, z, 0, rr() * 3, 0, s, h, s * 0.6);
      for (const [x, z] of [[-30, 120], [90, 140], [150, 90]]) { const Fb = new Frame(B, x, -0.7, z, rr() * 6); Fb.add('shiny', lathe('hull', [[0, -0.55], [0.9, -0.45], [1.05, 0.0], [1.1, 0.35], [0, 0.35]], 14), '#f4f2ec', 0, 0.3, 0, 0, 0, 0, 1.5, 1.5, 4.5); Fb.add('paint', box(0.05, 6, 3), '#f4f2ec', 0, 3.6, 0); }
    } else if (map.id === 'park') {
      const pts = [];
      for (let k = 0; k < 120; k++) { const side = k % 4, t = rr(), o = 3 + rr() * 16; const [x, z] = side === 0 ? [-8 + t * (W + 16), -o] : side === 1 ? [-8 + t * (W + 16), D + o] : side === 2 ? [-o, -8 + t * (D + 16)] : [W + o, -8 + t * (D + 16)]; pts.push([x, z, 1.0 + rr() * 0.6]); }
      forest(pts, false, 'leaf');
      ring(24, 34, [16, 30], ['#d8cfc0', '#c8c0b8', '#b8a898', '#e0d8cc', '#a8b0b8'], ['#5a5a5a', '#6a5048', '#4a4a50']);
    } else if (map.id === 'winter') {
      ring(8, 30, [8, 12], ['#7a4a32', '#8a5a3a', '#6a3a2a', '#9a6a4a'], ['#4a3a32']);
      for (let k = 0; k < 16; k++) { const a = k / 16 * 6.28 + rr() * 0.3, d = 260 + rr() * 120, h = 60 + rr() * 80; F.add('leaf', cone(h * 1.3, h, 7), mixc('#7a8aa0', '#9aa8b8', rr()), W / 2 + Math.sin(a) * d, h / 2 - 4, D / 2 + Math.cos(a) * d, 0, rr() * 3, 0); F.add('paint', cone(h * 0.55, h * 0.42, 7), '#f4f8fc', W / 2 + Math.sin(a) * d, h - h * 0.21 - 4 + 0.5, D / 2 + Math.cos(a) * d, 0, rr() * 3, 0); }
      const pts = []; for (let k = 0; k < 90; k++) { const side = k % 2, t = rr(), o = 4 + rr() * 22; pts.push([-10 + t * (W + 20), side ? -o : D + o, 0.9 + rr() * 0.8]); }
      forest(pts, true);
    }
  }

  // ---------- everything static, merged ----------
  for (const [k, bk] of buckets) {
    const geo = bk.geometry();
    if (!geo) continue;
    const m = new THREE.Mesh(geo, matFor(k));
    const cast = k !== 'glow' && k !== 'clear' && k !== 'glass';
    add(m, cast, k !== 'glow');
  }

  // clocks: faces with moving hands (the real time); flags; swings
  if (clocks.length) {
    const ft = canvasTex((g, S) => { g.fillStyle = '#f4f0e4'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 2, 0, 7); g.fill(); g.strokeStyle = '#2a2a2a'; g.lineWidth = 8; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 6, 0, 7); g.stroke(); g.fillStyle = '#2a2a2a'; for (let k = 0; k < 12; k++) { const a = k / 12 * 6.28; g.save(); g.translate(S / 2 + Math.sin(a) * S * 0.4, S / 2 - Math.cos(a) * S * 0.4); g.rotate(a); g.fillRect(-3, -10, 6, k % 3 ? 14 : 22); g.restore(); } }, 256, false, 2);
    disposables.push(ft);
    const faceM = STD({ map: ft, roughness: 0.5, transparent: true, alphaTest: 0.5 }), handM = new THREE.MeshBasicMaterial({ color: '#1e1e1e' });
    const hands = [];
    for (const c of clocks) {
      const g = new THREE.Group(); g.position.copy(c.pos); g.rotation.y = c.rot; group.add(g);
      const f = new THREE.Mesh(new THREE.CircleGeometry(c.r, 32), faceM); g.add(f);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(c.r, c.r * 0.06, 6, 32), matFor('metal')); g.add(rim);
      const hh = new THREE.Mesh(new THREE.PlaneGeometry(c.r * 0.09, c.r * 0.55).translate(0, c.r * 0.25, 0), handM), mh = new THREE.Mesh(new THREE.PlaneGeometry(c.r * 0.06, c.r * 0.8).translate(0, c.r * 0.38, 0), handM);
      hh.position.z = 0.01; mh.position.z = 0.015; g.add(hh, mh); hands.push([hh, mh]);
    }
    movers.push({ update() { const d = new Date(), m = d.getMinutes() + d.getSeconds() / 60, h = (d.getHours() % 12) + m / 60; for (const [hh, mh] of hands) { hh.rotation.z = -h / 12 * Math.PI * 2; mh.rotation.z = -m / 60 * Math.PI * 2; } } });
  }
  for (const f of flags) {
    const geo = new THREE.PlaneGeometry(1.2, 0.75, 8, 1); geo.translate(0.6, 0, 0);
    const m = new THREE.Mesh(geo, STD({ color: f.col, side: THREE.DoubleSide, roughness: 0.8 })); m.position.copy(f.pos); m.rotation.y = f.rot; group.add(m); m.castShadow = shadows;
    const P = geo.attributes.position, base = Float32Array.from(P.array);
    movers.push({ update(dt, t) { for (let i = 0; i < P.count; i++) { const x = base[i * 3]; P.setZ(i, Math.sin(t * 4 - x * 4) * 0.08 * x); } P.needsUpdate = true; geo.computeVertexNormals(); } });
  }
  for (const s of swings) {
    for (const sx of s.seats) {
      const L = localB(), Fs = new Frame(L, 0, 0, 0, 0);
      Fs.rod('metal', '#9a9a9a', [-0.22, 0, 0], [-0.22, -1.95, 0], 0.012, 3).rod('metal', '#9a9a9a', [0.22, 0, 0], [0.22, -1.95, 0], 0.012, 3).bx('shiny', '#2a2a2a', -0.26, -2.0, -0.12, 0.26, -1.94, 0.12);
      const piv = new THREE.Group();
      const wpos = new THREE.Vector3(sx, 2.5, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.rot || 0);
      piv.position.set(s.x + wpos.x, 2.5, s.z + wpos.z); piv.rotation.y = s.rot || 0; group.add(piv);
      own(L.map, piv);
      const ph = sx * 3;
      movers.push({ update(dt, t) { piv.rotation.x = Math.sin(t * 1.4 + ph) * 0.12; } });
    }
  }

  // ---------- sky, haze and light ----------
  const far = Math.max(140, Math.min(400, (G.viewDistance || 200) * 1.4));
  const fog = new THREE.Fog(th.fog, map.indoor ? 60 : far * 0.3, map.indoor ? 220 : Math.min(far, th.fogFar * 1.3));
  const skyC = document.createElement('canvas'); skyC.width = 4; skyC.height = 256;
  { const g = skyC.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, th.sky[0]); gr.addColorStop(0.42, th.sky[1]); gr.addColorStop(0.5, th.sky[2]); gr.addColorStop(1, th.fog); g.fillStyle = gr; g.fillRect(0, 0, 4, 256); }
  const skyT = new THREE.CanvasTexture(skyC); skyT.colorSpace = THREE.SRGBColorSpace; disposables.push(skyT);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 16), new THREE.MeshBasicMaterial({ map: skyT, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -2; group.add(sky);
  const sunDir = new THREE.Vector3(...th.sunDir).normalize();
  const sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex(), color: '#fff6e0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  sunDisc.scale.set(90, 90, 1); sunDisc.renderOrder = -1; group.add(sunDisc);
  const clouds = [];
  {
    const rr = rnd(5 + map.W);
    for (let k = 0; k < (fancy ? 16 : 7); k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex(), color: map.theme === 'winter' ? '#e8eef4' : '#ffffff', transparent: true, opacity: 0.85, depthWrite: false, fog: false }));
      const a = rr() * 6.28, d = 380 + rr() * 150, s = 120 + rr() * 140;
      sp.position.set(W / 2 + Math.sin(a) * d, 120 + rr() * 90, D / 2 + Math.cos(a) * d); sp.scale.set(s, s * 0.45, 1); sp.renderOrder = -1;
      group.add(sp); clouds.push({ sp, a, d, sp0: 0.004 + rr() * 0.004 });
    }
  }
  const hemiL = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemiI);
  group.add(hemiL, new THREE.AmbientLight('#ffffff', th.amb));
  const sun = new THREE.DirectionalLight(th.sun, th.sunI);
  sun.position.set(W / 2 + sunDir.x * 90, sunDir.y * 90, D / 2 + sunDir.z * 90);
  sun.target.position.set(W / 2, 0, D / 2);
  if (shadows) {
    sun.castShadow = true;
    const s = G.shadows === 'low' ? 1024 : G.shadows === 'medium' ? 2048 : 4096;
    sun.shadow.mapSize.set(s, s);
    const half = Math.max(W, D) * 0.62, cam = sun.shadow.camera;
    cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half; cam.near = 10; cam.far = 220;
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
    if (G.shadows !== 'low') sun.shadow.radius = 2;
  }
  group.add(sun, sun.target);

  // ---------- snow ----------
  let snow = null;
  if (map.theme === 'winter' && fancy) {
    const n = G.effects === 'high' ? 2600 : 1300, pos = new Float32Array(n * 3), rr = rnd(3);
    for (let i = 0; i < n; i++) { pos[i * 3] = rr() * 70 - 35; pos[i * 3 + 1] = rr() * 22; pos[i * 3 + 2] = rr() * 70 - 35; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    snow = new THREE.Points(geo, new THREE.PointsMaterial({ color: '#ffffff', size: 0.09, map: puffTex(), transparent: true, opacity: 0.9, depthWrite: false }));
    snow.frustumCulled = false; group.add(snow); disposables.push(geo);
  }

  // ---------- the round's things ----------
  // sparks / dust / glitter: a small pool of sprites flying and fading
  const sparks = [];
  const sparkMat = (col, additive) => new THREE.SpriteMaterial({ map: puffTex(), color: col, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  function burst(x, y, z, col, n = 14, o = {}) {
    for (let k = 0; k < n; k++) {
      if (sparks.length > 160) { const s0 = sparks.shift(); group.remove(s0.sp); s0.sp.material.dispose(); }
      const sp = new THREE.Sprite(sparkMat(col, o.add !== false));
      const a = Math.random() * 6.28, up = o.up ?? 2.5, spd = (o.speed ?? 2.4) * (0.4 + Math.random() * 0.8);
      sp.position.set(x, y, z);
      const s = (o.size ?? 0.22) * (0.6 + Math.random() * 0.8); sp.scale.set(s, s, 1);
      group.add(sp);
      sparks.push({ sp, v: [Math.sin(a) * spd, up * (0.5 + Math.random()), Math.cos(a) * spd], life: (o.life ?? 0.7) * (0.6 + Math.random() * 0.7), t: 0, g: o.g ?? 6, grow: o.grow ?? 0, s });
    }
  }
  // gems: crystals that turn and bob, a soft glow under each
  const gemGeo = new THREE.OctahedronGeometry(0.22, 0); gemGeo.scale(1, 1.45, 1);
  const gemMats = [new THREE.MeshStandardMaterial({ color: '#3ae8d0', emissive: '#0a8a7a', emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.3, envMap: env, flatShading: true }), new THREE.MeshStandardMaterial({ color: '#ffd24a', emissive: '#a06a00', emissiveIntensity: 0.9, roughness: 0.15, metalness: 0.6, envMap: env, flatShading: true })];
  const gemMesh = gemMats.map(m => { const im = new THREE.InstancedMesh(gemGeo, m, 48); im.count = 0; im.frustumCulled = false; im.castShadow = shadows; group.add(im); return im; });
  const glowGeo = new THREE.PlaneGeometry(1, 1); glowGeo.rotateX(-Math.PI / 2);
  const glowMats = ['#3ae8d0', '#ffd24a'].map(c => new THREE.MeshBasicMaterial({ map: puffTex(), color: c, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
  const glowMesh = glowMats.map(m => { const im = new THREE.InstancedMesh(glowGeo, m, 48); im.count = 0; im.frustumCulled = false; group.add(im); return im; });
  let gemList = [];
  const gemObj = new THREE.Object3D();
  function setGems(list) { gemList = list.map(g => ({ ...g, born: g.born ?? performance.now() / 1000 })); }
  // smoke screens
  const smokes = [];
  function addSmoke(x, z, time = HD.smoke.time) {
    const parts = [], n = fancy ? 46 : 26, R = HD.smoke.r, rr = rnd((x * 100 + z) | 0);
    for (let k = 0; k < n; k++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smokeTex(), color: mixc('#d8dcdc', '#a8acae', rr()), transparent: true, opacity: 0, depthWrite: false }));
      const a = rr() * 6.28, d = Math.sqrt(rr()) * R * 0.9, y = 0.4 + rr() * 2.6;
      sp.position.set(x, 0.5, z); sp.userData = { tx: x + Math.sin(a) * d, ty: y, tz: z + Math.cos(a) * d, s: 2.4 + rr() * 2.2, spin: (rr() - 0.5) * 0.4, ph: rr() * 6 };
      group.add(sp); parts.push(sp);
    }
    smokes.push({ parts, t: 0, time });
    burst(x, 0.4, z, '#e8ecec', 10, { add: false, size: 1.2, speed: 4, up: 1.5, life: 1.2, g: 0, grow: 2 });
  }
  // your own mines (nobody else sees them)
  const mineGroup = new THREE.Group(); group.add(mineGroup);
  const mineLights = [];
  function setMines(list) {
    for (const c of [...mineGroup.children]) { mineGroup.remove(c); }
    mineLights.length = 0;
    for (const [x, z] of list) {
      const g = new THREE.Group(); g.position.set(x, 0, z);
      const body = new THREE.Mesh(cyl(0.24, 0.27, 0.07, 14), matFor('metal')); body.position.y = 0.035;
      const ring = new THREE.Mesh(tor(0.2, 0.015, 4, 18), new THREE.MeshBasicMaterial({ color: '#f2c230' })); ring.rotation.x = Math.PI / 2; ring.position.y = 0.075;
      const led = new THREE.Mesh(sph(0.04, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff3a2a' })); led.position.y = 0.09;
      g.add(body, ring, led); mineGroup.add(g); mineLights.push(led);
    }
  }
  function mineBurst(x, z) { burst(x, 0.2, z, '#ffb02a', 18, { speed: 3.5, up: 3, life: 0.5 }); burst(x, 0.3, z, '#f4f4f4', 8, { add: false, size: 0.9, speed: 1.5, up: 0.8, life: 0.9, g: 0, grow: 1.5 }); }
  // the hunter's hint: a ring on the ground round where a hider is
  let hint = null;
  function showHint(x, z, rad, time = HD.hint.time) {
    if (hint) { group.remove(hint.g); hint.g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
    const g = new THREE.Group(); g.position.set(x, 0.05, z);
    const ringM = new THREE.MeshBasicMaterial({ color: '#ff4a3a', transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(new THREE.RingGeometry(rad - 0.25, rad, 64), ringM); ring.rotation.x = -Math.PI / 2;
    const fill = new THREE.Mesh(new THREE.CircleGeometry(rad, 64), new THREE.MeshBasicMaterial({ color: '#ff4a3a', transparent: true, opacity: 0.08, depthWrite: false })); fill.rotation.x = -Math.PI / 2; fill.position.y = -0.01;
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, 3, 64, 1, true), new THREE.MeshBasicMaterial({ color: '#ff4a3a', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending })); wall.position.y = 1.5;
    g.add(fill, ring, wall); group.add(g);
    hint = { g, ringM, wall, t: 0, time };
  }
  // a shot: a streak from the gun to where it stopped, dust there
  const tracers = [];
  function tracer(o, e, hit) {
    const a = new THREE.Vector3(...o), b = new THREE.Vector3(...e), l = a.distanceTo(b);
    if (l < 0.3) return;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, l, 4, 1, true), new THREE.MeshBasicMaterial({ color: '#fff0b0', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.position.copy(a).lerp(b, 0.5); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    group.add(m); tracers.push({ m, t: 0 });
    if (!hit) burst(e[0], e[1], e[2], '#b8a890', 7, { add: false, size: 0.35, speed: 1.2, up: 1.2, life: 0.6, g: 2, grow: 0.8 });
  }

  // ---------- each frame ----------
  let wT = 0;
  function update(dt, t, cam) {
    for (const m of movers) m.update(dt, t);
    wT += dt;
    for (const m of waterMats) if (m.normalMap) { m.normalMap.offset.set(wT * 0.012, wT * 0.02); }
    if (cam) {
      sky.position.copy(cam.position);
      sunDisc.position.copy(cam.position).addScaledVector(sunDir, 500);
      if (snow) { const P = snow.geometry.attributes.position; for (let i = 0; i < P.count; i++) { let y = P.getY(i) - dt * (1.2 + (i % 5) * 0.12), x = P.getX(i) + Math.sin(t * 0.7 + i) * dt * 0.3; if (y < 0) y += 22; const cx = cam.position.x, cz = cam.position.z; let px = x, pz = P.getZ(i); if (px - cx > 35) px -= 70; if (px - cx < -35) px += 70; if (pz - cz > 35) pz -= 70; if (pz - cz < -35) pz += 70; P.setXYZ(i, px, y, pz); } P.needsUpdate = true; }
    }
    for (const c of clouds) { c.a += c.sp0 * dt * 0.1; c.sp.position.x = W / 2 + Math.sin(c.a) * c.d; c.sp.position.z = D / 2 + Math.cos(c.a) * c.d; }
    // gems
    const now = performance.now() / 1000, n = [0, 0];
    for (const g of gemList) {
      const k = g.gold ? 1 : 0, age = now - g.born, pop = Math.min(1, age / 0.35), s = pop < 1 ? pop * (1.3 - 0.3 * pop) : 1, fade = g.fadeAt ? Math.max(0, 1 - (now - g.fadeAt) / 0.4) : 1;
      gemObj.position.set(g.x, 0.75 + Math.sin(t * 2.2 + g.id) * 0.1, g.z); gemObj.rotation.set(0, t * 1.6 + g.id, 0); gemObj.scale.setScalar(s * fade * (g.gold ? 1.25 : 1)); gemObj.updateMatrix();
      gemMesh[k].setMatrixAt(n[k], gemObj.matrix);
      gemObj.position.set(g.x, 0.03, g.z); gemObj.rotation.set(0, 0, 0); gemObj.scale.setScalar((1.4 + Math.sin(t * 3 + g.id) * 0.15) * s * fade); gemObj.updateMatrix();
      glowMesh[k].setMatrixAt(n[k], gemObj.matrix);
      n[k]++;
    }
    for (const k of [0, 1]) { gemMesh[k].count = glowMesh[k].count = n[k]; gemMesh[k].instanceMatrix.needsUpdate = true; glowMesh[k].instanceMatrix.needsUpdate = true; }
    gemList = gemList.filter(g => !g.fadeAt || now - g.fadeAt < 0.4);
    // smoke
    for (const s of [...smokes]) {
      s.t += dt;
      const grow = Math.min(1, s.t / 1.1), out = Math.max(0, Math.min(1, (s.time - s.t) / 1.6));
      for (const sp of s.parts) {
        const u = sp.userData, e = 1 - (1 - grow) ** 3;
        const ease = Math.min(1, dt * 3);
        sp.position.set(sp.position.x + (u.tx - sp.position.x) * ease, 0.5 + (u.ty - 0.5) * e + Math.sin(t * 0.6 + u.ph) * 0.08, sp.position.z + (u.tz - sp.position.z) * ease);
        const sc = u.s * (0.4 + 0.6 * e) * (1 + (1 - out) * 0.3); sp.scale.set(sc, sc, 1);
        sp.material.opacity = 0.92 * Math.min(1, s.t / 0.25) * out; sp.material.rotation += u.spin * dt;
      }
      if (s.t > s.time) { for (const sp of s.parts) { group.remove(sp); sp.material.dispose(); } smokes.splice(smokes.indexOf(s), 1); }
    }
    // mines blink, the hint pulses
    const on = (t % 1.2) < 0.15;
    for (const l of mineLights) l.visible = on;
    if (hint) { hint.t += dt; const k = Math.max(0, Math.min(1, (hint.time - hint.t) / 1.5)); hint.ringM.opacity = (0.55 + Math.sin(t * 5) * 0.3) * k; hint.wall.material.opacity = 0.12 * k; if (hint.t > hint.time) { group.remove(hint.g); hint.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); hint = null; } }
    for (const tr of [...tracers]) { tr.t += dt; tr.m.material.opacity = Math.max(0, 0.9 - tr.t * 7); if (tr.t > 0.14) { group.remove(tr.m); tr.m.geometry.dispose(); tr.m.material.dispose(); tracers.splice(tracers.indexOf(tr), 1); } }
    for (const s of [...sparks]) {
      s.t += dt;
      s.v[1] -= s.g * dt;
      s.sp.position.x += s.v[0] * dt; s.sp.position.y = Math.max(0.03, s.sp.position.y + s.v[1] * dt); s.sp.position.z += s.v[2] * dt;
      const k = 1 - s.t / s.life, sc = s.s * (1 + s.grow * (s.t / s.life));
      s.sp.scale.set(sc, sc, 1); s.sp.material.opacity = Math.max(0, k);
      if (s.t >= s.life) { group.remove(s.sp); s.sp.material.dispose(); sparks.splice(sparks.indexOf(s), 1); }
    }
  }

  function dispose() {
    const keep = new Set(geoCache.values());
    group.traverse(o => {
      if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose();
      if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.dispose();
    });
    for (const t of disposables) if (t.dispose) t.dispose();
    gemGeo.dispose(); glowGeo.dispose();
  }

  return {
    group, fog, sun, hemi: hemiL, update, dispose, setGems, addSmoke, setMines, mineBurst, showHint, tracer, burst,
    gemTake(id, gold) { const g = gemList.find(q => q.id === id); if (g) { burst(g.x, 0.8, g.z, gold || g.gold ? '#ffd24a' : '#3ae8d0', 16, { speed: 2, up: 2.6, life: 0.7, size: 0.18 }); g.fadeAt = performance.now() / 1000 - 0.3; } },
    gemFade(id) { const g = gemList.find(q => q.id === id); if (g && !g.fadeAt) g.fadeAt = performance.now() / 1000; },
    gemAdd(g) { if (!gemList.some(q => q.id === g.id)) gemList.push({ ...g, born: performance.now() / 1000 }); },
    clearRound() { gemList = []; for (const s of smokes) for (const sp of s.parts) { group.remove(sp); sp.material.dispose(); } smokes.length = 0; setMines([]); if (hint) { hint.time = 0; } },
    surface: (x, z) => hdSurface(map, x, z),
  };
}
