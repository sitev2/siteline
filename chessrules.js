// Board Games: Chess. The pure rules (no three.js): used by the host (bghost.js), by every screen (legal-move
// highlights, bggame.js / bgchess.js) and by the checks (check_boardgames.mjs).
// The board is 64 squares, sq = rank * 8 + file, rank 0 = white's back row ("a1" = 0, "h8" = 63).
// The state sent round is plain JSON: b = 64 letters ('PNBRQK' white, 'pnbrqk' black, '.' empty), turn 'w' | 'b',
// cast ('KQkq' or '-'), ep (en passant square or -1), half (moves since a pawn move or capture), full, moves (SAN list),
// last [from, to], caps { w, b } (pieces each side has LOST), check, result.
// The engine inside (Pos) works on numbers with make / unmake: fast enough for the bots' search on the host.
// Rules: every move, castling (both sides, only when legal), en passant, promotion, check, checkmate, stalemate, the
// 50-move draw, threefold repetition, insufficient material. Seat 0 plays white, seat 1 black.

const LET = '.PNBRQK';
export const sqName = (s) => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
export const sqOf = (n) => (typeof n === 'string' && /^[a-h][1-8]$/.test(n) ? (n.charCodeAt(0) - 97) + (n.charCodeAt(1) - 49) * 8 : -1);

// ---------- precomputed moves per square ----------
const KN = [], KG = [], RAY = [];
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];     // [file, rank]: 0–3 rook, 4–7 bishop
for (let s = 0; s < 64; s++) {
  const f = s & 7, r = s >> 3;
  KN[s] = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]].filter(([a, b]) => f + a >= 0 && f + a < 8 && r + b >= 0 && r + b < 8).map(([a, b]) => s + a + b * 8);
  KG[s] = DIRS.filter(([a, b]) => f + a >= 0 && f + a < 8 && r + b >= 0 && r + b < 8).map(([a, b]) => s + a + b * 8);
  RAY[s] = DIRS.map(([a, b]) => { const out = []; let x = f + a, y = r + b; while (x >= 0 && x < 8 && y >= 0 && y < 8) { out.push(x + y * 8); x += a; y += b; } return out; });
}

// move = from | to << 6 | promo << 12 | flag << 15 (flag 1 en passant, 2 castle, 4 double pawn step)
const mv = (f, t, p = 0, fl = 0) => f | (t << 6) | (p << 12) | (fl << 15);
export const mFrom = (m) => m & 63, mTo = (m) => (m >> 6) & 63, mPromo = (m) => (m >> 12) & 7, mFlag = (m) => m >> 15;
const CASTLE_MASK = new Array(64).fill(15);
CASTLE_MASK[0] = 15 & ~2; CASTLE_MASK[7] = 15 & ~1; CASTLE_MASK[4] = 15 & ~3;
CASTLE_MASK[56] = 15 & ~8; CASTLE_MASK[63] = 15 & ~4; CASTLE_MASK[60] = 15 & ~12;

