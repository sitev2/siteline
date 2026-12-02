// Deathrun: how runners (and the Killer up on the walkway) move. No three.js: the same code runs on your screen,
// on the host (bot runners) and in check_deathrun.mjs. The world is made of boxes (drmaps.js) plus the boxes the
// traps make at each moment (drtraps.js). Runners: always full speed (no sprint key), a high jump, speed from
// well-timed hops (bunny hopping), a slide, climbing up ledges, ladders, a little air control, no fall damage.

export const RUN = {
  speed: 9,           // m/s, always (about 1.4× a 2v2 player)
  accel: 80,          // m/s² towards the speed you want on the ground (snappy)
  stop: 60,           // m/s² braking with no key held
  air: 16,            // m/s² of air control (it steers, it never adds speed past what you had)
  gravity: 20,
  jumpV: 8.7,         // ≈ 1.9 m high (a 2v2 jump is ≈ 1.4 m)
  hopWin: 0.14,       // s after landing in which a fresh jump press keeps your speed and adds a little
  hopGain: 0.6,       // m/s a good hop adds
  hopMax: 12.6,       // m/s at most (hops, slides)
  hopGrace: 0.12,     // s on the ground before extra speed starts to bleed away
  bleed: 10,          // m/s² it bleeds away at
  slideTime: 0.8, slideBoost: 2.4, slideMin: 5, slideCool: 0.45, slideH: 0.95,
  R: 0.34, H: 1.8, eye: 1.62, step: 0.5,
  climbTime: 0.3, climbLow: 0.4, climbHigh: 1.5,      // a ledge between 0.4 and 1.5 m above your feet (while in the air) is climbed
  ladder: 5.5,
  canSlide: true, canClimb: true,
};
// the Killer up on the walkway: faster, so they can keep up, no slide or climbing
export const KILLER = { ...RUN, speed: 11.5, hopGain: 0, hopMax: 11.5, jumpV: 6.5, canSlide: false, canClimb: false };

const EPS = 1e-4;
const hyp = (x, z) => Math.sqrt(x * x + z * z);

// ---------- the static boxes, bucketed on a 4 m grid ----------
// box: { x0, y0, z0, x1, y1, z1, m (who it blocks: 1 runners, 2 the Killer, 3 both), lad (a ladder: not solid), n (ladder: [nx, nz] away from its wall) }
export class Collider {
  constructor(boxes, ladders = []) {
    this.boxes = boxes; this.ladders = ladders;
    this.B = 4; this.cells = new Map(); this.stamp = 0;
    for (const b of boxes) this.add(b);
    for (const b of ladders) this.add(b);
  }
  add(b) {
    b._s = 0;
    const B = this.B;
    for (let i = Math.floor(b.x0 / B); i <= Math.floor(b.x1 / B); i++) {
      for (let k = Math.floor(b.z0 / B); k <= Math.floor(b.z1 / B); k++) {
        const key = i * 4096 + k;
        let a = this.cells.get(key);
        if (!a) this.cells.set(key, a = []);
        a.push(b);
      }
    }
  }
  // every box touching the rectangle x0…x1 × z0…z1 (each once)
  query(x0, z0, x1, z1, out) {
    const B = this.B, s = ++this.stamp;
    out.length = 0;
    for (let i = Math.floor(x0 / B); i <= Math.floor(x1 / B); i++) {
      for (let k = Math.floor(z0 / B); k <= Math.floor(z1 / B); k++) {
        const a = this.cells.get(i * 4096 + k);
        if (!a) continue;
        for (const b of a) if (b._s !== s) { b._s = s; out.push(b); }
      }
    }
    return out;
  }
}

// ---------- a runner ----------
export function makeRunner(x, y, z, yaw = -Math.PI / 2) {
  return {
    p: [x, y, z], v: [0, 0, 0], yaw, pitch: 0, h: RUN.H, t: 0,
    ground: true, landAt: -1, over: 0, jumpBuf: 9,
    slide: 0, slideDir: [0, 0], slideCool: 0, slideBuf: 9,
    climb: null, ladder: null, ladderOff: 0,
    blocked: false, fall: 0,
  };
}

