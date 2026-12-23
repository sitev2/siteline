// node check_ranked.mjs [-v] — Ranked 2v2 on the real server.js with pretend players: when a match may start, what every
// screen is told, leaving and coming back, how it ends. And the ranks themselves (ranked.js). The rating's own rules
// live in the database: check_sql.mjs.
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
globalThis.document = globalThis.document || { getElementById: () => null, createElement: () => ({}) };
globalThis.localStorage = globalThis.localStorage || { getItem: () => null, setItem() {}, removeItem() {} };
const { Server } = await import('./server.js');
const { rankOf, badge, RANKS } = await import('./ranked.js');
const V = process.argv.includes('-v');
let bad = 0, n = 0;
const ok = (c, t) => { n++; if (!c) { bad++; console.log('  FAIL', t); } else if (V) console.log('  ok', t); };

// a room on a game server (localId null) or hosted in somebody's browser
function room(names, opt = {}) {
  const log = [], S = new Server({ send: (id, m) => log.push([id, JSON.parse(JSON.stringify(m))]), practice: false, ownerId: 'a', localId: null, ...opt });
  const R = { S, log, say: (id, m) => S.receive(id, m), P: id => S.players.get(id), last: (id, t) => { for (let i = log.length - 1; i >= 0; i--) if (log[i][0] === id && log[i][1].t === t) return log[i][1]; return null; },
    tick: secs => { for (let t = 0; t < Math.round(secs * 20); t++) { simNow += 50; S.tick(); } },
    login: (...ids) => { for (const id of ids) S.receive(id, { t: 'sk', k: id.repeat(16) }); },
    toast: id => (R.last(id, 'toast') || {}).text || '' };
  names.forEach(([id, name]) => S.addPlayer(id, name));
  return R;
}
const FOUR = [['a', 'Ann'], ['b', 'Ben'], ['c', 'Cat'], ['d', 'Dan']];
// play rounds until it is over: `who` = the squad that wins each round
const play = (R, wins) => { for (const w of wins) { for (let i = 0; i < 80 && !['live', 'planted'].includes(R.S.phase); i++) R.tick(1); if (R.S.phase === 'over') return; R.S.endRound(R.S.sideOf(w), 'elim'); } for (let i = 0; i < 30 && R.S.phase !== 'over' && R.S.phase !== 'freeze'; i++) R.tick(1); };

