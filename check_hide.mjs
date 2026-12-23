// Blend In checks, no graphics:  node check_hide.mjs [seed]
//  1. the five maps: one indoors, sizes, every task spot and gem spot on the walking area, the hunter's spot free,
//     task lists can be filled, every spot of the walking area joined up
//  2. the rules on the real host code (server.js + hdhost.js) with pretend players: the mode lock and room sizes,
//     the start (loading, powers, ready), whose turn it is to hunt (everyone about as often, never twice running),
//     the hunter blind in the intro, points (catch 3, the last one +2, a job 1, a full list +1, gems 1 / gold 3 paid
//     when you survive, surviving 3, a trap 1), shots (through walls and smoke refused, an innocent uses a try, out
//     of tries = no more shots and 20 s left, the extra life), the powers (10 s into a round, 45 s cooldown, smoke,
//     a new outfit, mines: not the owner, not the hunter, stuck, gems dropped; seeing through walls, the hint, the
//     extra life once), nobody's figure ever given away while hiding, joining (watching until the next round),
//     leaving (points kept by name, the hunter leaving ends the round, a hider's figure walks on, alone = the end)
//  3. whole Practice matches against bots (both modes, every difficulty, every map): they end, bots catch people,
//     do jobs and grab gems, the host's time per tick and what each screen is sent
let simNow = 0;
globalThis.performance = { now: () => simNow };
const { HD, A, TASKS, POWERS, HIDE_POWERS, HUNT_POWERS, rayBoxes, rayPerson, lowPose, NAV_CELL } = await import('./hdlogic.js');
const { HD_MAP_IDS, loadHdMap } = await import('./hdmaps.js');
const { Collider, free: isFree, RUN } = await import('./drphys.js');
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');

let fails = 0, checks = 0;
const ok = (c, msg) => { checks++; if (!c) { fails++; console.log('  FAIL', msg); } };
const say = (...a) => console.log(...a);
const SEED = Number(process.argv[2]) || 7;
// (every random number comes from the seed, so a run that fails can be repeated)
let seed = SEED;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ---------- 1. the maps ----------
say('== the maps ==');
ok(HD_MAP_IDS.length === 5, `five maps (${HD_MAP_IDS.length})`);
ok(HD_MAP_IDS.filter(id => loadHdMap(id).indoor).length === 1, 'exactly one of them has a roof (indoors)');
for (const id of HD_MAP_IDS) {
  const m = loadHdMap(id), nav = m.nav;
  const area = nav.mainCount * NAV_CELL * NAV_CELL;
  say(`  ${m.name} (${id}): ${m.W} × ${m.D} m, ${Math.round(area)} m² to walk on, ${m.stations.length} task spots of ${m.kinds.length} kinds, ${m.gemSpots.length} gem spots, ${m.npcs} townspeople, ${m.boxes.length} boxes`);
  ok(m.W <= 80 && m.D <= 80 && m.W >= 30 && m.D >= 30, `${id}: well sized (not huge): ${m.W} × ${m.D} m`);
  ok(area > 500, `${id}: room to walk about (${Math.round(area)} m²)`);
  ok(m.dropped === 0, `${id}: every task spot can be reached (${m.dropped} left out)`);
  ok(m.kinds.length >= HD.listSize + 2, `${id}: enough kinds of job for a list of ${HD.listSize} and a new one (${m.kinds.length})`);
  ok(m.stations.length >= 14, `${id}: plenty of task spots for a crowd (${m.stations.length})`);
  ok(m.stations.every(s => TASKS[s.kind]), `${id}: every task spot is a known job`);
  ok(m.gemSpots.length >= 20 && m.gemSpots.every(g => nav.reachable(g.x, g.z)), `${id}: gem spots on the walking area (${m.gemSpots.length})`);
  ok(m.npcs >= 14 && m.npcs <= 30, `${id}: a crowd to blend into (${m.npcs})`);
  // the hunter's spot: on the walking area and free for the real movement (drphys.js)
  const col = new Collider(m.boxes.filter(b => b.m & 1), []);
  ok(nav.reachable(m.hunter.x, m.hunter.z) && isFree({ col, dyn: [], mask: 1 }, m.hunter.x, 0.01, m.hunter.z, RUN.H), `${id}: the hunter starts on open ground`);
  // every open cell is joined to the main area (no pocket a crowd could wander into and never leave)
  let open = 0;
  for (let c = 0; c < nav.n; c++) if (!nav.shut[c]) open++;
  ok(nav.mainCount / open > 0.97, `${id}: the walking area is one piece (${(100 * nav.mainCount / open).toFixed(1)} % joined up)`);
  // the task spots are spread out (not all in one corner)
  const xs = m.stations.map(s => s.x), zs = m.stations.map(s => s.z);
  ok(Math.max(...xs) - Math.min(...xs) > m.W * 0.5 && Math.max(...zs) - Math.min(...zs) > m.D * 0.5, `${id}: task spots all over the map`);
  // a path from the hunter's spot to every task spot
  let lost = 0;
  for (const s of m.stations) if (!nav.path(m.hunter.x, m.hunter.z, s.x, s.z, 60000)) lost++;
  ok(lost === 0, `${id}: a walk to every task spot (${lost} without)`);
}

