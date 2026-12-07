// Deathrun checks, no graphics:  node check_deathrun.mjs
//  1. every course can be finished: the autopilot runs it with the real movement (drphys.js), nothing going off
//  2. every trap can be dodged: waiting at its safe spot while it goes off, then running on, is always safe
//     (and the jump / slide traps can also be beaten by jumping or sliding as they go off)
//  3. every trap really kills: fired at the right moment it gets a runner who runs straight into it
//  4. the rounds on the real host code (server.js + drhost.js) with pretend players: the Killer's turns go round
//     (everyone about as often, never twice in a row), points add up (3 / 2 / 1 for the finish, 1 a kill for the
//     Killer), the round rules (all dead, time, AFK Killer, the Killer leaving, every runner leaving), late joiners
//     watch, leaving and coming back keeps your points, Practice against the bot Killer plays to the end
let simNow = 0;
globalThis.performance = { now: () => simNow };
const { Collider, makeRunner, stepRunner, RUN, Pilot, free: isFree } = await import('./drphys.js');
const { loadCourse, DR_MAP_IDS, BTN_REACH } = await import('./drmaps.js');
const { TRAPS, WARN, COOLDOWN, trapSolids, trapZone, trapKill, trapArea, trapDur } = await import('./drtraps.js');
const { Server } = await import('./server.js');
const { DR } = await import('./drhost.js');

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('  FAIL', msg); } };
const say = (...a) => console.log(...a);
const DT = 1 / 120;

// run a course with the autopilot. fire(t, r, pilot, times) may set times[i] (trap clock = run clock).
// react(t, r, inp, times): a chance to change the input. Returns { done, t, death: { i, pit } | null, x }
function run(course, { fire, react, wait, limit = 150, seed = 1 } = {}) {
  const col = new Collider(course.boxes.filter(b => b.m & 1), course.ladders);
  const times = course.traps.map(() => null);
  const s = course.spawns[0];
  const r = makeRunner(s.x, s.y, s.z, s.yaw);
  const route = course.route.map(n => ({ ...n }));
  if (wait) for (const n of route) if (n.safe != null) { const i = n.safe; n.wait = (t) => times[i] != null && t - times[i] > -WARN - 0.2 && t - times[i] < trapDur(course.traps[i]) + 0.15; }
  const pilot = new Pilot(route, { seed });
  const dyn = [];
  let t = 0;
  for (let k = 0; k < limit / DT; k++) {
    trapSolids(course, times, t, false, dyn);
    const env = { col, dyn, mask: 1, P: RUN, zone: (q) => trapZone(course, times, t, q) };
    if (fire) fire(t, r, pilot, times);
    const inp = pilot.input(r, t, DT);
    if (react) react(t, r, inp, times);
    stepRunner(r, inp, DT, env);
    t += DT;
    const z = env.zone(r);
    if (z && z.tele) { r.p = [z.tele.x, z.tele.y, z.tele.z]; r.v = [0, 0, 0]; pilot.reset(1); }
    const d = trapKill(course, times, t, r);
    if (d) return { done: false, t, death: d, x: r.p[0], p: [...r.p] };
    if (r.p[0] > course.finish.x && Math.abs(r.p[1] - course.finish.y) < 3) return { done: true, t, death: null, x: r.p[0] };
  }
  return { done: false, t, death: null, x: r.p[0], p: [...r.p], stuck: true, node: pilot.i };
}
const safeNode = (course, i) => course.route.find(n => n.safe === i);

