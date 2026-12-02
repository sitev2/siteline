// Deathrun's people (our own designs): runners in running kit (shades of blue, the runners' side) and the Killer,
// a tall hooded figure in a dark red robe with two dim eyes in the shadow of the hood. Both are built on the same
// skeleton as the rest of the game's people (segments named pelvis, chest, head, thighL…), so ragdoll.js can make
// them go limp when they die.
import * as THREE from 'three';

const geoCache = new Map();
const G = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
const box = (w, h, d) => G(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (rt, rb, h, s = 10) => G(`c${rt},${rb},${h},${s}`, () => new THREE.CylinderGeometry(rt, rb, h, s));
const sph = (r, ws = 12, hs = 9) => G(`s${r},${ws}`, () => new THREE.SphereGeometry(r, ws, hs));
const matCache = new Map();
function mat(color, rough = 0.75, extra = {}) {
  const key = `${color}|${rough}|${JSON.stringify(extra)}`;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra }));
  return matCache.get(key);
}
function put(g, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.set(sx, sy, sz);
  o.castShadow = true;
  g.add(o);
  return o;
}
// merge a segment's meshes into one mesh per material (fewer draw calls)
function mergeSeg(seg) {
  const byMat = new Map();
  for (const o of [...seg.children]) {
    if (!o.isMesh || o.userData.keep) continue;
    o.updateMatrix();
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(o);
    seg.remove(o);
  }
  for (const [m, list] of byMat) {
    let n = 0, ni = 0;
    for (const o of list) { n += o.geometry.attributes.position.count; ni += o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; }
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), idx = new Uint32Array(ni);
    let v = 0, k = 0;
    const p = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const o of list) {
      const g = o.geometry, P = g.attributes.position, N = g.attributes.normal;
      nm.getNormalMatrix(o.matrix);
      for (let i = 0; i < P.count; i++) {
        p.fromBufferAttribute(P, i).applyMatrix4(o.matrix); pos.set([p.x, p.y, p.z], (v + i) * 3);
        p.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([p.x, p.y, p.z], (v + i) * 3);
      }
      if (g.index) for (let i = 0; i < g.index.count; i++) idx[k++] = g.index.getX(i) + v;
      else for (let i = 0; i < P.count; i++) idx[k++] = i + v;
      v += P.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mesh = new THREE.Mesh(geo, m);
    mesh.castShadow = true;
    seg.add(mesh);
  }
}
function segment(parent, name, rag, half, offsetY, build) {
  const seg = new THREE.Group();
  seg.position.y = offsetY;
  build(seg);
  mergeSeg(seg);
  parent.add(seg);
  rag[name] = { seg, half };
  return seg;
}
const hash = (s) => { let h = 7; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };
const SKINS = ['#f1c9a5', '#e0ac85', '#c68a62', '#9c6644', '#6f4a33', '#f5d6bd'];
const SHIRTS = ['#2f7fe0', '#1fa3c8', '#3a5fcf', '#2bb3a0', '#4a8ff0', '#2667b8'];
const BANDS = ['#ffffff', '#ffe066', '#9fffcf', '#ff9ecf', '#b9e2ff', '#ffd0a0'];

function nameTag(name, color) {
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  g.font = 'bold 34px "Chakra Petch", Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(String(name).slice(0, 16), 128, 34);
  g.fillStyle = color; g.fillText(String(name).slice(0, 16), 128, 34);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, transparent: true }));
  s.scale.set(1.3, 0.33, 1);
  s.renderOrder = 5;
  return s;
}

