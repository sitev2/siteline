// Green Hills' golf carts (ghcart.js; v5.4) — checks with no graphics:
//   the map: a few carts (5–8), far apart, none near the start, the same on every difficulty, each parked clear of
//   houses, fences and roads, on the ground;
//   driving (the real cartStep on the real collision): from every parking spot an autopilot gets onto a road; the
//   top speed on a road and on the grass; S brakes then reverses; it can't drive into a house or through a fence (it
//   stops with a bump, outside); 2 minutes of the accelerator empties the tank, then the pedal does nothing and it
//   rolls to a stop; it stays put on a gentle slope;
//   the host (server.js, pretend players): E in reach gets in (the first drives, the second sits beside them, a third
//   is turned away), the driver's updates move the cart and both riders, a jump too far is not taken, the fuel goes
//   down only with the pedal down (and the host's count matches), E gets you out beside your seat, caught at night /
//   leaving frees the seat, a late joiner is told where the carts are and who sits in them, no closets or doors from
//   a cart, everyone is told where a moving cart is.
//   node check_carts.mjs
let simNow = 0;
let seed = 99;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { greenHillsMap, GH } = await import('./ghmap.js');
const { World } = await import('./world.js');
const { CART, cartStep, cartBlocked, onRoad, seatPos, exitSpot, pushOutOfCart } = await import('./ghcart.js');
const { Server } = await import('./server.js');
let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };
const T0 = Date.now();

// ---------- the map ----------
const world = new World(greenHillsMap('normal'));
const plan = world.def.gh, carts = plan.carts;
console.log(`carts: ${carts.length} at ${carts.map(c => `${Math.round(c.x)},${Math.round(c.z)}`).join(' · ')}`);
ok(carts.length >= 5 && carts.length <= 8, `there should be a few carts (5–8), not ${carts.length}`);
for (const lv of ['easy', 'hard']) ok(JSON.stringify(greenHillsMap(lv).gh.carts) === JSON.stringify(carts), `the carts differ on ${lv}`);
const start = plan.spawns[0];
for (const [i, c] of carts.entries()) {
  ok(!cartBlocked(world, c.x, c.z, c.yaw, c.y), `cart ${i} is parked inside something`);
  ok(Math.abs(world.groundAt(c.x, c.z, 0.3, c.y + 0.3) - c.y) < 0.05, `cart ${i} is not on the ground`);
  ok(Math.hypot(c.x - start.x, c.z - start.z) > 250, `cart ${i} is too near the start`);
  for (const [j, o] of carts.entries()) if (j > i) ok(Math.hypot(c.x - o.x, c.z - o.z) >= 300, `carts ${i} and ${j} are too close`);
  ok(!onRoad(plan, c.x, c.z), `cart ${i} is parked on a road`);
}

