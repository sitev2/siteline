// Green Hills: golf carts on each screen (ghcart.js has the rules, the driving and the host's checks). Our own design,
// built here in code: a small two-seat cart with a white roof on four posts, a bench seat, a windscreen, a steering
// wheel, a basket behind; it tilts with the hills under its wheels. The driver's own game drives it (cartStep) and
// tells the host; everyone else draws it where the host says, 0.1 s behind (so there are two updates to go between).
import * as THREE from 'three';
import * as sfx from './audio.js';
import { CART, cartStep, seatPos, cartFwd, pushOutOfCart } from './ghcart.js';
import { hazeAll } from './ghview.js';

const PAINT = ['#f4f1e6', '#e9e2cc', '#cfe0c4', '#b93a32', '#2f5d8a', '#f1d36a'];
const BEHIND = 100;              // ms: others' carts are drawn this far behind the host's updates

function makeCartModel(paint) {
  const g = new THREE.Group(), tilt = new THREE.Group();
  g.add(tilt);
  const M = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0, ...o });
  const body = M(paint, { roughness: 0.38 }), dark = M('#26282b', { roughness: 0.8 }), seatM = M('#d9c8a3', { roughness: 0.9 }),
    tyre = M('#141414', { roughness: 0.95 }), hub = M('#b9bcc0', { roughness: 0.35, metalness: 0.6 }), roofM = M('#fbfbf7', { roughness: 0.5 }),
    glass = new THREE.MeshStandardMaterial({ color: '#cfe6f2', roughness: 0.05, transparent: true, opacity: 0.22, depthWrite: false }),
    lamp = new THREE.MeshStandardMaterial({ color: '#fff7dc', emissive: '#fff1c0', emissiveIntensity: 0.6 });
  const add = (geo, mat, x, y, z, parent = tilt) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m; };
  // (frame: x = right, y = up, z = backwards (forward is −z), like a player model)
  add(new THREE.BoxGeometry(1.2, 0.16, 2.3), dark, 0, 0.3, 0);                        // the floor pan
  add(new THREE.BoxGeometry(1.24, 0.42, 0.6), body, 0, 0.55, -0.9);                   // the front cowl
  const nose = add(new THREE.BoxGeometry(1.18, 0.22, 0.42), body, 0, 0.5, -1.18); nose.rotation.x = 0.5;
  add(new THREE.BoxGeometry(1.24, 0.5, 0.75), body, 0, 0.6, 0.78);                    // the rear body under the seat's back
  add(new THREE.BoxGeometry(1.06, 0.3, 0.6), body, 0, 0.45, 0.05);                    // under the seat
  add(new THREE.BoxGeometry(1.1, 0.12, 0.55), seatM, 0, 0.66, 0.14);                  // the bench
  const back = add(new THREE.BoxGeometry(1.1, 0.5, 0.1), seatM, 0, 0.98, 0.44); back.rotation.x = -0.12;
  for (const sx of [-1, 1]) {                                                         // the kerb-side steps
    add(new THREE.BoxGeometry(0.08, 0.06, 1.0), dark, sx * 0.6, 0.4, -0.05);
  }
  // the roof on four posts
  for (const [sx, z] of [[-1, -0.62], [1, -0.62], [-1, 0.95], [1, 0.95]]) add(new THREE.CylinderGeometry(0.025, 0.025, 1.12, 6), dark, sx * 0.55, 1.38, z);
  add(new THREE.BoxGeometry(1.28, 0.06, 1.9), roofM, 0, 1.96, 0.18);
  const ws = add(new THREE.PlaneGeometry(1.08, 0.9), glass, 0, 1.4, -0.64); ws.rotation.x = -0.12; ws.castShadow = false;
  // dashboard, steering wheel (the driver sits on the left)
  add(new THREE.BoxGeometry(1.16, 0.12, 0.2), dark, 0, 0.76, -0.62);
  const col = add(new THREE.CylinderGeometry(0.022, 0.022, 0.5, 6), dark, CART.seats[0].u, 0.86, -0.6); col.rotation.x = 0.75;
  const wheelGrp = new THREE.Group(); wheelGrp.position.set(CART.seats[0].u, 1.0, -0.47); wheelGrp.rotation.x = -0.82; tilt.add(wheelGrp);
  add(new THREE.TorusGeometry(0.17, 0.022, 6, 18), dark, 0, 0, 0, wheelGrp);
  add(new THREE.BoxGeometry(0.32, 0.02, 0.03), dark, 0, 0, 0, wheelGrp);
  // headlights, tail lights
  for (const sx of [-1, 1]) {
    const l = add(new THREE.CylinderGeometry(0.06, 0.06, 0.04, 10), lamp, sx * 0.4, 0.62, -1.27); l.rotation.x = Math.PI / 2 - 0.5; l.castShadow = false;
    add(new THREE.BoxGeometry(0.1, 0.06, 0.03), new THREE.MeshStandardMaterial({ color: '#7a1612', emissive: '#5a0d0a', emissiveIntensity: 0.4 }), sx * 0.48, 0.72, 1.16);
  }
  // a wire basket on the back
  const bk = new THREE.Group(); bk.position.set(0, 0.95, 1.05); tilt.add(bk);
  for (const x of [-0.45, 0.45]) add(new THREE.BoxGeometry(0.03, 0.3, 0.3), dark, x, 0, 0, bk);
  add(new THREE.BoxGeometry(0.93, 0.03, 0.3), dark, 0, -0.15, 0, bk);
  add(new THREE.BoxGeometry(0.93, 0.03, 0.03), dark, 0, 0.14, 0.15, bk);
  // the wheels (each turns about its axle; the front ones steer)
  const wheels = [];
  for (const [sx, z, front] of [[-1, -0.82, 1], [1, -0.82, 1], [-1, 0.78, 0], [1, 0.78, 0]]) {
    const pivot = new THREE.Group(); pivot.position.set(sx * 0.56, 0.22, z); tilt.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const t = add(new THREE.CylinderGeometry(0.22, 0.22, 0.17, 16), tyre, 0, 0, 0, spin); t.rotation.z = Math.PI / 2;
    const h = add(new THREE.CylinderGeometry(0.12, 0.12, 0.18, 10), hub, 0, 0, 0, spin); h.rotation.z = Math.PI / 2;
    wheels.push({ pivot, spin, front });
  }
  g.userData = { tilt, wheels, wheelGrp };
  return g;
}

