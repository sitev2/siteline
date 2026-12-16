// Kingdoms: the match on the host (the host's browser and the home server; server.js makes
// a KingdomHost in startKingdoms and hands it every 'kd…' message and every tick). It decides everything; the screens
// (kdgame.js) only draw it and send orders.
// Stage 1 (v7.7): the map, a castle for every player, the setup phase (move your castle), the win
// rules, quick messages. Stage 2 (v7.8): troops (kdunits.js): a starting band, training, wandering and standing guard on
// their own, orders (march in formation, stop, go home). Stage 3 (v7.9): buildings and resources (kdbuild.js): placing,
// building, upgrading and pulling down buildings, walls and gates, workers who find work by themselves (building,
// farming, mining, chopping trees, digging rocks, carrying it home), training at the barracks, the market's trade, money
// for doing things. Stage 4 (v8.0): war (kdwar.js, added onto this class): fighting, breaking walls, siege engines,
// ships, research, falling castles, joining another kingdom. Stage 5 (v8.3): bot kingdoms in Practice (kdbot.js).
//
// The phases: 'setup' (KD.setup s: a look round; castles can't be moved (owner, v8.2); all ready = it ends early) → 'play' (no time limit since v9.0; it lasts until one castle is left) → 'over'. A castle at 0 health = that kingdom is out. Ends: one kingdom left (online). standings() ranks by castle health in % + 1 a building.
import { loadKdMap, castleOk, spotsFor, findSpot, KD_MAPS, kdReady, KD_MAP_IDS, KD_SIZE } from './kdmap.js';
import { KD_UNITS, KD_UNIT_IDS, ST, NavGrid, formation, stepSpeed, UNIT_R, isShip, isSiege } from './kdunits.js';
import { WAR, WAR_METHODS } from './kdwar.js';
import { KdBot, KD_BOT, KD_BOT_NAMES } from './kdbot.js';
import {
  KD_BUILD, KD_BUILD_IDS, RES, START_RES, CAP, GOLD_FOR, NODE, BUILDERS, TIERS, costOf, canAfford, pay, refund, hpOf, TIER_NEEDS, RESEARCH,
  placeProblem, solidRect, rectCells, wallCells, besideSpot, nearBuilding, halfSize,
} from './kdbuild.js';

// how much room each kind of ship takes (half the gap kept between two ships)
const SHIP_GAP = { boat: 3, warship: 4.2 };
export const KD = {
  setup: 15,            // s: the setup phase (a look round before it starts: everyone starts where they are put)
  castleHp: 6000,       // a castle's health
  castleR: 13,          // m round a castle's middle that nobody can walk through
  maxKings: 8,
  sayGap: 1.2,          // s between one player's quick messages
  sync: 1,              // s between clock updates to the screens
  step: 0.1,            // s: one step of the troops
  unitSync: 0.2,        // s between the troops' updates to the screens
  unitCap: CAP.max,     // troops a kingdom may have at most (houses raise its own limit up to this)
  queue: 5,             // troops waiting to be trained at one building
  start: { worker: 4, swordsman: 3, spearman: 2, archer: 2 },   // each kingdom's band when the match begins
  train: ['worker'],    // what the castle trains (soldiers: the barracks)
  orders: 8,            // orders a second a player may give
  guardR: 4.5,          // m a soldier wanders round where it was told to stand
  workR: 13,            // m an idle worker wanders round its spot
  jobReach: 90,         // m a worker looks round for work by itself
  hold: 20,             // s a worker you moved stays put before looking for work again
  builds: 6,            // buildings a second a player may place
  trade: 50,            // resources a trade at the market
};
// the kingdoms' colours (index = colour) and their names
export const KD_COLORS = ['#e2453c', '#3a7fe0', '#3fb34f', '#f1c22e', '#9a5bd6', '#f08a22', '#2cc2c6', '#ec6fae'];
export const KD_COLOR_NAMES = ['Red', 'Blue', 'Green', 'Yellow', 'Purple', 'Orange', 'Teal', 'Pink'];
// quick messages (to everyone)
export const KD_SAYS = ['Hello!', 'Good luck!', 'Nice one!', 'Watch out!', 'Help!', 'Attack!', 'Fall back!', 'Well played!', 'Oops!', 'Thanks!'];

// the map with the most votes; a tie (or no votes) = one of the tied ones at random. votes = [map id, …]
export function tallyVotes(votes, rand = Math.random) {
  const n = {};
  for (const v of votes) if (kdReady(v)) n[v] = (n[v] || 0) + 1;
  const ready = KD_MAP_IDS.filter(kdReady);
  const best = Math.max(0, ...Object.values(n));
  const top = best ? ready.filter(id => n[id] === best) : ready;
  return top[Math.min(top.length - 1, Math.floor(rand() * top.length))];
}
// where a castle's gate opens: towards the island's middle (the castle model faces it the same way)
export function gateOf(k, out = 15.5) {
  const dx = KD_SIZE / 2 - k.x, dz = KD_SIZE / 2 - k.z, l = Math.hypot(dx, dz) || 1;
  return { x: k.x + (dx / l) * out, z: k.z + (dz / l) * out, fx: dx / l, fz: dz / l };
}
// headings travel as one byte
export const h8 = (h) => Math.round((h / (Math.PI * 2)) * 256) & 255;
export const unh8 = (b) => (b / 256) * Math.PI * 2;
// a kingdom's troop limit: the castle's own room + its finished houses
export function capOf(buildings, k) {
  let cap = CAP.base;
  for (const b of buildings) if (b.k === k && b.type === 'house' && b.tier >= 1) for (let t = 0; t < b.tier; t++) cap += KD_BUILD.house.cap[t];
  return Math.min(CAP.max, cap);
}

const r1 = (v) => Math.round(v * 10) / 10;
const now = () => performance.now() / 1000;
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
const isWorker = (u) => KD_UNITS[u.type].role === 'work';
const fights = (u) => KD_UNITS[u.type].role !== 'work' && KD_UNITS[u.type].atk > 0;

export class KingdomHost {
  // opts: { map, practice, sandbox, setupTime, turn, rand, bots (Practice: bot kingdoms, 0–7), level (easy | normal | hard) }
  constructor(server, opts = {}) {
    this.server = server;
    this.mapId = KD_MAPS[opts.map] && kdReady(opts.map) ? opts.map : 'crown';
    this.map = loadKdMap(this.mapId);
    this.nav = new NavGrid(this.map);
    this.sea = new NavGrid(this.map, { sea: true });   // ships sail on their own grid
    this.shots = [];                                   // shots to draw (kdwar.js)
    this.asks = new Map();                             // requests to join a kingdom: player id → { n, until }
    this.cellB = new Map();                            // grid cell → the building standing on it
    this.rand = opts.rand || Math.random;
    this.practice = !!opts.practice;
    this.sandbox = !!opts.sandbox;                      // Practice alone on an empty map: no clock, nobody to beat
    this.setupTime = opts.setupTime ?? KD.setup;
    this.turn = opts.turn ?? 0;                         // which of the map's spots the first kingdom gets
    this.kings = [];
    this.units = new Map();                             // id → troop
    this.buildings = new Map();                         // id → building
    this.nextId = 1; this.nextB = 1;
    this.adds = []; this.dels = []; this.bDels = []; this.treeCh = []; this.rockCh = [];   // news for the screens' next update
    // the map's trees and rocks as things to gather (left: what is still in them)
    this.trees = this.map.trees.map(([x, z]) => ({ x, z, left: NODE.tree, jobs: 0, gone: false, under: false, regrow: 0 }));
    this.rocks = this.map.rocks.map(([x, z]) => ({ x, z, left: NODE.rock, jobs: 0, gone: false, under: false, spot: null }));
    this.ph = 'setup';
    this.t = this.setupTime;                            // s left in this phase (null: no clock)
    this.clock = 0;                                     // s since the match began
    this.syncT = 0; this.acc = 0; this.uSyncT = 0;
    this.lastAt = now();
    const humans = [...server.players.values()].filter(p => !p.dummy && !p.bot);
    // Practice only: bot kingdoms (kdbot.js), spread round the map with the players
    const nb = this.practice ? Math.max(0, Math.min(KD.maxKings - Math.min(humans.length, KD.maxKings), opts.bots | 0)) : 0;
    if (nb) this.sandbox = false;
    const spots = spotsFor(this.map, Math.max(1, Math.min(KD.maxKings, humans.length + nb)), this.turn);
    humans.slice(0, KD.maxKings).forEach((p, k) => this.addKing(p, spots[k]));
    this.level = KD_BOT[opts.level] ? opts.level : 'normal';
    this.bots = [];
    for (let i = 0; i < nb; i++) {
      const k = this.addKing({ id: 'kdbot' + i, name: KD_BOT_NAMES[i % KD_BOT_NAMES.length], bot: true }, spots[humans.length + i]);
      this.bots.push(new KdBot(this, k, this.level));
    }
  }

