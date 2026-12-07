// Conquest checks, no graphics:  node check_conquest.mjs
//  1. the maps: every fixed map is the same every time, land and sea in sensible shares, the archipelago really is
//     islands, the run-length code the screens get comes back exactly
//  2. the rules on the real host code (server.js + cqhost.js) with pretend players: the mode lock (cqOk) and room
//     size, picking a start (not on water, not next to someone else, moving it), the spawn phase ending (no pick = a
//     spot is picked for you), growing into empty land, pulling back (a fifth lost), attacks meeting head on,
//     buildings (own land, gold, the coast for ports, spacing, prices rising, changing hands with the land),
//     alliances (asked, accepted, no attacks, armies turning back, broken = easier to take, running out), boats
//     (need a port, sail round to another island, land and fight on, at most 3), a nation conquered (out, its gold
//     to the winner), late joiners (a nation in the spawn phase, watching after), leaving (a bot takes over) and
//     coming back (yours again), the end (time, 80 % of the land, every player out) and the results
//  3. whole games of bot nations on every map and difficulty: nothing breaks, land fills up, wars happen, the
//     host's step stays quick
let simNow = 0;
globalThis.performance = { now: () => simNow };
const { makeCqMap, CQ_MAP_IDS, CQ_MAPS, rle, unrle, WATER, waterBodies } = await import('./cqmap.js');
const { ConquestHost, CQ } = await import('./cqhost.js');
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');

let fails = 0, passes = 0;
const say = (s) => console.log(s);
function ok(c, what) { if (c) passes++; else { fails++; say(`  FAIL: ${what}`); } }

// ---------- 1. the maps ----------
say('== maps ==');
for (const id of CQ_MAP_IDS) {
  const a = makeCqMap(id, 77), b = makeCqMap(id, 77);
  ok(a.t.every((v, i) => v === b.t[i]), `${id}: the same twice`);
  const share = a.land / a.t.length;
  ok(share > 0.25 && share < 0.6, `${id}: land is ${(share * 100).toFixed(0)}% of the map`);
  let edge = true;
  for (let x = 0; x < a.W; x++) for (const y of [0, 1, a.H - 2, a.H - 1]) if (a.t[y * a.W + x] !== WATER) edge = false;
  for (let y = 0; y < a.H; y++) for (const x of [0, 1, a.W - 2, a.W - 1]) if (a.t[y * a.W + x] !== WATER) edge = false;
  ok(edge, `${id}: water all round the edge (land tiles never touch it)`);
  const back = unrle(rle(a.t), a.t.length);
  ok(back.every((v, i) => v === a.t[i]), `${id}: the run-length code comes back exactly`);
  say(`  ${CQ_MAPS[id].name}: ${(share * 100).toFixed(0)}% land`);
}
{
  const r1 = makeCqMap('random', 1), r2 = makeCqMap('random', 2);
  ok(r1.t.some((v, i) => v !== r2.t[i]), 'random: a new world with each seed');
  const own = new Int16Array(100).fill(-1); own[5] = 3; own[6] = 11;
  ok(unrle(rle(own), 100, Int16Array).every((v, i) => v === own[i]), 'the owners\' run-length code (negatives) comes back exactly');
  // the archipelago: several islands of a good size
  const h = new ConquestHost({ players: new Map(), send() {}, broadcast() {}, cqOver() {} }, { map: 'shards', nations: 4 });
  const big = h.countMasses().filter(n => n >= 200).length;
  ok(big >= 6, `The Shards: ${big} islands of 200+ tiles`);
}

// ---------- 2. the rules on the real host code ----------
say('\n== the rules (server.js + cqhost.js) ==');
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
const toasts = (id) => sent.filter(([to, m]) => to === id && m.t === 'toast').map(([, m]) => m.text);
const N = (srv, id) => srv.cqHost.nationOf(id);
// a land tile of `o` (-1 = empty land) next to nation n, on the same landmass
function nextTo(h, n, o) {
  const W = h.W;
  for (const i of n.border) for (const k of [i - 1, i + 1, i - W, i + W]) if (h.own[k] === o && h.t[k] !== WATER) return k;
  return -1;
}
function landTile(h, pred) { for (let i = 0; i < h.t.length; i++) if (h.t[i] !== WATER && pred(i)) return i; return -1; }

