// Carts vs Drones on the host (the host's browser and the home server). Two teams: one drives golf carts down
// Ridgeway's long winding road (dronemaps.js, cdphys.js), the other flies kamikaze drones at them. The carts win a
// round when one of them crosses the finish line; the drones win it when the clock runs out. Each drone is one blast:
// it goes off when it touches a cart, hits anything, or its pilot sets it off, and the pilot gets a new one from a
// launch pad further down the road a few seconds later. A wrecked cart is back at its last checkpoint after a
// moment. Half the rounds each side, then the teams swap (half time). Most rounds won wins; a tie goes to the team
// whose carts got further.
//
// Every screen drives its own cart / flies its own drone (drone.js + cdclient.js) and tells the host where it is; the
// host checks it (no jumps along the road, the blast where the drone really was) and decides every hit.
import { loadDroneMap, CD_MAP } from './dronemaps.js';
import { qypr } from './dronephys.js';
import { CD_CART, BLAST, roadNear, roadAt, yawOf, makeCart, cartStep, cartDist, blastDamage } from './cdphys.js';

export const CD = {
  halves: [1, 2, 3],     // rounds each side before the swap (the match is twice that)
  wait: 12,              // s at most to wait for everyone's game to load
  count: 5,              // s on the start line before a round
  roundTime: 150,        // s: the carts have 2:30 to get to the finish
  end: 6,                // s after a round
  half: 8,               // s of half time
  wreck: 4,              // s a wrecked cart burns before it is back at its checkpoint
  droneWait: 3,          // s after a blast before the next drone
  battery: 45,           // s a drone flies before its battery is flat (it goes off)
  near: 8,               // m: a blast must be this close to where the drone last was
  maxTeam: 4,            // players a team
  speedCap: 34,          // m/s: a cart may not move further than this between two updates (boost is 24)
};
export const CD_BOT = {
  easy: { thr: 0.8, boost: 0.25, dodge: 0.2, dspeed: 17, err: 4.2, react: 1.8, cruise: 22 },
  normal: { thr: 0.92, boost: 0.55, dodge: 0.5, dspeed: 20, err: 2.8, react: 1.1, cruise: 20 },
  hard: { thr: 1, boost: 0.9, dodge: 0.8, dspeed: 24, err: 1.6, react: 0.6, cruise: 18 },
};
const BOT_NAMES = ['BOT Dash', 'BOT Rook', 'BOT Pip', 'BOT Moss', 'BOT Juno', 'BOT Vale', 'BOT Kit'];
const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
const now = () => performance.now() / 1000;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrap = (a) => { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; };
const other = (t) => (t === 'A' ? 'B' : 'A');

