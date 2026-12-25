// Blend In: the townspeople (our own design). Every person, townsperson or hider, is built from a random outfit
// (hdlogic.js outfit(seed)): hair, hat, top, trousers / shorts / skirt, shoes, colours, glasses, scarves, bags… so
// nobody can be told apart by their looks. Same skeleton as the rest of the game's people (segments pelvis, chest,
// head, thighL…), so ragdoll.js can drop them. Each segment is ONE mesh with vertex colours (one material for the
// whole crowd: few draw calls). Also the hunter (a long dark coat, a hat, a pistol) and the things people hold.
import * as THREE from 'three';
import { A, POSES, EMOTES } from './hdlogic.js';

// ---------- shared geometry and materials ----------
const geoCache = new Map();
const G = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
const box = (w, h, d) => G(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (rt, rb, h, s = 10, open = false) => G(`c${rt},${rb},${h},${s},${open}`, () => new THREE.CylinderGeometry(rt, rb, h, s, 1, open));
const sph = (r, ws = 12, hs = 9, ps = 0, pl = Math.PI * 2, ts = 0, tl = Math.PI) => G(`s${r},${ws},${hs},${ps},${pl},${ts},${tl}`, () => new THREE.SphereGeometry(r, ws, hs, ps, pl, ts, tl));
const tor = (r, t, rs = 6, ts = 14, arc = Math.PI * 2) => G(`t${r},${t},${rs},${ts},${arc}`, () => new THREE.TorusGeometry(r, t, rs, ts, arc));
const cone = (r, h, s = 10) => G(`k${r},${h},${s}`, () => new THREE.ConeGeometry(r, h, s));

// ---------- cloth, hair and limbs: shapes turned round an upright axis ----------
// a profile = points [radius, height] listed so that the outside is on the right hand while walking along it (up an outer
// wall, inwards over a top). ang = turned from +z (the front) towards +x.
const lerpAt = (tab, y) => { if (typeof tab === 'number') return tab; if (y <= tab[0][0]) return tab[0][1]; for (let i = 1; i < tab.length; i++) if (y <= tab[i][0]) { const [y0, v0] = tab[i - 1], [y1, v1] = tab[i]; return v0 + (v1 - v0) * (y - y0) / (y1 - y0 || 1); } return tab[tab.length - 1][1]; };
// a radius of a profile at a height
const rAt = (prof, y) => lerpAt(prof.map(([r, h]) => [h, r]), y);
// the same profile with extra points at these heights (so that a stripe can end exactly there)
const withRows = (prof, ys) => { const out = prof.slice(); for (const y of ys) if (y > prof[0][1] && y < prof[prof.length - 1][1] && !out.some(p => Math.abs(p[1] - y) < 1e-4)) out.push([rAt(prof, y), y]); return out.sort((p, q) => p[1] - q[1]); };
// runs: profiles, each smooth in itself, sharp edges between them. open: half the angle left out at the front (a number, or
// a table [height, angle]); arc: [from, to] instead (numbers or tables)
function rev(runs, { seg = 14, open = 0, arc = null } = {}) {
  return G('v' + JSON.stringify([runs, seg, open, arc]), () => {
    const P = [], N = [], A0 = y => arc ? lerpAt(arc[0], y) : lerpAt(open, y), A1 = y => arc ? lerpAt(arc[1], y) : Math.PI * 2 - lerpAt(open, y);
    for (const run of runs) {
      const nrm = run.map((_, i) => { const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; });
      const at = (i, j) => { const [r, y] = run[i], a = A0(y) + (A1(y) - A0(y)) * j / seg, s = Math.sin(a), c = Math.cos(a), n = nrm[i]; return [[r * s, y, r * c], [n[0] * s, n[1], n[0] * c]]; };
      for (let i = 0; i + 1 < run.length; i++) for (let j = 0; j < seg; j++) {
        const a = at(i, j), b = at(i, j + 1), c = at(i + 1, j + 1), d = at(i + 1, j);
        if (run[i][0] > 1e-6) for (const q of [a, b, c]) { P.push(...q[0]); N.push(...q[1]); }
        if (run[i + 1][0] > 1e-6) for (const q of [a, c, d]) { P.push(...q[0]); N.push(...q[1]); }
      }
    }
    return made(P, N);
  });
}
function made(P, N) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  if (N) g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); else g.computeVertexNormals();
  return g;
}
// a piece of cloth t thick: outside, inside, hem, top edge, and its two front edges where it is open
function shell(prof, { t = 0.008, seg = 14, open = 0, arc = null } = {}) {
  return G('w' + JSON.stringify([prof, t, seg, open, arc]), () => {
    const inn = prof.map(([r, y]) => [Math.max(0.001, r - t), y]), a = prof[0], b = prof[prof.length - 1], ia = inn[0], ib = inn[inn.length - 1];
    const g = rev([prof, [b, ib], inn.slice().reverse(), [ia, a]], { seg, open, arc });
    if (!open && !arc) return g;
    const P = Array.from(g.attributes.position.array), N = Array.from(g.attributes.normal.array);
    for (const side of [0, 1]) for (let i = 0; i + 1 < prof.length; i++) {
      const y0 = prof[i][1], y1 = prof[i + 1][1], ang = y => arc ? lerpAt(arc[side], y) : side ? Math.PI * 2 - lerpAt(open, y) : lerpAt(open, y), pt = (r, y) => [r * Math.sin(ang(y)), y, r * Math.cos(ang(y))];
      const q = [pt(prof[i][0], y0), pt(prof[i + 1][0], y1), pt(inn[i + 1][0], y1), pt(inn[i][0], y0)], am = ang((y0 + y1) / 2), k = side ? 1 : -1, n = [Math.cos(am) * k, 0, -Math.sin(am) * k];
      for (const o of side ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) { P.push(...q[o]); N.push(...n); }
    }
    return made(P, N);
  });
}
// a flat band (a strap, a tie) along points, each with the way it faces out
function ribbon(pts, w, t = 0.006) {
  return G('r' + JSON.stringify([pts, w, t]), () => {
    const V = (p) => new THREE.Vector3(...p), P = [], C = pts.map(([p, n], i) => {
      const a = V(pts[Math.max(0, i - 1)][0]), b = V(pts[Math.min(pts.length - 1, i + 1)][0]), T = b.sub(a).normalize(), O = V(n).normalize(), S = new THREE.Vector3().crossVectors(T, O).normalize().multiplyScalar(w / 2), c = V(p), up = O.clone().multiplyScalar(t);
      return [c.clone().add(S).add(up), c.clone().sub(S).add(up), c.clone().sub(S), c.clone().add(S)];
    });
    const quad = (a, b, c, d) => { for (const q of [a, b, c, a, c, d]) P.push(q.x, q.y, q.z); };
    for (let i = 0; i + 1 < C.length; i++) for (let k = 0; k < 4; k++) { if (k === 2) continue; const m = (k + 1) % 4; quad(C[i][k], C[i + 1][k], C[i + 1][m], C[i][m]); }
    quad(C[0][0], C[0][1], C[0][2], C[0][3]); const L = C[C.length - 1]; quad(L[3], L[2], L[1], L[0]);
    return made(P);
  });
}
// a skin over rings of points (all rings the same number of points, going round clockwise seen from the end), its ends closed
function loft(key, rings, flat) {
  return G('l' + key, () => {
    const n = rings[0].length, P = rings.flat(2), I = [];
    for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < n; i++) { const a = k * n + i, b = k * n + (i + 1) % n; I.push(a, b, b + n, a, b + n, a + n); }
    for (let i = 1; i + 1 < n; i++) { I.push(0, i + 1, i); const e = (rings.length - 1) * n; I.push(e, e + i, e + i + 1); }
    let g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I);
    if (flat) g = g.toNonIndexed();
    g.computeVertexNormals();
    return g;
  });
}
const SHOE = [[-0.072, 0.03, 0.062], [-0.06, 0.042, 0.082], [-0.02, 0.046, 0.088], [0.03, 0.047, 0.074], [0.085, 0.05, 0.05], [0.13, 0.046, 0.038], [0.16, 0.031, 0.027], [0.172, 0.012, 0.014]];
const shoeTop = () => loft('shoe', SHOE.map(([z, w, h]) => [0, 1, 2, 3, 4, 5].map(i => { const a = Math.PI * i / 5; return [w * Math.cos(a), h * Math.sin(a) ** 0.7, z]; })));
const shoeSole = () => loft('sole', SHOE.map(([z, w]) => [z + Math.sign(z) * 0.004, w + 0.004]).map(([z, w]) => [[w, 0, z], [w, 0.016, z], [-w, 0.016, z], [-w, 0, z]]), true);

