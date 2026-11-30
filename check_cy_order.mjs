// Plays the Courtyard's order with no graphics, on the real host code, with pretend players (1, 2 and 4; every
// difficulty; both layouts):
//   the keys (2 per player, each in a different room, a few on every floor; taken only within reach; ONE at a time;
//   a carried key can't be taken by anyone else; back in its room when its carrier is caught or leaves) → the trapdoor
//   (a key only goes in from beside it; "keys in" counts up; it opens a moment after the last one, never before; its
//   square becomes a hole) → dropping through it is getting out (everyone out = the results); the start message plays
//   the lift's arrival for everyone, a late joiner's doesn't; lives (3; caught = back in the lift after 7 s).
//   node check_cy_order.mjs
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { keysFor, TRAP_DELAY, CY, floorY } = await import('./cymap.js');
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } };
const tick = (S, secs = 0.05) => { for (let t = 0; t < Math.round(secs * 20); t++) { simNow += 50; S.tick(); } };
const IDS = 'abcdef';

function game(level, names, style = 'photo') {
  const msgs = [];
  const S = new Server({ send: (id, m) => { if (m.t !== 'snap' && m.t !== 'ping') msgs.push({ ...m, to: id }); }, practice: names.length === 1, ownerId: 'a', localId: null });
  names.forEach((n, i) => S.addPlayer(IDS[i], n));
  S.startBotGame({ kind: 'br', stage: style === 'galleries' ? 4 : 3, l3: true, cyGal: true, level });
  // (the figure is kept still here: this checks the order; check_figure.mjs checks the figure)
  const fig = S.bots.get('monster');
  if (fig) fig.update = () => {};
  tick(S, 0.5);
  return { S, msgs, plan: S.world.def.cy, P: names.map((n, i) => S.players.get(IDS[i])) };
}
const atKey = (S, p, i) => { const k = S.cySt.keys[i]; p.x = k.x; p.z = k.z; p.y = floorY(S.world.def.cy.rooms[k.room].f); };
const atTrap = (S, p, dx = 1.2) => { const T = S.world.def.cy.trap; p.x = (T.x0 + T.x1) / 2 + dx; p.z = (T.z0 + T.z1) / 2; p.y = 0; };