export class Pos {
  constructor(st) {
    this.b = new Int8Array(64);
    for (let s = 0; s < 64; s++) { const c = st.b[s], i = LET.indexOf(c.toUpperCase()); this.b[s] = c === '.' ? 0 : (c === c.toUpperCase() ? i : -i); }
    this.side = st.turn === 'b' ? -1 : 1;
    this.cast = (st.cast.includes('K') ? 1 : 0) | (st.cast.includes('Q') ? 2 : 0) | (st.cast.includes('k') ? 4 : 0) | (st.cast.includes('q') ? 8 : 0);
    this.ep = st.ep >= 0 ? st.ep : -1;
    this.half = st.half | 0;
    this.k = [this.b.indexOf(6), this.b.indexOf(-6)];   // [white king, black king]
    this.stack = [];
  }
  kingOf(side) { return this.k[side > 0 ? 0 : 1]; }
  // is square s attacked by `by` (1 white, -1 black)?
  attacked(s, by) {
    const b = this.b;
    // pawns: a white pawn on s - 7 / s - 9 attacks s
    const f = s & 7;
    if (by > 0) { if (s >= 8) { if (f > 0 && b[s - 9] === 1) return true; if (f < 7 && b[s - 7] === 1) return true; } }
    else if (s < 56) { if (f > 0 && b[s + 7] === -1) return true; if (f < 7 && b[s + 9] === -1) return true; }
    for (const t of KN[s]) if (b[t] === 2 * by) return true;
    for (const t of KG[s]) if (b[t] === 6 * by) return true;
    const R = RAY[s];
    for (let d = 0; d < 8; d++) {
      const ray = R[d];
      for (let i = 0; i < ray.length; i++) {
        const p = b[ray[i]];
        if (!p) continue;
        if (p * by > 0) { const a = p * by; if (a === 5 || (d < 4 ? a === 4 : a === 3)) return true; }
        break;
      }
    }
    return false;
  }
  inCheck(side = this.side) { return this.attacked(this.kingOf(side), -side); }
  // every pseudo-legal move (captures only if caps)
  gen(caps = false) {
    const b = this.b, us = this.side, out = [];
    for (let s = 0; s < 64; s++) {
      const p = b[s] * us;
      if (p <= 0) continue;
      if (p === 1) {
        const fwd = us > 0 ? 8 : -8, r = s >> 3, f = s & 7, last = us > 0 ? 6 : 1, start = us > 0 ? 1 : 6;
        const t = s + fwd;
        if (!caps && !b[t]) {
          if (r === last) for (const q of [5, 4, 3, 2]) out.push(mv(s, t, q)); else out.push(mv(s, t));
          if (r === start && !b[t + fwd]) out.push(mv(s, t + fwd, 0, 4));
        } else if (caps && !b[t] && r === last) out.push(mv(s, t, 5));
        for (const df of [-1, 1]) {
          if (f + df < 0 || f + df > 7) continue;
          const c = t + df;
          if (b[c] * us < 0) { if (r === last) for (const q of [5, 4, 3, 2]) out.push(mv(s, c, q)); else out.push(mv(s, c)); }
          else if (c === this.ep) out.push(mv(s, c, 0, 1));
        }
      } else if (p === 2 || p === 6) {
        for (const t of (p === 2 ? KN : KG)[s]) { const q = b[t] * us; if (q < 0 || (!caps && !q)) out.push(mv(s, t)); }
        if (p === 6 && !caps) {
          const home = us > 0 ? 4 : 60, kk = us > 0 ? 1 : 4, qq = us > 0 ? 2 : 8;
          if (s === home && (this.cast & kk) && !b[s + 1] && !b[s + 2] && b[s + 3] === 4 * us && !this.attacked(s, -us) && !this.attacked(s + 1, -us) && !this.attacked(s + 2, -us)) out.push(mv(s, s + 2, 0, 2));
          if (s === home && (this.cast & qq) && !b[s - 1] && !b[s - 2] && !b[s - 3] && b[s - 4] === 4 * us && !this.attacked(s, -us) && !this.attacked(s - 1, -us) && !this.attacked(s - 2, -us)) out.push(mv(s, s - 2, 0, 2));
        }
      } else {
        const R = RAY[s], d0 = p === 3 ? 4 : 0, d1 = p === 4 ? 4 : 8;
        for (let d = d0; d < d1; d++) {
          const ray = R[d];
          for (let i = 0; i < ray.length; i++) {
            const t = ray[i], q = b[t] * us;
            if (q > 0) break;
            if (q < 0) { out.push(mv(s, t)); break; }
            if (!caps) out.push(mv(s, t));
          }
        }
      }
    }
    return out;
  }
  make(m) {
    const b = this.b, f = mFrom(m), t = mTo(m), fl = mFlag(m), pr = mPromo(m), p = b[f], us = this.side;
    let cap = b[t], capSq = t;
    if (fl === 1) { capSq = t - 8 * us; cap = b[capSq]; b[capSq] = 0; }
    this.stack.push([m, cap, this.cast, this.ep, this.half]);
    b[t] = pr ? pr * us : p; b[f] = 0;
    if (fl === 2) { if (t > f) { b[f + 1] = b[f + 3]; b[f + 3] = 0; } else { b[f - 1] = b[f - 4]; b[f - 4] = 0; } }
    if (p === 6 * us) this.k[us > 0 ? 0 : 1] = t;
    this.cast &= CASTLE_MASK[f] & CASTLE_MASK[t];
    this.ep = fl === 4 ? f + 8 * us : -1;
    this.half = (Math.abs(p) === 1 || cap) ? 0 : this.half + 1;
    this.side = -us;
  }
  unmake() {
    const [m, cap, cast, ep, half] = this.stack.pop();
    const b = this.b, f = mFrom(m), t = mTo(m), fl = mFlag(m), pr = mPromo(m);
    this.side = -this.side;
    const us = this.side;
    b[f] = pr ? us : b[t]; b[t] = 0;
    if (fl === 1) b[t - 8 * us] = cap; else b[t] = cap;
    if (fl === 2) { if (t > f) { b[f + 3] = b[f + 1]; b[f + 1] = 0; } else { b[f - 4] = b[f - 1]; b[f - 1] = 0; } }
    if (b[f] === 6 * us) this.k[us > 0 ? 0 : 1] = f;
    this.cast = cast; this.ep = ep; this.half = half;
  }
  legal(caps = false) {
    const out = [];
    for (const m of this.gen(caps)) { this.make(m); if (!this.attacked(this.kingOf(-this.side), this.side)) out.push(m); this.unmake(); }
    return out;
  }
  // back to the JSON form
  toState(base) {
    let s = '';
    for (let i = 0; i < 64; i++) { const p = this.b[i]; s += p > 0 ? LET[p] : p < 0 ? LET[-p].toLowerCase() : '.'; }
    const c = (this.cast & 1 ? 'K' : '') + (this.cast & 2 ? 'Q' : '') + (this.cast & 4 ? 'k' : '') + (this.cast & 8 ? 'q' : '');
    return { ...base, b: s, turn: this.side > 0 ? 'w' : 'b', cast: c || '-', ep: this.ep, half: this.half };
  }
  // the repetition key: pieces, side, castling, and en passant only if it could really be taken
  key() {
    let ep = -1;
    if (this.ep >= 0) for (const m of this.legal(true)) if (mFlag(m) === 1) { ep = this.ep; break; }
    return `${Array.from(this.b).join(',')}|${this.side}|${this.cast}|${ep}`;
  }
}

