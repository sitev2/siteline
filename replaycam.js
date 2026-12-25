// The cameras of replays and highlights (replayplay.js; owner's request: "not just first person, other places too, like above",
// "make it look really cool"). CAMS = what the player can choose. 'auto' is the director: it changes the angle by itself.
// - Highlights: it flies down from above into the player's head, shows the moment through their eyes, and then the last kill once
//   more (a cut with `again`, replay.js reelTrack): time stands still while the camera rides along behind the bullet, or circles
//   round the two when they were close together, and goes on in slow motion as the other one falls.
// - The whole match: through the player's eyes while they fight, plant or defuse; between fights from TV cameras, behind, above.
// Every place is looked for in the map with rays (world.trace), so the camera isn't in a wall and nothing hides the player.
import * as THREE from './three.module.js';
import { EYE } from './world.js';
import { playCue } from './audio.js';

export const CAMS = [['auto', 'Director'], ['eyes', 'First person'], ['follow', 'From behind'], ['top', 'From above'], ['film', 'TV cameras'], ['free', 'Free camera']];
const INTRO = 1300;            // ms of tape the flight down into somebody's head takes
const BLEND = 0.55;            // s from one camera to the next
const SHOT = 6500;             // ms the director keeps an angle between fights, about
const TV = { change: 9000, near: 2.9, far: 19 };      // (a TV camera hands over after this long, or when the player gets this near / far)

const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const deg = 180 / Math.PI;
const mix = (a, b, k) => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, yaw: a.yaw + wrap(b.yaw - a.yaw) * k, pitch: a.pitch + (b.pitch - a.pitch) * k, roll: 0, fov: a.fov + (b.fov - a.fov) * k });
const at = (x, y, z) => ({ x, y, z });
// a camera at p that looks at q
const facing = (p, q, fov, roll = 0) => ({ ...p, yaw: Math.atan2(p.x - q.x, p.z - q.z), pitch: Math.atan2(q.y - p.y, Math.hypot(q.x - p.x, q.z - p.z) + 1e-4), roll, fov });