const tmp = [];
function overlap(b, x0, y0, z0, x1, y1, z1) {
  return b.x0 < x1 - EPS && b.x1 > x0 + EPS && b.y0 < y1 - EPS && b.y1 > y0 + EPS && b.z0 < z1 - EPS && b.z1 > z0 + EPS;
}
// all solid boxes (static for this mask + the moving ones) near an area
function solidsNear(env, x0, z0, x1, z1, out) {
  env.col.query(x0 - 0.1, z0 - 0.1, x1 + 0.1, z1 + 0.1, tmp);
  out.length = 0;
  for (const b of tmp) if (!b.lad && (b.m & env.mask)) out.push(b);
  if (env.dyn) for (const b of env.dyn) if ((b.m & env.mask) && b.x0 < x1 + 0.1 && b.x1 > x0 - 0.1 && b.z0 < z1 + 0.1 && b.z1 > z0 - 0.1) out.push(b);
  return out;
}
const near = [];
// is there room for a body of height h with its feet at x, y, z?
export function free(env, x, y, z, h, R = RUN.R) {
  solidsNear(env, x - R, z - R, x + R, z + R, near);
  for (const b of near) if (overlap(b, x - R, y, z - R, x + R, y + h, z + R)) return false;
  return true;
}
// the highest floor (box top) under x, z between y - down and y + 0.05 (null if none)
export function floorBelow(env, x, y, z, down = 0.6, R = RUN.R * 0.7) {
  solidsNear(env, x - R, z - R, x + R, z + R, near);
  let best = null;
  for (const b of near) {
    if (b.x0 < x + R && b.x1 > x - R && b.z0 < z + R && b.z1 > z - R && b.y1 <= y + 0.05 && b.y1 >= y - down) if (best == null || b.y1 > best) best = b.y1;
  }
  return best;
}

