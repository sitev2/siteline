// Carts vs Drones: the road, the golf carts' driving and the drones' blasts. No three.js here: the host (cdhost.js, in
// the host's browser and on the home server), every player's screen (cdclient.js) and the checks (check_cartdrones.mjs)
// all use the same sums.
//
// The road is a smooth line through the map's control points, resampled every ROAD_STEP metres: pts[i] = [x, z],
// s[i] = metres along it, y[i] = its height (set by the map). A cart's frame: yaw like a player's (forward =
// (−sin yaw, −cos yaw), right = (cos yaw, −sin yaw)).

export const ROAD_STEP = 2;

// The carts (owner's brief: golf carts "with boosted speed"): much quicker than Green Hills' carts, a boost on top.
export const CD_CART = {
  road: 15, grass: 9.5,          // top speeds forwards (m/s) on the road and on the grass
  boost: 24, boostGrass: 13,     // with the boost held down
  back: 5,                       // top speed in reverse
  acc: 7, boostAcc: 13, brake: 16, coast: 2.2, grassDrag: 1.2,
  steer: 0.6, base: 1.65,        // the front wheels' widest angle (less at speed), the wheelbase
  tank: 1,                       // the boost meter: full = 1
  burn: 0.25,                    // used a second while boosting (4 s from full)
  fill: 0.085,                   // back a second while not boosting (~12 s from empty)
  minBoost: 0.12,                // the least it takes to start boosting
  r: 0.85, off: 0.75,            // collision: two circles along it (± off from its middle)
  hp: 100,
};

