// FPV drones: how the drone maps look (dronemaps.js), the gates, and the drone itself. All drawn in code.
// The game's other maps are drawn by mapview.js as usual (drone.js decides which).
// Two looks (v15.8): on Low graphics (Effects or Textures "Low") the plain one of this file; from Medium up the same shapes with
// the light, surfaces and nature of dronelook.js / dronetex.js / dronenature.js (`look` below is set).
import * as THREE from 'three';
import { makeTexture, labelTexture, radialTexture } from './textures.js';
import { hash2 } from './world.js';
import { fbm } from './dronemaps.js';
import { rotorBlades } from './dronephys.js';
import { addTrees, addDetails, carGeometry, trainCars, turbineBlade } from './dronemodels.js';
import { keepApart } from './apart.js';
import { roadNear } from './cdphys.js';
import { Look } from './dronelook.js';
import { buildGround, buildTrees, buildBushes, buildBlades, buildWater, buildFall, boulder } from './dronenature.js';
import { metreUV, frontGeo, roofGeo, farmHouse, cityGround, polished, hangarShell, lampLight, roadMat } from './dronebuilt.js';

// ---------- textures (canvas, cached) ----------
const texCache = new Map();
function canvasTex(key, size, draw, renderer, repeat = true) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  texCache.set(key, t);
  return t;
}
const R = (i) => hash2(i * 7 + 1, i * 13 + 5);
// a grey speckle for the ground (multiplied by the ground's own colours)
const detailTex = (r) => canvasTex('detail', 256, (g, s) => {
  g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 9000; i++) { const v = 150 + R(i) * 105 | 0; g.fillStyle = `rgb(${v},${v},${v})`; g.globalAlpha = 0.35; g.fillRect(R(i + 1e4) * s, R(i + 2e4) * s, 1 + R(i + 3e4) * 3, 1 + R(i + 4e4) * 3); }
  g.globalAlpha = 1;
}, r);
const facadeTex = (base, win, r, seed) => canvasTex(`facade${base}${win}`, 256, (g, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  // 4 floors × 4 bays per tile (tile = 14 m × 14 m): windows with a few lit
  for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
    const x = b * 64 + 9, y = f * 64 + 12, k = R(seed * 100 + f * 4 + b);
    g.fillStyle = k < 0.18 ? '#ffe7b0' : win; g.fillRect(x, y, 46, 38);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(x, y, 46, 4);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 22, y, 2, 38);
  }
  g.fillStyle = 'rgba(0,0,0,0.12)'; for (let f = 0; f < 4; f++) g.fillRect(0, f * 64 + 54, s, 3);
}, r);
const corrugated = (base, r) => canvasTex(`corr${base}`, 128, (g, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let x = 0; x < s; x += 8) { const gr = g.createLinearGradient(x, 0, x + 8, 0); gr.addColorStop(0, 'rgba(255,255,255,.18)'); gr.addColorStop(0.5, 'rgba(0,0,0,.22)'); gr.addColorStop(1, 'rgba(255,255,255,.18)'); g.fillStyle = gr; g.fillRect(x, 0, 8, s); }
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(90,50,30,${R(i) * 0.25})`; g.fillRect(R(i + 5) * s, R(i + 9) * s, 2 + R(i + 3) * 6, 1 + R(i + 7) * 4); }
}, r);
const asphaltTex = (r) => canvasTex('asphalt', 256, (g, s) => {
  g.fillStyle = '#4a4c50'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 12000; i++) { const v = 55 + R(i) * 50 | 0; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(R(i + 7e3) * s, R(i + 9e3) * s, 1.5, 1.5); }
}, r);
// Ridgeway's road: asphalt, white edge lines, a dashed yellow middle (u across the road, v along it, 12 m a tile)
const cdRoadTex = (r) => canvasTex('cdroad', 256, (g, s) => {
  g.fillStyle = '#4b4d51'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 9000; i++) { const v = 58 + R(i) * 46 | 0; g.fillStyle = `rgb(${v},${v},${v + 2})`; g.fillRect(R(i + 7e3) * s, R(i + 9e3) * s, 1.5, 1.5); }
  g.fillStyle = 'rgba(236,236,230,.85)'; g.fillRect(s * 0.035, 0, s * 0.025, s); g.fillRect(s * 0.94, 0, s * 0.025, s);
  g.fillStyle = 'rgba(232,192,60,.9)'; g.fillRect(s * 0.49, 0, s * 0.02, s * 0.5);
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(30,30,32,${0.15 + R(i + 77) * 0.2})`; g.fillRect(R(i + 31) * s, R(i + 41) * s, 4 + R(i + 51) * 22, 2 + R(i + 61) * 8); }
}, r);
const rockTex = (r) => canvasTex('rock', 256, (g, s) => {
  g.fillStyle = '#9a9286'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 260; i++) { const v = 110 + R(i) * 90 | 0; g.fillStyle = `rgba(${v},${v - 6},${v - 14},0.5)`; g.beginPath(); g.ellipse(R(i + 1) * s, R(i + 2) * s, 6 + R(i + 3) * 26, 3 + R(i + 4) * 12, R(i + 5) * 3, 0, 7); g.fill(); }
  g.strokeStyle = 'rgba(40,36,30,0.35)'; for (let i = 0; i < 30; i++) { g.beginPath(); g.moveTo(R(i + 50) * s, R(i + 60) * s); g.lineTo(R(i + 70) * s, R(i + 80) * s); g.stroke(); }
}, r);
// ---- Laser Arena (dronemaps.js laserarena) ----
// dark blue-grey wall panels (2 m) with seams, bevels, rivets and a few vents
const panelTex = (base, r) => canvasTex(`panel${base}`, 256, (g, s) => {
  g.fillStyle = base; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 4000; i++) { const v = R(i) * 22 - 11; g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 160})`; g.fillRect(R(i + 1e4) * s, R(i + 2e4) * s, 2, 2); }
  for (let k = 0; k < 2; k++) for (let j = 0; j < 2; j++) {
    const x = k * 128, y = j * 128, sh = R(k * 3 + j * 7 + 50) * 0.12;
    g.fillStyle = `rgba(255,255,255,${sh})`; g.fillRect(x + 3, y + 3, 122, 122);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 3, y + 3, 122, 3); g.fillRect(x + 3, y + 3, 3, 122);
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x + 3, y + 122, 122, 3); g.fillRect(x + 122, y + 3, 3, 122);
    g.fillStyle = 'rgba(0,0,0,0.35)'; for (const [a, b] of [[10, 10], [116, 10], [10, 116], [116, 116]]) { g.beginPath(); g.arc(x + a, y + b, 2.5, 0, 7); g.fill(); }
    if (R(k + j * 5 + 9) < 0.4) for (let v = 0; v < 6; v++) { g.fillStyle = 'rgba(0,0,0,0.4)'; g.fillRect(x + 40, y + 46 + v * 7, 48, 3); }
  }
  g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(0, 0, s, 3); g.fillRect(0, 0, 3, s); g.fillRect(0, 128, s, 2); g.fillRect(128, 0, 2, s);
}, r);
const hazardTex = (r) => canvasTex('hazard', 128, (g, s) => {
  g.fillStyle = '#e6b322'; g.fillRect(0, 0, s, s);
  g.fillStyle = '#1b1b1d';
  for (let k = -2; k < 4; k++) { g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64 + 32, 0); g.lineTo(k * 64 + 32 + s, s); g.lineTo(k * 64 + s, s); g.closePath(); g.fill(); }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(60,50,40,${R(i) * 0.25})`; g.fillRect(R(i + 3) * s, R(i + 7) * s, 2, 1 + R(i + 9) * 3); }
}, r);
// the crowd in the stands: rows of people in all colours (seen from a distance)
const crowdTex = (r) => canvasTex('crowd', 256, (g, s) => {
  g.fillStyle = '#23262f'; g.fillRect(0, 0, s, s);
  const cols = ['#8e8a84', '#8a3a3a', '#34558a', '#8f7a3a', '#3e6a48', '#2a2a2e', '#5e4a7a', '#9a6a44', '#3f7f8f', '#a8a6a2'];
  for (let j = 0; j < 8; j++) {
    g.fillStyle = '#2a2e3a'; g.fillRect(0, j * 32 + 26, s, 6);
    for (let i = 0; i < 8; i++) {
      if (R(i * 31 + j * 7 + 3) < 0.18) continue;
      const x = i * 32 + 6 + R(i + j * 9) * 6, y = j * 32 + 6;
      g.fillStyle = cols[Math.floor(R(i * 13 + j * 17) * cols.length)]; g.fillRect(x, y + 8, 16, 16);
      g.fillStyle = ['#f1c9a5', '#c58c62', '#8d5a3b', '#e8b996'][Math.floor(R(i * 5 + j * 3) * 4)]; g.beginPath(); g.arc(x + 8, y + 5, 5, 0, 7); g.fill();
    }
  }
}, r);
// the arena floor: dark plates (2.5 m) with seams, bolts and scuffs; one texture tile = 10 m
const arenaFloorTex = (r) => canvasTex('afloor', 512, (g, s) => {
  g.fillStyle = '#30343c'; g.fillRect(0, 0, s, s);
  for (let k = 0; k < 4; k++) for (let j = 0; j < 4; j++) {
    const v = R(k * 4 + j + 70) * 14 - 7, x = k * 128, y = j * 128;
    g.fillStyle = `rgba(${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${v > 0 ? 255 : 0},${Math.abs(v) / 120})`; g.fillRect(x, y, 128, 128);
    g.fillStyle = 'rgba(255,255,255,0.06)'; g.fillRect(x + 2, y + 2, 124, 2);
    g.fillStyle = 'rgba(0,0,0,0.45)'; for (const [a, b] of [[8, 8], [120, 8], [8, 120], [120, 120]]) g.fillRect(x + a - 2, y + b - 2, 4, 4);
  }
  for (let i = 0; i < 9000; i++) { const v = R(i) * 30 | 0; g.fillStyle = `rgba(${150 + v},${150 + v},${160 + v},0.06)`; g.fillRect(R(i + 1e4) * s, R(i + 2e4) * s, 2, 2); }
  for (let i = 0; i < 40; i++) { g.strokeStyle = `rgba(0,0,0,${0.08 + R(i) * 0.1})`; g.lineWidth = 1 + R(i + 1) * 3; g.beginPath(); const x = R(i + 2) * s, y = R(i + 3) * s; g.moveTo(x, y); g.lineTo(x + (R(i + 4) - 0.5) * 120, y + (R(i + 5) - 0.5) * 40); g.stroke(); }
  g.fillStyle = '#16181d'; for (let k = 0; k <= 4; k++) { g.fillRect(k * 128 - 1, 0, 3, s); g.fillRect(0, k * 128 - 1, s, 3); }
}, r);
// the energy barrier above the arena walls: a faint hexagon mesh (drawn added on, so black = clear)
const fieldTex = (r) => canvasTex('field', 256, (g, s) => {
  g.fillStyle = '#000'; g.fillRect(0, 0, s, s);
  g.strokeStyle = '#7fe8ff'; g.lineWidth = 2.5;
  const hr = 32, hx = hr * Math.sqrt(3);
  for (let row = -1; row < 6; row++) for (let col = -1; col < 6; col++) {
    const cx = col * hx + (row % 2 ? hx / 2 : 0), cy = row * hr * 1.5;
    g.beginPath(); for (let k = 0; k <= 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g.lineTo(cx + Math.cos(a) * hr, cy + Math.sin(a) * hr); } g.stroke();
  }
}, r);
function screenCanvas(title, sub, small) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = small ? 128 : 280;
  const g = c.getContext('2d'), W = c.width, H = c.height;
  const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0b1030'); bg.addColorStop(1, '#1a0b2a'); g.fillStyle = bg; g.fillRect(0, 0, W, H);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `900 ${small ? 86 : 150}px "Arial Black", Impact, sans-serif`;
  g.shadowColor = '#38f2ff'; g.shadowBlur = 30; g.fillStyle = '#c8fbff'; g.fillText(title, W / 2, sub ? H * 0.42 : H / 2);
  if (sub) { g.font = '700 46px Arial, sans-serif'; g.shadowColor = '#ff3fb4'; g.shadowBlur = 18; g.fillStyle = '#ffd0ec'; g.fillText(sub, W / 2, H * 0.8); }
  g.shadowBlur = 0; g.fillStyle = 'rgba(0,0,0,0.22)'; for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