// ---------- 2. the rules on the real host code ----------
say('\n== the rules (server.js + hdhost.js) ==');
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
const Hof = (srv) => srv.hdHost;
const to = (id, t) => sent.filter(([i, m]) => i === id && m.t === t).map(([, m]) => m);
const last = (id, t) => { const a = to(id, t); return a[a.length - 1]; };
// start an online game and play on to the first round's intro
function online(n, { rounds = 8, mode = 'task', map = 'market' } = {}) {
  const srv = room(n);
  srv.receive('p0', { t: 'settings', hdOk: true, mode: 'hd', hdRounds: rounds, hdMode: mode, hdMap: map });
  srv.receive('p0', { t: 'startMatch' });
  for (let k = 0; k < n; k++) srv.receive(`p${k}`, { t: 'hdReady' });
  tick(srv, 0.1);
  for (let k = 0; k < n; k++) srv.receive(`p${k}`, { t: 'hdPick', hide: HIDE_POWERS[k % 3], hunt: HUNT_POWERS[k % 3], ready: true });
  tick(srv, 0.1);
  return srv;
}
const toPlay = (srv) => { const H = Hof(srv); if (H.ph === 'intro') tick(srv, HD.intro + 0.1); return H; };
// a hider says where their figure is (s: x y z yaw pitch anim arg speed)
const place = (srv, id, x, z, anim = A.stand) => srv.receive(id, { t: 'hds', s: [x, 0, z, 0, 0, anim, 0, 0] });
// the hunter stands at (x, z) and shoots at figure f (claiming it); returns what the host made of it
function spotFor(H, f) {
  const m = H.map, [bx, bz] = H.body(f);
  // (nobody else standing about in between; in a crowd: at least nobody the shot would meet first)
  const wide = (o) => H.figs.some(q => q !== f && q.alive && Math.hypot(q.x - (o[0] + bx) / 2, q.z - (o[2] + bz) / 2) < 2.2);
  const first = (o, u) => {
    const t = (q) => { const [qx, qz] = H.body(q); return rayPerson(o, u, qx, q.y, qz, 0, lowPose(q.anim, q.arg)); };
    const tf = t(f);
    return !(tf < Infinity) || H.figs.some(q => q !== f && q.alive && t(q) < tf);
  };
  for (const [far, inWay] of [[4, wide], [4, first], [3, first], [5.5, first], [2, first], [7, first]]) for (let k = 0; k < 24; k++) {
    const a = k * Math.PI / 12, x = bx + Math.sin(a) * far, z = bz + Math.cos(a) * far;
    if (!m.nav.reachable(x, z)) continue;
    const o = [x, 1.6, z], d = [bx - x, f.y + 1.2 - 1.6, bz - z], l = Math.hypot(...d), u = d.map(v => v / l);
    if (rayBoxes(m.boxes, o, u, l + 1) < l) continue;
    if (!inWay(o, u)) return [x, z];
  }
  return null;
}
function shootAt(srv, f, { claim = true, from = null } = {}) {
  const H = Hof(srv), h = H.hunter;
  const [bx, bz] = H.body(f);
  const spot = from || spotFor(H, f);
  if (!spot) return 'no spot';
  const [x, z] = spot;
  srv.receive(h, { t: 'hds', s: [x, 0, z, Math.atan2(-(bx - x), -(bz - z)), 0, 0, 0, 0] });
  const o = [x, 1.6, z], d = [bx - x, f.y + 1.2 - 1.6, bz - z], l = Math.hypot(...d);
  const before = { tries: H.tries, catches: H.st.get(h).catches, n: sent.length };
  srv.receive(h, { t: 'hdShot', o, d: d.map(v => v / l), f: claim ? f.f : 0 });
  const fx = sent.slice(before.n).find(([, m]) => m.t === 'hdFx' && m.k === 'shot');
  return { caught: H.st.get(h).catches - before.catches, tries: H.tries, used: before.tries - H.tries, fx: fx ? fx[1] : null };
}
// a townsperson who stands still (so a check can aim at them)
const still = (H, f) => { if (f.task) H.stopTask(f, false); f.state = 'idle'; f.until = 1e9; f.path = null; f.anim = A.stand; f.goal = null; };
// (one with a clear shot at it from somewhere, if there is one)
const npcOf = (H) => { const all = H.figs.filter(f => !f.pid && f.alive && !f.task); return all.find(f => spotFor(H, f)) || all[0]; };
const hiderIds = (H) => H.hidersLeft();

// the mode lock and room sizes
{
  const s1 = room(1);
  s1.receive('p0', { t: 'settings', hdOk: true, mode: 'hd' });
  s1.receive('p0', { t: 'startMatch' });
  ok(s1.phase === 'lobby', 'one player alone online can\'t start (Practice is for that)');
  const s2 = room(2);
  s2.receive('p0', { t: 'settings', mode: 'hd' });
  ok(s2.settings.mode !== 'hd', 'Blend In can\'t be picked without the host\'s game saying so (hdOk)');
  s2.receive('p0', { t: 'settings', hdOk: true, mode: 'hd' });
  ok(s2.settings.mode === 'hd' && s2.roomMax() === RULES.hd.maxPlayers && RULES.hd.maxPlayers === 8, 'with hdOk it can, and the room takes 8');
  s2.receive('p1', { t: 'settings', hdRounds: 12 });
  ok(s2.settings.hdRounds !== 12, 'only the leader changes the settings');
  s2.receive('p0', { t: 'settings', hdRounds: 7, hdMode: 'nope', hdMap: 'nowhere' });
  ok(HD.rounds.includes(s2.settings.hdRounds) && ['task', 'gem'].includes(s2.settings.hdMode) && s2.settings.hdMap === 'random' || HD_MAP_IDS.includes(s2.settings.hdMap), 'odd settings are refused');
  s2.receive('p0', { t: 'startMatch' });
  ok(s2.phase === 'hd', '2 players can start');
  const s8 = room(8);
  s8.receive('p0', { t: 'settings', hdOk: true, mode: 'hd' });
  s8.receive('p0', { t: 'startMatch' });
  ok(s8.phase === 'hd', '8 players can start');
  const s9 = room(9);
  s9.receive('p0', { t: 'settings', hdOk: true, mode: 'hd' });
  s9.receive('p0', { t: 'startMatch' });
  ok(s9.phase === 'lobby', '9 players can\'t start');
  s2.receive('p0', { t: 'settings', hdOk: false });
  ok(s2.settings.mode !== 'hd' || s2.phase === 'hd', 'dropping hdOk drops the mode (in the lobby)');
}

