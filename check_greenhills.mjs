// Green Hills (the Backrooms level after the Poolrooms; built in stages) — checks with no graphics:
//   the layout: the same every game, in every engine's maths; fewer houses on harder levels; the start on the road at
//   the west edge, on the ground;
//   reachability on the real collision (a 1 m walking grid over the whole land, fences in the way): from the start,
//   the door on the farthest hilltop, every house's front door, the water tower's hill;
//   every house, walked on the real movement code (World.move, stairs and all): in through the front door, the hall,
//   both rooms downstairs, up the stairs, the landing, both bedrooms, and into BOTH closets (one player fits); shut
//   doors keep you out of the house and out of a closet;
//   the way out: shut it blocks; open, walking through it from the front gets you out (not from behind, not with it
//   shut, not round its side); it shuts behind you;
//   the room's settings (only the host; ghOk = Green Hills exists for this host — the test account, for now; l5 = the
//   host may start in it; dropping l1 drops them), online 2–6 players, Practice alone; the run's time ("Run complete");
//   closets (stage 2): E at a free closet hides you in it (in reach, on its floor), one player a closet, nobody walks
//   or opens their way in, you stay inside whatever your game says, no flashlight in there, out again in front of it;
//   leaving, dying or going back to the start frees the closet; a late joiner is told who is where;
//   locks (stage 2): a shut front door can be locked from inside only; locked, nobody outside can open or unlock it;
//   from inside it unlocks (and opening it from inside unlocks it); hiding in its closets counts as inside; a locked
//   house nobody is in unlocks itself after 3 s;
//   day and night (stage 3): the clock on every difficulty (a day of 5 / 4 / 3 min with the 20 s warning at its end, the
//   sun dropping, a 20 s night, them vanishing, then the sun back), ~50 of them dropping out of the sky and landing on
//   the ground, anyone outside caught fast (standing or running), anyone in a house but not in a closet caught (an
//   unlocked front door opened at once, a locked one holding them 3 s), anyone in a closet safe all night (and walked
//   past), one life a night (caught: back where they fell in the morning, again the next night), everyone caught the
//   same night = the level lost and started again, a friend joining at night comes in at morning by a teammate, and
//   how many nights the trip along the road takes (3 on Normal);
//   the run (stage 4): out of the Poolrooms through the hatch, Green Hills follows 7 s later as one run (the clock going on,
//   everyone in again, noon on the first day) — only where the host's game says Green Hills exists (ghOk); without it the
//   run ends in the Poolrooms as before; out through the door, "Run complete" with the Poolrooms and Green Hills; online
//   with two players too. Seeded random numbers: a run can be repeated.
//   node check_greenhills.mjs            (add `map` to print a picture of the land: map.png-like ASCII, 20 m a letter)
let simNow = 0;
let seed = 2024;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { greenHillsMap, GH, HOUSE, ghHouses, hx, hz, GH_LEVELS, baseAt } = await import('./ghmap.js');
const { World, STEP, PLAYER_RADIUS: R, PLAYER_HEIGHT } = await import('./world.js');
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');
const { GH_DAY, GH_CLOCK, GH_MON, HOUSE_NAV } = await import('./ghhost.js');
let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };
const T0 = Date.now();

// ---------- the layout ----------
const counts = {};
let t = Date.now();
const def = greenHillsMap('normal');
const buildMs = Date.now() - t;
for (const lv of ['easy', 'normal', 'hard']) counts[lv] = greenHillsMap(lv).gh.houses.length;
console.log(`houses: easy ${counts.easy}, normal ${counts.normal}, hard ${counts.hard} (first build ${buildMs} ms)`);
ok(counts.easy > counts.normal && counts.normal > counts.hard && counts.hard >= 20, 'house counts should fall with difficulty (and Hard still have 20+)');
const P = def.gh;
// the same every game: a fingerprint of the heights, the houses, the door
const print = (p) => { let h = 0; for (let i = 0; i < p.H.length; i += 53) h = (h * 31 + Math.round(p.H[i] * 1e4)) | 0; return [h, p.houses.map(o => `${o.ox},${o.oz},${o.b}`).join(';'), p.door.X, p.door.Z, p.door.y].join('|'); };
ok(print(P) === print(greenHillsMap('normal').gh), 'the layout is not the same twice');
let lowest = Infinity, highest = -Infinity;
for (const v of P.H) { lowest = Math.min(lowest, v); highest = Math.max(highest, v); }
ok(lowest > 0.5, 'the ground dips to (or under) 0, where the old flat floor is');
// the door: on the highest ground for 60 m round, far in the east, facing west
{
  const D = P.door;
  let higher = 0;
  for (let z = D.z - 60; z <= D.z + 60; z += 4) for (let x = D.x - 60; x <= D.x + 60; x += 4) if (P.heightAt(x, z) > D.y + 0.3) higher++;
  ok(!higher, 'the door is not on the hilltop');
  ok(D.x > GH.W * 0.9 && D.nx === -1, 'the door should be in the far east, facing west');
  ok(P.spawns.every(s => s.x < 80), 'the start should be at the west edge');
  ok(P.spawns.every(s => P.roadNear(s.x, s.z).d < 2), 'the start should be on the road');
  ok(D.y >= highest - 0.01, `the door's hill should be the highest (${D.y} vs ${highest.toFixed(1)})`);
}