export class CartHost {
  // cfg: { half (rounds a side), bots + size (Practice: players a team), level (bots), side ('carts' | 'drones': the
  // Practice player's first side) }
  constructor(server, cfg = {}) {
    this.s = server;
    this.map = CD_MAP;
    this.md = loadDroneMap(CD_MAP);
    this.M = this.md.map; this.road = this.M.road;
    this.cd = true; this.laser = false; this.race = false; this.laps = 0;
    this.perHalf = CD.halves.includes(cfg.half) ? cfg.half : 2;
    this.rounds = this.perHalf * 2;
    this.level = CD_BOT[cfg.level] ? cfg.level : 'normal';
    this.rnd = cfg.rng || Math.random;
    this.first = cfg.side === 'drones' ? 'B' : 'A';      // the team on the carts in the first half
    this.ph = 'wait'; this.phT = 0; this.round = 0;
    this.cartTeam = this.first;
    this.team = new Map(); this.role = new Map();        // id → 'A' | 'B', id → 'c' (cart) | 'd' (drone)
    this.carts = new Map(); this.drones = new Map();
    this.stats = new Map();                              // id → { name, team, kills, wrecks, dmg, fin, best, booms, left, bot }
    this.score = { A: 0, B: 0 }; this.prog = { A: 0, B: 0 };
    this.place = {};                                     // id → [x, y, z, yaw, air, n]: where the host put them last
    this.placeN = 0;
    this.bots = [];
    this.slots = {};
    this.winner = null; this.why = null; this.by = null; this.finT = null;
    this.stateT = 0; this.t0 = 0;
    // the teams: online from the lobby (Orange = A, Blue = B), evened up; Practice: you in A, bots for the rest
    const hs = this.humans();
    if (this.s.botCfg || this.s.practice) {
      const size = clamp(cfg.size | 0 || 2, 1, CD.maxTeam);
      for (const p of hs) this.setTeam(p.id, p.name, 'A');
      let k = 0;
      for (let i = hs.length; i < size; i++) this.addBot(k++, 'A');
      for (let i = 0; i < size; i++) this.addBot(k++, 'B');
    } else {
      for (const p of hs) this.setTeam(p.id, p.name, p.lobbyTeam === 'def' ? 'B' : 'A');
      this.balance();
    }
  }
  humans() { return [...this.s.players.values()].filter(p => !p.dummy && !p.bot); }
  ids() { return [...this.humans().map(p => p.id), ...this.bots.map(b => b.id)]; }
  members(t) { return this.ids().filter(id => this.team.get(id) === t); }
  nameOf(id) { const p = this.s.players.get(id); if (p) return p.name; const b = this.bots.find(x => x.id === id); return b ? b.name : '?'; }
  freeSlot() { const used = new Set(Object.values(this.slots)); let k = 0; while (used.has(k)) k++; return k; }
  setTeam(id, name, t, bot = false) {
    this.team.set(id, t);
    if (this.slots[id] == null) this.slots[id] = this.freeSlot();
    let st = this.stats.get(id);
    if (!st) {
      // (someone coming back by the same name gets their numbers back)
      const old = !bot && [...this.stats.entries()].find(([, v]) => v.left && !v.bot && v.name.toLowerCase() === String(name).toLowerCase());
      if (old) { this.stats.delete(old[0]); st = old[1]; st.left = 0; } else st = { name, team: t, kills: 0, wrecks: 0, dmg: 0, fin: 0, best: null, booms: 0, left: 0, bot: bot ? 1 : 0 };
      this.stats.set(id, st);
    }
    st.team = t;
  }
  // online: no team more than one bigger than the other (and nobody alone on an empty field)
  balance() {
    for (let i = 0; i < 10; i++) {
      const A = this.members('A'), B = this.members('B');
      if (Math.abs(A.length - B.length) <= 1 && A.length <= CD.maxTeam && B.length <= CD.maxTeam) break;
      const [big, small] = A.length > B.length ? [A, 'B'] : [B, 'A'];
      const id = big[big.length - 1];
      this.setTeam(id, this.nameOf(id), small);
    }
  }

  // ---------- who's in ----------
  join(p) {
    const old = [...this.stats.values()].find(v => v.left && !v.bot && v.name.toLowerCase() === String(p.name).toLowerCase());
    let t;
    if (old && this.members(old.team).filter(id => !id.startsWith('cdb')).length < CD.maxTeam) t = old.team;
    else {
      // the team with fewer people (Practice: fewer real people; a bot of that team makes room)
      const hum = (x) => this.members(x).filter(id => !id.startsWith('cdb')).length;
      if (this.bots.length) t = hum('A') <= hum('B') ? 'A' : 'B';
      else t = this.members('A').length <= this.members('B').length ? 'A' : 'B';
    }
    const bot = this.bots.find(b => b.team === t);
    if (bot) this.dropBot(bot);
    this.setTeam(p.id, p.name, t);
    p.ready = false; p.q = null; p.hist = [];
    if (this.ph === 'count' || this.ph === 'run' || this.ph === 'end') this.enter(p.id);
    this.broadcastState();
  }
  leave(p) {
    const st = this.stats.get(p.id);
    if (st) st.left = 1;
    this.team.delete(p.id); this.role.delete(p.id); this.carts.delete(p.id); this.drones.delete(p.id);
    delete this.slots[p.id]; delete this.place[p.id];
    if (!this.humans().length) { this.finish(); return; }
    this.broadcastState();
    this.checkTeams();
  }
  // a team with nobody left on it: the round goes to the other side (online with one team empty: the results)
  checkTeams() {
    if (this.ph !== 'run' && this.ph !== 'count') return;
    const c = this.members(this.cartTeam).length, d = this.members(other(this.cartTeam)).length;
    if (!c) this.endRound(other(this.cartTeam), 'left');
    else if (!d) this.endRound(this.cartTeam, 'left');
  }

