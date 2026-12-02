// Deathrun on the host (the host's browser and the home server): rounds, who is the Killer, the traps going off,
// deaths, the finish, points, the bots (Practice only), and passing everyone's position on to everyone else.
// Each runner moves on their own screen and says where they are (~25 times a second); deaths and the finish are
// seen first on the runner's own screen (what you see is what kills you) and checked here.
import { loadCourse, DR_MAP_IDS, isDrMap, BTN_REACH, drMapName } from './drmaps.js';
import { TRAPS, WARN, COOLDOWN, CREDIT, trapDur, trapName, trapVerb, trapSolids, trapZone, trapKill, trapArea } from './drtraps.js';
import { Collider, makeRunner, stepRunner, RUN, KILLER, Pilot } from './drphys.js';
import { RULES } from './config.js';

export const DR = {
  rounds: [4, 6, 8, 10, 12, 15, 20],
  roundTime: 150,     // 2:30 a round
  count: 5,           // s of countdown (runners can't move)
  end: 5,             // s between rounds
  wait: 12,           // s at most to wait for everyone's game to load (the first round)
  afk: 30,            // s a Killer can stand still before the round is given to the runners
  tail: 30,           // s the others get to finish after the first one is through
  points: [3, 2, 1],  // finishing 1st / 2nd / 3rd (the Killer: 1 a kill)
};
const BOT_KILLER = 'Reaper';
const BOT_RUNNERS = ['Ash', 'Pip', 'Juno', 'Moss', 'Wren'];
// the bot Killer (fire: how often it takes a chance, noise: how far off its timing is) and the bot runners (notice:
// how often they hear the warning click, react: how fast, hesitate: how often they stop at a trap to see if it goes)
const BOT_LEVEL = {
  easy: { fire: 0.3, noise: 0.45, notice: 0.85, react: 0.2, err: 0.06, hesitate: 0.4 },
  normal: { fire: 0.5, noise: 0.25, notice: 0.8, react: 0.2, err: 0.05, hesitate: 0.35 },
  hard: { fire: 0.8, noise: 0.12, notice: 0.75, react: 0.2, err: 0.04, hesitate: 0.3 },
};
const r2 = (v) => Math.round(v * 100) / 100;
const fin = Number.isFinite;

