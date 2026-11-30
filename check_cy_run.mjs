// The Courtyard's place in the game (stage 4 of the owner's brief), on the real host code with pretend players:
//   the room's settings (only the host; cyOk = the Courtyard exists for this host, l3 = the host may start in it,
//   cyGal = its galleries version (the test account only); stage 3 only with l3, stage 4 also with cyGal; dropping l1
//   drops them); online it takes 2–6 players; the garage's lift carries the run
//   on into the Courtyard where it exists (everyone alive again with 3 lives, the clock keeps going, the arrival plays),
//   else into the Poolrooms as before; one whole run from Level 0 (Practice, alone): Level 0 → the garage → the
//   Courtyard → "Run complete" with each level's time; leaving and coming back costs one life (back in the lift, no
//   arrival, a carried key goes back); and whole games with the figure loose — 1, 2 and 4 players, every difficulty,
//   both layouts — players fetching keys, getting caught, coming back, until everyone is out or out of lives.
//   node check_cy_run.mjs
let simNow = 0;
let seed = 4242;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { keysFor, floorY } = await import('./cymap.js');
const { BR } = await import('./brmap.js');
const { FIG } = await import('./figure.js');
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } };
const tick = (S, secs, each) => { for (let t = 0; t < Math.round(secs * 20); t++) { simNow += 50; S.tick(); if (each && each() === false) return false; } return true; };
const now = () => simNow / 1000;
const IDS = 'abcdef', NAMES = ['Ann', 'Ben', 'Cal', 'Dee', 'Eve', 'Fay'];
function server(practice = false) {
  const msgs = [];
  const S = new Server({ send: (id, m) => { if (m.t !== 'snap' && m.t !== 'ping') msgs.push({ ...m, to: id, at: now() }); }, practice, ownerId: 'a', localId: null });
  return { S, msgs };
}
const inLift = (plan, q, pad = 0.3) => q.y < 1 && q.x > plan.lift.x0 - pad && q.x < plan.lift.x1 + pad && q.z > plan.lift.z0 - pad && q.z < plan.lift.z1 + pad;
const still = (S) => { const b = S.bots.get('monster'); if (b) b.update = () => {}; };

