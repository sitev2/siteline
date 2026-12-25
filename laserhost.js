// Laser drones on the host (the host's browser and the home server; owner's request, v6.2): FPV drones that shoot
// lasers, played in ROUNDS on the Laser Arena (dronemaps.js). Each pilot flies their own drone on their own screen
// (drone.js + dronelaser.js) and fires at most once every LZ.cool s; a hit blows the other drone up. Blown up = out
// until the round ends: the round ends when only one drone is left (it wins the round) or after LZ.roundTime (2:30,
// a draw). Between rounds and while you're out you can fly round the waiting room behind the glass (or watch).
// The match is 3, 5 or 8 rounds; most rounds won wins (then kills). Practice adds bots (LaserBot, below).
// Every round starts with LZ.safe s without lasers (owner's request, v15.9), so everyone can fly off first; since v16.2
// every pad also stands in a start bay (dronemaps.js), where no other pad can see it.
//
// The host checks every hit: the shooter's 3 s are up, the shot starts where their drone really is, and the drone they
// say they hit really was on the beam's line (one of its positions of the last ~0.8 s), with nothing solid in between.
import { loadDroneMap, LASER_MAP, LZ_ARENA } from './dronemaps.js';
import { rayDist, rayPoint, qypr } from './dronephys.js';

export const LZ = {
  rounds: [3, 5, 8],     // the match: 3, 5 or 8 rounds (owner's choice)
  roundTime: 150,        // s: 2:30, then the round is a draw
  count: 4,              // s on the pads before a round (3, 2, 1 at the end)
  safe: 5,               // s at the start of a round in which nobody's laser works, the bots' neither (out of a start bay takes about 3)
  intermission: 8,       // s between rounds (everyone in the waiting room)
  wait: 12,              // s at most to wait for everyone's game to load
  cool: 3,               // s between two shots
  range: 140,            // m a beam reaches
  hitR: 0.75,            // m: how close to a drone a beam must pass, on the shooter's screen (and for bots)
  tol: 1.9,              // m: the host's leeway checking a hit (the target's recent positions, lag)
  maxPilots: 6,          // (six pads in the arena)
};
export const LZ_BOT = {
  easy: { speed: 3.8, react: 1.2, err: 0.075, sight: 55, turn: 2 },
  normal: { speed: 5.2, react: 0.75, err: 0.045, sight: 70, turn: 2.8 },
  hard: { speed: 6.6, react: 0.42, err: 0.024, sight: 95, turn: 3.6 },
};
const BOT_NAMES = ['BOT Volt', 'BOT Flare', 'BOT Pixel', 'BOT Neon', 'BOT Zap'];
const r2 = v => Math.round(v * 100) / 100;
const now = () => performance.now() / 1000;
const rnd = Math.random;

export class LaserHost {
  // cfg: { rounds, bots (Practice), level (bots' difficulty) }
  constructor(server, cfg = {}) {
    this.s = server;
    this.map = LASER_MAP;
    this.md = loadDroneMap(LASER_MAP);
    this.laser = true; this.race = false; this.laps = 0;
    this.rounds = LZ.rounds.includes(cfg.rounds) ? cfg.rounds : 5;
    this.level = LZ_BOT[cfg.level] ? cfg.level : 'normal';
    this.ph = 'wait'; this.phT = 0; this.round = 0;
    this.slots = {};
    this.alive = new Set();
    this.started = 0;            // pilots in the round when it started
    this.score = new Map();      // id → { name, wins, kills, deaths, left }
    this.bots = [];
    this.winner = null; this.why = null;
    this.lastZap = new Map();    // id → when they last fired (s, real clock)
    this.stateT = 0;
    const nb = Math.max(0, Math.min(LZ.maxPilots - 1, cfg.bots | 0));
    for (let i = 0; i < nb; i++) this.addBot(i);
    for (const p of this.humans()) this.join(p, false);
  }
  humans() { return [...this.s.players.values()].filter(p => !p.dummy && !p.bot); }
  pilots() { return [...this.humans().map(p => p.id), ...this.bots.map(b => b.id)]; }
  freeSlot() { const used = new Set(Object.values(this.slots)); let k = 0; while (used.has(k)) k++; return k; }
  scoreOf(id, name) {
    if (!this.score.has(id)) {
      // (someone coming back by the same name gets their points back)
      const old = [...this.score.entries()].find(([, v]) => v.left && v.name.toLowerCase() === String(name).toLowerCase());
      if (old) { this.score.delete(old[0]); old[1].left = 0; this.score.set(id, old[1]); } else this.score.set(id, { name, wins: 0, kills: 0, deaths: 0, left: 0 });
    }
    return this.score.get(id);
  }

