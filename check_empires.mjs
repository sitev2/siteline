// Empires checks, no graphics:  node check_empires.mjs
//  1. the maps: every fixed map is the same every time, sensible land shares, water round the edge, the islands map
//     really is islands, the run-length code comes back exactly
//  2. the rules on the real host code (server.js + emhost.js) with pretend players: the mode lock (emOk) and room size,
//     starting, growing, research (prices, what each needs, what it does), buildings incl. silos and SAM sites
//     (locked until researched), missiles (wreck buildings, kill troops, silo reload), nukes (land wiped, fallout nobody
//     can take until it clears, everyone warned), SAM sites shooting strikes down, warships (built at a port, sink
//     enemy boats and warships, sent across the sea), alliances (until broken, at most 2, gifts of gold and troops,
//     betrayal: easier to take, gold halved, nobody allies with a traitor), embargo and trade, quick messages (one to
//     allies only), late joiners, leaving and coming back, the endings (time with allies sharing the win, 80 % of the
//     land, everyone left allied, every player out) and Play again
//  3. whole games of bot nations on every map and difficulty: nothing breaks, they last about 20 minutes, the bots
//     research, build silos / SAMs / warships and strike; the host's step stays quick
let simNow = 0;
globalThis.performance = { now: () => simNow };
const { rle, unrle, WATER } = await import('./cqmap.js');
const { EmpireHost, EM, EM_MAPS, EM_MAP_IDS, makeEmMap, EM_SAYS, SAY_ALLIES } = await import('./emhost.js');
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');

let fails = 0, passes = 0;
const say = (s) => console.log(s);
function ok(c, what) { if (c) passes++; else { fails++; say(`  FAIL: ${what}`); } }
const quick = process.argv.includes('quick');

// ---------- 1. the maps ----------
say('== maps ==');
for (const id of EM_MAP_IDS) {
  const a = makeEmMap(id, 77), b = makeEmMap(id, 77);
  ok(a.W === 300 && a.H === 200, `${id}: 300 × 200 tiles`);
  ok(a.t.every((v, i) => v === b.t[i]), `${id}: the same twice`);
  const share = a.land / a.t.length;
  ok(share > 0.25 && share < 0.6, `${id}: land is ${(share * 100).toFixed(0)}% of the map`);
  let edge = true;
  for (let x = 0; x < a.W; x++) for (const y of [0, 1, a.H - 2, a.H - 1]) if (a.t[y * a.W + x] !== WATER) edge = false;
  for (let y = 0; y < a.H; y++) for (const x of [0, 1, a.W - 2, a.W - 1]) if (a.t[y * a.W + x] !== WATER) edge = false;
  ok(edge, `${id}: water all round the edge`);
  ok(unrle(rle(a.t), a.t.length).every((v, i) => v === a.t[i]), `${id}: the run-length code comes back exactly`);
  say(`  ${EM_MAPS[id].name}: ${(share * 100).toFixed(0)}% land`);
}
{
  const r1 = makeEmMap('random', 1), r2 = makeEmMap('random', 2);
  ok(r1.t.some((v, i) => v !== r2.t[i]), 'random: a new world with each seed');
  const h = new EmpireHost({ players: new Map(), send() {}, broadcast() {}, emOver() {} }, { map: 'isles', nations: 4 });
  const big = h.countMasses().filter(n => n >= 250).length;
  ok(big >= 6, `Thousand Isles: ${big} islands of 250+ tiles`);
  const t3 = new EmpireHost({ players: new Map(), send() {}, broadcast() {}, emOver() {} }, { map: 'triad', nations: 4 });
  ok(t3.countMasses().filter(n => n >= 2000).length >= 3, 'Three Realms: three big lands');
}

// ---------- 2. the rules on the real host code ----------
say('\n== the rules (server.js + emhost.js) ==');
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
const evs = (k) => sent.filter(([, m]) => m.t === 'emEv' && m.k === k).map(([, m]) => m);
const N = (srv, id) => srv.emHost.nationOf(id);
function nextTo(h, n, o) {
  const W = h.W;
  for (const i of n.border) for (const k of [i - 1, i + 1, i - W, i + W]) if (h.own[k] === o && h.t[k] !== WATER) return k;
  return -1;
}
function landTile(h, pred) { for (let i = 0; i < h.t.length; i++) if (h.t[i] !== WATER && pred(i)) return i; return -1; }
const inner = (h, n, kind = 'city') => [...Array(h.t.length).keys()].find(i => h.own[i] === n.i && !n.border.has(i) && h.canBuild(Object.assign(Object.create(Object.getPrototypeOf(n)), n, { gold: 1e9, tech: new Set(EM_TECH_ALL) }), i, kind) === true);
const EM_TECH_ALL = Object.keys(EM.tech);

