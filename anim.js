import * as THREE from 'three';
import { slingStep } from './models.js';
import { FINGERS, bendFingers, gloveHold } from './gloves.js';
import { vmClip, bakeGun, sampleGun, HANDS, POUCH } from './vmclips.js';

// First-person weapon animations: pulling the gun out (draw), then hands, reloads and inspects (poseViewModel below).
// A pose is [x, y, z, pitch, yaw, roll] added to the gun's resting position. Keyframes are
// [time 0–1, pose]; poses in between are smoothed.

const Z = [0, 0, 0, 0, 0, 0];

// where the gun starts when you pull it out, by weapon type
const DRAW_FROM = {
  pistol: [0.05, -0.3, 0.05, -1.1, 0.3, 0.6],
  smg: [0.1, -0.28, 0.05, -0.8, 0.6, 0.4],
  shotgun: [0.12, -0.3, 0.08, -0.7, 0.7, 0.3],
  rifle: [0.15, -0.32, 0.1, -0.6, 0.9, 0.5],
  sniper: [0.18, -0.35, 0.12, -0.5, 1.0, 0.4],
  bomb: [0, -0.3, 0.05, -0.9, 0, 0],
  melee: [0.06, -0.3, 0.06, -1.3, 0.2, 0.9],
};

const TYPE = { pistol: 'pistol', smg: 'smg', shotgun: 'shotgun', rifle: 'rifle', sniper: 'sniper', bomb: 'bomb', melee: 'melee' };

// Swinging the spoon. A slash sweeps across the screen (alternating high-to-low and low-to-high);
// a stab pulls back and jabs straight out.
const SLASH = { dur: 0.42, keys: [[0, Z], [0.14, [0.05, 0.04, 0.03, 0.2, -0.35, -0.3]], [0.4, [-0.2, -0.01, -0.1, -0.25, 0.85, 0.75]], [0.58, [-0.27, -0.05, -0.05, -0.35, 1.15, 0.95]], [1, Z]] };
const STAB = { dur: 0.6, keys: [[0, Z], [0.2, [0.02, 0.03, 0.11, 0.3, -0.05, 0]], [0.4, [-0.07, 0.06, -0.17, -0.42, 0.28, 0.15]], [0.56, [-0.07, 0.06, -0.16, -0.4, 0.28, 0.15]], [1, Z]] };
// t = seconds since the swing started, dir = 1 or -1; returns a pose, or null when it's over
export function swingPose(stab, t, dir = 1) {
  const def = stab ? STAB : SLASH;
  const k = t / def.dur;
  if (k >= 1 || k < 0) return null;
  const p = curve(def.keys, k, 6);
  if (!stab && dir < 0) { p[1] = -p[1] * 0.6 + 0.03 * Math.sin(Math.PI * k); p[3] = -p[3]; p[5] *= 0.6; }
  return p;
}

const easeOut = t => 1 - Math.pow(1 - t, 3);

// ---------- smooth curves through keyframes ----------
// A Hermite curve whose speed carries through each key (no stop-start at every key), easing
// in at the first key and out at the last. keys: [[t, [values…], stop?], …]; a key marked
// `stop` is a dead stop (a hand grabbing something, say).
function tan(keys, i, j) {
  if (i === 0 || i === keys.length - 1 || keys[i][2]) return 0;
  return (keys[i + 1][1][j] - keys[i - 1][1][j]) / (keys[i + 1][0] - keys[i - 1][0]);
}
function curve(keys, k, n) {
  const last = keys.length - 1;
  if (k <= keys[0][0]) return keys[0][1].slice(0, n);
  if (k >= keys[last][0]) return keys[last][1].slice(0, n);
  let i = 0;
  while (keys[i + 1][0] < k) i++;
  const [t0, a] = keys[i], [t1, b] = keys[i + 1];
  const h = t1 - t0 || 1e-6, u = (k - t0) / h, u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const out = new Array(n);
  for (let j = 0; j < n; j++) out[j] = h00 * a[j] + h10 * h * tan(keys, i, j) + h01 * b[j] + h11 * h * tan(keys, i + 1, j);
  return out;
}
// k = how much of the draw is left (1 = just started, 0 = done)
export function drawPose(type, k) {
  const from = DRAW_FROM[TYPE[type]] || DRAW_FROM.rifle;
  const e = 1 - easeOut(1 - Math.max(0, Math.min(1, k)));
  return from.map(v => v * e);
}

// ======================================================================
// Hands and moving parts of the first-person gun (see makeViewModel in models.js).
// st: { dt, weapon, reload: 0–1 progress or -1, shell: 0–1 progress of one shell (shotgun) or -1, reloadEmpty, empty,
//       inspect: seconds since the inspect started or -1 (show: another clip played that way instead, 'rack'), fireT: seconds since the last shot, bolt: 0–1 or -1,
//       pump: 0–1 or -1, hold: where the gun sits on screen (the elbows and the pouch are placed from it) }
//
// Reloads and inspects are clips (vmclips.js): stage directions for the gun, both hands, the magazines and the slide. Here they
// are played: the gun is a weight on springs, the hands travel between things they hold (a magazine, the slide, the gun…), each
// in that thing's own space, so a hand and what it holds always move together. Fingers open as a hand lets go and close as it
// arrives (rigGlove in gloves.js: joints only turn, so a hand can't crumple).

