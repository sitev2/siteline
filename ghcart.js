// Green Hills: golf carts (owner's request, v5.4). A few of them stand parked beside houses here and there across the
// hills (`plan.carts`, ghmap.js: few and far apart, never near the start). Each seats two: the first one in drives, the
// second rides beside them. They go on the roads (fastest) and over the grass (slower), not up very steep banks, not
// through fences or houses. Each has fuel for 2 minutes of driving (`CART.fuel` s of the accelerator held down), and an
// empty one only rolls to a stop. No three.js here: the host (server.js), the home server, the checks and the
// screens (ghcartview.js) all use these.
//
// A cart's frame: yaw like a player's (forward = (−sin yaw, −cos yaw), right = (cos yaw, −sin yaw)); u = to its right,
// w = forwards from its middle. The driver sits on the left.

import { GH } from './ghmap.js';

export const CART = {
  fuel: 120,               // seconds of driving with the accelerator down (2 minutes, owner's number)
  len: 2.5, wid: 1.3,      // the body
  r: 0.62, off: 0.72,      // collision: three circles along it (its middle and ± off along it)
  road: 10, grass: 7.2,    // top speeds forwards (m/s): on a road, on the grass
  back: 3.5,               // top speed in reverse
  acc: 3.4, brake: 9, coast: 1.5,
  steer: 0.6, base: 1.65,  // the front wheels' widest angle (less at speed), the wheelbase
  climb: 0.45,             // the highest step its wheels get up (a kerb, not a fence)
  reach: 2.4,              // how near its middle you have to be to get in
  seats: [{ u: -0.3, w: -0.2 }, { u: 0.3, w: -0.2 }],      // 0 = the driver (left), 1 = the passenger
  seatY: 0.62,             // the seat's top over the ground
  eye: 1.3,                // a seated player's eyes over the ground
};

// the owner's joke: a player called FDD (any capitals) who takes the wheel has a 1 in 10 chance that the cart blows up
// the moment they put their foot down (server.js cartBoom). By day they are back on their feet beside the wreck after
// `back` s; the wreck can't be used again.
export const CART_BOOM = { name: 'fdd', chance: 0.1, back: 6 };
export const isCartJinx = (name) => String(name || '').trim().toLowerCase() === CART_BOOM.name;

export const cartFwd = (yaw) => ({ x: -Math.sin(yaw), z: -Math.cos(yaw) });
// a point of the cart's frame in the world
export function cartPoint(c, u, w) {
  const s = Math.sin(c.yaw), k = Math.cos(c.yaw);
  return { x: c.x + k * u - s * w, z: c.z - s * u - k * w };
}
// where a seat is (the seated player's feet: on the ground, under the seat)
export function seatPos(c, seat) {
  const S = CART.seats[seat] || CART.seats[0], p = cartPoint(c, S.u, S.w);
  return { x: p.x, y: c.y, z: p.z };
}

// is the cart standing here (its middle at x, z, turned yaw, on ground at height y) in anything?
export function cartBlocked(world, x, z, yaw, y) {
  const f = cartFwd(yaw), W = world.width || GH.W, D = world.depth || GH.D;
  for (const k of [0, 1, -1]) {
    const cx = x + f.x * CART.off * k, cz = z + f.z * CART.off * k;
    if (cx < CART.r + 1 || cz < CART.r + 1 || cx > W - CART.r - 1 || cz > D - CART.r - 1) return true;
    if (world.blocked(cx, cz, CART.r, y, CART.climb, 1.9)) return true;
  }
  return false;
}
// the ground under its middle
export const cartGround = (world, x, z, y) => world.groundAt(x, z, CART.r * 0.6, y, CART.climb);

// is this point on a road (with its shoulder)?
export function onRoad(plan, x, z) { return plan.roadNear(x, z).d < GH.roadW / 2 + 0.4; }