for (const [style, level, names] of [['photo', 'easy', ['Ann']], ['photo', 'normal', ['Ann', 'Ben']], ['photo', 'hard', ['Ann', 'Ben', 'Cal', 'Dee']], ['galleries', 'normal', ['Ann', 'Ben']], ['galleries', 'hard', ['Ann']], ['photo', 'easy', ['Ann', 'Ben', 'Cal', 'Dee']]]) {
  const { S, msgs, plan, P } = game(level, names, style), st = S.cySt, a = P[0], b = P[1];
  const N = keysFor(names.length);
  ok(S.phase === 'br' && S.cy && S.world.def.cy.style === style, `${style}: the Courtyard did not start`);
  // ---- the start: everyone in the lift car, the arrival plays, the keys are out ----
  const start = msgs.find(m => m.t === 'start' && m.to === 'a');
  ok(start && start.arrive === 1 && start.cy && start.cy.keys.length === N && start.cy.total === N, 'the start message has no arrival / keys');
  for (const p of P) ok(p.alive && p.x > plan.lift.x0 && p.x < plan.lift.x1 && p.z > plan.lift.z0 && p.z < plan.lift.z1, `${p.name} does not start in the lift car`);
  ok(st.keys.length === N && new Set(st.keys.map(k => k.room)).size === N, `not ${N} keys in ${N} different rooms`);
  const floors = new Set(st.keys.map(k => plan.rooms[k.room].f));
  ok(floors.size === Math.min(N, CY.floors), `the keys are on ${floors.size} floors (want ${Math.min(N, CY.floors)})`);
  ok(st.keys.every(k => k.state === 0 && plan.rooms[k.room].spots.some(s => s.x === k.x && s.z === k.z)), 'a key is not on one of its room\'s spots');
  // ---- taking keys ----
  a.x = plan.start.x; a.z = plan.start.z; S.receive('a', { t: 'keyTake', i: 0 }); ok(st.keys[0].state === 0, 'a key was taken from across the map');
  atKey(S, a, 0); a.y += 3.2; S.receive('a', { t: 'keyTake', i: 0 }); ok(st.keys[0].state === 0, 'a key was taken from the floor above');
  atKey(S, a, 0); S.receive('a', { t: 'keyTake', i: 0 });
  ok(st.keys[0].state === 1 && st.keys[0].holder === 'a' && msgs.some(m => m.t === 'keyTake' && m.i === 0 && m.id === 'a'), 'could not take a key from its spot');
  atKey(S, a, 1); S.receive('a', { t: 'keyTake', i: 1 }); ok(st.keys[1].state === 0, 'took a second key while carrying one');
  if (b) { atKey(S, b, 0); S.receive('b', { t: 'keyTake', i: 0 }); ok(st.keys[0].holder === 'a', 'someone took a key out of another player\'s hand'); }
  // ---- the trapdoor: only from beside it ----
  a.x = plan.start.x; a.z = plan.start.z; a.y = 0; S.receive('a', { t: 'keyIn' }); ok(st.n === 0, 'a key went into the trapdoor from far away');
  atTrap(S, a); S.receive('a', { t: 'keyIn' });
  ok(st.n === 1 && st.keys[0].state === 2 && msgs.some(m => m.t === 'keyIn' && m.n === 1), 'the key did not go into the trapdoor');
  S.receive('a', { t: 'keyIn' }); ok(st.n === 1, 'an empty hand put a key in');
  // ---- caught while carrying: the key goes back, a life is lost, back in the lift after 7 s ----
  atKey(S, a, 1); S.receive('a', { t: 'keyTake', i: 1 }); ok(st.keys[1].holder === 'a', 'could not take the second key');
  S.kill(a, null, 'monster', false);
  ok(st.keys[1].state === 0 && st.keys[1].holder === null && msgs.some(m => m.t === 'keyBack' && m.i === 1), 'the key did not go back to its room when its carrier was caught');
  ok(a.lives === 2, `caught: lives ${a.lives} (want 2)`);
  tick(S, 7.5);
  ok(a.alive && a.x > plan.lift.x0 - 0.5 && a.x < plan.lift.x1 + 0.5 && a.z > plan.lift.z0 - 0.5 && a.z < plan.lift.z1 + 0.5, 'not back in the lift car 7 s after being caught');
  ok(!msgs.filter(m => m.t === 'start' && m.to === 'a').some(m => m.arrive && m !== start), 'a respawn played the arrival again');
  // ---- a late joiner: no arrival for them ----
  if (names.length < 4) {
    S.addPlayer('z', 'Zed');
    const late = msgs.filter(m => m.t === 'start' && m.to === 'z').pop();
    ok(late && !late.arrive && late.cy && late.cy.n === 1 && late.cy.keys.length === N, 'a late joiner played the arrival, or got no keys');
    ok(S.cySt.total === N, 'someone joining changed how many keys there are');
    S.removePlayer('z');
  }
  // ---- leaving while carrying: the key goes back ----
  if (b) { atKey(S, b, 1); S.receive('b', { t: 'keyTake', i: 1 }); ok(st.keys[1].holder === 'b', 'b could not take a key'); const bb = { ...b }; S.removePlayer('b'); ok(st.keys[1].state === 0, 'the key did not go back when its carrier left'); S.addPlayer('b', bb.name); tick(S, 1); }
  // ---- all the rest in, one at a time (taking turns) ----
  const live = () => [...S.players.values()].filter(p => !p.bot && p.alive);
  for (let i = 1; i < N; i++) {
    const p = live()[i % live().length];
    atKey(S, p, i); S.receive(p.id, { t: 'keyTake', i }); atTrap(S, p, -1.1); S.receive(p.id, { t: 'keyIn' });
    ok(st.n === i + 1, `key ${i} did not go in (n ${st.n})`);
    if (i < N - 1) ok(!st.open, `the trapdoor opened with ${st.n} of ${N} keys in`);
  }
  // it opens a moment after the last key, never before; nobody gets out over the shut trapdoor
  const T = plan.trap, onIt = (p) => { p.x = (T.x0 + T.x1) / 2; p.z = (T.z0 + T.z1) / 2; p.y = 0; };
  onIt(a); tick(S, TRAP_DELAY - 0.3);
  ok(!st.open && !a.escaped, 'the trapdoor opened at once (or someone got out over it shut)');
  tick(S, 0.6);
  ok(st.open && msgs.some(m => m.t === 'trap' && m.open) && S.world.isPit((T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2), 'the trapdoor did not open (or is not a hole)');
  ok(a.escaped && msgs.some(m => m.t === 'escaped' && m.id === 'a' && m.trap), 'standing on it as it opened, Ann did not drop through');
  ok(S.startMsg().cy.open === 1 && !S.startMsg().arrive, 'the start message does not say the trapdoor is open');
  // everyone else through it: the results
  for (const p of live()) { onIt(p); tick(S, 0.1); ok(p.escaped, `${p.name} could not drop through`); }
  tick(S, 8);
  const over = msgs.find(m => m.t === 'over');
  ok(over && over.winner === 'escaped' && over.reason === 'all' && over.map === 'courtyard', 'no "everyone escaped" results');
  ok(over && over.run && over.run.some(r => r.level === 3), 'the results have no Courtyard time');
  console.log(`${style} ${level}, ${names.length} player(s): ${N} keys on ${floors.size} floor(s), all in, trapdoor open, everyone out`);
}

// ---- everyone out of lives: the results, then the same level again 5 s later (with the arrival) ----
{
  const { S, msgs, P } = game('normal', ['Ann', 'Ben']);
  for (let k = 0; k < 3; k++) { for (const p of P) if (p.alive) S.kill(p, null, 'monster', false); if (k < 2) tick(S, 7.5); }
  tick(S, 0.5);
  ok(P.every(p => !p.alive && p.lives === 0), 'not everyone out of lives after three catches each');
  tick(S, 2.5);
  ok(msgs.some(m => m.t === 'over' && m.winner === 'lost'), 'no results when everyone ran out of lives');
  const before = msgs.filter(m => m.t === 'start').length;
  tick(S, 5.5);
  const again = msgs.filter(m => m.t === 'start');
  ok(again.length > before && again[again.length - 1].map === 'courtyard' && again[again.length - 1].arrive, 'the Courtyard did not start again 5 s after the results');
  ok(S.cy && P.every(p => p.alive && p.lives === 3), 'everyone was not back, with 3 lives, after the restart');
  console.log('everyone out of lives: results, then the Courtyard again (arrival included)');
}
console.log(bad ? `${bad} problem(s)` : "The Courtyard's order: all checks passed");
process.exit(bad ? 1 : 0);