// One step of movement (call with dt ≤ 1/60; the games use 1/120).
// inp: { mx, my (−1…1, right / forward), yaw, pitch, jump (held), jumpPress (pressed this step), slidePress, lock }
// env: { col: Collider, dyn: [moving boxes], mask: 1 runner / 2 Killer, P: RUN | KILLER,
//        zone(r) → { cx, cz (carried along, m/s), lx, ly, lz (launched), ax, az } | null, others: [[x, y, z]] }
// returns events: { jump, hop, land (impact m/s), slide, climb, ladder, bump }
export function stepRunner(r, inp, dt, env) {
  const P = env.P || RUN, ev = {};
  r.t += dt;
  r.yaw = inp.yaw; r.pitch = inp.pitch || 0;
  if (inp.jumpPress) r.jumpBuf = 0; else r.jumpBuf += dt;
  if (inp.slidePress) r.slideBuf = 0; else r.slideBuf += dt;
  r.slideCool = Math.max(0, r.slideCool - dt);
  r.ladderOff = Math.max(0, r.ladderOff - dt);
  const lock = !!inp.lock;
  let mx = lock ? 0 : inp.mx || 0, my = lock ? 0 : inp.my || 0;
  const ml = hyp(mx, my);
  if (ml > 1) { mx /= ml; my /= ml; }
  const fx = -Math.sin(r.yaw), fz = -Math.cos(r.yaw);            // forward
  const rx = Math.cos(r.yaw), rz = -Math.sin(r.yaw);             // right
  let wx = fx * my + rx * mx, wz = fz * my + rz * mx;
  const wl = hyp(wx, wz);
  const has = wl > 0.05;
  if (has) { wx /= wl; wz /= wl; }
  const p = r.p, v = r.v;

  // pushed out of anything that moved into you (closing walls, a press going up)
  depenetrate(r, env);
  const ox = p[0], oz = p[2];

  // ---- climbing up a ledge: a short scripted move ----
  if (r.climb) {
    const c = r.climb;
    c.t += dt;
    const k = Math.min(1, c.t / P.climbTime);
    const up = Math.min(1, k / 0.6), fw = Math.max(0, (k - 0.35) / 0.65);
    p[0] = c.from[0] + (c.to[0] - c.from[0]) * fw;
    p[2] = c.from[2] + (c.to[2] - c.from[2]) * fw;
    p[1] = c.from[1] + (c.to[1] - c.from[1]) * (1 - (1 - up) * (1 - up));
    v[0] = v[1] = v[2] = 0;
    if (k >= 1) { r.climb = null; r.ground = true; r.landAt = r.t; v[0] = c.dir[0] * 4.5; v[2] = c.dir[1] * 4.5; }
    return ev;
  }

  // ---- ladders ----
  const lad = !lock && P.canClimb ? ladderAt(env, p[0], p[1], p[2], r.h) : null;
  if (r.ladder && (!lad || lad !== r.ladder)) r.ladder = null;
  if (!r.ladder && lad && r.ladderOff <= 0) {
    // (get on by moving towards it)
    const into = has ? -(wx * lad.n[0] + wz * lad.n[1]) : 0;
    if (into > 0.3 && !(r.ground && my < 0)) { r.ladder = lad; ev.ladder = true; r.slide = 0; r.h = P.H; }
  }
  if (r.ladder) {
    const L = r.ladder;
    // forward (towards the wall) climbs, back goes down; jump lets go, away from the wall
    const into = has ? -(wx * L.n[0] + wz * L.n[1]) : 0;
    const climb = my !== 0 ? Math.sign(my) * Math.max(Math.abs(into), 0.5) : 0;
    v[1] = climb * P.ladder;
    // sideways along the ladder a little
    const sx = -L.n[1], sz = L.n[0], side = has ? (wx * sx + wz * sz) : 0;
    v[0] = sx * side * 2 - L.n[0] * 0.6; v[2] = sz * side * 2 - L.n[1] * 0.6;
    if (inp.jumpPress) { r.ladder = null; r.ladderOff = 0.35; v[0] = L.n[0] * 4; v[2] = L.n[1] * 4; v[1] = 4.5; ev.jump = true; }
    else if (p[1] > L.y1 - 0.6 && climb > 0) {
      // the top: step off onto the ledge behind it
      r.ladder = null; r.ladderOff = 0.5;
      v[1] = 4.2; v[0] = -L.n[0] * 3.5; v[2] = -L.n[1] * 3.5;
    }
    move(r, env, dt, ev, P, 0, 0);
    if (r.ground && my <= 0 && r.ladder) r.ladder = null;
    return ev;
  }

  // ---- on the ground / in the air ----
  let hs = hyp(v[0], v[2]);
  if (r.ground) {
    // the slide
    if (r.slide <= 0 && P.canSlide && r.slideBuf < 0.12 && r.slideCool <= 0 && hs > 4 && !lock) {
      r.slide = P.slideTime; r.slideBuf = 9; r.h = P.slideH;
      r.slideDir = [v[0] / hs, v[2] / hs];
      r.over = Math.min(P.hopMax, Math.max(hs, P.speed + P.slideBoost));
      ev.slide = true;
    }
    if (r.slide > 0) {
      r.slide -= dt;
      // steer a little towards where you are pushing
      if (has) {
        const a = Math.atan2(r.slideDir[1], r.slideDir[0]), b = Math.atan2(wz, wx);
        let d = b - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        const turn = Math.max(-1.6 * dt, Math.min(1.6 * dt, d)), na = a + turn;
        r.slideDir = [Math.cos(na), Math.sin(na)];
      }
      r.over = Math.max(P.slideMin, r.over - 7 * dt);
      v[0] = r.slideDir[0] * r.over; v[2] = r.slideDir[1] * r.over;
      if (r.slide <= 0) {
        // stand up only where there is room; under something low keep sliding (slowly)
        if (free(env, p[0], p[1], p[2], P.H)) { r.h = P.H; r.slideCool = P.slideCool; r.over = Math.max(P.speed, r.over); }
        else { r.slide = 0.05; r.over = Math.max(P.slideMin, r.over); }
      }
    } else {
      // extra speed (from hops, a slide) bleeds away once you stay on the ground
      if (r.t - r.landAt > P.hopGrace) r.over = Math.max(P.speed, r.over - P.bleed * dt);
      const top = Math.max(P.speed, r.over);
      const tx = has ? wx * top : 0, tz = has ? wz * top : 0;
      const ax = tx - v[0], az = tz - v[2], al = hyp(ax, az);
      const a = (has ? P.accel : P.stop) * dt;
      if (al <= a) { v[0] = tx; v[2] = tz; } else { v[0] += ax / al * a; v[2] += az / al * a; }
    }
    // the jump (a fresh press up to 0.12 s early is remembered; holding it hops again, without the gain)
    const fresh = r.jumpBuf < 0.12, held = inp.jump && !lock;
    if ((fresh || held) && !lock && (r.slide <= 0 || free(env, p[0], p[1], p[2], P.H))) {
      hs = hyp(v[0], v[2]);
      if (r.slide > 0) { r.slide = 0; r.h = P.H; r.slideCool = P.slideCool; }
      const sinceLand = r.t - r.landAt;
      let sp = hs;
      if (fresh && sinceLand < P.hopWin && hs > P.speed * 0.85 && P.hopGain > 0) { sp = Math.min(P.hopMax, Math.max(hs, r.over) + P.hopGain); ev.hop = true; }
      else sp = Math.max(hs, Math.min(r.over, hs + 0.01));
      if (hs > 0.01) { v[0] *= sp / hs; v[2] *= sp / hs; }
      r.over = Math.max(P.speed, sp);
      v[1] = P.jumpV; r.ground = false; r.jumpBuf = 9;
      ev.jump = true;
    }
  } else {
    // in the air: gravity, a little control (it can turn you, never speed you up)
    if (r.slide > 0 && free(env, p[0], p[1], p[2], P.H)) { r.slide = 0; r.h = P.H; }
    v[1] -= P.gravity * dt;
    if (has) {
      const before = hyp(v[0], v[2]);
      v[0] += wx * P.air * dt; v[2] += wz * P.air * dt;
      const after = hyp(v[0], v[2]), cap = Math.max(before, P.speed * 0.55);
      if (after > cap) { v[0] *= cap / after; v[2] *= cap / after; }
    }
  }

  // zones: carried along (conveyor, fans, the turntable), thrown (launch pads), pushed
  let cx = 0, cz = 0;
  const z = env.zone ? env.zone(r) : null;
  if (z) {
    if (z.lx != null) { v[0] = z.lx; v[1] = z.ly; v[2] = z.lz; r.ground = false; r.over = hyp(z.lx, z.lz); ev.launch = true; }
    if (z.cx) cx = z.cx;
    if (z.cz) cz = z.cz;
  }
  const wasGround = r.ground;
  const vyBefore = v[1];
  move(r, env, dt, ev, P, cx, cz);
  if (r.ground && !wasGround) { r.landAt = r.t; ev.land = -vyBefore; }

  // ---- climbing a ledge: in the air, pushing forward into something with a top within reach ----
  if (P.canClimb && !r.ground && !r.climb && my > 0.3 && r.blocked && v[1] < 6 && v[1] > -4) tryClimb(r, env, P, fx, fz, ev);

  // ---- other runners: solid, but you can only block yourself, never shove them ----
  if (env.others && env.others.length) bump(r, env, dt, ev, P, ox, oz);
  if (p[1] < -40) r.fall = 1;
  return ev;
}