// ---- the room's settings ----
{
  const { S, msgs } = server();
  S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, l2: true, cyOk: false, l3: true });
  ok(!S.settings.l3, 'l3 without cyOk was taken');
  S.receive('a', { t: 'settings', stage: 3 }); ok(!S.settings.stage, 'the Courtyard was chosen without l3');
  S.receive('b', { t: 'settings', cyOk: true, l3: true, stage: 3 }); ok(!S.settings.cyOk && !S.settings.stage, 'someone who is not the host changed the Courtyard settings');
  S.receive('a', { t: 'settings', cyOk: true, l3: false, stage: 3 }); ok(S.settings.cyOk && !S.settings.stage, 'cyOk is not kept, or stage 3 taken without l3');
  S.receive('a', { t: 'settings', l3: true, stage: 4 }); ok(S.settings.l3 && S.settings.stage !== 4, 'the galleries Courtyard was chosen without cyGal (test account only)');
  S.receive('a', { t: 'settings', cyGal: true, stage: 4 }); ok(S.settings.stage === 4, 'the galleries Courtyard could not be chosen with cyGal');
  S.receive('a', { t: 'settings', cyGal: false }); ok(S.settings.stage === 3, 'dropping cyGal did not turn the galleries choice into the main Courtyard');
  S.receive('a', { t: 'settings', cyGal: true, stage: 4 });
  S.receive('a', { t: 'settings', l3: false }); ok(!S.settings.stage, 'dropping l3 did not drop the Courtyard choice');
  S.receive('a', { t: 'settings', l3: true, stage: 3 }); ok(S.settings.stage === 3, 'stage 3 could not be chosen');
  S.receive('a', { t: 'settings', l1: false }); ok(!S.settings.cyOk && !S.settings.l3 && !S.settings.stage, 'dropping l1 did not drop the Courtyard');
  S.receive('a', { t: 'settings', l1: true, cyOk: true, l3: true, stage: 3 });
  ok(S.roomMax() === 6, `the Backrooms room should take 6 (takes ${S.roomMax()})`);
  S.removePlayer('b');
  S.receive('a', { t: 'startMatch' });
  ok(S.phase === 'lobby' && msgs.some(m => m.t === 'toast' && /at least 2/.test(m.text)), 'the Courtyard started online with one player');
  S.addPlayer('b', 'Ben');
  S.receive('a', { t: 'startMatch' });
  const st = msgs.filter(m => m.t === 'start' && m.to === 'a').pop();
  ok(S.phase === 'br' && S.cy && S.world.def.cy.style === 'photo' && st && st.map === 'courtyard' && st.arrive === 1, 'the Courtyard did not start from the lobby');
  ok(st && st.cy && st.cy.total === keysFor(2), 'the lobby Courtyard has the wrong number of keys');
  const { S: S2 } = server();
  S2.addPlayer('a', 'Ann'); S2.addPlayer('b', 'Ben');
  S2.receive('a', { t: 'settings', mode: 'br', l1: true, l2: true, cyOk: true, l3: true, cyGal: true, stage: 4 });
  S2.receive('a', { t: 'startMatch' });
  ok(S2.cy && S2.world.def.cy.style === 'galleries', 'the galleries Courtyard did not start from the lobby');
  // Practice: the galleries version only with cyGal (the test account), otherwise the main Courtyard
  const { S: S3 } = server(true);
  S3.addPlayer('a', 'Ann'); S3.startBotGame({ kind: 'br', stage: 4, level: 'normal', l1: true, l2: true, cyOk: true, l3: true });
  ok(S3.cy && S3.world.def.cy.style === 'photo', 'Practice: the galleries version started without cyGal');
  console.log('settings: only the host; cyOk / l3 / cyGal / stage 3–4 tied together; galleries only with cyGal; 2–6 online; both layouts from the lobby');
}

// ---- the garage's lift: on into the Courtyard (where it exists), else into the Poolrooms as before ----
for (const cyOk of [true, false]) {
  const { S, msgs } = server();
  S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, l2: true, cyOk, l3: cyOk, stage: 1 });
  S.receive('a', { t: 'startMatch' });
  ok(S.gar, 'the garage did not start');
  still(S);
  tick(S, 20);
  const a = S.players.get('a'), b = S.players.get('b'), L = S.world.def.gar.lift;
  b.lives = 1; S.kill(b, null, 'monster', false);                       // (Ben is out of lives in the garage)
  S.garSt.power = true; S.garSt.crank = 1;
  const sh = S.world.doors.findIndex(d => d.lock === 'shutter'); S.world.setDoor(sh, true);
  a.x = (L.x0 + L.x1) / 2; a.z = (L.z0 + L.z1) / 2; a.y = L.y; tick(S, 0.5);
  ok(a.escaped, 'Ann could not take the garage lift');
  const t0 = S.timer;
  tick(S, 10.5);
  if (cyOk) {
    const st = msgs.filter(m => m.t === 'start' && m.to === 'a' && m.map === 'courtyard').pop();
    ok(S.cy && S.phase === 'br' && st && st.arrive === 1, 'the garage lift did not carry the run on into the Courtyard (with the arrival)');
    ok(a.alive && b.alive && !a.escaped && a.lives === 3 && b.lives === 3, 'not everyone is alive again with 3 lives in the Courtyard');
    ok(inLift(S.world.def.cy, a) && inLift(S.world.def.cy, b), 'not everyone starts in the Courtyard\'s lift car');
    ok(S.timer > t0 && !msgs.some(m => m.t === 'over'), 'the clock was reset, or the results were shown, between the garage and the Courtyard');
    ok(S.run && S.run.some(r => r.level === 1), 'the garage\'s time is not kept in the run');
    ok(st && st.cy && st.cy.total === keysFor(2), 'the Courtyard after the garage has the wrong number of keys');
  } else ok(S.pool && !S.cy, 'without the Courtyard the garage lift should carry on into the Poolrooms');
  console.log(cyOk ? 'the garage lift → the Courtyard: both alive again, 3 lives, the clock going on, the arrival' : 'no Courtyard for this host: the garage lift → the Poolrooms, as before');
}

