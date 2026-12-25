// Estates: the little 3D things on the board, all built in code from simple shapes (no model or image files):
// the six tokens (lantern, kite, key, teapot, sailboat, rocket: our own toy designs, each with a face that blinks),
// the dice, houses, hotels and the owners' flags. esview.js places them, esgame.js animates them.
import * as THREE from 'three';

const mats = new Map();
// shared bright, slightly glossy toy materials (one per colour and finish)
export function toyMat(col, opts = {}) {
  const key = `${col}|${opts.rough ?? 0.45}|${opts.metal ?? 0}|${opts.emissive || ''}|${opts.opacity ?? 1}`;
  if (!mats.has(key)) {
    const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(col), roughness: opts.rough ?? 0.45, metalness: opts.metal ?? 0 });
    if (opts.emissive) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.ei ?? 0.8; }
    if ((opts.opacity ?? 1) < 1) { m.transparent = true; m.opacity = opts.opacity; m.depthWrite = false; }
    mats.set(key, m);
  }
  return mats.get(key);
}
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };

// a box with rounded edges and corners (r = the rounding), uv and the 6 material groups kept
export function roundedBox(w, h, d, r, seg = 4) {
  const g = new THREE.BoxGeometry(w, h, d, seg * 2, seg * 2, seg * 2);
  const p = g.attributes.position, n = g.attributes.normal, v = new THREE.Vector3(), c = new THREE.Vector3();
  const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    c.set(Math.max(-hx, Math.min(hx, v.x)), Math.max(-hy, Math.min(hy, v.y)), Math.max(-hz, Math.min(hz, v.z)));
    const dir = v.clone().sub(c);
    if (dir.lengthSq() < 1e-12) continue;
    dir.normalize();
    p.setXYZ(i, c.x + dir.x * r, c.y + dir.y * r, c.z + dir.z * r);
    n.setXYZ(i, dir.x, dir.y, dir.z);
  }
  return g;
}

// ---------- faces (the tokens' eyes: they blink) ----------
const EYE_W = toyMat('#ffffff', { rough: 0.25 }), EYE_B = toyMat('#1d1a2b', { rough: 0.2 }), CHEEK = toyMat('#ff9aa8', { rough: 0.8 });
function face(g, y, z, s = 1, spread = 0.055) {
  const f = new THREE.Group();
  f.position.set(0, y, z);
  const eyes = [];
  for (const side of [-1, 1]) {
    const e = new THREE.Group();
    e.position.x = side * spread * s;
    const white = mesh(new THREE.SphereGeometry(0.032 * s, 14, 10), EYE_W);
    white.scale.z = 0.55;
    const pupil = mesh(new THREE.SphereGeometry(0.019 * s, 12, 8), EYE_B, 0, -0.002 * s, 0.014 * s);
    pupil.scale.z = 0.6;
    const shine = mesh(new THREE.SphereGeometry(0.006 * s, 6, 4), EYE_W, 0.007 * s, 0.008 * s, 0.026 * s);
    e.add(white, pupil, shine);
    f.add(e); eyes.push(e);
    const cheek = mesh(new THREE.SphereGeometry(0.018 * s, 10, 6), CHEEK, side * (spread + 0.035) * s, -0.04 * s, -0.004 * s);
    cheek.scale.set(1, 0.6, 0.3);
    f.add(cheek);
  }
  g.add(f);
  return eyes;
}