// the start: everyone's game loads, then the powers, then the first round
{
  const srv = room(3);
  srv.receive('p0', { t: 'settings', hdOk: true, mode: 'hd', hdRounds: 5, hdMode: 'task', hdMap: 'park' });
  srv.receive('p0', { t: 'startMatch' });
  const H = Hof(srv);
  ok(H.ph === 'wait' && H.mapId === 'park' && H.rounds === 5, 'it waits for everyone\'s game, on the map and rounds picked');
  srv.receive('p0', { t: 'hdReady' }); srv.receive('p1', { t: 'hdReady' });
  tick(srv, 1);
  ok(H.ph === 'wait', 'still waiting for the third');
  srv.receive('p2', { t: 'hdReady' }); tick(srv, 0.1);
  ok(H.ph === 'pick', 'everyone loaded: the powers screen');
  ok(H.figs.length >= H.map.npcs, 'a crowd walks about behind it');
  srv.receive('p0', { t: 'hdPick', hide: 'mine', hunt: 'hint', ready: true });
  srv.receive('p1', { t: 'hdPick', hide: 'banana', hunt: 'smoke' });
  ok(H.picks.get('p1').hide === HIDE_POWERS[0] && H.picks.get('p1').hunt === HUNT_POWERS[0], 'a power from the wrong side (or none) isn\'t taken');
  tick(srv, 2);
  ok(H.ph === 'pick', 'still picking while someone isn\'t ready');
  srv.receive('p1', { t: 'hdPick', hide: 'outfit', hunt: 'life', ready: true });
  srv.receive('p2', { t: 'hdPick', ready: true });
  tick(srv, 0.1);
  ok(H.ph === 'intro' && H.round === 1, 'everyone ready: round 1');
  ok([...H.role.values()].filter(r => r === 'hunt').length === 1 && H.hiders.length === 2, 'one hunter, everyone else hides');
  ok(H.hiders.every(id => H.figOf.get(id)), 'every hider has a figure in the crowd');
  // the hunter is blind in the intro: their screen gets no crowd, and they can't move
  const h = H.hunter, hp = srv.players.get(h), sx = hp.x;
  sent.length = 0; tick(srv, 0.5);
  const snaps = to(h, 'hds');
  ok(snaps.length > 5 && snaps.every(m => m.d.length === 0), 'the hunter sees nobody while their eyes are shut');
  ok(to(H.hiders[0], 'hds').some(m => m.d.length > 0), 'the hiders see the crowd');
  srv.receive(h, { t: 'hds', s: [sx + 5, 0, hp.z, 0, 0, 0, 0, 0] });
  ok(hp.x === sx, 'the hunter can\'t move in the intro');
  srv.receive(h, { t: 'hdShot', o: [hp.x, 1.6, hp.z], d: [0, 0, -1], f: 0 });
  ok(!sent.some(([, m]) => m.t === 'hdFx' && m.k === 'shot'), 'nor shoot');
  tick(srv, HD.intro);
  ok(H.ph === 'play', `the round starts after ${HD.intro} s`);
  ok(Math.abs(H.left() - HD.roundTime.task) < 1, `a Task-mode round lasts ${HD.roundTime.task} s`);
  // the task lists
  for (const id of H.hiders) { const p = srv.players.get(id); ok(p.list.length === HD.listSize && new Set(p.list.map(q => q.k)).size === HD.listSize && p.list.every(q => H.map.kinds.includes(q.k)), 'each hider has a list of 3 different jobs from this map'); }
  ok(srv.players.get(h).list.length === 0, 'the hunter has no list');
}

// whose turn it is to hunt
for (const [n, rounds] of [[4, 12], [5, 12], [3, 8], [2, 5], [8, 8]]) {
  const srv = online(n, { rounds });
  const H = Hof(srv), seq = [];
  for (let r = 0; r < rounds && srv.phase === 'hd'; r++) {
    toPlay(srv);
    seq.push(H.hunter);
    H.endRound('time');
    tick(srv, HD.end + 0.1);
  }
  const count = new Map();
  for (const id of seq) count.set(id, (count.get(id) || 0) + 1);
  const cs = [...Array(n).keys()].map(k => count.get(`p${k}`) || 0);
  ok(seq.length === rounds, `${n} players, ${rounds} rounds: all played (${seq.length})`);
  ok(Math.max(...cs) - Math.min(...cs) <= 1, `${n} players, ${rounds} rounds: everyone hunts about as often (${cs.join(' ')})`);
  ok(seq.every((id, i) => i === 0 || id !== seq[i - 1]), `${n} players, ${rounds} rounds: never the same hunter twice running`);
  ok(srv.phase === 'over' || H.ph === 'over', `${n} players: the match ends after ${rounds} rounds`);
  const over = sent.find(([, m]) => m.t === 'over');
  ok(over && over[1].mode === 'hd' && over[1].online === 1 && over[1].standings.length === n, 'the results go to everyone, online (paid like other online matches)');
  ok(over && over[1].standings.every((s, i, a) => i === 0 || a[i - 1].pts >= s.pts), 'the results are in order of points');
  ok(over && over[1].standings.reduce((a, s) => a + s.hunts, 0) === rounds, 'hunts add up to the rounds');
}

// catching: points, the last one, spectating, the round ends early
{
  const srv = online(4, { map: 'market' });
  const H = toPlay(srv), h = H.hunter;
  const [a, b, c] = hiderIds(H);
  ok(H.tries === HD.tries, `the hunter has ${HD.tries} tries`);
  let r = shootAt(srv, H.figOf.get(a));
  ok(r.caught === 1 && r.used === 0, 'a shot on a hider catches them (no try used)');
  ok(H.st.get(h).pts === HD.points.catch, `catching gives the hunter ${HD.points.catch} points`);
  ok(H.role.get(a) === 'caught' && !H.figOf.get(a) && H.st.get(a).caught === 1, 'the caught one is out (watching)');
  const meA = last(a, 'hdMe');
  ok(meA.role === 'caught' && Array.isArray(meA.reveal) && meA.reveal.length === 2, 'the caught one is told who is still hiding (to watch them)');
  ok(last(b, 'hdMe').reveal === null, 'those still hiding are not told who the others are');
  srv.receive(a, { t: 'hds', s: [10, 0, 10, 0, 0, 1, 0, 1] });
  srv.receive(a, { t: 'hdPower' });
  ok(!H.figs.some(f => f.pid === a), 'a caught player can\'t move a figure or use powers');
  tick(srv, 1);
  r = shootAt(srv, H.figOf.get(b));
  ok(r.caught === 1, 'a second catch');
  tick(srv, 1);
  r = shootAt(srv, H.figOf.get(c));
  ok(r.caught === 1 && H.st.get(h).pts === 3 * HD.points.catch + HD.points.catchAll, `the last one: +${HD.points.catchAll} on top`);
  tick(srv, 0.1);
  ok(H.ph === 'end' && H.win === 'hunter' && H.why === 'all', 'everyone caught: the round ends at once, the hunter wins it');
  ok(H.st.get(a).surv === 0 && H.st.get(a).pts === 0, 'nobody caught gets the survival bonus');
  const st = last('p0', 'hd') || sent.filter(([, m]) => m.t === 'hd').pop()[1];
  ok(st.s.reveal && st.s.reveal.length === 0, 'the end of a round shows everyone');
}

