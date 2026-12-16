// Checks Carts vs Drones with no graphics, on the real code (dronemaps.js, cdphys.js, cdhost.js, server.js):
//   - Ridgeway: the road (long, winding, gentle), the start grid, checkpoints, the finish, the drone pads (clear, room to
//     take off), and a cart driven by a simple autopilot with the real driving (cartStep) from the start line to the
//     finish in time, boosting, never stuck;
//   - the rules online with pretend players: the mode lock, teams from the lobby (4 a team at most), the room size,
//     rounds a side, the countdown (carts held on the line), cart updates checked (no jumps), blasts (damage by distance,
//     only to the other team's carts, a blast far from the drone's last spot moved back there), one blast a drone, a new
//     drone after 3 s, flat batteries, wrecks and the checkpoint, the reset button, the finish (only at the line),
//     time up, half time (the teams swap), a match decided early, the results (online, standings), late joiners,
//     leaving (an empty team gives the round away);
//   - Practice against bots on every level, starting in the carts or on the drones, 1 to 4 a team: whole matches play
//     out, the bot carts finish rounds and the bot drones blow carts up; a friend joining takes a bot's place.
// Usage: node check_cartdrones.mjs [seed]
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
let seed = Number(process.argv[2]) || 7;
Math.random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const { Server } = await import('./server.js');
const { loadDroneMap, CD_MAP, DRONE_MAPS } = await import('./dronemaps.js');
const { DRONE } = await import('./dronephys.js');
const { CD_CART, BLAST, makeCart, cartStep, roadNear, roadAt, cartDist, blastDamage } = await import('./cdphys.js');
const { CartHost, CD } = await import('./cdhost.js');
const { RULES } = await import('./config.js');

let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };
const t0 = Date.now();

