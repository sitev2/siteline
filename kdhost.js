// Kingdoms (test account only, for now): the match on the host (the host's browser and the home server; server.js makes
// a KingdomHost in startKingdoms and hands it every 'kd…' message and every tick). It decides everything; the screens
// (kdgame.js) only draw it and send orders.
// Stage 1 (v7.7): the map, a castle for every player, the setup phase (move your castle), the 20-minute clock, the win
// rules, quick messages. Later stages add troops, buildings, workers, combat, siege, ships, research and bots.
//
// The phases: 'setup' (KD.setup s: everyone may move their castle; all ready = it ends early) → 'play' (KD.match s; in the
// sandbox no clock) → 'over'. A castle at 0 health = that kingdom is out. Ends: one kingdom left (online), or time up: the
// best score wins (castle health in % + 1 a building), see standings().
import { loadKdMap, castleOk, spotsFor, findSpot, KD_MAPS, kdReady, KD_MAP_IDS } from './kdmap.js';

export const KD = {
  setup: 30,            // s: the setup phase
  match: 1200,          // s: a match (20 minutes)
  castleHp: 6000,       // a castle's health
  maxKings: 8,
  sayGap: 1.2,          // s between one player's quick messages
  sync: 1,              // s between clock updates to the screens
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

const r1 = (v) => Math.round(v * 10) / 10;
const now = () => performance.now() / 1000;

export class KingdomHost {
  // opts: { map, practice, sandbox, setupTime, matchTime, turn }
  constructor(server, opts = {}) {
    this.server = server;
    this.mapId = KD_MAPS[opts.map] && kdReady(opts.map) ? opts.map : 'crown';
    this.map = loadKdMap(this.mapId);
    this.practice = !!opts.practice;
    this.sandbox = !!opts.sandbox;                      // Practice alone on an empty map: no clock, nobody to beat
    this.setupTime = opts.setupTime ?? KD.setup;
    this.matchTime = opts.matchTime ?? KD.match;
    this.turn = opts.turn ?? 0;                         // which of the map's spots the first kingdom gets
    this.kings = [];
    this.ph = 'setup';
    this.t = this.setupTime;                            // s left in this phase (null: no clock)
    this.clock = 0;                                     // s since the match began
    this.syncT = 0;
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
    const k = { i: this.kings.length, id: p.id, name: p.name, col, x: s.x, z: s.z, hp: KD.castleHp, max: KD.castleHp, bld: 0, out: false, outAt: null, gone: false, ready: false, bot: !!p.bot, sayAt: -9 };
    this.kings.push(k);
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

  // a friend joins: in the setup phase they get a kingdom; someone who left gets theirs back; otherwise they watch
  join(p) {
    const name = String(p.name || '').toLowerCase();
    const old = this.kings.find(k => k.gone && k.name.toLowerCase() === name);
    if (old) { old.id = p.id; old.gone = false; this.sendState(); return 'back'; }
    if (this.ph === 'setup' && this.kings.length < KD.maxKings) { this.addKing(p); this.sendState(); return 'play'; }
    return 'watch';
  }
  // they left: their castle stays where it is (they can come back by the same name)
  leave(p) {
    const k = this.kings.find(q => q.id === p.id && !q.gone);
    if (!k) return;
    k.gone = true;
    this.event({ k: 'left', n: k.i });
    this.sendState();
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
        k.x = x; k.z = z; k.ready = false;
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
    }
  }

  // ---------- damage (troops and siege use it from stage 4; check_kingdoms.mjs tests it now) ----------
  damage(i, amount, by = -1) {
    const k = this.kings[i];
    if (!k || k.out || this.ph !== 'play' || !(amount > 0)) return;
    k.hp = Math.max(0, k.hp - amount);
    if (k.hp <= 0) {
      k.out = true; k.outAt = this.clock;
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
      for (const k of this.kings) k.ready = false;
      this.event({ k: 'go' });
      this.sendState();
    } else if (this.ph === 'play') {
      if (!this.sandbox) {
        const left = this.standing();
        // one kingdom left (online: everyone else beaten or gone), or nobody at all
        if (left.length <= 1 && this.kings.length > 1) return this.finish(left.length ? 'last' : 'none');
        if (this.t <= 0) return this.finish('time');
      }
    }
    this.syncT -= dt;
    if (this.syncT <= 0) { this.syncT = KD.sync; this.server.broadcast({ t: 'kdt', ph: this.ph, pt: this.t == null ? -1 : r1(this.t), c: r1(this.clock) }); }
  }

  // the score at the end: castle health in % + 1 a building; standing kingdoms first, then the last to fall
  score(k) { return Math.round((k.hp / k.max) * 100) + k.bld; }
  standings() {
    return [...this.kings].sort((a, b) => (a.out - b.out) || (b.out ? (b.outAt - a.outAt) : 0) || (this.score(b) - this.score(a)) || (a.gone - b.gone) || (a.i - b.i))
      .map(k => ({ n: k.i, id: k.id, name: k.name, col: k.col, hp: Math.round((k.hp / k.max) * 100), bld: k.bld, score: this.score(k), out: k.out, outAt: k.outAt == null ? null : Math.round(k.outAt), gone: k.gone, bot: k.bot }));
  }
  finish(reason) {
    if (this.ph === 'over') return;
    this.ph = 'over';
    const list = this.standings();
    const win = list[0] && !list[0].out && reason !== 'none' ? list[0] : null;
    this.server.kdOver({ standings: list, reason, winner: win ? win.id : null, map: this.mapId, time: Math.round(this.clock) });
  }

  // ---------- to the screens ----------
  state() {
    return {
      ph: this.ph, t: this.t == null ? -1 : r1(this.t), c: r1(this.clock), map: this.mapId, sandbox: this.sandbox, setup: this.setupTime, match: this.matchTime,
      kings: this.kings.map(k => ({ i: k.i, id: k.id, name: k.name, col: k.col, x: k.x, z: k.z, hp: Math.round(k.hp), max: k.max, bld: k.bld, out: k.out, gone: k.gone, ready: k.ready, bot: k.bot })),
    };
  }
  sendState() { this.server.broadcast({ t: 'kd', s: this.state() }); }
  event(e) { this.server.broadcast({ t: 'kdEv', ...e }); }
}