// ---------- driving ----------
const fresh = (c) => ({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, v: 0, fuel: CART.fuel });
// an autopilot: steer at a point, slow down when it has to turn hard; back up a little when stuck
function driveTo(c, tx, tz, secs, done) {
  let stuck = 0, back = 0;
  for (let t = 0; t < secs; t += 1 / 60) {
    if (done(c)) return t;
    const want = Math.atan2(-(tx - c.x), -(tz - c.z));
    let d = want - c.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
    const steer = Math.max(-1, Math.min(1, -d * 2.5));
    let thr = Math.abs(d) > 1.2 ? 0.35 : 1;
    if (back > 0) { back -= 1 / 60; thr = -1; }
    const r = cartStep(world, plan, c, { thr, steer: back > 0 ? -steer : steer }, 1 / 60);
    if (r.bump > 0 || Math.abs(c.v) < 0.05) stuck++; else stuck = 0;
    if (stuck > 40) { back = 1.2; stuck = 0; }
  }
  return -1;
}
for (const [i, c0] of carts.entries()) {
  // to the nearest point of the nearest road
  let best = null;
  for (const road of plan.roads) for (const p of road.pts) { const d = Math.hypot(p[0] - c0.x, p[1] - c0.z); if (!best || d < best.d) best = { d, x: p[0], z: p[1] }; }
  const c = fresh(c0);
  const t = driveTo(c, best.x, best.z, 60, k => onRoad(plan, k.x, k.z));
  ok(t >= 0, `cart ${i} could not be driven onto a road (${Math.round(best.d)} m away)`);
}
// top speeds: along the main road; on the grass
{
  const main = plan.roads.find(r => r.main), a = main.pts[400], b = main.pts[460];
  const c = { x: a[0], y: a[2], z: a[1], yaw: Math.atan2(-(b[0] - a[0]), -(b[1] - a[1])), v: 0, fuel: CART.fuel };
  c.y = world.groundAt(c.x, c.z, 0.3, c.y + 1);
  let top = 0;
  for (let k = 460; k < 900 && k < main.pts.length; k += 10) driveTo(c, main.pts[k][0], main.pts[k][1], 8, q => Math.hypot(q.x - main.pts[k][0], q.z - main.pts[k][1]) < 6) , top = Math.max(top, c.v);
  console.log(`top speed on the road ${top.toFixed(1)} m/s`);
  ok(top > CART.road - 1.2 && top <= CART.road + 0.05, `top speed on the road ${top.toFixed(1)} (want ~${CART.road})`);
  // braking, then reversing
  c.fuel = CART.fuel;
  let t = 0;
  while (c.v > 0 && t < 5) { cartStep(world, plan, c, { thr: -1, steer: 0 }, 1 / 60); t += 1 / 60; }
  ok(t < 2, `braking from top speed took ${t.toFixed(1)} s`);
  for (let k = 0; k < 240; k++) cartStep(world, plan, c, { thr: -1, steer: 0 }, 1 / 60);
  ok(c.v < -CART.back + 0.5 && c.v >= -CART.back - 0.05, `reversing at ${c.v.toFixed(1)} m/s`);
}
{
  // on the grass, out on the open hills (a cart parked by its house, heading away from the road)
  let top = 0;
  for (const c0 of carts) {
    const c = fresh(c0);
    c.yaw += Math.PI;      // (backwards: away from the front, i.e. the road)
    for (let k = 0; k < 600; k++) { cartStep(world, plan, c, { thr: 1, steer: 0.15 * Math.sin(k / 50) }, 1 / 60); if (!onRoad(plan, c.x, c.z)) top = Math.max(top, c.v); }
  }
  console.log(`top speed on the grass ${top.toFixed(1)} m/s`);
  ok(top > CART.grass - 1.2 && top <= CART.grass + 0.05, `top speed on the grass ${top.toFixed(1)} (want ~${CART.grass})`);
}
// into a house: it stops outside with a bump
{
  const h = plan.houses.find(o => o.id === carts[0].house), c = fresh(carts[0]);
  const mx = (h.x0 + h.x1) / 2, mz = (h.z0 + h.z1) / 2;
  // back off 12 m from the house, then drive straight at its middle
  const away = Math.atan2(c.x - mx, c.z - mz);
  c.x = mx + Math.sin(away) * 14; c.z = mz + Math.cos(away) * 14; c.y = world.groundAt(c.x, c.z, 0.3, h.b + 2);
  c.yaw = Math.atan2(-(mx - c.x), -(mz - c.z));
  let bumped = 0;
  for (let k = 0; k < 600; k++) bumped = Math.max(bumped, cartStep(world, plan, c, { thr: 1, steer: 0 }, 1 / 60).bump);
  const inside = c.x > h.x0 + 0.5 && c.x < h.x1 - 0.5 && c.z > h.z0 + 0.5 && c.z < h.z1 - 0.5;
  ok(!inside, 'a cart drove into a house');
  ok(Math.abs(c.v) < 3, `pushing into a house wall it still goes ${c.v.toFixed(1)} m/s`);
}
// into a fence: it stops at it
{
  const f = plan.fences.find(o => o.yard == null && o.pts.length > 20);
  const p = f.pts[Math.floor(f.pts.length / 2)], q = f.pts[Math.floor(f.pts.length / 2) + 1];
  const nx = -(q[1] - p[1]), nz = q[0] - p[0], L = Math.hypot(nx, nz);
  let crossed = false;
  for (const s of [1, -1]) {
    const c = { x: p[0] + s * nx / L * 8, z: p[1] + s * nz / L * 8, v: 0, fuel: CART.fuel };
    c.y = world.groundAt(c.x, c.z, 0.3, 200); c.yaw = Math.atan2(-(p[0] - c.x), -(p[1] - c.z));
    if (cartBlocked(world, c.x, c.z, c.yaw, c.y)) continue;
    const side0 = Math.sign((c.x - p[0]) * nx + (c.z - p[1]) * nz);
    for (let k = 0; k < 400; k++) cartStep(world, plan, c, { thr: 1, steer: 0 }, 1 / 60);
    if (Math.sign((c.x - p[0]) * nx + (c.z - p[1]) * nz) !== side0) crossed = true;
  }
  ok(!crossed, 'a cart drove through a picket fence');
}
// the fuel: 2 minutes of the pedal, then nothing; it rolls to a stop and stays put
{
  const c = fresh(carts[1]);
  let pedal = 0;
  for (let k = 0; k < 60 * 300 && c.fuel > 0; k++) { const f0 = c.fuel; cartStep(world, plan, c, { thr: k % 600 < 300 ? 1 : -1, steer: 0.4 }, 1 / 60); if (c.fuel < f0) pedal += 1 / 60; }
  console.log(`a tank lasted ${pedal.toFixed(1)} s of driving`);
  ok(Math.abs(pedal - CART.fuel) < 0.5 && CART.fuel === 120, `a tank should last 2 minutes of driving, not ${pedal.toFixed(1)} s`);
  for (let k = 0; k < 600; k++) cartStep(world, plan, c, { thr: 1, steer: 0 }, 1 / 60);
  ok(Math.abs(c.v) < 0.01, `with no fuel left it still moves (${c.v.toFixed(2)} m/s)`);
  const was = { x: c.x, z: c.z };
  for (let k = 0; k < 600; k++) cartStep(world, plan, c, { thr: 1, steer: 1 }, 1 / 60);
  ok(Math.hypot(c.x - was.x, c.z - was.z) < 0.5, 'an empty cart can still be driven');
}
// walking into a parked cart pushes you back out
{
  const c = carts[0], pos = { x: c.x, y: c.y, z: c.z };
  ok(pushOutOfCart(c, pos) && Math.hypot(pos.x - c.x, pos.z - c.z) > CART.wid / 2, 'walking into a cart did not stop you');
}