  // ---------- messages ----------
  msg(p, m) {
    switch (m.t) {
      case 'fpvReady': p.ready = true; return;
      case 'ds': return this.droneState(p, m.s);
      case 'cs': return this.cartState(p, m.s);
      case 'boom': return this.boomMsg(p, m);
      case 'reset': return this.resetMsg(p);
    }
  }
  droneState(p, s) {
    if (this.role.get(p.id) !== 'd' || !Array.isArray(s) || s.length < 9 || !s.slice(0, 8).every(Number.isFinite)) return;
    const d = this.drones.get(p.id);
    if (!d || !d.alive) return;
    const [W, D] = this.md.size;
    d.x = clamp(s[0], -5, W + 5); d.y = clamp(s[1], -5, 150); d.z = clamp(s[2], -5, D + 5);
    p.x = d.x; p.y = d.y; p.z = d.z;
    p.q = [s[3], s[4], s[5], s[6]];
    p.f = clamp(s[7] | 0, 0, 100); p.fl = s[8] | 0;
    p.ts = Number.isFinite(s[9]) && s[9] >= 0 ? Math.round(s[9]) : -1;
    const t = now();
    d.hist.push([t, d.x, d.y, d.z]);
    while (d.hist.length && d.hist[0][0] < t - 1.2) d.hist.shift();
  }
  cartState(p, s) {
    if (this.role.get(p.id) !== 'c' || !Array.isArray(s) || s.length < 7 || !s.slice(0, 6).every(Number.isFinite)) return;
    const c = this.carts.get(p.id);
    if (!c || c.wreck || (this.ph !== 'run' && this.ph !== 'end')) return;       // (on the start line until GO: the host keeps it there)
    const t = now(), gap = clamp(t - c.at, 0.04, 1);
    const [x, y, z] = s;
    // no jumps: further than a boosting cart could go is refused (it stays where the host had it)
    if (Math.hypot(x - c.x, z - c.z) > gap * CD.speedCap + 3) return;
    const n = roadNear(this.road, x, z, c.s, 90);
    if (n && n.s > c.s + gap * CD.speedCap + 10) return;
    c.x = x; c.y = y; c.z = z; c.yaw = wrap(s[3]); c.v = clamp(s[4], -10, 40); c.steer = clamp(s[5], -1, 1);
    c.fl = s[6] | 0; c.ts = Number.isFinite(s[7]) && s[7] >= 0 ? Math.round(s[7]) : -1;
    c.at = t;
    this.cartMoved(p.id, c, n, t);
  }
  // a cart's new spot: progress, checkpoints, the finish
  cartMoved(id, c, n, t) {
    if (n) { c.s = n.s; c.d = n.d; c.best = Math.max(c.best, n.s); }
    if (n && Math.abs(n.d) < 30) for (const cp of this.M.cdCps) if (cp > c.cp && n.s >= cp) c.cp = cp;
    c.hist.push([t, c.x, c.y, c.z, c.yaw]);
    while (c.hist.length && c.hist[0][0] < t - 0.6) c.hist.shift();
    if (this.ph === 'run' && n && n.s >= this.M.cdFinishS && Math.abs(n.d) < this.road.w / 2 + 6) this.cartHome(id);
  }
  boomMsg(p, m) {
    const d = this.drones.get(p.id);
    if (this.role.get(p.id) !== 'd' || !d || !d.alive) return;
    let x = +m.x, y = +m.y, z = +m.z;
    if (![x, y, z].every(Number.isFinite)) { x = d.x; y = d.y; z = d.z; }
    // (where the drone really was: a blast far from its last reports happens at its last report instead)
    const pts = [[d.x, d.y, d.z], ...d.hist.filter(h => h[0] > now() - 1).map(h => [h[1], h[2], h[3]])];
    if (!pts.some(q => Math.hypot(q[0] - x, q[1] - y, q[2] - z) <= CD.near)) { x = d.x; y = d.y; z = d.z; }
    this.blast(p.id, x, y, z);
  }
  resetMsg(p) {
    // a cart stuck or lost: back to its last checkpoint (a few seconds apart)
    const c = this.carts.get(p.id);
    if (this.role.get(p.id) !== 'c' || !c || c.wreck || this.ph !== 'run' || now() - (c.resetAt || 0) < 3) return;
    c.resetAt = now();
    this.placeCart(p.id, c.cp, true);
  }

