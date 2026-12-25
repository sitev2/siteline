// The Courtyard's 3D scene (cymap.js is the plan). Everything is drawn in code, and its light is "baked" when it
// loads, like the other Backrooms levels: every corner of every floor, wall and ceiling works out the light it gets
//   - from the dusk sky, through the skylights in the roof 20 m up (rays traced through a voxel copy of the world, so
//     galleries shade the ones below and rooms only get it through their windows), cool blue with a warmer west;
//   - from every lamp: the bulbs in the lit flats (shining out of their windows and doors), the lit windows of flats
//     nobody can enter, the lamps on the galleries, two lamp posts by the wooden circle, the lift car's lamp;
//   - bounced: each storey's floor light spread through open space (not through walls).
// It is drawn with MeshBasic + vertex colours (cheap), and flashlights light it through brview.js's addFlash hook.
import * as THREE from 'three';
import { CELL } from './world.js';
import { rng } from './brmap.js';
import { CY, floorY, outward } from './cymap.js';
import { addFlash } from './brview.js';

const { H: STOREY } = CY;
// the dusk sky's light, overhead and low in the west: through the skylights (galleries) or a frosted glass roof (photo)
const SKY = { galleries: [[0.24, 0.29, 0.52], [0.62, 0.38, 0.36]], photo: [[0.34, 0.36, 0.5], [0.5, 0.4, 0.44]] };
const AMB = [0.014, 0.015, 0.022];

// a baked-light material: vertex colours = paint × light; aAlb = the paint alone (so a flashlight shows the true colour)
export function cyMaterial(params = {}) {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true, ...params });
  addFlash(m);
  const inner = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    inner(sh, r);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aAlb; varying vec3 vAlb;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlb = aAlb;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAlb;').replace('vec3 flashAlbedo = diffuseColor.rgb;', 'vec3 flashAlbedo = diffuseColor.rgb * vAlb;');
  };
  m.customProgramCacheKey = () => 'cyflash';
  return m;
}

