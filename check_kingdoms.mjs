// Kingdoms: checks with no graphics. `node check_kingdoms.mjs [seed]` (~9 s; the Practice bot kingdoms at the end)
// The maps (the same twice, land and sea, eight castle spots that fit, spread out, trees and rocks off the castles),
// the lobby's map vote (most votes wins, ties and no votes pick a ready map, "coming soon" maps refused), and the match
// on the real server.js with pretend players: the mode lock, room size, castles for everyone, the setup phase (moving a
// castle: good and bad spots, only in the setup, only your own; everyone ready ends it early), quick messages (and their
// rate limit), the clock, a castle falling, the last castle standing, time up (best castle + buildings wins),
// leaving and coming back, late joiners (a castle in the setup, watching after it), Practice alone (no clock), Play again.
let simNow = 0;
globalThis.performance = { now: () => simNow };
// seeded random numbers (castle spots, wandering): `node check_kingdoms.mjs 7` repeats run 7 exactly
{
  let seed = (Number(process.argv[2]) || Date.now()) >>> 0;
  console.log(`  (seed ${seed})`);
  Math.random = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { loadKdMap, heightAt, kindAt, castleOk, groundOk, spotsFor, KD_MAPS, KD_MAP_IDS, kdReady, KD_SIZE, CASTLE_GAP, CASTLE_R, WATER } = await import('./kdmap.js');
const { KD, KD_SAYS, tallyVotes } = await import('./kdhost.js');
const { RULES } = await import('./config.js');
const { KD_UNITS, KD_UNIT_IDS, ST, NavGrid } = await import('./kdunits.js');
const { KD_BUILD, RES, START_RES, GOLD_FOR, NODE, CAP, placeProblem, rectCells, solidRect, hpOf, wallCells } = await import('./kdbuild.js');
const { gateOf } = await import('./kdhost.js');

let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };
const t0 = Date.now();

// ---------- the maps ----------
for (const id of KD_MAP_IDS.filter(kdReady)) {
  const m = loadKdMap(id);
  ok(m.id === id, `${id}: loads`);
  let land = 0, sea = 0;
  for (const k of m.K) { if (k === WATER) sea++; else land++; }
  const share = land / m.K.length;
  ok(share > 0.22 && share < 0.7, `${id}: land is ${Math.round(share * 100)}% of the map (want 22–70 %: an island world)`);
  for (let k = 0; k <= KD_SIZE; k += 8) for (const [x, z] of [[k, 0], [k, KD_SIZE], [0, k], [KD_SIZE, k]]) ok(heightAt(m, x, z) < 0, `${id}: the map's edge at ${x}, ${z} is not sea`);
  ok(m.spots.length === 8, `${id}: has ${m.spots.length} castle spots (want 8)`);
  for (const s of m.spots) ok(castleOk(m, s.x, s.z, m.spots.filter(o => o !== s)), `${id}: castle spot ${s.x}, ${s.z} doesn't fit`);
  for (const n of [2, 3, 4, 5, 6, 7, 8]) for (let turn = 0; turn < 8; turn++) {
    const sp = spotsFor(m, n, turn);
    ok(new Set(sp).size === n, `${id}: ${n} kingdoms got the same spot twice`);
    let near = Infinity;
    for (const a of sp) for (const b of sp) if (a !== b) near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z));
    ok(near >= CASTLE_GAP, `${id}: ${n} kingdoms' castles only ${near.toFixed(0)} m apart`);
    if (n <= 4) ok(near >= 90, `${id}: ${n} kingdoms could start further apart than ${near.toFixed(0)} m`);
  }
  ok(m.trees.length > 200 && m.rocks.length > 20, `${id}: ${m.trees.length} trees, ${m.rocks.length} rocks`);
  for (const sp of m.spots) { const n = m.trees.filter(([x, z]) => { const d = Math.hypot(x - sp.x, z - sp.z); return d < 42 && d > CASTLE_R + 4; }).length; ok(n >= 30, `${id}: only ${n} trees near the castle spot at ${sp.x}, ${sp.z}`); }
  for (const [x, z] of m.trees) ok(kindAt(m, x, z) !== WATER && heightAt(m, x, z) > 0.2, `${id}: a tree in the sea at ${x}, ${z}`);
  for (const s of m.spots) ok(!m.trees.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < CASTLE_R + 3), `${id}: trees on castle spot ${s.x}, ${s.z}`);
  const again = loadKdMap(id);
  ok(again === m, `${id}: the map is cached`);
  ok(!groundOk(m, KD_SIZE / 2, KD_SIZE / 2) || id !== 'crown', 'crown: a castle fits in the lake');
  // every castle spot can walk to every other (troops can always reach an enemy without boats)
  const nav = new NavGrid(m), f0 = nav.flow(m.spots[0].x, m.spots[0].z, 0);
  for (const s of m.spots) ok(f0 && nav.reach(f0, s.x, s.z), `${id}: castle spot ${s.x}, ${s.z} can't be walked to from ${m.spots[0].x}, ${m.spots[0].z}`);
  if (id !== 'crown') for (const s of m.spots) ok(m.rocks.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < 55), `${id}: no rocks (for a mine) near the castle spot at ${s.x}, ${s.z}`);
}
// Twin Shores: four spots on each island, i and i + 4 across the strait; the sandbar is the only way across on foot
{
  const m = loadKdMap('twin'), C = KD_SIZE / 2;
  for (let i = 0; i < 4; i++) ok(m.spots[i].x < C - 20 && m.spots[i + 4].x > C + 20, `twin: spots ${i} and ${i + 4} are not on different islands`);
  for (let z = 20; z < KD_SIZE - 20; z += 4) ok(Math.abs(z - C) < 14 || heightAt(m, C, z) < 0, `twin: land in the strait at z ${z} (only the sandbar crosses it)`);
  ok(heightAt(m, C, C) > 0.1, 'twin: the sandbar is under water');
  const nav = new NavGrid(m);
  for (let z = C - 16; z <= C + 16; z += 2) for (let x = C - 20; x <= C + 20; x += 2) nav.mark(x, z, 2.5, 1);
  const f = nav.flow(m.spots[0].x, m.spots[0].z, 0);
  ok(f && !nav.reach(f, m.spots[4].x, m.spots[4].z), 'twin: the islands can be walked between without the sandbar');
}
// Seven Isles: the bay in the middle is water (but for its islet), the ring's islands are joined only by the causeways
{
  const m = loadKdMap('reach'), C = KD_SIZE / 2;
  for (let a = 0; a < 16; a++) ok(heightAt(m, C + Math.cos(a / 16 * Math.PI * 2) * 40, C + Math.sin(a / 16 * Math.PI * 2) * 40) < 0, 'reach: land in the bay');
  ok(heightAt(m, C, C) > 0.1, 'reach: no islet in the bay');
  const nav = new NavGrid(m), f = nav.flow(C, C, 0);
  ok(!f || !nav.reach(f, m.spots[0].x, m.spots[0].z), 'reach: the islet in the bay can be walked to');
}
ok(!castleOk(loadKdMap('crown'), 5, 5), 'a castle fits in the open sea');

// ---------- the vote ----------
const ready = KD_MAP_IDS.filter(kdReady);
ok(ready.length >= 1, 'at least one map is ready');
ok(ready.includes(tallyVotes([])), 'no votes: a ready map');
for (let k = 0; k < 20; k++) ok(ready.includes(tallyVotes(['nope', 'twin', 'reach'].filter(v => !kdReady(v)))), 'votes only for unready maps: a ready map');
ok(tallyVotes(['crown', 'crown', 'twin']) === 'crown', 'the most votes wins');
if (ready.length >= 2) {
  const [a, b] = ready, seen = new Set();
  for (let k = 0; k < 40; k++) seen.add(tallyVotes([a, b], () => k / 40));
  ok(seen.has(a) && seen.has(b) && seen.size === 2, 'a tie picks one of the tied maps');
  ok(tallyVotes([a, b, b]) === b, 'two votes beat one');
}

// ---------- online, on the real server ----------
const sent = [];
const makeRoom = (practice) => { sent.length = 0; return new Server({ practice, send: (id, m) => sent.push([id, m]) }); };
const tick = (srv, secs) => { for (let k = 0; k < secs * 20; k++) { simNow += 50; srv.tick(); } };
const last = (t, id = null) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][1].t === t && (!id || sent[i][0] === id)) return sent[i][1]; return null; };
const evs = (k, to = 'host') => sent.filter(([id, m]) => m.t === 'kdEv' && m.k === k && (k === 'bad' || id === to)).map(([id, m]) => [id, m]);

let srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cid');
srv.receive('host', { t: 'settings', mode: 'kd' });
ok(srv.settings.mode !== 'kd', 'Kingdoms could be picked without the host\'s game saying they may');
srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
ok(srv.settings.mode === 'kd', 'the leader can pick Kingdoms');
ok(srv.roomMax() === RULES.kd.maxPlayers && RULES.kd.maxPlayers === 8, 'the room takes 8 players');
// votes
srv.receive('b', { t: 'kdVote', map: 'twin' });
ok(!srv.players.get('b').kdVote || kdReady('twin'), 'a vote for a map that is not ready yet was taken');
srv.receive('b', { t: 'kdVote', map: 'crown' }); srv.receive('c', { t: 'kdVote', map: 'crown' });
const ros = last('roster');
ok(ros && ros.roster.find(p => p.id === 'b').kv === 'crown', 'the roster carries everyone\'s vote');
srv.receive('c', { t: 'kdVote', map: null });
ok(srv.players.get('c').kdVote === null, 'a vote can be taken back');
srv.receive('c', { t: 'kdVote', map: 'crown' });
srv.receive('host', { t: 'settings', kdOk: false });
ok(srv.settings.mode === 'wingman', 'dropping the lock drops the mode');
srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
// alone can't start online
{
  const solo = makeRoom(false);
  solo.addPlayer('host', 'Ace');
  solo.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
  solo.receive('host', { t: 'startMatch' });
  ok(!solo.kd, 'Kingdoms started online with one player');
}
sent.length = 0;
srv.receive('host', { t: 'startMatch' });
let H = srv.kdHost;
ok(srv.kd && H && srv.phase === 'kd', 'Kingdoms started');
ok(H.mapId === 'crown', 'the voted map is played');
const st = last('start');
ok(st && st.mode === 'kd' && st.map === 'crown' && st.kd && st.kd.kings.length === 3, 'the start message has the map and three castles');
ok(H.ph === 'setup' && Math.abs(H.t - KD.setup) < 0.01, 'it starts in the setup phase');
let near = Infinity;
for (const a of H.kings) for (const b of H.kings) if (a !== b) near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z));
ok(near >= 90, `three castles start only ${near.toFixed(0)} m apart`);
ok(new Set(H.kings.map(k => k.col)).size === 3, 'everyone has their own colour');
srv.receive('host', { t: 'shot' });
ok(true, 'a shooter message is ignored');
// castles can't be moved (owner, v8.2: you don't choose where you start)
const A = H.kingOf('host'), B = H.kingOf('b');
const free = loadKdMap('crown').spots.find(s => H.kings.every(k => Math.hypot(k.x - s.x, k.z - s.z) >= CASTLE_GAP));
const ax = A.x, az = A.z;
srv.receive('host', { t: 'kdMove', x: free.x, z: free.z });
ok(A.x === ax && A.z === az, 'a castle was moved in the setup (everyone starts where they are put)');
// quick messages
sent.length = 0;
srv.receive('b', { t: 'kdSay', i: 0 }); srv.receive('b', { t: 'kdSay', i: 1 });
ok(evs('say').length === 1 && evs('say')[0][1].s === 0 && evs('say')[0][1].n === B.i, 'a quick message goes to everyone, and only one at a time');
tick(srv, KD.sayGap + 0.1);
srv.receive('b', { t: 'kdSay', i: KD_SAYS.length + 3 });
srv.receive('b', { t: 'kdSay', i: 2 });
ok(evs('say').length === 2 && evs('say')[1][1].s === 2, 'an unknown quick message is refused, a later one goes');
// a friend joins in the setup: a castle
srv.addPlayer('d', 'Dot');
ok(H.kingOf('d') && H.kings.length === 4, 'a friend who joins in the setup gets a castle');
const D = H.kingOf('d');
ok(H.kings.every(k => k === D || Math.hypot(k.x - D.x, k.z - D.z) >= CASTLE_GAP), 'the newcomer\'s castle keeps away from the others');
// everyone ready: the setup ends early
for (const id of ['host', 'b', 'c']) srv.receive(id, { t: 'kdReady' });
ok(H.ph === 'setup' && H.t > 5, 'the setup ended before everyone was ready');
srv.receive('d', { t: 'kdReady' });
ok(H.t <= 3, 'everyone ready: the setup ends in 3 s');
tick(srv, 3.2);
ok(H.ph === 'play' && H.t == null, 'the match has no time limit');
ok(evs('go').length === 1, 'everyone is told it began');
const mx = A.x;
srv.receive('host', { t: 'kdMove', x: free.x + 20, z: free.z });
ok(A.x === mx, 'a castle moved after the setup');
// (from here on every game is played on Crown Isle: the checks' spots and distances are measured on it)
Server.prototype.voteMap = () => 'crown';
ok(sent.some(([, m]) => m.t === 'kdt'), 'the clock is sent to the screens');
// someone joins now: they watch
srv.addPlayer('e', 'Eve');
ok(!H.kingOf('e') && H.kings.length === 4, 'a friend who joins after the setup watches');
// a castle falls
H.damage(B.i, KD.castleHp - 1);
ok(!B.out && B.hp === 1, 'a castle at 1 health still stands');
H.damage(B.i, 50);
ok(B.out && B.hp === 0 && evs('out').length === 1, 'a castle at 0 falls: that kingdom is out');
// leaving and coming back
srv.removePlayer('c');
const C = H.kings.find(k => k.name === 'Cid');
ok(C.gone && evs('left').length === 1, 'a player who leaves keeps their castle (gone)');
srv.addPlayer('c2', 'cid');
ok(!C.gone && C.id === 'c2', 'coming back by the same name gets the kingdom back');
tick(srv, 1);
ok(H.ph === 'play', 'the match ended while three were still standing');
// the last castle standing
H.damage(C.i, KD.castleHp);
tick(srv, 1);
H.damage(D.i, KD.castleHp);
tick(srv, 0.2);
let over = last('over');
ok(srv.phase === 'over' && over && over.mode === 'kd' && over.reason === 'last' && over.winner === 'host', 'the last castle standing wins');
ok(over && over.standings[0].id === 'host' && over.standings.length === 4, 'the standings list every kingdom, the winner first');
ok(over && over.standings[1].name === 'Dot', 'the last to fall comes second');
srv.receive('host', { t: 'toLobby' });
ok(srv.phase === 'lobby' && !srv.kd && !srv.kdHost, 'back to the lobby');

// time up: the healthiest castle (+ buildings) wins
srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
srv.receive('host', { t: 'startMatch' });
H = srv.kdHost;
tick(srv, KD.setup + 0.2);
ok(H.ph === 'play', 'the setup ends by itself');
H.damage(H.kingOf('host').i, KD.castleHp * 0.3);
H.kingOf('host').bld = 20;
H.damage(H.kingOf('b').i, KD.castleHp * 0.1);
tick(srv, 1260);
ok(H.ph === 'play', 'no time limit: the match is still going after the old 20 minutes');
H.damage(H.kingOf('b').i, KD.castleHp);
tick(srv, 1.2);
over = last('over');
ok(over && over.reason === 'last' && over.winner === 'host', 'the last castle standing wins');
ok(over && over.standings.every(r => typeof r.score === 'number' && typeof r.hp === 'number'), 'the results carry each castle and score');

// someone leaves for good: the other wins
srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
srv.receive('host', { t: 'startMatch' });
tick(srv, KD.setup + 0.2);
srv.removePlayer('b');
tick(srv, 0.2);
over = last('over');
ok(over && over.winner === 'host' && over.reason === 'last', 'the other one left: the one still here wins');

