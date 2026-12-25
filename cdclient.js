// Carts vs Drones on your screen (the host's side is cdhost.js). It plugs into the FPV drone game (drone.js) like
// Laser drones do: this.cdc in DroneGame. Each round your team either drives golf carts down Ridgeway's road (third
// person: the cart is driven here with cdphys.js and sent to the host 25 times a second) or flies kamikaze drones
// (the drone game's own flying; a drone goes off when it touches a cart, hits anything, or you set it off). This
// file draws every cart, the blasts and wrecks, the cart's camera, the display (round, clock, score, the road's
// progress strip, health, boost, battery, markers on the carts) and reads the cart's controls: keyboard, a game
// controller, or the touch sticks + the boost button on phones.
import * as THREE from 'three';
import * as sfx from './audio.js';
import { makeCartModel } from './ghcartview.js';
import { CD_CART, BLAST, makeCart, cartStep, cartDist } from './cdphys.js';
import { keyMap, keyLabel } from './keys.js';
import { radialTexture, labelTexture } from './textures.js';
import { icon } from './icons.js';

export const CD_TEAM_COL = { A: '#ff8a2a', B: '#3aa0ff' };
export const CD_TEAM_NAME = { A: 'Orange', B: 'Blue' };
const STEP = 1 / 120;         // the cart's fixed physics step (as the drones')
const SEND = 0.04;            // s between two cart updates to the host
const INTERP = 0.1;           // s behind others' carts are drawn
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const wrapA = (a) => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
const fmt = (s) => { s = Math.max(0, s); const m = Math.floor(s / 60), r = Math.floor(s - m * 60); return `${m}:${r < 10 ? '0' : ''}${r}`; };

export class CartClient {
  constructor(g) {
    this.g = g;
    this.M = g.md.map; this.road = this.M.road;
    this.st = null; this.stAt = 0;
    this.group = new THREE.Group();
    g.scene.add(this.group);
    this.carts = new Map();          // id → { model, buf, draw, hp, fl, s, voice, wreck, smokeT, tag }
    this.me = null;                  // my cart (cdphys state) while my team drives
    this.prev = null; this.acc = 0; this.sendT = 0;
    this.placeN = -1;
    this.droneLive = false; this.born = 0;
    this.booms = []; this.puffs = [];
    this.staticT = 0; this.shake = 0;
    this.camYaw = null; this.camDist = 0; this.camFar = false; this.camSnap = true;
    this.big = null; this.lastCount = null;
    this.boostHeld = false;
    this.tex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    this.voice = null;
    g.root.classList.add('cd');
    const fire = document.getElementById('fpv-fire'), boost = document.getElementById('fpv-boost');
    if (fire) fire.innerHTML = icon('blast');
    if (boost) {
      boost.innerHTML = icon('boost');
      // (held, not pressed: the drone game's buttons only see presses)
      this.boostDown = (e) => { this.boostHeld = true; this.boostId = e.pointerId; boost.classList.add('down'); };
      this.boostUp = (e) => { if (e.pointerId !== this.boostId) return; this.boostHeld = false; boost.classList.remove('down'); };
      boost.addEventListener('pointerdown', this.boostDown);
      window.addEventListener('pointerup', this.boostUp);
      window.addEventListener('pointercancel', this.boostUp);
    }
    this.boostEl = boost;
    this.syncButtons();
  }
  destroy() {
    this.g.scene.remove(this.group);
    for (const c of this.carts.values()) if (c.voice) c.voice.stop();
    if (this.voice) this.voice.stop();
    this.g.root.classList.remove('cd', 'cd-cart', 'cd-drone');
    if (this.boostEl) { this.boostEl.removeEventListener('pointerdown', this.boostDown); window.removeEventListener('pointerup', this.boostUp); window.removeEventListener('pointercancel', this.boostUp); }
  }

  // ---------- who am I this round ----------
  get id() { return this.g.myId; }
  get role() { return this.st && this.st.roles ? this.st.roles[this.id] || null : null; }
  get team() { return this.st && this.st.teams ? this.st.teams[this.id] || null : null; }
  teamOf(id) { return this.st && this.st.teams ? this.st.teams[id] : null; }
  colorOf(id) { return CD_TEAM_COL[this.teamOf(id)] || '#cccccc'; }
  ph() { return this.st ? this.st.ph : 'wait'; }
  left() { return this.st ? Math.max(0, this.st.left - (this.st.ph === 'over' ? 0 : (performance.now() - this.stAt) / 1000)) : 0; }
  // not flying a drone right now (driving, waiting for the next drone, between rounds): the drone game skips its drone
  frozen() { const ph = this.ph(); return this.role !== 'd' || !this.droneLive || ph === 'wait' || ph === 'half' || ph === 'over'; }
  locked() { const ph = this.ph(); return ph === 'wait' || ph === 'count' || ph === 'half'; }
  droneShown(id) { return !!this.st && (this.st.alive || []).includes(id) && this.st.roles && this.st.roles[id] === 'd'; }
  syncButtons() {
    const r = this.g.root, role = this.role;
    r.classList.toggle('cd-cart', role === 'c');
    r.classList.toggle('cd-drone', role === 'd' && this.droneLive && !this.locked());
  }