// ---------- textures (canvas, our own) ----------
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, renderer, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  return t;
}
function speckle(g, S, n, cols, a, R, size = 2, H = S) { for (let i = 0; i < n; i++) { g.globalAlpha = a * (0.4 + R() * 0.6); g.fillStyle = cols[Math.floor(R() * cols.length)]; const s = size * (0.5 + R()); g.fillRect(R() * S, R() * H, s, s); } g.globalAlpha = 1; }
function blots(g, S, n, col, a, R, r0, r1, H = S) {
  for (let i = 0; i < n; i++) {
    const x = R() * S, y = R() * H, r = r0 + R() * (r1 - r0);
    for (const [dx, dy] of [[0, 0], [S, 0], [-S, 0], [0, H], [0, -H]]) {
      const gr = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = a * (0.5 + R() * 0.5); g.fillStyle = gr; g.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  g.globalAlpha = 1;
}
// the facades: old render gone grey-ochre, damp patches, dirt run down from the sills (1 tile = 4 m)
function plasterTex(renderer, pale = false) {
  const S = 512, [c, g] = canvas(S), R = rng(31);
  g.fillStyle = pale ? '#d3d1c9' : '#b3a68e'; g.fillRect(0, 0, S, S);
  speckle(g, S, 30000, pale ? ['#c6c4bc', '#dcdad3', '#cbc9c1', '#d7d5ce'] : ['#a39780', '#c2b69e', '#ab9f88', '#bbb098'], 0.45, R, 1.6);
  blots(g, S, 9, 'rgba(95,88,70,1)', pale ? 0.045 : 0.16, R, 30, 120);
  blots(g, S, 6, 'rgba(210,204,188,1)', 0.1, R, 20, 70);
  for (let i = 0; i < (pale ? 5 : 16); i++) { const x = R() * S, w = 2 + R() * 7, y = R() * S, gr = g.createLinearGradient(0, y, 0, y + 200); gr.addColorStop(0, `rgba(60,54,42,${pale ? 0.08 : 0.28})`); gr.addColorStop(1, 'rgba(60,54,42,0)'); g.fillStyle = gr; g.fillRect(x, y, w, 200); }
  g.strokeStyle = `rgba(70,62,50,${pale ? 0.12 : 0.35})`; g.lineWidth = 1;
  for (let i = 0; i < 6; i++) { let x = R() * S, y = R() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (R() - 0.5) * 30; y += R() * 25; g.lineTo(x, y); } g.stroke(); }
  return tex(c, renderer);
}
// wallpaper in the flats: faded stripes with a small lozenge between them, stains and a tide line (1 tile = 2 m)
function paperTex(renderer) {
  const S = 512, [c, g] = canvas(S), R = rng(32);
  g.fillStyle = '#cfc3a4'; g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 64) {
    g.fillStyle = 'rgba(120,96,70,0.22)'; g.fillRect(x + 6, 0, 3, S); g.fillRect(x + 13, 0, 1, S);
    for (let y = 16; y < S; y += 48) { g.fillStyle = 'rgba(126,84,70,0.3)'; g.beginPath(); g.moveTo(x + 40, y - 7); g.lineTo(x + 46, y); g.lineTo(x + 40, y + 7); g.lineTo(x + 34, y); g.fill(); }
  }
  speckle(g, S, 9000, ['#b8ab8c', '#ddd2b6'], 0.35, R, 1.4);
  blots(g, S, 6, 'rgba(120,96,50,1)', 0.18, R, 30, 90);
  const gr = g.createLinearGradient(0, S * 0.86, 0, S); gr.addColorStop(0, 'rgba(90,70,40,0)'); gr.addColorStop(1, 'rgba(90,70,40,0.35)'); g.fillStyle = gr; g.fillRect(0, S * 0.86, S, S * 0.14);
  return tex(c, renderer);
}
// floorboards (1 tile = 2 m, 13 boards across)
function boardsTex(renderer) {
  const S = 512, [c, g] = canvas(S), R = rng(33), n = 13, bw = S / n;
  for (let i = 0; i < n; i++) {
    let y = -R() * 200;
    while (y < S) {
      const L = 120 + R() * 220, t = 0.75 + R() * 0.35;
      g.fillStyle = `rgb(${Math.round(112 * t)},${Math.round(80 * t)},${Math.round(54 * t)})`; g.fillRect(i * bw, y, bw, L);
      for (let k = 0; k < 14; k++) { g.fillStyle = `rgba(60,40,24,${0.15 + R() * 0.15})`; g.fillRect(i * bw + R() * bw, y, 1, L); }
      g.fillStyle = 'rgba(25,16,8,0.7)'; g.fillRect(i * bw, y, bw, 2);
      g.fillStyle = 'rgba(30,20,12,0.6)'; for (const d of [6, bw - 8]) { g.fillRect(i * bw + d, y + 8, 2, 2); g.fillRect(i * bw + d, y + L - 10, 2, 2); }
      y += L;
    }
    g.fillStyle = 'rgba(20,12,6,0.8)'; g.fillRect(i * bw, 0, 2, S);
  }
  blots(g, S, 6, 'rgba(30,22,14,1)', 0.25, R, 20, 70);
  speckle(g, S, 6000, ['rgba(200,180,150,1)', 'rgba(40,30,20,1)'], 0.15, R, 1.5);
  return tex(c, renderer);
}
// corridor lino: grey-green, worn paler down the middle, a speckle in it (1 tile = 2 m)
function linoTex(renderer) {
  const S = 256, [c, g] = canvas(S), R = rng(41);
  g.fillStyle = '#5d665c'; g.fillRect(0, 0, S, S);
  speckle(g, S, 9000, ['#4f584f', '#6c756a', '#7b8478', '#3f463f'], 0.5, R, 1.4);
  blots(g, S, 5, 'rgba(150,155,140,1)', 0.12, R, 30, 80);
  g.fillStyle = 'rgba(25,28,24,0.6)'; for (const x of [0, S / 2]) g.fillRect(x, 0, 2, S);
  return tex(c, renderer);
}
// the photo layout's ground, one picture for the whole courtyard (40 px a metre): a paved walk round the walls, grass
// panels, paths from the grass's corners and across the middle to a path round the circle, stone edging
function courtTex(renderer, plan) {
  const K = 40, C = CY.court, Wm = C.x1 - C.x0, Dm = C.z1 - C.z0, [c, g] = canvas(Wm * K, Dm * K), R = rng(42);
  const X = x => (x - C.x0) * K, Z = z => (z - C.z0) * K;
  // pale stone flags everywhere first
  g.fillStyle = '#8d8a82'; g.fillRect(0, 0, c.width, c.height);
  const fw = 0.6 * K, fh = 0.4 * K;
  for (let r = 0; r * fh < c.height; r++) for (let k = -1; k * fw < c.width; k++) {
    const t = 0.86 + R() * 0.2, x = k * fw + (r % 2) * fw / 2;
    g.fillStyle = `rgb(${Math.round(182 * t)},${Math.round(178 * t)},${Math.round(168 * t)})`; g.fillRect(x + 1.5, r * fh + 1.5, fw - 3, fh - 3);
  }
  speckle(g, c.width, 40000, ['#9f9b92', '#c4c0b7', '#a8a49b'], 0.3, R, 1.6, c.height);
  // the grass panels
  const G = plan.grass;
  g.save(); g.beginPath(); g.rect(X(G.x0), Z(G.z0), (G.x1 - G.x0) * K, (G.z1 - G.z0) * K); g.clip();
  g.fillStyle = '#3c4a2c'; g.fillRect(X(G.x0), Z(G.z0), (G.x1 - G.x0) * K, (G.z1 - G.z0) * K);
  for (let i = 0; i < 90000; i++) { const x = X(G.x0) + R() * (G.x1 - G.x0) * K, y = Z(G.z0) + R() * (G.z1 - G.z0) * K, t = R(); g.strokeStyle = `rgba(${70 + t * 45},${92 + t * 50},${46 + t * 22},0.7)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 2.5, y - 2 - R() * 4); g.stroke(); }
  blots(g, c.width, 14, 'rgba(80,70,40,1)', 0.18, R, 30, 90, c.height);
  // the paths (stone edging first, then the path's own small pavers)
  const pat = (() => { const [pc, pg] = canvas(32, 32); pg.fillStyle = '#827e75'; pg.fillRect(0, 0, 32, 32); for (const [x, y] of [[0, 0], [16, 0], [8, 16], [24, 16], [-8, 16]]) { const t = 0.9 + R() * 0.15; pg.fillStyle = `rgb(${Math.round(190 * t)},${Math.round(184 * t)},${Math.round(172 * t)})`; pg.fillRect(x + 1, y + 1, 14, 14); } return g.createPattern(pc, 'repeat'); })();
  const cx = X(plan.circle.x), cz = Z(plan.circle.z), pw = 1.6 * K;
  const paths = [[X(G.x0), Z(G.z0)], [X(G.x1), Z(G.z0)], [X(G.x0), Z(G.z1)], [X(G.x1), Z(G.z1)]].map(([x, y]) => [x, y, cx, cz]);
  paths.push([X(G.x0), cz, X(G.x1), cz], [cx, Z(G.z0), cx, Z(G.z1)]);
  for (const [style, w] of [['#6f6b62', pw + 8], [pat, pw]]) {
    g.strokeStyle = style; g.lineWidth = w; g.lineCap = 'butt';
    for (const [a, b2, x2, y2] of paths) { g.beginPath(); g.moveTo(a, b2); g.lineTo(x2, y2); g.stroke(); }
    g.fillStyle = style; g.beginPath(); g.arc(cx, cz, (plan.circle.r + 1.6) * K + (w - pw) / 2, 0, Math.PI * 2); g.fill();
  }
  g.restore();
  // the grass's stone edging
  g.strokeStyle = '#a19d93'; g.lineWidth = 6; g.strokeRect(X(G.x0), Z(G.z0), (G.x1 - G.x0) * K, (G.z1 - G.z0) * K);
  blots(g, c.width, 10, 'rgba(40,38,34,1)', 0.12, R, 30, 120, c.height);
  return tex(c, renderer, false);
}
// the frosted glass roof seen from below: big pale panes in a dark steel grid (1 tile = 2.5 m)
function roofGlassTex(renderer) {
  const S = 256, [c, g] = canvas(S), R = rng(43);
  const gr = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S * 0.7); gr.addColorStop(0, '#e2e3ee'); gr.addColorStop(1, '#bcbdcc');
  g.fillStyle = gr; g.fillRect(0, 0, S, S);
  blots(g, S, 4, 'rgba(120,118,130,1)', 0.16, R, 20, 60);
  g.fillStyle = '#25272c'; g.fillRect(0, 0, S, 7); g.fillRect(0, 0, 7, S); g.fillRect(0, S / 2 - 2, S, 3);
  return tex(c, renderer);
}
function ceilTex(renderer) {
  const S = 256, [c, g] = canvas(S), R = rng(34);
  g.fillStyle = '#c9c3b4'; g.fillRect(0, 0, S, S);
  speckle(g, S, 6000, ['#bbb5a5', '#d6d0c2'], 0.4, R, 1.4);
  blots(g, S, 4, 'rgba(120,100,60,1)', 0.25, R, 14, 50);
  g.strokeStyle = 'rgba(80,74,64,0.4)'; g.lineWidth = 1;
  for (let i = 0; i < 3; i++) { let x = R() * S, y = R() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 40; y += (R() - 0.5) * 40; g.lineTo(x, y); } g.stroke(); }
  return tex(c, renderer);
}
function concTex(renderer) {
  const S = 256, [c, g] = canvas(S), R = rng(35);
  g.fillStyle = '#8a877f'; g.fillRect(0, 0, S, S);
  speckle(g, S, 16000, ['#7b7870', '#99968e', '#837f78'], 0.45, R, 1.3);
  blots(g, S, 6, 'rgba(50,48,42,1)', 0.2, R, 14, 60);
  return tex(c, renderer);
}
// the courtyard's paving: grey-buff stone flags in a running bond (1 tile = 2.4 m)
function paveTex(renderer) {
  const S = 512, [c, g] = canvas(S), R = rng(36), rowH = S / 6, flag = S / 4;
  g.fillStyle = '#3d3b37'; g.fillRect(0, 0, S, S);
  for (let r = 0; r < 6; r++) for (let k = -1; k < 5; k++) {
    const x = k * flag + (r % 2) * flag / 2, t = 0.8 + R() * 0.3;
    g.fillStyle = `rgb(${Math.round(128 * t)},${Math.round(122 * t)},${Math.round(110 * t)})`;
    g.fillRect(x + 3, r * rowH + 3, flag - 6, rowH - 6);
    g.save(); g.beginPath(); g.rect(x + 3, r * rowH + 3, flag - 6, rowH - 6); g.clip();
    speckle(g, S, 500, ['#6d6a62', '#a39f95', '#8d897f'], 0.5, R, 1.6);
    if (R() < 0.3) blots(g, S, 1, 'rgba(40,38,34,1)', 0.25, R, 10, 30);
    g.restore();
  }
  return tex(c, renderer);
}
function grassTex(renderer) {
  const S = 256, [c, g] = canvas(S), R = rng(37);
  g.fillStyle = '#2f3a22'; g.fillRect(0, 0, S, S);
  for (let i = 0; i < 9000; i++) { const x = R() * S, y = R() * S, t = R(); g.strokeStyle = `rgba(${60 + t * 50},${80 + t * 50},${36 + t * 20},0.7)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (R() - 0.5) * 3, y - 3 - R() * 5); g.stroke(); }
  blots(g, S, 5, 'rgba(70,58,34,1)', 0.25, R, 10, 30);
  return tex(c, renderer);
}
// the wooden circle round the trapdoor: planks across it, a dark iron band at the rim (drawn on the disc)
function circleTex(renderer) {
  const S = 1024, [c, g] = canvas(S), R = rng(38), n = 22, bw = S / n;
  for (let i = 0; i < n; i++) {
    const t = 0.7 + R() * 0.35;
    g.fillStyle = `rgb(${Math.round(98 * t)},${Math.round(68 * t)},${Math.round(44 * t)})`; g.fillRect(0, i * bw, S, bw);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(50,32,18,${0.12 + R() * 0.15})`; g.fillRect(0, i * bw + R() * bw, S, 1); }
    g.fillStyle = 'rgba(18,11,6,0.85)'; g.fillRect(0, i * bw, S, 3);
    const cut = R() * S; g.fillRect(cut, i * bw, 3, bw);
  }
  // nail heads in rows (the planks are nailed to joists underneath)
  g.fillStyle = 'rgba(30,26,22,0.9)';
  for (let x = S * 0.12; x < S; x += S * 0.19) for (let i = 0; i < n; i++) { g.fillRect(x, i * bw + 7, 4, 4); g.fillRect(x, i * bw + bw - 11, 4, 4); }
  blots(g, S, 10, 'rgba(25,16,8,1)', 0.25, R, 30, 120);
  // the rim
  const ctr = S / 2;
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = '#000'; g.beginPath(); g.arc(ctr, ctr, ctr - 2, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#1e1b18'; g.lineWidth = 22; g.beginPath(); g.arc(ctr, ctr, ctr - 13, 0, Math.PI * 2); g.stroke();
  g.strokeStyle = 'rgba(120,90,60,0.35)'; g.lineWidth = 2; g.beginPath(); g.arc(ctr, ctr, ctr - 25, 0, Math.PI * 2); g.stroke();
  for (let a = 0; a < Math.PI * 2; a += Math.PI / 18) { g.fillStyle = '#4a4540'; g.beginPath(); g.arc(ctr + Math.cos(a) * (ctr - 13), ctr + Math.sin(a) * (ctr - 13), 4, 0, 7); g.fill(); }
  const t = tex(c, renderer, false);
  return t;
}
// window panes: lit (warm, a curtain or blind drawn) and dark (night glass) in an atlas of 8 × 2
function windowAtlas(renderer, plain = false) {
  const C = 64, [c, g] = canvas(C * 8, C * 2), R = rng(39);
  for (let k = 0; k < 8; k++) {
    // lit
    let x = k * C;
    const gr = g.createRadialGradient(x + C / 2, C * 0.55, 4, x + C / 2, C * 0.5, C * 0.75);
    gr.addColorStop(0, '#ffd9a0'); gr.addColorStop(1, '#c2753a'); g.fillStyle = gr; g.fillRect(x, 0, C, C);
    if (k % 4 === 0) { g.fillStyle = 'rgba(150,70,40,0.55)'; g.fillRect(x, 0, C * 0.3, C); g.fillRect(x + C * 0.72, 0, C * 0.28, C); }
    else if (k % 4 === 1) { for (let y = 2; y < C * 0.6; y += 5) { g.fillStyle = 'rgba(120,70,40,0.4)'; g.fillRect(x, y, C, 2); } }
    else if (k % 4 === 2) { g.fillStyle = 'rgba(200,170,140,0.45)'; g.fillRect(x, 0, C, C * 0.25); g.fillStyle = 'rgba(60,30,20,0.6)'; g.fillRect(x + C * 0.55, C * 0.5, C * 0.18, C * 0.5); }
    else { g.fillStyle = 'rgba(255,240,210,0.35)'; g.fillRect(x + C * 0.1, C * 0.1, C * 0.8, C * 0.8); }
    // dark
    const y = C;
    const dg = g.createLinearGradient(x, y, x + C, y + C); dg.addColorStop(0, '#1b2233'); dg.addColorStop(0.55, '#0c1019'); dg.addColorStop(1, '#141a27');
    g.fillStyle = dg; g.fillRect(x, y, C, C);
    if (!plain) { g.fillStyle = 'rgba(140,160,200,0.10)'; g.beginPath(); g.moveTo(x + C * 0.15, y + C); g.lineTo(x + C * 0.45, y); g.lineTo(x + C * 0.6, y); g.lineTo(x + C * 0.3, y + C); g.fill(); }
    if (R() < 0.5) { g.fillStyle = 'rgba(40,36,40,0.7)'; g.fillRect(x, y, C * 0.22, C); g.fillRect(x + C * 0.78, y, C * 0.22, C); }
  }
  return tex(c, renderer, false);
}
// flat numbers by the doors, signs (our own wording)
function labelAtlas(renderer, labels) {
  const CW = 128, CH = 64, cols = 8, rows = Math.ceil(labels.length / cols), [c, g] = canvas(CW * cols, Math.max(CH, CH * rows));
  labels.forEach((L, i) => {
    const x = (i % cols) * CW, y = Math.floor(i / cols) * CH;
    g.fillStyle = L.plate || '#e6e0cc'; g.fillRect(x + 3, y + 3, CW - 6, CH - 6);
    g.strokeStyle = L.ink || '#24314a'; g.lineWidth = 3; g.strokeRect(x + 7, y + 7, CW - 14, CH - 14);
    g.fillStyle = L.ink || '#24314a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = L.px || 40;
    g.font = `bold ${px}px Arial, sans-serif`;
    while (g.measureText(L.text).width > CW - 22 && px > 12) { px -= 2; g.font = `bold ${px}px Arial, sans-serif`; }
    g.fillText(L.text, x + CW / 2, y + CH / 2 + 2);
    L.uv = [x / c.width, 1 - (y + CH) / c.height, (x + CW) / c.width, 1 - y / c.height];
  });
  return tex(c, renderer, false);
}

// ---------- the keys: an old brass door key (bow, shank, bit), ~13 cm long ----------
const BRASS = () => new THREE.MeshStandardMaterial({ color: '#c39a45', metalness: 0.75, roughness: 0.32, emissive: '#2a1c06', emissiveIntensity: 0.6 });
export function keyGeometry() {
  const parts = [], m4 = new THREE.Matrix4();
  const bow = new THREE.TorusGeometry(0.024, 0.0065, 6, 16); bow.translate(0, 0, 0); parts.push(bow);
  const shank = new THREE.CylinderGeometry(0.0055, 0.0055, 0.085, 8); shank.rotateZ(Math.PI / 2); shank.translate(0.066, 0, 0); parts.push(shank);
  for (const [x, w, h] of [[0.095, 0.012, 0.03], [0.083, 0.008, 0.022]]) { const b = new THREE.BoxGeometry(w, h, 0.006); b.translate(x, -h / 2, 0); parts.push(b); }
  const collar = new THREE.CylinderGeometry(0.009, 0.009, 0.01, 8); collar.rotateZ(Math.PI / 2); collar.translate(0.03, 0, 0); parts.push(collar);
  void m4;
  const pos = [], nor = [];
  for (const g of parts) { const n = g.index ? g.toNonIndexed() : g; pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return out;
}
let keyGeo = null;
export function keyMesh() { keyGeo = keyGeo || keyGeometry(); return new THREE.Mesh(keyGeo, BRASS()); }

export function buildCourtyardScene(world, renderer, gfx = {}) {
  const plan = world.def.cy, Wc = world.w, Dc = world.h;
  const photo = plan.style === 'photo', ROOF = plan.roof || CY.roof;
  const [SKY_TOP, SKY_WEST] = SKY[photo ? 'photo' : 'galleries'];
  const group = new THREE.Group();
  const soft = gfx.effects !== 'low';
  const R = rng(777);
  const T0 = performance.now();
  const cell = (ix, iz) => (ix < 0 || iz < 0 || ix >= Wc || iz >= Dc ? null : world.spans[iz * Wc + ix]);

  // ---------- a voxel copy of the world for the light: 0.5 × 0.25 × 0.5 m, 1 = solid ----------
  const VY = 0.25, NY = Math.ceil((ROOF + 1.2) / VY);
  const occ = new Uint8Array(Wc * Dc * NY);
  // (the photo layout's roof is frosted glass all over: it lets the dusk light through everywhere)
  const blocksLight = s => !s.pen && s.m !== '_door' && s.m !== '_post' && s.m !== '_trunk' && !(plan.glassRoof && s.m === '_ceiling');
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) for (const s of world.spans[iz * Wc + ix]) {
    if (!blocksLight(s)) continue;
    const a = Math.max(0, Math.round(s.y0 / VY)), b = Math.min(NY, Math.max(a + 1, Math.round(s.y1 / VY)));
    for (let iy = a; iy < b; iy++) occ[(iy * Dc + iz) * Wc + ix] = 1;
  }
  const C = CY.court, inCourt = (x, z) => x > C.x0 && x < C.x1 && z > C.z0 && z < C.z1;
  // a straight line from a to b free of anything solid? (the voxels of a and b themselves don't count)
  const clear = (ax, ay, az, bx, by, bz) => {
    let ix = Math.floor(ax / CELL), iy = Math.floor(ay / VY), iz = Math.floor(az / CELL);
    const tx = Math.floor(bx / CELL), ty = Math.floor(by / VY), tz = Math.floor(bz / CELL);
    const dx = bx - ax, dy = by - ay, dz = bz - az, sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx ? Math.abs(CELL / dx) : 1e9, tdy = dy ? Math.abs(VY / dy) : 1e9, tdz = dz ? Math.abs(CELL / dz) : 1e9;
    let tmx = dx ? (dx > 0 ? (ix + 1) * CELL - ax : ax - ix * CELL) / Math.abs(dx) : 1e9;
    let tmy = dy ? (dy > 0 ? (iy + 1) * VY - ay : ay - iy * VY) / Math.abs(dy) : 1e9;
    let tmz = dz ? (dz > 0 ? (iz + 1) * CELL - az : az - iz * CELL) / Math.abs(dz) : 1e9;
    for (let g = 0; g < 900; g++) {
      if (tmx < tmy && tmx < tmz) { if (tmx > 1) return true; ix += sx; tmx += tdx; }
      else if (tmy < tmz) { if (tmy > 1) return true; iy += sy; tmy += tdy; }
      else { if (tmz > 1) return true; iz += sz; tmz += tdz; }
      if (ix === tx && iy === ty && iz === tz) return true;
      if (ix < 0 || iz < 0 || ix >= Wc || iz >= Dc || iy < 0) return false;
      if (iy < NY && occ[(iy * Dc + iz) * Wc + ix]) return false;
    }
    return true;
  };
  // a ray towards the sky: out through a skylight (1) or not (0); and how far it got (for the corners' darkness)
  const ray = { lit: 0, t: 0 };
  const TOPY = NY * VY;
  const skyRay = (px, py, pz, dx, dy, dz) => {
    // (the photo layout: the courtyard is an empty box under its glass roof — a ray that starts in it reaches the roof
    // if it stays inside the four walls on the way up, and hits a wall if not)
    if (plan.glassRoof && px > C.x0 && px < C.x1 && pz > C.z0 && pz < C.z1 && dy > 1e-4) {
      const t = (TOPY - py) / dy;
      let tw = t;
      if (dx > 1e-6) tw = Math.min(tw, (C.x1 - px) / dx); else if (dx < -1e-6) tw = Math.min(tw, (C.x0 - px) / dx);
      if (dz > 1e-6) tw = Math.min(tw, (C.z1 - pz) / dz); else if (dz < -1e-6) tw = Math.min(tw, (C.z0 - pz) / dz);
      ray.lit = tw >= t ? 1 : 0; ray.t = tw; return;
    }
    let ix = Math.floor(px / CELL), iy = Math.floor(py / VY), iz = Math.floor(pz / CELL);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-6 ? Math.abs(CELL / dx) : 1e9, tdy = dy > 1e-6 ? VY / dy : 1e9, tdz = Math.abs(dz) > 1e-6 ? Math.abs(CELL / dz) : 1e9;
    let tmx = Math.abs(dx) > 1e-6 ? (dx > 0 ? (ix + 1) * CELL - px : px - ix * CELL) / Math.abs(dx) : 1e9;
    let tmy = dy > 1e-6 ? ((iy + 1) * VY - py) / dy : 1e9;
    let tmz = Math.abs(dz) > 1e-6 ? (dz > 0 ? (iz + 1) * CELL - pz : pz - iz * CELL) / Math.abs(dz) : 1e9;
    for (let g = 0; g < 1200; g++) {
      let t;
      if (tmx < tmy && tmx < tmz) { t = tmx; ix += sx; tmx += tdx; }
      else if (tmy < tmz) { t = tmy; iy++; tmy += tdy; }
      else { t = tmz; iz += sz; tmz += tdz; }
      if (ix < 0 || iz < 0 || ix >= Wc || iz >= Dc) { ray.lit = 0; ray.t = t; return; }
      if (iy >= NY) { ray.lit = inCourt(px + dx * t, pz + dz * t) ? 1 : 0; ray.t = t; return; }
      if (occ[(iy * Dc + iz) * Wc + ix]) { ray.lit = 0; ray.t = t; return; }
    }
    ray.lit = 0; ray.t = 99;
  };
  // the directions the sky is sampled in: spread over the upper half, more of them steep (where the skylights are)
  const NS = soft ? 24 : 12, DIRS = [];
  for (let i = 0; i < NS; i++) {
    const u = (i + 0.5) / NS, v = ((i * 0.618034) % 1), ct = Math.sqrt(1 - u * 0.92), st = Math.sqrt(1 - ct * ct), ph = v * Math.PI * 2;
    const d = [st * Math.cos(ph), ct, st * Math.sin(ph)];
    const warm = Math.max(0, -d[0]) * (1 - d[1]) * 1.6;
    DIRS.push({ d, col: [0, 1, 2].map(c => SKY_TOP[c] + (SKY_WEST[c] - SKY_TOP[c]) * Math.min(1, warm)) });
  }
  const upSum = DIRS.reduce((a, D) => a + D.d[1], 0);
  const marks = { occ: performance.now() - T0 };

  // ---------- the lamps, by 4 m buckets ----------
  const lights = plan.lights.filter(L => L.k > 0);
  const RANGE = { bulb: 11, win: 9, wall: 10, post: 16 };
  // (for each 4 m square of the map, the lamps that can reach any of it: worked out once)
  const QB = 4, QW = Math.ceil(Wc * CELL / QB), QD = Math.ceil(Dc * CELL / QB), near4 = [];
  for (let bz = 0; bz < QD; bz++) for (let bx = 0; bx < QW; bx++) {
    const cx = (bx + 0.5) * QB, cz = (bz + 0.5) * QB, list = [];
    lights.forEach((L, i) => { if (Math.hypot(L.x - cx, L.z - cz) < (RANGE[L.kind] || 10) + QB * 0.75) list.push(i); });
    near4.push(list);
  }
  const NONE = [];
  const nearLights = (x, z) => { const bx = Math.floor(x / QB), bz = Math.floor(z / QB); return bx < 0 || bz < 0 || bx >= QW || bz >= QD ? NONE : near4[bz * QW + bx]; };
  // direct light at a point with normal n (the point already nudged off its surface) → out[0..2]; sky share and AO in out[3], out[4]
  const direct = (px, py, pz, nx, ny, nz, out, nSky = NS) => {
    out[0] = out[1] = out[2] = 0;
    for (const i of nearLights(px, pz)) {
      const L = lights[i], dx = L.x - px, dy = L.y - py, dz = L.z - pz, d2 = dx * dx + dy * dy + dz * dz, rg = RANGE[L.kind] || 10;
      if (d2 > rg * rg) continue;
      const d = Math.sqrt(d2) || 1e-3, cr = (nx * dx + ny * dy + nz * dz) / d;
      if (cr <= 0) continue;
      let k = L.k * cr / (1 + d2 * (L.kind === 'post' ? 0.07 : 0.32)) * (1 - d / rg);
      if (L.kind === 'bulb') k *= dy > 0 ? 1 : 0.45;                        // a shade over the bulb: less light upwards
      if (L.n) { const f = -(L.n[0] * dx + L.n[1] * dy + L.n[2] * dz) / d; if (f <= 0) continue; k *= 0.25 + 0.75 * f; }      // (a window / a wall lamp: only outwards)
      if (k < 0.002) continue;
      if (!clear(px, py, pz, L.x, L.y, L.z)) continue;
      out[0] += k * L.col[0]; out[1] += k * L.col[1]; out[2] += k * L.col[2];
    }
    // the sky
    let sr = 0, sg = 0, sb = 0, open = 0, nW = 0;
    const step = Math.max(1, Math.round(NS / nSky));
    for (let i = 0; i < NS; i += step) {
      const D = DIRS[i], c = nx * D.d[0] + ny * D.d[1] + nz * D.d[2];
      if (c <= 0) continue;
      skyRay(px, py, pz, D.d[0], D.d[1], D.d[2]);
      nW += 1;
      if (ray.t > 1.4) open++;
      if (ray.lit) { sr += D.col[0] * c; sg += D.col[1] * c; sb += D.col[2] * c; }
    }
    const k = (photo ? 1.75 : 2.3) * step / upSum;
    out[0] += sr * k; out[1] += sg * k; out[2] += sb * k;
    out[3] = (sr + sg + sb) * k;
    out[4] = nW ? 0.45 + 0.55 * open / nW : 0.6;
    return out;
  };

  // ---------- bounced light: each storey's floor light, spread through open space (1 m grid) ----------
  const BW = Math.ceil(Wc / 2), BD = Math.ceil(Dc / 2), NSTO = Math.ceil(ROOF / STOREY), tmp = new Float32Array(5);
  const bounce = [];
  const openAt = (x, y, z) => { const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL), iy = Math.floor(y / VY); return ix >= 0 && iz >= 0 && ix < Wc && iz < Dc && iy >= 0 && iy < NY && !occ[(iy * Dc + iz) * Wc + ix]; };
  for (let s = 0; s < NSTO; s++) {
    const y = s * STOREY, val = new Float32Array(BW * BD * 3), open = new Uint8Array(BW * BD);
    for (let bz = 0; bz < BD; bz++) for (let bx = 0; bx < BW; bx++) {
      const x = bx * 1 + 0.5, z = bz * 1 + 0.5;
      if (!openAt(x, y + 1.0, z) || !openAt(x, y + 0.4, z)) continue;
      open[bz * BW + bx] = 1;
      // the floor here (or the open air of the courtyard), facing up
      let fy = y + 0.1;
      for (let k = 0; k < 6 && !openAt(x, fy, z); k++) fy += 0.25;
      direct(x, fy, z, 0, 1, 0, tmp, soft ? 8 : 6);
      val.set([tmp[0], tmp[1], tmp[2]], (bz * BW + bx) * 3);
    }
    // spread it round (walls stop it): 18 rounds of each open cell taking the mean of itself and its open neighbours
    let a = val, b = new Float32Array(val.length);
    for (let it = 0; it < 18; it++) {
      for (let bz = 0; bz < BD; bz++) for (let bx = 0; bx < BW; bx++) {
        const i = bz * BW + bx;
        if (!open[i]) continue;
        let r = a[i * 3] * 2, g = a[i * 3 + 1] * 2, bb = a[i * 3 + 2] * 2, n = 2;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const jx = bx + dx, jz = bz + dz;
          if (jx < 0 || jz < 0 || jx >= BW || jz >= BD || !open[jz * BW + jx]) continue;
          const j = jz * BW + jx; r += a[j * 3]; g += a[j * 3 + 1]; bb += a[j * 3 + 2]; n++;
        }
        b[i * 3] = r / n; b[i * 3 + 1] = g / n; b[i * 3 + 2] = bb / n;
      }
      [a, b] = [b, a];
    }
    bounce.push({ v: a, open, raw: val });
  }
  marks.bounce = performance.now() - T0;
  const bounceAt = (s, x, z, out) => {
    const B = bounce[Math.max(0, Math.min(NSTO - 1, s))], bx = Math.floor(x), bz = Math.floor(z);
    let r = 0, g = 0, b = 0, n = 0;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const jx = bx + dx, jz = bz + dz;
      if (jx < 0 || jz < 0 || jx >= BW || jz >= BD) continue;
      const j = jz * BW + jx;
      if (!B.open[j]) continue;
      const w = (dx || dz) ? 0.5 : 1;
      r += B.v[j * 3] * w; g += B.v[j * 3 + 1] * w; b += B.v[j * 3 + 2] * w; n += w;
    }
    out[0] = n ? r / n : 0; out[1] = n ? g / n : 0; out[2] = n ? b / n : 0;
    return out;
  };

  // ---------- the finished light at a point on a surface ----------
  const bo = new Float32Array(3), out5 = new Float32Array(5);
  const shade = (x, y, z, nx, ny, nz, nSky = NS) => {
    const px = x + nx * 0.07, py = y + ny * 0.07, pz = z + nz * 0.07;
    direct(px, py, pz, nx, ny, nz, out5, nSky);
    const s = ny > 0.5 ? Math.round(y / STOREY) : Math.floor((y - (ny < -0.5 ? 0.12 : 0)) / STOREY);
    bounceAt(s, px, pz, bo);
    const ao = out5[4], kb = ny < -0.5 ? 0.75 : ny > 0.5 ? 0.35 : 0.5;
    return [0, 1, 2].map(c => Math.min(1.6, out5[c] + (bo[c] * kb + AMB[c]) * ao));
  };

  // ---------- where each cell is: in which room (per floor), the stairwell, the lift ----------
  const roomOf = [...Array(CY.floors)].map(() => new Int16Array(Wc * Dc).fill(-1));
  plan.rooms.forEach((r, k) => {
    for (let iz = Math.round(r.z0 / CELL); iz < Math.round(r.z1 / CELL); iz++) for (let ix = Math.round(r.x0 / CELL); ix < Math.round(r.x1 / CELL); ix++) roomOf[r.f][iz * Wc + ix] = k;
  });
  const roomAtP = (x, y, z) => { const f = Math.max(0, Math.min(CY.floors - 1, Math.floor((y + 0.05) / STOREY))); const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL); return ix < 0 || iz < 0 || ix >= Wc || iz >= Dc || y > CY.top ? -1 : roomOf[f][iz * Wc + ix]; };
  const W = plan.well, inR = (r, x, z, p = 0) => x > r[0] - p && x < r[2] + p && z > r[1] - p && z < r[3] + p;
  // (the galleries' stairwell; the photo layout's four stairwells and its corridors: painted walls)
  const inWell = (x, z) => (W && x > W.x0 && x < W.x1 && z > W.z0 && z < W.z1 + 0.5) || (plan.wells || []).some(o => inR(o.rect, x, z, 0.01)) || (plan.halls || []).some(r => inR(r, x, z, 0.01));
  const inHall = (x, z) => (plan.halls || []).some(r => inR(r, x, z)) || (plan.wells || []).some(o => inR(o.rect, x, z));
  const LF = plan.lift, inShaft = (x, z) => x > LF.shaft[0] && x < LF.shaft[2] && z > LF.z0 && z < LF.shaft[3];
  // each room's wallpaper colour (a few faded ones)
  const PAPERS = [[1, 1, 1], [0.92, 1.0, 0.9], [1.0, 0.9, 0.86], [0.88, 0.93, 1.0], [1.0, 0.97, 0.82], [0.86, 0.84, 0.8]];
  const paperOf = plan.rooms.map(() => PAPERS[Math.floor(R() * PAPERS.length)]);

  // ---------- the mesher: every visible face of every span, with shared lit corners ----------
  const MATS = ['plaster', 'paper', 'boards', 'ceil', 'conc', 'pave', 'grass', 'curb', 'roof', 'shaft', 'well', 'court', 'lino'];
  const buf = Object.fromEntries(MATS.map(m => [m, { pos: [], uv: [], col: [], alb: [], idx: [], map: new Map() }]));
  const vert = (m, x, y, z, nx, ny, nz, u, v, tint) => {
    const B = buf[m];
    const key = `${Math.round(x * 100)},${Math.round(y * 100)},${Math.round(z * 100)},${nx},${ny},${nz},${Math.round(u * 40)},${Math.round(v * 40)},${tint ? tint[0] + tint[1] * 3 + tint[2] * 7 : 0}`;
    let i = B.map.get(key);
    if (i !== undefined) return i;
    i = B.pos.length / 3;
    const inside = x < C.x0 - 0.6 || x > C.x1 + 0.6 || z < C.z0 - 0.6 || z > C.z1 + 0.6;
    const s = shade(x, y, z, nx, ny, nz, inside ? 4 : NS), t = tint || [1, 1, 1];
    B.pos.push(x, y, z); B.uv.push(u, v); B.col.push(s[0] * t[0], s[1] * t[1], s[2] * t[2]); B.alb.push(t[0], t[1], t[2]);
    B.map.set(key, i);
    return i;
  };
  const flat = (m, x0, z0, x1, z1, y, ny, sc, tint) => {
    const P = (x, z) => vert(m, x, y, z, 0, ny, 0, x / sc, z / sc, tint);
    const a = P(x0, z0), b = P(x1, z0), c = P(x0, z1), d = P(x1, z1);
    if (ny > 0) buf[m].idx.push(a, c, d, a, d, b); else buf[m].idx.push(a, b, d, a, d, c);
  };
  const drawn = s => (s.m[0] !== '_' || s.m === '_ceiling') && s.y0 < ROOF + 0.5;
  const ROWS = [];
  for (let s = 0; s < NSTO; s++) for (const r of s < CY.floors ? [0, 0.12, 1.1, 2.1, 2.2, 2.6, 2.9] : [0, 1.6]) ROWS.push(s * STOREY + r);
  ROWS.push(ROOF);
  const inBed = (x, z) => plan.beds.some(b => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1);
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // a wall face's look from what is in front of it
  const wallMat = (x, y, z, nx, nz) => {
    const fx = x + nx * 0.25, fz = z + nz * 0.25;
    const k = roomAtP(fx, y + 0.01, fz);
    if (k >= 0) return ['paper', paperOf[k]];
    if (inWell(fx, fz) && y < CY.top) return ['well', null];
    if (inShaft(fx, fz)) return ['shaft', null];
    return ['plaster', null];
  };
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) {
    const spans = world.spans[iz * Wc + ix], x0 = ix * CELL, z0 = iz * CELL, x1 = x0 + CELL, z1 = z0 + CELL, cx = x0 + 0.25, cz = z0 + 0.25;
    const vis = spans.filter(drawn);
    // the ground
    if (!vis.some(s => s.y0 <= 0.01) && !(spans.length === 1 && spans[0].m === 'mass')) {
      const T = plan.trap;
      if (inCourt(cx, cz)) {
        if (!(cx > T.x0 && cx < T.x1 && cz > T.z0 && cz < T.z1)) {
          // (the photo layout: one picture over the whole courtyard; its uv is the courtyard's own 0…1)
          if (photo) { const P = (x, z) => vert('court', x, 0, z, 0, 1, 0, (x - C.x0) / (C.x1 - C.x0), 1 - (z - C.z0) / (C.z1 - C.z0)); const a = P(x0, z0), b = P(x1, z0), c2 = P(x0, z1), d = P(x1, z1); buf.court.idx.push(a, c2, d, a, d, b); }
          else flat('pave', x0, z0, x1, z1, 0, 1, 2.4);
        }
      } else if (!(cx > LF.x0 && cx < LF.x1 && cz > LF.z0 && cz < LF.z1)) {      // (the lift car has its own floor)
        const k = roomAtP(cx, 0.05, cz);
        flat(k >= 0 ? 'boards' : inHall(cx, cz) ? 'lino' : 'conc', x0, z0, x1, z1, 0, 1, k >= 0 ? 2 : 3);
      }
    }
    for (const s of vis) {
      const y1 = Math.min(s.y1, ROOF + 0.4), isRoof = s.m === '_ceiling';
      // its top (unless something sits right on it)
      if (!isRoof && y1 < ROOF - 0.01 && !vis.some(t => t !== s && t.y0 <= y1 + 0.001 && t.y1 > y1 + 0.001)) {
        const k = roomAtP(cx, y1 + 0.05, cz);
        const m = s.m === 'bed' ? 'grass' : k >= 0 ? 'boards' : s.m === 'mass' && photo && inHall(cx, cz) ? 'lino' : 'conc';
        flat(m, x0, z0, x1, z1, y1, 1, m === 'grass' ? 2 : m === 'boards' ? 2 : 3);
      }
      // its underside
      if (s.y0 > 0.01 && !vis.some(t => t !== s && t.y1 >= s.y0 - 0.001 && t.y0 < s.y0 - 0.001)) {
        const k = roomAtP(cx, s.y0 - 0.1, cz);
        flat(isRoof ? 'roof' : k >= 0 ? 'ceil' : 'conc', x0, z0, x1, z1, s.y0, -1, 3);
      }
      for (const [nx, nz] of SIDES) {
        const nb = cell(ix + nx, iz + nz);
        if (!nb) continue;
        let parts = [[s.y0, y1]];
        for (const t of nb) {
          if (!drawn(t)) continue;
          const t1 = Math.min(t.y1, ROOF + 0.4), next = [];
          for (const [a, b] of parts) { if (t1 <= a || t.y0 >= b) { next.push([a, b]); continue; } if (t.y0 > a + 0.001) next.push([a, t.y0]); if (t1 < b - 0.001) next.push([t1, b]); }
          parts = next;
        }
        if (!parts.length) continue;
        const ends = nx === 1 ? [[x1, z1], [x1, z0]] : nx === -1 ? [[x0, z0], [x0, z1]] : nz === 1 ? [[x0, z1], [x1, z1]] : [[x1, z0], [x0, z0]];
        const ua = nx ? ends[0][1] : ends[0][0], ub = nx ? ends[1][1] : ends[1][0];
        for (const [a, b] of parts) {
          const rows = [a, ...ROWS.filter(y => y > a + 0.01 && y < b - 0.01), b];
          for (let r = 0; r < rows.length - 1; r++) {
            const ya = rows[r], yb = rows[r + 1];
            const [m, tint] = isRoof ? ['roof', null] : s.m === 'bed' ? ['curb', null] : s.m === 'stair' || s.m === 'deck' ? ['conc', null] : wallMat((ends[0][0] + ends[1][0]) / 2, (ya + yb) / 2, (ends[0][1] + ends[1][1]) / 2, nx, nz);
            const sc = m === 'paper' ? 2 : m === 'plaster' ? 4 : 3;
            const V = (e, y, u) => vert(m, e[0], y, e[1], nx, 0, nz, u / sc, y / sc, tint);
            buf[m].idx.push(...((A, B2, C2, D2) => [A, B2, C2, A, C2, D2])(V(ends[0], ya, ua), V(ends[1], ya, ub), V(ends[1], yb, ub), V(ends[0], yb, ua)));
          }
        }
      }
    }
  }
  const makeMesh = (m, material) => {
    const B = buf[m];
    if (!B.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
    g.setAttribute('aAlb', new THREE.Float32BufferAttribute(B.alb, 3));
    g.setIndex(B.idx);
    g.computeVertexNormals(); g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, material);
    group.add(mesh);
    return mesh;
  };
  const conc = concTex(renderer), plaster = plasterTex(renderer, photo);
  makeMesh('plaster', cyMaterial({ map: plaster }));
  makeMesh('paper', cyMaterial({ map: paperTex(renderer) }));
  makeMesh('boards', cyMaterial({ map: boardsTex(renderer) }));
  makeMesh('ceil', cyMaterial({ map: ceilTex(renderer) }));
  makeMesh('conc', cyMaterial({ map: conc }));
  makeMesh('pave', cyMaterial({ map: paveTex(renderer) }));
  makeMesh('grass', cyMaterial({ map: grassTex(renderer) }));
  makeMesh('curb', cyMaterial({ map: conc, color: '#b4ad9e' }));
  makeMesh('roof', cyMaterial({ map: conc, color: '#3a3d44' }));
  makeMesh('shaft', cyMaterial({ map: conc, color: '#8c8478' }));
  makeMesh('well', cyMaterial({ map: photo ? plasterTex(renderer) : plaster, color: '#9fb2a0' }));
  if (photo) makeMesh('court', cyMaterial({ map: courtTex(renderer, plan) }));
  makeMesh('lino', cyMaterial({ map: linoTex(renderer) }));
  const tMesh = performance.now() - T0;
  marks.mesh = tMesh; marks.verts = MATS.reduce((a, m) => a + buf[m].pos.length / 3, 0);

  // ---------- props, lit at their own corners: furniture, benches, lamp posts, trunks and bushes ----------
  const props = [];
  const nm = new THREE.Matrix3(), v3 = new THREE.Vector3(), n3 = new THREE.Vector3(), cc = new THREE.Color();
  // parts: [{ geo, color, m }] → one geometry: colour = paint × the light at each corner (fewer sky rays: cheap)
  const bakeParts = (parts, nSky = 6) => {
    const pos = [], col = [], alb = [];
    for (const p of parts) {
      const g = p.geo.index ? p.geo.toNonIndexed() : p.geo, P = g.attributes.position, N = g.attributes.normal;
      nm.getNormalMatrix(p.m); cc.set(p.color);
      const cache = new Map();
      for (let i = 0; i < P.count; i++) {
        v3.fromBufferAttribute(P, i).applyMatrix4(p.m); n3.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
        const key = `${Math.round(v3.x * 20)},${Math.round(v3.y * 20)},${Math.round(v3.z * 20)},${Math.round(n3.x * 3)},${Math.round(n3.y * 3)},${Math.round(n3.z * 3)}`;
        let L = cache.get(key);
        if (!L) { L = p.glow ? [1, 1, 1] : shade(v3.x, v3.y, v3.z, n3.x, n3.y, n3.z, nSky); cache.set(key, L); }
        pos.push(v3.x, v3.y, v3.z);
        const k = p.glow || 1;
        col.push(cc.r * L[0] * k, cc.g * L[1] * k, cc.b * L[2] * k); alb.push(cc.r, cc.g, cc.b);
      }
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    out.setAttribute('aAlb', new THREE.Float32BufferAttribute(alb, 3));
    out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
    out.computeVertexNormals(); out.computeBoundingSphere();
    return out;
  };
  const M = (x, y, z, ry = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
  const box = (w, h, d, x, y, z, color, ry = 0) => props.push({ geo: new THREE.BoxGeometry(w, h, d), color, m: M(x, y, z, ry) });
  const cyl = (r0, r1, h, x, y, z, color, seg = 8) => props.push({ geo: new THREE.CylinderGeometry(r0, r1, h, seg), color, m: M(x, y, z) });
  // furniture, in each piece's own frame: along = its length along the wall, deep = out from the wall, yaw: its back to the wall
  const WOOD = ['#5a3d28', '#6b4a30', '#4a3426', '#7a5a3a'], FABRIC = ['#5a4a48', '#4a5560', '#6a5a3a', '#5d3b34'];
  for (const r of plan.rooms) for (const fu of r.furn) {
    const [x0, z0, x1, z1] = fu.rect, y = floorY(r.f), cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0 - 0.04, d = z1 - z0 - 0.04, h = fu.h;
    const wood = WOOD[Math.floor(R() * WOOD.length)], fab = FABRIC[Math.floor(R() * FABRIC.length)];
    switch (fu.kind) {
      case 'wardrobe': box(w, h, d, cx, y + h / 2, cz, wood); box(Math.min(w, d) < 0.6 ? w * 0.98 : w * 0.02, 0.05, Math.min(w, d) < 0.6 ? d * 0.98 : d * 0.02, cx, y + h - 0.12, cz, '#2b1e14'); break;
      case 'shelf': for (const t of [0.06, 0.55, 0.95, 1.35, 1.75]) box(w, 0.04, d, cx, y + t, cz, wood); for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) box(0.04, h, 0.04, cx + sx * (w / 2 - 0.02), y + h / 2, cz + sz * (d / 2 - 0.02), '#3a2a1c'); break;
      case 'counter': box(w, h - 0.04, d, cx, y + (h - 0.04) / 2, cz, '#c9c2ae'); box(w + 0.02, 0.04, d + 0.02, cx, y + h - 0.02, cz, '#7a7468'); break;
      case 'sideboard': box(w, h, d, cx, y + h / 2, cz, wood); break;
      case 'table': box(w, 0.04, d, cx, y + h - 0.02, cz, wood); for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) box(0.05, h - 0.04, 0.05, cx + sx * (w / 2 - 0.06), y + (h - 0.04) / 2, cz + sz * (d / 2 - 0.06), wood); break;
      case 'sofa': box(w, 0.42, d, cx, y + 0.21, cz, fab); box(w * 0.98, 0.1, d * 0.98, cx, y + 0.47, cz, fab); break;
      case 'bed': box(w, 0.3, d, cx, y + 0.15, cz, wood); box(w - 0.04, 0.18, d - 0.04, cx, y + 0.39, cz, '#b8b2a0'); break;
      case 'nightstand': box(w, h, d, cx, y + h / 2, cz, wood); break;
      case 'boxes': box(w * 0.48, 0.5, d, cx - w * 0.25, y + 0.25, cz, '#8a6c44'); box(w * 0.46, 0.7, d * 0.9, cx + w * 0.26, y + 0.35, cz, '#7a5e3a'); break;
      case 'mattress': box(w, h, d, cx, y + h / 2, cz, '#9e9580'); break;
      case 'chair': box(w * 0.9, 0.05, d * 0.9, cx, y + 0.45, cz, wood); for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) box(0.04, 0.45, 0.04, cx + sx * w * 0.38, y + 0.22, cz + sz * d * 0.38, wood); break;
      default: box(w, h, d, cx, y + h / 2, cz, wood);
    }
  }
  // the hook board by each front room's door
  for (const r of plan.rooms) if (r.hook) {
    const ns = r.side === 'N' || r.side === 'S', y = floorY(r.f);
    // (galleries: on the side wall, which runs into the block; photo: on the corridor wall, along the block)
    const thinX = photo ? !ns : ns;
    props.push({ geo: new THREE.BoxGeometry(thinX ? 0.04 : 0.6, 0.22, thinX ? 0.6 : 0.04), color: '#6b4a30', m: M(r.hook.x, y + 1.55, r.hook.z) });
  }
  // the courtyard's benches, lamp posts, tree trunks
  for (const o of plan.benches) {
    const cx = (o.x0 + o.x1) / 2, cz = (o.z0 + o.z1) / 2, alongX = o.x1 - o.x0 > o.z1 - o.z0, L = alongX ? o.x1 - o.x0 : o.z1 - o.z0, ry = alongX ? 0 : Math.PI / 2;
    for (const k of [-0.15, 0, 0.15]) props.push({ geo: new THREE.BoxGeometry(L, 0.035, 0.12), color: '#6a4c32', m: M(cx + (alongX ? 0 : k), 0.44, cz + (alongX ? k : 0), ry) });
    props.push({ geo: new THREE.BoxGeometry(L, 0.3, 0.035), color: '#6a4c32', m: M(cx - (alongX ? 0 : o.n[0] * 0.22), 0.72, cz - (alongX ? o.n[1] * 0.22 : 0), ry) });
    for (const s of [-1, 1]) props.push({ geo: new THREE.BoxGeometry(0.06, 0.44, 0.42), color: '#26282a', m: M(cx + (alongX ? s * (L / 2 - 0.15) : 0), 0.22, cz + (alongX ? 0 : s * (L / 2 - 0.15)), ry) });
  }
  for (const p of plan.posts) {
    const x = p.x + 0.25, z = p.z + 0.25;
    cyl(0.07, 0.09, 3.2, x, 1.6, z, '#25282b');
    cyl(0.16, 0.16, 0.18, x, 0.09, z, '#25282b');
    props.push({ geo: new THREE.ConeGeometry(0.28, 0.16, 6), color: '#1d1f22', m: M(x, 3.66, z) });
    props.push({ geo: new THREE.CylinderGeometry(0.12, 0.12, 0.05, 6), color: '#1d1f22', m: M(x, 3.25, z) });
    props.push({ geo: new THREE.CylinderGeometry(0.17, 0.11, 0.34, 6), color: p.on ? '#ffd08a' : '#3a3a36', m: M(x, 3.43, z), glow: p.on ? 2.2 : 0 });
  }
  for (const t of plan.trees) cyl(0.09, 0.14, 3.0, t.x + 0.25, 1.8, t.z + 0.25, '#4a3a2c', 7);
  // the wall lamps on the galleries: a small cage with a bulb (lit or dead)
  for (const L of plan.lights) if (L.kind === 'wall') {
    props.push({ geo: new THREE.BoxGeometry(0.16, 0.22, 0.16), color: '#2a2c2e', m: M(L.x - L.n[0] * 0.05, L.y + 0.04, L.z - L.n[2] * 0.05) });
    props.push({ geo: new THREE.SphereGeometry(0.06, 8, 6), color: L.on ? '#ffe2b0' : '#55524a', m: M(L.x, L.y, L.z), glow: L.on ? 2.4 : 0 });
  }
  // lamps hanging in the lit rooms (and dead ones in the dark ones), the stairwell's lamps
  for (const r of plan.rooms) {
    const x = (r.x0 + r.x1) / 2, z = (r.z0 + r.z1) / 2, y = floorY(r.f) + CY.clear;
    props.push({ geo: new THREE.CylinderGeometry(0.008, 0.008, 0.22, 4), color: '#1a1a1a', m: M(x, y - 0.11, z) });
    props.push({ geo: new THREE.CylinderGeometry(0.09, 0.2, 0.14, 10, 1, true), color: '#6a5a3a', m: M(x, y - 0.27, z) });
    props.push({ geo: new THREE.SphereGeometry(0.05, 8, 6), color: r.lit ? '#ffe0a8' : '#5a564c', m: M(x, y - 0.3, z), glow: r.lit ? 2.6 : 0 });
  }
  for (const L of plan.hallLamps || []) {
    props.push({ geo: new THREE.CylinderGeometry(0.2, 0.22, 0.04, 12), color: '#3a3a36', m: M(L.x, L.y - 0.02, L.z) });
    props.push({ geo: new THREE.SphereGeometry(0.17, 12, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), color: L.on ? '#ffeac4' : '#6a6862', m: M(L.x, L.y - 0.04, L.z), glow: L.on ? 2.2 : 0 });
  }
  if (props.length) group.add(new THREE.Mesh(bakeParts(props), cyMaterial()));
  // bushes: lumpy dark green balls on the beds
  {
    const parts = [];
    for (const o of plan.bushes) for (let k = 0; k < 4; k++) {
      const geo = new THREE.IcosahedronGeometry(0.42 + R() * 0.18, 1), P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) { const f = 0.85 + Math.sin(P.getX(i) * 9 + k) * Math.cos(P.getZ(i) * 8) * 0.12 + R() * 0.06; P.setXYZ(i, P.getX(i) * f, P.getY(i) * f * 0.85, P.getZ(i) * f); }
      parts.push({ geo, color: ['#2c3b20', '#34452a', '#26331c'][k % 3], m: M(o.x + o.w / 2 + (R() - 0.5) * (o.w - 0.5), 0.3 + 0.42 + R() * 0.15, o.z + o.d / 2 + (R() - 0.5) * 0.4) });
    }
    for (const t of plan.trees) for (let k = 0; k < 5; k++) {
      const geo = new THREE.IcosahedronGeometry(0.6 + R() * 0.4, 1);
      parts.push({ geo, color: ['#2e3d22', '#3a4a2a'][k % 2], m: M(t.x + 0.25 + (R() - 0.5) * 1.4, 3.2 + R() * 1.1, t.z + 0.25 + (R() - 0.5) * 1.4) });
    }
    if (parts.length) group.add(new THREE.Mesh(bakeParts(parts, 8), cyMaterial()));
  }

  // ---------- railings: a top rail and thin bars, dark painted steel (instanced, lit where they stand) ----------
  {
    const bars = [], tops = [];
    for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) for (const s of world.spans[iz * Wc + ix]) {
      if (s.m !== '_rail') continue;
      const x = ix * CELL + 0.25, z = iz * CELL + 0.25;
      // which way it runs: along whichever neighbour also has a rail at about this height
      const has = (jx, jz) => (cell(jx, jz) || []).some(t => t.m === '_rail' && Math.abs(t.y0 - s.y0) < 0.4);
      const ex = has(ix - 1, iz) || has(ix + 1, iz), ez = has(ix, iz - 1) || has(ix, iz + 1);
      tops.push({ x, z, y: s.y1 - 0.03, ex: ex || !ez, ez });
      for (let k = 0; k < 4; k++) bars.push({ x: ex || !ez ? x - 0.25 + (k + 0.5) * 0.125 : x, z: ex || !ez ? z : z - 0.25 + (k + 0.5) * 0.125, y0: s.y0, y1: s.y1 });
    }
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    const barM = new THREE.InstancedMesh(new THREE.BoxGeometry(0.018, 1, 0.018), addFlash(new THREE.MeshBasicMaterial({ color: '#ffffff' })), bars.length);
    bars.forEach((b, i) => { m4.compose(new THREE.Vector3(b.x, (b.y0 + b.y1) / 2, b.z), new THREE.Quaternion(), new THREE.Vector3(1, b.y1 - b.y0, 1)); barM.setMatrixAt(i, m4); const L = shade(b.x, b.y0 + 0.8, b.z, 0, 1, 0, 4); col.setRGB(0.09 + L[0] * 0.25, 0.1 + L[1] * 0.25, 0.09 + L[2] * 0.25); barM.setColorAt(i, col); });
    const topM = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.05, 1), addFlash(new THREE.MeshBasicMaterial({ color: '#ffffff' })), tops.length);
    tops.forEach((t, i) => { m4.compose(new THREE.Vector3(t.x, t.y, t.z), new THREE.Quaternion(), new THREE.Vector3(t.ex ? 0.5 : 0.06, 1, t.ez ? 0.5 : 0.06)); topM.setMatrixAt(i, m4); const L = shade(t.x, t.y, t.z, 0, 1, 0, 4); col.setRGB(0.1 + L[0] * 0.3, 0.11 + L[1] * 0.3, 0.1 + L[2] * 0.3); topM.setColorAt(i, col); });
    group.add(barM, topM);
  }

  // ---------- windows: frames, glass, lit and dark panes ----------
  {
    const atlas = windowAtlas(renderer, photo);
    const pos = [], uv = [], col = [], fr = [];
    for (const w of plan.windows) {
      const ux = w.nz, uz = -w.nx, hw = w.w / 2, out = w.real ? 0 : 0.012;
      const k = Math.floor(R() * 8), lit = w.lit, [u0, v0] = [k / 8, lit ? 0.5 : 0], [u1, v1] = [(k + 1) / 8, lit ? 1 : 0.5];
      if (!w.real) {
        // a pane in the wall (a flat nobody can enter: lit or dark behind its curtain)
        const L = lit ? [1.7, 1.45, 1.1] : shade(w.x, w.y + 0.5, w.z, w.nx, 0, w.nz, 6).map(v => 0.35 + v * 1.4);
        const P = (su, sv) => [w.x + w.nx * out + ux * hw * su, w.y + 0.5 + 0.5 * sv, w.z + w.nz * out + uz * hw * su];
        for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(...P(su, sv)); uv.push(su < 0 ? u0 : u1, sv < 0 ? v0 : v1); col.push(...L); }
      }
      // a frame round it and a sill under it (both kinds)
      fr.push({ x: w.x, y: w.y, z: w.z, nx: w.nx, nz: w.nz, w: w.w, real: w.real });
    }
    if (pos.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: atlas, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2 }));
      mesh.renderOrder = 1; group.add(mesh);
    }
    // frames + sills + the glass of the real windows
    const parts = [], glass = [];
    for (const f of fr) {
      const ux = f.nz, uz = -f.nx, ry = Math.atan2(ux, uz), o = f.real ? 0.0 : 0.02;
      const c = (a, b2, y) => [f.x + f.nx * a + ux * b2, y, f.z + f.nz * a + uz * b2];
      const add = (w, h, d, at, color) => parts.push({ geo: new THREE.BoxGeometry(w, h, d), color, m: M(at[0], at[1], at[2], ry) });
      if (photo) {
        // (as in the photo: flush with the wall, a slim pale frame, no sill)
        add(f.w + 0.06, 0.035, 0.04, c(o, 0, f.y - 0.0), '#c8c6be'); add(f.w + 0.06, 0.035, 0.04, c(o, 0, f.y + 1.0), '#c8c6be');
        for (const s of [-1, 1]) add(0.035, 1.03, 0.04, c(o, s * (f.w / 2 + 0.005), f.y + 0.5), '#c8c6be');
        if (f.real) add(0.03, 1.0, 0.04, c(-0.22, 0, f.y + 0.5), '#c8c6be');
        if (f.real) glass.push(f);
        continue;
      }
      add(f.w + 0.16, 0.07, 0.16, c(o + 0.05, 0, f.y - 0.029), '#9d988c');            // sill
      add(f.w + 0.08, 0.05, 0.06, c(o, 0, f.y + 1.0 + 0.019), '#d8d2c4');             // head
      for (const s of [-1, 1]) add(0.05, 1.0, 0.06, c(o, s * (f.w / 2 + 0.015), f.y + 0.5), '#d8d2c4');
      add(0.035, 1.0, 0.05, c(o + (f.real ? -0.22 : 0.01), 0, f.y + 0.5), '#d8d2c4');    // the middle bar
      if (f.real) glass.push(f);
    }
    if (parts.length) group.add(new THREE.Mesh(bakeParts(parts, 4), cyMaterial()));
    const gm = new THREE.MeshBasicMaterial({ color: '#8ea4b8', transparent: true, opacity: 0.14, depthWrite: false, side: THREE.DoubleSide });
    for (const f of glass) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(f.w, 1), gm);
      p.position.set(f.x - f.nx * 0.22, f.y + 0.5, f.z - f.nz * 0.22); p.rotation.y = Math.atan2(f.nx, f.nz); p.renderOrder = 3; group.add(p);
    }
  }

  // ---------- the flats' doors (they open and shut), frames, and a number plate beside each ----------
  const leaves = [];
  const dirAngle = (dx, dz) => Math.atan2(-dz, dx);
  const DOORS = ['#5a3a2c', '#3c4a3a', '#4a4036', '#6a5a44', '#3a4456', '#6a3a30'];
  const labels = [], plates = [];
  world.doors.forEach((d, i) => {
    const y = d.y || 0, v = d.v, g0 = v ? d.z0 : d.x0, g1 = v ? d.z1 : d.x1, wl = v ? d.cx : d.cz, mid = (g0 + g1) / 2;
    const at3 = (u, yy, w) => (v ? [w, yy, u] : [u, yy, w]);
    const u = plan.units[d.unit], [onx, onz] = outward(u.side);
    const L = shade(d.cx + onx * 0.5, y + 1.2, d.cz + onz * 0.5, onx, 0, onz, 6), tint = new THREE.Color(0.25 + L[0] * 1.6, 0.25 + L[1] * 1.6, 0.25 + L[2] * 1.6);
    const frameM = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#4a4238').multiply(tint) }));
    const bx = (w, h, dd, x, yy, z) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, dd), frameM); o.position.set(x, yy, z); group.add(o); };
    const DH = CY.door, depth = CELL + 0.06;
    for (const [uu, s] of [[g0, 1], [g1, -1]]) { const p = at3(uu + s * 0.01, y + DH / 2, wl); bx(v ? depth : 0.08, DH, v ? 0.08 : depth, p[0], p[1], p[2]); }
    { const p = at3(mid, y + DH - 0.01, wl); bx(v ? depth : g1 - g0 + 0.16, 0.08, v ? g1 - g0 + 0.16 : depth, p[0], p[1], p[2]); }
    const dw = g1 - g0 - 0.11, lh = DH - 0.07, pivot = new THREE.Group(), p = at3(g0 + 0.055, y, wl);
    pivot.position.set(p[0], y, p[2]);
    const paint = DOORS[d.unit % DOORS.length];
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(dw, lh, 0.05), addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color(paint).multiply(tint) })));
    leaf.position.set(dw / 2, 0.012 + lh / 2, 0);
    const panelM = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color(paint).multiplyScalar(0.8).multiply(tint) }));
    for (const py of [0.6, 1.55]) { const pn = new THREE.Mesh(new THREE.BoxGeometry(dw * 0.7, 0.62, 0.058), panelM); pn.position.set(dw / 2, py, 0); pivot.add(pn); }
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#a08850').multiply(tint) }))); knob.position.set(dw - 0.1, 1.0, 0); knob.scale.z = 2.4;
    pivot.add(leaf, knob); pivot.rotation.order = 'YXZ';
    group.add(pivot);
    const shut = v ? dirAngle(0, 1) : dirAngle(1, 0), nx = v ? 1 : 0, nz = v ? 0 : 1;
    const Lf = { pivot, shut, open: [dirAngle(nx, nz), dirAngle(-nx, -nz)], v };
    Lf.now = Lf.to = d.open ? Lf.open[0] : Lf.shut; pivot.rotation.y = Lf.now;
    leaves[i] = [Lf];
    // the flat's number on a little enamel plate beside the door, on the outside: floor and flat (e.g. 2·14)
    const n = plan.units.filter(o => o.f === u.f).indexOf(u) + 1, text = `${u.f}·${String(n).padStart(2, '0')}`;
    const lb = { text }; labels.push(lb);
    const alongU = alongXSide(u.side) ? [1, 0] : [0, 1], side = g1 + 0.28;
    const ppos = at3(side, y + 1.55, wl);
    plates.push({ L: lb, x: ppos[0] + onx * 0.26, y: ppos[1], z: ppos[2] + onz * 0.26, nx: onx, nz: onz, light: L });
    void alongU;
  });
  function alongXSide(side) { return side === 'N' || side === 'S'; }
  if (labels.length) {
    const at = labelAtlas(renderer, labels), pos = [], uv = [], col = [];
    for (const q of plates) {
      const ux = q.nz, uz = -q.nx, [u0, v0, u1, v1] = q.L.uv, w = 0.2, h = 0.1;
      const P = (su, sv) => [q.x + ux * w / 2 * su, q.y + h / 2 * sv, q.z + uz * w / 2 * su];
      const c = q.light.map(v => 0.2 + v * 1.5);
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { pos.push(...P(su, sv)); uv.push(su < 0 ? u0 : u1, sv < 0 ? v0 : v1); col.push(...c); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: at, vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.renderOrder = 1; group.add(m);
  }
  const turnTo = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d; };
  group.userData.setDoor = (i, open, swing = 1, instant = false) => {
    for (const L of leaves[i] || []) { L.to = turnTo(L.now, !open ? L.shut : swing >= 0 ? L.open[0] : L.open[1]); if (instant) { L.now = L.to; L.pivot.rotation.y = L.now; } }
  };
  group.userData.kickDoor = (i, swing = 1) => { for (const L of leaves[i] || []) { L.jolt = 1; L.joltSign = swing >= 0 ? 1 : -1; } };

  // ---------- the wooden circle and the trapdoor in its middle ----------
  const trap = new THREE.Group();
  {
    const c = plan.circle, Lc = shade(c.x, 0.06, c.z, 0, 1, 0);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(c.r, 64).rotateX(-Math.PI / 2), cyMaterial({ map: circleTex(renderer) }));
    // its light: per vertex from the bake (the disc is drawn on its own)
    const P = disc.geometry.attributes.position, cols = [], alb = [];
    for (let i = 0; i < P.count; i++) { const L = shade(c.x + P.getX(i), 0.06, c.z + P.getZ(i), 0, 1, 0, 12); cols.push(...L); alb.push(1, 1, 1); }
    disc.geometry.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3)); disc.geometry.setAttribute('aAlb', new THREE.Float32BufferAttribute(alb, 3));
    disc.position.set(c.x, 0.06, c.z); group.add(disc);
    // the rim: a low band of dark wood round the edge
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(c.r, c.r + 0.02, 0.06, 64, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#2a1d12').multiplyScalar(0.4 + Lc[0]) }));
    rim.position.set(c.x, 0.03, c.z); group.add(rim);
    // the trapdoor: heavy planks with iron straps, hinged on its north edge, a round lock plate with keyholes
    const T = plan.trap, tw = T.x1 - T.x0, td = T.z1 - T.z0, tint = new THREE.Color(0.3 + Lc[0] * 1.5, 0.3 + Lc[1] * 1.5, 0.3 + Lc[2] * 1.5);
    const leafG = new THREE.Group();
    const wood = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#4a3020').multiply(tint) })), iron = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#2b2a28').multiply(tint) }));
    const planks = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.04, 0.08, td - 0.04), wood); planks.position.set(0, 0.04, td / 2); leafG.add(planks);
    for (const x of [-0.6, 0.6]) { const s = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, td - 0.1), iron); s.position.set(x, 0.04, td / 2); leafG.add(s); }
    for (const z of [0.25, td - 0.25]) { const s = new THREE.Mesh(new THREE.BoxGeometry(tw - 0.1, 0.106, 0.08), iron); s.position.set(0, 0.04, z); leafG.add(s); }
    const lock = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.03, 24), addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#6a5630').multiply(tint) }))); lock.position.set(0, 0.095, td / 2); leafG.add(lock);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.018, 6, 16), iron); ring.rotation.x = Math.PI / 2; ring.position.set(0, 0.1, td - 0.3); leafG.add(ring);
    for (const x of [-0.7, 0.7]) { const h = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 8), iron); h.rotation.z = Math.PI / 2; h.position.set(x, 0.05, 0.02); leafG.add(h); }
    trap.add(leafG); trap.position.set((T.x0 + T.x1) / 2, 0.02, T.z0); group.add(trap);
    trap.userData = { leafG, lock, holes: new THREE.Group(), lockY: 0.11, lockZ: td / 2 };
    leafG.add(trap.userData.holes);
    // the dark below it (seen once it is open)
    // (a square shaft 30 m deep, open at the top: falling through it you look up at the square of light)
    const pitGeo = new THREE.CylinderGeometry((tw - 0.04) / Math.SQRT2, (tw - 0.04) / Math.SQRT2, 30, 4, 6, true).rotateY(Math.PI / 4);
    const pc = pitGeo.attributes.position, pcol = [];
    for (let i = 0; i < pc.count; i++) { const v = Math.max(0.004, 0.09 * Math.exp((pc.getY(i) - 15) / 4)); pcol.push(v * 0.9, v * 0.8, v * 0.7); }
    pitGeo.setAttribute('color', new THREE.Float32BufferAttribute(pcol, 3));
    const pit = new THREE.Mesh(pitGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
    pit.position.set((T.x0 + T.x1) / 2, -15, (T.z0 + T.z1) / 2); pit.visible = false; group.add(pit);
    trap.userData.pit = pit;
  }
  // 0 shut … 1 open (it swings up on its hinges to stand open)
  group.userData.setTrap = (k) => { k = Math.max(0, Math.min(1, k)); trap.userData.leafG.rotation.x = -k * Math.PI * 0.62; trap.userData.pit.visible = k > 0.02; };
  // n of the total keys in: a ring of keyholes on the lock plate, a key standing in each one that is filled
  const holeM = new THREE.MeshBasicMaterial({ color: '#0a0806' }), holeGeo = new THREE.CircleGeometry(0.012, 10).rotateX(-Math.PI / 2), slotGeo = new THREE.PlaneGeometry(0.008, 0.022).rotateX(-Math.PI / 2);
  group.userData.setTrapKeys = (n, total) => {
    const H = trap.userData.holes;
    while (H.children.length) H.remove(H.children[0]);
    for (let i = 0; i < total; i++) {
      const a = (i / total) * Math.PI * 2, r = total > 1 ? 0.15 : 0, x = Math.sin(a) * r, z = trap.userData.lockZ + Math.cos(a) * r, y = trap.userData.lockY;
      const h = new THREE.Mesh(holeGeo, holeM); h.position.set(x, y, z - 0.006); H.add(h);
      const sl = new THREE.Mesh(slotGeo, holeM); sl.position.set(x, y, z + 0.012); H.add(sl);
      if (i < n) { const k = keyMesh(); k.rotation.set(0, -a, Math.PI / 2); k.position.set(x, y + 0.06, z); H.add(k); }
    }
  };
  group.userData.setTrapKeys(0, 0);
  // the keys where they lie this game (list: [{ x, y, z, on }]); each a little bigger than life, with a faint glint
  const keyMeshes = [];
  group.userData.placeKeys = (list) => {
    for (const m of keyMeshes) group.remove(m);
    keyMeshes.length = 0;
    list.forEach((k, i) => {
      const m = new THREE.Group(), km = keyMesh();
      // (lying flat on a surface; hanging from its bow on a hook)
      if (k.on === 'hook') km.rotation.set(0, 0, -Math.PI / 2); else km.rotation.set(Math.PI / 2, 0, (i * 1.7) % (Math.PI * 2));
      m.add(km); m.scale.setScalar(1.45);
      m.position.set(k.x, k.y + (k.on === 'hook' ? -0.03 : 0.012), k.z);
      group.add(m); keyMeshes.push(m);
    });
  };
  group.userData.showKey = (i, on) => { if (keyMeshes[i]) keyMeshes[i].visible = !!on; };

  // ---------- the lift: the car (it rises into view in the arrival scene), its doors, the shaft over it ----------
  const car = new THREE.Group();
  const carDoors = [];
  {
    const L = LF, cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2, w = L.x1 - L.x0, d = L.z1 - L.z0, h = L.roof;
    const Lc = [1.0, 0.95, 0.82];
    const steel = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#7d8288').multiplyScalar(0.55) }));
    const steelD = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#5a5f65').multiplyScalar(0.5) }));
    const floorM = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#4a4642').multiplyScalar(0.6) }));
    const add = (geo, mat, x, y, z) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); car.add(o); return o; };
    // its shell, lit where it stands (by its own lamp; baked level with the courtyard: the car only rises into place)
    const shell = [], P = (geo, color, x, y, z) => shell.push({ geo, color, m: M(cx + x, y, cz + z) });
    P(new THREE.BoxGeometry(w, 0.12, d), '#4a4642', 0, -0.06, 0);                    // floor (its top at 0)
    shell.push({ geo: new THREE.BoxGeometry(w, 0.12, d), color: '#55595f', m: M(cx, h + 0.06, cz), glow: 0.42 });      // roof (evenly dim round its lamp)
    P(new THREE.BoxGeometry(0.05, h, d), '#8a8f95', -w / 2 + 0.025, h / 2, 0);
    P(new THREE.BoxGeometry(0.05, h, d), '#8a8f95', w / 2 - 0.025, h / 2, 0);
    P(new THREE.BoxGeometry(w, h, 0.05), '#8a8f95', 0, h / 2, d / 2 - 0.025);
    for (const s of [-1, 1]) P(new THREE.BoxGeometry((w - (L.door[1] - L.door[0])) / 2, h, 0.05), '#8a8f95', s * (w / 2 - (w - (L.door[1] - L.door[0])) / 4), h / 2, -d / 2 + 0.025);
    P(new THREE.BoxGeometry(L.door[1] - L.door[0], h - 2.4, 0.05), '#8a8f95', 0, 2.4 + (h - 2.4) / 2, -d / 2 + 0.025);
    // handrails, a dim lamp in the roof, the control panel
    for (const x of [-w / 2 + 0.08, w / 2 - 0.08]) P(new THREE.BoxGeometry(0.04, 0.04, d - 0.4), '#5a5f65', x, 0.95, 0.1);
    for (const x of [-0.9, -0.3, 0.3, 0.9]) P(new THREE.BoxGeometry(0.02, h - 0.1, 0.01), '#6e7378', x, h / 2, d / 2 - 0.055);
    const shellMesh = new THREE.Mesh(bakeParts(shell, 8), cyMaterial());
    shellMesh.position.set(-cx, 0, -cz); car.add(shellMesh);
    void steel; void steelD; void floorM;
    add(new THREE.BoxGeometry(0.5, 0.03, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.05, 1.8) }), 0, h - 0.015, 0.2);
    add(new THREE.BoxGeometry(0.03, 0.4, 0.22), new THREE.MeshBasicMaterial({ color: '#202224' }), w / 2 - 0.05, 1.35, -d / 2 + 0.5);
    for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(0.02, 0.04, 0.04), new THREE.MeshBasicMaterial({ color: k === 0 ? '#ffb24a' : '#4a4436' }), w / 2 - 0.07, 1.48 - k * 0.08, -d / 2 + 0.5);
    // its two doors: they slide apart into the walls either side of the opening
    const dm = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color('#6d737a').multiplyScalar(0.42) }));
    const dwid = (L.door[1] - L.door[0]) / 2;
    const glassM = new THREE.MeshBasicMaterial({ color: '#9fb4c4', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      // a leaf: steel with a tall window near the edge where the two meet (together a strip of glass up the middle)
      const o = new THREE.Group(), ww = 0.36, wy0 = 0.8, wy1 = 2.1, inner = 0.08, wx = -s * (dwid / 2 - inner - ww / 2), outer = dwid - inner - ww;
      const bx = (w2, h2, x, y) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w2, h2, 0.04), dm); b.position.set(x, y, 0); o.add(b); };
      bx(outer, 2.4, s * (dwid / 2 - outer / 2), 1.2); bx(inner, 2.4, -s * (dwid / 2 - inner / 2), 1.2);
      bx(ww, wy0, wx, wy0 / 2); bx(ww, 2.4 - wy1, wx, wy1 + (2.4 - wy1) / 2);
      const gl = new THREE.Mesh(new THREE.PlaneGeometry(ww, wy1 - wy0), glassM); gl.position.set(wx, (wy0 + wy1) / 2, 0); gl.renderOrder = 3; o.add(gl);
      o.position.set(s * dwid / 2, 0, -d / 2 + 0.08); o.userData = { s, w: dwid };      // (just inside the car's front)
      car.add(o); carDoors.push(o);
    }
    car.position.set(cx, 0, cz);
    car.userData.base = { x: cx, z: cz };
    group.add(car);
    void Lc;
    // the shaft below the courtyard (seen from inside the car on the way up): its walls go 12 m down
    const sm = cyMaterial({ map: conc, color: '#5e5850' });
    const shaftParts = [];
    const sx0 = L.shaft[0], sz0 = L.shaft[1], sx1 = L.shaft[2], sz1 = L.shaft[3];
    const wall = (x0, z0, x1, z1, y0, y1, nx, nz) => {
      const pos = [], col = [], alb = [], uv = [];
      const P = [[x0, y0, z0], [x1, y0, z1], [x1, y1, z1], [x0, y1, z0]];
      for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...P[i]); const dark = Math.max(0.02, 0.22 + P[i][1] * 0.02); col.push(dark, dark * 0.95, dark * 0.9); alb.push(1, 1, 1); uv.push((P[i][0] + P[i][2]) / 3, P[i][1] / 3); }
      shaftParts.push({ pos, col, alb, uv }); void nx; void nz;
    };
    // (front wall under the floor: the courtyard comes into view above its top edge)
    // (7 cm of air round the car: with none, the beams and door frames came through its front as it went past)
    const o = 0.07, ax0 = L.x0 - o, ax1 = L.x1 + o, az0 = L.z0 - o, az1 = L.z1 + o;
    wall(ax1, az0, ax0, az0, -12, 0, 0, 1);
    wall(ax0, az1, ax1, az1, -12, 0, 0, -1);
    wall(ax0, az0, ax0, az1, -12, 0, 1, 0);
    wall(ax1, az1, ax1, az0, -12, 0, -1, 0);
    { const y = -0.004, d = 0.22, P = [[ax0, y, az0], [ax1, y, az0], [ax1, y, L.z0], [ax0, y, L.z0]], q = { pos: [], col: [], alb: [], uv: [] }; for (const i of [0, 1, 2, 0, 2, 3]) { q.pos.push(...P[i]); q.col.push(d, d * 0.95, d * 0.9); q.alb.push(1, 1, 1); q.uv.push(P[i][0] / 3, P[i][2] / 3); } shaftParts.push(q); }      // (up to the edge of the courtyard's floor)
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(shaftParts.flatMap(p => p.pos), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(shaftParts.flatMap(p => p.col), 3));
    g.setAttribute('aAlb', new THREE.Float32BufferAttribute(shaftParts.flatMap(p => p.alb), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(shaftParts.flatMap(p => p.uv), 2));
    const sh = new THREE.Mesh(g, sm); sm.side = THREE.DoubleSide; group.add(sh);
    {
      const steelM = new THREE.MeshBasicMaterial({ color: '#2b2e31' }), frameM = new THREE.MeshBasicMaterial({ color: '#3d4043' });
      const [lc, lg] = canvas(256, 128);
      lg.fillStyle = 'rgba(0,0,0,0)'; lg.clearRect(0, 0, 256, 128);
      const lt = tex(lc, renderer, false);
      for (const [y, text] of [[-floorY(1), 'P1'], [-floorY(2), 'P2']]) {
        // (on the shaft's front wall, facing into the shaft: the side the car's windows look at)
        const mid = (L.door[0] + L.door[1]) / 2, z = az0 + 0.005;
        const door = new THREE.Mesh(new THREE.PlaneGeometry(L.door[1] - L.door[0], 2.4), steelM); door.position.set(mid, y + 1.2, z); group.add(door);
        for (const [fw, fh, fx, fy] of [[0.08, 2.5, L.door[0] - 0.04, y + 1.25], [0.08, 2.5, L.door[1] + 0.04, y + 1.25], [L.door[1] - L.door[0] + 0.16, 0.08, mid, y + 2.46]]) {
          const f = new THREE.Mesh(new THREE.BoxGeometry(fw, fh, 0.05), frameM); f.position.set(fx, fy, z + 0.025); group.add(f);
        }
        // its level painted on the wall over it, stencilled
        const [pc, pg] = canvas(128, 64);
        pg.fillStyle = '#c9c4b2'; pg.font = 'bold 50px Arial, sans-serif'; pg.textAlign = 'center'; pg.textBaseline = 'middle'; pg.fillText(text, 64, 34);
        pg.globalCompositeOperation = 'destination-out'; for (let k = 0; k < 90; k++) pg.fillRect(Math.random() * 128, Math.random() * 64, 1 + Math.random() * 4, 1 + Math.random() * 2);
        const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.3), new THREE.MeshBasicMaterial({ map: tex(pc, renderer, false), transparent: true, color: '#7a776e', depthWrite: false }));
        lab.position.set(mid, y + 2.75, z + 0.003); group.add(lab);
      }
      void lt;
      // steel cross-beams down the shaft's walls (they slide past the car's windows on the way up)
      const beamM = new THREE.MeshBasicMaterial({ color: '#17191b' });
      for (let y = -11.6; y < -0.3; y += 1.45) {
        const bf = new THREE.Mesh(new THREE.BoxGeometry(L.x1 - L.x0, 0.09, 0.06), beamM); bf.position.set((L.x0 + L.x1) / 2, y, az0 + 0.036); group.add(bf);
        for (const x of [ax0 + 0.036, ax1 - 0.036]) { const bs = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, L.z1 - L.z0), beamM); bs.position.set(x, y, (L.z0 + L.z1) / 2); group.add(bs); }
      }
    }
    // landing marks on the way up (a painted level number every few metres), and the cables over the car
    const cableM = new THREE.MeshBasicMaterial({ color: '#141516' });
    for (const x of [-0.25, 0, 0.25]) { const cb = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, L.top - h, 4), cableM); cb.position.set(cx + x, h + (L.top - h) / 2, cz + 0.4); group.add(cb); }
    const head = new THREE.Mesh(new THREE.BoxGeometry(w + 0.6, 0.8, d), new THREE.MeshBasicMaterial({ color: '#16171a' })); head.position.set(cx, L.top - 0.4, cz + 0.2); group.add(head);
    for (const x of [sx0 + 0.15, sx1 - 0.15]) { const gr = new THREE.Mesh(new THREE.BoxGeometry(0.1, L.top + 12, 0.1), new THREE.MeshBasicMaterial({ color: '#23252a' })); gr.position.set(x, (L.top - 12) / 2, cz); group.add(gr); }
    void sz0; void sz1;
    // the glass front up the facade, in a steel grid
    const gm = new THREE.MeshBasicMaterial({ color: '#7f97ad', transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(sx1 - sx0, L.top - floorY(1) + 0.3), gm); glass.position.set(cx, (floorY(1) - 0.3 + L.top) / 2, sz0 + 0.25); glass.renderOrder = 3; group.add(glass);
    const grid = [];
    for (let y = floorY(1) - 0.3; y <= L.top + 0.01; y += 1.6) grid.push({ geo: new THREE.BoxGeometry(sx1 - sx0, 0.08, 0.1), color: '#2a2d31', m: M(cx, y, sz0 + 0.25) });
    for (const x of [sx0 + 0.05, cx - 0.66, cx + 0.66, sx1 - 0.05]) grid.push({ geo: new THREE.BoxGeometry(0.08, L.top - floorY(1) + 0.3, 0.1), color: '#2a2d31', m: M(x, (floorY(1) - 0.3 + L.top) / 2, sz0 + 0.25) });
    group.add(new THREE.Mesh(bakeParts(grid, 4), cyMaterial()));
  }
  // the car's height (0 = level with the courtyard; below that during the arrival) and its doors (0 shut … 1 open)
  group.userData.setCar = (y) => { car.position.y = y; };
  group.userData.setCarDoors = (k) => { k = Math.max(0, Math.min(1, k)); for (const d of carDoors) { d.position.x = d.userData.s * d.userData.w * (0.5 + 0.92 * k); } };
  group.userData.setCarDoors(1);
  group.userData.car = car;

  // ---------- the roof: steel trusses across under it, glass in the skylights, the dusk sky above ----------
  {
    const parts = [];
    for (let x = C.x0 + 5; x < C.x1 && !photo; x += 7.5) {
      parts.push({ geo: new THREE.BoxGeometry(0.22, 0.25, C.z1 - C.z0), color: '#26282c', m: M(x, ROOF - 0.12, (C.z0 + C.z1) / 2) });
      parts.push({ geo: new THREE.BoxGeometry(0.16, 0.16, C.z1 - C.z0), color: '#26282c', m: M(x, ROOF - 1.3, (C.z0 + C.z1) / 2) });
      for (let z = C.z0 + 1; z < C.z1; z += 2) {
        const g = new THREE.BoxGeometry(0.06, 1.6, 0.06); g.rotateX(z % 4 < 2 ? 0.7 : -0.7);
        parts.push({ geo: g, color: '#2a2c30', m: M(x, ROOF - 0.7, z) });
      }
    }
    for (const s of plan.skylights) {
      const cx = (s.x0 + s.x1) / 2, cz = (s.z0 + s.z1) / 2, w = s.x1 - s.x0, d = s.z1 - s.z0;
      for (const k of [-1, 0, 1]) { parts.push({ geo: new THREE.BoxGeometry(w, 0.08, 0.08), color: '#1d1f22', m: M(cx, ROOF + 0.3, cz + k * d / 2) }); parts.push({ geo: new THREE.BoxGeometry(0.08, 0.08, d), color: '#1d1f22', m: M(cx + k * w / 2, ROOF + 0.3, cz) }); }
    }
    if (parts.length) group.add(new THREE.Mesh(bakeParts(parts, 4), cyMaterial()));      // (the photo layout has no trusses or skylights)
    if (photo) {
      // frosted glass all over, glowing with the dusk outside (brighter in the middle, a warmer tinge in the west)
      const rt = roofGlassTex(renderer); rt.repeat.set((C.x1 - C.x0) / 2.5, (C.z1 - C.z0) / 2.5);
      const geo = new THREE.PlaneGeometry(C.x1 - C.x0, C.z1 - C.z0, 16, 12).rotateX(Math.PI / 2), P = geo.attributes.position, cols = [];
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i) / (C.x1 - C.x0) * 2, z = P.getZ(i) / (C.z1 - C.z0) * 2, k = 1 - 0.25 * (x * x + z * z) / 2, w = Math.max(0, -x) * 0.18;
        cols.push((0.5 + w) * k, (0.5 + w * 0.5) * k, 0.66 * k);
      }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
      const glassRoof = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: rt, vertexColors: true, fog: false }));
      glassRoof.position.set((C.x0 + C.x1) / 2, ROOF - 0.01, (C.z0 + C.z1) / 2); group.add(glassRoof);
    }
    const gm = new THREE.MeshBasicMaterial({ color: '#90a6c8', transparent: true, opacity: 0.18, depthWrite: false, side: THREE.DoubleSide });
    for (const s of plan.skylights) { const p = new THREE.Mesh(new THREE.PlaneGeometry(s.x1 - s.x0, s.z1 - s.z0).rotateX(-Math.PI / 2), gm); p.position.set((s.x0 + s.x1) / 2, ROOF + 0.32, (s.z0 + s.z1) / 2); p.renderOrder = 3; group.add(p); }
    // the dusk sky: deep blue overhead, violet, an orange glow low in the west; a few stars
    const sky = new THREE.SphereGeometry(140, 32, 16), P = sky.attributes.position, cols = [];
    const top = new THREE.Color('#0d1430'), mid = new THREE.Color('#3a3466'), west = new THREE.Color('#c8704e'), cc2 = new THREE.Color();
    for (let i = 0; i < P.count; i++) {
      const x = P.getX(i) / 140, y = P.getY(i) / 140;
      cc2.copy(mid).lerp(top, Math.min(1, Math.max(0, y) * 1.4));
      const w = Math.max(0, -x) * Math.max(0, 1 - Math.abs(y) * 2.2);
      cc2.lerp(west, w * 0.85);
      cols.push(cc2.r, cc2.g, cc2.b);
    }
    sky.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const dome = new THREE.Mesh(sky, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
    dome.position.set((C.x0 + C.x1) / 2, ROOF - 30, (C.z0 + C.z1) / 2); dome.renderOrder = -1; group.add(dome);
    dome.visible = !photo;
    const sp = [];
    for (let i = 0; i < 260; i++) { const a = R() * Math.PI * 2, e = 0.35 + R() * 1.1; sp.push(Math.cos(a) * Math.cos(e) * 130, Math.sin(e) * 130, Math.sin(a) * Math.cos(e) * 130); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: '#cfd8ff', size: 0.9, sizeAttenuation: true, fog: false, transparent: true, opacity: 0.75, depthWrite: false }));
    stars.position.copy(dome.position); stars.renderOrder = -1; group.add(stars);
    stars.visible = !photo;
  }

  // ---------- how bright it is where you stand (for dimming people) ----------
  const lb = new Float32Array(3);
  group.userData.lightAt = (x, z, y = 0) => {
    const s = Math.max(0, Math.round(y / STOREY)), B = bounce[Math.min(NSTO - 1, s)], bx = Math.floor(x), bz = Math.floor(z);
    if (bx < 0 || bz < 0 || bx >= BW || bz >= BD) return 0.2;
    const j = bz * BW + bx, v = B.open[j] ? B.raw : B.v;
    bounceAt(s, x, z, lb);
    const r = v[j * 3] * 0.6 + lb[0] * 0.4, g = v[j * 3 + 1] * 0.6 + lb[1] * 0.4, b = v[j * 3 + 2] * 0.6 + lb[2] * 0.4;
    return (r * 0.45 + g * 0.45 + b * 0.1) * 2.2;
  };
  const hemi = new THREE.HemisphereLight('#c9d2f0', '#3a3530', 1.5), topL = new THREE.DirectionalLight('#ffe6cc', 0.7);
  topL.position.set(-0.4, 1, 0.2);
  group.add(hemi, topL);
  group.userData.dimPeople = (k) => { hemi.intensity = 1.5 * k; topL.intensity = 0.7 * k; };
  // the light a thing standing there gets ([r, g, b]), for the keys and anything else drawn later
  group.userData.propLight = (x, y, z) => shade(x, y + 0.3, z, 0, 1, 0, 6);

  // ---------- runtime: doors swinging, the trapdoor ----------
  group.userData.update = (dt) => {
    for (const list of leaves) for (const L of list || []) {
      if (L.jolt > 0) { L.jolt = Math.max(0, L.jolt - dt * 5); L.pivot.rotation.x = L.joltSign * 0.07 * Math.sin(L.jolt * Math.PI); }
      if (L.now === L.to) continue;
      const step = dt * 5.5, d = L.to - L.now;
      L.now = Math.abs(d) <= step ? L.to : L.now + Math.sign(d) * step;
      L.pivot.rotation.y = L.now;
    }
  };
  group.userData.bakeMs = Math.round(performance.now() - T0);
  group.userData.marks = marks;
  group.userData.meshMs = Math.round(tMesh);
  const fog = new THREE.FogExp2('#161b28', 0.011);
  return { group, theme: { name: 'courtyard' }, fog, sky: null, sun: null, far: Math.min(gfx.viewDistance || 140, 120) };
}