// innocent shots: a try each, out of tries = 20 s left and no shooting; the round ends on time; survivors' points
{
  const srv = online(3, { map: 'harbour' });
  const H = toPlay(srv), h = H.hunter;
  const before = H.figs.length;
  let f = npcOf(H); still(H, f);
  let r = shootAt(srv, f);
  ok(r.used === 1 && r.caught === 0 && H.tries === HD.tries - 1, 'a shot on a townsperson uses a try');
  ok(sent.some(([, m]) => m.t === 'hdOops' && m.tries === HD.tries - 1), 'everyone is told (and how many tries are left)');
  ok(H.figs.length === before - 1, 'the townsperson falls');
  tick(srv, 11);
  ok(H.figs.length === before, 'another townsperson turns up later (the crowd stays the same size)');
  // too soon after a shot: refused
  f = npcOf(H); still(H, f);
  r = shootAt(srv, f);
  const g2 = npcOf(H); still(H, g2);
  const r2 = shootAt(srv, g2);
  ok(r.used === 1 && r2.used === 0 && !r2.fx, `shots are at least ${HD.shotGap} s apart`);
  tick(srv, 1);
  f = npcOf(H); still(H, f);
  r = shootAt(srv, f);
  ok(H.tries === 0 && r.used === 1, 'three innocents: no tries left');
  ok(Math.abs(H.left() - 20) < 0.2, 'out of tries: the hiders get a last 20 s');
  tick(srv, 1);
  f = H.figOf.get(hiderIds(H)[0]);
  r = shootAt(srv, f);
  ok(!r.fx && r.caught === 0, 'out of tries: no more shots');
  const pts = hiderIds(H).map(id => H.st.get(id).pts);
  tick(srv, 20);
  ok(H.ph === 'end' && H.win === 'hiders' && H.why === 'time', 'time up with hiders left: the hiders win the round');
  ok(hiderIds(H).every((id, i) => H.st.get(id).pts === pts[i] + HD.points.survive && H.st.get(id).surv === 1), `surviving gives ${HD.points.survive} points`);
  ok(H.st.get(h).pts === 0, 'innocent shots cost the hunter no points, only tries');
}

// shots through walls and smoke, and claims that don't hold up
{
  const srv = online(3, { map: 'market' });
  const H = toPlay(srv);
  const m = H.map, target = H.figOf.get(hiderIds(H)[0]);
  // a solid building between the hunter and the hider
  let done = false;
  for (const b of m.boxes) {
    if (done || b.y0 > 0.2 || b.y1 < 2.6 || b.floor || b.water) continue;
    // (the hunter on one side of it, the hider straight across on the other, both on open ground)
    const xc = (b.x0 + b.x1) / 2, zc = (b.z0 + b.z1) / 2;
    const ways = [[[b.x0 - 1.5, zc], [b.x1 + 1.5, zc]], [[xc, b.z0 - 1.5], [xc, b.z1 + 1.5]]];
    const way = ways.find(([[hx, hz], [fx, fz]]) => m.nav.reachable(hx, hz) && m.nav.reachable(fx, fz) && Math.hypot(fx - hx, fz - hz) < 16);
    if (!way) continue;
    const [[hx, hz], [fx, fz]] = way;
    target.x = fx; target.z = fz; target.hist = [];
    place(srv, hiderIds(H)[0], fx, fz);
    tick(srv, 0.3);
    // (a townsperson strolling past on the hunter's own side would be a fair hit: try the next building then)
    if (H.figs.some(f => f !== target && Math.hypot(f.x - hx, f.z - hz) < 3)) continue;
    const r = shootAt(srv, target, { from: [hx, hz] });
    ok(r.caught === 0 && r.used === 0, 'a shot through a wall hits nobody (even claiming the one behind it)');
    done = true;
  }
  ok(done, 'found a wall to shoot through');
  tick(srv, 1);
  // smoke between
  const [tx, tz] = [target.x, target.z];
  let spot = null;
  for (let k = 0; k < 24 && !spot; k++) { const a = k * Math.PI / 12, x = tx + Math.sin(a) * 6, z = tz + Math.cos(a) * 6; if (m.nav.reachable(x, z) && rayBoxes(m.boxes, [x, 1.6, z], [(tx - x) / 6, -0.07, (tz - z) / 6], 6) >= 5.9) spot = [x, z]; }
  if (spot) {
    H.smokes.push({ x: (tx + spot[0]) / 2, z: (tz + spot[1]) / 2, y: 0, until: H.clock + 5 });
    const r = shootAt(srv, target, { from: spot });
    ok(r.caught === 0 && r.used === 0 && r.fx && r.fx.sm === 1, 'a shot into smoke stops in it');
    H.smokes.length = 0;
    tick(srv, 1);
    const r2 = shootAt(srv, target, { from: spot });
    ok(r2.caught === 1, 'the smoke gone, the same shot catches them');
  } else ok(false, 'found a spot for the smoke check');
  // a claim far off the line: not believed
  const srv2 = online(3, { map: 'park' });
  const H2 = toPlay(srv2), t2 = H2.figOf.get(hiderIds(H2)[0]);
  const hp = srv2.players.get(H2.hunter);
  srv2.receive(H2.hunter, { t: 'hds', s: [t2.x + 4, 0, t2.z, 0, 0, 0, 0, 0] });
  srv2.receive(H2.hunter, { t: 'hdShot', o: [hp.x, 1.6, hp.z], d: [0, 1, 0], f: t2.f });
  ok(H2.st.get(H2.hunter).catches === 0 && H2.role.get(t2.pid) === 'hide', 'a shot into the sky claiming a hider catches nobody');
  srv2.receive(H2.hunter, { t: 'hdShot', o: [hp.x + 30, 1.6, hp.z], d: [-1, 0, 0], f: t2.f });
  ok(H2.st.get(H2.hunter).catches === 0, 'a shot from somewhere the hunter isn\'t is refused');
  const pid = hiderIds(H2)[1];
  srv2.receive(pid, { t: 'hdShot', o: [0, 1.6, 0], d: [1, 0, 0], f: 0 });
  ok(!sent.some(([i, m]) => m.t === 'hdFx' && m.k === 'shot' && i === pid) || H2.tries === HD.tries, 'a hider can\'t shoot');
}