export class Cameras {
  constructor(game) {
    this.g = game;
    this.mode = 'auto'; this.kind = 'eyes';
    this.orbit = { yaw: 0, pitch: -0.26, dist: 2.8 }; this.above = { yaw: 0.5, pitch: -1.02, dist: 11 };
    this.pose = null; this.from = null; this.k = 1;      // the last picture's camera; blending from there; how far (1 = there)
    this.fly = { x: 0, y: 0, z: 0 };                     // the free camera: right / up / forward, −1 to 1, and `fast`
    // the bullet you ride along with: brass, with a thin streak behind it
    const brass = new THREE.MeshStandardMaterial({ color: '#c98b3a', metalness: 0.85, roughness: 0.28, emissive: '#5a3208' });
    const shape = new THREE.LatheGeometry([[0, 0.05], [0.006, 0.04], [0.012, 0.022], [0.0155, 0], [0.0155, -0.04], [0.013, -0.045], [0, -0.045]].map(([x, y]) => new THREE.Vector2(x, y)), 20);
    shape.rotateX(-Math.PI / 2);      // (its nose along −z, like everything that is aimed)
    this.bullet = new THREE.Group();
    this.slug = new THREE.Mesh(shape, brass);
    const tail = new THREE.CylinderGeometry(0.012, 0.002, 1, 10, 6, true).rotateX(-Math.PI / 2).translate(0, 0, 0.5), P = tail.attributes.position, fade = new Float32Array(P.count * 4);
    for (let i = 0; i < P.count; i++) { const k = 1 - P.getZ(i); fade.set([1, 0.93, 0.8, 0.42 * k * k], i * 4); }      // (bright at the bullet, gone at the far end)
    tail.setAttribute('color', new THREE.BufferAttribute(fade, 4));
    this.streak = new THREE.Mesh(tail, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.slug.scale.setScalar(1.5); this.bullet.add(this.slug, this.streak); this.bullet.visible = false;
    game.scene.add(this.bullet);
  }
  get world() { return this.g.world; }
  get fov() { return this.g.settings.fov || 75; }

  set(mode) {
    if (mode === 'free') this.place = this.pose ? { ...this.pose } : null;
    this.mode = mode; this.vel = null; this.orbit.yaw = 0; this.orbit.pitch = -0.26; this.spot = null;
  }
  // dragging the picture: which way it turns
  turn(dx, dy) {
    if (this.mode === 'free') { const F = this.place; if (!F) return; F.yaw = wrap(F.yaw - dx); F.pitch = Math.max(-1.5, Math.min(1.5, F.pitch - dy)); return; }
    const O = this.mode === 'top' ? this.above : this.orbit, [lo, hi] = this.mode === 'top' ? [-1.5, -0.35] : [-1.35, 0.5];
    O.yaw = wrap(O.yaw - dx); O.pitch = Math.max(lo, Math.min(hi, O.pitch - dy));
  }
  zoom(k) {
    if (this.mode === 'top') this.above.dist = Math.max(4, Math.min(45, this.above.dist * k)); else this.orbit.dist = Math.max(1.4, Math.min(8, this.orbit.dist * k));
  }

  // ---- which camera now (once a picture, before anything is drawn) ----
  choose(dt, fresh) {
    const g = this.g, r = g.remotes.get(g.watch), up = !!r && r.alive, cut = g.track.cuts[g.c];
    let kind = this.mode;
    if (kind === 'auto') kind = cut.again ? (cut.hold ? 'kill' : 'film') : g.reel ? (g.p - g.track.chapters[g.chapter].p < INTRO && up ? 'intro' : 'eyes') : this.between();
    if (!up && kind !== 'free' && kind !== 'top' && kind !== 'kill' && !(kind === 'film' && this.kind === 'film' && !fresh)) kind = 'follow';      // (somebody who fell: over their body)
    if (kind !== this.kind || fresh) {
      // (from one camera into the next; a jump to another place on the tape is a cut, and so is a TV camera that hands over)
      const soft = !fresh && this.pose && this.kind !== 'intro' && kind !== 'intro' && !(kind === 'eyes' && this.kind === 'eyes');
      this.from = soft ? this.pose : null; this.k = soft ? 0 : 1;
      this.kind = kind; this.spot = this.aim = this.other = this.lift = this.was = this.still = null; this.lost = 0;
      if (fresh) { this.fy = null; this.fd = null; }
    }
    if (this.k < 1) this.k = Math.min(1, this.k + dt / BLEND);
    // (really through their eyes: their gun in front of you, their health, their crosshair)
    this.eyes = kind === 'eyes' && this.k >= 1;
    // the director's own angles are shown like a film: black bars, no numbers
    this.bars = this.mode === 'auto' && (!!cut.again || (up && kind !== 'eyes'));
    this.clean = this.bars && (!!cut.again || kind === 'intro');      // (no names either)
  }

  // the whole match: when to be in their head (they shoot, kill, fall, plant or defuse), and what to show in between
  between() {
    const g = this.g, { rec, t } = g;
    if (this.busyOf !== g.watch) {
      this.busyOf = g.watch; const B = this.busy = [];
      for (const { t: when, m } of rec.events) {
        const w = g.watch, s = m.t === 'shot' && m.id === w ? [1800, 1100] : m.t === 'kill' && (m.killer === w || m.victim === w) ? [3000, 900] : (m.t === 'planted' || m.t === 'defused') && m.by === w ? [2500, 1200] : null;
        if (!s) continue;
        const a = when - s[0], b = when + s[1], q = B[B.length - 1];
        if (q && a - q[1] < 2600) { q[1] = Math.max(q[1], b); q[0] = Math.min(q[0], a); } else B.push([a, b]);
      }
    }
    const c = g.track.cuts[g.c];
    let a = c.from, b = c.to;
    for (const q of this.busy) { if (t >= q[0] && t <= q[1]) return 'eyes'; if (q[1] < t) a = Math.max(a, q[1]); else if (q[0] > t) { b = Math.min(b, q[0]); break; } }
    const n = Math.max(1, Math.round((b - a) / SHOT)), i = Math.floor((t - a) / ((b - a) / n + 1e-3));
    return ['top', 'film', 'follow', 'film'][(i + (Math.round(a) % 2)) % 4];
  }

  // ---- where it is ({ x, y, z, yaw, pitch, roll, fov }; null = exactly their eyes) ----
  view(dt) {
    const g = this.g, r = g.remotes.get(g.watch);
    this.bullet.visible = this.high = false;
    // (somewhere else all of a sudden: they came back into the game. A cut, not a flight across the map)
    if (r && this.last && Math.hypot(r.rp.x - this.last.x, r.rp.z - this.last.z) > 4) { this.k = 1; this.fy = this.fd = this.aim = this.spot = null; }
    if (r) this.last = at(r.rp.x, 0, r.rp.z);
    if (!r) return this.pose || facing(at(this.world.width / 2, 14, this.world.depth / 2 + 6), at(this.world.width / 2, 0, this.world.depth / 2), 60);
    if (this.fy == null) this.fy = r.rp.yaw;
    if (r.alive) this.fy = wrap(this.fy + wrap(r.rp.yaw - this.fy) * Math.min(1, dt * 7));
    if (this.eyes) { this.pose = { x: r.rp.x, y: r.rp.y + EYE, z: r.rp.z, yaw: r.rp.yaw, pitch: r.rp.pitch, roll: 0, fov: g.eyeFov || this.fov }; return null; }
    let v = this[this.kind === 'eyes' ? 'head' : this.kind](r, dt);
    if (this.k < 1 && this.from) v = mix(this.from, v, ease(this.k));
    return this.pose = v;
  }
  head(r) { return { x: r.rp.x, y: r.rp.y + EYE, z: r.rp.z, yaw: r.rp.yaw, pitch: r.rp.pitch, roll: 0, fov: this.g.eyeFov || this.fov }; }

  // from o towards p, no further than the first wall
  pull(o, p, pad = 0.25, min = 0.15) {
    const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z, len = Math.hypot(dx, dy, dz) || 1, tr = this.world.trace(o.x, o.y, o.z, dx / len, dy / len, dz / len, len + pad + 0.1);
    let t = tr.t;
    for (const p of tr.pen) t = Math.min(t, p[0]);      // (doors, that bullets go through)
    return { len, far: Math.max(min, Math.min(len, t - pad)), dx: dx / len, dy: dy / len, dz: dz / len };
  }
  sees(o, p) { const q = this.pull(o, p, 0.05); return q.far > q.len - 0.35; }
  // the same, moving: in at once, out gently (no jumping about behind pillars)
  reach(o, p, dt) {
    const q = this.pull(o, p);
    this.fd = this.fd == null || q.far < this.fd ? q.far : this.fd + (q.far - this.fd) * Math.min(1, dt * 5);
    return at(o.x + q.dx * this.fd, o.y + q.dy * this.fd, o.z + q.dz * this.fd);
  }
  // the same where it goes round a kill: with a wall or a post all of a sudden in between, it doesn't hop over to this side of it. It
  // stays where it is from then on and only turns
  glide(p, dt) {
    const q = this.was;
    if (!this.still && q && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) > 0.35 + dt * 4 && !this.world.blocked(q.x, q.z, 0.05, q.y, 0, 0.05)) this.still = q;
    return this.was = this.still || p;
  }
  body(r) { return r.alive ? null : this.g.ragdolls.chestOf(r.id); }

