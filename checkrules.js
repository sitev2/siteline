// Board Games: Checkers. The pure rules (no three.js): host (bghost.js), screens (bgcheck.js) and checks.
// 8 x 8, play on the dark squares ((rank + file) even, "a1" dark), 12 pieces each. Seat 0 = red, at the bottom
// (ranks 1–3), moves first and up the board; seat 1 = white, at the top, moving down.
// b = 64 letters: 'r' red man, 'R' red king, 'w' white man, 'W' white king, '.' empty.
// Forced captures: if any jump is possible, a jump must be made. A multi-jump is one turn, sent one jump at a time:
// while `jumping` is a square, only that piece moves and only by jumping. A man reaching the far row becomes a king
// (and that ends the turn). Kings move and jump one step both ways. No pieces or no moves = loss. 40 moves each
// (80 turns) without a capture or a promotion = a draw.

const sqName = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
export { sqName as ckSquare };
const OWN = ['rR', 'wW'];
const ownerOf = (c) => (c === 'r' || c === 'R' ? 0 : c === 'w' || c === 'W' ? 1 : -1);
const isKing = (c) => c === 'R' || c === 'W';
export const DRAW_PLIES = 80;

export function newCheckers() {
  let b = '';
  for (let s = 0; s < 64; s++) {
    const r = s >> 3, f = s & 7, dark = ((r + f) & 1) === 0;
    b += dark && r <= 2 ? 'r' : dark && r >= 5 ? 'w' : '.';
  }
  return { game: 'check', b, turn: 0, jumping: -1, quiet: 0, moves: [], last: null, caps: [0, 0], result: null };
}

// the diagonal steps a piece at s may take: [[dr, df], …]
function dirs(c) {
  if (isKing(c)) return [[1, 1], [1, -1], [-1, 1], [-1, -1]];
  return ownerOf(c) === 0 ? [[1, 1], [1, -1]] : [[-1, 1], [-1, -1]];
}
const at = (r, f) => (r >= 0 && r < 8 && f >= 0 && f < 8 ? r * 8 + f : -1);

// single steps from s: { t, over } (over = the jumped square, or -1)
function stepsFrom(b, s, jumpsOnly) {
  const c = b[s], me = ownerOf(c), r = s >> 3, f = s & 7, out = [];
  for (const [dr, df] of dirs(c)) {
    const a = at(r + dr, f + df);
    if (a < 0) continue;
    if (b[a] === '.') { if (!jumpsOnly) out.push({ t: a, over: -1 }); continue; }
    if (ownerOf(b[a]) === 1 - me) { const j = at(r + 2 * dr, f + 2 * df); if (j >= 0 && b[j] === '.') out.push({ t: j, over: a }); }
  }
  return out;
}
const promotes = (c, t) => !isKing(c) && ((ownerOf(c) === 0 && (t >> 3) === 7) || (ownerOf(c) === 1 && (t >> 3) === 0));

// every legal single step for the side to move (forced captures, a jump in progress)
export function legalSteps(s) {
  if (s.result) return [];
  const b = s.b, me = s.turn, out = [];
  if (s.jumping >= 0) return stepsFrom(b, s.jumping, true).map(x => ({ f: s.jumping, ...x }));
  for (let i = 0; i < 64; i++) if (ownerOf(b[i]) === me) for (const x of stepsFrom(b, i, true)) out.push({ f: i, ...x });
  if (out.length) return out;
  for (let i = 0; i < 64; i++) if (ownerOf(b[i]) === me) for (const x of stepsFrom(b, i, false)) out.push({ f: i, ...x });
  return out;
}