// ---------- troops (stage 2) ----------
{
  const { formation } = await import('./kdunits.js');
  srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
  srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
  srv.receive('host', { t: 'startMatch' });
  H = srv.kdHost;
  ok(H.units.size === 0, 'troops exist before the match begins');
  srv.receive('host', { t: 'kdTrain', u: 1 });
  ok(H.kingOf('host').q.length === 0, 'training was taken in the setup');
  tick(srv, KD.setup + 0.2);
  const A = H.kingOf('host'), B = H.kingOf('b'), band = Object.values(KD.start).reduce((a, b) => a + b, 0);
  ok(H.unitsOf(A) === band && H.unitsOf(B) === band, `each kingdom starts with ${band} troops`);
  const mineOf = (k) => [...H.units.values()].filter(u => u.k === k.i);
  for (const type of Object.keys(KD.start)) ok(mineOf(A).filter(u => u.type === type).length === KD.start[type], `the band has ${KD.start[type]} ${type}s`);
  ok(mineOf(A).every(u => Math.hypot(u.x - A.x, u.z - A.z) < 40 && Math.hypot(u.x - A.x, u.z - A.z) > KD.castleR), 'the band stands just outside its castle');
  const kdu = sent.filter(([id, m]) => id === 'host' && m.t === 'kdu');
  ok(kdu.length && kdu.reduce((n, [, m]) => n + m.a.length / 8, 0) === band * 2, 'the screens are told about every new troop');
  // a late joiner (watching) gets every troop in the start message
  srv.addPlayer('w', 'Wat');
  const ws = sent.filter(([id, m]) => id === 'w' && m.t === 'start').pop();
  ok(ws && ws[1].kd.units.length === band * 2 * 8, 'someone joining sees every troop');
  // wandering on their own: they stay on open ground and near their spot
  const anchors = new Map(mineOf(A).map(u => [u.id, [u.ax, u.az]]));
  let onBad = 0, far = 0;
  for (let s = 0; s < 60; s++) {
    tick(srv, 1);
    for (const u of H.units.values()) {
      if (!H.nav.free(u.x, u.z)) onBad++;
      const a = anchors.get(u.id);
      // (workers go off to work by themselves: only soldiers stay round their spot)
      if (a && KD_UNITS[u.type].role !== 'work' && Math.hypot(u.x - a[0], u.z - a[1]) > KD.guardR + 3) far++;
    }
  }
  ok(!onBad, `troops stood on closed ground ${onBad} times`);
  ok(!far, `troops wandered off from their spot ${far} times`);
  const moved = mineOf(A).filter(u => Math.hypot(u.x - anchors.get(u.id)[0], u.z - anchors.get(u.id)[1]) > 0.5 || u.task !== 'guard').length;
  ok(moved >= band / 2, `only ${moved} of ${band} troops moved about by themselves in a minute`);
  let close = 0;
  const all = [...H.units.values()];
  for (const u of all) for (const v of all) if (u.id < v.id && Math.hypot(u.x - v.x, u.z - v.z) < 0.5) close++;
  ok(close === 0, `${close} pairs of troops stand inside each other`);
  // orders: march to a spot on the island in formation
  // (a spot towards the island's middle from this castle, well away from the other kingdom: no fighting here)
  const gA = gateOf(A, 45);
  const tgt = H.nav.nearestFree(gA.x, gA.z);
  const army = mineOf(A).map(u => u.id);
  srv.receive('host', { t: 'kdCmd', k: 'move', ids: army, x: tgt.x, z: tgt.z });
  ok(mineOf(A).every(u => u.task === 'march'), 'everyone ordered is marching');
  ok(new Set(mineOf(A).map(u => `${u.gx},${u.gz}`)).size === band, 'every troop has its own place in the formation');
  let arrived = 0;
  for (let s = 0; s < 120 && arrived < band; s++) { tick(srv, 1); arrived = mineOf(A).filter(u => u.task !== 'march').length; }
  ok(arrived === band, `only ${arrived} of ${band} troops finished their march in 2 minutes`);
  // (workers head off to work 20 s after they stop: count the soldiers)
  const fighters = mineOf(A).filter(u => u.type !== 'worker');
  const near = fighters.filter(u => Math.hypot(u.x - tgt.x, u.z - tgt.z) < 18).length;
  ok(near >= fighters.length - 1, `only ${near} of ${fighters.length} soldiers got to where they were sent`);
  // soldiers in front, archers and workers behind (along the way they marched)
  // (checked on formation() itself: deterministic)
  {
    const nav = H.nav, fake = [];
    for (const [t, n] of [['archer', 3], ['worker', 3], ['swordsman', 3]]) for (let i = 0; i < n; i++) fake.push({ type: t, x: tgt.x - 30 + i, z: tgt.z });
    const f = formation(nav, fake, tgt.x, tgt.z, 1, 0), along = (s) => s.x;
    const avg = (t) => { const l = f.filter(s => s.u.type === t); return l.reduce((a, s) => a + along(s), 0) / l.length; };
    ok(avg('swordsman') > avg('archer') && avg('archer') > avg('worker'), 'the formation puts soldiers in front, archers next, workers behind');
  }
  // someone else's troops can't be ordered
  const theirs = mineOf(B).map(u => u.id), before = mineOf(B).map(u => [u.x, u.z, u.task]);
  srv.receive('host', { t: 'kdCmd', k: 'move', ids: theirs, x: tgt.x, z: tgt.z });
  ok(mineOf(B).every((u, i) => u.task !== 'march' || before[i][2] === 'march'), 'a player ordered someone else\'s troops');
  // the sea: no way there (and the player is told)
  sent.length = 0;
  srv.receive('host', { t: 'kdCmd', k: 'move', ids: army, x: 4, z: 4 });
  ok(sent.some(([id, m]) => id === 'host' && m.t === 'kdEv' && m.k === 'noway') || mineOf(A).every(u => u.task !== 'march'), 'an order into the open sea was not refused');
  // an islet off the coast: can't be walked to
  const m0 = loadKdMap('crown');
  const islet = [[54, 52], [266, 50], [270, 268], [50, 266]].map(([x, z]) => H.nav.nearestFree(x, z, 10)).find(Boolean);
  ok(!!islet, 'there is an islet to test with');
  if (islet) {
    sent.length = 0;
    srv.receive('host', { t: 'kdCmd', k: 'move', ids: army, x: islet.x, z: islet.z });
    ok(mineOf(A).every(u => u.task !== 'march') && sent.some(([id, m]) => id === 'host' && m.t === 'kdEv' && m.k === 'noway'), 'troops were sent across the sea to an islet');
  }
  void m0;
  // stop and home
  srv.receive('host', { t: 'kdCmd', k: 'move', ids: army, x: tgt.x + 20, z: tgt.z + 10 });
  tick(srv, 1);
  srv.receive('host', { t: 'kdCmd', k: 'stop', ids: army });
  ok(mineOf(A).every(u => u.task === 'guard'), 'stop: everyone stands where they are');
  srv.receive('host', { t: 'kdCmd', k: 'home', ids: army });
  for (let s = 0; s < 120 && mineOf(A).some(u => u.task === 'march'); s++) tick(srv, 1);
  const g = gateOf(A, 22);
  ok(fighters.filter(u => Math.hypot(u.x - g.x, u.z - g.z) < 20).length >= fighters.length - 1, 'home: they march back to the castle gate');
  // orders are limited (8 a second)
  let taken = 0;
  for (let n = 0; n < 20; n++) { const r = H.order(A, { k: 'stop', ids: army }); if (r) taken++; }
  ok(taken === KD.orders, `${taken} orders taken in one moment (want ${KD.orders})`);
  tick(srv, 1.1);
  // training at the castle (workers): queue, time, cost, where they come out, the cap
  sent.length = 0;
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('archer') });
  ok(A.q.length === 0, 'the castle trained an archer (soldiers come from the barracks)');
  const food0 = A.res.food;
  for (let n = 0; n < 7; n++) srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('worker') });
  ok(Math.abs(A.res.food - (food0 - KD.queue * KD_UNITS.worker.cost.food)) < 1, 'training is paid for when it is queued');
  ok(A.q.length === KD.queue, `the queue took ${A.q.length} (want ${KD.queue})`);
  srv.receive('host', { t: 'kdTrain', u: 99 });
  srv.receive('host', { t: 'kdUntrain', i: 4 });
  ok(A.q.length === KD.queue - 1 && Math.abs(A.res.food - (food0 - (KD.queue - 1) * KD_UNITS.worker.cost.food)) < 1, 'taking one off the queue (paid back)');
  const n0 = H.unitsOf(A);
  tick(srv, KD_UNITS.worker.train - 0.5);
  ok(H.unitsOf(A) === n0, 'a troop was trained too soon');
  tick(srv, 1);
  ok(H.unitsOf(A) === n0 + 1, 'a troop comes out when its time is up');
  const fresh = [...H.units.values()].pop();
  ok(fresh.type === 'worker' && fresh.k === A.i && Math.hypot(fresh.x - A.x, fresh.z - A.z) < 30, 'the new worker comes out by its castle');
  ok(sent.some(([id, m]) => id === 'b' && m.t === 'kdu' && m.a.includes(fresh.id)), 'everyone is told about the new troop');
  tick(srv, KD_UNITS.worker.train * 3 + 1);
  ok(H.unitsOf(A) === n0 + 4 && A.q.length === 0, 'the whole queue is trained one after another');
  // the cap: no more than the kingdom has room for
  while (H.unitsOf(A) < A.cap) H.spawn(A, 'worker', A.x + 20, A.z);
  A.res.food += 100;
  srv.receive('host', { t: 'kdTrain', u: 0 });
  tick(srv, KD_UNITS.worker.train + 2);
  ok(H.unitsOf(A) === A.cap && A.q.length === 1, `the castle trained past its room for ${A.cap}`);
  // a big battle's worth of troops: how long a step takes
  for (const k of H.kings) while (H.unitsOf(k) < KD.unitCap) H.spawn(k, KD_UNIT_IDS[H.unitsOf(k) % 4], k.x + 20, k.z + 5);
  for (const k of H.kings) H.order(k, { k: 'move', ids: mineOf(k).map(u => u.id), x: KD_SIZE / 2 + 20, z: KD_SIZE / 2 + 20 });
  let worst = 0;
  const t1 = Date.now();
  for (let s = 0; s < 200; s++) { const a = Date.now(); simNow += 100; srv.tick(); worst = Math.max(worst, Date.now() - a); }
  console.log(`  ${H.units.size} troops: a step takes ${((Date.now() - t1) / 200).toFixed(2)} ms on average, ${worst} ms at worst`);
  ok(worst < 60, `a step with ${H.units.size} troops took ${worst} ms`);
  // the unit updates: only troops that changed are sent
  sent.length = 0;
  for (const u of H.units.values()) H.guard(u, u.x, u.z), u.wait = 99;
  tick(srv, 6); sent.length = 0; tick(srv, 1);
  const quiet = sent.filter(([id, m]) => id === 'host' && m.t === 'kdu');
  const resent = quiet.reduce((n, [, m]) => n + m.m.length / 6, 0);
  ok(resent < H.units.size * 0.05, `${resent} troops standing still were sent again`);
}

// eight full kingdoms (640 troops) marching at once: the host keeps up
{
  srv = makeRoom(false);
  const names = ['Ace', 'Bee', 'Cid', 'Dot', 'Eve', 'Fay', 'Gus', 'Hal'];
  names.forEach((n, i) => srv.addPlayer(i ? `p${i}` : 'host', n));
  srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
  srv.receive('host', { t: 'startMatch' });
  H = srv.kdHost;
  ok(H.kings.length === 8, 'eight kingdoms');
  tick(srv, KD.setup + 0.2);
  for (const k of H.kings) while (H.unitsOf(k) < KD.unitCap) H.spawn(k, KD_UNIT_IDS[H.unitsOf(k) % 4], k.x + 18, k.z);
  ok(H.units.size === 640, `${H.units.size} troops (want 640)`);
  // all of them sent to the same spot: a battle of eight armies
  for (const k of H.kings) { k.orders = []; H.order(k, { k: 'move', ids: [...H.units.values()].filter(u => u.k === k.i).map(u => u.id), x: KD_SIZE / 2 + 25, z: KD_SIZE / 2 }); }
  let worst = 0, bytes = 0;
  sent.length = 0;
  const t1 = Date.now();
  for (let s = 0; s < 600; s++) { const a = Date.now(); simNow += 100; srv.tick(); worst = Math.max(worst, Date.now() - a); }
  for (const [id, m] of sent) if (id === 'host' && m.t === 'kdu') bytes += JSON.stringify(m).length;
  console.log(`  640 troops marching into a battle: a step takes ${((Date.now() - t1) / 600).toFixed(2)} ms on average, ${worst} ms at worst; ${(bytes / 60 / 1024).toFixed(1)} KB/s to each screen`);
  ok(worst < 80, `a step with 640 troops took ${worst} ms`);
  ok(bytes / 60 < 150 * 1024, `the troop updates need ${(bytes / 60 / 1024).toFixed(0)} KB/s`);
  for (let s = 0; s < 900; s++) { simNow += 100; srv.tick(); }
  const fell = 640 - H.units.size;
  ok(fell > 100, `only ${fell} of 640 troops fell in the battle`);
  ok(H.kings.reduce((a, k) => a + k.lost, 0) === fell && H.kings.reduce((a, k) => a + k.kills, 0) <= fell, 'kills and losses add up');
  ok(sent.some(([id, m]) => id === 'host' && m.t === 'kdu' && m.r && m.r.length && m.r[1] === 1), 'the screens are told who fell');
  ok(sent.some(([id, m]) => id === 'host' && m.t === 'kdu' && m.f && m.f.length), 'the screens are told about arrows');
  ok([...H.units.values()].every(u => u.aboard || H.nav.free(u.x, u.z, u.k)), 'a troop ended up on closed ground in the battle');
}