// ---------- reachability on the real collision: a 1 m grid over the whole land ----------
const world = new World(def);
world.doors.forEach((d, i) => world.setDoor(i, d.open));      // (as the host does: every door starts shut)
{
  t = Date.now();
  const nx = GH.W + 1, nz = GH.D + 1, free = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz);
  // a spot is free if a player standing on the ground there touches nothing (fast: most of the land is empty)
  const chunkHas = (x, z) => { for (const [ox, oz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { const ix = Math.floor((x + ox) / 0.5), iz = Math.floor((z + oz) / 0.5); if (world.cellSpans(ix, iz).length) return true; } return false; };
  const freeAt = (x, z) => {
    if (x < R || z < R || x > GH.W - R || z > GH.D - R) return false;
    if (!chunkHas(x, z)) return true;
    const g = world.groundAt(x, z, R, P.heightAt(x, z) + 0.05);
    return !world.blocked(x, z, R, g);
  };
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) free[iz * nx + ix] = freeAt(ix, iz) ? 1 : 0;
  const s0 = P.spawns[0], start = Math.round(s0.z) * nx + Math.round(s0.x);
  ok(free[start], 'the start spot is blocked');
  const q = new Int32Array(nx * nz);
  let qh = 0, qt = 0;
  q[qt++] = start; seen[start] = 1;
  while (qh < qt) {
    const i = q[qh++], ix = i % nx, iz = (i - ix) / nx;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const jx = ix + dx, jz = iz + dz;
      if (jx < 0 || jz < 0 || jx >= nx || jz >= nz) continue;
      const j = jz * nx + jx;
      if (seen[j] || !free[j]) continue;
      // (the middle of the step must be clear too: a fence between two spots)
      if (!freeAt(ix + dx / 2, iz + dz / 2)) continue;
      if (dx && dz && (!free[iz * nx + jx] || !free[jz * nx + ix])) continue;
      seen[j] = 1; q[qt++] = j;
    }
  }
  const reach = (x, z, r = 1.5) => { for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) { const ix = Math.round(x + dx), iz = Math.round(z + dz); if (ix >= 0 && iz >= 0 && ix < nx && iz < nz && seen[iz * nx + ix]) return true; } return false; };
  let total = 0; for (let i = 0; i < free.length; i++) total += free[i];
  console.log(`walking grid: ${qt} of ${total} free spots reached from the start (${Date.now() - t} ms)`);
  ok(qt > total * 0.97, `most of the land should be reachable (${(qt / total * 100).toFixed(1)} %)`);
  const D = P.door;
  ok(reach(D.x - 2.5, D.z), 'the door on the farthest hill cannot be reached from the start');
  let missing = 0;
  for (const h of P.houses) if (!reach(hx(h, 5, -1.6), hz(h, 5, -1.6))) { missing++; console.log(`    house ${h.id}: its front door can't be reached`); }
  ok(!missing, `${missing} houses' front doors can't be reached`);
  ok(reach(P.tower.x - 6, P.tower.z - 6, 3), "the water tower's hill can't be reached");
  if (process.argv.includes('map')) {
    const rows = [];
    for (let z = 0; z < GH.D; z += 20) {
      let line = '';
      for (let x = 0; x < GH.W; x += 20) {
        const hs = P.houses.find(h => x + 10 > h.x0 && x + 10 < h.x1 + 10 && z + 10 > h.z0 && z + 10 < h.z1 + 10);
        line += Math.hypot(x - D.x, z - D.z) < 14 ? 'D' : hs ? 'H' : Math.hypot(x - P.tower.x, z - P.tower.z) < 14 ? 'T' : P.roadNear(x + 10, z + 10).d < 8 ? '#' : ' .:-=+*%@'[Math.min(8, Math.floor(P.heightAt(x + 10, z + 10) / 9))];
      }
      rows.push(line);
    }
    console.log(rows.join('\n'));
  }
}