// The drones' blast (kamikaze: one drone, one blast). Damage to a cart by how close the blast is to its body.
export const BLAST = {
  direct: 1.2,                   // m: this close (or touching it) = the cart is wrecked at once
  radius: 6.5,                   // m: no damage past this
  max: 75, min: 8,               // damage just outside `direct`, and at the edge
  touch: 0.45,                   // m: a drone this close to a cart's body has hit it (it goes off)
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// ---------- the road ----------
// a centripetal Catmull-Rom line through ctrl ([[x, z], …]), resampled every ROAD_STEP m
export function buildRoad(ctrl, w = 9) {
  const dense = [];
  const P = [ctrl[0].map((v, k) => v * 2 - ctrl[1][k]), ...ctrl, ctrl[ctrl.length - 1].map((v, k) => v * 2 - ctrl[ctrl.length - 2][k])];
  for (let i = 1; i < P.length - 2; i++) {
    const p0 = P[i - 1], p1 = P[i], p2 = P[i + 1], p3 = P[i + 2];
    const t01 = Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]), 0.5) || 1e-3;
    const t12 = Math.pow(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), 0.5) || 1e-3;
    const t23 = Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]), 0.5) || 1e-3;
    const m1 = [0, 1].map(k => (p2[k] - p1[k] + t12 * ((p1[k] - p0[k]) / t01 - (p2[k] - p0[k]) / (t01 + t12)))),
      m2 = [0, 1].map(k => (p2[k] - p1[k] + t12 * ((p3[k] - p2[k]) / t23 - (p3[k] - p1[k]) / (t12 + t23))));
    const n = Math.max(4, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 0.5));
    for (let j = 0; j < n; j++) {
      const t = j / n, t2 = t * t, t3 = t2 * t;
      const a = 2 * t3 - 3 * t2 + 1, b = t3 - 2 * t2 + t, c = -2 * t3 + 3 * t2, d = t3 - t2;
      dense.push([a * p1[0] + b * m1[0] + c * p2[0] + d * m2[0], a * p1[1] + b * m1[1] + c * p2[1] + d * m2[1]]);
    }
  }
  dense.push([...ctrl[ctrl.length - 1]]);
  // even steps along it
  const pts = [dense[0]], s = [0];
  let acc = 0, prev = dense[0], next = ROAD_STEP;
  for (let i = 1; i < dense.length; i++) {
    const q = dense[i], l = Math.hypot(q[0] - prev[0], q[1] - prev[1]);
    while (acc + l >= next) {
      const t = (next - acc) / l;
      pts.push([prev[0] + (q[0] - prev[0]) * t, prev[1] + (q[1] - prev[1]) * t]); s.push(next);
      next += ROAD_STEP;
    }
    acc += l; prev = q;
  }
  const road = { pts, s, w, L: s[s.length - 1], y: new Float32Array(pts.length), dir: [] };
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    road.dir.push([(b[0] - a[0]) / l, (b[1] - a[1]) / l]);
  }
  return road;
}
// a grid of road pieces near each 16 m square (for nearest-point questions far from the hint); range: how far from the
// road a question gets an answer (further: null)
export function indexRoad(road, range = 60) {
  const B = 16, xs = road.pts.map(p => p[0]), zs = road.pts.map(p => p[1]);
  const x0 = Math.min(...xs) - range, z0 = Math.min(...zs) - range;
  const nx = Math.ceil((Math.max(...xs) + range - x0) / B) + 1, nz = Math.ceil((Math.max(...zs) + range - z0) / B) + 1;
  const cells = new Array(nx * nz);
  for (let i = 0; i < road.pts.length - 1; i++) {
    const a = road.pts[i], b = road.pts[i + 1];
    const ix0 = Math.floor((Math.min(a[0], b[0]) - range - x0) / B), ix1 = Math.floor((Math.max(a[0], b[0]) + range - x0) / B);
    const iz0 = Math.floor((Math.min(a[1], b[1]) - range - z0) / B), iz1 = Math.floor((Math.max(a[1], b[1]) + range - z0) / B);
    for (let z = Math.max(0, iz0); z <= Math.min(nz - 1, iz1); z++) for (let x = Math.max(0, ix0); x <= Math.min(nx - 1, ix1); x++) (cells[z * nx + x] ||= []).push(i);
  }
  road.idx = { B, x0, z0, nx, nz, cells, range };
  return road;
}
// the nearest point of the road to (x, z): { i (piece), s (m along), d (signed: + = right of the way), y, dx, dz (the way) }.
// hint / win: only look within win metres along the road of hint (a cart's last known place: never jumps to another
// stretch of road passing near). Without either: the whole road (through the index when there is one); null = too far.
export function roadNear(road, x, z, hint = null, win = 80) {
  let list = null;
  if (hint == null && road.idx) {
    const I = road.idx, ix = Math.floor((x - I.x0) / I.B), iz = Math.floor((z - I.z0) / I.B);
    if (ix < 0 || iz < 0 || ix >= I.nx || iz >= I.nz) return null;
    list = I.cells[iz * I.nx + ix];
    if (!list) return null;
  }
  let best = null, bd = Infinity;
  const test = (i) => {
    const a = road.pts[i], b = road.pts[i + 1];
    const ex = b[0] - a[0], ez = b[1] - a[1], l2 = ex * ex + ez * ez || 1;
    const t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / l2, 0, 1);
    const px = a[0] + ex * t, pz = a[1] + ez * t, d2 = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d2 < bd) { bd = d2; best = { i, t, px, pz }; }
  };
  if (list) for (const i of list) test(i);
  else {
    const n = road.pts.length - 1;
    const i0 = hint == null ? 0 : Math.max(0, Math.floor((hint - win) / ROAD_STEP)), i1 = hint == null ? n - 1 : Math.min(n - 1, Math.ceil((hint + win) / ROAD_STEP));
    for (let i = i0; i <= i1; i++) test(i);
  }
  if (!best) return null;
  const { i, t } = best, a = road.pts[i], b = road.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const dx = (b[0] - a[0]) / l, dz = (b[1] - a[1]) / l;
  // (right of the way = (−dz, dx) in this frame: x east, z south, a way (dx, dz))
  const d = (x - best.px) * -dz + (z - best.pz) * dx;
  return { i, s: road.s[i] + ROAD_STEP * t, d, y: road.y[i] + (road.y[i + 1] - road.y[i]) * t, dx, dz, px: best.px, pz: best.pz };
}
// the point s metres along the road (and its way)
export function roadAt(road, s) {
  s = clamp(s, 0, road.L);
  const i = Math.min(road.pts.length - 2, Math.floor(s / ROAD_STEP)), t = (s - road.s[i]) / ROAD_STEP;
  const a = road.pts[i], b = road.pts[i + 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, y: road.y[i] + (road.y[i + 1] - road.y[i]) * t, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l };
}
// a heading (yaw) along the road's way
export const yawOf = (dx, dz) => Math.atan2(-dx, -dz);

// ---------- the carts ----------
export function makeCart(x, y, z, yaw) {
  return { x, y, z, yaw, v: 0, steer: 0, boost: CD_CART.tank, boosting: false, s: 0, pitch: 0, roll: 0 };
}
// is a point on the road (with its shoulder)? (near: roadNear's answer, if it was asked already)
export function onRoad(road, x, z, near) { const n = near || roadNear(road, x, z); return !!n && Math.abs(n.d) < road.w / 2 + 0.6; }