// ---------- the six tokens ----------
// every token: a Group standing on y = 0, about 0.5 tall, facing +z; userData: { eyes, body (the part that squashes) }
const GOLD = () => toyMat('#ffd24a', { rough: 0.3, metal: 0.4 });
const WHITE = () => toyMat('#fffaf0', { rough: 0.5 });
function base(col) {
  const b = new THREE.Group();
  const disc = mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.06, 28), toyMat(col, { rough: 0.35 }), 0, 0.03, 0);
  const rim = mesh(new THREE.TorusGeometry(0.2, 0.018, 8, 28), WHITE(), 0, 0.06, 0);
  rim.rotation.x = Math.PI / 2;
  b.add(disc, rim);
  return b;
}
const BUILD = {
  lantern(col) {
    const g = new THREE.Group();
    const c = toyMat(col, { rough: 0.35 });
    g.add(mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.05, 20), c, 0, 0.025, 0));
    const glass = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.2, 20), toyMat('#fff1a8', { emissive: '#ffcf4d', ei: 0.9, rough: 0.2 }), 0, 0.15, 0);
    g.add(glass);
    for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.21, 6), c, Math.cos(a) * 0.1, 0.15, Math.sin(a) * 0.1)); }
    g.add(mesh(new THREE.ConeGeometry(0.135, 0.1, 20), c, 0, 0.3, 0));
    const ring = mesh(new THREE.TorusGeometry(0.045, 0.013, 8, 18), GOLD(), 0, 0.39, 0);
    g.add(ring);
    g.userData.eyes = face(g, 0.16, 0.1, 1, 0.045);
    return g;
  },
  kite(col) {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.22, 6), toyMat('#a8794a'), 0, 0.11, -0.02));
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.2); sh.lineTo(0.14, 0.03); sh.lineTo(0, -0.17); sh.lineTo(-0.14, 0.03); sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.015, bevelSegments: 2 });
    geo.translate(0, 0, -0.015);
    const k = mesh(geo, toyMat(col, { rough: 0.4 }), 0, 0.36, 0);
    k.rotation.x = -0.25;
    g.add(k);
    // cross sticks and a ribbon tail of bows
    const st1 = mesh(new THREE.BoxGeometry(0.02, 0.36, 0.012), WHITE(), 0, 0.36, 0.03); st1.rotation.x = -0.25; g.add(st1);
    const st2 = mesh(new THREE.BoxGeometry(0.27, 0.02, 0.012), WHITE(), 0, 0.395, 0.025); st2.rotation.x = -0.25; g.add(st2);
    for (let i = 0; i < 3; i++) {
      const bow = mesh(new THREE.OctahedronGeometry(0.03, 0), toyMat(i % 2 ? '#ffffff' : '#ffd24a'), 0.04 + i * 0.03, 0.2 - i * 0.055, -0.06 - i * 0.02);
      bow.scale.set(1.6, 0.7, 0.6);
      g.add(bow);
    }
    g.userData.eyes = face(k, 0.03, 0.05, 1.05, 0.045);
    return g;
  },
  key(col) {
    const g = new THREE.Group();
    const c = toyMat(col, { rough: 0.3, metal: 0.15 });
    const bow = mesh(new THREE.TorusGeometry(0.085, 0.032, 12, 26), c, 0, 0.36, 0);
    g.add(bow);
    const plate = mesh(new THREE.CylinderGeometry(0.075, 0.075, 0.035, 22), c, 0, 0.36, 0);
    plate.rotation.x = Math.PI / 2;
    g.add(plate);
    g.add(mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.26, 12), c, 0, 0.16, 0));
    g.add(mesh(new THREE.BoxGeometry(0.07, 0.035, 0.03), c, 0.045, 0.06, 0));
    g.add(mesh(new THREE.BoxGeometry(0.05, 0.035, 0.03), c, 0.035, 0.11, 0));
    g.add(mesh(new THREE.SphereGeometry(0.035, 12, 8), GOLD(), 0, 0.27, 0));
    g.userData.eyes = face(g, 0.37, 0.03, 0.95, 0.032);
    return g;
  },
  teapot(col) {
    const g = new THREE.Group();
    const c = toyMat(col, { rough: 0.25 });
    const body = mesh(new THREE.SphereGeometry(0.15, 24, 16), c, 0, 0.15, 0);
    body.scale.y = 0.85;
    g.add(body);
    const spout = mesh(new THREE.CylinderGeometry(0.022, 0.04, 0.16, 12), c, 0.16, 0.2, 0);
    spout.rotation.z = -0.9;
    g.add(spout);
    const handle = mesh(new THREE.TorusGeometry(0.065, 0.02, 8, 18, Math.PI * 1.4), c, -0.14, 0.17, 0);
    handle.rotation.z = Math.PI * 0.3;
    g.add(handle);
    g.add(mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.03, 20), WHITE(), 0, 0.27, 0));
    g.add(mesh(new THREE.SphereGeometry(0.03, 12, 8), GOLD(), 0, 0.3, 0));
    g.add(mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.025, 20), WHITE(), 0, 0.012, 0));
    g.userData.eyes = face(g, 0.17, 0.135, 1.05, 0.05);
    return g;
  },
  sailboat(col) {
    const g = new THREE.Group();
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-0.2, 0.08); hullShape.lineTo(0.2, 0.08); hullShape.quadraticCurveTo(0.14, -0.02, 0.08, -0.02); hullShape.lineTo(-0.1, -0.02); hullShape.quadraticCurveTo(-0.17, 0.0, -0.2, 0.08);
    const hg = new THREE.ExtrudeGeometry(hullShape, { depth: 0.12, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 3 });
    hg.translate(0, 0.02, -0.06);
    const hull = mesh(hg, toyMat(col, { rough: 0.3 }), 0, 0.02, 0);
    hull.rotation.y = Math.PI / 2;
    g.add(hull);
    g.add(mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.36, 8), toyMat('#a8794a'), 0, 0.28, 0));
    const ss = new THREE.Shape();
    ss.moveTo(0, 0); ss.lineTo(0, 0.28); ss.quadraticCurveTo(0.1, 0.12, 0.16, 0); ss.closePath();
    const sail = mesh(new THREE.ExtrudeGeometry(ss, { depth: 0.01, bevelEnabled: false }), WHITE(), 0.0, 0.13, 0.015);
    sail.rotation.y = -Math.PI / 2;
    g.add(sail);
    const flag = mesh(new THREE.ConeGeometry(0.03, 0.08, 4), toyMat('#ffd24a'), 0, 0.47, -0.035);
    flag.rotation.x = Math.PI / 2;
    g.add(flag);
    g.userData.eyes = face(g, 0.11, 0.115, 0.95, 0.045);
    return g;
  },
  rocket(col) {
    const g = new THREE.Group();
    const pts = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.095 * Math.sin(Math.min(1, 0.25 + t) * Math.PI * 0.62) + 0.002, 0.06 + t * 0.3)); }
    const body = mesh(new THREE.LatheGeometry(pts, 24), WHITE(), 0, 0, 0);
    g.add(body);
    g.add(mesh(new THREE.ConeGeometry(0.096, 0.14, 24), toyMat(col, { rough: 0.3 }), 0, 0.428, 0));
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3;
      const fin = mesh(new THREE.BoxGeometry(0.02, 0.1, 0.08), toyMat(col, { rough: 0.3 }), Math.sin(a) * 0.085, 0.1, Math.cos(a) * 0.085);
      fin.rotation.y = a; fin.rotation.x = 0.2;
      g.add(fin);
    }
    const win = mesh(new THREE.TorusGeometry(0.035, 0.012, 8, 18), GOLD(), 0, 0.3, 0.09);
    g.add(win);
    g.add(mesh(new THREE.CircleGeometry(0.035, 18), toyMat('#7fd3ff', { rough: 0.1, emissive: '#2f9be0', ei: 0.3 }), 0, 0.3, 0.093));
    g.add(mesh(new THREE.CylinderGeometry(0.05, 0.035, 0.05, 16), toyMat('#ffb43c', { emissive: '#ff7a1a', ei: 0.7 }), 0, 0.045, 0));
    g.userData.eyes = face(g, 0.18, 0.094, 0.95, 0.04);
    return g;
  },
};
export const TOKEN_KINDS = Object.keys(BUILD);
// a token: its body on a coloured base; userData.body = the part that hops / squashes, userData.eyes = for blinking
export function makeToken(kind, col) {
  const g = new THREE.Group();
  g.add(base(col));
  const body = (BUILD[kind] || BUILD.lantern)(col);
  body.position.y = 0.06;
  const pivot = new THREE.Group();
  pivot.add(body);
  g.add(pivot);
  g.userData = { body: pivot, eyes: body.userData.eyes || [], kind };
  return g;
}