  // ---------- blasts ----------
  blast(id, x, y, z) {
    const d = this.drones.get(id);
    if (!d || !d.alive) return;
    d.alive = false; d.at = now() + CD.droneWait;
    const st = this.stats.get(id);
    if (st) st.booms++;
    const mine = this.team.get(id), hits = [], kills = [];
    if (this.ph === 'run') {
      const t = now();
      for (const [cid, c] of this.carts) {
        if (c.wreck || this.team.get(cid) === mine || this.role.get(cid) !== 'c') continue;
        // the closest the cart was to the blast in the last moment (its screen and ours don't see quite the same instant)
        let dist = cartDist(c, x, y, z);
        for (const h of c.hist) if (h[0] > t - 0.35) dist = Math.min(dist, cartDist({ x: h[1], y: h[2], z: h[3], yaw: h[4] }, x, y, z));
        const dmg = Math.min(c.hp, blastDamage(dist));
        if (dmg <= 0) continue;
        c.hp -= dmg;
        if (st) st.dmg += dmg;
        hits.push([cid, dmg, c.hp]);
        if (c.hp <= 0) { this.wreck(cid, c, id); kills.push(cid); }
      }
    }
    this.s.broadcast({ t: 'fpvfx', k: 'boom', id, x: r2(x), y: r2(y), z: r2(z), hits, kills });
    this.broadcastState();
  }
  wreck(cid, c, by) {
    c.hp = 0; c.v = 0; c.wreck = now() + CD.wreck;
    const a = this.stats.get(by), v = this.stats.get(cid);
    if (a) a.kills++;
    if (v) v.wrecks++;
  }

  // ---------- placing people ----------
  setPlace(id, x, y, z, yaw, air) { this.place[id] = [r2(x), r2(y), r2(z), r3(yaw), air ? 1 : 0, ++this.placeN]; }
  // a cart at a checkpoint (cp = metres along the road; 0 = the start line), beside any other cart there
  placeCart(id, cp, keepHp = false) {
    const c = this.carts.get(id) || makeCart(0, 0, 0, 0);
    let x, z, yaw;
    if (!cp) {
      const grid = this.M.cdStart, k = this.members(this.team.get(id)).indexOf(id);
      const g = grid[clamp(k, 0, grid.length - 1)];
      x = g.x; z = g.z; yaw = g.yaw;
    } else {
      const lanes = [-2.2, 2.2, 0, -3.4, 3.4];
      let best = null;
      for (const ln of lanes) {
        const a = roadAt(this.road, cp), px = a.x - a.dz * ln, pz = a.z + a.dx * ln;
        const near = Math.min(99, ...[...this.carts.entries()].filter(([o, q]) => o !== id && !q.wreck).map(([, q]) => Math.hypot(q.x - px, q.z - pz)));
        if (!best || near > best.near + 0.5) best = { x: px, z: pz, yaw: yawOf(a.dx, a.dz), near };
      }
      x = best.x; z = best.z; yaw = best.yaw;
    }
    Object.assign(c, makeCart(x, this.md.col.heightAt(x, z), z, yaw), { hp: keepHp ? c.hp : CD_CART.hp, wreck: 0, cp, at: now(), hist: [], fl: 0, ts: -1 });
    const n = roadNear(this.road, x, z);
    c.s = n ? n.s : cp; c.d = n ? n.d : 0; c.best = Math.max(c.best || 0, c.s);
    if (!keepHp) c.hp = CD_CART.hp;
    this.carts.set(id, c);
    this.setPlace(id, x, c.y, z, yaw, 0);
  }
  // the pads a new drone may start from: some way down the road from the leading cart
  padFor(id, air) {
    const pads = this.M.cdPads;
    if (!air) {
      // (the start of a round: on the pads past the start line, one each)
      const k = this.members(this.team.get(id)).indexOf(id), list = pads.filter(p => p.s > 120 && p.s < 520);
      return list[clamp(k, 0, list.length - 1)] || pads[0];
    }
    const lead = Math.max(0, ...[...this.carts.entries()].filter(([cid, c]) => this.role.get(cid) === 'c' && !c.wreck).map(([, c]) => c.s));
    let list = pads.filter(p => p.s > lead + 50 && p.s < lead + 280);
    if (!list.length) list = pads.filter(p => p.s > lead - 40);
    if (!list.length) list = pads.slice(-2);
    return list[Math.floor(this.rnd() * list.length)];
  }
  placeDrone(id, air) {
    const pad = this.padFor(id, air);
    const lead = Math.max(0, ...[...this.carts.values()].filter(c => !c.wreck).map(c => c.s));
    const look = roadAt(this.road, Math.min(pad.s - 10, Math.max(lead, pad.s - 120)));
    const yaw = Math.atan2(-(look.x - pad.x), -(look.z - pad.z));
    const y = pad.y + (air ? 10 : 0);
    const d = { alive: true, at: 0, born: now(), x: pad.x, y, z: pad.z, hist: [], v: [0, 0, 0], yaw, q: qypr(yaw, 0, 0), err: null, wait: 0 };
    this.drones.set(id, d);
    const p = this.s.players.get(id);
    if (p) { p.x = pad.x; p.y = y; p.z = pad.z; p.q = null; }
    this.setPlace(id, pad.x, y, pad.z, yaw, air);
  }
  // someone in the round: a cart or a drone as their team plays this round
  enter(id) {
    const t = this.team.get(id), cart = t === this.cartTeam;
    this.role.set(id, cart ? 'c' : 'd');
    if (cart) {
      this.drones.delete(id);
      // (joining a round under way: at the checkpoint of the team's last cart)
      const mates = [...this.carts.entries()].filter(([o]) => o !== id && this.team.get(o) === t && this.role.get(o) === 'c').map(([, c]) => c.cp);
      this.placeCart(id, this.ph === 'count' || !mates.length ? 0 : Math.min(...mates));
    } else {
      this.carts.delete(id);
      if (this.ph === 'count') this.placeDrone(id, false);
      else { this.drones.set(id, { alive: false, at: now() + 1, born: 0, x: 0, y: 0, z: 0, hist: [], v: [0, 0, 0], yaw: 0, q: [0, 0, 0, 1] }); }
    }
  }