export function perft(pos, depth) {
  if (depth === 0) return 1;
  const ms = pos.legal();
  if (depth === 1) return ms.length;
  let n = 0;
  for (const m of ms) { pos.make(m); n += perft(pos, depth - 1); pos.unmake(); }
  return n;
}

export const uci = (m) => sqName(mFrom(m)) + sqName(mTo(m)) + (mPromo(m) ? ' pnbrqk'[mPromo(m)] : '');
// SAN of a legal move m in pos (before it is made)
export function san(pos, m) {
  const f = mFrom(m), t = mTo(m), p = Math.abs(pos.b[f]), fl = mFlag(m);
  let s;
  if (fl === 2) s = t > f ? 'O-O' : 'O-O-O';
  else {
    const cap = pos.b[t] || fl === 1;
    if (p === 1) s = (cap ? 'abcdefgh'[f & 7] + 'x' : '') + sqName(t) + (mPromo(m) ? '=' + LET[mPromo(m)] : '');
    else {
      const others = pos.legal().filter(o => o !== m && mTo(o) === t && Math.abs(pos.b[mFrom(o)]) === p);
      let dis = '';
      if (others.length) {
        const sameFile = others.some(o => (mFrom(o) & 7) === (f & 7)), sameRank = others.some(o => (mFrom(o) >> 3) === (f >> 3));
        dis = !sameFile ? 'abcdefgh'[f & 7] : !sameRank ? String((f >> 3) + 1) : sqName(f);
      }
      s = LET[p] + dis + (cap ? 'x' : '') + sqName(t);
    }
  }
  pos.make(m);
  const chk = pos.inCheck(), mate = chk && !pos.legal().length;
  pos.unmake();
  return s + (mate ? '#' : chk ? '+' : '');
}