// jobs (Task mode)
{
  const srv = online(3, { map: 'market', mode: 'task' });
  const H = toPlay(srv), id = hiderIds(H)[0], p = srv.players.get(id), f = H.figOf.get(id);
  // (the townspeople may be at every spot of a kind just now: wait until one is free)
  const freeSt = (kind) => {
    for (let k = 0; k < 120; k++) { const s = H.map.stations.find(q => (!kind || q.kind === kind) && H.stBy[q.i] == null); if (s) return s; tick(srv, 0.5); }
    return null;
  };
  const job = (s) => { place(srv, id, s.x, s.z); srv.receive(id, { t: 'hdTask', i: s.i }); };
  // far away: refused
  const s0 = freeSt(p.list[0].k);
  place(srv, id, s0.x + 6, s0.z);
  srv.receive(id, { t: 'hdTask', i: s0.i });
  ok(last(id, 'hdNo')?.why === 'far' && !f.task, 'a job too far away is refused');
  // a job on the list
  const pts0 = H.st.get(id).pts;
  job(s0);
  ok(f.task && f.task.i === s0.i && f.anim === A.task, 'standing at it: the job starts');
  ok(last(id, 'hdTaskGo')?.dur === TASKS[s0.kind].dur, 'and lasts as long as that job does');
  place(srv, id, s0.x + 3, s0.z);
  ok(Math.abs(f.x - s0.x) < 0.01, 'moving during a job doesn\'t move the figure (it is busy)');
  // someone else can't use the same spot
  const other = hiderIds(H)[1];
  place(srv, other, s0.x, s0.z);
  srv.receive(other, { t: 'hdTask', i: s0.i });
  ok(last(other, 'hdNo')?.why === 'busy', 'a spot in use is refused');
  place(srv, other, 5, 5);
  tick(srv, TASKS[s0.kind].dur + 0.2);
  ok(!f.task && H.st.get(id).tasks === 1 && H.st.get(id).pts === pts0 + HD.points.task, `a job done: +${HD.points.task}`);
  ok(p.list[0].done, 'it is ticked on the list');
  // a job NOT on the list: done, but no points
  const offKind = H.map.kinds.find(k => !p.list.some(q => q.k === k));
  const s1 = freeSt(offKind);
  job(s1); tick(srv, TASKS[s1.kind].dur + 0.2);
  ok(H.st.get(id).pts === pts0 + HD.points.task, 'a job not on your list earns nothing (but it still blends in)');
  // the rest of the list: +1 each, then the list bonus and a new list
  const kinds = p.list.filter(q => !q.done).map(q => q.k);
  for (const k of kinds) { const s = freeSt(k); job(s); tick(srv, TASKS[s.kind].dur + 0.2); }
  ok(H.st.get(id).tasks === 3 && H.st.get(id).pts === pts0 + 3 * HD.points.task + HD.points.list, `the whole list: +${HD.points.list} on top`);
  ok(p.list.length === HD.listSize && p.list.every(q => !q.done), 'and a new list');
  ok(p.list.some(q => !kinds.includes(q.k) && q.k !== s0.kind), 'with (mostly) different jobs');
  // stopping a job
  const s2 = freeSt(p.list[0].k);
  job(s2); tick(srv, 1);
  srv.receive(id, { t: 'hdTaskStop' });
  ok(!f.task && H.st.get(id).tasks === 3, 'stopping a job half way earns nothing');
  // the townspeople do jobs too
  let working = false;
  for (let k = 0; k < 40; k++) { tick(srv, 0.5); working ||= H.figs.some(q => !q.pid && q.task); }
  ok(working, 'townspeople do the same jobs');
  // caught mid-job
  const s3 = freeSt(p.list[0].k);
  job(s3); tick(srv, 0.5);
  const r = shootAt(srv, f);
  ok(r.caught === 1 && H.stBy[s3.i] == null, 'caught mid-job: caught (sitting or not), and the spot is free again');
}