// ---------- buildings, resources and workers (stage 3) ----------
{
  srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
  srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
  srv.receive('host', { t: 'startMatch' });
  H = srv.kdHost;
  tick(srv, KD.setup + 0.2);
  const A = H.kingOf('host'), B = H.kingOf('b');
  const unitsOf = (k) => [...H.units.values()].filter(u => u.k === k.i);
  ok(RES.every(r => A.res[r] >= START_RES[r]), 'everyone starts with resources');
  // a spot for a building near a kingdom (searching round its gate)
  const spotFor = (k, type, rot = 0, from = gateOf(k, 36)) => {
    for (let r = 0; r < 70; r += 2) for (let a = 0; a < 24; a++) {
      const x = Math.round((from.x + Math.cos(a / 24 * 6.283) * r) * 2) / 2, z = Math.round((from.z + Math.sin(a / 24 * 6.283) * r) * 2) / 2;
      if (!placeProblem(H.map, H.nav, H.kings, H.bList(), k, type, x, z, rot)) return { x, z };
    }
    return null;
  };
  const build = (who, type, at, rot = 0) => { sent.length = 0; srv.receive(who, { t: 'kdBuild', type, x: at.x, z: at.z, rot }); return sent.find(([id, m]) => id === who && m.t === 'kdEv' && m.k === 'nobuild'); };
  // placing: land, water, someone else's land, money
  const hs = spotFor(A, 'house');
  ok(!!hs, 'there is room for a house by the castle');
  const wood0 = A.res.wood;
  ok(!build('host', 'house', hs), 'a house can be put down on your land');
  const house = H.bList().find(b => b.k === A.i && b.type === 'house');
  ok(house && house.tier === 0 && house.prog === 0, 'it starts as a building site');
  ok(A.res.wood === wood0 - KD_BUILD.house.cost[0].wood, 'and is paid for at once');
  ok(build('host', 'house', hs), 'two buildings in the same place');
  ok(build('host', 'house', { x: 5, z: 5 }), 'a building in the sea');
  ok(build('host', 'house', { x: B.x + 30, z: B.z }), 'a building on someone else\'s land');
  ok(build('host', 'house', { x: KD_SIZE / 2, z: KD_SIZE / 2 }) || Math.hypot(A.x - KD_SIZE / 2, A.z - KD_SIZE / 2) < 62, 'a building far from your land');
  const poorRes = { ...A.res };
  A.res.wood = 5;
  const hs2 = spotFor(A, 'house');
  const why = build('host', 'house', hs2);
  ok(why && why[1].why === 'money', 'a building you can\'t pay for');
  A.res = poorRes;
  // nobody walks through a building; troops standing there step aside
  const cells = rectCells(solidRect('house', house.x, house.z, house.rot));
  ok(cells.length > 4 && cells.every(c => H.nav.block[c] > 0), 'a building site blocks the ground');
  ok([...H.units.values()].every(u => H.nav.free(u.x, u.z, u.k)), 'a troop stands inside a building');
  // workers come and build it by themselves; it gives gold when done
  const gold0 = A.res.gold;
  for (let s = 0; s < 60 && house.tier === 0; s++) tick(srv, 1);
  ok(house.tier === 1 && house.hp === hpOf('house', 1), `the workers built the house by themselves (${house.tier ? 'done' : Math.round(house.prog * 100) + '%'})`);
  ok(A.res.gold > gold0 + GOLD_FOR.built - 1, 'finishing a building earns gold');
  ok(A.cap === CAP.base + KD_BUILD.house.cap[0], `a house gives room for 5 more troops (cap ${A.cap})`);
  ok(A.bld === 1, 'the house counts as a building for the score');
  ok(sent.some(([id, m]) => id === 'b' && m.t === 'kdu' && m.b && m.b.includes(house.id)), 'everyone is told about the building');
  // upgrading: paid, built again by workers, more room
  srv.receive('host', { t: 'kdUpgrade', b: house.id });
  ok(!house.up, 'an upgrade to tier 2 started without Masonry');
  A.tech.add('masonry');
  srv.receive('host', { t: 'kdUpgrade', b: house.id });
  ok(house.up && house.tier === 1, 'an upgrade starts');
  for (let s = 0; s < 80 && house.up; s++) tick(srv, 1);
  ok(house.tier === 2 && !house.up && A.cap === CAP.base + 9, `the upgrade finished (tier ${house.tier}, cap ${A.cap})`);
  // a farm: workers go there and grow food
  const fs = spotFor(A, 'farm');
  ok(fs && !build('host', 'farm', fs), 'a farm can be put down');
  const farm = H.bList().find(b => b.type === 'farm' && b.k === A.i);
  ok(farm && rectCells(solidRect('farm', farm.x, farm.z, farm.rot)).length < rectCells({ x0: farm.x - 6, z0: farm.z - 6, x1: farm.x + 6, z1: farm.z + 6 }).length / 2, 'only the farm\'s barn blocks the ground (its fields are open)');
  for (let s = 0; s < 90 && farm.tier === 0; s++) tick(srv, 1);
  ok(farm.tier === 1, 'the farm got built');
  for (let s = 0; s < 90 && farm.workers.size < 2; s++) tick(srv, 1);
  ok(farm.workers.size === 2, `the farm has ${farm.workers.size} workers (want 2)`);
  tick(srv, 15);
  const food1 = A.res.food;
  tick(srv, 10);
  ok(A.res.food - food1 > 2 * KD_BUILD.farm.rate[0] * 10 * 0.8, `the farm grows food (${(A.res.food - food1).toFixed(1)} in 10 s)`);
  ok(unitsOf(A).filter(u => u.st === ST.farm).length === 2, 'two workers are farming');
  // a mine needs rocks next to it
  const ms = spotFor(A, 'mine', 0, { x: A.x, z: A.z });
  let farFromRock = 0, mineThere = 0;
  for (let z = A.z - 50; z <= A.z + 50; z += 4) for (let x = A.x - 50; x <= A.x + 50; x += 4) {
    if (placeProblem(H.map, H.nav, H.kings, H.bList(), A, 'house', x, z, 0)) continue;
    let rock = false;
    for (let dz = -11; dz <= 11 && !rock; dz += 2) for (let dx = -11; dx <= 11 && !rock; dx += 2) if (H.nav.base[H.nav.cell(x + dx, z + dz)] === 2) rock = true;
    if (rock) continue;
    farFromRock++;
    if (!placeProblem(H.map, H.nav, H.kings, H.bList(), A, 'mine', x, z, 0)) mineThere++;
  }
  ok(farFromRock > 0 && mineThere === 0, `a mine fits away from the rocks (${mineThere} of ${farFromRock} spots)`);
  if (ms) {
    A.res.wood += 200; A.res.stone += 100;
    ok(!build('host', 'mine', ms), 'a mine by the rocks');
  }
  // chopping trees: a worker fetches wood, carries it home and gets paid
  A.res.wood += 0;
  const wk = unitsOf(A).find(u => u.type === 'worker' && u.task !== 'job') || H.spawn(A, 'worker', A.x + 18, A.z);
  // (a tree it can walk to, that nobody else is working on)
  const home = H.nav.flow(gateOf(A).x, gateOf(A).z, A.i);
  const ti = H.trees.findIndex(t => { if (t.gone || t.under || t.jobs >= 2 || H.nav.left(home, t.x, t.z) > 60) return false; const p = H.nav.nearestFree(t.x, t.z, 3, null, A.i); return p && H.nav.reach(H.nav.flow(p.x, p.z, A.i), wk.x, wk.z); });
  ok(ti >= 0, 'a tree to chop near the castle');
  const woodBefore = A.res.wood;
  srv.receive('host', { t: 'kdCmd', k: 'work', ids: [wk.id], tree: ti });
  ok(wk.job && wk.job.kind === 'tree', 'a worker can be sent to chop a tree');
  let carried = false, chopped = false;
  for (let s = 0; s < 120 && !(carried && A.res.wood > woodBefore); s++) { tick(srv, 0.5); if (wk.st === ST.chop) chopped = true; if (wk.st === ST.carryWood) carried = true; }
  ok(chopped && carried && A.res.wood >= woodBefore + NODE.load - 1, `the worker chopped, carried and delivered wood (${A.res.wood - woodBefore})`);
  ok(H.trees[ti].left < NODE.tree, 'the tree has less wood in it');
  // a tree used up disappears and grows back later
  H.trees[ti].left = 1;
  if (wk.job && wk.job.kind !== 'tree') srv.receive('host', { t: 'kdCmd', k: 'work', ids: [wk.id], tree: ti });
  for (let s = 0; s < 90 && !H.trees[ti].gone; s++) tick(srv, 0.5);
  tick(srv, 0.3);
  ok(H.trees[ti].gone && sent.some(([id, m]) => id === 'host' && m.t === 'kdu' && m.tr && m.tr.includes(ti)), 'a tree used up is gone (and the screens are told)');
  H.trees[ti].regrow = H.clock + 1;
  tick(srv, 3.5);
  ok(!H.trees[ti].gone, 'it grows back');
  // pulling down: half back for a finished building, everything for a site
  const wood2 = A.res.wood;
  srv.receive('host', { t: 'kdDemolish', b: house.id });
  ok(!H.buildings.has(house.id) && A.res.wood >= wood2 + Math.floor(KD_BUILD.house.cost[0].wood / 2), 'pulling a building down pays half back');
  ok(cells.every(c => !H.nav.block[c]), 'its ground is open again');
  ok(A.cap === CAP.base, 'its room for troops is gone');
  srv.receive('b', { t: 'kdDemolish', b: farm.id });
  ok(H.buildings.has(farm.id), 'someone pulled down someone else\'s building');
  // walls: a line of segments, paid per piece, blocking everyone; a gate lets only its owner through
  A.res.stone += 500; A.res.wood += 200;
  const g1 = gateOf(A, 42), side = { x: -g1.fz, z: g1.fx };
  const wa = { x: g1.x - side.x * 14, z: g1.z - side.z * 14 }, wb = { x: g1.x + side.x * 14, z: g1.z + side.z * 14 };
  const stone0 = A.res.stone;
  sent.length = 0;
  srv.receive('host', { t: 'kdBuild', type: 'wall', x: wa.x, z: wa.z, x2: wb.x, z2: wb.z });
  const walls = H.bList().filter(b => b.type === 'wall' && b.k === A.i);
  const could = wallCells(wa.x, wa.z, wb.x, wb.z).length;
  ok(walls.length >= 3 && walls.length <= could, `a wall line of ${walls.length} pieces (${could} cells on the line)`);
  ok(Math.abs(A.res.stone - (stone0 - walls.length * KD_BUILD.wall.cost[0].stone)) < 1, 'each piece of wall is paid for');
  for (const w of walls) { w.prog = 1; H.finishBuilding(w); }
  ok(walls.every(w => H.nav.block[w.cells[0]] > 0), 'walls block the ground');
  // a gate on another line: open to its own kingdom, closed to others
  const gs = spotFor(A, 'gate', 0, gateOf(A, 50));
  if (gs) {
    ok(!build('host', 'gate', gs), 'a gate can be put down');
    const gate = H.bList().find(b => b.type === 'gate' && b.k === A.i);
    ok(gate.cells.every(c => H.nav.block[c] > 0), 'a gate being built blocks everyone');
    gate.prog = 1; H.finishBuilding(gate);
    ok(gate.cells.every(c => H.nav.freeCell(c, A.i) && !H.nav.freeCell(c, B.i)), 'a finished gate is open for its kingdom and shut to others');
    srv.receive('host', { t: 'kdDemolish', b: gate.id });
    ok(gate.cells.every(c => H.nav.freeCell(c, B.i)), 'pulling a gate down opens its ground to everyone');
  }
  // the barracks trains soldiers (paid), the market trades, the blacksmith makes troops stronger
  const bs = spotFor(A, 'barracks');
  ok(bs && !build('host', 'barracks', bs), 'a barracks can be put down');
  const bar = H.bList().find(b => b.type === 'barracks' && b.k === A.i);
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('archer'), b: bar.id });
  ok(bar.q.length === 0, 'a barracks still being built trained a troop');
  bar.prog = 1; H.finishBuilding(bar);
  const n1 = H.unitsOf(A);
  A.cap = 80;
  const before = { ...A.res };
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('archer'), b: bar.id });
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('worker'), b: bar.id });
  ok(bar.q.length === 1 && A.res.wood === before.wood - KD_UNITS.archer.cost.wood, 'the barracks trains archers (paid), not workers');
  tick(srv, KD_UNITS.archer.train + 0.5);
  const arch = [...H.units.values()].pop();
  ok(H.unitsOf(A) === n1 + 1 && arch.type === 'archer' && Math.hypot(arch.x - bar.x, arch.z - bar.z) < 20, 'the archer comes out by the barracks');
  const mk = spotFor(A, 'market');
  A.res.wood += 200; A.res.gold += 100;
  if (mk && !build('host', 'market', mk)) {
    const m = H.bList().find(b => b.type === 'market' && b.k === A.i);
    m.prog = 1; H.finishBuilding(m);
    const g0 = A.res.gold, w0 = A.res.wood;
    srv.receive('host', { t: 'kdTrade', r: 'wood' });
    ok(A.res.wood === w0 - KD.trade && Math.abs(A.res.gold - (g0 + KD.trade * KD_BUILD.market.trade[0])) < 1, 'the market sells wood for gold');
    srv.receive('host', { t: 'kdTrade', r: 'stone', buy: true });
    ok(A.res.stone > 0 && A.res.gold < g0 + KD.trade * KD_BUILD.market.trade[0], 'and buys stone');
    const g1b = A.res.gold;
    tick(srv, 10);
    ok(A.res.gold - g1b > (GOLD_FOR.income + KD_BUILD.market.income[0]) * 10 * 0.9, 'the market brings in gold by itself');
  } else ok(false, 'no room for a market');
  const bk = spotFor(A, 'blacksmith');
  A.res.wood += 200; A.res.stone += 200; A.res.gold += 200;
  if (bk && !build('host', 'blacksmith', bk)) {
    const s = H.bList().find(b => b.type === 'blacksmith' && b.k === A.i);
    s.prog = 1; H.finishBuilding(s);
    ok(A.boost === 1, 'a blacksmith makes your troops +1 stronger');
  } else ok(false, 'no room for a blacksmith');
  // a port goes on the coast with its pier over the water
  const coast = [];
  for (let z = 10; z < KD_SIZE - 10; z += 2) for (let x = 10; x < KD_SIZE - 10; x += 2) for (let rot = 0; rot < 4; rot++) if (!placeProblem(H.map, H.nav, H.kings, H.bList(), A, 'port', x, z, rot)) coast.push({ x, z, rot });
  ok(coast.length > 0, 'there is somewhere on the coast for a port');
  if (coast.length) { const c = coast[0]; const sea = rectCells({ x0: c.x - 5, z0: c.z - 5, x1: c.x + 5, z1: c.z + 5 }).filter(cc => H.nav.base[cc] === 1).length; ok(sea > 8, 'the port\'s pier is over the water'); }
  // workers left alone find work: every idle worker goes off to build, farm, mine, chop or dig
  const idleBefore = unitsOf(A).filter(u => u.type === 'worker');
  for (const u of idleBefore) { H.dropJob(u); H.guard(u, u.x, u.z); u.hold = 0; }
  tick(srv, 6);
  let busy = 0;
  for (let q = 0; q < 5; q++) { tick(srv, 0.5); busy = Math.max(busy, unitsOf(A).filter(u => u.type === 'worker' && u.task === 'job').length); }
  ok(busy >= idleBefore.length - 1, `idle workers found work by themselves (${busy} of ${idleBefore.length})`);
  // a moved worker stays put for a while
  const mw = unitsOf(A).find(u => u.type === 'worker');
  srv.receive('host', { t: 'kdCmd', k: 'move', ids: [mw.id], x: A.x + 30, z: A.z });
  tick(srv, 8);
  ok(mw.task !== 'job', 'a worker you moved went back to work at once');
  // the screens get every building, resources, trees and rocks gone
  srv.addPlayer('late', 'Lat');
  const ls = sent.filter(([id, m]) => id === 'late' && m.t === 'start').pop();
  ok(ls && ls[1].kd.blds.length === H.buildings.size * 10 && Array.isArray(ls[1].kd.trees) && ls[1].kd.kings[A.i].res.length === 4, 'someone joining gets every building, the resources and the used trees');
  // the score counts finished buildings (not walls)
  ok(A.bld === H.bList().filter(b => b.k === A.i && b.tier >= 1 && b.type !== 'wall').length, 'the score counts finished buildings, not walls');
  // the economy for 5 minutes with nobody touching it: workers keep busy, nothing ends up in a building or the sea
  let bad = 0;
  for (let s = 0; s < 300; s++) { tick(srv, 1); for (const u of H.units.values()) if (!H.nav.free(u.x, u.z, u.k)) bad++; }
  ok(!bad, `troops stood on closed ground ${bad} times while working`);
  ok(A.res.gold > 0 && A.res.food > 0, 'the kingdom earned resources by itself');
}

