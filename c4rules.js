// Board Games: Connect 4 (four in a row). The pure rules (no three.js): host (bghost.js), screens (bgc4.js), checks.
// A standing frame of 7 columns x 6 rows. b = 42 letters, row 0 at the bottom, cell = row * 7 + col: 'a' = seat 0's
// disc (goes first), 'b' = seat 1's, '.' empty. Drop into a column: it falls to the lowest empty cell. Four in a row
// (across, up or diagonal) wins; `win` = the winning cells (they glow). A full frame is a draw.

export const COLS = 7, ROWS = 6;
const DISC = ['a', 'b'];
export function newC4() { return { game: 'c4', b: '.'.repeat(COLS * ROWS), turn: 0, moves: [], last: -1, win: null, result: null }; }
export const dropRow = (b, c) => { for (let r = 0; r < ROWS; r++) if (b[r * COLS + c] === '.') return r; return -1; };
export const openCols = (s) => (s.result ? [] : [...Array(COLS).keys()].filter(c => dropRow(s.b, c) >= 0));

// every line of four (cells), built once
export const LINES = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    const cells = [0, 1, 2, 3].map(k => [r + dr * k, c + dc * k]);
    if (cells.every(([y, x]) => y >= 0 && y < ROWS && x >= 0 && x < COLS)) LINES.push(cells.map(([y, x]) => y * COLS + x));
  }
}
export function winLine(b) {
  for (const L of LINES) { const d = b[L[0]]; if (d !== '.' && b[L[1]] === d && b[L[2]] === d && b[L[3]] === d) return L; }
  return null;
}

function drop(s, c) {
  const r = dropRow(s.b, c), cell = r * COLS + c;
  const b = s.b.slice(0, cell) + DISC[s.turn] + s.b.slice(cell + 1);
  s.b = b; s.last = cell; s.moves = [...s.moves, c];
  const w = winLine(b);
  if (w) { s.win = w; s.result = { winner: s.turn, reason: 'four' }; }
  else if (!b.includes('.')) s.result = { winner: -1, reason: 'full' };
  s.turn = 1 - s.turn;
  return { k: 'drop', col: c, row: r, cell, by: 1 - s.turn, win: w ? 1 : 0 };
}

export const C4 = {
  id: 'c4', name: 'Connect 4', seats: [2, 2],
  init() { return newC4(); },
  view(s) { return s; },
  current(s) { return s.result ? [] : [s.turn]; },
  result(s) { return s.result; },
  plies(s) { return s.moves.length; },
  act(s, seat, a) {
    if (s.result) return { ok: false, error: 'The game is over' };
    if (seat !== s.turn) return { ok: false, error: 'Not your turn' };
    const c = a ? a.c : -1;
    if (!Number.isInteger(c) || c < 0 || c >= COLS) return { ok: false, error: 'Pick a column' };
    if (dropRow(s.b, c) < 0) return { ok: false, error: 'That column is full' };
    return { ok: true, events: [drop(s, c)] };
  },
  // the move timer ran out: a random legal disc is dropped for them
  timeoutMove(s, seat, rng = Math.random) { const o = openCols(s); return o.length ? { c: o[Math.floor(rng() * o.length)] } : null; },
  timeout(s, seat) { s.result = { winner: 1 - seat, reason: 'time' }; return s.result; },
  bot(s, seat, level, rng = Math.random) { return { c: c4Bot(s, level, rng) }; },
};