// shopfronts along the bottom of tall buildings: big dark windows with mullions, a signboard band, a few lit
const shopTex = (r) => canvasTex('shop', 256, (g, s) => {
  g.fillStyle = '#3b3f45'; g.fillRect(0, 0, s, s);
  const signs = ['#c8463a', '#2f7ab8', '#d8a23a', '#3f8a5a', '#7a4a9a'];
  for (let b = 0; b < 2; b++) {
    const x = b * 128;
    g.fillStyle = signs[Math.floor(R(b + 40) * signs.length)]; g.fillRect(x + 6, 10, 116, 34);
    g.fillStyle = 'rgba(255,255,255,0.75)'; for (let i = 0; i < 6; i++) g.fillRect(x + 18 + i * 16, 22, 10, 10);
    const lit = R(b + 50) < 0.5;
    const gr = g.createLinearGradient(0, 56, 0, 248); gr.addColorStop(0, lit ? '#6a7a80' : '#26313a'); gr.addColorStop(1, lit ? '#c8b890' : '#151b21');
    g.fillStyle = gr; g.fillRect(x + 8, 56, 112, 192);
    g.fillStyle = '#2a2d31'; g.fillRect(x + 62, 56, 4, 192); g.fillRect(x + 8, 150, 112, 4);
    g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + 12, 60, 46, 6);
  }
}, r);
const padTex = (r) => canvasTex('pad', 128, (g, s) => {
  g.fillStyle = '#2b2e33'; g.fillRect(0, 0, s, s);
  g.strokeStyle = '#f0a040'; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.stroke();
  g.fillStyle = '#f2efe8'; g.font = 'bold 54px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('▲', 64, 66);
}, r, false);
const hangarFloor = (r) => canvasTex('hfloor', 256, (g, s) => {
  g.fillStyle = '#6d6f72'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 6000; i++) { const v = 95 + R(i) * 40 | 0; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(R(i + 3e3) * s, R(i + 5e3) * s, 2, 2); }
  g.strokeStyle = 'rgba(30,30,30,.5)'; g.lineWidth = 2; g.strokeRect(0, 0, s, s);
  for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(40,36,30,0.18)'; g.beginPath(); g.ellipse(R(i + 90) * s, R(i + 95) * s, 20 + R(i) * 40, 10 + R(i + 1) * 20, R(i + 2) * 3, 0, 7); g.fill(); }
}, r);

// ---------- materials ----------
// key → [colour, texture kind, metres per texture tile]
const MATS = {
  concrete: ['#a8a59d', 'concrete', 4], brick: ['#9a5a44', 'brick', 3], rust: ['#7c4a32', 'metal', 2], steel: ['#7f868d', 'metal', 2],
  pipe: ['#8a6a4a', 'metal', 2], tank: ['#9aa1a3', 'corr', 4], sheet: ['#7d7468', 'corr', 3], parapet: ['#b9b5ad', 'concrete', 3],
  stone: ['#b7ad9c', 'blocks', 3], cont1: ['#b44a2e', 'corr', 3], cont2: ['#2f6e9a', 'corr', 3], cont3: ['#3d7a46', 'corr', 3], cont4: ['#c8962c', 'corr', 3],
  facade1: ['#cfc7b8', 'facade', 14, '#2a3a4a'], facade2: ['#7d8c99', 'facade', 14, '#1b2836'], facade3: ['#a8775c', 'facade', 14, '#2b2b30'], facade4: ['#e2ddd2', 'facade', 14, '#35506a'],
  glass: ['#5d8db0', 'facade', 10, '#183048'], unit: ['#b0b3b2', 'metal', 2], crane: ['#e0b028', 'metal', 2], cab: ['#d8d2c4', 'metal', 2],
  train: ['#c8ccd0', 'metal', 3], barn: ['#8e3b2c', 'crate', 3], plaster: ['#e8dcc4', 'plaster', 3], tiles: ['#a5513a', 'crate', 2], tin: ['#8a8f94', 'corr', 3],
  silo: ['#c9cdd0', 'corr', 4], white: ['#eef0f2', 'plaster', 6], rock: ['#9a8c7a', 'rock', 6], redrock: ['#b8744c', 'rock', 6], wood: ['#7a5a3c', 'crate', 2], hay: ['#d8b860', 'sand', 2],
  plane: ['#dfe3e6', 'plaster', 6], engine: ['#6e757c', 'metal', 2], rack: ['#3c6ea0', 'metal', 2], grate: ['#5d6166', 'metal', 1], gate: ['#ffffff', null, 1],
  tent: ['#ffffff', null, 1], bark: ['#5a4030', null, 1], leaf: ['#3a6a2a', null, 1], sidewalk: ['#a9a69e', 'concrete', 3],
  frame: ['#3a3d42', 'metal', 2], stripe: ['#2f6eb8', null, 1], window: ['#1c242c', null, 1], tyre: ['#1a1a1a', null, 1], shop: ['#ffffff', 'shop', 8], ledge: ['#c9c4ba', null, 1],
  arenapanel: ['#3d4452', 'panel', 4], hazard: ['#e6b322', 'hazard', 1.2], crowd: ['#ffffff', 'crowd', 4.6], seat: ['#3a7ad8', null, 1],
};
function makeMat(key, renderer, lowTex) {
  const [col, kind, , win] = MATS[key] || MATS.concrete;
  if (!kind || lowTex) return new THREE.MeshLambertMaterial({ color: col });
  let map;
  if (kind === 'facade') map = facadeTex(col, win, renderer, key.length);
  else if (kind === 'corr') map = corrugated(col, renderer);
  else if (kind === 'rock') map = rockTex(renderer);
  else if (kind === 'panel') map = panelTex(col, renderer);
  else if (kind === 'hazard') map = hazardTex(renderer);
  else if (kind === 'crowd') map = crowdTex(renderer);
  else if (kind === 'shop') map = shopTex(renderer);
  else map = makeTexture(kind, col, renderer, key.length);
  const m = new THREE.MeshLambertMaterial({ map, color: kind === 'rock' ? col : '#ffffff' });
  if (kind === 'rock') m.color.multiplyScalar(1.4);
  return m;
}