for (const id of DR_MAP_IDS) {
  const c = loadCourse(id);
  say(`\n== ${c.name} (${id}): ${c.traps.length} traps, ${Math.round(c.L)} m, ${c.boxes.length} boxes ==`);
  // every trap has a button on the walkway, a safe spot before it, and goes off for less than its cooldown
  c.traps.forEach((tr, i) => {
    ok(tr.btn && Math.abs(tr.btn.z - c.BTN_Z) < 0.01 && tr.btn.y > c.WY, `${id}: trap ${i} (${tr.type}) has its button on the walkway`);
    ok(!!safeNode(c, i), `${id}: trap ${i} (${tr.type}) has a safe spot before it`);
    ok(trapDur(tr) < COOLDOWN, `${id}: trap ${i} (${tr.type}) is over (${trapDur(tr).toFixed(1)} s) before its button works again`);
  });
  ok(c.traps.filter((tr, i) => c.traps.findIndex(q => q.type === tr.type) !== i).length === 0, `${id}: no trap twice`);
  ok(c.sections.some(s => s.trap < 0 && s.name !== 'the start' && s.name !== 'the finish'), `${id}: has rest spots`);
  // nobody gets out of the course or up on its walls: from anywhere along it, a runner jumping and climbing at the
  // side walls (and thrown by a launch pad) stays inside, below the walls' tops
  {
    const col = new Collider(c.boxes.filter(b => b.m & 1), c.ladders);
    let out = 0;
    for (const n of c.route) for (const side of [-1, 1]) {
      if (!isFree({ col, dyn: [], mask: 1 }, n.x, n.y + 0.01, n.z, RUN.H)) continue;      // (a node right against a wall)
      const r = makeRunner(n.x, n.y + 0.01, n.z, side > 0 ? Math.PI : 0);
      for (let k = 0; k < 240; k++) { stepRunner(r, { mx: 0, my: 1, yaw: side > 0 ? Math.PI : 0, jump: true, jumpPress: k % 40 === 0 }, DT, { col, dyn: [], mask: 1, P: RUN }); }
      if (Math.abs(r.p[2]) > 4.05) out++;
      const z = makeRunner(n.x, n.y + 0.01, n.z, 0); z.v = [4, 13, side * 9]; z.ground = false;
      for (let k = 0; k < 360; k++) stepRunner(z, { mx: 0, my: 0, yaw: 0 }, DT, { col, dyn: [], mask: 1, P: RUN });
      if (Math.abs(z.p[2]) > 4.05) out++;
    }
    ok(out === 0, `${id}: nobody can get up on the side walls or out of the course (${out} ways out)`);
  }

  // 1. the course can be finished (a perfect run: about a minute)
  const free = run(c);
  ok(free.done, `${id}: the autopilot finishes the course (got to x ${free.x.toFixed(1)}${free.stuck ? `, stuck at route node ${free.node}` : ''}${free.death ? `, died: ${JSON.stringify(free.death)}` : ''})`);
  if (free.done) { say(`  finished in ${free.t.toFixed(1)} s`); ok(free.t > 40 && free.t < 75, `${id}: a clean run takes about a minute (${free.t.toFixed(1)} s)`); }

  // 2. dodgeable: every trap goes off as you reach its safe spot; you wait it out, run on, and finish
  {
    const fired = new Set();
    const res = run(c, {
      wait: true,
      fire: (t, r, pilot, times) => {
        c.traps.forEach((tr, i) => { const n = safeNode(c, i); if (!fired.has(i) && n && Math.hypot(r.p[0] - n.x, r.p[2] - n.z) < 1.2) { fired.add(i); times[i] = t + WARN; } });
      },
      limit: 260,
    });
    ok(res.done && fired.size === c.traps.length, `${id}: waiting at each safe spot while its trap goes off is safe (finished: ${res.done}, ${fired.size}/${c.traps.length} fired${res.death ? `, died at trap ${res.death.i} (${c.traps[res.death.i] && c.traps[res.death.i].type})` : ''}${res.stuck ? ', stuck' : ''})`);
    if (res.done) say(`  with every trap going off on the way and waiting each one out: ${res.t.toFixed(1)} s`);
  }
  // the traps beaten by jumping or sliding at the right moment (fired as you come up to them)
  c.traps.forEach((tr, i) => {
    const how = TRAPS[tr.type].react;
    if (how !== 'jump' && how !== 'beam') return;
    let saved = false;
    for (const ahead of [0, 2, 4, 6]) {
      const a = trapArea(tr);
      let fired = false;
      const res = run(c, {
        fire: (t, r, p, times) => { if (!fired && r.p[0] > a.x0 - ahead - 9 && r.p[0] < a.x1) { fired = true; times[i] = t + WARN; } },
        react: (t, r, inp, times) => {
          if (times[i] == null || r.p[0] > a.x1 + 1) return;
          // jump over what is low as you reach it, slide under what is high
          if (tr.type === 'lasers') { const b = tr.beams.find(q => q.x > r.p[0] - 0.4); if (!b) return; const d = b.x - r.p[0]; if (b.h < 1 && d < 1.6 && d > 0.9 && r.ground) inp.jumpPress = true; if (b.h >= 1 && d < 3 && d > 1.2 && r.ground && r.slide <= 0) inp.slidePress = true; if (b.h >= 1 && d < 2.2 && r.slide <= 0 && r.ground) inp.my = 0; return; }
          if (tr.type === 'darts') { const tt = t - times[i]; const w = TRAPS.darts.waves.find(q => q[0] > tt - 0.05 && q[0] - tt < 0.2); if (w && r.ground) { if (w[1] < 1) inp.jumpPress = true; else inp.slidePress = true; } return; }
          if (tr.type === 'saws') { const s = tr.saws.find(q => q.x > r.p[0]); if (s && s.x - r.p[0] < 2.6 && r.ground) inp.jumpPress = true; return; }
          if (tr.type === 'spinbar') { if (r.ground && Math.hypot(r.p[0] - tr.cx, r.p[2] - tr.cz) < tr.len + 0.8) inp.jumpPress = true; return; }
          if (r.ground && r.p[0] > a.x0 - 3.4 && r.p[0] < a.x0 - 1.6) inp.jumpPress = true;
        },
      });
      if (res.done || (res.death && res.death.i !== i)) { saved = true; break; }
    }
    ok(saved, `${id}: trap ${i} (${tr.type}) can be beaten by ${tr.type === 'lasers' || tr.type === 'darts' ? 'jumping the low ones and sliding under the high ones' : 'jumping'} as it goes off`);
  });

  // 3. every trap that kills does kill: fired at some moment, it gets a runner who runs straight in
  c.traps.forEach((tr, i) => {
    if (TRAPS[tr.type].noKill) {
      // (the Return Gate: it sends you back to the start)
      let back = false;
      run(c, { fire: (t, r, p, times) => { if (times[i] == null && r.p[0] > tr.x - 6) times[i] = t + WARN; if (times[i] != null && r.p[0] < 10 && t - times[i] < 3) back = true; }, limit: 90 });
      ok(back, `${id}: the Return Gate sends you back to the start`);
      return;
    }
    let killed = false;
    const a = trapArea(tr);
    for (let ahead = -2; ahead <= 14 && !killed; ahead += 1) {
      let fired = false;
      // (a runner who just runs straight on through it, not steering against belts and fans)
      const res = run(c, { fire: (t, r, p, times) => { if (!fired && r.p[0] > a.x0 - ahead) { fired = true; times[i] = t + WARN; } }, react: (t, r, inp) => { if (r.p[0] > a.x0 - 1 && r.p[0] < a.x1 + 1) inp.yaw = -Math.PI / 2; }, limit: 90 });
      if (res.death && res.death.i === i) killed = true;
    }
    ok(killed, `${id}: trap ${i} (${tr.type}) kills a runner who runs into it at the wrong moment`);
  });
}

