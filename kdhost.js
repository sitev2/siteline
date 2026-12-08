// Kingdoms (test account only, for now): the match on the host (the host's browser and the home server; server.js makes
// a KingdomHost in startKingdoms and hands it every 'kd…' message and every tick). It decides everything; the screens
// (kdgame.js) only draw it and send orders.
// Stage 1 (v7.7): the map, a castle for every player, the setup phase (move your castle), the 20-minute clock, the win
// rules, quick messages. Stage 2 (v7.8): troops (kdunits.js): a starting band, training at the castle, wandering and
// standing guard on their own, and orders (march in formation, stop, go home). Later stages add buildings, workers'
// gathering, combat, siege, ships, research and bots.
//
// The phases: 'setup' (KD.setup s: everyone may move their castle; all ready = it ends early) → 'play' (KD.match s; in the
// sandbox no clock) → 'over'. A castle at 0 health = that kingdom is out. Ends: one kingdom left (online), or time up: the
// best score wins (castle health in % + 1 a building), see standings().
import { loadKdMap, castleOk, spotsFor, findSpot, KD_MAPS, kdReady, KD_MAP_IDS, KD_SIZE } from './kdmap.js';
import { KD_UNITS, KD_UNIT_IDS, ST, NavGrid, formation, stepSpeed, UNIT_R } from './kdunits.js';