// ---------- the bots ----------
const ORDER = [3, 2, 4, 1, 5, 0, 6];
// the search works in place on numbers: g[cell] = 0 empty, 1 / 2 a disc; h[col] = how full the column is
function fourAt(g, cell, d) {
  const r = (cell / COLS) | 0, c = cell % COLS;
  for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
    let n = 1;
    for (let k = 1; k < 4; k++) { const y = r + dr * k, x = c + dc * k; if (y < 0 || y >= ROWS || x < 0 || x >= COLS || g[y * COLS + x] !== d) break; n++; }
    for (let k = 1; k < 4; k++) { const y = r - dr * k, x = c - dc * k; if (y < 0 || y >= ROWS || x < 0 || x >= COLS || g[y * COLS + x] !== d) break; n++; }
    if (n >= 4) return true;
  }
  return false;
}
function gScore(g, me) {
  const mine = me + 1, theirs = 2 - me;
  let sc = 0;
  for (const L of LINES) {
    let m = 0, t = 0;
    for (const i of L) { if (g[i] === mine) m++; else if (g[i] === theirs) t++; }
    if (m && t) continue;
    if (m === 3) sc += 50; else if (m === 2) sc += 6; else if (m === 1) sc += 1;
    if (t === 3) sc -= 60; else if (t === 2) sc -= 6; else if (t === 1) sc -= 1;
  }
  for (let r = 0; r < ROWS; r++) { if (g[r * COLS + 3] === mine) sc += 4; else if (g[r * COLS + 3] === theirs) sc -= 4; }
  return sc;
}
function negamax(g, h, turn, depth, alpha, beta, ply, ctx) {
  if (++ctx.n > ctx.max) ctx.stop = true;
  if (ctx.stop) return 0;
  let any = false;
  for (const c of ORDER) {
    if (h[c] >= ROWS) continue;
    any = true;
    const cell = h[c] * COLS + c;
    g[cell] = turn + 1; h[c]++;
    let v;
    if (fourAt(g, cell, turn + 1)) v = 100000 - ply;
    else if (depth <= 1) { ctx.n++; v = -gScore(g, 1 - turn); }
    else v = -negamax(g, h, 1 - turn, depth - 1, -beta, -alpha, ply + 1, ctx);
    g[cell] = 0; h[c]--;
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return any ? alpha : 0;
}
export function c4Bot(s, level = 'normal', rng = Math.random) {
  const opts = openCols(s);
  if (!opts.length) return -1;
  const me = s.turn;
  const wins = (c, who) => { const r = dropRow(s.b, c), cell = r * COLS + c; return !!winLine(s.b.slice(0, cell) + DISC[who] + s.b.slice(cell + 1)); };
  if (level === 'easy') {
    const win = opts.find(c => wins(c, me));
    if (win !== undefined && rng() < 0.6) return win;
    const block = opts.find(c => wins(c, 1 - me));
    if (block !== undefined) return block;
    return opts[Math.floor(rng() * opts.length)];
  }
  const g = new Int8Array(COLS * ROWS), h = new Int8Array(COLS);
  for (let i = 0; i < g.length; i++) g[i] = s.b[i] === 'a' ? 1 : s.b[i] === 'b' ? 2 : 0;
  for (let c = 0; c < COLS; c++) h[c] = Math.max(0, dropRow(s.b, c) < 0 ? ROWS : dropRow(s.b, c));
  // deepening up to 4 (normal) / 8 (hard) plies; a node budget keeps a move under ~0.1 s (the last full depth counts)
  const target = level === 'hard' ? 8 : 4;
  let cand = [];
  const ctx = { n: 0, max: 25000, stop: false };
  for (let depth = 2; depth <= target; depth++) {
    const got = [];
    let bestV = -Infinity;
    for (const c of ORDER.filter(x => opts.includes(x))) {
      const cell = h[c] * COLS + c;
      g[cell] = me + 1; h[c]++;
      const v = fourAt(g, cell, me + 1) ? 100000 : -negamax(g, h, 1 - me, depth - 1, -1e9, -(bestV - 1), 1, ctx);
      g[cell] = 0; h[c]--;
      if (ctx.stop) break;
      if (v > bestV - 1) { got.push([c, v]); if (v > bestV) bestV = v; }
    }
    if (ctx.stop) break;
    cand = got.filter(([, v]) => v > bestV - 1);
  }
  const best = cand.map(([c]) => c);
  return best.length ? best[Math.floor(rng() * best.length)] : opts[0];
}