  // behind them, a little to the right; over somebody who fell
  follow(r, dt) {
    const O = this.orbit, b = this.body(r), yaw = this.fy + O.yaw, side = r.alive ? 0.42 : 0;
    const o = b ? at(b.x, b.y + 0.35, b.z) : at(r.rp.x, r.rp.y + (r.alive ? EYE - 0.05 : 0.6), r.rp.z);
    const spot = (pitch) => { const cp = Math.cos(pitch); return at(o.x + Math.sin(yaw) * cp * O.dist + Math.cos(yaw) * side, o.y - Math.sin(pitch) * O.dist, o.z + Math.cos(yaw) * cp * O.dist - Math.sin(yaw) * side); };
    // (their back against a wall: no room there, so it looks down on them from higher up)
    const low = r.alive ? O.pitch : Math.min(O.pitch, -0.3), near = this.pull(o, spot(low)).far, up = low > -1.05 && near < 1.4 && this.pull(o, spot(-1.05)).far > near + 0.4 ? 1 : 0;
    this.lift = this.fd == null || this.lift == null ? up : this.lift + (up - this.lift) * Math.min(1, dt * 4);
    const pitch = low + (-1.05 - low) * this.lift;
    return { ...this.reach(o, spot(pitch), dt), yaw, pitch, roll: 0, fov: this.fov };
  }