export class DeathrunHost {
  // cfg: { rounds, learn, map ('random' | id), level, bots (bot runners, Practice), practice }
  constructor(server, cfg) {
    this.s = server;
    this.cfg = cfg;
    this.learn = !!cfg.learn;
    this.rounds = DR.rounds.includes(cfg.rounds) ? cfg.rounds : 10;
    this.level = BOT_LEVEL[cfg.level] ? cfg.level : 'normal';
    this.clock = 0; this.phT = 0; this.ph = this.learn ? 'learn' : 'wait';
    this.round = 0;
    this.mapId = null;
    this.st = new Map();        // id → { name, pts, kills, fins, krounds, bot }
    this.role = new Map();      // id → 'r' runner | 'k' Killer | 'w' watching (joined mid-round)
    this.alive = new Set(); this.dead = new Set(); this.done = new Map();
    this.gone = new Map();      // name → points etc. of someone who left (back if they rejoin)
    this.queue = []; this.lastKiller = null; this.killer = null;
    this.brains = new Map();    // bot id → its brain
    this.snapT = 0; this.stateT = 0;
    this.realAt = performance.now() / 1000;      // (the clock follows real time from now: tick)
    this.seed = 12345;
    this.useMap(isDrMap(cfg.map) ? cfg.map : this.pickMap());
    for (const p of this.people()) this.addStats(p);
    if (!this.learn && cfg.practice) this.addBots(cfg.bots | 0);
    if (this.learn) { for (const p of this.people()) this.role.set(p.id, 'r'), this.alive.add(p.id); this.place(); }
    this.broadcastState(true);
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  people() { return [...this.s.players.values()].filter(p => !p.dummy); }
  humans() { return this.people().filter(p => !p.bot); }
  addStats(p) { if (!this.st.has(p.id)) this.st.set(p.id, { name: p.name, pts: 0, kills: 0, fins: 0, krounds: 0, bot: !!p.bot }); }

  pickMap() {
    const ids = DR_MAP_IDS.filter(id => id !== this.mapId || DR_MAP_IDS.length === 1);
    return ids[Math.floor(this.rnd() * ids.length)];
  }
  useMap(id) {
    this.mapId = id;
    this.course = loadCourse(id);
    this.col = new Collider(this.course.boxes.filter(b => b.m & 1), this.course.ladders);
    this.kcol = new Collider(this.course.boxes.filter(b => b.m & 2), []);
    this.times = this.course.traps.map(() => null);     // when each trap went off (this clock)
    this.press = this.course.traps.map(() => -99);      // when each button was last pressed
    this.lead = -1e9; this.sec = 0;
  }

  // ---------- the bots (Practice) ----------
  addBots(n) {
    const humans = this.humans().length;
    if (humans < 2) this.addBot('killer');
    for (let k = 0; k < Math.max(0, Math.min(4, n)); k++) this.addBot('runner');
  }
  addBot(kind) {
    let i = 0;
    while (this.s.players.has(`drbot${i}`)) i++;
    const id = `drbot${i}`;
    const used = new Set(this.people().map(p => p.name));
    const name = kind === 'killer' ? `BOT ${BOT_KILLER}` : `BOT ${BOT_RUNNERS.find(n => !used.has(`BOT ${n}`)) || i}`;
    const p = { id, name, team: 'ffa', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, w: 'none', hp: 100, alive: false, kills: 0, deaths: 0, dummy: false, bot: true, ping: 0, inv: { primary: null, secondary: null }, money: 0, ammo: {} };
    this.s.players.set(id, p);
    this.s.bots.set(id, { update() {} });         // (the server sends bots nothing; their brains live here)
    this.brains.set(id, { kind, wantKiller: kind === 'killer' });
    this.addStats(p);
    return p;
  }

  // ---------- who is the Killer ----------
  // Everyone takes turns in a random order (so everyone is the Killer about as often), never twice in a row.
  // In Practice alone the bot Killer always is.
  nextKiller() {
    const humans = this.humans();
    const botK = [...this.brains.entries()].find(([, b]) => b.wantKiller);
    if (humans.length < 2 && botK) return botK[0];
    const ok = (id) => humans.some(p => p.id === id);
    this.queue = this.queue.filter(ok);
    if (!this.queue.length) {
      const ids = humans.map(p => p.id);
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      if (ids.length > 1 && ids[0] === this.lastKiller) ids.push(ids.shift());
      this.queue = ids;
    }
    let k = this.queue.shift();
    if (k === this.lastKiller && this.queue.length) { this.queue.push(k); k = this.queue.shift(); }
    return k;
  }

  // ---------- rounds ----------
  newRound() {
    this.round++;
    this.useMap(this.pickMap());
    this.killer = this.nextKiller();
    this.lastKiller = this.killer;
    const ks = this.st.get(this.killer); if (ks) ks.krounds++;
    this.alive.clear(); this.dead.clear(); this.done.clear(); this.role.clear();
    for (const p of this.people()) {
      this.addStats(p);
      const r = p.id === this.killer ? 'k' : 'r';
      this.role.set(p.id, r);
      if (r === 'r') this.alive.add(p.id);
      p.alive = true;
    }
    this.win = null; this.why = null; this.firstAt = null;
    this.ph = 'count'; this.phT = 0;
    this.place();
    this.broadcastState(true);
  }
  // everyone to their starting spot (runners in the start room, the Killer on the walkway)
  place() {
    const c = this.course;
    let k = 0;
    this.spots = {};
    for (const p of this.people()) {
      const role = this.role.get(p.id);
      const s = role === 'k' ? c.killer : c.spawns[k++ % c.spawns.length];
      if (role === 'w') continue;
      if (role === 'r') this.spots[p.id] = (k - 1) % c.spawns.length;
      Object.assign(p, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: 0, fl: 1, activeAt: this.clock });
      const b = this.brains.get(p.id);
      if (b) {
        b.r = makeRunner(s.x, s.y, s.z, s.yaw);
        if (role === 'r') { b.pilot = this.botPilot(p.id, b); b.waitUntil = this.clock + DR.count + this.rnd() * 1.6; }
        b.kx = s.x; b.cool = 0; b.plan = null;
      }
    }
  }
  endRound(win, why) {
    if (this.ph !== 'run' && this.ph !== 'count') return;
    this.ph = 'end'; this.phT = 0;
    this.win = win; this.why = why;
    this.broadcastState();
  }
  check() {
    if (this.ph !== 'run' && this.ph !== 'count') return;
    if (!this.killer || !this.s.players.has(this.killer)) return this.endRound('runners', 'left');
    const running = [...this.alive].filter(id => !this.done.has(id) && this.s.players.has(id));
    if (!running.length) this.endRound(this.done.size ? 'runners' : 'killer', this.done.size ? 'finished' : 'dead');
  }