// ---------- the host ----------
const tick = (S, secs) => { for (let i = 0; i < Math.round(secs * 20); i++) { simNow += 50; S.tick(); } };
{
  const msgs = [];
  const S = new Server({ send: (id, m) => { if (!['snap', 'ping', 'ghm'].includes(m.t)) msgs.push({ ...m, to: id }); }, practice: false, ownerId: 'a', localId: null });
  S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben'); S.addPlayer('c', 'Cal');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, ghOk: true, l5: true, stage: 5 });
  S.receive('a', { t: 'startMatch' });
  tick(S, 0.5);
  ok(S.gh && S.ghSt.carts.length === carts.length, 'Green Hills did not start with its carts');
  const st = msgs.find(m => m.t === 'start' && m.to === 'a');
  ok(st && st.gh && st.gh.carts && st.gh.carts.length === carts.length, 'the start message has no carts');
  const [A, B, C] = ['a', 'b', 'c'].map(id => S.players.get(id));
  const k0 = S.ghSt.carts[0];
  const stand = (p, dx) => { p.x = k0.x + dx; p.z = k0.z; p.y = k0.y; };
  // out of reach: nothing
  stand(A, 8); S.receive('a', { t: 'cartIn', i: 0 });
  ok(!A.cart, 'got into a cart from 8 m away');
  stand(A, 1.6); stand(B, -1.6); stand(C, 0); C.z += 1.8;
  S.receive('a', { t: 'cartIn', i: 0 }); S.receive('b', { t: 'cartIn', i: 0 });
  let n = msgs.length; S.receive('c', { t: 'cartIn', i: 0 });
  ok(A.cart && A.cart.seat === 0 && B.cart && B.cart.seat === 1, 'the first in should drive, the second sit beside them');
  ok(!C.cart && msgs.slice(n).some(m => m.t === 'toast' && m.to === 'c'), 'a third player got in (or was not told it is full)');
  ok(msgs.some(m => m.t === 'cartSeat' && m.i === 0 && m.s[0] === 'a' && m.s[1] === 'b'), 'nobody was told who sits in the cart');
  // the driver drives: 20 updates a second along its heading, pedal down
  const c = { x: k0.x, y: k0.y, z: k0.z, yaw: k0.yaw, v: 0, fuel: CART.fuel };
  n = msgs.length;
  for (let k = 0; k < 60; k++) {
    for (let j = 0; j < 3; j++) cartStep(S.world, S.world.def.gh, c, { thr: 1, steer: 0.3 }, 1 / 60);
    simNow += 50;
    S.receive('a', { t: 'cart', x: c.x, y: c.y, z: c.z, yaw: c.yaw, v: c.v, g: 1 });
    S.tick();
  }
  ok(Math.hypot(k0.x - c.x, k0.z - c.z) < 0.05, 'the host did not follow the driver');
  const sb = seatPos(k0, 1);
  ok(Math.hypot(B.x - sb.x, B.z - sb.z) < 0.05 && Math.hypot(A.x - seatPos(k0, 0).x, A.z - seatPos(k0, 0).z) < 0.05, 'the riders are not on their seats');
  ok(Math.abs((CART.fuel - k0.fuel) - (CART.fuel - c.fuel)) < 0.4, `the host's fuel (${k0.fuel.toFixed(1)}) doesn't match the driver's (${c.fuel.toFixed(1)})`);
  ok(msgs.slice(n).some(m => m.t === 'carts' && m.to === 'c' && m.c.some(r => r[0] === 0)), 'the others were not told where the cart is');
  // the passenger's own updates don't move them off the seat; a jump too far isn't taken
  S.receive('b', { t: 'st', rd: S.round, x: B.x + 30, y: B.y, z: B.z, yaw: 1, pitch: 0 });
  ok(Math.hypot(B.x - sb.x, B.z - sb.z) < 0.05, 'a passenger walked off their seat');
  const was = { x: k0.x, z: k0.z };
  simNow += 50; S.receive('a', { t: 'cart', x: k0.x + 40, y: k0.y, z: k0.z, yaw: k0.yaw, v: 5, g: 1 });
  ok(Math.hypot(k0.x - was.x, k0.z - was.z) < 0.01, 'a 40 m jump was taken');
  S.receive('b', { t: 'cart', x: k0.x + 1, y: k0.y, z: k0.z, yaw: k0.yaw, v: 5, g: 1 });
  ok(Math.hypot(k0.x - was.x, k0.z - was.z) < 0.01, 'the passenger drove the cart');
  // no pedal: no fuel used
  const f0 = k0.fuel;
  for (let k = 0; k < 20; k++) { simNow += 50; S.receive('a', { t: 'cart', x: k0.x, y: k0.y, z: k0.z, yaw: k0.yaw, v: 0, g: 0 }); }
  ok(k0.fuel === f0, 'fuel was used with the pedal up');
  // no closets or doors from a cart
  const di = S.world.doors.findIndex(d => d.role === 'front');
  const d = S.world.doors[di], open0 = d.open;
  A.x = d.cx + 1; A.z = d.cz; S.receive('a', { t: 'door', i: di });
  ok(d.open === open0, 'opened a door from a cart');
  Object.assign(A, seatPos(k0, 0));
  // a late joiner is told who sits where
  S.addPlayer('d', 'Dee');
  const st2 = msgs.filter(m => m.t === 'start' && m.to === 'd').pop();
  ok(st2 && st2.gh.carts[0][6] === 'a' && st2.gh.carts[0][7] === 'b', 'a late joiner was not told who sits in the cart');
  // E: out beside your seat (the driver on the left)
  n = msgs.length;
  S.receive('a', { t: 'cartOut' });
  const out = msgs.slice(n).find(m => m.t === 'cartSeat' && m.out && m.out.id === 'a');
  ok(!A.cart && out && k0.seats[0] == null, 'getting out of the cart failed');
  if (out) ok(Math.hypot(A.x - k0.x, A.z - k0.z) > 1 && !S.world.blocked(A.x, A.z, 0.36, A.y), 'got out inside the cart or a wall');
  ok(k0.v === 0, 'the cart kept going with nobody at the wheel');
  // the passenger can slide over: out, then in again = driving
  S.receive('b', { t: 'cartOut' }); S.receive('b', { t: 'cartIn', i: 0 });
  ok(B.cart && B.cart.seat === 0, 'getting back in an empty cart should make you the driver');
  // caught: the seat is freed
  n = msgs.length;
  S.kill(B, null, 'ghmon', false, [B.x, B.y + 1, B.z], 'chest', {});
  ok(!B.cart && k0.seats[0] == null && msgs.slice(n).some(m => m.t === 'cartSeat' && m.i === 0), 'being caught did not free the seat');
  // leaving: the seat is freed
  stand(C, 1.5); S.receive('c', { t: 'cartIn', i: 0 });
  ok(C.cart && C.cart.seat === 0, 'C could not get in');
  S.removePlayer('c');
  ok(k0.seats[0] == null, 'leaving the game did not free the seat');
}