// ---------- merging shapes into one mesh per material ----------
class Merger {
  constructor() { this.parts = new Map(); }
  add(key, geo) { if (!this.parts.has(key)) this.parts.set(key, []); this.parts.get(key).push(geo.index ? geo.toNonIndexed() : geo); }
  build(fn) {
    for (const [key, list] of this.parts) {
      let n = 0;
      for (const g of list) n += g.attributes.position.count;
      const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2);
      let o = 0;
      for (const g of list) {
        pos.set(g.attributes.position.array, o * 3);
        nor.set(g.attributes.normal.array, o * 3);
        if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2);
        o += g.attributes.position.count;
        g.dispose();
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.computeBoundingSphere();
      fn(key, geo);
    }
  }
}
// a box with its texture in metres on every face (tile = metres per texture repeat)
function boxGeo(s, tile) {
  const g = new THREE.BoxGeometry(s.sx, s.sy, s.sz);
  const uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const x = p.getX(i) + s.sx / 2, y = p.getY(i) + s.y, z = p.getZ(i) + s.sz / 2;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.5) uv.setXY(i, x / tile, z / tile); else if (ax > 0.5) uv.setXY(i, z / tile, y / tile); else uv.setXY(i, x / tile, y / tile);
  }
  g.rotateY(s.ry || 0);
  g.translate(s.x, s.y, s.z);
  return g;
}
// world-space uv in metres on a box's faces (x or z along, y up), for textures that must not stretch
function uvMetres(g, tile) {
  const p = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.5) uv.setXY(i, 0, 0); else uv.setXY(i, (ax > 0.5 ? p.getZ(i) : p.getX(i)) / tile, (p.getY(i) + 0.1) / 3.9);
  }
}
function scaleUV(g, su, sv) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv); return g; }
const UP = new THREE.Vector3(0, 1, 0);
function capsuleGeo(a, b, r, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
  const g = new THREE.CylinderGeometry(r, r, Math.max(0.01, L), seg, 1, false);
  scaleUV(g, Math.max(1, Math.round(2 * Math.PI * r)), Math.max(1, L / 2));
  const q = new THREE.Quaternion().setFromUnitVectors(UP, B.clone().sub(A).normalize());
  g.applyQuaternion(q);
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  return g;
}

// ---------- the ground ----------
const C = (h) => new THREE.Color(h);
const GROUND = {
  yard: (x, z, h, sl) => { const k = fbm(x / 18, z / 18, 3, 3); return k > 0.55 ? C('#7d7c6a').lerp(C('#6d7448'), (k - 0.55) * 2.2) : C('#9a978f').lerp(C('#85827a'), k); },
  grass: (x, z, h, sl, m) => {
    let c = C('#5f8a3a').lerp(C('#7a9a44'), fbm(x / 30, z / 30, 3, 11));
    if (m.riverX && Math.abs(x - m.riverX(z)) < 15) c.lerp(C('#8a7a5a'), 0.6);
    if (m.deco && m.deco.some(d => d.kind === 'field' && x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1)) c = C(Math.floor(z / 3) % 2 ? '#8a7040' : '#7a6236');
    if (sl > 0.7) c.lerp(C('#8a8580'), Math.min(1, (sl - 0.7) * 2.2));
    if (h > 62) c.lerp(C('#f2f4f6'), Math.min(1, (h - 62) / 10));
    if (h < 1.2) c.lerp(C('#8c7c5e'), 0.5);
    return c;
  },
  // Laser Arena: pale concrete with painted lines every 20 m, an orange ring round the middle; the waiting room darker
  arena: (x, z) => {
    if (x > 101) return C('#61666e').lerp(C('#565a61'), fbm(x / 6, z / 6, 2, 4));
    const c = C('#8e9196').lerp(C('#7d8085'), fbm(x / 14, z / 14, 3, 7));
    const r = Math.hypot(x - 50, z - 50);
    if (Math.abs(r - 11) < 0.7) return C('#e07a2a');
    const lx = Math.abs(((x + 10) % 20) - 10), lz = Math.abs(((z + 10) % 20) - 10);
    if (lx < 0.45 || lz < 0.45) return c.lerp(C('#e4e6e8'), 0.75);
    return c;
  },
  // Ridgeway (Carts vs Drones): meadow grass, a worn dirt shoulder along the road, darker under the woods
  cart: (x, z, h, sl, m) => {
    let c = C('#5d8a38').lerp(C('#7d9c46'), fbm(x / 34, z / 34, 3, 11)).lerp(C('#4c7330'), Math.max(0, fbm(x / 60, z / 60, 3, 17) - 0.47) * 1.6);
    if (sl > 0.65) c.lerp(C('#857f74'), Math.min(1, (sl - 0.65) * 2));
    const n = m.road && roadNear(m.road, x, z);
    if (n) { const e = Math.abs(n.d) - m.road.w / 2; if (e < 3.2) c.lerp(C('#8c7a58'), e < 0 ? 0.9 : 0.75 * (1 - e / 3.2)); }
    return c;
  },
  desert: (x, z, h, sl) => {
    // rock bands in the walls, pale sand on the floor
    const band = Math.sin(h * 0.9 + fbm(x / 60, z / 60, 2, 2) * 3) * 0.5 + 0.5;
    const rock = C('#b0603c').lerp(C('#d49660'), band).lerp(C('#8a4a30'), Math.max(0, Math.sin(h * 0.33)) * 0.35);
    const sand = C('#e0c08c').lerp(C('#d0a874'), fbm(x / 20, z / 20, 2, 5));
    return sand.lerp(rock, Math.min(1, Math.max(0, (h - 1.5) / 3) + Math.max(0, sl - 0.5)));
  },
};