{
  const R = room(FOUR); const { S, say } = R;
  ok(S.settings.ranked === false, 'a room on a game server offers ranked, switched off');
  say('b', { t: 'settings', ranked: true }); ok(S.settings.ranked === false, 'only the host can switch it on');
  say('a', { t: 'settings', ranked: true }); ok(R.last('c', 'roster').settings.ranked === true, 'and everyone sees it');
  S.startMatch(); ok(S.phase === 'lobby' && /logged in/.test(R.toast('a')) && /Ann, Ben, Cat, Dan are not/.test(R.toast('a')), `guests can't play it (${R.toast('a')})`);
  R.login('a', 'b', 'c'); S.startMatch(); ok(S.phase === 'lobby' && /Dan is not/.test(R.toast('a')), 'not even one of them');
  say('d', { t: 'sk', k: 'a'.repeat(16) }); S.startMatch(); ok(S.phase === 'lobby' && /different account/.test(R.toast('a')), 'one account twice is refused');
  R.login('d'); S.startMatch();
  const st = R.last('a', 'start');
  ok(S.phase !== 'lobby' && /^[a-z0-9]{24}$/.test(st.rk.id), 'four accounts, even teams: it starts, with a code');
  ok(['a', 'b', 'c', 'd'].every(id => R.last(id, 'start').rk.id === st.rk.id), 'the same code for everyone');
  ok(Object.values(st.rk.squads).sort().join('') === '0011' && ['a', 'b', 'c', 'd'].every(id => st.rk.squads[id] === (R.P(id).team === 'atk' ? 0 : 1)), 'and everyone\'s side of the score');
  // no admin help
  R.P('a').admin = true; say('a', { t: 'cheat', god: true }); ok(!R.P('a').god, 'no cheats in a ranked match');
  // strangers stay out, players may come back, also after the sides have swapped
  ok(/ranked match/.test(S.joinProblem('Eve')), 'a stranger can\'t walk in');
  play(R, [0, 0, 0, 0, 0, 1, 1, 1]); ok(S.swapped, 'the sides have swapped'); const sq = st.rk.squads.c;
  S.removePlayer('c'); ok(S.joinProblem('cat') === null && /ranked/.test(S.joinProblem('Eve')), 'someone who dropped out may come back');
  S.addPlayer('c2', 'Cat'); const again = R.last('c2', 'start');
  ok(again.rk.id === st.rk.id && again.rk.squads.c2 === sq && R.P('c2').team === S.sideOf(sq), 'into the same match, on the same side of the score');
  play(R, [0, 0, 0, 0]); const o = R.last('a', 'over');
  ok(S.phase === 'over' && o.rk.id === st.rk.id && o.rk.winner === 0 && o.rk.a === 9 && o.rk.b === 3 && o.rk.reason === 'score', `the end, by squad: ${JSON.stringify(o.rk)}`);
  ok(o.score[S.sideOf(0)] === 9, 'the screen\'s own score is by side');
  ok(S.joinProblem('Eve') === null && S.startMsg().rk === undefined, 'after the end the room is open again');
  say('c2', { t: 'sk', k: 'c'.repeat(16) }); say('a', { t: 'playAgain' }); ok(S.rk && S.rk.id !== st.rk.id && S.settings.ranked, 'Play again = a new ranked match with a new code');
  S.toLobby(); ok(S.rk === null, 'back in the lobby it is off');
  say('a', { t: 'settings', mode: 'dm' }); S.startMatch(); ok(S.phase === 'dm' && !S.rk && R.last('a', 'start').rk === undefined, 'deathmatch is never ranked'); S.destroy();
}
{
  const R = room(FOUR); R.login('a', 'b', 'c', 'd'); R.say('a', { t: 'settings', ranked: true }); R.S.startMatch();
  play(R, [0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
  const o = R.last('d', 'over'); ok(o && o.rk.winner === -1 && o.rk.a === 8 && o.rk.b === 8 && o.rk.reason === 'draw', `a draw: ${JSON.stringify(o && o.rk)}`); R.S.destroy();
}
{
  const R = room(FOUR.slice(0, 3)); R.login('a', 'b', 'c'); R.say('a', { t: 'settings', ranked: true }); R.S.startMatch();
  ok(R.S.phase === 'lobby' && /even teams/.test(R.toast('a')), 'two against one is refused'); R.S.removePlayer('c'); R.S.startMatch();
  ok(R.S.phase !== 'lobby' && R.S.rk, 'one against one is fine');
  play(R, [0, 0]); const two = R.P('a').squad === 1 ? 'a' : 'b', one = two === 'a' ? 'b' : 'a'; R.S.removePlayer(two); R.tick(65);
  const o = R.last(one, 'over'); ok(o && o.rk.winner === 0 && o.rk.reason === 'forfeit' && o.rk.a === 2, `the other side leaves for good: ${JSON.stringify(o && o.rk)}`); R.S.destroy();
}
{
  const R = room(FOUR.slice(0, 2)); R.login('a', 'b'); R.say('a', { t: 'settings', ranked: true }); R.S.startMatch();
  play(R, [0, 0, 0, 0, 0, 0, 0, 0]); for (let i = 0; i < 80 && R.S.phase !== 'live'; i++) R.tick(1); R.S.endRound(R.S.sideOf(0), 'elim');
  const win = R.P('a').squad === 0 ? 'a' : 'b', lose = win === 'a' ? 'b' : 'a'; R.S.removePlayer(win); R.tick(65);
  const o = R.last(lose, 'over'); ok(o && o.rk.winner === 0 && o.rk.a === 9 && o.rk.reason === 'score', 'whoever has nine rounds has won, even if they walk out before the results'); R.S.destroy();
}
{
  const R = room(FOUR.slice(0, 2), { localId: 'a' }); R.login('a', 'b'); R.say('a', { t: 'settings', ranked: true });
  ok(!('ranked' in R.S.settings), 'a room hosted in somebody\'s own browser has no ranked'); R.S.startMatch(); ok(R.S.phase !== 'lobby' && !R.S.rk, 'its matches are ordinary ones'); R.S.destroy();
  const Q = room(FOUR.slice(0, 2)); Q.S.startMatch(); ok(Q.S.phase !== 'lobby' && !Q.S.rk && Q.last('a', 'start').rk === undefined && Q.S.joinProblem('Eve') === null, 'nor has a normal match: guests play, friends walk in'); Q.S.destroy();
}
// ---- the ranks ----
ok(rankOf(1000, 0).name === 'Unranked' && rankOf(1000, 2).left === 1, 'no rank before the third match');
ok(rankOf(1000, 3).name === 'Silver 3' && rankOf(1050, 3).name === 'Gold 1' && rankOf(0, 3).name === 'Bronze 1' && rankOf(899, 9).name === 'Bronze 3' && rankOf(1500, 9).name === 'Master' && rankOf(3000, 9).name === 'Legend', 'the ranks by points');
let prev = null, steps = 0;
for (let r = 0; r <= 1800; r++) { const k = rankOf(r, 9); if (r < k.from || (k.to !== null && r >= k.to)) ok(false, `${r} is outside its own step ${k.from}–${k.to}`); if (prev && prev.name !== k.name) { steps++; if (prev.to !== r) ok(false, `${prev.name} says the next step is at ${prev.to}, it is at ${r}`); } prev = k; }
ok(steps === 16, `every step follows the one before (${steps + 1} of them)`);
ok(RANKS.every(t => !/undefined|NaN|VAR/.test(badge(rankOf(t.from, 9)))) && (badge(rankOf(1010, 9)).match(/<path/g) || []).length === 4, 'every badge draws, with a stripe a step');
console.log(bad ? `${bad} of ${n} ranked checks FAILED` : `ranked: all ${n} checks passed`);
process.exit(bad ? 1 : 0);