function ladderAt(env, x, y, z, h) {
  const R = RUN.R + 0.08;
  env.col.query(x - R, z - R, x + R, z + R, tmp);
  for (const b of tmp) if (b.lad && overlap(b, x - R, y, z - R, x + R, y + h, z + R)) return b;
  return null;
}

// Move by (v + carried) × dt, one axis at a time, in small pieces; steps up small edges, lands on floors.
function move(r, env, dt, ev, P, cx, cz) {
  const p = r.p, v = r.v, R = P.R;
  const dx = (v[0] + cx) * dt, dy = v[1] * dt, dz = (v[2] + cz) * dt;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) / 0.2));
  const wasGround = r.ground;
  r.blocked = false;
  let landed = false, hitHead = false;
  const list = [];
  for (let s = 0; s < n; s++) {
    // horizontal
    for (const ax of [0, 2]) {
      const d = (ax === 0 ? dx : dz) / n;
      if (!d) continue;
      p[ax] += d;
      solidsNear(env, p[0] - R, p[2] - R, p[0] + R, p[2] + R, list);
      for (const b of list) {
        if (!overlap(b, p[0] - R, p[1], p[2] - R, p[0] + R, p[1] + r.h, p[2] + R)) continue;
        // a small edge: step up on to it (on the ground, or just off it)
        const rise = b.y1 - p[1];
        if (rise > 0 && rise <= P.step && (r.ground || wasGround || v[1] <= 0) && free(env, p[0], b.y1 + EPS, p[2], r.h, R)) { p[1] = b.y1 + EPS; r.ground = true; continue; }
        if (d > 0) p[ax] = (ax === 0 ? b.x0 : b.z0) - R - EPS;
        else p[ax] = (ax === 0 ? b.x1 : b.z1) + R + EPS;
        if (ax === 0) v[0] = 0; else v[2] = 0;
        r.blocked = true;
      }
    }
    // vertical
    const d = dy / n;
    if (d) {
      p[1] += d;
      solidsNear(env, p[0] - R, p[2] - R, p[0] + R, p[2] + R, list);
      for (const b of list) {
        if (!overlap(b, p[0] - R, p[1], p[2] - R, p[0] + R, p[1] + r.h, p[2] + R)) continue;
        if (d < 0) { p[1] = b.y1 + EPS; landed = true; }
        else { p[1] = b.y0 - r.h - EPS; hitHead = true; }
      }
    }
  }
  if (hitHead && v[1] > 0) v[1] = 0;
  if (landed) { v[1] = 0; r.ground = true; return; }
  if (v[1] > 0.01) { r.ground = false; return; }
  // still on something? (and walking down small steps: keep to the floor)
  const f = floorBelow(env, p[0], p[1], p[2], wasGround && v[1] <= 0 ? P.step : 0.03, R * 0.9);
  if (f != null) { p[1] = f + EPS; v[1] = 0; r.ground = true; }
  else r.ground = false;
}