// hair: the skull's own shape, a little bigger, down to a hairline that runs from the forehead over the ears to the nape
const SKULL = [0.1034, 0.1232, 0.11];
const skull = () => G('skull', () => {
  const g = new THREE.SphereGeometry(1, 16, 12), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = Math.max(0, -y), k = 1 - 0.16 * t * t; p.setXYZ(i, x * SKULL[0] * k, y * SKULL[1] * (1 + 0.05 * t), z * SKULL[2] * (z > 0 ? 1 : k) + 0.012 * t * Math.max(0, z)); }
  g.computeVertexNormals();
  return g;
});
function hairCap(style, hat) {
  return G(`h${style}${hat ? 1 : 0}`, () => {
    const curly = style === 4, tied = style === 3 || style === 5, fringe = style === 1 && !hat ? 0.5 : style === 2 ? 0.6 : 0.68;
    const line = [[0, fringe], [0.75, fringe - 0.02], [1.08, 0.16], [1.2, hat ? 0.06 : -0.1], [1.34, hat ? 0.1 : -0.02], [1.48, 0.3], [1.72, 0.3], [1.95, -0.12], [2.3, tied ? -0.42 : -0.6], [Math.PI, tied ? -0.5 : -0.78]];
    const cols = curly ? 30 : 24, rows = curly ? 9 : 7, thick = hat ? 0.006 : { 0: 0.008, 1: 0.016, 2: 0.013, 3: 0.009, 4: 0.02, 5: 0.009 }[style];
    const P = [0, SKULL[1] + thick, 0.003], I = [];
    for (let i = 1; i <= rows; i++) for (let j = 0; j < cols; j++) {
      const v = i / rows, az = j / cols * Math.PI * 2, a = az > Math.PI ? Math.PI * 2 - az : az, e = Math.PI / 2 + (lerpAt(line, a) - Math.PI / 2) * v;
      const d = [Math.cos(e) * Math.sin(az), Math.sin(e), Math.cos(e) * Math.cos(az)], r = 1 / Math.hypot(d[0] / SKULL[0], d[1] / SKULL[1], d[2] / SKULL[2]);
      let th = thick;
      if (style === 1 && !hat) th += 0.012 * Math.max(0, 1 - a / 1.1) * Math.sin(Math.min(1, v * 1.15) * Math.PI / 2) + 0.003 * Math.sin(az * 7);                      // a full fringe
      if (curly && (!hat || e < 0.1 && a > 1.6)) th += 0.013 * Math.abs(Math.sin(az * 5 + (i % 2) * 1.6)) + (hat ? 0.012 : 0);
      if (v > 0.99) th = curly ? 0.004 : -0.002; else if (v > 0.86 && !curly) th *= 0.85;
      P.push(d[0] * (r + th), d[1] * (r + th), d[2] * (r + th) + 0.003);
    }
    const at = (i, j) => i === 0 ? 0 : 1 + (i - 1) * cols + j % cols;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { I.push(at(i, j), at(i + 1, j), at(i + 1, j + 1)); if (i) I.push(at(i, j), at(i + 1, j + 1), at(i, j + 1)); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
    return g;
  });
}
// a cap's peak: a curved tongue
const peak = () => loft('peak', Array.from({ length: 9 }, (_, i) => { const a = -1.05 + i * 2.1 / 8, x = Math.sin(a), k = Math.cos(a), out = 0.115 + 0.085 * Math.max(0, k * 2 - 1) ** 0.5, dy = -0.03 * x * x; const at = (r, y) => [r * x, y + dy, r * k * 1.04]; return [at(0.108, 0), at(0.108, 0.009), at(out, 0.001), at(out, -0.006)]; }));

let MATS = null;
// lite: Low graphics (Lambert, no shine)
export function personMaterials(lite = false) {
  if (MATS && MATS.lite === lite) return MATS;
  MATS = lite
    ? { lite, body: new THREE.MeshLambertMaterial({ vertexColors: true }), shiny: new THREE.MeshLambertMaterial({ vertexColors: true }) }
    : { lite, body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0 }), shiny: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.25 }) };
  return MATS;
}

const _c = new THREE.Color(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _v = new THREE.Vector3(), _s = new THREE.Vector3(), _n = new THREE.Matrix3(), _p = new THREE.Vector3();
// one segment's parts, gathered into a single mesh with a colour per vertex
class Parts {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.clo = []; this.cloth = 0; this.shinyPos = []; this.shinyNor = []; this.shinyCol = []; }
  // geo, '#colour' (or THREE.Color, or a function (height) → '#colour', asked once a triangle), position, rotation (x y z),
  // scale (x y z), shiny. While `cloth` is 1 the parts hang on the legs below the hips (skirts, coat tails: see bake)
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shiny = false) {
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    _n.getNormalMatrix(_m);
    const by = typeof color === 'function' ? color : null;
    if (typeof color === 'string') _c.set(color); else if (!by) _c.copy(color);
    const P = geo.attributes.position, N = geo.attributes.normal, idx = geo.index;
    const pos = shiny ? this.shinyPos : this.pos, nor = shiny ? this.shinyNor : this.nor, col = shiny ? this.shinyCol : this.col;
    const n = idx ? idx.count : P.count;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx.getX(k) : k;
      if (by && k % 3 === 0) _c.set(by((P.getY(i) + P.getY(idx ? idx.getX(k + 1) : k + 1) + P.getY(idx ? idx.getX(k + 2) : k + 2)) / 3));
      if (!shiny) this.clo.push(this.cloth);
      _p.fromBufferAttribute(P, i).applyMatrix4(_m); pos.push(_p.x, _p.y, _p.z);
      _p.fromBufferAttribute(N, i).applyMatrix3(_n).normalize(); nor.push(_p.x, _p.y, _p.z);
      col.push(_c.r, _c.g, _c.b);
    }
  }
  build(seg, mats) {
    for (const [pos, nor, col, mat] of [[this.pos, this.nor, this.col, mats.body], [this.shinyPos, this.shinyNor, this.shinyCol, mats.shiny]]) {
      if (!pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      if (pos === this.pos && this.clo.some(Boolean)) g.setAttribute('cloth', new THREE.Float32BufferAttribute(this.clo, 1));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = true; mesh.receiveShadow = false;
      seg.add(mesh);
    }
  }
}
// a colour a little darker / lighter (k < 1 darker)
const tone = (hex, k) => { const c = new THREE.Color(hex); c.multiplyScalar(k); return c; };
const mix = (a, b, k) => new THREE.Color(a).lerp(new THREE.Color(b), k);

function segment(parent, name, rag, half, offsetY, mats, build) {
  const seg = new THREE.Group();
  seg.position.y = offsetY;
  const parts = new Parts();
  build(parts);
  parts.build(seg, mats);
  parent.add(seg);
  rag[name] = { seg, half };
  return seg;
}