  // ---------- who's in ----------
  join(p, late = true) {
    // (Practice: a friend takes a bot's place when the pads are full)
    if (this.bots.length && this.humans().length + this.bots.length > LZ.maxPilots) {
      const b = this.bots.pop();
      delete this.slots[b.id]; this.alive.delete(b.id); this.score.delete(b.id);
      this.checkRound();
    }
    this.slots[p.id] = this.freeSlot();
    p.ready = false; p.hist = []; p.q = null;
    const s = this.md.spawns[this.slots[p.id] % this.md.spawns.length];
    p.x = s.x; p.y = s.y; p.z = s.z;
    this.scoreOf(p.id, p.name);
    // (joining while a round is on: you wait in the waiting room for the next one; during the countdown: you're in)
    if (late && this.ph === 'count') { this.alive.add(p.id); this.started++; }
    this.broadcastState();
  }
  leave(p) {
    delete this.slots[p.id];
    this.alive.delete(p.id);
    const sc = this.score.get(p.id);
    if (sc) sc.left = 1;
    this.lastZap.delete(p.id);
    if (!this.humans().length) { this.finish(); return; }
    this.broadcastState();
    this.checkRound();
  }

  msg(p, m) {
    switch (m.t) {
      case 'fpvReady': p.ready = true; return;
      case 'ds': {
        const s = m.s;
        if (!Array.isArray(s) || s.length < 9 || !s.slice(0, 8).every(Number.isFinite)) return;
        const [W, D] = this.md.size;
        p.x = Math.max(-5, Math.min(W + 5, s[0])); p.y = Math.max(-5, Math.min(60, s[1])); p.z = Math.max(-5, Math.min(D + 5, s[2]));
        p.q = [s[3], s[4], s[5], s[6]];
        p.f = Math.max(0, Math.min(100, s[7] | 0));
        p.fl = s[8] | 0;
        p.ts = Number.isFinite(s[9]) && s[9] >= 0 ? Math.round(s[9]) : -1;
        const t = now();
        p.hist.push([t, p.x, p.y, p.z]);
        while (p.hist.length && p.hist[0][0] < t - 1.2) p.hist.shift();
        return;
      }
      case 'zap': return this.zap(p, m);
    }
  }