// something solid moved into you: out the shortest way (sideways; up if it is a low edge under you)
function depenetrate(r, env) {
  if (!env.dyn || !env.dyn.length) return;
  const p = r.p, R = (env.P || RUN).R;
  for (const b of env.dyn) {
    if (!(b.m & env.mask) || !overlap(b, p[0] - R, p[1], p[2] - R, p[0] + R, p[1] + r.h, p[2] + R)) continue;
    const opts = [
      [b.x0 - R - p[0] - EPS, 0], [b.x1 + R - p[0] + EPS, 0],
      [b.z0 - R - p[2] - EPS, 2], [b.z1 + R - p[2] + EPS, 2],
    ];
    if (b.y1 - p[1] < 0.6) opts.push([b.y1 - p[1] + EPS, 1]);
    let best = null;
    for (const o of opts) if (!best || Math.abs(o[0]) < Math.abs(best[0])) best = o;
    // (a moving box: out along the way it is going, if it says)
    if (b.push) best = b.push[0] ? [b.push[0] > 0 ? b.x1 + R - p[0] + EPS : b.x0 - R - p[0] - EPS, 0] : [b.push[1] > 0 ? b.z1 + R - p[2] + EPS : b.z0 - R - p[2] - EPS, 2];
    p[best[1]] += best[0];
  }
}

function tryClimb(r, env, P, fx, fz, ev) {
  const p = r.p, R = P.R;
  const qx = p[0] + fx * (R + 0.3), qz = p[2] + fz * (R + 0.3), w = R * 0.5;
  solidsNear(env, qx - w, qz - w, qx + w, qz + w, near);
  let top = null;
  for (const b of near) {
    if (!(b.x0 < qx + w && b.x1 > qx - w && b.z0 < qz + w && b.z1 > qz - w)) continue;
    const rise = b.y1 - p[1];
    if (rise >= P.climbLow && rise <= P.climbHigh && (top == null || b.y1 > top)) top = b.y1;
  }
  if (top == null) return;
  // room on top for you, and nothing above the ledge on the way up
  const tx = p[0] + fx * (R + 0.45), tz = p[2] + fz * (R + 0.45);
  if (!free(env, tx, top + 0.01, tz, P.H, R) || !free(env, p[0], top + 0.01, p[2], Math.min(P.H, 0.6), R)) return;
  r.climb = { t: 0, from: [...p], to: [tx, top + 0.01, tz], dir: [fx, fz] };
  r.slide = 0; r.h = P.H; r.v = [0, 0, 0];
  ev.climb = true;
}