// ---------- every house, walked with the real movement code ----------
// a walker that heads for each point in turn at walking pace (World.move: steps, stairs, walls, doors)
function walk(w, p, pts, maxSecs = 25) {
  const v = { x: 0, y: 0, z: 0 };
  let onGround = true;
  for (const pt of pts) {
    let tt = 0;
    for (;;) {
      const dx = pt[0] - p.x, dz = pt[1] - p.z, d = Math.hypot(dx, dz);
      if (d < 0.18) break;
      if ((tt += 1 / 60) > maxSecs) return { ok: false, at: pt, p: { ...p } };
      const sp = Math.min(2.7, d * 6);
      v.x = dx / d * sp; v.z = dz / d * sp;
      onGround = w.move(p, v, 1 / 60, R, onGround, PLAYER_HEIGHT);
    }
  }
  return { ok: true, p: { ...p } };
}
{
  t = Date.now();
  const F = GH.storey;
  let fails = 0;
  for (const h of P.houses) {
    const L = (u, w) => [hx(h, u, w), hz(h, u, w)];
    const di = world.doors.findIndex(d => d.role === 'front' && d.house === h.id);
    const cl = [0, 1].map(fl => world.doors.findIndex(d => d.role === 'closet' && d.house === h.id && d.floor === fl));
    const outside = () => ({ x: hx(h, 5, -1.6), y: h.b - GH.plinth, z: hz(h, 5, -1.6) });
    // shut: you can't get in
    let p = outside();
    let r = walk(world, p, [L(5, 1.5)], 4);
    ok(!r.ok && p.y < h.b - 0.1, `house ${h.id}: got in with the front door shut`);
    world.setDoor(di, true);
    // in, round the ground floor (the kitchen, the living room behind the stairs), the closet downstairs
    p = outside();
    const steps = [
      ['the hall', [L(5, 0.75), L(5.75, 1.3), L(5.75, 3)]],
      ['the kitchen', [L(5.75, 2.5), L(8.2, 2.5), L(8.2, 6.5), L(8.2, 2.5), L(5.75, 2.5)]],
      ['the living room', [L(5.75, 5.6), L(4.2, 5.8), L(4.2, 6), L(1.8, 6), L(1.8, 1.5), L(1.8, 6), L(4.2, 6), L(5.75, 5.6)]],
    ];
    for (const [what, pts] of steps) { r = walk(world, p, pts); if (!r.ok) { fails++; ok(false, `house ${h.id}: can't walk to ${what} (stuck near ${r.p.x.toFixed(1)}, ${r.p.z.toFixed(1)})`); } }
    ok(Math.abs(p.y - h.b) < 0.05, `house ${h.id}: not on the ground floor (${p.y.toFixed(2)} vs ${h.b})`);
    // the closet downstairs: shut, you stay out; open, you fit inside
    r = walk(world, { ...p }, [L(6, 5.5), L(6, 7)], 3);
    ok(!r.ok, `house ${h.id}: walked into the closet downstairs with its door shut`);
    world.setDoor(cl[0], true);
    r = walk(world, p, [L(6, 5.5), L(6, 7)]);
    ok(r.ok && !world.blocked(p.x, p.z, R, p.y), `house ${h.id}: can't get into the closet downstairs`);
    r = walk(world, p, [L(6, 5.5), L(5.6, 4)]);
    // up the stairs (from the front of the hall), the landing, both bedrooms, the closet upstairs
    r = walk(world, p, [L(5, 0.9), L(4.25, 1.3), L(4.25, 4.2), L(4.25, 5.1), L(4.6, 5.6)]);
    ok(r.ok && Math.abs(p.y - (h.b + F)) < 0.05, `house ${h.id}: can't climb the stairs (y ${p.y.toFixed(2)}, should be ${h.b + F})`);
    const up = [
      ['the left bedroom', [L(3.9, 6), L(1.8, 6), L(1.8, 1.5), L(1.8, 6), L(3.9, 6), L(4.6, 5.6)]],
      ['the walkway', [L(6, 5.6), L(6, 1.5)]],
      ['the right bedroom', [L(6, 1.5), L(8.2, 1.5), L(8.2, 6.5), L(8.2, 1.5), L(6, 1.5)]],
    ];
    for (const [what, pts] of up) { r = walk(world, p, pts); if (!r.ok) { fails++; ok(false, `house ${h.id}: can't walk to ${what} upstairs (stuck near ${r.p.x.toFixed(1)}, ${r.p.z.toFixed(1)})`); } }
    ok(Math.abs(p.y - (h.b + F)) < 0.05, `house ${h.id}: fell off the upper floor (${p.y.toFixed(2)})`);
    r = walk(world, { ...p }, [L(5.75, 5.5), L(6, 5.5), L(6, 7)], 3);
    ok(!r.ok, `house ${h.id}: walked into the closet upstairs with its door shut`);
    world.setDoor(cl[1], true);
    r = walk(world, p, [L(5.75, 5.5), L(6, 5.5), L(6, 7)]);
    ok(r.ok && Math.abs(p.y - (h.b + F)) < 0.05 && !world.blocked(p.x, p.z, R, p.y), `house ${h.id}: can't get into the closet upstairs`);
    // (a closet holds one: 1 × 1 m inside)
    const C = HOUSE.closet;
    ok(C.u1 - C.u0 >= 2 * R + 0.2 && C.w1 - C.w0 >= 2 * R + 0.2 && (C.u1 - C.u0) * (C.w1 - C.w0) < 4 * R * R * 3.5, 'a closet should hold one player and no more');
    // and back down and out
    r = walk(world, p, [L(6, 5.6), L(4.6, 5.6), L(4, 5.1), L(4, 4.2), L(4, 1.4), L(4, 0.9), L(5, 0.9), L(5, -1.6)]);
    ok(r.ok && p.y < h.b - 0.1, `house ${h.id}: can't get back down and out`);
    for (const i of [di, ...cl]) world.setDoor(i, false);
  }
  console.log(`walked through ${P.houses.length} houses: both floors, every room, both closets (${Date.now() - t} ms)`);
  ok(!fails, `${fails} walks inside houses failed`);
  // the stairs at a sprint, at an angle, from all over the hall / stairs / landing: never wedged under the upper floor
  // (stepping up a stair with your head in the slab beside the stair hole stuck players there, v6.9)
  t = Date.now();
  let wedged = 0, runs = 0;
  for (const h of P.houses.slice(0, 4)) {
    const targets = [[4.25, 0.7, 0], [4.25, 5.5, 1], [6, 2.5, 1], [6, 1, 0], [6, 5, 0], [6, 6, 1], [2, 2, 1]];
    for (let u = 3.6; u <= 6.4; u += 0.2) for (let w = 0.7; w <= 5.9; w += 0.2) for (const fl of [0, 1]) {
      const p = { x: hx(h, u, w), z: hz(h, u, w), y: h.b + fl * F + 2 }, v = { x: 0, y: 0, z: 0 };
      let g = false;
      for (let i = 0; i < 90; i++) g = world.move(p, v, 1 / 60, R, g, PLAYER_HEIGHT);
      if (world.blocked(p.x, p.z, R, p.y, 0.01)) continue;
      for (const [tu, tw] of targets) {
        const q = { ...p }, vv = { x: 0, y: 0, z: 0 }, tx = hx(h, tu, tw), tz = hz(h, tu, tw);
        let gg = g;
        runs++;
        for (let i = 0; i < 180; i++) {
          const dx = tx - q.x, dz = tz - q.z, d = Math.hypot(dx, dz) || 1;
          vv.x = dx / d * 4.5; vv.z = dz / d * 4.5;
          gg = world.move(q, vv, 1 / 60, R, gg, PLAYER_HEIGHT);
          if (world.blocked(q.x, q.z, R, q.y, 0.01)) { wedged++; break; }
        }
      }
    }
  }
  console.log(`stairs: ${runs} sprints round the stairs of 4 houses, ${wedged} wedged (${Date.now() - t} ms)`);
  ok(!wedged, `${wedged} sprints ended wedged between the stairs and the floor above`);
}