  // ---------- shots ----------
  // m: { o: [x, y, z] where the beam starts, d: [dx, dy, dz] its way, hit: the id they say it hit (or nothing) }
  zap(p, m) {
    const o = m.o, d = m.d;
    if (!Array.isArray(o) || !Array.isArray(d) || o.length !== 3 || d.length !== 3 || ![...o, ...d].every(Number.isFinite)) return;
    const t = now();
    if (t - (this.lastZap.get(p.id) ?? -99) < LZ.cool - 0.35) return;          // (too soon: 3 s between shots)
    // the beam must start at their drone
    if (Math.hypot(o[0] - p.x, o[1] - p.y, o[2] - p.z) > 3.5) return;
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l < 0.5) return;
    const dir = [d[0] / l, d[1] / l, d[2] / l];
    if (this.alive.has(p.id) && this.safeLeft() > 0.3) return;                  // (the start of a round: lasers are still off; 0.3 s of slack for the clocks)
    this.lastZap.set(p.id, t);
    let end = rayDist(this.md.col, o, dir, LZ.range);
    let victim = null;
    if (m.hit != null && this.ph === 'fight' && this.alive.has(p.id) && this.alive.has(m.hit) && m.hit !== p.id) {
      const q = this.s.players.get(m.hit) || this.bots.find(b => b.id === m.hit);
      if (q) {
        const pts = q.bot ? [...q.hist.map(h => [h[1], h[2], h[3]]), q.p] : [...(q.hist || []).filter(h => h[0] > t - 0.9).map(h => [h[1], h[2], h[3]]), [q.x, q.y, q.z]];
        let best = null;
        for (const pt of pts) { const r = rayPoint(o, dir, pt); if (r.dist < LZ.tol && r.s < end + 1 && (!best || r.dist < best.dist)) best = r; }
        if (best) { victim = q; end = Math.min(end, best.s); }
      }
    }
    this.s.broadcast({ t: 'fpvfx', k: 'zap', id: p.id, o: o.map(r2), e: [r2(o[0] + dir[0] * end), r2(o[1] + dir[1] * end), r2(o[2] + dir[2] * end)], hit: victim ? 1 : 0 }, p.id);
    if (victim) this.kill(victim, p.id);
  }
  kill(q, by) {
    if (!this.alive.has(q.id)) return;
    this.alive.delete(q.id);
    const a = this.score.get(by), v = this.score.get(q.id);
    if (a) a.kills++;
    if (v) v.deaths++;
    const P = q.bot ? q.p : [q.x, q.y, q.z];
    this.s.broadcast({ t: 'fpvfx', k: 'boom', id: q.id, by, x: r2(P[0]), y: r2(P[1]), z: r2(P[2]), left: this.alive.size });
    this.broadcastState();
    this.checkRound();
  }

  // ---------- rounds ----------
  startRound() {
    const ids = this.pilots();
    // (online with fewer than two pilots left there is nobody to fight: the results)
    if (ids.length < 2 && !this.s.practice && !this.s.botCfg) { this.finish(); return; }
    this.round++;
    this.alive = new Set(ids);
    this.started = ids.length;
    this.winner = null; this.why = null;
    this.lastZap.clear();
    for (const b of this.bots) this.placeBot(b);
    this.ph = 'count'; this.phT = 0;
    this.broadcastState();
  }
  checkRound() {
    if (this.ph !== 'fight' && this.ph !== 'count') return;
    if (this.started >= 2 && this.alive.size <= 1) this.endRound([...this.alive][0] || null, 'last');
    else if (this.started < 2 && this.alive.size === 0) this.endRound(null, 'none');
  }
  endRound(winner, why) {
    this.ph = 'end'; this.phT = 0;
    this.winner = winner; this.why = why;
    if (winner && this.score.has(winner)) this.score.get(winner).wins++;
    this.s.broadcast({ t: 'fpvfx', k: 'round', w: winner, why, round: this.round });
    this.broadcastState();
  }
  standings() {
    return [...this.score.entries()].map(([id, v]) => ({ id, name: v.name, wins: v.wins, kills: v.kills, deaths: v.deaths, left: v.left, bot: id.startsWith('lzb') ? 1 : 0 }))
      .sort((a, b) => b.wins - a.wins || b.kills - a.kills || a.deaths - b.deaths);
  }
  finish() {
    if (this.ph === 'over') return;
    this.ph = 'over';
    this.s.lzOver(this.standings(), this.round);
  }
  end() { this.finish(); }

  left() {
    const T = this.ph === 'count' ? LZ.count : this.ph === 'fight' ? LZ.roundTime : this.ph === 'end' ? LZ.intermission : 0;
    return Math.max(0, T - this.phT);
  }
  // s until the lasers work in this round (0 = they do)
  safeLeft() { return this.ph === 'fight' ? Math.max(0, LZ.safe - this.phT) : 0; }
  state() {
    const names = {};
    for (const b of this.bots) names[b.id] = b.name;
    return {
      lz: 1, ph: this.ph, left: r2(this.left()), round: this.round, rounds: this.rounds, slots: this.slots,
      alive: [...this.alive], names, winner: this.winner, why: this.why, cool: LZ.cool, safe: LZ.safe,
      score: this.standings().filter(s => !s.left).map(s => [s.id, s.name, s.wins, s.kills, s.deaths]),
    };
  }
  broadcastState() { this.stateT = 0; this.s.broadcast({ t: 'fpv', s: this.state() }); }

  tick(dt) {
    this.phT += dt;
    if (this.ph === 'wait' && (this.humans().every(p => p.ready) || this.phT > LZ.wait)) this.startRound();
    else if (this.ph === 'count' && this.phT >= LZ.count) { this.ph = 'fight'; this.phT = 0; this.broadcastState(); }
    else if (this.ph === 'fight' && this.phT >= LZ.roundTime) this.endRound(null, 'time');
    else if (this.ph === 'end' && this.phT >= LZ.intermission) { if (this.round >= this.rounds) this.finish(); else this.startRound(); }
    if (this.ph === 'over') return;
    for (const b of this.bots) this.botStep(b, Math.min(dt, 0.1));
    this.stateT += dt;
    if (this.stateT > 1) this.broadcastState();
    this.snapshot();
  }
  snapshot() {
    const d = [];
    for (const p of this.s.players.values()) {
      if (p.dummy || p.bot || !p.q) continue;
      d.push([p.id, r2(p.x), r2(p.y), r2(p.z), p.q[0], p.q[1], p.q[2], p.q[3], p.f | 0, p.fl | 0, p.ts ?? -1]);
    }
    for (const b of this.bots) {
      if ((this.ph === 'fight' || this.ph === 'end') && !this.alive.has(b.id)) continue;
      const q = b.q.map(v => Math.round(v * 1000) / 1000);
      // (stamped with the host's clock, like a pilot's own: screens then place it in time exactly, and one standing still
      // or jumping back to its pad isn't carried on along its last move)
      d.push([b.id, r2(b.p[0]), r2(b.p[1]), r2(b.p[2]), q[0], q[1], q[2], q[3], 50, 2, Math.round(performance.now())]);
    }
    if (d.length) this.s.broadcast({ t: 'dsnap', d });
  }

  // ---------- bots (Practice only) ----------
  addBot(i) {
    const id = 'lzb' + (i + 1);
    const b = { id, name: BOT_NAMES[i % BOT_NAMES.length], bot: true, p: [0, 0, 0], v: [0, 0, 0], yaw: 0, q: [0, 0, 0, 1], hist: [], wp: null, tgt: null, vis: false, seen: 0, losT: 0, fireAt: 0, side: rnd() < 0.5 ? 1 : -1, sideT: 0, stuckT: 0, stuckP: null };
    this.bots.push(b);
    this.slots[id] = this.freeSlot();
    this.scoreOf(id, b.name);
    this.placeBot(b);
  }
  placeBot(b) {
    const s = this.md.spawns[this.slots[b.id] % this.md.spawns.length];
    b.p = [s.x, s.y, s.z]; b.v = [0, 0, 0]; b.yaw = s.yaw; b.q = qypr(s.yaw, 0, 0); b.hist = []; b.wp = null; b.tgt = null; b.seen = 0;
    b.fireAt = now() + LZ.safe + 1 + rnd();
    b.way = s.ways ? [...s.ways[Math.floor(rnd() * s.ways.length)]] : [];     // (out of its start bay: dronemaps.js)
  }
  // everyone a bot could shoot at: { id, p: [x, y, z], ref }
  enemiesOf(b) {
    const out = [];
    for (const id of this.alive) {
      if (id === b.id) continue;
      const q = this.s.players.get(id);
      if (q && q.q) out.push({ id, p: [q.x, q.y, q.z], ref: q });
      else { const o = this.bots.find(x => x.id === id); if (o) out.push({ id, p: o.p, ref: o }); }
    }
    return out;
  }
  clear(a, b, r = 0.5) {
    const col = this.md.col, L = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = Math.max(1, Math.ceil(L / 1.2));
    for (let i = 1; i <= n; i++) { const t = i / n; if (!col.free(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, r)) return false; }
    return true;
  }
  pickWaypoint(b) {
    const A = LZ_ARENA, en = this.safeLeft() > 0 ? [] : this.enemiesOf(b);      // (lasers still off: anywhere, not after anyone yet)
    for (let k = 0; k < 30; k++) {
      let x, y, z;
      if (en.length && k < 15 && rnd() < 0.7) {
        // (mostly somewhere near someone: hunting)
        const e = en[Math.floor(rnd() * en.length)];
        x = e.p[0] + (rnd() - 0.5) * 36; z = e.p[2] + (rnd() - 0.5) * 36; y = 3 + rnd() * 15;
      } else { x = A.x0 + 8 + rnd() * (A.x1 - A.x0 - 16); z = A.z0 + 8 + rnd() * (A.z1 - A.z0 - 16); y = 2.5 + rnd() * 18; }
      x = Math.max(A.x0 + 4, Math.min(A.x1 - 4, x)); z = Math.max(A.z0 + 4, Math.min(A.z1 - 4, z));
      const w = [x, y, z];
      if (this.md.col.free(x, y, z, 1) && this.clear(b.p, w)) return w;
    }
    return null;
  }
  botStep(b, dt) {
    const L = LZ_BOT[this.level], t = now();
    if (this.ph !== 'fight' || !this.alive.has(b.id)) {
      // (on its pad until the round starts; it just hovers in place between rounds)
      if (this.ph === 'count' || this.ph === 'wait') this.placeBot(b);
      return;
    }
    // who can it see? (looked at every 0.3 s: lines of sight cost)
    // (while the lasers are off it looks for nobody: it flies off somewhere, and starts looking once they work)
    b.losT -= dt;
    if (this.safeLeft() > 0) { b.losT = 0; b.tgt = null; b.vis = false; b.seen = 0; }
    else if (b.losT <= 0) {
      b.losT = 0.3;
      let best = null;
      for (const e of this.enemiesOf(b)) {
        const dx = e.p[0] - b.p[0], dy = e.p[1] - b.p[1], dz = e.p[2] - b.p[2], dist = Math.hypot(dx, dy, dz);
        if (dist > L.sight || (best && dist > best.dist)) continue;
        const dir = [dx / dist, dy / dist, dz / dist];
        if (rayDist(this.md.col, b.p, dir, dist) >= dist - 0.6) best = { e, dist };
      }
      const was = b.tgt && b.tgt.id;
      b.tgt = best ? best.e : null;
      b.vis = !!best;
      if (!best || best.e.id !== was) b.seen = 0;
    }
    if (b.tgt) { const e = this.enemiesOf(b).find(x => x.id === b.tgt.id); if (e) b.tgt = e; else { b.tgt = null; b.vis = false; } }
    if (b.vis) b.seen += dt;
    // where to go: round its target (keeping some distance, sliding sideways), or to a waypoint
    let goal = null;
    if (b.vis && b.tgt) {
      const e = b.tgt.p, dx = e[0] - b.p[0], dz = e[2] - b.p[2], dh = Math.hypot(dx, dz) || 1;
      b.sideT -= dt; if (b.sideT <= 0) { b.sideT = 1.4 + rnd() * 2; b.side = -b.side; }
      const keep = dh > 22 ? 1 : dh < 11 ? -1 : 0;
      goal = [b.p[0] + (dx / dh) * keep * 4 + (-dz / dh) * b.side * 4, b.p[1] + Math.max(-2, Math.min(2, e[1] - b.p[1])), b.p[2] + (dz / dh) * keep * 4 + (dx / dh) * b.side * 4];
      b.wp = null; b.way = [];
    } else if (b.way && b.way.length) {
      goal = b.way[0];
      if (Math.hypot(goal[0] - b.p[0], goal[1] - b.p[1], goal[2] - b.p[2]) < 1.3) b.way.shift();
    } else {
      if (!b.wp || Math.hypot(b.wp[0] - b.p[0], b.wp[1] - b.p[1], b.wp[2] - b.p[2]) < 2.5) b.wp = this.pickWaypoint(b);
      goal = b.wp;
    }
    // fly (smoothly, never through anything; stuck = a new waypoint)
    const want = [0, 0, 0];
    if (goal) {
      const gx = goal[0] - b.p[0], gy = goal[1] - b.p[1], gz = goal[2] - b.p[2], gl = Math.hypot(gx, gy, gz);
      if (gl > 0.3) { const sp = L.speed * Math.min(1, gl / 3); want[0] = gx / gl * sp; want[1] = gy / gl * sp * 0.7; want[2] = gz / gl * sp; }
    }
    const k = Math.min(1, dt * 2.2);
    for (let i = 0; i < 3; i++) b.v[i] += (want[i] - b.v[i]) * k;
    const A = LZ_ARENA, col = this.md.col;
    const n = [b.p[0] + b.v[0] * dt, Math.max(1.4, Math.min(23, b.p[1] + b.v[1] * dt)), b.p[2] + b.v[2] * dt];
    n[0] = Math.max(A.x0 + 1.5, Math.min(A.x1 - 1.5, n[0])); n[2] = Math.max(A.z0 + 1.5, Math.min(A.z1 - 1.5, n[2]));
    if (col.free(n[0], n[1], n[2], 0.45)) b.p = n;
    else {
      // slide along whatever it met, one axis at a time
      let moved = false;
      for (const ax of [0, 2, 1]) {
        const m = [...b.p]; m[ax] = n[ax];
        if (col.free(m[0], m[1], m[2], 0.45)) { b.p = m; moved = true; } else b.v[ax] *= -0.3;
      }
      if (!moved) { b.wp = null; b.side = -b.side; }
    }
    b.stuckT += dt;
    if (b.stuckT > 2) { if (b.stuckP && Math.hypot(b.p[0] - b.stuckP[0], b.p[2] - b.stuckP[2]) < 0.6 && !b.vis) { b.wp = null; b.way = []; } b.stuckP = [...b.p]; b.stuckT = 0; }
    // turn: to its target, else the way it is flying
    let face = b.yaw;
    if (b.vis && b.tgt) face = Math.atan2(-(b.tgt.p[0] - b.p[0]), -(b.tgt.p[2] - b.p[2]));
    else if (Math.hypot(b.v[0], b.v[2]) > 0.5) face = Math.atan2(-b.v[0], -b.v[2]);
    let dy = face - b.yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    b.yaw += Math.max(-L.turn * dt, Math.min(L.turn * dt, dy));
    // its tilt follows its speed (as a real drone leans into it)
    const fx = -Math.sin(b.yaw), fz = -Math.cos(b.yaw), rx = Math.cos(b.yaw), rz = -Math.sin(b.yaw);
    const vf = b.v[0] * fx + b.v[2] * fz, vr = b.v[0] * rx + b.v[2] * rz;
    b.q = qypr(b.yaw, -Math.max(-0.35, Math.min(0.35, vf * 0.05)), -Math.max(-0.35, Math.min(0.35, vr * 0.05)));
    b.hist.push([t, b.p[0], b.p[1], b.p[2]]);
    while (b.hist.length && b.hist[0][0] < t - 0.9) b.hist.shift();
    // fire: it has seen its target long enough, it is facing it, its 3 s are up
    if (b.vis && b.tgt && b.seen >= L.react && t >= b.fireAt && Math.abs(dy) < 0.35) this.botFire(b, L, t);
  }
  botFire(b, L, t) {
    const e = b.tgt, dx = e.p[0] - b.p[0], dy = e.p[1] - b.p[1], dz = e.p[2] - b.p[2], dist = Math.hypot(dx, dy, dz) || 1;
    // aim at it, give or take its error (a little worse further away)
    const err = L.err * (0.7 + dist / 60), g = () => (rnd() + rnd() + rnd() - 1.5) * err;
    let dir = [dx / dist, dy / dist, dz / dist];
    const ax = [-dir[2], 0, dir[0]], al = Math.hypot(ax[0], ax[2]) || 1, a = g(), c = g();
    dir = [dir[0] + ax[0] / al * a, dir[1] + c, dir[2] + ax[2] / al * a];
    const l = Math.hypot(dir[0], dir[1], dir[2]); dir = dir.map(v => v / l);
    const o = [b.p[0] + dir[0] * 0.3, b.p[1] + dir[1] * 0.3, b.p[2] + dir[2] * 0.3];
    let end = rayDist(this.md.col, o, dir, LZ.range);
    const r = rayPoint(o, dir, e.p);
    const hit = r.dist < LZ.hitR && r.s < end && this.alive.has(e.id);
    if (hit) end = r.s;
    b.fireAt = t + LZ.cool + rnd() * 0.8;
    this.s.broadcast({ t: 'fpvfx', k: 'zap', id: b.id, o: o.map(r2), e: [r2(o[0] + dir[0] * end), r2(o[1] + dir[1] * end), r2(o[2] + dir[2] * end)], hit: hit ? 1 : 0 });
    if (hit) this.kill(e.ref, b.id);
  }
}