const V3 = THREE.Vector3, Quat = THREE.Quaternion, M4 = THREE.Matrix4;
const UP = new V3(0, 1, 0), ZAX = new V3(0, 0, 1), XAX = new V3(1, 0, 0), ONE = new V3(1, 1, 1);
const clamp01 = t => Math.max(0, Math.min(1, t));
// smootherstep: starts and stops without a jolt (the way a hand moves from one thing to the next)
const sm = t => { t = clamp01(t); return t * t * t * (t * (t * 6 - 15) + 10); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- where hands hold a gun ----------
// each kind of hold's own space: where its middle is, and how it is turned there
const PALM_UP = new Quat().setFromRotationMatrix(new M4().makeBasis(new V3(0, 1, 0), new V3(0, 0, -1), new V3(-1, 0, 0)));
const rollZ = a => new Quat().setFromAxisAngle(ZAX, a).multiply(PALM_UP), euler = (x, y, z) => new Quat().setFromEuler(new THREE.Euler(x, y, z));
const Q_BOLT = euler(-0.15, 0.55, 0.95), BOLT_OFF = new V3(0.012, -0.022, 0.028);
export const __test = () => ({ SLIP, LOW, OFF });
export function holdSpace(u, hold) {
  if (hold === 'R') return { at: u.grip.clone(), q: euler(-(u.gripTilt || 0), 0, 0) };
  if (hold === 'B') return { at: u.charge.clone().add(BOLT_OFF), q: Q_BOLT.clone() };
  if (hold === 'M') return { at: u.magSpot.clone(), q: new Quat() };      // (on the magazine)
  if (hold === 'C') return { at: u.charge.clone(), q: new Quat() };       // (on the slide / handle, as it lies shut)
  const at = (u.fore || u.grip).clone(), k = u.foreKind, tilt = u.gripTilt || 0;
  if (k === 'under' || k === 'pump') at.y += 0.026;      // the handguard sits in the curl of the fingers
  if (k === 'under') at.z -= 0.03;
  return { at, q: k === 'under' ? rollZ(0.3) : k === 'pump' ? rollZ(0.2) : euler(-tilt, 0, k === 'cup' ? 0.35 : 0) };
}
// A hand: c = the middle of its palm, q = how it is turned (fingers +y, palm +z), a = its fingers. (Turning about the palm, not
// the wrist, is what makes a reaching hand look like one.)
const PALM = new V3(0, 0.058, 0.014);
const newHand = () => ({ c: new V3(), q: new Quat(), a: new Float64Array(FINGERS) });
const copyHand = (o, h) => { o.c.copy(h.c); o.q.copy(h.q); o.a.set(h.a); return o; };
const _x = new V3(), _y = new V3(), _z = new V3(), _m = new M4(), _p = new V3(), _q = new Quat();
function turned(f, n, sd, out) {      // (f, n: a right hand's; sd -1 = the left one, its mirror image)
  _y.set(f[0] * sd, f[1], f[2]).normalize(); _z.set(n[0] * sd, n[1], n[2]); _z.addScaledVector(_y, -_z.dot(_y)).normalize();
  return out.setFromRotationMatrix(_m.makeBasis(_x.crossVectors(_y, _z), _y, _z));
}
function handOn(weapon, u, hold, sd) {
  const g = gloveHold(weapon, hold); if (!g) return null;
  const S = holdSpace(u, hold), h = newHand();
  turned(g.f, g.n, sd, h.q); h.c.set(g.wrist[0] * sd, g.wrist[1], g.wrist[2]).add(_p.copy(PALM).applyQuaternion(h.q));
  h.c.applyQuaternion(S.q).add(S.at); h.q.premultiply(S.q); h.a.set(g.fingers);
  return h;
}

// ---------- a clip, ready to play on one gun ----------
// keys [[time, value]…] with an ease per step: 'snap' (flies there), 'hit' (faster and faster), otherwise smooth
// (a spin: a flick, round at speed, slowing into the catch)
const whirl = t => { const a = 0.12, b = 0.34, A = 1 - a / 2 - b / 2; return (t < a ? t * t / (2 * a) : t < 1 - b ? t - a / 2 : A - (1 - t) ** 2 / (2 * b)) / A; };
// (letting go after a rack: the hand is flung off by its own pull, then glides)
const fling = t => { const a = 0.22, n = (t < a ? t * t / (2 * a) : t - a / 2) / (1 - a / 2); return 1 - (1 - n) ** 2.3 * (1 + 0.6 * n); };
const ease = (e, t) => (e === 'snap' ? t * (2 - t) : e === 'hit' ? t * t * (1.6 - 0.6 * t) : e === 'lin' ? t : e === 'off' ? fling(t) : e === 'spin' ? whirl(t) : e === 'reach' ? sm(1 - (1 - t) ** 1.45) : sm(t));
function track(keys, k, d = 0) {
  if (!keys || !keys.length) return d;
  if (k <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (k < keys[i][0]) { const [t0, a] = keys[i - 1], [t1, b, e] = keys[i]; return a + (b - a) * ease(e, (k - t0) / (t1 - t0)); }
  return keys[keys.length - 1][1];
}
const CLIPS = new Map();
export function clipFor(weapon, name) {
  const key = weapon + name; if (!CLIPS.has(key)) { const c = vmClip(weapon, name); CLIPS.set(key, c && { ...c, path: bakeGun(c) }); }
  return CLIPS.get(key);
}
// seconds a gun's inspect takes (or another clip played like one)
export const inspectLength = (weapon, name) => { const c = clipFor(weapon, name || 'inspect'); return c ? c.dur : 0; };

// a magazine pulled `out` along the way it slides and rocked by `rock`, in the gun's space
const _ax = new V3(), _pv = new V3(), _pw = new V3();
function magAt(o, d, out, rock) {
  const r = d.rest.mag, u = d.parts;
  o.q.setFromEuler(r.r); o.p.copy(r.p).addScaledVector(_ax.set(0, -1, 0).applyQuaternion(o.q), out);
  if (rock) { _pv.copy(u.magPivot || ZERO); o.p.add(_pw.copy(_pv).applyQuaternion(o.q)); o.q.multiply(_q.setFromAxisAngle(XAX, rock)); o.p.sub(_pw.copy(_pv).applyQuaternion(o.q)); }
  return o;
}
const ZERO = new V3();
const pose = () => ({ p: new V3(), q: new Quat() });
const into = (o, frame, h) => { o.c.copy(h.c).applyQuaternion(frame.q).add(frame.p); o.q.multiplyQuaternions(frame.q, h.q); o.a.set(h.a); return o; };
const times = (o, A, B) => { _p.copy(B.p).applyQuaternion(A.q).add(A.p); o.q.multiplyQuaternions(A.q, B.q); o.p.copy(_p); return o; };
const undo = (o, A, h) => { _q.copy(A.q).invert(); o.p.copy(h.p).sub(A.p).applyQuaternion(_q); o.q.multiplyQuaternions(_q, h.q); return o; };      // h in A's space

const SHAPE = new Map();
const fingersOf = a => { if (typeof a !== 'string') return a; if (!SHAPE.has(a)) SHAPE.set(a, HANDS[a]); return SHAPE.get(a); };

// SLIP: how far (m) the hand slides down a magazine that disappears into the grip. LOW: where the hand moves to beside a sniper's
// bolt handle when it is down (check_anim.mjs --tune prints both)
// where the place `P` of a clip is right now
const OFF = { any: [0.6, 0.4, 0.28], galil: [0.5, 0.3, 0.40], awp: [0.5, 0.5, 0.3], ssg08: [0.7, 0.5, 0.0] };      // (how the first finger gets out of each trigger guard)
const _pl = pose(), _mg = pose(), DEEP = { smg: 0.09, rifle: 0.16, sniper: 0.09, shotgun: 0.09 }, SLIP = { glock: 0.034, usp: 0.058, deagle: 0.046, mac10: 0.014, mag7: 0.038 }, LOW = { ssg08: [0.012, 0.008, 0], awp: [0.006, 0.008, 0] };
function placeHandAt(out, P, S, side, k) {
  const { d, clip, G } = S, sd = side === 'R' ? 1 : -1, name = typeof P === 'string' ? P : P.on;
  if (name === 'hold') {
    into(out, side === 'R' ? S.GR : G, d.on[side]);
    // (the first finger comes off the trigger while you are busy, and lies along the gun)
    // It swings out of the guard at the knuckle first and only then straightens (and the other way round coming back)
    if (side === 'R' && S.off > 0) { const w = S.off, O = OFF[d.weapon] || OFF.any, a = sm(w / O[0]), b = sm((w - O[1]) / (1 - O[1])), T = out.a; T[0] = lerp(T[0], d.off[0], b); T[1] = lerp(T[1], d.off[1], a) - O[2] * Math.sin(Math.PI * w); T[2] = lerp(T[2], d.off[2], b); T[3] = lerp(T[3], d.off[3], b); }
    return out;
  }
  if (name === 'old' || name === 'new') {
    const t = clip[name === 'old' ? 'old' : 'newm'].gun, k2 = k == null ? t[0][0] : k;
    const far = track(t.map(e => [e[0], e[1], e[3]]), k2), slip = SLIP[d.weapon] || 0;
    times(_pl, G, magAt(_mg, d, far, track(t.map(e => [e[0], e[2] || 0]), k2)));
    // (a magazine that goes up into the grip: the hand slides down it and pushes it home by its base)
    if (slip) _pl.p.add(_p.set(0, -slip * sm(1 - far / (slip * 1.5)), 0).applyQuaternion(_pl.q));
    into(out, _pl, d.on.M);
  } else if (name === 'rack') { _mg.p.set(0, 0, k != null && clip && clip.part ? track(clip.part, k) * S.full : S.back);      // (let go, it flies home without the hand)
    _mg.q.identity(); into(out, times(_pl, G, _mg), d.on.C); }
  else if (name === 'bolt') { _mg.p.copy(S.knob).sub(d.parts.charge); _mg.q.identity(); if (LOW[d.weapon]) _mg.p.addScaledVector(_p.fromArray(LOW[d.weapon]), 1 - S.lift);      // (the handle down beside the stock: the fingertips stay outside it)
    into(out, times(_pl, G, _mg), d.on.B); }
  if (typeof P === 'string' && name !== 'pouch') return out;
  const F = typeof P === 'string' ? POUCH : P;
  if (name === 'pouch' && d.on.M) out.a.set(d.on.M.a);
  if (F.palm || F.f) {
    // a place given by hand: on the gun, its magazine, its slide, or in front of the camera ('cam': metres there)
    const on = F.on || 'cam';
    turned(F.f, F.n, 1, _q2);
    if (on === 'cam' && S.pouch) { out.c.copy(S.pouch.c); out.q.copy(S.pouch.q); }      // (another player: on their vest)
    else if (on === 'cam') { _mg.p.set(...F.palm); if (name === 'pouch') _mg.p.y -= DEEP[d.parts.kind] || 0; _mg.p.sub(S.H).divideScalar(S.scale); out.c.copy(_mg.p); out.q.copy(_q2); }
    else {
      const fr = on === 'gun' ? G : on === 'mag' ? times(_pl, G, magAt(_mg, d, 0, 0)) : on === 'part' ? times(_pl, G, (_mg.p.set(0, 0, S.back), _mg.q.identity(), _mg)) : G;
      out.c.set(...F.palm); const at = d.parts[F.at || (on === 'part' ? 'charge' : on === 'mag' ? 'magGrab' : '')]; if (at) out.c.add(at);      // (from a spot on the gun: its bolt catch, its port…)
      out.c.applyQuaternion(fr.q).add(fr.p); out.q.multiplyQuaternions(fr.q, _q2);
    }
  }
  if (F.move) out.c.add(_p.set(...F.move).applyQuaternion(out.q));      // (moved a little, in the hand's own directions)
  if (F.fingers) out.a.set(fingersOf(F.fingers));
  return out;
}
const _q2 = new Quat();

// a hand on its way: from A to B, s = 0–1
const _hA = newHand(), _hB = newHand(), OPEN_HAND = [0.10, 0.10, 0.22, 0.14, 0.03, 0.14, 0.26, 0.16, -0.04, 0.20, 0.30, 0.18, -0.12, 0.28, 0.32, 0.18, 0.80, 0.52, 0.28, 0.52, 0.80, 0.30, 0.34, 0.90, 0.28];
const unsm = v => { let a = 0, b = 1; for (let i = 0; i < 14; i++) { const m = (a + b) / 2; if (sm(m) < v) a = m; else b = m; } return (a + b) / 2; };
const PEEL = [0.05, 0.05], bump = x => (x <= 0 || x >= 1 ? 0 : 16 * x * x * (1 - x) * (1 - x));
function travel(out, A, B, s, o = {}) {
  const tw = o.turn || 0, e = ease(o.ease, s), r = ease(o.ease, clamp01(tw > 0 ? (s - tw) / (0.94 - tw) : s / (0.88 + tw))), arc = o.arc, w = 4 * e * (1 - e);
  out.c.lerpVectors(A.c, B.c, e); if (arc) { out.c.x += arc[0] * w; out.c.y += arc[1] * w; out.c.z += arc[2] * w; }
  // (it lifts off the way its palm faces away, and comes down on the next thing palm first, as hands do)
  const P = o.peel || PEEL, near = o.ease ? Math.max(s, unsm(e)) : s, up = P[0] * bump((near - (o.ease === 'off' ? 0 : 0.07)) / 0.5), down = P[1] * bump((0.93 - near) / 0.5);      // (near: how far along it is, so the fingers close as it gets there)
  if (up) out.c.add(_p.set(0, 0, -up).applyQuaternion(A.q)); if (down) out.c.add(_p.set(0, 0, -down).applyQuaternion(B.q));
  out.q.copy(A.q).slerp(B.q, r);
  const op = o.open == null ? 0.55 : o.open;
  for (let i = 0; i < FINGERS; i++) {
    // the first finger leads, the little one follows
    const lag = i < 16 ? (i >> 2) * 0.035 : 0, f = clamp01((s - 0.12 - lag) / 0.70), v = lerp(A.a[i], B.a[i], sm(f));
    out.a[i] = lerp(v, OPEN_HAND[i], op * sm((s - lag) / 0.26) * (1 - sm((near - 0.68 - lag) / (0.32 - lag))));
  }
  return out;
}
function handAt(out, T, S, side, k) {
  let i = 0; while (i + 1 < T.length && T[i + 1][0] <= k) i++;
  const c = T[i], nx = T[i + 1];
  if (k <= c[1] || !nx) return placeHandAt(out, c[2], S, side, k);
  placeHandAt(_hA, c[2], S, side, c[1]); placeHandAt(_hB, nx[2], S, side, nx[0]);
  return travel(out, _hA, _hB, (k - c[1]) / (nx[0] - c[1]), nx[3]);
}

// ---------- no jumps ----------
// When a clip is cut short (you shoot, or reload while looking the gun over), whatever was on screen glides into what comes next
const HUSH = 1e-5;
function soak(A, name, raw, jump, dt, T) {      // raw: { p | c, q, a? }
  const s = A[name] || (A[name] = { was: null, off: null, t: 0, T }), P = raw.p || raw.c;
  if (jump && s.was) {
    s.off = { p: s.was.p.clone().sub(P), q: s.was.q.clone().multiply(_q.copy(raw.q).invert()), a: raw.a ? s.was.a.map((v, i) => v - raw.a[i]) : null };
    s.t = 0; s.T = Math.max(T, Math.min(0.34, s.off.p.length() / 1.1));
    if (s.off.p.length() < HUSH && Math.abs(s.off.q.w) > 1 - 1e-9 && !(s.off.a && s.off.a.some(v => Math.abs(v) > 1e-3))) s.off = null;
  }
  if (s.off) {
    const w = 1 - sm(s.t / s.T); s.t += dt;
    if (w <= 0) s.off = null;
    else { P.addScaledVector(s.off.p, w); raw.q.premultiply(_q.identity().slerp(s.off.q, w)); if (s.off.a) for (let i = 0; i < raw.a.length; i++) raw.a[i] += s.off.a[i] * w; }
  }
  if (!s.was) s.was = { p: new V3(), q: new Quat(), a: raw.a ? raw.a.slice() : null };
  s.was.p.copy(P); s.was.q.copy(raw.q); if (raw.a) s.was.a.set(raw.a);
}

// ---------- a hanging strap (MAC-10) ----------
// the hanging strap (MAC-10): swung in world space by slingStep (models.js), so it lags when the player walks,
// turns, jumps or fires, then settles hanging straight down
const _qGw = new THREE.Quaternion(), _vSl = new THREE.Vector3(), _mSl = new THREE.Matrix4();
const _camQ0 = new THREE.Quaternion(), _camP0 = new THREE.Vector3();
function swingSling(vm, gun, u, A, st, dt) {
  const cam = st.cam, camQ = cam ? cam.quaternion : _camQ0, camP = cam ? cam.position : _camP0;
  vm.updateMatrix(); gun.updateMatrix();
  _mSl.multiplyMatrices(vm.matrix, gun.matrix);
  const ring = _vSl.copy(u.slingSegs[0].position).applyMatrix4(_mSl).applyQuaternion(camQ).add(camP);   // the ring, in the world
  _qGw.copy(camQ).multiply(vm.quaternion).multiply(gun.quaternion);                                   // the gun's turn, in the world
  const kick = st.fireT < (A.slFired ?? 9) && st.fireT < 0.05;                                       // a new shot
  A.slFired = st.fireT;
  slingStep(u, A, ring, _qGw, kick, dt);
}


// ---------- every frame ----------
const _G = pose(), _GR = pose(), _hR = newHand(), _hL = newHand(), _knob = new V3(), _H = new V3(), _g6 = new Array(6), _e = new THREE.Euler();
const LOCK = 0.026;      // how far back a pistol's slide locks open
// Plays what st says on one gun: the gun, its parts and magazines, and where both hands are (_hR, _hL). d: { weapon, gun, parts, rest }.
// Used for your own gun (poseViewModel) and for the one in another player's hands (poseHeld)
function play(d, st) {
  const u = d.parts, gun = d.gun;
  const kind = u.kind, dt = Math.min(0.05, Math.max(0.001, st.dt || 1 / 60)), weapon = d.weapon, melee = kind === 'melee';
  const A = d.anim || (d.anim = {});
  if (!d.on) {
    d.on = { R: handOn(weapon, u, 'R', 1), L: handOn(weapon, u, 'L', -1), M: u.mag ? handOn(weapon, u, 'M', -1) : null, C: u.charge ? handOn(weapon, u, 'C', -1) : null, B: u.bolt ? handOn(weapon, u, 'B', 1) : null };
    const I = gloveHold(weapon, 'I'); d.off = I ? I.fingers : null;
  }
  // ---- which clip is playing, and where it is ----
  let clip = null, k = 0;
  if (st.shell >= 0) { clip = clipFor(weapon, 'shell'); k = st.shell; }
  else if (st.reload >= 0) { clip = clipFor(weapon, st.reloadEmpty ? 'empty' : 'tac') || clipFor(weapon, 'tac'); k = st.reload; }
  else if (st.inspect >= 0) { clip = clipFor(weapon, st.show || 'inspect'); if (clip) { k = st.inspect / clip.dur; if (k >= 1) clip = null; } }
  const loop = clip && clip.loop, jump = clip !== A.clip || (clip && k < A.k - 1e-6 && !loop);
  A.clip = clip; A.k = k;

  // ---- moving parts back to rest ----
  if (u.mag) { u.mag.position.copy(d.rest.mag.p); u.mag.rotation.copy(d.rest.mag.r); u.mag.visible = true; }
  if (u.slide) u.slide.position.copy(d.rest.slide);
  if (u.pump) u.pump.position.copy(d.rest.pump);
  if (u.bolt) { u.bolt.position.copy(d.rest.bolt.p); u.bolt.rotation.copy(d.rest.bolt.r); }
  if (u.handle) u.handle.position.copy(d.rest.handle);
  if (u.hammer) u.hammer.rotation.x = 0;

  // ---- the gun: the clip's path, then what shooting does to it ----
  const g = _g6; g.fill(0);
  if (clip) sampleGun(clip.path, k, g);
  if (loop) for (let i = 0; i < 6; i++) g[i] += clip.at[i];      // (a shotgun being fed stays turned over from shell to shell)
  let slideBack = 0, pumpBack = 0, boltK = null;
  if (u.slide) {      // pistol slides blow back (and lock open on an empty magazine)
    const f = st.fireT;
    slideBack = (st.empty && !(st.reload >= 0) ? 1 : f < 0.025 ? sm(f / 0.025) : 1 - sm((f - 0.025) / 0.07)) * LOCK;
  }
  if (u.pump && st.pump >= 0) {      // MAG-7: pumped after each shot
    pumpBack = (sm(st.pump / 0.42) - sm((st.pump - 0.52) / 0.42)) * (u.stroke || 0.055);
    g[3] -= 0.6 * pumpBack; g[2] += 0.15 * pumpBack;
  }
  // the bolt worked after a shot: lift, pull, push, down
  if (u.bolt && st.bolt >= 0) {
    boltK = st.bolt; const w = sm(boltK / 0.12) * (1 - sm((boltK - 0.8) / 0.18));
    g[5] += 0.16 * w; g[3] -= 0.05 * w; g[1] -= 0.02 * w; g[0] += 0.01 * w;
  }
  _G.p.set(g[0], g[1], g[2]); _G.q.setFromEuler(_e.set(g[3], g[4], g[5], 'YXZ'));
  if (kind === 'bomb') { _G.p.y -= 0.03; _G.p.z -= 0.06; }
  if (melee && u.rot) _G.q.multiply(_q.setFromEuler(_e.set(u.rot[0] ?? u.rot.x, u.rot[1] ?? u.rot.y, u.rot[2] ?? u.rot.z, 'XYZ')));      // (tipped forwards in the fist)

  // ---- a trick: the gun turns round the trigger finger while the hand only flicks ----
  _GR.p.copy(_G.p); _GR.q.copy(_G.q);
  let open = 0;
  if (clip && clip.spin) {
    const a = track(clip.spin.turn, k), w = track(clip.spin.wrist, k), pv = _pv.fromArray(clip.spin.pivot); open = track(clip.spin.open, k);
    const about = (o, r) => { if (!r) return; o.p.add(_pw.copy(pv).applyQuaternion(o.q)); o.q.multiply(_q.setFromAxisAngle(XAX, r)); o.p.sub(_pw.copy(pv).applyQuaternion(o.q)); };
    about(_GR, w); about(_G, a);
    // (the open hand hangs back, so the grip swings past the palm)
    if (clip.spin.away && open) _GR.p.add(_pw.fromArray(clip.spin.away).multiplyScalar(open).applyQuaternion(_GR.q));
  }

  soak(A, 'gun', _G, jump, dt, 0.18); soak(A, 'grip', _GR, jump, dt, 0.18);

  // ---- slide, handle, pump, bolt ----
  if (clip && clip.part) {
    const p = track(clip.part, k), full = clip.stroke || u.stroke || 0.05;
    if (u.slide) slideBack = Math.max(slideBack, p * 0.034); else if (u.pump) pumpBack = p * full; else if (u.handle) u.handle.position.z += p * full;
    A.back = u.slide ? slideBack : p * full;
  } else A.back = slideBack;
  if (u.slide) u.slide.position.z += slideBack;
  if (u.pump) u.pump.position.z += pumpBack;
  if (u.hammer) u.hammer.rotation.x = 1.35 * clamp01(slideBack / LOCK);
  let lift = 0, pull = 0;
  if (boltK != null) { lift = sm((boltK - 0.15) / 0.1) - sm((boltK - 0.64) / 0.1); pull = sm((boltK - 0.26) / 0.15) - sm((boltK - 0.47) / 0.15); }
  else if (clip && clip.lift) { lift = track(clip.lift, k); pull = track(clip.pull, k); }
  if (u.bolt) {
    if (lift || pull) { u.bolt.rotation.z += lift * 1.15; u.bolt.position.z += pull * (u.stroke || 0.075); }
    u.bolt.updateMatrix(); _knob.copy(u.charge).sub(d.rest.bolt.p).applyMatrix4(u.bolt.matrix);
  }

  // ---- the hands ----
  _H.fromArray(st.hold || ZERO3);
  const S = _S; S.d = d; S.clip = clip; S.G = _G; S.GR = _GR; S.back = A.back; S.full = u.slide ? 0.034 : (clip && clip.stroke) || u.stroke || 0.05; S.knob = _knob; S.lift = lift; S.off = clip && d.off ? track(clip.finger, k) : 0; S.H = _H; S.scale = st.scale || 1; S.pouch = st.pouch || null; S.far = !!st.reach;
  if (boltK != null) handAt(_hR, BOLT_HAND, S, 'R', boltK); else if (clip && clip.R) handAt(_hR, clip.R, S, 'R', k); else placeHandAt(_hR, 'hold', S, 'R');
  if (clip && clip.L) handAt(_hL, clip.L, S, 'L', k); else placeHandAt(_hL, 'hold', S, 'L');
  if (pumpBack) _hL.c.add(_p.set(0, 0, pumpBack).applyQuaternion(_G.q).multiplyScalar(clip && clip.pumpHand ? track(clip.pumpHand, k) : 1));
  if (open > 0) for (let i = 4; i < FINGERS; i++) _hR.a[i] = lerp(_hR.a[i], OPEN_HAND[i], open);
  const cut = jump || boltK != null !== !!A.bolting; A.bolting = boltK != null;
  soak(A, 'R', _hR, cut, dt, 0.16); soak(A, 'L', _hL, jump || (loop && A.loopK > k), dt, 0.18); A.loopK = loop ? k : 0;
  if (st.reach) { st.reach(_hR, 1, _G.q); st.reach(_hL, -1, _G.q); }      // (an arm is only so long: what the hand holds stays in it)

  // ---- magazines: the old one out, a new one in ----
  if (u.mag) mags(d, clip, k, S);
  if (u.port) shellIn(d, clip, k, S);

  gun.position.copy(_G.p); gun.quaternion.copy(_G.q); gun.updateMatrix();
  S.k = k; S.dt = dt; S.busy = !!(clip || A.gun.off || A.grip.off || A.R.off || A.L.off);
  return S;
}
export function poseViewModel(vm, st) {
  const d = vm.userData, u = d.parts;
  if (!u) return;
  if (!st.hold) st.hold = [vm.position.x, vm.position.y, vm.position.z];
  st.scale = vm.scale.x;
  const S = play(d, st);
  wearHand(d.handR, _hR); wearHand(d.handL, _hL);
  if (u.slingSegs) swingSling(vm, d.gun, u, d.anim, st, S.dt);
  arms(vm, d, st, S.clip, S.k);
}
// Another player reloading (animateModel in models.js): the same clips, on the gun in front of their chest. st: { dt, name (of the
// clip, or null = hands back to holding the gun), k (0-1), pouch: { c, q } (where the magazines on their vest are, in the gun's
// resting space), reach(hand, side) (pulls a hand back to where its arm can get to) }. Returns { busy, R, L }: each hand's
// wrist, turn and fingers, in the gun's resting space; busy = not all back at rest yet
const NOT = { fireT: 9, bolt: -1, pump: -1, inspect: -1, reload: -1, shell: -1, empty: false, reloadEmpty: false, show: null, name: null };
const _st = {}, _both = { busy: false, R: null, L: null };
export function poseHeld(d, st) {
  Object.assign(_st, NOT, st);
  if (st.name === 'shell') _st.shell = st.k;
  else if (st.name === 'rack') { const c = clipFor(d.weapon, 'rack'); if (c) { _st.show = 'rack'; _st.inspect = st.k * c.dur; } }
  else if (st.name) { _st.reload = st.k; _st.reloadEmpty = st.name === 'empty'; }
  _both.busy = play(d, _st).busy; _both.R = wristOf(_hR); _both.L = wristOf(_hL);
  return _both;
}
// (wrist: never called p, which soak() would take for the hand's place)
const wristOf = h => { (h.wrist || (h.wrist = new V3())).copy(h.c).sub(_p.copy(PALM).applyQuaternion(h.q)); return h; }, ZERO3 = [0, 0, 0];
const _S = {}, BOLT_HAND = [[0, 0, 'hold'], [0.14, 0.76, 'bolt', { arc: [0.03, -0.02, 0.02], open: 0.5 }], [1, 1, 'hold', { arc: [0.03, -0.02, 0.02], open: 0.5 }]];
function wearHand(g, h) { g.quaternion.copy(h.q); g.position.copy(h.c).sub(_p.copy(PALM).applyQuaternion(h.q)); bendFingers(g, h.a); g.updateMatrix(); }

// the magazines' places. There is one in the gun's model; a second one (a copy) is there while two are on screen
const _held = pose(), _inHand = pose(), _mm = pose();
function mags(d, clip, k, S) {
  const u = d.parts, O = clip && clip.old, N = clip && clip.newm;
  if (d.mag2) d.mag2.visible = false;
  if (!O && !N) return;
  // (held: where a magazine is, seen from the palm holding it)
  _held.p.copy(d.on.M.c); _held.q.copy(d.on.M.q); undo(_inHand, _held, IDENT);
  const inHand = () => { _held.p.copy(_hL.c); _held.q.copy(_hL.q); return times(_mm, _held, _inHand); }, put = (m, w) => { undo(_mg, S.G, w); m.position.copy(_mg.p); m.quaternion.copy(_mg.q); m.visible = true; };
  // (you see another player's empty magazine fall all the way to the floor)
  const oldOn = O && k < (S.far && O.fall ? O.fall[0] + 0.44 / clip.dur : O.gone), newOn = N && k >= N.hand;
  if (oldOn) {
    const last = O.gun[O.gun.length - 1][0];
    if (k <= last || O.stay) { magAt(_mg, d, track(O.gun.map(e => [e[0], e[1], e[3]]), k), track(O.gun.map(e => [e[0], e[2] || 0]), k)); u.mag.position.copy(_mg.p); u.mag.quaternion.copy(_mg.q); }
    else if (O.fall) {
      // it drops: where it left the gun, then its own way down
      const [t0, v, w] = O.fall, t = (k - t0) * clip.dur, F = d.anim.fall && d.anim.fall.clip === clip && d.anim.fallK <= k ? d.anim.fall : (d.anim.fall = { clip, ...times(pose(), S.G, magAt(_mg, d, O.gun[O.gun.length - 1][1], 0)) });
      d.anim.fallK = k;
      _mm.p.copy(F.p); _mm.p.x += v[0] * t; _mm.p.y += v[1] * t - 5.6 * t * t; _mm.p.z += v[2] * t; _mm.q.copy(F.q).multiply(_q.setFromEuler(_e.set(w[0] * t, w[1] * t, w[2] * t, 'XYZ')));
      put(u.mag, _mm);
    } else put(u.mag, inHand());
  } else u.mag.visible = false;
  if (newOn) {
    let m = u.mag;
    if (oldOn) { m = d.mag2 || (d.mag2 = u.mag.clone()); if (!m.parent) d.gun.add(m); const a = [], b = []; u.mag.traverse(o => a.push(o)); m.traverse(o => b.push(o)); b.forEach((o, i) => { if (o.isMesh) o.material = a[i].material; }); }
    if (k >= N.gun[0][0]) { magAt(_mg, d, track(N.gun.map(e => [e[0], e[1], e[3]]), k), track(N.gun.map(e => [e[0], e[2] || 0]), k)); m.position.copy(_mg.p); m.quaternion.copy(_mg.q); m.visible = true; } else put(m, inHand());
  }
}
const IDENT = pose();
// a shell between the fingertips, then up into the port
function shellIn(d, clip, k, S) {
  const on = clip && clip.shell && k > clip.shell[0] && k < clip.shell[2];
  if (!on) { if (d.shellMesh) d.shellMesh.visible = false; return; }
  if (!d.shellMesh) {
    d.shellMesh = new THREE.Group();
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.05, 12), new THREE.MeshStandardMaterial({ color: '#b3262a', roughness: 0.5 }));
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0102, 0.0102, 0.014, 12), new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.3 }));
    r.rotation.x = b.rotation.x = Math.PI / 2; b.position.z = 0.03; d.shellMesh.add(r, b); d.gun.add(d.shellMesh);
  }
  const m = d.shellMesh; m.visible = true;
  // held where the thumb and first finger meet; the last bit it slides in ahead of the thumb
  _held.p.copy(_hL.c); _held.q.copy(_hL.q); _mm.p.fromArray(clip.shellAt).applyQuaternion(_held.q).add(_held.p); _mm.q.copy(S.G.q);
  undo(_mg, S.G, _mm); m.position.copy(_mg.p); m.quaternion.copy(_mg.q);
  const w = sm((k - clip.shell[1]) / (clip.shell[2] - clip.shell[1])); if (w > 0) { m.position.lerp(_p.copy(d.parts.port).add(_pw.set(0, 0.012, -0.055)), w); }
}