  // ---------- kingdoms ----------
  addKing(p, spot) {
    const used = new Set(this.kings.map(k => k.col));
    let col = 0;
    while (used.has(col)) col++;
    const s = spot || this.freeSpot() || this.map.spots[0];
    const k = { i: this.kings.length, id: p.id, name: p.name, col, x: s.x, z: s.z, hp: KD.castleHp, max: KD.castleHp, bld: 0, out: false, outAt: null, gone: false, ready: false, bot: !!p.bot, sayAt: -9, q: [], qt: 0, orders: [], builds: [], res: { ...START_RES }, cap: CAP.base, boost: 0, earned: 0, tech: new Set(), rs: null, kills: 0, lost: 0, wrecked: 0, built: 0, mates: [], cd: 0 };
    this.kings.push(k);
    this.nav.mark(k.x, k.z, KD.castleR, 1);
    return k;
  }
  // a spot for a newcomer: the map spot farthest from every castle (nudged until it fits)
  freeSpot() {
    let best = null, bd = -1;
    for (const s of this.map.spots) {
      const d = Math.min(Infinity, ...this.kings.map(k => Math.hypot(k.x - s.x, k.z - s.z)));
      if (d > bd) { bd = d; best = s; }
    }
    return best ? findSpot(this.map, best.x, best.z, this.kings) : null;
  }
  // the kingdom a player rules: their own, or the one they joined after theirs fell
  kingOf(id) { return this.kings.find(k => !k.out && k.mates.includes(id)) || this.kings.find(k => k.id === id && !k.gone) || null; }
  // still in the match: castle standing and the player here (a bot's kingdom always counts)
  standing() { return this.kings.filter(k => !k.out && !k.gone); }
  unitsOf(k) { let n = 0; for (const u of this.units.values()) if (u.k === k.i && u.st !== ST.dead) n++; return n; }
  bList() { return [...this.buildings.values()]; }
  // gold and the other resources (and gold earned, for the results)
  earn(k, r, n) { k.res[r] = (k.res[r] || 0) + n; if (r === 'gold') k.earned += n; }

  // a friend joins: in the setup phase they get a kingdom; someone who left gets theirs back; otherwise they watch
  join(p) {
    const name = String(p.name || '').toLowerCase();
    const old = this.kings.find(k => k.gone && k.name.toLowerCase() === name);
    if (old) { old.id = p.id; old.gone = false; this.sendState(); return 'back'; }
    if (this.ph === 'setup' && this.kings.length < KD.maxKings) { this.addKing(p); this.sendState(); return 'play'; }
    return 'watch';
  }
  // they left: their castle (and troops) stay where they are (they can come back by the same name)
  leave(p) {
    const k = this.kings.find(q => q.id === p.id && !q.gone);
    if (!k) return;
    k.gone = true;
    this.event({ k: 'left', n: k.i });
    this.sendState();
  }

  // ---------- trees and rocks ----------
  // the trees and rocks under castles can't be used (the screens hide those trees too)
  clearUnderCastles() {
    for (const list of [this.trees, this.rocks]) for (const t of list) t.under = this.kings.some(k => Math.hypot(k.x - t.x, k.z - t.z) < 16);
  }
  // where a worker stands to dig a rock (rocks on the outcrops may have nowhere to stand)
  rockSpot(r) {
    if (r.spot === null) r.spot = this.nav.nearestFree(r.x, r.z, 3) || false;
    return r.spot || null;
  }

