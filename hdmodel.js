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
  constructor() { this.pos = []; this.nor = []; this.col = []; this.shinyPos = []; this.shinyNor = []; this.shinyCol = []; }
  // geo, '#colour' (or THREE.Color), position, rotation (x y z), scale (x y z), shiny
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shiny = false) {
    _m.compose(_v.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
    _n.getNormalMatrix(_m);
    if (typeof color === 'string') _c.set(color); else _c.copy(color);
    const P = geo.attributes.position, N = geo.attributes.normal, idx = geo.index;
    const pos = shiny ? this.shinyPos : this.pos, nor = shiny ? this.shinyNor : this.nor, col = shiny ? this.shinyCol : this.col;
    const n = idx ? idx.count : P.count;
    for (let k = 0; k < n; k++) {
      const i = idx ? idx.getX(k) : k;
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

// ---------- a person in a random outfit ----------
// o: an outfit from hdlogic.js outfit(); theme: 'sunny' | 'winter' | 'station'
export function makePerson(o, theme = 'sunny', lite = false, bakeIt = true) {
  const mats = personMaterials(lite);
  const root = new THREE.Group();
  const rag = {};
  const skin = o.skin, top = o.topCol, top2 = o.top2, legs = o.legCol, shoe = o.shoes, hair = o.hairCol;
  const longSleeve = o.top !== 0 && o.top !== 6, coat = o.top === 5, jacket = o.top === 2 || coat;
  const sleeveCol = o.top === 6 ? top2 : top;
  const shirtUnder = o.top === 6 ? top2 : o.top === 2 ? top2 : top;
  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);

  // ---- hips: trousers, belt, a skirt or the tail of a long coat, a shoulder bag ----
  segment(hips, 'pelvis', rag, [0.16, 0.1, 0.11], 0, mats, p => {
    const lc = o.legs === 3 ? tone(legs, 1) : legs;
    p.add(cyl(0.17, 0.155, 0.22, 12), lc, 0, -0.02, 0, 0, 0, 0, 1, 1, 0.72);
    if (o.legs !== 3) p.add(cyl(0.172, 0.172, 0.04, 12), o.legs === 0 ? '#3a2a1e' : tone(legs, 0.7), 0, 0.08, 0, 0, 0, 0, 1, 1, 0.73);
    if (o.legs === 0) p.add(box(0.05, 0.035, 0.012), '#c8b070', 0, 0.08, 0.125, 0, 0, 0, 1, 1, 1, true);
    if (o.legs === 3) p.add(cyl(0.175, 0.27, 0.46, 14, true), legs, 0, -0.26, 0, 0, 0, 0, 1, 1, 0.82);
    if (coat) p.add(cyl(0.2, 0.27, 0.58, 14, true), top, 0, -0.27, 0, 0, 0, 0, 1, 1, 0.8);
    if (o.top === 1) p.add(cyl(0.18, 0.175, 0.08, 12), top, 0, 0.1, 0, 0, 0, 0, 1, 1, 0.75);
    if (o.acc === 5) { p.add(box(0.2, 0.17, 0.07), o.accCol, 0.19, -0.04, 0.02, 0, 0.1, 0.06); p.add(box(0.2, 0.03, 0.075), tone(o.accCol, 0.75), 0.19, 0.03, 0.025, 0, 0.1, 0.06); }
  });
  const thighs = [], shins = [];
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const tj = new THREE.Group();
    tj.position.set(sx * 0.092, -0.06, 0);
    hips.add(tj);
    segment(tj, 'thigh' + side, rag, [0.075, 0.21, 0.08], -0.21, mats, p => {
      const bare = o.legs === 3, shorts = o.legs === 2;
      p.add(cyl(0.085, 0.066, 0.44, 10), bare ? skin : legs, 0, 0, 0);
      if (shorts) { p.add(cyl(0.064, 0.056, 0.2, 9), skin, 0, -0.12, 0); p.add(cyl(0.092, 0.088, 0.24, 10), legs, 0, 0.08, 0); }
      p.add(sph(0.068, 9, 7), bare || shorts ? skin : legs, 0, -0.21, 0);
      if (o.legs === 0) p.add(box(0.004, 0.36, 0.004), tone(legs, 1.35), sx * 0.083, 0.0, 0.0);
    });
    const kj = new THREE.Group();
    kj.position.y = -0.43;
    tj.add(kj);
    segment(kj, 'shin' + side, rag, [0.07, 0.23, 0.09], -0.22, mats, p => {
      const bare = o.legs === 2 || o.legs === 3;
      p.add(cyl(0.064, 0.05, 0.4, 10), bare ? skin : legs, 0, 0.02, 0);
      if (bare && theme === 'winter') p.add(cyl(0.066, 0.052, 0.36, 10), '#2a2a30', 0, 0.0, 0);
      if (!bare && (o.legs === 0)) p.add(cyl(0.066, 0.066, 0.04, 10), tone(legs, 1.15), 0, -0.16, 0);
      if (bare) p.add(cyl(0.052, 0.052, 0.05, 9), '#f2efe6', 0, -0.165, 0);
      // a shoe: toe cap, heel, sole
      p.add(box(0.1, 0.075, 0.2), shoe, 0, -0.2, 0.035);
      p.add(sph(0.055, 9, 6, 0, Math.PI * 2, 0, Math.PI / 2), shoe, 0, -0.235, 0.13, 0, 0, 0, 0.95, 1.1, 0.95);
      p.add(box(0.108, 0.022, 0.27), theme === 'winter' ? '#2a2420' : tone(shoe, 0.55).lerp(new THREE.Color('#e8e4da'), shoe === '#f0eeea' ? 0.9 : 0), 0, -0.245, 0.06);
    });
    thighs.push(tj); shins.push(kj);
  }

  // ---- body: the top, its pattern, collar, buttons, a tie, a scarf, a backpack ----
  const spine = new THREE.Group();
  spine.position.y = 0.06;
  hips.add(spine);
  spine.scale.set(o.girth, 1, 0.95 + (o.girth - 1) * 0.6);
  segment(spine, 'chest', rag, [0.2, 0.25, 0.12], 0.25, mats, p => {
    const tc = jacket ? shirtUnder : top;
    p.add(cyl(0.2, 0.165, 0.5, 14), tc, 0, 0, 0, 0, 0, 0, 1, 1, 0.66);
    p.add(sph(0.2, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), tc, 0, 0.25, 0, 0, 0, 0, 1, 0.42, 0.66);
    if (o.pattern === 1 && !jacket) for (let k = 0; k < 4; k++) p.add(cyl(0.2 - (k * 0.035 + 0.03) * 0.07, 0.2 - (k * 0.035 + 0.06) * 0.07, 0.045, 14), top2, 0, 0.17 - k * 0.11, 0, 0, 0, 0, 1.012, 1, 0.672);
    if (o.pattern === 2 && !jacket) p.add(sph(0.203, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2), top2, 0, 0.245, 0, 0, 0, 0, 1, 0.5, 0.67);
    if (jacket) {
      // an open jacket / long coat: two front panels and the back, lapels, the inner top showing down the middle
      const jc = top;
      p.add(cyl(0.21, 0.178, 0.52, 14, false), jc, 0, -0.005, -0.02, 0, 0, 0, 1, 1, 0.6);
      p.add(box(0.13, 0.5, 0.02), jc, -0.1, -0.005, 0.105, 0, 0.18, 0);
      p.add(box(0.13, 0.5, 0.02), jc, 0.1, -0.005, 0.105, 0, -0.18, 0);
      p.add(sph(0.212, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), jc, 0, 0.25, -0.01, 0, 0, 0, 1, 0.43, 0.64);
      p.add(box(0.05, 0.2, 0.012), tone(jc, 0.8), -0.07, 0.15, 0.118, 0, 0.3, -0.35);
      p.add(box(0.05, 0.2, 0.012), tone(jc, 0.8), 0.07, 0.15, 0.118, 0, -0.3, 0.35);
      if (coat) for (let k = 0; k < 3; k++) p.add(sph(0.012, 6, 4), '#2a2018', 0.075, 0.08 - k * 0.12, 0.122);
    }
    if (o.top === 1) {
      // a hoodie: the hood lying on the back, a pocket, drawstrings
      p.add(sph(0.14, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.6), tone(top, 0.9), 0, 0.3, -0.11, -0.9, 0, 0, 1.15, 0.8, 1);
      p.add(box(0.22, 0.12, 0.02), tone(top, 0.88), 0, -0.13, 0.112);
      p.add(cyl(0.006, 0.006, 0.12, 4), '#f2efe6', -0.04, 0.18, 0.12); p.add(cyl(0.006, 0.006, 0.12, 4), '#f2efe6', 0.04, 0.18, 0.12);
    }
    if (o.top === 3) { p.add(cyl(0.168, 0.168, 0.05, 14), tone(top, 0.82), 0, -0.235, 0, 0, 0, 0, 1.01, 1, 0.67); p.add(tor(0.07, 0.016, 5, 12), tone(top, 0.82), 0, 0.265, 0.0, Math.PI / 2, 0, 0); }
    if (o.top === 4 || o.top === 6) {
      // a shirt: collar points and buttons (a waistcoat over it: two panels in the outfit's first colour)
      p.add(box(0.07, 0.03, 0.05), o.top === 6 ? top2 : tone(top, 1.12), -0.05, 0.27, 0.07, 0.6, 0, 0.5);
      p.add(box(0.07, 0.03, 0.05), o.top === 6 ? top2 : tone(top, 1.12), 0.05, 0.27, 0.07, 0.6, 0, -0.5);
      if (o.top === 4) for (let k = 0; k < 4; k++) p.add(sph(0.009, 5, 4), tone(top, 0.6), 0, 0.19 - k * 0.11, 0.112);
      if (o.top === 6) {
        p.add(box(0.15, 0.4, 0.02), top, -0.085, -0.04, 0.104, 0, 0.2, 0);
        p.add(box(0.15, 0.4, 0.02), top, 0.085, -0.04, 0.104, 0, -0.2, 0);
        p.add(cyl(0.2, 0.168, 0.42, 14, true), top, 0, -0.04, -0.01, 0, 0, 0, 1.02, 1, 0.64);
        for (let k = 0; k < 3; k++) p.add(sph(0.01, 5, 4), '#c8b070', 0.012, 0.06 - k * 0.1, 0.12, 0, 0, 0, 1, 1, 1, true);
      }
    }
    if (o.top === 0) p.add(tor(0.075, 0.012, 5, 12), tone(top, 0.85), 0, 0.27, 0.0, Math.PI / 2, 0, 0);
    if (o.acc === 6) { p.add(box(0.05, 0.05, 0.03), o.accCol, 0, 0.24, 0.118); p.add(box(0.055, 0.3, 0.012), o.accCol, 0, 0.07, 0.118); }
    if (o.acc === 3) {
      p.add(tor(0.095, 0.04, 7, 14), o.accCol, 0, 0.28, 0.0, Math.PI / 2, 0, 0);
      p.add(box(0.07, 0.3, 0.025), o.accCol, 0.07, 0.12, 0.125, 0.08, 0, 0.05);
      p.add(box(0.071, 0.02, 0.026), tone(o.accCol, 0.7), 0.07, 0.0, 0.127, 0.08, 0, 0.05);
    }
    if (o.acc === 4) {
      p.add(box(0.27, 0.34, 0.13), o.accCol, 0, 0.0, -0.19);
      p.add(box(0.2, 0.14, 0.05), tone(o.accCol, 0.82), 0, -0.07, -0.27);
      p.add(box(0.035, 0.36, 0.02), tone(o.accCol, 0.6), -0.1, 0.06, 0.11, 0, 0, 0.05);
      p.add(box(0.035, 0.36, 0.02), tone(o.accCol, 0.6), 0.1, 0.06, 0.11, 0, 0, -0.05);
    }
    if (o.acc === 5) p.add(box(0.03, 0.58, 0.015), tone(o.accCol, 0.65), 0.0, 0.03, 0.115, 0, 0, 0.62);
  });

  // ---- head: face, hair, hat, glasses ----
  const neck = new THREE.Group();
  neck.position.y = 0.5;
  spine.add(neck);
  const head = segment(neck, 'head', rag, [0.12, 0.14, 0.12], 0.13, mats, p => {
    p.add(cyl(0.052, 0.058, 0.09, 9), skin, 0, -0.13, 0);
    p.add(sph(0.11, 14, 11), skin, 0, 0, 0.005, 0, 0, 0, 0.94, 1.12, 1.0);
    p.add(sph(0.06, 10, 7), skin, 0, -0.06, 0.03, 0, 0, 0, 1.25, 0.9, 1.15);       // jaw
    p.add(box(0.028, 0.045, 0.03), tone(skin, 0.94), 0, -0.012, 0.11, 0.2, 0, 0);  // nose
    for (const ex of [-1, 1]) {
      p.add(sph(0.026, 7, 6), tone(skin, 0.95), ex * 0.104, 0.0, 0.0, 0, 0, 0, 0.5, 1, 0.8);     // ears
      p.add(sph(0.0145, 7, 5), '#f6f4ee', ex * 0.037, 0.018, 0.096);                              // eyes
      p.add(sph(0.0095, 6, 5), '#1c1814', ex * 0.037, 0.018, 0.106);
      p.add(box(0.036, 0.009, 0.01), tone(hair, 0.85), ex * 0.038, 0.047, 0.101, 0, 0, ex * -0.08);   // brows
    }
    p.add(box(0.036, 0.008, 0.008), tone(skin, 0.68), 0, -0.052, 0.103);               // mouth
    // hair (0 cropped, 1 short, 2 long, 3 ponytail, 4 curly, 5 bun, 6 bald) under the hat
    const hat = o.hat, hh = o.hair;
    if (hh !== 6) {
      const cap = hh === 0 ? 0.114 : 0.12;
      p.add(sph(cap, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.55), hair, 0, 0.012, -0.008, -0.2, 0, 0, 1.0, 1.08, 1.06);
      if (hh === 1 || hh === 4) p.add(box(0.18, 0.04, 0.06), hair, 0, 0.075, 0.07, 0.3, 0, 0);
      if (hh === 2) { p.add(box(0.22, 0.26, 0.09), hair, 0, -0.08, -0.07); p.add(box(0.05, 0.2, 0.1), hair, -0.105, -0.05, 0.0); p.add(box(0.05, 0.2, 0.1), hair, 0.105, -0.05, 0.0); }
      if (hh === 3) { p.add(sph(0.04, 8, 6), hair, 0, 0.03, -0.125); p.add(cone(0.045, 0.2, 8), hair, 0, -0.08, -0.15, Math.PI - 0.25, 0, 0); }
      if (hh === 4) for (let k = 0; k < 9; k++) { const a = k / 9 * Math.PI * 2; p.add(sph(0.045, 7, 5), hair, Math.sin(a) * 0.09, 0.07 + Math.cos(a * 2) * 0.01, Math.cos(a) * 0.08 - 0.01); }
      if (hh === 5 && hat !== 2 && hat !== 5) p.add(sph(0.055, 9, 7), hair, 0, 0.11, -0.08);
      if (hh === 0) p.add(box(0.16, 0.035, 0.05), hair, 0, 0.07, 0.072, 0.4, 0, 0);
    }
    const hc = o.hatCol;
    if (hat === 1) { p.add(sph(0.128, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), hc, 0, 0.035, -0.005, -0.1, 0, 0, 1, 0.95, 1.05); p.add(box(0.17, 0.012, 0.11), tone(hc, 0.85), 0, 0.04, 0.14, -0.12, 0, 0); p.add(sph(0.012, 5, 4), tone(hc, 0.8), 0, 0.16, -0.01); }
    if (hat === 2) { p.add(sph(0.13, 14, 9, 0, Math.PI * 2, 0, Math.PI / 2), hc, 0, 0.04, -0.01, -0.12, 0, 0, 1, 1.25, 1.06); p.add(cyl(0.132, 0.134, 0.05, 14), tone(hc, 0.82), 0, 0.045, -0.005, -0.12, 0, 0, 1, 1, 1.05); if (o.seed % 2) p.add(sph(0.04, 8, 6), '#f2efe6', 0, 0.2, -0.04); }
    if (hat === 3) { p.add(cyl(0.1, 0.12, 0.11, 14), hc, 0, 0.1, -0.005); p.add(cyl(0.19, 0.19, 0.012, 18), hc, 0, 0.05, -0.005, -0.06, 0, 0); p.add(cyl(0.121, 0.121, 0.025, 14), '#2a2420', 0, 0.065, -0.005); }
    if (hat === 4) { p.add(cyl(0.11, 0.125, 0.1, 14), hc, 0, 0.1, -0.005); p.add(cyl(0.125, 0.2, 0.06, 18, true), tone(hc, 0.92), 0, 0.03, -0.005); }
    if (hat === 5) p.add(sph(0.13, 14, 8), hc, 0.02, 0.09, -0.01, 0.1, 0, 0.25, 1.15, 0.38, 1.1);
    if (hat === 6) { p.add(tor(0.125, 0.014, 5, 16, Math.PI), '#2a2a2e', 0, 0.02, 0, 0, Math.PI / 2, 0); for (const ex of [-1, 1]) p.add(cyl(0.045, 0.045, 0.04, 12), hc, ex * 0.118, -0.0, 0, 0, 0, Math.PI / 2); }
    if (o.acc === 1 || o.acc === 2) {
      const fc = o.acc === 2 ? '#141414' : '#3a2a20';
      for (const ex of [-1, 1]) {
        p.add(o.acc === 2 ? box(0.05, 0.032, 0.01) : tor(0.022, 0.004, 4, 10), o.acc === 2 ? '#0e1218' : fc, ex * 0.04, 0.018, 0.118, 0, 0, 0, 1, 1, 1, o.acc === 2);
        p.add(box(0.004, 0.004, 0.1), fc, ex * 0.088, 0.02, 0.07);
      }
      p.add(box(0.03, 0.005, 0.005), fc, 0, 0.022, 0.12);
    }
  });

  // ---- arms: sleeves (short or long), cuffs, hands ----
  const arms = [], elbows = [], hands = [];
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const sh = new THREE.Group();
    sh.position.set(sx * 0.215, 0.43, 0);
    spine.add(sh);
    segment(sh, 'uarm' + side, rag, [0.055, 0.15, 0.055], -0.15, mats, p => {
      p.add(sph(0.068, 10, 7), jacket ? top : sleeveCol, 0, 0.13, 0);
      if (longSleeve) p.add(cyl(0.064, 0.056, 0.31, 10), jacket ? top : sleeveCol, 0, -0.01, 0);
      else { p.add(cyl(0.056, 0.05, 0.3, 10), skin, 0, -0.01, 0); p.add(cyl(0.068, 0.064, 0.14, 10), sleeveCol, 0, 0.08, 0); }
      if (o.acc === 4) p.add(box(0.03, 0.12, 0.02), tone(o.accCol, 0.6), -sx * 0.02, 0.12, 0.05);
    });
    const el = new THREE.Group();
    el.position.y = -0.3;
    sh.add(el);
    let hand = null;
    segment(el, 'farm' + side, rag, [0.05, 0.14, 0.05], -0.14, mats, p => {
      if (longSleeve) { p.add(cyl(0.056, 0.05, 0.25, 10), jacket ? top : sleeveCol, 0, 0.01, 0); p.add(cyl(0.052, 0.052, 0.035, 10), tone(jacket ? top : sleeveCol, o.top === 3 || o.top === 1 ? 0.82 : 1.0), 0, -0.11, 0); }
      else p.add(cyl(0.05, 0.042, 0.26, 10), skin, 0, 0.01, 0);
      if (!longSleeve) p.add(sph(0.05, 8, 6), skin, 0, 0.13, 0);
      const glove = theme === 'winter' && (o.seed % 3 === 0);
      p.add(sph(0.046, 9, 7), glove ? o.accCol : skin, 0, -0.155, 0.005, 0, 0, 0, 0.82, 1.2, 0.62);
      p.add(sph(0.019, 6, 5), glove ? o.accCol : skin, sx * -0.035, -0.14, 0.03, 0, 0, 0, 1, 1.5, 1);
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
  const bones = [], pos = [], nor = [], col = [], si = [], sw = [];
  for (const name of Object.keys(m.rag)) {
    const seg = m.rag[name].seg, bi = bones.length;
    bones.push(seg);
    seg.traverse(o => {
      if (!o.isMesh) return;
      mm.multiplyMatrices(inv, o.matrixWorld); nm.getNormalMatrix(mm);
      const P = o.geometry.attributes.position, N = o.geometry.attributes.normal, Cc = o.geometry.attributes.color;
      for (let i = 0; i < P.count; i++) {
        _p.fromBufferAttribute(P, i).applyMatrix4(mm); pos.push(_p.x, _p.y, _p.z);
        _p.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.push(_p.x, _p.y, _p.z);
        col.push(Cc.getX(i), Cc.getY(i), Cc.getZ(i));
        si.push(bi, 0, 0, 0); sw.push(1, 0, 0, 0);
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
    const a = 0.42 + 0.45 * runK + Math.min(0.15, sp * 0.06), kn = (q) => 0.12 + Math.max(0, q) * (0.55 + 0.9 * runK);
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
