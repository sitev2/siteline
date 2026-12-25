// Deathrun: the picture of a course (drmaps.js) and its traps (drtraps.js), all made in code. The boxes become one
// mesh per material (textures in metres, so nothing stretches); every trap has its own moving parts, updated each
// frame from the same numbers the game uses to decide deaths; the Killer's buttons sit along the walkway's glass edge.
import * as THREE from 'three';
import { TRAPS } from './drtraps.js';
import { makeTexture } from './textures.js';

// ---------- the looks ----------
const THEMES = {
  factory: {
    sky: ['#7f97ab', '#d5dde2'], fog: '#b3bcc2', sun: '#fff1dc', sunI: 2.3, hemi: ['#dce6ee', '#8a8172'], hemiI: 1.1, ground: '#3d3c38',
    mats: { floor: 'plate', wall: 'brick', wall2: 'conc', ceil: 'roof', pit: 'pit', crate: 'crate', pipe: 'pipe', belt: 'belt', tiles: 'tiles', trim: 'hazard', grate: 'grate', stone: 'conc' },
    steps: { floor: 'metal', belt: 'hard', tiles: 'metal', grate: 'metal', crate: 'wood', wall2: 'hard', stone: 'hard' },
    amb: 'industrial', room: 'industrial', lamp: '#fff6dd',
  },
  temple: {
    sky: ['#c79a62', '#f2dcb4'], fog: '#d8c19a', sun: '#ffe2b0', sunI: 2.5, hemi: ['#ffe9c8', '#9a7a52'], hemiI: 1.05, ground: '#9b7d55',
    mats: { floor: 'sandtile', wall: 'carved', wall2: 'sandstone', ceil: 'sandstone', pit: 'darkrock', crate: 'sandstone', pipe: 'beam', belt: 'sandstone', tiles: 'bronze', trim: 'goldband', grate: 'planks', stone: 'sandstone' },
    steps: { floor: 'hard', grate: 'wood', crate: 'hard', tiles: 'metal' },
    amb: 'temple', room: 'temple', lamp: '#ffc070',
  },
  ice: {
    sky: ['#8fb4d8', '#e8f2fa'], fog: '#dfe9f1', sun: '#ffffff', sunI: 2.0, hemi: ['#eef6ff', '#9aa6b4'], hemiI: 1.15, ground: '#e8eef4',
    mats: { floor: 'snowstone', wall: 'icewall', wall2: 'rock', ceil: 'planks', pit: 'darkice', crate: 'crate', pipe: 'beam', belt: 'rock', tiles: 'tiles', trim: 'redwhite', grate: 'planks', stone: 'rock' },
    steps: { floor: 'snow', grate: 'wood', crate: 'wood', wall2: 'hard', stone: 'hard' },
    amb: 'snow', room: 'snow', lamp: '#fff8ee', snow: true,
  },
  // the test baseplate: plain grey with a 1 m grid (to judge distances and heights)
  base: {
    sky: ['#86a9c9', '#dde8f0'], fog: '#cfdbe4', sun: '#ffffff', sunI: 2.3, hemi: ['#e4edf4', '#8a8f94'], hemiI: 1.1, ground: '#5a5e62',
    mats: { floor: 'basegrid', wall: 'baseblue', wall2: 'baseblock', ceil: 'roof', pit: 'pit', crate: 'baseorange', pipe: 'pipe', belt: 'belt', tiles: 'tiles', trim: 'hazard', grate: 'grate', stone: 'baseblock' },
    steps: { floor: 'hard', crate: 'hard', wall: 'hard', wall2: 'hard' },
    amb: 'snow', room: 'snow', lamp: '#ffffff',
  },
};
export function themeOf(course) { return THEMES[course.theme] || THEMES.factory; }
// the footstep sound of a box's material (for the game)
export function stepSurface(course, mat) { const th = themeOf(course); return (th.steps && th.steps[mat]) || (course.theme === 'ice' ? 'snow' : 'hard'); }