// ---------- held things (shown only in the poses that use them) ----------
function heldThings(hand, mats, theme) {
  const out = {};
  const mk = (name, build) => { const g = new THREE.Group(); const p = new Parts(); build(p); p.build(g, mats); g.visible = false; hand.add(g); out[name] = g; return g; };
  mk('phone', p => { p.add(box(0.07, 0.14, 0.012), '#1b1d22', 0, 0.0, 0.03, 0.35, 0, 0); p.add(box(0.062, 0.122, 0.004), '#5aa0e0', 0, 0.0, 0.038, 0.35, 0, 0); });
  mk('broom', p => {
    const snow = theme === 'winter';
    p.add(cyl(0.016, 0.016, 1.35, 6), snow ? '#3a5a8a' : '#a0743e', 0, -0.05, 0.0);
    if (snow) { p.add(box(0.36, 0.26, 0.03), '#d84a2a', 0, -0.78, 0.06, 0.5, 0, 0); p.add(box(0.36, 0.04, 0.05), '#2a2a2a', 0, -0.66, 0.0, 0.5, 0, 0); }
    else { p.add(box(0.07, 0.06, 0.26), '#6a4a2a', 0, -0.74, 0.0); p.add(cone(0.15, 0.22, 8), '#d8b866', 0, -0.88, 0.0, Math.PI, 0, 0, 1, 1, 0.45); }
  });
  mk('can', p => { p.add(cyl(0.085, 0.095, 0.17, 10), '#3a8a5a', 0, -0.1, 0.05); p.add(cyl(0.012, 0.018, 0.26, 6), '#3a8a5a', 0, -0.05, 0.2, -1.0, 0, 0); p.add(tor(0.06, 0.012, 5, 10, Math.PI), '#2a6a44', 0, -0.0, 0.03, 0, Math.PI / 2, 0); });
  mk('rod', p => { p.add(cyl(0.012, 0.007, 2.1, 6), '#2a2a2a', 0, -0.05, -0.95, -Math.PI / 2 + 0.55, 0, 0); p.add(cyl(0.03, 0.03, 0.05, 8), '#b0b0b0', 0, -0.06, 0.02, 0, 0, Math.PI / 2); });
  mk('cup', p => { p.add(cyl(0.04, 0.032, 0.1, 10), theme === 'winter' ? '#c8402e' : '#f2efe6', 0, -0.07, 0.05); p.add(cyl(0.041, 0.041, 0.014, 10), '#5a3a2a', 0, -0.018, 0.05); });
  mk('handset', p => { p.add(box(0.045, 0.2, 0.05), '#1b1d22', 0, 0.02, 0.06); });
  mk('bread', p => { p.add(sph(0.05, 8, 6), '#e0c070', 0, -0.06, 0.08, 0, 0, 0, 1.6, 0.8, 0.9); });
  mk('bauble', p => { p.add(sph(0.05, 10, 8), '#d82a3a', 0, -0.12, 0.04, 0, 0, 0, 1, 1, 1, true); p.add(cyl(0.004, 0.004, 0.08, 4), '#d8c070', 0, -0.05, 0.04); });
  return out;
}

