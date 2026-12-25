// Checks Laser drones with no graphics, on the real code (dronemaps.js, dronephys.js, laserhost.js, server.js):
//   - the Laser Arena: every pad (arena and waiting room) clear with room to take off; the waiting room shut off from the
//     arena (glass, the barrier above the building) and lasers stop at the glass;
//   - the start bays: no pad sees another one, little of the arena sees a pad, and all four ways out of each bay are open;
//   - the rules with pretend pilots: the countdown, no lasers for the first LZ.safe s of every round (bots neither), 3 s between shots, a hit only when the target really was on the beam
//     and nothing solid was in between, someone blown up stays out, the last one flying wins the round, 2:30 = a draw,
//     the next round after the break with everyone back, 3 / 5 / 8 rounds then the results; late joiners wait for the
//     next round, someone leaving, online needs 2, the leader switching to normal FPV drones and back;
//   - Practice against bots: a whole match plays out, the bots shoot and hit, never fly into anything, stay in the arena.
// Usage: node check_laser.mjs
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { loadDroneMap, LASER_MAP, LZ_ARENA } = await import('./dronemaps.js');
const { rayDist, DRONE } = await import('./dronephys.js');
const { LZ } = await import('./laserhost.js');
const { LaserHost } = await import('./laserhost.js');
const { DroneHost } = await import('./dronehost.js');

let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };
const t0 = Date.now();