// the mode lock and the room size
{
  const s = room(2);
  s.receive('p0', { t: 'settings', mode: 'em' });
  ok(s.settings.mode !== 'em', 'without emOk the room can\'t pick Empires');
  s.receive('p0', { t: 'settings', emOk: true, mode: 'em', emMap: 'triad', emNations: 12 });
  ok(s.settings.mode === 'em' && s.settings.emMap === 'triad' && s.settings.emNations === 12, 'with emOk: Empires, its map and nations');
  s.receive('p0', { t: 'settings', emNations: 99, emMap: 'nowhere' });
  ok(s.settings.emNations === 12 && s.settings.emMap === 'triad', 'bad numbers / maps are ignored');
  ok(s.roomMax() === RULES.em.maxPlayers && RULES.em.maxPlayers === 8, 'the room takes 8 people');
  s.receive('p0', { t: 'settings', emOk: false });
  ok(s.settings.mode !== 'em', 'emOk dropped: back to another mode');
  const one = room(1);
  one.receive('p0', { t: 'settings', emOk: true, mode: 'em' });
  one.receive('p0', { t: 'startMatch' });
  ok(!one.em, 'online alone it doesn\'t start (Practice is for that)');
  const nine = room(9);
  nine.receive('p0', { t: 'settings', emOk: true, mode: 'em' });
  nine.receive('p0', { t: 'startMatch' });
  ok(!nine.em, 'nine people online: too many');
  const cqs = room(2);
  cqs.receive('p0', { t: 'settings', cqOk: true, emOk: true, mode: 'cq' });
  ok(cqs.settings.mode === 'cq', 'Conquest is still its own choice');
}