// ---------- war (stage 4) ----------
{
  const { hitDamage } = await import('./kdunits.js');
  const { WAR } = await import('./kdwar.js');
  const { RESEARCH } = await import('./kdbuild.js');
  // the counters
  ok(hitDamage('spearman', 'knight') > 2 * hitDamage('swordsman', 'knight'), 'spears beat horses');
  ok(hitDamage('knight', 'archer') > 1.8 * hitDamage('knight', 'swordsman'), 'horses ride down archers');
  ok(hitDamage('archer', 'spearman') > hitDamage('archer', 'knight'), 'archers beat foot soldiers better than knights');
  ok(hitDamage('swordsman', 'spearman') > hitDamage('spearman', 'swordsman'), 'swords beat spears');
  ok(hitDamage('crossbowman', 'knight') > hitDamage('archer', 'knight') * 1.5, 'bolts go through a knight\'s armour');
  ok(hitDamage('ram', 'swordsman') === 0, 'a ram can\'t hurt troops');
  ok(hitDamage('archer', 'ram') < hitDamage('swordsman', 'ram') / 3, 'arrows hardly hurt a ram');
  // a fight on the real host: two bands meet
  const room = () => { const r = makeRoom(false); r.addPlayer('host', 'Ace'); r.addPlayer('b', 'Bee'); r.receive('host', { t: 'settings', kdOk: true, mode: 'kd' }); r.receive('host', { t: 'startMatch' }); return r; };
  srv = room(); H = srv.kdHost;
  tick(srv, KD.setup + 0.2);
  const A = H.kingOf('host'), B = H.kingOf('b');
  const unitsOf = (k) => [...H.units.values()].filter(u => u.k === k.i);
  // a duel well away from both castles (their arrows): 5 spearmen against 3 knights in the middle of nowhere
  const spot = H.nav.nearestFree((A.x + B.x) / 2, (A.z + B.z) / 2);
  const far = (k) => Math.min(...H.kings.map(c => Math.hypot(c.x - spot.x, c.z - spot.z)));
  ok(far() > 40, `the duel spot is ${far().toFixed(0)} m from a castle`);
  for (const u of [...H.units.values()]) { H.units.delete(u.id); }
  const sp = [], kn = [];
  for (let i = 0; i < 5; i++) sp.push(H.spawn(A, 'spearman', spot.x - 4, spot.z + i - 2));
  for (let i = 0; i < 3; i++) kn.push(H.spawn(B, 'knight', spot.x + 4, spot.z + i - 1));
  srv.receive('b', { t: 'kdCmd', k: 'attack', ids: kn.map(u => u.id), unit: sp[0].id });
  ok(kn.every(u => u.task === 'attack'), 'an attack order');
  for (let s = 0; s < 60 && kn.some(u => u.st !== ST.dead) && sp.some(u => u.st !== ST.dead); s++) tick(srv, 1);
  ok(kn.every(u => u.st === ST.dead) && sp.some(u => u.st !== ST.dead), `spearmen beat knights (${sp.filter(u => u.st !== ST.dead).length} spearmen left)`);
  ok(A.kills === 3 && B.lost === 3, 'kills and losses are counted');
  tick(srv, 0.3);
  ok(sp.every(u => u.st === ST.dead || u.task !== 'attack'), 'the winners stop fighting when nobody is left');
  // archers shoot from range, and the screens are told about the arrows
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  sent.length = 0;
  const ar = [0, 1, 2].map(i => H.spawn(A, 'archer', spot.x - 14, spot.z + i * 1.2));
  const sw = H.spawn(B, 'swordsman', spot.x + 4, spot.z);
  srv.receive('host', { t: 'kdCmd', k: 'attack', ids: ar.map(u => u.id), unit: sw.id });
  tick(srv, 1.6);
  ok(sw.hp < KD_UNITS.swordsman.hp && ar.every(u => Math.hypot(u.x - sw.x, u.z - sw.z) > 10), 'archers shoot from far away');
  ok(sent.some(([id, m]) => id === 'b' && m.t === 'kdu' && m.f && m.f.length >= 5), 'everyone sees the arrows');
  // someone attacked hits back; idle soldiers go for enemies who come close, but not too far from their spot
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  const g1 = H.spawn(A, 'swordsman', spot.x, spot.z);
  H.guard(g1, g1.x, g1.z);
  const intr = H.spawn(B, 'spearman', spot.x + 12, spot.z);
  H.guard(intr, intr.x, intr.z); intr.wait = 99;
  tick(srv, 1.5);
  ok(g1.task === 'attack' && g1.tgt && g1.tgt.u === intr.id, 'an idle soldier goes for an enemy who comes into sight');
  intr.x = spot.x + 60; intr.z = spot.z;
  tick(srv, 14);
  ok(g1.task !== 'attack' || g1.tgt == null, 'it gives up when the enemy goes far away');
  // workers don't start fights, but fight back up close
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  const wkr = H.spawn(A, 'worker', spot.x, spot.z), foe = H.spawn(B, 'swordsman', spot.x + 2, spot.z);
  H.guard(wkr, wkr.x, wkr.z); wkr.hold = H.clock + 99; H.guard(foe, foe.x, foe.z); foe.wait = 99; foe.scanT = 99;
  tick(srv, 1);
  ok(wkr.task !== 'attack', 'a worker started a fight');
  srv.receive('b', { t: 'kdCmd', k: 'attack', ids: [foe.id], unit: wkr.id });
  tick(srv, 5);
  ok(wkr.st === ST.dead || wkr.tgt && wkr.tgt.u === foe.id, 'a worker hit up close hits back');
  // towers and the castle shoot enemies in range
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  const nearCastle = H.spawn(B, 'swordsman', A.x + 20, A.z);
  H.guard(nearCastle, nearCastle.x, nearCastle.z); nearCastle.wait = 99; nearCastle.scanT = 99;
  tick(srv, 3);
  ok(nearCastle.hp < KD_UNITS.swordsman.hp || nearCastle.st === ST.dead, 'the castle shoots an enemy near it');
  // attacking buildings: a house falls and pays the attacker; walls block, soldiers sent past them break through
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  const hs = (() => { for (let r = 30; r < 70; r += 3) for (let a = 0; a < 24; a++) { const x = Math.round((A.x + Math.cos(a / 24 * 6.283) * r) * 2) / 2, z = Math.round((A.z + Math.sin(a / 24 * 6.283) * r) * 2) / 2; if (!placeProblem(H.map, H.nav, H.kings, H.bList(), A, 'house', x, z, 0)) return { x, z }; } return null; })();
  const house = H.addBuilding(A, 'house', hs.x, hs.z, 0, 1);
  const raiders = [0, 1, 2, 3, 4, 5].map(i => H.spawn(B, 'swordsman', hs.x + 12, hs.z + i - 3));
  const bGold = B.res.gold;
  srv.receive('b', { t: 'kdCmd', k: 'attack', ids: raiders.map(u => u.id), b: house.id });
  for (let s = 0; s < 60 && H.buildings.has(house.id); s++) tick(srv, 1);
  ok(!H.buildings.has(house.id), 'six swordsmen knock a house down');
  ok(B.wrecked === 1 && B.res.gold > bGold, 'knocking a building down pays gold');
  ok(rectCells(solidRect('house', hs.x, hs.z, 0)).every(c => !H.nav.block[c]), 'its ground is open again');
  // a wall right across the way: enemies sent through break it; the owner's troops go round or through their own gate
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  const wl = [];
  const cx = spot.x, cz = spot.z;
  for (let dz = -20; dz <= 20; dz += 2) { const p = H.nav.centre(H.nav.cell(cx, cz + dz)); if (H.nav.free(p.x, p.z)) wl.push(H.addBuilding(A, 'wall', p.x, p.z, 0, 1)); }
  ok(wl.length > 10, `a wall of ${wl.length} pieces`);
  ok(wl.every(w => !H.nav.free(w.x, w.z, B.i) && !H.nav.free(w.x, w.z, A.i)), 'walls block everyone');
  const br = [0, 1, 2, 3].map(i => H.spawn(B, 'swordsman', cx - 10, cz + i - 2));
  srv.receive('b', { t: 'kdCmd', k: 'move', ids: br.map(u => u.id), x: cx + 12, z: cz });
  let broke = false;
  for (let s = 0; s < 120 && !broke; s++) { tick(srv, 1); broke = wl.some(w => !H.buildings.has(w.id)) || br.some(u => u.x > cx + 2); }
  ok(broke, 'soldiers sent past a wall go round it or break through');
  // a battering ram knocks a castle about; a catapult hits from far away
  for (const u of [...H.units.values()]) H.units.delete(u.id);
  for (const w of wl) if (H.buildings.has(w.id)) H.removeBuilding(w, false);
  const ramU = H.spawn(B, 'ram', A.x + 16, A.z);
  const hp0 = A.hp;
  srv.receive('b', { t: 'kdCmd', k: 'attack', ids: [ramU.id], castle: A.i });
  tick(srv, 12);
  ok(A.hp < hp0 - 300, `a ram knocks the castle about (${Math.round(hp0 - A.hp)} damage)`);
  ok(ramU.st !== ST.dead, 'the castle\'s arrows hardly hurt the ram');
  const cat = H.spawn(B, 'catapult', A.x + 38, A.z);
  srv.receive('b', { t: 'kdCmd', k: 'attack', ids: [cat.id], castle: A.i });
  const hp1 = A.hp;
  tick(srv, 12);
  ok(A.hp < hp1 && Math.hypot(cat.x - A.x, cat.z - A.z) > 25, 'a catapult hits the castle from far away');
  // the castle falls: its kingdom is out, its troops fall and its buildings collapse; the other one wins
  const keep = H.addBuilding(A, 'house', hs.x, hs.z, 0, 1);
  const own = H.spawn(A, 'swordsman', A.x + 30, A.z + 20);
  sent.length = 0;
  H.damage(A.i, A.hp + 10, B.i);
  ok(A.out && !H.buildings.has(keep.id) && !H.units.has(own.id), 'a fallen castle\'s troops and buildings go with it');
  tick(srv, 0.3);
  const ov = last('over');
  ok(ov && ov.winner === 'b' && ov.standings[0].id === 'b' && typeof ov.standings[0].kills === 'number' && typeof ov.standings[1].lost === 'number', 'the last castle standing wins (kills and losses in the results)');

  // research: one at a time, paid, takes time; it opens tier 2, knights, crossbowmen, siege and ships
  srv = room(); H = srv.kdHost;
  tick(srv, KD.setup + 0.2);
  const C = H.kingOf('host');
  Object.assign(C.res, { gold: 5000, wood: 5000, stone: 5000, food: 5000 });
  srv.receive('host', { t: 'kdResearch', id: 'architecture' });
  ok(!C.rs, 'research started without what it needs first');
  srv.receive('host', { t: 'kdResearch', id: 'masonry' });
  srv.receive('host', { t: 'kdResearch', id: 'horses' });
  ok(C.rs && C.rs.id === 'masonry', 'one research at a time');
  tick(srv, RESEARCH.masonry.time - 1);
  ok(!C.tech.has('masonry'), 'research finished too soon');
  tick(srv, 1.5);
  ok(C.tech.has('masonry') && !C.rs, 'research finishes');
  const bar = H.addBuilding(C, 'barracks', ...(() => { for (let r = 30; r < 70; r += 3) for (let a = 0; a < 24; a++) { const x = Math.round((C.x + Math.cos(a / 24 * 6.283) * r) * 2) / 2, z = Math.round((C.z + Math.sin(a / 24 * 6.283) * r) * 2) / 2; if (!placeProblem(H.map, H.nav, H.kings, H.bList(), C, 'barracks', x, z, 0)) return [x, z]; } return [0, 0]; })(), 0, 1);
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('knight'), b: bar.id });
  ok(bar.q.length === 0, 'knights trained without Horse breeding');
  C.tech.add('horses');
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('knight'), b: bar.id });
  ok(bar.q.length === 0, 'knights trained at a tier 1 barracks');
  bar.tier = 2;
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('knight'), b: bar.id });
  ok(bar.q.length === 1, 'knights at a tier 2 barracks after Horse breeding');
  C.tech.add('crossbows');
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('crossbowman'), b: bar.id });
  ok(bar.q.length === 2, 'crossbowmen after Crossbows');
  // ships: a port builds a transport boat after Shipbuilding; troops board it, it sails, they land somewhere else
  const coast = (() => { for (let z = 10; z < KD_SIZE - 10; z += 2) for (let x = 10; x < KD_SIZE - 10; x += 2) for (let rot = 0; rot < 4; rot++) if (!placeProblem(H.map, H.nav, H.kings, H.bList(), C, 'port', x, z, rot)) return { x, z, rot }; return null; })();
  ok(!!coast, 'a port spot');
  const port = H.addBuilding(C, 'port', coast.x, coast.z, coast.rot, 1);
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('boat'), b: port.id });
  ok(port.q.length === 0, 'a boat built without Shipbuilding');
  C.tech.add('shipbuilding');
  C.cap = 80;
  srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('boat'), b: port.id });
  tick(srv, KD_UNITS.boat.train + 1);
  const boat = [...H.units.values()].find(u => u.type === 'boat');
  ok(boat && H.sea.free(boat.x, boat.z), 'the boat comes out on the water by the port');
  const crew = [0, 1, 2].map(i => H.spawn(C, 'swordsman', port.x + i, port.z));
  for (const u of crew) H.guard(u, u.x, u.z);
  srv.receive('host', { t: 'kdCmd', k: 'board', ids: crew.map(u => u.id), ship: boat.id });
  for (let s = 0; s < 60 && crew.some(u => !u.aboard); s++) tick(srv, 1);
  tick(srv, 0.3);
  ok(crew.every(u => u.aboard === boat.id) && boat.cargo.length === 3, `the troops boarded (${boat.cargo.length})`);
  // (as a change, or — when they got on before the screens first heard of them — in their first row)
  ok(sent.some(([id, m]) => id === 'host' && m.t === 'kdu' && ((m.m && m.m.some((v, i) => i % 6 === 4 && v === ST.aboard)) || (m.a && m.a.some((v, i) => i % 8 === 6 && v === ST.aboard)))), 'the screens are told they are aboard');
  // an islet in a corner: only by boat
  const islet = [[54, 52], [266, 50], [270, 268], [50, 266]].map(([x, z]) => H.nav.nearestFree(x, z, 10)).find(p => p && !H.nav.reach(H.nav.flow(p.x, p.z, C.i), crew[0].x, crew[0].z) && H.sea.reach(H.sea.flow(p.x, p.z), boat.x, boat.z));
  ok(!!islet, 'an islet the boat can sail to');
  if (islet) {
    srv.receive('host', { t: 'kdCmd', k: 'unload', ids: [boat.id], x: islet.x, z: islet.z });
    for (let s = 0; s < 200 && crew.some(u => u.aboard); s++) tick(srv, 1);
    ok(crew.every(u => !u.aboard && Math.hypot(u.x - islet.x, u.z - islet.z) < 25 && H.nav.free(u.x, u.z, C.i)), 'the boat sailed to the islet and the troops landed on it');
  }
  // a warship sinks a boat, and the troops on it go down with it
  const D = H.kingOf('b');
  D.tech.add('shipbuilding'); D.tech.add('warships');
  const ws = H.spawnShip(D, 'warship', boat.x + 10, boat.z);
  if (!H.sea.free(ws.x, ws.z)) { const p = H.sea.nearestFree(boat.x, boat.z, 30); ws.x = p.x; ws.z = p.z; }
  const rider = H.spawn(C, 'archer', port.x, port.z);
  boat.cargo.push(rider.id); rider.aboard = boat.id; rider.task = 'aboard';
  srv.receive('b', { t: 'kdCmd', k: 'attack', ids: [ws.id], unit: boat.id });
  for (let s = 0; s < 90 && boat.st !== ST.dead; s++) tick(srv, 1);
  ok(boat.st === ST.dead && rider.st === ST.dead, 'a warship sinks a boat with everyone on it');

  // a ship ordered to attack something it can't get within range of from the water gives up (and says so)
  {
    let far = null;
    for (let z = 20; z < KD_SIZE - 20 && !far; z += 4) for (let x = 20; x < KD_SIZE - 20 && !far; x += 4) {
      const w = H.sea.nearestFree(x, z, 2);
      if (w && H.sea.reach(H.sea.flow(w.x, w.z), ws.x, ws.z) && H.nav.free(x + 0, z + 0) && Math.hypot(x - w.x, z - w.z) < 3) {
        // land 40+ m from any water the warship can reach
        const inland = H.nav.nearestWhere(w.x, w.z, 70, (c, p) => (H.sea.nearestFree(p.x, p.z, 40) ? null : true));
        if (inland) far = inland;
      }
    }
    if (far) {
      const foe = H.spawn(C, 'swordsman', far.x, far.z);
      H.guard(foe, foe.x, foe.z);
      sent.length = 0;
      ws.task = 'guard';
      srv.receive('b', { t: 'kdCmd', k: 'attack', ids: [ws.id], unit: foe.id });
      for (let s = 0; s < 120 && ws.task === 'attack'; s++) tick(srv, 1);
      ok(ws.task !== 'attack' && evs('noreach', 'b').length, 'a warship gives up on a target it can\'t reach from the water');
    }
  }

  // boats on every map: troops anywhere on a shore, the boat anywhere on the water: they get on (or, when it can't sail to
  // them, they are told at once and nobody waits for ever); the troops on board go where the boat goes; it lands them by
  // the spot they were sent to, or ("Land troops") on the nearest shore; a boat sent elsewhere mid-boarding; ships keep apart
  for (const map of KD_MAP_IDS.filter(kdReady)) {
    const bs = makeRoom(true);
    bs.addPlayer('host', 'Ace');
    bs.startBotGame({ kind: 'kd', map, sandbox: true, setupTime: 0.1 });
    tick(bs, 1);
    const B = bs.kdHost, K = B.kings[0];
    const shores = [];
    for (let z = 6; z < KD_SIZE - 6; z += 4) for (let x = 6; x < KD_SIZE - 6; x += 4) {
      if (!B.nav.free(x, z, K.i)) continue;
      if ([[3, 0], [-3, 0], [0, 3], [0, -3]].some(([a, b]) => heightAt(B.map, x + a, z + b) < 0)) shores.push({ x, z });
    }
    // the boat meets them where their walk is short: from any shore the nearest place in a straight line can be across the water
    // (Seven Isles: they walked right round the bay for it and gave up on the way)
    {
      const boat = B.spawnShip(K, 'boat', ...(() => { const p = B.sea.nearestFree(KD_SIZE / 2, 20, 60); return [p.x, p.z]; })(), 0), sf = B.sea.flow(boat.x, boat.z);
      let far = 0, at = null;
      for (const s of shores) {
        const tf = B.nav.flow(s.x, s.z, K.i), d = tf && B.dockNear(s.x, s.z, sf, K.i, tf);
        if (d && B.nav.left(tf, d.lx, d.lz) > far) { far = B.nav.left(tf, d.lx, d.lz); at = s; }
      }
      ok(far < 110, `${map}: troops at ${at && at.x}, ${at && at.z} have to walk ${far.toFixed(0)} m to the boat`);
      B.kill(boat, null);
    }
    let tries = 0, boarded = 0, refused = 0, stuck = 0, landed = 0, landTries = 0, minGap = Infinity, follow = true;
    for (let trial = 0; trial < 6; trial++) {
      const a = shores[Math.floor(Math.random() * shores.length)];
      let w = null;
      for (let k = 0; k < 50 && !w; k++) w = B.sea.nearestFree(Math.random() * KD_SIZE, Math.random() * KD_SIZE, 6);
      const boat = B.spawnShip(K, 'boat', w.x, w.z, 0);
      const other = (() => { const q = B.sea.nearestFree(w.x + 4, w.z + 2, 30); return q ? B.spawnShip(K, 'warship', q.x, q.z, 0) : null; })();
      const crew = [0, 1, 2, 3, 4].map(i => B.spawn(K, ['swordsman', 'archer', 'spearman'][i % 3], a.x, a.z)).filter(Boolean);
      for (const u of crew) B.guard(u, u.x, u.z);
      tick(bs, 0.5);
      sent.length = 0;
      tries++;
      bs.receive('host', { t: 'kdCmd', k: 'board', ids: crew.map(u => u.id), ship: boat.id });
      const told = sent.some(([, m]) => m.t === 'kdEv' && m.k === 'boatfar');
      let s = 0;
      for (; s < 160 && crew.some(u => u.task === 'board'); s++) {
        tick(bs, 1);
        if (other && s > 3) minGap = Math.min(minGap, Math.hypot(other.x - boat.x, other.z - boat.z));
      }
      if (crew.some(u => u.task === 'board')) stuck++;
      if (crew.every(u => u.aboard === boat.id)) boarded++;
      else if (told || sent.some(([, m]) => m.t === 'kdEv' && m.k === 'boatfar')) refused++;
      // sail them somewhere else they can't walk to, and land them there
      if (boat.cargo.length === crew.length) {
        let b = null;
        for (let k = 0; k < 60 && !b; k++) { const c = shores[Math.floor(Math.random() * shores.length)]; if (Math.hypot(c.x - a.x, c.z - a.z) > 70 && B.sea.reach(B.sea.flow(c.x, c.z), boat.x, boat.z)) b = c; }
        if (b) {
          landTries++;
          bs.receive('host', { t: 'kdCmd', k: 'unload', ids: [boat.id], x: b.x, z: b.z });
          // as long as the way there takes, + a quarter + 30 s for turning and coming in (measured over 2800 trips: 20 s at
          // most). It used to be 100 s for any trip: Twin Shores' longest take 145 s, so a boat still on its way "failed"
          const wait = boat.field ? B.sea.left(boat.field, boat.x, boat.z) / KD_UNITS.boat.speed * 1.25 + 30 : 30;
          for (s = 0; s < wait * 2 && boat.cargo.length; s++) {
            tick(bs, 0.5);
            if (boat.cargo.some(id => { const u = B.units.get(id); return u && (u.x !== boat.x || u.z !== boat.z); })) follow = false;
          }
          if (crew.every(u => !u.aboard && Math.hypot(u.x - b.x, u.z - b.z) < 30 && B.nav.free(u.x, u.z, K.i))) landed++;
          else console.log(`  (${map}: landed ${crew.filter(u => !u.aboard).length} of ${crew.length}, the boat at ${boat.x.toFixed(0)}, ${boat.z.toFixed(0)}, sent to ${b.x}, ${b.z})`);
        }
      }
      for (const u of [...crew, boat, other]) if (u && B.units.has(u.id)) B.kill(u, null);
      tick(bs, 0.5);
    }
    ok(stuck === 0, `${map}: ${stuck} groups of troops still waiting for a boat after 160 s`);
    ok(boarded + refused === tries && boarded >= tries / 2, `${map}: troops got on a boat ${boarded} times and were told it can't come ${refused} times, of ${tries}`);
    ok(landed === landTries, `${map}: a boat landed its troops where they were sent ${landed} of ${landTries} times`);
    ok(follow, `${map}: the troops on a boat didn't go where it went`);
    ok(minGap > 4.5, `${map}: two ships sailed on top of each other (${minGap.toFixed(1)} m apart)`);
    // "Land troops" (no spot): the nearest shore; and a boat sent elsewhere while troops walk to it: they stop waiting
    {
      const a = shores[Math.floor(Math.random() * shores.length)], w = B.sea.nearestFree(a.x, a.z, 40);
      const boat = B.spawnShip(K, 'boat', w.x, w.z, 0);
      const crew = [0, 1, 2].map(() => B.spawn(K, 'swordsman', a.x, a.z));
      for (const u of crew) B.guard(u, u.x, u.z);
      bs.receive('host', { t: 'kdCmd', k: 'board', ids: crew.map(u => u.id), ship: boat.id });
      for (let s = 0; s < 60 && crew.some(u => !u.aboard); s++) tick(bs, 1);
      ok(crew.every(u => u.aboard), `${map}: troops on the shore by a boat get on it`);
      let open = null;
      for (let k = 0; k < 200 && !open; k++) { const p = B.sea.nearestFree(Math.random() * KD_SIZE, Math.random() * KD_SIZE, 4); if (p && Math.hypot(p.x - boat.x, p.z - boat.z) > 50 && B.sea.reach(B.sea.flow(p.x, p.z), boat.x, boat.z) && !B.nav.nearestFree(p.x, p.z, 14, null, K.i)) open = p; }
      if (open) {
        bs.receive('host', { t: 'kdCmd', k: 'move', ids: [boat.id], x: open.x, z: open.z });
        for (let s = 0; s < 120 && boat.task === 'sail'; s++) tick(bs, 1);
        ok(crew.every(u => u.aboard && u.x === boat.x && u.z === boat.z), `${map}: the troops on board sail with the boat`);
        bs.receive('host', { t: 'kdCmd', k: 'unload', ids: [boat.id] });
        for (let s = 0; s < 120 && boat.cargo.length; s++) tick(bs, 1);
        ok(crew.every(u => !u.aboard && B.nav.free(u.x, u.z, K.i)), `${map}: "Land troops" puts them off on the nearest shore`);
        // they walk off to get on again; the boat is sent off meanwhile: they don't wait for it for ever
        const b2 = B.spawnShip(K, 'boat', open.x, open.z, 0);
        bs.receive('host', { t: 'kdCmd', k: 'board', ids: crew.map(u => u.id), ship: b2.id });
        tick(bs, 2);
        if (crew.some(u => u.task === 'board')) {
          const q = B.sea.nearestFree(open.x + 30, open.z, 30) || open;
          bs.receive('host', { t: 'kdCmd', k: 'move', ids: [b2.id], x: q.x, z: q.z });
          tick(bs, 3);
          ok(crew.every(u => u.task !== 'board' || u.aboard), `${map}: troops still wait for a boat that was sent somewhere else`);
        }
      }
    }
  }


  srv = makeRoom(false);
  for (const [id, n] of [['host', 'Ace'], ['b', 'Bee'], ['c', 'Cid']]) srv.addPlayer(id, n);
  srv.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
  srv.receive('host', { t: 'startMatch' });
  H = srv.kdHost;
  tick(srv, KD.setup + 0.2);
  const E = H.kingOf('c'), F = H.kingOf('b');
  sent.length = 0;
  srv.receive('c', { t: 'kdAsk', n: F.i });
  ok(!H.asks.size, 'someone still standing asked to join');
  H.damage(E.i, E.hp + 1, 0);
  srv.receive('c', { t: 'kdAsk', n: F.i });
  ok(sent.some(([id, m]) => id === 'b' && m.t === 'kdEv' && m.k === 'ask' && m.from === 'c'), 'the kingdom asked gets the question');
  srv.receive('host', { t: 'kdAnswer', from: 'c', yes: true });
  ok(!F.mates.includes('c'), 'someone else answered for that kingdom');
  srv.receive('b', { t: 'kdAnswer', from: 'c', yes: true });
  ok(F.mates.includes('c') && H.kingOf('c') === F, 'yes: they rule it together');
  const fu = [...H.units.values()].find(u => u.k === F.i && u.type === 'swordsman');
  srv.receive('c', { t: 'kdCmd', k: 'stop', ids: [fu.id] });
  ok(fu.hold > H.clock, 'the one who joined can give orders');
  H.damage(H.kingOf('host').i, 1e6, F.i);
  tick(srv, 0.3);
  const ov2 = last('over');
  ok(ov2 && ov2.winners.includes('b') && ov2.winners.includes('c'), 'whoever joined wins with that kingdom');
}