// kind: 'runner' | 'killer'
export function makeDrModel(kind, name) {
  const K = kind === 'killer';
  const h = hash(name);
  const skin = mat(SKINS[h % SKINS.length], 0.7);
  const shirt = K ? mat('#5a0f14', 0.9) : mat(SHIRTS[(h >> 3) % SHIRTS.length], 0.6);
  const robe = mat('#4a0b10', 0.95), robeDark = mat('#2a0508', 0.95);
  const tights = K ? mat('#1a1416', 0.9) : mat('#1d2230', 0.55);
  const white = mat('#f2f2f0', 0.5), shoe = K ? mat('#141010', 0.8) : mat(['#ff7a2a', '#2a2d33', '#e8e8e8', '#ffd02a'][(h >> 5) % 4], 0.5);
  const band = mat(BANDS[(h >> 7) % BANDS.length], 0.6);
  const hair = mat(['#2a1d14', '#4a3020', '#121212', '#8a5a2a', '#c99a55'][(h >> 9) % 5], 0.85);
  const glove = mat('#151214', 0.8);
  const eye = new THREE.MeshBasicMaterial({ color: '#ff5a2a' });
  const root = new THREE.Group();
  const rag = {};

  const hips = new THREE.Group();
  hips.position.y = 0.95;
  root.add(hips);
  segment(hips, 'pelvis', rag, [0.16, 0.1, 0.11], 0, g => {
    if (K) { put(g, cyl(0.25, 0.4, 0.82, 12), robe, 0, -0.31, 0); put(g, cyl(0.255, 0.26, 0.06, 12), mat('#2a1a10', 0.9), 0, 0.06, 0); }
    else { put(g, box(0.33, 0.2, 0.22), tights, 0, 0, 0); put(g, box(0.34, 0.05, 0.23), shirt, 0, 0.08, 0); }
  });
  const thighs = [], shins = [];
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const tj = new THREE.Group();
    tj.position.set(sx * 0.095, -0.06, 0);
    hips.add(tj);
    segment(tj, 'thigh' + side, rag, [0.075, 0.21, 0.08], -0.21, g => {
      put(g, cyl(0.082, 0.066, 0.44, 9), tights, 0, 0, 0);
      put(g, sph(0.07), tights, 0, -0.21, 0);
    });
    const kj = new THREE.Group();
    kj.position.y = -0.43;
    tj.add(kj);
    segment(kj, 'shin' + side, rag, [0.07, 0.23, 0.09], -0.22, g => {
      put(g, cyl(0.062, 0.048, 0.4, 9), tights, 0, 0.02, 0);
      if (!K) put(g, cyl(0.05, 0.05, 0.06, 9), white, 0, -0.16, 0);
      put(g, box(0.11, 0.08, 0.27), shoe, 0, -0.2, 0.05);
      put(g, box(0.115, 0.025, 0.28), K ? robeDark : white, 0, -0.245, 0.05);
    });
    thighs.push(tj); shins.push(kj);
  }
  const spine = new THREE.Group();
  spine.position.y = 0.06;
  hips.add(spine);
  segment(spine, 'chest', rag, [0.2, 0.25, 0.12], 0.25, g => {
    if (K) {
      put(g, cyl(0.17, 0.25, 0.56, 12), robe, 0, 0, 0);
      put(g, box(0.06, 0.5, 0.02), robeDark, 0, 0, 0.215, -0.12);
      put(g, cyl(0.03, 0.03, 0.62, 6), mat('#2a1a10', 0.9), 0.02, -0.02, 0.02, 0, 0, 0.75);
    } else {
      put(g, box(0.36, 0.5, 0.22), shirt, 0, 0, 0);
      put(g, box(0.07, 0.56, 0.235), white, 0, 0, 0, 0, 0, 0.55);
      put(g, box(0.37, 0.04, 0.23), band, 0, -0.23, 0);
    }
  });
  const neck = new THREE.Group();
  neck.position.y = 0.5;
  spine.add(neck);
  const head = segment(neck, 'head', rag, [0.12, 0.14, 0.12], 0.13, g => {
    if (K) {
      // the hood: a deep cowl, its point falling back; a black face with two dim eyes
      put(g, sph(0.16, 12, 10), robe, 0, 0.02, -0.02, 0, 0, 0, 1, 1.15, 1.1);
      put(g, cyl(0.0, 0.12, 0.26, 10), robe, 0, 0.14, -0.1, -0.7);
      put(g, cyl(0.17, 0.2, 0.08, 12), robeDark, 0, -0.12, 0.0);
      const face = put(g, sph(0.118, 12, 9), new THREE.MeshBasicMaterial({ color: '#050304' }), 0, -0.01, 0.08, 0, 0, 0, 1, 1.08, 0.7);
      face.castShadow = false;
    } else {
      put(g, cyl(0.05, 0.055, 0.08, 8), skin, 0, -0.13, 0);
      put(g, sph(0.112), skin, 0, 0, 0.005, 0, 0, 0, 1, 1.12, 1.05);
      put(g, sph(0.116, 12, 9), hair, 0, 0.03, -0.012, 0, 0, 0, 1, 1.0, 1.04);
      put(g, cyl(0.12, 0.12, 0.04, 14), band, 0, 0.04, 0.002);
      put(g, box(0.03, 0.012, 0.01), mat('#1a1a1a', 0.5), -0.04, 0.0, 0.113);
      put(g, box(0.03, 0.012, 0.01), mat('#1a1a1a', 0.5), 0.04, 0.0, 0.113);
    }
  });
  if (K) {
    // the eyes stay their own (unmerged, unlit) meshes
    for (const ex of [-0.04, 0.04]) { const e = new THREE.Mesh(sph(0.014, 6, 5), eye); e.position.set(ex, 0.0, 0.16); e.userData.keep = true; head.add(e); }
  }
  const arms = [], elbows = [];
  for (const [side, sx] of [['L', -1], ['R', 1]]) {
    const sh = new THREE.Group();
    sh.position.set(sx * (K ? 0.22 : 0.235), 0.43, 0);
    spine.add(sh);
    segment(sh, 'uarm' + side, rag, [0.055, 0.15, 0.055], -0.15, g => {
      if (K) put(g, cyl(0.07, 0.1, 0.32, 9), robe, 0, 0, 0);
      else { put(g, cyl(0.058, 0.052, 0.3, 9), skin, 0, -0.01, 0); put(g, cyl(0.064, 0.062, 0.13, 9), shirt, 0, 0.09, 0); }
    });
    const el = new THREE.Group();
    el.position.y = -0.3;
    sh.add(el);
    segment(el, 'farm' + side, rag, [0.05, 0.14, 0.05], -0.14, g => {
      if (K) { put(g, cyl(0.1, 0.13, 0.26, 9), robe, 0, 0.02, 0); put(g, sph(0.05), glove, 0, -0.15, 0); }
      else { put(g, cyl(0.05, 0.042, 0.26, 9), skin, 0, 0.01, 0); put(g, cyl(0.048, 0.048, 0.05, 9), band, 0, -0.08, 0); put(g, sph(0.048), skin, 0, -0.15, 0, 0, 0, 0, 0.9, 1.1, 0.8); }
    });
    arms.push(sh); elbows.push(el);
  }
  const label = nameTag(name, K ? '#ff6a5a' : '#9fd0ff');
  label.position.y = 2.22;
  root.add(label);
  return { root, hips, spine, neck, thighs, shins, arms, elbows, rag, label, killer: K, phase: Math.random() * 6, j: {} };
}