// ---------- the host: the room's settings, starting, the way out ----------
function server(practice = false) {
  const msgs = [];
  const S = new Server({ send: (id, m) => { if (m.t !== 'snap' && m.t !== 'ping') msgs.push({ ...m, to: id }); }, practice, ownerId: 'a', localId: practice ? 'a' : null });
  return { S, msgs };
}
const tick = (S, secs) => { for (let i = 0; i < Math.round(secs * 20); i++) { simNow += 50; S.tick(); } };
{
  const { S, msgs } = server();
  S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, l2: true, ghOk: false, l5: true });
  ok(!S.settings.l5, 'l5 without ghOk was taken');
  S.receive('a', { t: 'settings', stage: 5 }); ok(S.settings.stage !== 5, 'Green Hills was chosen without l5');
  S.receive('b', { t: 'settings', ghOk: true, l5: true, stage: 5 }); ok(!S.settings.ghOk && S.settings.stage !== 5, 'someone who is not the host changed the Green Hills settings');
  S.receive('a', { t: 'settings', ghOk: true, l5: false, stage: 5 }); ok(S.settings.ghOk && S.settings.stage !== 5, 'ghOk not kept, or stage 5 taken without l5');
  S.receive('a', { t: 'settings', l5: true, stage: 5 }); ok(S.settings.stage === 5, 'Green Hills could not be chosen with ghOk + l5');
  S.receive('a', { t: 'settings', l5: false }); ok(S.settings.stage !== 5, 'dropping l5 did not drop the Green Hills choice');
  S.receive('a', { t: 'settings', l5: true, stage: 5 });
  S.receive('a', { t: 'settings', l1: false }); ok(!S.settings.ghOk && !S.settings.l5 && S.settings.stage !== 5, 'dropping l1 did not drop Green Hills');
  S.receive('a', { t: 'settings', l1: true, ghOk: true, l5: true, stage: 5 });
  ok(S.roomMax() === 6, `the Backrooms room should take 6 (takes ${S.roomMax()})`);
  S.removePlayer('b');
  S.receive('a', { t: 'startMatch' });
  ok(S.phase === 'lobby' && msgs.some(m => m.t === 'toast' && /at least 2/.test(m.text)), 'Green Hills started online with one player');
  for (const [id, n] of [['b', 'Ben'], ['c', 'Cal'], ['d', 'Dee'], ['e', 'Eve'], ['f', 'Fay']]) S.addPlayer(id, n);
  S.receive('a', { t: 'startMatch' });
  const st = msgs.filter(m => m.t === 'start' && m.to === 'a').pop();
  ok(S.phase === 'br' && S.gh && st && st.map === 'greenhills' && st.mode === 'br', 'Green Hills did not start from the lobby with 6 players');
  ok(st && Array.isArray(st.doors) && st.doors.every(v => v === 0), 'every door should start shut');
  tick(S, 1);
  for (const p of S.humans()) ok(p.alive && P.roadNear(p.x, p.z).d < 2.5 && Math.abs(p.y - P.heightAt(p.x, p.z)) < 0.05, `${p.name} did not start on the road, on the ground`);
}
{
  // Practice, alone: the whole way out (the door: shut, round the side, from behind, then properly)
  const { S, msgs } = server(true);
  S.addPlayer('a', 'test123');
  S.startBotGame({ kind: 'br', level: 'hard', stage: 5, l1: true, ghOk: true, l5: true });
  ok(S.gh && S.phase === 'br' && S.world.def.gh.houses.length === counts.hard, 'Practice did not start Green Hills (Hard)');
  tick(S, 0.5);
  const p = S.players.get('a'), ex = S.world.exit, di = S.world.doors.findIndex(d => d.role === 'exit'), d = S.world.doors[di];
  const at = (x, z, secs = 0.3) => { p.x = x; p.z = z; p.y = S.world.groundAt(x, z, R, ex.y + 1); tick(S, secs); };
  ok(!d.open && S.world.blocked(ex.x, ex.z, R, ex.y), 'the way out should start shut (and block its doorway)');
  at(ex.x - 1.5, ex.z); at(ex.x + 0.6, ex.z);       // (through a shut door: a teleport, as a cheat would)
  ok(!p.escaped, 'got out through the shut door');
  // open, but walked round its side from the front to the back
  at(ex.x - 1.2, ex.z);
  S.receive('a', { t: 'door', i: di }); tick(S, 0.3);
  ok(d.open, 'the door would not open from the front');
  at(ex.x - 1.2, ex.z + 1.6, 0.1); at(ex.x + 0.4, ex.z + 1.6, 0.1); at(ex.x + 0.4, ex.z + 0.9, 0.1);
  ok(!p.escaped, 'got out by walking round the side of the door');
  // from behind: walk through it backwards
  at(ex.x + 1.2, ex.z, 2);
  at(ex.x + 0.4, ex.z, 0.1); at(ex.x - 0.8, ex.z, 0.1); at(ex.x - 2, ex.z, 0.5);
  ok(!p.escaped, 'got out by walking through the door from behind');
  // from the front, through the open door
  at(ex.x - 1.2, ex.z, 0.2); if (!d.open) { S.receive('a', { t: 'door', i: di }); tick(S, 0.3); }
  ok(d.open, 'the door would not open from the front (again)');
  at(ex.x - 0.5, ex.z, 0.1); at(ex.x + 0.3, ex.z, 0.2);
  ok(p.escaped && !p.alive, 'walking through the open door from the front did not get you out');
  ok(msgs.some(m => m.t === 'escaped' && m.id === 'a' && m.door === 1), 'no "escaped" message for the door');
  tick(S, 1.5);
  ok(!d.open && msgs.some(m => m.t === 'door' && m.i === di && !m.open), 'the door did not shut behind you');
  tick(S, 8);
  const ov = msgs.find(m => m.t === 'over');
  ok(ov && ov.winner === 'escaped' && ov.map === 'greenhills' && Array.isArray(ov.run) && ov.run.at(-1).level === 4, 'no results with Green Hills (level 4) in the run');
  // the door shuts by itself when nobody is near it
  const { S: S2 } = server(true);
  S2.addPlayer('a', 'test123'); S2.startBotGame({ kind: 'br', level: 'normal', stage: 5, l1: true, ghOk: true, l5: true });
  tick(S2, 0.5);
  const p2 = S2.players.get('a'), e2 = S2.world.exit, i2 = S2.world.doors.findIndex(o => o.role === 'exit');
  p2.x = e2.x - 1.2; p2.z = e2.z; p2.y = e2.y; tick(S2, 0.2);
  S2.receive('a', { t: 'door', i: i2 }); tick(S2, 0.5);
  ok(S2.world.doors[i2].open, 'the door would not open');
  p2.x = e2.x - 20; p2.y = S2.world.groundAt(p2.x, p2.z, R, e2.y + 1); tick(S2, 7);
  ok(!S2.world.doors[i2].open, 'the door stayed open with nobody near it');
  // without l5 (not the tester, Poolrooms not escaped) Practice starts Level 0 instead
  const { S: S3 } = server(true);
  S3.addPlayer('a', 'Ann'); S3.startBotGame({ kind: 'br', level: 'normal', stage: 5, l1: true, ghOk: true, l5: false });
  ok(!S3.gh, 'Practice started Green Hills without l5');
}