// one step on a copy of the state (no checks): returns { state, ev }
function step(s, x) {
  const b = s.b.split(''), c = b[x.f];
  b[x.t] = c; b[x.f] = '.';
  let king = false, cap = '';
  if (x.over >= 0) { cap = b[x.over]; b[x.over] = '.'; }
  if (promotes(c, x.t)) { b[x.t] = c.toUpperCase(); king = true; }
  const n = { ...s, b: b.join(''), last: [x.f, x.t], caps: s.caps.slice() };
  if (cap) n.caps[1 - s.turn]++;
  const more = x.over >= 0 && !king && stepsFrom(n.b, x.t, true).length > 0;
  const mark = sqName(x.f) + (x.over >= 0 ? 'x' : '-') + sqName(x.t);
  if (more) { n.jumping = x.t; n.moves = s.jumping >= 0 ? [...s.moves.slice(0, -1), s.moves[s.moves.length - 1] + 'x' + sqName(x.t)] : [...s.moves, mark]; }
  else {
    n.jumping = -1;
    n.moves = s.jumping >= 0 ? [...s.moves.slice(0, -1), s.moves[s.moves.length - 1] + 'x' + sqName(x.t)] : [...s.moves, mark];
    n.turn = 1 - s.turn;
  }
  n.quiet = cap || king ? 0 : (more ? s.quiet : s.quiet + 1);
  if (!more) {
    if (!legalSteps(n).length) n.result = { winner: s.turn, reason: n.b.includes(OWN[n.turn][0]) || n.b.includes(OWN[n.turn][1]) ? 'blocked' : 'captured' };
    else if (n.quiet >= DRAW_PLIES) n.result = { winner: -1, reason: 'quiet' };
  }
  return { state: n, ev: { k: 'move', from: x.f, to: x.t, over: x.over, cap: cap ? 1 : 0, king: king ? 1 : 0, more: more ? 1 : 0 } };
}

export const CHECKERS = {
  id: 'check', name: 'Checkers', seats: [2, 2],
  init() { return newCheckers(); },
  view(s) { return s; },
  current(s) { return s.result ? [] : [s.turn]; },
  result(s) { return s.result; },
  plies(s) { return s.moves.length; },
  act(s, seat, a) {
    if (s.result) return { ok: false, error: 'The game is over' };
    if (seat !== s.turn) return { ok: false, error: 'Not your turn' };
    const f = a && a.f | 0, t = a && a.t | 0;
    const x = legalSteps(s).find(m => m.f === f && m.t === t);
    if (!x) {
      const jumps = legalSteps(s).some(m => m.over >= 0);
      return { ok: false, error: s.jumping >= 0 ? 'Keep jumping with the same piece' : jumps ? 'You must jump' : 'That move is not allowed' };
    }
    const { state, ev } = step(s, x);
    Object.assign(s, state);
    return { ok: true, events: [ev] };
  },
  timeout(s, seat) { s.result = { winner: 1 - seat, reason: 'time' }; return s.result; },
  bot(s, seat, level, rng = Math.random) { const x = checkersBot(s, level, rng); return x ? { f: x.f, t: x.t } : null; },
};

// ---------- the bots: whole turns (every jump of a multi-jump) searched with alpha-beta ----------
function turns(s) {
  const out = [];
  const walk = (st, first) => {
    for (const x of legalSteps(st)) {
      const { state } = step(st, x);
      if (state.jumping >= 0 && !state.result) walk(state, first || x);
      else out.push({ first: first || x, state });
    }
  };
  walk(s, null);
  return out;
}
// from seat `me`'s side: men 100 + how far up, kings 160, a little for the back row and the middle
function evalFor(s, me) {
  if (s.result) return s.result.winner === me ? 10000 : s.result.winner === -1 ? 0 : -10000;
  let sc = 0;
  for (let i = 0; i < 64; i++) {
    const c = s.b[i];
    if (c === '.') continue;
    const o = ownerOf(c), r = i >> 3, f = i & 7;
    let v = isKing(c) ? 160 : 100 + (o === 0 ? r : 7 - r) * 4;
    if (!isKing(c) && ((o === 0 && r === 0) || (o === 1 && r === 7))) v += 6;
    if (f >= 2 && f <= 5 && r >= 2 && r <= 5) v += 4;
    sc += o === me ? v : -v;
  }
  return sc;
}
function ab(s, depth, alpha, beta, me) {
  if (depth === 0 || s.result) return evalFor(s, me) * (s.turn === me ? 1 : -1);
  const list = turns(s);
  for (const { state } of list) {
    const v = -ab(state, depth - 1, -beta, -alpha, me);
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
export function checkersBot(s, level = 'normal', rng = Math.random) {
  const list = turns(s);
  if (!list.length) return null;
  if (level === 'easy') return list[Math.floor(rng() * list.length)].first;
  const depth = level === 'hard' ? 5 : 2, me = s.turn;
  let bestV = -Infinity;
  const cand = [];
  for (const { first, state } of list) {
    const v = -ab(state, depth - 1, -100001, -(bestV - 1), me);
    if (v > bestV - 1) { cand.push([first, v]); if (v > bestV) bestV = v; }
  }
  const best = cand.filter(([, v]) => v > bestV - 1).map(([f]) => f);
  return best[Math.floor(rng() * best.length)];
}