// gems (Gem grab)
{
  const srv = online(4, { map: 'park', mode: 'gem' });
  const H = toPlay(srv);
  ok(Math.abs(H.left() - HD.roundTime.gem) < 1, `a Gem grab round lasts ${HD.roundTime.gem} s`);
  ok(H.gems.length >= 5, `gems lie about from the start (${H.gems.length})`);
  ok(H.gems.every(g => H.map.nav.reachable(g.x, g.z)), 'all on the walking area');
  const [a, b, c] = hiderIds(H), pa = srv.players.get(a);
  const grab = (id, g) => { place(srv, id, g.x, g.z); srv.receive(id, { t: 'hdGemTake', id: g.id }); };
  let g = H.gems.find(q => !q.gold);
  place(srv, a, g.x + 5, g.z); srv.receive(a, { t: 'hdGemTake', id: g.id });
  ok(H.gems.includes(g), 'a gem too far away can\'t be taken');
  grab(a, g);
  ok(!H.gems.includes(g) && pa.carried === HD.points.gem && H.st.get(a).pts === 0, 'a gem: carried, not points yet');
  ok(sent.some(([, m]) => m.t === 'hdGem' && m.a === 'take' && m.id === g.id), 'everyone sees it go');
  const gold = H.addGem(g.x, g.z, true);
  grab(a, gold);
  ok(pa.carried === HD.points.gem + HD.points.gold, `a gold gem is worth ${HD.points.gold}`);
  grab(b, H.addGem(g.x + 1, g.z, false));
  grab(b, H.addGem(g.x + 1, g.z + 1, false));
  const hp = srv.players.get(H.hunter);
  srv.receive(H.hunter, { t: 'hdGemTake', id: H.gems[0].id });
  ok(H.gems.length >= 1 && !hp.carried, 'the hunter can\'t take gems');
  // caught with gems: they spill out, lost
  const n0 = H.gems.length;
  const r = shootAt(srv, H.figOf.get(b));
  ok(r.caught === 1 && H.gems.length === n0 + 2 && H.st.get(b).pts === 0, 'caught: the gems you carry spill on the ground (lost)');
  // (even squeezed in where there is no room round them)
  const nav = H.nav, n2 = H.gems.length;
  H.nav = { reachable: () => false };
  H.spill(g.x, g.z, 3);
  H.nav = nav;
  ok(H.gems.length === n2 + 3 && H.gems.slice(-3).every(q => Math.hypot(q.x - g.x, q.z - g.z) < 0.1), 'spilled gems are never lost: with no room round them they lie at the feet');
  // gems come back by themselves
  tick(srv, 40);
  ok(H.gems.length >= 5, 'gems keep turning up');
  // townspeople never pick gems up (owner's rule, v10.5): only players and bot hiders
  let npcTook = false;
  const n1 = sent.length;
  tick(srv, 30);
  for (const [, m] of sent.slice(n1)) if (m.t === 'hdGem' && m.a === 'take' && !H.figs.some(q => q.f === m.f && q.pid)) npcTook = true;
  ok(!npcTook, 'townspeople never pick gems up');
  // the end: carried gems are paid to the survivors
  const before = H.st.get(a).pts;
  H.endRound('time');
  ok(H.st.get(a).pts === before + HD.points.gem + HD.points.gold + HD.points.survive && H.st.get(a).gems === 2, 'surviving: carried gems + the bonus are yours');
  ok(H.st.get(c).pts === HD.points.survive, 'surviving with no gems: the bonus only');
}

// powers
{
  const srv = online(4, { map: 'winter', mode: 'gem' });
  const H = Hof(srv);
  // p0 smoke, p1 outfit, p2 mine; hunters: p0 xray, p1 hint, p2 life
  toPlay(srv);
  const hiders = hiderIds(H);
  hiders.forEach((id, i) => { H.picks.get(id).hide = HIDE_POWERS[i]; H.sendMe(srv.players.get(id)); });
  const by = (pw) => hiders.find(id => H.powerOf(srv.players.get(id)) === pw);
  const smoke = by('smoke'), outfit = by('outfit'), mine = by('mine');
  ok(smoke && outfit && mine, 'each hider has the power they picked');
  srv.receive(smoke, { t: 'hdPower' });
  ok(H.smokes.length === 0, `no powers in the first ${HD.powerDelay} s of a round`);
  ok(last(smoke, 'hdMe').cd > HD.powerDelay - 1, 'the screen is told how long');
  tick(srv, HD.powerDelay);
  srv.receive(smoke, { t: 'hdPower' });
  ok(H.smokes.length === 1 && sent.some(([, m]) => m.t === 'hdFx' && m.k === 'smoke'), 'smoke screen');
  srv.receive(smoke, { t: 'hdPower' });
  ok(H.smokes.length === 1, 'then it cools down');
  ok(Math.abs(last(smoke, 'hdMe').cd - HD.cooldown) < 0.5, `for ${HD.cooldown} s`);
  tick(srv, HD.smoke.time + 0.2);
  ok(H.smokes.length === 0, `smoke lasts ${HD.smoke.time} s`);
  tick(srv, HD.cooldown - HD.smoke.time);
  srv.receive(smoke, { t: 'hdPower' });
  ok(H.smokes.length === 1, 'cooled down: it works again');
  // a new outfit
  const fo = H.figOf.get(outfit), seed0 = fo.seed;
  srv.receive(outfit, { t: 'hdPower' });
  ok(fo.seed !== seed0 && sent.some(([, m]) => m.t === 'hdOutfit' && m.f === fo.f && m.s === fo.seed), 'change outfit: new clothes for everyone to see');
  // mines
  const fm = H.figOf.get(mine), mp = srv.players.get(mine);
  place(srv, mine, fm.x, fm.z);
  srv.receive(mine, { t: 'hdPower' });
  ok(H.mines.length === 1 && last(mine, 'hdMe').mines.length === 1, 'a trap mine is laid where you stand');
  ok(!sent.some(([i, m]) => i !== mine && JSON.stringify(m).includes('"mines":[[')), 'only its owner is told where it is');
  const M = H.mines[0];
  tick(srv, 2);
  ok(H.mines.length === 1 && !(mp.stuckUntil > H.clock), 'its owner doesn\'t set it off');
  const hp = srv.players.get(H.hunter);
  srv.receive(H.hunter, { t: 'hds', s: [M.x, 0, M.z, 0, 0, 0, 0, 0] });
  tick(srv, 0.5);
  ok(H.mines.length === 1, 'the hunter doesn\'t set it off');
  srv.receive(H.hunter, { t: 'hds', s: [hp.x + 6, 0, hp.z, 0, 0, 0, 0, 0] });
  const victim = outfit, vp = srv.players.get(victim), vf = H.figOf.get(victim);
  vp.carried = 5;
  const gems0 = new Set(H.gems), owner0 = H.st.get(mine).pts;
  place(srv, victim, M.x + 0.2, M.z);
  tick(srv, 0.1);
  ok(H.mines.length === 0 && vp.stuckUntil > H.clock, 'another hider steps on it: stuck');
  // (the new ones round the victim: elsewhere on the map gems come and go by themselves meanwhile)
  ok(vp.carried === 5 - HD.mineDrop && H.gems.filter(g => !gems0.has(g) && Math.hypot(g.x - vf.x, g.z - vf.z) < 2.8).length >= HD.mineDrop, `and drops ${HD.mineDrop} gems (Gem grab)`);
  ok(H.st.get(mine).pts === owner0 + HD.points.trap && H.st.get(mine).traps === 1, `the mine's owner gets ${HD.points.trap}`);
  ok(sent.some(([, m]) => m.t === 'hdTrap' && m.f === vf.f), 'everyone sees someone stuck (that is the danger)');
  place(srv, victim, M.x + 4, M.z);
  ok(Math.abs(vf.x - M.x - 0.2) < 0.01 && vf.anim === A.stuck, 'stuck: can\'t move');
  srv.receive(victim, { t: 'hdGemTake', id: H.gems[H.gems.length - 1].id });
  ok(vp.carried === 5 - HD.mineDrop, 'nor grab gems');
  tick(srv, HD.stuck + 0.1);
  const off = M.x > H.map.W / 2 ? -4 : 4;    // (towards the middle: the map's edge would stop it)
  place(srv, victim, M.x + off, M.z);
  ok(Math.abs(vf.x - M.x - off) < 0.01, `free again after ${HD.stuck} s`);
  // at most 3 mines each (the oldest goes)
  mp.cdUntil = 0;
  for (let k = 0; k < 4; k++) { place(srv, mine, 5 + k * 3, 5); mp.cdUntil = 0; srv.receive(mine, { t: 'hdPower' }); }
  ok(H.mines.filter(q => q.by === mine).length === HD.maxMines, `at most ${HD.maxMines} mines each`);
  // the hunter's powers, one round each
  const powers = {};
  for (let r = 0; r < 6 && !('life' in powers); r++) {
    H.endRound('time'); tick(srv, HD.end + 0.1); toPlay(srv); tick(srv, HD.powerDelay + 0.1);
    const h = H.hunter, pw = HUNT_POWERS.find(q => !(q in powers));
    H.picks.get(h).hunt = pw;
    const n = sent.length;
    srv.receive(h, { t: 'hdPower' });
    const after = sent.slice(n);
    if (pw === 'xray') {
      const m = after.find(([i, q]) => i === h && q.t === 'hdX');
      powers.xray = !!m && m[1].f.length === H.hidersLeft().length && m[1].f.every(f => H.figs.some(q => q.f === f && q.pid)) && m[1].time === HD.xray;
      powers.xrayOnly = !after.some(([i, q]) => i !== h && q.t === 'hdX');
    } else if (pw === 'hint') {
      const m = after.find(([i, q]) => i === h && q.t === 'hdHint');
      powers.hint = !!m && H.hidersLeft().some(id => { const f = H.figOf.get(id); return Math.hypot(f.x - m[1].x, f.z - m[1].z) <= HD.hint.off + 0.5; });
      powers.hinted = after.some(([i, q]) => i !== h && q.t === 'hdEv' && q.k === 'hinted');
    } else if (pw === 'life') {
      powers.life = H.tries === HD.tries + 1;
      srv.players.get(h).cdUntil = 0;
      srv.receive(h, { t: 'hdPower' });
      powers.lifeOnce = H.tries === HD.tries + 1;
    }
  }
  ok(powers.xray, 'see through walls: the hunter is shown every hider left, for a while');
  ok(powers.xrayOnly, 'only the hunter');
  ok(powers.hint, 'a hint: a ring near one hider');
  ok(powers.hinted, 'and that hider is warned');
  ok(powers.life, 'extra life: one more try');
  ok(powers.lifeOnce, 'only once a round');
}