// ---------- closets and locks (stage 2) ----------
{
  const msgs = [], snaps = [];
  const S = new Server({ send: (id, m) => { if (m.t === 'snap') { if (id === 'b') snaps.push(m); } else if (m.t !== 'ping') msgs.push({ ...m, to: id }); }, practice: false, ownerId: 'a', localId: null });
  S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben'); S.addPlayer('c', 'Cal');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, ghOk: true, l5: true, stage: 5 });
  S.receive('a', { t: 'startMatch' });
  tick(S, 0.5);
  ok(S.gh, 'Green Hills did not start for the closet checks');
  const W = S.world, plan = W.def.gh, h = plan.houses[0], F = GH.storey;
  const di = W.doors.findIndex(d => d.role === 'front' && d.house === h.id);
  const c0 = W.doors.findIndex(d => d.role === 'closet' && d.house === h.id && d.floor === 0);
  const c1 = W.doors.findIndex(d => d.role === 'closet' && d.house === h.id && d.floor === 1);
  const [A, B, C] = ['a', 'b', 'c'].map(id => S.players.get(id));
  const put = (p, u, w, fl = 0) => { p.x = hx(h, u, w); p.z = hz(h, u, w); p.y = h.b + fl * F; };
  const since = () => msgs.length;
  // hiding
  put(A, 5, 1.5);
  S.receive('a', { t: 'hide', i: c0 }); tick(S, 0.1);
  ok(A.hide == null, 'hid in the closet from across the hall (out of reach)');
  put(A, 6, 5.3);
  S.receive('a', { t: 'hide', i: c1 }); tick(S, 0.1);
  ok(A.hide == null, 'hid in the upstairs closet from downstairs');
  A.light = true;
  S.receive('a', { t: 'hide', i: c0 }); tick(S, 0.1);
  ok(A.hide === c0 && msgs.some(m => m.t === 'hide' && m.id === 'a' && m.i === c0), 'could not hide in the closet downstairs');
  ok(!A.light, 'the flashlight stayed on in the closet');
  const cd = W.doors[c0];
  ok(Math.hypot(A.x - cd.inside.x, A.z - cd.inside.z) < 0.01, 'not put inside the closet');
  ok(!cd.open && W.blocked(hx(h, 6, 6.25), hz(h, 6, 6.25), 0.36, h.b), 'the closet door should stay shut (nobody walks in)');
  S.receive('a', { t: 'light', on: true }); tick(S, 0.1);
  ok(!A.light, 'turned the flashlight on inside a closet');
  S.receive('a', { t: 'st', rd: S.round, x: A.x + 3, y: A.y, z: A.z + 3, yaw: 1, pitch: 0 }); tick(S, 0.1);
  ok(Math.hypot(A.x - cd.inside.x, A.z - cd.inside.z) < 0.01, "a hidden player's own position moved them out of the closet");
  ok(snaps.length && snaps.at(-1).p.some(e => e[0] === 'a' && (e[15] & 128)), 'the snapshot does not say who is hidden');
  // one a closet
  put(B, 6, 5.3);
  let n = since();
  S.receive('b', { t: 'hide', i: c0 }); tick(S, 0.1);
  ok(B.hide == null && msgs.slice(n).some(m => m.t === 'toast' && m.to === 'b' && /already hiding/.test(m.text)), 'a second player got into an occupied closet');
  n = since();
  S.receive('b', { t: 'door', i: c0 }); tick(S, 0.6);
  ok(!W.doors[c0].open && !msgs.slice(n).some(m => m.t === 'door' && m.i === c0), 'a closet door was opened from outside');
  put(B, 6, 5.3, 1);
  S.receive('b', { t: 'hide', i: c1 }); tick(S, 0.1);
  ok(B.hide === c1, 'could not hide in the other closet (upstairs)');
  // a late joiner is told who is hiding where
  S.addPlayer('d', 'Dee');
  const st = msgs.filter(m => m.t === 'start' && m.to === 'd').pop();
  ok(st && st.gh && st.gh.hide.some(([i, id]) => i === c0 && id === 'a') && st.gh.hide.some(([i, id]) => i === c1 && id === 'b'), "a late joiner isn't told who is hiding where");
  // out again: in front of it, the closet free
  S.receive('a', { t: 'unhide' }); tick(S, 0.1);
  ok(A.hide == null && !S.ghSt.hide.has(c0) && Math.hypot(A.x - hx(h, 6, 5.25), A.z - hz(h, 6, 5.25)) < 0.01 && Math.abs(A.y - h.b) < 0.01, 'coming out of the closet went wrong');
  ok(!W.blocked(A.x, A.z, 0.36, A.y), 'came out of the closet into a wall');
  // leaving the game frees it; dying frees it
  S.removePlayer('b'); tick(S, 0.1);
  ok(!S.ghSt.hide.has(c1) && msgs.some(m => m.t === 'unhide' && m.id === 'b' && m.gone), 'leaving the game did not free the closet');
  S.receive('a', { t: 'hide', i: c0 }); tick(S, 0.1);
  const fell = { x: A.x, z: A.z };
  S.kill(A, null, 'test', false); tick(S, 0.1);
  ok(!S.ghSt.hide.has(c0) && A.hide == null, 'dying did not free the closet');
  tick(S, 8);
  ok(!A.alive && A.ghWait === 'night', 'caught, they should wait for the morning');
  S.ghHost.ph = 'dawn'; S.ghHost.t = 99; tick(S, 0.1);        // (the morning comes)
  ok(A.alive && A.hide == null && Math.hypot(A.x - fell.x, A.z - fell.z) < 0.01, 'not back where they fell in the morning');

  // locks
  const fd = W.doors[di];
  put(A, 5, 1.2); put(C, 5, -1.6); C.y = h.b - GH.plinth;
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.1);
  ok(fd.locked, 'could not lock the (shut) front door from inside');
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.1);
  ok(!fd.locked, 'could not unlock it again');
  S.receive('a', { t: 'door', i: di }); tick(S, 0.6);
  ok(fd.open, 'the front door would not open from inside');
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.1);
  ok(!fd.locked, 'locked the front door while it stood open');
  S.receive('a', { t: 'door', i: di }); tick(S, 0.6);
  ok(!fd.open, 'the front door would not shut');
  S.receive('c', { t: 'lock', i: di }); tick(S, 0.1);
  ok(!fd.locked, 'locked the front door from outside');
  n = since();
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.1);
  ok(fd.locked && msgs.slice(n).some(m => m.t === 'lock' && m.i === di && m.on === 1), 'could not lock the shut front door from inside');
  n = since();
  S.receive('c', { t: 'door', i: di }); tick(S, 0.6);
  ok(!fd.open && fd.locked && msgs.slice(n).some(m => m.t === 'toast' && m.to === 'c' && /Locked from inside/.test(m.text)), 'someone outside opened a locked door');
  S.receive('c', { t: 'lock', i: di }); tick(S, 0.1);
  ok(fd.locked, 'someone outside unlocked the door');
  ok(W.blocked(fd.cx, fd.cz, 0.36, fd.y), 'a locked door should block its doorway');
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.1);
  ok(!fd.locked, 'could not unlock the door from inside');
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.6);
  S.receive('a', { t: 'door', i: di }); tick(S, 0.6);
  ok(fd.open && !fd.locked, 'opening the locked door from inside should unlock it');
  S.receive('a', { t: 'door', i: di }); tick(S, 0.6);
  S.receive('a', { t: 'lock', i: di }); tick(S, 0.1);
  // hiding inside counts as being inside
  put(A, 6, 5.3);
  S.receive('a', { t: 'hide', i: c0 }); tick(S, 5);
  ok(fd.locked, 'the lock came off while someone hid inside the house');
  const st2 = (() => { S.addPlayer('e', 'Eve'); return msgs.filter(m => m.t === 'start' && m.to === 'e').pop(); })();
  ok(st2 && st2.gh && st2.gh.locks.includes(di), "a late joiner isn't told which doors are locked");
  // nobody inside any more: it unlocks itself after 3 s
  S.receive('a', { t: 'unhide' }); tick(S, 0.1);
  S.removePlayer('a');
  tick(S, 2.5);
  ok(fd.locked, 'the lock came off too soon after the house emptied');
  tick(S, 1);
  ok(!fd.locked, 'a locked house with nobody in it did not unlock itself');
  console.log('closets and locks: hiding, one a closet, coming out, freed by leaving / dying; locks from inside only');
}

