// Estates: the world on the screen (esgame.js drives it). A cream board with candy-coloured streets on a sunny grass
// island in a pastel sea, soft clouds drifting past, all drawn in code (canvas textures and simple shapes, no image files).
// Also: where each square is (squareInfo / squareAt), where tokens, houses and flags stand, and the menu's card picture.
import * as THREE from 'three';
import { SQUARES, GROUPS } from './estatesrules.js';
import { roundedBox, toyMat } from './esmodels.js';

// the board: corners C × C, the other squares W wide and C deep; H = half its width; TOP = its surface's height
export const BOARD = { C: 1.6, W: 0.9, H: 5.65, TOP: 0.36 };
const { C, W, H } = BOARD;
const FONT = '"Trebuchet MS", "Arial Rounded MT Bold", "Segoe UI", system-ui, sans-serif';

// ---------- where things are ----------
// a square's local frame: its side turned to the bottom (lx along the side, lz towards the outer edge); k = the side
function toWorld(k, lx, lz) {
  const c = [1, 0, -1, 0][k], s = [0, 1, 0, -1][k];
  return { x: lx * c - lz * s, z: lx * s + lz * c };
}
// centre (world), side k, yaw (a token facing out of the board), size along the side (w) and inward (d)
export function squareInfo(i) {
  const k = Math.floor(i / 10) % 4, j = i % 10;
  const lx = j === 0 ? H - C / 2 : H - C - (j - 1) * W - W / 2, lz = H - C / 2;
  const p = toWorld(k, lx, lz);
  return { x: p.x, z: p.z, k, j, lx, lz, w: j === 0 ? C : W, d: C, yaw: -k * Math.PI / 2, corner: j === 0 };
}
// the square under a point on the board (−1: the middle or off the board)
export function squareAt(x, z) {
  if (Math.abs(x) > H || Math.abs(z) > H) return -1;
  for (let i = 0; i < 40; i++) {
    const q = squareInfo(i);
    const hw = (q.k % 2 ? q.d : q.w) / 2, hd = (q.k % 2 ? q.w : q.d) / 2;
    if (Math.abs(x - q.x) <= hw && Math.abs(z - q.z) <= hd) return i;
  }
  return -1;
}
// where token number n of `count` on square i stands (jail: in the cell, or visiting on the outer strip)
export function tokenSpot(i, n, count, inJail = false) {
  const q = squareInfo(i);
  let lx = q.lx, lz = q.lz + 0.12;
  const sp = Math.min(0.24, q.w * 0.27);
  let off;
  if (count <= 1) off = [0, 0];
  else if (count === 2) off = [n ? 0.5 : -0.5, 0];
  else if (count === 3) off = [[-0.5, 0.45], [0.5, 0.45], [0, -0.55]][n];
  else off = [((n % 2) ? 0.5 : -0.5), (Math.floor(n / 2) - (Math.ceil(count / 2) - 1) / 2) * 1.05];
  if (i === 10) {
    if (inJail) { lx = H - C + 0.62; lz = H - C + 0.62; off = [off[0] * 0.75, off[1] * 0.75]; }
    else { const a = [[H - 0.2, H - 1.35], [H - 0.2, H - 0.95], [H - 0.2, H - 0.55], [H - 0.55, H - 0.2], [H - 0.95, H - 0.2], [H - 1.35, H - 0.2]][Math.min(5, n)]; const p = toWorld(q.k, a[0], a[1]); return { x: p.x, z: p.z, yaw: q.yaw }; }
  } else if (q.corner) { off = [off[0] * 1.5, off[1] * 1.4]; }
  const p = toWorld(q.k, lx + off[0] * sp * 1.8, lz + off[1] * sp * 1.6);
  return { x: p.x, z: p.z, yaw: q.yaw };
}
// building k (0–3) of a street, or the hotel (k = −1): on its colour strip
export function buildSpot(i, k) {
  const q = squareInfo(i);
  const lx = k < 0 ? q.lx : q.lx + (k - 1.5) * 0.205, lz = H - C + 0.16;
  const p = toWorld(q.k, lx, lz);
  return { x: p.x, z: p.z, yaw: q.yaw };
}
// the owner's flag: by the outer edge
export function flagSpot(i) {
  const q = squareInfo(i);
  const p = toWorld(q.k, q.lx - q.w / 2 + 0.14, H - 0.2);
  return { x: p.x, z: p.z, yaw: q.yaw };
}