// ---------- material ----------
// can `side` ('w' | 'b') still give mate at all? (only a king, or a king and one knight or bishop: no)
export function canMate(b, side) {
  const own = [...b].filter(c => c !== '.' && (side === 'w' ? c === c.toUpperCase() : c === c.toLowerCase())).map(c => c.toUpperCase());
  if (own.some(c => c === 'P' || c === 'R' || c === 'Q')) return true;
  return own.filter(c => c === 'N' || c === 'B').length >= 2;
}
function insufficient(b) {
  const rest = [];
  for (let s = 0; s < 64; s++) { const c = b[s]; if (c !== '.' && c.toUpperCase() !== 'K') rest.push([c, s]); }
  if (!rest.length) return true;
  if (rest.length === 1 && 'NBnb'.includes(rest[0][0])) return true;
  // only bishops, all on squares of one colour
  if (rest.every(([c]) => c === 'B' || c === 'b')) { const col = rest.map(([, s]) => ((s >> 3) + (s & 7)) & 1); return col.every(x => x === col[0]); }
  return false;
}

// ---------- the rules interface ----------
export const START = 'RNBQKBNR' + 'PPPPPPPP' + '.'.repeat(32) + 'pppppppp' + 'rnbqkbnr';
export function newState(b = START, turn = 'w', cast = 'KQkq', ep = -1) {
  const s = { game: 'chess', b, turn, cast, ep, half: 0, full: 1, moves: [], last: null, caps: { w: '', b: '' }, check: false, result: null, keys: {} };
  const p = new Pos(s);
  s.check = p.inCheck();
  s.keys[p.key()] = 1;
  return s;
}
// a state from a FEN string (the checks use it)
export function fromFen(fen) {
  const [rows, turn, cast, ep] = fen.trim().split(/\s+/);
  const ranks = rows.split('/').reverse();
  let b = '';
  for (const r of ranks) for (const c of r) b += /\d/.test(c) ? '.'.repeat(+c) : c;
  return newState(b, turn, cast || '-', ep && ep !== '-' ? sqOf(ep) : -1);
}
const seatSide = (seat) => (seat === 0 ? 'w' : 'b');
export function legalMoves(s) { return s.result ? [] : new Pos(s).legal(); }
// the legal moves as { from, to, promo } (for the screens)
export function movesFrom(s, from) { return legalMoves(s).filter(m => mFrom(m) === from).map(m => ({ from, to: mTo(m), promo: mPromo(m) ? ' pnbrqk'[mPromo(m)] : '', castle: mFlag(m) === 2, ep: mFlag(m) === 1 })); }

function applyMove(s, m) {
  const pos = new Pos(s), f = mFrom(m), t = mTo(m), fl = mFlag(m), side = s.turn;
  const notation = san(pos, m);
  const capPiece = fl === 1 ? (side === 'w' ? 'p' : 'P') : s.b[t] !== '.' ? s.b[t] : '';
  pos.make(m);
  const n = pos.toState(s);
  n.moves = [...s.moves, notation];
  n.uci = [...(s.uci || []), uci(m)];
  n.last = [f, t];
  n.full = s.full + (side === 'b' ? 1 : 0);
  n.caps = { ...s.caps };
  if (capPiece) n.caps[side === 'w' ? 'b' : 'w'] += capPiece;
  n.keys = { ...s.keys };
  const key = pos.key();
  n.keys[key] = (n.keys[key] || 0) + 1;
  n.check = pos.inCheck();
  const any = pos.legal().length > 0;
  const ev = { k: 'move', from: f, to: t, san: notation, cap: capPiece ? 1 : 0, castle: fl === 2 ? 1 : 0, ep: fl === 1 ? 1 : 0, promo: mPromo(m) ? ' pnbrqk'[mPromo(m)] : '', check: n.check ? 1 : 0 };
  if (!any) n.result = n.check ? { winner: side === 'w' ? 0 : 1, reason: 'checkmate' } : { winner: -1, reason: 'stalemate' };
  else if (n.keys[key] >= 3) n.result = { winner: -1, reason: 'repetition' };
  else if (n.half >= 100) n.result = { winner: -1, reason: 'fifty' };
  else if (insufficient(n.b)) n.result = { winner: -1, reason: 'material' };
  return { state: n, ev };
}

