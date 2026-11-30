// Plays the Courtyard's figure (figure.js) fast with no graphics, on the real host code, with pretend players (both
// layouts; every difficulty):
//   it waits its wake time; it roams every floor, the stairwells and the flats, opening shut doors quietly, never into
//   the lift car or off anything; it sees through windows (a player in a flat, from the courtyard) but not behind its
//   back; it hears sprinting far off and walking only close by; it chases at your sprint × 1.05 / 1.10 / 1.15; it
//   catches (kill 'figure' with rip: the limbs come off on screen; a life lost; back in the lift after 7 s), stands over
//   them, then walks well away; the lift car is safe (it stops at its doors); it forces a shut door when it is after
//   someone (bangs, then it bursts open); it goes and stands bent at a flat's window as a warning; it never goes onto
//   the open trapdoor; four players wandering about for minutes: catches happen, never in the lift car or just after
//   someone came back up; how long its thinking takes.
//   node check_figure.mjs
let simNow = 0;
// (the same random numbers every run, so a failure can be looked into)
let seed = 20261129;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { FIG, FIG_LEVELS, FigureBrain } = await import('./figure.js');
const { BR } = await import('./brmap.js');
const { floorOf, onTrap } = await import('./cymap.js');
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } };
const IDS = 'abcd', NAMES = ['Ann', 'Ben', 'Cal', 'Dee'];
// (how long the figure's thinking takes, each host tick)
let worst = 0, total = 0, ticks = 0;
const update = FigureBrain.prototype.update;
FigureBrain.prototype.update = function (dt, t) {
  const r = process.hrtime.bigint();
  update.call(this, dt, t);
  const ms = Number(process.hrtime.bigint() - r) / 1e6; worst = Math.max(worst, ms); total += ms; ticks++;
};
const tick = (S, secs, each) => {
  for (let t = 0; t < Math.round(secs * 20); t++) {
    simNow += 50;
    S.tick();
    if (each && each(t / 20) === false) return false;
  }
  return true;
};
const now = () => simNow / 1000;

function game(style, level, n = 1) {
  const msgs = [];
  const S = new Server({ send: (id, m) => { if (m.t !== 'snap' && m.t !== 'ping') msgs.push({ ...m, to: id, at: now() }); }, practice: n === 1, ownerId: 'a', localId: null });
  for (let i = 0; i < n; i++) S.addPlayer(IDS[i], NAMES[i]);
  S.startBotGame({ kind: 'br', stage: style === 'galleries' ? 4 : 3, l3: true, cyGal: true, level });
  tick(S, 0.5);
  const P = [...IDS.slice(0, n)].map(id => S.players.get(id));
  for (const p of P) p.spawnedAt = -1e9;           // (no "just came back up" protection unless a test wants it)
  return { S, msgs, B: S.bots.get('monster'), F: S.players.get('monster'), plan: S.world.def.cy, P };
}
// the figure awake, here (the nearest free walking spot), doing nothing yet
function put(B, F, x, y, z, yaw = 0) {
  const nav = B.nav, i = nav.nearest(x, y, z);
  if (i >= 0 && Math.hypot(nav.x[i] - x, nav.z[i] - z) < 1.5 && B.world.blocked(x, z, 0.3, y)) { x = nav.x[i]; z = nav.z[i]; y = nav.y[i]; }
  Object.assign(F, { x, y, z, yaw });
  Object.assign(B, { started: now() - 1000, state: 'roam', path: null, goal: null, target: null, atWindow: null, windowGoal: null, forcing: null, catching: null, noticeUntil: 0, pauseUntil: 0, thinkAt: 0, nextWarn: Infinity, lastClue: now(), chasedAt: null });
  B.vel.x = B.vel.z = 0;
}
const at = (p, x, y, z) => Object.assign(p, { x, y, z });
const inLift = (plan, q, pad = 0) => q.y < 1 && q.x > plan.lift.x0 - pad && q.x < plan.lift.x1 + pad && q.z > plan.lift.z0 - pad && q.z < plan.lift.z1 + pad;
const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
const kills = (msgs, id) => msgs.filter(m => m.t === 'kill' && m.to === 'a' && m.victim === id);
const parkAll = (S, plan, P) => P.forEach((p, i) => at(p, plan.lift.x0 + 0.7 + (i % 2) * 1.5, 0, plan.lift.z0 + 1 + (i >> 1)));

