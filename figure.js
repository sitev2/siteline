// The Courtyard's figure: its brain. Runs on the host (and the home server), never in a client (figmodel.js draws it).
// A tall black thing that walks the courtyard, the corridors, the stairwells and the flats on every floor. It hears
// sprinting from far off and walking close by, sees through windows and open doors, chases, searches where it lost
// you and goes back to roaming. Now and then it goes and stands at the window of a flat near you, bent down to look
// out, as a warning that it is close. It forces shut doors (a second) and never goes down the open trapdoor.
// The lift car (the start room, where you come back after being caught) is safe: it never goes in, and it can't see,
// hear or catch anyone inside; someone who has just come back up is left alone for a few more seconds, and after a
// catch it walks well away. All times here are in seconds (the server's clock / 1000).
import { PLAYER_RADIUS, PLAYER_HEIGHT, EYE } from './world.js';
import { BR } from './brmap.js';
import { cyLevel, onTrap, floorOf, floorY } from './cymap.js';

// What changes with the difficulty (owner's brief: its speed, sight, hearing and how long before it wakes):
//   speed: × your sprint while it chases (like Level 0: 5 / 10 / 15 % faster than you)
//   sight / chaseSight: how far it sees (m), and how far once it is after someone; fov: half its field of view (rad)
//   lose: how long it still knows where you are after losing sight of you (s)
//   hear / hearWalk: how far it hears someone sprinting / walking (m; a floor between halves it)
//   wake: seconds before it starts; search: places it looks through after losing you; warn: seconds between its
//   window warnings (a random time between the two)
export const FIG_LEVELS = {
  easy: { speed: 1.05, sight: 18, chaseSight: 15, fov: 1.0, lose: 0.6, hear: 13, hearWalk: 3, wake: 30, search: 3, warn: [70, 110] },
  normal: { speed: 1.10, sight: 24, chaseSight: 21, fov: 1.15, lose: 1.2, hear: 17, hearWalk: 4, wake: 20, search: 4, warn: [55, 90] },
  hard: { speed: 1.15, sight: 30, chaseSight: 28, fov: 1.3, lose: 2.0, hear: 21, hearWalk: 5, wake: 12, search: 5, warn: [45, 75] },
};
// The fixed numbers
export const FIG = {
  walk: 1.6,         // m/s roaming
  search: 2.7,       // m/s going to a noise, or searching where it lost you
  lunge: 1.1,        // × its chasing speed for the last few metres
  reach: 1.0,        // m: catches you this close
  eye: 2.35,         // m: its eyes (it is ~2.6 m tall)
  notice: 0.6,       // s: it has just seen you: it stops dead and its head snaps onto you, then it comes
  noticeAgain: 8,    // s without a chase before it does that again
  force: 1.0,        // s to force a shut door open (going for someone)
  open: 0.8,         // s to open one (roaming)
  catch: 2.4,        // s it stands over someone it has caught
  stand: 7,          // s at a window
  safe: 4,           // s it leaves someone alone who has just come back up in the lift (after they step out)
  leave: 18,         // m it walks away from where it caught someone (and from the lift) before it roams again
};
const RUN_SPEED = 3.5;      // m/s: faster than this is sprinting (loud)
const angTo = (from, to) => { let d = to - from; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export class FigureBrain {
  constructor(server, p) {
    this.s = server;
    this.p = p;
    this.world = server.world;
    this.plan = this.world.def.cy;
    this.lv = FIG_LEVELS[cyLevel(this.world.def.level)];
    this.chaseSpeed = BR.sprint * this.lv.speed;
    const w = this.world, nav = this.nav = server.navGrid();     // (made with every door open: startCourtyard shuts them after)
    // the walking-grid spots in each doorway (a shut door costs the time to force it), and the lift car's
    const cellDoor = new Map(), L = this.plan.lift;
    w.doors.forEach((d, k) => { for (const c of d.cells) cellDoor.set(`${c}:${floorOf((d.y || 0) + 0.1)}`, k); });
    this.doorOf = new Int16Array(nav.n).fill(-1);
    this.liftOf = new Uint8Array(nav.n);
    for (let i = 0; i < nav.n; i++) {
      const k = cellDoor.get(`${Math.floor(nav.z[i] / 0.5) * w.w + Math.floor(nav.x[i] / 0.5)}:${floorOf(nav.y[i] + 0.1)}`);
      if (k != null) this.doorOf[i] = k;
      if (nav.y[i] < 0.5 && nav.x[i] > L.x0 - 0.3 && nav.x[i] < L.x1 + 0.3 && nav.z[i] > L.z0 - 0.3 && nav.z[i] < L.z1 + 0.3) this.liftOf[i] = 1;
    }
    this.cost = (i) => {
      if (this.liftOf[i] && !this.meInLift) return Infinity;
      if (this.overTrap(nav.x[i], nav.y[i], nav.z[i], 0.6)) return Infinity;
      const d = this.doorOf[i] >= 0 && w.doors[this.doorOf[i]];
      if (d && !d.open) return d.lock ? Infinity : FIG.force * this.chaseSpeed;
      return 0;
    };
    // where it can stand to look out of a flat's window (just inside it, facing out)
    this.windows = [];
    for (const win of this.plan.windows) {
      if (!win.real) continue;
      const y = floorY(win.f), x = win.x - win.nx * 1.0, z = win.z - win.nz * 1.0, i = nav.nearest(x, y, z);
      if (i < 0 || !nav.reach[i] || Math.hypot(nav.x[i] - x, nav.z[i] - z) > 0.8 || Math.abs(nav.y[i] - y) > 0.3) continue;
      this.windows.push({ x: nav.x[i], y, z: nav.z[i], yaw: yawTo(win.nx, win.nz), lit: !!win.lit, wx: win.x + win.nx * 0.3, wy: win.y + 0.5, wz: win.z + win.nz * 0.3 });
    }
    this.vel = { x: 0, y: 0, z: 0 };
    this.onGround = true;
    this.state = 'wait';
    this.started = null;
    this.goal = null;
    this.path = null;
    this.track = new Map();       // player id → { x, y, z, vx, vz, t }
    this.last = null;             // last sighting or sound: { x, y, z, vx, vz }
    this.searchPts = [];
    this.thinkAt = 0;
    this.pauseUntil = 0;
    this.target = null;
    this.mode = 'idle';
    this.now = 0;
    this.warns = 0;
  }

  reset() { this.state = 'wait'; this.path = null; this.started = null; }
  humans() { return [...this.s.players.values()].filter(q => !q.bot && !q.dummy && q.alive && !q.escaped && Number.isFinite(q.x)); }
  // in the lift car (the safe room)?
  inLift(q, pad = 0.2) { const L = this.plan.lift; return q.y < 1 && q.x > L.x0 - pad && q.x < L.x1 + pad && q.z > L.z0 - pad && q.z < L.z1 + pad; }
  // someone who has just come back up in the lift: left alone for a moment
  fresh(q) { return q.spawnedAt != null && this.now - q.spawnedAt < FIG.safe; }
  // who it can go for: alive, inside, not in the lift car, not just back
  targets() { return this.humans().filter(q => !this.fresh(q) && !this.inLift(q)); }

  update(dt, now) {
    this.now = now;
    // the trapdoor swung open under it: it steps off the edge, to the nearest side
    if (this.overTrap(this.p.x, this.p.y, this.p.z)) this.offTrap();
    this.step(dt, now);
    // what the players' screens animate (figmodel.js): idle, look, walk, search, run, notice (its head snaps onto
    // someone), force (a shut door), window (bent down at a window, looking out), catch
    const p = this.p, sp = Math.hypot(this.vel.x, this.vel.z);
    const mode = this.catching ? 'catch' : this.forcing ? (this.forcing.quiet ? 'open' : 'force') : now < (this.noticeUntil || 0) ? 'notice'
      : this.atWindow ? 'window' : now < this.pauseUntil ? 'look' : sp < 0.3 ? 'idle'
        : this.state === 'chase' || this.state === 'pursue' ? 'run' : this.state === 'search' || this.state === 'investigate' ? 'search' : 'walk';
    this.mode = mode;
    p.w = `m:${mode}:1`;
    // (its head: at whoever it stares at or chases, as an angle from straight ahead, in the pitch field)
    const t = this.target;
    p.pitch = t && t.alive && (mode === 'notice' || this.state === 'chase') ? angTo(p.yaw, yawTo(t.x - p.x, t.z - p.z)) : 0;
  }

  step(dt, now) {
    const p = this.p;
    if (this.started == null) { this.started = now; this.nextWarn = now + this.lv.wake + 20 + Math.random() * 25; this.lastClue = now; }
    if (now - this.started < this.lv.wake) { p.use = false; return; }
    if (this.state === 'wait') { this.state = 'roam'; this.goal = null; }
    if (this.catching) {
      // standing over the one it caught; then it walks well away (from there and from the lift)
      p.use = false; this.vel.x = this.vel.z = 0;
      if (now >= this.catching.until) { this.catching = null; this.state = 'leave'; this.goal = this.leaveGoal(); this.pauseUntil = now + 0.8; }
      return;
    }
    if (this.forcing) { this.forceStep(dt, now); return; }
    if (now >= this.thinkAt) { this.thinkAt = now + 0.12; this.think(now); }
    if (now < (this.noticeUntil || 0)) { p.use = false; this.vel.x = this.vel.z = 0; this.face(this.target, dt); return; }
    if (this.atWindow) {
      // bent down at the window, looking out
      p.use = false; this.move(null, 0, dt);
      p.yaw += angTo(p.yaw, this.atWindow.yaw) * Math.min(1, dt * 5);
      if (now >= this.atWindow.until) this.endWarn(now);
      return;
    }
    if (now < this.pauseUntil) { p.use = false; this.move(null, 0, dt); return; }
    let speed = FIG.walk, goal = this.goal;
    p.use = this.state === 'chase' || this.state === 'pursue';
    if (this.state === 'chase' && this.target) {
      const t = this.target, tr = this.track.get(t.id), d = Math.hypot(t.x - p.x, t.z - p.z);
      speed = d < 4 ? this.chaseSpeed * FIG.lunge : this.chaseSpeed;
      goal = { x: t.x, y: t.y, z: t.z };
      if (tr && d > 3) {
        const lead = Math.min(0.8, d / 10), ax = t.x + tr.vx * lead, az = t.z + tr.vz * lead;
        if (this.nav.standable(ax, t.y, az)) goal = { x: ax, y: t.y, z: az };
      }
      // right by them, nothing in the way: straight at them
      if (d < 3 && Math.abs(t.y - p.y) < 0.6 && this.straight(p.x, p.y, p.z, t.x, t.z)) {
        const dir = [(t.x - p.x) / (d || 1), (t.z - p.z) / (d || 1)];
        if (this.doors(now, dir)) { this.move(null, 0, dt); return; }
        this.move(dir, speed, dt); this.tryGrab(); return;
      }
    } else if (this.state === 'pursue') speed = this.chaseSpeed;
    else if (this.state === 'search' || this.state === 'investigate') speed = FIG.search;
    else if (this.state === 'window') speed = FIG.walk * 1.2;
    if (!goal && this.state === 'leave') { this.state = 'roam'; this.goal = null; }
    if (!goal && this.state === 'roam') goal = this.goal = this.roamGoal();
    const dir = goal ? this.navigate(goal, now) : null;
    if (this.doors(now, dir)) { this.move(null, 0, dt); return; }
    if (!dir && goal) this.arrived(now);
    this.move(dir, speed, dt);
    this.tryGrab();
  }

  face(q, dt) { if (q) this.p.yaw += angTo(this.p.yaw, yawTo(q.x - this.p.x, q.z - this.p.z)) * Math.min(1, dt * 14); }

  // a noise somewhere (a door, a key going into the trapdoor, the trapdoor opening): go and see, if close enough
  hearNoise(x, z, range, y = 0) {
    const p = this.p;
    if (this.state === 'chase' || this.state === 'wait' || this.catching || this.forcing) return;
    if (Math.hypot(x - p.x, z - p.z) + Math.abs(y - p.y) * 1.5 > range) return;
    this.last = { x, y, z, vx: 0, vz: 0 }; this.lastClue = this.now;
    this.state = 'investigate'; this.atWindow = null; this.pauseUntil = 0; this.path = null;
    this.goal = { x, y, z };
  }

  // a shut door right in front of it: going for someone, it forces it open (FIG.force: bangs, then it bursts open);
  // otherwise it just opens it, slowly (FIG.open), and walks through
  doors(now, dir) {
    const p = this.p, w = this.world;
    if (!dir) return false;
    // (only a door its route goes through next, not one it walks past in a corridor)
    const ahead = this.path ? this.path.slice(this.pathIdx, this.pathIdx + 5) : [];
    for (let i = 0; i < w.doors.length; i++) {
      const d = w.doors[i];
      if (d.open || d.lock || Math.abs((d.y || 0) - p.y) > 1) continue;
      const dx = d.cx - p.x, dz = d.cz - p.z, dist = Math.hypot(dx, dz), dot = (dx * dir[0] + dz * dir[1]) / (dist || 1);
      if (dist > 1.3 || !(ahead.some(j => this.doorOf[j] === i) ? dot > 0 : dist < 0.9 && dot > 0.8)) continue;
      const hunt = this.state === 'chase' || this.state === 'pursue';
      this.forcing = { i, until: now + (hunt ? FIG.force : FIG.open), next: now + 0.15, quiet: !hunt };
      this.vel.x = this.vel.z = 0;
      return true;
    }
    return false;
  }
  forceStep(dt, now) {
    const p = this.p, f = this.forcing, d = this.world.doors[f.i];
    if (!d || d.open) { this.forcing = null; this.path = null; return; }       // (someone opened it meanwhile)
    p.use = this.state === 'chase' || this.state === 'pursue';
    p.yaw += angTo(p.yaw, yawTo(d.cx - p.x, d.cz - p.z)) * Math.min(1, dt * 8);
    this.move(null, 0, dt);
    if (!f.quiet && now >= f.next) { f.next = now + 0.45; this.s.broadcast({ t: 'doorKick', i: f.i, swing: -(Math.sign((p.x - d.cx) * d.nx + (p.z - d.cz) * d.nz) || 1) }); }
    if (now >= f.until) {
      this.forcing = null; this.path = null;
      if (f.quiet) this.s.toggleDoor(f.i, true, p); else this.s.forceDoor(f.i, p);
      this.doorsOpened = (this.doorsOpened || 0) + 1;
    }
  }

  arrived(now) {
    if (this.state === 'window') {
      const W = this.windowGoal, p = this.p;
      if (W && Math.hypot(p.x - W.x, p.z - W.z) < 0.9 && Math.abs(p.y - W.y) < 0.5) this.atWindow = { ...W, until: now + FIG.stand };
      else this.endWarn(now);
    } else if (this.state === 'pursue' || this.state === 'investigate') this.startSearch();
    else if (this.state === 'search') {
      this.pauseUntil = now + 0.5 + Math.random() * 0.9;          // stop and listen, then the next place
      this.goal = this.searchPts.shift() || null;
      if (!this.goal) this.state = 'roam';
    } else if (this.state === 'roam' || this.state === 'leave') { this.state = 'roam'; this.goal = null; if (Math.random() < 0.45) this.pauseUntil = now + 0.9 + Math.random() * 1.8; }
    else this.goal = null;
  }

  // look round where it last saw or heard someone: places near there, on that floor, the way they were going first
  startSearch() {
    const L = this.last, nav = this.nav;
    this.state = 'search'; this.searchPts = []; this.path = null;
    if (!L) { this.state = 'roam'; this.goal = null; return; }
    const sp = Math.hypot(L.vx, L.vz), fx = sp > 0.5 ? L.vx / sp : 0, fz = sp > 0.5 ? L.vz / sp : 0, pts = [];
    for (let k = 0; k < 24; k++) {
      const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 7;
      const i = nav.nearest(L.x + Math.cos(a) * r, L.y, L.z + Math.sin(a) * r);
      if (i < 0 || !nav.reach[i] || this.liftOf[i] || Math.abs(nav.y[i] - L.y) > 0.6) continue;
      const x = nav.x[i], z = nav.z[i], d = Math.hypot(x - L.x, z - L.z);
      if (d < 2) continue;
      pts.push({ x, y: nav.y[i], z, score: ((x - L.x) * fx + (z - L.z) * fz) / d * 2 + Math.random() });
    }
    pts.sort((a, b) => b.score - a.score);
    this.searchPts = pts.slice(0, this.lv.search);
    this.goal = this.searchPts.shift() || null;
    if (!this.goal) this.state = 'roam';
  }

  // where to roam next: somewhere it can walk to, often near one of the players (more so the longer it has had no
  // clue), never in the lift car
  roamGoal() {
    const p = this.p, nav = this.nav, hs = this.targets();
    const bored = Math.min(1, (this.now - this.lastClue) / 60);
    const q = hs.length && Math.random() < 0.4 + bored * 0.45 ? hs[Math.floor(Math.random() * hs.length)] : null;
    const r = 26 - bored * 12;
    if (Math.random() < 0.35) {
      const rooms = this.plan.rooms.filter(o => !q || Math.hypot((o.x0 + o.x1) / 2 - q.x, (o.z0 + o.z1) / 2 - q.z) + Math.abs(floorY(o.f) - q.y) < r + 8);
      const o = rooms[Math.floor(Math.random() * rooms.length)];
      if (o) {
        const i = nav.nearest((o.x0 + o.x1) / 2 + (Math.random() - 0.5) * 1.5, floorY(o.f), (o.z0 + o.z1) / 2 + (Math.random() - 0.5) * 1.5);
        if (i >= 0 && nav.reach[i] && Math.abs(nav.y[i] - floorY(o.f)) < 0.3 && Math.hypot(nav.x[i] - p.x, nav.z[i] - p.z) + Math.abs(nav.y[i] - p.y) > 5) return { x: nav.x[i], y: nav.y[i], z: nav.z[i] };
      }
    }
    const fits = (x, y, z, i) => !this.liftOf[i] && (!q || Math.hypot(x - q.x, z - q.z) + Math.abs(y - q.y) < r) && Math.hypot(x - p.x, z - p.z) + Math.abs(y - p.y) > 7;
    for (let k = 0; k < 6; k++) {
      const i = nav.randomNode(fits, 120);
      if (i >= 0 && nav.reach[i] && fits(nav.x[i], nav.y[i], nav.z[i], i)) return { x: nav.x[i], y: nav.y[i], z: nav.z[i] };
    }
    return null;
  }
  // after a catch: somewhere well away from here and from the lift
  leaveGoal() {
    const p = this.p, nav = this.nav, L = this.plan.lift, lx = (L.x0 + L.x1) / 2, lz = (L.z0 + L.z1) / 2;
    const fits = (x, y, z, i) => !this.liftOf[i] && Math.hypot(x - p.x, z - p.z) + Math.abs(y - p.y) > FIG.leave && Math.hypot(x - lx, z - lz) + y > FIG.leave;
    const i = nav.randomNode(fits, 300);
    return i >= 0 && fits(nav.x[i], nav.y[i], nav.z[i], i) ? { x: nav.x[i], y: nav.y[i], z: nav.z[i] } : null;
  }

  // a window warning (owner's design): a lit flat's window near someone (one they can see from where they are, if
  // there is such a one); it walks there, bends down and looks out for a while
  planWarn() {
    const hs = this.targets();
    if (!hs.length || !this.windows.length) return false;
    let best = null, bs = -Infinity;
    // (a lit flat's window only: black against the lamp light it shows; in a dark window it could not be seen)
    for (const W of this.windows) {
      if (!W.lit) continue;
      for (const q of hs) {
        const d = Math.hypot(W.wx - q.x, W.wz - q.z) + Math.abs(W.wy - q.y - EYE);
        if (d < 8 || d > 36) continue;
        const seen = this.world.los(q.x, q.y + EYE, q.z, W.x, W.y + 1.8, W.z);      // (where its head will be)
        const sc = (seen ? 20 : 0) - Math.abs(d - 18) * 0.5 - Math.hypot(W.x - this.p.x, W.z - this.p.z) * 0.12 + Math.random() * 4;
        if (sc > bs) { bs = sc; best = W; }
      }
    }
    if (!best) return false;
    this.windowGoal = best; this.state = 'window'; this.atWindow = null;
    this.goal = { x: best.x, y: best.y, z: best.z }; this.path = null;
    this.warns++;
    return true;
  }
  endWarn(now) {
    this.atWindow = null; this.windowGoal = null; this.state = 'roam'; this.goal = null;
    this.nextWarn = now + this.lv.warn[0] + Math.random() * (this.lv.warn[1] - this.lv.warn[0]);
  }

  // what it notices: who it can see, and footsteps it can hear
  think(now) {
    const p = this.p;
    let seen = null, seenD = Infinity, heard = null, heardD = Infinity;
    const safe = new Set(this.humans().filter(q => !this.targets().includes(q)));
    for (const q of this.humans()) {
      const d = Math.hypot(q.x - p.x, q.z - p.z), dv = Math.abs(q.y - p.y);
      let tr = this.track.get(q.id), sp = 0;
      if (tr && now - tr.t < 1) {
        const dtt = Math.max(0.05, now - tr.t), vx = (q.x - tr.x) / dtt, vz = (q.z - tr.z) / dtt;
        sp = Math.hypot(vx, vz);
        if (sp < 12) { tr.vx = tr.vx * 0.5 + vx * 0.5; tr.vz = tr.vz * 0.5 + vz * 0.5; } else sp = 0;    // (a respawn is no sprint)
        Object.assign(tr, { x: q.x, y: q.y, z: q.z, t: now });
      } else this.track.set(q.id, tr = { x: q.x, y: q.y, z: q.z, vx: 0, vz: 0, t: now });
      if (safe.has(q)) continue;
      if (d + dv < seenD && this.sees(q)) { seen = q; seenD = d + dv; }
      // (a floor between halves how far it hears you)
      const hd = d * (dv > 1.6 ? 2 : 1) + dv;
      if ((sp > RUN_SPEED && hd < this.lv.hear) || (sp > 0.4 && hd < this.lv.hearWalk) || (d < 1.8 && dv < 1.6)) { if (hd < heardD) { heard = q; heardD = hd; } }
    }
    const clue = (q) => { const tr = this.track.get(q.id) || { vx: 0, vz: 0 }; this.last = { x: q.x, y: q.y, z: q.z, vx: tr.vx, vz: tr.vz }; this.lastClue = now; };
    // at a window (or on its way to one): it only comes for someone who gets close, or who it sees near
    if (this.state === 'window' && !(seen && seenD < 7) && !(heard && heardD < this.lv.hearWalk)) return;
    if (seen) {
      clue(seen);
      if (this.state !== 'chase') this.spot(seen, now);
      this.state = 'chase'; this.target = seen; this.lostAt = now; this.atWindow = null; this.windowGoal = null;
      return;
    }
    if (this.state === 'chase') {
      // lost sight: it still knows where they are for a moment (lose), then goes where they were heading
      // (not into the lift car: someone who got in there is safe)
      const t = this.target;
      if (t && t.alive && !t.escaped && !safe.has(t) && now - this.lostAt < this.lv.lose) { clue(t); return; }
      this.state = 'pursue'; this.target = null; this.path = null;
      const L = this.last;
      if (L) {
        const ax = L.x + L.vx * 1.2, az = L.z + L.vz * 1.2;
        this.goal = this.nav.standable(ax, L.y, az) ? { x: ax, y: L.y, z: az } : { x: L.x, y: L.y, z: L.z };
      } else { this.state = 'roam'; this.goal = null; }
      return;
    }
    if (heard && this.state !== 'pursue' && this.state !== 'leave') {
      clue(heard);
      this.state = 'investigate'; this.atWindow = null; this.windowGoal = null;
      this.goal = { x: heard.x, y: heard.y, z: heard.z }; this.path = null;
      return;
    }
    // nothing to go on: now and then, a window warning
    if (this.state === 'roam' && now > this.nextWarn && !this.planWarn()) this.nextWarn = now + 15;
  }

  // it has just seen someone: it stops dead, its head snaps onto them (a short stare), then it comes; they hear it
  spot(q, now) {
    if (!this.chasedAt || now - this.chasedAt > FIG.noticeAgain) this.noticeUntil = now + FIG.notice;
    this.chasedAt = now;
    this.s.monsterAlert(this.p, q);
  }

  // can it see player q? (in front of it, in range, nothing solid between: through windows and open doors)
  sees(q) {
    const p = this.p;
    const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz) + Math.abs(q.y - p.y) * 0.5;
    let range = this.state === 'chase' && this.target === q ? this.lv.chaseSight : this.lv.sight;
    if (q.light) range *= 1.3;                         // (a flashlight gives you away)
    if (d > range) return false;
    if (d > 2.5 && Math.abs(angTo(p.yaw, yawTo(dx, dz))) > (this.state === 'chase' ? 2.2 : this.lv.fov)) return false;
    const ey = p.y + FIG.eye;
    return this.world.los(p.x, ey, p.z, q.x, q.y + EYE - 0.2, q.z) || this.world.los(p.x, ey - 1.2, p.z, q.x, q.y + 0.9, q.z);
  }

  tryGrab() {
    const p = this.p;
    for (const q of this.targets()) {
      // (a clear way at knee height too: never through a window, over its sill)
      if (Math.hypot(q.x - p.x, q.z - p.z) < FIG.reach && Math.abs(q.y - p.y) < 1.2 && this.world.los(p.x, p.y + 1.2, p.z, q.x, q.y + 1.2, q.z) && this.world.los(p.x, p.y + 0.45, p.z, q.x, q.y + 0.45, q.z)) {
        p.yaw = yawTo(q.x - p.x, q.z - p.z);
        this.s.monsterKill(p, q);                       // -> startCatch
        return;
      }
    }
  }
  startCatch(q) {
    this.catching = { id: q.id, until: this.now + FIG.catch };
    this.catches = (this.catches || 0) + 1;
    this.state = 'roam'; this.target = null; this.goal = null; this.path = null; this.forcing = null; this.atWindow = null;
    this.vel.x = this.vel.z = 0;
  }

  move(dir, speed, dt) {
    const p = this.p, v = this.vel;
    const tx = dir ? dir[0] * speed : 0, tz = dir ? dir[1] * speed : 0;
    const k = Math.min(1, dt * (dir ? 6 : 10));
    v.x += (tx - v.x) * k; v.z += (tz - v.z) * k;
    const ox = p.x, oy = p.y, oz = p.z;
    this.onGround = this.world.move(p, v, dt, PLAYER_RADIUS, this.onGround, PLAYER_HEIGHT);
    // never onto the open trapdoor (or off anything else): back where it was
    if (p.y < -0.3 || this.overTrap(p.x, p.y, p.z)) { p.x = ox; p.z = oz; p.y = Math.max(0, oy); v.x = v.z = v.y = 0; this.path = null; }
    const moved = Math.hypot(p.x - ox, p.z - oz);
    if (moved > 0.002) p.yaw += angTo(p.yaw, yawTo(p.x - ox, p.z - oz)) * Math.min(1, dt * 8);
    else if (this.target) this.face(this.target, dt * 0.5);
    p.moved = (p.moved || 0) + moved;
    this.walked = (this.walked || 0) + moved;
    if (dir) {
      this.stuckT = moved < speed * dt * 0.2 ? (this.stuckT || 0) + dt : 0;
      if (this.stuckT > 0.8) { this.stuckT = 0; this.path = null; if (this.state === 'roam' || this.state === 'search') this.goal = null; }
    }
  }

  // follow the walking grid to the goal (any floor, by the stairs); a direction, or null when there
  navigate(goal, now) {
    const p = this.p, nav = this.nav;
    if (Math.hypot(goal.x - p.x, goal.z - p.z) < 0.6 && Math.abs((goal.y ?? p.y) - p.y) < 0.8) return null;
    const key = `${Math.round(goal.x)},${Math.round(goal.y || 0)},${Math.round(goal.z)}`;
    if (!this.path || key !== this.pathKey || now > this.repathAt) {
      this.pathKey = key;
      const a = nav.nearest(p.x, p.y, p.z), b = nav.nearest(goal.x, goal.y ?? p.y, goal.z);
      this.meInLift = this.inLift(p, 0.4);
      this.path = a >= 0 && b >= 0 && nav.reach[b] && (!this.liftOf[b] || this.meInLift) && !this.overTrap(nav.x[b], nav.y[b], nav.z[b], 0.6) ? nav.path(a, b, Math.round(nav.n * 1.2), this.cost) : null;
      this.pathIdx = 0;
      this.repathAt = now + (this.state === 'chase' ? 0.5 : this.state === 'pursue' ? 1 : 4);
      if (!this.path) {
        // no way there (the lift car, the open trapdoor): give that up
        this.goal = null;
        if (this.state === 'chase') { this.state = 'pursue'; this.target = null; }
        else if (this.state === 'window') this.endWarn(now);
        else if (this.state !== 'roam') this.state = 'roam';
        return null;
      }
    }
    const path = this.path;
    while (this.pathIdx < path.length - 1 && Math.hypot(nav.x[path[this.pathIdx]] - p.x, nav.z[path[this.pathIdx]] - p.z) < 0.5 && Math.abs(nav.y[path[this.pathIdx]] - p.y) < 0.6) this.pathIdx++;
    // skip ahead along straight stretches on the same level
    for (let k = Math.min(path.length - 1, this.pathIdx + 6); k > this.pathIdx; k--) {
      const j = path[k];
      if (Math.abs(nav.y[j] - p.y) < 0.2 && this.straight(p.x, p.y, p.z, nav.x[j], nav.z[j])) { this.pathIdx = k; break; }
    }
    const i = path[this.pathIdx];
    let dx = nav.x[i] - p.x, dz = nav.z[i] - p.z;
    if (this.pathIdx === path.length - 1) { dx = goal.x - p.x; dz = goal.z - p.z; }
    const d = Math.hypot(dx, dz);
    return d > 0.01 ? [dx / d, dz / d] : null;
  }

  offTrap() {
    const p = this.p, T = this.plan.trap, r = PLAYER_RADIUS + 0.05;
    const opts = [[T.x0 - r, p.z], [T.x1 + r, p.z], [p.x, T.z0 - r], [p.x, T.z1 + r]];
    let best = null, bd = Infinity;
    for (const [x, z] of opts) { const d = Math.hypot(x - p.x, z - p.z); if (d < bd && !this.world.blocked(x, z, PLAYER_RADIUS, 0)) { bd = d; best = [x, z]; } }
    if (best) { p.x = best[0]; p.z = best[1]; p.y = 0; this.vel.x = this.vel.z = this.vel.y = 0; this.path = null; }
  }
  // the open trapdoor's hole (with a little room round it)
  overTrap(x, y, z, pad = PLAYER_RADIUS) { return !!(this.s.cySt && this.s.cySt.open) && y < 0.5 && onTrap(this.plan, x, z, pad); }
  // a straight walk on the level from a to b? (standable all along, at this height, no shut door, not over the open trapdoor)
  straight(ax, ay, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / 0.25), w = this.world;
    for (let i = 1; i <= n; i++) {
      const k = i / n, x = ax + (bx - ax) * k, z = az + (bz - az) * k;
      if (!this.nav.standable(x, ay, z) || this.overTrap(x, ay, z, 0.6)) return false;
      if (w.cellSpans(Math.floor(x / 0.5), Math.floor(z / 0.5)).some(sp => sp.m === '_door' && sp.y0 < ay + 1 && sp.y1 > ay + 0.5)) return false;
    }
    return true;
  }
}