// the chest and shoulders under any top, up to the neck (in the chest segment's own heights)
const TORSO = [[0.158, -0.25], [0.16, -0.2], [0.17, -0.09], [0.186, 0.04], [0.196, 0.11], [0.197, 0.155], [0.184, 0.188], [0.148, 0.217], [0.1, 0.24], [0.056, 0.258]];
// ---------- a person in a random outfit ----------
// o: an outfit from hdlogic.js outfit(); theme: 'sunny' | 'winter' | 'station'
export function makePerson(o, theme = 'sunny', lite = false, bakeIt = true) {
  const mats = personMaterials(lite);
  const root = new THREE.Group();
  const rag = {};
  const skin = o.skin, top = o.topCol, top2 = o.top2, legs = o.legCol, shoe = o.shoes, hair = o.hairCol;
  const longSleeve = o.top !== 0 && o.top !== 6, coat = o.top === 5, jacket = o.top === 2 || coat;
  const sleeveCol = o.top === 6 ? top2 : top;
  const shirtUnder = jacket || o.top === 6 ? top2 : top;
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);

  // bare legs wear tights in the snow
  const bareCol = theme === 'winter' ? '#2a2a30' : skin, skirt = o.legs === 3, shorts = o.legs === 2, bare = skirt || shorts;

  // ---- hips: trousers, belt, a skirt or the tail of a long coat, a shoulder bag ----
  segment(hips, 'pelvis', rag, [0.16, 0.1, 0.11], 0, mats, p => {
    // The waist follows the body's girth (in steps: the shapes are kept). Under a top that hangs over the belt it goes in and
    // ends inside the hem, or trousers and skirts come through hoodies, waistcoats and coats
    const hangs = o.top === 1 || o.top === 2 || o.top === 3 || coat || o.top === 6, g = Math.round(o.girth * 20) / 20, w = (q) => Math.round(q * g * 1e4) / 1e4;
    const waist = hangs ? [[0.168, -0.015], [0.145, 0.035], [0.125, 0.07]] : [[0.171, 0], [w(0.166), 0.06], [w(0.16), 0.1]], end = waist[2];
    p.add(rev([[[0, -0.15], [0.06, -0.14], [0.115, -0.105], [0.155, -0.05], ...waist], [end, [0, end[1]]]]), legs, 0, 0, 0, 0, 0, 0, 1, 1, 0.68);
    if (!skirt && !hangs) p.add(shell([[w(0.17), 0.06], [w(0.166), 0.1]], { t: 0.012 }), o.legs === 0 ? '#3a2a1e' : tone(legs, 0.7), 0, 0, 0, 0, 0, 0, 1, 1, 0.69);
    if (o.legs === 0 && !hangs) p.add(box(0.05, 0.035, 0.012), '#c8b070', 0, 0.08, w(0.168) * 0.69, 0, 0, 0, 1, 1, 1, true);
    if (skirt) {
      if (!hangs) p.add(shell([[w(0.172), 0.06], [w(0.167), 0.1]], { t: 0.012 }), tone(legs, 0.8), 0, 0, 0, 0, 0, 0, 1, 1, 0.7);
      const under = coat ? 0.9 : 1, prof = [[0.268, -0.46], [0.262, -0.4], [0.244, -0.28], [0.222, -0.16], ...(hangs ? [[0.188, -0.05], [0.166, 0], [0.147, 0.035], [0.127, 0.07]] : [[0.194, -0.05], [w(0.171), 0.07]])];
      p.cloth = 1; p.add(shell(prof.map(([q, y]) => [Math.round(q * under * 1e4) / 1e4, y]), { seg: 20 }), legs, 0, 0, 0, 0, 0, 0, 1, 1, coat ? 0.7 : 0.72); p.cloth = 0;
    }
    if (coat) { p.cloth = 1; p.add(shell([[0.264, -0.52], [0.258, -0.44], [0.24, -0.3], [0.222, -0.16], [0.204, -0.05], [w(0.189), 0.04], [w(0.185), 0.1]], { seg: 20, open: [[-0.52, 0.16], [-0.1, 0.05], [0, 0.01]] }), top, 0, 0, 0, 0, 0, 0, 1, 1, 0.7); p.cloth = 0; }
    if (o.acc === 5) { p.add(box(0.075, 0.17, 0.2), o.accCol, 0.225, -0.06, 0.0, 0, 0, 0.1); p.add(box(0.08, 0.075, 0.204), tone(o.accCol, 0.75), 0.227, -0.012, 0.0, 0, 0, 0.1); }
  });
  const thighs = [], shins = [];
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const tj = new THREE.Group();
    tj.position.set(sx * 0.092, -0.06, 0);
    hips.add(tj);
    segment(tj, 'thigh' + side, rag, [0.075, 0.21, 0.08], -0.21, mats, p => {
      const lc = bare ? bareCol : legs;
      p.add(rev([[[0.06, -0.22], [0.068, -0.1], [0.08, 0.06], [0.0875, 0.14], [0.083, 0.205], [0.052, 0.252], [0, 0.27]]], { seg: 11 }), lc);
      p.add(sph(0.0625, 9, 6), lc, 0, -0.216, 0);
      if (shorts) p.add(shell([[0.097, -0.07], [0.095, 0.04], [0.092, 0.14], [0.087, 0.205], [0.054, 0.255]], { t: 0.014, seg: 12 }), legs);
    });
    const kj = new THREE.Group();
    kj.position.y = -0.43;
    tj.add(kj);
    segment(kj, 'shin' + side, rag, [0.07, 0.23, 0.09], -0.22, mats, p => {
      if (bare) p.add(rev([[[0.037, -0.2], [0.043, -0.12], [0.057, 0.02], [0.06, 0.11], [0.058, 0.2]]], { seg: 11 }), bareCol, 0, 0, -0.004);
      else p.add(rev([[[0, -0.188], [0.056, -0.188]], [[0.056, -0.188], [0.056, -0.1], [0.06, 0.06], [0.061, 0.2]]], { seg: 11 }), legs);
      if (o.legs === 0) p.add(shell([[0.063, -0.19], [0.062, -0.145]], { seg: 11, t: 0.01 }), tone(legs, 1.2));
      if (bare && theme !== 'winter') p.add(shell([[0.046, -0.2], [0.049, -0.115]], { seg: 11, t: 0.01 }), '#f2efe6', 0, 0, -0.004);
      p.add(shoeTop(), shoe, 0, -0.231, 0);
      p.add(shoeSole(), theme === 'winter' ? '#2a2420' : tone(shoe, 0.55).lerp(new THREE.Color('#e8e4da'), shoe === '#f0eeea' ? 0.9 : 0), 0, -0.245, 0);
    });
    thighs.push(tj); shins.push(kj);
  }

  // ---- body: the top, its pattern, collar, buttons, a tie, a scarf, a backpack ----
  const spine = new THREE.Group();
  spine.position.y = 0.06;
  hips.add(spine);
  spine.scale.set(o.girth, 1, 0.95 + (o.girth - 1) * 0.6);
  const ZS = 0.67;
  // how far out the chest is at (x, height), e.g. for what lies on it; over = how thick the clothes over the shirt are
  const over = jacket ? 0.02 : 0, onChest = (x, y, back = false) => { const r = rAt(TORSO, Math.max(-0.25, Math.min(0.262, y))) + over, z = Math.sqrt(Math.max(0, r * r - x * x)) * ZS; return back ? -z : z; };
  segment(spine, 'chest', rag, [0.2, 0.25, 0.12], 0.25, mats, p => {
    const tc = shirtUnder, Z = [0, 0, 0, 0, 0, 0, 1, 1, ZS];
    const STRIPES = [0, 1, 2, 3].map(k => 0.17 - k * 0.11), stripes = o.pattern === 1 && !jacket, yoke = o.pattern === 2 && !jacket;
    const rows = stripes ? STRIPES.flatMap(y => [y - 0.0225, y + 0.0225]) : yoke ? [0.12] : [];
    p.add(rev([[[0, -0.25], [0.158, -0.25]], withRows(TORSO, rows)], { seg: 16 }), stripes ? y => STRIPES.some(q => Math.abs(y - q) < 0.0225) ? top2 : tc : yoke ? y => y > 0.12 ? top2 : tc : tc, ...Z);
    // something cut like the chest, k bigger, from one height to another
    const cut = (k, y0, y1, flare = 0) => { const q = withRows(TORSO, [y0, y1]).filter(([, y]) => y >= y0 - 1e-6 && y <= y1 + 1e-6).map(([r, y]) => [r + k, y]); if (y0 < -0.25) q.unshift([0.158 + k + flare, y0]); return q; };
    const collar = (col, r = 0.072, h = 0.035, gap = 0.28) => p.add(shell([[r + 0.008, 0.238], [r, 0.238 + h]], { seg: 12, open: gap }), col, 0, 0, 0.004, 0.12, 0, 0, 1, 1, 0.92);
    if (o.top === 2) {
      // an open jacket: the shirt showing down the middle, lapels turned back
      const op = [[-0.28, 0.42], [-0.05, 0.36], [0.12, 0.36], [0.25, 0.75]];
      p.add(shell(cut(0.018, -0.28, 0.25, 0.018), { seg: 16, open: op, t: 0.014 }), top, ...Z);
      for (const k of [0, 1]) { const a = [[0, 0.37], [0.12, 0.36], [0.24, 0.72]], b = [[0, 0.39], [0.12, 0.72], [0.15, 0.62], [0.24, 0.98]], neg = t => t.map(([y, v]) => [y, Math.PI * 2 - v]); p.add(shell(cut(0.024, 0, 0.24), { seg: 3, arc: k ? [neg(b), neg(a)] : [a, b], t: 0.006 }), tone(top, 0.8), ...Z); }
    } else if (coat) {
      // a long coat, buttoned: a V of shirt at the neck, lapels, buttons
      p.add(shell(cut(0.02, -0.27, 0.25), { seg: 18, open: [[-0.27, 0.004], [0.1, 0.004], [0.25, 0.7]], t: 0.014 }), top, ...Z);
      for (const k of [0, 1]) { const a = [[0.09, 0.004], [0.24, 0.66]], b = [[0.09, 0.02], [0.17, 0.62], [0.19, 0.52], [0.24, 0.95]], neg = t => t.map(([y, v]) => [y, Math.PI * 2 - v]); p.add(shell(cut(0.026, 0.09, 0.24), { seg: 3, arc: k ? [neg(b), neg(a)] : [a, b], t: 0.006 }), tone(top, 0.78), ...Z); }
      p.add(ribbon([[-0.26], [-0.15], [0], [0.09]].map(([y]) => [[0.0, y, onChest(0, y)], [0, 0, 1]]), 0.008, 0.002), tone(top, 0.6));
      for (let k = 0; k < 4; k++) { const y = 0.06 - k * 0.095; p.add(sph(0.011, 7, 5), '#2a2018', 0.03, y, onChest(0.03, y) + 0.002, 0, 0, 0, 1, 1, 0.5); }
    }
    if (o.top === 1) {
      // a hoodie: the hood lying on the back, a pocket, drawstrings, ribbed hem
      p.add(tor(0.08, 0.025, 8, 16), tone(top, 0.92), 0, 0.248, -0.016, Math.PI / 2 - 0.3, 0, 0, 1.12, 1, 1);
      p.add(sph(0.11, 14, 9), tone(top, 0.92), 0, 0.17, -0.113, 0.22, 0, 0, 1.12, 0.95, 0.32);
      p.add(shell(cut(0.01, -0.2, -0.06), { seg: 6, arc: [[[-0.2, -0.72], [-0.13, -0.72], [-0.06, -0.42]], [[-0.2, 0.72], [-0.13, 0.72], [-0.06, 0.42]]], t: 0.01 }), tone(top, 0.85), ...Z);
      for (const x of [-0.035, 0.035]) p.add(cyl(0.005, 0.005, 0.12, 5), '#f2efe6', x, 0.17, onChest(x, 0.17) + 0.008, -0.12, 0, 0);
      p.add(shell([[0.184, -0.275], [0.181, -0.225]], { t: 0.02 }), tone(top, 0.85), 0, 0, 0, 0, 0, 0, 1, 1, 0.72);
    }
    if (o.top === 3) { p.add(shell([[0.184, -0.275], [0.181, -0.225]], { t: 0.02 }), tone(top, 0.82), 0, 0, 0, 0, 0, 0, 1, 1, 0.72); p.add(tor(0.062, 0.015, 5, 12), tone(top, 0.82), 0, 0.258, 0.002, Math.PI / 2, 0, 0); }
    if (o.top === 4 || o.top === 6 || jacket) collar(jacket ? shirtUnder : o.top === 6 ? top2 : tone(top, 1.12), 0.066, 0.034);
    if (coat) collar(tone(top, 0.78), 0.084, 0.04, 0.8);
    if (o.top === 4) { p.add(ribbon([[-0.24], [-0.1], [0.05], [0.18], [0.235]].map(([y]) => [[0, y, onChest(0, y) + 0.0015], [0, 0.15, 1]]), 0.024, 0.002), tone(top, 0.9)); for (let k = 0; k < 4; k++) { const y = 0.17 - k * 0.11; p.add(sph(0.008, 6, 4), tone(top, 0.55), 0, y, onChest(0, y) + 0.003, 0, 0, 0, 1, 1, 0.5); } }
    if (o.top === 6) {
      // a waistcoat over a shirt
      const wc = '#' + _c.set(top).multiplyScalar(0.82).getHexString();
      p.add(shell(cut(0.012, -0.275, 0.2, 0.022), { seg: 16, open: [[-0.275, 0.16], [-0.23, 0.01], [0.04, 0.01], [0.2, 0.55]], t: 0.012 }), wc, ...Z);
      for (let k = 0; k < 3; k++) { const y = 0.02 - k * 0.09; p.add(sph(0.01, 6, 5), '#c8b070', 0.016, y, onChest(0.016, y) + 0.009, 0, 0, 0, 1, 1, 0.5, true); }
    }
    if (o.top === 0) p.add(tor(0.063, 0.01, 5, 12), tone(top, 0.85), 0, 0.255, 0.002, Math.PI / 2, 0, 0);
    const fine = (list) => list.flatMap((q, i) => i ? [1, 2, 3].map(j => { const p0 = list[i - 1]; return [p0[0] + (q[0] - p0[0]) * j / 3, p0[1] + (q[1] - p0[1]) * j / 3, q[2]]; }) : [q]);
    const lay = (list, k = 0.001) => fine(list).map(([x, y, b]) => { const z = onChest(x, y, b); return [[x, y, z + (b ? -k : k)], [x * 1.4, y > 0.2 ? 0.25 : 0, z / ZS / ZS]]; });
    if (o.acc === 6) { const k = jacket ? -0.011 : 0.003; p.add(box(0.034, 0.036, 0.024), o.accCol, 0, 0.226, onChest(0, 0.226) + k + 0.004); p.add(ribbon(lay([[0, 0.215], [0, 0.12], [0, 0.0], [0, -0.1]].slice(0, coat ? 2 : 4), k), 0.046, 0.006), o.accCol); }
    if (o.acc === 3) {
      p.add(tor(0.08, 0.032, 8, 16), o.accCol, 0, 0.262, 0.004, Math.PI / 2, 0, 0, 1.05, 1, 1);
      p.add(ribbon(lay([[0.055, 0.25], [0.06, 0.2], [0.065, 0.1], [0.065, -0.05]], 0.004), 0.075, 0.018), o.accCol);
      p.add(ribbon(lay([[0.065, -0.012], [0.065, -0.034]], 0.006), 0.077, 0.018), tone(o.accCol, 0.7));
    }
    if (o.acc === 4) {
      // a backpack: rounded, close to the back, its straps over the shoulders
      const z = onChest(0, 0, true) - 0.055, sack = (w, h, d) => loft(`sack${w},${h},${d}`, [[-0.5, 0.8], [-0.36, 1], [0.32, 1], [0.44, 0.9], [0.5, 0.6]].map(([y, k]) => Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2, c = Math.cos(a), q = Math.sin(a); return [Math.sign(c) * Math.abs(c) ** 0.5 * w / 2 * k, y * h, -Math.sign(q) * Math.abs(q) ** 0.5 * d / 2 * k]; })));
      p.add(sack(0.27, 0.37, 0.14), o.accCol, 0, 0.01, z);
      p.add(sack(0.2, 0.16, 0.06), tone(o.accCol, 0.82), 0, -0.07, z - 0.065);
      for (const sx of [-1, 1]) for (const b of [false, true]) { const q = [[sx * (b ? 0.105 : 0.132), b ? 0.05 : -0.14], [sx * 0.112, 0.08], [sx * 0.1, 0.17], [sx * 0.096, 0.212], [sx * 0.095, 0.2345]].map(([x, y]) => [x, y, b]); p.add(ribbon(lay(b ? q.reverse() : q, 0.002), 0.036, 0.009), tone(o.accCol, 0.6)); }
    }
    if (o.acc === 5) { const f = [[0.155, -0.24], [0.1, -0.12], [0.03, 0.02], [-0.04, 0.14], [-0.085, 0.215]]; p.add(ribbon(lay(f, 0.002), 0.03, 0.006), tone(o.accCol, 0.65)); p.add(ribbon(lay(f.map(([x, y]) => [x, y, true]).reverse(), 0.002), 0.03, 0.006), tone(o.accCol, 0.65)); }
  });

  // ---- head: face, hair, hat, glasses ----
  const neck = new THREE.Group();
  neck.position.y = 0.5;
  spine.add(neck);
  const head = segment(neck, 'head', rag, [0.12, 0.14, 0.12], 0.143, mats, p => {
    p.add(rev([[[0.056, -0.165], [0.05, -0.12], [0.05, -0.06]]], { seg: 10 }), skin, 0, 0, -0.004);
    p.add(skull(), skin, 0, 0, 0.003);
    p.add(sph(0.016, 8, 6), tone(skin, 0.94), 0, -0.014, 0.112, -0.25, 0, 0, 0.85, 1.35, 1.0);  // nose
    for (const ex of [-1, 1]) {
      p.add(sph(0.026, 6, 5), tone(skin, 0.95), ex * 0.104, -0.002, -0.002, 0, 0, 0, 0.5, 1, 0.8);     // ears
      p.add(sph(0.0145, 7, 5), '#f6f4ee', ex * 0.037, 0.018, 0.0955);                              // eyes
      p.add(sph(0.0095, 6, 4), '#1c1814', ex * 0.037, 0.018, 0.1045);
      p.add(box(0.036, 0.009, 0.01), tone(hair, 0.85), ex * 0.038, 0.046, 0.0965, -0.2, ex * 0.38, ex * -0.08);   // brows
    }
    for (const ex of [-1, 1]) p.add(box(0.024, 0.008, 0.01), tone(skin, 0.24), ex * 0.011, -0.0615, 0.1065, 0, ex * 0.18, ex * 0.12);               // mouth
    // hair (0 cropped, 1 short, 2 long, 3 ponytail, 4 curly, 5 bun, 6 bald); under a hat only what shows below it
    const hat = o.hat, hh = o.hair, covered = hat >= 1 && hat <= 5;
    if (hh !== 6) {
      p.add(hairCap(hh, covered), hair);
      if (hh === 2) p.add(shell([[0.112, -0.17], [0.121, -0.1], [0.121, -0.02], [0.115, 0.035], [0.088, 0.078]], { seg: 12, open: [[-0.17, 1.5], [-0.05, 1.32], [0.08, 1.25]], t: 0.02 }), hair, 0, 0, -0.004, 0, 0, 0, 1, 1, 1.04);
      if (hh === 3) { const y = covered ? -0.015 : 0.035; p.add(sph(0.022, 8, 6), tone(hair, 1.5), 0, y, -0.122); p.add(rev([[[0, -0.2], [0.012, -0.17], [0.03, -0.1], [0.034, -0.05], [0.024, -0.01], [0, 0.008]]], { seg: 10 }), hair, 0, y, -0.136, 0.14, 0, 0); }
      if (hh === 5) p.add(sph(0.046, 10, 8), hair, 0, covered ? -0.035 : 0.075, covered ? -0.118 : -0.108, 0, 0, 0, 1, 0.95, 0.95);
    }
    const hc = o.hatCol, H = [0, 0, -0.003, -0.06, 0, 0, 1, 1, 1.05];
    if (hat === 1) { p.add(shell([[0.12, 0.034], [0.121, 0.06], [0.112, 0.1], [0.085, 0.135], [0.045, 0.155], [0.002, 0.16]], { seg: 16 }), hc, ...H); p.add(peak(), tone(hc, 0.85), 0, 0.045, 0, -0.02, 0, 0); p.add(sph(0.01, 6, 4), tone(hc, 0.8), 0, 0.16, -0.012); }
    if (hat === 2) { p.add(shell([[0.121, 0.04], [0.122, 0.09], [0.107, 0.135], [0.07, 0.17], [0.03, 0.182], [0.002, 0.184]], { seg: 16 }), hc, ...H); p.add(shell([[0.126, 0.026], [0.131, 0.034], [0.131, 0.07], [0.125, 0.08]], { seg: 16, t: 0.012 }), tone(hc, 0.82), ...H); if (o.seed % 2) p.add(sph(0.036, 9, 7), '#f2efe6', 0, 0.2, -0.014); }
    if (hat === 3) { p.add(rev([[[0.12, 0.054], [0.116, 0.1], [0.108, 0.14], [0.098, 0.152]], [[0.098, 0.152], [0.06, 0.142], [0, 0.136]]], { seg: 18 }), hc, ...H); p.add(rev([[[0.112, 0.048], [0.16, 0.044], [0.19, 0.05]], [[0.19, 0.05], [0.192, 0.06]], [[0.192, 0.06], [0.16, 0.053], [0.112, 0.057]]], { seg: 20 }), hc, ...H); p.add(shell([[0.1215, 0.056], [0.12, 0.08]], { seg: 18, t: 0.004 }), '#2a2420', ...H); }
    if (hat === 4) { p.add(rev([[[0.121, 0.062], [0.115, 0.142], [0.106, 0.156]], [[0.106, 0.156], [0, 0.162]]], { seg: 18 }), hc, ...H); p.add(shell([[0.172, 0.036], [0.12, 0.07]], { seg: 18, t: 0.008 }), tone(hc, 0.92), ...H); }
    if (hat === 5) p.add(rev([[[0.112, 0.045], [0.118, 0.05], [0.119, 0.062], [0.148, 0.082], [0.15, 0.1], [0.125, 0.128], [0.07, 0.146], [0, 0.15]]], { seg: 18 }), hc, 0.006, 0, -0.006, -0.08, 0, -0.1);
    if (hat === 6) { p.add(tor(0.126, 0.01, 6, 18, Math.PI), '#2a2a2e', 0, 0.012, 0, 0, 0, 0, 1, 1.09, 1.6); for (const ex of [-1, 1]) { p.add(cyl(0.04, 0.04, 0.03, 14), hc, ex * 0.121, 0, 0, 0, 0, Math.PI / 2); p.add(cyl(0.036, 0.036, 0.02, 14), '#2a2a2e', ex * 0.106, 0, 0, 0, 0, Math.PI / 2); } }
    if (o.acc === 1 || o.acc === 2) {
      const fc = o.acc === 2 ? '#141414' : '#3a2a20';
      for (const ex of [-1, 1]) {
        p.add(o.acc === 2 ? box(0.05, 0.032, 0.01) : tor(0.022, 0.004, 4, 12), o.acc === 2 ? '#0e1218' : fc, ex * 0.04, 0.018, 0.116, 0, ex * 0.12, 0, 1, 1, 1, o.acc === 2);
        p.add(box(0.004, 0.005, 0.112), fc, ex * 0.085, 0.02, 0.06, 0, ex * -0.32, 0);
      }
      p.add(box(0.03, 0.005, 0.005), fc, 0, 0.022, 0.119);
    }
  });

  // ---- arms: sleeves (short or long), cuffs, hands ----
  const arms = [], elbows = [], hands = [];
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.215, 0.43, 0);
    spine.add(sh);
    const sc = jacket ? top : sleeveCol, k = jacket ? 0.005 : 0;
    segment(sh, 'uarm' + side, rag, [0.055, 0.15, 0.055], -0.15, mats, p => {
      if (longSleeve) p.add(rev([[[0.052 + k, -0.155], [0.056 + k, -0.04], [0.063 + k, 0.07], [0.065 + k, 0.115], [0.059 + k, 0.153], [0.04, 0.18], [0, 0.192]]], { seg: 12 }), sc);
      else {
        p.add(rev([[[0.046, -0.155], [0.05, -0.05], [0.056, 0.06]]], { seg: 11 }), skin);
        p.add(rev([[[0.05, -0.002], [0.071, -0.002]], [[0.071, -0.002], [0.069, 0.07], [0.067, 0.115], [0.06, 0.153], [0.04, 0.18], [0, 0.192]]], { seg: 12 }), sleeveCol);
      }
    });
    const el = new THREE.Group();
    el.position.y = -0.3;
    sh.add(el);
    let hand = null;
    segment(el, 'farm' + side, rag, [0.05, 0.14, 0.05], -0.14, mats, p => {
      if (longSleeve) {
        p.add(rev([[[0, -0.118], [0.048 + k, -0.118]], [[0.048 + k, -0.118], [0.053 + k, 0.03], [0.052 + k, 0.14]]], { seg: 11 }), sc);
        p.add(sph(0.0525 + k, 9, 6), sc, 0, 0.138, 0);
        if (!jacket) p.add(shell([[0.0515, -0.126], [0.0525, -0.094]], { seg: 11, t: 0.01 }), tone(sc, o.top === 3 || o.top === 1 ? 0.82 : 1.1));
      } else { p.add(rev([[[0.034, -0.14], [0.04, -0.06], [0.047, 0.05], [0.046, 0.14]]], { seg: 11 }), skin); p.add(sph(0.0465, 8, 6), skin, 0, 0.14, 0); }
      const glove = theme === 'winter' && (o.seed % 3 === 0);
      p.add(sph(0.046, 8, 6), glove ? o.accCol : skin, 0, -0.158, 0.005, 0, 0, 0, 0.7, 1.2, 0.66);
      p.add(sph(0.017, 6, 4), glove ? o.accCol : skin, sx * -0.024, -0.145, 0.03, -0.35, 0, 0, 1, 1.7, 1);
    });
    hand = new THREE.Group();
    hand.position.y = -0.3;
    el.add(hand);
    arms.push(sh); elbows.push(el); hands.push(hand);
  }
  const held = heldThings(hands[1], mats, theme);
  root.scale.setScalar(o.tall);
  const m = { root, hips, spine, neck, head, thighs, shins, arms, elbows, hands, held, rag, phase: Math.random() * 6, j: null, o, lite };
  if (bakeIt) bake(m);
  return m;
}