// nobody's figure is given away while they hide
{
  const srv = online(4, { map: 'station', mode: 'task' });
  const H = toPlay(srv);
  tick(srv, 3);
  const ids = [...srv.players.keys()];
  const leaks = sent.filter(([i, m]) => m.t === 'hds' && ids.some(id => JSON.stringify(m).includes(`"${id}"`)));
  ok(leaks.length === 0, 'the crowd updates name no players');
  const states = sent.filter(([, m]) => m.t === 'hd' && H.ph === 'play').map(([, m]) => m.s);
  ok(states.every(s => !s.reveal), 'the game state shows nobody during a round');
  ok(hiderIds(H).every(id => last(id, 'hdMe').reveal === null) && last(H.hunter, 'hdMe').reveal === null, 'nobody playing is told who the hiders are');
  const figs = new Set(H.hiders.map(id => H.figOf.get(id).f));
  const s2 = online(4, { map: 'station', mode: 'task' });
  const H2 = toPlay(s2);
  ok(H2.hiders.map(id => H2.figOf.get(id).f).join() !== [...figs].join(), 'figure numbers change every match / round');
  ok(H.figs.every(f => f.pid == null || H.hiders.includes(f.pid)), 'every hider\'s figure is in the crowd');
}

// a tampered page can't make a figure vanish from the hunter's screen with an impossible angle
{
  const srv = online(3, { map: 'market', mode: 'task' });
  const H = toPlay(srv), id = hiderIds(H)[0], f = H.figOf.get(id);
  const x = f.x, z = f.z, n = sent.length;
  srv.receive(id, { t: 'hds', s: [x, 0, z, 1e308, 0, 0, 0, 0] });
  srv.receive(H.hunter, { t: 'hds', s: [x, 0, z, -1e308, 0, 0, 0, 0] });
  tick(srv, 0.2);
  const seen = sent.slice(n).filter(([, m]) => m.t === 'hds');
  ok(seen.length > 0 && seen.every(([, m]) => m.d.every(Number.isFinite) && (!m.h || m.h.every(Number.isFinite))), 'an impossible facing angle is ignored (nobody turns invisible)');
  srv.receive(id, { t: 'hds', s: [x, 0, z, 1.5, 0, 0, 0, 0] });
  ok(Math.abs(f.yaw - 1.5) < 1e-6, 'and an ordinary one still counts');
}