export const CHESS = {
  id: 'chess', name: 'Chess', seats: [2, 2],
  init() { return newState(); },
  view(s) { const { keys, ...v } = s; return v; },
  current(s) { return s.result ? [] : [s.turn === 'w' ? 0 : 1]; },
  result(s) { return s.result; },
  plies(s) { return s.moves.length; },
  // intent { m: 'e7e8q' }  (uci)
  act(s, seat, a) {
    if (s.result) return { ok: false, error: 'The game is over' };
    if (seatSide(seat) !== s.turn) return { ok: false, error: 'Not your turn' };
    const want = a && typeof a.m === 'string' ? a.m.toLowerCase() : '';
    const m = legalMoves(s).find(x => uci(x) === want);
    if (m === undefined) return { ok: false, error: 'That move is not allowed' };
    const { state, ev } = applyMove(s, m);
    Object.assign(s, state);
    return { ok: true, events: [ev] };
  },
  // a flag fell: the other side wins, unless it can't mate any more (a draw)
  timeout(s, seat) {
    const other = seat === 0 ? 'b' : 'w';
    s.result = canMate(s.b, other) ? { winner: 1 - seat, reason: 'time' } : { winner: -1, reason: 'time-draw' };
    return s.result;
  },
  bot(s, seat, level, rng = Math.random) { return { m: uci(chessBot(s, level, rng)) }; },
};