  // ---------- rounds ----------
  startRound() {
    const online = !this.s.practice && !this.s.botCfg;
    if (online && (this.humans().length < 2 || !this.members('A').length || !this.members('B').length)) { this.finish(); return; }
    this.round++;
    this.cartTeam = this.round <= this.perHalf ? this.first : other(this.first);
    this.carts.clear(); this.drones.clear(); this.place = {};
    this.winner = null; this.why = null; this.by = null; this.finT = null;
    this.ph = 'count'; this.phT = 0;
    for (const id of this.ids()) this.enter(id);
    for (const b of this.bots) b.stuck = 0;
    this.broadcastState();
  }
  cartHome(id) {
    if (this.ph !== 'run') return;
    const st = this.stats.get(id), t = now() - this.t0;
    if (st) { st.fin++; st.best = st.best == null ? t : Math.min(st.best, t); }
    this.endRound(this.cartTeam, 'finish', id, t);
  }
  endRound(win, why, by = null, t = null) {
    if (this.ph !== 'run' && this.ph !== 'count') return;
    // the cart team's progress this round (the tie-break): the finish = 1 + time to spare, else how far they got
    const ct = this.cartTeam;
    const far = Math.max(0, ...[...this.carts.entries()].filter(([id]) => this.team.get(id) === ct).map(([, c]) => c.best || 0));
    this.prog[ct] += why === 'finish' ? 1 + Math.max(0, CD.roundTime - t) / CD.roundTime : Math.min(1, far / this.M.cdFinishS);
    this.ph = 'end'; this.phT = 0;
    this.winner = win; this.why = why; this.by = by; this.finT = t;
    this.score[win]++;
    this.s.broadcast({ t: 'fpvfx', k: 'round', w: win, why, by, time: t == null ? null : r2(t), round: this.round });
    this.broadcastState();
  }
  // decided already? (one team can no longer be caught)
  decided() { const left = this.rounds - this.round; return Math.abs(this.score.A - this.score.B) > left; }
  matchWinner() {
    if (this.score.A !== this.score.B) return this.score.A > this.score.B ? 'A' : 'B';
    if (Math.abs(this.prog.A - this.prog.B) > 0.005) return this.prog.A > this.prog.B ? 'A' : 'B';
    return null;
  }
  standings() {
    return [...this.stats.entries()].map(([id, v]) => ({ id, name: v.name, team: v.team, kills: v.kills, wrecks: v.wrecks, dmg: v.dmg, fin: v.fin, best: v.best == null ? null : r2(v.best), booms: v.booms, left: v.left, bot: v.bot }))
      .sort((a, b) => b.fin - a.fin || b.kills - a.kills || b.dmg - a.dmg || a.wrecks - b.wrecks);
  }
  finish() {
    if (this.ph === 'over') return;
    this.ph = 'over';
    this.s.cdOver({ standings: this.standings(), score: { ...this.score }, prog: { A: r2(this.prog.A), B: r2(this.prog.B) }, winner: this.matchWinner(), rounds: this.round, of: this.rounds });
  }
  end() { this.finish(); }