  // above them. Far enough out it is over all the roofs, like a map
  top(r, dt) {
    const A = this.above, b = this.body(r), o = b ? at(b.x, b.y + 0.4, b.z) : at(r.rp.x, r.rp.y + 1.2, r.rp.z), aim = this.aim || (this.aim = { ...o }), k = Math.min(1, dt * 6);
    for (const q of ['x', 'y', 'z']) aim[q] += (o[q] - aim[q]) * k;
    if (this.mode === 'auto') A.yaw = wrap(A.yaw + dt * 0.12);
    const high = this.high = A.dist > 17 && !this.world.def.br, tilt = Math.min(A.pitch, -1.02 - 0.36 * ease((A.dist - 14) / 18));      // (further out: more like a map)
    const cp = Math.cos(tilt), p = at(aim.x + Math.sin(A.yaw) * cp * A.dist, aim.y - Math.sin(tilt) * A.dist, aim.z + Math.cos(A.yaw) * cp * A.dist);
    if (high) this.fd = A.dist;
    return facing(high ? p : this.reach(aim, p, dt), aim, 55);
  }

  // A place in the map with a clear view of somebody at o (chest), now and at the places in `later`. face: which way they look
  look(o, later, face, near = 3.5) {
    const W = this.world, turn = Math.round(this.g.t) * 0.618;
    let best = null, top = -1e9;
    for (const h of [-0.75, 0.6, 2.1, 4.2]) for (const d of [near, near + 3, near + 6]) for (let i = 0; i < 14; i++) {
      const a = turn + i / 14 * Math.PI * 2, p = at(o.x + Math.sin(a) * d, o.y + h, o.z + Math.cos(a) * d);
      if (p.x < 0.6 || p.z < 0.6 || p.x > W.width - 0.6 || p.z > W.depth - 0.6) continue;
      const q = this.pull(o, p, 0.35);
      if (q.far < q.len) continue;
      let s = (h === 2.1 ? 2 : h === -0.75 ? 1.4 : h === 4.2 ? 1.2 : 0) - Math.abs(d - near - 3) * 0.12 + Math.sin(a * 7.3 + turn) * 0.8;
      if (face != null) s += Math.cos(a - face - Math.PI) * 1.6;      // (from the front: you see their face)
      if (s + later.length * 2.4 <= top) continue;
      for (const l of later) if (this.sees(p, l)) s += 2.4;
      if (s > top) { top = s; best = p; }
    }
    return best;
  }
  // TV cameras: they stand somewhere in the map and follow the player with the lens, one hands over to the next
  film(r, dt) {
    const g = this.g, b = this.body(r), o = b ? at(b.x, b.y + 0.2, b.z) : at(r.rp.x, r.rp.y + 1.15, r.rp.z), S = this.spot;
    const d = S ? Math.hypot(S.now.x - o.x, S.now.y - o.y, S.now.z - o.z) : 0;
    if (S) S.lost = this.sees(S.now, o) ? 0 : S.lost + dt;
    if (!S || S.lost > 0.4 || d > TV.far || d < TV.near || Math.abs(g.t - S.t) > TV.change) {
      const tmp = {}, later = [700, 1500, 2600].map(ms => { const q = r.alive && g.rec.pose(r.id, g.t + ms, tmp, g.t); return q ? at(q.x, q.y + 1.15, q.z) : null; }).filter(Boolean);
      const p = this.look(o, later, r.alive ? r.rp.yaw : null);
      if (!p) return this.follow(r, dt);
      const a = Math.atan2(p.x - o.x, p.z - o.z), go = (x, y, z) => this.pull(p, at(p.x + x, p.y + y, p.z + z), 0.25, 0), best = (l, m) => (l.far >= m.far ? l : m), way = (w) => go(Math.cos(a) * 1.4 * w, 0.15, -Math.sin(a) * 1.4 * w);
      let q = best(way(1), way(-1));
      if (q.far < 0.8) q = best(q, best(go(0, 1.4, 0), go(-Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4)));      // (no room to either side: up, or closer)
      this.spot = { p, now: p, t: g.t, lost: 0, on: 0, dir: [q.dx, q.dy, q.dz], far: q.far };
      this.aim = { ...o };
      if (S) { this.k = 1; this.from = null; }
    }
    const T = this.spot, k = Math.min(1, dt * 5);
    T.on += dt;
    for (const q of ['x', 'y', 'z']) this.aim[q] += (o[q] - this.aim[q]) * k;
    const go = Math.min(T.far, T.on * (g.track.cuts[g.c].again ? 0.6 : 0.16)), p = T.now = at(T.p.x + T.dir[0] * go, T.p.y + T.dir[1] * go, T.p.z + T.dir[2] * go);      // (it glides along slowly)
    return facing(p, this.aim, Math.max(24, Math.min(58, 2 * Math.atan(2.3 / Math.max(1, Math.hypot(p.x - o.x, p.z - o.z))) * deg)));
  }