// ---------- textures (drawn once) ----------
function canvasTex(draw, size = 256, repeat = true, tall = size) {      // (tall: for a picture that isn't square)
  const c = document.createElement('canvas');
  c.width = size; c.height = tall;
  const g = c.getContext('2d');
  let seed = 1;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  draw(g, size, r);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
const noise = (g, S, r, base, amt, n) => { for (let i = 0; i < n; i++) { const v = (r() - 0.5) * amt; g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`; const s = 1 + r() * 3; g.fillRect(r() * S, r() * S, s, s); } };
const TEXDRAW = {
  // [draw, metres the picture covers]
  plate: [(g, S, r) => { g.fillStyle = '#6d7175'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.2, 2500); for (let y = 0; y < S; y += 32) for (let x = (y / 32) % 2 ? 16 : 0; x < S; x += 32) { g.fillStyle = 'rgba(255,255,255,0.22)'; g.save(); g.translate(x + 8, y + 8); g.rotate(0.7); g.fillRect(-7, -2, 14, 4); g.restore(); g.fillStyle = 'rgba(0,0,0,0.25)'; g.save(); g.translate(x + 9, y + 10); g.rotate(0.7); g.fillRect(-7, -1, 14, 2); g.restore(); } g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 3; g.strokeRect(1, 1, S - 2, S - 2); }, 2],
  conc: [(g, S, r) => { g.fillStyle = '#8b8a85'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.18, 4000); for (let i = 0; i < 6; i++) { g.fillStyle = `rgba(60,55,45,${0.05 + r() * 0.08})`; g.beginPath(); g.ellipse(r() * S, r() * S, 20 + r() * 40, 10 + r() * 30, r() * 3, 0, 7); g.fill(); } g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 2; g.strokeRect(0, 0, S, S); }, 3],
  roof: [(g, S, r) => { g.fillStyle = '#5d6266'; g.fillRect(0, 0, S, S); for (let x = 0; x < S; x += 16) { g.fillStyle = x % 32 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.2)'; g.fillRect(x, 0, 8, S); } noise(g, S, r, 0, 0.12, 1500); }, 3],
  pit: [(g, S, r) => { g.fillStyle = '#2b2a28'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.2, 3000); }, 3],
  pipe: [(g, S, r) => { g.fillStyle = '#b8342a'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.15, 1500); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, S * 0.8, S, S * 0.2); }, 1],
  belt: [(g, S, r) => { g.fillStyle = '#26282b'; g.fillRect(0, 0, S, S); for (let y = 0; y < S; y += 21) { g.fillStyle = 'rgba(255,255,255,0.1)'; g.fillRect(0, y, S, 5); g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(0, y + 5, S, 3); } noise(g, S, r, 0, 0.1, 1000); }, 1.5],
  tiles: [(g, S, r) => { g.fillStyle = '#545a5e'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.15, 2000); g.strokeStyle = '#b87333'; g.lineWidth = 6; g.strokeRect(3, 3, S - 6, S - 6); g.strokeStyle = 'rgba(184,115,51,0.6)'; g.lineWidth = 3; g.beginPath(); g.moveTo(S / 2, 0); g.lineTo(S / 2, S); g.moveTo(0, S / 2); g.lineTo(S, S / 2); g.stroke(); }, 2],
  hazard: [(g, S) => { g.fillStyle = '#f2c230'; g.fillRect(0, 0, S, S); g.fillStyle = '#16161a'; for (let k = -S; k < S * 2; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 32, 0); g.lineTo(k + 32 - S, S); g.lineTo(k - S, S); g.fill(); } }, 1],
  grate: [(g, S, r) => { g.fillStyle = '#3a3d40'; g.fillRect(0, 0, S, S); g.fillStyle = '#16181a'; for (let y = 4; y < S; y += 16) for (let x = 4; x < S; x += 16) g.fillRect(x, y, 10, 10); noise(g, S, r, 0, 0.1, 600); }, 1],
  // temple
  sandtile: [(g, S, r) => { g.fillStyle = '#c9ac7c'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.16, 4000); g.strokeStyle = 'rgba(80,55,30,0.45)'; g.lineWidth = 4; for (let k = 0; k <= S; k += S / 2) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } }, 2],
  sandstone: [(g, S, r) => { g.fillStyle = '#b8955f'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.2, 5000); g.strokeStyle = 'rgba(70,45,20,0.4)'; g.lineWidth = 3; for (let y = 0; y < S; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); for (let x = (y / 64) % 2 ? 0 : 64; x < S; x += 128) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 64); g.stroke(); } } }, 3],
  carved: [(g, S, r) => { g.fillStyle = '#a8865a'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.2, 4000); g.strokeStyle = 'rgba(60,40,18,0.5)'; g.lineWidth = 4; g.strokeRect(8, 8, S - 16, S - 16); g.strokeStyle = 'rgba(60,40,18,0.35)'; g.lineWidth = 3; for (let k = 0; k < 4; k++) { const y = 50 + k * 50; g.beginPath(); for (let x = 20; x < S - 20; x += 24) { g.moveTo(x, y); g.lineTo(x + 12, y - 12); g.lineTo(x + 24, y); } g.stroke(); } g.beginPath(); g.arc(S / 2, S / 2, 30, 0, 7); g.stroke(); }, 3],
  darkrock: [(g, S, r) => { g.fillStyle = '#3a2e24'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.25, 4000); }, 3],
  bronze: [(g, S, r) => { g.fillStyle = '#7a5a30'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.18, 2000); g.strokeStyle = '#c8a050'; g.lineWidth = 6; g.strokeRect(3, 3, S - 6, S - 6); g.beginPath(); g.arc(S / 2, S / 2, S / 4, 0, 7); g.stroke(); }, 2],
  goldband: [(g, S, r) => { g.fillStyle = '#9c7a32'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.2, 1500); g.fillStyle = 'rgba(255,230,150,0.35)'; for (let x = 0; x < S; x += 32) g.fillRect(x, 0, 6, S); }, 1],
  beam: [(g, S, r) => { g.fillStyle = '#6a4a2a'; g.fillRect(0, 0, S, S); for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(40,25,10,${0.1 + r() * 0.2})`; g.lineWidth = 1 + r() * 2; g.beginPath(); const y = r() * S; g.moveTo(0, y); g.lineTo(S, y + (r() - 0.5) * 10); g.stroke(); } }, 1.5],
  planks: [(g, S, r) => { g.fillStyle = '#7a5a38'; g.fillRect(0, 0, S, S); for (let x = 0; x < S; x += 32) { g.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.12})`; g.fillRect(x, 0, 32, S); g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(x, 0, 2, S); } noise(g, S, r, 0, 0.1, 1500); }, 2],
  // the baseplate: 1 m squares (each picture covers 4 m), a bolder line every 4 m
  basegrid: [(g, S) => { g.fillStyle = '#8c9094'; g.fillRect(0, 0, S, S); g.strokeStyle = 'rgba(255,255,255,0.28)'; g.lineWidth = 2; for (let k = S / 4; k < S; k += S / 4) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } g.strokeStyle = 'rgba(30,32,36,0.55)'; g.lineWidth = 4; g.strokeRect(0, 0, S, S); }, 4],
  baseblock: [(g, S) => { g.fillStyle = '#c3c7cb'; g.fillRect(0, 0, S, S); g.strokeStyle = 'rgba(0,0,0,0.22)'; g.lineWidth = 2; for (let k = 0; k <= S; k += S / 4) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } }, 4],
  baseblue: [(g, S) => { g.fillStyle = '#5b7fae'; g.fillRect(0, 0, S, S); g.strokeStyle = 'rgba(255,255,255,0.3)'; g.lineWidth = 2; for (let k = 0; k <= S; k += S / 4) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } }, 4],
  baseorange: [(g, S) => { g.fillStyle = '#d98a3a'; g.fillRect(0, 0, S, S); g.strokeStyle = 'rgba(0,0,0,0.3)'; g.lineWidth = 2; for (let k = 0; k <= S; k += S / 4) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } }, 4],
  // ice
  snowstone: [(g, S, r) => { g.fillStyle = '#c9d2da'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.12, 3000); g.strokeStyle = 'rgba(80,95,110,0.35)'; g.lineWidth = 3; for (let k = 0; k <= S; k += S / 2) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, S); g.moveTo(0, k); g.lineTo(S, k); g.stroke(); } for (let i = 0; i < 14; i++) { g.fillStyle = 'rgba(255,255,255,0.5)'; g.beginPath(); g.ellipse(r() * S, r() * S, 10 + r() * 30, 6 + r() * 14, r() * 3, 0, 7); g.fill(); } }, 2],
  icewall: [(g, S, r) => { g.fillStyle = '#8fb9d6'; g.fillRect(0, 0, S, S); for (let i = 0; i < 30; i++) { g.strokeStyle = `rgba(255,255,255,${0.15 + r() * 0.25})`; g.lineWidth = 1 + r() * 3; g.beginPath(); const x = r() * S; g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 60, S); g.stroke(); } noise(g, S, r, 0, 0.12, 1500); }, 3],
  rock: [(g, S, r) => { g.fillStyle = '#6b7078'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.25, 5000); for (let i = 0; i < 10; i++) { g.strokeStyle = 'rgba(30,30,40,0.35)'; g.lineWidth = 2; g.beginPath(); let x = r() * S, y = r() * S; g.moveTo(x, y); for (let k = 0; k < 5; k++) { x += (r() - 0.5) * 50; y += r() * 30; g.lineTo(x, y); } g.stroke(); } }, 3],
  darkice: [(g, S, r) => { g.fillStyle = '#2c4250'; g.fillRect(0, 0, S, S); noise(g, S, r, 0, 0.2, 2000); }, 3],
  redwhite: [(g, S) => { g.fillStyle = '#f2f2f2'; g.fillRect(0, 0, S, S); g.fillStyle = '#c8282a'; for (let x = 0; x < S; x += 64) g.fillRect(x, 0, 32, S); }, 1],
};
const texCache = new Map();
function tex(name) {
  if (name === 'brick') return [makeTexture('brick', '#7a4a3a', null, 3), 2.4];
  if (name === 'crate') return [makeTexture('crate', '#9a7a4a', null, 5), 1.4];
  if (!texCache.has(name)) { const d = TEXDRAW[name] || TEXDRAW.conc; texCache.set(name, [canvasTex(d[0]), d[1]]); }
  return texCache.get(name);
}
const stripeTex = () => {
  if (!texCache.has('_stripe')) texCache.set('_stripe', canvasTex((g, S) => { g.clearRect(0, 0, S, S); g.fillStyle = 'rgba(242,194,48,0.9)'; for (let k = -S; k < S * 2; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 32, 0); g.lineTo(k + 32 - S, S); g.lineTo(k - S, S); g.fill(); } }));
  return texCache.get('_stripe');
};

// ---------- boxes → meshes ----------
class Acc {
  constructor() { this.p = []; this.n = []; this.u = []; this.i = []; }
  quad(a, b, c, d, n, ua) {
    const k = this.p.length / 3;
    for (const v of [a, b, c, d]) this.p.push(v[0], v[1], v[2]);
    for (let j = 0; j < 4; j++) this.n.push(n[0], n[1], n[2]);
    this.u.push(...ua);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // a box with its texture laid in world metres (S = metres the picture covers)
  box(b, S, bottom = false) {
    const { x0, y0, z0, x1, y1, z1 } = b;
    const U = (v) => v / S;
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], [U(x0), U(z1), U(x1), U(z1), U(x1), U(z0), U(x0), U(z0)]);
    if (bottom) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], [U(x0), U(z0), U(x1), U(z0), U(x1), U(z1), U(x0), U(z1)]);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [U(x0), U(y0), U(x1), U(y0), U(x1), U(y1), U(x0), U(y1)]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [U(-x1), U(y0), U(-x0), U(y0), U(-x0), U(y1), U(-x1), U(y1)]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], [U(-z1), U(y0), U(-z0), U(y0), U(-z0), U(y1), U(-z1), U(y1)]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], [U(z0), U(y0), U(z1), U(y0), U(z1), U(y1), U(z0), U(y1)]);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    return g;
  }
}

// ---------- the scene ----------
// returns { group, fog, far, sun, traps: [{ update(t, warn, dt) }], buttons: [{ set(state, k) }], setGate(open 0…1), update(dt, time, cam), mats }
export function buildCourseScene(course, renderer, G) {
  const th = themeOf(course);
  const group = new THREE.Group();
  const shadows = G.shadows !== 'off';
  const lambert = G.textures === 'low';
  const M = (opts) => (lambert ? new THREE.MeshLambertMaterial((({ metalness, roughness, ...o }) => o)(opts)) : new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0.05, ...opts }));
  const mats = {}, scales = {};
  const matFor = (key) => {
    if (!mats[key]) {
      const [t, S] = tex(th.mats[key] || th.mats.wall2);
      const m = M({ map: key === 'belt' ? t.clone() : t, ...(key === 'grate' || key === 'tiles' || key === 'floor' && course.theme === 'factory' ? { metalness: 0.35, roughness: 0.6 } : {}) });
      if (key === 'belt') m.map.needsUpdate = true;
      mats[key] = m; scales[key] = S;
    }
    return mats[key];
  };
  const own = [];
  const add = (o, cast = true, recv = true) => { o.castShadow = shadows && cast; o.receiveShadow = shadows && recv; group.add(o); own.push(o); return o; };

  // the static boxes, one mesh per material
  const accs = {};
  for (const b of course.boxes) {
    if (!b.mat) continue;
    matFor(b.mat);
    const a = accs[b.mat] || (accs[b.mat] = new Acc());
    a.box(b, scales[b.mat], b.mat === 'ceil' || b.mat === 'pipe' || b.mat === 'grate');
  }
  for (const [k, a] of Object.entries(accs)) add(new THREE.Mesh(a.geometry(), mats[k]));

  // the ground far below and round about, and the sky
  const ground = add(new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), M({ color: th.ground })), false, true);
  ground.rotation.x = -Math.PI / 2; ground.position.set(course.L / 2, course.floorMin - 0.6, 0);
  const far = Math.max(80, Math.min(300, G.viewDistance || 160));
  const fog = new THREE.Fog(th.fog, far * 0.35, far);
  const skyC = document.createElement('canvas'); skyC.width = 2; skyC.height = 128;
  { const g = skyC.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, th.sky[0]); gr.addColorStop(0.55, th.sky[1]); gr.addColorStop(1, th.fog); g.fillStyle = gr; g.fillRect(0, 0, 2, 128); }
  const skyT = new THREE.CanvasTexture(skyC); skyT.colorSpace = THREE.SRGBColorSpace;
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), new THREE.MeshBasicMaterial({ map: skyT, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.renderOrder = -1;
  group.add(sky);

  // light: the sky, and a sun whose shadow box follows the camera
  const hemi = new THREE.HemisphereLight(th.hemi[0], th.hemi[1], th.hemiI);
  group.add(hemi);
  group.add(new THREE.AmbientLight('#ffffff', 0.22));
  const sun = new THREE.DirectionalLight(th.sun, th.sunI);
  sun.userData.dir = new THREE.Vector3(-0.35, 0.85, 0.4).normalize();
  sun.position.copy(sun.userData.dir).multiplyScalar(80);
  if (shadows) {
    sun.castShadow = true;
    const s = G.shadows === 'low' ? 1024 : G.shadows === 'medium' ? 2048 : 4096;
    sun.shadow.mapSize.set(s, s);
    const cam = sun.shadow.camera; cam.left = -45; cam.right = 45; cam.top = 45; cam.bottom = -45; cam.near = 1; cam.far = 220;
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
  }
  group.add(sun); group.add(sun.target);

  // lamps under the roofs
  const lampMat = new THREE.MeshBasicMaterial({ color: th.lamp });
  for (const l of course.lamps) { const m = add(new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.5), lampMat), false, false); m.position.set(l.x, l.y - 0.04, l.z); }

  // warning stripes over the danger zones (faint)
  const stripeMat = new THREE.MeshBasicMaterial({ map: stripeTex(), transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const s of course.stripes) {
    if (s.ring) {
      const rr = (s.x1 - s.x0) / 2, g = new THREE.RingGeometry(rr - 0.3, rr, 48);
      const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rr * 1.6, uv.getY(i) * rr * 1.6);
      const m = add(new THREE.Mesh(g, stripeMat), false, false);
      m.rotation.x = -Math.PI / 2; m.position.set((s.x0 + s.x1) / 2, s.y + 0.012, (s.z0 + s.z1) / 2);
      continue;
    }
    const w = s.x1 - s.x0, d = s.z1 - s.z0;
    const g = new THREE.PlaneGeometry(w, d);
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 1.2, uv.getY(i) * d / 1.2);
    const m = add(new THREE.Mesh(g, stripeMat), false, false);
    m.rotation.x = -Math.PI / 2; m.position.set((s.x0 + s.x1) / 2, s.y + 0.012, (s.z0 + s.z1) / 2);
  }

  // ---------- decorations ----------
  const metal = M({ color: '#4a4f55', metalness: 0.6, roughness: 0.45 });
  const dark = M({ color: '#1d1e21' });
  const rail = M({ color: course.theme === 'factory' ? '#d4a52a' : course.theme === 'temple' ? '#6a4a2a' : '#7a5a3a', metalness: course.theme === 'factory' ? 0.4 : 0 });
  const spikeMat = M({ color: course.theme === 'ice' ? '#cfe8f8' : '#8a8d90', metalness: 0.7, roughness: 0.3 });
  const cone = new THREE.ConeGeometry(1, 1, 6); cone.translate(0, 0.5, 0);
  const spikeField = (x0, x1, z0, z1, y, h, gap = 0.5) => {
    const pts = [];
    for (let x = x0 + gap / 2; x < x1; x += gap) for (let z = z0 + gap / 2; z < z1; z += gap) pts.push([x + (Math.random() - 0.5) * 0.1, z + (Math.random() - 0.5) * 0.1]);
    const m = new THREE.InstancedMesh(cone, spikeMat, pts.length);
    const o = new THREE.Object3D();
    pts.forEach(([x, z], k) => { o.position.set(x, y, z); o.scale.set(0.07, h * (0.8 + Math.random() * 0.4), 0.07); o.updateMatrix(); m.setMatrixAt(k, o.matrix); });
    return m;
  };
  for (const d of course.deco) {
    if (d.k === 'spikebed') add(spikeField(d.x0, d.x1, d.z0, d.z1, d.y, 1.1, 0.55), false, true);
    else if (d.k === 'walkway') {
      // a clear glass pane along the walkway's edge (no posts or rails, so the Killer sees the course), with a faint
      // top edge to show where it is
      const pane = (h, y, opacity) => {
        const m = add(new THREE.Mesh(new THREE.BoxGeometry(d.x1 - d.x0, h, 0.02), new THREE.MeshBasicMaterial({ color: '#d6f0ff', transparent: true, opacity, depthWrite: false })), false, false);
        m.position.set((d.x0 + d.x1) / 2, d.y + y, d.z1 - 0.06);
      };
      pane(1.0, 0.5, 0.06);
      pane(0.025, 1.01, 0.35);
      // girders holding it up
      for (let x = d.x0 + 6; x < d.x1; x += 12) { const g = add(new THREE.Mesh(new THREE.BoxGeometry(0.3, 8, 0.3), metal)); g.position.set(x, d.y - 4.4, d.z1 - 0.3); }
    } else if (d.k === 'ladder') {
      for (const s of [-0.45, 0.45]) { const r = add(new THREE.Mesh(new THREE.BoxGeometry(0.07, d.y1 - d.y0 + 0.9, 0.07), rail)); r.position.set(d.x - 0.12, (d.y0 + d.y1) / 2 + 0.45, d.z + s); }
      for (let y = d.y0 + 0.3; y < d.y1 + 0.6; y += 0.32) { const r = add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.9), rail)); r.position.set(d.x - 0.12, y, d.z); }
    } else if (d.k === 'beam') {
      const b = add(new THREE.Mesh(new THREE.BoxGeometry(d.x1 - d.x0, 0.5, 0.5), course.theme === 'factory' ? metal : matFor('pipe'))); b.position.set((d.x0 + d.x1) / 2, d.y, 0);
      for (const x of [d.x0, d.x1]) for (const z of [-4.3, 4.3]) { const p = add(new THREE.Mesh(new THREE.BoxGeometry(0.5, d.y + 1, 0.5), matFor('wall2'))); p.position.set(x, d.y / 2 - 0.5, z); }
    } else if (d.k === 'post') {
      const p = add(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, d.h, 8), matFor('pipe'))); p.position.set(d.x, d.y + d.h / 2, d.z);
    } else if (d.k === 'pillar') {
      const p = add(new THREE.Mesh(new THREE.BoxGeometry(d.w, d.y1 - d.y0, 1.2), matFor('wall2'))); p.position.set(d.x, (d.y0 + d.y1) / 2, d.z);
    } else if (d.k === 'pressframe') {
      for (const z of [-4.9, 4.9]) for (const x of [d.x0 - 0.3, d.x1 + 0.3]) { const p = add(new THREE.Mesh(new THREE.BoxGeometry(0.6, 6.5, 0.6), metal)); p.position.set(x, d.y + 3.2, z); }
      for (const z of [-4.9, 4.9]) { const b = add(new THREE.Mesh(new THREE.BoxGeometry(d.x1 - d.x0 + 1.2, 0.7, 0.6), metal)); b.position.set((d.x0 + d.x1) / 2, d.y + 6.1, z); }
      const top = add(new THREE.Mesh(new THREE.BoxGeometry(d.x1 - d.x0, 0.6, 10.4), metal)); top.position.set((d.x0 + d.x1) / 2, d.y + 6.5, 0);
      for (const z of [-2, 2]) { const ram = add(new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 1.6, 10), M({ color: '#c8ccd0', metalness: 0.8, roughness: 0.25 }))); ram.position.set((d.x0 + d.x1) / 2, d.y + 5.6, z); ram.userData.ram = true; }
    } else if (d.k === 'mark') {
      const m = add(new THREE.Mesh(new THREE.RingGeometry(d.s * 0.35, d.s * 0.5, 4), new THREE.MeshBasicMaterial({ color: '#1a1a1a', transparent: true, opacity: 0.35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 })), false, false);
      m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI / 4; m.position.set(d.x, d.y + 0.015, d.z);
    } else if (d.k === 'finish') {
      const fc = canvasTex((g, S) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 16; x++) { g.fillStyle = (x + y) % 2 ? '#111' : '#f4f4f4'; g.fillRect(x * S / 16, y * S / 4, S / 16, S / 4); } }, 256, false);
      const line = add(new THREE.Mesh(new THREE.PlaneGeometry(0.8, 8), new THREE.MeshBasicMaterial({ map: fc, polygonOffset: true, polygonOffsetFactor: -2 })), false, false);
      line.rotation.x = -Math.PI / 2; line.rotation.z = Math.PI / 2; line.position.set(d.x, d.y + 0.013, 0);
      const ban = add(new THREE.Mesh(new THREE.PlaneGeometry(8, 0.9), new THREE.MeshBasicMaterial({ map: fc, side: THREE.DoubleSide })), false, false);
      ban.rotation.y = Math.PI / 2; ban.position.set(d.x, d.y + 3.6, 0);
    } else if (d.k === 'arch') {
      const am = matFor('trim');
      for (const z of [-4.3, 4.3]) { const p = add(new THREE.Mesh(new THREE.BoxGeometry(0.7, d.H + 0.6, 0.7), am)); p.position.set(d.x, d.y + (d.H + 0.6) / 2, z); }
      const l = add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.6, 9.3), am)); l.position.set(d.x, d.y + d.H + 0.3, 0);
    }
  }
  // scenery round the course (out of reach)
  scenery(course, add, M, th);

  // ---------- the traps ----------
  const traps = course.traps.map((tr, i) => buildTrap(tr, i, course, { add, M, matFor, metal, dark, spikeField, cone, spikeMat, mats, th }));

  // ---------- the Killer's buttons ----------
  const buttons = course.traps.map((tr) => {
    const g = new THREE.Group();
    g.position.set(tr.btn.x, tr.btn.y - 1.05, tr.btn.z - 0.15);
    const ped = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.95, 0.4), metal); ped.position.y = 0.48; g.add(ped);
    const capM = new THREE.MeshStandardMaterial({ color: '#7a1010', emissive: '#ff2010', emissiveIntensity: 0.15, roughness: 0.4 });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.12, 16), capM); cap.position.y = 1.0; g.add(cap);
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.05, 16), dark); ring.position.y = 0.95; g.add(ring);
    // its sign: the trap's name, readable from the walkway and from the course. The picture has the board's own shape (4 : 1): a
    // square one was squeezed onto it, with the name in its top quarter and the rest black
    const sc = canvasTex((cg, S) => {
      const h = S / 4, name = String(tr.name || TRAPS[tr.type].name).replace(/^the /i, '').toUpperCase().slice(0, 18);
      cg.fillStyle = '#16171a'; cg.fillRect(0, 0, S, h); cg.strokeStyle = '#f2c230'; cg.lineWidth = 10; cg.strokeRect(5, 5, S - 10, h - 10);
      cg.fillStyle = '#fff'; cg.textAlign = 'center'; cg.textBaseline = 'middle';
      let px = 66; do cg.font = `bold ${px}px "Chakra Petch", Arial, sans-serif`; while (cg.measureText(name).width > S - 56 && (px -= 2) > 20);
      cg.fillText(name, S / 2, h / 2 + 3);
    }, 512, false, 128);
    const board = new THREE.BoxGeometry(1.2, 0.3, 0.03), uv = board.attributes.uv;
    for (let i = 0; i < 16; i++) uv.setXY(i, 0.5, 0.02);       // (its narrow edges take the colour of the frame)
    const sign = new THREE.Mesh(board, new THREE.MeshBasicMaterial({ map: sc }));
    sign.position.set(0, 1.55, 0.05); g.add(sign);
    g.traverse(o => { if (o.isMesh) o.castShadow = shadows; });
    group.add(g); own.push(g);
    return {
      group: g,
      // state 0 recharging, 1 ready, 2 ready and a runner is near its trap (lit up); k: 0…1 recharge
      set(state, k, time) {
        capM.color.set(state === 0 ? '#3a3a3a' : '#a01010');
        capM.emissive.set(state === 0 ? '#202020' : '#ff2010');
        capM.emissiveIntensity = state === 2 ? 1.6 + Math.sin(time * 12) * 0.8 : state === 1 ? 0.35 : 0.05 + k * 0.1;
        cap.position.y = 1.0 - (state === 0 && k < 0.05 ? 0.05 : 0);
      },
    };
  });

  // ---------- the start gate (bars that slide up into the lintel at GO) ----------
  let gate = null;
  if (course.gate) {
    const c = course.gate, gm = matFor('trim');
    gate = new THREE.Group();
    const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, c.y1 - c.y0, 0.12), metal, 18);
    const o = new THREE.Object3D();
    for (let k = 0; k < 18; k++) { o.position.set((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, c.z0 + 0.22 + k * (c.z1 - c.z0 - 0.44) / 17); o.updateMatrix(); bars.setMatrixAt(k, o.matrix); }
    gate.add(bars);
    for (const yy of [c.y0 + 1, c.y0 + 2.6]) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, c.z1 - c.z0), gm); b.position.set((c.x0 + c.x1) / 2, yy, (c.z0 + c.z1) / 2); gate.add(b); }
    add(gate);
  }
  let gateK = 0;

  // ---------- snow (the ice course only) ----------
  let snow = null;
  if (th.snow && G.effects !== 'low') {
    const n = G.effects === 'high' ? 2200 : 1100, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = (Math.random() - 0.5) * 60; pos[i * 3 + 1] = Math.random() * 30; pos[i * 3 + 2] = (Math.random() - 0.5) * 60; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const flake = canvasTex((cg, S) => { const gr = cg.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); cg.fillStyle = gr; cg.fillRect(0, 0, S, S); }, 32, false);
    snow = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.09, map: flake, transparent: true, depthWrite: false, opacity: 0.9 }));
    snow.frustumCulled = false;
    group.add(snow);
  }

  return {
    group, fog, far, sun, traps, buttons, mats,
    setGate(open, dt) {
      gateK += ((open ? 1 : 0) - gateK) * Math.min(1, dt * 3);
      if (gate) { gate.position.y = gateK * 3.9; gate.visible = gateK < 0.99; }
    },
    update(dt, time, cam) {
      sky.position.copy(cam.position);
      if (sun.castShadow) {
        const c = cam.position;
        sun.target.position.set(Math.round(c.x / 4) * 4, Math.round(c.y / 4) * 4, Math.round(c.z / 4) * 4);
        sun.position.copy(sun.target.position).addScaledVector(sun.userData.dir, 100);
      }
      if (snow) {
        const p = snow.geometry.attributes.position, a = p.array;
        for (let i = 0; i < p.count; i++) {
          a[i * 3 + 1] -= dt * (1.2 + (i % 7) * 0.12); a[i * 3] += Math.sin(time * 0.7 + i) * dt * 0.4;
          if (a[i * 3 + 1] < 0) a[i * 3 + 1] += 30;
        }
        p.needsUpdate = true;
        snow.position.set(Math.round(cam.position.x / 30) * 30, cam.position.y - 12, Math.round(cam.position.z / 30) * 30);
      }
    },
    dispose() {
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      for (const m of Object.values(mats)) if (m.map && m.map !== tex(th.mats.belt)[0]) { /* textures are shared */ }
    },
  };
}

// things far off round the course: chimneys and tanks, dunes and ruins, snowy peaks (out of reach)
function scenery(course, add, M, th) {
  if (course.theme === 'base') return;
  let seed = 9;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const L = course.L;
  if (course.theme === 'factory') {
    const brick = M({ color: '#6a4034' }), steel = M({ color: '#7b8288', metalness: 0.5, roughness: 0.5 }), shed = M({ color: '#5b646c' });
    for (let x = -10; x < L + 20; x += 28 + r() * 20) {
      const side = r() < 0.5 ? 1 : -1, z = side > 0 ? 18 + r() * 40 : -22 - r() * 40;
      const k = r();
      if (k < 0.3) { const c = add(new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2, 34 + r() * 20, 12), brick)); c.position.set(x, 12, z); }
      else if (k < 0.6) { const t = add(new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 12, 18), steel)); t.position.set(x, 4, z); }
      else { const w = 14 + r() * 16, h = 8 + r() * 12; const s = add(new THREE.Mesh(new THREE.BoxGeometry(w, h, 12 + r() * 10), shed)); s.position.set(x, h / 2 - 1, z); }
    }
  } else if (course.theme === 'temple') {
    const stone = M({ color: '#b08c5a' }), dune = M({ color: '#d2b07a' });
    for (let x = -10; x < L + 20; x += 30 + r() * 20) {
      const side = r() < 0.5 ? 1 : -1, z = side > 0 ? 20 + r() * 40 : -24 - r() * 40, k = r();
      if (k < 0.45) { const h = 8 + r() * 16; const c = add(new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.3, h, 10), stone)); c.position.set(x, h / 2 - 1, z); }
      else if (k < 0.7) { const p = add(new THREE.Mesh(new THREE.ConeGeometry(14 + r() * 10, 16 + r() * 12, 4), stone)); p.position.set(x, 6, z); p.rotation.y = Math.PI / 4; }
      else { const d = add(new THREE.Mesh(new THREE.SphereGeometry(16, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), dune)); d.position.set(x, -1, z); d.scale.y = 0.35; }
    }
  } else {
    const rock = M({ color: '#7a828c' }), snowM = M({ color: '#f2f6fa' }), pine = M({ color: '#2f4a3a' });
    for (let x = -30; x < L + 40; x += 40 + r() * 30) {
      const side = r() < 0.5 ? 1 : -1, z = side > 0 ? 40 + r() * 50 : -45 - r() * 50, h = 30 + r() * 40;
      const m = add(new THREE.Mesh(new THREE.ConeGeometry(20 + r() * 15, h, 7), rock)); m.position.set(x, h / 2 - 4, z);
      const cap = add(new THREE.Mesh(new THREE.ConeGeometry(9, h * 0.35, 7), snowM)); cap.position.set(x, h - 4 - h * 0.17, z);
    }
    for (let x = -10; x < L + 10; x += 9 + r() * 10) {
      const side = r() < 0.5 ? 1 : -1, z = side > 0 ? 9 + r() * 25 : -12 - r() * 25;
      const t = add(new THREE.Mesh(new THREE.ConeGeometry(1.6, 6, 7), pine)); t.position.set(x, 2, z);
    }
  }
  void th;
}

// ---------- each trap's moving parts ----------
function buildTrap(tr, i, course, K) {
  const T = TRAPS[tr.type], g = new THREE.Group();
  K.add(g, true, true);
  const { M, metal, dark } = K;
  const steel = M({ color: course.theme === 'temple' ? '#8a6a3a' : '#9aa0a6', metalness: 0.7, roughness: 0.35 });
  const theme = course.theme;
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const glow = (color, op = 0.85) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false });
  let upd = () => {};
  const zc = ((tr.z0 ?? -4) + (tr.z1 ?? 4)) / 2;

  switch (tr.type) {
    case 'pit': {
      const w = (tr.z1 - tr.z0) / 2, len = tr.x1 - tr.x0, pm = K.matFor('floor'), hm = K.matFor('trim');
      const mk = (hinge, dir) => {
        const p = new THREE.Group(); p.position.set((tr.x0 + tr.x1) / 2, tr.y - 0.1, hinge); g.add(p);
        const m = new THREE.Mesh(new THREE.BoxGeometry(len - 0.04, 0.2, w - 0.03), pm); m.position.z = dir * w / 2; m.castShadow = m.receiveShadow = true; p.add(m);
        const e = new THREE.Mesh(new THREE.BoxGeometry(len - 0.04, 0.21, 0.12), hm); e.position.z = dir * (w - 0.08); p.add(e);
        for (const ex of [-len / 2 + 0.1, len / 2 - 0.1]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.21, w - 0.03), hm); s.position.set(ex, 0, dir * w / 2); p.add(s); }
        return p;
      };
      const a = mk(tr.z0, 1), b = mk(tr.z1, -1);
      upd = (t) => { const k = T.open(t) * 1.45; a.rotation.x = k; b.rotation.x = -k; };
      break;
    }
    case 'spikes': {
      const f = K.spikeField(tr.x0, tr.x1, tr.z0, tr.z1, 0, tr.hgt || 1, 0.42);
      g.add(f);
      upd = (t) => { const u = T.up(t); g.position.y = tr.y - (tr.hgt || 1) * 1.05 + u * (tr.hgt || 1) * 1.05; g.visible = u > 0.001; };
      break;
    }
    case 'wallspikes': {
      const sets = [];
      for (const [a, b, side] of tr.blocks) {
        const s = new THREE.Group();
        const n = Math.max(1, Math.floor((b - a) / 0.45));
        const shaft = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, tr.reach, 5), K.spikeMat, n * 5);
        const tip = new THREE.InstancedMesh(K.cone, K.spikeMat, n * 5);
        const o = new THREE.Object3D();
        let k = 0;
        for (let xi = 0; xi < n; xi++) for (let yi = 0; yi < 5; yi++) {
          const x = a + (xi + 0.5) * (b - a) / n, y = tr.y + 0.25 + yi * 0.45;
          o.position.set(x, y, -side * tr.reach / 2); o.rotation.set(Math.PI / 2, 0, 0); o.scale.set(1, 1, 1); o.updateMatrix(); shaft.setMatrixAt(k, o.matrix);
          o.position.set(x, y, -side * tr.reach); o.rotation.set(-side * Math.PI / 2, 0, 0); o.scale.set(0.07, 0.3, 0.07); o.updateMatrix(); tip.setMatrixAt(k, o.matrix);
          k++;
        }
        s.add(shaft, tip);
        g.add(s);
        sets.push([s, side]);
      }
      upd = (t) => { const e = T.ext(t) * tr.reach; for (const [s, side] of sets) { s.position.z = side > 0 ? tr.z1 + tr.reach - e : tr.z0 - tr.reach + e; s.visible = e > 0.02; } };
      break;
    }
    case 'press': {
      const m = new THREE.Mesh(unit, steel); m.scale.set(tr.x1 - tr.x0, 0.8, tr.z1 - tr.z0); g.add(m);
      const edge = new THREE.Mesh(unit, K.matFor('trim')); edge.scale.set(tr.x1 - tr.x0 + 0.02, 0.18, tr.z1 - tr.z0 + 0.02); g.add(edge);
      m.castShadow = true;
      upd = (t) => { const b = T.bottom(tr, t); m.position.set((tr.x0 + tr.x1) / 2, b + 0.4, zc); edge.position.set(m.position.x, b + 0.09, zc); };
      break;
    }
    case 'walls': {
      const wm = theme === 'factory' ? K.matFor('wall2') : K.matFor('wall');
      const A = new THREE.Mesh(unit, wm), B = new THREE.Mesh(unit, wm), H = tr.H || 4;
      const sA = new THREE.Mesh(unit, K.matFor('trim')), sB = new THREE.Mesh(unit, K.matFor('trim'));
      g.add(A, B, sA, sB);
      upd = (t) => {
        const [a, b] = T.faces(tr, t), x = (tr.x0 + tr.x1) / 2, L = tr.x1 - tr.x0;
        const da = a - (tr.z0 - 1.5), db = tr.z1 + 1.5 - b;
        A.scale.set(L, H, da); A.position.set(x, tr.y + H / 2, tr.z0 - 1.5 + da / 2);
        B.scale.set(L, H, db); B.position.set(x, tr.y + H / 2, b + db / 2);
        sA.scale.set(L, 0.3, 0.04); sA.position.set(x, tr.y + 1.4, a + 0.02);
        sB.scale.set(L, 0.3, 0.04); sB.position.set(x, tr.y + 1.4, b - 0.02);
      };
      break;
    }
    case 'blade': {
      const parts = tr.blades.map(() => {
        const p = new THREE.Group(); g.add(p);
        const L = tr.L || 5;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.12, L, 0.12), metal); arm.position.y = -L / 2; p.add(arm);
        const blade = new THREE.Mesh(new THREE.CircleGeometry(0.8, 20, Math.PI, Math.PI), new THREE.MeshStandardMaterial({ color: '#c8ccd0', metalness: 0.85, roughness: 0.25, side: THREE.DoubleSide }));
        blade.position.y = -L + 0.35; blade.scale.set(1, 0.9, 1); blade.castShadow = true; p.add(blade);
        return p;
      });
      upd = (t) => tr.blades.forEach((x, k) => { const p = parts[k]; p.position.set(x, tr.y + (tr.pivot || 6), zc); p.rotation.x = -T.angle(tr, k, t); });
      break;
    }
    case 'spinbar': {
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, 0.6, 14), metal); hub.position.set(tr.cx, tr.y + 0.3, tr.cz); g.add(hub);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(tr.len * 2, 0.2, 0.2), K.matFor('trim')); g.add(bar);
      upd = (t) => { const r = T.rise(t); bar.position.set(tr.cx, tr.y + (tr.hgt || 0.45) * r - (1 - r) * 0.4, tr.cz); bar.rotation.y = -T.ang(tr, t); bar.visible = r > 0.02; };
      break;
    }
    case 'boulder': {
      const rad = tr.rad || 2;
      const rockM = theme === 'ice' ? M({ color: '#eef4fa', roughness: 0.9 }) : M({ map: K.matFor('wall2').map, color: '#c8b8a0', roughness: 0.95 });
      const ball = new THREE.Mesh(new THREE.IcosahedronGeometry(rad, 2), rockM); ball.castShadow = true; g.add(ball);
      upd = (t) => { const tt = t < 0 ? -1 : t; const [x, y, z] = T.centre(tr, tt); ball.position.set(x, y, z); ball.rotation.z = (tr.x1 - x) / rad; ball.visible = t < 0 || x > tr.x0 - rad * 2.5; };
      break;
    }
    case 'fire': {
      const flame = glow('#ff7a20', 0.8), core = glow('#ffd070', 0.9);
      const rows = tr.rows.map((x) => {
        const rg = new THREE.Group(); g.add(rg);
        for (let z = tr.z0 + 0.6; z < tr.z1; z += 1.1) {
          const n = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 8), dark); n.position.set(x, tr.y + 0.04, z); g.add(n);
          const f = new THREE.Mesh(K.cone, flame); f.position.set(x, tr.y, z); f.scale.set(0.45, 1, 0.45); rg.add(f);
          const c = new THREE.Mesh(K.cone, core); c.position.set(x, tr.y, z); c.scale.set(0.2, 0.6, 0.2); rg.add(c);
        }
        return rg;
      });
      upd = (t, w, dt, time) => rows.forEach((rg, k) => { const v = T.row(k, t); rg.visible = v > 0.02 || w > 0; rg.children.forEach((f, j) => { const fl = 0.85 + 0.3 * Math.sin(time * 40 + j * 1.7 + k); f.scale.y = (v > 0.02 ? v * 3.1 * fl : 0.25 * w) * (j % 2 ? 0.6 : 1); }); });
      break;
    }
    case 'lasers': {
      const beamM = glow('#ff2030', 0.9), beams = [];
      for (const b of tr.beams) for (const h of b.h2 ? [b.h, b.h2] : [b.h]) {
        for (const z of [tr.z0 - 0.15, tr.z1 + 0.15]) { const e = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), dark); e.position.set(b.x, tr.y + h, z); g.add(e); }
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, tr.z1 - tr.z0, 6), beamM); m.rotation.x = Math.PI / 2; m.position.set(b.x, tr.y + h, zc); g.add(m);
        beams.push(m);
      }
      upd = (t, w, dt, time) => { const on = T.on(t); for (const m of beams) m.visible = on || (w > 0 && Math.sin(time * 60) > 0); };
      break;
    }
    case 'conveyor': {
      const m = K.mats.belt;
      upd = (t, w, dt) => { if (m && m.map) m.map.offset.y -= T.run(t) * tr.vz * dt / 1.5; };
      break;
    }
    case 'fans': {
      const fans = [];
      for (let x = tr.x0 + 2.5; x < tr.x1 - 1; x += 5) {
        const f = new THREE.Group(); f.position.set(x, tr.y + 1.6, tr.z0 - 0.1); g.add(f);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 8, 24), metal); f.add(ring);
        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 10), dark); hub.rotation.x = Math.PI / 2; f.add(hub);
        const blades = new THREE.Group(); f.add(blades);
        for (let k = 0; k < 4; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.0, 0.04), steel); b.position.y = 0.55; const h = new THREE.Group(); h.rotation.z = k * Math.PI / 2; h.add(b); blades.add(h); }
        fans.push(blades);
      }
      upd = (t, w, dt) => { const k = T.run(t); for (const b of fans) b.rotation.z += dt * (0.4 + k * 28); };
      break;
    }
    case 'flippers': {
      const pm = K.matFor('floor'), hm = K.matFor('trim');
      const plates = tr.plates.map(([a, b]) => {
        const p = new THREE.Group(); p.position.set((a + b) / 2, tr.y - 0.15, zc); g.add(p);
        const m = new THREE.Mesh(new THREE.BoxGeometry(b - a - 0.05, 0.3, tr.z1 - tr.z0 - 0.05), pm); m.castShadow = m.receiveShadow = true; p.add(m);
        for (const ez of [-(tr.z1 - tr.z0) / 2 + 0.15, (tr.z1 - tr.z0) / 2 - 0.15]) { const s = new THREE.Mesh(new THREE.BoxGeometry(b - a - 0.04, 0.31, 0.3), hm); s.position.z = ez; p.add(s); }
        for (const ex of [-(b - a) / 2 + 0.12, (b - a) / 2 - 0.12]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.31, tr.z1 - tr.z0 - 0.05), hm); s.position.x = ex; p.add(s); }
        return p;
      });
      upd = (t) => { const a = T.ang(t); for (const p of plates) p.rotation.x = a; };
      break;
    }
    case 'bridge': {
      const n = T.n(tr), w = (tr.x1 - tr.x0) / n, wood = M({ map: K.matFor('pipe').map, color: theme === 'ice' ? '#c8d8e8' : '#c0a080' });
      const planks = [];
      for (let k = 0; k < n; k++) { const m = new THREE.Mesh(new THREE.BoxGeometry(w - 0.06, 0.12, tr.z1 - tr.z0 - 0.1), wood); m.castShadow = m.receiveShadow = true; g.add(m); planks.push(m); }
      for (const z of [tr.z0 + 0.05, tr.z1 - 0.05]) { const rope = new THREE.Mesh(new THREE.BoxGeometry(tr.x1 - tr.x0, 0.05, 0.05), M({ color: '#6a5a3a' })); rope.position.set((tr.x0 + tr.x1) / 2, tr.y + 1, z); g.add(rope); }
      upd = (t) => planks.forEach((m, k) => {
        const tb = 0.035 * Math.abs(k - (n - 1) / 2), x = tr.x0 + (k + 0.5) * w;
        if (t >= tb && t < 4.5) { const d = t - tb; m.position.set(x, tr.y - 0.06 - 10 * d * d, zc); m.rotation.set(d * (k % 2 ? 2 : -2.4), 0, d * 1.3); m.visible = d < 1.3; }
        else if (t >= 4.5 && t < 4.8) { m.visible = true; m.rotation.set(0, 0, 0); m.position.set(x, tr.y - 0.06 - (4.8 - t) * 3, zc); }
        else { m.visible = true; m.rotation.set(0, 0, 0); m.position.set(x, tr.y - 0.06, zc); }
      });
      break;
    }
    case 'crates': {
      const st = tr.style || 'crate';
      const cm = st === 'rock' ? M({ map: K.matFor('wall2').map, color: '#b09878' }) : st === 'icicle' ? M({ color: '#d8f0ff', roughness: 0.2, metalness: 0.1, transparent: true, opacity: 0.9 }) : M({ map: K.matFor('crate').map });
      const items = tr.drops.map((d) => {
        let m;
        if (st === 'rock') m = new THREE.Mesh(new THREE.DodecahedronGeometry(d.s * 0.6, 0), cm);
        else if (st === 'icicle') { m = new THREE.Mesh(new THREE.ConeGeometry(d.s * 0.35, d.s * 2.2, 7), cm); m.rotation.x = Math.PI; }
        else m = new THREE.Mesh(new THREE.BoxGeometry(d.s, d.s, d.s), cm);
        m.castShadow = true; g.add(m);
        return m;
      });
      upd = (t) => tr.drops.forEach((d, k) => {
        const m = items[k];
        if (t < 0) { m.visible = st === 'icicle'; m.position.set(d.x, tr.y + T.hgt + 1, d.z); return; }
        let y = T.y(tr, k, t);
        if (t > 4) y -= (t - 4) * 3;
        m.visible = !(st === 'icicle' && y <= tr.y + 0.01) && t < 4.5;
        m.position.set(d.x, y + (st === 'icicle' ? d.s * 1.1 : d.s / 2), d.z);
      });
      break;
    }
    case 'pad': {
      const padM = new THREE.MeshStandardMaterial({ color: '#2a6a3a', emissive: '#40ff70', emissiveIntensity: 0.1 });
      const p = new THREE.Mesh(new THREE.BoxGeometry(tr.x1 - tr.x0, 0.12, tr.z1 - tr.z0), padM); g.add(p);
      upd = (t, w, dt, time) => { const on = t >= 0 && t < 2; padM.emissiveIntensity = on ? 1.4 + Math.sin(time * 20) * 0.5 : w > 0 ? 0.8 : 0.1; p.position.set((tr.x0 + tr.x1) / 2, tr.y + 0.04 + (on && t < 0.25 ? Math.sin(t / 0.25 * Math.PI) * 0.35 : 0), zc); };
      break;
    }
    case 'doors': {
      const dm = theme === 'temple' ? K.matFor('wall') : steel, H = tr.H || 3.4, zm = (tr.za + tr.zb) / 2, half = (tr.zb - tr.za) / 2;
      const leaves = tr.doors.map((x) => { const a = new THREE.Mesh(unit, dm), b = new THREE.Mesh(unit, dm); a.scale.set(0.4, H, half); b.scale.set(0.4, H, half); a.castShadow = b.castShadow = true; g.add(a, b); return [a, b, x]; });
      upd = (t) => leaves.forEach(([a, b, x], k) => { const s = T.shut(k, t < 0 ? -1 : t); a.position.set(x, tr.y + H / 2, tr.za - half / 2 + s * half); b.position.set(x, tr.y + H / 2, tr.zb + half / 2 - s * half); void zm; });
      break;
    }
    case 'saws': {
      const sawT = canvasTex((cg, S) => { cg.fillStyle = '#b8bcc0'; cg.beginPath(); cg.arc(S / 2, S / 2, S / 2 - 2, 0, 7); cg.fill(); cg.fillStyle = '#5a5e62'; for (let k = 0; k < 24; k++) { cg.save(); cg.translate(S / 2, S / 2); cg.rotate(k * Math.PI / 12); cg.beginPath(); cg.moveTo(S / 2 - 14, 0); cg.lineTo(S / 2, -8); cg.lineTo(S / 2, 8); cg.fill(); cg.restore(); } cg.fillStyle = '#3a3e42'; cg.beginPath(); cg.arc(S / 2, S / 2, 18, 0, 7); cg.fill(); }, 128, false);
      const sm = new THREE.MeshStandardMaterial({ map: sawT, metalness: 0.7, roughness: 0.3, transparent: true, alphaTest: 0.5, side: THREE.DoubleSide });
      const saws = tr.saws.map((s) => {
        const slot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, tr.z1 - tr.z0 - 0.4), dark); slot.position.set(s.x, tr.y + 0.005, zc); g.add(slot);
        const d = new THREE.Mesh(new THREE.CircleGeometry(0.6, 24), sm); d.rotation.y = Math.PI / 2; g.add(d);
        return d;
      });
      upd = (t, w, dt) => tr.saws.forEach((s, k) => { const u = T.up(t), d = saws[k]; d.position.set(s.x, tr.y + 0.1 - (1 - u) * 0.75, T.z(tr, k, t < 0 ? 0 : t)); d.rotation.z += dt * (u > 0 ? 30 : 0); d.visible = u > 0.02; });
      break;
    }
    case 'electric': {
      const T2 = tr.tile || 2, nx = Math.round((tr.x1 - tr.x0) / T2), nz = Math.round((tr.z1 - tr.z0) / T2);
      const live = new THREE.MeshBasicMaterial({ color: '#8fe8ff' }), idle = new THREE.MeshStandardMaterial({ color: '#2a3238', metalness: 0.4, roughness: 0.5, emissive: '#0a3040', emissiveIntensity: 0.4 });
      const tiles = [];
      for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(T2 - 0.12, T2 - 0.12), idle);
        m.rotation.x = -Math.PI / 2; m.position.set(tr.x0 + (a + 0.5) * T2, tr.y + 0.01, tr.z0 + (b + 0.5) * T2); m.receiveShadow = true;
        g.add(m); tiles.push([m, a, b]);
      }
      upd = (t, w, dt, time) => { for (const [m, a, b] of tiles) { const on = T.live(tr, a, b, t); m.material = on && Math.sin(time * 50 + a + b * 3) > -0.6 ? live : idle; } idle.emissiveIntensity = w > 0 ? 0.4 + Math.abs(Math.sin(time * 40)) : 0.4; };
      break;
    }
    case 'tele': {
      const pt = canvasTex((cg, S) => { const gr = cg.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(190,120,255,0.9)'); gr.addColorStop(1, 'rgba(60,0,120,0.3)'); cg.fillStyle = gr; cg.fillRect(0, 0, S, S); cg.strokeStyle = 'rgba(255,255,255,0.5)'; cg.lineWidth = 3; for (let k = 0; k < 6; k++) { cg.beginPath(); cg.arc(S / 2, S / 2, 20 + k * 18, k, k + 2.5); cg.stroke(); } }, 256, false);
      const pm = new THREE.MeshBasicMaterial({ map: pt, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const p = new THREE.Mesh(new THREE.PlaneGeometry(tr.z1 - tr.z0, tr.H || 4.2), pm); p.rotation.y = Math.PI / 2; p.position.set(tr.x, tr.y + (tr.H || 4.2) / 2, zc); g.add(p);
      upd = (t, w, dt, time) => { const on = t >= 0 && t < 2.5; pm.opacity = on ? 0.85 + Math.sin(time * 9) * 0.1 : w > 0 ? 0.4 * Math.abs(Math.sin(time * 30)) : 0.06; p.rotation.x = on ? time * 2 : 0; };
      break;
    }
    case 'flood': {
      const wm = new THREE.MeshStandardMaterial({ color: theme === 'temple' ? '#2f6a7a' : '#3a7aa8', transparent: true, opacity: 0.78, roughness: 0.15, metalness: 0.1 });
      const w = new THREE.Mesh(unit, wm); g.add(w);
      upd = (t, w2, dt, time) => { const l = T.level(tr, t); const d = l - (tr.y - 0.6); w.visible = d > 0.05; w.scale.set(tr.x1 - tr.x0, Math.max(0.01, d), tr.z1 - tr.z0); w.position.set((tr.x0 + tr.x1) / 2, tr.y - 0.6 + d / 2 + Math.sin(time * 3) * 0.02, zc); };
      break;
    }
    case 'pistons': {
      const heads = tr.xs.map((x) => {
        const hs = new THREE.Mesh(new THREE.BoxGeometry(1.6, 2.2, 0.3), dark); hs.position.set(x, tr.y + 1.1, tr.z0 + 0.02); g.add(hs);
        const h = new THREE.Mesh(unit, steel); h.castShadow = true; g.add(h);
        const face = new THREE.Mesh(new THREE.BoxGeometry(1.42, 2.02, 0.06), K.matFor('trim')); g.add(face);
        return [h, face, x];
      });
      upd = (t) => heads.forEach(([h, face, x], k) => { const e = T.ext(k, t < 0 ? -1 : t) * tr.reach; h.visible = face.visible = e > 0.02; h.scale.set(1.4, 2, e + 0.4); h.position.set(x, tr.y + 1.1, tr.z0 - 0.4 + (e + 0.4) / 2); face.position.set(x, tr.y + 1.1, tr.z0 + e + 0.01); });
      break;
    }
    case 'darts': {
      const holeM = dark, n = Math.floor((tr.x1 - tr.x0) / 0.9);
      for (const [, h] of T.waves.slice(0, 2)) for (let k = 0; k < n; k++) for (const z of [tr.z0 - 0.02, tr.z1 + 0.02]) { const m = new THREE.Mesh(new THREE.CircleGeometry(0.06, 8), holeM); m.position.set(tr.x0 + (k + 0.5) * 0.9, tr.y + h, z); m.rotation.y = z < 0 ? 0 : Math.PI; g.add(m); }
      const dm = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.015, 0.015, 0.4, 5), M({ color: '#3a2a1a' }), n);
      g.add(dm);
      const o = new THREE.Object3D();
      upd = (t) => {
        let shown = 0;
        for (const [tw, h] of T.waves) {
          if (t < tw || t >= tw + 0.3) continue;
          const k2 = (t - tw) / 0.3;
          for (let k = 0; k < n; k++) { const from = k % 2 ? tr.z0 : tr.z1, to = k % 2 ? tr.z1 : tr.z0; o.position.set(tr.x0 + (k + 0.5) * 0.9, tr.y + h, from + (to - from) * k2); o.rotation.set(Math.PI / 2, 0, 0); o.updateMatrix(); dm.setMatrixAt(k, o.matrix); }
          shown = n;
        }
        dm.count = shown; dm.instanceMatrix.needsUpdate = true;
      };
      break;
    }
    case 'turntable': {
      const tt = canvasTex((cg, S) => { cg.fillStyle = '#4a4e52'; cg.fillRect(0, 0, S, S); for (let k = 0; k < 8; k++) { cg.fillStyle = k % 2 ? '#f2c230' : '#2a2c30'; cg.beginPath(); cg.moveTo(S / 2, S / 2); cg.arc(S / 2, S / 2, S / 2, k * Math.PI / 4, (k + 1) * Math.PI / 4); cg.fill(); } cg.fillStyle = '#16171a'; cg.beginPath(); cg.arc(S / 2, S / 2, S / 8, 0, 7); cg.fill(); }, 256, false);
      const disk = new THREE.Mesh(new THREE.CylinderGeometry(tr.rad, tr.rad, 0.3, 40), [M({ color: '#3a3d40' }), M({ map: tt }), M({ color: '#3a3d40' })]);
      disk.position.set(tr.cx, tr.y - 0.15, tr.cz); disk.receiveShadow = disk.castShadow = true; g.add(disk);
      upd = (t) => { disk.rotation.y = -T.ang(tr, t < 0 ? 0 : t); };
      break;
    }
  }
  upd(-1, 0, 0, 0);
  return {
    group: g,
    // t: the trap's clock (−1 idle), w: 0…1 during the warning clicks
    update(t, w, dt, time) { upd(t, w, dt, time); },
  };
}
