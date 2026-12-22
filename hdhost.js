// Blend In on the host (the host's browser and the home server): rounds, who hunts, the townspeople (NPCs) and
// their jobs, the hiders' tasks and gems, the hunter's shots, the powers, points, and the Practice bots.
// Everyone in the crowd is a "figure" with a number that is shuffled every round: the screens are never told which
// figures are people. A hider moves on their own screen and says where their figure is (~15 times a second); the
// townspeople and the bots move here. Shots are checked here (what the hunter's screen saw, within reason).
import { HD, HD_MODES, MOVE, NPC_SPEED, JOG, A, POSES, EMOTES, TASKS, POWERS, HIDE_POWERS, HUNT_POWERS, rayBoxes, raySmoke, rayPerson, lowPose, angDiff, bodySpot } from './hdlogic.js';
import { loadHdMap, HD_MAP_IDS, isHdMap } from './hdmaps.js';

const BOT_NAMES = ['Mara', 'Jonah', 'Tess', 'Ilya', 'Noor', 'Bram', 'Odile', 'Kit'];
// how good the bots are. Hunting: sense = how fast a hunch about a real hider grows (per s, watching them), shoot =
// how sure it must be, aim = its aim's error (rad), react = s before it shoots at a new target, noise = how easily
// an innocent looks odd to it, still = how fast it grows about someone frozen on the spot far longer than any
// townsperson ever stands. Hiding: sprint = how often it runs (a give-away), smoke = how well it uses its smoke.
const BOT_LEVEL = {
  easy: { sense: 0.035, shoot: 1.3, aim: 0.03, react: 1.0, noise: 0.03, sprint: 0.45, smoke: 0.35, still: 0.15 },
  normal: { sense: 0.065, shoot: 1.0, aim: 0.016, react: 0.7, noise: 0.022, sprint: 0.22, smoke: 0.65, still: 0.25 },
  hard: { sense: 0.08, shoot: 0.9, aim: 0.008, react: 0.45, noise: 0.012, sprint: 0.08, smoke: 0.9, still: 0.4 },
};
const r2 = (v) => Math.round(v * 100) / 100;
const fin = Number.isFinite;
const HIST = 16;           // positions kept per figure (0.8 s at 20 a second) for checking shots
const EYE = 1.6;