  // ---------- each tick (20 a second) ----------
  tick(dt) {
    // (the clock follows real time even if the host's tab hitched: the traps' timings on everyone's screens depend on it)
    const real = performance.now() / 1000;
    if (this.realAt != null) dt = Math.max(0, Math.min(2, real - this.realAt));
    this.realAt = real;
    this.clock += dt;
    this.phT += dt;
    if (this.ph === 'wait') {
      if (this.humans().every(p => p.drReady) || this.phT > DR.wait) this.newRound();
    } else if (this.ph === 'count') {
      if (this.phT >= DR.count) { this.ph = 'run'; this.phT = 0; this.runAt = this.clock; this.broadcastState(); for (const p of this.people()) p.activeAt = this.clock; }
    } else if (this.ph === 'run') {
      this.bots(dt);
      this.sections();
      const left = DR.roundTime - this.phT;
      const k = this.s.players.get(this.killer);
      if (left <= 0) this.endRound(this.done.size ? 'runners' : 'killer', 'time');
      else if (this.firstAt != null && this.clock - this.firstAt > DR.tail) this.endRound('runners', 'finished');
      else if (k && !k.bot && this.clock - (k.activeAt ?? this.clock) > DR.afk) this.endRound('runners', 'afk');
    } else if (this.ph === 'end') {
      if (this.phT >= DR.end) { if (this.round >= this.rounds) this.over(); else this.newRound(); }
    } else if (this.ph === 'learn') {
      // (no Killer, no rounds: just run the course; your screen keeps your time)
    }
    this.snapT += dt;
    // (every tick: 20 a second. A 0.05 s threshold missed every other tick when a tick came a hair early)
    if (this.snapT >= 0.04) { this.snapT = 0; this.snapshot(); }
    this.stateT += dt;
    if (this.stateT >= 1) this.broadcastState();
  }
  over() {
    this.ph = 'over';
    const standings = [...this.st.entries()].map(([id, s]) => ({ id, ...s })).sort((a, b) => b.pts - a.pts || b.kills - a.kills || b.fins - a.fins);
    this.s.drOver(standings, this.rounds);
  }
  // the Killer hears when the runners reach a new part of the course
  sections() {
    let lead = -1e9;
    for (const id of this.alive) { const p = this.s.players.get(id); if (p && !this.done.has(id)) lead = Math.max(lead, p.x); }
    const n = this.course.sections.findIndex(s => lead < s.x1);
    if (n > this.sec) {
      this.sec = n;
      const s = this.course.sections[n];
      if (s && this.killer && this.s.players.has(this.killer)) this.s.send(this.killer, { t: 'drSec', n, name: s.name, trap: s.trap });
    }
  }