  // ---------- the host's state ----------
  apply(st) {
    if (!st) return;
    const was = this.st;
    this.st = st; this.stAt = performance.now();
    // where the host put me (a new round, a new drone, back at a checkpoint)
    const pl = st.place && st.place[this.id];
    if (pl && pl[5] !== this.placeN) { this.placeN = pl[5]; this.placeMe(pl, st.roles[this.id]); }
    if (st.roles && st.roles[this.id] !== 'c') this.me = null;
    // phase changes: the countdown, GO, half time
    if (was && was.round !== st.round && st.ph === 'count') {
      const drive = st.roles[this.id] === 'c';
      this.big = { text: `ROUND ${st.round}`, sub: drive ? 'You drive: get a cart to the finish' : 'You fly: blow the carts up', col: CD_TEAM_COL[this.team] || '#fff', until: this.g.clock + 3.2 };
      this.lastCount = null;
    }
    if (was && was.ph === 'count' && st.ph === 'run') { sfx.playCue('go'); this.big = { text: 'GO!', col: '#5ae07a', until: this.g.clock + 1.2 }; }
    if (was && was.ph !== 'half' && st.ph === 'half') { sfx.playCue('whistle'); this.big = { text: 'HALF TIME', sub: 'The teams swap sides', col: '#ffd36a', until: this.g.clock + 6 }; }
    // (a cart the host says is wrecked: mine too, whatever my screen thought)
    this.syncButtons();
  }
  placeMe(pl, role) {
    const [x, y, z, yaw, air] = pl;
    if (role === 'c') {
      const hp = this.me && !this.me.wreck && this.me.hp != null ? this.me.hp : CD_CART.hp;
      this.me = makeCart(x, y, z, yaw);
      this.me.hp = hp;
      this.prev = { ...this.me }; this.acc = 0;
      this.droneLive = false;
      this.camSnap = true;
      this.wreckedAt = 0;
    } else if (role === 'd') {
      this.g.place({ x, y, z, yaw, air: !!air });
      this.droneLive = true; this.born = this.g.clock;
      this.me = null;
      if (air) sfx.playDrone('ready', null, 0.6);
    }
    this.syncButtons();
  }