// ---------- forearms: from each wrist to an elbow that hangs from the shoulder ----------
// The elbows belong to the camera, not the gun (they stay put when the gun turns) and follow the hands part of the way
const _inv = new M4(), _base = new M4(), _bp = new V3(), _bq = new Quat(), _bs = new V3(), _shift = new V3(), _el = new V3(), _t = new V3(), _gm = new M4(), _anc = new V3();
function arms(vm, d, st, clip, k) {
  vm.updateMatrix(); _inv.copy(vm.matrix).invert();
  const H = st.hold || [vm.position.x, vm.position.y, vm.position.z];
  _bp.set(H[0], H[1], H[2]); _base.compose(_bp, _bq.setFromEuler(_e.set(H[4] || 0, H[3] || 0, 0, 'XYZ')), _bs.copy(vm.scale));
  _shift.subVectors(vm.position, _bp).multiplyScalar(0.6);
  for (const s of [1, -1]) {
    const hand = s > 0 ? d.handR : d.handL, arm = s > 0 ? d.armR : d.armL; if (!arm.visible) continue;
    const rest = s > 0 ? d.on.R : d.on.L, h = s > 0 ? _hR : _hL, anchor = _anc.copy(s > 0 ? d.elbowR : d.elbowL);
    const E = clip && clip[s > 0 ? 'elbowR' : 'elbowL']; if (E) { anchor.x += track(E.x, k); anchor.y += track(E.y, k); anchor.z += track(E.z, k); }
    _t.copy(h.c).sub(rest.c).applyQuaternion(vm.quaternion).multiplyScalar(vm.scale.x);
    _el.copy(anchor).applyMatrix4(_base).add(_shift).addScaledVector(_t, 0.5).applyMatrix4(_inv);
    aimForearm(arm, hand, _el);
  }
}
// a wrist bends so far and no further: past that the forearm turns with the hand
const BEND = 0.85, _out = new V3(), _wr = new V3(), _dir = new V3(), _cx = new V3(), _cz = new V3(), _cm = new M4();
function aimForearm(arm, hand, elbow) {
  const wrist = _wr.copy(hand.userData.wrist).applyQuaternion(hand.quaternion).add(hand.position), dir = _dir.subVectors(elbow, wrist), len = dir.length(); dir.normalize();
  _out.copy(hand.userData.out).applyQuaternion(hand.quaternion);
  const a = Math.acos(Math.max(-1, Math.min(1, _out.dot(dir))));
  if (a > BEND * 0.6) { const m = BEND * (1 - 0.4 * Math.exp(-(a - BEND * 0.6) / (BEND * 0.4))); dir.copy(_out).applyQuaternion(_q.setFromAxisAngle(_cx.crossVectors(_out, _dir2.subVectors(elbow, wrist)).normalize(), m)); }
  arm.position.copy(wrist); arm.quaternion.setFromUnitVectors(UP, dir); arm.scale.set(1, Math.max(len, 0.42), 1);
  // the glove's cuff sits on the wrist in line with the forearm, its strap on the back of the hand
  const cuff = arm.userData.cuff;
  if (cuff) {
    cuff.position.copy(wrist); _cz.copy(hand.userData.back).applyQuaternion(hand.quaternion).addScaledVector(dir, -_cz.dot(dir)).normalize();
    cuff.quaternion.setFromRotationMatrix(_cm.makeBasis(_cx.crossVectors(dir, _cz), dir, _cz));
  }
}
const _dir2 = new V3();