// other runners are solid to you: walking into one stops you (and slows you a little); one that walked into you
// moves you aside gently, but never off an edge (so nobody can shove anyone into a trap)
function bump(r, env, dt, ev, P, ox, oz) {
  const p = r.p, D = P.R * 2;
  for (const o of env.others) {
    if (Math.abs(o[1] - p[1]) > 1.6) continue;
    const ex = p[0] - o[0], ez = p[2] - o[2], d = hyp(ex, ez);
    if (d >= D || d < 1e-6) continue;
    const nx = ex / d, nz = ez / d;
    const d0 = hyp(ox - o[0], oz - o[2]);
    if (d < d0 - 1e-5) {
      // I moved towards them: back along that line (no further than where I was)
      const back = Math.min(D - d, d0 - d);
      p[0] += nx * back; p[2] += nz * back;
      const into = -(r.v[0] * nx + r.v[2] * nz);
      if (into > 0) { r.v[0] += nx * into * 0.7; r.v[2] += nz * into * 0.7; r.v[0] *= 0.85; r.v[2] *= 0.85; ev.bump = true; }
    } else {
      // they moved into me: step aside slowly, only where there is floor and room
      const s = Math.min(D - d, 1.2 * dt), x = p[0] + nx * s, z = p[2] + nz * s;
      if ((!r.ground || floorBelow(env, x, p[1], z, 0.3) != null) && free(env, x, p[1], z, r.h)) { p[0] = x; p[2] = z; }
    }
  }
}

// ---------- the autopilot (bot runners and check_deathrun.mjs) ----------
// route: [{ x, y, z, a: 'jump' | 'slide' | 'ladder' | undefined, r (reach, m), wait(t) → true = stop here for now }]
export class Pilot {
  constructor(route, o = {}) {
    this.route = route; this.i = 0; this.o = o;
    this.err = o.err || 0;               // aim wobble (bots)
    this.stuck = 0; this.lastD = 1e9;
    this.seed = o.seed || 1;
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  reset(i = 0) { this.i = i; this.stuck = 0; }
  done() { return this.i >= this.route.length; }
  // the input for this step
  input(r, t, dt) {
    const out = { mx: 0, my: 0, yaw: r.yaw, pitch: 0, jump: false, jumpPress: false, slidePress: false };
    if (this.done()) return out;
    const p = r.p;
    let n = this.route[this.i];
    let dx = n.x - p[0], dz = n.z - p[2], d = hyp(dx, dz);
    const reach = n.r || 0.75;
    const yOk = n.y == null || Math.abs(p[1] - n.y) < 1.3 || n.a === 'ladder';
    if (d < reach && yOk && !(n.wait && n.wait(t, r))) {
      // (a jump or slide asked for while in the air happens as soon as you land)
      if (n.a === 'jump') this.want = ['jump', t];
      if (n.a === 'slide') this.want = ['slide', t];
      this.i++;
      this.stuck = 0; this.lastD = 1e9;
      if (this.want && r.ground) { if (this.want[0] === 'jump') out.jumpPress = true; else out.slidePress = true; this.want = null; }
      if (this.done()) return out;
      n = this.route[this.i];
      dx = n.x - p[0]; dz = n.z - p[2]; d = hyp(dx, dz);
    }
    if (n.wait && d < (n.r || 0.75) + 0.3 && n.wait(t, r)) { out.yaw = Math.atan2(-dx, -dz); return out; }
    out.yaw = Math.atan2(-dx, -dz) + (this.err ? (this.rnd() - 0.5) * this.err : 0);
    out.my = 1;
    if (this.want && r.ground) { if (this.want[0] === 'jump') out.jumpPress = true; else out.slidePress = true; this.want = null; }
    if (this.want && t - this.want[1] > 0.6) this.want = null;
    // (not getting any closer for a while: a jump or a slide usually gets past whatever is in the way)
    if (d < this.lastD - 0.02) { this.lastD = d; this.stuck = 0; } else this.stuck += dt;
    if (this.stuck > 0.6 && r.ground) { this.tries = (this.tries || 0) + 1; if (this.tries % 2) out.jumpPress = true; else out.slidePress = true; this.stuck = 0; }
    return out;
  }
}