for (const style of ['photo', 'galleries']) {
  // ---- the difficulty table ----
  const L = ['easy', 'normal', 'hard'].map(l => FIG_LEVELS[l]);
  ok(L[0].speed < L[1].speed && L[1].speed < L[2].speed && L[0].sight < L[2].sight && L[0].hear < L[2].hear && L[0].wake > L[2].wake, 'the difficulties do not get harder');

  // ---- it waits its wake time, then roams: every floor, flats, quiet doors, never the lift car, never off anything ----
  {
    const { S, msgs, B, F, plan, P } = game(style, 'normal');
    parkAll(S, plan, P);                                       // (in the lift car: safe, so it just roams)
    S.world.doors.forEach((d, i) => { if (!d.lock) S.world.setDoor(i, false); });     // (every door shut)
    const x0 = F.x, z0 = F.z;
    tick(S, FIG_LEVELS.normal.wake - 1);
    ok(Math.hypot(F.x - x0, F.z - z0) < 0.1, `${style}: it moved before its wake time`);
    const floors = new Set(), rooms = new Set(), wells = new Set();
    let inCar = 0, minY = 9;
    tick(S, 600, () => {
      const f = floorOf(F.y);
      floors.add(f);
      plan.rooms.forEach((r, i) => { if (r.f === f && F.x > r.x0 && F.x < r.x1 && F.z > r.z0 && F.z < r.z1) rooms.add(i); });
      if (Math.abs(F.y / 3.2 - Math.round(F.y / 3.2)) > 0.15) wells.add(`${Math.round(F.x / 8)},${Math.round(F.z / 8)}`);
      if (inLift(plan, F)) inCar++;
      minY = Math.min(minY, F.y);
    });
    ok(floors.size === 4, `${style}: in 10 min it only walked on floors ${[...floors]}`);
    ok(rooms.size >= 3, `${style}: in 10 min it went into only ${rooms.size} flats`);
    ok(wells.size >= 2, `${style}: it hardly used the stairs (${wells.size} places between floors)`);
    ok(!inCar, `${style}: it walked into the lift car`);
    ok(minY > -0.31, `${style}: it fell off something (y ${minY.toFixed(2)})`);
    const opened = msgs.filter(m => m.t === 'door' && m.to === 'a' && m.by === 'monster');
    ok(opened.length > 0 && opened.every(m => !m.forced), `${style}: roaming it should open doors quietly (${opened.length} opened, ${opened.filter(m => m.forced).length} forced)`);
    ok(!kills(msgs, 'a').length, `${style}: it caught someone in the lift car`);
    console.log(`${style}: roamed 10 min: floors ${[...floors].sort()}, ${rooms.size} flats, ${opened.length} doors opened, never in the lift car`);
  }

  // ---- sight: through a flat's window from the courtyard; not behind its back ----
  {
    const { S, B, F, plan, P } = game(style, 'normal'), a = P[0];
    // (a player 0.6 m inside a first-floor window of the photo layout, a ground-floor one in the galleries layout
    // (the galleries in front of the upper ones block the view from below); it stands 8 m out in the courtyard)
    const f = style === 'photo' ? 1 : 0, win = plan.windows.find(w => w.real && w.f === f) || plan.windows.find(w => w.real && w.f === 0);
    at(a, win.x - win.nx * 0.6, win.f * 3.2, win.z - win.nz * 0.6);
    put(B, F, win.x + win.nx * 8, 0, win.z + win.nz * 8, yawTo(-win.nx, -win.nz) + Math.PI);      // (back to it)
    B.pauseUntil = now() + 100;
    tick(S, 0.6);
    ok(B.state !== 'chase', `${style}: it saw someone behind its back`);
    put(B, F, win.x + win.nx * 8, 0, win.z + win.nz * 8, yawTo(-win.nx, -win.nz));
    tick(S, 0.3);
    ok(B.state === 'chase' && B.target === a, `${style}: it did not see a player through a flat's window (floor ${win.f}) from the courtyard`);
  }

  // ---- no catching through a ground-floor window (over the sill): a player just inside one, it just outside ----
  {
    const { S, msgs, B, F, plan, P } = game(style, 'hard'), a = P[0];
    const win = plan.windows.find(w => w.real && w.f === 0);
    if (win) {
      at(a, win.x - win.nx * 0.55, 0, win.z - win.nz * 0.55);         // (0.9 m apart: within its reach, the wall between)
      put(B, F, win.x + win.nx * 0.45, 0, win.z + win.nz * 0.45, yawTo(-win.nx, -win.nz));
      F.x = win.x + win.nx * 0.35; F.z = win.z + win.nz * 0.35;
      B.tryGrab();
      ok(a.alive && !kills(msgs, 'a').length, `${style}: it caught someone through a ground-floor window`);
    }
  }

  // ---- hearing: sprinting 10 m behind it is heard; walking there is not; walking right behind it is ----
  {
    const { S, B, F, P } = game(style, 'normal'), a = P[0];
    const run = (dist, speed) => {
      put(B, F, 20, 0, 22, 0); B.pauseUntil = now() + 100;    // (facing north, -z; the player is south of it)
      at(a, 18, 0, 22 + dist);
      let dir = 1;
      tick(S, 1.2, () => { a.x += dir * speed * 0.05; if (a.x > 24 || a.x < 16) dir = -dir; });
      return B.state;
    };
    ok(['investigate', 'chase'].includes(run(10, BR.sprint)), `${style}: it did not hear someone sprinting 10 m away`);
    ok(run(10, BR.walk) === 'roam', `${style}: it heard someone walking 10 m away`);
    ok(['investigate', 'chase'].includes(run(2.5, BR.walk)), `${style}: it did not hear someone walking 2.5 m behind it`);
  }

  // ---- chasing: its speed by difficulty; the catch; standing over them; walking well away ----
  for (const level of ['easy', 'normal', 'hard']) {
    const { S, msgs, B, F, plan, P } = game(style, level), a = P[0];
    at(a, 31, 0, 37.5);
    put(B, F, 18, 0, 37.5, yawTo(1, 0));
    let w0 = null, t0 = 0, speed = 0, noticed = false;
    tick(S, 12, (t) => {
      if (B.mode === 'notice') noticed = true;
      const d = Math.hypot(a.x - F.x, a.z - F.z);
      // (from 0.6 s after it set off: it takes ~0.5 s to get up to speed)
      if (B.state === 'chase' && B.mode === 'run' && d > 5) { if (t0 === 0) t0 = t; else if (w0 == null && t - t0 >= 0.6) { w0 = B.walked; t0 = t; } else if (w0 != null && t - t0 > 0.5 && !speed) speed = (B.walked - w0) / (t - t0); }
      return a.alive;
    });
    const want = BR.sprint * FIG_LEVELS[level].speed;
    ok(noticed, `${style} ${level}: it did not stop and stare when it saw someone`);
    ok(msgs.some(m => m.t === 'spotted' && m.to === 'a'), `${style} ${level}: the player was not told it spotted them`);
    ok(speed > want * 0.88 && speed < want * 1.06, `${style} ${level}: chased at ${speed.toFixed(2)} m/s (want ~${want.toFixed(2)})`);
    const k = kills(msgs, 'a')[0];
    ok(k && k.w === 'figure' && k.rip === 1 && k.killer === 'monster', `${style} ${level}: no catch (or not a 'figure' kill with rip)`);
    ok(a.lives === 2, `${style} ${level}: caught, lives ${a.lives} (want 2)`);
    const cx = F.x, cz = F.z;
    tick(S, 1); ok(B.mode === 'catch', `${style} ${level}: it did not stand over the one it caught`);
    tick(S, FIG.catch + 6);
    ok(Math.hypot(F.x - cx, F.z - cz) > 4 && B.state !== 'chase', `${style} ${level}: after the catch it did not walk away`);
    tick(S, 2);
    ok(a.alive && inLift(plan, a, 0.3), `${style} ${level}: not back in the lift car 7 s after being caught`);
    console.log(`${style} ${level}: chased at ${speed.toFixed(2)} m/s (sprint ${BR.sprint} × ${FIG_LEVELS[level].speed}), caught, a life lost, back in the lift`);
  }

  // ---- the lift car is safe: chased into it, the player is left alone; it never goes in ----
  {
    const { S, msgs, B, F, plan, P } = game(style, 'hard'), a = P[0];
    at(a, 32, 0, 36);
    put(B, F, 26, 0, 36, yawTo(1, 0));
    tick(S, 1.0);
    ok(B.state === 'chase', `${style}: (lift test) it did not start chasing`);
    at(a, 32, 0, 44.5);                                   // (into the car)
    let inCar = 0;
    tick(S, 12, () => { if (inLift(plan, F)) inCar++; });
    ok(a.alive && !kills(msgs, 'a').length, `${style}: it caught a player inside the lift car`);
    ok(!inCar, `${style}: it followed a player into the lift car`);
  }

  // ---- doors: roaming it opens a shut door quietly; after someone, it forces one (bangs, bursts open) ----
  {
    const { S, msgs, B, F, plan, P } = game(style, 'normal'), a = P[0], w = S.world;
    const k = w.doors.findIndex(d => !(d.y > 0.5) && !d.lock);
    const d = w.doors[k], room = plan.rooms.find(r => r.unit === d.unit && r.f === 0);
    w.setDoor(k, false); d.open = false;
    const inRoom = (x, z) => x > room.x0 && x < room.x1 && z > room.z0 && z < room.z1;
    const side = inRoom(d.cx + d.nx * 1.5, d.cz + d.nz * 1.5) ? -1 : 1;     // (the corridor / courtyard side)
    at(a, (room.x0 + room.x1) / 2, 0, (room.z0 + room.z1) / 2);
    put(B, F, d.cx + d.nx * side * 1.3, 0, d.cz + d.nz * side * 1.3, yawTo(-d.nx * side, -d.nz * side));
    B.state = 'chase'; B.target = a; B.lostAt = now(); B.chasedAt = now();
    const before = msgs.length;
    tick(S, 10, () => a.alive);
    const after = msgs.slice(before);
    ok(after.some(m => m.t === 'doorKick' && m.i === k), `${style}: chasing, it did not bang on the shut door`);
    ok(after.some(m => m.t === 'door' && m.i === k && m.forced && m.by === 'monster'), `${style}: chasing, it did not force the door`);
    ok(!a.alive && kills(msgs, 'a').length === 1, `${style}: it did not get the player behind the forced door`);
  }

  // ---- the window warning: it goes and stands bent at a flat's window near someone in the courtyard ----
  {
    const { S, B, F, plan, P } = game(style, 'normal'), a = P[0];
    at(a, 32, 0, 36.5);
    put(B, F, plan.monster.x, plan.monster.y, plan.monster.z);
    B.nextWarn = 0;
    let stood = 0, spot = null, seen = false;
    tick(S, 120, () => {
      if (B.atWindow) { stood += 0.05; spot = spot || { x: F.x, y: F.y, z: F.z, mode: B.mode }; if (S.world.los(a.x, a.y + 1.6, a.z, F.x, F.y + 2, F.z)) seen = true; }
      else if (spot) return false;
    });
    const win = spot && plan.windows.find(w => w.real && Math.hypot(w.x - spot.x, w.z - spot.z) < 1.8 && Math.abs(w.f * 3.2 - spot.y) < 0.5);
    ok(spot && win && spot.mode === 'window', `${style}: it did not go and stand at a flat's window as a warning`);
    ok(stood > FIG.stand - 0.5 && stood < FIG.stand + 0.5, `${style}: it stood at the window ${stood.toFixed(1)} s (want ${FIG.stand})`);
    ok(a.alive && B.state !== 'chase', `${style}: the window warning turned into a chase of someone far away`);
    console.log(`${style}: window warning at floor ${win ? win.f : '?'} (${win && win.lit ? 'lit' : 'dark'}), ${stood.toFixed(1)} s, ${seen ? 'in view of' : 'out of view of'} the player`);
  }

  // ---- the open trapdoor: it goes round it, never onto it ----
  {
    const { S, B, F, plan, P } = game(style, 'hard'), a = P[0], T = plan.trap;
    S.cyOpen();
    at(a, 32, 0, T.z1 + 3);
    put(B, F, 32, 0, T.z0 - 4, yawTo(0, 1));
    let onIt = 0, minY = 9;
    tick(S, 8, () => { if (onTrap(plan, F.x, F.z, -0.1) && F.y < 0.5) onIt++; minY = Math.min(minY, F.y); return a.alive; });
    ok(!onIt && minY > -0.31, `${style}: it walked onto the open trapdoor (y ${minY.toFixed(2)})`);
    ok(!a.alive, `${style}: it could not get round the open trapdoor to the player`);
  }

  // ---- four players wandering for 6 minutes (hard): it catches people, never in the lift car or just after they came back ----
  {
    const { S, msgs, plan } = game(style, 'hard', 4), nav = S.navGrid();
    const walk = new Map(), spawnAt = new Map();
    let caughtInCar = 0, caughtFresh = 0;
    const seenKills = new Set();
    tick(S, 360, () => {
      for (const p of [...S.players.values()].filter(q => !q.bot)) {
        if (!p.alive) { walk.delete(p.id); continue; }
        let W = walk.get(p.id);
        if (!W) {
          spawnAt.set(p.id, now());
          W = { path: null, i: 0, run: false, wait: Math.random() * 3 };
          walk.set(p.id, W);
        }
        if (W.wait > 0) { W.wait -= 0.05; continue; }
        if (!W.path || W.i >= W.path.length) {
          const a = nav.nearest(p.x, p.y, p.z), b = nav.randomNode((x, y, z) => Math.hypot(x - p.x, z - p.z) + Math.abs(y - p.y) < 22, 200);
          W.path = nav.path(a, b, 40000); W.i = 0; W.run = Math.random() < 0.3; W.wait = Math.random() < 0.3 ? Math.random() * 4 : 0;
          if (!W.path) { W.path = null; continue; }
        }
        let step = (W.run ? BR.sprint : BR.walk) * 0.05;
        while (step > 0 && W.i < W.path.length) {
          const j = W.path[W.i], dx = nav.x[j] - p.x, dz = nav.z[j] - p.z, d = Math.hypot(dx, dz);
          if (d <= step) { p.x = nav.x[j]; p.z = nav.z[j]; p.y = nav.y[j]; step -= d; W.i++; } else { p.x += dx / d * step; p.z += dz / d * step; p.y += (nav.y[j] - p.y) * Math.min(1, step / d); step = 0; }
        }
      }
      for (const m of msgs) {
        if (m.t !== 'kill' || m.to !== 'a' || seenKills.has(m)) continue;
        seenKills.add(m);
        const v = S.players.get(m.victim);
        if (v && inLift(plan, v)) caughtInCar++;
        if (m.at - (spawnAt.get(m.victim) ?? -1e9) < FIG.safe) caughtFresh++;
      }
    });
    const all = msgs.filter(m => m.t === 'kill' && m.to === 'a');
    ok(all.length > 0, `${style}: four players wandering for 6 min were never caught`);
    ok(all.every(m => m.w === 'figure'), `${style}: a catch that was not the figure's`);
    ok(!caughtInCar, `${style}: someone was caught in the lift car`);
    ok(!caughtFresh, `${style}: someone was caught within ${FIG.safe} s of coming back up`);
    console.log(`${style} hard, 4 players wandering 6 min: ${all.length} catches`);
  }
}
console.log(`its thinking: ${(total / ticks).toFixed(2)} ms a tick on average, ${worst.toFixed(1)} ms at worst`);
ok(worst < 40, `its thinking once took ${worst.toFixed(1)} ms in one tick`);
console.log(bad ? `${bad} problem(s)` : 'The Courtyard\'s figure: all checks passed');
process.exit(bad ? 1 : 0);
