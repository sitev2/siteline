// Hexlands: the island on your screen, built in code from the board in hxrules.js (makeBoard): a sky, a calm sea, a sandy
// island under the tiles, each tile a raised hexagon with little props for its land (pines, clay mounds and brick stacks,
// sheep, wheat rows, boulders, dry scrub), the number discs with their dots (the likely 6 and 8 in red), and the harbours
// (a jetty, a raft and a round sign: 3:1 for any, 2:1 with the resource's colour and picture).
// Board coordinates (x, y) are world (x, z); a hex is 1 unit from centre to corner. hxgame.js puts the pieces on top.
import * as THREE from 'three';
import { toyMat, roundedBox } from './esmodels.js';
import { skyTexture, cloud } from './esview.js';
import { TERRAIN, RES_COLORS, RES_NAMES, pips } from './hxrules.js';

export const HV = { TOP: 0.3, TILE_R: 0.955 };
const FONT = '"Baloo 2","Nunito","Trebuchet MS",system-ui,sans-serif';
const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; return m; };
// a steady pseudo-random number from a few integers
const hash = (a, b = 0, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 1442695041) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// ---------- the number discs ----------
const numTex = new Map();
function numberTexture(n) {
  if (numTex.has(n)) return numTex.get(n);
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), hot = n === 6 || n === 8;
  g.fillStyle = '#fff4dc'; g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#e8cf9f'; g.lineWidth = 6; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 5, 0, Math.PI * 2); g.stroke();
  g.fillStyle = hot ? '#e2364f' : '#2b2440';
  g.font = `800 ${hot ? 62 : 56}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(String(n), S / 2, S / 2 - 8);
  const k = pips(n);
  for (let i = 0; i < k; i++) { g.beginPath(); g.arc(S / 2 + (i - (k - 1) / 2) * 12, S / 2 + 34, 4.6, 0, Math.PI * 2); g.fill(); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  numTex.set(n, t);
  return t;
}
// ---------- the harbour signs ----------
const portTex = new Map();
function portTexture(k) {
  if (portTex.has(k)) return portTex.get(k);
  const S = 128, cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const col = k === 'any' ? '#ffffff' : RES_COLORS[k];
  g.fillStyle = '#fffaf0'; g.beginPath(); g.arc(S / 2, S / 2, S / 2, 0, Math.PI * 2); g.fill();
  g.fillStyle = col; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 9, 0, Math.PI * 2); g.fill();
  if (k === 'any') { g.strokeStyle = '#2fb4ff'; g.lineWidth = 6; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 11, 0, Math.PI * 2); g.stroke(); }
  g.fillStyle = k === 'any' ? '#1f6fb8' : '#ffffff';
  g.font = `800 40px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = k === 'any' ? 0 : 4;
  g.fillText(k === 'any' ? '3:1' : '2:1', S / 2, S / 2 - (k === 'any' ? 0 : 12));
  if (k !== 'any') { g.font = `800 19px ${FONT}`; g.fillText(RES_NAMES[k].toUpperCase(), S / 2, S / 2 + 24); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  portTex.set(k, t);
  return t;
}