export class GhCarts {
  // list: the start message's carts ([x, y, z, yaw, v, fuel, driver, passenger] each), else the map's parked spots
  constructor(game, list) {
    this.g = game;
    const plan = game.world.def.gh;
    this.group = new THREE.Group();
    this.list = (plan.carts || []).map((c, i) => {
      const r = list && list[i];
      const st = r ? { x: r[0], y: r[1], z: r[2], yaw: r[3], v: r[4] || 0, fuel: r[5] } : { x: c.x, y: c.y, z: c.z, yaw: c.yaw, v: 0, fuel: CART.fuel };
      const model = makeCartModel(PAINT[i % PAINT.length]);
      this.group.add(model);
      return { ...st, seats: r ? [r[6] || null, r[7] || null] : [null, null], snaps: [], model, roll: 0, steer: 0, voice: null, draw: { ...st } };
    });
    hazeAll(this.group);
    game.scene.add(this.group);
    this.mine = null;                // { i, seat } while I sit in one
    this.local = null;               // my cart while I drive it: { x, y, z, yaw, v, fuel }
    this.sendAt = 0;
    for (let i = 0; i < this.list.length; i++) for (let s = 0; s < 2; s++) if (this.list[i].seats[s] === game.myId) this.sitDown(i, s);
  }

  // ---- messages from the host ----
  onSeat(m) {
    const c = this.list[m.i];
    if (!c) return;
    const was = c.seats.slice();
    c.seats = [m.s[0] || null, m.s[1] || null];
    if (Number.isFinite(m.f)) c.fuel = m.f;
    const me = this.g.myId;
    // a door-like clunk as someone gets in or out
    if (was[0] !== c.seats[0] || was[1] !== c.seats[1]) sfx.playDoor({ x: c.draw.x, y: c.draw.y + 0.8, z: c.draw.z }, 'shut', 0);
    const seat = c.seats.indexOf(me);
    if (seat >= 0 && !(this.mine && this.mine.i === m.i && this.mine.seat === seat)) this.sitDown(m.i, seat);
    else if (seat < 0 && this.mine && this.mine.i === m.i) this.standUp(m.out && m.out.id === me ? m.out : null);
  }
  onMove(rows) {
    const now = performance.now();
    for (const r of rows) {
      const c = this.list[r[0]];
      if (!c) continue;
      const s = { at: now, x: r[1], y: r[2], z: r[3], yaw: r[4], v: r[5] };
      c.fuel = this.local && this.mine && this.mine.i === r[0] ? Math.min(c.fuel, r[6]) : r[6];
      c.seats = [r[7] || null, r[8] || null];
      c.snaps.push(s); if (c.snaps.length > 6) c.snaps.shift();
      Object.assign(c, { x: s.x, y: s.y, z: s.z, yaw: s.yaw, v: s.v });
    }
  }