  // ---------- messages from players ----------
  msg(p, m) {
    switch (m.t) {
      case 'drReady': p.drReady = true; return;
      case 'dst': return this.onState(p, m.s);
      case 'drFire': return this.onFire(p, m.i);
      case 'drDie': return this.onDie(p, m);
      case 'drFin': return this.onFinish(p);
      case 'drTele': {
        const i = m.i;
        if (Number.isInteger(i) && this.course.traps[i] && this.course.traps[i].type === 'tele' && this.alive.has(p.id)) this.s.broadcast({ t: 'drFx', k: 'tele', id: p.id, i });
        return;
      }
    }
  }
  onState(p, s) {
    if (!Array.isArray(s) || s.length < 9 || !s.slice(0, 9).every(fin)) return;
    const b = this.course.bounds;
    const was = [p.x, p.z, p.yaw];
    p.x = Math.max(b.x0 - 2, Math.min(b.x1 + 2, s[0])); p.y = Math.max(-40, Math.min(60, s[1])); p.z = Math.max(b.z0 - 2, Math.min(b.z1 + 2, s[2]));
    p.yaw = s[3]; p.pitch = s[4]; p.dv = [s[5], s[6], s[7]]; p.fl = s[8] | 0;
    p.ts = fin(s[9]) && s[9] >= 0 ? Math.round(s[9]) : -1;
    if (Math.abs(was[0] - p.x) + Math.abs(was[1] - p.z) > 0.05 || Math.abs(was[2] - p.yaw) > 0.02) p.activeAt = this.clock;
  }
  ready(i) { return this.clock - this.press[i] >= COOLDOWN; }
  onFire(p, i) {
    const tr = this.course.traps[i];
    if (this.ph !== 'run' || p.id !== this.killer || !tr || !this.ready(i)) return;
    if (Math.hypot(p.x - tr.btn.x, p.z - tr.btn.z) > BTN_REACH + 0.8) return;
    this.fire(i);
    p.activeAt = this.clock;
  }
  fire(i) {
    this.press[i] = this.clock;
    this.times[i] = this.clock + WARN;
    this.s.broadcast({ t: 'drTrap', i, at: r2(this.times[i]), hc: r2(this.clock) });
  }
  onDie(p, m) {
    if (this.ph !== 'run' || !this.alive.has(p.id) || this.done.has(p.id)) return;
    const i = Number.isInteger(m.i) ? m.i : -1, tr = this.course.traps[i];
    if (tr && !m.pit) {
      // the trap must really have been going off about then
      const t = this.clock - (this.times[i] ?? -1e9);
      if (t < -0.8 || t > trapDur(tr) + 1.2) return;
    }
    const v = Array.isArray(m.v) && m.v.length === 3 && m.v.every(fin) ? m.v.map(q => Math.max(-30, Math.min(30, q))) : [0, 0, 0];
    this.kill(p, tr ? i : -1, !!m.pit, v);
  }
  kill(p, i, pit, v) {
    this.alive.delete(p.id); this.dead.add(p.id);
    p.alive = false;
    const tr = this.course.traps[i];
    // the Killer's point: their trap killed you, or you fell into its pit soon after it went off
    const since = tr && this.times[i] != null ? this.clock - this.times[i] : 1e9;
    const by = tr && !TRAPS[tr.type].noKill && since > -0.8 && since < (pit ? CREDIT : trapDur(tr) + 1.2) && this.killer && this.s.players.has(this.killer) ? this.killer : null;
    if (by) { const s = this.st.get(by); if (s) { s.kills++; s.pts++; } }
    this.s.broadcast({ t: 'drKill', id: p.id, i, pit: pit ? 1 : 0, by, x: r2(p.x), y: r2(p.y), z: r2(p.z), v: v.map(r2), name: tr ? trapName(tr) : null, verb: tr ? trapVerb(tr) : null });
    this.broadcastState();
    this.check();
  }
  onFinish(p) {
    if (this.ph !== 'run' || !this.alive.has(p.id) || this.done.has(p.id)) return;
    const f = this.course.finish;
    if (p.x < f.x - 4) return;
    const place = this.done.size + 1, time = this.clock - this.runAt;
    this.done.set(p.id, { place, time });
    const s = this.st.get(p.id);
    if (s) { s.fins++; s.pts += DR.points[place - 1] || 0; }
    if (this.firstAt == null) { this.firstAt = this.clock; this.win = 'runners'; }
    this.s.broadcast({ t: 'drFin', id: p.id, place, time: r2(time) });
    this.broadcastState();
    this.check();
  }