// the mode lock and the room size
{
  const s = room(2);
  s.receive('p0', { t: 'settings', mode: 'cq' });
  ok(s.settings.mode !== 'cq', 'without cqOk the room can\'t pick Conquest');
  s.receive('p0', { t: 'settings', cqOk: true, mode: 'cq', cqMap: 'twins', cqNations: 6 });
  ok(s.settings.mode === 'cq' && s.settings.cqMap === 'twins' && s.settings.cqNations === 6, 'with cqOk: Conquest, its map and nations');
  s.receive('p0', { t: 'settings', cqNations: 99, cqMap: 'nowhere' });
  ok(s.settings.cqNations === 6 && s.settings.cqMap === 'twins', 'bad numbers / maps are ignored');
  ok(s.roomMax() === RULES.cq.maxPlayers, `the room takes ${RULES.cq.maxPlayers}`);
  s.receive('p1', { t: 'settings', cqOk: false });
  ok(s.settings.mode === 'cq', 'only the leader changes the settings');
  s.receive('p0', { t: 'settings', cqOk: false });
  ok(s.settings.mode !== 'cq', 'cqOk dropped: back to another mode');
  const one = room(1);
  one.receive('p0', { t: 'settings', cqOk: true, mode: 'cq' });
  one.receive('p0', { t: 'startMatch' });
  ok(!one.cq, 'online alone it doesn\'t start (Practice is for that)');
}