// ---------- the owner's joke: FDD at the wheel, 1 in 10 the cart blows up ----------
{
  const msgs = [];
  const S = new Server({ send: (id, m) => { if (!['snap', 'ping', 'ghm'].includes(m.t)) msgs.push({ ...m, to: id }); }, practice: false, ownerId: 'a', localId: null });
  S.addPlayer('a', 'fDd'); S.addPlayer('b', 'Ben');
  S.receive('a', { t: 'settings', mode: 'br', l1: true, ghOk: true, l5: true, stage: 5 });
  S.receive('a', { t: 'startMatch' });
  tick(S, 0.5);
  const [A, B] = ['a', 'b'].map(id => S.players.get(id));
  const k = S.ghSt.carts[0];
  const near = (p) => { p.x = k.x + 1.5; p.z = k.z; p.y = k.y; };
  // how often the roll comes up: 2000 times in and out
  let jinx = 0, benJinx = 0;
  for (let n = 0; n < 2000; n++) {
    near(A); S.receive('a', { t: 'cartIn', i: 0 }); if (A.cartJinx) jinx++; S.receive('a', { t: 'cartOut' });
    near(B); S.receive('b', { t: 'cartIn', i: 0 }); if (B.cartJinx) benJinx++; S.receive('b', { t: 'cartOut' });
  }
  console.log(`FDD's carts blow up ${(jinx / 20).toFixed(1)} % of the time (anyone else: ${benJinx})`);
  ok(jinx > 140 && jinx < 260, `FDD's roll came up ${jinx} times in 2000 (want about 200)`);
  ok(benJinx === 0, 'a cart blew up for someone not called FDD');
  // as a passenger: never
  near(B); S.receive('b', { t: 'cartIn', i: 0 });
  let pj = 0;
  for (let n = 0; n < 300; n++) { near(A); S.receive('a', { t: 'cartIn', i: 0 }); if (A.cartJinx) pj++; S.receive('a', { t: 'cartOut' }); }
  ok(pj === 0, 'FDD riding beside someone made the cart blow up');
  S.receive('b', { t: 'cartOut' });
  // a doomed one: nothing until the pedal goes down
  const real = Math.random;
  Math.random = () => 0.01;
  near(B); S.receive('b', { t: 'cartIn', i: 0 });        // (Ben sits down first: he will be the passenger)
  S.receive('b', { t: 'cartOut' }); near(A); S.receive('a', { t: 'cartIn', i: 0 }); near(B); S.receive('b', { t: 'cartIn', i: 0 });
  Math.random = real;
  ok(A.cart && A.cart.seat === 0 && A.cartJinx && B.cart && B.cart.seat === 1, 'could not set up FDD at the wheel with Ben beside him');
  for (let n = 0; n < 10; n++) { simNow += 50; S.receive('a', { t: 'cart', x: k.x, y: k.y, z: k.z, yaw: k.yaw, v: 0, g: 0 }); }
  ok(!k.wreck && A.alive, 'it blew up before the pedal went down');
  let m0 = msgs.length;
  simNow += 50; S.receive('a', { t: 'cart', x: k.x, y: k.y, z: k.z, yaw: k.yaw, v: 0.1, g: 1 });
  const got = msgs.slice(m0);
  ok(k.wreck && got.some(m => m.t === 'cartBoom' && m.i === 0 && m.to === 'b'), 'the cart did not blow up (or nobody was told)');
  ok(!A.alive && got.some(m => m.t === 'kill' && m.victim === 'a' && m.w === 'cartboom'), 'FDD survived the blast');
  ok(B.alive && !B.cart && got.some(m => m.t === 'cartSeat' && m.out && m.out.id === 'b'), 'Ben was not thrown clear, unhurt');
  ok(k.seats[0] == null && k.seats[1] == null, 'someone is still sitting in the wreck');
  ok(S.phase === 'br' && S.gh, 'the level ended');
  // a wreck for good
  near(B); m0 = msgs.length; S.receive('b', { t: 'cartIn', i: 0 });
  ok(!B.cart && msgs.slice(m0).some(m => m.t === 'toast' && m.to === 'b'), 'got into the wreck');
  S.addPlayer('c', 'Cal');
  const st = msgs.filter(m => m.t === 'start' && m.to === 'c').pop();
  ok(st && st.gh.carts[0][8] === 1, 'a late joiner is not told the cart is a wreck');
  // by day: back on his feet beside the wreck 6 s later
  tick(S, 5);
  ok(!A.alive, 'FDD was back too soon');
  tick(S, 1.5);
  ok(A.alive && Math.hypot(A.x - k.x, A.z - k.z) < 4.5 && !S.world.blocked(A.x, A.z, 0.36, A.y), 'FDD was not back beside the wreck after 6 s');
  // (on the cart's side of anything: nothing solid on the way from the wreck to him)
  let between = false;
  for (let t = 0.3; t < 1; t += 0.05) { const x = k.x + (A.x - k.x) * t, z = k.z + (A.z - k.z) * t; if (S.world.blocked(x, z, 0.1, k.y)) between = true; }
  ok(!between, 'FDD came back on the far side of a fence or wall');
}

console.log(`\n${bad ? `${bad} of ${checks} checks FAILED` : `All ${checks} checks passed`} (${((Date.now() - T0) / 1000).toFixed(1)} s)`);
process.exit(bad ? 1 : 0);