  // others' carts: [id, x, y, z, yaw, v, steer, hp, flags (1 wrecked, 2 boosting), s, ms]
  snap(m) {
    const now = performance.now() / 1000;
    for (const e of m.c) {
      const id = e[0];
      let c = this.carts.get(id);
      if (!c) c = this.addCart(id);
      c.seen = now;
      const wasWreck = !!(c.fl & 1);
      c.hp = e[7]; c.fl = e[8]; c.s = e[9];
      if ((c.fl & 1) && !wasWreck) this.setWreck(c, true);
      else if (!(c.fl & 1) && wasWreck) this.setWreck(c, false);
      if (id === this.id) { if (this.me) { this.me.hp = c.hp; this.me.wreck = !!(c.fl & 1); } continue; }
      let t = now;
      const ts = e[10];
      if (Number.isFinite(ts) && ts >= 0) {
        if (ts === c.lastTs) continue;
        if (c.lastTs != null && ts < c.lastTs) { if (c.lastTs - ts < 5000) continue; c.off = null; c.buf.length = 0; }
        c.lastTs = ts;
        const trip = now - ts / 1000;
        c.off = c.off == null ? trip : Math.min(trip, c.off + 0.0003);
        t = ts / 1000 + c.off;
      }
      // (a jump: back at a checkpoint — no sliding across the map)
      const L = c.buf[c.buf.length - 1];
      if (L && Math.hypot(L[1] - e[1], L[3] - e[3]) > 25) c.buf.length = 0;
      c.buf.push([t, e[1], e[2], e[3], e[4], e[5], e[6]]);
      if (c.buf.length > 16) c.buf.shift();
    }
    // carts no longer in the round (the other team drives now)
    for (const [id, c] of this.carts) if (!m.c.some(e => e[0] === id)) { c.gone = (c.gone || 0) + 1; if (c.gone > 10) this.dropCart(id); } else c.gone = 0;
  }
  addCart(id) {
    const col = this.colorOf(id);
    const model = makeCartModel(col);
    // the driver: a helmeted figure in the team's colour on the left seat
    const U = model.userData;
    const suit = new THREE.MeshStandardMaterial({ color: col, roughness: 0.7 }), skin = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.5 });
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.36, 4, 10), suit); body.position.set(-0.27, 1.0, 0.18); body.castShadow = true; U.tilt.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), skin); head.position.set(-0.27, 1.46, 0.12); head.castShadow = true; U.tilt.add(head);
    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.05), new THREE.MeshStandardMaterial({ color: '#9fd8ff', roughness: 0.1, metalness: 0.4 })); visor.position.set(-0.27, 1.47, -0.02); U.tilt.add(visor);
    // a coloured flag on a whip at the back, so carts read from the air
    const whip = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.6, 5), new THREE.MeshStandardMaterial({ color: '#222' })); whip.position.set(0.5, 2.3, 1.0); U.tilt.add(whip);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.32), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); flag.position.set(0.5, 2.92, 1.25); flag.rotation.y = Math.PI / 2; U.tilt.add(flag);
    U.flag = flag;
    model.scale.setScalar(1.15);
    // (remember every material's colour: a wreck goes black, a new cart gets them back)
    model.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.userData.col = o.material.color.clone(); o.userData.em = o.material.emissive ? o.material.emissive.clone() : null; } });
    this.g.dress(model);        // (after the copies: a copied material loses the map's light)
    this.group.add(model);
    let tag = null;
    if (id !== this.id) {
      tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(this.g.nameOf(id), col), depthTest: false, transparent: true }));
      tag.scale.set(2.6, 0.65, 1); tag.position.set(0, 3.6, 0); tag.renderOrder = 5; model.add(tag);
    }
    const c = { id, model, buf: [], draw: null, hp: CD_CART.hp, fl: 0, s: 0, voice: null, smokeT: 0, tag, seen: 0 };
    this.carts.set(id, c);
    return c;
  }
  dropCart(id) {
    const c = this.carts.get(id);
    if (!c) return;
    this.group.remove(c.model);
    if (c.voice) c.voice.stop();
    this.carts.delete(id);
  }
  setWreck(c, on) {
    c.model.traverse(o => {
      if (!o.isMesh || !o.userData.col) return;
      if (on) { o.material.color.set(Math.random() < 0.5 ? '#151311' : '#1f1b17'); if (o.material.emissive) o.material.emissive.setRGB(0, 0, 0); }
      else { o.material.color.copy(o.userData.col); if (o.userData.em) o.material.emissive.copy(o.userData.em); }
    });
    c.model.userData.wheels[1].pivot.visible = !on;
    c.wreckRoll = on ? 0.12 : 0;
  }

  // ---------- events ----------
  fx(m) {
    if (m.k === 'boom') {
      const kills = m.kills || [], hits = m.hits || [];
      // (my own blast was shown the moment I set it off)
      if (!(m.id === this.id && this.ownBoom && performance.now() - this.ownBoom < 3000)) this.explode(m.x, m.y, m.z, kills.length ? 1.4 : 1);
      else if (kills.length) this.explode(m.x, m.y, m.z, 1.4);
      if (this.st && this.st.alive) this.st.alive = this.st.alive.filter(i => i !== m.id);
      if (m.id === this.id && this.droneLive) { this.droneLive = false; this.staticT = 0.9; }
      for (const [cid, dmg] of hits) {
        if (cid === this.id) { this.shake = Math.min(1.2, this.shake + dmg / 60); if (navigator.vibrate && this.g.settings.touch) { try { navigator.vibrate(80); } catch (e) { /* not allowed */ } } }
        const c = this.carts.get(cid);
        if (c) c.hit = 0.4;
      }
      for (const cid of kills) {
        const c = this.carts.get(cid);
        if (c) { this.setWreck(c, true); c.fl |= 1; }
        if (cid === this.id && this.me) { this.me.wreck = true; this.me.v = 0; this.wreckedAt = this.g.clock; }
        const mine = this.teamOf(m.id) === this.team;
        this.g.feedLine(`${this.g.nameOf(m.id)} blew up ${cid === this.id ? 'your' : this.g.nameOf(cid) + "'s"} cart`, mine ? '#5ae07a' : '#ff8a7a');
      }
      if (m.id === this.id && hits.length && !kills.length) this.g.feedLine(`Hit: ${hits.map(h => h[1]).reduce((a, b) => a + b, 0)} damage`, '#ffd36a');
      this.syncButtons();
    } else if (m.k === 'round') {
      const mine = m.w === this.team, name = CD_TEAM_NAME[m.w];
      const sub = m.why === 'finish' ? `${this.g.nameOf(m.by)} crossed the finish in ${fmt(m.time || 0)}` : m.why === 'time' ? 'Time is up: no cart got through' : 'The other team left';
      this.big = { text: `${name.toUpperCase()} WINS THE ROUND`, sub, col: CD_TEAM_COL[m.w], until: this.g.clock + 5 };
      sfx.playDrone(mine ? 'finish' : 'lap');
      this.droneLive = false;
      this.syncButtons();
    }
  }
  // a drone going off: a flash, a fireball, smoke, a few bits flung out, a boom (bigger when a cart goes up with it)
  explode(x, y, z, size = 1) {
    const low = this.g.gfx.effects === 'low', fx = { t: 0, x, y, z, size, parts: [] };
    const add = (o) => { this.group.add(o); return o; };
    const ball = (col, op) => add(new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })));
    fx.core = ball('#fff4d6', 1); fx.ball = ball('#ff7418', 0.85);
    fx.core.position.set(x, y, z); fx.ball.position.set(x, y, z);
    const n = low ? 8 : 20;
    for (let i = 0; i < n; i++) {
      const fire = i < n * 0.35, a = Math.random() * Math.PI * 2;
      const sp = add(new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: fire ? (Math.random() < 0.5 ? '#ffb040' : '#ff6a1a') : (Math.random() < 0.5 ? '#2c2926' : '#45403b'), transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending })));
      sp.position.set(x, y + 0.3, z);
      const sp2 = fire ? 7 : 2;
      fx.parts.push({ o: sp, fire, life: fire ? 0.7 + Math.random() * 0.5 : 3 + Math.random() * 3, age: 0, v: [Math.cos(a) * sp2 * Math.random() * size, (fire ? 3 : 2) + Math.random() * 3, Math.sin(a) * sp2 * Math.random() * size], s0: (fire ? 1.6 : 1.4) * size, s1: (fire ? 4.5 : 7) * size });
    }
    this.booms.push(fx);
    const pos = { x, y, z };
    if (size > 1.2) sfx.playBigBoom(pos); else sfx.playExplosion(pos);
    const d = this.g.camera.position.distanceTo(new THREE.Vector3(x, y, z));
    this.shake = Math.min(1.2, this.shake + clamp(1 - d / 60, 0, 1) * 0.6);
  }
  stepFx(dt) {
    for (let i = this.booms.length - 1; i >= 0; i--) {
      const fx = this.booms[i];
      fx.t += dt;
      const t = fx.t;
      if (fx.core) {
        fx.core.scale.setScalar((0.5 + Math.sqrt(Math.min(1, t / 0.25)) * 2.4) * fx.size); fx.core.material.opacity = Math.max(0, 1 - t / 0.35);
        fx.ball.scale.setScalar((0.8 + Math.sqrt(Math.min(1, t / 0.4)) * 4.5) * fx.size); fx.ball.position.y = fx.y + t * 1.5;
        fx.ball.material.opacity = Math.max(0, 0.85 * (1 - t / 1));
        if (t > 1.05) { for (const o of [fx.core, fx.ball]) { this.group.remove(o); o.geometry.dispose(); o.material.dispose(); } fx.core = fx.ball = null; }
      }
      for (let k = fx.parts.length - 1; k >= 0; k--) {
        const p = fx.parts[k];
        p.age += dt;
        const u = p.age / p.life;
        p.v[1] += (p.fire ? -2 : 0.6) * dt;
        const drag = Math.exp(-dt * 1.8);
        p.v[0] *= drag; p.v[2] *= drag;
        p.o.position.x += p.v[0] * dt; p.o.position.y += p.v[1] * dt; p.o.position.z += p.v[2] * dt;
        p.o.scale.setScalar(p.s0 + (p.s1 - p.s0) * Math.sqrt(Math.min(1, u)));
        p.o.material.opacity = Math.max(0, (p.fire ? 1 : 0.75) * (1 - u));
        if (u >= 1) { this.group.remove(p.o); p.o.material.dispose(); fx.parts.splice(k, 1); }
      }
      if (!fx.core && !fx.parts.length) this.booms.splice(i, 1);
    }
    // smoke from wrecks and badly damaged carts
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const p = this.puffs[i];
      p.age += dt;
      const u = p.age / p.life;
      p.o.position.y += (1.2 + u) * dt; p.o.position.x += p.w * dt;
      p.o.scale.setScalar((0.6 + u * 3.2) * p.k);
      p.o.material.opacity = Math.max(0, 0.55 * (1 - u));
      if (u >= 1) { this.group.remove(p.o); p.o.material.dispose(); this.puffs.splice(i, 1); }
    }
  }
  puff(x, y, z, fire) {
    if (this.puffs.length > (this.g.gfx.effects === 'low' ? 40 : 120)) return;
    // (fire: a wreck's flames; 'jet': a boosting cart's exhaust, small and cyan; else smoke)
    const jet = fire === 'jet';
    const o = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.tex, color: jet ? '#6fe6ff' : fire ? '#ff8a30' : '#2f2c29', transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending }));
    o.position.set(x + (Math.random() - 0.5) * 0.6, y, z + (Math.random() - 0.5) * 0.6);
    this.group.add(o);
    this.puffs.push({ o, age: 0, life: jet ? 0.3 : fire ? 0.6 : 2.4 + Math.random(), w: 0.4, k: jet ? 0.25 : 1 });
  }

  // ---------- each frame ----------
  update(dt) {
    const g = this.g, role = this.role;
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.staticT = Math.max(0, this.staticT - dt);
    if (role === 'c' && this.me) this.drive(dt);
    else if (this.voice) { this.voice.stop(); this.voice = null; }
    // my drone: a flat battery, or touching an enemy cart = boom
    if (role === 'd' && this.droneLive && !this.locked() && this.ph() === 'run') {
      const d = g.me;
      if (g.clock - this.born > (this.st.battery || 45)) this.detonate();
      else for (const c of this.carts.values()) {
        if (c.id === this.id || this.teamOf(c.id) === this.team || (c.fl & 1) || !c.draw) continue;
        // (where it is now, not where it is drawn: carried on along its way for the time it is drawn behind)
        const k = c.draw, ahead = k.v * INTERP;
        const now = { x: k.x - Math.sin(k.yaw) * ahead, y: k.y, z: k.z - Math.cos(k.yaw) * ahead, yaw: k.yaw };
        if (cartDist(now, d.p[0], d.p[1], d.p[2]) < BLAST.touch || cartDist(k, d.p[0], d.p[1], d.p[2]) < BLAST.touch) { this.detonate(); break; }
      }
    }
    this.drawCarts(dt);
    this.stepFx(dt);
  }
  // R / the reset button: a cart goes back to its checkpoint; a drone goes off where it is
  reset() {
    if (this.role === 'c' && this.me && !this.me.wreck && this.ph() === 'run') { this.g.transport.send({ t: 'reset' }); this.g.feedLine('Back to the last checkpoint', '#cfd8e0'); }
    else if (this.role === 'd') this.detonate();
  }
  fire() { if (this.role === 'd') this.detonate(); }
  // the drone crashed into something: it goes off there
  crashed(p) { if (this.role === 'd' && this.droneLive) this.detonate(p); }
  detonate(p) {
    if (!this.droneLive || this.locked()) return;
    const d = this.g.me, x = p ? p.x : d.p[0], y = p ? p.y : d.p[1], z = p ? p.z : d.p[2];
    this.droneLive = false;
    this.staticT = 0.9;
    this.g.transport.send({ t: 'boom', x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, z: Math.round(z * 100) / 100 });
    // (my own blast shows at once; the host's message for it is skipped)
    this.explode(x, y, z, 1);
    this.ownBoom = performance.now();
    this.syncButtons();
  }
  toggleCam() { this.camFar = !this.camFar; this.g.feedLine(this.camFar ? 'Camera: far' : 'Camera: near', '#cfd8e0'); }

  // the cart's controls: keyboard, game controller, touch sticks + the boost button
  cartInput() {
    const g = this.g, I = g.input, K = keyMap(g.settings.keys), has = (c) => I.keys.has(c);
    let thr = ((has(K.moveF) || has('ArrowUp')) ? 1 : 0) - ((has(K.moveB) || has('ArrowDown')) ? 1 : 0);
    let steer = ((has(K.moveR) || has('ArrowRight')) ? 1 : 0) - ((has(K.moveL) || has('ArrowLeft')) ? 1 : 0);
    let boost = has(K.jump) || has(K.walk) || has('ShiftRight') || this.boostHeld;
    if (g.chatOpen || g.paused) return { thr: 0, steer: 0, boost: false };
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) {
      if (!p || !p.connected || p.axes.length < 2) continue;
      const ax = p.axes[0] || 0, rt = p.buttons[7] ? p.buttons[7].value : 0, lt = p.buttons[6] ? p.buttons[6].value : 0;
      if (Math.abs(ax) > 0.12) steer = Math.sign(ax) * (Math.abs(ax) - 0.12) / 0.88;
      if (rt > 0.05 || lt > 0.05) thr = rt - lt;
      else if (Math.abs(p.axes[1] || 0) > 0.2) thr = -(p.axes[1]);
      if ((p.buttons[0] && p.buttons[0].pressed) || (p.buttons[5] && p.buttons[5].pressed)) boost = true;
      g.padUsed = true;
      break;
    }
    // touch: steering on a stick's left / right (the left one, else the right), the pedal on a stick's up / down (the
    // right one, else the left)
    const S = I.sticks;
    if (S.l || S.r) {
      const st = S.l || S.r, pd = S.r || S.l;
      if (Math.abs(st.x) > 0.08) steer = Math.sign(st.x) * Math.min(1, (Math.abs(st.x) - 0.08) / 0.8);
      if (Math.abs(pd.y) > 0.12) thr = Math.sign(pd.y) * Math.min(1, (Math.abs(pd.y) - 0.12) / 0.75);
    }
    return { thr, steer, boost };
  }
  drive(dt) {
    const c = this.me, g = this.g;
    const inp = this.cartInput();
    inp.lock = this.locked() || c.wreck;
    this.gas = inp.thr; this.steerIn = inp.steer;
    this.acc = Math.min(this.acc + dt, STEP * 10);
    let bump = 0;
    while (this.acc >= STEP) {
      this.prev = { x: c.x, y: c.y, z: c.z, yaw: c.yaw, pitch: c.pitch, roll: c.roll };
      if (!c.wreck) { const ev = cartStep(c, inp, STEP, g.md.col, this.road); if (ev.bump) bump = Math.max(bump, ev.bump); }
      this.acc -= STEP;
    }
    if (bump > 3) { this.shake = Math.min(1, this.shake + bump / 14); sfx.playDrone('bump', null, Math.min(1, bump / 10)); }
    // (sent to the host 25 times a second; flags: 2 boosting)
    this.sendT -= dt;
    if (this.sendT <= 0 && !c.wreck && (this.ph() === 'run' || this.ph() === 'end')) {
      this.sendT = SEND;
      const r2 = (v) => Math.round(v * 100) / 100;
      g.transport.send({ t: 'cs', s: [r2(c.x), r2(c.y), r2(c.z), Math.round(c.yaw * 1000) / 1000, r2(c.v), r2(c.steer), c.boosting ? 2 : 0, Math.round(performance.now())] });
    }
    // the engine
    if (!this.voice) this.voice = sfx.cartVoice(false);
    if (this.voice) this.voice.set(Math.abs(c.v) / CD_CART.road, c.wreck ? 0 : Math.abs(inp.thr) + (c.boosting ? 0.6 : 0), null);
    sfx.setListener(c.x, c.y + 1.5, c.z, c.yaw, 0);
  }
  // every cart: mine from its physics (between the last two steps), others from the host's updates, drawn INTERP behind
  drawCarts(dt) {
    const now = performance.now() / 1000, rt = now - INTERP, cam = this.g.camera.position;
    if (this.me) {
      let c = this.carts.get(this.id);
      if (!c) c = this.addCart(this.id);
      const a = this.prev || this.me, b = this.me, k = this.acc / STEP;
      c.draw = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + wrapA(b.yaw - a.yaw) * k, v: b.v, steer: b.steer, pitch: b.pitch, roll: b.roll, boost: b.boosting };
      c.seen = now;
      if (!!(c.fl & 1) !== !!b.wreck) { this.setWreck(c, !!b.wreck); c.fl = b.wreck ? 1 : 0; }
    } else if (this.carts.has(this.id) && this.role !== 'c') this.dropCart(this.id);
    let voices = 0;
    const list = [...this.carts.values()].sort((p, q) => (p.draw ? Math.hypot(p.draw.x - cam.x, p.draw.z - cam.z) : 1e9) - (q.draw ? Math.hypot(q.draw.x - cam.x, q.draw.z - cam.z) : 1e9));
    for (const c of list) {
      if (c.id !== this.id) {
        const b = c.buf;
        if (!b.length || now - c.seen > 3) { c.model.visible = false; continue; }
        let a = b[0], e = b[b.length - 1], t;
        if (b.length > 1 && rt >= e[0]) { a = b[b.length - 2]; t = 1 + Math.min(0.15, rt - e[0]) / Math.max(0.02, e[0] - a[0]); }
        else {
          for (let i = 0; i < b.length - 1; i++) if (b[i][0] <= rt && b[i + 1][0] >= rt) { a = b[i]; e = b[i + 1]; break; }
          t = e[0] > a[0] ? clamp((rt - a[0]) / (e[0] - a[0]), 0, 1) : 1;
        }
        if (c.fl & 1) t = Math.min(1, t);
        const x = a[1] + (e[1] - a[1]) * t, z = a[3] + (e[3] - a[3]) * t;
        const col = this.g.md.col, fx = -Math.sin(e[4]), fz = -Math.cos(e[4]), rx = Math.cos(e[4]), rz = -Math.sin(e[4]);
        c.draw = { x, y: col.heightAt(x, z), z, yaw: a[4] + wrapA(e[4] - a[4]) * t, v: a[5] + (e[5] - a[5]) * Math.min(1, t), steer: e[6], boost: !!(c.fl & 2),
          pitch: Math.atan2(col.heightAt(x + fx, z + fz) - col.heightAt(x - fx, z - fz), 2), roll: Math.atan2(col.heightAt(x + rx * 0.6, z + rz * 0.6) - col.heightAt(x - rx * 0.6, z - rz * 0.6), 1.2) };
      }
      const d = c.draw;
      if (!d) continue;
      const m = c.model, U = m.userData;
      m.visible = true;
      m.position.set(d.x, d.y, d.z);
      m.rotation.set(0, d.yaw, 0);
      c.pitch = (c.pitch ?? d.pitch) + (clamp(d.pitch, -0.5, 0.5) - (c.pitch ?? d.pitch)) * Math.min(1, dt * 12);
      c.roll = (c.roll ?? d.roll) + (clamp(d.roll, -0.35, 0.35) + (c.wreckRoll || 0) - (c.roll ?? d.roll)) * Math.min(1, dt * 12);
      U.tilt.rotation.set(c.pitch, 0, c.roll);
      c.steerV = (c.steerV || 0) + ((c.fl & 1 ? 0 : d.steer || 0) - (c.steerV || 0)) * Math.min(1, dt * 10);
      for (const w of U.wheels) { w.spin.rotation.x -= (c.fl & 1 ? 0 : d.v) * dt / 0.22; if (w.front) w.pivot.rotation.y = -c.steerV * 0.45; }
      U.wheelGrp.rotation.z = c.steerV * 1.4;
      if (U.flag) U.flag.rotation.x = Math.sin(now * 9 + d.x) * 0.15 * Math.min(1, Math.abs(d.v) / 6);
      // smoke: a wreck burns, a badly hurt cart smokes, a boosting cart puffs
      c.smokeT -= dt;
      if (c.smokeT <= 0) {
        const fxk = this.g.gfx.effects === 'low' ? 2 : 1;
        if (c.fl & 1) { c.smokeT = 0.12 * fxk; this.puff(d.x, d.y + 1, d.z, Math.random() < 0.35); }
        else if (c.hp < 45) { c.smokeT = 0.25 * fxk; this.puff(d.x - Math.sin(d.yaw) * -1, d.y + 0.9, d.z - Math.cos(d.yaw) * -1, false); }
        else if (d.boost) { c.smokeT = 0.08 * fxk; this.puff(d.x + Math.sin(d.yaw) * 1.5, d.y + 0.35, d.z + Math.cos(d.yaw) * 1.5, 'jet'); }
        else c.smokeT = 0.2;
      }
      // engines: my own is not positional; the nearest three others are heard
      if (c.id !== this.id) {
        if (voices < 3 && Math.hypot(d.x - cam.x, d.z - cam.z) < 90 && !(c.fl & 1)) {
          voices++;
          if (!c.voice) c.voice = sfx.cartVoice(true);
          if (c.voice) c.voice.set(Math.abs(d.v) / CD_CART.road, Math.min(1, Math.abs(d.v) / 4) + (d.boost ? 0.5 : 0), { x: d.x, y: d.y + 0.6, z: d.z });
        } else if (c.voice) { c.voice.stop(); c.voice = null; }
      }
    }
  }

  // ---------- the camera ----------
  // returns true when it has placed the camera (driving, wrecked, waiting for a drone, between rounds)
  camera(dt) {
    const g = this.g, cam = g.camera, role = this.role, ph = this.ph();
    if (!this.frozen()) { this.camSnap = true; return false; }
    if (Math.abs(cam.fov - 72) > 0.1) { cam.fov = 72; cam.updateProjectionMatrix(); }
    const me = this.carts.get(this.id);
    if (role === 'c' && me && me.draw) {
      const d = me.draw, col = g.md.col;
      if (this.camYaw == null || this.camSnap) { this.camYaw = d.yaw; this.camDist = 0; this.camSnap = false; }
      else this.camYaw += wrapA(d.yaw - this.camYaw) * (1 - Math.exp(-dt / (d.v < -0.5 ? 0.6 : 0.22)));
      const wreck = !!(me.fl & 1);
      if (wreck) this.camYaw += dt * 0.5;
      const back = (this.camFar ? 9.5 : 6.4) + Math.min(2, Math.max(0, d.v) * 0.06), up = this.camFar ? 3.6 : 2.6;
      const ox = d.x, oy = d.y + 1.4, oz = d.z;
      const tx = d.x + Math.sin(this.camYaw) * back, tz = d.z + Math.cos(this.camYaw) * back;
      const ty = Math.max(col.heightAt(tx, tz) + 1.2, d.y + up);
      const len = Math.hypot(tx - ox, ty - oy, tz - oz), steps = Math.ceil(len / 0.2);
      let reach = 1;
      for (let i = 1; i <= steps; i++) { const k = i / steps; if (!col.free(ox + (tx - ox) * k, oy + (ty - oy) * k, oz + (tz - oz) * k, 0.25)) { reach = Math.max(0.15, (i - 1) / steps); break; } }
      this.camDist = reach < this.camDist || !this.camDist ? reach : this.camDist + (reach - this.camDist) * (1 - Math.exp(-dt / 0.3));
      const k = this.camDist;
      cam.position.set(ox + (tx - ox) * k, oy + (ty - oy) * k, oz + (tz - oz) * k);
      const fy = -Math.sin(this.camYaw), fz = -Math.cos(this.camYaw);
      cam.lookAt(d.x + fy * 5, d.y + 1.2, d.z + fz * 5);
      if (this.shake > 0) { cam.position.y += Math.sin(g.clock * 41) * this.shake * 0.12; cam.rotateZ(Math.sin(g.clock * 37) * this.shake * 0.03); }
      g.myModel.root.visible = false;
      return true;
    }
    // no cart, no drone right now: a look over the road at the carts (the nearest cart of the other team, else any)
    let tgt = null;
    for (const c of this.carts.values()) if (c.draw && c.model.visible && (!tgt || (this.teamOf(c.id) !== this.team && this.teamOf(tgt.id) === this.team) || (c.s > tgt.s && this.teamOf(c.id) === this.teamOf(tgt.id)))) tgt = c;
    const look = tgt ? tgt.draw : { x: this.M.cdStart[0].x, y: this.g.md.col.heightAt(this.M.cdStart[0].x, this.M.cdStart[0].z), z: this.M.cdStart[0].z, yaw: this.M.cdStart[0].yaw };
    const a = (this.orbit = (this.orbit || 0) + dt * 0.12);
    const want = new THREE.Vector3(look.x + Math.sin(a) * 26, look.y + 16, look.z + Math.cos(a) * 26);
    if (this.camSnap || ph === 'wait') { cam.position.copy(want); this.camSnap = false; }
    else cam.position.lerp(want, 1 - Math.exp(-dt / 0.6));
    cam.lookAt(look.x, look.y + 1, look.z);
    g.myModel.root.visible = false;
    return true;
  }
  staticK() { return this.staticT > 0 ? Math.min(1, this.staticT / 0.5) : 0; }

  // ---------- the display ----------
  osd(c, W, H, txt, big, dt) {
    const st = this.st, g = this.g;
    if (!st) return;
    const touch = !!g.settings.touch, cx = W / 2, cy = H / 2, role = this.role, ph = st.ph, team = this.team;
    const top = touch ? 70 : 24;
    // the top line: round · clock · score
    const left = this.left();
    const rTxt = ph === 'wait' ? 'WAITING FOR PLAYERS' : ph === 'half' ? 'HALF TIME' : `ROUND ${st.round}/${st.rounds}`;
    txt(`${rTxt}  ·  ${ph === 'run' ? fmt(left) : ph === 'count' ? 'GET READY' : '--:--'}`, cx, top, 'center', '#ffffff', big);
    const sc = st.score || { A: 0, B: 0 };
    c.font = `700 ${big}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
    txt(`ORANGE ${sc.A}`, cx - big * 0.8, top + big * 1.35, 'right', CD_TEAM_COL.A, big);
    txt('–', cx, top + big * 1.35, 'center', '#ffffff', big);
    txt(`${sc.B} BLUE`, cx + big * 0.8, top + big * 1.35, 'left', CD_TEAM_COL.B, big);
    if (role) txt(role === 'c' ? 'YOU DRIVE' : 'YOU FLY', cx, top + big * 2.6, 'center', CD_TEAM_COL[team] || '#fff', big * 0.8);
    // the road: start → finish, every cart on it
    const bw = Math.min(W * 0.5, 460), bx = cx - bw / 2, by = top + big * 3.6, fin = st.fin || 1;
    c.fillStyle = 'rgba(0,0,0,0.4)'; c.fillRect(bx - 2, by - 4, bw + 4, 8);
    c.fillStyle = 'rgba(255,255,255,0.35)'; c.fillRect(bx, by - 1, bw, 2);
    for (const cp of this.M.cdCps) { c.fillStyle = 'rgba(255,255,255,0.5)'; c.fillRect(bx + bw * cp / fin - 1, by - 3, 2, 6); }
    c.fillStyle = '#ffd23a'; c.fillRect(bx + bw - 2, by - 6, 4, 12);
    for (const k of this.carts.values()) {
      if (!k.draw || !k.model.visible) continue;
      const s = k.id === this.id && this.me ? this.me.s : k.s;
      const px = bx + bw * clamp(s / fin, 0, 1);
      c.fillStyle = k.fl & 1 ? '#555' : CD_TEAM_COL[this.teamOf(k.id)] || '#fff';
      c.beginPath(); c.arc(px, by, k.id === this.id ? 6 : 4.5, 0, Math.PI * 2); c.fill();
      if (k.id === this.id) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke(); }
    }
    // the countdown
    if (ph === 'count') {
      const n = Math.ceil(left);
      if (n !== this.lastCount && n > 0 && n <= 3) { sfx.playCue('count'); this.lastCount = n; }
      if (n >= 1 && n <= 3) txt(String(n), cx, cy + H * 0.04, 'center', '#ffd36a', big * 4);
    }
    // driving: health, boost, speed, drones close by
    const bottom = H - (touch ? 30 : 34);
    if (role === 'c' && this.me) {
      const k = this.me, hp = clamp(k.hp ?? CD_CART.hp, 0, CD_CART.hp) / CD_CART.hp;
      const w = Math.min(220, W * 0.26), x0 = touch ? cx - w / 2 : 24, y0 = touch ? H - 150 : bottom - big * 1.6;
      txt('HEALTH', x0, y0 - big * 0.9, 'left', '#cfd8e0', big * 0.7);
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x0, y0 - 6, w, 12);
      c.fillStyle = hp > 0.5 ? '#5ae07a' : hp > 0.25 ? '#ffd36a' : '#ff6b5a'; c.fillRect(x0, y0 - 6, w * hp, 12);
      const y1 = y0 + big * 1.6;
      txt(touch ? 'BOOST' : `BOOST (${keyLabel(keyMap(g.settings.keys).jump)})`, x0, y1 - big * 0.9, 'left', '#cfd8e0', big * 0.7);
      c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x0, y1 - 5, w, 10);
      c.fillStyle = k.boosting ? '#ffffff' : k.boost > CD_CART.minBoost ? '#4ff0e0' : '#5d6d70'; c.fillRect(x0, y1 - 5, w * k.boost / CD_CART.tank, 10);
      if (!touch) txt(`${String(Math.round(Math.abs(k.v) * 3.6)).padStart(3)} KM/H`, W - 24, bottom, 'right', k.boosting ? '#4ff0e0' : '#ffffff', big * 1.2);
      else txt(`${Math.round(Math.abs(k.v) * 3.6)} KM/H`, cx, y0 - big * 2, 'center', k.boosting ? '#4ff0e0' : '#ffffff', big);
      // drones near: a warning with arrows pointing at them
      let warn = 0;
      for (const r of g.remotes.values()) {
        if (!r.model.root.visible || this.teamOf(r.id) === team) continue;
        const dist = r.p.distanceTo(g.camera.position);
        if (dist > 55) continue;
        warn++;
        this.arrow(c, W, H, r.p, '#ff6b5a', `${Math.round(dist)} M`, txt, big);
      }
      if (warn && !k.wreck) txt('DRONE!', cx, cy - H * 0.22, 'center', '#ff6b5a', big * 1.4);
      if (k.wreck || (this.carts.get(this.id) && (this.carts.get(this.id).fl & 1))) {
        const nx = st.next && st.next[this.id];
        txt('WRECKED', cx, cy - big, 'center', '#ff6b5a', big * 2);
        txt(nx != null ? `Back at the checkpoint in ${Math.max(0, Math.ceil(nx - (performance.now() - this.stAt) / 1000))}` : 'Back at the checkpoint soon', cx, cy + big * 1.2, 'center', '#ffffff', big);
      }
    }
    // flying: the battery, markers on the carts to hit
    if (role === 'd') {
      if (this.droneLive && ph !== 'count') {
        const bat = clamp(1 - (g.clock - this.born) / (st.battery || 45), 0, 1);
        const w = Math.min(200, W * 0.24), x0 = touch ? cx - w / 2 : 24, y0 = touch ? H - 120 : bottom;
        txt('BATTERY', x0, y0 - big * 0.9, 'left', '#cfd8e0', big * 0.7);
        c.fillStyle = 'rgba(0,0,0,0.5)'; c.fillRect(x0, y0 - 5, w, 10);
        c.fillStyle = bat > 0.3 ? '#5ae07a' : '#ff6b5a'; c.fillRect(x0, y0 - 5, w * bat, 10);
        if (!touch) txt(`${keyLabel(keyMap(g.settings.keys).reload)} / CLICK: DETONATE`, W - 24, bottom, 'right', '#ffd36a', big * 0.8);
      }
      if (this.droneLive) for (const k of this.carts.values()) {
        if (!k.draw || !k.model.visible || this.teamOf(k.id) === team || (k.fl & 1)) continue;
        this.mark(c, W, H, k.draw, txt, big);
      }
      if (!this.droneLive && (ph === 'run' || ph === 'end')) {
        const nx = st.next && st.next[this.id];
        if (ph === 'run') txt(nx != null ? `NEW DRONE IN ${Math.max(0, Math.ceil(nx - (performance.now() - this.stAt) / 1000))}` : 'NEW DRONE SOON', cx, cy + H * 0.18, 'center', '#ffffff', big * 1.2);
      }
    }
    // the scoreboard (Tab / the list button)
    if (g.boardOpen || g.input.keys.has('__board') || ph === 'half') this.board(c, W, H, txt, big);
    if (this.big && g.clock < this.big.until) {
      txt(this.big.text, cx, cy - H * 0.2, 'center', this.big.col || '#ffd36a', big * 2.2);
      if (this.big.sub) txt(this.big.sub, cx, cy - H * 0.2 + big * 2.2, 'center', '#ffffff', big);
    }
  }
  board(c, W, H, txt, big) {
    const rows = (this.st.stats || []);
    let y = H * 0.36;
    const x0 = W / 2 - big * 14;
    txt('PLAYER', x0, y, 'left', '#9fd8ff', big * 0.75); txt('CARTS HIT', x0 + big * 12, y, 'left', '#9fd8ff', big * 0.75); txt('WRECKED', x0 + big * 19, y, 'left', '#9fd8ff', big * 0.75); txt('FINISHES', x0 + big * 25, y, 'left', '#9fd8ff', big * 0.75);
    y += big * 1.3;
    for (const t of ['A', 'B']) for (const r of rows.filter(q => q[2] === t)) {
      const col = r[0] === this.id ? '#ffffff' : CD_TEAM_COL[t];
      txt(String(r[1]).slice(0, 14), x0, y, 'left', col, big * 0.8);
      txt(String(r[3]), x0 + big * 12, y, 'left', col, big * 0.8); txt(String(r[4]), x0 + big * 19, y, 'left', col, big * 0.8); txt(String(r[6]), x0 + big * 25, y, 'left', col, big * 0.8);
      y += big * 1.1;
    }
  }
  // a box round a cart to hit (or an arrow at the edge pointing to it)
  mark(c, W, H, d, txt, big) {
    const v = new THREE.Vector3(d.x, d.y + 1, d.z), dist = v.distanceTo(this.g.camera.position);
    v.project(this.g.camera);
    const x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    if (v.z < 1 && x > 20 && x < W - 20 && y > 20 && y < H - 20) {
      const s = clamp(500 / Math.max(1, dist), 8, 40);
      c.strokeStyle = '#ff6b5a'; c.lineWidth = 2;
      c.beginPath();
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(x + a * s, y + b * s * 0.5); c.lineTo(x + a * s, y + b * s); c.lineTo(x + a * s * 0.5, y + b * s); }
      c.stroke();
      txt(`${Math.round(dist)} M`, x, y + s + 12, 'center', '#ff6b5a', big * 0.7);
    } else this.arrow(c, W, H, new THREE.Vector3(d.x, d.y + 1, d.z), '#ff6b5a', `${Math.round(dist)} M`, txt, big);
  }
  arrow(c, W, H, p, col, label, txt, big) {
    const v = p.clone().project(this.g.camera);
    let dx = v.x * W / 2, dy = -v.y * H / 2;
    if (v.z > 1) { dx = -dx; dy = -dy; if (Math.abs(dx) < 1 && Math.abs(dy) < 1) dy = 1; }
    const on = v.z < 1 && Math.abs(dx) < W / 2 - 20 && Math.abs(dy) < H / 2 - 20;
    if (on) return;
    const a = Math.atan2(dy, dx), r = Math.min(W, H) * 0.32;
    const ax = W / 2 + Math.cos(a) * r, ay = H / 2 + Math.sin(a) * r;
    c.save(); c.translate(ax, ay); c.rotate(a); c.fillStyle = col;
    c.beginPath(); c.moveTo(14, 0); c.lineTo(-7, -10); c.lineTo(-3, 0); c.lineTo(-7, 10); c.closePath(); c.fill();
    c.restore();
    if (label) txt(label, ax, ay + 20, 'center', col, big * 0.65);
  }
  tips() {
    const t = !!this.g.settings.touch, K = keyMap(this.g.settings.keys), L = (a) => keyLabel(K[a]);
    if (this.role === 'c') {
      if (t) return ['Left stick: steer   ·   Right stick: gas / brake   ·   hold the boost button for speed', 'Reach the finish line before the clock runs out. Drones are after you!'];
      return [`${L('moveF')}/${L('moveB')} gas / brake · ${L('moveL')}/${L('moveR')} steer · ${L('jump')} or ${L('walk')} boost · ${L('reload')} back to the checkpoint · C camera`, 'Reach the finish line before the clock runs out. Drones are after you!'];
    }
    if (this.role === 'd') {
      if (t) return ['Fly into a cart of the other team: your drone blows up on contact. The red button sets it off', 'A new drone comes a few seconds after each blast, further down the road'];
      return [`Fly into a cart: it blows up on contact · click or ${L('reload')} to set it off · ${L('moveF')}/${L('moveB')} ${L('moveL')}/${L('moveR')} fly · ${L('jump')}/${L('walk')} up / down · mouse turns`, 'A new drone comes a few seconds after each blast, further down the road'];
    }
    return ['Carts vs Drones: one team drives to the finish, the other flies kamikaze drones. The sides swap at half time'];
  }
}