  // ---------- joining and leaving ----------
  join(p) {
    const back = this.gone.get(p.name.toLowerCase());
    if (back) { this.gone.delete(p.name.toLowerCase()); this.st.set(p.id, { ...back, name: p.name }); }
    this.addStats(p);
    p.alive = false; p.drReady = false;
    if (this.learn) { this.role.set(p.id, 'r'); this.alive.add(p.id); const s = this.course.spawns[0]; Object.assign(p, { x: s.x, y: s.y, z: s.z, yaw: s.yaw }); p.alive = true; }
    else this.role.set(p.id, 'w');       // (watches until the next round)
    // a new player takes a turn as the Killer somewhere in what is left of this round of turns
    if (!p.bot && !this.learn) this.queue.splice(1 + Math.floor(this.rnd() * this.queue.length), 0, p.id);
    // (Practice: a friend joined, so the bot Killer steps aside from the next round)
    if (!p.bot) for (const [id, b] of this.brains) if (b.kind === 'killer') b.wantKiller = this.humans().length < 2;
    this.broadcastState();
    return !!back;
  }
  leave(p) {
    if (!p.bot && !this.s.practice) this.gone.set(p.name.toLowerCase(), { ...(this.st.get(p.id) || {}) });
    this.st.delete(p.id);
    this.alive.delete(p.id); this.dead.delete(p.id); this.done.delete(p.id); this.role.delete(p.id);
    this.queue = this.queue.filter(id => id !== p.id);
    if (!p.bot) for (const [, b] of this.brains) if (b.kind === 'killer') b.wantKiller = this.humans().length < 2;
    if (p.id === this.killer && (this.ph === 'run' || this.ph === 'count')) { this.killer = null; this.endRound('runners', 'left'); }
    else this.check();
    // online, one person left on their own: the match is over
    if (!this.s.practice && !this.learn && this.ph !== 'over' && this.humans().length < 2) { this.over(); return; }
    this.broadcastState();
  }