// ---- one whole run, alone in Practice: Level 0 → the garage → the Courtyard → "Run complete" ----
{
  const { S, msgs } = server(true);
  S.addPlayer('a', 'Ann');
  S.startBotGame({ kind: 'br', stage: 0, level: 'normal', l1: true, l2: true, cyOk: true, l3: true });
  const a = S.players.get('a');
  still(S); tick(S, 25);
  const e = S.world.exit;
  a.x = e.x + e.nx * 0.3; a.z = e.z + e.nz * 0.3; a.y = 0; tick(S, 1);
  ok(a.escaped, 'could not get out of Level 0');
  tick(S, 7.5);
  ok(S.gar, 'Level 0 did not carry on into the garage');
  still(S); tick(S, 30);
  const L = S.world.def.gar.lift;
  S.garSt.power = true; S.garSt.crank = 1; S.world.setDoor(S.world.doors.findIndex(d => d.lock === 'shutter'), true);
  a.x = (L.x0 + L.x1) / 2; a.z = (L.z0 + L.z1) / 2; a.y = L.y; tick(S, 0.5);
  ok(a.escaped, 'could not take the garage lift');
  tick(S, 10);
  ok(S.cy, 'the garage did not carry on into the Courtyard');
  still(S); tick(S, 40);
  const st = S.cySt, plan = S.world.def.cy, T = plan.trap;
  for (let i = 0; i < st.keys.length; i++) {
    const k = st.keys[i];
    a.x = k.x; a.z = k.z; a.y = floorY(plan.rooms[k.room].f); S.receive('a', { t: 'keyTake', i });
    a.x = (T.x0 + T.x1) / 2 + 1.2; a.z = (T.z0 + T.z1) / 2; a.y = 0; S.receive('a', { t: 'keyIn' });
  }
  tick(S, 2);
  ok(st.open, 'the trapdoor did not open');
  a.x = (T.x0 + T.x1) / 2; a.z = (T.z0 + T.z1) / 2; tick(S, 0.5);
  ok(a.escaped, 'could not drop through the trapdoor');
  tick(S, 8);
  const over = msgs.find(m => m.t === 'over');
  const levels = over && over.run ? over.run.map(r => r.level) : [];
  ok(over && over.mode === 'br' && over.winner === 'escaped' && over.map === 'courtyard', 'no "escaped" results after the Courtyard');
  ok(levels.join() === '0,1,3' && over.run.every(r => r.time > 0), `the run's levels are [${levels}] (want 0,1,3, each with a time)`);
  ok(over && over.runTotal >= over.run.reduce((s, r) => s + r.time, 0), 'the whole run\'s time is shorter than its levels');
  console.log(`one run alone: Level 0 → garage → Courtyard → Run complete (${over && over.run.map(r => `${r.level}: ${r.time} s`).join(', ')}; whole run ${over && over.runTotal} s)`);
}