export const KD = {
  setup: 30,            // s: the setup phase
  match: 1200,          // s: a match (20 minutes)
  castleHp: 6000,       // a castle's health
  castleR: 13,          // m round a castle's middle that nobody can walk through
  maxKings: 8,
  sayGap: 1.2,          // s between one player's quick messages
  sync: 1,              // s between clock updates to the screens
  step: 0.1,            // s: one step of the troops
  unitSync: 0.2,        // s between the troops' updates to the screens
  unitCap: 80,          // troops a kingdom may have
  queue: 5,             // troops waiting to be trained at once
  start: { worker: 4, swordsman: 3, spearman: 2, archer: 2 },   // each kingdom's band when the match begins
  train: ['worker', 'swordsman', 'spearman', 'archer'],          // what the castle trains (stage 2: free, it only takes time)
  orders: 8,            // orders a second a player may give
  guardR: 4.5,          // m a soldier wanders round where it was told to stand
  workR: 13,            // m a worker wanders round its spot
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

const r1 = (v) => Math.round(v * 10) / 10;
const now = () => performance.now() / 1000;
const angDiff = (a, b) => { let d = (b - a) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

export class KingdomHost {
  // opts: { map, practice, sandbox, setupTime, matchTime, turn, rand }
  constructor(server, opts = {}) {
    this.server = server;
    this.mapId = KD_MAPS[opts.map] && kdReady(opts.map) ? opts.map : 'crown';
    this.map = loadKdMap(this.mapId);
    this.nav = new NavGrid(this.map);
    this.rand = opts.rand || Math.random;
    this.practice = !!opts.practice;
    this.sandbox = !!opts.sandbox;                      // Practice alone on an empty map: no clock, nobody to beat
    this.setupTime = opts.setupTime ?? KD.setup;
    this.matchTime = opts.matchTime ?? KD.match;
    this.turn = opts.turn ?? 0;                         // which of the map's spots the first kingdom gets
    this.kings = [];
    this.units = new Map();                             // id → troop
    this.nextId = 1;
    this.adds = []; this.dels = [];                     // troops to tell the screens about at the next update
    this.ph = 'setup';
    this.t = this.setupTime;                            // s left in this phase (null: no clock)
    this.clock = 0;                                     // s since the match began
    this.syncT = 0; this.acc = 0; this.uSyncT = 0;
    this.lastAt = now();
    const humans = [...server.players.values()].filter(p => !p.dummy && !p.bot);
    const spots = spotsFor(this.map, Math.max(1, Math.min(KD.maxKings, humans.length)), this.turn);
    humans.slice(0, KD.maxKings).forEach((p, k) => this.addKing(p, spots[k]));
  }

  // ---------- kingdoms ----------
  addKing(p, spot) {
    const used = new Set(this.kings.map(k => k.col));
    let col = 0;
    while (used.has(col)) col++;
    const s = spot || this.freeSpot() || this.map.spots[0];
    const k = { i: this.kings.length, id: p.id, name: p.name, col, x: s.x, z: s.z, hp: KD.castleHp, max: KD.castleHp, bld: 0, out: false, outAt: null, gone: false, ready: false, bot: !!p.bot, sayAt: -9, q: [], qt: 0, orders: [] };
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
  kingOf(id) { return this.kings.find(k => k.id === id && !k.gone) || null; }
  // still in the match: castle standing and the player here (a bot's kingdom always counts)
  standing() { return this.kings.filter(k => !k.out && !k.gone); }
  unitsOf(k) { let n = 0; for (const u of this.units.values()) if (u.k === k.i && u.st !== ST.dead) n++; return n; }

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

  // ---------- troops ----------
  spawn(k, type, x, z, h = 0) {
    const T = KD_UNITS[type];
    const p = this.nav.free(x, z) ? { x, z } : this.nav.nearestFree(x, z, 30);
    if (!p) return null;
    const u = { id: this.nextId++, k: k.i, type, x: p.x, z: p.z, h, hp: T.hp, st: ST.idle, task: 'guard', ax: p.x, az: p.z, gx: p.x, gz: p.z, wait: 0.5 + this.rand() * 2, field: null, stuck: 0, kills: 0, born: this.clock, sx: null };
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
  // an order for some of my troops: move (to x, z, in formation), stop (stand where they are), home (back to the castle)
  order(k, m) {
    const t = this.clock;
    k.orders = k.orders.filter(a => t - a < 1);
    if (k.orders.length >= KD.orders) return false;
    k.orders.push(t);
    const ids = Array.isArray(m.ids) ? m.ids.slice(0, KD.unitCap * 2) : [];
    const list = [];
    for (const id of ids) { const u = this.units.get(id); if (u && u.k === k.i && u.st !== ST.dead && !list.includes(u)) list.push(u); }
    if (!list.length) return false;
    if (m.k === 'stop') { for (const u of list) this.guard(u, u.x, u.z); return true; }
    let x = m.x, z = m.z;
    if (m.k === 'home') { const g = gateOf(k, 22); x = g.x; z = g.z; }
    else if (m.k !== 'move' || !Number.isFinite(x) || !Number.isFinite(z)) return false;
    const f = this.nav.flow(Math.max(0, Math.min(KD_SIZE, x)), Math.max(0, Math.min(KD_SIZE, z)));
    if (!f) return false;
    // only those who can walk there (troops on another island stay put: they need a ship, stage 4)
    const go = list.filter(u => this.nav.reach(f, u.x, u.z));
    if (!go.length) return false;
    let cx = 0, cz = 0;
    for (const u of go) { cx += u.x; cz += u.z; }
    cx /= go.length; cz /= go.length;
    let fx = f.x - cx, fz = f.z - cz;
    if (Math.hypot(fx, fz) < 1) { const g = gateOf(k); fx = g.fx; fz = g.fz; }
    for (const s of formation(this.nav, go, f.x, f.z, fx, fz)) {
      const u = s.u;
      u.task = 'march'; u.field = f; u.gx = s.x; u.gz = s.z; u.st = ST.march; u.stuck = 0; u.best = Infinity;
    }
    return true;
  }
  guard(u, x, z) { u.task = 'guard'; u.ax = x; u.az = z; u.gx = x; u.gz = z; u.field = null; u.wait = 1 + this.rand() * 3; u.st = ST.idle; }
  // one step of one troop
  stepUnit(u, dt) {
    if (u.st === ST.dead) return;
    const nav = this.nav, T = KD_UNITS[u.type];
    let tx = null, tz = null;
    if (u.task === 'march') {
      const d = Math.hypot(u.gx - u.x, u.gz - u.z);
      if (d < 0.3) { this.guard(u, u.gx, u.gz); return; }
      if (d < 12 && nav.line(u.x, u.z, u.gx, u.gz)) { tx = u.gx; tz = u.gz; }
      else {
        const n = u.field && u.field.ver === nav.ver ? nav.next(u.field, u.x, u.z) : null;
        if (!n && u.field && u.field.ver !== nav.ver) { u.field = nav.flow(u.field.x, u.field.z); return; }
        if (!n) { this.guard(u, u.x, u.z); return; }
        tx = n.x; tz = n.z;
      }
      // given up when it stops getting closer along its way (blocked by others) for a while
      const left = tx === u.gx && tz === u.gz ? d : nav.left(u.field, u.x, u.z);
      if (left < u.best - 0.2) { u.best = left; u.stuck = 0; } else if ((u.stuck += dt) > 5) { this.guard(u, u.x, u.z); return; }
    } else if (u.task === 'stroll') {
      if (Math.hypot(u.gx - u.x, u.gz - u.z) < 0.3 || (u.stuck += dt) > 8) { u.task = 'guard'; u.wait = 2 + this.rand() * 5; u.st = ST.idle; return; }
      tx = u.gx; tz = u.gz;
    } else {
      // standing guard / wandering about on their own: now and then a short walk round their spot
      u.st = ST.idle;
      if ((u.wait -= dt) > 0) return;
      const R = T.role === 'work' ? KD.workR : KD.guardR, a = this.rand() * Math.PI * 2, r = (0.3 + this.rand() * 0.7) * R;
      const px = u.ax + Math.cos(a) * r, pz = u.az + Math.sin(a) * r;
      if (nav.free(px, pz) && nav.line(u.x, u.z, px, pz)) { u.task = 'stroll'; u.gx = px; u.gz = pz; u.stuck = 0; u.st = ST.wander; }
      else u.wait = 0.6 + this.rand();
      return;
    }
    // walk towards (tx, tz): turn first if facing away, slide along anything in the way
    const dx = tx - u.x, dz = tz - u.z, dl = Math.hypot(dx, dz);
    if (dl < 1e-4) return;
    const want = Math.atan2(dx, dz), turn = angDiff(u.h, want);
    u.h += Math.max(-9 * dt, Math.min(9 * dt, turn));
    const sp = stepSpeed(this.map, u.type, u.x, u.z) * (u.task === 'stroll' ? 0.55 : 1) * (Math.abs(turn) > 1.6 ? 0.3 : 1);
    const step = Math.min(dl, sp * dt), nx = u.x + (dx / dl) * step, nz = u.z + (dz / dl) * step;
    if (nav.free(nx, nz)) { u.x = nx; u.z = nz; }
    else if (nav.free(nx, u.z)) u.x = nx;
    else if (nav.free(u.x, nz)) u.z = nz;
    else u.stuck += dt;
  }
  // troops don't stand inside each other: push apart (only onto open ground)
  separate() {
    const B = 2, grid = new Map(), min = UNIT_R * 2.1;
    for (const u of this.units.values()) {
      if (u.st === ST.dead) continue;
      const key = Math.floor(u.x / B) * 1000 + Math.floor(u.z / B);
      let l = grid.get(key);
      if (!l) grid.set(key, l = []);
      l.push(u);
    }
    for (const u of this.units.values()) {
      if (u.st === ST.dead) continue;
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
          const push = (min - d) / 2, wu = u.task === 'guard' ? 0.35 : 1, wv = v.task === 'guard' ? 0.35 : 1, s = push * 2 / (wu + wv);
          const ux = u.x - (dx / d) * s * wu, uz = u.z - (dz / d) * s * wu, vx = v.x + (dx / d) * s * wv, vz = v.z + (dz / d) * s * wv;
          if (this.nav.free(ux, uz)) { u.x = ux; u.z = uz; }
          if (this.nav.free(vx, vz)) { v.x = vx; v.z = vz; }
        }
      }
    }
  }
  // the castles train troops one after another (while the kingdom has room for more)
  stepTraining(dt) {
    for (const k of this.kings) {
      if (k.out || !k.q.length) continue;
      if (this.unitsOf(k) >= KD.unitCap) continue;
      k.qt -= dt;
      if (k.qt > 0) continue;
      const type = KD_UNIT_IDS[k.q.shift()], g = gateOf(k);
      const u = this.spawn(k, type, g.x, g.z, Math.atan2(g.fx, g.fz));
      // a new troop steps out of the gate and waits a little way in front of it
      if (u) { const f = gateOf(k, 19 + this.rand() * 6); const p = this.nav.nearestFree(f.x + (this.rand() - 0.5) * 8, f.z + (this.rand() - 0.5) * 8, 10); if (p) { u.task = 'stroll'; u.gx = p.x; u.gz = p.z; u.ax = p.x; u.az = p.z; u.st = ST.wander; } }
      k.qt = k.q.length ? KD_UNITS[KD_UNIT_IDS[k.q[0]]].train : 0;
      this.event({ k: 'trained', n: k.i, u: u ? u.id : 0 });
      this.sendState();
    }
  }

  // ---------- orders from the screens ----------
  msg(p, m) {
    const k = this.kingOf(p.id);
    switch (m.t) {
      case 'kdMove': {
        // setup only: move your castle (somewhere dry and flat, away from the others)
        if (!k || k.out || this.ph !== 'setup' || !Number.isFinite(m.x) || !Number.isFinite(m.z)) return;
        const x = r1(m.x), z = r1(m.z), others = this.kings.filter(q => q !== k);
        if (!castleOk(this.map, x, z, others)) { this.server.send(p.id, { t: 'kdEv', k: 'bad' }); return; }
        this.nav.mark(k.x, k.z, KD.castleR, -1);
        k.x = x; k.z = z; k.ready = false;
        this.nav.mark(k.x, k.z, KD.castleR, 1);
        this.sendState();
        return;
      }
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
        // train a troop at the castle (it joins the queue)
        const type = KD_UNIT_IDS[m.u | 0];
        if (!k || k.out || this.ph !== 'play' || !KD.train.includes(type) || k.q.length >= KD.queue) return;
        k.q.push(m.u | 0);
        if (k.q.length === 1) k.qt = KD_UNITS[type].train;
        this.sendState();
        return;
      }
      case 'kdUntrain': {
        // take one off the queue (the first one restarts with the next in line)
        const i = m.i | 0;
        if (!k || i < 0 || i >= k.q.length) return;
        k.q.splice(i, 1);
        if (i === 0) k.qt = k.q.length ? KD_UNITS[KD_UNIT_IDS[k.q[0]]].train : 0;
        this.sendState();
        return;
      }
      case 'kdCmd': {
        if (!k || k.out || this.ph !== 'play') return;
        if (!this.order(k, m) && m.k === 'move') this.server.send(p.id, { t: 'kdEv', k: 'noway' });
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
      this.t = this.sandbox ? null : this.matchTime;
      for (const k of this.kings) { k.ready = false; this.startBand(k); }
      this.event({ k: 'go' });
      this.sendState();
    } else if (this.ph === 'play') {
      if (!this.sandbox) {
        const left = this.standing();
        // one kingdom left (online: everyone else beaten or gone), or nobody at all
        if (left.length <= 1 && this.kings.length > 1) return this.finish(left.length ? 'last' : 'none');
        if (this.t <= 0) return this.finish('time');
      }
      // the troops, in fixed steps
      this.acc = Math.min(this.acc + dt, KD.step * 5);
      while (this.acc >= KD.step) {
        this.acc -= KD.step;
        this.stepTraining(KD.step);
        for (const u of this.units.values()) this.stepUnit(u, KD.step);
        this.separate();
      }
      this.uSyncT -= dt;
      if (this.uSyncT <= 0) { this.uSyncT = KD.unitSync; this.sendUnits(); }
    }
    this.syncT -= dt;
    if (this.syncT <= 0) { this.syncT = KD.sync; this.server.broadcast({ t: 'kdt', ph: this.ph, pt: this.t == null ? -1 : r1(this.t), c: r1(this.clock) }); }
  }

  // the score at the end: castle health in % + 1 a building; standing kingdoms first, then the last to fall
  score(k) { return Math.round((k.hp / k.max) * 100) + k.bld; }
  standings() {
    return [...this.kings].sort((a, b) => (a.out - b.out) || (b.out ? (b.outAt - a.outAt) : 0) || (this.score(b) - this.score(a)) || (a.gone - b.gone) || (a.i - b.i))
      .map(k => ({ n: k.i, id: k.id, name: k.name, col: k.col, hp: Math.round((k.hp / k.max) * 100), bld: k.bld, score: this.score(k), out: k.out, outAt: k.outAt == null ? null : Math.round(k.outAt), gone: k.gone, bot: k.bot, units: this.unitsOf(k) }));
  }
  finish(reason) {
    if (this.ph === 'over') return;
    this.ph = 'over';
    const list = this.standings();
    const win = list[0] && !list[0].out && reason !== 'none' ? list[0] : null;
    this.server.kdOver({ standings: list, reason, winner: win ? win.id : null, map: this.mapId, time: Math.round(this.clock) });
  }

  // ---------- to the screens ----------
  // a troop as numbers: id, kingdom, type, x·10, z·10, heading byte, what it does, health
  unitRow(u) { return [u.id, u.k, KD_UNIT_IDS.indexOf(u.type), Math.round(u.x * 10), Math.round(u.z * 10), h8(u.h), u.st, Math.round(u.hp)]; }
  state(full = false) {
    const s = {
      ph: this.ph, t: this.t == null ? -1 : r1(this.t), c: r1(this.clock), map: this.mapId, sandbox: this.sandbox, setup: this.setupTime, match: this.matchTime, cap: KD.unitCap,
      kings: this.kings.map(k => ({ i: k.i, id: k.id, name: k.name, col: k.col, x: k.x, z: k.z, hp: Math.round(k.hp), max: k.max, bld: k.bld, out: k.out, gone: k.gone, ready: k.ready, bot: k.bot, n: this.unitsOf(k), q: k.q, qt: r1(k.qt) })),
    };
    if (full) s.units = [...this.units.values()].filter(u => u.st !== ST.dead).flatMap(u => this.unitRow(u));
    return s;
  }
  sendState() { this.server.broadcast({ t: 'kd', s: this.state() }); }
  event(e) { this.server.broadcast({ t: 'kdEv', ...e }); }
  // the troops that are new, gone or have moved since the last update (positions to 0.1 m, headings to a byte)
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
    if (a.length || m.length || r.length) this.server.broadcast({ t: 'kdu', a, m, r });
  }
}