// ---------- day and night (stage 3) ----------
{
  const run = (level, n = 1, practice = true) => {
    const msgs = [];
    const S = new Server({ send: (id, m) => { if (m.t !== 'snap' && m.t !== 'ping' && m.t !== 'ghm') msgs.push({ ...m, to: id, at: simNow / 1000 }); }, practice, ownerId: 'a', localId: practice ? 'a' : null });
    const ids = 'abcdef'.slice(0, n).split('');
    ids.forEach((id, i) => S.addPlayer(id, ['test123', 'Ben', 'Cal', 'Dee'][i]));
    if (practice) S.startBotGame({ kind: 'br', level, stage: 5, l1: true, ghOk: true, l5: true });
    else { S.receive('a', { t: 'settings', mode: 'br', l1: true, ghOk: true, l5: true, stage: 5, level }); S.receive('a', { t: 'startMatch' }); }
    const t0 = simNow / 1000;
    tick(S, 0.5);
    return { S, msgs, t0, P: ids.map(id => S.players.get(id)) };
  };
  const toNight = (S) => { S.ghHost.ph = 'warn'; S.ghHost.t = GH_CLOCK.warn; tick(S, 0.1); tick(S, GH_CLOCK.dusk + 0.05); };
  const ground = (S, p, x, z) => { p.x = x; p.z = z; p.y = S.world.groundAt(x, z, 0.36, S.world.def.gh.heightAt(x, z) + 0.5); };
  // the clock, on every difficulty (left to run on its own)
  for (const level of ['easy', 'normal', 'hard']) {
    const { S, msgs, t0 } = run(level);
    S.ghCatch = () => {};          // (nobody is caught here: only the clock is looked at)
    tick(S, GH_DAY[level] + 30);
    const at = (ph) => { const m = msgs.find(o => o.t === 'ghTime' && o.ph === ph); return m ? m.at - t0 : NaN; };
    const D = GH_DAY[level], C = GH_CLOCK, near = (a, b) => Math.abs(a - b) < 0.12;
    ok(near(at('warn'), D - C.warn) && near(at('dusk'), D) && near(at('night'), D + C.dusk) && near(at('vanish'), D + C.dusk + C.night)
      && near(at('dawn'), D + C.dusk + C.night + C.vanish) && near(at('day'), D + C.dusk + C.night + C.vanish + C.dawn),
    `${level}: the day and the night came at the wrong times (${['warn', 'dusk', 'night', 'vanish', 'dawn', 'day'].map(p => `${p} ${at(p).toFixed(1)}`).join(', ')})`);
    if (level === 'normal') console.log(`normal: warning at ${at('warn').toFixed(1)} s, sun drops at ${at('dusk').toFixed(1)}, night ${at('night').toFixed(1)}–${at('vanish').toFixed(1)}, morning at ${at('day').toFixed(1)}`);
  }
  // they come down: about 50 (by difficulty), on the ground within a few seconds; caught standing on the road
  {
    const { S, msgs, P: [A] } = run('normal');
    toNight(S);
    const H = S.ghHost;
    ok(H.mons.length === GH_MON.levels.normal.n, `${H.mons.length} of them came (should be ${GH_MON.levels.normal.n})`);
    const night0 = simNow / 1000;
    tick(S, 5);
    ok(H.mons.every(m => m.st === 'go'), 'not all of them had landed 5 s into the night');
    ok(H.mons.every(m => m.y < S.world.def.gh.heightAt(m.x, m.z) + 1.4 && m.y > S.world.def.gh.heightAt(m.x, m.z) - 0.05), 'one of them is not on the ground');
    tick(S, 12);
    const k = msgs.find(m => m.t === 'kill' && m.victim === 'a');
    ok(!!k && k.w === 'ghmon', 'standing on the road all night, they did not get you');
    if (k) console.log(`standing outside: caught ${(k.at - night0).toFixed(1)} s into the night`);
    // alone and caught: the level is lost, and starts again
    tick(S, 3);
    ok(msgs.some(m => m.t === 'over' && m.winner === 'lost') && msgs.some(m => m.t === 'toast' && /again/.test(m.text)), 'caught alone at night: no "Nobody made it out" and restart');
    tick(S, 6);
    ok(S.gh && A.alive && msgs.filter(m => m.t === 'start').length >= 2, 'Green Hills did not start again');
  }
  // running away at a sprint (4.5 m/s) does not save you
  {
    const { S, msgs, P: [A] } = run('easy');
    toNight(S);
    const night0 = simNow / 1000;
    let x = A.x, z = A.z;
    for (let i = 0; i < 400 && A.alive; i++) {
      // (away from the nearest one, on the ground)
      let near = null;
      for (const m of S.ghHost.mons) if (m.st === 'go') { const d = Math.hypot(m.x - x, m.z - z); if (!near || d < near.d) near = { d, m }; }
      if (near) { const d = near.d || 1; x = Math.max(5, Math.min(GH.W - 5, x + (x - near.m.x) / d * 4.5 * 0.05)); z = Math.max(5, Math.min(GH.D - 5, z + (z - near.m.z) / d * 4.5 * 0.05)); }
      ground(S, A, x, z); tick(S, 0.05);
    }
    const k = msgs.find(m => m.t === 'kill' && m.victim === 'a');
    ok(!!k && k.at - night0 < 18, 'sprinting away, they did not catch you (even on Easy)');
    if (k) console.log(`sprinting away (Easy): caught ${(k.at - night0).toFixed(1)} s into the night`);
  }
  // in a house: a closet keeps you safe all night (they walk past it); not in a closet, they come in and get you; a
  // locked front door holds them 3 s
  {
    const { S, msgs, P: [A, B, C] } = run('normal', 3, false);
    const plan = S.world.def.gh, W = S.world;
    const near0 = plan.houses.slice().sort((a, b) => Math.hypot(a.x0 - A.x, a.z0 - A.z) - Math.hypot(b.x0 - A.x, b.z0 - A.z));
    const h1 = near0[0], h2 = near0[1];
    const put = (p, h, u, w, fl = 0) => { p.x = hx(h, u, w); p.z = hz(h, u, w); p.y = h.b + fl * GH.storey; };
    const ci = W.doors.findIndex(d => d.role === 'closet' && d.house === h1.id && d.floor === 0);
    const f2 = W.doors.findIndex(d => d.role === 'front' && d.house === h2.id);
    put(A, h1, 6, 5.3); S.receive('a', { t: 'hide', i: ci });
    put(B, h2, 5, 1.3); S.receive('b', { t: 'lock', i: f2 }); put(B, h2, 5, 3);
    ok(A.hide === ci && W.doors[f2].locked, 'could not set the house scene up (hide, lock)');
    put(C, h2, 5.5, 2);       // (C in the locked house too, not in a closet)
    toNight(S);
    let passed = 0, closetOpened = false;
    const cf = { x: hx(h1, 6, 5.2), z: hz(h1, 6, 5.2) };
    for (let i = 0; i < Math.round((GH_CLOCK.night + 1) * 20); i++) {
      simNow += 50; S.tick();
      for (const m of S.ghHost.mons) if (Math.hypot(m.x - cf.x, m.z - cf.z) < 1.2) passed++;
      if (W.doors[ci].open) closetOpened = true;
    }
    ok(A.alive, 'caught in a closet');
    ok(!closetOpened && !msgs.some(m => m.t === 'door' && m.i === ci), 'a closet was opened at night');
    ok(passed > 0, 'none of them walked past the closet someone hid in');
    const kicks = msgs.filter(m => m.t === 'doorKick' && m.i === f2), opened = msgs.find(m => m.t === 'door' && m.i === f2 && m.open);
    ok(kicks.length && opened && Math.abs(opened.at - kicks[0].at - GH_MON.bash) < 0.2, `the locked door held them ${opened && kicks.length ? (opened.at - kicks[0].at).toFixed(2) : '?'} s (should be ${GH_MON.bash})`);
    ok(!B.alive && !C.alive, 'they got into the house but did not get the two in it (not in a closet)');
    console.log(`in a closet: safe all night, walked past ${(passed / 20).toFixed(1)} s; a locked door held them ${opened && kicks.length ? (opened.at - kicks[0].at).toFixed(1) : '?'} s; the two in the house caught`);
    // one life a night: back in the morning where they fell; a friend who joins in the dark comes in then too
    const fellB = B.ghBack;
    S.addPlayer('d', 'Dee'); tick(S, 1);
    const D = S.players.get('d');
    ok(!D.alive && D.ghWait === 'late', 'a friend who joined at night was put out in the dark');
    tick(S, GH_CLOCK.vanish + GH_CLOCK.dawn + 0.5);
    ok(S.ghHost.ph === 'day' && B.alive && fellB && Math.hypot(B.x - fellB.x, B.z - fellB.z) < 0.01, 'caught at night, not back in the morning where they fell');
    ok(D.alive && [A, B, C].some(q => Math.hypot(q.x - D.x, q.z - D.z) < 3.5), 'the friend who joined at night did not come in by a teammate in the morning');
    ok(S.ghHost.mons.length === 0, 'they were still about in the morning');
    // the next night: caught again, back again
    // (A stays in the closet, so someone is left; the others stand outside)
    for (const q of [B, C, D]) ground(S, q, hx(h1, 5, -12) + Math.random(), hz(h1, 5, -12) + Math.random());
    toNight(S);
    tick(S, GH_CLOCK.night + GH_CLOCK.vanish + GH_CLOCK.dawn + 0.5);
    ok(S.gh && S.phase === 'br' && A.alive && A.hide === ci, 'the game did not go on with someone safe in a closet');
    ok([A, B, C, D].every(q => q.alive), 'not everyone was back after the second night');
    ok(msgs.filter(m => m.t === 'kill' && m.victim === 'b' && m.to === 'a').length === 2, 'caught on the second night too: B should have been caught twice');
  }
  // how long their thinking takes (4 players out in the open, a full night)
  {
    const { S, P } = run('hard', 4, false);
    P.forEach((p, i) => ground(S, p, 300 + i * 60, 400 + i * 40));
    toNight(S);
    let worst = 0, total = 0, n = 0;
    for (let i = 0; i < 20 * 20; i++) {
      for (const p of P) if (p.alive) ground(S, p, p.x + 0.2, p.z);
      simNow += 50; const t0 = process.hrtime.bigint(); S.tick(); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      worst = Math.max(worst, ms); total += ms; n++;
    }
    console.log(`the host with ${GH_MON.levels.hard.n} of them: ${(total / n).toFixed(2)} ms a tick on average, ${worst.toFixed(1)} ms at worst`);
    ok(total / n < 6, 'the night takes the host too long a tick');
  }
  // the trip: along the road to its end, then up to the door, at a sprint; each day ends ~25 s early (finding a house,
  // hiding, coming out again): how many nights it takes
  {
    const road = P.roads.find(r => r.main);
    let s0 = 0; while (road.pts[s0][0] < 34) s0++;
    const end = road.pts[road.pts.length - 1], dist = road.len[road.len.length - 1] - road.len[s0] + Math.hypot(P.door.x - end[0], P.door.z - end[1]) * 1.15;
    const nights = {};
    for (const level of ['easy', 'normal', 'hard']) { const T = dist / 4.5, perDay = GH_DAY[level] - 25; nights[level] = Math.ceil(T / perDay) - 1; }
    console.log(`the trip: ${Math.round(dist)} m at a sprint → ${nights.easy} nights on Easy, ${nights.normal} on Normal, ${nights.hard} on Hard`);
    ok(nights.normal === 3, `the trip should take 3 nights on Normal (takes ${nights.normal})`);
  }
}