// an online game: 2 players, 8 nations, Pangaea
const srv = room(2);
srv.receive('p0', { t: 'settings', emOk: true, mode: 'em', emMap: 'pangaea', emNations: 8 });
srv.receive('p0', { t: 'startMatch' });
const h = srv.emHost;
ok(srv.em && srv.phase === 'em' && h && h.N.length === 8, 'started: 8 nations');
const startMsg = sent.find(([id, m]) => id === 'p1' && m.t === 'start');
ok(startMsg && startMsg[1].mode === 'em' && startMsg[1].em && startMsg[1].em.map && startMsg[1].em.own, 'the start message carries the map and the owners');
const me = N(srv, 'p0'), you = N(srv, 'p1');
ok(me && you && !me.spawned && h.N.filter(n => n.bot).every(n => n.spawned), 'players not placed yet, bots placed');
{
  const water = h.t.indexOf(WATER);
  srv.receive('p0', { t: 'emSpawn', i: water });
  ok(!me.spawned, 'a start on water is refused');
  const bot = h.N.find(n => n.bot);
  srv.receive('p0', { t: 'emSpawn', i: bot.spawn + 3 });
  ok(!me.spawned, 'a start next to another nation is refused');
  const inl = (i) => { for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (h.t[i + dy * h.W + dx] === WATER) return false; return true; };
  const a = landTile(h, i => h.canSpawn(me, i) && h.mass[i] === h.mass[bot.spawn] && inl(i));
  srv.receive('p0', { t: 'emSpawn', i: a });
  ok(me.spawned && me.tiles > 30 && h.bld[a] === 1, `a start: ${me.tiles} tiles round a capital`);
  srv.receive('p0', { t: 'emTech', k: 'farming' });
  ok(!me.tech.size, 'no research in the spawn phase');
}
tick(srv, EM.spawnTime + 0.2);
ok(h.ph === 'play' && you.spawned, 'the spawn phase ends; a player who didn\'t pick gets a spot');
ok(sent.some(([, m]) => m.t === 'emt' && Array.isArray(m.c) && Array.isArray(m.m) && Array.isArray(m.w)), 'the screens get tiles, missiles and warships every step');
// growing
{
  const t0 = me.tiles;
  srv.receive('p0', { t: 'emAttack', i: nextTo(h, me, -1), r: 0.5 });
  tick(srv, 3);
  ok(me.tiles > t0 + 50, `it grows (${t0} → ${me.tiles} tiles)`);
  tick(srv, 20);
}
// research
{
  me.gold = 1000;
  srv.receive('p0', { t: 'emTech', k: 'farming' });
  ok(!me.tech.has('farming') && toasts('p0').some(t => /gold/.test(t)), 'research costs gold');
  me.gold = 100000;
  srv.receive('p0', { t: 'emTech', k: 'atomics' });
  ok(!me.tech.has('atomics') && toasts('p0').some(t => /Rocketry first/.test(t)), 'Atomics needs Rocketry first');
  const g0 = me.gold;
  srv.receive('p0', { t: 'emTech', k: 'farming' });
  ok(me.tech.has('farming') && me.gold === g0 - EM.tech.farming.cost, 'Farming bought');
  srv.receive('p0', { t: 'emTech', k: 'farming' });
  ok(me.gold === g0 - EM.tech.farming.cost, 'nothing is bought twice');
  // what research does
  const ref = h.N.find(n => n.bot && n.alive);
  ok(h.tileCost(me, ref.i, [...ref.border][0]) > h.tileCost(Object.assign(Object.create(null), me, { tech: new Set(['drill']) }), ref.i, [...ref.border][0]), 'Drill: land is cheaper to take');
  const c0 = h.tileCost(me, ref.i, [...ref.border][0]); ref.tech.add('walls');
  ok(h.tileCost(me, ref.i, [...ref.border][0]) > c0 * 1.2, 'Stone walls: their land costs 25% more');
  ref.tech.delete('walls');
  const m0 = h.goldMul(me);
  srv.receive('p0', { t: 'emTech', k: 'trade' });
  ok(h.goldMul(me) > m0 * 1.29, 'Trade routes: gold ×1.3');
  const p0 = h.price(me, 'city');
  srv.receive('p0', { t: 'emTech', k: 'industry' });
  ok(h.price(me, 'city') === Math.round(p0 * 0.75), 'Industry: buildings 25% cheaper');
  srv.receive('p0', { t: 'emTech', k: 'conscription' });
  tick(srv, 0.2);
  ok(me.cap > (1200 + 55 * Math.pow(me.tiles, 0.82) + EM.cityCap * me.cities) * 1.19, 'Conscription: the troop limit +20%');
}
// buildings: silos and SAM sites are locked until researched
{
  me.gold = 100000;
  const spot = inner(h, me, 'silo');
  srv.receive('p0', { t: 'emBuild', i: spot, k: 'silo' });
  ok(!h.bld[spot] && toasts('p0').some(t => /Rocketry/.test(t)), 'no silo before Rocketry');
  srv.receive('p0', { t: 'emTech', k: 'rocketry' });
  srv.receive('p0', { t: 'emBuild', i: spot, k: 'silo' });
  ok(h.bld[spot] === 4 && me.silos.length === 1, 'a missile silo');
  const s2 = inner(h, me, 'sam');
  srv.receive('p0', { t: 'emBuild', i: s2, k: 'sam' });
  ok(!h.bld[s2], 'no SAM site before Radar');
  srv.receive('p0', { t: 'emTech', k: 'radar' });
  srv.receive('p0', { t: 'emBuild', i: s2, k: 'sam' });
  ok(h.bld[s2] === 5 && me.sams.length === 1, 'a SAM site');
  const p = inner(h, me, 'port');
  ok(p == null || h.coast[p], 'ports only on the coast');
}
// a missile at a neighbour's fort: wrecked, troops lost; the silo reloads
{
  tick(srv, 3.5);   // (a new silo is ready 3 s after it is built)
  const foe = h.N.find(n => n.bot && n.alive);
  foe.gold = 99999;
  const fspot = [...Array(h.t.length).keys()].find(i => h.own[i] === foe.i && h.canBuild(foe, i, 'fort') === true);
  h.build(foe, fspot, 'fort');
  ok(h.bld[fspot] === 2, 'the enemy has a fort');
  foe.troops = 20000; foe.think = 1e9;
  me.gold = 0;
  srv.receive('p0', { t: 'emStrike', i: fspot, k: 'missile' });
  ok(!h.missiles.length && toasts('p0').some(t => /gold/.test(t)), 'a missile costs gold');
  me.gold = 50000;
  srv.receive('p0', { t: 'emStrike', i: [...me.border][0], k: 'missile' });
  ok(!h.missiles.length, 'no missile at your own land');
  srv.receive('p0', { t: 'emStrike', i: fspot, k: 'nuke' });
  ok(!h.missiles.length && toasts('p0').some(t => /Atomics/.test(t)), 'no nuke before Atomics');
  const tr0 = foe.troops;
  srv.receive('p0', { t: 'emStrike', i: fspot, k: 'missile' });
  ok(h.missiles.length === 1 && me.gold === 50000 - EM.strike.missile.cost, 'a missile is on its way (paid for)');
  srv.receive('p0', { t: 'emStrike', i: fspot, k: 'missile' });
  ok(h.missiles.length === 1 && toasts('p0').some(t => /reloading/.test(t)), 'one silo: one launch, then it reloads');
  tick(srv, h.missiles[0].dur + 0.3);
  ok(!h.bld[fspot] && !foe.forts.length, 'the fort is wrecked');
  ok(foe.troops < tr0 - 200, `their troops near it are lost (${Math.round(tr0)} → ${Math.round(foe.troops)})`);
  ok(h.own[fspot] === foe.i, 'a missile leaves the land as it was');
  ok(evs('boom').some(e => e.kind === 'missile'), 'everyone sees the blast');
  tick(srv, EM.siloReload);
  srv.receive('p0', { t: 'emStrike', i: foe.spawn, k: 'missile' });
  ok(h.missiles.length === 1, 'the silo has reloaded');
  tick(srv, 8);
}
// a nuke: everyone told, land wiped, fallout nobody can take until it clears
{
  me.gold = 100000;
  srv.receive('p0', { t: 'emTech', k: 'atomics' });
  ok(me.tech.has('atomics') && evs('tech').some(e => e.n === me.i && e.tech === 'atomics'), 'Atomics: everyone hears of it');
  const foe = h.N.filter(n => n.bot && n.alive && !h.allied(me, n)).sort((a, b) => b.tiles - a.tiles)[0];
  foe.think = 1e9;
  const target = h.bestBlast(me, foe, EM.strike.nuke.r);
  const tiles0 = foe.tiles;
  tick(srv, EM.siloReload);
  sent.length = 0;
  srv.receive('p0', { t: 'emStrike', i: target, k: 'nuke' });
  ok(h.missiles.length === 1 && h.missiles[0].kind === 'nuke', 'a nuke is on its way');
  ok(evs('launch').some(e => e.n === me.i && e.kind === 'nuke' && e.at === h.own[target]), 'everyone is warned who launched it and at whom');
  tick(srv, h.missiles[0].dur + 0.3);
  ok(foe.tiles < tiles0 - 150, `their land is wiped out (${tiles0} → ${foe.tiles} tiles)`);
  ok(h.own[target] === -1 && h.fall[target] > h.clock, 'ground zero: empty land, in fallout');
  ok(h.zones.length === 1 && evs('boom').some(e => e.kind === 'nuke'), 'a fallout zone and a blast everyone sees');
  // nobody can take it while the fallout lasts
  const t = target;
  srv.receive('p0', { t: 'emAttack', i: t, r: 0.3 });
  ok(toasts('p0').some(x => /Fallout/.test(x)), 'you can\'t send an army into fallout');
  foe.attacks = [{ to: -1, troops: 1e6 }];
  tick(srv, 2);
  ok(h.own[t] === -1, 'nobody takes fallout land, even with a huge army');
  foe.attacks = [];
  tick(srv, EM.strike.nuke.fall);
  ok(h.zones.length === 0 && h.fall[t] <= h.clock, `the fallout clears after ${EM.strike.nuke.fall} s`);
}
// SAM sites shoot strikes down (and only enemies' strikes)
{
  const s = room(1, true);
  s.startBotGame({ kind: 'em', map: 'pangaea', nations: 2, level: 'easy', spawnTime: 1, seed: 3 });
  const hs = s.emHost, a = N(s, 'p0'), bot = hs.N.find(n => n.bot);
  tick(s, 1.2);
  bot.think = 1e9;
  a.gold = 1e6; bot.gold = 1e6;
  for (const k of ['rocketry', 'radar', 'atomics']) { a.tech.add(k); bot.tech.add(k); }
  // a SAM site beside the bot's capital, a silo for us
  const samAt = [...Array(hs.t.length).keys()].find(i => hs.own[i] === bot.i && Math.abs(i % hs.W - bot.spawn % hs.W) < 6 && Math.abs(((i / hs.W) | 0) - ((bot.spawn / hs.W) | 0)) < 6 && hs.canBuild(bot, i, 'sam') === true);
  hs.build(bot, samAt, 'sam');
  hs.build(a, inner(hs, a, 'silo'), 'silo');
  tick(s, 3.5);
  let down = 0, hit = 0;
  sent.length = 0;
  for (let k = 0; k < 20; k++) {
    for (const q of hs.ready.keys()) hs.ready.set(q, 0);
    s.receive('p0', { t: 'emStrike', i: bot.spawn, k: 'missile' });
    tick(s, 15);
  }
  down = evs('shot').length; hit = evs('boom').length;
  ok(down + hit === 20 && down >= 14, `SAM site: ${down} of 20 missiles shot down (${hit} got through)`);
  ok(evs('shot').every(e => e.by === bot.i && e.n === a.i), 'the SAM is the defender\'s');
  // the launcher's own SAM doesn't shoot its own missile, nor an ally's
  hs.ready.clear();
  const ourSam = inner(hs, a, 'sam');
  hs.build(a, ourSam, 'sam');
  ok(hs.bld[ourSam] === 5, 'our own SAM site');
  // (no strikes on allies at all; allied by hand: with only two nations a real alliance would end the game as a bloc)
  a.allies.add(bot.i); bot.allies.add(a.i);
  s.receive('p0', { t: 'emStrike', i: bot.spawn, k: 'missile' });
  ok(!hs.missiles.length && toasts('p0').some(t => /allied/.test(t)), 'no strikes at an ally');
}
// warships: built at a port, sink an enemy boat, fight an enemy warship
{
  const s = room(1, true);
  s.startBotGame({ kind: 'em', map: 'straits', nations: 2, level: 'easy', spawnTime: 1, seed: 4 });
  const hs = s.emHost, a = N(s, 'p0'), bot = hs.N.find(n => n.bot);
  const west = landTile(hs, i => i % hs.W < 90 && hs.coast[i] && hs.canSpawn(a, i));
  s.receive('p0', { t: 'emSpawn', i: west });
  hs.ph = 'spawn'; hs.clearSpawn(bot); hs.placeSpawn(bot, landTile(hs, i => i % hs.W > 210 && hs.canSpawn(bot, i)));
  bot.think = 1e9;
  tick(s, 1.2);
  ok(hs.ph === 'play' && hs.mass[a.spawn] !== hs.mass[bot.spawn], 'two empires across the strait');
  a.gold = 1e6; bot.gold = 1e6;
  const port = [...Array(hs.t.length).keys()].find(i => hs.own[i] === a.i && hs.coast[i] && hs.canBuild(a, i, 'port') === true);
  s.receive('p0', { t: 'emBuild', i: port, k: 'port' });
  ok(hs.bld[port] === 3, 'a port');
  s.receive('p0', { t: 'emShip', i: [...a.border].find(i => i !== port) });
  ok(!hs.ships.length, 'warships are built at a port');
  const g0 = a.gold;
  s.receive('p0', { t: 'emShip', i: port });
  ok(hs.ships.length === 1 && a.gold === g0 - EM.ship.cost, 'a warship (paid for)');
  ok(hs.price(a, 'ship') > EM.ship.cost, 'the next warship costs more');
  // the bot's port and a boat of theirs coming at us, past our warship
  const bport = [...Array(hs.t.length).keys()].find(i => hs.own[i] === bot.i && hs.coast[i] && hs.canBuild(bot, i, 'port') === true);
  hs.build(bot, bport, 'port');
  bot.troops = 30000;
  const target = [...Array(hs.t.length).keys()].find(i => hs.own[i] === a.i && hs.coast[i] && Math.abs(i % hs.W - port % hs.W) < 8 && Math.abs(((i / hs.W) | 0) - ((port / hs.W) | 0)) < 8 && i !== port);
  ok(hs.sendBoat(bot, target, 3000) === true, 'an enemy boat sets sail towards our coast');
  const boatId = hs.boats[0].id;
  sent.length = 0;
  tick(s, 40);
  ok(!hs.boats.some(b => b.id === boatId) && evs('sunk').some(e => e.n === bot.i && e.by === a.i), 'our warship sinks it before it lands');
  // their warship against ours
  hs.shipOrder(bot, bport);
  ok(hs.ships.length === 2, 'they build a warship too');
  const mine = hs.ships.find(q => q.n === a.i), theirs = hs.ships.find(q => q.n === bot.i);
  // send ours to their warship
  s.receive('p0', { t: 'emShip', i: hs.shipTile(theirs) });
  ok(mine.goal === hs.shipTile(theirs), 'tapping the sea sends our warship there');
  tick(s, 60);
  ok(hs.ships.length === 1 && evs('shipSunk').length === 1, 'one of the two warships is sunk');
  s.receive('p0', { t: 'emShip', i: hs.t.indexOf(WATER) });
  ok(hs.ships.length <= 1, 'tapping a sea none of our ships are on does nothing');
  a.gold = 1e7;
  for (let k = 0; k < 6; k++) s.receive('p0', { t: 'emShip', i: port });
  ok(hs.ships.filter(q => q.n === a.i).length === EM.ship.max, `at most ${EM.ship.max} warships`);
}
// diplomacy: alliances last until broken, at most 2; gifts; betrayal; embargo and trade; quick messages
{
  const s = room(3);
  s.receive('p0', { t: 'settings', emOk: true, mode: 'em', emMap: 'pangaea', emNations: 6 });
  s.receive('p0', { t: 'startMatch' });
  const hd = s.emHost, a = N(s, 'p0'), b = N(s, 'p1'), c = N(s, 'p2');
  tick(s, EM.spawnTime + 0.2);
  for (const n of hd.N) if (n.bot) n.think = 1e9;
  sent.length = 0;
  b.attacks.push({ to: a.i, troops: 500 });
  const bt = b.troops;
  s.receive('p0', { t: 'emAlly', n: b.i });
  ok(sent.some(([id, m]) => id === 'p1' && m.t === 'emAsk' && m.from === a.i), 'the other player is asked');
  s.receive('p1', { t: 'emAlly', n: a.i });
  ok(hd.allied(a, b) && !b.attacks.some(q => q.to === a.i) && b.troops >= bt + 499, 'allies: their army on the way turned back');
  tick(s, 400);
  ok(hd.allied(a, b), 'alliances last until broken (still allies after 400 s)');
  // gifts
  a.gold = 10000; b.gold = 0;
  s.receive('p0', { t: 'emGive', n: b.i, k: 'gold', r: 0.5 });
  ok(a.gold === 5000 && b.gold === 5000, 'half your gold to an ally');
  a.troops = 8000; const bt2 = b.troops;
  s.receive('p0', { t: 'emGive', n: b.i, k: 'troops', r: 0.25 });
  ok(a.troops === 6000 && b.troops === bt2 + 2000, 'a quarter of your troops to an ally');
  s.receive('p0', { t: 'emGive', n: c.i, k: 'gold', r: 1 });
  ok(a.gold === 5000 && toasts('p0').some(t => /ally/.test(t)), 'no gifts to someone who isn\'t an ally');
  // at most 2 allies
  const bots = hd.N.filter(n => n.bot && n.alive);
  hd.makeAlly(a, bots[0]);
  s.receive('p0', { t: 'emAlly', n: c.i });
  ok(!a.asks.has(c.i) && toasts('p0').some(t => /At most 2/.test(t)), 'at most 2 allies');
  // quick messages: everyone, and one to allies only
  sent.length = 0;
  s.receive('p2', { t: 'emSay', m: 0 });
  ok(['p0', 'p1', 'p2'].every(id => sent.some(([to, m]) => to === id && m.t === 'emEv' && m.k === 'say' && m.from === c.i)), 'a quick message goes to everyone');
  s.receive('p2', { t: 'emSay', m: 1 });
  ok(sent.filter(([, m]) => m.k === 'say').length === 3, 'not more than one every 1.5 s');
  tick(s, 2);
  sent.length = 0;
  s.receive('p0', { t: 'emSay', m: SAY_ALLIES, n: c.i });
  ok(sent.some(([to, m]) => to === 'p1' && m.k === 'say' && m.m === SAY_ALLIES) && !sent.some(([to, m]) => to === 'p2' && m.k === 'say'), `"${EM_SAYS[SAY_ALLIES]}" goes to your allies only`);
  // embargo and trade
  hd.updateTrade();
  const pa = a.partners;
  s.receive('p0', { t: 'emEmbargo', n: b.i });
  ok(!a.embargo.has(b.i) && toasts('p0').some(t => /ally/.test(t)), 'no embargo on an ally');
  hd.N[c.i].ports.length || (c.ports = [1]); a.ports.length || (a.ports = [2]);
  hd.updateTrade();
  const pa2 = a.partners;
  s.receive('p0', { t: 'emEmbargo', n: c.i });
  ok(a.embargo.has(c.i) && a.partners < pa2, `an embargo cuts trade (${pa2} → ${a.partners} partners)`);
  s.receive('p0', { t: 'emEmbargo', n: c.i });
  ok(!a.embargo.has(c.i) && a.partners === pa2, 'lifted again');
  ok(pa >= 0 && hd.goldMul(a) > 1, 'trading partners raise your gold');
  // betrayal
  const m0 = hd.goldMul(a), cost0 = hd.tileCost(c, a.i, [...a.border][0]);
  s.receive('p0', { t: 'emBreak', n: b.i });
  ok(!hd.allied(a, b) && a.traitor > hd.clock && evs('break').some(e => e.a === a.i && e.b === b.i), 'betrayed: allies no more, everyone told');
  ok(hd.goldMul(a) < m0 * 0.6, 'a traitor\'s gold is halved');
  ok(hd.tileCost(c, a.i, [...a.border][0]) < cost0, 'a traitor\'s land is easier to take');
  s.receive('p2', { t: 'emAlly', n: a.i });
  ok(!c.asks.has(a.i) && toasts('p2').some(t => /betrayed/.test(t)), 'nobody can ally with a traitor');
  s.receive('p0', { t: 'emAlly', n: c.i });
  ok(!a.asks.has(c.i), '... and a traitor can\'t ask');
  tick(s, EM.traitorTime + 1);
  ok(a.traitor <= hd.clock && Math.abs(hd.goldMul(a) - m0) < 0.2, `after ${EM.traitorTime} s it is forgiven`);
}
// late joiners, leaving and coming back
{
  const s4 = room(2);
  s4.receive('p0', { t: 'settings', emOk: true, mode: 'em', emMap: 'inland', emNations: 16 });
  s4.receive('p0', { t: 'startMatch' });
  const h4 = s4.emHost;
  ok(h4.N.length === 16, '16 nations');
  s4.addPlayer('p2', 'Late');
  ok(N(s4, 'p2') && !N(s4, 'p2').bot && h4.N.length === 16, 'joining in the spawn phase of a full game: a bot\'s nation is yours');
  tick(s4, EM.spawnTime + 0.2);
  s4.addPlayer('p3', 'Later');
  ok(!N(s4, 'p3') && sent.some(([id, m]) => id === 'p3' && m.t === 'start' && m.mode === 'em'), 'joining during play: you watch');
  const b = N(s4, 'p1');
  s4.removePlayer('p1');
  ok(b.bot && b.id == null && b.alive, 'leaving: a bot rules it');
  tick(s4, 5);
  s4.addPlayer('p1b', 'Player1');
  ok(b.id === 'p1b' && !b.bot, 'coming back by the same name: yours again');
  sent.length = 0;
  for (const n of h4.N.filter(q => q.human)) for (let i = 0; i < h4.own.length; i++) if (h4.own[i] === n.i) h4.setOwner(i, h4.N.find(q => q.bot && q.alive).i);
  tick(s4, 0.2);
  const over = sent.find(([, m]) => m.t === 'over');
  ok(over && over[1].mode === 'em' && over[1].reason === 'out' && s4.phase === 'over', 'every player conquered: over');
}
// the endings: time (allies share the win), 80 % of the land, everyone left allied; Play again
{
  const s5 = room(1, true);
  s5.startBotGame({ kind: 'em', map: 'pangaea', nations: 4, level: 'normal', spawnTime: 1, matchTime: 40, seed: 2 });
  const h5 = s5.emHost, a = N(s5, 'p0');
  tick(s5, 1.2);
  for (const n of h5.N) if (n.bot) n.think = 1e9;
  const bots = h5.N.filter(n => n.bot);
  // we hold the most land, with one ally
  for (let i = 0; i < h5.own.length; i++) if (h5.own[i] < 0 && h5.t[i] !== WATER && (i % h5.W) < 150) h5.setOwner(i, a.i);
  h5.makeAlly(a, bots[0]);
  sent.length = 0;
  tick(s5, 40);
  const over = sent.find(([, m]) => m.t === 'over');
  ok(over && over[1].reason === 'time' && over[1].standings[0].id === 'p0', 'time up: the most land wins');
  ok(over && over[1].winners.length === 2 && over[1].winners.includes(bots[0].i), 'its ally shares the win');
  s5.receive('p0', { t: 'restart' });
  ok(s5.em && s5.emHost && s5.emHost.ph === 'spawn', 'Play again: a new game');
  const h6 = s5.emHost, a6 = N(s5, 'p0');
  tick(s5, 1.2);
  for (const n of h6.N) if (n.bot) n.think = 1e9;
  sent.length = 0;
  for (const q of h6.N) if (q !== a6) for (const r of h6.N) if (r !== a6 && r !== q && h6.allied(q, r)) { q.allies.delete(r.i); r.allies.delete(q.i); }
  for (let i = 0; i < h6.own.length && a6.tiles < h6.map.land * EM.winShare; i++) if (h6.t[i] !== WATER && h6.own[i] !== a6.i) {
    const o = h6.own[i];
    if (o >= 0 && h6.N[o].tiles === 1) continue;
    h6.setOwner(i, a6.i);
  }
  tick(s5, 0.2);
  const o2 = sent.find(([, m]) => m.t === 'over');
  ok(o2 && o2[1].reason === 'land' && o2[1].winners.length === 1 && o2[1].standings[0].id === 'p0', '80% of the land: you win at once, alone');
  // everyone left allied: they win together
  s5.receive('p0', { t: 'restart' });
  const h7 = s5.emHost, a7 = N(s5, 'p0');
  tick(s5, 1.2);
  for (const n of h7.N) if (n.bot) n.think = 1e9;
  const [b1, b2, b3] = h7.N.filter(n => n.bot);
  for (let i = 0; i < h7.own.length; i++) if (h7.own[i] === b3.i) h7.setOwner(i, b2.i);
  sent.length = 0;
  h7.makeAlly(a7, b1); h7.makeAlly(a7, b2);
  tick(s5, 0.2);
  ok(!sent.some(([, m]) => m.t === 'over'), 'not over while two of those left are not allies');
  h7.makeAlly(b1, b2);
  tick(s5, 0.2);
  const o3 = sent.find(([, m]) => m.t === 'over');
  ok(o3 && o3[1].reason === 'bloc' && o3[1].winners.length === 3, 'everyone left is allied: they win together');
}