  left() {
    const T = { count: CD.count, run: CD.roundTime, end: CD.end, half: CD.half }[this.ph] || 0;
    return Math.max(0, T - this.phT);
  }
  state() {
    const names = {}, teams = {}, roles = {};
    for (const b of this.bots) names[b.id] = b.name;
    for (const [id, t] of this.team) teams[id] = t;
    for (const [id, r] of this.role) roles[id] = r;
    const alive = [...this.drones.entries()].filter(([, d]) => d.alive).map(([id]) => id);
    const next = {};
    for (const [id, d] of this.drones) if (!d.alive && d.at) next[id] = r2(Math.max(0, d.at - now()));
    for (const [id, c] of this.carts) if (c.wreck) next[id] = r2(Math.max(0, c.wreck - now()));
    return {
      cd: 1, ph: this.ph, left: r2(this.left()), round: this.round, rounds: this.rounds, half: this.perHalf, carts: this.cartTeam,
      score: this.score, teams, roles, names, slots: this.slots, place: this.place, alive, next,
      winner: this.winner, why: this.why, by: this.by, finT: this.finT == null ? null : r2(this.finT), fin: this.M.cdFinishS, battery: CD.battery,
      stats: this.standings().filter(s => !s.left).map(s => [s.id, s.name, s.team, s.kills, s.wrecks, s.dmg, s.fin]),
    };
  }
  broadcastState() { this.stateT = 0; this.s.broadcast({ t: 'fpv', s: this.state() }); }

  tick(dt) {
    this.phT += dt;
    const t = now();
    if (this.ph === 'wait' && (this.humans().every(p => p.ready) || this.phT > CD.wait)) this.startRound();
    else if (this.ph === 'count' && this.phT >= CD.count) { this.ph = 'run'; this.phT = 0; this.t0 = t; for (const c of this.carts.values()) c.at = t; this.broadcastState(); }
    else if (this.ph === 'run' && this.phT >= CD.roundTime) this.endRound(other(this.cartTeam), 'time');
    else if (this.ph === 'end' && this.phT >= CD.end) {
      if (this.round >= this.rounds || this.decided()) this.finish();
      else if (this.round === this.perHalf) { this.ph = 'half'; this.phT = 0; this.carts.clear(); this.drones.clear(); this.broadcastState(); }
      else this.startRound();
    } else if (this.ph === 'half' && this.phT >= CD.half) this.startRound();
    if (this.ph === 'over') return;
    if (this.ph === 'run' || this.ph === 'end') {
      let changed = false;
      // wrecked carts back at their checkpoints; new drones; flat batteries
      for (const [id, c] of this.carts) if (c.wreck && t >= c.wreck) { this.placeCart(id, c.cp); changed = true; }
      for (const [id, d] of this.drones) {
        if (!d.alive && d.at && t >= d.at && this.ph === 'run') { this.placeDrone(id, true); changed = true; }
        else if (d.alive && this.ph === 'run' && t - d.born > CD.battery + 1.5) this.blast(id, d.x, d.y, d.z);
      }
      if (changed) this.broadcastState();
    }
    const step = Math.min(dt, 0.1);
    for (const b of this.bots) {
      if (this.role.get(b.id) === 'c') this.botCart(b, step);
      else if (this.role.get(b.id) === 'd') this.botDrone(b, step);
    }
    this.stateT += dt;
    if (this.stateT > 1) this.broadcastState();
    this.snapshot();
  }
  snapshot() {
    if (this.ph === 'wait' || this.ph === 'half') return;
    const d = [], c = [];
    const live = this.ph === 'count' || this.ph === 'run' || this.ph === 'end';
    for (const [id, dr] of this.drones) {
      if (!dr.alive || !live) continue;
      const p = this.s.players.get(id);
      if (p && p.q) d.push([id, r2(dr.x), r2(dr.y), r2(dr.z), p.q[0], p.q[1], p.q[2], p.q[3], p.f | 0, p.fl | 0, p.ts ?? -1]);
      else if (!p) { const q = dr.q.map(r3); d.push([id, r2(dr.x), r2(dr.y), r2(dr.z), q[0], q[1], q[2], q[3], 55, 2, Math.round(performance.now())]); }
    }
    const ms = Math.round(performance.now());
    for (const [id, k] of this.carts) {
      const bot = !this.s.players.get(id);
      c.push([id, r2(k.x), r2(k.y), r2(k.z), r3(k.yaw), r2(k.v), r2(k.steer), Math.max(0, Math.round(k.hp)), (k.wreck ? 1 : 0) | ((k.fl | 0) & 2) | (bot && k.boosting ? 2 : 0), Math.round(k.s || 0), bot || this.ph === 'count' ? ms : k.ts ?? -1]);
    }
    if (d.length) this.s.broadcast({ t: 'dsnap', d });
    if (c.length) this.s.broadcast({ t: 'csnap', c });
  }