// ---------- the bots ----------
const VAL = [0, 100, 320, 330, 500, 900, 0];
// piece-square tables from white's side, a1 first (our own simple numbers: centre, development, pawns forward, king safe)
const PST = {
  1: [0, 0, 0, 0, 0, 0, 0, 0, 5, 10, 10, -20, -20, 10, 10, 5, 5, -5, -10, 0, 0, -10, -5, 5, 0, 0, 0, 20, 20, 0, 0, 0, 5, 5, 10, 25, 25, 10, 5, 5, 10, 10, 20, 30, 30, 20, 10, 10, 50, 50, 50, 50, 50, 50, 50, 50, 0, 0, 0, 0, 0, 0, 0, 0],
  2: [-50, -40, -30, -30, -30, -30, -40, -50, -40, -20, 0, 5, 5, 0, -20, -40, -30, 5, 10, 15, 15, 10, 5, -30, -30, 0, 15, 20, 20, 15, 0, -30, -30, 5, 15, 20, 20, 15, 5, -30, -30, 0, 10, 15, 15, 10, 0, -30, -40, -20, 0, 0, 0, 0, -20, -40, -50, -40, -30, -30, -30, -30, -40, -50],
  3: [-20, -10, -10, -10, -10, -10, -10, -20, -10, 5, 0, 0, 0, 0, 5, -10, -10, 10, 10, 10, 10, 10, 10, -10, -10, 0, 10, 10, 10, 10, 0, -10, -10, 5, 5, 10, 10, 5, 5, -10, -10, 0, 5, 10, 10, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -10, -10, -10, -10, -20],
  4: [0, 0, 0, 5, 5, 0, 0, 0, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, -5, 0, 0, 0, 0, 0, 0, -5, 5, 10, 10, 10, 10, 10, 10, 5, 0, 0, 0, 0, 0, 0, 0, 0],
  5: [-20, -10, -10, -5, -5, -10, -10, -20, -10, 0, 5, 0, 0, 0, 0, -10, -10, 5, 5, 5, 5, 5, 0, -10, 0, 0, 5, 5, 5, 5, 0, -5, -5, 0, 5, 5, 5, 5, 0, -5, -10, 0, 5, 5, 5, 5, 0, -10, -10, 0, 0, 0, 0, 0, 0, -10, -20, -10, -10, -5, -5, -10, -10, -20],
  6: [20, 30, 10, 0, 0, 10, 30, 20, 20, 20, 0, 0, 0, 0, 20, 20, -10, -20, -20, -20, -20, -20, -20, -10, -20, -30, -30, -40, -40, -30, -30, -20, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30, -30, -40, -40, -50, -50, -40, -40, -30],
};
// from the side to move's point of view
function evaluate(pos) {
  let sc = 0;
  const b = pos.b;
  for (let s = 0; s < 64; s++) {
    const p = b[s];
    if (!p) continue;
    if (p > 0) sc += VAL[p] + PST[p][s];
    else sc -= VAL[-p] + PST[-p][s ^ 56];
  }
  return sc * pos.side;
}
const order = (pos, ms) => ms.map(m => { const c = pos.b[mTo(m)]; return [m, (c ? 10 * VAL[Math.abs(c)] - VAL[Math.abs(pos.b[mFrom(m)])] : 0) + (mPromo(m) ? 800 : 0)]; }).sort((a, b) => b[1] - a[1]).map(x => x[0]);
const MATE = 100000;
function quiesce(pos, alpha, beta, ctx, qd = 0) {
  ctx.n++;
  const stand = evaluate(pos);
  if (stand >= beta) return beta;
  if (stand > alpha) alpha = stand;
  if (qd > 6) return alpha;
  for (const m of order(pos, pos.gen(true))) {
    pos.make(m);
    if (pos.attacked(pos.kingOf(-pos.side), pos.side)) { pos.unmake(); continue; }
    const v = -quiesce(pos, -beta, -alpha, ctx, qd + 1);
    pos.unmake();
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
function search(pos, depth, alpha, beta, ctx, ply) {
  if (depth === 0) return ctx.q ? quiesce(pos, alpha, beta, ctx) : (ctx.n++, evaluate(pos));
  const ms = order(pos, pos.legal());
  if (!ms.length) return pos.inCheck() ? -MATE + ply : 0;
  for (const m of ms) {
    pos.make(m);
    const v = -search(pos, depth - 1, -beta, -alpha, ctx, ply + 1);
    pos.unmake();
    if (v >= beta) return beta;
    if (v > alpha) alpha = v;
  }
  return alpha;
}
// a few openings for the hard bot (uci moves so far → its replies)
const BOOK = {
  '': ['e2e4', 'd2d4', 'c2c4', 'g1f3'],
  'e2e4': ['e7e5', 'c7c5', 'e7e6'], 'd2d4': ['d7d5', 'g8f6'], 'c2c4': ['e7e5', 'g8f6'], 'g1f3': ['d7d5', 'g8f6'],
  'e2e4 e7e5': ['g1f3'], 'e2e4 c7c5': ['g1f3'], 'e2e4 e7e6': ['d2d4'], 'd2d4 d7d5': ['c2c4'], 'd2d4 g8f6': ['c2c4'],
  'e2e4 e7e5 g1f3': ['b8c6'], 'e2e4 e7e5 g1f3 b8c6': ['f1b5', 'f1c4'], 'd2d4 d7d5 c2c4': ['e7e6', 'c7c6'],
};
export function chessBot(s, level = 'normal', rng = Math.random) {
  const pos = new Pos(s);
  const ms = pos.legal();
  if (!ms.length) return null;
  if (level === 'hard' && s.uci) {
    const list = BOOK[s.uci.join(' ')];
    if (list) { const pick = list[Math.floor(rng() * list.length)], m = ms.find(x => uci(x) === pick); if (m !== undefined) return m; }
  }
  const depth = level === 'easy' ? 1 : level === 'hard' ? 3 : 2;
  const ctx = { n: 0, q: level === 'hard' };
  if (level === 'easy' && rng() < 0.3) return ms[Math.floor(rng() * ms.length)];
  // root: every move within `tol` of the best is a candidate (an exact value inside the window); one of them at random
  const tol = level === 'easy' ? 60 : 4;
  let bestV = -MATE - 1;
  const cand = [];
  for (const m of order(pos, ms)) {
    pos.make(m);
    const v = -search(pos, depth - 1, -MATE - 1, -(bestV - tol), ctx, 1);
    pos.unmake();
    if (v > bestV - tol) { cand.push([m, v]); if (v > bestV) bestV = v; }
  }
  const best = cand.filter(([, v]) => v > bestV - tol).map(([m]) => m);
  return best[Math.floor(rng() * best.length)];
}
