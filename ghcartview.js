// Green Hills: golf carts on each screen (ghcart.js has the rules, the driving and the host's checks). Our own design,
// built here in code: a small two-seat cart with a white roof on four posts, a bench seat, a windscreen, a steering
// wheel, a basket behind; it tilts with the hills under its wheels. The driver's own game drives it (cartStep) and
// tells the host; everyone else draws it where the host says, 0.1 s behind (so there are two updates to go between).
import * as THREE from 'three';
import * as sfx from './audio.js';
import { CART, cartStep, seatPos, cartFwd, pushOutOfCart } from './ghcart.js';
import { hazeAll } from './ghview.js';
import { radialTexture } from './textures.js';

const PAINT = ['#f4f1e6', '#e9e2cc', '#cfe0c4', '#b93a32', '#2f5d8a', '#f1d36a'];
const BEHIND = 100;              // ms: others' carts are drawn this far behind the host's updates

export function makeCartModel(paint) {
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
    this.list.forEach((c, i) => { if (list && list[i] && list[i][8]) this.wreck(i, true); });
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
      if (r[9] && !c.wreck) this.wreck(r[0], true);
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
      if (c.wreck) return;                  // (a wreck can't be got into)
      const d = Math.hypot(c.draw.x - pos.x, c.draw.z - pos.z);
      if (d < bd && Math.abs(c.draw.y - pos.y) < 1.5) { bd = d; best = i; }
    });
    return best;
  }
  // blown up (FDD at the wheel: server.js cartBoom): charred black, the glass gone, the roof knocked askew, a wheel
  // off; it burns, then smokes a while (old: it was already a wreck when I came in: no fire)
  wreck(i, old = false) {
    const c = this.list[i];
    if (!c || c.wreck) return;
    c.wreck = true; c.burn = old ? 0 : 30; c.puffAt = 0;
    if (c.voice) { c.voice.stop(); c.voice = null; }
    c.model.traverse(o => {
      if (!o.isMesh) return;
      if (o.material.transparent) { o.visible = false; return; }
      o.material = o.material.clone();
      o.material.color.set(Math.random() < 0.5 ? '#141210' : '#1d1915');
      if (o.material.emissive) o.material.emissive.setRGB(0, 0, 0);
      o.material.roughness = 1; o.material.metalness = 0;
    });
    const U = c.model.userData;
    // (a wreck that was there before I came: its roof lies beside it; a fresh one's is blown off by boom)
    if (old) for (const o of U.tilt.children) if (o.geometry && o.geometry.parameters && o.geometry.parameters.depth === 1.9) { o.rotation.set(0.3, 0.4, 2.9); o.position.set(1.6, 0.1, 1.2); }
    U.wheels[1].pivot.visible = false;
    U.tilt.position.y = -0.08;
    c.wreckRoll = 0.09;
  }
  // the explosion itself (big: the owner asked for "a real explosion, big and boom"): a white-hot flash and a fireball
  // ~8 m across, a shockwave ring along the ground out to ~30 m, a column of black smoke rising for a long while,
  // burning chunks and the roof flung into the air (they tumble, bounce and lie where they land), a scorched patch
  boom(m) {
    const c = this.list[m.i], G = this.g, x = m.x, y = m.y, z = m.z, ground = G.world.ground || (() => y);
    if (!this.fxTex) this.fxTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    const fx = { t: 0, x, y, z, parts: [] };
    const add = (o) => { this.group.add(o); return o; };
    // the fireball: a white core inside an orange ball, both swelling fast, then fading
    const ball = (col, op) => add(new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    fx.core = ball('#fff4d6', 1); fx.ball = ball('#ff7418', 0.85);
    fx.core.position.set(x, y + 1, z); fx.ball.position.set(x, y + 1.2, z);
    // the shockwave: a ring on the ground
    fx.ring = add(new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 48), new THREE.MeshBasicMaterial({ color: '#fff0d0', transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, fog: false })));
    fx.ring.rotation.x = -Math.PI / 2; fx.ring.position.set(x, y + 0.15, z);
    // its light over the hills
    // (the game's own blast light: adding a new light would make every material rebuild, a long stall)
    fx.light = G.blastLight;
    if (fx.light) { fx.light.position.set(x, y + 3, z); fx.light.distance = 90; }
    // a scorched patch where it stood (stays)
    const scorch = add(new THREE.Mesh(new THREE.CircleGeometry(4.2, 28), new THREE.MeshBasicMaterial({ map: this.fxTex, color: '#000000', transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })));
    scorch.rotation.x = -Math.PI / 2; scorch.position.set(x, ground(x, z) + 0.06, z);
    // smoke and flames: sprites of their own (the game's shared puffs are too few for this)
    const sprite = (col, add2) => add(new THREE.Sprite(new THREE.SpriteMaterial({ map: this.fxTex, color: col, transparent: true, depthWrite: false, blending: add2 ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !add2 })));
    for (let i = 0; i < 36; i++) {
      const fire = i < 12, a = Math.random() * Math.PI * 2, r = Math.random() * (fire ? 2.5 : 1.5);
      const sp = sprite(fire ? (Math.random() < 0.5 ? '#ffb040' : '#ff6a1a') : (Math.random() < 0.5 ? '#2a2724' : '#3a3632'), fire);
      sp.position.set(x + Math.cos(a) * r, y + 0.8 + Math.random() * 2, z + Math.sin(a) * r);
      fx.parts.push({ kind: 'puff', o: sp, fire, life: fire ? 0.9 + Math.random() * 0.8 : 7 + Math.random() * 6, age: -(fire ? 0 : Math.random() * 1.5),
        v: new THREE.Vector3(Math.cos(a) * (fire ? 6 : 1.5) * Math.random(), fire ? 3 + Math.random() * 5 : 2.5 + Math.random() * 3.5, Math.sin(a) * (fire ? 6 : 1.5) * Math.random()),
        s0: fire ? 3 + Math.random() * 3 : 2.5 + Math.random() * 2, s1: fire ? 7 + Math.random() * 4 : 12 + Math.random() * 9 });
    }
    // chunks: burning bits of body, seat and wheels, and the roof itself, flung up and out
    const mats = [new THREE.MeshStandardMaterial({ color: '#1b1815', roughness: 1 }), new THREE.MeshStandardMaterial({ color: '#2b2622', roughness: 1 }), new THREE.MeshStandardMaterial({ color: '#0e0e0e', roughness: 1 })];
    for (let i = 0; i < 16; i++) {
      const sz = 0.12 + Math.random() * 0.35;
      const g = i % 5 === 4 ? new THREE.CylinderGeometry(0.22, 0.22, 0.17, 12) : new THREE.BoxGeometry(sz * (1 + Math.random()), sz * 0.4, sz);
      const o = add(new THREE.Mesh(g, mats[i % 3])); o.castShadow = true;
      const a = Math.random() * Math.PI * 2, out = 5 + Math.random() * 11;
      o.position.set(x + Math.cos(a) * 0.5, y + 0.9, z + Math.sin(a) * 0.5);
      fx.parts.push({ kind: 'chunk', o, v: new THREE.Vector3(Math.cos(a) * out, 7 + Math.random() * 11, Math.sin(a) * out), spin: new THREE.Vector3(Math.random() * 14 - 7, Math.random() * 14 - 7, Math.random() * 14 - 7), r: sz * 0.3, smoke: i < 6 ? 0 : -1 });
    }
    const roof = c && c.model.userData.tilt.children.find(o => o.geometry && o.geometry.parameters && o.geometry.parameters.depth === 1.9);
    if (roof) {
      const wp = roof.getWorldPosition(new THREE.Vector3());
      roof.removeFromParent(); add(roof); roof.position.copy(wp);
      const a = Math.random() * Math.PI * 2;
      fx.parts.push({ kind: 'chunk', o: roof, v: new THREE.Vector3(Math.cos(a) * 3, 15, Math.sin(a) * 3), spin: new THREE.Vector3(3 + Math.random() * 3, Math.random() * 2, 2 + Math.random() * 3), r: 0.05, smoke: 0 });
    }
    (this.booms || (this.booms = [])).push(fx);
  }
  stepBooms(dt) {
    if (!this.booms || !this.booms.length) return;
    const ground = this.g.world.ground;
    for (const fx of this.booms) {
      fx.t += dt;
      const t = fx.t;
      // the flash and the fireball
      if (fx.core) {
        const k = Math.min(1, t / 0.35);
        fx.core.scale.setScalar(0.6 + Math.sqrt(k) * 3.2); fx.core.material.opacity = Math.max(0, 1 - t / 0.45);
        fx.ball.scale.setScalar(1 + Math.sqrt(Math.min(1, t / 0.5)) * 7.5); fx.ball.position.y = fx.y + 1.2 + t * 2;
        fx.ball.material.opacity = Math.max(0, 0.9 * (1 - t / 1.3));
        if (t > 1.4) { for (const o of [fx.core, fx.ball]) { this.group.remove(o); o.geometry.dispose(); o.material.dispose(); } fx.core = fx.ball = null; }
      }
      if (fx.ring) {
        fx.ring.scale.setScalar(1 + t * 45); fx.ring.material.opacity = Math.max(0, 0.55 * (1 - t / 0.7));
        if (t > 0.7) { this.group.remove(fx.ring); fx.ring.geometry.dispose(); fx.ring.material.dispose(); fx.ring = null; }
      }
      if (fx.light) {
        fx.light.intensity = t < 0.15 ? 160 : Math.max(0, 160 * Math.exp(-(t - 0.15) * 2.4)) + (t < 8 ? 6 * (1 + Math.sin(t * 23) * 0.4) * (1 - t / 8) : 0);
        if (t > 8) { fx.light.intensity = 0; fx.light.distance = 60; fx.light = null; }
      }
      for (const p of fx.parts) {
        if (p.done) continue;
        if (p.kind === 'puff') {
          p.age += dt;
          if (p.age < 0) { p.o.visible = false; continue; }
          p.o.visible = true;
          const k = p.age / p.life;
          if (k >= 1) { p.o.visible = false; p.done = true; continue; }
          p.v.multiplyScalar(Math.exp(-dt * (p.fire ? 2.5 : 0.35)));
          p.o.position.addScaledVector(p.v, dt);
          p.o.scale.setScalar(p.s0 + (p.s1 - p.s0) * Math.sqrt(k));
          p.o.material.opacity = p.fire ? (1 - k) * 0.95 : Math.min(1, p.age * 2) * (1 - k) * 0.75;
          continue;
        }
        // a chunk: flies, tumbles, lands, bounces a little, lies still
        p.v.y -= 9.8 * dt;
        p.o.position.addScaledVector(p.v, dt);
        p.o.rotation.x += p.spin.x * dt; p.o.rotation.y += p.spin.y * dt; p.o.rotation.z += p.spin.z * dt;
        const gy = (ground ? ground(p.o.position.x, p.o.position.z) : fx.y) + p.r;
        if (p.o.position.y < gy) {
          p.o.position.y = gy;
          if (Math.abs(p.v.y) < 2.5) { p.done = true; p.o.rotation.x = Math.round(p.o.rotation.x / Math.PI) * Math.PI; p.o.rotation.z = Math.round(p.o.rotation.z / Math.PI) * Math.PI; continue; }
          p.v.y = -p.v.y * 0.3; p.v.x *= 0.5; p.v.z *= 0.5; p.spin.multiplyScalar(0.4);
        }
        // (the burning ones trail smoke on the way)
        if (p.smoke >= 0) { p.smoke -= dt; if (p.smoke <= 0 && fx.t < 3) { p.smoke = 0.06; this.g.spawnPuff(p.o.position.x, p.o.position.y, p.o.position.z, 0.9, '#3a3632', 0.9, false, 0.3); } }
      }
    }
    this.booms = this.booms.filter(fx => fx.core || fx.ring || fx.light || fx.parts.some(p => !p.done && p.kind === 'puff'));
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
      c.roll = (c.roll || 0) + (roll + (c.wreckRoll || 0) - (c.roll || 0)) * Math.min(1, dt * 10);
      m.position.set(d.x, d.y, d.z);
      m.rotation.set(0, d.yaw, 0);
      U.tilt.rotation.set(c.pitch, 0, c.roll);
      // the wheels turn with its speed; the front ones and the steering wheel with the steering
      const steer = mine ? (this.steerIn || 0) : 0;
      c.steer = (c.steer || 0) + (steer - (c.steer || 0)) * Math.min(1, dt * 8);
      for (const w of U.wheels) { w.spin.rotation.x -= d.v * dt / 0.22; if (w.front) w.pivot.rotation.y = -c.steer * 0.45; }
      U.wheelGrp.rotation.z = c.steer * 1.4;
      // its motor: a small petrol engine (only with someone at the wheel and fuel in it)
      const dist = Math.hypot(d.x - cam.x, d.z - cam.z), on = !c.wreck && c.seats[0] != null && (mine ? this.local.fuel : c.fuel) > 0;
      if (on && dist < 70 && !c.voice) c.voice = sfx.cartVoice(!mine);
      if ((!on || dist > 80) && c.voice) { c.voice.stop(); c.voice = null; }
      // a wreck: flames for a few seconds, then smoke thinning out
      if (c.wreck && c.burn > 0) {
        c.burn -= dt; c.puffAt -= dt;
        if (c.puffAt <= 0 && dist < 150) {
          const fire = c.burn > 22;
          c.puffAt = fire ? 0.12 : 0.35 + (30 - c.burn) * 0.02;
          this.g.spawnPuff(d.x + (Math.random() - 0.5) * 1.2, d.y + 0.9 + Math.random() * 0.5, d.z + (Math.random() - 0.5) * 1.6,
            fire ? 0.8 + Math.random() * 0.8 : 1.4 + Math.random() * 1.6, fire ? '#ff9a3c' : '#2e2b28', fire ? 0.6 : 2.6, fire, fire ? 1.6 : 0.9);
        }
      }
      if (c.voice) c.voice.set(Math.abs(d.v) / CART.road, mine ? (this.gas ? 1 : 0) : Math.min(1, Math.abs(d.v) / 3), { x: d.x, y: d.y + 0.5, z: d.z });
    });
    this.stepBooms(dt);
    // riding beside the driver: me on my seat where the cart is drawn this frame
    if (this.mine && !this.local) this.place();
  }

  destroy() {
    for (const c of this.list) if (c.voice) c.voice.stop();
    this.g.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
}