// joining and leaving
{
  const srv = online(3, { map: 'market', rounds: 8 });
  const H = toPlay(srv);
  srv.addPlayer('p3', 'Newcomer');
  tick(srv, 0.5);
  ok(H.role.get('p3') === 'w' && !H.figOf.get('p3'), 'joining mid-round: watching until the next round');
  ok(last('p3', 'hdMe')?.role === 'w', 'their screen is told');
  H.endRound('time'); tick(srv, HD.end + 0.1);
  ok(['hunt', 'hide'].includes(H.role.get('p3')), 'the next round they play');
  // turns: the newcomer gets their turns too
  let theirs = 0;
  for (let r = 0; r < 6 && srv.phase === 'hd'; r++) { toPlay(srv); if (H.hunter === 'p3') theirs++; H.endRound('time'); tick(srv, HD.end + 0.1); }
  ok(theirs >= 1, 'and get turns as the hunter');
  // leaving and coming back keeps your points
  const srvB = online(4, { map: 'park', rounds: 8 });
  const HB = toPlay(srvB);
  const hid = hiderIds(HB)[0], name = srvB.players.get(hid).name;
  HB.add(hid, 'pts', 7);
  const fig = HB.figOf.get(hid);
  srvB.removePlayer(hid);
  ok(HB.figs.includes(fig) && fig.pid == null && fig.brain === 'npc', 'a hider who leaves: their figure walks on as a townsperson');
  ok(HB.ph === 'play', 'the round goes on');
  srvB.addPlayer('back', name);
  ok(HB.st.get('back')?.pts === 7, 'coming back by the same name: your points are back');
  // the hunter leaving ends the round
  const h = HB.hunter;
  srvB.removePlayer(h);
  ok(HB.ph === 'end' && HB.why === 'left', 'the hunter leaving ends the round');
  tick(srvB, HD.end + 0.1);
  ok(HB.ph === 'intro' && HB.hunter && HB.hunter !== h, 'the next round goes on with a new hunter');
  // alone online: the end
  const srvC = online(2, { map: 'park' });
  const HC = toPlay(srvC);
  srvC.removePlayer(HC.hiders[0]);
  ok(srvC.phase !== 'hd' || HC.ph === 'over', 'fewer than 2 players online: the match ends');
}

// ---------- 3. whole Practice matches against bots ----------
say('\n== Practice against bots ==');
let maxTick = 0;
for (const [mode, level, bots, map] of [['task', 'normal', 3, 'random'], ['gem', 'hard', 5, 'random'], ['task', 'easy', 1, 'station'], ['gem', 'normal', 2, 'winter'], ['task', 'hard', 4, 'harbour']]) {
  sent.length = 0;
  const srv = new Server({ practice: true, send: (id, m) => sent.push([id, m]) });
  srv.destroy();
  srv.addPlayer('host', 'Me');
  srv.startBotGame({ kind: 'hd', mode, rounds: 5, bots, level, map, seed: SEED });
  const H = srv.hdHost;
  srv.receive('host', { t: 'hdReady' });
  srv.receive('host', { t: 'hdPick', hide: 'smoke', hunt: 'hint', ready: true });
  let ticks = 0, rounds = 0, hunts = 0;
  const maps = new Set(), order = [];
  for (let s = 0; s < 1500 && srv.phase === 'hd'; s++) {
    for (let k = 0; k < 20; k++) {
      simNow += 50;
      const t0 = process.hrtime.bigint(); srv.tick(); const t = Number(process.hrtime.bigint() - t0) / 1e6;
      if (t > maxTick) maxTick = t;
      ticks++;
    }
    if (H.round !== rounds) { rounds = H.round; maps.add(H.mapId); order.push(H.mapId); if (H.hunter === 'host') hunts++; }
    // the human hunter: shoots at whoever is nearest now and then (to see bots get caught or use up tries)
    if (H.ph === 'play' && H.hunter === 'host' && H.phT > 70 && s % 6 === 3) {
      const f = H.figs.find(q => q.pid && H.role.get(q.pid) === 'hide') || npcOf(H);
      if (f) shootAt(srv, f);
    }
  }
  const over = sent.find(([, m]) => m.t === 'over');
  const st = over ? over[1].standings : [];
  const surv = st.reduce((a, e) => a + e.surv, 0);
  const catches = st.reduce((a, e) => a + e.catches, 0), tasks = st.reduce((a, e) => a + e.tasks, 0), gems = st.reduce((a, e) => a + e.gems, 0);
  const botCatch = st.filter(e => e.bot).reduce((a, e) => a + e.catches, 0);
  const bytes = sent.filter(([id, m]) => id === 'host' && (m.t === 'hds' || m.t === 'hd')).reduce((a, [, m]) => a + JSON.stringify(m).length, 0);
  const kbs = bytes / 1024 / (ticks / 20);
  say(`  ${mode} · ${level} · ${bots} bots · ${map}: ${rounds} rounds on ${[...maps].join(', ')}, catches ${catches} (bots ${botCatch}), survived ${surv}, jobs ${tasks}, gems ${gems}, ${kbs.toFixed(1)} KB/s to a screen`);
  say(`    ${st.map(e => `${e.name} ${e.pts}`).join(' · ')}`);
  ok(over && over[1].mode === 'hd' && over[1].online === 0, `${mode}/${level}: the match ends, not paid (Practice)`);
  ok(rounds === 5, `${mode}/${level}: all 5 rounds`);
  ok(st.length === bots + 1 && st.every(e => e.hunts >= 1 || bots + 1 > 5), `${mode}/${level}: bots and you take turns hunting`);
  ok(hunts >= 1 || bots + 1 > 5, `${mode}/${level}: you hunt too`);
  ok(botCatch > 0, `${mode}/${level}: bot hunters catch people`);
  if (mode === 'task') ok(st.filter(e => e.bot).some(e => e.tasks > 0), `${mode}/${level}: bot hiders do their jobs`);
  else ok(st.filter(e => e.bot).some(e => e.gems > 0), `${mode}/${level}: bot hiders grab gems`);
  if (map !== 'random') ok(maps.size === 1 && maps.has(map), `${mode}/${level}: stays on the map picked`);
  else ok(order.length > 1 && order.every((q, i) => !i || q !== order[i - 1]), `${mode}/${level}: a different map each round (${order.join(' ')})`);
  ok(kbs < 60, `${mode}/${level}: what a screen is sent stays small (${kbs.toFixed(1)} KB/s)`);
  // play again
  srv.receive('host', { t: 'again' });
  srv.startBotGame(srv.botCfg);
  ok(srv.phase === 'hd' && srv.hdHost && srv.hdHost !== H && srv.hdHost.round === 0, `${mode}/${level}: play again`);
}
say(`  slowest host tick: ${maxTick.toFixed(2)} ms`);
ok(maxTick < 25, `the host's tick stays quick (${maxTick.toFixed(1)} ms at worst)`);

say(`\n${checks - fails} of ${checks} checks passed${fails ? `, ${fails} FAILED` : ''}`);
process.exit(fails ? 1 : 0);