// ---------- the board's picture ----------
function rrect(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function wrap(g, text, maxW) {
  const words = String(text).split(' '), lines = [];
  let cur = '';
  for (const w of words) { const t = cur ? `${cur} ${w}` : w; if (g.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}
function star(g, x, y, r, n = 5, inner = 0.48) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, rr = i % 2 ? r * inner : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath();
}
// little pictures for the special squares (in a square's own frame, centred on x, y, size s)
const ICONS = {
  station(g, x, y, s) {
    g.fillStyle = '#5a66e8'; rrect(g, x - s * 0.42, y - s * 0.3, s * 0.84, s * 0.5, s * 0.1); g.fill();
    g.fillStyle = '#ffffff'; for (const dx of [-0.24, 0, 0.24]) { rrect(g, x + (dx - 0.08) * s, y - s * 0.2, s * 0.16, s * 0.16, s * 0.03); g.fill(); }
    g.fillStyle = '#ff5a6e'; rrect(g, x - s * 0.5, y + s * 0.16, s, s * 0.1, s * 0.04); g.fill();
    g.fillStyle = '#2b2440'; for (const dx of [-0.26, 0.26]) { g.beginPath(); g.arc(x + dx * s, y + s * 0.3, s * 0.1, 0, Math.PI * 2); g.fill(); }
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(x + s * 0.36, y - s * 0.38, s * 0.1, 0, Math.PI * 2); g.fill();
  },
  sun(g, x, y, s) {
    g.strokeStyle = '#ffb21e'; g.lineWidth = s * 0.07; g.lineCap = 'round';
    for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5; g.beginPath(); g.moveTo(x + Math.cos(a) * s * 0.3, y + Math.sin(a) * s * 0.3); g.lineTo(x + Math.cos(a) * s * 0.45, y + Math.sin(a) * s * 0.45); g.stroke(); }
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(x, y, s * 0.24, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2b2440'; for (const dx of [-0.08, 0.08]) { g.beginPath(); g.arc(x + dx * s, y - s * 0.03, s * 0.03, 0, Math.PI * 2); g.fill(); }
    g.strokeStyle = '#2b2440'; g.lineWidth = s * 0.03; g.beginPath(); g.arc(x, y + s * 0.03, s * 0.09, 0.2, Math.PI - 0.2); g.stroke();
  },
  drop(g, x, y, s) {
    g.fillStyle = '#2fb4ff'; g.beginPath(); g.moveTo(x, y - s * 0.42); g.bezierCurveTo(x + s * 0.34, y, x + s * 0.3, y + s * 0.36, x, y + s * 0.36); g.bezierCurveTo(x - s * 0.3, y + s * 0.36, x - s * 0.34, y, x, y - s * 0.42); g.fill();
    g.fillStyle = 'rgba(255,255,255,.7)'; g.beginPath(); g.ellipse(x - s * 0.1, y + s * 0.05, s * 0.05, s * 0.1, -0.4, 0, Math.PI * 2); g.fill();
  },
  bag(g, x, y, s) {
    g.fillStyle = '#c99a5b'; g.beginPath(); g.ellipse(x, y + s * 0.1, s * 0.34, s * 0.3, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#a8794a'; rrect(g, x - s * 0.16, y - s * 0.3, s * 0.32, s * 0.14, s * 0.05); g.fill();
    g.fillStyle = '#fff6e0'; g.font = `bold ${s * 0.34}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('$', x, y + s * 0.12);
  },
  hat(g, x, y, s) {
    g.fillStyle = '#2b2440'; rrect(g, x - s * 0.24, y - s * 0.36, s * 0.48, s * 0.5, s * 0.06); g.fill();
    rrect(g, x - s * 0.44, y + s * 0.1, s * 0.88, s * 0.12, s * 0.06); g.fill();
    g.fillStyle = '#ff5a6e'; g.fillRect(x - s * 0.24, y - s * 0.02, s * 0.48, s * 0.09);
    g.fillStyle = '#ffd24a'; star(g, x + s * 0.3, y - s * 0.32, s * 0.1); g.fill();
  },
  fortune(g, x, y, s) {
    g.fillStyle = '#ff7ac0'; star(g, x, y, s * 0.46, 5, 0.55); g.fill();
    g.fillStyle = '#ffffff'; g.font = `bold ${s * 0.46}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('?', x, y + s * 0.04);
  },
  council(g, x, y, s) {
    g.fillStyle = '#ffb64a'; rrect(g, x - s * 0.4, y - s * 0.12, s * 0.8, s * 0.46, s * 0.08); g.fill();
    g.fillStyle = '#ff9a2e'; rrect(g, x - s * 0.42, y - s * 0.34, s * 0.84, s * 0.24, s * 0.1); g.fill();
    g.fillStyle = '#ffd24a'; rrect(g, x - s * 0.08, y - s * 0.18, s * 0.16, s * 0.18, s * 0.04); g.fill();
    g.strokeStyle = '#a8673f'; g.lineWidth = s * 0.04; g.strokeRect(x - s * 0.4, y - s * 0.12, s * 0.8, s * 0.46);
  },
};
// the whole board top as one canvas (S px for the board's 2H)
export function paintBoard(S = 2048) {
  const cv = document.createElement('canvas'); cv.width = cv.height = S;
  const g = cv.getContext('2d'), u = S / (2 * H);
  g.fillStyle = '#fff6e0'; g.fillRect(0, 0, S, S);
  // the middle: mint with polka dots, the name, two card piles
  const m0 = (H - C) * u;
  g.save(); g.translate(S / 2, S / 2);
  g.fillStyle = '#dff7ea'; rrect(g, -m0, -m0, m0 * 2, m0 * 2, 26); g.fill();
  g.fillStyle = 'rgba(255,255,255,.55)';
  for (let y = -m0 + 40; y < m0; y += 80) for (let x = -m0 + 40 + ((y / 80) % 2 ? 40 : 0); x < m0; x += 80) { g.beginPath(); g.arc(x, y, 9, 0, Math.PI * 2); g.fill(); }
  g.rotate(-Math.PI / 4);
  // the name in big bubbly letters
  g.font = `900 ${u * 1.25}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = u * 0.32; g.strokeStyle = '#ffffff'; g.strokeText('ESTATES', 0, 0);
  const grad = g.createLinearGradient(-u * 3, 0, u * 3, 0);
  ['#ff5a6e', '#ff9a2e', '#ffc22e', '#34d17c', '#2fb4ff', '#a86cff'].forEach((c, i, a) => grad.addColorStop(i / (a.length - 1), c));
  g.fillStyle = grad; g.fillText('ESTATES', 0, 0);
  g.font = `700 ${u * 0.3}px ${FONT}`; g.fillStyle = '#5b8f73'; g.fillText('buy · build · trade', 0, u * 0.85);
  // the card piles
  for (const [dy, col, name, ic] of [[-2.25, '#ffd7ec', 'FORTUNE', 'fortune'], [2.25, '#ffe9c8', 'COUNCIL', 'council']]) {
    g.save(); g.translate(0, dy * u);
    g.fillStyle = col; rrect(g, -u * 1.05, -u * 0.68, u * 2.1, u * 1.36, 22); g.fill();
    g.setLineDash([18, 12]); g.lineWidth = 6; g.strokeStyle = 'rgba(43,36,64,.25)'; g.stroke(); g.setLineDash([]);
    ICONS[ic](g, -u * 0.55, 0, u * 0.8);
    g.font = `800 ${u * 0.26}px ${FONT}`; g.fillStyle = '#6a4a6a'; g.textAlign = 'left'; g.fillText(name, -u * 0.1, 0);
    g.restore();
  }
  g.restore();
  // the squares, one side at a time (each side turned to the bottom: the text reads from outside)
  for (let k = 0; k < 4; k++) {
    g.save(); g.translate(S / 2, S / 2); g.rotate(k * Math.PI / 2);
    for (let j = 0; j < 10; j++) paintSquare(g, k * 10 + j, u);
    g.restore();
  }
  // a soft outer rim
  g.lineWidth = 10; g.strokeStyle = '#f0dcb4'; g.strokeRect(5, 5, S - 10, S - 10);
  return cv;
}
function paintSquare(g, i, u) {
  const q = squareInfo(i), Q = SQUARES[i];
  const x0 = (q.lx - q.w / 2) * u, y0 = (H - C) * u, w = q.w * u, h = C * u;
  g.save();
  g.beginPath(); g.rect(x0, y0, w, h); g.clip();
  g.fillStyle = q.corner ? '#fff0cc' : '#fff8ea'; g.fillRect(x0, y0, w, h);
  g.strokeStyle = '#e9d3a8'; g.lineWidth = 4; g.strokeRect(x0 + 2, y0 + 2, w - 4, h - 4);
  const cx = x0 + w / 2;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const name = (text, y, size, col = '#3a2f4a', maxW = w - 18) => {
    g.font = `800 ${size}px ${FONT}`; g.fillStyle = col;
    const lines = wrap(g, text.toUpperCase(), maxW);
    lines.forEach((l, n) => g.fillText(l, cx, y + (n - (lines.length - 1) / 2) * size * 1.05));
  };
  const price = (p, y) => { g.font = `700 ${u * 0.17}px ${FONT}`; g.fillStyle = '#6a5a4a'; g.fillText(`$${p}`, cx, y); };
  if (Q.type === 'street') {
    const G = GROUPS[Q.g];
    g.fillStyle = G.col; rrect(g, x0 + 6, y0 + 6, w - 12, u * 0.34, 12); g.fill();
    g.fillStyle = 'rgba(255,255,255,.35)'; rrect(g, x0 + 12, y0 + 10, w - 24, u * 0.09, 8); g.fill();
    name(Q.name, y0 + h * 0.43, u * 0.15);
    price(Q.price, y0 + h * 0.86);
  } else if (Q.type === 'station') {
    name(Q.name, y0 + h * 0.2, u * 0.13);
    ICONS.station(g, cx, y0 + h * 0.55, u * 0.6);
    price(Q.price, y0 + h * 0.88);
  } else if (Q.type === 'utility') {
    name(Q.name, y0 + h * 0.2, u * 0.13);
    (i === 12 ? ICONS.sun : ICONS.drop)(g, cx, y0 + h * 0.55, u * 0.62);
    price(Q.price, y0 + h * 0.88);
  } else if (Q.type === 'tax') {
    name(Q.name, y0 + h * 0.2, u * 0.13);
    (i === 4 ? ICONS.bag : ICONS.hat)(g, cx, y0 + h * 0.52, u * 0.6);
    g.font = `700 ${u * 0.15}px ${FONT}`; g.fillStyle = '#b8434f'; g.fillText(`Pay $${Q.tax}`, cx, y0 + h * 0.87);
  } else if (Q.type === 'fortune' || Q.type === 'council') {
    name(Q.name, y0 + h * 0.2, u * 0.15, Q.type === 'fortune' ? '#d9408f' : '#d97a1e');
    ICONS[Q.type](g, cx, y0 + h * 0.58, u * 0.62);
  } else paintCorner(g, i, x0, y0, w, h, u);
  g.restore();
}
function paintCorner(g, i, x0, y0, w, h, u) {
  const cx = x0 + w / 2, cy = y0 + h / 2;
  g.save(); g.translate(cx, cy); g.rotate(-Math.PI / 4);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  const big = (t, y, col, size = u * 0.27) => { g.font = `900 ${size}px ${FONT}`; g.lineWidth = size * 0.22; g.strokeStyle = '#ffffff'; g.lineJoin = 'round'; g.strokeText(t, 0, y); g.fillStyle = col; g.fillText(t, 0, y); };
  const small = (t, y, col = '#6a5a4a') => { g.font = `700 ${u * 0.13}px ${FONT}`; g.fillStyle = col; g.fillText(t, 0, y); };
  if (i === 0) {
    big('START', -u * 0.32, '#ff5a6e', u * 0.34);
    small('collect $200 as you pass', u * 0.02);
    // a big friendly arrow pointing the way round (towards square 1: to the left)
    g.rotate(Math.PI / 4);
    g.fillStyle = '#34d17c';
    g.beginPath(); g.moveTo(-u * 0.62, u * 0.42); g.lineTo(-u * 0.3, u * 0.2); g.lineTo(-u * 0.3, u * 0.33); g.lineTo(u * 0.5, u * 0.33); g.lineTo(u * 0.5, u * 0.51); g.lineTo(-u * 0.3, u * 0.51); g.lineTo(-u * 0.3, u * 0.64); g.closePath(); g.fill();
  } else if (i === 10) {
    g.rotate(Math.PI / 4);
    // the cell in the inner part, "just visiting" round the outer edges
    const s = C * u, a = -s / 2, inner = s - 0.45 * u;
    g.fillStyle = '#ffb64a'; rrect(g, a + 6, a + 6, inner - 6, inner - 6, 14); g.fill();
    g.strokeStyle = '#5a4a3a'; g.lineWidth = 9; g.lineCap = 'round';
    for (let n = 1; n < 5; n++) { const x = a + 6 + (inner - 6) * n / 5; g.beginPath(); g.moveTo(x, a + 18); g.lineTo(x, a + inner - 12); g.stroke(); }
    g.save(); g.translate(a + inner / 2 + 3, a + inner / 2 + 3); g.rotate(-Math.PI / 4);
    g.font = `900 ${u * 0.24}px ${FONT}`; g.lineWidth = u * 0.06; g.strokeStyle = '#ffffff'; g.strokeText('JAIL', 0, 0); g.fillStyle = '#d9402f'; g.fillText('JAIL', 0, 0);
    g.restore();
    g.font = `700 ${u * 0.12}px ${FONT}`; g.fillStyle = '#6a5a4a';
    g.fillText('JUST', a + inner / 2, s / 2 - u * 0.22);
    g.save(); g.translate(s / 2 - u * 0.22, a + inner / 2); g.rotate(-Math.PI / 2); g.fillText('VISITING', 0, 0); g.restore();
  } else if (i === 20) {
    big('PICNIC', -u * 0.38, '#34a86a');
    big('PARK', -u * 0.1, '#34a86a');
    // a picnic basket on a gingham blanket
    g.fillStyle = '#ff8a9a'; rrect(g, -u * 0.42, u * 0.12, u * 0.84, u * 0.42, 10); g.fill();
    g.fillStyle = 'rgba(255,255,255,.55)'; for (let n = 0; n < 4; n++) { g.fillRect(-u * 0.42 + n * u * 0.21, u * 0.12, u * 0.1, u * 0.42); g.fillRect(-u * 0.42, u * 0.12 + n * u * 0.105, u * 0.84, u * 0.05); }
    g.fillStyle = '#c99a5b'; rrect(g, -u * 0.22, u * 0.22, u * 0.44, u * 0.24, 8); g.fill();
    g.strokeStyle = '#a8794a'; g.lineWidth = 8; g.beginPath(); g.arc(0, u * 0.22, u * 0.16, Math.PI, 0); g.stroke();
  } else if (i === 30) {
    big('GO TO', -u * 0.38, '#5a66e8');
    big('JAIL', -u * 0.1, '#5a66e8');
    // a whistle
    g.fillStyle = '#ffd24a'; g.beginPath(); g.arc(-u * 0.08, u * 0.32, u * 0.17, 0, Math.PI * 2); g.fill();
    rrect(g, -u * 0.08, u * 0.15, u * 0.42, u * 0.15, 8); g.fill();
    g.fillStyle = '#2b2440'; g.beginPath(); g.arc(-u * 0.08, u * 0.32, u * 0.06, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ff5a6e'; g.lineWidth = 7; g.beginPath(); g.moveTo(-u * 0.24, u * 0.3); g.quadraticCurveTo(-u * 0.45, u * 0.45, -u * 0.3, u * 0.6); g.stroke();
  }
  g.restore();
}

// ---------- the world: sky, island, sea, board ----------
export function skyTexture() {
  const cv = document.createElement('canvas'); cv.width = 4; cv.height = 256;
  const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, '#7fc8ff'); gr.addColorStop(0.55, '#bfe6ff'); gr.addColorStop(1, '#ffe9f2');
  g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export function cloud(seed) {
  const g = new THREE.Group(), m = toyMat('#ffffff', { rough: 1 });
  const r = (n) => { const x = Math.sin(seed * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  const n = 4 + Math.floor(r(0) * 3);
  for (let i = 0; i < n; i++) {
    const s = 1.1 + r(i + 1) * 1.2;
    const b = new THREE.Mesh(new THREE.SphereGeometry(s, 14, 10), m);
    b.position.set((i - n / 2) * 1.4 + r(i + 9) * 0.6, r(i + 5) * 0.6, r(i + 7) * 1.2 - 0.6);
    b.scale.y = 0.7;
    g.add(b);
  }
  return g;
}
function tree(x, z, s, col) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * s, 0.16 * s, 0.7 * s, 8), toyMat('#b07a4a'));
  trunk.position.y = 0.35 * s; trunk.castShadow = true;
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.62 * s, 14, 10), toyMat(col, { rough: 0.7 }));
  top.position.y = 1.05 * s; top.castShadow = true;
  const top2 = new THREE.Mesh(new THREE.SphereGeometry(0.42 * s, 12, 8), toyMat(col, { rough: 0.7 }));
  top2.position.set(0.25 * s, 1.45 * s, 0.1 * s); top2.castShadow = true;
  g.add(trunk, top, top2);
  g.position.set(x, 0, z);
  return g;
}
// G: the graphics settings (Low: no clouds, no shadows, fewer trees)
export function buildWorld(G = {}) {
  const group = new THREE.Group();
  const low = G.effects === 'low' || G.shadows === 'off';
  // light: a warm low-ish sun with soft shadows, a pastel sky / grass fill
  const hemi = new THREE.HemisphereLight(0xd6efff, 0x9fe39a, 1.25);
  group.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(9, 18, 7);
  sun.castShadow = G.shadows !== 'off';
  sun.shadow.mapSize.set(G.shadows === 'high' || G.shadows === 'ultra' ? 2048 : 1024, G.shadows === 'high' || G.shadows === 'ultra' ? 2048 : 1024);
  Object.assign(sun.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10, near: 1, far: 50 });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.02; sun.shadow.radius = 4;
  group.add(sun, sun.target);
  // the sea and the island
  const sea = new THREE.Mesh(new THREE.CircleGeometry(160, 64), new THREE.MeshStandardMaterial({ color: 0x7fe0e6, roughness: 0.25, metalness: 0.05 }));
  sea.rotation.x = -Math.PI / 2; sea.position.y = -0.55; sea.receiveShadow = true;
  group.add(sea);
  const island = new THREE.Mesh(new THREE.CylinderGeometry(15, 16.2, 0.9, 64, 1), toyMat('#8fdc7a', { rough: 0.9 }));
  island.position.y = -0.45; island.receiveShadow = true;
  group.add(island);
  const beach = new THREE.Mesh(new THREE.CylinderGeometry(16.25, 17.4, 0.5, 64, 1), toyMat('#ffe3a6', { rough: 0.95 }));
  beach.position.y = -0.58; beach.receiveShadow = true;
  group.add(beach);
  // the board: a thick cream slab with rounded edges, its picture on top
  const slab = new THREE.Mesh(roundedBox(2 * H + 0.3, 0.3, 2 * H + 0.3, 0.12, 3), toyMat('#ffe9c2', { rough: 0.55 }));
  slab.position.y = BOARD.TOP - 0.16; slab.receiveShadow = true; slab.castShadow = true;
  group.add(slab);
  const tex = new THREE.CanvasTexture(paintBoard(G.textures === 'low' ? 1024 : 2048));
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const top = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  top.rotation.x = -Math.PI / 2; top.position.y = BOARD.TOP + 0.002; top.receiveShadow = true;
  group.add(top);
  // trees and flowers round the board
  const trees = [];
  const cols = ['#5ccf6e', '#43c27a', '#7fdc5a', '#ff9ac8', '#ffb64a'];
  const n = low ? 10 : 22;
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2 + 0.2 * Math.sin(i * 3.1), r = 9.6 + 3.8 * (0.5 + 0.5 * Math.sin(i * 7.7));
    const t = tree(Math.cos(a) * r, Math.sin(a) * r, 0.9 + 0.6 * (0.5 + 0.5 * Math.sin(i * 2.3)), cols[i % cols.length]);
    t.userData.ph = i * 1.7;
    trees.push(t); group.add(t);
  }
  const flowers = new THREE.InstancedMesh(new THREE.SphereGeometry(0.09, 8, 6), new THREE.MeshStandardMaterial({ roughness: 0.6 }), low ? 40 : 140);
  const fc = ['#ff5a6e', '#ffc22e', '#ffffff', '#a86cff', '#ff8ac0'].map(c => new THREE.Color(c)), m4 = new THREE.Matrix4();
  for (let i = 0; i < flowers.count; i++) {
    const a = i * 2.39996, r = 7.6 + (i * 0.618 % 1) * 6.8;
    m4.makeTranslation(Math.cos(a) * r, 0.05, Math.sin(a) * r);
    flowers.setMatrixAt(i, m4); flowers.setColorAt(i, fc[i % fc.length]);
  }
  group.add(flowers);
  // clouds drifting by
  const clouds = [];
  if (!low) for (let i = 0; i < 9; i++) {
    const c = cloud(i + 1);
    const a = i / 9 * Math.PI * 2;
    c.position.set(Math.cos(a) * (32 + (i % 3) * 9), 9 + (i % 4) * 2.5, Math.sin(a) * (32 + (i % 3) * 9));
    c.scale.setScalar(1 + (i % 3) * 0.35);
    c.userData.a = a; c.userData.r = Math.hypot(c.position.x, c.position.z);
    clouds.push(c); group.add(c);
  }
  return {
    group, sun, top, background: skyTexture(),
    update(t, dt) {
      for (const c of clouds) { c.userData.a += dt * 0.012; c.position.x = Math.cos(c.userData.a) * c.userData.r; c.position.z = Math.sin(c.userData.a) * c.userData.r; }
      for (const tr of trees) tr.rotation.z = Math.sin(t * 1.3 + tr.userData.ph) * 0.025;
      sea.position.y = -0.55 + Math.sin(t * 0.8) * 0.03;
    },
    dispose() {
      group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
      tex.dispose();
    },
  };
}

// ---------- the menu card picture (lobby and Practice) ----------
export function paintEsCard(cv) {
  const W2 = cv.width, H2 = cv.height, g = cv.getContext('2d');
  const sky = g.createLinearGradient(0, 0, 0, H2);
  sky.addColorStop(0, '#8fd0ff'); sky.addColorStop(1, '#ffe4f0');
  g.fillStyle = sky; g.fillRect(0, 0, W2, H2);
  // clouds
  g.fillStyle = 'rgba(255,255,255,.9)';
  for (const [x, y, r] of [[0.18, 0.18, 0.07], [0.25, 0.15, 0.09], [0.32, 0.19, 0.06], [0.78, 0.12, 0.06], [0.85, 0.1, 0.08]]) { g.beginPath(); g.arc(x * W2, y * H2, r * W2, 0, Math.PI * 2); g.fill(); }
  // a tilted board
  g.save(); g.translate(W2 / 2, H2 * 0.62); g.scale(1, 0.55); g.rotate(Math.PI / 4);
  const s = Math.min(W2, H2) * 0.62;
  g.fillStyle = '#ffe1aa'; g.fillRect(-s / 2 - 8, -s / 2 - 8, s + 16, s + 16);
  g.fillStyle = '#fff6e0'; g.fillRect(-s / 2, -s / 2, s, s);
  g.fillStyle = '#dff7ea'; g.fillRect(-s * 0.36, -s * 0.36, s * 0.72, s * 0.72);
  const cols = GROUPS.map(x => x.col);
  for (let n = 0; n < 9; n++) {
    const f = -s / 2 + s * 0.14 + n * s * 0.08;
    g.fillStyle = cols[n % 8]; g.fillRect(f, s * 0.36, s * 0.07, s * 0.04);
    g.fillStyle = cols[(n + 2) % 8]; g.fillRect(-s * 0.4, f, s * 0.04, s * 0.07);
    g.fillStyle = cols[(n + 4) % 8]; g.fillRect(f, -s * 0.4, s * 0.07, s * 0.04);
    g.fillStyle = cols[(n + 6) % 8]; g.fillRect(s * 0.36, f, s * 0.04, s * 0.07);
  }
  g.restore();
  // a little house and a token
  const hx = W2 * 0.62, hy = H2 * 0.55, hs = H2 * 0.16;
  g.fillStyle = '#4fd18b'; g.fillRect(hx - hs / 2, hy - hs / 2, hs, hs * 0.8);
  g.fillStyle = '#2fa86a'; g.beginPath(); g.moveTo(hx - hs * 0.65, hy - hs / 2); g.lineTo(hx, hy - hs * 1.05); g.lineTo(hx + hs * 0.65, hy - hs / 2); g.fill();
  g.fillStyle = '#ff5a6e'; g.beginPath(); g.arc(W2 * 0.38, H2 * 0.6, hs * 0.38, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#ffffff'; for (const dx of [-0.12, 0.12]) { g.beginPath(); g.arc(W2 * 0.38 + dx * hs, H2 * 0.58, hs * 0.09, 0, Math.PI * 2); g.fill(); }
  g.fillStyle = '#2b2440'; for (const dx of [-0.12, 0.12]) { g.beginPath(); g.arc(W2 * 0.38 + dx * hs, H2 * 0.585, hs * 0.05, 0, Math.PI * 2); g.fill(); }
  // two dice
  for (const [x, y, n] of [[0.2, 0.78, 5], [0.3, 0.82, 3]]) {
    const ds = H2 * 0.13;
    g.fillStyle = '#fffaf2'; rrect(g, x * W2 - ds / 2, y * H2 - ds / 2, ds, ds, ds * 0.2); g.fill();
    g.fillStyle = '#2b2440';
    const P = { 3: [[0.25, 0.25], [0.5, 0.5], [0.75, 0.75]], 5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]] }[n];
    for (const [a, b] of P) { g.beginPath(); g.arc(x * W2 - ds / 2 + a * ds, y * H2 - ds / 2 + b * ds, ds * 0.08, 0, Math.PI * 2); g.fill(); }
  }
}