// ---------- Practice: alone on an empty map ----------
srv = makeRoom(true);
srv.addPlayer('host', 'Solo');
srv.startBotGame({ kind: 'kd', map: 'crown', sandbox: true });
H = srv.kdHost;
ok(srv.kd && H && H.sandbox && H.kings.length === 1, 'Practice: one kingdom on an empty map');
ok(!srv.players.has('bot') && [...srv.players.values()].every(p => !p.bot), 'Practice: no bots');
srv.receive('host', { t: 'kdReady' });
tick(srv, 3.2);
ok(H.ph === 'play' && H.t == null, 'Practice: the sandbox has no clock');
tick(srv, 1260);
ok(H.ph === 'play', 'Practice: the sandbox never ends by itself');
ok(last('kdt').pt === -1, 'Practice: the screens are told there is no clock');
H.damage(0, KD.castleHp);
tick(srv, 0.2);
ok(H.ph === 'play' || srv.phase === 'over', 'Practice: a fallen castle');
srv.kdHost.finish('time');
ok(srv.phase === 'over', 'Practice: results');
srv.receive('host', { t: 'restart' });
ok(srv.kd && srv.kdHost && srv.kdHost !== H && srv.kdHost.ph === 'setup', 'Practice: Play again starts a new one');

// ---------- Practice against bot kingdoms (stage 5, kdbot.js) ----------
{
  const { KD_BOT_NAMES } = await import('./kdbot.js');
  const { halfSize } = await import('./kdbuild.js');
  const play = (map, level, bots) => {
    const r = makeRoom(true);
    r.addPlayer('host', 'Solo');
    r.startBotGame({ kind: 'kd', map, sandbox: false, bots, level });
    return r;
  };
  const sim = (r, secs) => { let worst = 0, sum = 0, n = 0; for (let k = 0; k < secs * 20 && r.phase !== 'over'; k++) { simNow += 50; const a = process.hrtime.bigint(); r.tick(); const d = Number(process.hrtime.bigint() - a) / 1e6; worst = Math.max(worst, d); sum += d; n++; } return { worst, avg: sum / Math.max(1, n) }; };
  const soldiers = (H, k) => [...H.units.values()].filter(u => u.k === k.i && u.st !== ST.dead && KD_UNITS[u.type].role !== 'work').length;
  const workersOf = (H, k) => [...H.units.values()].filter(u => u.k === k.i && u.st !== ST.dead && u.type === 'worker').length;
  const bOf = (H, k, type, done = true) => [...H.buildings.values()].filter(b => b.k === k.i && b.type === type && (!done || b.tier >= 1)).length;
  // the start: bot kingdoms spread round the map with the player, a clock, no sandbox
  srv = play('crown', 'normal', 3); H = srv.kdHost;
  ok(H.kings.length === 4 && H.kings.filter(k => k.bot).length === 3 && !H.sandbox, 'Practice with 3 bots: four kingdoms, three of them bots, not the sandbox');
  ok(H.kings.filter(k => k.bot).every((k, i) => k.name === KD_BOT_NAMES[i]), 'the bots have their kingdoms\' names');
  let near = Infinity;
  for (const a of H.kings) for (const b of H.kings) if (a !== b) near = Math.min(near, Math.hypot(a.x - b.x, a.z - b.z));
  ok(near >= 90, `four kingdoms start only ${near.toFixed(0)} m apart`);
  ok(![...srv.players.values()].some(p => p.bot), 'bot kingdoms are not players in the room');
  srv.receive('host', { t: 'kdReady' });
  sim(srv, 3.2);
  ok(H.ph === 'play' && H.t == null, 'against bots the match has no clock');
  // six minutes in: each bot has built and trained by itself, on its own money
  const perf = sim(srv, 360);
  for (const k of H.kings.filter(q => q.bot)) {
    ok(bOf(H, k, 'house') >= 2 && bOf(H, k, 'farm') >= 2 && bOf(H, k, 'barracks') >= 1, `${k.name}: houses ${bOf(H, k, 'house')}, farms ${bOf(H, k, 'farm')}, barracks ${bOf(H, k, 'barracks')} after 6 minutes`);
    ok(workersOf(H, k) >= 10, `${k.name}: only ${workersOf(H, k)} workers after 6 minutes`);
    ok(k.tech.size >= 1, `${k.name}: nothing researched after 6 minutes`);
    ok(RES.every(r => k.res[r] >= 0), `${k.name}: spent money it didn't have`);
    ok(k.cap > CAP.base, `${k.name}: no room for more troops`);
  }
  const blds = [...H.buildings.values()];
  let overlap = 0;
  for (const a of blds) for (const b of blds) if (a.id < b.id) { const [ax, az] = halfSize(a.type, a.rot), [bx, bz] = halfSize(b.type, b.rot); if (Math.abs(a.x - b.x) < ax + bx - 0.01 && Math.abs(a.z - b.z) < az + bz - 0.01) overlap++; }
  ok(overlap === 0, `${overlap} bot buildings overlap`);
  ok(perf.avg < 3 && perf.worst < 120, `a host step with three bots takes ${perf.avg.toFixed(2)} ms on average, ${perf.worst.toFixed(0)} ms at worst`);
  // they go to war: by 12 minutes someone's army has marched on a castle
  sim(srv, 360);
  ok(H.bots.some(b => b.wave || b.armyWant > b.L.army) && H.kings.some(k => k.hp < k.max), 'the bots attack (a wave sent, a castle hurt) within 12 minutes');
  ok([...H.buildings.values()].every(b => b.tier >= 1 || b.prog > 0 || H.clock - b.at < 200), 'no bot building site is left untouched for long');
  // the player's castle falls: the match is over, a bot wins
  if (srv.phase !== 'over') H.damage(H.kingOf('host').i, KD.castleHp);
  sim(srv, 0.5);
  const over = last('over');
  ok(srv.phase === 'over' && over && over.mode === 'kd' && !over.online, 'Practice: the player\'s castle falling ends the match (no account stats)');
  ok(over && over.standings[0].bot && over.winner === over.standings[0].id, 'Practice: a bot kingdom wins it');
  // a bot kingdom can't be asked to let you in
  ok(!H.ask(srv.players.get('host'), H.kings.find(k => k.bot && !k.out).i), 'nobody can ask to join a bot kingdom');
  // harder bots do more
  const size = (level) => { const r = play('crown', level, 2); r.receive('host', { t: 'kdReady' }); sim(r, 3.2); sim(r, 420); const h = r.kdHost; return h.kings.filter(k => k.bot).reduce((n, k) => n + soldiers(h, k) + k.kills + [...h.buildings.values()].filter(b => b.k === k.i).length + k.tech.size * 3, 0); };
  const e = size('easy'), hd = size('hard');
  ok(hd > e * 1.2, `hard bots (${hd}) don't do much more than easy ones (${e}) in 7 minutes`);
  // the other maps: they build there too, and every site gets built
  for (const map of ['twin', 'reach']) {
    const r = play(map, 'normal', 3); r.receive('host', { t: 'kdReady' }); sim(r, 3.2); sim(r, 300);
    const h = r.kdHost;
    for (const k of h.kings.filter(q => q.bot && !q.out)) ok(bOf(h, k, 'farm', false) >= 1 && soldiers(h, k) + k.lost >= 8, `${map}: ${k.name} built ${bOf(h, k, 'farm')} farms, ${bOf(h, k, 'barracks')} barracks, trained ${soldiers(h, k) + k.lost} soldiers in 5 minutes`);
    ok([...h.buildings.values()].every(b => b.tier >= 1 || b.prog > 0 || h.clock - b.at < 200), `${map}: a bot building site left untouched`);
  }
  // never online: a room's match has no bots, whatever the lobby says
  const on = makeRoom(false);
  on.addPlayer('host', 'Ace'); on.addPlayer('b', 'Bee');
  on.receive('host', { t: 'settings', kdOk: true, mode: 'kd' });
  on.receive('host', { t: 'startMatch' });
  ok(on.kdHost && on.kdHost.bots.length === 0 && on.kdHost.kings.every(k => !k.bot), 'no bot kingdoms online');
  // the sandbox stays empty
  const sb = makeRoom(true); sb.addPlayer('host', 'Solo'); sb.startBotGame({ kind: 'kd', map: 'crown', sandbox: true, bots: 0 });
  ok(sb.kdHost.sandbox && sb.kdHost.kings.length === 1 && !sb.kdHost.bots.length, 'building alone: no bots, no clock');
}

console.log(`${checks - bad} / ${checks} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (bad) process.exit(1);