// ---------- dice ----------
// faces in BoxGeometry order (+x, −x, +y, −y, +z, −z); opposite faces add up to 7
export const DIE_FACES = [3, 4, 1, 6, 2, 5];
const PIPS = { 1: [[0.5, 0.5]], 2: [[0.27, 0.27], [0.73, 0.73]], 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]], 4: [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73]], 5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]], 6: [[0.27, 0.25], [0.73, 0.25], [0.27, 0.5], [0.73, 0.5], [0.27, 0.75], [0.73, 0.75]] };
let dieMats = null;
function dieMaterials() {
  if (dieMats) return dieMats;
  dieMats = DIE_FACES.map(n => {
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const g = c.getContext('2d');
    g.fillStyle = '#fffaf2'; g.fillRect(0, 0, 128, 128);
    for (const [x, y] of PIPS[n]) {
      g.fillStyle = n === 1 ? '#ff4d6d' : '#2b2440';
      g.beginPath(); g.arc(x * 128, y * 128, n === 1 ? 17 : 12, 0, Math.PI * 2); g.fill();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.35 });
  });
  return dieMats;
}
export const DIE_SIZE = 0.42;
export function makeDie() {
  const m = new THREE.Mesh(roundedBox(DIE_SIZE, DIE_SIZE, DIE_SIZE, 0.07, 3), dieMaterials());
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
// the rotation that shows n on top (then turned yaw about the vertical)
const UPS = {
  1: new THREE.Euler(0, 0, 0), 6: new THREE.Euler(Math.PI, 0, 0), 3: new THREE.Euler(0, 0, Math.PI / 2),
  4: new THREE.Euler(0, 0, -Math.PI / 2), 2: new THREE.Euler(-Math.PI / 2, 0, 0), 5: new THREE.Euler(Math.PI / 2, 0, 0),
};
export function dieQuat(n, yaw = 0) {
  const q = new THREE.Quaternion().setFromEuler(UPS[n] || UPS[1]);
  return new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw).multiply(q);
}