export class HideHost {
  // cfg: { rounds, mode ('task' | 'gem'), map ('random' | id), practice, bots (hiders, Practice), level, seed }
  constructor(server, cfg) {
    this.s = server;
    this.cfg = cfg;
    this.practice = !!cfg.practice;
    this.mode = HD_MODES[cfg.mode] ? cfg.mode : 'task';
    this.rounds = HD.rounds.includes(cfg.rounds) ? cfg.rounds : 8;
    this.level = BOT_LEVEL[cfg.level] ? cfg.level : 'normal';
    this.mapChoice = isHdMap(cfg.map) ? cfg.map : 'random';
    this.seed = fin(cfg.seed) ? (cfg.seed | 0) || 1 : 1 + Math.floor(Math.random() * 2147483000);
    this.clock = 0; this.phT = 0; this.ph = 'wait'; this.round = 0;
    this.st = new Map();         // id → points and counts
    this.role = new Map();       // id → 'hunt' | 'hide' | 'caught' | 'w' (watching: joined mid-round)
    this.gone = new Map();       // name → stats of someone who left (back if they rejoin)
    this.picks = new Map();      // id → { hide, hunt, ready }
    this.queue = []; this.lastHunter = null; this.hunter = null;
    this.brains = new Map();     // bot id → its brain
    this.figs = []; this.byF = new Map(); this.figOf = new Map();
    this.gems = []; this.mines = []; this.smokes = [];
    this.nextF = 1; this.nextGem = 1; this.nextMine = 1;
    this.tries = HD.tries; this.lifeUsed = false;
    this.realAt = performance.now() / 1000;
    this.snapT = 0; this.stateT = 0;
    this.useMap(this.mapChoice === 'random' ? HD_MAP_IDS[Math.floor(this.rnd() * HD_MAP_IDS.length)] : this.mapChoice);
    for (const p of this.people()) this.addStats(p);
    if (this.practice) this.addBots(cfg.bots == null ? 3 : cfg.bots | 0);
    // (a crowd already walks about behind the pick screen)
    this.crowd([]);
    this.broadcastState(true);
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  people() { return [...this.s.players.values()].filter(p => !p.dummy); }
  humans() { return this.people().filter(p => !p.bot); }
  addStats(p) { if (!this.st.has(p.id)) this.st.set(p.id, { name: p.name, pts: 0, catches: 0, tasks: 0, gems: 0, surv: 0, hunts: 0, caught: 0, traps: 0, bot: !!p.bot, round: 0 }); }
  add(id, k, n = 1) { const s = this.st.get(id); if (s) { s[k] += n; if (k === 'pts') s.round += n; } }

  useMap(id) {
    this.mapId = id;
    this.map = loadHdMap(id);
    this.nav = this.map.nav;
    this.stBy = this.map.stations.map(() => null);     // figure doing the job there
    this.stRes = this.map.stations.map(() => null);    // figure on its way there
  }

  // ---------- the bots (Practice only) ----------
  addBots(n) {
    for (let k = 0; k < Math.max(0, Math.min(5, n)); k++) {
      let i = 0;
      while (this.s.players.has(`hdbot${i}`)) i++;
      const id = `hdbot${i}`;
      const used = new Set(this.people().map(p => p.name));
      const name = `BOT ${BOT_NAMES.find(n => !used.has(`BOT ${n}`)) || i}`;
      const p = { id, name, team: 'ffa', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, w: 'none', hp: 100, alive: false, kills: 0, deaths: 0, dummy: false, bot: true, ping: 0, inv: { primary: null, secondary: null }, money: 0, ammo: {} };
      this.s.players.set(id, p);
      this.s.bots.set(id, { update() {} });        // (the server sends bots nothing; their brains live here)
      this.brains.set(id, { sus: new Map() });
      this.addStats(p);
      this.picks.set(id, { hide: HIDE_POWERS[Math.floor(this.rnd() * 3)], hunt: HUNT_POWERS[Math.floor(this.rnd() * 3)], ready: true });
    }
  }

  // ---------- who hunts ----------
  // Everyone takes turns in a random order (so everyone hunts about as often), never twice running. In Practice the
  // bots take turns too.
  nextHunter() {
    const pool = (this.practice ? this.people() : this.humans()).filter(p => this.role.get(p.id) !== 'gone');
    const ok = (id) => pool.some(p => p.id === id);
    this.queue = this.queue.filter(ok);
    if (!this.queue.length) {
      const ids = pool.map(p => p.id);
      for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
      if (ids.length > 1 && ids[0] === this.lastHunter) ids.push(ids.shift());
      this.queue = ids;
    }
    let h = this.queue.shift();
    if (h === this.lastHunter && this.queue.length) { this.queue.push(h); h = this.queue.shift(); }
    return h;
  }

  // ---------- the crowd ----------
  newFig(seed, x, z, pid = null) {
    const f = { f: this.nextF++, seed, pid, x, y: 0, z, yaw: this.rnd() * Math.PI * 2, anim: A.stand, arg: 0, spd: 0, alive: true, hist: [], path: null, pi: 0, wantYaw: null };
    f.speed = NPC_SPEED[0] + this.rnd() * (NPC_SPEED[1] - NPC_SPEED[0]);
    f.state = 'idle'; f.until = this.clock + this.rnd() * 2.5; f.goal = null;
    this.figs.push(f); this.byF.set(f.f, f);
    if (pid) this.figOf.set(pid, f);
    return f;
  }
  seedNew() { return 1 + Math.floor(this.rnd() * 999999937); }
  spot(away = [], min = 3) {
    let best = null;
    for (let n = 0; n < 60; n++) {
      const [x, z] = this.nav.randomSpot(() => this.rnd());
      if (away.every(([ax, az, r]) => Math.hypot(ax - x, az - z) >= (r ?? min))) return [x, z];
      if (!best) best = [x, z];
    }
    return best;
  }
  // a fresh crowd: the townspeople and one figure for each hider, spread round the map (numbers shuffled)
  crowd(hiders) {
    this.figs = []; this.byF.clear(); this.figOf.clear();
    this.stBy.fill(null); this.stRes.fill(null);
    const n = Math.max(this.map.npcs, hiders.length + 16);
    const ids = [];
    for (let i = 0; i < n; i++) ids.push(i);
    for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(this.rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
    this.nextF = 1 + Math.floor(this.rnd() * 200);
    const away = [[this.map.hunter.x, this.map.hunter.z, 9]];
    const order = [];
    for (let i = 0; i < n; i++) order.push(i < hiders.length ? hiders[i] : null);
    // (figure numbers handed out in a shuffled order, so the hiders' numbers mean nothing)
    for (const k of ids) {
      const pid = order[k];
      const [x, z] = this.spot(away, 2.2);
      away.push([x, z, 2.2]);
      const fig = this.newFig(this.seedNew(), x, z, pid);
      if (!pid) fig.brain = 'npc';
      else if (this.brains.has(pid)) fig.brain = 'bot';
    }
  }
  spawnNpc() {
    const h = this.hunterPos();
    const [x, z] = this.spot(h ? [[h.x, h.z, 16]] : [], 16);
    const f = this.newFig(this.seedNew(), x, z);
    f.brain = 'npc';
    this.dirty = true;
  }

  // ---------- rounds ----------
  newRound() {
    this.round++;
    if (this.round > 1 && this.mapChoice === 'random') {
      const ids = HD_MAP_IDS.filter(id => id !== this.mapId);
      this.useMap(ids[Math.floor(this.rnd() * ids.length)]);
    }
    this.hunter = this.nextHunter();
    this.lastHunter = this.hunter;
    this.add(this.hunter, 'hunts');
    this.role.clear();
    const hiders = [];
    for (const p of this.people()) {
      this.addStats(p);
      this.st.get(p.id).round = 0;
      const r = p.id === this.hunter ? 'hunt' : 'hide';
      this.role.set(p.id, r);
      if (r === 'hide') hiders.push(p.id);
      p.alive = true;
      p.carried = 0; p.stuckUntil = 0; p.list = r === 'hide' && this.mode === 'task' ? this.newList([]) : [];
      p.cdUntil = 0; p.lastShot = -9; p.task = null;
      const b = this.brains.get(p.id);
      if (b) { b.sus = new Map(); b.path = null; b.target = null; b.aimT = 0; b.think = 0; b.shy = 1; b.goalT = 0; b.look = 0; b.powT = 4 + this.rnd() * 20; }
    }
    this.hiders = hiders;
    this.crowd(hiders);
    this.tries = HD.tries; this.lifeUsed = false;
    this.gems = []; this.mines = []; this.smokes = [];
    this.win = null; this.why = null; this.cutAt = null;
    const h = this.map.hunter, hp = this.s.players.get(this.hunter);
    if (hp) Object.assign(hp, { x: h.x, y: 0, z: h.z, yaw: h.yaw, pitch: 0 });
    for (const id of hiders) { const p = this.s.players.get(id), f = this.figOf.get(id); if (p && f) Object.assign(p, { x: f.x, y: 0, z: f.z, yaw: f.yaw }); }
    this.ph = 'intro'; this.phT = 0;
    this.broadcastState(true);
    for (const p of this.people()) this.sendMe(p);
  }
  newList(done) {
    const kinds = this.map.kinds.filter(k => !done.includes(k));
    const pool = kinds.length >= HD.listSize ? kinds : this.map.kinds.slice();
    const out = [];
    while (out.length < HD.listSize && pool.length) out.push(pool.splice(Math.floor(this.rnd() * pool.length), 1)[0]);
    return out.map(k => ({ k, done: false }));
  }
  startPlay() {
    this.ph = 'play'; this.phT = 0; this.playAt = this.clock;
    this.endAt = this.clock + HD.roundTime[this.mode];
    if (this.mode === 'gem') this.fillGems(true);
    this.broadcastState();
    for (const p of this.people()) this.sendMe(p);
  }
  hidersLeft() { return this.hiders.filter(id => this.role.get(id) === 'hide' && this.s.players.has(id)); }
  endRound(why) {
    if (this.ph !== 'play' && this.ph !== 'intro') return;
    for (const f of this.figs) if (f.task) this.stopTask(f, false);
    const left = this.hidersLeft();
    // the survivors: a bonus, and the gems they carry are theirs
    for (const id of left) {
      const p = this.s.players.get(id);
      this.add(id, 'surv'); this.add(id, 'pts', HD.points.survive);
      if (p && p.carried) { this.add(id, 'pts', p.carried); p.carried = 0; }
    }
    this.win = left.length ? 'hiders' : 'hunter';
    this.why = why;
    this.ph = 'end'; this.phT = 0;
    this.broadcastState();
    for (const p of this.people()) this.sendMe(p);
  }
  over() {
    if (this.ph === 'over') return;
    this.ph = 'over';
    const all = [...this.st.entries()].map(([id, s]) => ({ id, ...s }));
    for (const [name, s] of this.gone) if (!all.some(a => a.name.toLowerCase() === name)) all.push({ id: null, ...s, left: true });
    const standings = all.sort((a, b) => b.pts - a.pts || b.catches - a.catches || b.surv - a.surv);
    this.s.hdOver(standings, this.round);
  }

  // ---------- each tick (20 a second) ----------
  tick(dt) {
    const real = performance.now() / 1000;
    if (this.realAt != null) dt = Math.max(0, Math.min(0.25, real - this.realAt));
    this.realAt = real;
    this.step(dt);
  }
  step(dt) {
    this.clock += dt; this.phT += dt;
    if (this.ph === 'wait') {
      if (this.humans().every(p => p.hdReady) || this.phT > HD.wait) { this.ph = 'pick'; this.phT = 0; this.broadcastState(); }
    } else if (this.ph === 'pick') {
      if (this.humans().every(p => this.picks.get(p.id)?.ready) || this.phT > HD.pick) this.newRound();
    } else if (this.ph === 'intro') {
      if (this.phT >= HD.intro) this.startPlay();
    } else if (this.ph === 'play') {
      this.stepMines();
      if (this.mode === 'gem') this.stepGems();
      this.smokes = this.smokes.filter(s => s.until > this.clock);
      for (const f of this.figs) if (f.task && this.clock >= f.task.until) this.finishTask(f);
      for (const p of this.people()) if (p.stuckUntil && this.clock >= p.stuckUntil) { p.stuckUntil = 0; const f = this.figOf.get(p.id); if (f && f.anim === A.stuck) f.anim = A.stand; this.sendMe(p); }
      if (this.clock >= (this.cutAt ?? this.endAt)) this.endRound('time');
      else if (!this.hidersLeft().length) this.endRound('all');
    } else if (this.ph === 'end') {
      if (this.phT >= HD.end) { if (this.round >= this.rounds) this.over(); else this.newRound(); }
    }
    if (this.ph !== 'over') {
      this.stepCrowd(dt);
      if (this.ph === 'play' || this.ph === 'intro') this.stepBots(dt);
    }
    for (const f of this.figs) {
      const [bx, bz] = this.body(f); f.hist.push([this.clock, bx, f.y, bz, f.anim, f.arg]); if (f.hist.length > HIST) f.hist.shift();
      // (how long it has stood on the spot doing nothing: a townsperson never stands about for long)
      f.stillT = f.spd < 0.15 && (f.anim === A.stand || f.anim === A.emote) ? (f.stillT || 0) + dt : 0;
    }
    this.snapT += dt;
    if (this.snapT >= 0.04) { this.snapT = 0; this.snapshot(); }
    this.stateT += dt;
    if (this.stateT >= 1 || this.dirty) this.broadcastState();
  }

  // ---------- the townspeople (and the bot hiders, who move like them) ----------
  stepCrowd(dt) {
    for (const f of this.figs) {
      if (!f.alive || (f.brain !== 'npc' && f.brain !== 'bot')) continue;
      const ox = f.x, oz = f.z;
      const p = f.pid ? this.s.players.get(f.pid) : null;
      if (p && p.stuckUntil > this.clock) { f.anim = A.stuck; f.spd = 0; continue; }
      if (f.task) { f.anim = A.task; f.spd = 0; continue; }
      if (f.state === 'go') {
        const sp = f.run ? f.run : f.speed;
        const done = this.walk(f, dt, sp);
        f.anim = A.walk;
        if (done) this.arrive(f);
      } else if (f.state === 'pick') {
        f.anim = A.pick;
        if (this.clock >= f.until) { f.state = 'idle'; f.anim = A.stand; f.until = this.clock + 0.5 + this.rnd() * 1.5; }
      } else if (f.state === 'idle' || f.state === 'emote') {
        if (this.clock >= f.until) this.choose(f);
      }
      if (f.wantYaw != null) {
        const d = angDiff(f.wantYaw, f.yaw), m = 7 * dt;
        f.yaw += Math.abs(d) <= m ? d : Math.sign(d) * m;
      }
      f.spd = Math.hypot(f.x - ox, f.z - oz) / Math.max(dt, 1e-3);
    }
    this.separate(dt);
    for (const f of this.figs) if (f.pid && (f.brain === 'bot')) { const p = this.s.players.get(f.pid); if (p) { p.x = f.x; p.z = f.z; p.yaw = f.yaw; } }
  }
  // nobody walks through anybody: the townspeople and bots step aside (players' figures and the hunter don't move)
  separate(dt) {
    const B = 2, grid = new Map(), key = (x, z) => Math.floor(x / B) * 1000 + Math.floor(z / B);
    const bodies = this.figs.filter(f => f.alive).map(f => ({ x: f.x, z: f.z, f }));
    const h = this.hunterPos();
    if (h) bodies.push({ x: h.x, z: h.z, f: null });
    for (const b of bodies) { const k = key(b.x, b.z); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(b); }
    const D = 0.62;
    for (const b of bodies) {
      const f = b.f;
      if (!f || (f.brain !== 'npc' && f.brain !== 'bot') || f.task || f.state === 'pick') continue;
      let px = 0, pz = 0;
      const i0 = Math.floor(f.x / B), k0 = Math.floor(f.z / B);
      for (let i = i0 - 1; i <= i0 + 1; i++) for (let k = k0 - 1; k <= k0 + 1; k++) {
        const a = grid.get(i * 1000 + k);
        if (a) for (const o of a) {
          if (o === b) continue;
          const dx = f.x - o.x, dz = f.z - o.z, d = Math.hypot(dx, dz);
          if (d >= D) continue;
          if (d < 1e-4) { px += this.rnd() - 0.5; pz += this.rnd() - 0.5; continue; }
          const w = (D - d) / D;
          px += dx / d * w; pz += dz / d * w;
          // walking into someone: slow down a little and slide round (to the right, like people do)
          if (f.state === 'go' && f.wantYaw != null) { const fx = -Math.sin(f.wantYaw), fz = -Math.cos(f.wantYaw); if ((-dx * fx - dz * fz) / d > 0.6) { px += -fz * w * 0.6; pz += fx * w * 0.6; } }
        }
      }
      const l = Math.hypot(px, pz);
      if (l < 1e-4) continue;
      const m = Math.min(l, 1) * 1.1 * dt;
      const nx = f.x + px / l * m, nz = f.z + pz / l * m;
      if (this.nav.open(nx, nz)) { f.x = nx; f.z = nz; }
    }
  }
  goTo(f, x, z) {
    const path = this.nav.path(f.x, f.z, x, z, 12000);
    if (!path) return false;
    f.path = path; f.pi = 0; f.state = 'go'; f.goT = this.clock;
    return true;
  }
  walk(f, dt, speed) {
    let left = speed * dt;
    while (left > 1e-6 && f.path) {
      const [tx, tz] = f.path[f.pi];
      const dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
      if (d > 0.05) f.wantYaw = Math.atan2(-dx, -dz);
      if (d <= left) { f.x = tx; f.z = tz; left -= d; f.pi++; if (f.pi >= f.path.length) f.path = null; }
      else { f.x += dx / d * left; f.z += dz / d * left; left = 0; }
    }
    // (stuck behind someone for long: give up on this walk)
    if (this.clock - f.goT > 40) f.path = null;
    return !f.path;
  }
  idle(f, t, emote = false) {
    f.state = emote ? 'emote' : 'idle';
    f.until = this.clock + t;
    f.anim = emote ? A.emote : A.stand;
    f.arg = emote ? this.pickEmote() : 0;
    f.run = 0;
  }
  pickEmote() { const r = this.rnd(); return r < 0.34 ? 0 : r < 0.6 ? 3 : r < 0.8 ? 2 : 1; }
  // what next (a townsperson; bot hiders lean towards their own jobs / gems first)
  choose(f) {
    f.goal = null; f.run = 0;
    const bot = f.brain === 'bot' ? this.s.players.get(f.pid) : null;
    if (bot && this.ph === 'play' && this.botHiderChoose(f, bot)) return;
    const r = this.rnd();
    // (townspeople never go for gems: only players, and the Practice bot hiders above, may take them — owner's rule, v10.5)
    if (r < 0.66) { if (this.goStation(f)) return; }
    if (r < 0.9) {
      const [x, z] = this.wanderSpot(f);
      if (this.goTo(f, x, z)) {
        if (Math.hypot(x - f.x, z - f.z) > 15 && this.rnd() < 0.06) f.run = JOG;
        return;
      }
    }
    this.idle(f, 2 + this.rnd() * 4, this.rnd() < 0.55);
  }
  wanderSpot(f) {
    for (let n = 0; n < 12; n++) { const [x, z] = this.nav.randomSpot(() => this.rnd()); const d = Math.hypot(x - f.x, z - f.z); if (d > 5 && d < 26) return [x, z]; }
    return this.nav.randomSpot(() => this.rnd());
  }
  goStation(f, kinds = null) {
    const S = this.map.stations;
    let tot = 0;
    const w = S.map((s, i) => {
      if (this.stBy[i] != null || this.stRes[i] != null || (kinds && !kinds.includes(s.kind))) return 0;
      const d = Math.hypot(s.x - f.x, s.z - f.z);
      const v = kinds ? 1 / (1 + d / 6) ** 2 : 1 / (1 + d / 14) ** 2;
      tot += v; return v;
    });
    if (tot <= 0) return false;
    let x = this.rnd() * tot, i = -1;
    for (let k = 0; k < w.length; k++) if (w[k] > 0) { i = k; x -= w[k]; if (x <= 0) break; }
    if (i < 0) return false;
    if (!this.goTo(f, S[i].x, S[i].z)) return false;
    this.stRes[i] = f.f; f.goal = { k: 'st', i };
    return true;
  }
  arrive(f) {
    const g = f.goal;
    if (g && g.k === 'st') {
      if (this.stRes[g.i] === f.f) this.stRes[g.i] = null;
      const s = this.map.stations[g.i];
      if (this.stBy[g.i] == null && Math.hypot(s.x - f.x, s.z - f.z) < 0.6) {
        this.startTask(f, g.i, f.brain === 'npc' ? (0.7 + this.rnd() * 0.9) : 1);
        return;
      }
    } else if (g && g.k === 'gem') {
      const gem = this.gems.find(q => q.id === g.id);
      if (gem && f.brain !== 'npc' && Math.hypot(gem.x - f.x, gem.z - f.z) < 0.9) {
        this.takeGem(f, gem);
        f.state = 'pick'; f.until = this.clock + 0.9; f.anim = A.pick;
        return;
      }
    }
    this.idle(f, 0.6 + this.rnd() * 2.6, this.rnd() < 0.3);
  }

  // where a figure's body is (a sitting one is off its spot: hdlogic.js bodySpot)
  body(f) { return f.task ? bodySpot(f.x, f.z, f.yaw, this.map.stations[f.task.i]) : [f.x, f.z]; }

  // ---------- jobs ----------
  startTask(f, i, scale = 1) {
    const s = this.map.stations[i];
    this.stBy[i] = f.f;
    if (this.stRes[i] === f.f) this.stRes[i] = null;
    f.x = s.x; f.z = s.z; f.yaw = s.yaw; f.wantYaw = null; f.path = null;
    f.task = { i, until: this.clock + TASKS[s.kind].dur * scale, at: this.clock };
    f.anim = A.task; f.arg = POSES.indexOf(TASKS[s.kind].pose); f.state = 'task';
  }
  stopTask(f, done) {
    const t = f.task;
    if (!t) return;
    if (this.stBy[t.i] === f.f) this.stBy[t.i] = null;
    f.task = null;
    f.anim = A.stand; f.arg = 0;
    if (f.brain === 'npc' || f.brain === 'bot') this.idle(f, 0.3 + this.rnd() * 1.2, false);
    const p = f.pid ? this.s.players.get(f.pid) : null;
    if (p && !p.bot) this.s.send(p.id, { t: 'hdTaskEnd', done: done ? 1 : 0, i: t.i });
  }
  finishTask(f) {
    const t = f.task;
    const s = this.map.stations[t.i];
    const p = f.pid ? this.s.players.get(f.pid) : null;
    if (p && this.ph === 'play' && this.mode === 'task' && this.role.get(p.id) === 'hide') {
      const item = p.list.find(q => q.k === s.kind && !q.done);
      if (item) {
        item.done = true;
        this.add(p.id, 'tasks'); this.add(p.id, 'pts', HD.points.task);
        let bonus = 0;
        if (p.list.every(q => q.done)) { bonus = HD.points.list; this.add(p.id, 'pts', bonus); p.list = this.newList(p.list.map(q => q.k)); }
        if (!p.bot) this.s.send(p.id, { t: 'hdDone', kind: s.kind, pts: HD.points.task, bonus });
        this.dirty = true;
      }
    }
    this.stopTask(f, true);
    if (p) this.sendMe(p);
  }

  // ---------- gems ----------
  gemTarget() { return Math.max(5, Math.min(12, this.hidersLeft().length * 2 + 3)); }
  fillGems(first = false) {
    const want = this.gemTarget();
    const h = this.hunterPos();
    let n = 0;
    while (this.gems.length < want && n++ < 40) {
      const spots = this.map.gemSpots.filter(s => !this.gems.some(g => Math.hypot(g.x - s.x, g.z - s.z) < 2.5) && (!h || Math.hypot(h.x - s.x, h.z - s.z) > 5));
      if (!spots.length) break;
      const s = spots[Math.floor(this.rnd() * spots.length)];
      this.addGem(s.x, s.z, this.rnd() < 0.12, first);
      first = false;
    }
  }
  addGem(x, z, gold, quiet = false, life = null) {
    const g = { id: this.nextGem++, x: r2(x), z: r2(z), gold: !!gold, until: this.clock + (life ?? (HD.gemLife[0] + this.rnd() * (HD.gemLife[1] - HD.gemLife[0]))), tgt: null };
    this.gems.push(g);
    if (!quiet) this.s.broadcast({ t: 'hdGem', a: 'add', g: [g.id, g.x, g.z, g.gold ? 1 : 0] });
    this.dirty = true;
    return g;
  }
  stepGems() {
    for (const g of [...this.gems]) if (this.clock >= g.until) { this.gems.splice(this.gems.indexOf(g), 1); this.s.broadcast({ t: 'hdGem', a: 'fade', id: g.id }); this.dirty = true; }
    if (this.gems.length < this.gemTarget() && this.rnd() < 0.08) this.fillGems();
  }
  nearGem(f, max, free) {
    let best = null, bd = max;
    for (const g of this.gems) { if (free && g.tgt != null && this.byF.get(g.tgt)?.goal?.id === g.id) continue; const d = Math.hypot(g.x - f.x, g.z - f.z); if (d < bd) { bd = d; best = g; } }
    return best;
  }
  takeGem(f, g) {
    if (!f.pid) return;    // a townsperson never takes one
    this.gems.splice(this.gems.indexOf(g), 1);
    const p = f.pid ? this.s.players.get(f.pid) : null;
    if (p && this.role.get(p.id) === 'hide' && this.ph === 'play') {
      const v = g.gold ? HD.points.gold : HD.points.gem;
      p.carried = (p.carried || 0) + v;
      this.add(p.id, 'gems');
      this.sendMe(p);
    }
    this.s.broadcast({ t: 'hdGem', a: 'take', id: g.id, f: f.f });
    this.dirty = true;
  }
  // gems spill out round a spot (caught, or a trap)
  spill(x, z, n) {
    for (let k = 0; k < Math.min(n, 8); k++) {
      let gx = x, gz = z;    // (no room round it, by a wall: at their feet, never lost)
      for (let tries = 0; tries < 10; tries++) {
        const a = this.rnd() * Math.PI * 2, d = 0.8 + this.rnd() * 1.8, tx = x + Math.sin(a) * d, tz = z + Math.cos(a) * d;
        if (this.nav.reachable(tx, tz)) { gx = tx; gz = tz; break; }
      }
      this.addGem(gx, gz, false, false, 22);
    }
  }

  // ---------- mines, smoke ----------
  stepMines() {
    for (const m of [...this.mines]) {
      if (this.clock < m.armAt) continue;
      for (const id of this.hidersLeft()) {
        if (id === m.by) continue;
        const p = this.s.players.get(id), f = this.figOf.get(id);
        if (!p || !f || f.y > 0.35 || p.stuckUntil > this.clock || Math.hypot(f.x - m.x, f.z - m.z) > 0.62) continue;
        this.mines.splice(this.mines.indexOf(m), 1);
        p.stuckUntil = this.clock + HD.stuck;
        if (f.task) this.stopTask(f, false);
        f.anim = A.stuck; f.path = null; f.state = 'idle'; f.until = p.stuckUntil + 0.3;
        let lost = 0;
        if (this.mode === 'gem' && p.carried) { lost = Math.min(HD.mineDrop, p.carried); p.carried -= lost; this.spill(f.x, f.z, lost); }
        this.s.broadcast({ t: 'hdTrap', f: f.f, x: r2(m.x), z: r2(m.z) });
        this.add(m.by, 'traps'); this.add(m.by, 'pts', HD.points.trap);
        const by = this.s.players.get(m.by);
        if (by && !by.bot) this.s.send(by.id, { t: 'hdEv', k: 'trapped', pts: HD.points.trap });
        if (!p.bot) this.s.send(p.id, { t: 'hdEv', k: 'stuck', lost });
        this.sendMe(p); if (by) this.sendMe(by);
        this.dirty = true;
        break;
      }
    }
  }

  // ---------- messages from players ----------
  msg(p, m) {
    switch (m.t) {
      case 'hdReady': p.hdReady = true; return;
      case 'hdPick': return this.onPick(p, m);
      case 'hds': return this.onState(p, m.s);
      case 'hdTask': return this.onTask(p, m.i);
      case 'hdTaskStop': { const f = this.figOf.get(p.id); if (f && f.task) this.stopTask(f, false); if (f) this.sendMe(p); return; }
      case 'hdGemTake': return this.onGem(p, m.id);
      case 'hdShot': return this.onShot(p, m);
      case 'hdPower': return this.usePower(p);
      case 'hdSync': this.sendMe(p); this.s.send(p.id, { t: 'hd', s: this.state(), fresh: 1 }); return;
    }
  }
  onPick(p, m) {
    const old = this.picks.get(p.id) || {};
    const hide = HIDE_POWERS.includes(m.hide) ? m.hide : old.hide || HIDE_POWERS[0];
    const hunt = HUNT_POWERS.includes(m.hunt) ? m.hunt : old.hunt || HUNT_POWERS[0];
    this.picks.set(p.id, { hide, hunt, ready: !!m.ready || !!old.ready });
    this.sendMe(p);
    if (this.ph === 'pick') this.dirty = true;
  }
  onState(p, s) {
    if (!Array.isArray(s) || s.length < 7 || !s.slice(0, 7).every(fin)) return;
    const role = this.role.get(p.id);
    const x = Math.max(0.2, Math.min(this.map.W - 0.2, s[0])), y = Math.max(0, Math.min(4, s[1])), z = Math.max(0.2, Math.min(this.map.D - 0.2, s[2]));
    if (role === 'hunt') {
      if (this.ph === 'intro') return;
      Object.assign(p, { x, y, z, yaw: s[3], pitch: Math.max(-1.5, Math.min(1.5, s[4])) });
      p.aim = s[5] | 0;
      return;
    }
    if (role !== 'hide') return;
    const f = this.figOf.get(p.id);
    if (!f || f.brain) return;
    if (p.stuckUntil > this.clock || f.task) return;     // (held in place)
    f.x = x; f.y = y; f.z = z; f.yaw = s[3];
    const anim = s[5] | 0;
    f.anim = [A.stand, A.walk, A.emote, A.pick, A.air].includes(anim) ? anim : A.stand;
    f.arg = Math.max(0, Math.min(EMOTES.length - 1, s[6] | 0));
    f.spd = fin(s[7]) ? Math.max(0, Math.min(8, s[7])) : 0;
    p.x = x; p.y = y; p.z = z; p.yaw = f.yaw;
  }
  onTask(p, i) {
    const f = this.figOf.get(p.id), s = this.map.stations[i];
    const no = (why) => this.s.send(p.id, { t: 'hdNo', why, i });
    if (!f || !s || this.role.get(p.id) !== 'hide' || (this.ph !== 'play' && this.ph !== 'intro') || f.task || p.stuckUntil > this.clock) return no('no');
    if (Math.hypot(s.x - f.x, s.z - f.z) > HD.taskReach + 0.5) return no('far');
    if (this.stBy[i] != null) return no('busy');
    if (this.stRes[i] != null) { const o = this.byF.get(this.stRes[i]); if (o) { o.goal = null; if (o.state === 'go') o.path = null; } this.stRes[i] = null; }
    this.startTask(f, i);
    this.s.send(p.id, { t: 'hdTaskGo', i, dur: TASKS[s.kind].dur });
    this.sendMe(p);
  }
  onGem(p, id) {
    const f = this.figOf.get(p.id), g = this.gems.find(q => q.id === id);
    if (!f || !g || this.role.get(p.id) !== 'hide' || this.ph !== 'play' || p.stuckUntil > this.clock) return;
    if (Math.hypot(g.x - f.x, g.z - f.z) > HD.gemReach + 0.6) return;
    this.takeGem(f, g);
  }

  // ---------- the hunter's shots ----------
  hunterPos() { const p = this.hunter ? this.s.players.get(this.hunter) : null; return p && (this.ph === 'play' || this.ph === 'intro' || this.ph === 'end') ? p : null; }
  canShoot(p) { return this.ph === 'play' && p.id === this.hunter && this.tries > 0 && this.clock - (p.lastShot ?? -9) >= HD.shotGap - 0.12; }
  onShot(p, m) {
    if (!this.canShoot(p)) return;
    const o = m.o, d = m.d;
    if (!Array.isArray(o) || !Array.isArray(d) || o.length !== 3 || d.length !== 3 || !o.every(fin) || !d.every(fin)) return;
    if (Math.hypot(o[0] - p.x, o[1] - (p.y + EYE), o[2] - p.z) > 2.2) return;
    const l = Math.hypot(d[0], d[1], d[2]);
    if (l < 0.5) return;
    this.shoot(p, o, [d[0] / l, d[1] / l, d[2] / l], Number.isInteger(m.f) ? m.f : 0);
  }
  // what a shot hits: the figure the hunter's screen says it hit (it was there in the last 0.75 s, with nothing in
  // the way), else whoever the line meets first now
  shoot(p, o, d, claim) {
    p.lastShot = this.clock;
    const wall = rayBoxes(this.map.boxes, o, d, 90), smoke = raySmoke(this.smokes, o, d, this.clock), stop = Math.min(wall, smoke);
    let hit = null, ht = Infinity;
    const c = claim ? this.byF.get(claim) : null;
    if (c && c.alive) {
      const [cx, cz] = this.body(c);
      for (const h of [...c.hist, [this.clock, cx, c.y, cz, c.anim, c.arg]]) {
        if (this.clock - h[0] > 0.75) continue;
        const t = rayPerson(o, d, h[1], h[2], h[3], 0.14, lowPose(h[4], h[5]));
        if (t < ht) ht = t;
      }
      if (ht < stop) hit = c; else ht = Infinity;
    }
    if (!hit) for (const f of this.figs) {
      if (!f.alive) continue;
      const [bx, bz] = this.body(f);
      const t = rayPerson(o, d, bx, f.y, bz, 0, lowPose(f.anim, f.arg));
      if (t < ht && t < stop) { ht = t; hit = f; }
    }
    const t = hit ? ht : Math.min(stop, 90);
    const e = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    this.s.broadcast({ t: 'hdFx', k: 'shot', o: o.map(r2), e: e.map(r2), sm: !hit && smoke < wall ? 1 : 0, h: hit ? 1 : 0 });
    if (!hit) return null;
    if (hit.pid && this.role.get(hit.pid) === 'hide') this.catchFig(hit, p, d);
    else this.innocent(hit, p, d);
    return hit;
  }
  catchFig(f, by, d) {
    const q = this.s.players.get(f.pid);
    f.alive = false;
    if (f.task) this.stopTask(f, false);
    this.figs.splice(this.figs.indexOf(f), 1); this.byF.delete(f.f); this.figOf.delete(f.pid);
    this.role.set(f.pid, 'caught');
    if (q) { q.alive = false; if (this.mode === 'gem' && q.carried) { this.spill(f.x, f.z, q.carried); q.carried = 0; } }
    this.add(f.pid, 'caught');
    this.add(by.id, 'catches'); this.add(by.id, 'pts', HD.points.catch);
    let all = 0;
    if (!this.hidersLeft().length) { all = HD.points.catchAll; this.add(by.id, 'pts', all); }
    this.s.broadcast({ t: 'hdCatch', f: f.f, id: f.pid, name: q ? q.name : '?', by: by.id, x: r2(f.x), y: r2(f.y), z: r2(f.z), dx: r2(d[0]), dz: r2(d[2]), low: lowPose(f.anim, f.arg) ? 1 : 0, pts: HD.points.catch + all });
    this.dirty = true;
    if (q) this.sendMe(q);
    // (the others who were caught see who is still hiding)
    for (const p of this.people()) if (this.role.get(p.id) === 'caught') this.sendMe(p);
  }
  innocent(f, by, d) {
    f.alive = false;
    if (f.task) this.stopTask(f, false);
    this.figs.splice(this.figs.indexOf(f), 1); this.byF.delete(f.f);
    for (const g of this.gems) if (g.tgt === f.f) g.tgt = null;
    this.tries = Math.max(0, this.tries - 1);
    // (out of tries: the hiders get a last 20 s)
    if (!this.tries) this.cutAt = Math.min(this.endAt, this.clock + 20);
    this.s.broadcast({ t: 'hdOops', f: f.f, x: r2(f.x), y: r2(f.y), z: r2(f.z), dx: r2(d[0]), dz: r2(d[2]), low: lowPose(f.anim, f.arg) ? 1 : 0, tries: this.tries });
    this.s.later(6 + this.rnd() * 4, () => { if (this.ph === 'play') this.spawnNpc(); });
    this.dirty = true;
    const p = this.s.players.get(by.id); if (p) this.sendMe(p);
  }

  // ---------- powers ----------
  powerOf(p) { const pk = this.picks.get(p.id) || {}; const r = this.role.get(p.id); return r === 'hunt' ? pk.hunt || 'xray' : r === 'hide' ? pk.hide || 'smoke' : null; }
  powerReadyAt(p) { return Math.max(p.cdUntil || 0, (this.playAt ?? 0) + HD.powerDelay); }
  usePower(p) {
    const pw = this.powerOf(p);
    if (!pw || this.ph !== 'play' || this.clock < this.powerReadyAt(p) - 0.15) return false;
    const f = this.figOf.get(p.id);
    if (POWERS[pw].side === 'hide' && (!f || p.stuckUntil > this.clock)) return false;
    if (pw === 'life' && this.lifeUsed) return false;
    let ok = true;
    if (pw === 'smoke') {
      const s = { x: r2(f.x), z: r2(f.z), y: 0, until: this.clock + HD.smoke.time };
      this.smokes.push(s);
      this.s.broadcast({ t: 'hdFx', k: 'smoke', x: s.x, z: s.z, time: HD.smoke.time });
    } else if (pw === 'outfit') {
      f.seed = this.seedNew();
      this.s.broadcast({ t: 'hdOutfit', f: f.f, s: f.seed });
    } else if (pw === 'mine') {
      const mine = this.mines.filter(m => m.by === p.id);
      if (mine.length >= HD.maxMines) this.mines.splice(this.mines.indexOf(mine[0]), 1);
      this.mines.push({ id: this.nextMine++, by: p.id, x: r2(f.x), z: r2(f.z), armAt: this.clock + 1.2 });
    } else if (pw === 'xray') {
      const list = this.hidersLeft().map(id => this.figOf.get(id)).filter(Boolean).map(q => q.f);
      if (!p.bot) this.s.send(p.id, { t: 'hdX', f: list, time: HD.xray });
      else this.botXray(p, list);
    } else if (pw === 'hint') {
      const left = this.hidersLeft();
      if (!left.length) ok = false;
      else {
        const id = left[Math.floor(this.rnd() * left.length)], q = this.figOf.get(id);
        const a = this.rnd() * Math.PI * 2, o = Math.sqrt(this.rnd()) * HD.hint.off;
        let x = q.x + Math.sin(a) * o, z = q.z + Math.cos(a) * o;
        x = Math.max(4, Math.min(this.map.W - 4, x)); z = Math.max(4, Math.min(this.map.D - 4, z));
        if (!p.bot) this.s.send(p.id, { t: 'hdHint', x: r2(x), z: r2(z), r: HD.hint.r, time: HD.hint.time });
        else { const b = this.brains.get(p.id); if (b) b.hint = { x, z, until: this.clock + HD.hint.time }; }
        const qp = this.s.players.get(id);
        if (qp && !qp.bot) this.s.send(id, { t: 'hdEv', k: 'hinted' });
      }
    } else if (pw === 'life') {
      this.lifeUsed = true; this.tries++; this.cutAt = null;
      this.dirty = true;
      this.s.broadcast({ t: 'hdEv', k: 'life', tries: this.tries });
    }
    if (!ok) return false;
    p.cdUntil = this.clock + HD.cooldown;
    if (!p.bot) this.s.send(p.id, { t: 'hdUsed', pw });
    this.sendMe(p);
    return true;
  }

  // ---------- joining and leaving ----------
  join(p) {
    const back = this.gone.get(p.name.toLowerCase());
    if (back) { this.gone.delete(p.name.toLowerCase()); this.st.set(p.id, { ...back, name: p.name }); }
    this.addStats(p);
    p.alive = false; p.hdReady = false;
    this.role.set(p.id, 'w');
    if (!this.picks.has(p.id)) this.picks.set(p.id, { hide: HIDE_POWERS[0], hunt: HUNT_POWERS[0], ready: false });
    // a newcomer takes a turn as the hunter somewhere in what is left of this round of turns
    if (!p.bot) this.queue.splice(1 + Math.floor(this.rnd() * this.queue.length), 0, p.id);
    this.dirty = true;
    this.s.later(0.3, () => this.sendMe(p));
    return !!back;
  }
  leave(p) {
    if (!p.bot && !this.practice) this.gone.set(p.name.toLowerCase(), { ...(this.st.get(p.id) || { name: p.name }) });
    if (!this.practice || !p.bot) this.st.delete(p.id);
    const f = this.figOf.get(p.id);
    if (f) {
      // (their figure walks on as a townsperson: nobody can tell someone left)
      if (f.task) this.stopTask(f, false);
      f.pid = null; f.brain = 'npc'; f.state = 'idle'; f.until = this.clock + 1 + this.rnd() * 2;
      this.figOf.delete(p.id);
    }
    this.mines = this.mines.filter(m => m.by !== p.id);
    this.role.delete(p.id);
    this.queue = this.queue.filter(id => id !== p.id);
    this.hiders = (this.hiders || []).filter(id => id !== p.id);
    if (p.id === this.hunter && (this.ph === 'play' || this.ph === 'intro')) { this.hunter = null; this.endRound('left'); }
    if (!this.practice && this.ph !== 'over' && this.humans().length < 2) { this.over(); return; }
    this.dirty = true;
  }

  // ---------- what everyone is told ----------
  left() {
    if (this.ph === 'play') return (this.cutAt ?? this.endAt) - this.clock;
    if (this.ph === 'intro') return HD.intro - this.phT;
    if (this.ph === 'end') return HD.end - this.phT;
    if (this.ph === 'pick') return HD.pick - this.phT;
    if (this.ph === 'wait') return HD.wait - this.phT;
    return 0;
  }
  state() {
    const reveal = this.ph === 'end' || this.ph === 'over';
    return {
      ph: this.ph, round: this.round, rounds: this.rounds, mode: this.mode, map: this.mapId, hunter: this.hunter,
      t: r2(Math.max(0, this.left())), hc: r2(this.clock), tries: this.tries, life: this.lifeUsed ? 1 : 0,
      hiders: this.hiders || [], caught: [...this.role.entries()].filter(([, r]) => r === 'caught').map(([id]) => id),
      roles: Object.fromEntries(this.role),
      score: [...this.st.entries()].map(([id, s]) => [id, s.pts, s.catches, s.tasks, s.gems, s.surv, s.hunts, s.round]),
      figs: this.figs.map(f => [f.f, f.seed]),
      gems: this.gems.map(g => [g.id, g.x, g.z, g.gold ? 1 : 0]),
      smokes: this.smokes.map(s => [s.x, s.z, r2(s.until - this.clock)]),
      ready: [...this.picks.entries()].filter(([, k]) => k.ready).map(([id]) => id),
      reveal: reveal ? this.figs.filter(f => f.pid).map(f => [f.pid, f.f]) : null,
      win: this.win, why: this.why, level: this.level, bots: this.practice ? 1 : 0, total: HD.roundTime[this.mode],
    };
  }
  broadcastState(fresh = false) {
    this.stateT = 0; this.dirty = false;
    this.s.broadcast({ t: 'hd', s: this.state(), fresh: fresh ? 1 : 0 });
  }
  // a player's own things (only they are told): their figure, tasks, gems, power, mines, tries…
  meFor(p) {
    const role = this.role.get(p.id) || 'w';
    const f = this.figOf.get(p.id);
    const pk = this.picks.get(p.id) || {};
    const pw = this.powerOf(p);
    const seeAll = role === 'caught' || role === 'w';
    return {
      t: 'hdMe', role, f: f ? f.f : 0, list: p.list || [], carried: p.carried || 0, pk: { hide: pk.hide || HIDE_POWERS[0], hunt: pk.hunt || HUNT_POWERS[0], ready: pk.ready ? 1 : 0 },
      pw, cd: pw && (this.ph === 'play' || this.ph === 'intro') ? r2(Math.max(0, this.powerReadyAt(p) - this.clock + (this.ph === 'intro' ? HD.intro - this.phT : 0))) : 0,
      mines: this.mines.filter(m => m.by === p.id).map(m => [m.x, m.z]),
      stuck: p.stuckUntil > this.clock ? r2(p.stuckUntil - this.clock) : 0,
      task: f && f.task ? [f.task.i, r2(f.task.until - this.clock), r2(f.task.until - f.task.at)] : null,
      reveal: seeAll ? this.figs.filter(q => q.pid).map(q => [q.pid, q.f]) : null,
      tries: this.tries, life: this.lifeUsed ? 1 : 0,
    };
  }
  sendMe(p) { if (p && !p.bot && this.s.players.has(p.id)) this.s.send(p.id, this.meFor(p)); }
  snapshot() {
    const d = [];
    for (const f of this.figs) {
      if (!f.alive) continue;
      d.push(f.f, Math.round(f.x * 100), Math.round(f.y * 100), Math.round(f.z * 100), Math.round(f.yaw * 100), f.anim, f.arg, Math.round(f.spd * 10));
    }
    const hp = this.hunter ? this.s.players.get(this.hunter) : null;
    const h = hp && this.ph !== 'wait' && this.ph !== 'pick' ? [r2(hp.x), r2(hp.y), r2(hp.z), r2(hp.yaw), r2(hp.pitch || 0), hp.aim | 0] : null;
    const msg = { t: 'hds', hc: r2(this.clock), d, h };
    // (while the hunter waits with their eyes shut, their game isn't told where anyone goes)
    if (this.ph === 'intro' && hp && !hp.bot) {
      for (const p of this.humans()) if (p.id !== this.hunter) this.s.send(p.id, msg);
      this.s.send(this.hunter, { t: 'hds', hc: msg.hc, d: [], h });
    } else this.s.broadcast(msg);
  }

  // ---------- the bots' brains ----------
  stepBots(dt) {
    for (const [id, b] of this.brains) {
      const p = this.s.players.get(id);
      if (!p) continue;
      const role = this.role.get(id);
      if (role === 'hunt') this.botHunter(p, b, dt);
      else if (role === 'hide' && this.ph === 'play') this.botHiderPowers(p, b, dt);
    }
  }
  // can the hunter (at p, eyes at y + 1.6) see figure f? (in front, nothing in the way, no smoke)
  sees(p, f, fov = 1.15, max = 30) {
    const ox = p.x, oy = p.y + EYE, oz = p.z;
    const tx = f.x - ox, ty = f.y + 1.2 - oy, tz = f.z - oz, d = Math.hypot(tx, ty, tz);
    if (d > max || d < 0.1) return d < 0.1;
    const fx = -Math.sin(p.yaw), fz = -Math.cos(p.yaw);
    if ((tx * fx + tz * fz) / Math.hypot(tx, tz) < Math.cos(fov)) return false;
    const dir = [tx / d, ty / d, tz / d];
    return rayBoxes(this.map.boxes, [ox, oy, oz], dir, d) >= d - 0.3 && raySmoke(this.smokes, [ox, oy, oz], dir, this.clock) >= d - 0.3;
  }
  botHunter(p, b, dt) {
    const L = BOT_LEVEL[this.level];
    if (this.ph !== 'play') return;
    b.think -= dt;
    if (b.think <= 0) {
      const T = 0.25 - b.think; b.think = 0.25;
      // hunches: running, jumping, stuck in a trap, and slowly a feeling about real hiders it watches
      // (like a person: anything eye-catching is noticed anywhere in view, but only the few people nearest are
      // really studied, and a feeling about someone only builds up close)
      const seen = [];
      for (const f of this.figs) {
        if (!f.alive) continue;
        let s = (b.sus.get(f.f) || 0) * Math.exp(-0.05 * T);
        if (this.sees(p, f, 1.2, 28)) {
          const d = Math.hypot(f.x - p.x, f.z - p.z);
          if (f.spd > 2.3) s += 1.1 * T / 0.25;
          if (f.y > 0.3) s += 1.2 * T / 0.25;
          if (f.anim === A.stuck) s += 4;
          if (d < 18) seen.push([d, f]);
        }
        if (s > 0.01) b.sus.set(f.f, s); else b.sus.delete(f.f);
      }
      seen.sort((u, v) => u[0] - v[0]);
      for (let k = 0; k < Math.min(4, seen.length); k++) {
        const [d, f] = seen[k], focus = Math.min(1.4, (18 - d) / 10);
        let s = b.sus.get(f.f) || 0;
        if (f.stillT > 12) s += L.still * T;
        if (f.pid) s += L.sense * T * focus * (f.anim === A.task ? 0.6 : 1);
        else s += this.rnd() * L.noise * T * 4 * focus;
        if (s > 0.01) b.sus.set(f.f, s);
      }
      // the most suspicious figure in sight (and close enough)
      let best = null, bs = 0;
      for (const [fid, s] of b.sus) { const f = this.byF.get(fid); if (f && f.alive && s > bs && Math.hypot(f.x - p.x, f.z - p.z) < 22) { best = f; bs = s; } }
      if (best && bs >= L.shoot * b.shy && this.sees(p, best, 1.4, 22)) { if (b.target !== best.f) { b.target = best.f; b.aimT = 0; } }
      else if (b.target && !this.byF.get(b.target)) b.target = null;
      // where to go: towards a hunch, a hint, or the busiest part of the crowd
      b.goalT -= T;
      if (b.goalT <= 0 || !b.path) {
        b.goalT = 3 + this.rnd() * 4;
        let gx = null, gz = null;
        if (best && bs > 0.35) { gx = best.x; gz = best.z; }
        else if (b.hint && b.hint.until > this.clock) { const a = this.rnd() * 6.28, r = this.rnd() * 9; gx = b.hint.x + Math.sin(a) * r; gz = b.hint.z + Math.cos(a) * r; }
        else { const [x, z] = this.nav.randomSpot(() => this.rnd()); gx = x; gz = z; }
        const path = this.nav.path(p.x, p.z, gx, gz, 12000);
        b.path = path; b.pi = 0;
      }
      // powers: as soon as they work (the extra life only when it is down to its last try)
      const pw = this.powerOf(p);
      if (this.clock >= this.powerReadyAt(p) && (pw !== 'life' || this.tries <= 1) && this.rnd() < 0.3) this.usePower(p);
    }
    // move (stop to shoot)
    const tgt = b.target ? this.byF.get(b.target) : null;
    const dist = tgt ? Math.hypot(tgt.x - p.x, tgt.z - p.z) : 99;
    if (b.path && !(tgt && dist < 9)) {
      const f = { x: p.x, z: p.z, path: b.path, pi: b.pi, goT: this.clock, wantYaw: p.yaw };
      this.walk(f, dt, MOVE.hunt.speed);
      p.x = f.x; p.z = f.z; b.path = f.path; b.pi = f.pi;
      if (!tgt) { const d = angDiff(f.wantYaw, p.yaw); p.yaw += Math.sign(d) * Math.min(Math.abs(d), 5 * dt); }
    }
    if (!tgt) { b.look += dt; p.pitch = Math.sin(b.look * 0.7) * 0.08 - 0.05; return; }
    // aim at it, then shoot (after the level's reaction time; the aim is a little off)
    const want = Math.atan2(-(tgt.x - p.x), -(tgt.z - p.z));
    const dy = angDiff(want, p.yaw);
    p.yaw += Math.sign(dy) * Math.min(Math.abs(dy), 6 * dt);
    p.pitch = Math.atan2(tgt.y + 1.15 - (p.y + EYE), dist);
    p.aim = 1;
    b.aimT += dt;
    if (b.aimT >= L.react && Math.abs(dy) < 0.08 && this.canShoot(p) && this.sees(p, tgt, 1.4, 24) && this.lineClear(p, tgt)) {
      const e = L.aim * (1 + dist / 12);
      const yaw = want + (this.rnd() - 0.5) * 2 * e, pitch = Math.atan2(tgt.y + 1.1 + (this.rnd() - 0.5) * 0.6 - (p.y + EYE), dist) + (this.rnd() - 0.5) * 2 * e;
      const d = [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
      const hit = this.shoot(p, [p.x, p.y + EYE, p.z], d, 0);
      b.sus.delete(tgt.f); b.target = null; b.aimT = 0;
      if (hit && !hit.pid) b.shy *= 1.25;      // (an innocent: more careful from now on)
    }
  }
  // nobody else walking across the line to the target just now (the bot waits for a clear shot)
  lineClear(p, tgt) {
    const o = [p.x, p.y + EYE, p.z], tx = tgt.x - p.x, ty = tgt.y + 1.1 - o[1], tz = tgt.z - p.z, l = Math.hypot(tx, ty, tz);
    const d = [tx / l, ty / l, tz / l];
    for (const f of this.figs) {
      if (f === tgt || !f.alive || Math.hypot(f.x - p.x, f.z - p.z) > l + 1) continue;
      const [bx, bz] = this.body(f);
      if (rayPerson(o, d, bx, f.y, bz, 0.12, lowPose(f.anim, f.arg)) < l) return false;
    }
    return true;
  }
  botXray(p, list) {
    const b = this.brains.get(p.id);
    if (!b) return;
    for (const fid of list) b.sus.set(fid, (b.sus.get(fid) || 0) + 0.45);
  }
  // a bot hider's choice of what to do next (true if it chose)
  botHiderChoose(f, p) {
    const L = BOT_LEVEL[this.level];
    if (p.stuckUntil > this.clock) return false;
    const h = this.hunterPos();
    const run = (x, z) => {
      const far = Math.hypot(x - f.x, z - f.z) > 12;
      const watched = h && Math.hypot(h.x - f.x, h.z - f.z) < 18;
      if (far && !watched && this.rnd() < L.sprint) f.run = MOVE.sprint.speed;
    };
    if (this.mode === 'task') {
      const kinds = (p.list || []).filter(q => !q.done).map(q => q.k);
      if (kinds.length && this.rnd() < 0.7 && this.goStation(f, kinds)) { const s = this.map.stations[f.goal.i]; run(s.x, s.z); return true; }
    } else if (this.rnd() < 0.55) {
      const g = this.nearGem(f, 30, false);
      if (g && this.goTo(f, g.x, g.z)) { g.tgt = f.f; f.goal = { k: 'gem', id: g.id }; run(g.x, g.z); return true; }
    }
    return false;
  }
  botHiderPowers(p, b, dt) {
    const L = BOT_LEVEL[this.level];
    const f = this.figOf.get(p.id);
    if (!f) return;
    // (a gem it was walking to is gone: think again)
    if (f.goal && f.goal.k === 'gem' && !this.gems.some(g => g.id === f.goal.id)) { f.goal = null; f.path = null; f.state = 'idle'; f.until = this.clock + 0.4; }
    if (f.run && (!f.path || this.rnd() < 0.02)) f.run = 0;
    b.powT -= dt;
    if (b.powT > 0 || this.clock < this.powerReadyAt(p)) return;
    b.powT = 1 + this.rnd() * 2;
    const pw = this.powerOf(p), h = this.hunterPos();
    if (!h) return;
    const d = Math.hypot(h.x - f.x, h.z - f.z), seen = this.sees(h, f, 0.5, 14);
    if (pw === 'smoke' && seen && d < 10 && this.rnd() < L.smoke) this.usePower(p);
    else if (pw === 'outfit' && !this.sees(h, f, 1.6, 60) && this.rnd() < 0.25) this.usePower(p);
    else if (pw === 'mine' && d > 12 && (f.task || f.state === 'idle') && this.rnd() < 0.3) this.usePower(p);
  }
}