  // ---------- troops ----------
  spawn(k, type, x, z, h = 0) {
    const T = KD_UNITS[type];
    const p = this.nav.free(x, z, k.i) ? { x, z } : this.nav.nearestFree(x, z, 30, null, k.i);
    if (!p) return null;
    const u = { id: this.nextId++, k: k.i, type, x: p.x, z: p.z, h, hp: T.hp, st: ST.idle, task: 'guard', ax: p.x, az: p.z, gx: p.x, gz: p.z, wait: 0.5 + this.rand() * 2, field: null, stuck: 0, kills: 0, born: this.clock, sx: null, job: null, load: 0, loadKind: null, hold: 0 };
    this.units.set(u.id, u);
    this.adds.push(u);
    return u;
  }
  spawnShip(k, type, x, z, h = 0) {
    const T = KD_UNITS[type];
    const u = { id: this.nextId++, k: k.i, type, x, z, h, hp: T.hp, st: ST.idle, task: 'guard', ax: x, az: z, gx: x, gz: z, wait: 1, field: null, stuck: 0, kills: 0, born: this.clock, sx: null, job: null, load: 0, hold: 0, cargo: [] };
    this.units.set(u.id, u);
    this.adds.push(u);
    return u;
  }
  // the band each kingdom starts with, lined up in front of its gate
  startBand(k) {
    const g = gateOf(k, 21), list = [];
    for (const [type, n] of Object.entries(KD.start)) for (let c = 0; c < n; c++) {
      const u = this.spawn(k, type, g.x, g.z, Math.atan2(g.fx, g.fz));
      if (u) list.push(u);
    }
    for (const s of formation(this.nav, list, g.x, g.z, g.fx, g.fz)) { s.u.x = s.x; s.u.z = s.z; s.u.ax = s.x; s.u.az = s.z; }
  }
  // an order for some of my troops: move (to x, z, in formation), stop (stand where they are), home (back to the castle),
  // work (workers: build / farm / mine at building b, chop tree i, dig rock i)
  order(k, m) {
    const t = this.clock;
    k.orders = k.orders.filter(a => t - a < 1);
    if (k.orders.length >= KD.orders) return false;
    k.orders.push(t);
    const ids = Array.isArray(m.ids) ? m.ids.slice(0, KD.unitCap * 2) : [];
    const list = [];
    // (troops on a boat take no orders of their own: the boat's orders are theirs)
    for (const id of ids) { const u = this.units.get(id); if (u && u.k === k.i && u.st !== ST.dead && !u.aboard && !list.includes(u)) list.push(u); }
    if (!list.length) return false;
    const ships = list.filter(u => isShip(u.type)), land = list.filter(u => !isShip(u.type) && !u.aboard);
    if (m.k === 'stop') { for (const u of list) { if (u.aboard) continue; this.dropJob(u); u.tgt = null; u.back = null; this.guard(u, u.x, u.z); u.hold = this.clock + KD.hold; } return true; }
    if (m.k === 'attack') return this.attackOrder(k, list.filter(u => !u.aboard), m);
    if (m.k === 'board') return this.boardOrder(k, land, m);
    if (m.k === 'unload') return this.unloadOrder(k, ships, m);
    if (m.k === 'work') {
      const workers = list.filter(isWorker);
      let given = 0;
      for (const u of workers) if (this.giveJob(u, m)) given++;
      return given > 0;
    }
    let x = m.x, z = m.z;
    if (m.k === 'home') { const g = gateOf(k, 22); x = g.x; z = g.z; }
    else if (m.k !== 'move' || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    // ships sail (on the water); everyone else walks
    const sailed = ships.length && m.k === 'move' ? this.shipMove(ships, x, z) : false;
    if (!land.length) return sailed;
    // (through other kingdoms' walls if there is no way round: they will break them down)
    const f = this.nav.flow(Math.max(0, Math.min(KD_SIZE, x)), Math.max(0, Math.min(KD_SIZE, z)), k.i, true);
    if (!f) return sailed;
    // only those who can walk there (troops on another island stay put: they need a boat)
    const go = land.filter(u => this.nav.reach(f, u.x, u.z));
    if (!go.length) return sailed;
    if (!go.length) return false;
    let cx = 0, cz = 0;
    for (const u of go) { cx += u.x; cz += u.z; }
    cx /= go.length; cz /= go.length;
    let fx = f.x - cx, fz = f.z - cz;
    if (Math.hypot(fx, fz) < 1) { const g = gateOf(k); fx = g.fx; fz = g.fz; }
    for (const s of formation(this.nav, go, f.x, f.z, fx, fz)) {
      const u = s.u;
      this.dropJob(u);
      u.task = 'march'; u.field = f; u.gx = s.x; u.gz = s.z; u.st = ST.march; u.stuck = 0; u.best = Infinity; u.tgt = null; u.back = null;
      u.hold = this.clock + KD.hold; u.ax = s.x; u.az = s.z;
    }
    return true;
  }
  guard(u, x, z) { u.task = 'guard'; u.ax = x; u.az = z; u.gx = x; u.gz = z; u.field = null; u.wait = 1 + this.rand() * 3; u.st = ST.idle; }
  // walk one step towards a spot along the way (straight if clear, else the flow field). 'here', 'go' or 'fail'
  // breach: a soldier's way may go through others' walls; the first one in the way becomes its target ('wall')
  walk(u, x, z, dt, near = 0.35, breach = false) {
    const nav = this.nav, d = Math.hypot(x - u.x, z - u.z);
    if (d < near) return 'here';
    let tx = x, tz = z;
    if (!(d < 14 && nav.line(u.x, u.z, x, z, u.k))) {
      if (!u.wf || u.wf.ver !== nav.ver || u.wx !== x || u.wz !== z || !!u.wf.breach !== breach) { u.wf = nav.flow(x, z, u.k, breach); u.wx = x; u.wz = z; u.wbest = Infinity; u.wstuck = 0; }
      const n = nav.next(u.wf, u.x, u.z);
      if (!n) return 'fail';
      if (breach && this.wallInWay(u, n)) return 'wall';
      tx = n.x; tz = n.z;
    }
    const left = tx === x && tz === z ? d : nav.left(u.wf, u.x, u.z);
    if (left < (u.wbest ?? Infinity) - 0.2) { u.wbest = left; u.wstuck = 0; }
    else {
      u.wstuck = (u.wstuck || 0) + dt;
      // close enough and someone is in the way (another worker on the same job): that will do
      if (d < 1.6 && u.wstuck > 1.2) { u.wbest = Infinity; u.wstuck = 0; return 'here'; }
      if (u.wstuck > 6) { u.wbest = Infinity; u.wstuck = 0; return 'fail'; }
    }
    this.stepToward(u, tx, tz, dt, 1);
    return 'go';
  }
  // the next cell is someone else's wall / gate / building: go for it (and back to what it was doing after)
  wallInWay(u, n) {
    if (this.nav.freeCell(n.cell, u.k) || !this.nav.breachable(n.cell, u.k)) return false;
    const b = this.buildings.get(this.cellB.get(n.cell));
    if (!b) return false;
    if (u.task === 'attack') { u.tgtStack = u.tgt; u.tgt = { b: b.id }; u.wf = null; }
    else this.setAttack(u, { b: b.id }, false, { gx: u.gx, gz: u.gz, field: u.field });
    return true;
  }
  stepToward(u, tx, tz, dt, mul) {
    const nav = this.nav, dx = tx - u.x, dz = tz - u.z, dl = Math.hypot(dx, dz);
    if (dl < 1e-4) return;
    const want = Math.atan2(dx, dz), turn = angDiff(u.h, want);
    u.h += Math.max(-9 * dt, Math.min(9 * dt, turn));
    const sp = stepSpeed(this.map, u.type, u.x, u.z) * mul * (Math.abs(turn) > 1.6 ? 0.3 : 1);
    const step = Math.min(dl, sp * dt), nx = u.x + (dx / dl) * step, nz = u.z + (dz / dl) * step;
    if (nav.free(nx, nz, u.k)) { u.x = nx; u.z = nz; }
    else if (nav.free(nx, u.z, u.k)) u.x = nx;
    else if (nav.free(u.x, nz, u.k)) u.z = nz;
    else u.stuck += dt;
  }
  // one step of one troop
  stepUnit(u, dt) {
    if (u.st === ST.dead || u.aboard) return;
    const nav = this.nav, T = KD_UNITS[u.type];
    if (isShip(u.type)) { this.stepShip(u, dt); return; }
    if (u.task === 'attack') { this.stepAttack(u, dt); return; }
    if (u.task === 'board') { this.stepBoard(u, dt); return; }
    if (u.task === 'job') { this.stepJob(u, dt); return; }
    let tx = null, tz = null;
    if (u.task === 'march') {
      const d = Math.hypot(u.gx - u.x, u.gz - u.z);
      if (d < 0.3) { this.guard(u, u.gx, u.gz); return; }
      if (d < 12 && nav.line(u.x, u.z, u.gx, u.gz, u.k)) { tx = u.gx; tz = u.gz; }
      else {
        const n = u.field && u.field.ver === nav.ver ? nav.next(u.field, u.x, u.z) : null;
        if (!n && u.field && u.field.ver !== nav.ver) { u.field = nav.flow(u.field.x, u.field.z, u.k, !!u.field.breach); return; }
        if (!n) { this.guard(u, u.x, u.z); return; }
        if (u.field.breach && this.wallInWay(u, n)) return;
        tx = n.x; tz = n.z;
      }
      // given up when it stops getting closer along its way (blocked by others) for a while
      const left = tx === u.gx && tz === u.gz ? d : nav.left(u.field, u.x, u.z);
      if (left < u.best - 0.2) { u.best = left; u.stuck = 0; } else if ((u.stuck += dt) > 5) { this.guard(u, u.x, u.z); return; }
    } else if (u.task === 'stroll') {
      if (Math.hypot(u.gx - u.x, u.gz - u.z) < 0.3 || (u.stuck += dt) > 8) { u.task = 'guard'; u.wait = 2 + this.rand() * 5; u.st = ST.idle; return; }
      if (this.ph === 'play' && fights(u) && this.lookRound(u)) return;
      tx = u.gx; tz = u.gz;
    } else {
      // standing guard / wandering about on their own: now and then a short walk round their spot. Idle workers look
      // for work by themselves (unless you just told them where to stand)
      u.st = ST.idle;
      // soldiers (and siege engines) keep an eye out for enemies
      if (this.ph === 'play' && fights(u) && this.lookRound(u)) return;
      if ((u.wait -= dt) > 0) return;
      if (isSiege(u.type)) return;              // (siege engines stand where they were put)
      if (isWorker(u) && this.ph === 'play' && this.clock >= u.hold && this.autoJob(u)) return;
      const R = T.role === 'work' ? KD.workR : KD.guardR, a = this.rand() * Math.PI * 2, r = (0.3 + this.rand() * 0.7) * R;
      const px = u.ax + Math.cos(a) * r, pz = u.az + Math.sin(a) * r;
      if (nav.free(px, pz, u.k) && nav.line(u.x, u.z, px, pz, u.k)) { u.task = 'stroll'; u.gx = px; u.gz = pz; u.stuck = 0; u.st = ST.wander; }
      else u.wait = 0.6 + this.rand();
      return;
    }
    this.stepToward(u, tx, tz, dt, u.task === 'stroll' ? 0.55 : 1);
  }

  // ---------- workers' jobs ----------
  // a job: { kind: 'build' | 'farm' | 'mine' | 'tree' | 'rock', b (building) or i (tree / rock), phase: 'go' | 'work' | 'carry', x, z }
  setJob(u, job) {
    this.dropJob(u);
    u.job = job; u.task = 'job'; u.wf = null; u.wbest = Infinity; u.wstuck = 0; u.st = ST.walk;
    if (job.b) (job.kind === 'build' ? job.b.builders : job.b.workers).add(u.id);
    if (job.kind === 'tree') this.trees[job.i].jobs++;
    if (job.kind === 'rock') this.rocks[job.i].jobs++;
  }
  dropJob(u) {
    const j = u.job;
    if (!j) return;
    if (j.b) { j.b.builders.delete(u.id); j.b.workers.delete(u.id); }
    if (j.kind === 'tree') this.trees[j.i].jobs = Math.max(0, this.trees[j.i].jobs - 1);
    if (j.kind === 'rock') this.rocks[j.i].jobs = Math.max(0, this.rocks[j.i].jobs - 1);
    u.job = null;
    if (u.task === 'job') this.guard(u, u.x, u.z);
  }
  // the player's order: work there (a building of yours, a tree, a rock)
  giveJob(u, m) {
    if (m.b != null) {
      const b = this.buildings.get(m.b | 0);
      if (!b || b.k !== u.k) return false;
      if (b.tier === 0 || b.up) { if (b.builders.size >= BUILDERS * 2) return false; this.setJob(u, { kind: 'build', b, phase: 'go' }); }
      else if (b.type === 'farm' || b.type === 'mine') { if (b.workers.size >= this.jobsOf(b)) return false; this.setJob(u, { kind: b.type, b, phase: 'go' }); }
      else return false;
    } else if (m.tree != null) {
      const t = this.trees[m.tree | 0];
      if (!t || t.gone || t.under) return false;
      this.setJob(u, { kind: 'tree', i: m.tree | 0, phase: 'go' });
    } else if (m.rock != null) {
      const r = this.rocks[m.rock | 0];
      if (!r || r.gone || r.under || !this.rockSpot(r)) return false;
      this.setJob(u, { kind: 'rock', i: m.rock | 0, phase: 'go' });
    } else return false;
    u.hold = 0;
    return true;
  }
  jobsOf(b) { const J = KD_BUILD[b.type].jobs; return J ? J[Math.max(1, b.tier) - 1] : 0; }
  // an idle worker looks round for something to do: building first, then the farms and mines, then trees or rocks
  // (whichever its kingdom has less of). Nothing near: it wanders as before
  autoJob(u) {
    const k = this.kings[u.k], R = KD.jobReach;
    let best = null, bd = R * R;
    for (const b of this.buildings.values()) {
      if (b.k !== u.k || !(b.tier === 0 || b.up) || b.builders.size >= BUILDERS || b.bad > this.clock) continue;
      const d = (b.x - u.x) ** 2 + (b.z - u.z) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    if (best) { this.setJob(u, { kind: 'build', b: best, phase: 'go' }); return true; }
    bd = R * R;
    for (const b of this.buildings.values()) {
      if (b.k !== u.k || b.tier < 1 || (b.type !== 'farm' && b.type !== 'mine') || b.workers.size >= this.jobsOf(b)) continue;
      const d = (b.x - u.x) ** 2 + (b.z - u.z) ** 2;
      if (d < bd) { bd = d; best = b; }
    }
    if (best) { this.setJob(u, { kind: best.type, b: best, phase: 'go' }); return true; }
    // trees and rocks: the ones with the shortest round trip (from the worker, then home to the castle's gate along the
    // way: a tree just behind the rocks can be a long walk)
    const wantStone = k.res.stone + 40 < k.res.wood * 0.6, g = gateOf(k), home = this.nav.flow(g.x, g.z, u.k);
    // (near ones first; nothing near: further afield)
    for (const [near, far] of [[80, 110], [150, 220]]) for (const kind of wantStone ? ['rock', 'tree'] : ['tree', 'rock']) {
      const list = kind === 'tree' ? this.trees : this.rocks, cap = kind === 'tree' ? NODE.treeJobs : NODE.rockJobs;
      let bi = -1, bs = Infinity;
      list.forEach((t, i) => {
        if (t.gone || t.under || t.jobs >= cap || (t.bad && t.bad[u.k] > this.clock)) return;
        const d = Math.hypot(t.x - u.x, t.z - u.z);
        if (d > near) return;
        const back = this.nav.left(home, t.x, t.z), walk = back < Infinity ? back : Math.hypot(t.x - g.x, t.z - g.z) * 1.5;
        const score = d + walk;
        if (score < bs && walk < far && (kind === 'tree' || this.rockSpot(t))) { bs = score; bi = i; }
      });
      if (bi >= 0) { this.setJob(u, { kind, i: bi, phase: 'go' }); return true; }
    }
    return false;
  }
  // the nearest place a worker can leave wood or stone: the castle's gate or a finished house
  dropSpot(u) {
    const k = this.kings[u.k], g = gateOf(k, 15.5);
    let best = this.nav.nearestFree(g.x, g.z, 8, null, u.k), bd = best ? (best.x - u.x) ** 2 + (best.z - u.z) ** 2 : Infinity;
    for (const b of this.buildings.values()) {
      if (b.k !== u.k || b.type !== 'house' || b.tier < 1) continue;
      if ((b.x - u.x) ** 2 + (b.z - u.z) ** 2 > bd) continue;
      const s = besideSpot(this.nav, b.type, b.x, b.z, b.rot, u.x, u.z, u.k);
      if (s) { const d = (s.x - u.x) ** 2 + (s.z - u.z) ** 2; if (d < bd) { bd = d; best = s; } }
    }
    return best;
  }
  // where a builder stands: beside the building on the side nearest it, or (that side boxed in, e.g. by rocks) the nearest
  // side it can walk to
  buildSpot(b, u) {
    const nav = this.nav, s = besideSpot(nav, b.type, b.x, b.z, b.rot, u.x, u.z, u.k);
    if (!s || nav.reach(nav.flow(s.x, s.z, u.k), u.x, u.z)) return s;
    const f = nav.flow(u.x, u.z, u.k), r = solidRect(b.type, b.x, b.z, b.rot);
    let best = null, bd = Infinity;
    const try1 = (a, c) => { if (!nav.free(a, c, u.k)) return; const d = nav.left(f, a, c); if (d < bd) { bd = d; best = { x: a, z: c }; } };
    for (let a = r.x0 - 1; a <= r.x1 + 1.01; a += 1) { try1(a, r.z0 - 1); try1(a, r.z1 + 1); }
    for (let c = r.z0 - 1; c <= r.z1 + 1.01; c += 1) { try1(r.x0 - 1, c); try1(r.x1 + 1, c); }
    return best;
  }
  // where a farm's or mine's workers stand (farm: spread out over its fields; mine: by its entrance)
  workSpot(b, n) {
    if (b.type === 'farm') {
      const [hx, hz] = halfSize(b.type, b.rot), s = solidRect(b.type, b.x, b.z, b.rot);
      for (let tries = 0; tries < 12; tries++) {
        const a = (n * 0.618 + tries * 0.37) % 1, c = ((n * 0.382) + tries * 0.23) % 1;
        const px = b.x - hx + 1 + a * (hx * 2 - 2), pz = b.z - hz + 1 + c * (hz * 2 - 2);
        if (px > s.x0 - 0.6 && px < s.x1 + 0.6 && pz > s.z0 - 0.6 && pz < s.z1 + 0.6) continue;
        if (this.nav.free(px, pz, b.k)) return { x: px, z: pz };
      }
    }
    // the front: away from the "back" of the building
    const fx = [0, 1, 0, -1][b.rot & 3], fz = [1, 0, -1, 0][b.rot & 3];
    return besideSpot(this.nav, b.type, b.x, b.z, b.rot, b.x + fx * 20 + (n - 1) * 3 * fz, b.z + fz * 20 + (n - 1) * 3 * fx, b.k);
  }
  stepJob(u, dt) {
    const j = u.job, k = this.kings[u.k];
    if (!j) { this.guard(u, u.x, u.z); return; }
    // the job is gone (building pulled down / destroyed, tree or rock used up)?
    if (j.b && !this.buildings.has(j.b.id)) { this.dropJob(u); return; }
    if (j.kind === 'build' && !(j.b.tier === 0 || j.b.up)) { this.dropJob(u); u.wait = 0.2; return; }
    if (j.kind === 'tree' && j.phase !== 'carry' && (this.trees[j.i].gone)) { if (u.load > 0) { j.phase = 'carry'; j.x = null; } else { this.dropJob(u); u.wait = 0.2; return; } }
    if (j.kind === 'rock' && j.phase !== 'carry' && (this.rocks[j.i].gone)) { if (u.load > 0) { j.phase = 'carry'; j.x = null; } else { this.dropJob(u); u.wait = 0.2; return; } }
    if (j.phase === 'go') {
      // where to stand
      if (j.x == null) {
        let s = null;
        if (j.kind === 'build') s = this.buildSpot(j.b, u);
        else if (j.kind === 'farm' || j.kind === 'mine') s = this.workSpot(j.b, [...j.b.workers].indexOf(u.id));
        else if (j.kind === 'tree') {
          // each worker on its own side of the tree
          const t = this.trees[j.i];
          for (let a = 0; a < 6 && !s; a++) { const ang = u.id * 2.4 + a * 1.05, px = t.x + Math.cos(ang) * 1.0, pz = t.z + Math.sin(ang) * 1.0; if (this.nav.free(px, pz, u.k)) s = { x: px, z: pz }; }
          if (!s) s = this.nav.nearestFree(t.x, t.z, 3, null, u.k);
        }
        else s = this.rockSpot(this.rocks[j.i]);
        if (!s) { this.dropJob(u); u.hold = this.clock + 4; return; }
        j.x = s.x; j.z = s.z;
      }
      u.st = ST.walk;
      const w = this.walk(u, j.x, j.z, dt, j.kind === 'build' ? 0.6 : 0.4);
      if (w === 'fail') {
        // can't get there (behind rocks, on another island): this kingdom's workers leave that tree / rock alone for a minute
        if (j.kind === 'tree' || j.kind === 'rock') { const n = (j.kind === 'tree' ? this.trees : this.rocks)[j.i]; (n.bad || (n.bad = {}))[u.k] = this.clock + 60; }
        // a building site nobody can get to: idle workers leave it alone for 30 s (or they'd try it for ever and gather nothing)
        else if (j.kind === 'build') j.b.bad = this.clock + 30;
        this.dropJob(u); u.hold = this.clock + 3; return;
      }
      if (w === 'here') { j.phase = 'work'; j.t = 0; }
      return;
    }
    if (j.phase === 'work') {
      j.t += dt;
      // face the work
      const fx = j.b ? j.b.x : (j.kind === 'tree' ? this.trees[j.i] : this.rocks[j.i]).x, fz = j.b ? j.b.z : (j.kind === 'tree' ? this.trees[j.i] : this.rocks[j.i]).z;
      u.h += angDiff(u.h, Math.atan2(fx - u.x, fz - u.z)) * Math.min(1, dt * 6);
      if (j.kind === 'build') {
        const b = j.b, B = KD_BUILD[b.type];
        u.st = ST.build;
        b.prog = Math.min(1, b.prog + dt / (B.time * Math.max(1, b.tier + (b.up ? 1 : 0))));
        if (b.tier === 0) b.hp = Math.max(b.hp, Math.round(hpOf(b.type, 1) * (0.15 + 0.85 * b.prog)));
        if (b.prog >= 1) this.finishBuilding(b);
        return;
      }
      if (j.kind === 'farm' || j.kind === 'mine') {
        const b = j.b, B = KD_BUILD[b.type], t = b.tier - 1;
        u.st = j.kind === 'farm' ? ST.farm : ST.dig;
        if (j.kind === 'farm') this.earn(k, 'food', B.rate[t] * dt * (k.tech.has('farming') ? 1.3 : 1));
        else { const x = k.tech.has('mining') ? 1.3 : 1; this.earn(k, 'stone', B.rate[t] * dt * x); this.earn(k, 'gold', B.gold[t] * dt * x); }
        return;
      }
      // a tree or a rock: work it until the load is full (or it is used up), then carry the load home
      const node = j.kind === 'tree' ? this.trees[j.i] : this.rocks[j.i], rate = j.kind === 'tree' ? NODE.chop : NODE.dig;
      u.st = j.kind === 'tree' ? ST.chop : ST.dig;
      const got = Math.min(rate * dt, node.left, NODE.load - u.load);
      node.left -= got; u.load += got; u.loadKind = j.kind === 'tree' ? 'wood' : 'stone';
      if (node.left <= 1e-6) {
        node.gone = true;
        if (j.kind === 'tree') { node.regrow = this.clock + NODE.treeRegrow; this.treeCh.push(j.i, 0); }
        else this.rockCh.push(j.i, 0);
      }
      if (u.load >= NODE.load - 1e-6 || node.gone) { j.phase = 'carry'; j.x = null; }
      return;
    }
    if (j.phase === 'carry') {
      if (j.x == null) { const s = this.dropSpot(u); if (!s) { this.dropJob(u); return; } j.x = s.x; j.z = s.z; }
      u.st = u.loadKind === 'stone' ? ST.carryStone : ST.carryWood;
      const w = this.walk(u, j.x, j.z, dt, 1.2);
      if (w === 'fail') { j.x = null; u.hold = this.clock + 2; this.dropJob(u); return; }
      if (w === 'here') {
        // home with the load: into the kingdom's stores, and a little gold for the work
        this.earn(k, u.loadKind || 'wood', Math.round(u.load));
        this.earn(k, 'gold', GOLD_FOR.load);
        u.load = 0;
        const node = j.kind === 'tree' ? this.trees[j.i] : this.rocks[j.i];
        if (!node.gone) { j.phase = 'go'; j.x = null; }
        else { this.dropJob(u); u.wait = 0.2; }
      }
    }
  }

  // ---------- buildings ----------
  // put a building down (the player pays now; workers come and build it)
  place(k, m) {
    const type = m.type, B = KD_BUILD[type];
    if (!B) return 'unknown';
    const t = this.clock;
    k.builds = k.builds.filter(a => t - a < 1);
    if (k.builds.length >= KD.builds) return 'busy';
    k.builds.push(t);
    if (B.wall) {
      // a wall: one segment a cell, from (x, z) to (x2, z2)
      if (![m.x, m.z, m.x2, m.z2].every(Number.isFinite)) return 'unknown';
      const cells = wallCells(m.x, m.z, m.x2, m.z2).filter(c => {
        const p = this.nav.centre(c);
        return !placeProblem(this.map, this.nav, this.kings, this.bList(), k, 'wall', p.x, p.z, 0);
      });
      if (!cells.length) return placeProblem(this.map, this.nav, this.kings, this.bList(), k, 'wall', m.x, m.z, 0) || 'busy';
      const cost = costOf('wall', 1);
      if (!canAfford(k.res, cost, cells.length)) return 'money';
      pay(k.res, cost, cells.length);
      for (const c of cells) { const p = this.nav.centre(c); this.addBuilding(k, 'wall', p.x, p.z, 0); }
      return '';
    }
    const rot = (m.rot | 0) & 3, x = Math.round(m.x * 2) / 2, z = Math.round(m.z * 2) / 2;
    if (!Number.isFinite(x) || !Number.isFinite(z)) return 'unknown';
    const why = placeProblem(this.map, this.nav, this.kings, this.bList(), k, type, x, z, rot);
    if (why) return why;
    const cost = costOf(type, 1);
    if (!canAfford(k.res, cost)) return 'money';
    pay(k.res, cost);
    this.addBuilding(k, type, x, z, rot);
    return '';
  }
  addBuilding(k, type, x, z, rot, tier = 0) {
    const cells = rectCells(solidRect(type, x, z, rot));
    const b = { id: this.nextB++, k: k.i, type, x, z, rot, tier, at: this.clock, prog: tier ? 1 : 0, up: false, hp: tier ? hpOf(type, tier) : Math.round(hpOf(type, 1) * 0.15), cells, builders: new Set(), workers: new Set(), q: [], qt: 0, sig: '' };
    this.buildings.set(b.id, b);
    this.nav.markCells(cells, 1, k.i);
    for (const c of cells) this.cellB.set(c, b.id);
    // troops standing there step aside; trees and rocks under it go
    const [hx, hz] = halfSize(type, rot);
    for (const u of this.units.values()) {
      if (u.st === ST.dead || this.nav.free(u.x, u.z, u.k)) continue;
      const p = this.nav.nearestFree(u.x, u.z, 20, null, u.k);
      if (p) { u.x = p.x; u.z = p.z; if (u.task === 'guard') { u.ax = p.x; u.az = p.z; } }
    }
    this.trees.forEach((t, i) => { if (!t.gone && Math.abs(t.x - x) < hx + 0.8 && Math.abs(t.z - z) < hz + 0.8) { t.gone = true; t.regrow = Infinity; this.treeCh.push(i, 0); } });
    this.rocks.forEach((r, i) => { if (!r.gone && Math.abs(r.x - x) < hx + 0.8 && Math.abs(r.z - z) < hz + 0.8) { r.gone = true; this.rockCh.push(i, 0); } });
    if (tier) this.afterBuilt(b);
    return b;
  }
  finishBuilding(b) {
    const k = this.kings[b.k], first = b.tier === 0;
    if (first) k.built = (k.built || 0) + 1;
    b.tier = first ? 1 : Math.min(TIERS, b.tier + 1);
    b.up = false; b.prog = 1;
    b.hp = hpOf(b.type, b.tier);
    for (const id of [...b.builders]) { const u = this.units.get(id); if (u) { b.builders.delete(id); u.job = null; this.guard(u, u.x, u.z); u.wait = 0.3; } }
    this.earn(k, 'gold', first ? GOLD_FOR.built : GOLD_FOR.upgraded);
    this.afterBuilt(b);
    this.event({ k: first ? 'built' : 'upgraded', n: k.i, b: b.id, type: b.type, tier: b.tier });
  }
  // a building that just became usable (or better): gates open for their own side; limits and bonuses change
  afterBuilt(b) {
    if (KD_BUILD[b.type].gate) { this.nav.markCells(b.cells, -1); this.nav.setGate(b.cells, b.k); }
    this.recount(this.kings[b.k]);
    this.sendState();
  }
  recount(k) {
    const list = this.bList().filter(b => b.k === k.i);
    k.bld = list.filter(b => b.tier >= 1 && !KD_BUILD[b.type].wall).length;
    k.cap = capOf(list, k.i);
    k.boost = Math.max(0, ...list.filter(b => b.type === 'blacksmith' && b.tier >= 1).map(b => KD_BUILD.blacksmith.boost[b.tier - 1]));
  }
  // pull a building down (refund: everything if it was never finished, half of the first tier's cost otherwise; a
  // running upgrade is paid back in full)
  removeBuilding(b, refundIt = true) {
    const k = this.kings[b.k];
    if (refundIt) {
      if (b.tier === 0) refund(k.res, costOf(b.type, 1), 1);
      else { refund(k.res, costOf(b.type, 1), 0.5); if (b.up) refund(k.res, costOf(b.type, b.tier + 1), 1); }
      for (const ti of b.q) refund(k.res, KD_UNITS[KD_UNIT_IDS[ti]].cost, 1);
    }
    for (const id of [...b.builders, ...b.workers]) { const u = this.units.get(id); if (u && u.job && u.job.b === b) this.dropJob(u); }
    if (KD_BUILD[b.type].gate && b.tier >= 1) { this.nav.setGate(b.cells, -1); this.nav.markCells(b.cells, 0, -1); }
    else this.nav.markCells(b.cells, -1, -1);
    for (const c of b.cells) if (this.cellB.get(c) === b.id) this.cellB.delete(c);
    // troops on their way to it give up
    for (const u of this.units.values()) if (u.tgt && u.tgt.b === b.id && u.task !== 'attack') u.tgt = null;
    this.buildings.delete(b.id);
    this.bDels.push(b.id);
    this.recount(k);
    this.sendState();
  }

  // ---------- training (the castle: workers; barracks: soldiers) ----------
  // what can be trained there now (research: KD_UNITS[].need; knights need a tier 2 barracks)
  trainAt(k, b) {
    const list = b ? KD_BUILD[b.type].train || [] : KD.train;
    return list.filter(t => (!KD_UNITS[t].need || k.tech.has(KD_UNITS[t].need)) && !(t === 'knight' && b && b.tier < 2));
  }
  stepTraining(dt) {
    for (const k of this.kings) {
      if (k.out) continue;
      const room = this.unitsOf(k) < k.cap;
      this.stepQueue(k, null, dt, room);
    }
    for (const b of this.buildings.values()) {
      if (!b.q.length || b.tier < 1) continue;
      const k = this.kings[b.k];
      if (k.out) continue;
      this.stepQueue(k, b, dt, this.unitsOf(k) < k.cap);
    }
  }
  // a troop into a queue (the castle's, b = null, or a building's), paid now: '' | 'money' | 'no' (players' orders and bots)
  enqueue(k, b, type) {
    const Q = b || k;
    if (!KD_UNITS[type] || (b && b.tier < 1) || !this.trainAt(k, b).includes(type) || Q.q.length >= KD.queue) return 'no';
    if (!canAfford(k.res, KD_UNITS[type].cost)) return 'money';
    pay(k.res, KD_UNITS[type].cost);
    Q.q.push(KD_UNIT_IDS.indexOf(type));
    if (Q.q.length === 1) Q.qt = this.trainTime(type, b);
    this.sendState();
    return '';
  }
  // start upgrading a building of k's: '' | 'needtech' | 'money' | 'no'
  upgrade(k, b) {
    if (!b || b.k !== k.i || b.tier < 1 || b.tier >= TIERS || b.up) return 'no';
    if (TIER_NEEDS[b.tier + 1] && !k.tech.has(TIER_NEEDS[b.tier + 1])) return 'needtech';
    const cost = costOf(b.type, b.tier + 1);
    if (!canAfford(k.res, cost)) return 'money';
    pay(k.res, cost);
    b.up = true; b.prog = 0;
    this.sendState();
    return '';
  }
  trainTime(type, b) { return KD_UNITS[type].train * (b ? KD_BUILD[b.type].speed[b.tier - 1] : 1); }
  stepQueue(k, b, dt, room) {
    const Q = b || k;
    if (!Q.q.length || !room) return;
    Q.qt -= dt;
    if (Q.qt > 0) return;
    const type = KD_UNIT_IDS[Q.q.shift()];
    let u;
    if (b && isShip(type)) {
      // ships come out into the water off the port's pier
      const w = this.portWater(b);
      if (w) { u = this.spawnShip(k, type, w.x, w.z, Math.atan2([0, 1, 0, -1][b.rot & 3], [1, 0, -1, 0][b.rot & 3])); }
    } else if (b) {
      const fx = [0, 1, 0, -1][b.rot & 3], fz = [1, 0, -1, 0][b.rot & 3], s = besideSpot(this.nav, b.type, b.x, b.z, b.rot, b.x + fx * 30, b.z + fz * 30, k.i);
      u = s ? this.spawn(k, type, s.x, s.z, Math.atan2(fx, fz)) : null;
      if (u) { const p = this.nav.nearestFree(s.x + fx * 5 + (this.rand() - 0.5) * 6, s.z + fz * 5 + (this.rand() - 0.5) * 6, 8, null, k.i); if (p) { u.task = 'stroll'; u.gx = p.x; u.gz = p.z; u.ax = p.x; u.az = p.z; u.st = ST.wander; } }
    } else {
      const g = gateOf(k);
      u = this.spawn(k, type, g.x, g.z, Math.atan2(g.fx, g.fz));
      // a new troop steps out of the gate and waits a little way in front of it
      if (u) { const f = gateOf(k, 19 + this.rand() * 6); const p = this.nav.nearestFree(f.x + (this.rand() - 0.5) * 8, f.z + (this.rand() - 0.5) * 8, 10, null, k.i); if (p) { u.task = 'stroll'; u.gx = p.x; u.gz = p.z; u.ax = p.x; u.az = p.z; u.st = ST.wander; } }
    }
    Q.qt = Q.q.length ? this.trainTime(KD_UNIT_IDS[Q.q[0]], b) : 0;
    this.event({ k: 'trained', n: k.i, u: u ? u.id : 0 });
    this.sendState();
  }

  // ---------- money that comes in by itself: the castle, markets, ports' fishing; trees growing back ----------
  stepEconomy(dt) {
    for (const k of this.kings) if (!k.out) this.earn(k, 'gold', GOLD_FOR.income * dt);
    for (const b of this.buildings.values()) {
      if (b.tier < 1) continue;
      const k = this.kings[b.k], B = KD_BUILD[b.type];
      if (k.out) continue;
      if (B.income) this.earn(k, 'gold', B.income[b.tier - 1] * dt);
      if (B.fish) this.earn(k, 'food', B.fish[b.tier - 1] * dt);
    }
    this.regrowT = (this.regrowT || 0) - dt;
    if (this.regrowT <= 0) {
      this.regrowT = 2;
      this.trees.forEach((t, i) => {
        if (!t.gone || t.regrow > this.clock) return;
        // only where nothing stands now
        const c = this.nav.cell(t.x, t.z);
        if (c < 0 || this.nav.block[c]) { t.regrow = this.clock + 30; return; }
        t.gone = false; t.left = NODE.tree; t.jobs = 0; this.treeCh.push(i, 1);
      });
    }
  }

  // ---------- orders from the screens ----------
  msg(p, m) {
    const k = this.kingOf(p.id);
    switch (m.t) {
      case 'kdReady': {
        // setup: everyone ready = it ends in 3 s
        if (!k || this.ph !== 'setup') return;
        k.ready = m.on !== false;
        if (this.kings.filter(q => !q.gone && !q.bot).every(q => q.ready)) this.t = Math.min(this.t, 3);
        this.sendState();
        return;
      }
      case 'kdSay': {
        // a quick message, to everyone (watchers too)
        const i = m.i | 0;
        if (!KD_SAYS[i]) return;
        const at = this.clock;
        if (k) { if (at - k.sayAt < KD.sayGap) return; k.sayAt = at; }
        else { if (at - (p.kdSayAt ?? -9) < KD.sayGap) return; p.kdSayAt = at; }
        this.event({ k: 'say', n: k ? k.i : -1, name: p.name, s: i });
        return;
      }
      case 'kdTrain': {
        // train a troop (it joins the queue; paid now): at the castle (no b) or at one of your buildings
        const type = KD_UNIT_IDS[m.u | 0];
        if (!k || k.out || this.ph !== 'play' || !type) return;
        const b = m.b != null ? this.buildings.get(m.b | 0) : null;
        if (m.b != null && (!b || b.k !== k.i || b.tier < 1)) return;
        if (this.enqueue(k, b, type) === 'money') this.server.send(p.id, { t: 'kdEv', k: 'money' });
        return;
      }
      case 'kdUntrain': {
        // take one off a queue (paid back; the first one restarts with the next in line)
        const i = m.i | 0;
        const b = m.b != null ? this.buildings.get(m.b | 0) : null;
        if (!k || (m.b != null && (!b || b.k !== k.i))) return;
        const Q = b || k;
        if (i < 0 || i >= Q.q.length) return;
        refund(k.res, KD_UNITS[KD_UNIT_IDS[Q.q[i]]].cost, 1);
        Q.q.splice(i, 1);
        if (i === 0) Q.qt = Q.q.length ? this.trainTime(KD_UNIT_IDS[Q.q[0]], b) : 0;
        this.sendState();
        return;
      }
      case 'kdCmd': {
        if (!k || k.out || this.ph !== 'play') return;
        if (!this.order(k, m) && (m.k === 'move' || m.k === 'work' || m.k === 'board' || m.k === 'unload')) this.server.send(p.id, { t: 'kdEv', k: m.k === 'work' ? 'nowork' : m.k === 'board' ? 'noboard' : 'noway' });
        return;
      }
      case 'kdBuild': {
        if (!k || k.out || this.ph !== 'play') return;
        const why = this.place(k, m);
        if (why) this.server.send(p.id, { t: 'kdEv', k: 'nobuild', why });
        else this.sendState();
        return;
      }
      case 'kdUpgrade': {
        const b = this.buildings.get(m.b | 0);
        if (!k || k.out || this.ph !== 'play' || !b || b.k !== k.i) return;
        const why = this.upgrade(k, b);
        if (why === 'needtech') this.server.send(p.id, { t: 'kdEv', k: 'needtech', id: TIER_NEEDS[b.tier + 1] });
        else if (why === 'money') this.server.send(p.id, { t: 'kdEv', k: 'money' });
        return;
      }
      case 'kdDemolish': {
        const b = this.buildings.get(m.b | 0);
        if (!k || !b || b.k !== k.i || this.ph !== 'play') return;
        this.removeBuilding(b);
        return;
      }
      case 'kdResearch': {
        if (!k || k.out || this.ph !== 'play') return;
        const why = this.research(k, String(m.id || ''));
        if (why === 'money') this.server.send(p.id, { t: 'kdEv', k: 'money' });
        return;
      }
      case 'kdAsk': { if (!this.ask(p, m.n)) this.server.send(p.id, { t: 'kdEv', k: 'cantask' }); return; }
      case 'kdAnswer': { this.answer(p, m); return; }
      case 'kdTrade': {
        // the market: sell KD.trade of wood / stone / food for gold, or buy them
        const r = m.r, mk = this.bList().filter(b => b.k === (k && k.i) && b.type === 'market' && b.tier >= 1).sort((a, b) => b.tier - a.tier)[0];
        if (!k || k.out || this.ph !== 'play' || !mk || !['wood', 'stone', 'food'].includes(r)) return;
        const rate = KD_BUILD.market.trade[mk.tier - 1], n = KD.trade;
        if (m.buy) { const price = Math.round(n * (1.2 - rate)); if (k.res.gold < price) { this.server.send(p.id, { t: 'kdEv', k: 'money' }); return; } k.res.gold -= price; k.res[r] += n; }
        else { if (k.res[r] < n) { this.server.send(p.id, { t: 'kdEv', k: 'money' }); return; } k.res[r] -= n; this.earn(k, 'gold', Math.round(n * rate)); }
        return;
      }
    }
  }

  // ---------- damage (troops and siege use it from stage 4; check_kingdoms.mjs tests it now) ----------
  damage(i, amount, by = -1) {
    const k = this.kings[i];
    if (!k || k.out || this.ph !== 'play' || !(amount > 0)) return;
    k.hp = Math.max(0, k.hp - amount);
    if (k.hp <= 0) {
      k.out = true; k.outAt = this.clock; k.q = [];
      this.event({ k: 'out', n: k.i, by });
      this.fall(k);
    }
    this.sendState();
  }

  // ---------- the clock ----------
  tick() {
    // the match follows real time (the server's dt is capped)
    const t = now(), dt = Math.min(1, Math.max(0, t - this.lastAt));
    this.lastAt = t;
    if (this.ph === 'over') return;
    this.clock += dt;
    if (this.t != null) this.t -= dt;
    if (this.ph === 'setup' && this.t <= 0) {
      this.ph = 'play';
      this.t = null;                       // no time limit (owner, v9.0): a match lasts until one castle is left
      this.clearUnderCastles();
      for (const k of this.kings) { k.ready = false; this.startBand(k); }
      this.event({ k: 'go' });
      this.sendState();
    } else if (this.ph === 'play') {
      if (!this.sandbox) {
        const left = this.standing();
        // Practice against bots: it's over once no player's kingdom stands
        if (this.bots.length && !left.some(k => !k.bot)) return this.finish('fallen');
        // one kingdom left (online: everyone else beaten or gone), or nobody at all
        if (left.length <= 1 && this.kings.length > 1) return this.finish(left.length ? 'last' : 'none');
      }
      // the troops and the economy, in fixed steps
      this.acc = Math.min(this.acc + dt, KD.step * 5);
      while (this.acc >= KD.step) {
        this.acc -= KD.step;
        this.stepTraining(KD.step);
        this.stepEconomy(KD.step);
        this.stepWar(KD.step);
        for (const b of this.bots) b.step(KD.step);
        for (const u of this.units.values()) this.stepUnit(u, KD.step);
        this.separate();
        this.separateShips();
      }
      this.uSyncT -= dt;
      if (this.uSyncT <= 0) { this.uSyncT = KD.unitSync; this.sendUnits(); }
    }
    this.syncT -= dt;
    if (this.syncT <= 0) { this.syncT = KD.sync; this.server.broadcast({ t: 'kdt', ph: this.ph, pt: this.t == null ? -1 : r1(this.t), c: r1(this.clock) }); }
  }
  // troops don't stand inside each other: push apart (only onto open ground)
  separate() {
    const B = 2, grid = new Map(), min = UNIT_R * 2.1;
    for (const u of this.units.values()) {
      if (u.st === ST.dead || u.aboard || isShip(u.type)) continue;
      const key = Math.floor(u.x / B) * 1000 + Math.floor(u.z / B);
      let l = grid.get(key);
      if (!l) grid.set(key, l = []);
      l.push(u);
    }
    const still = (u) => u.task === 'guard' || u.st === ST.fight || (u.task === 'job' && u.job && u.job.phase === 'work');
    for (const u of this.units.values()) {
      if (u.st === ST.dead || u.aboard || isShip(u.type)) continue;
      const bx = Math.floor(u.x / B), bz = Math.floor(u.z / B);
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const l = grid.get((bx + i) * 1000 + bz + j);
        if (!l) continue;
        for (const v of l) {
          if (v.id <= u.id) continue;
          let dx = v.x - u.x, dz = v.z - u.z, d = Math.hypot(dx, dz);
          if (d >= min) continue;
          if (d < 1e-3) { dx = Math.cos(u.id); dz = Math.sin(u.id); d = 1; }
          // whoever is standing still gives way less than whoever walks into them
          const push = (min - d) / 2, wu = still(u) ? 0.35 : 1, wv = still(v) ? 0.35 : 1, s = push * 2 / (wu + wv);
          const ux = u.x - (dx / d) * s * wu, uz = u.z - (dz / d) * s * wu, vx = v.x + (dx / d) * s * wv, vz = v.z + (dz / d) * s * wv;
          if (this.nav.free(ux, uz, u.k)) { u.x = ux; u.z = uz; }
          if (this.nav.free(vx, vz, v.k)) { v.x = vx; v.z = vz; }
        }
      }
    }
  }

  // ships keep apart (only onto open water)
  separateShips() {
    const S = [...this.units.values()].filter(u => isShip(u.type) && u.st !== ST.dead);
    for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) {
      const a = S[i], b = S[j];
      // (as far apart as they are long: a warship is bigger than a boat)
      const min = SHIP_GAP[a.type] + SHIP_GAP[b.type];
      let dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d >= min) continue;
      if (d < 1e-3) { dx = 1; dz = 0; d = 1; }
      // a gentle shove each step (a full one at once made them jump about), and an anchored ship gives way less
      const s = (min - d) / 2 * 0.35, wa = a.task === 'sail' ? 1 : 0.5, wb = b.task === 'sail' ? 1 : 0.5;
      if (this.sea.free(a.x - dx / d * s * wa, a.z - dz / d * s * wa)) { a.x -= dx / d * s * wa; a.z -= dz / d * s * wa; }
      if (this.sea.free(b.x + dx / d * s * wb, b.z + dz / d * s * wb)) { b.x += dx / d * s * wb; b.z += dz / d * s * wb; }
    }
    // the troops on board go with them
    for (const sh of S) if (sh.cargo && sh.cargo.length) this.carry(sh);
  }
  // the score at the end: castle health in % + 1 a building; standing kingdoms first, then the last to fall
  score(k) { return Math.round((k.hp / k.max) * 100) + k.bld; }
  standings() {
    return [...this.kings].sort((a, b) => (a.out - b.out) || (b.out ? (b.outAt - a.outAt) : 0) || (this.score(b) - this.score(a)) || (a.gone - b.gone) || (a.i - b.i))
      .map(k => ({ n: k.i, id: k.id, name: k.name, col: k.col, hp: Math.round((k.hp / k.max) * 100), bld: k.bld, score: this.score(k), out: k.out, outAt: k.outAt == null ? null : Math.round(k.outAt), gone: k.gone, bot: k.bot, units: this.unitsOf(k), gold: Math.round(k.earned), kills: k.kills, lost: k.lost, wrecked: k.wrecked, built: k.built, mates: k.mates }));
  }
  finish(reason) {
    if (this.ph === 'over') return;
    this.ph = 'over';
    const list = this.standings();
    const win = list[0] && !list[0].out && reason !== 'none' ? list[0] : null;
    // whoever joined the winning kingdom wins with it
    this.server.kdOver({ standings: list, reason, winner: win ? win.id : null, winners: win ? [win.id, ...win.mates] : [], map: this.mapId, time: Math.round(this.clock), online: !this.practice });
  }

  // ---------- to the screens ----------
  // a troop as numbers: id, kingdom, type, x·10, z·10, heading byte, what it does, health
  unitRow(u) { return [u.id, u.k, KD_UNIT_IDS.indexOf(u.type), Math.round(u.x * 10), Math.round(u.z * 10), h8(u.h), u.st, Math.round(u.hp)]; }
  // a building as numbers: id, kingdom, type, x·10, z·10, turn, tier (0 = being built), upgrading, progress %, health
  bRow(b) { return [b.id, b.k, KD_BUILD_IDS.indexOf(b.type), Math.round(b.x * 10), Math.round(b.z * 10), b.rot, b.tier, b.up ? 1 : 0, Math.floor(b.prog * 100), Math.round(b.hp)]; }
  resRow(k) { return [k.i, ...RES.map(r => Math.floor(k.res[r] || 0))]; }
  state(full = false) {
    const s = {
      ph: this.ph, t: this.t == null ? -1 : r1(this.t), c: r1(this.clock), map: this.mapId, sandbox: this.sandbox, setup: this.setupTime,
      kings: this.kings.map(k => ({
        i: k.i, id: k.id, name: k.name, col: k.col, x: k.x, z: k.z, hp: Math.round(k.hp), max: k.max, bld: k.bld, out: k.out, gone: k.gone, ready: k.ready, bot: k.bot,
        n: this.unitsOf(k), cap: k.cap, boost: k.boost, q: k.q, qt: r1(k.qt), res: RES.map(r => Math.floor(k.res[r] || 0)),
        tech: [...k.tech], rs: k.rs ? [k.rs.id, r1(k.rs.left)] : null, kills: k.kills, mates: k.mates,
      })),
      // the buildings' training queues: [building id, [types…], s left on the first]
      bq: this.bList().filter(b => b.q.length).map(b => [b.id, b.q, r1(b.qt)]),
    };
    if (full) {
      s.units = [...this.units.values()].filter(u => u.st !== ST.dead).flatMap(u => this.unitRow(u));
      s.blds = this.bList().flatMap(b => this.bRow(b));
      s.trees = this.trees.flatMap((t, i) => (t.gone ? [i] : []));
      s.rocks = this.rocks.flatMap((r, i) => (r.gone ? [i] : []));
    }
    return s;
  }
  sendState() { this.server.broadcast({ t: 'kd', s: this.state() }); }
  event(e) { this.server.broadcast({ t: 'kdEv', ...e }); }
  // what changed since the last update: troops (new, moved, gone), buildings (new or changed, gone), trees and rocks used up
  // or grown back, and everyone's resources (only when they changed)
  sendUnits() {
    const a = [], m = [], r = [];
    const added = new Set();
    for (const u of this.adds) { if (this.units.has(u.id)) { a.push(...this.unitRow(u)); added.add(u.id); } }
    this.adds = [];
    for (const u of this.units.values()) {
      const x = Math.round(u.x * 10), z = Math.round(u.z * 10), h = h8(u.h), hp = Math.round(u.hp);
      if (added.has(u.id)) { u.sx = x; u.sz = z; u.sh = h; u.sst = u.st; u.shp = hp; continue; }
      if (u.sx === x && u.sz === z && u.sh === h && u.sst === u.st && u.shp === hp) continue;
      u.sx = x; u.sz = z; u.sh = h; u.sst = u.st; u.shp = hp;
      m.push(u.id, x, z, h, u.st, hp);
    }
    for (const d of this.dels) r.push(...d);
    this.dels = [];
    const b = [];
    for (const bd of this.buildings.values()) {
      const row = this.bRow(bd), sig = row.join(',');
      if (sig !== bd.sig) { bd.sig = sig; b.push(...row); }
    }
    const res = [];
    for (const k of this.kings) {
      const row = this.resRow(k), sig = row.join(',');
      if (sig !== k.resSig) { k.resSig = sig; res.push(...row); }
    }
    const msg = { t: 'kdu', a, m, r };
    if (this.shots.length) { msg.f = this.shots; this.shots = []; }
    if (b.length) msg.b = b;
    if (this.bDels.length) { msg.rb = this.bDels; this.bDels = []; }
    if (this.treeCh.length) { msg.tr = this.treeCh; this.treeCh = []; }
    if (this.rockCh.length) { msg.rk = this.rockCh; this.rockCh = []; }
    if (res.length) msg.res = res;
    if (a.length || m.length || r.length || msg.b || msg.rb || msg.tr || msg.rk || msg.res || msg.f) this.server.broadcast(msg);
  }
}
Object.assign(KingdomHost.prototype, WAR_METHODS);