// ---------- buildings and flags ----------
let houseGeo = null, roofGeo = null;
export function makeHouse() {
  houseGeo = houseGeo || roundedBox(0.17, 0.13, 0.17, 0.025, 2);
  roofGeo = roofGeo || new THREE.ConeGeometry(0.15, 0.1, 4);
  const g = new THREE.Group();
  g.add(mesh(houseGeo, toyMat('#4fd18b', { rough: 0.4 }), 0, 0.065, 0));
  const roof = mesh(roofGeo, toyMat('#2fa86a', { rough: 0.4 }), 0, 0.18, 0);
  roof.rotation.y = Math.PI / 4;
  g.add(roof);
  g.add(mesh(new THREE.BoxGeometry(0.04, 0.06, 0.01), toyMat('#fff3c4'), 0, 0.05, 0.088));
  return g;
}
// a four-sided roof w × d wide and h high, its corners over the house's corners (turned first, stretched after: the other way round it came out a crooked diamond)
export function hipRoof(w, h, d) {
  const g = new THREE.ConeGeometry(Math.SQRT1_2, h, 4, 1).rotateY(Math.PI / 4).scale(w, 1, d).toNonIndexed();
  g.computeVertexNormals();
  return g;
}
export function makeHotel() {
  const g = new THREE.Group();
  g.add(mesh(roundedBox(0.42, 0.24, 0.2, 0.03, 2), toyMat('#ff5a6e', { rough: 0.4 }), 0, 0.12, 0));
  g.add(mesh(hipRoof(0.47, 0.12, 0.25), toyMat('#d93a52', { rough: 0.4 }), 0, 0.3, 0));
  for (let i = -1; i <= 1; i++) g.add(mesh(new THREE.BoxGeometry(0.06, 0.06, 0.01), toyMat('#fff3c4', { emissive: '#ffd27a', ei: 0.3 }), i * 0.12, 0.15, 0.101));
  g.add(mesh(new THREE.SphereGeometry(0.035, 10, 8), toyMat('#ffd24a', { rough: 0.3, metal: 0.4 }), 0, 0.39, 0));
  return g;
}
// an owner's flag on a little pole (set its colour with setFlag)
export function makeFlag(col) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.34, 6), toyMat('#fffaf0'), 0, 0.17, 0));
  g.add(mesh(new THREE.SphereGeometry(0.022, 8, 6), toyMat('#ffd24a', { rough: 0.3, metal: 0.4 }), 0, 0.345, 0));
  const sh = new THREE.Shape();
  sh.moveTo(0, 0); sh.quadraticCurveTo(0.08, 0.025, 0.16, -0.005); sh.lineTo(0.16, -0.1); sh.quadraticCurveTo(0.08, -0.07, 0, -0.1); sh.closePath();
  const cloth = mesh(new THREE.ExtrudeGeometry(sh, { depth: 0.012, bevelEnabled: false }), toyMat(col, { rough: 0.6 }), 0.01, 0.33, -0.006);
  g.add(cloth);
  g.userData.cloth = cloth;
  return g;
}
export function setFlagColor(flag, col) { flag.userData.cloth.material = toyMat(col, { rough: 0.6 }); }