// Each segment's parts are drawn as ONE skinned mesh for the whole person (each vertex moves with its segment), so a
// crowd of 36 is 36 draw calls, not 400. The segment meshes stay (hidden) for ragdoll.js, which copies them: show
// the copies with showRagdoll().
function bake(m) {
  const root = m.root;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert(), mm = new THREE.Matrix4(), nm = new THREE.Matrix3();
  const bones = [], pos = [], nor = [], col = [], si = [], sw = [], order = Object.keys(m.rag), tl = order.indexOf('thighL'), tr = order.indexOf('thighR');
  for (const name of Object.keys(m.rag)) {
    const seg = m.rag[name].seg, bi = bones.length;
    bones.push(seg);
    seg.traverse(o => {
      if (!o.isMesh) return;
      mm.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(mm);
      const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, Cc = o.geometry.attributes.color, Cl = o.geometry.attributes.cloth;
      for (let i = 0; i < P.count; i++) {
        _p.fromBufferAttribute(P, i).applyMatrix4(mm); pos.push(_p.x, _p.y, _p.z);
        _p.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(_p.x, _p.y, _p.z);
        col.push(Cc.getX(i), Cc.getY(i), Cc.getZ(i));
        if (Cl && Cl.getX(i)) {   // a skirt or coat tail follows the legs, more the further down (running, a knee went straight through it)
          const x = P.getX(i), d = Math.max(0, Math.min(1, (-0.03 - P.getY(i)) / 0.15)), k = 0.9 * d * d * (3 - 2 * d), l = Math.max(0, Math.min(1, 0.5 - x / 0.26));
          si.push(bi, tl, tr, 0); sw.push(1 - k, k * l, k * (1 - l), 0);
        } else { si.push(bi, 0, 0, 0); sw.push(1, 0, 0, 0); }
      }
      o.visible = false;
    });
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  const mesh = new THREE.SkinnedMesh(g, personMaterials(m.lite).body);
  mesh.castShadow = true;
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), mesh.matrixWorld);
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.95, 0), 1.35);
  m.body = mesh;
}
// a copy of a baked person's body with another material (the hunter's see-through-walls outline)
export function overlay(m, material) {
  const o = new THREE.SkinnedMesh(m.body.geometry, material);
  o.bind(m.body.skeleton, m.body.bindMatrix);
  o.boundingSphere = m.body.boundingSphere;
  o.renderOrder = 5;
  m.root.add(o);
  return o;
}
// ragdoll.js copies the (hidden) segment meshes: show them
export function showRagdoll(group) { if (group) group.traverse(o => { o.visible = true; }); }
// free a person's own geometry (materials are shared)
export function disposePerson(m) { if (m.body) m.body.geometry.dispose(); m.root.traverse(o => { if (o.isMesh && o !== m.body && o.geometry && !o.geometry.userData.shared) o.geometry.dispose(); }); }

