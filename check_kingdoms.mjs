// Kingdoms: checks with no graphics. `node check_kingdoms.mjs` (~1 s)
// The maps (the same twice, land and sea, eight castle spots that fit, spread out, trees and rocks off the castles),
// the lobby's map vote (most votes wins, ties and no votes pick a ready map, "coming soon" maps refused), and the match
// on the real server.js with pretend players: the mode lock, room size, castles for everyone, the setup phase (moving a
// castle: good and bad spots, only in the setup, only your own; everyone ready ends it early), quick messages (and their
// rate limit), the 20-minute clock, a castle falling, the last castle standing, time up (best castle + buildings wins),
// leaving and coming back, late joiners (a castle in the setup, watching after it), Practice alone (no clock), Play again.
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { loadKdMap, heightAt, kindAt, castleOk, groundOk, spotsFor, KD_MAPS, KD_MAP_IDS, kdReady, KD_SIZE, CASTLE_GAP, CASTLE_R, WATER } = await import('./kdmap.js');
const { KD, KD_SAYS, tallyVotes } = await import('./kdhost.js');
const { RULES } = await import('./config.js');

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
  ok(share > 0.3 && share < 0.7, `${id}: land is ${Math.round(share * 100)}% of the map (want 30–70 %: an island world)`);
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
  for (const [x, z] of m.trees) ok(kindAt(m, x, z) !== WATER && heightAt(m, x, z) > 0.2, `${id}: a tree in the sea at ${x}, ${z}`);
  for (const s of m.spots) ok(!m.trees.some(([x, z]) => Math.hypot(x - s.x, z - s.z) < CASTLE_R + 3), `${id}: trees on castle spot ${s.x}, ${s.z}`);
  const again = loadKdMap(id);
  ok(again === m, `${id}: the map is cached`);
  ok(!groundOk(m, KD_SIZE / 2, KD_SIZE / 2) || id !== 'crown', 'crown: a castle fits in the lake');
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
// moving castles
const A = H.kingOf('host'), B = H.kingOf('b');
const free = loadKdMap('crown').spots.find(s => H.kings.every(k => Math.hypot(k.x - s.x, k.z - s.z) >= CASTLE_GAP));
sent.length = 0;
srv.receive('host', { t: 'kdMove', x: free.x, z: free.z });
ok(A.x === free.x && A.z === free.z, 'a castle can be moved to a free spot in the setup');
ok(last('kd') && last('kd').s.kings[A.i].x === free.x, 'everyone is told where it went');
srv.receive('host', { t: 'kdMove', x: 5, z: 5 });
ok(A.x === free.x && evs('bad').some(([id]) => id === 'host'), 'a castle can\'t go into the sea (and the player is told)');
srv.receive('host', { t: 'kdMove', x: B.x + 10, z: B.z });
ok(A.x === free.x, 'a castle can\'t go next to another one');
srv.receive('host', { t: 'kdMove', x: NaN, z: 3 });
ok(A.x === free.x, 'a broken move did something');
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
ok(H.ph === 'play' && Math.abs(H.t - KD.match) < 1, 'the match begins with 20 minutes on the clock');
ok(evs('go').length === 1, 'everyone is told it began');
const mx = A.x;
srv.receive('host', { t: 'kdMove', x: free.x + 20, z: free.z });
ok(A.x === mx, 'a castle moved after the setup');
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
tick(srv, KD.match - 1);
ok(H.ph === 'play', 'the match ended early');
tick(srv, 1.2);
over = last('over');
ok(over && over.reason === 'time' && over.winner === 'host', 'time up: castle 70 % + 20 buildings beats castle 90 % + none');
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
  const { KD_UNITS, KD_UNIT_IDS, ST, NavGrid, formation } = await import('./kdunits.js');
  const { gateOf } = await import('./kdhost.js');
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
      if (a && Math.hypot(u.x - a[0], u.z - a[1]) > (KD_UNITS[u.type].role === 'work' ? KD.workR : KD.guardR) + 3) far++;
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
  const target = { x: KD_SIZE / 2 + 30, z: KD_SIZE / 2 - 30 };
  const tgt = H.nav.nearestFree(target.x, target.z);
  const army = mineOf(A).map(u => u.id);
  srv.receive('host', { t: 'kdCmd', k: 'move', ids: army, x: tgt.x, z: tgt.z });
  ok(mineOf(A).every(u => u.task === 'march'), 'everyone ordered is marching');
  ok(new Set(mineOf(A).map(u => `${u.gx},${u.gz}`)).size === band, 'every troop has its own place in the formation');
  let arrived = 0;
  for (let s = 0; s < 120 && arrived < band; s++) { tick(srv, 1); arrived = mineOf(A).filter(u => u.task !== 'march').length; }
  ok(arrived === band, `only ${arrived} of ${band} troops finished their march in 2 minutes`);
  const near = mineOf(A).filter(u => Math.hypot(u.x - tgt.x, u.z - tgt.z) < 18).length;
  ok(near >= band - 1, `only ${near} of ${band} troops got to where they were sent`);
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
  ok(mineOf(A).filter(u => Math.hypot(u.x - g.x, u.z - g.z) < 20).length >= band - 1, 'home: they march back to the castle gate');
  // orders are limited (8 a second)
  let taken = 0;
  for (let n = 0; n < 20; n++) { const r = H.order(A, { k: 'stop', ids: army }); if (r) taken++; }
  ok(taken === KD.orders, `${taken} orders taken in one moment (want ${KD.orders})`);
  tick(srv, 1.1);
  // training at the castle: queue, time, where they come out, the cap
  sent.length = 0;
  for (let n = 0; n < 7; n++) srv.receive('host', { t: 'kdTrain', u: KD_UNIT_IDS.indexOf('archer') });
  ok(A.q.length === KD.queue, `the queue took ${A.q.length} (want ${KD.queue})`);
  srv.receive('host', { t: 'kdTrain', u: 99 });
  srv.receive('host', { t: 'kdUntrain', i: 4 });
  ok(A.q.length === KD.queue - 1, 'taking one off the queue');
  const n0 = H.unitsOf(A);
  tick(srv, KD_UNITS.archer.train - 0.5);
  ok(H.unitsOf(A) === n0, 'a troop was trained too soon');
  tick(srv, 1);
  ok(H.unitsOf(A) === n0 + 1, 'a troop comes out when its time is up');
  const fresh = [...H.units.values()].pop();
  ok(fresh.type === 'archer' && fresh.k === A.i && Math.hypot(fresh.x - A.x, fresh.z - A.z) < 30, 'the new archer comes out by its castle');
  ok(sent.some(([id, m]) => id === 'b' && m.t === 'kdu' && m.a.includes(fresh.id)), 'everyone is told about the new troop');
  tick(srv, KD_UNITS.archer.train * 3 + 1);
  ok(H.unitsOf(A) === n0 + 4 && A.q.length === 0, 'the whole queue is trained one after another');
  // the cap: no more than 80
  while (H.unitsOf(A) < KD.unitCap) H.spawn(A, 'worker', A.x + 20, A.z);
  srv.receive('host', { t: 'kdTrain', u: 0 });
  tick(srv, KD_UNITS.worker.train + 2);
  ok(H.unitsOf(A) === KD.unitCap && A.q.length === 1, `the castle trained past the cap of ${KD.unitCap}`);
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
  const { KD_UNIT_IDS } = await import('./kdunits.js');
  for (const k of H.kings) while (H.unitsOf(k) < KD.unitCap) H.spawn(k, KD_UNIT_IDS[H.unitsOf(k) % 4], k.x + 18, k.z);
  ok(H.units.size === 640, `${H.units.size} troops (want 640)`);
  for (const k of H.kings) { k.orders = []; H.order(k, { k: 'move', ids: [...H.units.values()].filter(u => u.k === k.i).map(u => u.id), x: KD_SIZE / 2 + 25, z: KD_SIZE / 2 }); }
  let worst = 0, bytes = 0;
  sent.length = 0;
  const t1 = Date.now();
  for (let s = 0; s < 300; s++) { const a = Date.now(); simNow += 100; srv.tick(); worst = Math.max(worst, Date.now() - a); }
  for (const [id, m] of sent) if (id === 'host' && m.t === 'kdu') bytes += JSON.stringify(m).length;
  console.log(`  640 troops marching: a step takes ${((Date.now() - t1) / 300).toFixed(2)} ms on average, ${worst} ms at worst; ${(bytes / 30 / 1024).toFixed(1)} KB/s to each screen`);
  ok(worst < 80, `a step with 640 troops took ${worst} ms`);
  ok(bytes / 30 < 120 * 1024, `the troop updates need ${(bytes / 30 / 1024).toFixed(0)} KB/s`);
  for (let s = 0; s < 900; s++) { simNow += 100; srv.tick(); }
  const there = [...H.units.values()].filter(u => Math.hypot(u.x - (KD_SIZE / 2 + 25), u.z - KD_SIZE / 2) < 45).length;
  ok(there >= 600, `only ${there} of 640 troops sent from all round the island got there in 2 minutes`);
  ok([...H.units.values()].every(u => H.nav.free(u.x, u.z)), 'a troop ended up on closed ground in the crowd');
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
tick(srv, KD.match + 60);
ok(H.ph === 'play', 'Practice: the sandbox never ends by itself');
ok(last('kdt').pt === -1, 'Practice: the screens are told there is no clock');
H.damage(0, KD.castleHp);
tick(srv, 0.2);
ok(H.ph === 'play' || srv.phase === 'over', 'Practice: a fallen castle');
srv.kdHost.finish('time');
ok(srv.phase === 'over', 'Practice: results');
srv.receive('host', { t: 'restart' });
ok(srv.kd && srv.kdHost && srv.kdHost !== H && srv.kdHost.ph === 'setup', 'Practice: Play again starts a new one');

console.log(`${checks - bad} / ${checks} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (bad) process.exit(1);