// ---------- the run from the Poolrooms (stage 4) ----------
{
  // out of the Poolrooms as poolhost.js counts it: the Great Pool drained, up the exit shaft past the hatch
  const outOfPool = (S, p) => {
    const PH = S.poolHost, pp = S.world.def.pool, sh = pp.exit.shaft, hh = pp.exit.hatch;
    PH.drainAt = PH.drainAt || 1; PH.level = PH.great.bottom; PH.great.y = PH.great.bottom;
    p.x = (sh.x0 + sh.x1) / 2; p.z = (sh.z0 + sh.z1) / 2; p.y = hh.out + 0.1;
    tick(S, 0.2);
  };
  const throughDoor = (S, p) => {
    const ex = S.world.exit, di = S.world.doors.findIndex(d => d.role === 'exit');
    p.x = ex.x - 1.2; p.z = ex.z; p.y = ex.y; tick(S, 0.2);
    if (!S.world.doors[di].open) { S.receive(p.id, { t: 'door', i: di }); tick(S, 0.3); }
    p.x = ex.x - 0.4; tick(S, 0.1); p.x = ex.x + 0.4; tick(S, 0.2);
  };
  for (const ghOk of [true, false]) {
    const msgs = [];
    const S = new Server({ send: (id, m) => { if (!['snap', 'ping', 'ghm', 'pool'].includes(m.t)) msgs.push({ ...m, to: id, at: simNow / 1000 }); }, practice: true, ownerId: 'a', localId: 'a' });
    S.addPlayer('a', 'test123');
    S.startBotGame({ kind: 'br', level: 'normal', stage: 2, l1: true, l2: true, ghOk, l5: ghOk });
    ok(S.pool, 'Practice did not start the Poolrooms');
    tick(S, 40);
    const A = S.players.get('a');
    outOfPool(S, A);
    ok(A.escaped, 'could not get out of the Poolrooms (the check set-up)');
    const tOut = S.timer;
    tick(S, 8);
    if (ghOk) {
      ok(S.gh && A.alive && !A.escaped, 'escaping the Poolrooms did not carry on into Green Hills');
      ok(S.timer > tOut + 6, "the run's clock started again in Green Hills");
      ok(S.run.length === 1 && S.run[0].level === 2, 'the Poolrooms are not in the run');
      ok(!msgs.some(m => m.t === 'over'), 'results were shown between the Poolrooms and Green Hills');
      ok(S.ghHost && S.ghHost.ph === 'day' && S.ghHost.n === 0, 'Green Hills did not start at noon on the first day');
      ok(P.spawns.some(sp => Math.hypot(sp.x - A.x, sp.z - A.z) < 0.01), 'not at the start in Green Hills');
      throughDoor(S, A);
      tick(S, 8);
      const ov = msgs.find(m => m.t === 'over');
      ok(ov && ov.winner === 'escaped' && ov.map === 'greenhills' && ov.run.map(r => r.level).join() === '2,4' && ov.runTotal >= ov.run.reduce((a, r) => a + r.time, 0),
        `no "Run complete" with the Poolrooms and Green Hills (${ov && JSON.stringify(ov.run)})`);
    } else ok(!S.gh && msgs.some(m => m.t === 'over' && m.map === 'pool' && m.winner === 'escaped'), 'without Green Hills, escaping the Poolrooms should end the run as before');
  }
  // online, two players (the host's game says Green Hills exists): one out first, then the other; both go on together
  for (const ghOk of [true, false]) {
    const msgs = [];
    const S = new Server({ send: (id, m) => { if (!['snap', 'ping', 'ghm', 'pool'].includes(m.t)) msgs.push({ ...m, to: id, at: simNow / 1000 }); }, practice: false, ownerId: 'a', localId: null });
    S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben');
    S.receive('a', { t: 'settings', mode: 'br', l1: true, l2: true, ghOk, l5: ghOk, stage: 2 });
    S.receive('a', { t: 'startMatch' });
    ok(S.pool, 'the Poolrooms did not start online');
    tick(S, 20);
    const [A, B] = ['a', 'b'].map(id => S.players.get(id));
    outOfPool(S, A); tick(S, 10);
    ok(S.pool && !S.gh, 'the run went on with one player still in the Poolrooms');
    outOfPool(S, B); tick(S, 8);
    ok(ghOk ? S.gh && A.alive && B.alive : !S.gh, ghOk ? 'two players out of the Poolrooms: Green Hills did not follow' : 'a host without Green Hills got it as a run-on');
  }
  console.log('the run: out of the Poolrooms → Green Hills 7 s later (only where it is allowed), then "Run complete" with both');
}

console.log(`${checks} checks, ${bad ? bad + ' FAILED' : 'all passed'} (${((Date.now() - T0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