// ---------- Ridgeway ----------
const md = loadDroneMap(CD_MAP), M = md.map, road = M.road;
ok(md.kind === 'cart' && DRONE_MAPS[CD_MAP].kind === 'cart', 'Ridgeway is the cart map');
ok(road.L > 1200, `the road is long (${road.L | 0} m)`);
let turn = 0;
for (let i = 1; i < road.dir.length; i++) { const [a, b] = road.dir[i - 1], [c, d] = road.dir[i]; turn += Math.abs(Math.atan2(a * d - b * c, a * c + b * d)); }
ok(turn > Math.PI * 4, `the road winds (${(turn * 180 / Math.PI) | 0}° of bends)`);
let grade = 0;
for (let i = 1; i < road.pts.length; i++) grade = Math.max(grade, Math.abs(road.y[i] - road.y[i - 1]) / Math.max(0.1, road.s[i] - road.s[i - 1]));
ok(grade < 0.15, `the road is gentle (steepest ${(grade * 100).toFixed(1)} %)`);
ok(M.cdStart.length >= 8, 'a start grid for 8 carts');
for (const g of M.cdStart) {
  const n = roadNear(road, g.x, g.z);
  ok(n && Math.abs(n.d) < road.w / 2 && n.s < M.cdStartS, `a start spot is off the road or past the start line (${g.x.toFixed(1)}, ${g.z.toFixed(1)})`);
  ok(md.col.free(g.x, md.col.heightAt(g.x, g.z) + 1, g.z, 0.8), 'a start spot is blocked');
}
ok(M.cdFinishS > road.L - 60 && M.cdFinishS < road.L, 'the finish is near the road\'s end');
ok(M.cdCps.length >= 6 && M.cdCps.every((c, i) => c > 0 && c < M.cdFinishS && (!i || c > M.cdCps[i - 1])), 'checkpoints in order along the road');
ok(M.cdPads.length >= 12, 'drone pads all along the road');
for (const s of M.cdPads) {
  ok(md.col.free(s.x, s.y, s.z, DRONE.r), `a drone pad is blocked (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
  for (let y = s.y + 0.5; y < s.y + 12; y += 0.5) ok(md.col.free(s.x, y, s.z, 0.5), `no room to take off at ${s.x.toFixed(1)}, ${s.z.toFixed(1)}`);
}
// the road itself is open all the way (posts, arches, tunnels, trees, fences: none on the driving line)
for (let s = 0; s < road.L; s += 1) {
  const a = roadAt(road, s);
  for (const off of [-2.5, 0, 2.5]) {
    const x = a.x - a.dz * off, z = a.z + a.dx * off, y = md.col.heightAt(x, z);
    if (!md.col.free(x, y + 1.0, z, 0.6)) { ok(false, `something on the road at ${s.toFixed(0)} m (lane ${off})`); s += 10; break; }
  }
}
// a cart driven by a simple autopilot (aims at the road a little ahead, slows for bends, boosts on straights)
function autopilot(c, dt) {
  const n = roadNear(road, c.x, c.z, c.s, 60) || roadNear(road, c.x, c.z);
  const ahead = roadAt(road, Math.min(road.L - 1, (n ? n.s : c.s) + 9 + Math.max(0, c.v) * 0.5));
  const want = Math.atan2(-(ahead.x - c.x), -(ahead.z - c.z));
  let e = want - c.yaw; e -= Math.round(e / (Math.PI * 2)) * Math.PI * 2;
  const far = roadAt(road, Math.min(road.L - 1, (n ? n.s : c.s) + 30)), near = roadAt(road, Math.min(road.L - 1, (n ? n.s : c.s) + 4));
  const bend = Math.abs(Math.atan2(near.dx * far.dz - near.dz * far.dx, near.dx * far.dx + near.dz * far.dz));
  return { thr: c.v > 24 - bend * 18 ? 0 : 1, steer: Math.max(-1, Math.min(1, -e * 2.5)), boost: bend < 0.25 && c.boost > 0.3, lock: false };
}
{
  const g = M.cdStart[0], c = makeCart(g.x, md.col.heightAt(g.x, g.z), g.z, g.yaw);
  let t = 0, maxOff = 0, top = 0, boosted = 0, still = 0, lastS = 0;
  for (; t < 300 && c.s < M.cdFinishS; t += 1 / 120) {
    const inp = autopilot(c, 1 / 120);
    cartStep(c, inp, 1 / 120, md.col, road);
    const n = roadNear(road, c.x, c.z, c.s, 60);
    if (n) maxOff = Math.max(maxOff, Math.abs(n.d));
    top = Math.max(top, c.v);
    if (c.boosting) boosted += 1 / 120;
    if (Math.floor(t * 2) !== Math.floor((t - 1 / 120) * 2)) { still = c.s - lastS < 1 ? still + 0.5 : 0; lastS = c.s; if (still > 5) break; }
  }
  ok(c.s >= M.cdFinishS, `the autopilot cart reached the finish (got to ${c.s | 0} m of ${M.cdFinishS} in ${t.toFixed(0)} s)`);
  ok(t < CD.roundTime * 0.85, `a cart can make the finish well inside the round (${t.toFixed(0)} s of ${CD.roundTime})`);
  ok(t > 55, `but not in no time (${t.toFixed(0)} s)`);
  ok(top > CD_CART.road + 2 && top <= CD_CART.boost + 0.5, `boost makes it faster than the plain top speed (${top.toFixed(1)} m/s)`);
  ok(boosted > 5, `the boost tank refills and gets used (${boosted.toFixed(0)} s of boost)`);
  ok(maxOff < road.w / 2 + 8, `the autopilot stayed near the road (${maxOff.toFixed(1)} m off at most)`);
  console.log(`  Ridgeway: road ${road.L | 0} m, autopilot to the finish in ${t.toFixed(0)} s, top speed ${(top * 3.6) | 0} km/h`);
}
// the blast: full damage close by, none far away, a cart's box
ok(blastDamage(0.5) === CD_CART.hp && blastDamage(BLAST.radius + 0.1) === 0 && blastDamage(3) > 0 && blastDamage(3) < BLAST.max, 'a direct hit wrecks a cart; a near miss hurts it, less further off');
ok(blastDamage(BLAST.direct + 0.05) <= BLAST.max && blastDamage(BLAST.direct + 0.05) > BLAST.max * 0.9, 'a near miss does up to the most');
{ const c = makeCart(0, 0, 0, 0); ok(cartDist(c, 0, 1, 0) === 0 && cartDist(c, 0, 1, -3) > 1.5 && cartDist(c, 3, 1, 0) > 2, 'the cart\'s box'); }

// ---------- the rules online ----------
const sent = [];
const makeRoom = (practice) => { sent.length = 0; return new Server({ practice, send: (id, m) => sent.push([id, m]) }); };
const tick = (srv, secs) => { for (let k = 0; k < Math.round(secs * 20); k++) { simNow += 50; srv.tick(); } };
// (what one screen got: every message goes to each player)
const fx = (k, to = 'host') => sent.filter(([id, m]) => id === to && m.t === 'fpvfx' && m.k === k).map(([, m]) => m);
const lastOver = () => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][1].t === 'over') return sent[i][1]; return null; };
const cs = (srv, id, c) => srv.receive(id, { t: 'cs', s: [c.x, c.y, c.z, c.yaw, c.v || 10, 0, 0, simNow] });
// drive a cart along the road at a speed (sending updates as a screen would), up to s1 metres
function driveTo(srv, H, id, s1, speed = 20) {
  const c = H.carts.get(id);
  let s = c.s;
  while (s < s1) {
    s = Math.min(s1, s + speed * 0.05);
    const a = roadAt(road, s);
    simNow += 50; srv.tick();
    cs(srv, id, { x: a.x, y: md.col.heightAt(a.x, a.z), z: a.z, yaw: Math.atan2(-a.dx, -a.dz), v: speed });
    if (H.ph !== 'run') return;
  }
}
const ds = (srv, id, p) => srv.receive(id, { t: 'ds', s: [p[0], p[1], p[2], 0, 0, 0, 1, 50, 2, simNow] });

let srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cid'); srv.addPlayer('d', 'Dot');
srv.receive('host', { t: 'settings', mode: 'cd' });
ok(srv.settings.mode !== 'cd', 'Carts vs Drones picked without fpvOk');
srv.receive('host', { t: 'settings', fpvOk: true, mode: 'cd' });
ok(srv.settings.mode === 'cd', 'the leader can pick Carts vs Drones');
ok(srv.roomMax() === RULES.cd.maxPlayers && RULES.cd.maxPlayers === 8, 'the room takes 8 players');
for (const h of [5, 0, 3]) srv.receive('host', { t: 'settings', cdHalf: h });
ok(srv.settings.cdHalf === 3, 'rounds a side: only 1, 2 or 3 are taken');
srv.receive('host', { t: 'settings', cdHalf: 2 });
srv.receive('b', { t: 'team', team: 'def' }); srv.receive('d', { t: 'team', team: 'def' });
srv.receive('host', { t: 'team', team: 'atk' }); srv.receive('c', { t: 'team', team: 'atk' });
ok([...srv.players.values()].filter(p => p.team === 'atk').length === 2, 'two on each team in the lobby');
srv.receive('host', { t: 'startMatch' });
let H = srv.droneHost;
ok(srv.fpv && srv.cd && H instanceof CartHost && H.rounds === 4, 'Carts vs Drones started: 4 rounds');
const st = sent.find(([, m]) => m.t === 'start');
ok(st && st[1].mode === 'fpv' && st[1].map === CD_MAP && st[1].fpv && st[1].fpv.cd === 1, 'the start message is for Ridgeway');
ok(H.team.get('host') === 'A' && H.team.get('c') === 'A' && H.team.get('b') === 'B' && H.team.get('d') === 'B', 'teams come from the lobby (Orange = attackers\' side)');
for (const id of ['host', 'b', 'c', 'd']) srv.receive(id, { t: 'fpvReady' });
tick(srv, 0.2);
ok(H.ph === 'count' && H.round === 1 && H.cartTeam === 'A', 'round 1 counts down, Orange drives');
ok(H.role.get('host') === 'c' && H.role.get('b') === 'd', 'roles: Orange in carts, Blue on drones');
ok(H.state().place.host && H.state().place.b, 'everyone placed (start grid / pads)');
const startX = H.carts.get('host').x;
{ const a = roadAt(road, 60); cs(srv, 'host', { x: a.x, y: 5, z: a.z, yaw: 0 }); }
ok(H.carts.get('host').x === startX, 'a cart moved during the countdown');
tick(srv, CD.count + 0.1);
ok(H.ph === 'run', 'the round starts after the countdown');
// a jump along the road is refused
{ const a = roadAt(road, 400); cs(srv, 'host', { x: a.x, y: 5, z: a.z, yaw: 0 }); }
ok(H.carts.get('host').s < 100, 'a cart jumped 350 m along the road');
driveTo(srv, H, 'host', 200, 20);
ok(H.carts.get('host').s > 190 && H.carts.get('host').cp === 150, `a cart drives and reaches the first checkpoint (s ${H.carts.get('host').s | 0}, cp ${H.carts.get('host').cp})`);
// blasts: a drone of the other team going off 3 m beside the cart
const cartNow = () => H.carts.get('host');
let dr = H.drones.get('b');
ok(dr && dr.alive, 'Blue\'s drone is flying');
const side3 = () => [cartNow().x + Math.cos(cartNow().yaw) * 3.6, cartNow().y + 1, cartNow().z - Math.sin(cartNow().yaw) * 3.6];
ds(srv, 'b', side3());
const booms0 = fx('boom').length;
srv.receive('b', { t: 'boom', x: side3()[0], y: side3()[1], z: side3()[2] });
let bm = fx('boom').pop();
const dmg1 = bm && bm.hits[0] ? bm.hits[0][1] : 0;
ok(bm && bm.id === 'b' && bm.hits.length === 1 && bm.hits[0][0] === 'host' && dmg1 > BLAST.min && dmg1 < BLAST.max, `a near miss hurts the cart (${dmg1})`);
ok(!H.drones.get('b').alive, 'the drone is used up');
srv.receive('b', { t: 'boom', x: cartNow().x, y: cartNow().y + 1, z: cartNow().z });
ok(fx('boom').length === booms0 + 1, 'a used-up drone blew up again');
ok(cartNow().hp === CD_CART.hp - dmg1 && !cartNow().wreck, 'the cart lost health');
// teammates are never hurt: Cid's... Cid drives too (same team); a blast by Dot far from his drone is moved back to it
dr = H.drones.get('d');
ds(srv, 'd', [cartNow().x + 60, cartNow().y + 20, cartNow().z]);
srv.receive('d', { t: 'boom', x: cartNow().x, y: cartNow().y + 1, z: cartNow().z });
bm = fx('boom').pop();
ok(bm && bm.hits.length === 0 && Math.abs(bm.x - (cartNow().x + 60)) < 0.1, 'a blast far from where the drone was counted where the screen said');
// a new drone 3 s later, in the air ahead of the carts
const placeB = H.place.b[5];
tick(srv, CD.droneWait + 0.2);
ok(H.drones.get('b').alive && H.place.b[5] !== placeB && H.place.b[4] === 1, 'a new drone 3 s after the blast, in the air');
const pad = H.drones.get('b');
const lead = Math.max(...[...H.carts.values()].map(c => c.s));
const padS = M.cdPads.find(q => Math.hypot(q.x - pad.x, q.z - pad.z) < 0.5);
ok(padS && padS.s > lead + 40, `the new drone starts down the road from the carts (${padS ? padS.s | 0 : '?'} m, lead ${lead | 0})`);
// wreck: a direct hit
ds(srv, 'b', [cartNow().x, cartNow().y + 1, cartNow().z]);
srv.receive('b', { t: 'boom', x: cartNow().x, y: cartNow().y + 1.2, z: cartNow().z + 0.3 });
bm = fx('boom').pop();
ok(bm.kills.length === 1 && bm.kills[0] === 'host' && cartNow().wreck, 'a direct hit wrecks the cart');
ok(H.stats.get('b').kills === 1 && H.stats.get('host').wrecks === 1 && H.stats.get('b').dmg >= CD_CART.hp, 'the wreck is counted');
{ const a = roadAt(road, 260); cs(srv, 'host', { x: a.x, y: 5, z: a.z, yaw: 0 }); }
ok(cartNow().s < 230, 'a wrecked cart drove on');
tick(srv, CD.wreck + 0.2);
ok(!cartNow().wreck && cartNow().hp === CD_CART.hp && Math.abs(cartNow().s - 150) < 8, `back at the checkpoint, mended, after ${CD.wreck} s (s ${cartNow().s | 0})`);
// the reset button: back to the checkpoint, not twice in 3 s
driveTo(srv, H, 'host', 230, 18);
srv.receive('host', { t: 'reset' });
ok(Math.abs(cartNow().s - 150) < 8, 'reset puts the cart at its checkpoint');
driveTo(srv, H, 'host', 175, 18);
srv.receive('host', { t: 'reset' });
ok(cartNow().s > 170, 'reset twice within 3 s');
// a flat battery
tick(srv, 3);
const bat = H.drones.get('d');
ok(bat.alive, 'Dot has a drone again');
const bornD = bat.born;
tick(srv, CD.battery + 2 - (simNow / 1000 - bornD));
ok(!H.drones.get('d').alive || H.drones.get('d').born > bornD, 'a drone with a flat battery goes off');
// time up: the drones win
ok(H.ph === 'run' && H.round === 1, 'still round 1');
tick(srv, CD.roundTime - H.phT + 0.1);
ok(H.ph === 'end' && H.winner === 'B' && H.why === 'time' && H.score.B === 1, `time up: the drones win the round (${H.ph} ${H.winner} ${H.why} ${JSON.stringify(H.score)} round ${H.round})`);
tick(srv, CD.end + 0.1);
ok(H.ph === 'count' && H.round === 2 && H.cartTeam === 'A', 'round 2: Orange drives again');
tick(srv, CD.count + 0.1);
// the finish: only at the line
driveTo(srv, H, 'c', M.cdFinishS - 5, 22);
ok(H.ph === 'run', 'the round ended short of the finish');
driveTo(srv, H, 'c', M.cdFinishS + 3, 22);
ok(H.ph === 'end' && H.winner === 'A' && H.why === 'finish' && H.by === 'c' && H.stats.get('c').fin === 1, 'crossing the finish wins the round for the carts');
ok(fx('round').pop().w === 'A', 'everyone is told');
tick(srv, CD.end + 0.1);
ok(H.ph === 'half', 'half time after 2 rounds');
tick(srv, CD.half + 0.1);
ok(H.ph === 'count' && H.round === 3 && H.cartTeam === 'B' && H.role.get('b') === 'c' && H.role.get('host') === 'd', 'after half time Blue drives and Orange flies');
// a late joiner: on the smaller team, in at once
srv.addPlayer('e', 'Eve');
ok(H.team.get('e') && H.role.get('e'), `a late joiner is in (${H.team.get('e')}, ${H.role.get('e')})`);
srv.removePlayer && srv.removePlayer('e');
if (!srv.removePlayer) srv.leave && srv.leave('e');
tick(srv, CD.count + 0.1);
// both Blue players leave: the round goes to Orange, and with one team empty online the match ends
const before = H.score.A;
for (const id of ['b', 'd']) (srv.removePlayer || srv.leave).call(srv, id);
ok(H.score.A === before + 1 && H.why === 'left', 'an empty team gives the round away');
tick(srv, CD.end + 1);
let over = lastOver();
ok(over && over.mode === 'fpv' && over.cd === 1 && over.online === true, 'the results come (online)');
ok(over && over.winner === 'A' && over.score.A === 2 && over.score.B === 1, `Orange wins 2–1 (${over && JSON.stringify(over.score)})`);
ok(over && over.standings.some(s => s.id === 'c' && s.fin === 1) && over.standings.some(s => s.name === 'Bee' && s.kills === 1 && s.left), 'the standings keep everyone\'s numbers');

// decided early: 1 round a side, the first team wins both... (2 rounds: 1–0 after round 1 is not decided, 2–0 is)
srv = makeRoom(false);
srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
srv.receive('host', { t: 'settings', fpvOk: true, mode: 'cd', cdHalf: 1 });
srv.receive('b', { t: 'team', team: 'def' });
srv.receive('host', { t: 'startMatch' });
H = srv.droneHost;
ok(H && H.rounds === 2 && H.team.get('host') !== H.team.get('b'), 'two players: one a team');
for (const id of ['host', 'b']) srv.receive(id, { t: 'fpvReady' });
tick(srv, CD.count + 0.5);
const driver = [...H.role.entries()].find(([, r]) => r === 'c')[0];
driveTo(srv, H, driver, M.cdFinishS + 3, 23);
ok(H.why === 'finish', 'one driver can win a round');
tick(srv, CD.end + CD.half + 0.5);
ok(H.round === 2 && H.role.get(driver) === 'd', 'then flies');
tick(srv, CD.count + CD.roundTime + CD.end + 1);
over = lastOver();
ok(over && over.score.A + over.score.B === 2 && over.winner === null === (over.score.A === over.score.B && Math.abs(over.prog.A - over.prog.B) < 0.005), `1–1 goes to the team that got further (${JSON.stringify(over && over.prog)}, winner ${over && over.winner})`);
ok(over && over.winner === H.team.get(driver), 'the team that finished wins the tie-break');
// online needs 2
srv = makeRoom(false);
srv.addPlayer('host', 'Ace');
srv.receive('host', { t: 'settings', fpvOk: true, mode: 'cd' });
srv.receive('host', { t: 'startMatch' });
ok(!srv.droneHost, 'Carts vs Drones started online alone');
// the lobby: 4 a team at most
srv = makeRoom(false);
for (let i = 0; i < 6; i++) srv.addPlayer(`p${i}`, `P${i}`);
srv.receive('p0', { t: 'settings', fpvOk: true, mode: 'cd' });
for (let i = 0; i < 6; i++) srv.receive(`p${i}`, { t: 'team', team: 'atk' });
ok([...srv.players.values()].filter(p => p.team === 'atk').length <= 4, 'no more than 4 on a team');

// ---------- Practice against bots ----------
const tally = { finishes: 0, kills: 0, booms: 0, matches: 0, timeouts: 0 };
let worst = 0;
for (const level of ['easy', 'normal', 'hard']) for (const [size, side] of [[1, 'carts'], [2, 'drones'], [4, 'carts']]) {
  srv = makeRoom(true);
  srv.addPlayer('me', 'Me');
  srv.startBotGame({ kind: 'cd', size, side, half: 1, level });
  H = srv.droneHost;
  ok(H instanceof CartHost && H.members('A').length === size && H.members('B').length === size, `Practice ${level}, ${size} a team: teams filled with bots`);
  srv.receive('me', { t: 'fpvReady' });
  // the player just sits there: the bots play
  let t = 0;
  while (!lastOver() && t < 900) {
    const a = performance.now();
    for (let k = 0; k < 20; k++) { simNow += 50; srv.tick(); }
    worst = Math.max(worst, (Date.now() - a) / 20);
    t += 1;
  }
  over = lastOver();
  ok(over && over.cd === 1 && over.online === false, `Practice ${level} ${size} a team (${side}) ended with the results`);
  if (over) {
    tally.matches++;
    tally.finishes += over.standings.reduce((n, s) => n + s.fin, 0);
    tally.kills += over.standings.reduce((n, s) => n + s.kills, 0);
    tally.booms += over.standings.reduce((n, s) => n + s.booms, 0);
  } else tally.timeouts++;
  if (side === 'drones') ok(H.first === 'B', 'starting on the drones: the bots drive first');
}
ok(tally.finishes > 0, `bot carts finish rounds (${tally.finishes})`);
ok(tally.kills > 0, `bot drones blow carts up (${tally.kills})`);
ok(tally.booms > tally.kills, 'not every blast wrecks a cart');
console.log(`  Practice: ${tally.matches} matches, ${tally.finishes} finishes, ${tally.booms} blasts, ${tally.kills} carts blown up`);
// a friend joining Practice takes a bot's place
srv = makeRoom(true);
srv.addPlayer('me', 'Me');
srv.startBotGame({ kind: 'cd', size: 2, side: 'carts', half: 2, level: 'normal' });
H = srv.droneHost;
srv.receive('me', { t: 'fpvReady' });
tick(srv, 1);
const botsBefore = H.bots.length;
srv.addPlayer('f', 'Friend');
ok(H.bots.length === botsBefore - 1 && H.team.get('f') && H.members('A').length === 2 && H.members('B').length === 2, 'a friend takes a bot\'s place');

console.log(`${bad ? 'FAILED' : 'OK'}: ${checks - bad}/${checks} checks in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