  // from above down into their head
  intro(r) {
    const k = ease((this.g.p - this.g.track.chapters[this.g.chapter].p) / INTRO), e = this.head(r), b = this.fy, o = at(e.x, e.y, e.z);
    const q = this.pull(o, at(o.x + Math.sin(b + 0.5) * 6.5, o.y + 6, o.z + Math.cos(b + 0.5) * 6.5));
    return mix(facing(at(o.x + q.dx * q.far, o.y + q.dy * q.far, o.z + q.dz * q.far), at(o.x, o.y - 0.3, o.z), 50), e, k);
  }

  // ---- the last kill of a highlight once more ----
  plan(cut) {
    const g = this.g, H = cut.hold, K = g.rec.pose(H.who, H.t, {}), V = g.rec.pose(H.victim, H.t, {});
    if (!K || !V) return cut.plan = { how: 'film' };
    // (the way the bullet really went: they had moved a little by the time everybody saw it)
    let o = at(K.x, K.y + EYE - 0.1, K.z), e = at(V.x, V.y + (H.head ? EYE : 1.2), V.z), near = 0.9;
    if (H.o) {
      const s = at(...H.o), was = e;
      for (const q of H.ends || []) {
        const d = Array.isArray(q) ? at(q[0] - s.x, q[1] - s.y, q[2] - s.z) : at(0, 0, 0), l = Math.hypot(d.x, d.y, d.z);
        if (l < 0.5) continue;
        const u = Math.min(l, ((was.x - s.x) * d.x + (was.y - s.y) * d.y + (was.z - s.z) * d.z) / l) / l, p = at(s.x + d.x * u, s.y + d.y * u, s.z + d.z * u), off = Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z);
        if (u > 0 && off < near) { near = off; o = s; e = p; }
      }
    }
    const L = Math.hypot(e.x - o.x, e.y - o.y, e.z - o.z) || 1, f = at((e.x - o.x) / L, (e.y - o.y) / L, (e.z - o.z) / L);
    const flat = Math.hypot(f.x, f.z) || 1, R = at(-f.z / flat, 0, f.x / flat), open = this.pull(o, e, 0).far > L - 0.9;
    const room = (p, a, d) => this.pull(p, at(p.x + Math.sin(a) * d, p.y + 0.4, p.z + Math.cos(a) * d)).far;
    if (open && L > 6.5) {
      // along with the bullet: on the side from which the other one is seen the longest and with more room, then round the one
      // it hit on theirs
      const good = (w) => { let s = room(o, Math.atan2(R.x * w, R.z * w), 1); for (const u of [0, 0.2, 0.4, 0.6]) { const b = L * u, p = at(o.x + f.x * b + R.x * w * 0.3, o.y + f.y * b + 0.14, o.z + f.z * b + R.z * w * 0.3); if (this.sees(p, e)) s += 2; } return s; };
      const side = good(1) >= good(-1) ? 1 : -1, a = Math.atan2(-f.x, -f.z);
      const end = (w) => { const b = a + w * 0.95, d = room(e, b, 2.8), p = at(e.x + Math.sin(b) * d, e.y + 0.4, e.z + Math.cos(b) * d); return d + (this.sees(p, at(e.x, V.y + 0.4, e.z)) ? 2 : 0) + (this.sees(p, at(e.x + f.x * 0.9, V.y + 0.4, e.z + f.z * 0.9)) ? 2 : 0); };
      return cut.plan = { how: 'bullet', o, e, L, f, R, side, a, way: end(1) >= end(-1) ? 1 : -1 };
    }
    if (open) {
      // close together: round both of them, where there is the most room for it
      const m = at((o.x + e.x) / 2, Math.min(o.y, e.y) - 0.15, (o.z + e.z) / 2), D = Math.max(2.6, Math.min(5, L / 2 + 2.1)), low = at(e.x, V.y + 0.5, e.z), spots = [];
      for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2, d = room(m, a, D), p = at(m.x + Math.sin(a) * d, m.y + 0.5, m.z + Math.cos(a) * d); spots.push({ d, v: this.sees(p, e), k: this.sees(p, o), l: this.sees(p, low) }); }
      // (either way round; the one who falls counts most, above all at the end)
      const ways = [];
      for (let i = 0; i < 24; i++) for (const way of [1, -1]) {
        let s = 0;
        for (let j = 0; j <= 8; j++) { const q = spots[(i + j * way + 24) % 24]; s += Math.min(q.d, 3.2) + (q.v ? 2 + (j > 4 ? 2 : 0) : 0) + (q.k ? 2 : 0) + (q.l && j > 4 ? 3 : 0); }
        ways.push({ s, a: i / 24 * Math.PI * 2, way });
      }
      ways.sort((p, q) => q.s - p.s);
      // (how far out on the way round: no further than its neighbours, so it eases in before a corner)
      const ring = spots.map((q, i) => Math.min(q.d, spots[(i + 1) % 24].d, spots[(i + 23) % 24].d));
      // (a post on the way stops it there, see glide: not before the bullet is well on its way, or it would stand still all along)
      const S = { how: 'round', m, e, ring }, before = H.t - cut.from, till = before + H.ms * 0.7;
      const goes = (w) => { let was = null; for (let into = 0; into <= till; into += 25) { const p = this.round({ ...S, ...w }, into, before, H.ms); if (was && Math.hypot(p.x - was.x, p.y - was.y, p.z - was.z) > 0.35) return false; was = p; } return true; };
      const { a, way } = ways.find(goes) || ways[0];
      return cut.plan = Object.assign(S, { a, way });
    }
    return cut.plan = { how: 'film', who: H.victim };      // (through a wall: a TV camera on the one who was hit)
  }
  // where it is on its way round both of them
  round(S, into, before, ms) {
    const k = Math.max(0, Math.min(1, (into - before) / ms)), a = S.a + S.way * ease(Math.min(1, into / (before + ms + 900))) * 2.05, u = ((a / Math.PI / 2 % 1 + 1) % 1) * 24, n = Math.floor(u) % 24;
    const R = S.ring[n] + (S.ring[(n + 1) % 24] - S.ring[n]) * (u - Math.floor(u)), q = this.pull(S.m, at(S.m.x + Math.sin(a) * R, S.m.y + 0.35 + 0.5 * k, S.m.z + Math.cos(a) * R));
    return at(S.m.x + q.dx * q.far, S.m.y + q.dy * q.far, S.m.z + q.dz * q.far);
  }
  kill(r, dt) {
    const g = this.g, c = g.track.cuts[g.c], H = c.hold, S = c.plan || this.plan(c), into = g.p - c.p0, before = H.t - c.from;
    const k = Math.max(0, Math.min(1, (into - before) / H.ms)), after = into - before - H.ms, chest = g.ragdolls.chestOf(H.victim);
    for (const q of g.tracers) q.mesh.visible = false;
    // (the air rushing past the bullet)
    if (into < before) this.flew = null;
    else if (S.how === 'bullet' && this.flew !== c && after < 0 && g.playing) { this.flew = c; playCue('fly', null, 0.5, 2000 * Math.max(0.5, g.speed) / H.ms); }
    if (S.how === 'film') { const v = S.who && g.remotes.get(S.who); return this.film(v && v.model ? v : r, dt); }
    // what it looks at: where the bullet goes, then the one who falls
    const aim = this.aim || (this.aim = { ...S.e }), T = after > 0 && chest ? chest : S.e, s = after > 0 ? Math.min(1, dt * 4) : 1;
    for (const q of ['x', 'y', 'z']) aim[q] += (T[q] - aim[q]) * s;
    // (they rolled behind something: a camera that sees them)
    if (after <= 0) { this.lost = 0; this.other = null; }
    else if (chest && !this.other && this.pose) {
      const low = at(chest.x, chest.y + 0.12, chest.z);
      this.lost = this.sees(this.pose, low) ? 0 : this.lost + dt;
      if (this.lost > 0.15) { const p = this.look(low, [], null, 2.2); if (p) { this.other = p; aim.x = chest.x; aim.y = chest.y; aim.z = chest.z; } else this.lost = -1; }
    }
    if (this.other) return facing(this.other, aim, 52);
    if (S.how === 'round') {
      const l = after > 0 ? ease(after / 600) * 0.6 : 0;
      return facing(this.glide(this.round(S, into, before, H.ms), dt), at(S.m.x + (aim.x - S.m.x) * l, S.m.y + (aim.y - S.m.y) * l, S.m.z + (aim.z - S.m.z) * l), 58);
    }
    const { o, e, L, f, R, side } = S;
    if (after <= 0) {
      // over the gun until it fires; then the bullet is slow at first, flies, and is slow again just before it hits
      const b = into < before ? 0 : 0.7 * k + (L - 0.7) * ease(k) ** 1.6, back = Math.min(b - 0.95, L - 2.3), on = Math.max(0, back), w = side * (0.42 - 0.22 * ease(k * 2)), up = 0.16 - 0.05 * k;
      const l = at(o.x + f.x * on, o.y + f.y * on, o.z + f.z * on), q = this.pull(l, at(o.x + f.x * back + R.x * w, o.y + f.y * back + up, o.z + f.z * back + R.z * w), 0.18, 0);
      const p = this.was = at(l.x + q.dx * q.far, l.y + q.dy * q.far, l.z + q.dz * q.far);
      if (into >= before && b < L - 0.05) {
        // (out of the barrel, where that can be seen)
        const M = S.gun || (S.gun = (r.model && r.model.root.visible && g.remoteMuzzle(r)) || o), s = Math.hypot(M.x - o.x, M.y - o.y, M.z - o.z) < 1.6 ? M : o, u = b / L;
        const B = this.bullet;
        B.visible = true; B.position.set(s.x + (e.x - s.x) * u, s.y + (e.y - s.y) * u, s.z + (e.z - s.z) * u); B.lookAt(2 * s.x - e.x, 2 * s.y - e.y, 2 * s.z - e.z);      // (lookAt turns +z there: the nose, −z, points at the target)
        this.slug.rotation.z = into * 0.05; this.streak.scale.z = Math.max(0.02, Math.min(2.2, b));
      }
      const far = 3 + b;      // (it looks along the shot, past the bullet)
      return facing(p, at(o.x + f.x * Math.min(L, far + 4), o.y + f.y * Math.min(L, far + 4), o.z + f.z * Math.min(L, far + 4)), 62 - 14 * ease(k), side * 0.09 * Math.sin(k * Math.PI));
    }
    const u = ease(Math.min(1, after / 1500)), a = S.a + S.way * 0.95 * u + side * 0.09, D = 2.3 + 0.5 * u;
    if (this.fd == null) this.fd = D;
    return facing(this.glide(this.reach(e, at(e.x + Math.sin(a) * D, e.y + 0.11 + 0.55 * u - f.y * 2.3 * (1 - u), e.z + Math.cos(a) * D), dt), dt), aim, 48);
  }

  // wherever you like, through walls too, also while the picture stands still
  free(r, dt) {
    const F = this.place || (this.place = this.head(r)), W = this.world, v = this.fly, s = v.fast ? 18 : 7, V = this.vel || (this.vel = at(0, 0, 0)), k = Math.min(1, dt * 7), cp = Math.cos(F.pitch), sn = Math.sin(F.yaw), cs = Math.cos(F.yaw);
    V.x += ((-sn * cp * v.z + cs * v.x) * s - V.x) * k; V.y += ((Math.sin(F.pitch) * v.z + v.y) * s - V.y) * k; V.z += ((-cs * cp * v.z - sn * v.x) * s - V.z) * k;
    F.x = Math.max(-15, Math.min(W.width + 15, F.x + V.x * dt)); F.y = Math.max(0.15, Math.min(60, F.y + V.y * dt)); F.z = Math.max(-15, Math.min(W.depth + 15, F.z + V.z * dt));
    return { ...F, roll: 0, fov: this.fov };
  }
}