// ---------- the props on each tile (instanced: one draw per kind of prop) ----------
// each prop kind: its geometry, material, and how it is scaled
const PROPS = {
  pine: { geo: () => new THREE.ConeGeometry(0.11, 0.3, 7), mat: () => toyMat('#2f8a46', { rough: 0.75 }), y: 0.2 },
  pine2: { geo: () => new THREE.ConeGeometry(0.085, 0.22, 7), mat: () => toyMat('#3fa456', { rough: 0.75 }), y: 0.34 },
  trunk: { geo: () => new THREE.CylinderGeometry(0.025, 0.03, 0.08, 6), mat: () => toyMat('#9a6a3c'), y: 0.04 },
  mound: { geo: () => new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat: () => toyMat('#b4542f', { rough: 0.9 }), y: 0 },
  brick: { geo: () => roundedBox(0.12, 0.05, 0.07, 0.012, 1), mat: () => toyMat('#d9734a', { rough: 0.7 }), y: 0.025 },
  sheep: { geo: () => new THREE.SphereGeometry(0.065, 12, 9), mat: () => toyMat('#ffffff', { rough: 0.95 }), y: 0.07, sy: 0.82 },
  head: { geo: () => new THREE.SphereGeometry(0.03, 8, 6), mat: () => toyMat('#3a3046', { rough: 0.6 }), y: 0.09 },
  bush: { geo: () => new THREE.SphereGeometry(0.07, 10, 7), mat: () => toyMat('#6fbd45', { rough: 0.8 }), y: 0.035, sy: 0.7 },
  wheat: { geo: () => roundedBox(0.42, 0.07, 0.07, 0.03, 1), mat: () => toyMat('#f7d35a', { rough: 0.7 }), y: 0.035 },
  sheaf: { geo: () => new THREE.CylinderGeometry(0.03, 0.05, 0.14, 7), mat: () => toyMat('#e3b23a', { rough: 0.7 }), y: 0.07 },
  rock: { geo: () => new THREE.DodecahedronGeometry(0.1, 0), mat: () => toyMat('#a3abb9', { rough: 0.65 }), y: 0.05 },
  rock2: { geo: () => new THREE.DodecahedronGeometry(0.065, 0), mat: () => toyMat('#7d8697', { rough: 0.65 }), y: 0.035 },
  cactus: { geo: () => new THREE.CapsuleGeometry(0.035, 0.12, 4, 8), mat: () => toyMat('#7aa35a', { rough: 0.7 }), y: 0.1 },
  dune: { geo: () => new THREE.SphereGeometry(0.18, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), mat: () => toyMat('#e8c995', { rough: 0.95 }), y: 0, sy: 0.35 },
};
// where on a tile the props go: a ring between the number disc and the corners (pieces stand on the corners and sides)
function spots(hi, n, seed) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + hash(hi, seed, i) * 0.7, r = 0.46 + hash(hi, i, seed + 7) * 0.22;
    out.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.8 + hash(seed, hi, i) * 0.45, yaw: hash(i, hi, seed + 3) * Math.PI * 2 });
  }
  return out;
}
function tileProps(t, hi) {
  const P = [];
  const add = (kind, x, z, s = 1, yaw = 0, dy = 0) => P.push({ kind, x, z, s, yaw, dy });
  if (t === 'forest') for (const p of spots(hi, 7, 1)) { add('trunk', p.x, p.z, p.s); add('pine', p.x, p.z, p.s); add('pine2', p.x, p.z, p.s); }
  else if (t === 'pits') {
    spots(hi, 4, 2).forEach((p, i) => (i % 2 ? add('mound', p.x, p.z, p.s * 0.9) : (add('brick', p.x, p.z, 1, p.yaw), add('brick', p.x, p.z, 1, p.yaw + 0.2, 0.05), add('brick', p.x + 0.02, p.z, 0.9, p.yaw - 0.1, 0.1))));
  } else if (t === 'meadow') {
    spots(hi, 6, 3).forEach((p, i) => {
      if (i % 3 === 2) { add('bush', p.x, p.z, p.s); return; }
      add('sheep', p.x, p.z, p.s, p.yaw);
      add('head', p.x + Math.cos(p.yaw) * 0.065 * p.s, p.z - Math.sin(p.yaw) * 0.065 * p.s, p.s);
    });
  } else if (t === 'farm') {
    for (let k = -2; k <= 2; k++) { if (k === 0) continue; const z = k * 0.15; add('wheat', (k % 2) * 0.05, z + (k > 0 ? 0.2 : -0.2), 0.85 + (Math.abs(k) === 2 ? -0.25 : 0), 0); }
    for (const p of spots(hi, 3, 4)) add('sheaf', p.x * 1.15, p.z * 0.6, p.s);
  } else if (t === 'quarry') {
    spots(hi, 6, 5).forEach((p, i) => add(i % 2 ? 'rock2' : 'rock', p.x, p.z, p.s, p.yaw));
  } else if (t === 'waste') {
    spots(hi, 5, 6).forEach((p, i) => add(i % 3 === 0 ? 'cactus' : i % 3 === 1 ? 'dune' : 'rock2', p.x, p.z, p.s, p.yaw));
  }
  return P;
}