// one frame of movement. s: { speed (m/s along the ground), vy, ground, slide, ladder, climb, look (pitch) }
export function animateDr(m, dt, s) {
  const run = s.ground && !s.slide && s.speed > 0.6;
  const k = Math.min(1, s.speed / 9);
  m.phase += dt * (run ? 2.6 + s.speed * 0.95 : s.ladder ? 6 : 1.4);
  const ph = m.phase, sn = Math.sin(ph), cs = Math.cos(ph);
  // targets: [thighL, thighR, kneeL, kneeR, armL x, armR x, elbowL, elbowR, armL z, armR z, lean, hipsY, headX]
  let T;
  if (s.climb) T = [-1.2, -0.3, 1.6, 0.6, -2.6, -2.6, 0.3, 0.3, 0.15, -0.15, 0.4, 0.95, 0.2];
  else if (s.ladder) T = [-0.9 - 0.4 * sn, -0.9 + 0.4 * sn, 1.4, 1.4, -2.4 + 0.5 * sn, -2.4 - 0.5 * sn, 0.6, 0.6, 0.1, -0.1, 0.08, 0.95, -0.2];
  else if (s.slide) T = [-1.45, -1.25, 0.25, 0.6, 0.6, -0.9, 0.2, 1.2, 0.5, -0.2, -0.75, 0.42, 0.45];
  else if (!s.ground) { const up = s.vy > 0; T = [up ? -1.0 : -0.6, up ? 0.3 : -0.2, up ? 1.3 : 0.9, up ? 0.6 : 0.8, -0.9, 0.5, 0.9, 0.9, 0.35, -0.35, 0.12, 0.95, 0]; }
  else if (run) {
    const a = 1.0 * k + 0.25, kn = (q) => 0.25 + Math.max(0, q) * 1.5 * k;
    T = [-a * sn, a * sn, kn(cs), kn(-cs), a * 0.85 * sn, -a * 0.85 * sn, 1.4, 1.4, 0.08, -0.08, (m.killer ? 0.05 : 0.22) * k, 0.95 - 0.06 * Math.abs(cs) * k, -0.1 * k];
  } else {
    const b = Math.sin(ph * 0.8) * 0.02;
    T = [0.02, -0.02, 0.06, 0.06, 0.05 + b, -0.05 - b, 0.18, 0.18, 0.08, -0.08, 0, 0.95 + b * 0.5, 0];
  }
  const J = m.j, rate = 1 - Math.exp(-dt * (s.slide || s.climb ? 16 : 18));
  if (!J.v) J.v = T.slice();
  for (let i = 0; i < T.length; i++) J.v[i] += (T[i] - J.v[i]) * rate;
  const v = J.v;
  m.thighs[0].rotation.x = v[0]; m.thighs[1].rotation.x = v[1];
  m.shins[0].rotation.x = v[2]; m.shins[1].rotation.x = v[3];
  m.arms[0].rotation.x = v[4]; m.arms[1].rotation.x = v[5];
  m.elbows[0].rotation.x = -v[6]; m.elbows[1].rotation.x = -v[7];
  m.arms[0].rotation.z = -v[8]; m.arms[1].rotation.z = -v[9];
  m.spine.rotation.x = v[10];
  m.hips.position.y = v[11];
  m.neck.rotation.x = v[12] - (s.look || 0) * 0.4;
  // the Killer leans over the railing to look down
  if (m.killer) m.spine.rotation.x += Math.max(0, -(s.look || 0)) * 0.25;
}