  sitDown(i, seat) {
    const c = this.list[i], me = this.g.me;
    this.mine = { i, seat };
    this.local = seat === 0 ? { x: c.draw.x, y: c.draw.y, z: c.draw.z, yaw: c.draw.yaw, v: 0, fuel: c.fuel } : null;
    // facing the way it faces
    me.yaw = c.draw.yaw; me.pitch = 0; this.lastYaw = c.draw.yaw;
    me.vel.x = me.vel.y = me.vel.z = 0;
    this.place();
  }
  standUp(out) {
    this.mine = null; this.local = null;
    const me = this.g.me;
    me.vel.x = me.vel.y = me.vel.z = 0;
    if (out) { me.pos.x = out.x; me.pos.y = out.y; me.pos.z = out.z; }
  }
  // my seat: me on it, and my view turning with the cart
  place() {
    if (!this.mine) return;
    const c = this.list[this.mine.i], d = this.local || c.draw, me = this.g.me, p = seatPos(d, this.mine.seat);
    me.pos.x = p.x; me.pos.y = p.y; me.pos.z = p.z; me.vel.x = me.vel.y = me.vel.z = 0; me.onGround = true;
    if (this.lastYaw != null) { let dy = d.yaw - this.lastYaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); me.yaw += dy; }
    this.lastYaw = d.yaw;
  }

  // ---- for game.js ----
  // the cart in reach (its middle within CART.reach, on about my level), nearest first, or -1
  target(pos) {
    let best = -1, bd = CART.reach;
    this.list.forEach((c, i) => {
      const d = Math.hypot(c.draw.x - pos.x, c.draw.z - pos.z);
      if (d < bd && Math.abs(c.draw.y - pos.y) < 1.5) { bd = d; best = i; }
    });
    return best;
  }
  full(i) { const c = this.list[i]; return !!c && c.seats[0] != null && c.seats[1] != null; }
  fuel() { if (!this.mine) return null; const c = this.list[this.mine.i]; return this.local ? this.local.fuel : c.fuel; }
  // the seat a player sits in: { x, y, z, yaw } for drawing them, or null
  seatOf(id) {
    for (const c of this.list) {
      const s = c.seats.indexOf(id);
      if (s >= 0) { const p = seatPos(c.draw, s); return { ...p, yaw: c.draw.yaw, seat: s, pitch: c.pitch || 0, roll: c.roll || 0 }; }
    }
    return null;
  }
  // walking into a cart: pushed back out of it
  pushOut(pos) { for (const c of this.list) if (Math.abs(c.draw.x - pos.x) < 3 && Math.abs(c.draw.z - pos.z) < 3) pushOutOfCart(c.draw, pos); }

  // driving (my game, the driver's): W / S, A / D (the left stick on phones)
  drive(dt, inp) {
    const L = this.local;
    if (!L) { this.place(); return; }
    const thr = inp.move.y, steer = inp.move.x;
    const fuelWas = L.fuel;
    const { bump } = cartStep(this.g.world, this.g.world.def.gh, L, { thr, steer }, dt);
    this.gas = L.fuel < fuelWas;
    if (fuelWas > 0 && L.fuel <= 0) this.g.hud.center('', 'Out of fuel', '#f0d28a', 2.2);
    if (bump > 2.5) { this.g.shake = Math.max(this.g.shake, Math.min(1, bump / 8)); sfx.playDoor({ x: L.x, y: L.y + 0.5, z: L.z }, 'shut', 0); }
    this.steerIn = steer;
    const c = this.list[this.mine.i];
    Object.assign(c.draw, { x: L.x, y: L.y, z: L.z, yaw: L.yaw, v: L.v });
    this.place();
    // tell the host where it is (20 a second)
    const now = performance.now();
    if (now - this.sendAt >= 50) {
      this.sendAt = now;
      const r = v => Math.round(v * 100) / 100;
      this.g.transport.send({ t: 'cart', x: r(L.x), y: r(L.y), z: r(L.z), yaw: r(L.yaw), v: r(L.v), g: this.gasSince(now) ? 1 : 0 });
    }
  }
  // (was the accelerator down at any moment since the last update sent?)
  gasSince(now) { const g = this.gas || this.gasHeld; this.gasHeld = false; return g; }

  update(dt) {
    const now = performance.now(), cam = this.g.camera.position, world = this.g.world, ground = world.ground;
    if (this.gas) this.gasHeld = true;
    this.list.forEach((c, i) => {
      const mine = this.local && this.mine && this.mine.i === i;
      if (!mine) {
        // others' carts (and mine when I ride beside the driver): between the host's last two updates
        const S = c.snaps, at = now - BEHIND;
        if (S.length) {
          let a = S[0], b = S[S.length - 1];
          for (let k = S.length - 1; k >= 0; k--) if (S[k].at <= at) { a = S[k]; b = S[k + 1] || S[k]; break; }
          const t = b.at > a.at ? Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at))) : 1;
          let dy = b.yaw - a.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          Object.assign(c.draw, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, yaw: a.yaw + dy * t, v: a.v + (b.v - a.v) * t });
        }
      }
      const d = c.draw, m = c.model, U = m.userData, f = cartFwd(d.yaw), rx = Math.cos(d.yaw), rz = -Math.sin(d.yaw);
      // tilted with the ground under its wheels
      let pitch = 0, roll = 0;
      if (ground) {
        const gF = ground(d.x + f.x * 0.8, d.z + f.z * 0.8), gB = ground(d.x - f.x * 0.8, d.z - f.z * 0.8);
        const gR = ground(d.x + rx * 0.56, d.z + rz * 0.56), gL = ground(d.x - rx * 0.56, d.z - rz * 0.56);
        pitch = Math.atan2(gF - gB, 1.6); roll = Math.atan2(gR - gL, 1.12);
        // (on a house's flat pad or a road the ground under it is flat anyway; never tip more than a little)
        pitch = Math.max(-0.45, Math.min(0.45, pitch)); roll = Math.max(-0.3, Math.min(0.3, roll));
      }
      c.pitch = (c.pitch || 0) + (pitch - (c.pitch || 0)) * Math.min(1, dt * 10);
      c.roll = (c.roll || 0) + (roll - (c.roll || 0)) * Math.min(1, dt * 10);
      m.position.set(d.x, d.y, d.z);
      m.rotation.set(0, d.yaw, 0);
      U.tilt.rotation.set(c.pitch, 0, c.roll);
      // the wheels turn with its speed; the front ones and the steering wheel with the steering
      const steer = mine ? (this.steerIn || 0) : 0;
      c.steer = (c.steer || 0) + (steer - (c.steer || 0)) * Math.min(1, dt * 8);
      for (const w of U.wheels) { w.spin.rotation.x -= d.v * dt / 0.22; if (w.front) w.pivot.rotation.y = -c.steer * 0.45; }
      U.wheelGrp.rotation.z = c.steer * 1.4;
      // its motor: a small petrol engine (only with someone at the wheel and fuel in it)
      const dist = Math.hypot(d.x - cam.x, d.z - cam.z), on = c.seats[0] != null && (mine ? this.local.fuel : c.fuel) > 0;
      if (on && dist < 70 && !c.voice) c.voice = sfx.cartVoice(!mine);
      if ((!on || dist > 80) && c.voice) { c.voice.stop(); c.voice = null; }
      if (c.voice) c.voice.set(Math.abs(d.v) / CART.road, mine ? (this.gas ? 1 : 0) : Math.min(1, Math.abs(d.v) / 3), { x: d.x, y: d.y + 0.5, z: d.z });
    });
    // riding beside the driver: me on my seat where the cart is drawn this frame
    if (this.mine && !this.local) this.place();
  }

  destroy() {
    for (const c of this.list) if (c.voice) c.voice.stop();
    this.g.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
}