// one step of driving. c = { x, y, z, yaw, v, fuel }; inp = { thr: −1 … 1 (W / S), steer: −1 … 1 (A / D) }.
// Returns { bump } (how hard it hit something, m/s; 0 = nothing). Fuel goes down while the accelerator is down
// (forwards or in reverse); with none left the pedal does nothing and it rolls to a stop.
export function cartStep(world, plan, c, inp, dt) {
  const top = onRoad(plan, c.x, c.z) ? CART.road : CART.grass;
  const thr = Math.max(-1, Math.min(1, inp.thr || 0)), steer = Math.max(-1, Math.min(1, inp.steer || 0));
  const gas = c.fuel > 0;
  // W: forwards (or brakes while going backwards); S: brakes, then reverses
  const braking = (thr > 0.05 && c.v < -0.2) || (thr < -0.05 && c.v > 0.2);
  let a = 0, pedal = false;
  if (braking) a = thr > 0 ? CART.brake : -CART.brake;
  else if (thr > 0.05 && gas) { pedal = true; a = c.v < top * thr ? CART.acc : 0; }
  else if (thr < -0.05 && gas) { pedal = true; a = c.v > -CART.back * -thr ? -CART.acc : 0; }
  if (pedal) c.fuel = Math.max(0, c.fuel - dt);
  // the hills: a slope pulls it back a little (less than a real one: it's a game)
  const f = cartFwd(c.yaw);
  const gF = world.ground ? world.ground(c.x + f.x, c.z + f.z) : c.y, gB = world.ground ? world.ground(c.x - f.x, c.z - f.z) : c.y;
  let v = c.v + a * dt - 9.8 * (gF - gB) / 2 * 0.45 * dt;
  // nothing pressed (or no fuel): it rolls to a stop, and stays put on a gentle slope
  if (!pedal && !braking) { const drop = CART.coast * dt; v = Math.abs(v) <= drop ? 0 : v - Math.sign(v) * drop; }
  // (braking never carries it through 0 into reverse in one step)
  if (braking && Math.sign(v) !== Math.sign(c.v)) v = 0;
  // (the pedal never takes it past its top speed)
  if (pedal && thr > 0 && c.v <= top * thr) v = Math.min(v, top * thr);
  if (pedal && thr < 0 && c.v >= -CART.back * -thr) v = Math.max(v, -CART.back * -thr);
  // too fast for the grass (off the road at speed): it slows down to the grass's top speed
  if (v > top && c.v > top) v = Math.max(top, Math.min(v, c.v - CART.coast * 2.5 * dt));
  c.v = Math.max(-CART.back - 1, Math.min(CART.road + 1, v));
  // steering: a bicycle's turn, the wheels turning less the faster it goes
  const ang = steer * CART.steer / (1 + Math.abs(c.v) / 6);
  const turn = -c.v * Math.tan(ang) / CART.base * dt;
  // moving in short steps; into something: slide along it if it can, else it stops with a bump
  let bump = 0;
  const dist = c.v * dt, n = Math.max(1, Math.ceil(Math.abs(dist) / 0.2));
  for (let i = 0; i < n; i++) {
    const yaw = c.yaw + turn / n, F = cartFwd(yaw), d = dist / n;
    const nx = c.x + F.x * d, nz = c.z + F.z * d;
    if (!cartBlocked(world, nx, nz, yaw, c.y)) { c.x = nx; c.z = nz; c.yaw = yaw; }
    else if (!cartBlocked(world, nx, c.z, c.yaw, c.y)) { c.x = nx; c.v *= 0.97; }
    else if (!cartBlocked(world, c.x, nz, c.yaw, c.y)) { c.z = nz; c.v *= 0.97; }
    else { bump = Math.abs(c.v); c.v = -c.v * 0.2; break; }
    c.y = cartGround(world, c.x, c.z, c.y);
  }
  if (dist === 0 && turn !== 0 && !cartBlocked(world, c.x, c.z, c.yaw + turn, c.y)) c.yaw += turn;
  c.yaw = Math.atan2(Math.sin(c.yaw), Math.cos(c.yaw));
  return { bump };
}

// where someone getting out of a seat stands: beside their seat, else the other side, behind, in front; null if
// it is boxed in on every side (they stay where they are); far = that much further out
export function exitSpot(world, c, seat, far = 0) {
  const side = seat === 1 ? 1 : -1, a = 1.35 + far, b = 2.05 + far;
  for (const [u, w] of [[side * a, 0], [-side * a, 0], [side * a, 0.7], [side * a, -0.7], [0, -b], [0, b]]) {
    const p = cartPoint(c, u, w), y = world.groundAt(p.x, p.z, 0.36, c.y + 0.3);
    if (world.blocked(p.x, p.z, 0.36, y)) continue;
    // (and nothing between the cart's side and there: never out on the far side of a fence)
    const L = Math.hypot(u, w), e = Math.abs(u) > 0 ? CART.wid / 2 : CART.len / 2;
    let clear = true;
    for (let d = e; d < L && clear; d += 0.25) { const q = cartPoint(c, u * d / L, w * d / L); clear = !world.blocked(q.x, q.z, 0.2, world.groundAt(q.x, q.z, 0.2, c.y + 0.3)); }
    if (clear) return { x: p.x, y, z: p.z };
  }
  return null;
}

// a player walking into a cart is pushed back out of it (the carts aren't in the World's grid: they move)
export function pushOutOfCart(c, pos, r = 0.36) {
  const s = Math.sin(c.yaw), k = Math.cos(c.yaw), dx = pos.x - c.x, dz = pos.z - c.z;
  const u = dx * k - dz * s, w = -dx * s - dz * k;
  const hu = CART.wid / 2 + r, hw = CART.len / 2 + r;
  if (Math.abs(u) >= hu || Math.abs(w) >= hw || pos.y > c.y + 1.9 || pos.y < c.y - 1) return false;
  const pu = hu - Math.abs(u), pw = hw - Math.abs(w);
  let nu = u, nw = w;
  if (pu < pw) nu = Math.sign(u || 1) * hu; else nw = Math.sign(w || 1) * hw;
  const p = cartPoint(c, nu, nw);
  pos.x = p.x; pos.z = p.z;
  return true;
}