// ---------- 3. whole games of bot nations ----------
say('\n== bot games (every map, every difficulty) ==');
const maps = quick ? ['random', 'isles'] : EM_MAP_IDS;
let nukes = 0, sams = 0, sunk = 0, games = 0;
for (const map of maps) {
  for (const level of ['easy', 'normal', 'hard']) {
    const res = { r: null }, ev = {};
    const hb = new EmpireHost({ players: new Map(), send() {}, broadcast(m) { if (m.t === 'emEv') ev[m.k] = (ev[m.k] || 0) + 1; }, emOver(r) { res.r = r; } }, { map, nations: 10, level, seed: 9 });
    let worst = 0, err = null;
    try {
      for (let s = 0; s < 12400 && hb.ph !== 'over'; s++) {
        const t0 = Date.now();
        hb.step(0.1);
        worst = Math.max(worst, Date.now() - t0);
      }
    } catch (e) { err = e; }
    games++;
    ok(!err, `${map} ${level}: no errors${err ? ` (${err.stack})` : ''}`);
    ok(res.r && ['time', 'land', 'last', 'bloc'].includes(res.r.reason), `${map} ${level}: it ends (${res.r && res.r.reason})`);
    ok(res.r && res.r.time >= 600, `${map} ${level}: a long game (${res.r && Math.round(res.r.time / 60)} min)`);
    ok(hb.N.some(n => n.tech.size >= 3), `${map} ${level}: the bots research`);
    ok(worst < 60, `${map} ${level}: the slowest step took ${worst} ms`);
    nukes += ev.launch || 0; sams += ev.shot || 0; sunk += (ev.sunk || 0) + (ev.shipSunk || 0);
    const top = res.r ? res.r.standings[0] : null;
    say(`  ${map} ${level}: ${res.r && res.r.reason} at ${res.r ? (res.r.time / 60).toFixed(1) : '-'} min, ${top ? `${top.name} ${top.pct}%` : ''} (${res.r ? res.r.winners.length : 0} win), ${res.r ? res.r.standings.filter(q => !q.alive).length : 0} out, ${ev.boom || 0} blasts, ${ev.launch || 0} nukes, ${ev.shot || 0} shot down, ${(ev.sunk || 0) + (ev.shipSunk || 0)} sunk, slowest step ${worst} ms`);
  }
}
ok(nukes > 0, `the bots launch nukes (${nukes} in ${games} games)`);
ok(sams > 0, `SAM sites shoot strikes down (${sams})`);
ok(sunk > 0, `boats and warships are sunk (${sunk})`);

say(`\n${passes} passed, ${fails} failed`);
process.exit(fails ? 1 : 0);
