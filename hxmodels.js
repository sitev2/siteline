// Hexlands: the pieces, all built in code from simple shapes (no model or image files), in the same bright toy style as
// Estates: roads (a plank in the player's colour), villages (a cottage), towns (a hall with a tower and a pennant), the
// Bandit (a little hooded figure with a lantern), the ghost pieces shown under the pointer while you choose a spot.
// The dice come from esmodels.js. hxview.js lays out the island; hxgame.js places and animates these.
import * as THREE from 'three';
import { toyMat, roundedBox } from './esmodels.js';

export const PIECE = { ROAD_L: 0.72, ROAD_W: 0.16, ROAD_H: 0.13, HOUSE: 1.5, BANDIT: 1.35 };
// a piece's shapes are made at toy size, then grown to the island's scale inside an outer group (so the outer group's
// own scale stays free for the animations)
const sized = (inner, k) => { inner.scale.setScalar(k); const g = new THREE.Group(); g.add(inner); return g; };
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
// a darker / lighter shade of a colour (k < 1 darker)
export function shade(col, k) {
  const c = new THREE.Color(col);
  if (k < 1) c.multiplyScalar(k);
  else c.lerp(new THREE.Color('#ffffff'), Math.min(1, k - 1));
  return `#${c.getHexString()}`;
}
const geos = {};
const G = (k, f) => geos[k] || (geos[k] = f());

// ---------- a road: along +x, centred, sitting on y = 0 ----------
export function makeRoad(col) {
  const g = new THREE.Group();
  const body = mesh(G('road', () => roundedBox(PIECE.ROAD_L, PIECE.ROAD_H, PIECE.ROAD_W, 0.035, 2)), toyMat(col, { rough: 0.45 }), 0, PIECE.ROAD_H / 2, 0);
  const stripe = mesh(G('stripe', () => roundedBox(PIECE.ROAD_L * 0.8, 0.02, 0.04, 0.008, 1)), toyMat(shade(col, 1.45), { rough: 0.5 }), 0, PIECE.ROAD_H + 0.002, 0);
  g.add(body, stripe);
  g.userData.kind = 'road';
  return g;
}

// ---------- a village: a cottage with a pyramid roof, a door and a chimney ----------
export function makeVillage(col) {
  const g = new THREE.Group();
  const out = sized(g, PIECE.HOUSE);
  g.add(mesh(G('vbody', () => roundedBox(0.24, 0.17, 0.22, 0.03, 2)), toyMat(col, { rough: 0.42 }), 0, 0.085, 0));
  const roof = mesh(G('vroof', () => new THREE.ConeGeometry(0.205, 0.15, 4)), toyMat(shade(col, 0.68), { rough: 0.5 }), 0, 0.245, 0);
  roof.rotation.y = Math.PI / 4;
  g.add(roof);
  g.add(mesh(G('vchim', () => roundedBox(0.04, 0.08, 0.04, 0.01, 1)), toyMat('#fff3e0', { rough: 0.6 }), 0.06, 0.28, -0.04));
  g.add(mesh(G('vdoor', () => roundedBox(0.055, 0.085, 0.012, 0.01, 1)), toyMat('#fff3c4', { emissive: '#ffd27a', ei: 0.25 }), 0, 0.045, 0.112));
  out.userData.kind = 'village';
  return out;
}

// ---------- a town: a bigger hall, a round tower with a cone roof and a pennant ----------
export function makeTown(col) {
  const g = new THREE.Group();
  const out = sized(g, PIECE.HOUSE);
  const dark = toyMat(shade(col, 0.68), { rough: 0.5 });
  g.add(mesh(G('thall', () => roundedBox(0.36, 0.2, 0.26, 0.035, 2)), toyMat(col, { rough: 0.42 }), -0.03, 0.1, 0.02));
  const roof = mesh(G('troof', () => new THREE.CylinderGeometry(0, 0.2, 0.14, 4, 1)), dark, -0.03, 0.27, 0.02);
  roof.rotation.y = Math.PI / 4; roof.scale.set(1.35, 1, 0.95);
  g.add(roof);
  g.add(mesh(G('ttower', () => new THREE.CylinderGeometry(0.075, 0.085, 0.36, 12)), toyMat(shade(col, 1.12), { rough: 0.42 }), 0.13, 0.18, -0.06));
  g.add(mesh(G('ttop', () => new THREE.ConeGeometry(0.1, 0.16, 12)), dark, 0.13, 0.44, -0.06));
  g.add(mesh(G('tpole', () => new THREE.CylinderGeometry(0.007, 0.007, 0.12, 5)), toyMat('#fffaf0'), 0.13, 0.57, -0.06));
  const flag = mesh(G('tflag', () => new THREE.ConeGeometry(0.035, 0.1, 3)), toyMat('#fff6d8', { rough: 0.6 }), 0.18, 0.6, -0.06);
  flag.rotation.z = -Math.PI / 2;
  g.add(flag);
  for (const x of [-0.13, -0.03, 0.07]) g.add(mesh(G('twin', () => roundedBox(0.05, 0.06, 0.012, 0.01, 1)), toyMat('#fff3c4', { emissive: '#ffd27a', ei: 0.35 }), x, 0.11, 0.152));
  out.userData.kind = 'town';
  out.userData.flag = flag;
  return out;
}

// ---------- the Bandit: a little cloaked figure with a hood, two eyes and a lantern ----------
export function makeBandit() {
  const g = new THREE.Group();
  const body = new THREE.Group();
  const cloak = toyMat('#3a3550', { rough: 0.7 }), hood = toyMat('#2a2640', { rough: 0.75 });
  body.add(mesh(new THREE.CylinderGeometry(0.11, 0.2, 0.42, 16), cloak, 0, 0.21, 0));
  body.add(mesh(new THREE.SphereGeometry(0.13, 16, 12), hood, 0, 0.5, 0));
  // the face in the hood's shadow: two glowing eyes
  const eyes = [];
  for (const sx of [-1, 1]) {
    const e = mesh(new THREE.SphereGeometry(0.024, 10, 8), toyMat('#ffe9a0', { emissive: '#ffd24a', ei: 1.1 }), sx * 0.045, 0.51, 0.105);
    e.scale.z = 0.5; eyes.push(e); body.add(e);
  }
  const tip = mesh(new THREE.ConeGeometry(0.08, 0.16, 12), hood, 0, 0.64, -0.05);
  tip.rotation.x = -0.5;
  body.add(tip);
  // the lantern on a short arm
  const arm = mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 6), cloak, 0.15, 0.3, 0.03);
  arm.rotation.z = -1.1;
  body.add(arm);
  body.add(mesh(new THREE.SphereGeometry(0.04, 10, 8), toyMat('#ffcf5a', { emissive: '#ffb21e', ei: 1.4 }), 0.22, 0.25, 0.04));
  g.scale.setScalar(PIECE.BANDIT);
  g.add(body);
  g.userData = { body, eyes };
  return g;
}

// ---------- a see-through copy of a piece (under the pointer while choosing where to build) ----------
export function ghostOf(obj, col) {
  const g = obj.clone(true);
  const m = new THREE.MeshStandardMaterial({ color: new THREE.Color(col), roughness: 0.4, transparent: true, opacity: 0.55, depthWrite: false, emissive: new THREE.Color(col), emissiveIntensity: 0.35 });
  g.traverse(o => { if (o.isMesh) { o.material = m; o.castShadow = false; } });
  g.userData.ghostMat = m;
  return g;
}