// ---------- the map ----------
const md = loadDroneMap(LASER_MAP);
ok(md.kind === 'laser' && md.spawns.length === 6 && md.room && md.room.length === 6, 'the Laser Arena has 6 arena pads and 6 waiting-room pads');
for (const s of [...md.spawns, ...md.room]) {
  ok(md.col.free(s.x, s.y, s.z, DRONE.r), `pad at ${s.x.toFixed(1)}, ${s.z.toFixed(1)} is blocked`);
  for (let y = s.y + 0.5; y < s.y + 3; y += 0.5) ok(md.col.free(s.x, y, s.z, 0.5), `no room to take off at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
}
for (const s of md.spawns) ok(s.x > LZ_ARENA.x0 && s.x < LZ_ARENA.x1 && s.z > LZ_ARENA.z0 && s.z < LZ_ARENA.z1, 'an arena pad is outside the arena');
// the wall between the arena and the waiting room: solid everywhere (glass at the window, the barrier above)
for (let y = 0.3; y < 25.8; y += 0.5) for (let z = 1; z < 99; z += 1.5) ok(!md.col.free(101, y, z, DRONE.r), `a drone gets through between the arena and the waiting room at y ${y}, z ${z}`);
ok(rayDist(md.col, [90, 5, 50], [1, 0, 0], 60) < 11.5, 'a laser goes through the waiting room\'s glass');
ok(rayDist(md.col, [30, 22, 50], [1, 0, 0], 15) >= 14.9, 'no clear shot high over the middle (the test spot)');

// the start bays (v16.2): nobody on a pad sees anybody on another one, whatever height they hover at
const sees = (a, b) => { const v = b.map((c, i) => c - a[i]), L = Math.hypot(...v); return rayDist(md.col, a, v.map(c => c / L), L) >= L - 0.6; };
const HOVER = [0.3, 1, 2, 3];
md.spawns.forEach((a, i) => md.spawns.forEach((b, j) => {
  if (i !== j) for (const h of HOVER) for (const g of HOVER) ok(!sees([a.x, h, a.z], [b.x, g, b.z]), `pad ${i + 1} (${h} m up) sees pad ${j + 1} (${g} m up)`);
}));
for (const y of [1.5, 4, 8, 14]) {
  let n = 0, seen = 0;
  for (let x = 3; x < 98; x += 4) for (let z = 3; z < 98; z += 4) {
    if (!md.col.free(x, y, z, 0.4)) continue;
    for (const s of md.spawns) { if (Math.hypot(x - s.x, z - s.z) < 9) continue; n++; if (sees([x, y, z], [s.x, 1.2, s.z])) seen++; }
  }
  ok(seen / n < 0.15, `a drone on its pad is seen from ${Math.round(100 * seen / n)} % of the arena ${y} m up`);
}
// every way out is open for a drone with room to spare, and ends outside the bay
md.spawns.forEach((s, i) => {
  ok(s.ways && s.ways.length === 4, `pad ${i + 1} has no ways out`);
  for (const w of s.ways || []) {
    let a = [s.x, 1, s.z];
    for (const b of w) {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.ceil(L / 0.25);
      let free = true;
      for (let k = 0; k <= n; k++) if (!md.col.free(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, a[2] + (b[2] - a[2]) * k / n, 1)) free = false;
      ok(free, `pad ${i + 1}: a way out is blocked near ${b.map(v => v.toFixed(1))}`);
      a = b;
    }
    ok(Math.hypot(a[0] - s.x, a[2] - s.z) > 3.9, `pad ${i + 1}: a way out stops inside the bay`);
  }
});

// ---------- the rules ----------
const sent = [];
const makeRoom = (practice) => { sent.length = 0; return new Server({ practice, send: (id, m) => sent.push([id, m]) }); };
const tick = (srv, secs) => { for (let k = 0; k < secs * 20; k++) { simNow += 50; srv.tick(); } };
const pos = (srv, id, p) => srv.receive(id, { t: 'ds', s: [p[0], p[1], p[2], 0, 0, 0, 1, 50, 2, simNow] });
const fx = (k) => sent.filter(([, m]) => m.t === 'fpvfx' && m.k === k).map(([, m]) => m);
const lastOver = () => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][1].t === 'over') return sent[i][1]; return null; };

// online: 3 pilots
let srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cid');
srv.receive('host', { t: 'settings', fpvOk: true, mode: 'lz' });
ok(srv.settings.mode === 'lz', 'the leader can pick Laser drones');
for (const r of [4, 9, 3]) srv.receive('host', { t: 'settings', lzRounds: r });
ok(srv.settings.lzRounds === 3, 'rounds: only 3, 5 or 8 are taken');
srv.receive('host', { t: 'settings', lzRounds: 8 }); ok(srv.settings.lzRounds === 8, 'rounds: 8 is taken');
srv.receive('host', { t: 'settings', lzRounds: 3 });
ok(srv.roomMax() === 6, 'the room takes 6 pilots');
srv.receive('host', { t: 'startMatch' });
const H = srv.droneHost;
ok(srv.fpv && srv.lz && H instanceof LaserHost && H.rounds === 3, 'Laser drones started with 3 rounds');
const st = sent.find(([, m]) => m.t === 'start');
ok(st && st[1].mode === 'fpv' && st[1].map === LASER_MAP && st[1].fpv && st[1].fpv.lz === 1, 'the start message is for the Laser Arena');
for (const id of ['host', 'b', 'c']) srv.receive(id, { t: 'fpvReady' });
tick(srv, 0.2);
ok(H.ph === 'count' && H.round === 1 && H.alive.size === 3, 'round 1 counts down with all three');
// shots during the countdown don't count
pos(srv, 'host', [30, 22, 50]); pos(srv, 'b', [40, 22, 50]); pos(srv, 'c', [20, 22, 80]);
srv.receive('host', { t: 'zap', o: [30, 22, 50], d: [1, 0, 0], hit: 'b' });
ok(H.alive.has('b'), 'a hit during the countdown counted');
tick(srv, LZ.count + 0.1);
ok(H.ph === 'fight', 'the round starts after the countdown');
// the first LZ.safe s of a round: nobody's laser works
const early = (S, h, why) => {
  // (asks every half second until just before the lasers come on; then the very same shot must work)
  sent.length = 0;
  let k = 0;
  while (h.safeLeft() > 0.4) { pos(S, 'host', [30, 22, 50]); pos(S, 'b', [40, 22, 50]); S.receive('host', { t: 'zap', o: [30, 22, 50], d: [1, 0, 0], hit: 'b' }); k++; tick(S, 0.5); }
  ok(k >= 8 && h.alive.has('b') && !fx('zap').length && !fx('boom').length, `${why}: a laser worked in the first ${LZ.safe} s (${k} tries)`);
};
ok(LZ.safe === 5 && H.state().safe === LZ.safe && H.safeLeft() > LZ.safe - 0.3, 'the round doesn\'t start with 5 s without lasers');
early(srv, H, 'round 1');
tick(srv, 0.5);
ok(H.safeLeft() === 0, 'the lasers never come on');
// a hit through the core tower is turned down
tick(srv, LZ.cool);
pos(srv, 'host', [50, 5, 38]); pos(srv, 'b', [50, 5, 62]);
srv.receive('host', { t: 'zap', o: [50, 5, 38], d: [0, 0, 1], hit: 'b' });
ok(H.alive.has('b'), 'a hit through the tower counted');
// too soon after the last shot
pos(srv, 'host', [30, 22, 50]); pos(srv, 'b', [40, 22, 50]);
srv.receive('host', { t: 'zap', o: [30, 22, 50], d: [1, 0, 0], hit: 'b' });
ok(H.alive.has('b'), 'a second shot within 3 s counted');
tick(srv, LZ.cool);
// a beam starting far from the shooter's drone
srv.receive('host', { t: 'zap', o: [38, 22, 50], d: [1, 0, 0], hit: 'b' });
ok(H.alive.has('b'), 'a shot from somewhere else counted');
tick(srv, LZ.cool);
// a beam nowhere near the target
srv.receive('host', { t: 'zap', o: [30, 22, 50], d: [0, 0, 1], hit: 'b' });
ok(H.alive.has('b'), 'a claimed hit far from the beam counted');
tick(srv, LZ.cool);
// a good hit: b is blown up
sent.length = 0;
for (let i = 0; i < 4; i++) { pos(srv, 'b', [40, 22, 50]); tick(srv, 0.05); }
srv.receive('host', { t: 'zap', o: [30, 22, 50], d: [1, 0.01, 0], hit: 'b' });
ok(!H.alive.has('b') && fx('boom').some(m => m.id === 'b' && m.by === 'host'), 'a good hit didn\'t blow the drone up');
ok(fx('zap').some(m => m.id === 'host') && !sent.some(([to, m]) => to === 'host' && m.t === 'fpvfx' && m.k === 'zap'), 'the beam is shown to the others (not sent back to the shooter)');
ok(H.score.get('host').kills === 1 && H.score.get('b').deaths === 1, 'the kill is counted');
// b is out: b's shots do nothing
tick(srv, LZ.cool);
pos(srv, 'b', [20, 22, 70]); pos(srv, 'c', [20, 22, 80]);
srv.receive('b', { t: 'zap', o: [20, 22, 70], d: [0, 0, 1], hit: 'c' });
ok(H.alive.has('c'), 'a blown-up pilot can still kill');
// c blown up by a: a is the last one flying and wins the round
pos(srv, 'host', [20, 22, 60]);
for (let i = 0; i < 4; i++) { pos(srv, 'c', [20, 22, 80]); tick(srv, 0.05); }
srv.receive('host', { t: 'zap', o: [20, 22, 60], d: [0, 0, 1], hit: 'c' });
ok(H.ph === 'end' && H.winner === 'host' && H.score.get('host').wins === 1, 'the last one flying doesn\'t win the round');
ok(fx('round').some(m => m.w === 'host' && m.why === 'last'), 'no round message for the winner');
// the break, then round 2 with everyone back
tick(srv, LZ.intermission + 0.1);
ok(H.ph === 'count' && H.round === 2 && H.alive.size === 3, 'round 2 doesn\'t start with everyone after the break');
// someone joining during a round waits for the next one
tick(srv, LZ.count + 0.1);
early(srv, H, 'round 2');
tick(srv, 0.5);
pos(srv, 'host', [30, 22, 50]);
srv.receive('host', { t: 'zap', o: [30, 22, 50], d: [0, 0, 1] });
ok(fx('zap').length > 0, 'a shot refused while the lasers were off still used up the 3 s');
srv.addPlayer('d', 'Dot');
ok(H.ph === 'fight' && !H.alive.has('d') && H.slots.d != null, 'someone joining mid-round is in it straight away');
// round 2 runs out of time: a draw
tick(srv, LZ.roundTime + 0.1);
ok(H.ph === 'end' && H.winner === null && H.why === 'time', '2:30 isn\'t a draw');
tick(srv, LZ.intermission + 0.1);
ok(H.round === 3 && H.alive.has('d') && H.alive.size === 4, 'the late joiner isn\'t in round 3');
// someone leaving: the others carry on; two leaving = the last one wins
tick(srv, LZ.count + 0.1);
srv.removePlayer('b'); srv.removePlayer('c');
ok(H.ph === 'fight' && H.alive.size === 2, 'leaving broke the round');
srv.removePlayer('d');
ok(H.ph === 'end' && H.winner === 'host', 'the last one left doesn\'t win the round');
tick(srv, LZ.intermission + 0.1);
const ov = lastOver();
ok(ov && ov.lz === 1 && ov.mode === 'fpv' && srv.phase === 'over' && ov.standings[0].id === 'host' && ov.standings[0].wins === 2, 'no results after the last round (a won 2)');
ok(ov && ov.standings.some(s => s.name === 'Bee' && s.left), 'the results forget those who left');

// online alone: refused
srv = makeRoom(false);
srv.addPlayer('host', 'Ace');
srv.receive('host', { t: 'settings', fpvOk: true, mode: 'lz' });
srv.receive('host', { t: 'startMatch' });
ok(!srv.fpv && sent.some(([, m]) => m.t === 'toast' && /at least 2/.test(m.text)), 'Laser drones started online with one pilot');
// not without the host game's say-so
srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
srv.receive('host', { t: 'settings', mode: 'lz' });
ok(srv.settings.mode !== 'lz', 'Laser drones picked without fpvOk');

// switching between Laser drones and the normal FPV drones from the pause menu (the leader only)
srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
srv.receive('host', { t: 'settings', fpvOk: true, mode: 'lz', lzRounds: 5 });
srv.receive('host', { t: 'startMatch' });
srv.receive('b', { t: 'fpvGame', game: 'fpv' });
ok(srv.lz && srv.droneHost instanceof LaserHost, 'someone else switched the game');
srv.receive('host', { t: 'fpvGame', game: 'fpv' });
ok(!srv.lz && srv.droneHost instanceof DroneHost && srv.fpvMap !== LASER_MAP && srv.settings.mode === 'fpv', 'the leader couldn\'t switch to normal FPV drones');
srv.receive('host', { t: 'fpvMap', map: LASER_MAP });
ok(srv.fpvMap !== LASER_MAP, 'the Laser Arena was picked for normal FPV drones');
srv.receive('host', { t: 'fpvGame', game: 'lz' });
ok(srv.lz && srv.droneHost instanceof LaserHost && srv.droneHost.rounds === 5, 'the leader couldn\'t switch back to Laser drones');

// ---------- Practice against bots: a whole match ----------
for (const level of ['easy', 'normal', 'hard']) {
  srv = makeRoom(true);
  srv.addPlayer('host', 'Me');
  srv.startBotGame({ kind: 'lz', bots: 3, rounds: 3, level });
  const L = srv.droneHost;
  ok(L instanceof LaserHost && L.bots.length === 3 && L.rounds === 3, `${level}: Practice didn't start with 3 bots`);
  srv.receive('host', { t: 'fpvReady' });
  let inside = 0, out = 0, steps = 0, longest = 0, end = null, soon = 0, first = 99, moved = 0;
  const myP = [10, 3, 50];
  for (let k = 0; k < 20 * 700 && srv.phase !== 'over'; k++) {
    const z0 = fx('zap').length;
    simNow += 50; srv.tick(); steps++;
    if (fx('zap').length > z0) { if (L.ph === 'fight' && L.phT < LZ.safe) soon++; first = Math.min(first, L.phT); }
    if (L.ph === 'fight' && L.phT > LZ.safe - 0.06 && L.phT < LZ.safe) for (const b of L.bots) { const s = md.spawns[L.slots[b.id]]; if (Math.hypot(b.p[0] - s.x, b.p[2] - s.z) > 6) moved++; }
    if (k % 2 === 0) pos(srv, 'host', myP);      // (me: hovering by the west wall, a target like any other)
    for (const b of L.bots) {
      if (L.ph !== 'fight' || !L.alive.has(b.id)) continue;
      if (!md.col.free(b.p[0], b.p[1], b.p[2], DRONE.r)) inside++;
      if (b.p[0] < LZ_ARENA.x0 || b.p[0] > LZ_ARENA.x1 || b.p[2] < LZ_ARENA.z0 || b.p[2] > LZ_ARENA.z1) out++;
    }
    if (L.ph === 'end' && end !== L.round) { end = L.round; longest = Math.max(longest, L.why === 'time' ? LZ.roundTime : 0); }
  }
  const ovp = lastOver();
  const kills = ovp ? ovp.standings.reduce((s, x) => s + x.kills, 0) : 0;
  ok(srv.phase === 'over' && ovp && ovp.lz, `${level}: the Practice match never ended`);
  ok(kills >= 3, `${level}: the bots hardly hit anything (${kills} kills in 3 rounds)`);
  ok(soon === 0, `${level}: a bot fired while the lasers were off (${soon} times)`);
  ok(moved >= 6, `${level}: the bots stay by their pads while the lasers are off (${moved} of 9 flew off)`);
  ok(inside === 0, `${level}: bots flew into something (${inside} times)`);
  ok(out === 0, `${level}: bots left the arena (${out} times)`);
  const zaps = fx('zap').length;
  console.log(`  ${level}: ${kills} kills, ${zaps} shots, ${(steps / 20 / 60).toFixed(1)} min for 3 rounds, standings: ${ovp ? ovp.standings.map(s => `${s.name} ${s.wins}/${s.kills}`).join(', ') : '-'}`);
  // "Play again" starts it again
  srv.receive('host', { t: 'restart' });
  ok(srv.lz && srv.droneHost instanceof LaserHost && srv.droneHost !== L && srv.droneHost.bots.length === 3, `${level}: Play again didn't start a new match`);
}
// a friend joining Practice with 5 bots takes a bot's place
srv = makeRoom(true);
srv.addPlayer('host', 'Me');
srv.startBotGame({ kind: 'lz', bots: 5, rounds: 5, level: 'normal' });
srv.addPlayer('f', 'Friend');
ok(srv.droneHost.bots.length === 4 && Object.keys(srv.droneHost.slots).length === 6, 'a friend joining a full Practice didn\'t take a bot\'s place');

console.log(`${checks - bad}/${checks} checks passed (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