// an online game: 2 players, 6 nations, Crownland
const srv = room(2);
srv.receive('p0', { t: 'settings', cqOk: true, mode: 'cq', cqMap: 'crown', cqNations: 6 });
srv.receive('p0', { t: 'startMatch' });
const h = srv.cqHost;
ok(srv.cq && srv.phase === 'cq' && h && h.N.length === 6, 'started: 6 nations');
const startMsg = sent.find(([id, m]) => id === 'p1' && m.t === 'start');
ok(startMsg && startMsg[1].mode === 'cq' && startMsg[1].cq && startMsg[1].cq.map && startMsg[1].cq.own, 'the start message carries the map and the owners');
ok(h.N.filter(n => n.bot).every(n => n.spawned), 'the bots picked where they start');
const me = N(srv, 'p0'), you = N(srv, 'p1');
ok(me && you && !me.spawned, 'each player has a nation, not placed yet');
// picking a start
{
  const water = h.t.indexOf(WATER);
  srv.receive('p0', { t: 'cqSpawn', i: water });
  ok(!me.spawned, 'a start on water is refused');
  const bot = h.N.find(n => n.bot);
  srv.receive('p0', { t: 'cqSpawn', i: bot.spawn + 3 });
  ok(!me.spawned, 'a start next to another nation is refused');
  // (inland: all the start's circle is land)
  const inland = (i) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (h.t[i + dy * h.W + dx] === WATER) return false; return true; };
  const far = (i) => h.canSpawn(me, i) && h.mass[i] === h.mass[bot.spawn] && inland(i);
  const a = landTile(h, far);
  srv.receive('p0', { t: 'cqSpawn', i: a });
  ok(me.spawned && me.tiles > 30 && h.bld[a] === 1, `a start: ${me.tiles} tiles round a capital`);
  const b = landTile(h, (i) => far(i) && Math.abs(i % h.W - a % h.W) > 20);
  srv.receive('p0', { t: 'cqSpawn', i: b });
  ok(me.spawn === b && h.own[a] !== me.i && h.bld[a] === 0, 'picking again moves it (the old land and capital go)');
  srv.receive('p0', { t: 'cqAttack', i: b, r: 0.5 });
  ok(me.attacks.length === 0, 'no attacks in the spawn phase');
}
tick(srv, CQ.spawnTime + 0.2);
ok(h.ph === 'play' && you.spawned && you.tiles > 0, 'the spawn phase ends; a player who didn\'t pick gets a spot');
ok(sent.some(([, m]) => m.t === 'cqt' && Array.isArray(m.c)), 'the screens get the changed tiles every step');
// growing into empty land
{
  const t0 = me.tiles, tr0 = me.troops;
  const k = nextTo(h, me, -1);
  srv.receive('p0', { t: 'cqAttack', i: k, r: 0.5 });
  ok(me.attacks.length === 1 && me.attacks[0].to === -1 && me.troops < tr0 * 0.55, 'half the army goes to empty land');
  tick(srv, 3);
  ok(me.tiles > t0 + 50, `it grows (${t0} → ${me.tiles} tiles)`);
  tick(srv, 20);
  ok(me.attacks.length === 0, 'the attack ends when its troops are used up');
  ok(me.troops > 0 && me.troops <= me.cap * 1.05, 'troops grow back toward the cap');
  // pulling back
  srv.receive('p0', { t: 'cqAttack', i: nextTo(h, me, -1), r: 1 });
  const out = me.attacks[0] ? me.attacks[0].troops : 0, before = me.troops;
  srv.receive('p0', { t: 'cqCancel', to: -1 });
  ok(me.attacks.length === 0 && Math.abs(me.troops - before - Math.floor(out * 0.8)) < 2, 'pulling back returns 4/5 of them');
}
// buildings
{
  me.gold = 0;
  const inner = [...Array(h.t.length).keys()].find(i => h.own[i] === me.i && !me.border.has(i) && h.canBuild(Object.assign({}, me, { gold: 1e9 }), i, 'city') === true);
  srv.receive('p0', { t: 'cqBuild', i: inner, k: 'city' });
  ok(!h.bld[inner], 'no gold, no city');
  me.gold = 5000;
  const c0 = me.cities, cap0 = 1200 + 55 * Math.pow(me.tiles, 0.82) + CQ.cityCap * me.cities;
  srv.receive('p0', { t: 'cqBuild', i: inner, k: 'city' });
  ok(h.bld[inner] === 1 && me.cities === c0 + 1 && me.gold === 5000 - CQ.build.city.cost, 'a city: paid for');
  tick(srv, 0.2);
  ok(me.cap > cap0 + CQ.cityCap * 0.9, 'a city raises the troop cap');
  ok(h.price(me, 'city') > CQ.build.city.cost, 'the next city costs more');
  srv.receive('p0', { t: 'cqBuild', i: inner + 1, k: 'fort' });
  ok(!h.bld[inner + 1], 'too close to another building');
  const enemyTile = [...Array(h.t.length).keys()].find(i => h.own[i] >= 0 && h.own[i] !== me.i);
  srv.receive('p0', { t: 'cqBuild', i: enemyTile, k: 'fort' });
  ok(!h.bld[enemyTile], 'not on someone else\'s land');
  const inland = [...Array(h.t.length).keys()].find(i => h.own[i] === me.i && !h.coast[i] && h.canBuild(me, i, 'fort') === true);
  srv.receive('p0', { t: 'cqBuild', i: inland, k: 'port' });
  ok(!h.bld[inland], 'a port only on the coast');
}
// a straight fight: we take a neighbour's land, buildings change hands, a nation is conquered
{
  // make the other player our neighbour on a fresh small map of our own: put them right beside us
  const v = you;
  h.ph = 'spawn'; h.clearSpawn(v);
  const spot = [...Array(h.t.length).keys()].find(i => h.own[i] === -1 && h.t[i] !== WATER && h.mass[i] === h.mass[me.spawn] && [i - 1, i + 1, i - h.W, i + h.W].some(k => h.own[k] === me.i));
  h.placeSpawn(v, spot);
  h.ph = 'play';
  v.troops = 200; me.troops = 60000; me.gold = 0; v.gold = 777;
  const cap = v.spawn;
  ok(h.bld[cap] === 1 && v.cities === 1, 'their capital is theirs');
  // they attack us while we attack them: the armies meet first
  srv.receive('p1', { t: 'cqAttack', i: nextTo(h, v, me.i), r: 1 });
  const theirs = v.attacks.find(a => a.to === me.i);
  ok(theirs && theirs.troops > 0, 'they attack us');
  srv.receive('p0', { t: 'cqAttack', i: nextTo(h, me, v.i), r: 0.5 });
  ok(!v.attacks.find(a => a.to === me.i), 'our bigger army meets theirs head on: theirs is gone');
  for (let k = 0; k < 400 && v.alive; k++) tick(srv, 0.1);
  ok(!v.alive && v.tiles === 0, 'conquered: they are out');
  ok(h.own[cap] === me.i && h.bld[cap] === 1 && me.cities >= 2, 'their capital is ours now');
  ok(me.gold >= 777, 'their gold comes to us');
  ok(sent.some(([, m]) => m.t === 'cqEv' && m.k === 'out' && m.n === v.i && m.by === me.i), 'everyone is told');
  srv.receive('p1', { t: 'cqAttack', i: nextTo(h, me, -1), r: 1 });
  ok(v.attacks.length === 0, 'someone out can\'t order anything');
}
// alliances (with a bot), and the bots' answers
{
  const bot = h.N.find(n => n.bot && n.alive);
  me.troops = Math.max(me.troops, 20000); bot.troops = me.troops * 0.5;          // (a bot says yes to someone stronger)
  srv.receive('p0', { t: 'cqAlly', n: bot.i });
  ok(me.asks.has(bot.i), 'alliance asked');
  tick(srv, 4);
  ok(h.allied(me, bot) && h.allied(bot, me), 'the stronger bot said yes');
  const tile = landTile(h, i => h.own[i] === bot.i);
  srv.receive('p0', { t: 'cqAttack', i: tile, r: 0.3 });
  ok(!me.attacks.some(a => a.to === bot.i), 'no attacking an ally');
  ok(toasts('p0').some(t => /allied/.test(t)), '... and you are told why');
  srv.receive('p0', { t: 'cqBreak', n: bot.i });
  ok(!h.allied(me, bot) && me.traitor > h.clock, 'broken: allies no more, and our land is easier to take for a while');
  const d = h.tileCost(bot, me.i, [...me.border][0]);
  me.traitor = 0;
  ok(d < h.tileCost(bot, me.i, [...me.border][0]), 'a traitor\'s land costs less to take');
  // two players: asked, accepted, armies on the way turn back, the alliance runs out
  const s2 = room(2, false);
  s2.receive('p0', { t: 'settings', cqOk: true, mode: 'cq', cqMap: 'crown', cqNations: 4 });
  s2.receive('p0', { t: 'startMatch' });
  const h2 = s2.cqHost, a = N(s2, 'p0'), b = N(s2, 'p1');
  tick(s2, CQ.spawnTime + 0.2);
  sent.length = 0;
  b.attacks.push({ to: a.i, troops: 500 });
  const bt = b.troops;
  s2.receive('p0', { t: 'cqAlly', n: b.i });
  ok(sent.some(([id, m]) => id === 'p1' && m.t === 'cqAsk' && m.from === a.i), 'the other player is asked');
  s2.receive('p1', { t: 'cqAlly', n: a.i });
  ok(h2.allied(a, b), 'they said yes');
  ok(!b.attacks.some(q => q.to === a.i) && b.troops >= bt + 499, 'their army on the way to us turned back');
  tick(s2, CQ.allyTime + 1);
  ok(!h2.allied(a, b), `the alliance ends after ${CQ.allyTime} s`);
  s2.receive('p0', { t: 'cqAlly', n: b.i });
  s2.receive('p1', { t: 'cqDeny', n: a.i });
  ok(!h2.allied(a, b) && !a.asks.has(b.i), 'a no is a no');
}
// boats: the Twin Isles, from one island to the other
{
  const s3 = room(1, true);
  s3.startBotGame({ kind: 'cq', map: 'twins', nations: 2, level: 'easy', spawnTime: 1 });
  const h3 = s3.cqHost, a = N(s3, 'p0'), bot = h3.N.find(n => n.bot);
  ok(s3.cq && h3.N.length === 2, 'Practice: you and a bot nation');
  // our start on the west island, the bot far away on the east one
  const west = landTile(h3, i => i % h3.W < 60 && h3.coast[i] && h3.canSpawn(a, i));
  s3.receive('p0', { t: 'cqSpawn', i: west });
  h3.ph = 'spawn'; h3.clearSpawn(bot); h3.placeSpawn(bot, landTile(h3, i => i % h3.W > 200 && h3.canSpawn(bot, i)));
  bot.think = 1e9;       // (the bot sits still)
  tick(s3, 1.2);
  ok(h3.ph === 'play' && h3.mass[a.spawn] !== h3.mass[bot.spawn], 'two nations on two islands');
  const target = landTile(h3, i => h3.mass[i] === h3.mass[bot.spawn] && h3.own[i] === -1 && h3.coast[i]);
  s3.receive('p0', { t: 'cqAttack', i: target, r: 0.5 });
  ok(h3.boats.length === 0 && toasts('p0').some(t => /port/.test(t)), 'no port, no boat (and you are told)');
  a.gold = 5000;
  const port = [...Array(h3.t.length).keys()].find(i => h3.own[i] === a.i && h3.coast[i] && h3.canBuild(a, i, 'port') === true);
  ok(port != null, 'there is a coast on our land');
  s3.receive('p0', { t: 'cqBuild', i: port, k: 'port' });
  ok(h3.bld[port] === 3 && a.ports.length === 1, 'a port');
  a.troops = 8000;
  s3.receive('p0', { t: 'cqAttack', i: target, r: 0.5 });
  ok(h3.boats.length === 1 && h3.boats[0].troops === 4000, 'a boat sails with half the army');
  const path = h3.boats[0].path;
  ok(path.slice(1, -1).every(k => h3.t[k] === WATER), 'its whole way is on water');
  s3.receive('p0', { t: 'cqAttack', i: target, r: 0.1 }); s3.receive('p0', { t: 'cqAttack', i: target, r: 0.1 });
  s3.receive('p0', { t: 'cqAttack', i: target, r: 0.1 });
  ok(h3.boats.length === CQ.maxBoats, `at most ${CQ.maxBoats} boats at sea`);
  const before = a.tiles;
  tick(s3, path.length / CQ.boatSpeed + 6);
  const onIsland = [...Array(h3.t.length).keys()].filter(i => h3.own[i] === a.i && h3.mass[i] === h3.mass[bot.spawn]).length;
  ok(onIsland > 20 && a.tiles > before, `landed and spreading on the other island (${onIsland} tiles there)`);
  // an attack on the bot from the beach goes over land now
  s3.receive('p0', { t: 'cqAttack', i: bot.spawn, r: 0.2 });
  ok(a.attacks.some(q => q.to === bot.i) || h3.boats.some(q => q.n === a.i), 'and from there we can reach the bot');
}
// late joiners, leaving and coming back
{
  const s4 = room(2);
  s4.receive('p0', { t: 'settings', cqOk: true, mode: 'cq', cqMap: 'ring', cqNations: 12 });
  s4.receive('p0', { t: 'startMatch' });
  const h4 = s4.cqHost;
  ok(h4.N.length === 12, '12 nations');
  s4.addPlayer('p2', 'Late');
  const c = N(s4, 'p2');
  ok(c && !c.bot && h4.N.length === 12, 'joining in the spawn phase of a full game: a bot\'s nation is yours');
  tick(s4, CQ.spawnTime + 0.2);
  s4.addPlayer('p3', 'Later');
  ok(!N(s4, 'p3') && sent.some(([id, m]) => id === 'p3' && m.t === 'start' && m.mode === 'cq'), 'joining during play: you watch');
  const b = N(s4, 'p1');
  s4.removePlayer('p1');
  ok(b.bot && b.id == null && b.alive, 'leaving: a bot rules the nation');
  tick(s4, 5);
  s4.addPlayer('p1b', 'Player1');
  ok(b.id === 'p1b' && !b.bot, 'coming back by the same name: it is yours again');
  // every player out = over
  for (const n of h4.N) if (n.human) { n.troops = 0; }
  const pl = h4.N.filter(n => n.human);
  sent.length = 0;
  for (const n of pl) for (let i = 0; i < h4.own.length; i++) if (h4.own[i] === n.i) h4.setOwner(i, h4.N.find(q => q.bot && q.alive).i);
  tick(s4, 0.2);
  const over = sent.find(([, m]) => m.t === 'over');
  ok(over && over[1].mode === 'cq' && over[1].reason === 'out' && s4.phase === 'over', 'every player conquered: the game is over');
  ok(over && over[1].standings.length === 12 && over[1].standings[0].alive, 'the results: every nation, standing ones first');
}
// the end: time, and 80 % of the land
{
  const s5 = room(1, true);
  s5.startBotGame({ kind: 'cq', map: 'crown', nations: 4, level: 'normal', spawnTime: 1, matchTime: 30 });
  sent.length = 0;
  tick(s5, 32);
  const over = sent.find(([, m]) => m.t === 'over');
  ok(over && over[1].reason === 'time', 'the time runs out: over');
  const st = over ? over[1].standings : [];
  ok(st.length === 4 && st.every((r, k) => k === 0 || !r.alive || !st[k - 1].alive || st[k - 1].tiles >= r.tiles), 'the most land first');
  s5.receive('p0', { t: 'restart' });
  ok(s5.cq && s5.cqHost && s5.cqHost.ph === 'spawn', 'Play again: a new game');
  const h5 = s5.cqHost, a = N(s5, 'p0');
  tick(s5, 1.2);
  sent.length = 0;
  for (let i = 0; i < h5.own.length && a.tiles < h5.map.land * CQ.winShare; i++) if (h5.t[i] !== WATER && h5.own[i] !== a.i) {
    const o = h5.own[i];
    if (o >= 0 && h5.N[o].tiles === 1) continue;       // (leave them one tile each)
    h5.setOwner(i, a.i);
  }
  tick(s5, 0.2);
  const o2 = sent.find(([, m]) => m.t === 'over');
  ok(o2 && o2[1].reason === 'land' && o2[1].standings[0].id === 'p0', `${CQ.winShare * 100}% of the land: you win at once`);
}

