// Board Games: the small pictures on the game cards in the lobby and in Practice, drawn on a canvas in code
// (no image files). One function per game; paintBgCard(canvas, id) picks it.
export const BG_CARDS = [
  ['chess', 'Chess', '2 players · checkmate the king'],
  ['check', 'Checkers', '2 players · jump and take every piece'],
  ['c4', 'Connect 4', '2 players · four in a row'],
  ['ships', 'Battleship', '2 players · hide your fleet, sink theirs'],
];

function board(g, n, x, y, w, a, b) {
  const s = w / n;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { g.fillStyle = (r + c) % 2 ? b : a; g.fillRect(x + c * s, y + r * s, s, s); }
}
function chess(g, W) {
  g.fillStyle = '#3a2416'; g.fillRect(0, 0, W, W);
  board(g, 4, 6, 6, W - 12, '#ecd6ac', '#8a5a34');
  const s = (W - 12) / 4;
  // a king and a knight, drawn as simple silhouettes
  const piece = (cx, cy, col, edge, knight) => {
    g.fillStyle = col; g.strokeStyle = edge; g.lineWidth = 1.5;
    g.beginPath();
    g.ellipse(cx, cy + s * 0.36, s * 0.32, s * 0.08, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.beginPath();
    if (knight) { g.moveTo(cx - s * 0.2, cy + s * 0.33); g.lineTo(cx - s * 0.12, cy - s * 0.05); g.lineTo(cx - s * 0.2, cy - s * 0.22); g.lineTo(cx + s * 0.05, cy - s * 0.38); g.lineTo(cx + s * 0.25, cy - s * 0.1); g.lineTo(cx + s * 0.08, cy - s * 0.08); g.lineTo(cx + s * 0.2, cy + s * 0.33); }
    else { g.moveTo(cx - s * 0.22, cy + s * 0.33); g.lineTo(cx - s * 0.12, cy - s * 0.12); g.lineTo(cx - s * 0.2, cy - s * 0.2); g.lineTo(cx + s * 0.2, cy - s * 0.2); g.lineTo(cx + s * 0.12, cy - s * 0.12); g.lineTo(cx + s * 0.22, cy + s * 0.33); }
    g.closePath(); g.fill(); g.stroke();
    if (!knight) { g.fillRect(cx - s * 0.03, cy - s * 0.42, s * 0.06, s * 0.2); g.fillRect(cx - s * 0.1, cy - s * 0.36, s * 0.2, s * 0.06); }
  };
  piece(6 + s * 1.5, 6 + s * 1.5, '#f4ead2', '#6a5a40', false);
  piece(6 + s * 2.5, 6 + s * 2.5, '#26201c', '#000', true);
}
function checkers(g, W) {
  g.fillStyle = '#2a1a10'; g.fillRect(0, 0, W, W);
  board(g, 4, 6, 6, W - 12, '#e8d2a6', '#3e5a3a');
  const s = (W - 12) / 4;
  const disc = (c, r, col, king) => {
    const cx = 6 + (c + 0.5) * s, cy = 6 + (r + 0.5) * s;
    for (const [dy, k] of king ? [[3, 0], [-1, 1]] : [[0, 1]]) {
      g.fillStyle = col; g.beginPath(); g.arc(cx, cy + dy, s * 0.36, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy + dy, s * 0.26, 0, Math.PI * 2); g.stroke();
      void k;
    }
    if (king) { g.strokeStyle = '#e0b040'; g.lineWidth = 2; g.beginPath(); g.arc(cx, cy - 1, s * 0.36, 0, Math.PI * 2); g.stroke(); }
  };
  disc(1, 0, '#c8302a'); disc(3, 0, '#c8302a'); disc(0, 3, '#efe4c8'); disc(2, 1, '#efe4c8', true); disc(1, 2, '#c8302a');
}
function c4(g, W) {
  g.fillStyle = '#20160f'; g.fillRect(0, 0, W, W);
  g.fillStyle = '#2a5bd0'; g.fillRect(6, 10, W - 12, W - 18);
  const cols = 5, rows = 4, s = (W - 12) / cols;
  const fill = { '3,0': '#d8342c', '2,0': '#f2c230', '2,1': '#d8342c', '1,0': '#d8342c', '1,1': '#f2c230', '1,2': '#d8342c', '0,0': '#f2c230', '0,1': '#f2c230', '0,2': '#f2c230', '0,3': '#d8342c', '4,0': '#f2c230' };
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    g.fillStyle = fill[`${c},${r}`] || '#14100c';
    g.beginPath(); g.arc(6 + (c + 0.5) * s, W - 8 - (r + 0.5) * ((W - 18) / rows), s * 0.36, 0, Math.PI * 2); g.fill();
  }
}
// Battleship: a patch of gridded sea, a grey ship, a red hit peg and two white misses
function ships(g, W) {
  g.fillStyle = '#1d4a6e'; g.fillRect(0, 0, W, W);
  const n = 6, s = (W - 8) / n;
  g.strokeStyle = 'rgba(220,240,255,.35)'; g.lineWidth = 1;
  for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(4 + i * s, 4); g.lineTo(4 + i * s, W - 4); g.stroke(); g.beginPath(); g.moveTo(4, 4 + i * s); g.lineTo(W - 4, 4 + i * s); g.stroke(); }
  // the ship: a pointed hull along a row, a bridge and a turret
  const y = 4 + s * 2.5, x0 = 4 + s * 0.6, x1 = 4 + s * 4.4;
  g.fillStyle = '#7d8a98'; g.strokeStyle = '#2a333c'; g.lineWidth = 1.5;
  g.beginPath(); g.moveTo(x0, y - s * 0.3); g.lineTo(x1 - s * 0.5, y - s * 0.32); g.quadraticCurveTo(x1, y - s * 0.2, x1 + s * 0.2, y); g.quadraticCurveTo(x1, y + s * 0.2, x1 - s * 0.5, y + s * 0.32); g.lineTo(x0, y + s * 0.3); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#c9cdd2'; g.fillRect(x0 + s * 1.3, y - s * 0.18, s * 0.8, s * 0.36);
  g.beginPath(); g.arc(x0 + s * 2.9, y, s * 0.15, 0, Math.PI * 2); g.fill();
  const peg = (cx, cy, col) => { g.fillStyle = col; g.strokeStyle = 'rgba(0,0,0,.5)'; g.beginPath(); g.arc(4 + (cx + 0.5) * s, 4 + (cy + 0.5) * s, s * 0.2, 0, Math.PI * 2); g.fill(); g.stroke(); };
  peg(3, 2, '#e0302a'); peg(1, 4, '#f2efe8'); peg(4, 0, '#f2efe8');
}
const PAINT = { chess, check: checkers, c4, ships };
export function paintBgCard(cv, id) {
  const W = cv.width = cv.height = 96;
  const g = cv.getContext('2d');
  (PAINT[id] || chess)(g, W);
}