  // ---------- what everyone is told ----------
  state() {
    const tLeft = this.ph === 'count' ? DR.count - this.phT : this.ph === 'run' ? DR.roundTime - this.phT : this.ph === 'end' ? DR.end - this.phT : 0;
    return {
      ph: this.ph, round: this.round, rounds: this.rounds, map: this.mapId, killer: this.killer, learn: this.learn ? 1 : 0,
      t: r2(Math.max(0, tLeft)), hc: r2(this.clock), runAt: this.runAt != null ? r2(this.runAt) : null,
      roles: Object.fromEntries(this.role), alive: [...this.alive], dead: [...this.dead], spots: this.spots || {},
      fin: [...this.done.entries()].map(([id, d]) => [id, d.place, r2(d.time)]),
      score: [...this.st.entries()].map(([id, s]) => [id, s.pts, s.kills, s.fins, s.krounds]),
      times: this.times.map((t, i) => (t != null && this.clock - t < trapDur(this.course.traps[i]) + 0.5 ? [i, r2(t)] : null)).filter(Boolean),
      press: this.press.map((t, i) => (this.clock - t < COOLDOWN ? [i, r2(t)] : null)).filter(Boolean),
      win: this.win, why: this.why, tail: this.firstAt != null ? r2(Math.max(0, DR.tail - (this.clock - this.firstAt))) : null,
      level: this.level, bots: this.cfg.practice ? 1 : 0,
    };
  }
  broadcastState(fresh = false) { this.stateT = 0; this.s.broadcast({ t: 'dr', s: this.state(), fresh: fresh ? 1 : 0 }); }
  snapshot() {
    const d = [];
    for (const p of this.people()) {
      const role = this.role.get(p.id);
      if (!role || role === 'w' || (role === 'r' && this.dead.has(p.id))) continue;
      d.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch || 0), p.fl | 0, p.ts ?? -1, r2(p.dv ? p.dv[0] : 0), r2(p.dv ? p.dv[2] : 0)]);
    }
    this.s.broadcast({ t: 'drs', hc: r2(this.clock), d });
  }

  // ---------- the bots' brains ----------
  botPilot(id, b) {
    const L = BOT_LEVEL[this.level];
    const route = this.course.route.map(n => ({ ...n }));
    // at a trap's safe spot: wait while it is going off (and now and then a moment longer, to see if it will)
    for (const n of route) if (n.safe != null) {
      const i = n.safe;
      n.wait = (t) => {
        const tt = this.times[i] != null ? this.clock - this.times[i] : -99;
        if (tt > -WARN - 0.1 && tt < trapDur(this.course.traps[i]) + 0.1) return true;
        if (b.waitUntil && this.clock < b.waitUntil) return true;
        if (b.hesitated !== i) { b.hesitated = i; if (this.rnd() < L.hesitate) b.waitUntil = this.clock + 0.4 + this.rnd() * 1.2; }
        return false;
      };
    }
    let seed = 1;
    for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) % 2147483647;
    return new Pilot(route, { err: L.err, seed: seed || 7 });
  }
  bots(dt) {
    if (!this.brains.size) return;
    dt = Math.min(dt, 0.25);
    const L = BOT_LEVEL[this.level], c = this.course;
    for (const [id, b] of this.brains) {
      const p = this.s.players.get(id);
      if (!p) continue;
      const role = this.role.get(id);
      if (role === 'k') this.botKiller(p, b, dt, L);
      else if (role === 'r' && this.alive.has(id) && !this.done.has(id) && b.r) {
        const n = Math.max(1, Math.round(dt / (1 / 120))), h = dt / n;
        const dyn = [];
        const others = [];
        for (const q of this.people()) if (q.id !== id && this.alive.has(q.id) && !this.done.has(q.id)) others.push([q.x, q.y, q.z]);
        for (let s = 0; s < n; s++) {
          const now = this.clock - dt + (s + 1) * h;
          trapSolids(c, this.times, now, false, dyn);
          const env = { col: this.col, dyn, mask: 1, P: RUN, zone: (r) => trapZone(c, this.times, now, r), others };
          const inp = b.pilot.input(b.r, now, h);
          this.botReact(b, inp, now, L);
          stepRunner(b.r, inp, h, env);
          const z = env.zone(b.r);
          if (z && z.tele) { const t = z.tele; b.r.p = [t.x, t.y, t.z]; b.r.v = [0, 0, 0]; b.pilot.reset(1); }
          const k = trapKill(c, this.times, now, b.r);
          if (k) { Object.assign(p, { x: b.r.p[0], y: b.r.p[1], z: b.r.p[2] }); this.kill(p, k.i, !!k.pit, [...b.r.v]); break; }
          if (b.r.p[0] > c.finish.x && Math.abs(b.r.p[1] - c.finish.y) < 3) { Object.assign(p, { x: b.r.p[0], y: b.r.p[1], z: b.r.p[2] }); this.onFinish(p); break; }
        }
        const r = b.r;
        Object.assign(p, { x: r.p[0], y: r.p[1], z: r.p[2], yaw: r.yaw, pitch: 0, dv: [...r.v], fl: (r.ground ? 1 : 0) | (r.slide > 0 ? 2 : 0) | (r.ladder ? 4 : 0) | (r.climb ? 8 : 0), ts: -1 });
      }
    }
  }
  // a bot runner caught in a trap's area by the warning click: jump, slide, back off or run on (if it notices)
  botReact(b, inp, now, L) {
    const c = this.course;
    for (let i = 0; i < c.traps.length; i++) {
      const at = this.times[i];
      if (at == null) continue;
      const tr = c.traps[i], t = now - at;
      if (t < -WARN || t > trapDur(tr)) continue;
      const a = trapArea(tr), r = b.r;
      if (r.p[0] < a.x0 - 3 || r.p[0] > a.x1 + 0.5) continue;
      const key = `${i}:${at}`;
      if (b.seen !== key) { b.seen = key; b.notice = this.rnd() < L.notice; b.reactAt = at - WARN + L.react; b.jumped = false; }
      if (!b.notice || now < b.reactAt) continue;
      const how = TRAPS[tr.type].react, mid = (a.x0 + a.x1) / 2;
      if (how === 'jump') { if (!b.jumped && r.ground && t < 0.6) { inp.jumpPress = true; b.jumped = true; } }
      else if (how === 'beam') {
        const next = tr.beams ? tr.beams.find(q => q.x > r.p[0] - 0.3) : null;
        if (next) { const d = next.x - r.p[0]; if (next.h < 1) { if (r.ground && d < 1.6 && d > 0.8) inp.jumpPress = true; } else if (d < 3 && d > 1.2 && r.ground && r.slide <= 0) inp.slidePress = true; else if (d < 2.2 && r.ground && r.slide <= 0) inp.my = 0; }
      } else if (how === 'side' && tr.alcoves) {
        // the Boulder: into the nearest alcove
        const al = tr.alcoves.reduce((best, q) => (!best || Math.abs(q.x - r.p[0]) < Math.abs(best.x - r.p[0]) ? q : best), null);
        if (al) { inp.yaw = Math.atan2(-(al.x - r.p[0]), -(al.z - r.p[2])); inp.my = Math.hypot(al.x - r.p[0], al.z - r.p[2]) > 0.4 ? 1 : 0; }
      } else if (r.p[0] < (how === 'go' ? mid : a.x1 - 1)) {
        // not far in yet: back off out of it and wait until it is over
        inp.mx = 0; inp.my = r.p[0] > a.x0 - 1.4 ? -1 : 0;
      }
    }
  }
  botKiller(p, b, dt, L) {
    const c = this.course;
    // where are the runners heading? the first trap ahead of the leading runner that is ready
    let lead = null;
    for (const id of this.alive) { if (this.done.has(id)) continue; const q = this.s.players.get(id); if (q && (!lead || q.x > lead.x)) lead = q; }
    let goal = lead ? lead.x + 4 : c.killer.x;
    let target = -1;
    if (lead) {
      for (let i = 0; i < c.traps.length; i++) {
        const a = trapArea(c.traps[i]);
        if (a.x1 < lead.x - 1 || !this.ready(i)) continue;
        target = i; goal = c.traps[i].btn.x; break;
      }
    }
    // walk along the walkway towards that button
    const sp = KILLER.speed * 0.85, dx = goal - p.x;
    const step = Math.max(-sp * dt, Math.min(sp * dt, dx));
    p.x += step; p.z = -6.9; p.y = c.WY; p.yaw = step > 0.01 ? -Math.PI / 2 : step < -0.01 ? Math.PI / 2 : p.yaw; p.pitch = -0.5;
    p.dv = [step / dt, 0, 0]; p.fl = 1;
    // fire any ready trap within reach when a runner is about to be in it
    for (let i = 0; i < c.traps.length; i++) {
      const tr = c.traps[i];
      if (!this.ready(i) || Math.hypot(p.x - tr.btn.x, p.z - tr.btn.z) > BTN_REACH) continue;
      const T = TRAPS[tr.type], a = trapArea(tr);
      for (const id of this.alive) {
        if (this.done.has(id)) continue;
        const q = this.s.players.get(id);
        if (!q) continue;
        const key = `${i}:${id}:${Math.floor(this.clock / 4)}`;
        const ahead = WARN + (T.lead || 0) + (b.noise ?? 0);
        const vx = q.dv ? q.dv[0] : 0, vz = q.dv ? q.dv[2] : 0;
        const fx = q.x + vx * ahead, fz = q.z + vz * ahead;
        const inside = tr.type === 'boulder' ? q.x > a.x0 && q.x < a.x1 : fx > a.x0 - 0.3 && fx < a.x1 + 0.3 && fz > a.z0 - 0.5 && fz < a.z1 + 0.5;
        if (!inside) continue;
        if (b.rolled === key) continue;
        b.rolled = key;
        b.noise = (this.rnd() - 0.5) * 2 * L.noise;
        if (this.rnd() < L.fire) { this.fire(i); break; }
      }
    }
  }
}
export { drMapName };
