// Laser drones on your screen (owner's request, v6.2): the part of the drone game (drone.js) that only the Laser Arena
// uses. Your drone flies in the easier, slower 'laser' flight mode (dronephys.js FLIGHT.laser); the mouse turns it and
// aims up / down; a click (the fire button on phones, RT / RB on a controller) fires a laser — once every 3 s. The host
// (laserhost.js) decides every hit. The first LZ.safe s of a round nobody's laser works: "GO!", the ring fills up, "FIGHT!".
// Blown up = out until the round ends: you watch the others (click: the next pilot)
// or fly round the waiting room behind the glass (E / the room button), where lasers do no harm. Between rounds
// everyone is in the waiting room; at the start of a round everyone is put on an arena pad.
import * as THREE from 'three';
import { spawnFor } from './dronemaps.js';
import { rayDist, rayPoint, qypr, qrot, droneHeading } from './dronephys.js';
import { LZ } from './laserhost.js';
import { radialTexture } from './textures.js';
import { keyMap, keyLabel } from './keys.js';
import * as sfx from './audio.js';
import { icon } from './icons.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const r2 = (v) => Math.round(v * 100) / 100;
const AIM = { min: -0.85, max: 0.6 };       // how far the camera (and the laser) can look down / up (rad)
const ASSIST = { touch: 0.14, pad: 0.09, mouse: 0.04 };   // aim help (rad): a little on PC, more on phones
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class LaserClient {
  constructor(g) {
    this.g = g;
    this.st = null; this.stAt = 0;
    this.where = 'room';          // room (the waiting room) | arena | spec (watching)
    this.dead = false;            // blown up this round
    this.aim = 0;                 // the camera's (and the laser's) pitch
    this.readyAt = 0;             // when the next shot is ready (performance.now ms)
    this.beams = [];
    this.specId = null;
    this.hitMark = 0;
    this.banner = null;
    this.toRoomAt = 0; this.toSpecAt = 0;
    this.wasReady = true;
    this.safeOn = false;          // the lasers are still off (the start of a round)
    this.safeDone = 0;            // the last round whose lasers came on (a late message can't switch them off again)
    g.root.classList.add('lz');
    for (const [id, name] of [['fpv-fire', 'aim'], ['fpv-next', 'next'], ['fpv-room', 'team'], ['fpv-watch', 'camera']]) { const el = document.getElementById(id); if (el) el.innerHTML = icon(name); }
    this.glowTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    this.syncButtons();
  }
  destroy() {
    for (const b of this.beams) this.g.scene.remove(b.o);
    this.g.root.classList.remove('lz', 'lz-spec', 'lz-room', 'lz-out', 'lz-safe');
  }
  me() { return this.g.myId; }
  alive(id) { const st = this.st; return !!st && (st.alive || []).includes(id); }
  phase() { return this.st ? this.st.ph : 'wait'; }
  left() { return this.st ? Math.max(0, this.st.left - (this.st.ph === 'wait' ? 0 : (performance.now() - this.stAt) / 1000)) : 0; }
  // s until the lasers work in this round (0 = they do); worked out here too, so it also holds on a game server from before v15.9
  safeLen() { return this.st && Number.isFinite(this.st.safe) ? this.st.safe : LZ.safe; }
  safeLeft() { return this.phase() === 'fight' ? Math.max(0, this.safeLen() - (LZ.roundTime - this.left())) : 0; }
  locked() { return this.where === 'spec' || (this.where === 'arena' && this.phase() === 'count'); }
  // my drone isn't flown at all: watching, or just blown up (the wreck is gone)
  frozen() { return this.where === 'spec' || (this.dead && this.where === 'arena'); }

  // ---------- the host's state ----------
  apply(st) {
    if (!st) return;
    const prev = this.st, me = this.me();
    this.st = st; this.stAt = performance.now();
    const newRound = !prev || st.round !== prev.round;
    if (st.ph === 'count' && newRound) {
      this.dead = false; this.banner = null; this.toRoomAt = 0; this.toSpecAt = 0;
      this.readyAt = 0;
      if (this.alive(me)) this.toArena(); else this.toRoom();
      this.lastCount = null;
    } else if (!prev) {
      // (just joined): in the round if it is counting down with you in it, otherwise in the waiting room
      if ((st.ph === 'count' || st.ph === 'fight') && this.alive(me)) this.toArena(); else this.toRoom();
    } else if (st.ph === 'fight' && prev.ph === 'count') { sfx.playCue('go'); this.g.goFlash = 1.2; }
    // (the start of a round: my laser is ready when everyone's is)
    const safe = this.safeLeft();
    if (safe > 0 && this.safeDone !== st.round) { this.safeOn = true; if (this.alive(me)) { this.readyAt = performance.now() + safe * 1000; this.wasReady = false; } }
    if (st.ph === 'end' && prev && prev.ph !== 'end') this.toRoomAt = performance.now() + 2500;
    // (watching someone who is out: the next one)
    if (this.where === 'spec' && this.specId && !this.alive(this.specId)) this.nextSpec();
    this.syncButtons();
  }
  toArena() {
    this.where = 'arena';
    this.g.place(spawnFor(this.g.md, this.g.slot));
    this.aim = 0;
    this.syncButtons();
  }
  toRoom() {
    const R = this.g.md.room || this.g.md.spawns;
    this.where = 'room';
    this.g.place({ ...R[((this.g.slot % R.length) + R.length) % R.length] });
    this.aim = 0;
    this.syncButtons();
  }
  toSpec() {
    if (this.phase() !== 'fight') { this.toRoom(); return; }
    this.where = 'spec';
    if (!this.specId || !this.alive(this.specId)) this.nextSpec();
    this.g.camPos.set(this.g.me.p[0], this.g.me.p[1] + 2, this.g.me.p[2]);
    this.syncButtons();
  }
  nextSpec(dir = 1) {
    const ids = (this.st ? this.st.alive : []).filter(id => id !== this.me());
    if (!ids.length) { this.specId = null; return; }
    const i = ids.indexOf(this.specId);
    this.specId = ids[((i < 0 ? 0 : i + dir) % ids.length + ids.length) % ids.length];
  }
  syncButtons() {
    const r = this.g.root, out = this.phase() === 'fight' && !this.alive(this.me());
    r.classList.toggle('lz-spec', this.where === 'spec');
    r.classList.toggle('lz-room', this.where === 'room');
    r.classList.toggle('lz-out', out);
    r.classList.toggle('lz-safe', this.where === 'arena' && (this.safeOn || this.phase() === 'count'));
  }

  // E / the room button: between watching and the waiting room (only while out of a round)
  toggleRoom() {
    if (this.where === 'spec') this.toRoom();
    else if (this.where === 'room' && this.phase() === 'fight' && !this.alive(this.me())) this.toSpec();
  }
  reset() {
    if (this.where === 'room') this.toRoom();
    else if (this.where === 'spec') this.nextSpec();
  }

  // ---------- firing ----------
  fire() {
    const g = this.g;
    if (this.where === 'spec') { this.nextSpec(); return; }
    if (this.locked() || this.frozen() || g.paused) return;
    const now = performance.now();
    if (now < this.readyAt) { sfx.playClick && sfx.playClick(); return; }
    this.readyAt = now + (this.st && this.st.cool ? this.st.cool : LZ.cool) * 1000;
    this.wasReady = false;
    const P = g.me.p;
    let dir = this.aimDir();
    // (from just under the camera and a little to the right, like a gun slung under the drone: you see your own beam)
    const rt = [Math.cos(droneHeading(g.rq)), 0, -Math.sin(droneHeading(g.rq))];
    const o = [P[0] + dir[0] * 0.3 + rt[0] * 0.12, P[1] + dir[1] * 0.3 - 0.1, P[2] + dir[2] * 0.3 + rt[2] * 0.12];
    const col = g.md.col;
    const fighting = this.where === 'arena' && this.phase() === 'fight' && this.alive(this.me());
    // a little help aiming: the drone nearest the crosshair, if it is close enough to it and in plain view
    if (fighting) {
      const lim = g.settings.touch ? ASSIST.touch : g.padUsed ? ASSIST.pad : ASSIST.mouse;
      let best = null;
      for (const r of g.remotes.values()) {
        if (!this.targetable(r)) continue;
        const v = [r.p.x - o[0], r.p.y - o[1], r.p.z - o[2]], L = Math.hypot(v[0], v[1], v[2]);
        if (L < 1 || L > LZ.range) continue;
        const a = Math.acos(clamp((v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2]) / L, -1, 1));
        if (a < lim && (!best || a < best.a) && rayDist(col, o, v.map(c => c / L), L) >= L - 0.8) best = { a, v: v.map(c => c / L) };
      }
      if (best) dir = best.v;
    }
    let end = rayDist(col, o, dir, LZ.range), hit = null;
    if (fighting) {
      for (const r of g.remotes.values()) {
        if (!this.targetable(r)) continue;
        const q = rayPoint(o, dir, [r.p.x, r.p.y, r.p.z]);
        if (q.dist < LZ.hitR && q.s < end && (!hit || q.s < hit.s)) hit = { id: r.id, s: q.s };
      }
    }
    if (hit) end = hit.s;
    const e = [o[0] + dir[0] * end, o[1] + dir[1] * end, o[2] + dir[2] * end];
    // (my own beam is drawn from a little ahead and thinner: right at the camera its glow filled the screen)
    this.beam([o[0] + dir[0] * 1.2, o[1] + dir[1] * 1.2, o[2] + dir[2] * 1.2], e, g.colorOf(this.me()), !hit && end < LZ.range - 0.5, true);
    sfx.playDrone('laser', null, 0.8);
    g.shake = Math.min(1, g.shake + 0.15);
    g.transport.send({ t: 'zap', o: o.map(r2), d: dir.map(v => Math.round(v * 1e4) / 1e4), hit: hit ? hit.id : undefined });
  }
  // the way the laser goes: where the drone faces, tipped up / down by the aim
  aimDir() { return qrot(qypr(droneHeading(this.g.rq), this.aim, 0), [0, 0, -1]); }
  targetable(r) { return r.model.root.visible && this.alive(r.id) && !(r.flags & 4); }

  // somebody's name only while I can see their drone (v16.0: names were drawn through walls and gave everyone away);
  // out of the round (watching, the waiting room) they show as before. Looked at every 0.15 s: lines of sight cost
  nameShown(r, cam) {
    if (this.where !== 'arena') return true;
    const now = performance.now();
    if (!(now < r.nameAt)) {
      const v = [r.p.x - cam.x, r.p.y - cam.y, r.p.z - cam.z], L = Math.hypot(v[0], v[1], v[2]);
      r.nameAt = now + 150;
      r.inView = L < 1 || rayDist(this.g.md.col, [cam.x, cam.y, cam.z], v.map(c => c / L), L) >= L - 0.6;
    }
    return r.inView;
  }

  // a beam from o to e (fading), a flash where it starts, sparks where it hits something
  beam(o, e, color, sparks, mine = false) {
    const g = this.g, A = new THREE.Vector3(...o), B = new THREE.Vector3(...e), L = Math.max(0.05, A.distanceTo(B));
    const grp = new THREE.Group();
    const geo = new THREE.CylinderGeometry(1, 1, L, 8, 1, true);
    const core = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, toneMapped: false, depthWrite: false }));
    const w = mine ? 0.55 : 1;
    core.scale.set(0.03 * w, 1, 0.03 * w);
    const halo = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(1.4), transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, toneMapped: false, depthWrite: false }));
    halo.scale.set(0.11 * w, 1, 0.11 * w);
    const outer = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    outer.scale.set(0.35, 1, 0.35);
    for (const m of mine ? [halo, core] : [outer, halo, core]) grp.add(m);
    grp.position.copy(A).add(B).multiplyScalar(0.5);
    grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
    const flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    flash.position.copy(A); flash.scale.setScalar(mine ? 0.001 : 1.1);
    const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    tip.position.copy(B); tip.scale.setScalar(1.6);
    const o3 = new THREE.Group(); o3.add(grp, flash, tip);
    g.scene.add(o3);
    this.beams.push({ o: o3, grp, mats: [core, halo, outer, flash, tip].map(m => m.material), base: [1, 0.8, 0.22, 1, 1], t: 0, life: 0.42 });
    if (sparks) g.burst({ x: e[0], y: e[1], z: e[2] }, false);
  }
  // a drone blowing up: a white flash, a fireball in its colour, sparks, smoke, bits flying
  explode(p, color) {
    const g = this.g;
    g.burst(p, false); g.burst(p, false);
    const add = (c, s0, s1, life, blend = THREE.AdditiveBlending, v = [0, 0, 0], grav = 0) => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: c, transparent: true, blending: blend, depthWrite: false }));
      sp.position.set(p.x, p.y, p.z); sp.scale.setScalar(s0); g.scene.add(sp);
      this.beams.push({ o: sp, sprite: true, s0, s1, v, grav, mats: [sp.material], base: [1], t: 0, life });
    };
    add('#ffffff', 2, 7, 0.18);
    add('#ffb050', 1, 5.5, 0.6);
    add(color, 0.8, 4, 0.8);
    for (let i = 0; i < 8; i++) add('#ffcc66', 0.45, 0.15, 0.7 + Math.random() * 0.5, THREE.AdditiveBlending, [(Math.random() - 0.5) * 12, Math.random() * 8, (Math.random() - 0.5) * 12], 9);
    add('#3a3640', 1.2, 6, 2.4, THREE.NormalBlending, [0, 1.2, 0]);
    const d = Math.hypot(p.x - g.me.p[0], p.y - g.me.p[1], p.z - g.me.p[2]);
    g.shake = Math.min(1, g.shake + Math.max(0, 1 - d / 40));
  }
  update(dt) {
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.t += dt;
      const k = Math.max(0, 1 - b.t / b.life);
      b.mats.forEach((m, j) => { m.opacity = b.base[j] * k; });
      if (b.grp) { const w = 0.6 + 0.4 * k; b.grp.scale.set(w, 1, w); }
      if (b.sprite) {
        const s = b.s0 + (b.s1 - b.s0) * Math.min(1, b.t / b.life);
        b.o.scale.setScalar(s);
        b.v[1] -= b.grav * dt;
        b.o.position.x += b.v[0] * dt; b.o.position.y += b.v[1] * dt; b.o.position.z += b.v[2] * dt;
      }
      if (b.t >= b.life) { this.g.scene.remove(b.o); b.mats.forEach(m => m.dispose()); if (b.grp) b.grp.children[0].geometry.dispose(); this.beams.splice(i, 1); }
    }
    if (this.toRoomAt && performance.now() >= this.toRoomAt) { this.toRoomAt = 0; if (this.phase() === 'end' || this.phase() === 'wait') this.toRoom(); }
    if (this.toSpecAt && performance.now() >= this.toSpecAt) { this.toSpecAt = 0; if (this.phase() === 'fight' && this.where === 'arena') this.toSpec(); }
    if (this.hitMark > 0) this.hitMark -= dt;
    // (the lasers come on: FIGHT!)
    if (this.safeOn && this.safeLeft() <= 0) {
      this.safeOn = false; this.safeDone = this.st ? this.st.round : 0;
      if (this.phase() === 'fight' && this.where === 'arena') { sfx.playCue('go'); this.g.goFlash = 1.2; }
      this.syncButtons();
    }
    // (the shot is ready again: a soft blip)
    const ready = performance.now() >= this.readyAt;
    if (ready && !this.wasReady && this.where !== 'spec') sfx.playDrone('ready', null, 0.7);
    this.wasReady = ready;
  }

  // ---------- messages from the host ----------
  fx(m) {
    const g = this.g, me = this.me();
    if (m.k === 'zap') {
      if (m.id === me || !Array.isArray(m.o) || !Array.isArray(m.e)) return;
      this.beam(m.o, m.e, g.colorOf(m.id), !m.hit);
      sfx.playDrone('laser', { x: m.o[0], y: m.o[1], z: m.o[2] }, 0.9);
    } else if (m.k === 'boom') {
      const p = { x: m.x, y: m.y, z: m.z };
      this.explode(p, g.colorOf(m.id));
      sfx.playDrone('boom', m.id === me ? null : p, 1);
      if (this.st && this.st.alive) this.st.alive = this.st.alive.filter(id => id !== m.id);
      const r = g.remotes.get(m.id);
      if (r) r.model.root.visible = false;
      if (m.id === me) {
        this.dead = true;
        g.me.v = [0, 0, 0];
        this.banner = { text: 'DESTROYED', col: '#ff6b5a', until: g.clock + 2.2 };
        this.toSpecAt = performance.now() + 2000;
        if (navigator.vibrate && g.settings.touch) { try { navigator.vibrate([80, 40, 120]); } catch (e) { /* not allowed */ } }
      } else if (m.by === me) {
        this.hitMark = 0.45;
        this.banner = { text: 'HIT!', col: '#5ae07a', until: g.clock + 1.2 };
      }
      g.feedLine(`${g.nameOf(m.by)} ✕ ${g.nameOf(m.id)}`, m.id === me ? '#ff8a7a' : m.by === me ? '#5ae07a' : '#ffd36a');
      this.syncButtons();
    } else if (m.k === 'round') {
      const w = m.w;
      if (w === me) { this.banner = { text: 'ROUND WON!', col: '#ffd36a', until: g.clock + 3 }; sfx.playDrone('finish'); }
      else if (w) this.banner = { text: `${g.nameOf(w).toUpperCase()} WINS`, col: '#ffffff', until: g.clock + 3 };
      else this.banner = { text: 'DRAW', col: '#ffffff', until: g.clock + 3 };
      if (w !== me) sfx.playDrone('lap');
    }
  }

  // ---------- the camera ----------
  // watching someone: behind their drone. Returns true when it set the camera (else drone.js does as usual)
  camera(dt) {
    const g = this.g, cam = g.camera;
    if (this.where !== 'spec') return false;
    const r = this.specId ? g.remotes.get(this.specId) : null;
    if (!r || !r.model.root.visible) {
      // nobody to watch: a slow turn high over the arena
      const a = g.clock * 0.08;
      cam.position.set(50 + Math.cos(a) * 55, 34, 50 + Math.sin(a) * 55);
      cam.lookAt(50, 4, 50);
      g.myModel.root.visible = false;
      return true;
    }
    const q = r.model.root.quaternion, hd = droneHeading([q.x, q.y, q.z, q.w]);
    // behind and above it, pulled in if something is in the way (so a wall never hides the drone you watch)
    const back = [Math.sin(hd) * 3.4, 1.4, Math.cos(hd) * 3.4], bl = Math.hypot(back[0], back[1], back[2]);
    const free = rayDist(g.md.col, [r.p.x, r.p.y + 0.2, r.p.z], back.map(v => v / bl), bl);
    const k = Math.max(0.15, (free - 0.35) / bl);
    const want = new THREE.Vector3(r.p.x + back[0] * k, r.p.y + 0.2 + back[1] * k, r.p.z + back[2] * k);
    g.camPos.lerp(want, 1 - Math.exp(-6 * dt));
    cam.position.copy(g.camPos);
    cam.lookAt(r.p.x - Math.sin(hd) * 4, r.p.y + 0.2, r.p.z - Math.cos(hd) * 4);
    g.myModel.root.visible = false;
    return true;
  }

  // ---------- the goggles' display ----------
  // As little text as possible (owner: "limit how much text is on the screen"): one line at the top (round · time ·
  // drones left, or "lasers in 3" while they are off), the crosshair ring, a short word in the middle now and then, one short line at the bottom only when
  // you're watching or in the waiting room during a round; the standings only on the scoreboard key / list button.
  osd(c, W, H, txt, big, dt) {
    const g = this.g, st = this.st, cx = W / 2, cy = H / 2, touch = !!g.settings.touch, me = this.me();
    const ph = this.phase();
    // the crosshair: a ring that fills up as the laser recharges (cyan = ready)
    if (!this.frozen()) {
      const now = performance.now(), cool = (this.safeOn && this.where === 'arena' ? this.safeLen() : st && st.cool ? st.cool : LZ.cool) * 1000, k = this.where === 'arena' && ph === 'count' ? 0 : clamp(1 - (this.readyAt - now) / cool, 0, 1);
      const R = 15, col = k >= 1 ? '#38f2ff' : 'rgba(255,255,255,0.5)';
      c.lineWidth = 3; c.strokeStyle = 'rgba(0,0,0,0.45)'; c.beginPath(); c.arc(cx, cy, R, 0, Math.PI * 2); c.stroke();
      c.lineWidth = 2.2; c.strokeStyle = col; c.beginPath(); c.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k); c.stroke();
      c.fillStyle = col; c.beginPath(); c.arc(cx, cy, 2.2, 0, 7); c.fill();
      if (this.hitMark > 0) {
        c.strokeStyle = `rgba(255,90,74,${Math.min(1, this.hitMark * 3)})`; c.lineWidth = 3; c.beginPath();
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { c.moveTo(cx + a * 8, cy + b * 8); c.lineTo(cx + a * 18, cy + b * 18); }
        c.stroke();
      }
    }
    // the top line
    const top = touch ? 30 : 26;
    if (st && ph !== 'wait') {
      const n = (st.alive || []).length, left = this.left(), safe = this.safeOn ? Math.max(1, Math.ceil(this.safeLeft())) : 0;
      const line = ph === 'fight' ? `ROUND ${st.round}/${st.rounds}   ${mmss(left)}   ${safe > 0 ? `LASERS IN ${safe}` : `${n} LEFT`}` : ph === 'end' ? `ROUND ${st.round}/${st.rounds}   NEXT IN ${Math.ceil(left)}` : `ROUND ${st.round}/${st.rounds}`;
      txt(line, this.topX(c, line, big * 0.95, W, H, touch), top, 'center', ph === 'fight' && left < 20 ? '#ff8a7a' : '#ffffff', big * 0.95);
    }
    // the middle: the countdown, FIGHT!, or one short word (hit, destroyed, the round's winner)
    const mid = cy - H * 0.18;
    const banner = this.banner && g.clock < this.banner.until ? this.banner : null;
    if (ph === 'wait') txt('WAITING…', cx, mid, 'center', '#ffffff', big * 1.2);
    else if (ph === 'count') {
      const n = Math.max(1, Math.ceil(this.left()));
      if (n !== this.lastCount && n <= 3) { sfx.playCue('count'); this.lastCount = n; }
      txt(String(n), cx, mid, 'center', '#ffd36a', this.where === 'arena' ? big * 4 : big * 2.4);
    } else if (banner) txt(banner.text, cx, mid, 'center', banner.col, big * 2.2);
    else if (g.goFlash > 0 && this.where === 'arena') { g.goFlash -= dt; txt(this.safeOn ? 'GO!' : 'FIGHT!', cx, mid, 'center', '#5ae07a', big * 3); }
    // the bottom: only while out of a round (or waiting for the next one)
    const bottom = H - (touch ? 26 : 32), K = keyMap(g.settings.keys), use = keyLabel(K.use);
    if (this.where === 'spec') {
      const r = this.specId && g.remotes.get(this.specId), name = r ? g.nameOf(this.specId) : 'the arena';
      txt(touch ? `Watching ${name}` : `Watching ${name} · click: next · ${use}: waiting room`, cx, bottom, 'center', r ? g.colorOf(this.specId) : '#ffffff', big * 0.8);
    } else if (this.where === 'room' && ph === 'fight') {
      txt(touch ? 'Waiting room' : `Waiting room${!this.alive(me) && this.dead ? ` · ${use}: watch` : ''}`, cx, bottom, 'center', '#ff8fd0', big * 0.8);
    }
    // the standings: only on the scoreboard key / list button
    if (st && (g.boardOpen || g.input.keys.has('__board'))) {
      let y = H * 0.3;
      txt('PILOT        WINS KILLS', 18, y, 'left', '#9fd8ff', big * 0.72); y += big * 1.15;
      for (const s of (st.score || []).slice(0, 6)) {
        const [id, name, wins, kills] = s, out = ph === 'fight' && !(st.alive || []).includes(id);
        txt(`${String(name).slice(0, 11).padEnd(12)} ${String(wins).padStart(3)} ${String(kills).padStart(5)}`, 18, y, 'left', out ? 'rgba(255,255,255,0.35)' : id === me ? '#ffd36a' : g.colorOf(id), big * 0.72);
        y += big * 1.05;
      }
    }
  }
  // where the middle of the top line goes: the middle of the screen, or further left on a phone too narrow for it to fit beside the buttons
  topX(c, line, size, W, H, touch) {
    if (!touch) return W / 2;
    if (this.topFor !== W * 1e4 + H) {      // (measured when the screen's size changes, not for every picture)
      this.topFor = W * 1e4 + H;
      const b = this.g.root.querySelector('.fpv-btns'), r = b && b.getBoundingClientRect();
      this.topRight = r && r.width ? r.left - this.g.root.getBoundingClientRect().left : W;
    }
    c.font = `700 ${size}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
    const half = c.measureText(line).width / 2;
    return Math.min(W / 2, Math.max(half + 10, this.topRight - 12 - half));
  }
  // the first seconds: one short line
  tips() {
    const K = keyMap(this.g.settings.keys), L = (a) => keyLabel(K[a]);
    if (this.g.settings.touch) return ['Red button: fire (every 3 s)'];
    return [`Click: fire · mouse: aim · ${L('moveF')}${L('moveL')}${L('moveB')}${L('moveR')} + ${L('jump')}/${L('walk')}: fly`];
  }
}
