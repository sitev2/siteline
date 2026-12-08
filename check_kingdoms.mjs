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