// ---------- the scene ----------
// md: loadDroneMap(); G: graphics settings. Returns { group, fog, far, sun, gateViews, update(dt, t, camPos) }
export function buildDroneScene(md, renderer, G) {
  const m = md.map, L = m.look, group = new THREE.Group();
  const shadows = !!G.shadows && G.shadows !== 'off';
  const lowTex = G.textures === 'low';
  const look = G.effects !== 'low' && !lowTex ? new Look(md, renderer, G) : null, fine = !!look && look.hi;
  const far = look ? 1500 : Math.max(180, L.fogFar * ((G.viewDistance || 200) / 200));
  const fog = look ? new THREE.Fog(look.K.hor, 200, 1500) : new THREE.Fog(L.fog, far * 0.25, far);
  const mats = new Map();
  // (a few surfaces keep their painted picture: panels, stripes, the crowd, shop windows)
  const own = { arenapanel: 0.12, hazard: 0.04, crowd: 0, shop: 0.16 };
  const mat = look ? (k) => { if (own[k] == null) return look.mat(k); if (!mats.has(k)) mats.set(k, look.dress(makeMat(k, renderer, lowTex), { gloss: own[k] })); return mats.get(k); } : (k) => { if (!mats.has(k)) mats.set(k, makeMat(k, renderer, lowTex)); return mats.get(k); };

  // sky
  const sky = look ? look.sky() : new THREE.Mesh(new THREE.SphereGeometry(500, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: C(L.sky[0]) }, hor: { value: C(L.sky[1]) }, sun: { value: new THREE.Vector3(...L.sunDir).normalize() }, sunCol: { value: C(L.sun) }, indoor: { value: L.indoor ? 1 : 0 } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top, hor, sun, sunCol; uniform float indoor; varying vec3 vD;
      void main(){ float h = clamp(vD.y, -0.2, 1.0); vec3 c = mix(hor, top, pow(max(h, 0.0), 0.55));
        float s = max(dot(normalize(vD), sun), 0.0); c += sunCol * (pow(s, 900.0) * 3.0 + pow(s, 12.0) * 0.25) * (1.0 - indoor);
        gl_FragColor = vec4(c, 1.0); }`,
  }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  group.add(sky);

  // light
  const hc = look ? look.K.hemi : L.hemi, hemi = new THREE.HemisphereLight(hc[0], hc[1], hc[2]);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(look ? look.K.sunC : L.sun, look ? look.K.sunI : L.sunI);
  const sd = new THREE.Vector3(...(look ? look.K.dir : L.sunDir)).normalize();
  sun.userData.dir = sd;
  sun.position.copy(sd).multiplyScalar(120);
  if (shadows) {
    sun.castShadow = true;
    const sz = G.shadows === 'low' ? 1024 : G.shadows === 'medium' ? 2048 : 4096;
    sun.shadow.mapSize.set(sz, sz);
    // (with the look, the whole map's shadow is a picture made once: only what moves still needs this box, so it is small)
    const e = look ? 34 : 70;
    Object.assign(sun.shadow.camera, { left: -e, right: e, top: e, bottom: -e, near: 1, far: 400 });
    sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
  }
  group.add(sun, sun.target);

  // the ground (mg: every flat shape of a surface goes into one mesh)
  const mg = new Merger();
  const W = m.size[0], D = m.size[1];
  const detail = lowTex ? null : detailTex(renderer);
  let info = null;
  if (look && m.ground) info = buildGround(group, md, look, fine);
  else if (m.ground) {
    const gr = m.ground, nx = gr.nx, nz = gr.nz;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(nx * nz * 3), col = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2);
    const H = (i, k) => gr.h[Math.min(nz - 1, Math.max(0, k)) * nx + Math.min(nx - 1, Math.max(0, i))];
    const fnC = GROUND[m.groundMat] || GROUND.grass;
    for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const j = k * nx + i, x = i * gr.res, z = k * gr.res, h = gr.h[j];
      pos[j * 3] = x; pos[j * 3 + 1] = h; pos[j * 3 + 2] = z;
      uv[j * 2] = x / 6; uv[j * 2 + 1] = z / 6;
      const sl = Math.hypot(H(i + 1, k) - H(i - 1, k), H(i, k + 1) - H(i, k - 1)) / (2 * gr.res);
      const c = fnC(x, z, h, sl, m);
      col[j * 3] = c.r; col[j * 3 + 1] = c.g; col[j * 3 + 2] = c.b;
    }
    const idx = [];
    for (let k = 0; k < nz - 1; k++) for (let i = 0; i < nx - 1; i++) { const a = k * nx + i; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const g = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, map: detail }));
    g.receiveShadow = shadows;
    group.add(g);
  } else if (look && m.groundMat === 'city') cityGround(group, m, look, (k, g) => mg.add(k, g));
  else if (m.groundMat === 'city') {
    const t = asphaltTex(renderer).clone(); t.needsUpdate = true; t.repeat.set(W / 8, D / 8);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(W * 3, D * 3), new THREE.MeshLambertMaterial({ map: lowTex ? null : t, color: lowTex ? '#55575b' : '#ffffff' }));
    t.repeat.set(W * 3 / 8, D * 3 / 8);
    g.rotation.x = -Math.PI / 2; g.position.set(W / 2, 0, D / 2); g.receiveShadow = shadows;
    group.add(g);
    // pavements round every block, grass in the park, lines down the streets
    const S = m.streets, sg = new Merger();
    for (let i = 0; i < S.n; i++) for (let k = 0; k < S.n; k++) {
      const x0 = S.st + i * (S.blk + S.st), z0 = S.st + k * (S.blk + S.st);
      sg.add(i === 2 && k === 2 ? 'park' : 'sidewalk', boxGeo({ x: x0 + S.blk / 2, y: 0.08, z: z0 + S.blk / 2, sx: S.blk, sy: 0.16, sz: S.blk }, 3));
    }
    for (let i = 0; i <= S.n; i++) {
      const c = i * (S.blk + S.st) + S.st / 2;
      for (let a = 4; a < W; a += 9) { sg.add('line', boxGeo({ x: c, y: 0.01, z: a, sx: 0.25, sy: 0.02, sz: 4.5 }, 4)); sg.add('line', boxGeo({ x: a, y: 0.01, z: c, sx: 4.5, sy: 0.02, sz: 0.25 }, 4)); }
    }
    sg.build((key, geo) => {
      const mm = key === 'park' ? new THREE.MeshLambertMaterial({ color: '#5f8a3a', map: detail }) : key === 'line' ? new THREE.MeshLambertMaterial({ color: '#e8e4d8', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }) : mat('sidewalk');
      const mesh = new THREE.Mesh(geo, mm); mesh.receiveShadow = shadows; group.add(mesh);
    });
  } else if (m.groundMat === 'arena') {
    // Laser Arena: dark plates, glowing lines every 20 m, rings round the core (the waiting room's carpet is a deco)
    const t = arenaFloorTex(renderer).clone(); t.needsUpdate = true; t.repeat.set(W / 10, D / 10);
    const g = look ? polished(m, look, t) : new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({ map: lowTex ? null : t, color: lowTex ? '#30343c' : '#ffffff' }));
    if (!look) { g.rotation.x = -Math.PI / 2; g.position.set(W / 2, 0, D / 2); g.receiveShadow = shadows; }
    group.add(g);
    const lineMat = (c, o = 1) => new THREE.MeshBasicMaterial({ color: c, transparent: o < 1, opacity: o, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, depthWrite: false });
    const lm = new Merger();
    for (let k = 20; k < 100; k += 20) {
      lm.add('l', new THREE.PlaneGeometry(0.22, 100).rotateX(-Math.PI / 2).translate(k, 0.005, 50));
      lm.add('l', new THREE.PlaneGeometry(100, 0.22).rotateX(-Math.PI / 2).translate(50, 0.005, k));
    }
    lm.build((key, geo) => group.add(new THREE.Mesh(geo, lineMat('#1aa6c4', 0.85))));
    for (const [r0, r1, c] of [[10.7, 11.2, '#ff8a2a'], [16, 16.15, '#38f2ff'], [4.2, 4.5, '#ff3fb4']]) {
      const rg = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 96).rotateX(-Math.PI / 2), lineMat(c));
      rg.position.set(50, 0.006, 50); group.add(rg);
    }
  } else {
    // the hangar: a concrete floor, walls and a curved roof
    if (look) group.add(polished(m, look)); else {
    const t = hangarFloor(renderer).clone(); t.needsUpdate = true; t.repeat.set(W / 6, D / 6);
    const g = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshLambertMaterial({ map: lowTex ? null : t, color: lowTex ? '#6d6f72' : '#ffffff' }));
    g.rotation.x = -Math.PI / 2; g.position.set(W / 2, 0, D / 2); g.receiveShadow = shadows;
    group.add(g); }
  }
  if (m.indoor && look) hangarShell(group, m, look); else if (m.indoor) addHangarShell(group, m, mat, renderer, shadows, lowTex);
  if (m.road) addRoad(group, m, renderer, shadows, lowTex, look);

  // water
  if (look) buildWater(group, md, look, fine);
  else for (const w of m.waters || []) {
    const geo = new THREE.PlaneGeometry(w.x1 - w.x0, w.z1 - w.z0);
    const wm = new THREE.MeshPhongMaterial({ color: '#2d6f86', specular: '#d8f0ff', shininess: 90, transparent: true, opacity: 0.86, depthWrite: true });
    const mesh = new THREE.Mesh(geo, wm);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set((w.x0 + w.x1) / 2, w.y, (w.z0 + w.z1) / 2);
    mesh.receiveShadow = shadows;
    group.add(mesh);
  }

  // the solids
  let front = 0;
  const plain = m.solids.filter(s => s.t === 'box' && !s.novis && !s.ry && s.mat !== 'gate' && s.mat !== 'rock').map(s => ({ s, a: [s.x - s.sx / 2, s.y - s.sy / 2, s.z - s.sz / 2], b: [s.x + s.sx / 2, s.y + s.sy / 2, s.z + s.sz / 2] }));
  const apart = new Map([...keepApart(plain)].map(([w, { a, b }]) => [w.s, { ...w.s, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, sx: b[0] - a[0], sy: b[1] - a[1], sz: b[2] - a[2] }]));
  for (const s0 of m.solids) {
    const s = apart.get(s0) || s0;
    if (s.novis || s.mat === 'gate') continue;
    // (a warehouse rack: open steel with crates on it, see addDeco 'boxes'; only its back is a sheet)
    if (s.mat === 'rack') { mg.add('rack', boxGeo({ ...s, sz: s.sz * 0.3 }, look ? 1 : 2)); continue; }
    if (look && s.t === 'box' && /^facade|^glass/.test(s.mat)) { mg.add(s.mat, frontGeo(s, front++ % 199)); mg.add('roofing', roofGeo(s)); continue; }
    // (with the look, pictures are laid on in metres: the material knows how big its picture is)
    const tile = look && own[s.mat] == null ? 1 : (MATS[s.mat] || MATS.concrete)[2] || 3;
    const mk = s.mat === 'rock' && m.groundMat === 'desert' ? 'redrock' : s.mat;      // (the canyon's rocks in its own red)
    if (s.t === 'box' && s.mat === 'rock') mg.add(mk, rockBoxGeo(s, tile));
    else if (s.t === 'box') mg.add(s.mat, tile === 1 ? metreUV(boxGeo(s, 1)) : boxGeo(s, tile));
    else if (s.t === 'cyl') { const g = new THREE.CylinderGeometry(s.r, s.r, s.y1 - s.y0, Math.max(10, Math.min(28, Math.round(s.r * 6))), 1); scaleUV(g, Math.max(1, Math.round(2 * Math.PI * s.r / tile)), (s.y1 - s.y0) / tile); g.translate(s.x, (s.y0 + s.y1) / 2, s.z); mg.add(s.mat, g); }
    else if (s.t === 'cone') { const g = new THREE.ConeGeometry(s.r, s.y1 - s.y0, 18, 1); scaleUV(g, Math.max(1, Math.round(2 * Math.PI * s.r / tile)), 1); g.translate(s.x, (s.y0 + s.y1) / 2, s.z); mg.add(s.mat, g); }
    else if (s.t === 'sph') {
      const g = s.mat === 'rock' ? (look ? boulder(s.r, s.x * 3 + s.z) : lumpy(s.r, s.x * 3 + s.z)) : new THREE.SphereGeometry(s.r, 16, 10);
      scaleUV(g, Math.max(1, s.r * 2 / tile), Math.max(1, s.r / tile)); g.translate(s.x, s.y, s.z); mg.add(mk, g);
    } else if (s.t === 'cap') mg.add(s.mat, capsuleGeo(s.a, s.b, s.r));
  }
  // (drawn-only detail on those shapes: dronemodels.js; a geometry without uv gets plain ones)
  const hi = G.modelDetail !== 'low';
  addDetails(group, m, (key, g) => { if (look && own[key] == null && g.type === 'BoxGeometry') g = metreUV(g); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); if (key === 'shop') uvMetres(g, 8); mg.add(key, g); }, shadows, hi, !!look);
  mg.build((key, geo) => {
    const mesh = new THREE.Mesh(geo, mat(key));
    mesh.castShadow = shadows; mesh.receiveShadow = shadows;
    group.add(mesh);
  });

  // trees
  if (look) {
    if (m.trees.length || m.ground) {
      const dead = m.trees.filter(t => t.kind === 'dead'), { leafM } = buildTrees(group, m, look, fine);
      if (dead.length) addTrees(group, dead, shadows);
      if (info) { buildBushes(group, m, look, fine, info, leafM); if (hi) buildBlades(group, md, look, fine, info); }
    }
  } else if (m.trees.length) addTrees(group, m.trees, shadows);      // (dronemodels.js)
  // things drawn only
  const anim = [];
  addDeco(group, m, mat, renderer, shadows, anim, lowTex, look);
  // wind turbines' rotors
  const rotors = [];
  for (const ro of m.rotors || []) {
    const r = new THREE.Group();
    const hubM = mat('white');
    r.userData.moves = true;
    const hub = new THREE.Mesh(new THREE.SphereGeometry(1.1, 12, 8), hubM); r.add(hub);
    const nose = new THREE.Mesh(new THREE.ConeGeometry(1.15, 2.2, 14).rotateX(-Math.PI / 2).translate(0, 0, -1.1), hubM); r.add(nose);
    const bladeG = turbineBlade(ro.len);
    for (let k = 0; k < 3; k++) {
      const b = new THREE.Mesh(bladeG, hubM);
      b.rotation.z = k * Math.PI * 2 / 3;
      b.castShadow = shadows;
      r.add(b);
    }
    const fx = -Math.sin(ro.yaw), fz = -Math.cos(ro.yaw);
    r.position.set(ro.x + fx * (ro.hub || 0.6), ro.y, ro.z + fz * (ro.hub || 0.6));
    r.rotation.order = 'YXZ'; r.rotation.y = ro.yaw;
    group.add(r);
    rotors.push({ r, ro });
  }

  // gates
  const gateViews = addGates(group, md.gates, shadows);

  const update = (dt, t, cam) => {
    for (const { r, ro } of rotors) r.rotation.z = t * ro.speed;
    for (const a of anim) a(dt, t);
    if (look) look.update(dt, t, cam);
  };
  void rotorBlades;
  if (look) {
    look.skyMesh = sky; look.dressAll(group);
    look.bake(group, sun);
    // (from here on only what moves draws a live shadow)
    const moving = new Set(); group.traverse(o => { if (o.userData.moves) o.traverse(c => moving.add(c)); });
    group.traverse(o => { if (o.isMesh && !moving.has(o)) o.castShadow = false; });
    group.userData.dispose = () => look.dispose();
  }
  return { group, fog, far, sun, sky, gateViews, update, indoor: !!L.indoor, look };
}

// a banner's face: the word in big letters on a dark strip (Ridgeway's arches)
function bannerMat(text, col) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = '#1b1e23'; g.fillRect(0, 0, 512, 96);
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? '#f2f2f2' : '#15171a'; g.fillRect(i * 32, 0, 32, 10); g.fillRect(i * 32 + 16, 86, 32, 10); }
  g.font = 'bold 60px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = col; g.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: t });
}
// Ridgeway's road: one ribbon along the road's points, lying just on the ground (the ground under it is flat across)
function addRoad(group, m, renderer, shadows, lowTex, look) {
  const rd = m.road, n = rd.pts.length, hw = rd.w / 2;
  const pos = new Float32Array(n * 2 * 3), uv = new Float32Array(n * 2 * 2), idx = [];
  const gy = (x, z) => { const g = m.ground; if (!g) return 0; const fx = x / g.res, fz = z / g.res, i = Math.max(0, Math.min(g.nx - 2, Math.floor(fx))), k = Math.max(0, Math.min(g.nz - 2, Math.floor(fz))), u = fx - i, v = fz - k, h = (a, b) => g.h[b * g.nx + a]; return (h(i, k) * (1 - u) + h(i + 1, k) * u) * (1 - v) + (h(i, k + 1) * (1 - u) + h(i + 1, k + 1) * u) * v; };
  for (let i = 0; i < n; i++) {
    const [x, z] = rd.pts[i], [dx, dz] = rd.dir[i];
    for (let sd = 0; sd < 2; sd++) {
      const d = sd ? hw : -hw, px = x - dz * d, pz = z + dx * d, j = i * 2 + sd;
      pos[j * 3] = px; pos[j * 3 + 1] = Math.max(gy(px, pz), gy(x, z)) + 0.07; pos[j * 3 + 2] = pz;
      uv[j * 2] = sd; uv[j * 2 + 1] = rd.s[i] / 12;
    }
    if (i < n - 1) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  // (the ribbon must face up: turn the triangles over if they came out facing down)
  { const P = (k) => [pos[idx[k] * 3], pos[idx[k] * 3 + 2]], [x0, z0] = P(0), [x1, z1] = P(1), [x2, z2] = P(2); if ((z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0) < 0) for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; } }
  geo.setIndex(idx); geo.computeVertexNormals();
  const t = lowTex || look ? null : cdRoadTex(renderer);
  const mesh = new THREE.Mesh(geo, look ? roadMat(look) : new THREE.MeshLambertMaterial({ map: t, color: lowTex ? '#55575b' : '#ffffff', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  mesh.receiveShadow = shadows;
  group.add(mesh);
}

// a block of rock (a box solid): split into ~1.5 m pieces and pushed in and out by up to 0.4 m, so it reads as broken
// stone, not a flat slab (each face's edge vertices move the same way, so no cracks open)
function rockBoxGeo(s, tile) {
  const seg = (v) => Math.max(1, Math.min(24, Math.round(v / 1.5)));
  const g = new THREE.BoxGeometry(s.sx, s.sy, s.sz, seg(s.sx), seg(s.sy), seg(s.sz));
  const p = g.attributes.position, uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = (hash2(Math.round(x * 2 + s.x * 5), Math.round(y * 2 + z * 3 + s.z * 7)) - 0.5) * 0.8;
    const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
    if (ay > 0.5) uv.setXY(i, (x + s.x) / tile, (z + s.z) / tile); else if (ax > 0.5) uv.setXY(i, (z + s.z) / tile, (y + s.y) / tile); else uv.setXY(i, (x + s.x) / tile, (y + s.y) / tile);
    const l = Math.max(1e-6, Math.hypot(x / s.sx, y / s.sy, z / s.sz));
    p.setXYZ(i, x + (x / s.sx) / l * k, y + (y / s.sy) / l * k, z + (z / s.sz) / l * k);
  }
  g.deleteAttribute('normal'); g.computeVertexNormals();
  g.rotateY(s.ry || 0); g.translate(s.x, s.y, s.z);
  return g;
}

// a rock: a sphere pushed in and out
function lumpy(r, seed) {
  const g = new THREE.IcosahedronGeometry(r, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.82 + 0.3 * hash2(Math.round(x * 3 + seed), Math.round(y * 3 + z * 5));
    p.setXYZ(i, x * k, y * k * 0.9, z * k);
  }
  g.computeVertexNormals();
  return g;
}

function addHangarShell(group, m, mat, renderer, shadows, lowTex) {
  const { W, D, H } = m.indoor;
  const wallT = lowTex ? null : corrugated('#7f8790', renderer).clone();
  if (wallT) { wallT.needsUpdate = true; wallT.repeat.set(W / 3, H / 3); }
  const wm = new THREE.MeshLambertMaterial({ color: lowTex ? '#7f8790' : '#ffffff', map: wallT, side: THREE.DoubleSide });
  for (const [x, z, w, ry] of [[W / 2, 0, W, 0], [W / 2, D, W, Math.PI], [0, D / 2, D, Math.PI / 2], [W, D / 2, D, -Math.PI / 2]]) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, H + 8), wm);
    p.position.set(x, (H + 8) / 2, z); p.rotation.y = ry; p.receiveShadow = shadows;
    group.add(p);
  }
  // the roof: a shallow arch, and steel arches holding it up
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(D * 0.9, D * 0.9, W, 32, 1, true, -Math.asin(0.5 / 0.9), 2 * Math.asin(0.5 / 0.9)), new THREE.MeshLambertMaterial({ color: '#3a3f46', side: THREE.DoubleSide }));
  roof.rotation.z = Math.PI / 2; roof.position.set(W / 2, H + 2 - D * 0.9 * Math.cos(Math.asin(0.5 / 0.9)) + 6, D / 2);
  group.add(roof);
  for (let x = 6; x < W; x += 12) {
    const a = new THREE.Mesh(new THREE.TorusGeometry(D * 0.9, 0.35, 6, 40, 2 * Math.asin(0.5 / 0.9)), mat('steel'));
    a.rotation.y = Math.PI / 2; a.rotation.z = Math.PI / 2 - Math.asin(0.5 / 0.9);
    a.position.set(x, roof.position.y, D / 2);
    group.add(a);
  }
  // big doors at the east end (shut), painted floor markings
  const dm = new THREE.Mesh(new THREE.PlaneGeometry(D - 8, H - 4), new THREE.MeshLambertMaterial({ color: '#566070', map: lowTex ? null : corrugated('#566070', renderer) }));
  dm.position.set(W - 0.05, (H - 4) / 2, D / 2); dm.rotation.y = -Math.PI / 2; group.add(dm);
  const line = new THREE.MeshLambertMaterial({ color: '#d8b030' });
  for (const [x, z, w, d] of [[W / 2, 8, W - 10, 0.25], [W / 2, D - 8, W - 10, 0.25], [40, D / 2, 0.25, D - 20]]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), line); p.rotation.x = -Math.PI / 2; p.position.set(x, 0.02, z); group.add(p); }
}

// ---------- gates ----------
export const GATE_COLORS = { next: '#ffb43a', later: '#9fd8ff', done: '#5ae07a', start: '#ffffff' };
function addGates(group, gates, shadows) {
  const views = [];
  const legM = new THREE.MeshLambertMaterial({ color: '#4a4e54' });
  for (const g of gates) {
    const pts = [];
    const P = (a, b) => new THREE.Vector3(g.c[0] + g.u[0] * a + g.v[0] * b, g.c[1] + g.u[1] * a + g.v[1] * b, g.c[2] + g.u[2] * a + g.v[2] * b);
    const T = g.kind === 'led' ? 0.11 : 0.14;
    if (g.rad) for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2; pts.push(P(Math.cos(a) * (g.rad + T), Math.sin(a) * (g.rad + T))); }
    else if (g.arch) for (let k = 0; k <= 24; k++) { const a = Math.PI - (k / 24) * Math.PI; pts.push(P(Math.cos(a) * (g.hw + T), -g.hh + Math.sin(a) * (2 * g.hh + T))); }
    else { const hw = g.hw + T, hh = g.hh + T; for (const [a, b] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh], [-hw, -hh]]) pts.push(P(a, b)); }
    const path = new THREE.CurvePath();
    for (let k = 0; k < pts.length - 1; k++) path.add(new THREE.LineCurve3(pts[k], pts[k + 1]));
    const segs = g.rad || g.arch ? pts.length * 2 : 4 * 6;
    const tubeR = g.arch ? T * 1.7 : T;
    const geo = new THREE.TubeGeometry(path, segs, tubeR, 8, !g.arch);
    // the frame: a dark core with a glowing outer layer (the LEDs / the bright fabric)
    const glow = new THREE.MeshBasicMaterial({ color: GATE_COLORS.later, fog: true });
    const mesh = new THREE.Mesh(geo, glow);
    const vg = new THREE.Group();
    vg.add(mesh);
    // a soft halo (additive) so the next gate can be found from far away
    const halo = new THREE.Mesh(new THREE.TubeGeometry(path, segs, tubeR * (g.arch ? 2.2 : 3.2), 6, !g.arch), new THREE.MeshBasicMaterial({ color: GATE_COLORS.next, transparent: true, opacity: 0.18, blending: THREE.AdditiveBlending, depthWrite: false }));
    halo.visible = false;
    vg.add(halo);
    for (const [x, y0, z, y1] of g.legs || []) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, y1 - y0, 6), legM);
      l.position.set(x, (y0 + y1) / 2, z); l.castShadow = shadows; vg.add(l);
    }
    // the start / finish line: a chequered banner over it
    if (g.color === 'start') {
      const c = document.createElement('canvas'); c.width = 256; c.height = 64;
      const x = c.getContext('2d');
      for (let i = 0; i < 16; i++) for (let k = 0; k < 4; k++) { x.fillStyle = (i + k) % 2 ? '#111' : '#f4f4f4'; x.fillRect(i * 16, k * 16, 16, 16); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
      const b = new THREE.Mesh(new THREE.PlaneGeometry(g.hw * 2 + 0.6, 0.7), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
      const top = g.arch ? P(0, g.hh + 0.6) : P(0, g.hh + 0.55);
      b.position.copy(top); b.rotation.y = g.yaw;
      vg.add(b);
    }
    group.add(vg);
    views.push({ g, mesh, halo, glow, state: '' });
  }
  return views;
}
// colour the gates: done (passed this lap), next, the one after (a hint), the rest
export function paintGates(views, next, t) {
  views.forEach((v, i) => {
    const st = next < 0 ? 'later' : i === next ? 'next' : (next === 0 ? false : i < next) ? 'done' : 'later';
    if (st !== v.state) { v.state = st; v.glow.color.set(GATE_COLORS[st]); v.halo.visible = st === 'next'; }
    if (st === 'next') { const k = 0.6 + 0.4 * Math.sin(t * 6); v.halo.material.opacity = 0.12 + 0.16 * k; }
  });
}

// ---------- drawn-only extras ----------
function addDeco(group, m, mat, renderer, shadows, anim, lowTex = false, look = null) {
  const mg = new Merger(), neon = new Merger(), cones = [];
  const basic = (c) => new THREE.MeshLambertMaterial({ color: c });
  const neonMat = (c) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.25), toneMapped: false });
  const haloMat = (c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false });
  for (const d of m.deco) {
    if (d.kind === 'pad') {
      // (on a slope it is thicker, down to its lowest side)
      let deep = 0.1; if (m.height) for (let k = 0; k < 8; k++) deep = Math.max(deep, d.y + 0.13 - m.height(d.x + Math.cos(k * 0.785) * 0.95, d.z + Math.sin(k * 0.785) * 0.95));
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.95, deep, 24), [new THREE.MeshLambertMaterial({ color: '#2b2e33' }), new THREE.MeshLambertMaterial({ map: padTex(renderer) }), basic('#2b2e33')]);
      p.position.set(d.x, d.y + 0.1 - deep / 2, d.z); p.rotation.y = d.yaw; p.receiveShadow = shadows;
      group.add(p);
    } else if (d.kind === 'sheet') {
      const len = Math.hypot(d.z1 - d.z0, d.y1 - d.y0);
      const g = new THREE.PlaneGeometry(d.x1 - d.x0, len);
      scaleUV(g, (d.x1 - d.x0) / 3, len / 3);
      g.rotateX(-Math.PI / 2 + Math.atan2(d.y1 - d.y0, d.z1 - d.z0) * -1);
      g.translate((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2 + 0.05, (d.z0 + d.z1) / 2);
      const mesh = new THREE.Mesh(look ? metreUV(g) : g, look ? look.dress(new THREE.MeshLambertMaterial({ color: '#7d7468', side: THREE.DoubleSide }), { det: 'corr', m: 1.6, c2: '#7a4427', old: 1.2, gloss: 0.06 }) : new THREE.MeshLambertMaterial({ map: corrugated('#7d7468', renderer), side: THREE.DoubleSide }));
      mesh.castShadow = shadows; mesh.receiveShadow = shadows; group.add(mesh);
    } else if (d.kind === 'rail') mg.add('steel', capsuleGeo(d.a, d.b, 0.04, 5));
    else if (d.kind === 'cdarch') {
      // Ridgeway's start / finish: two posts, a banner across the road with the word on both faces, a chequered strip
      const c = Math.cos(d.yaw), sn = Math.sin(d.yaw), hw = d.w / 2;
      const at = (lx, y, lz) => [d.x + lx * c + lz * sn, y, d.z - lx * sn + lz * c];
      for (const sg of [-1, 1]) mg.add('frame', capsuleGeo(at(sg * hw, d.y - 0.5, 0), at(sg * hw, d.y + 7.2, 0), 0.32, 8));
      const ban = new THREE.Mesh(new THREE.BoxGeometry(d.w + 0.6, 1.5, 0.25), [basic('#24272c'), basic('#24272c'), basic('#24272c'), basic('#24272c'),
        bannerMat(d.label, d.c), bannerMat(d.label, d.c)]);
      ban.position.set(...at(0, d.y + 6.6, 0)); ban.rotation.y = d.yaw; ban.castShadow = shadows; group.add(ban);
      const chk = canvasTex('cdcheck', 64, (g, s2) => { for (let a = 0; a < 8; a++) for (let b = 0; b < 8; b++) { g.fillStyle = (a + b) % 2 ? '#111' : '#f4f4f4'; g.fillRect(a * 8, b * 8, 8, 8); } }, renderer);
      const line = new THREE.Mesh(new THREE.PlaneGeometry(d.w - 3, 1.2).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ map: lowTex ? null : chk, color: lowTex ? '#d8d8d8' : '#ffffff', polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
      if (!lowTex) { line.material.map = chk.clone(); line.material.map.needsUpdate = true; line.material.map.repeat.set((d.w - 3) / 1.2, 1); }
      line.position.set(d.x, d.y + 0.1, d.z); line.rotation.y = d.yaw; group.add(line);
    } else if (d.kind === 'cdpost') {
      // a checkpoint marker: a white post with a red-and-white band and a reflector
      mg.add('white', capsuleGeo([d.x, d.y - 0.2, d.z], [d.x, d.y + 1.5, d.z], 0.09, 6));
      mg.add('cdband', new THREE.CylinderGeometry(0.11, 0.11, 0.35, 8).translate(d.x, d.y + 1.2, d.z));
    }
    else if (d.kind === 'wires') {
      for (let k = 0; k < d.pts.length - 1; k++) {
        const a = d.pts[k], b = d.pts[k + 1], pts = [];
        for (let i = 0; i <= 16; i++) { const t = i / 16; pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * 4, a[2] + (b[2] - a[2]) * t)); }
        group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#2a2a2a' })));
      }
    } else if (d.kind === 'roof') {
      if (look) { farmHouse(d, (x, z) => (m.height ? m.height(x, z) : 0), (k, g) => mg.add(k, g)); continue; }
      // a prism: two sloping sides, two gable ends and its underside
      const hx = d.sx / 2, hz = d.sz / 2, h = d.h;
      const v = [[-hx, 0, -hz], [hx, 0, -hz], [0, h, -hz], [-hx, 0, hz], [hx, 0, hz], [0, h, hz]];
      const tri = [[0, 2, 1], [3, 4, 5], [0, 3, 5], [0, 5, 2], [1, 2, 5], [1, 5, 4], [0, 1, 4], [0, 4, 3]];
      const pos = [];
      for (const t of tri) for (const i of t) pos.push(...v[i]);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      const uvs = []; for (let i = 0; i < pos.length / 3; i++) uvs.push(pos[i * 3 + 2] / 2, (pos[i * 3] + pos[i * 3 + 1]) / 2);
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      g.computeVertexNormals();
      g.rotateY(d.ry); g.translate(d.x, d.y, d.z);
      mg.add(d.mat, g);
    } else if (d.kind === 'fall' && look) buildFall(group, d, look);
    else if (d.kind === 'fall') {
      const c = document.createElement('canvas'); c.width = 64; c.height = 256;
      const x = c.getContext('2d');
      for (let i = 0; i < 64; i++) { x.fillStyle = `rgba(${220 + Math.random() * 35 | 0},${235 + Math.random() * 20 | 0},255,${0.35 + Math.random() * 0.5})`; x.fillRect(i, 0, 1, 256); }
      for (let i = 0; i < 300; i++) { x.fillStyle = 'rgba(255,255,255,0.7)'; x.fillRect(Math.random() * 64, Math.random() * 256, 1, 6 + Math.random() * 20); }
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 2);
      const g = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.y1 - d.y0 + 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.85, side: THREE.DoubleSide, depthWrite: false }));
      g.position.set(d.x, (d.y0 + d.y1) / 2, d.z + 1.2);
      group.add(g);
      anim.push((dt) => { t.offset.y += dt * 1.6; });
      const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,255,255,0.6)', 'rgba(255,255,255,0)'), depthWrite: false, transparent: true }));
      mist.scale.set(d.w * 1.4, 8, 1); mist.position.set(d.x, d.y0 + 2, d.z + 4); group.add(mist);
    } else if (d.kind === 'pond') {
      const p = new THREE.Mesh(new THREE.CircleGeometry(d.r, 24), new THREE.MeshPhongMaterial({ color: '#3d7d92', shininess: 80 }));
      p.rotation.x = -Math.PI / 2; p.position.set(d.x, 0.82, d.z); group.add(p);
    } else if (d.kind === 'cars') {
      const n = d.floors * 10, im = new THREE.InstancedMesh(carGeometry(), new THREE.MeshPhongMaterial({ color: '#ffffff', vertexColors: true, shininess: 60, specular: '#555555' }), n);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
      let i = 0;
      for (let f = 0; f < d.floors; f++) for (let k = 0; k < 10; k++) {
        if (hash2(f * 11 + k, 5) < 0.3) continue;
        const x = d.x - d.w / 2 + 3 + k * (d.w - 6) / 9, z = d.z + (k % 2 ? -1 : 1) * (d.d / 2 - 3.5);
        m4.compose(new THREE.Vector3(x, f * 3.6 + 3.6 + 0.65, z), q, new THREE.Vector3(1, 1, 1)); im.setMatrixAt(i, m4);
        c.setHSL(hash2(f, k * 3), 0.5, 0.45); im.setColorAt(i++, c);
      }
      im.count = i; im.castShadow = shadows; group.add(im);
    } else if (d.kind === 'train') {
      const tr = new THREE.Mesh(trainCars(d.x, d.y, d.z), new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 50, specular: '#666666' }));
      tr.castShadow = shadows; tr.receiveShadow = shadows; group.add(tr);
    } else if (d.kind === 'lamp') {
      mg.add('steel', boxGeo({ x: d.x + 0.6, y: d.y, z: d.z, sx: 1.4, sy: 0.18, sz: 0.4 }, 2));
    } else if (d.kind === 'hook') {
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(d.x, d.y0, d.z), new THREE.Vector3(d.x, d.y1, d.z)]), new THREE.LineBasicMaterial({ color: '#222' })));
    } else if (d.kind === 'flag') {
      mg.add('steel', capsuleGeo([d.x, d.y, d.z], [d.x, d.y + 4.2, d.z], 0.05, 5));
      const f = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshLambertMaterial({ color: d.c < 0.5 ? '#e8463a' : '#2f8ae0', side: THREE.DoubleSide }));
      f.position.set(d.x + 0.7, d.y + 2.9, d.z); group.add(f);
      anim.push((dt, t) => { f.rotation.y = Math.sin(t * 2 + d.x) * 0.3; });
    } else if (d.kind === 'tent') {
      const c = d.c < 0.33 ? '#e8463a' : d.c < 0.66 ? '#f0f0f0' : '#2f8ae0';
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 1.6, 4), basic(c)); roof.rotation.y = Math.PI / 4; roof.position.set(d.x, d.y + 3.3, d.z); roof.scale.set(1, 1, 0.75); roof.castShadow = shadows; group.add(roof);
      for (const [a, b] of [[-3.3, -2.3], [3.3, -2.3], [3.3, 2.3], [-3.3, 2.3]]) mg.add('steel', capsuleGeo([d.x + a, d.y, d.z + b], [d.x + a, d.y + 2.5, d.z + b], 0.05, 5));
      mg.add('tentTable', boxGeo({ x: d.x, y: d.y + 0.38, z: d.z, sx: 4, sy: 0.76, sz: 1.2 }, 2));
    } else if (d.kind === 'banner') {
      mg.add('steel', capsuleGeo([d.x, d.y, d.z], [d.x, d.y + 2.2, d.z], 0.04, 5));
      const b = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.8), new THREE.MeshLambertMaterial({ color: d.z % 16 < 8 ? '#f0a040' : '#2f8ae0', side: THREE.DoubleSide }));
      b.position.set(d.x, d.y + 1.7, d.z); b.rotation.y = d.ry; group.add(b);
    } else if (d.kind === 'prop') {
      const p = new THREE.Group();
      for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.35), basic('#2a2a2a')); b.geometry.translate(0, 0.8, 0); b.rotation.x = k * Math.PI * 2 / 3; p.add(b); }
      p.position.set(d.x, d.y, d.z); group.add(p);
    } else if (d.kind === 'boxes') {
      // a rack's crates, its shelves and its steel posts and beams (its front and back are where a drone bumps into it)
      const T = look ? 1 : 1.5, x0 = d.x - d.w / 2, front = d.d / 2, put = (key, x, y, z, sx, sy, sz) => mg.add(key, boxGeo({ x, y, z, sx, sy, sz }, look ? 1 : 2));
      for (let lv = 0; lv < 3; lv++) {
        const y0 = lv * 2.7 + (lv ? 0.06 : 0.02);
        for (let i = 0; i < 9; i++) {
          if (hash2(i + lv * 7, d.x) < 0.1) continue;
          const w = 1.35 + hash2(i, lv + d.x) * 0.45, h = 1.3 + hash2(lv, i + d.x) * 0.9;
          mg.add('crate', boxGeo({ x: x0 + 1 + i * (d.w - 2) / 8, y: y0 + 0.14 + h / 2, z: d.z, sx: w, sy: h, sz: d.d - 0.3 }, T));
          put('wood', x0 + 1 + i * (d.w - 2) / 8, y0 + 0.07, d.z, w + 0.06, 0.13, d.d - 0.22);
        }
      }
      for (let lv = 1; lv < 4; lv++) {
        const y = Math.min(d.h - 0.06, lv * 2.7);
        put('steel', d.x, y, d.z, d.w - 0.1, 0.05, d.d - 0.16);
        for (const s of [-1, 1]) put('crane', d.x, y - 0.03, d.z + s * (front - 0.06), d.w - 0.02, 0.16, 0.07);
      }
      for (let i = 0; i <= 6; i++) for (const s of [-1, 1]) put('rack', x0 + 0.06 + i * (d.w - 0.12) / 6, d.h / 2, d.z + s * (front - 0.055), 0.12, d.h, 0.1);
    } else if (d.kind === 'glass') {
      // a long window (Laser Arena's waiting room): faint blue glass in a steel frame
      const w = d.z1 - d.z0, h = d.y1 - d.y0;
      const g = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshPhongMaterial({ color: '#a8d4ff', specular: '#ffffff', shininess: 80, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
      g.rotation.y = Math.PI / 2; g.position.set(d.x, (d.y0 + d.y1) / 2, (d.z0 + d.z1) / 2); g.renderOrder = 2;
      group.add(g);
      for (const y of [d.y0, d.y1]) mg.add('steel', boxGeo({ x: d.x, y, z: (d.z0 + d.z1) / 2, sx: 0.5, sy: 0.18, sz: w }, 2));
      for (let z = d.z0; z <= d.z1 + 1e-6; z += w / 4) mg.add('steel', boxGeo({ x: d.x, y: (d.y0 + d.y1) / 2, z, sx: 0.4, sy: h, sz: 0.16 }, 2));
    } else if (d.kind === 'neon') {
      // a glowing tube: a bright core (bloom makes it shine) and a soft halo round it
      neon.add(d.c, capsuleGeo(d.a, d.b, d.r, 6));
      neon.add('halo' + d.c, capsuleGeo(d.a, d.b, d.r * 3.2, 6));
    } else if (d.kind === 'torus') {
      const o = new THREE.Group(), core = new THREE.Mesh(new THREE.TorusGeometry(d.R, d.r, 8, Math.max(24, Math.round(d.R * 16))), neonMat(d.c));
      const halo = new THREE.Mesh(new THREE.TorusGeometry(d.R, d.r * 3, 8, Math.max(24, Math.round(d.R * 16))), haloMat(d.c));
      for (const t of [core, halo]) { if (d.ax === 'y') t.rotation.x = Math.PI / 2; else if (d.ax === 'x') t.rotation.y = Math.PI / 2; o.add(t); }
      o.position.set(d.x, d.y, d.z); group.add(o);
      if (d.spin) anim.push((dt, t) => { o.rotation.y = t * d.spin; });
    } else if (d.kind === 'field' && d.y1 != null) {
      // (the Laser Arena's energy barrier; a 'field' with no height is a crop field, painted into the ground)
      const w = Math.hypot(d.x1 - d.x0, d.z1 - d.z0), h = d.y1 - d.y0;
      const t = fieldTex(renderer).clone(); t.needsUpdate = true; t.repeat.set(w / 5, h / 5);
      const fm = new THREE.MeshBasicMaterial({ map: t, color: '#5fd8ff', transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: true });
      const f = new THREE.Mesh(new THREE.PlaneGeometry(w, h), fm);
      f.rotation.y = Math.atan2(-(d.z1 - d.z0), d.x1 - d.x0);
      f.position.set((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2, (d.z0 + d.z1) / 2); f.renderOrder = 3;
      group.add(f);
      // (a brighter line where it meets the wall, and a slow shimmer upwards)
      const edge = new THREE.Mesh(new THREE.PlaneGeometry(w, 0.6), new THREE.MeshBasicMaterial({ color: '#38f2ff', transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      edge.rotation.y = f.rotation.y; edge.position.set(f.position.x, d.y0 + 0.3, f.position.z); group.add(edge);
      anim.push((dt, tt) => { t.offset.y = -tt * 0.04; fm.opacity = 0.2 + Math.sin(tt * 1.3 + d.x0 * 0.1) * 0.05; });
    } else if (d.kind === 'screen') {
      const sm = new THREE.MeshBasicMaterial({ map: screenCanvas(d.title, d.sub, d.small), toneMapped: false });
      const sc = new THREE.Mesh(new THREE.PlaneGeometry(d.w, d.h), sm);
      sc.rotation.y = d.ry || 0; sc.position.set(d.x, d.y, d.z); group.add(sc);
      if (!d.small) anim.push((dt, t) => { sm.color.setScalar(0.88 + Math.sin(t * 2.1) * 0.06 + (Math.sin(t * 37) > 0.995 ? 0.12 : 0)); });
    } else if (d.kind === 'carpet') {
      const cg = new THREE.PlaneGeometry(d.x1 - d.x0, d.z1 - d.z0).rotateX(-Math.PI / 2);
      scaleUV(cg, (d.x1 - d.x0) / 4, (d.z1 - d.z0) / 4);
      const cm = new THREE.Mesh(cg, new THREE.MeshLambertMaterial({ color: '#4a3a5c', map: lowTex ? null : detailTex(renderer), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
      cm.position.set((d.x0 + d.x1) / 2, 0.003, (d.z0 + d.z1) / 2); cm.receiveShadow = shadows; group.add(cm);
    } else if (d.kind === 'glow') {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,255,255,0.5)', 'rgba(255,255,255,0)'), color: d.c, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
      sp.scale.set(d.s, d.s * 0.45, 1); sp.position.set(d.x, d.y, d.z); group.add(sp);
    } else if (d.kind === 'beacon') {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,60,50,1)', 'rgba(255,40,30,0)'), depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, fog: false }));
      sp.scale.setScalar(2.4); sp.position.set(d.x, d.y, d.z); group.add(sp);
      const ph = hash2(d.x | 0, d.z | 0) * 6;
      anim.push((dt, t) => { sp.material.opacity = Math.sin(t * 2.4 + ph) > 0.2 ? 1 : 0.15; });
    } else if (d.kind === 'flood') {
      // a floodlight tower's lamp head: bright panels and a big glow
      const head = new THREE.Mesh(new THREE.BoxGeometry(5.2, 2.4, 0.3), new THREE.MeshBasicMaterial({ color: '#fff6e0', toneMapped: false }));
      head.position.set(d.x, d.y - 0.2, d.z); head.lookAt(d.tx, d.ty, d.tz); group.add(head);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,244,220,0.85)', 'rgba(255,230,200,0)'), depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, fog: false }));
      sp.scale.setScalar(22); sp.position.copy(head.position); group.add(sp);
      if (look) { sp.scale.setScalar(13); cones.push({ x: d.x, y: head.position.y, z: d.z, to: [d.tx, d.ty, d.tz], h: 62, r0: 2.2, r1: 17, c: '#cdd8ff', k: 0.13 }); }
    } else if (d.kind === 'floorring') {
      const rg = new THREE.Mesh(new THREE.RingGeometry(d.r0, d.r1, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: d.c, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, depthWrite: false }));
      rg.position.set(d.x, 0.008, d.z); group.add(rg);
    } else if (d.kind === 'clamp') {
      // a ceiling light panel and a soft glow just under it (kept under the ceiling, or it is cut off square)
      const pl = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.1).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#fff3e2', toneMapped: false }));
      pl.position.set(d.x, d.y - 0.02, d.z); group.add(pl);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,240,220,0.5)', 'rgba(255,240,220,0)'), depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
      sp.scale.set(5.5, 1.3, 1); sp.position.set(d.x, d.y - 0.7, d.z); group.add(sp);
    } else if (d.kind === 'apron') {
      const ap = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#2a2833' }));
      ap.position.set(70, -0.03, 50); ap.receiveShadow = shadows; group.add(ap);
    } else if (d.kind === 'hlamp') {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.3, 0.5, 14), new THREE.MeshBasicMaterial({ color: '#fff6dc' }));
      l.position.set(d.x, d.y, d.z); group.add(l);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,246,220,0.45)', 'rgba(255,246,220,0)'), depthWrite: false, transparent: true, blending: THREE.AdditiveBlending }));
      s.scale.set(9, 9, 1); s.position.set(d.x, d.y - 0.6, d.z); group.add(s);
      if (look) { s.scale.setScalar(4.5); s.material.opacity = 0.5; cones.push({ x: d.x, y: d.y - 0.25, z: d.z, h: 15, r0: 1.1, r1: 6.5, c: '#ffe9bd', k: 0.16 }); }
    }
  }
  if (look) lampLight(group, look, cones);
  neon.build((key, geo) => group.add(new THREE.Mesh(geo, key.startsWith('halo') ? haloMat(key.slice(4)) : neonMat(key))));
  mg.build((key, geo) => {
    const mm = key === 'crate' && !look ? new THREE.MeshLambertMaterial({ map: makeTexture('crate', '#9c7a50', renderer, 4) }) : key === 'tentTable' ? basic('#d8d2c4') : key === 'cdband' ? basic('#e0402e') : mat(key);
    const mesh = new THREE.Mesh(geo, mm);
    mesh.castShadow = shadows; mesh.receiveShadow = shadows;
    group.add(mesh);
  });
}

// ---------- the drone ----------
export const DRONE_COLORS = ['#ff9a2e', '#36a6ff', '#4fe07a', '#ff4fa0', '#ffe04a', '#b07cff', '#4ff0e0', '#ff5a4a'];
// a 5-inch racing quad (our own design): carbon X frame, four motors and props, a camera up front, a battery on top,
// coloured LEDs under the arms. The real thing is small (0.25 m): `scale` makes others easier to see far away.
export function makeDroneModel(color = '#ff9a2e', name = '') {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const carbon = new THREE.MeshStandardMaterial({ color: '#1d1f22', roughness: 0.55, metalness: 0.2 });
  const metal = new THREE.MeshStandardMaterial({ color: '#7b8088', roughness: 0.35, metalness: 0.8 });
  const bat = new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.05 });
  const led = new THREE.MeshBasicMaterial({ color });
  const add = (geo, m, x, y, z, ry = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; body.add(o); return o; };
  add(new THREE.BoxGeometry(0.05, 0.006, 0.13), carbon, 0, 0, 0);
  add(new THREE.BoxGeometry(0.045, 0.004, 0.11), carbon, 0, 0.028, 0);
  for (const [x, z] of [[-0.018, -0.05], [0.018, -0.05], [-0.018, 0.05], [0.018, 0.05]]) add(new THREE.CylinderGeometry(0.003, 0.003, 0.028, 5), metal, x, 0.014, z);
  add(new THREE.BoxGeometry(0.034, 0.018, 0.04), new THREE.MeshStandardMaterial({ color: '#2d4a2a', roughness: 0.7 }), 0, 0.012, 0.005);     // the flight controller stack
  add(new THREE.BoxGeometry(0.036, 0.03, 0.075), bat, 0, 0.046, 0.005);
  add(new THREE.BoxGeometry(0.04, 0.004, 0.012), new THREE.MeshStandardMaterial({ color: '#c02020' }), 0, 0.062, 0.005);     // battery strap
  const cam = add(new THREE.BoxGeometry(0.022, 0.022, 0.02), carbon, 0, 0.016, -0.058);
  cam.rotation.x = 0.35;
  add(new THREE.CylinderGeometry(0.007, 0.008, 0.01, 10), new THREE.MeshStandardMaterial({ color: '#0a0a0a', roughness: 0.1, metalness: 0.6 }), 0, 0.02, -0.07).rotation.x = Math.PI / 2 + 0.35;
  for (const s of [-1, 1]) { const a = add(new THREE.CylinderGeometry(0.0015, 0.0015, 0.06, 4), carbon, s * 0.012, 0.035, 0.07); a.rotation.x = -0.9; a.rotation.z = s * 0.4; }
  const props = [], discs = [];
  const discM = new THREE.MeshBasicMaterial({ color: '#bcc4cc', transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide });
  const bladeM = new THREE.MeshStandardMaterial({ color, roughness: 0.4, transparent: true, opacity: 0.95 });
  for (const [x, z] of [[-0.078, -0.078], [0.078, -0.078], [-0.078, 0.078], [0.078, 0.078]]) {
    const arm = add(new THREE.BoxGeometry(0.016, 0.005, Math.hypot(x, z) * 2 - 0.02), carbon, x / 2, 0, z / 2);
    arm.rotation.y = Math.atan2(x, z);
    add(new THREE.CylinderGeometry(0.014, 0.013, 0.018, 12), metal, x, 0.011, z);
    add(new THREE.BoxGeometry(0.006, 0.004, 0.03), led, x * 0.65, -0.004, z * 0.65).rotation.y = Math.atan2(x, z);
    const p = new THREE.Group(); p.position.set(x, 0.024, z);
    for (let k = 0; k < 3; k++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.002, 0.012), bladeM); b.geometry.translate(0.03, 0, 0); b.rotation.y = k * Math.PI * 2 / 3; p.add(b); }
    body.add(p); props.push(p);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.064, 20), discM); disc.rotation.x = -Math.PI / 2; disc.position.set(x, 0.025, z); body.add(disc); discs.push(disc);
  }
  body.traverse(o => { if (o.isMesh) o.castShadow = true; });
  // seen from far away: a soft dot of its colour, and the pilot's name
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.set(0.7, 0.7, 1);
  root.add(glow);
  let label = null;
  if (name) {
    label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(name, color), depthTest: false, transparent: true }));
    label.scale.set(1.6, 0.4, 1); label.position.y = 0.55; label.renderOrder = 5;
    root.add(label);
  }
  return {
    root, body, glow, label,
    // f: throttle (0…1), spin: the props' angle; dist: how far the camera is (bigger dot and label far away)
    animate(f, spin, dist = 5) {
      const fast = f > 0.03;
      props.forEach((p, i) => { p.rotation.y = (i % 2 ? spin : -spin); p.visible = !fast || f < 0.06; });
      discM.opacity = fast ? 0.18 + f * 0.25 : 0;
      for (const d of discs) d.visible = fast;
      const k = Math.min(4, Math.max(0.5, dist / 10));
      glow.scale.set(0.35 * k, 0.35 * k, 1);
      glow.material.opacity = Math.min(1, Math.max(0.25, (dist - 2) / 8));
      if (label) { label.visible = dist < 140; const s = Math.min(3, Math.max(0.6, dist / 14)); label.scale.set(1.6 * s, 0.4 * s, 1); label.position.y = 0.2 + 0.25 * s; }
    },
  };
}