// ---------- the hunter (one look: a long charcoal coat, a hat, a red armband, a pistol) ----------
export function makeHunter(lite = false) {
  const o = { seed: 1, skin: '#d9a57f', hair: 0, hairCol: '#2e211a', hat: 3, hatCol: '#26272b', top: 5, topCol: '#2f3136', top2: '#cfc8b8', pattern: 0, legs: 1, legCol: '#1e1f22', shoes: '#141210', acc: 2, accCol: '#8a2f2f', tall: 1.03, girth: 1.06 };
  const m = makePerson(o, 'station', lite, false);
  m.hunter = true;
  const mats = personMaterials(lite);
  // the armband and a badge
  const band = new THREE.Group(); const p = new Parts();
  p.add(cyl(0.068, 0.068, 0.07, 10), '#b8302a', 0, -0.03, 0);
  p.build(band, mats); m.arms[0].children[0].add(band);
  const badge = new THREE.Group(); const q = new Parts();
  q.add(cyl(0.03, 0.03, 0.008, 6), '#d8b84a', -0.1, 0.12, 0.125, Math.PI / 2, 0, 0, 1, 1, 1, true);
  q.build(badge, mats); m.rag.chest.seg.add(badge);
  // the pistol in the right hand
  const gun = new THREE.Group(); const g = new Parts();
  g.add(box(0.035, 0.05, 0.2), '#2a2c30', 0, -0.04, 0.09, 0, 0, 0, 1, 1, 1, true);
  g.add(box(0.03, 0.11, 0.05), '#1c1d20', 0, -0.1, 0.01, -0.25, 0, 0);
  g.add(cyl(0.008, 0.008, 0.04, 6), '#111', 0, -0.035, 0.205, Math.PI / 2, 0, 0);
  g.build(gun, mats);
  gun.position.set(0, 0, 0.02);
  m.hands[1].add(gun);
  m.gun = gun;
  bake(m);
  return m;
}

