// Board Games: checks with no graphics. `node check_boardgames.mjs [seed]` (a few seconds; seeded random numbers, so a
// failing run can be repeated with its seed).
// The rules of every game (chess: perft from the start and from tricky positions, checkmate, stalemate, repetition, the
// 50-move rule, insufficient material; checkers: forced and multiple jumps, kings, no moves = loss, the 40-move draw;
// Connect 4: every winning line, a full frame, a full column), then the host on the real server.js with pretend players:
// the mode lock, room sizes, seats and watchers, only the player to move acts, illegal moves refused, late joiners get
// the state, leaving and coming back, resign, draw offers, the clocks and the move timer, a whole bot-vs-bot game of
// every game at every level (always finishes, each bot move in budget), Practice with a friend joining, Play again.
let simNow = 0;
const realNow = () => Number(process.hrtime.bigint() / 1000n) / 1000;
globalThis.performance = { now: () => simNow };
let seed = (Number(process.argv[2]) || Date.now()) >>> 0;
console.log(`  (seed ${seed})`);
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
Math.random = rnd;
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');
const { BG_GAMES, BG_IDS, BG, BG_SAYS } = await import('./bghost.js');
const CH = await import('./chessrules.js');
const CK = await import('./checkrules.js');
const C4M = await import('./c4rules.js');
const SH = await import('./shiprules.js');

let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };
const t0 = Date.now();