  // ---------- bots (Practice only) ----------
  addBot(i, t) {
    const id = 'cdb' + (i + 1);
    const b = { id, name: BOT_NAMES[i % BOT_NAMES.length], bot: true, team: t, lane: 0, laneT: 0, stuck: 0, rev: 0, look: 0 };
    this.bots.push(b);
    this.setTeam(id, b.name, t, true);
  }
  dropBot(b) {
    this.bots = this.bots.filter(x => x !== b);
    this.team.delete(b.id); this.role.delete(b.id); this.carts.delete(b.id); this.drones.delete(b.id);
    this.stats.delete(b.id); delete this.slots[b.id]; delete this.place[b.id];
  }
  enemyDrones(t) { return [...this.drones.entries()].filter(([id, d]) => d.alive && this.team.get(id) !== t); }
  // a bot driving: along the road a little ahead of itself, in its lane; boosts when a drone is near (or on a straight,
  // hard), swerves away from a diving drone, backs out when stuck
  botCart(b, dt) {
    const c = this.carts.get(b.id);
    if (!c || c.wreck || this.ph !== 'run') return;
    const L = CD_BOT[this.level], t = now();
    const ahead = roadAt(this.road, c.s + 9 + Math.max(0, c.v) * 0.55);
    const tx = ahead.x - ahead.dz * b.lane, tz = ahead.z + ahead.dx * b.lane;
    const dy = wrap(yawOf(tx - c.x, tz - c.z) - c.yaw);
    // a bend coming: ease off
    const a = roadAt(this.road, c.s + 4), f = roadAt(this.road, c.s + 30);
    const bend = Math.abs(wrap(yawOf(f.dx, f.dz) - yawOf(a.dx, a.dz)));
    let thr = L.thr * (bend > 0.7 ? 0.62 : bend > 0.4 ? 0.8 : 1), boost = false;
    // drones about
    b.look -= dt;
    if (b.look <= 0) {
      b.look = 0.4;
      let near = null;
      for (const [, d] of this.enemyDrones(b.team)) { const dist = Math.hypot(d.x - c.x, d.y - c.y, d.z - c.z); if (!near || dist < near.dist) near = { d, dist }; }
      b.threat = near;
      if (near && near.dist < 28 && this.rnd() < L.dodge) {
        const side = (near.d.x - c.x) * Math.cos(c.yaw) + (near.d.z - c.z) * -Math.sin(c.yaw);       // (+ = the drone is on its right)
        b.lane = clamp(-Math.sign(side || 1) * (2.4 + this.rnd()), -3.2, 3.2); b.laneT = 1.2;
      }
      b.boostWant = (near && near.dist < 55 && this.rnd() < L.boost) || (this.level === 'hard' && bend < 0.2 && c.boost > 0.85);
    }
    b.laneT -= dt;
    if (b.laneT <= 0 && Math.abs(b.lane) > 0.1) b.lane *= Math.exp(-dt * 1.5);
    if (b.boostWant && bend < 0.5) boost = true;
    let steer = clamp(-dy * 2.4, -1, 1);
    // stuck (a wall, a tree): back out, then go on; still stuck: back to the checkpoint
    if (Math.abs(c.v) < 1) b.stuck += dt; else b.stuck = Math.max(0, b.stuck - dt * 2);
    if (b.rev > 0) { b.rev -= dt; thr = -1; steer = -steer; boost = false; }
    else if (b.stuck > 2) { b.rev = 1.1; b.stuck = 0; b.stuckN = (b.stuckN || 0) + 1; }
    if ((b.stuckN || 0) >= 3) { b.stuckN = 0; this.placeCart(b.id, c.cp, true); return; }
    for (let i = 0; i < 2; i++) cartStep(c, { thr, steer, boost }, dt / 2, this.md.col, this.road);
    if (c.v > 3) b.stuckN = 0;
    this.cartMoved(b.id, c, roadNear(this.road, c.x, c.z, c.s, 40), t);
  }
  // a bot drone: up over the trees towards the nearest enemy cart, then a dive at where it will be (give or take its
  // aim); it goes off when it touches the cart or the ground / anything solid
  botDrone(b, dt) {
    const d = this.drones.get(b.id);
    if (!d || !d.alive || this.ph !== 'run') return;
    const L = CD_BOT[this.level], col = this.md.col, t = now();
    d.wait += dt;
    let tgt = null;
    for (const [cid, c] of this.carts) {
      if (c.wreck || this.team.get(cid) === b.team) continue;
      const dist = Math.hypot(c.x - d.x, c.z - d.z);
      if (!tgt || dist < tgt.dist) tgt = { c, dist };
    }
    const speed = L.dspeed;
    let goal;
    if (!tgt || d.wait < L.react) goal = [d.x, Math.max(d.y, col.heightAt(d.x, d.z) + L.cruise * 0.6), d.z];
    else {
      const c = tgt.c, dist3 = Math.hypot(c.x - d.x, c.y + 1 - d.y, c.z - d.z), tau = Math.min(2.5, dist3 / speed);
      if (!d.err) { const a = this.rnd() * Math.PI * 2, r = Math.sqrt(this.rnd()) * L.err; d.err = [Math.cos(a) * r, Math.sin(a) * r]; }
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
      const px = c.x + fx * c.v * tau * 0.95 + d.err[0], pz = c.z + fz * c.v * tau * 0.95 + d.err[1];
      if (tgt.dist > 45) goal = [px, Math.max(col.heightAt(d.x, d.z), col.heightAt(px, pz)) + L.cruise, pz];
      else goal = [px, col.heightAt(px, pz) + 0.9, pz];
    }
    const gx = goal[0] - d.x, gy = goal[1] - d.y, gz = goal[2] - d.z, gl = Math.hypot(gx, gy, gz) || 1;
    const want = [gx / gl * speed, gy / gl * speed, gz / gl * speed];
    const k = Math.min(1, dt * 2.6);
    for (let i = 0; i < 3; i++) d.v[i] += (want[i] - d.v[i]) * k;
    const n = [d.x + d.v[0] * dt, d.y + d.v[1] * dt, d.z + d.v[2] * dt];
    const [W, D] = this.md.size;
    n[0] = clamp(n[0], 2, W - 2); n[2] = clamp(n[2], 2, D - 2);
    const ground = col.heightAt(n[0], n[2]);
    // touching a cart, the ground or anything solid: boom
    for (const [cid, c] of this.carts) if (!c.wreck && this.team.get(cid) !== b.team && cartDist(c, n[0], n[1], n[2]) < BLAST.touch + 0.25) { this.blast(b.id, n[0], n[1], n[2]); return; }
    if (n[1] < ground + 0.35 || !col.free(n[0], n[1], n[2], 0.25)) {
      // (on its way over, a tree in the way: up and over it rather than blow up for nothing)
      if (tgt && tgt.dist > 45 && col.free(d.x, d.y + speed * dt, d.z, 0.25)) { d.y += speed * dt; d.v[1] = Math.max(d.v[1], 2); }
      else this.blast(b.id, d.x, d.y, d.z);
      return;
    }
    d.x = n[0]; d.y = n[1]; d.z = n[2];
    const hs = Math.hypot(d.v[0], d.v[2]);
    if (hs > 0.5) d.yaw = Math.atan2(-d.v[0], -d.v[2]);
    d.q = qypr(d.yaw, -clamp(hs * 0.03, 0, 0.5) + clamp(d.v[1] * 0.02, -0.4, 0.3), 0);
    d.hist.push([t, d.x, d.y, d.z]);
    while (d.hist.length && d.hist[0][0] < t - 1.2) d.hist.shift();
  }
}