// ---------- 3. whole games of bot nations ----------
say('\n== bot games (every map, every difficulty) ==');
for (const map of CQ_MAP_IDS) {
  for (const level of ['easy', 'normal', 'hard']) {
    const res = { r: null };
    const hb = new ConquestHost({ players: new Map(), send() {}, broadcast() {}, cqOver(r) { res.r = r; } }, { map, nations: 12, level, seed: 9 });
    let worst = 0, wars = 0, filled = null, err = null;
    try {
      for (let s = 0; s < 6300 && hb.ph !== 'over'; s++) {
        const t0 = Date.now();
        hb.step(0.1);
        worst = Math.max(worst, Date.now() - t0);
        if (hb.ph === 'play') {
          for (const n of hb.N) for (const a of n.attacks) if (a.to >= 0) wars++;
          if (filled == null && hb.N.reduce((s2, n) => s2 + n.tiles, 0) > hb.map.land * 0.95) filled = hb.clock;
        }
      }
    } catch (e) { err = e; }
    ok(!err, `${map} ${level}: no errors${err ? ` (${err.stack})` : ''}`);
    ok(res.r && ['time', 'land', 'last'].includes(res.r.reason), `${map} ${level}: it ends (${res.r && res.r.reason})`);
    ok(filled != null && filled < 300, `${map} ${level}: 95% of the land taken by ${filled == null ? 'never' : Math.round(filled) + ' s'}`);
    ok(wars > 0, `${map} ${level}: nations go to war`);
    ok(worst < 60, `${map} ${level}: the slowest step took ${worst} ms`);
    const top = res.r ? res.r.standings[0] : null;
    say(`  ${map} ${level}: ${res.r && res.r.reason}, ${top ? `${top.name} ${top.pct}%` : ''}, ${res.r ? res.r.standings.filter(q => !q.alive).length : 0} conquered, land filled at ${Math.round(filled)} s, slowest step ${worst} ms`);
  }
}

say(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