// the hexagon prism shape (pointy along z, like the board's corners)
function hexGeo(r, h) {
  const g = new THREE.CylinderGeometry(r, r, h, 6, 1);
  g.translate(0, h / 2, 0);
  return g;
}

// B: the board from makeBoard. G: the graphics settings (Low: no clouds, fewer props' shadows)
export function buildWorld(B, G = {}) {
  const group = new THREE.Group();
  const low = G.effects === 'low' || G.shadows === 'off';
  const span = Math.max(...B.hexes.map(H => Math.hypot(H.x, H.y))) + 1.2;
  // light
  const hemi = new THREE.HemisphereLight(0xd6efff, 0xb6e39a, 1.2);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.3);
  sun.position.set(7, 16, 9);
  sun.castShadow = G.shadows !== 'off';
  const hi = G.shadows === 'high' || G.shadows === 'ultra';
  sun.shadow.mapSize.set(hi ? 2048 : 1024, hi ? 2048 : 1024);
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 50 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  group.add(hemi, sun, sun.target);
  // the sea: a wide calm plane, and a lighter shallows ring round the island
  const sea = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ color: 0x46c2d8, roughness: 0.22, metalness: 0.05 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.17; sea.receiveShadow = true;
  const shallow = new THREE.Mesh(new THREE.CircleGeometry(span + 1.4, 64), new THREE.MeshStandardMaterial({ color: 0x7fe0e6, roughness: 0.3, transparent: true, opacity: 0.85 }));
  shallow.rotation.x = -Math.PI / 2; shallow.position.y = -0.1;
  group.add(sea, shallow);
  // the island: sand under every tile (a little wider), then the tiles
  const sand = toyMat('#f3dca3', { rough: 0.95 });
  const sandGeo = hexGeo(1.2, 0.22), tileGeo = hexGeo(HV.TILE_R, HV.TOP - 0.12);
  const tiles = [];
  B.hexes.forEach((H, i) => {
    const s = mesh(sandGeo, sand, H.x, -0.1, H.y); s.castShadow = false;
    group.add(s);
    const T = TERRAIN[H.t];
    const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(T.col), roughness: 0.85 });
    const t = mesh(tileGeo, mat, H.x, 0.12, H.y);
    t.castShadow = false;
    t.userData = { hex: i, y0: 0.12, mat };
    group.add(t);
    tiles.push(t);
  });
  // the props (instanced, one mesh per kind)
  const all = [];
  B.hexes.forEach((H, hi2) => { for (const p of tileProps(H.t, hi2)) all.push({ ...p, hx: H.x, hz: H.y, hi: hi2 }); });
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const props = [];
  for (const [kind, D] of Object.entries(PROPS)) {
    const list = all.filter(p => p.kind === kind);
    if (!list.length) continue;
    const im = new THREE.InstancedMesh(D.geo(), D.mat(), list.length);
    im.castShadow = !low; im.receiveShadow = true;
    list.forEach((p, k) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
      v.set(p.hx + p.x, HV.TOP + D.y * p.s + p.dy, p.hz + p.z);
      sc.set(p.s, p.s * (D.sy || 1), p.s);
      m4.compose(v, q, sc);
      im.setMatrixAt(k, m4);
    });
    group.add(im); props.push(im);
  }
  // the number discs
  const discs = new Map();
  const discGeo = new THREE.CylinderGeometry(0.31, 0.33, 0.05, 28), faceGeo = new THREE.PlaneGeometry(0.6, 0.6);
  B.hexes.forEach((H, i) => {
    if (!H.num) return;
    const d = new THREE.Group();
    d.add(mesh(discGeo, toyMat('#f0dcb4', { rough: 0.6 }), 0, 0.025, 0));
    const f = new THREE.Mesh(faceGeo, new THREE.MeshStandardMaterial({ map: numberTexture(H.num), roughness: 0.55, transparent: true }));
    f.rotation.x = -Math.PI / 2; f.position.y = 0.052; f.receiveShadow = true;
    d.add(f);
    d.position.set(H.x, HV.TOP, H.y);
    group.add(d); discs.set(i, d);
  });
  // the harbours: a jetty from each of the two corners out to a raft with a round sign
  const plank = toyMat('#c99a5b', { rough: 0.8 }), post = toyMat('#9a6a3c', { rough: 0.8 });
  for (const P of B.ports) {
    const out = { x: Math.cos(P.ang), z: Math.sin(P.ang) };
    const cx = P.x + out.x * 0.62, cz = P.y + out.z * 0.62;
    for (const vi of P.v) {
      const V = B.verts[vi], ax = V.x + out.x * 0.08, az = V.y + out.z * 0.08, len = Math.hypot(cx - ax, cz - az);
      const j = mesh(roundedBox(len, 0.035, 0.1, 0.012, 1), plank, (ax + cx) / 2, 0.02, (az + cz) / 2);
      j.rotation.y = -Math.atan2(cz - az, cx - ax);
      group.add(j);
    }
    const raft = mesh(new THREE.CylinderGeometry(0.3, 0.32, 0.08, 18), plank, cx, -0.04, cz);
    group.add(raft);
    for (let k = 0; k < 3; k++) { const a = P.ang + Math.PI / 2 + (k - 1) * 0.9; group.add(mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.22, 6), post, cx + Math.cos(a) * 0.29, -0.02, cz + Math.sin(a) * 0.29)); }
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.5), new THREE.MeshStandardMaterial({ map: portTexture(P.k), roughness: 0.5, transparent: true }));
    sign.rotation.x = -Math.PI / 2; sign.position.set(cx, 0.003 + 0.04, cz);
    group.add(sign);
  }
  // clouds drifting by, a few seabirds' rocks further out
  const clouds = [];
  if (!low) for (let i = 0; i < 9; i++) {
    const c = cloud(i + 3);
    const a = i / 9 * Math.PI * 2;
    c.position.set(Math.cos(a) * (30 + (i % 3) * 8), 9 + (i % 4) * 2.2, Math.sin(a) * (30 + (i % 3) * 8));
    c.scale.setScalar(1 + (i % 3) * 0.35);
    c.userData.a = a; c.userData.r = Math.hypot(c.position.x, c.position.z);
    clouds.push(c); group.add(c);
  }
  for (let i = 0; i < 7; i++) {
    const a = i * 2.1 + 0.4, r = span + 3 + (i % 3) * 2.5;
    const s = 0.4 + hash(i, 9) * 0.6;
    const islet = mesh(new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), toyMat(i % 2 ? '#9aa3b2' : '#f3dca3', { rough: 0.9 }), Math.cos(a) * r, -0.12, Math.sin(a) * r);
    islet.scale.set(s, s * 0.45, s * 0.8);
    group.add(islet);
  }
  const background = skyTexture();
  return {
    group, sun, tiles, discs, background, span,
    update(t, dt) {
      for (const c of clouds) { c.userData.a += dt * 0.012; c.position.x = Math.cos(c.userData.a) * c.userData.r; c.position.z = Math.sin(c.userData.a) * c.userData.r; }
      sea.position.y = -0.17 + Math.sin(t * 0.7) * 0.02;     // (kept well under the shallows: touching them made stripes)
      shallow.material.opacity = 0.8 + Math.sin(t * 0.9) * 0.06;
    },
    dispose() {
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); });      // (the number and harbour pictures are shared: they stay)
      for (const t of tiles) t.userData.mat.dispose();
      background.dispose();
    },
  };
}