// One step of driving. inp: { thr: -1…1 (forward / brake, then reverse), steer: -1…1 (+ = right), boost: bool, lock }.
// col: the map's collider (MapCollider: heightAt + contact), road: the map's road. Returns { bump: speed into a wall }.
export function cartStep(c, inp, dt, col, road) {
  const C = CD_CART, ev = {};
  const near = roadNear(road, c.x, c.z, c.s, 40) || roadNear(road, c.x, c.z);
  const paved = !!near && Math.abs(near.d) < road.w / 2 + 0.6;
  if (near) c.s = near.s;
  // the boost meter
  const thr = inp.lock ? 0 : clamp(inp.thr || 0, -1, 1);
  const want = !!inp.boost && !inp.lock && thr > -0.1 && (c.boosting ? c.boost > 0 : c.boost > C.minBoost);
  c.boosting = want;
  c.boost = clamp(c.boost + (want ? -C.burn : C.fill) * dt, 0, C.tank);
  // speed along the way it faces
  const top = want ? (paved ? C.boost : C.boostGrass) : (paved ? C.road : C.grass);
  const acc = want ? C.boostAcc : C.acc;
  if (want) c.v += acc * (1 - Math.max(0, c.v) / top) * dt;
  else if (thr > 0.02) {
    if (c.v < 0) c.v = Math.min(0, c.v + C.brake * thr * dt);
    else if (c.v < top * thr) c.v = Math.min(top * thr, c.v + acc * thr * (1 - c.v / (top + 4)) * dt + 0.02 * dt);
    else c.v = Math.max(top * thr, c.v - C.coast * 2 * dt);
  } else if (thr < -0.02) {
    if (c.v > 0.3) c.v = Math.max(0, c.v + C.brake * thr * dt);
    else c.v = Math.max(-C.back, c.v + C.acc * 0.6 * thr * dt);
  } else c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), C.coast * dt);
  if (c.v > top) c.v = Math.max(top, c.v - (paved ? 6 : 9) * dt);          // (off the boost / onto the grass: slows to the new top)
  if (!paved) c.v -= Math.sign(c.v) * Math.min(Math.abs(c.v), C.grassDrag * dt * 0.5);
  // the hill: downhill speeds it up a little, uphill slows it
  const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
  const h0 = col.heightAt(c.x, c.z), slope = (col.heightAt(c.x + fx * 1.2, c.z + fz * 1.2) - col.heightAt(c.x - fx * 1.2, c.z - fz * 1.2)) / 2.4;
  c.v -= 9.81 * clamp(slope, -0.5, 0.5) * 0.45 * dt;
  // steering: less lock the faster it goes (a quick cart that still turns at speed)
  const sIn = inp.lock ? 0 : clamp(inp.steer || 0, -1, 1);
  c.steer += (sIn - c.steer) * (1 - Math.exp(-dt / 0.08));
  const lock = C.steer / (1 + Math.abs(c.v) / 12);
  c.yaw -= (c.v / C.base) * Math.tan(c.steer * lock) * dt;
  if (c.yaw > Math.PI) c.yaw -= Math.PI * 2; else if (c.yaw < -Math.PI) c.yaw += Math.PI * 2;
  // move, then push out of anything solid (two circles along it), losing the speed into it
  const nx = -Math.sin(c.yaw), nz = -Math.cos(c.yaw);
  c.x += nx * c.v * dt; c.z += nz * c.v * dt;
  for (let it = 0; it < 3; it++) {
    let hit = false;
    for (const k of [1, -1]) {
      const px = c.x + nx * C.off * k, pz = c.z + nz * C.off * k, py = col.heightAt(px, pz) + 1.05;
      const ct = col.contact(px, py, pz, C.r);
      if (!ct || ct.water || !ct.n) continue;
      const hx = ct.n[0], hz = ct.n[2], hl = Math.hypot(hx, hz);
      if (hl < 0.3) continue;                    // (something under or over it: not a wall)
      c.x += (hx / hl) * ct.d; c.z += (hz / hl) * ct.d;
      const vn = (nx * c.v) * (hx / hl) + (nz * c.v) * (hz / hl);
      if (vn < 0) { ev.bump = Math.max(ev.bump || 0, -vn); c.v *= Math.max(0.15, 1 - (-vn / Math.max(1, Math.abs(c.v))) * 0.9); }
      hit = true;
    }
    if (!hit) break;
  }
  // on the ground, leaning with it
  c.y = col.heightAt(c.x, c.z);
  const rx = Math.cos(c.yaw), rz = -Math.sin(c.yaw);
  c.pitch = Math.atan2(col.heightAt(c.x + nx * 1, c.z + nz * 1) - col.heightAt(c.x - nx * 1, c.z - nz * 1), 2);
  c.roll = Math.atan2(col.heightAt(c.x + rx * 0.6, c.z + rz * 0.6) - col.heightAt(c.x - rx * 0.6, c.z - rz * 0.6), 1.2);
  void h0;
  return ev;
}

// ---------- the blast ----------
// how far a point is from a cart's body (a box ~1.3 m wide, 2.5 m long, 2 m tall, standing on the ground)
export function cartDist(c, x, y, z) {
  const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
  const dx = x - c.x, dz = z - c.z;
  const along = dx * fx + dz * fz, across = dx * -fz + dz * fx;
  const ox = Math.max(0, Math.abs(along) - 1.25), oz = Math.max(0, Math.abs(across) - 0.65);
  const oy = Math.max(0, Math.max(c.y + 0.25 - y, y - (c.y + 2.0)));
  return Math.hypot(ox, oz, oy);
}
// the damage a blast does to a cart dist metres from its body
export function blastDamage(dist) {
  const B = BLAST;
  if (dist <= B.direct) return CD_CART.hp;
  if (dist >= B.radius) return 0;
  return Math.round(B.max - (B.max - B.min) * sstep(B.direct, B.radius, dist));
}