// ---- leaving and coming back costs one life (back in the lift car, no arrival); a carried key goes back ----
{
  const { S, msgs } = server();
  S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, l2: true, cyOk: true, l3: true, stage: 3 });
  S.receive('a', { t: 'startMatch' });
  still(S); tick(S, 2);
  const plan = S.world.def.cy, st = S.cySt;
  let b = S.players.get('b');
  const k = st.keys[0]; b.x = k.x; b.z = k.z; b.y = floorY(plan.rooms[k.room].f); S.receive('b', { t: 'keyTake', i: 0 });
  ok(st.keys[0].holder === 'b', 'Ben could not take a key');
  S.removePlayer('b'); tick(S, 1);
  ok(st.keys[0].state === 0 && st.keys[0].holder === null, 'the key did not go back to its room when Ben left');
  const before = msgs.length;
  S.addPlayer('b2', 'Ben'); tick(S, 1);
  b = S.players.get('b2');
  ok(b.alive && b.lives === 2 && inLift(plan, b), `Ben back: alive ${b.alive}, lives ${b.lives} (want 2), in the lift ${inLift(plan, b)}`);
  ok(!msgs.slice(before).some(m => m.t === 'start' && m.to === 'b2' && m.arrive), 'coming back played the arrival');
  const a = S.players.get('a');
  S.kill(a, S.players.get('monster'), 'figure', false);
  S.removePlayer('a'); tick(S, 0.5); S.addPlayer('a2', 'Ann'); tick(S, 1);
  const a2 = S.players.get('a2');
  ok(a2.alive && a2.lives === 2, `Ann (caught, then left) back with no extra life lost (alive ${a2.alive}, lives ${a2.lives})`);
  console.log('leaving and coming back: one life, back in the lift car, no arrival; the key went back');
}