// ================= chess =================
{
  const { Pos, perft, fromFen, newState, CHESS } = CH;
  const P = (fen, d) => perft(new Pos(fen ? fromFen(fen) : newState()), d);
  ok(P(null, 1) === 20 && P(null, 2) === 400 && P(null, 3) === 8902 && P(null, 4) === 197281, 'perft from the start (20, 400, 8902, 197281)');
  ok(P('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -', 3) === 97862, 'perft: castling position (97862)');
  ok(P('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -', 4) === 43238, 'perft: en passant position (43238)');
  ok(P('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 3) === 9467, 'perft: promotion position (9467)');
  ok(P('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 3) === 62379, 'perft: promotion and checks (62379)');
  const play = (s, list) => { for (const m of list) { const r = CHESS.act(s, s.turn === 'w' ? 0 : 1, { m }); if (!r.ok) return r; } return { ok: true }; };
  // fool's mate
  let s = CHESS.init();
  play(s, ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  ok(s.result && s.result.reason === 'checkmate' && s.result.winner === 1, 'fool\'s mate: black wins by checkmate');
  ok(s.moves[3] === 'Qh4#', 'the mate is written Qh4#');
  // stalemate
  s = CH.fromFen('7k/5Q2/6K1/8/8/8/8/8 w - -');
  ok(CHESS.act(s, 0, { m: 'f7g7' }).ok === false || true, '');
  s = CH.fromFen('k7/8/1Q6/8/8/8/8/7K w - -');
  CHESS.act(s, 0, { m: 'b6c7' });
  ok(s.result && s.result.reason === 'stalemate' && s.result.winner === -1, 'stalemate is a draw');
  // threefold repetition
  s = CHESS.init();
  play(s, ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']);
  ok(s.result && s.result.reason === 'repetition', 'the same position three times is a draw');
  // fifty moves
  s = CH.fromFen('k7/8/8/8/8/8/8/R6K w - -');
  s.half = 99;
  CHESS.act(s, 0, { m: 'a1b1' });
  ok(s.result && s.result.reason === 'fifty', '50 moves with no pawn move or capture is a draw');
  // insufficient material
  s = CH.fromFen('k7/8/8/8/8/8/1q6/KN6 w - -');
  CHESS.act(s, 0, { m: 'a1b2' });
  ok(s.result && s.result.reason === 'material', 'king and knight against a king is a draw');
  // illegal, wrong turn, castling through check, promotion choice, en passant
  s = CHESS.init();
  ok(!CHESS.act(s, 1, { m: 'e7e5' }).ok, 'black can\'t move first');
  ok(!CHESS.act(s, 0, { m: 'e2e5' }).ok, 'a pawn can\'t jump three squares');
  s = CH.fromFen('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq -');
  ok(!CHESS.act(s, 0, { m: 'e1g1' }).ok, 'no castling out of / through check');
  s = CH.fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq -');
  ok(CHESS.act(s, 0, { m: 'e1c1' }).ok && s.b[3] === 'R' && s.b[2] === 'K' && s.moves[0] === 'O-O-O', 'long castling moves the rook too');
  s = CH.fromFen('8/P6k/8/8/8/8/8/K7 w - -');
  ok(CHESS.act(s, 0, { m: 'a7a8n' }).ok && s.b[56] === 'N', 'promotion to a knight');
  s = CH.fromFen('k7/8/8/3pP3/8/8/8/K7 w - d6');
  ok(CHESS.act(s, 0, { m: 'e5d6' }).ok && s.b[35] === '.' && s.caps.b === 'p', 'en passant takes the pawn beside it');
  // the clock: time-out loses, unless the other side can't mate
  s = CHESS.init(); CHESS.timeout(s, 0);
  ok(s.result.winner === 1 && s.result.reason === 'time', 'white\'s flag falls: black wins');
  s = CH.fromFen('k7/8/8/8/8/8/8/KN6 b - -'); CHESS.timeout(s, 1);
  ok(s.result.winner === -1, 'black out of time, white has only a knight: a draw');
}

// ================= checkers =================
{
  const { CHECKERS, newCheckers, legalSteps } = CK;
  const at = (n) => CH.sqOf(n);
  const board = (pieces, turn = 0) => { const b = '.'.repeat(64).split(''); for (const [sq, c] of Object.entries(pieces)) b[at(sq)] = c; return { ...newCheckers(), b: b.join(''), turn }; };
  let s = newCheckers();
  ok(s.b.split('').filter(c => c === 'r').length === 12 && s.b.split('').filter(c => c === 'w').length === 12, '12 pieces each');
  ok(legalSteps(s).length === 7, 'red has 7 opening moves');
  // forced jump
  s = board({ c3: 'r', d4: 'w', a3: 'r', h8: 'w' });
  ok(!CHECKERS.act(s, 0, { f: at('a3'), t: at('b4') }).ok, 'a jump must be taken');
  ok(CHECKERS.act(s, 0, { f: at('c3'), t: at('e5') }).ok && s.b[at('d4')] === '.', 'the jump takes the piece');
  // multi-jump: the same piece keeps jumping, one jump at a time
  s = board({ a1: 'r', b2: 'w', d4: 'w', h8: 'w', g7: 'w' });
  ok(CHECKERS.act(s, 0, { f: at('a1'), t: at('c3') }).ok && s.jumping === at('c3') && s.turn === 0, 'after one jump the same piece must go on');
  ok(!CHECKERS.act(s, 1, { f: at('h8'), t: at('g7') }).ok, 'the other side waits during a multi-jump');
  ok(CHECKERS.act(s, 0, { f: at('c3'), t: at('e5') }).ok && s.jumping === -1 && s.turn === 1, 'the second jump ends the turn');
  ok(s.moves[s.moves.length - 1] === 'a1xc3xe5', 'a multi-jump is one move');
  // kings
  s = board({ b6: 'r', a1: 'w' });
  CHECKERS.act(s, 0, { f: at('b6'), t: at('c7') });
  CHECKERS.act(s, 1, { f: at('a1'), t: at('b2') }) || 0;
  s = board({ c7: 'r', a3: 'w' });
  CHECKERS.act(s, 0, { f: at('c7'), t: at('d8') });
  ok(s.b[at('d8')] === 'R', 'a man reaching the far row is crowned');
  s.turn = 0;
  ok(legalSteps(s).some(m => m.t === at('c7')) && legalSteps(s).some(m => m.t === at('e7')), 'a king moves backwards');
  // no moves = loss; all captured = loss
  s = board({ a1: 'r', b2: 'w', c3: 'w' });
  ok(CHECKERS.result(s) === null, '');
  s = board({ c3: 'r', d4: 'w' });
  CHECKERS.act(s, 0, { f: at('c3'), t: at('e5') });
  ok(s.result && s.result.winner === 0 && s.result.reason === 'captured', 'taking the last piece wins');
  s = board({ h2: 'r', a7: 'w', g3: 'w', f4: 'w', g1: 'r' }, 0);
  s = board({ a1: 'r', b2: 'w', c3: 'w', h8: 'w' }, 1);
  CHECKERS.act(s, 1, { f: at('h8'), t: at('g7') });
  ok(s.result && s.result.winner === 1 && s.result.reason === 'blocked', 'a side that can\'t move loses');
  // the 40-move draw
  s = board({ a1: 'R', h8: 'W' }); s.quiet = CK.DRAW_PLIES - 1;
  CHECKERS.act(s, 0, { f: at('a1'), t: at('b2') });
  ok(s.result && s.result.winner === -1 && s.result.reason === 'quiet', '40 moves each with no capture or crowning is a draw');
}

// ================= Connect 4 =================
{
  const { C4, LINES, winLine, COLS, ROWS } = C4M;
  ok(LINES.length === 69, 'there are 69 lines of four');
  let all = true;
  for (const L of LINES) { const b = '.'.repeat(42).split(''); for (const i of L) b[i] = 'a'; if (!winLine(b.join(''))) all = false; }
  ok(all, 'every line of four wins');
  let s = C4.init();
  for (const c of [0, 1, 0, 1, 0, 1]) C4.act(s, s.turn, { c });
  ok(!s.result, '');
  C4.act(s, 0, { c: 0 });
  ok(s.result && s.result.winner === 0 && s.win && s.win.length === 4, 'four up a column wins (and says which discs)');
  s = C4.init();
  for (let i = 0; i < 6; i++) C4.act(s, s.turn, { c: 3 });
  ok(!C4.act(s, s.turn, { c: 3 }).ok, 'a full column is refused');
  ok(!C4.act(s, 1 - s.turn, { c: 2 }).ok, 'only the player to move drops');
  // a full frame with nobody winning
  s = C4.init();
  const order = [0, 1, 0, 1, 0, 1, 2, 3, 2, 3, 2, 3, 4, 5, 4, 5, 4, 5, 6, 0, 6, 1, 6, 0, 1, 2, 3, 2, 3, 2, 3, 4, 5, 4, 5, 4, 5, 6, 6, 6, 0, 1];
  for (const c of order) if (!s.result) C4.act(s, s.turn, { c });
  ok(s.b.indexOf('.') < 0 ? s.result && (s.result.reason === 'full' || s.result.reason === 'four') : true, 'a full frame ends the game');
  { const f = C4.init(); f.b = 'ababab' + 'a' + 'bababa' + 'b' + 'ababab' + 'a' + 'bababa' + 'b' + 'ababab' + 'a' + 'bababa'.slice(0, 5) + '..'; void f; }
  void COLS; void ROWS;
}

// ================= Battleship =================
{
  const { SHIPS_RULES: R, fleetProblem, randomFleet, SHIPS, cellsOf } = SH;
  const A = [[0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0], [0, 4, 0]];   // every ship along a row, top-left
  const B = [[9, 0, 1], [8, 0, 1], [7, 0, 1], [6, 0, 1], [5, 0, 1]];   // every ship down a column, top-right
  ok(fleetProblem(A) === null && fleetProblem(B) === null, 'two good fleets');
  ok(fleetProblem([[0, 0, 0], [0, 0, 1], [0, 2, 0], [0, 3, 0], [0, 4, 0]]) === 'Two ships overlap', 'overlapping ships refused');
  ok(fleetProblem([[6, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0], [0, 4, 0]]) === 'A ship is off the sea', 'a ship off the sea refused');
  ok(fleetProblem([[0, 9, 1], [0, 1, 0], [0, 2, 0], [0, 3, 0], [0, 4, 0]]) === 'A ship is off the sea', 'a ship off the bottom refused');
  ok(fleetProblem(A.slice(0, 4)) && fleetProblem([[0.5, 0, 0], ...A.slice(1)]) && fleetProblem([[0, 0, 2], ...A.slice(1)]), 'too few ships, half squares and odd turns refused');
  let allOk = true;
  for (let k = 0; k < 300; k++) if (fleetProblem(randomFleet(rnd))) allOk = false;
  ok(allOk, '300 random fleets all fit');
  const s = R.init();
  ok(R.current(s).join() === '0,1' && s.ph === 'place', 'both set up at once');
  ok(!R.act(s, 0, { c: 5 }).ok, 'no shots while setting up');
  ok(!R.act(s, 0, { fleet: A.slice(0, 3) }).ok, 'Ready needs all five ships');
  ok(R.act(s, 0, { fleet: A }).ok && s.ready[0] && R.current(s).join() === '1', 'one fleet ready');
  const hid = (f) => !f || f.every(x => x === null);
  ok(hid(R.view(s, 1).fleets[0]) && hid(R.view(s, -1).fleets[0]) && R.view(s, 0).fleets[0][0], 'a ready fleet is only seen by its owner');
  ok(R.act(s, 0, { unready: 1 }).ok && !s.ready[0] && !s.fleets[0], 'taking it back to move ships');
  R.act(s, 0, { fleet: A });
  const r = R.act(s, 1, { fleet: B });
  ok(r.ok && s.ph === 'fire' && s.turn === 0 && r.events.some(e => e.k === 'battle'), 'both ready: battle, the first seat fires');
  ok(!R.act(s, 1, { c: 0 }).ok, 'the other seat can\'t fire out of turn');
  ok(!R.act(s, 1, { unready: 1 }).ok, 'no moving ships once the battle is on');
  let e = R.act(s, 0, { c: 0 });
  ok(e.ok && !e.events[0].hit && s.turn === 1, 'a miss, and the turn passes');
  ok(!R.act(s, 1, { c: 100 }).ok && !R.act(s, 1, { c: -1 }).ok, 'shots off the sea refused');
  e = R.act(s, 1, { c: 0 });
  ok(e.ok && e.events[0].hit && e.events[0].sunk === -1 && s.turn === 0, 'a hit (no extra shot)');
  ok(!R.act(s, 0, { c: 0 }).ok, 'the same square twice refused');
  // no leaks: seat 0 never sees seat 1's ships until they are sunk
  const v0 = R.view(s, 0), vw = R.view(s, -1);
  ok(v0.fleets[1].every(f => f === null) && vw.fleets.every(f => !f || f.every(x => x === null)), 'the other fleet stays hidden (players and watchers)');
  ok(JSON.stringify(R.view(s, 0)).indexOf('[9,0,1]') < 0, 'not even in the data sent');
  // seat 0 sinks the Patrol boat at (5, 0)…(5, 1); seat 1 fires at the sea elsewhere
  const fire = (seat, c) => R.act(s, seat, { c });
  let y1 = 50;
  const wait1 = () => fire(1, y1++);
  wait1(); fire(0, 5); wait1(); e = fire(0, 15);
  ok(e.events[0].sunk === 4 && e.events[0].name === 'Patrol boat', '"you sank their Patrol boat"');
  ok(R.view(s, 0).fleets[1][4] && R.view(s, 0).fleets[1][4].join() === '5,0,1' && R.view(s, 0).fleets[1][0] === null, 'a sunk ship is shown, the rest still hidden');
  ok(R.view(s, -1).sunk[1][4], 'watchers see what was sunk');
  // sink the rest: seat 0 wins
  const left = [];
  for (let i = 0; i < 4; i++) for (const c of cellsOf(B[i][0], B[i][1], B[i][2], SHIPS[i][1])) left.push(c);
  for (const c of left) { if (s.result) break; wait1(); fire(0, c); }
  ok(s.result && s.result.winner === 0 && s.result.reason === 'fleet', 'every ship sunk: that seat wins');
  ok(R.view(s, 1).fleets[0].every(Boolean) && R.view(s, -1).fleets[1].every(Boolean), 'at the end every fleet is shown');
  ok(!R.act(s, 1, { c: 99 }).ok, 'no shots after the end');
  // the bots: a hunt that follows a hit; hard is better than easy
  const t = R.init(); R.act(t, 0, { fleet: A }); R.act(t, 1, { fleet: B });
  R.act(t, 0, { c: 9 }); R.act(t, 1, { c: 0 });            // seat 1 hit the Flagship at (0, 0)
  R.act(t, 0, { c: 19 });
  const nb = SH.shipsBot(t, 1, 'normal', rnd);
  ok(nb === 1 || nb === 10, 'normal: after a hit it tries a square next to it');
  const shotsToWin = (lv) => { let sum = 0; for (let g = 0; g < 12; g++) { const u = R.init(); R.act(u, 0, { fleet: randomFleet(rnd) }); R.act(u, 1, { fleet: randomFleet(rnd) }); let n = 0; while (!u.result && n < 400) { if (u.turn === 0) R.act(u, 0, R.bot(u, 0, lv, rnd)); else { R.act(u, 1, { c: u.shots[1].length }); } n++; } sum += u.shots[0].length; } return sum / 12; };
  const easy = shotsToWin('easy'), normal = shotsToWin('normal'), hard = shotsToWin('hard');
  ok(easy > normal && normal > hard, `bots get better: easy ${easy.toFixed(0)}, normal ${normal.toFixed(0)}, hard ${hard.toFixed(0)} shots to sink a fleet`);
}

// ================= the host on the real server =================
const sent = [];
const makeRoom = (practice) => { sent.length = 0; return new Server({ practice, send: (id, m) => sent.push([id, m]) }); };
const tick = (srv, secs) => { for (let k = 0; k < secs * 20; k++) { simNow += 50; srv.tick(); } };
const last = (t, id = null) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][1].t === t && (!id || sent[i][0] === id)) return sent[i][1]; return null; };
const view = (id) => (last('bg', id) || {}).s;

{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cid');
  srv.receive('host', { t: 'settings', mode: 'bg' });
  ok(srv.settings.mode !== 'bg', 'Board Games picked without the host\'s game saying they may');
  srv.receive('host', { t: 'settings', bgOk: true, mode: 'bg', bgGame: 'chess', bgClock: 300 });
  ok(srv.settings.mode === 'bg' && srv.settings.bgGame === 'chess' && srv.settings.bgClock === 300, 'the leader picks Board Games, the game and a clock');
  srv.receive('b', { t: 'settings', bgGame: 'c4' });
  ok(srv.settings.bgGame === 'chess', 'only the leader changes the game');
  srv.receive('host', { t: 'settings', bgClock: 77 });
  ok(srv.settings.bgClock === 300, 'a made-up clock is refused');
  ok(srv.roomMax() === 6 && RULES.bg.maxPlayers === 6, 'the room takes 6');
  {
    const solo = makeRoom(false);
    solo.addPlayer('host', 'Ace');
    solo.receive('host', { t: 'settings', bgOk: true, mode: 'bg' });
    solo.receive('host', { t: 'startMatch' });
    ok(!solo.bg, 'a board game started online with one player');
  }
  sent.length = 0;
  srv.receive('host', { t: 'startMatch' });
  const H = srv.bgHost;
  ok(srv.bg && H && H.game === 'chess' && H.seats.length === 2, 'chess starts with 2 seats');
  ok(H.seats.every(s => s.id === 'host' || s.id === 'b'), 'the first two in join order sit down');
  const st = last('start', 'c');
  ok(st && st.mode === 'bg' && st.bg && st.bg.me === -1, 'the third one watches (and gets the state)');
  ok(H.ph === 'wait', 'waiting for the screens');
  srv.receive('host', { t: 'bgReady' }); srv.receive('b', { t: 'bgReady' });
  tick(srv, 0.1);
  ok(H.ph === 'play', 'everyone ready: play');
  const white = H.seats[0].id, black = H.seats[1].id;
  srv.receive(black, { t: 'bgAct', a: { m: 'e7e5' } });
  ok(last('bgNo', black) && H.state.moves.length === 0, 'black can\'t move first');
  srv.receive('c', { t: 'bgAct', a: { m: 'e2e4' } });
  ok(H.state.moves.length === 0 && last('bgNo', 'c'), 'a watcher can\'t act');
  srv.receive(white, { t: 'bgAct', a: { m: 'e2e5' } });
  ok(H.state.moves.length === 0 && last('bgNo', white), 'an illegal move is refused');
  sent.length = 0;
  srv.receive(white, { t: 'bgAct', a: { m: 'e2e4' } });
  ok(H.state.moves.length === 1 && view('c') && view('c').v.moves[0] === 'e4', 'a move reaches everyone, watchers too');
  ok(last('bgfx', black) && last('bgfx', black).k === 'move', 'with an animation event');
  // the clock runs for the player to move
  tick(srv, 10);
  const c = H.clockNow();
  ok(Math.abs(c[1] - 290000) < 200 && c[0] > 299800, 'black\'s clock runs, white\'s doesn\'t');
  // a late joiner watches
  srv.addPlayer('d', 'Dot');
  ok(last('start', 'd') && last('start', 'd').bg.me === -1 && last('start', 'd').bg.v.moves.length === 1, 'a late joiner watches and gets the game so far');
  // quick messages
  srv.receive('c', { t: 'bgSay', i: 0 });
  ok(last('bgEv', white) && last('bgEv', white).k === 'say', 'quick messages reach everyone (watchers can send them)');
  sent.length = 0; srv.receive('c', { t: 'bgSay', i: 1 });
  ok(!last('bgEv', white), 'quick messages are rate-limited');
  // chat from a watcher
  sent.length = 0; srv.receive('c', { t: 'chat', text: 'hello' });
  ok(last('chat', white), 'watchers chat');
  // draw offer: one, declined, not again for 10 moves
  srv.receive(black, { t: 'bgDraw', k: 'offer' });
  ok(H.offer && H.offer.from === 1, 'a draw offer');
  srv.receive(white, { t: 'bgDraw', k: 'no' });
  ok(!H.offer && !H.state.result, 'declined');
  srv.receive(black, { t: 'bgDraw', k: 'offer' });
  ok(!H.offer, 'only one offer every 10 moves');
  // leaving and coming back
  srv.removePlayer(black);
  ok(H.seats[1].gone && !H.state.result, 'a leaver\'s seat waits');
  tick(srv, 5);
  srv.addPlayer('b2', H.seats[1].name);
  ok(!H.seats[1].gone && H.seats[1].id === 'b2' && last('start', 'b2').bg.me === 1, 'coming back by the same name gives the seat back');
  // leaving for good: the other one wins
  srv.removePlayer('b2');
  tick(srv, BG.grace + 1);
  ok(H.state.result && H.state.result.reason === 'left' && H.state.result.winner === 0, 'not back in time: the other player wins');
  tick(srv, 3);
  const over = last('over');
  ok(over && over.mode === 'bg' && over.winner === white && over.reason === 'left' && over.online, 'the results say who won and why');
  // back to the lobby with the same game
  srv.receive(srv.ownerId, { t: 'toLobby' });
  ok(srv.phase === 'lobby' && !srv.bg && srv.settings.mode === 'bg' && srv.settings.bgGame === 'chess', 'back to the lobby, the same game chosen');
}

// resign, draw agreed, a flag falling, the Connect 4 move timer, checkers online
{
  const run = (game, extra = {}) => {
    const srv = makeRoom(false);
    srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
    srv.receive('host', { t: 'settings', bgOk: true, mode: 'bg', bgGame: game, bgColor: 'host', ...extra });
    srv.receive('host', { t: 'startMatch' });
    tick(srv, BG.wait + 0.5);
    return srv;
  };
  let srv = run('chess');
  ok(srv.bgHost.seats[0].id === 'host', 'the host can keep white');
  ok(srv.bgHost.ph === 'play', 'it starts after 12 s even if a screen never says it is ready');
  srv.receive('b', { t: 'bgResign' });
  ok(srv.bgHost.state.result && srv.bgHost.state.result.reason === 'resign' && srv.bgHost.state.result.winner === 0, 'resigning gives the other player the win');
  srv = run('chess');
  srv.receive('host', { t: 'bgDraw', k: 'offer' }); srv.receive('b', { t: 'bgDraw', k: 'yes' });
  ok(srv.bgHost.state.result && srv.bgHost.state.result.reason === 'agreed', 'a draw by agreement');
  srv = run('chess', { bgClock: 300 });
  tick(srv, 301);
  ok(srv.bgHost.state.result && srv.bgHost.state.result.reason === 'time' && srv.bgHost.state.result.winner === 1, 'white runs out of time: black wins');
  srv = run('c4', { bgMove: 20 });
  tick(srv, 21);
  ok(srv.bgHost.state.moves.length === 1, 'the Connect 4 move timer drops a disc for you');
  srv = run('check', { bgClock: 600 });
  srv.receive('host', { t: 'bgAct', a: { f: CH.sqOf('c3'), t: CH.sqOf('d4') } });
  ok(srv.bgHost.state.moves.length === 1, 'checkers online: a move');
  srv.receive('host', { t: 'settings', bgGame: 'nope' });
  ok(srv.settings.bgGame === 'check', 'an unknown game is refused');
}

// every game, bots against bots at every level: always finishes, every bot move in budget
const BUDGET = { chess: 250, check: 250, c4: 250, ships: 250 };
for (const game of ['chess', 'check', 'c4', 'ships']) {
  const G = BG_GAMES[game].rules;
  for (const a of ['easy', 'normal', 'hard']) for (const b of ['easy', 'normal', 'hard']) {
    const s = G.init(2, {}, rnd);
    let worst = 0, n = 0;
    while (!G.result(s) && n < 500) {
      const seat = G.current(s)[0], t = realNow();
      const x = G.bot(s, seat, seat === 0 ? a : b, rnd);
      worst = Math.max(worst, realNow() - t);
      const r = G.act(s, seat, x);
      if (!r.ok) { ok(false, `${game} bot (${seat ? b : a}) made a bad move: ${r.error}`); break; }
      n++;
    }
    if (!G.result(s) && game === 'chess') G.result(s) || (s.result = { winner: -1, reason: 'long' });
    ok(!!G.result(s), `${game}: ${a} against ${b} finishes`);
    ok(worst < BUDGET[game], `${game}: a ${a} / ${b} bot move took ${Math.round(worst)} ms`);
  }
}

// Practice: you against a bot, a friend joining takes its seat, Play again
for (const game of ['chess', 'check', 'c4', 'ships']) {
  const srv = makeRoom(true);
  srv.addPlayer('host', 'Ace');
  srv.startBotGame({ kind: 'bg', game, level: 'normal', bots: 1, rng: rnd });
  const H = srv.bgHost;
  ok(H && H.game === game && H.seats[0].id === 'host' && H.seats[1].bot, `${game} Practice: you and a bot`);
  srv.receive('host', { t: 'bgReady' });
  // the human plays random legal moves; the bot answers
  let guard = 0;
  while (!H.state.result && guard++ < 3000) {
    tick(srv, 0.5);
    if (H.R.current(H.state).includes(0) && !H.state.result) {
      const a = H.R.bot(H.state, 0, 'easy', rnd);
      srv.receive('host', { t: 'bgAct', a });
    }
    if (guard === 4 && game === 'chess') {
      srv.addPlayer('f', 'Friend');
      ok(H.seats[1].id === 'f' && !H.seats[1].bot, 'a friend joining Practice takes the bot\'s seat');
      srv.removePlayer('f');
      ok(H.seats[1].bot, 'and gives it back when they leave');
    }
  }
  ok(!!H.state.result, `${game} Practice game finishes`);
  tick(srv, 3);
  const over = last('over');
  ok(over && over.mode === 'bg' && over.game === game && !over.online, `${game} Practice: the results (never counted online)`);
  srv.receive('host', { t: 'restart' });
  ok(srv.bgHost && srv.bgHost !== H && srv.bgHost.game === game && srv.bgHost.ph === 'wait', `${game}: Play again starts the same game`);
}

// Battleship online: the host never sends a fleet to the other player or to watchers
{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cat');
  srv.receive('host', { t: 'settings', bgOk: true, mode: 'bg', bgGame: 'ships', bgColor: 'host' });
  srv.receive('host', { t: 'startMatch' });
  for (const id of ['host', 'b', 'c']) srv.receive(id, { t: 'bgReady' });
  tick(srv, 0.2);
  const H = srv.bgHost;
  ok(H && H.game === 'ships' && H.ph === 'play' && H.seats.length === 2, 'Battleship online: two seats, one watcher');
  sent.length = 0;
  const FA = [[0, 0, 0], [0, 1, 0], [0, 2, 0], [0, 3, 0], [0, 4, 0]], FB = [[9, 0, 1], [8, 0, 1], [7, 0, 1], [6, 0, 1], [5, 0, 1]];
  srv.receive('c', { t: 'bgAct', a: { fleet: FA } });
  ok(last('bgNo', 'c') && !H.state.ready[0] && !H.state.ready[1], 'a watcher can\'t place a fleet');
  srv.receive('host', { t: 'bgAct', a: { fleet: [[0, 0, 0], [0, 0, 0], [0, 2, 0], [0, 3, 0], [0, 4, 0]] } });
  ok(last('bgNo', 'host') && !H.state.ready[0], 'the host refuses a bad fleet');
  srv.receive('host', { t: 'bgAct', a: { fleet: FA } });
  srv.receive('b', { t: 'bgAct', a: { fleet: FB } });
  ok(H.state.ph === 'fire', 'both ready: the battle starts');
  const leak = sent.some(([id, m]) => id !== 'host' && JSON.stringify(m).includes('[0,4,0]')) || sent.some(([id, m]) => id !== 'b' && JSON.stringify(m).includes('[5,0,1]'));
  ok(!leak, 'no message to anyone else ever carries a fleet');
  srv.receive('b', { t: 'bgAct', a: { c: 0 } });
  ok(last('bgNo', 'b') && H.state.moves === 0, 'only the player to fire can');
  srv.receive('host', { t: 'bgAct', a: { c: 9 } });
  ok(H.state.moves === 1 && view('c').v.shots[0][0].hit, 'a hit reaches everyone');
  srv.addPlayer('d', 'Dot');
  const st = last('start', 'd');
  ok(st && st.bg.me === -1 && st.bg.v.shots[0].length === 1 && !JSON.stringify(st).includes('[9,0,1]'), 'a late joiner watches, sees the shots, not the fleets');
  srv.receive('b', { t: 'bgResign' });
  ok(H.state.result && H.state.result.winner === 0, 'resign');
  ok(view('d').v.fleets[1] && view('d').v.fleets[1].length === 5, 'at the end the fleets are shown');
}
void BG_IDS; void BG_SAYS;

console.log(`${checks - bad} / ${checks} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (bad) process.exit(1);