// ---------- animation ----------
// s: { anim, arg (pose / emote index), speed (m/s), air, aim (the hunter aiming), startle (0…1), t (clock), sit (m to
// move the hips back, + forwards: sitting on a bench or a picnic bench), theme }
const POSE_HELD = { use: null, sweep: 'broom', water: 'can', fish: 'rod', call: 'handset', reach: 'bauble' };
export function animatePerson(m, dt, s) {
  const walk = s.anim === A.walk || (s.anim === A.stand && s.speed > 0.35);
  const sp = s.speed || 0;
  const runK = Math.max(0, Math.min(1, (sp - 2.2) / 2));
  m.phase += dt * (walk ? (sp < 2.2 ? 2.9 + sp * 1.55 : 3.6 + sp * 1.25) : 1.2);
  const ph = m.phase, sn = Math.sin(ph), cs = Math.cos(ph), t = s.t || 0;
  // targets: 0 thighL 1 thighR 2 kneeL 3 kneeR 4 armL x 5 armR x 6 elbowL 7 elbowR 8 armL z 9 armR z 10 lean 11 hipsY
  // 12 headX 13 headY 14 spineY 15 hips z (forward) 16 armL y 17 armR y 18 headZ
  let T;
  const pose = s.anim === A.task ? POSES[s.arg] : null, emote = s.anim === A.emote ? EMOTES[s.arg] : null;
  let held = null;
  if (s.anim === A.stuck) {
    const w = Math.sin(t * 13), w2 = Math.sin(t * 9 + 1);
    T = [-0.05, 0.05, 0.25, 0.25, -1.9 + w * 0.5, -1.7 - w2 * 0.5, 0.6, 0.6, 0.5 + w2 * 0.2, -0.5 + w * 0.2, 0.18 + w * 0.08, 0.89, 0.25, w * 0.4, w2 * 0.3, 0, 0, 0, w * 0.15];
  } else if (s.anim === A.air || s.air) {
    T = [-0.7, 0.25, 1.0, 0.5, -0.6, 0.5, 0.8, 0.8, 0.35, -0.35, 0.1, 0.95, 0, 0, 0, 0, 0, 0, 0];
  } else if (s.anim === A.pick) {
    T = [-1.4, -0.9, 2.0, 1.4, -1.3, 0.2, 0.3, 0.6, 0.15, -0.15, 0.55, 0.6, 0.35, 0, 0, 0.05, 0, 0, 0];
  } else if (pose === 'sit') {
    const b = Math.sin(t * 0.9) * 0.02;
    T = [-1.5, -1.45, 1.45, 1.4, -0.55, -0.5, 1.0, 1.05, 0.12, -0.12, -0.05 + b, 0.52, 0.05 + Math.sin(t * 0.37) * 0.12, Math.sin(t * 0.23) * 0.35, 0, (s.sit || 0), 0.3, -0.3, 0];
  } else if (pose === 'crouch') {
    const w = Math.sin(t * 2.3);
    T = [-1.55, -1.25, 2.1, 1.55, -0.6, -1.0 - w * 0.25, 0.4, 0.35 + w * 0.3, 0.12, -0.15, 0.45, 0.55, 0.4, Math.sin(t * 0.6) * 0.2, 0, 0, 0, 0, 0];
  } else if (pose === 'use') {
    const w = Math.sin(t * 2.6), w2 = Math.sin(t * 1.7 + 2);
    T = [0.02, -0.02, 0.06, 0.06, -0.75 + w * 0.12, -0.85 - w2 * 0.12, 1.2, 1.15, 0.12, -0.12, 0.12, 0.95, 0.32, w2 * 0.12, 0, 0, 0.25, -0.25, 0];
    if (s.station === 'cocoa' || s.station === 'coffee' || s.station === 'icecream') held = 'cup';
    if (s.station === 'stall' || s.station === 'fishbuy') held = (t % 6) > 3 ? 'bread' : null;
  } else if (pose === 'read') {
    const w = Math.sin(t * 0.5);
    T = [0.04, -0.03, 0.05, 0.06, 0.25, 0.25, 0.4, 0.4, 0.22, -0.22, 0.02, 0.95, -0.12 + Math.sin(t * 0.8) * 0.05, w * 0.3, 0, 0, -0.6, 0.6, 0];
  } else if (pose === 'sweep') {
    const w = Math.sin(t * 2.4);
    T = [-0.12, 0.18, 0.2, 0.1, -0.7 + w * 0.3, -0.45 + w * 0.3, 0.5, 0.6, 0.3, -0.05, 0.25, 0.92, 0.35, w * 0.15, w * 0.25, 0, 0.4, -0.2, 0];
    held = 'broom';
  } else if (pose === 'water') {
    const w = Math.sin(t * 0.9);
    T = [0.05, -0.05, 0.1, 0.1, 0.1, -0.65 - w * 0.1, 0.3, 0.5, 0.15, -0.2, 0.18, 0.94, 0.45, 0, 0, 0, 0, 0, 0];
    held = 'can';
  } else if (pose === 'drink') {
    T = [0.15, -0.05, 0.2, 0.1, -1.3, -1.3, 1.9, 1.9, -0.25, 0.25, 0.75, 0.9, -0.3, 0, 0, -0.05, 0.6, -0.6, 0];
  } else if (pose === 'warm') {
    const w = Math.sin(t * 5);
    T = [0.03, -0.03, 0.06, 0.06, -1.05, -1.05, 0.75 + w * 0.05, 0.75 - w * 0.05, -0.15, 0.15, 0.12, 0.95, 0.35, 0, 0, 0, 0.3, -0.3, 0];
  } else if (pose === 'scope') {
    T = [0.05, -0.05, 0.1, 0.1, -1.25, -1.3, 1.7, 1.65, -0.1, 0.1, 0.22, 0.93, 0.0, Math.sin(t * 0.3) * 0.08, Math.sin(t * 0.3) * 0.2, 0, 0.5, -0.5, 0];
  } else if (pose === 'reach') {
    const w = Math.sin(t * 1.4);
    T = [0.05, -0.05, 0.05, 0.05, -0.2, -2.7 + w * 0.15, 0.3, 0.3, 0.12, -0.15, -0.08, 0.97, -0.45, 0, 0, 0, 0, 0, 0];
    held = 'bauble';
  } else if (pose === 'fish') {
    const w = Math.sin(t * 0.7);
    T = [0.05, -0.05, 0.08, 0.08, -0.7, -0.75 + w * 0.05, 1.1, 1.0, 0.25, -0.1, 0.04, 0.95, 0.15, 0, 0, 0, 0.3, -0.2, 0];
    held = 'rod';
  } else if (pose === 'call') {
    T = [0.03, -0.03, 0.06, 0.06, 0.05, -0.55, 0.15, 2.35, 0.1, -0.35, 0.03, 0.95, 0.12, Math.sin(t * 0.5) * 0.35, 0, 0, 0, -0.2, 0.08];
    held = 'handset';
  } else if (emote === 'phone') {
    T = [0.03, -0.03, 0.05, 0.06, -0.55, -0.7, 1.1, 1.25, 0.15, -0.12, 0.05, 0.95, 0.45, 0, 0, 0, 0.3, -0.35, 0];
    held = 'phone';
  } else if (emote === 'wave') {
    const w = Math.sin(t * 9);
    T = [0.03, -0.03, 0.05, 0.06, 0.05, -2.5, 0.12, 0.5 + w * 0.35, 0.08, -0.25 + w * 0.12, 0.0, 0.95, -0.05, 0.2, 0, 0, 0, 0, 0];
  } else if (emote === 'stretch') {
    const k = Math.sin(t * 1.3);
    T = [0.03, -0.03, 0.05, 0.06, -2.8 + k * 0.2, -2.8 + k * 0.2, 0.2, 0.2, 0.2 + k * 0.2, -0.2 - k * 0.2, -0.15, 0.97, -0.35, 0, k * 0.2, 0, 0, 0, 0];
  } else if (emote === 'look') {
    T = [0.03, -0.03, 0.05, 0.06, 0.05, -0.05, 0.2, 0.2, 0.1, -0.1, 0, 0.95, 0.02, Math.sin(t * 0.9) * 0.9, Math.sin(t * 0.9) * 0.25, 0, 0, 0, 0];
  } else if (walk) {
    // a walk (or a run: longer strides, bent arms, a lean)
    const a = (0.42 + 0.45 * runK + Math.min(0.15, sp * 0.06)) * (m.o.legs === 3 || m.o.top === 5 ? 0.78 : 1), kn = (q) => 0.12 + Math.max(0, q) * (0.55 + 0.9 * runK);
    const arm = 0.32 + 0.6 * runK;
    T = [-a * sn, a * sn, kn(cs), kn(-cs), arm * sn, -arm * sn, 0.2 + 1.2 * runK, 0.2 + 1.2 * runK, 0.07, -0.07, 0.04 + 0.2 * runK, 0.95 - (0.025 + 0.04 * runK) * Math.abs(cs), 0.02 - 0.08 * runK, 0, sn * (0.06 + 0.05 * runK), 0, 0, 0, 0];
  } else {
    // standing: breathing, a weight shift now and then, looking about
    const b = Math.sin(ph * 0.8) * 0.015, shift = Math.sin(t * 0.21 + m.phase * 0.1);
    T = [0.02 + shift * 0.05, -0.02 + shift * 0.05, 0.05 + Math.max(0, shift) * 0.12, 0.05 + Math.max(0, -shift) * 0.12, 0.05 + b, -0.05 - b, 0.15, 0.15, 0.09, -0.09, 0, 0.95 + b * 0.4, 0.04, Math.sin(t * 0.27 + m.phase) * 0.35, 0, 0, 0, 0, shift * 0.04];
  }
  // the hunter: the pistol hand up when aiming, down by the side otherwise
  if (m.hunter && s.anim !== A.stuck) {
    if (s.aim) { T[5] = -1.45 - (s.look || 0); T[7] = 0.1; T[9] = 0.05; T[4] = -1.2 - (s.look || 0); T[6] = 0.75; T[8] = -0.45; T[16] = 0.6; }
    else { T[5] = Math.min(T[5], -0.15); T[7] = Math.max(T[7], 0.35); }
  }
  // a gunshot nearby: everyone flinches for a moment (screens only, the same for everyone)
  const st = s.startle || 0;
  if (st > 0 && !m.hunter) { const k = Math.sin(Math.min(1, st) * Math.PI); T[4] -= 1.6 * k; T[5] -= 1.6 * k; T[6] += 1.2 * k; T[7] += 1.2 * k; T[10] += 0.25 * k; T[11] -= 0.08 * k; T[12] += 0.3 * k; }
  if (!m.j) m.j = T.slice();
  const v = m.j, rate = 1 - Math.exp(-dt * (walk ? 14 : 8));
  for (let i = 0; i < T.length; i++) v[i] += (T[i] - v[i]) * rate;
  m.thighs[0].rotation.x = v[0]; m.thighs[1].rotation.x = v[1];
  m.shins[0].rotation.x = v[2]; m.shins[1].rotation.x = v[3];
  m.arms[0].rotation.x = v[4]; m.arms[1].rotation.x = v[5];
  m.elbows[0].rotation.x = -v[6]; m.elbows[1].rotation.x = -v[7];
  m.arms[0].rotation.z = -v[8]; m.arms[1].rotation.z = -v[9];
  m.arms[0].rotation.y = v[16]; m.arms[1].rotation.y = v[17];
  m.spine.rotation.x = v[10]; m.spine.rotation.y = v[14];
  m.hips.position.y = v[11]; m.hips.position.z = v[15];
  m.neck.rotation.x = v[12] - (s.look || 0) * (m.hunter ? 0.6 : 0.2); m.neck.rotation.y = v[13]; m.neck.rotation.z = v[18];
  // the things people hold
  const want = held || POSE_HELD[pose] || null;
  if (m.held) for (const k in m.held) m.held[k].visible = k === want;
}