// ---------- 4. the rounds on the real host code ----------
say('\n== rounds, the Killer, points (server.js + drhost.js) ==');
const sent = [];
function room(n, practice = false) {
  sent.length = 0;
  const srv = new Server({ practice, send: (id, m) => sent.push([id, m]) });
  srv.destroy();
  for (let k = 0; k < n; k++) srv.addPlayer(`p${k}`, `Player${k}`);
  srv.ownerId = 'p0';
  return srv;
}
const tick = (srv, secs) => { for (let k = 0; k < Math.round(secs * 20); k++) { simNow += 50; srv.tick(); } };
const H = (srv) => srv.drHost;
const pos = (srv, id, x, y = 0, z = 0) => srv.receive(id, { t: 'dst', s: [x, y, z, 0, 0, 0, 0, 0, 1, Math.round(simNow)] });
// start an online game of n players
function online(n, rounds = 10) {
  const srv = room(n);
  srv.receive('p0', { t: 'settings', drOk: true, mode: 'dr', drRounds: rounds });
  srv.receive('p0', { t: 'startMatch' });
  for (let k = 0; k < n; k++) srv.receive(`p${k}`, { t: 'drReady' });
  tick(srv, 0.2);
  return srv;
}
{
  const srv = room(1);
  srv.receive('p0', { t: 'settings', drOk: true, mode: 'dr' });
  srv.receive('p0', { t: 'startMatch' });
  ok(srv.phase === 'lobby', 'one player alone online can\'t start (Practice is for that)');
  const s2 = room(2);
  s2.receive('p0', { t: 'settings', mode: 'dr' });
  ok(s2.settings.mode !== 'dr', 'Deathrun can\'t be picked without the host\'s game saying so (drOk)');
  s2.receive('p0', { t: 'settings', drOk: true, mode: 'dr' });
  ok(s2.settings.mode === 'dr' && s2.roomMax() === 7, 'with drOk it can, and the room takes 7');
  const s7 = room(7);
  s7.receive('p0', { t: 'settings', drOk: true, mode: 'dr' });
  s7.receive('p0', { t: 'startMatch' });
  ok(s7.phase === 'dr', '7 players can start (6 runners + the Killer)');
  const s8 = room(8);
  s8.receive('p0', { t: 'settings', drOk: true, mode: 'dr' });
  s8.receive('p0', { t: 'startMatch' });
  ok(s8.phase === 'lobby', '8 players can\'t start');
}
// the Killer's turns: 5 players, 20 rounds: everyone 4 times, never twice in a row
{
  const srv = online(5, 20);
  const seq = [];
  for (let r = 0; r < 20 && srv.phase === 'dr'; r++) {
    const h = H(srv);
    ok(h.ph === 'count', `round ${r + 1} starts with the countdown`);
    seq.push(h.killer);
    tick(srv, DR.count + 0.1);
    // every runner falls into a pit: the Killer wins the round
    for (const id of [...h.alive]) srv.receive(id, { t: 'drDie', i: -1, pit: 1, v: [0, 0, 0] });
    ok(h.ph === 'end' && h.win === 'killer', `round ${r + 1}: all runners dead → the Killer wins it`);
    tick(srv, DR.end + 0.1);
  }
  const counts = {};
  for (const k of seq) counts[k] = (counts[k] || 0) + 1;
  ok(seq.length === 20 && Object.keys(counts).length === 5 && Object.values(counts).every(n => n === 4), `the Killer's turns go round evenly (${JSON.stringify(counts)})`);
  ok(seq.every((k, i) => i === 0 || k !== seq[i - 1]), 'nobody is the Killer twice in a row');
  ok(srv.phase === 'over' && sent.some(([, m]) => m.t === 'over' && m.mode === 'dr' && m.rounds === 20), 'after the last round: the results');
}
// points: finishing 1st / 2nd / 3rd and the Killer's kills
{
  const srv = online(5, 4);
  const h = H(srv), k = h.killer, runners = [...h.alive];
  tick(srv, DR.count + 0.2);
  // the Killer fires the first trap from its button; a runner falls into its pit
  const tr = h.course.traps[0];
  pos(srv, k, tr.btn.x, h.course.WY, tr.btn.z - 0.8);
  srv.receive(k, { t: 'drFire', i: 0 });
  ok(h.times[0] != null, 'the Killer can fire a trap from its button');
  srv.receive(k, { t: 'drFire', i: 1 });
  ok(h.times[1] == null, '…but not one whose button is far away');
  tick(srv, 0.5);
  srv.receive(k, { t: 'drFire', i: 0 });
  ok(h.press[0] < h.clock - 0.4, 'a button can\'t be pressed again while it recharges');
  srv.receive(runners[0], { t: 'drDie', i: 0, pit: 1, v: [0, -5, 0] });
  // three finish, in order
  const f = h.course.finish;
  for (const id of runners.slice(1)) { pos(srv, id, f.x + 1, f.y, 0); srv.receive(id, { t: 'drFin' }); tick(srv, 0.3); }
  const sc = Object.fromEntries([...h.st.entries()].map(([id, s]) => [id, s]));
  ok(sc[k].kills === 1 && sc[k].pts === 1, `the Killer gets 1 point for the kill (${sc[k].pts})`);
  ok(sc[runners[1]].pts === 3 && sc[runners[2]].pts === 2 && sc[runners[3]].pts === 1, `1st 3, 2nd 2, 3rd 1 (${[1, 2, 3].map(j => sc[runners[j]].pts)})`);
  ok(sc[runners[0]].pts === 0, 'the runner who died gets nothing');
  ok(h.ph === 'end' && h.win === 'runners', 'the runners win the round (someone finished)');
  // a finish from far away is not believed
  tick(srv, DR.end + DR.count + 0.3);
  const r2 = [...H(srv).alive][0];
  pos(srv, r2, 20, 0, 0);
  srv.receive(r2, { t: 'drFin' });
  ok(!H(srv).done.has(r2), 'a finish claimed far from the line doesn\'t count');
  // a trap death the host didn't see go off doesn't count
  srv.receive(r2, { t: 'drDie', i: 3, v: [0, 0, 0] });
  ok(H(srv).alive.has(r2), 'a trap that didn\'t go off can\'t kill');
  const total = [...H(srv).st.values()].reduce((a, s) => a + s.pts, 0);
  ok(total === 7, `the points add up (${total} = 3 + 2 + 1 + 1 kill)`);
}
// the round clock, the AFK Killer, the Killer leaving, every runner leaving
{
  const srv = online(3, 10);
  tick(srv, DR.count + 0.1);
  const h = H(srv);
  // the Killer moves a little now and then: the round runs to the end of its time
  for (let s = 0; s < DR.roundTime; s += 10) { pos(srv, h.killer, -2 + (s % 20), h.course.WY, -7); tick(srv, 10); }
  tick(srv, 0.3);
  ok(h.ph === 'end' && h.win === 'killer' && h.why === 'time', `time up with nobody through: the Killer wins (${h.win}, ${h.why})`);
  tick(srv, DR.end + DR.count + 0.2);
  tick(srv, DR.afk + 0.5);
  ok(H(srv).ph === 'end' && H(srv).win === 'runners' && H(srv).why === 'afk', `a Killer who doesn't move for ${DR.afk} s gives the round to the runners (${H(srv).why})`);
  tick(srv, DR.end + DR.count + 0.2);
  const k = H(srv).killer;
  srv.removePlayer(k);
  ok(H(srv).ph === 'end' && H(srv).win === 'runners' && H(srv).why === 'left', 'the Killer leaving gives the round to the runners');
  // back again: the same points
  const before = 0;
  srv.addPlayer('back', k === 'p0' ? 'Player0' : k === 'p1' ? 'Player1' : 'Player2');
  ok(H(srv).role.get('back') === 'w', 'someone joining mid-round watches until the next round');
  void before;
}
{
  const srv = online(3, 10);
  const h = H(srv);
  h.st.get(h.killer).pts = 5;
  const name = srv.players.get(h.killer).name;
  tick(srv, DR.count + 0.1);
  const runners = [...h.alive];
  for (const id of runners) srv.removePlayer(id);
  ok(h.ph === 'over' || (h.ph === 'end' && h.win === 'killer'), 'every runner leaving: the Killer gets the round (or, alone, the match ends)');
  const srv2 = online(4, 10);
  const h2 = H(srv2);
  const victim = [...h2.alive][0], vname = srv2.players.get(victim).name;
  h2.st.get(victim).pts = 6;
  srv2.removePlayer(victim);
  srv2.addPlayer('again', vname);
  ok(h2.st.get('again') && h2.st.get('again').pts === 6, 'leaving and coming back keeps your points');
  tick(srv2, DR.count + 0.1);
  for (const id of [...h2.alive]) srv2.receive(id, { t: 'drDie', i: -1, pit: 1, v: [0, 0, 0] });
  tick(srv2, DR.end + 0.2);
  ok(h2.role.get('again') !== 'w', '…and they play from the next round');
  void name;
}
// Practice: the bot Killer and bot runners play a whole match
{
  const srv = room(1, true);
  srv.addPlayer('host', 'Me');
  srv.players.delete('p0');
  srv.startBotGame({ kind: 'dr', level: 'normal', bots: 3, rounds: 4 });
  srv.receive('host', { t: 'drReady' });
  tick(srv, 0.1);
  const h = H(srv);
  ok(h.killer && srv.players.get(h.killer) && srv.players.get(h.killer).bot, 'Practice alone: the bot Killer');
  let kills = 0, fins = 0, fires = 0;
  let seen = 0;
  for (let s = 0; s < 4 * (DR.roundTime + DR.count + DR.end + 2) && srv.phase === 'dr'; s += 0.05) {
    // (I just stand in the start room: the bots race and the round runs out)
    simNow += 50; srv.tick();
    for (; seen < sent.length; seen++) { const m = sent[seen][1]; if (sent[seen][0] !== 'host') continue; if (m.t === 'drKill') kills++; if (m.t === 'drFin') fins++; if (m.t === 'drTrap') fires++; }
  }
  ok(srv.phase === 'over', 'Practice plays all its rounds to the results');
  ok(fires > 4 && kills > 0, `the bot Killer fires traps and gets runners (${fires} traps, ${kills} kills)`);
  say(`  Practice, 4 rounds on normal: the bot Killer fired ${fires} traps, ${kills} runners caught, ${fins} finishes`);
  const learn = room(1, true);
  learn.addPlayer('host', 'Me'); learn.players.delete('p0');
  learn.startBotGame({ kind: 'dr', learn: true, map: DR_MAP_IDS[0] });
  ok(H(learn).ph === 'learn' && !H(learn).killer && [...learn.players.values()].every(p => !p.bot), 'Learn the course: no Killer, no bots');
}

say(`\n${checks - fails} of ${checks} checks passed${fails ? `, ${fails} FAILED` : ''}`);
process.exit(fails ? 1 : 0);