// ---- whole games with the figure loose ----
// Pretend players: each goes for the nearest key nobody is after (walking, now and then running), takes it, takes it
// to the trapdoor, and so on; once it is open they drop through. Caught, they come back in the lift 7 s later and carry
// on. (Every door is left open: check_figure.mjs checks the doors.)
function play(style, level, n) {
  const { S, msgs } = server(n === 1);
  for (let i = 0; i < n; i++) S.addPlayer(IDS[i], NAMES[i]);
  if (n === 1) S.startBotGame({ kind: 'br', stage: style === 'galleries' ? 4 : 3, level, l1: true, l2: true, cyOk: true, l3: true, cyGal: true });
  else { S.receive('a', { t: 'settings', mode: 'br', level, l1: true, l2: true, cyOk: true, l3: true, cyGal: true, stage: style === 'galleries' ? 4 : 3 }); S.receive('a', { t: 'startMatch' }); }
  const plan = S.world.def.cy, T = plan.trap, nav = S.navGrid();
  S.world.doors.forEach((d, i) => { if (!d.lock) S.world.setDoor(i, true); });
  const W = new Map(), spawned = new Map(), seen = new Set();
  let caughtInCar = 0, caughtFresh = 0, onTrapFig = 0, worstGap = 0;
  const goTo = (p, x, y, z) => { const a = nav.nearest(p.x, p.y, p.z), b = nav.nearest(x, y, z); return a >= 0 && b >= 0 ? nav.path(a, b, 60000) : null; };
  const trapSpot = () => ({ x: (T.x0 + T.x1) / 2 + 1.3, y: 0, z: (T.z0 + T.z1) / 2 });
  tick(S, 60 * 20, () => {
    if (S.phase !== 'br') return false;
    const st = S.cySt;
    for (const p of [...S.players.values()].filter(q => !q.bot)) {
      if (!p.alive || p.escaped) { W.delete(p.id); continue; }
      let w = W.get(p.id);
      if (!w) { w = { path: null, i: 0, goal: null, run: false }; W.set(p.id, w); spawned.set(p.id, now()); }
      // what next
      const mine = st.keys.findIndex(k => k.holder === p.id);
      if (!w.goal) {
        if (st.open) w.goal = { kind: 'drop', x: (T.x0 + T.x1) / 2, y: 0, z: (T.z0 + T.z1) / 2 };
        else if (mine >= 0) w.goal = { kind: 'in', ...trapSpot() };
        else {
          const taken = new Set([...W.values()].map(o => o.goal && o.goal.key).filter(v => v != null));
          let best = -1, bd = Infinity;
          st.keys.forEach((k, i) => { if (k.state !== 0 || taken.has(i)) return; const d = Math.hypot(k.x - p.x, k.z - p.z) + Math.abs(k.y - p.y) * 3; if (d < bd) { bd = d; best = i; } });
          if (best < 0) { w.goal = { kind: 'wait', ...trapSpot() }; }
          else { const k = st.keys[best]; w.goal = { kind: 'key', key: best, x: k.x, y: floorY(plan.rooms[k.room].f), z: k.z }; }
        }
        w.path = goTo(p, w.goal.x, w.goal.y, w.goal.z); w.i = 0; w.run = Math.random() < 0.25;
        if (!w.path) { w.goal = null; continue; }
      }
      // walk along it
      let step = (w.run ? BR.sprint : BR.walk) * 0.05;
      while (step > 0 && w.i < w.path.length) {
        const j = w.path[w.i], dx = nav.x[j] - p.x, dz = nav.z[j] - p.z, d = Math.hypot(dx, dz);
        if (d <= step) { p.x = nav.x[j]; p.z = nav.z[j]; p.y = nav.y[j]; step -= d; w.i++; } else { p.x += dx / d * step; p.z += dz / d * step; p.y += (nav.y[j] - p.y) * Math.min(1, step / d); step = 0; }
      }
      if (w.i >= w.path.length) {
        const g = w.goal;
        if (g.kind === 'key') { const k = st.keys[g.key]; if (k.state === 0) { p.x = k.x; p.z = k.z; S.receive(p.id, { t: 'keyTake', i: g.key }); } }
        else if (g.kind === 'in') S.receive(p.id, { t: 'keyIn' });
        else if (g.kind === 'drop') { p.x = g.x; p.z = g.z; }
        w.goal = null;
      }
    }
    // the rules, all the time
    for (const m of msgs) {
      if (m.t !== 'kill' || m.to !== 'a' || seen.has(m)) continue;
      seen.add(m);
      const v = S.players.get(m.victim);
      if (v && inLift(plan, v, 0)) caughtInCar++;
      if (m.at - (spawned.get(m.victim) ?? -1e9) < FIG.safe) caughtFresh++;
    }
    const F = S.players.get('monster');
    if (F && st.open && F.y < 0.5 && F.x > T.x0 + 0.1 && F.x < T.x1 - 0.1 && F.z > T.z0 + 0.1 && F.z < T.z1 - 0.1) onTrapFig++;
    for (const k of st.keys) if (k.state === 1) { const h = S.players.get(k.holder); if (!h || !h.alive) worstGap++; }
  });
  const over = msgs.find(m => m.t === 'over');
  const catches = msgs.filter(m => m.t === 'kill' && m.to === 'a').length;
  ok(over, `${style} ${level}, ${n}: the game never ended (20 min)`);
  ok(over && over.mode === 'br' && over.map === 'courtyard', `${style} ${level}, ${n}: the results are not the Courtyard's`);
  if (over && over.winner === 'lost') ok(over.stats.every(s => !s.escaped), `${style} ${level}, ${n}: "lost" with someone out`);
  ok(!caughtInCar, `${style} ${level}, ${n}: someone was caught in the lift car`);
  ok(!caughtFresh, `${style} ${level}, ${n}: someone was caught just after coming back up`);
  ok(!onTrapFig, `${style} ${level}, ${n}: the figure stood on the open trapdoor`);
  ok(!worstGap, `${style} ${level}, ${n}: a key stayed in the hand of someone caught or gone`);
  const out = over ? over.stats.filter(s => s.escaped).length : 0;
  console.log(`${style} ${level}, ${n} player(s): ${over ? `${over.winner === 'escaped' ? `${out} of ${n} got out` : 'everyone out of lives'} in ${Math.round(over.time || 0)} s` : 'no end'}, caught ${catches} time(s)`);
  return over && over.winner === 'escaped';
}
let won = 0, games = 0;
for (const style of ['photo', 'galleries']) for (const level of ['easy', 'normal', 'hard']) for (const n of [1, 2, 4]) { games++; if (play(style, level, n)) won++; }
ok(won >= games / 3, `only ${won} of ${games} games were won: the figure may be too strong for players who simply fetch the keys`);
ok(won < games, 'every game was won: the figure may be no threat');
console.log(`${won} of ${games} games won by players who just fetch the keys`);
console.log(bad ? `${bad} problem(s)` : 'The Courtyard in the game: all checks passed');
process.exit(bad ? 1 : 0);
