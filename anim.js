import * as THREE from 'three';
import { slingStep } from './models.js';
import { fitHold, clearHold, wrapHold, keeper, keepHandOut, keepArmOut, armPen, heldOff, trianglesOf, PRESET, lerpPose, POSE_N } from './hands.js';

// First-person weapon animations: pulling the gun out (draw), racking it, looking it over (inspect), recoil.
// A pose is [x, y, z, pitch, yaw, roll] added to the gun's resting position. Keyframes are
// [time 0–1, pose]; poses in between are smoothed.
//
// Nothing turns far (owner: "don't over-rotate"): every pose the gun goes through while you can see it stays within
// LIMIT (radians: pitch, yaw, roll), so it never flips or spins round, only tilts enough to show its side.
// (The one exception is the Deagle's trick spin, a flourish round the trigger finger.) check_anim.mjs checks this.
export const LIMIT = { pitch: 0.4, yaw: 0.55, roll: 0.45 };

const Z = [0, 0, 0, 0, 0, 0];

// where the gun starts when you pull it out (below the screen), by weapon type
const DRAW_FROM = {
  pistol: [0.04, -0.22, 0.04, -0.5, 0.25, 0.35],
  smg: [0.08, -0.24, 0.05, -0.45, 0.32, 0.3],
  shotgun: [0.1, -0.26, 0.06, -0.42, 0.36, 0.28],
  rifle: [0.12, -0.28, 0.07, -0.4, 0.4, 0.3],
  sniper: [0.14, -0.3, 0.08, -0.38, 0.42, 0.26],
  bomb: [0, -0.3, 0.05, -0.5, 0, 0],
  melee: [0.06, -0.3, 0.06, -0.5, 0.2, 0.45],
};
// A gun is up by DRAW_RISE of its draw, racked during DRAW_RACK (see `rackLeft` / `workBolt`; the equip sound in
// audio.js plays in time with it), then settles; the bomb and the spoon just come up.
export const DRAW_RISE = 0.36, DRAW_RACK = [0.36, 0.8];

// Looking the gun over. Each inspect is a few poses the hands move the gun through: it eases
// into each pose, drifts a little while you look, then flows on to the next (see `curve`; the
// curve never swings past a pose and back). Keys: [time 0–1, pose]. `check`: the part of it where
// the left hand checks the chamber (pulls the slide / charging handle / pump back a little and lets
// it forward again; bolt guns lift the bolt and ease it back), `checkL` for a charging handle on the
// LEFT side (seen when the gun shows its left side). Every turn is kept within LIMIT (`tame`).
const INSPECT = {
  // left side, lift it over, right side (a press check), a glance down the sights, back
  pistol: { dur: 2.7, check: [0.58, 0.78], keys: [[0, Z], [0.15, [-0.05, 0.045, 0.02, 0.14, 0.86, 0.5]], [0.38, [-0.055, 0.05, 0.02, 0.17, 0.93, 0.56]],
    [0.46, [-0.045, 0.07, 0.0, 0.3, -0.1, 0.0]], [0.54, [-0.07, 0.035, -0.01, 0.1, -1.2, -0.3]], [0.8, [-0.072, 0.04, -0.01, 0.12, -1.26, -0.33]],
    [0.9, [0.0, 0.03, -0.005, 0.2, -0.05, -0.08]], [1, Z]] },
  smg: { dur: 2.9, check: [0.62, 0.8], checkL: [0.18, 0.38], keys: [[0, Z], [0.16, [-0.055, 0.05, 0.03, 0.2, 0.74, 0.6]], [0.4, [-0.06, 0.058, 0.03, 0.24, 0.8, 0.66]],
    [0.5, [-0.07, 0.075, 0.01, 0.4, 0.05, 0.4]], [0.6, [-0.08, 0.055, 0.0, 0.42, -0.72, 0.38]], [0.82, [-0.082, 0.06, 0.0, 0.45, -0.77, 0.42]], [1, Z]] },
  shotgun: { dur: 3.1, check: [0.62, 0.8], keys: [[0, Z], [0.17, [-0.065, 0.05, 0.03, 0.15, 0.78, 0.52]], [0.4, [-0.07, 0.058, 0.03, 0.19, 0.84, 0.58]],
    [0.5, [-0.08, 0.075, 0.01, 0.38, 0.05, 0.4]], [0.6, [-0.09, 0.055, 0.0, 0.4, -0.68, 0.35]], [0.82, [-0.092, 0.06, 0.0, 0.43, -0.72, 0.38]], [1, Z]] },
  // across the body showing the left side, then raised muzzle-up to the right to show the right
  // side and the magazine (SMGs, shotguns and snipers do the same)
  rifle: { dur: 3.3, check: [0.62, 0.8], checkL: [0.18, 0.38], keys: [[0, Z], [0.16, [-0.07, 0.06, 0.04, 0.18, 0.78, 0.48]], [0.4, [-0.075, 0.07, 0.04, 0.24, 0.85, 0.53]],
    [0.5, [-0.08, 0.08, 0.01, 0.4, 0.05, 0.42]], [0.6, [-0.09, 0.06, 0.0, 0.42, -0.7, 0.35]], [0.82, [-0.092, 0.065, 0.0, 0.45, -0.74, 0.38]], [1, Z]] },
  sniper: { dur: 3.5, check: [0.63, 0.81], keys: [[0, Z], [0.18, [-0.07, 0.04, -0.04, 0.22, 0.88, 0.3]], [0.42, [-0.075, 0.047, -0.04, 0.26, 0.94, 0.33]],
    [0.52, [-0.07, 0.065, -0.05, 0.36, 0.1, 0.2]], [0.62, [-0.09, 0.045, -0.04, 0.38, -0.65, 0.3]], [0.84, [-0.092, 0.05, -0.04, 0.41, -0.7, 0.33]], [1, Z]] },
  bomb: { dur: 2.4, keys: [[0, Z], [0.25, [0, 0.06, 0.06, 0.8, 0.25, 0.05]], [0.45, [0, 0.065, 0.06, 0.84, 0.3, 0.08]], [0.65, [0, 0.06, 0.06, 0.8, -0.3, 0.2]], [0.8, [0, 0.062, 0.06, 0.82, -0.34, 0.22]], [1, Z]] },
  // the spoon: hold it up, look at the bowl, turn it to the other side, back (no twirl any more)
  melee: { dur: 2.6, keys: [[0, Z], [0.18, [-0.08, 0.08, 0.02, 0.6, 0.5, 0.2]], [0.4, [-0.08, 0.085, 0.02, 0.64, 0.56, 0.24]], [0.55, [-0.075, 0.085, 0.02, 0.62, -0.5, -0.1]], [0.76, [-0.075, 0.087, 0.02, 0.64, -0.56, -0.12]], [1, Z]] },
};

// a few guns get their own flourish
const SPECIAL = {
  // left side, right side, then the left hand lets go and the gun is spun forwards round the
  // trigger finger (see `spin`) and caught
  deagle: { dur: 3.1, check: [0.13, 0.28], keys: [[0, Z], [0.12, [-0.05, 0.045, 0.02, 0.14, 0.86, 0.5]], [0.29, [-0.055, 0.05, 0.02, 0.17, 0.93, 0.56]],
    [0.37, [-0.045, 0.07, 0.0, 0.3, -0.1, 0.0]], [0.44, [-0.07, 0.035, -0.01, 0.1, -1.2, -0.3]], [0.53, [-0.072, 0.04, -0.01, 0.12, -1.26, -0.33]],
    [0.65, [-0.025, 0.03, -0.035, 0.04, 0.75, 0.12]], [0.86, [-0.025, 0.03, -0.035, 0.03, 0.72, 0.1]], [1, Z]],
    spin: { at: 2.16, windup: 0.12, dur: 0.3, settle: 0.14, hand: [0.57, 0.97], pivot: [0, -0.028, -0.05] } },
  glock: { dur: 2.6, check: [0.57, 0.77], keys: [[0, Z], [0.15, [-0.045, 0.05, 0.02, 0.24, 0.72, 0.85]], [0.38, [-0.05, 0.056, 0.02, 0.28, 0.77, 0.92]],
    [0.46, [-0.045, 0.07, 0.0, 0.32, -0.05, 0.1]], [0.55, [-0.065, 0.03, -0.01, 0.0, -1.15, -0.55]], [0.78, [-0.068, 0.035, -0.01, -0.02, -1.2, -0.58]], [1, Z]] },
  ak47: { dur: 3.3, check: [0.62, 0.8], keys: [[0, Z], [0.16, [-0.07, 0.065, 0.04, 0.2, 0.8, 0.62]], [0.4, [-0.075, 0.075, 0.04, 0.26, 0.86, 0.68]],
    [0.5, [-0.08, 0.085, 0.01, 0.42, 0.05, 0.45]], [0.6, [-0.09, 0.06, 0.0, 0.45, -0.72, 0.4]], [0.8, [-0.092, 0.065, 0.0, 0.48, -0.76, 0.44]], [1, Z]] },
  awp: { dur: 3.6, check: [0.63, 0.81], keys: [[0, Z], [0.18, [-0.075, 0.045, -0.045, 0.3, 0.98, 0.2]], [0.42, [-0.08, 0.052, -0.045, 0.34, 1.04, 0.23]],
    [0.52, [-0.075, 0.068, -0.055, 0.4, 0.15, 0.15]], [0.62, [-0.095, 0.045, -0.045, 0.4, -0.68, 0.28]], [0.82, [-0.097, 0.05, -0.045, 0.43, -0.73, 0.31]], [1, Z]] },
  mag7: { dur: 3.0, check: [0.62, 0.8], keys: [[0, Z], [0.17, [-0.055, 0.06, 0.03, 0.42, 0.62, 0.36]], [0.4, [-0.06, 0.068, 0.03, 0.47, 0.66, 0.4]],
    [0.5, [-0.075, 0.08, 0.01, 0.48, 0.05, 0.29]], [0.6, [-0.085, 0.055, 0.0, 0.42, -0.68, 0.26]], [0.8, [-0.087, 0.06, 0.0, 0.45, -0.72, 0.28]], [1, Z]] },
};

// Keep every inspect within LIMIT: each turn (pitch, yaw, roll) of a def is scaled down as a whole, so the shape of
// the move stays the same, only smaller. The bomb looks down at its keypad within the same pitch.
function tame(def) {
  for (const [j, lim] of [[3, LIMIT.pitch], [4, LIMIT.yaw], [5, LIMIT.roll]]) {
    const top = Math.max(...def.keys.map(([, p]) => Math.abs(p[j])));
    if (top > lim * 0.95) for (const [, p] of def.keys) p[j] *= lim * 0.95 / top;
  }
  return def;
}
for (const d of [...Object.values(INSPECT), ...Object.values(SPECIAL)]) tame(d);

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



// ---------- smooth curves through keyframes ----------
// A Hermite curve whose speed carries through each key (no stop-start at every key), easing
// in at the first key and out at the last. keys: [[t, [values…], stop?], …]; a key marked
// `stop` is a dead stop (a hand grabbing something, say).
function tan(keys, i, j) {
  if (i === 0 || i === keys.length - 1 || keys[i][2]) return 0;
  return (keys[i + 1][1][j] - keys[i - 1][1][j]) / (keys[i + 1][0] - keys[i - 1][0]);
}
// The same, but it never swings past a key and back (monotone): fast moves glide into a slow
// drift instead of overshooting the pose and wobbling back. Used for inspects.
function tanSoft(keys, i, j) {
  if (i === 0 || i === keys.length - 1 || keys[i][2]) return 0;
  const h0 = keys[i][0] - keys[i - 1][0], h1 = keys[i + 1][0] - keys[i][0];
  const d0 = (keys[i][1][j] - keys[i - 1][1][j]) / h0, d1 = (keys[i + 1][1][j] - keys[i][1][j]) / h1;
  if (d0 * d1 <= 0) return 0;
  const w0 = 2 * h1 + h0, w1 = h1 + 2 * h0;
  return (w0 + w1) / (w0 / d0 + w1 / d1);
}
function curve(keys, k, n, tf = tan) {
  const last = keys.length - 1;
  if (k <= keys[0][0]) return keys[0][1].slice(0, n);
  if (k >= keys[last][0]) return keys[last][1].slice(0, n);
  let i = 0;
  while (keys[i + 1][0] < k) i++;
  const [t0, a] = keys[i], [t1, b] = keys[i + 1];
  const h = t1 - t0 || 1e-6, u = (k - t0) / h, u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  const out = new Array(n);
  for (let j = 0; j < n; j++) out[j] = h00 * a[j] + h10 * h * tf(keys, i, j) + h01 * b[j] + h11 * h * tf(keys, i + 1, j);
  return out;
}
// the same for points: keys [[t, Vector3, stop?], …]
function curveV(out, keys, k) {
  const r = curve(keys.map(([t, v, stop]) => [t, [v.x, v.y, v.z], stop]), k, 3);
  return out.set(r[0], r[1], r[2]);
}

const inspectDef = (weaponId, type) => SPECIAL[weaponId] || INSPECT[TYPE[type]] || INSPECT.rifle;

// t = seconds since the inspect started; returns a pose, or null when it's over
export function inspectPose(weaponId, type, t) {
  const def = inspectDef(weaponId, type);
  const k = t / def.dur;
  if (k >= 1) return null;
  const p = curve(def.keys, k, 6, tanSoft);
  // hands are never perfectly still: a slow, small sway while you look (none at the start and end)
  const life = Math.sin(Math.PI * k) ** 2;
  p[0] += 0.0022 * Math.sin(t * 2.3) * life;
  p[1] += 0.0018 * Math.sin(t * 1.7 + 1.3) * life;
  p[3] += 0.014 * Math.sin(t * 1.9 + 2.1) * life;
  p[4] += 0.016 * Math.sin(t * 1.3 + 0.4) * life;
  p[5] += 0.014 * Math.sin(t * 2.1 + 0.9) * life;
  return p;
}

// One-handed tricks during an inspect (the Deagle spin), t = seconds since it started:
// { oneHand: 0–1 how far the left hand has let go, spin: the gun's forward turn round the trigger
// finger (radians, a full turn is -2π), wrist: how far the right hand flicks with it }
const TURN = Math.PI * 2;
export function inspectTrick(weaponId, type, t) {
  const def = inspectDef(weaponId, type), s = def.spin;
  if (!s || t < 0 || t >= def.dur) return null;
  const k = t / def.dur;
  const oneHand = sm((k - s.hand[0]) / 0.06) * (1 - sm((k - s.hand[1] + 0.06) / 0.06));
  // cock the wrist back (muzzle up), flick it forwards, catch it after one full turn
  const COCK = 0.32, OVER = 0.12;
  let spin = 0, wrist = 0;
  const t0 = s.at - s.windup;
  if (t >= t0 && t < s.at) {
    spin = wrist = COCK * sm((t - t0) / s.windup);
  } else if (t >= s.at) {
    const u = (t - s.at) / s.dur;
    if (u < 1) {
      // starts at full speed (the flick) and slows into the catch: snappy, not floaty
      const e = 1 - Math.pow(1 - u, 2.6);
      spin = COCK - (TURN + COCK + OVER) * e;
      wrist = COCK - (COCK + 0.3) * sm(u / 0.45) + 0.3 * sm((u - 0.45) / 0.55);
    } else {
      // the catch: settle back from the little overshoot
      const c = clamp01((t - s.at - s.dur) / s.settle);
      spin = -TURN - OVER * (1 - sm(c));
      wrist = -0.05 * Math.sin(Math.PI * c);
    }
  }
  return { oneHand, spin, wrist, pivot: s.pivot };
}

// k = how much of the draw is left (1 = just started, 0 = done). rack: the gun gets racked once it is up (guns), so it
// comes up quicker (by DRAW_RISE) and the rest of the draw is the rack and settling (poseViewModel). It eases out with a
// small overshoot, as if it was swung up and caught.
export function drawPose(type, k, rack = false) {
  const from = DRAW_FROM[TYPE[type]] || DRAW_FROM.rifle;
  const p = 1 - Math.max(0, Math.min(1, k)), rise = rack ? DRAW_RISE : 0.8;
  const u = Math.min(1, p / rise);
  const c = 1.15, e = 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);   // ease out "back": a 3 % overshoot
  return from.map(v => v * (1 - e));
}

// The chamber check during an inspect: 0–1 through it, or -1. side: where the charging handle is (-1 left, else right /
// top), so a handle on the left is checked while the gun shows its left side.
export function inspectCheck(weaponId, type, t, side = 0) {
  const def = inspectDef(weaponId, type);
  const w = (side < 0 && def.checkL) || def.check;
  if (!w || t < 0) return -1;
  const k = (t / def.dur - w[0]) / (w[1] - w[0]);
  return k > 0 && k < 1 ? k : -1;
}

// Recoil of the gun in your hands for one shot (game.js: springs that bring it back). s: how hard the gun hits (0.45–1.7).
// Pistols flip up at the wrist, rifles and SMGs push straight back into the shoulder with a small climb, shotguns and
// snipers shove back hard. Small turns only (a few degrees), with a little random roll.
const KICK = { pistol: [0.38, 0.5, 1.0], smg: [0.55, 0.2, 1.2], rifle: [0.7, 0.26, 1.4], shotgun: [0.95, 0.42, 1.2], sniper: [1.05, 0.4, 0.9] };
export function recoilKick(R, w, s, rnd = Math.random) {
  const [z, p, r] = KICK[w.type] || KICK.rifle;
  R.zv += z * s; R.pv += p * s; R.rv += (rnd() - 0.5) * r * s;
}

// ======================================================================
// Hands and moving parts of the first-person gun (see makeViewModel in models.js).
// st: { dt, reload: 0–1 progress or -1, shell: 0–1 progress of one shell (shotgun) or -1,
//       reloadEmpty, empty, fireT: seconds since the last shot, bolt: 0–1 or -1, pump: 0–1 or -1,
//       hold: where the gun sits on screen (for anchoring the elbows) }
// Everything is worked out in the gun's own space, so a hand that holds a part (magazine,
// slide, charging handle, bolt, pump) and the part always move together.

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0), ZAX = new V3(0, 0, 1);
const clamp01 = t => Math.max(0, Math.min(1, t));
// smootherstep: starts and stops without a jolt
const sm = t => { t = clamp01(t); return t * t * t * (t * (t * 6 - 15) + 10); };
// a smooth 0 → 1 → 0 bump between a and b
const bump = (k, a, b) => (k <= a || k >= b ? 0 : Math.sin(Math.PI * (k - a) / (b - a)) ** 2);

// hand orientations (left hand), built from a palm-up hold under a handguard:
// palm up, fingers wrapping up the far side, thumb forward
const PALM_UP = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new V3(0, 1, 0), new V3(0, 0, -1), new V3(-1, 0, 0)));
const rollZ = (a) => new THREE.Quaternion().setFromAxisAngle(ZAX, a).multiply(PALM_UP);
const Q_UNDER = rollZ(0.3), Q_PUMP = rollZ(0.2);
const Q_MAG = rollZ(0.55);                 // holding a magazine from below, palm turned towards you
// over the top from the left: palm down, fingers curling over the right side, wrist on your side
// (rolled onto the top-left of the slide so the forearm comes in from the left)
const Q_OVER = new THREE.Quaternion().setFromAxisAngle(ZAX, 0.7).multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new V3(0, -1, 0), new V3(0.777, 0, 0.629), new V3(-0.629, 0, 0.777))));
const Q_PRESS = rollZ(-1.25);              // palm flat against the left side of the gun
// slapping the bolt release: palm on the left side, fingers pointing up and forward, so the forearm comes from below
const Q_CATCH = new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), 1.4).multiply(Q_PRESS);
const Q_CUP = (tilt) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, 0, 0.35));
const Q_VGRIP = (tilt) => new THREE.Quaternion().setFromEuler(new THREE.Euler(-tilt, 0, 0));
const Q_BOLT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.15, 0.55, 0.95));   // right hand pinching the bolt knob
const Q_RACKR = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.2, 0, 0));   // right hand on a charging handle on the right

// ---- fitting the hands to the gun ----
// Once per gun (and detail level): each hand, at its normal hold, is closed round the parts of the gun there (hands.js):
// the right hand round the grip with its index finger on the trigger, the left round the handguard, pump, foregrip or
// the right hand (pistols). Poses for the other moments (magazine, over the top, bolt…) are set shapes blended in.
const FITS = new Map();
const _ONE = new V3(1, 1, 1), _MIR = new V3(-1, 1, 1), _O = new V3(0, 0, 0);
function fitHands(d, u, gun, R0, qR, L0, qL) {
  const key = `${d.weapon}|${d.detail}`;
  if (FITS.has(key)) return FITS.get(key);
  gun.updateWorldMatrix(true, true);
  const gunInv = new THREE.Matrix4().copy(gun.matrixWorld).invert();
  const skip = new Set(); if (u.slingSegs) for (const s of u.slingSegs) s.traverse(o => skip.add(o));
  const meshes = []; gun.traverse(o => { if (o.isMesh && o.visible && !skip.has(o)) meshes.push(o); });
  const hold = (p, q, mirror) => new THREE.Matrix4().compose(p, q, mirror ? _MIR : _ONE);
  const toFrame = (H) => H.clone().invert().multiply(gunInv);
  const HR = hold(R0, qR, false);
  const trig = u.trig ? u.trig.clone().applyMatrix4(HR.clone().invert()).toArray() : null;
  const one = u.kind === 'melee' || u.kind === 'bomb';
  // (each fit is then checked in 3D, and any finger or thumb in the gun bent out of it)
  const right = clearHold(fitHold(trianglesOf(meshes, toFrame(HR), _O), one ? 'wrap' : 'grip', one ? null : trig), trianglesOf(meshes, toFrame(HR), _O, 100));
  let left = PRESET.rest;
  if (u.kind !== 'melee') {
    const HL = hold(L0, qL, true), k = u.foreKind;
    const role = u.kind === 'bomb' ? 'wrap' : k === 'under' || k === 'pump' ? 'under' : k === 'cup' ? 'cup' : 'wrap';
    const items = meshes.slice();
    if (role === 'cup') {
      // the support hand closes round the shooting hand, so pose that first
      const rig = d.handR.userData.rig;
      rig.apply(right); d.handR.updateMatrixWorld(true);
      items.push([rig.mesh, gun.matrixWorld.clone().multiply(HR)]);
    }
    left = clearHold(fitHold(trianglesOf(items, toFrame(HL), _O), role, null), trianglesOf(items, toFrame(HL), _O, 100));
  }
  // the left hand round a magazine it carries (the magazine as it sits in the hand: at its rest place, the hand
  // where it takes hold of it, turned as for holding a magazine)
  let mag = null, magRel = null, magPar = null;
  if (u.mag && d.rest.mag) {
    const r = d.rest.mag, ax = new V3(0, -1, 0).applyEuler(r.r);
    const H0 = new V3().copy(u.magGrab || new V3(0, -0.15, 0)).applyEuler(r.r).addScaledVector(ax, -0.012).add(r.p);
    const HM = hold(H0, Q_MAG, true);
    const mm = []; u.mag.traverse(o => { if (o.isMesh) mm.push(o); });
    if (mm.length) {
      // (fitted with the magazine home in its well, against the gun round it too, so the same hold is clear both
      // when the magazine goes home and when it is carried)
      const tris = trianglesOf(meshes, toFrame(HM), _O, 100);
      mag = wrapHold(Float32Array.from(PRESET.mag), tris);
      // where the magazine sits in that hand, so a carried magazine can go wherever the hand goes
      const par = new THREE.Matrix4().copy(gunInv).multiply(u.mag.parent.matrixWorld);
      magPar = par;
      magRel = HM.clone().invert().multiply(par).multiply(new THREE.Matrix4().compose(r.p, new THREE.Quaternion().setFromEuler(r.r), _ONE));
    }
  }
  // the gun's points (gun space), for finding ways round it
  const pts = [];
  for (const m of meshes) {
    if (m.isSkinnedMesh) continue;
    const M = gunInv.clone().multiply(m.matrixWorld), p = m.geometry.attributes.position, v = new V3();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); pts.push(v.x, v.y, v.z); }
  }
  // where the right hand pinches a charging handle on the right side (between the tips of the thumb and first
  // finger), from the hand's hold point (gun space), so the right-hand rack takes the knob in the fingers
  let pinch = null;
  if (u.charge && !u.slide && !u.pump && !u.bolt && u.charge.x > 0.02) {
    const rig = d.handR.userData.rig; rig.apply(PRESET.bolt); d.handR.updateMatrixWorld(true);
    const handInv = new THREE.Matrix4().copy(d.handR.matrixWorld).invert(), H = hold(_O, Q_RACKR, false);
    const m = rig.mesh, p = m.geometry.attributes.position, si = m.geometry.attributes.skinIndex, v = new V3();
    const sum = new V3(); let n = 0;
    for (let i = 0; i < p.count; i++) {
      const b = si.getX(i); if (b !== 3 && b !== 15) continue;
      v.fromBufferAttribute(p, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld).applyMatrix4(handInv).applyMatrix4(H); sum.add(v); n++;
    }
    if (n) pinch = sum.divideScalar(n);
  }
  const F = { right, left, mag, magRel, magPar, pinch, pts: Float32Array.from(pts) };
  FITS.set(key, F);
  return F;
}
export function clearHandFits() { FITS.clear(); }
// where each hand normally holds the gun (gun space): { R0, qR, L0, qL }
export function restHolds(u) {
  const R0 = u.grip.clone(), L0 = (u.fore || u.grip).clone();
  if (u.foreKind === 'under' || u.foreKind === 'pump') L0.y += 0.026;
  if (u.foreKind === 'under') L0.z -= 0.03;
  return { R0, qR: new THREE.Quaternion().setFromEuler(new THREE.Euler(-(u.gripTilt || 0), 0, 0)), L0, qL: holdQuat(u) };
}

function holdQuat(u) {
  const k = u.foreKind;
  if (k === 'under') return Q_UNDER.clone();
  if (k === 'pump') return Q_PUMP.clone();
  if (k === 'cup') return Q_CUP(u.gripTilt || 0);
  return Q_VGRIP(u.gripTilt || 0);
}

// Sudden jumps (an animation interrupted half way, a pose that starts at once) are soaked up:
// the jump becomes an offset that springs back to zero, so what you see glides instead.
// `fast` = the quickest a value moves in a normal animation (per second): anything quicker is
// a jump. (Positions move up to ~2.5 m/s, turns up to ~8 rad/s during a pistol reload.)
const _j = new V3(), _k = new V3();
function settle(A, name, raw, dt, fast = 3.5) {
  let s = A[name];
  if (!s) s = A[name] = { prev: raw.clone(), off: new V3(), vel: new V3() };
  _j.subVectors(raw, s.prev);
  if (_j.length() > fast * dt + 0.004) s.off.sub(_j);
  s.prev.copy(raw);
  // critically damped spring, solved exactly so it always comes back to rest, at any frame rate
  // (a step-by-step version froze below ~32 fps, so each reload left the gun a little more turned)
  const w = 16, e = Math.exp(-w * dt);
  _k.copy(s.vel).addScaledVector(s.off, w);
  s.off.addScaledVector(_k, dt).multiplyScalar(e);
  s.vel.addScaledVector(_k, -w * dt).multiplyScalar(e);
  if (s.off.lengthSq() < 1e-10) { s.off.set(0, 0, 0); s.vel.set(0, 0, 0); }
  return raw.add(s.off);
}
// the length of a magazine along the way it slides out (its own -y), worked out once
function magLength(u) {
  if (u.magLen !== undefined) return u.magLen;
  let lo = 0; const inv = new THREE.Matrix4().copy(u.mag.matrixWorld).invert(), b = new THREE.Box3();
  u.mag.traverse(o => { if (!o.isMesh) return; if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
    b.copy(o.geometry.boundingBox).applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld)); lo = Math.min(lo, b.min.y); });
  return (u.magLen = -lo);
}
function settleQ(A, name, raw, dt, tc = 0.045) {
  if (!A[name]) A[name] = raw.clone();
  A[name].slerp(raw, 1 - Math.exp(-dt / tc));
  return raw.copy(A[name]);
}

const _gp = new V3(), _gr = new V3(), _R = new V3(), _L = new V3(), _L0 = new V3(), _R0 = new V3();
// how far back each hammer cocks (the Deagle's sits further into its slide, so it swings further clear; the USP's
// stops short of the frame behind it)
const HAMMER = { deagle: 2.1, usp: 1.1 };
const HAMMER_LEAD = 5;
const _ax = new V3(), _go = new V3(), _tmp = new V3(), _tmp2 = new V3(), _drop = new V3(), _home = new V3(), _homeR = new V3();
const _qL = new THREE.Quaternion(), _qR = new THREE.Quaternion(), _qt = new THREE.Quaternion(), _e = new THREE.Euler();

// how the gun is lifted and turned during a magazine change so you can see the magazine: [x, y, z, pitch, turn, roll].
// Kept small (see LIMIT): the gun tips towards you, it never flips over.
const RELOAD_POSE = {
  pistol: [-0.03, 0.07, 0.0, 0.36, 0.2, -0.25],
  smg: [-0.05, 0.06, 0.02, 0.26, 0.2, -0.38],
  rifle: [-0.06, 0.06, 0.02, 0.18, 0.2, -0.4],
};
// how the gun is turned while the left hand racks it, by where the charging handle is: that side turns a little
// towards you (handle on the right: rolled right; on the left: rolled left; on top / a slide: rolled left a touch)
const RACK_TILT = {
  top: [-0.03, 0.03, 0.0, 0.1, 0.22, -0.2],
  right: [-0.03, -0.01, 0.01, 0.02, 0.18, 0.3],
  left: [-0.04, 0.03, 0.0, 0.06, 0.26, -0.3],
  pump: [-0.02, 0.02, 0.0, 0.05, 0.16, -0.16],
};
// guns whose charging handle jumps back and forward with every shot (it is part of the bolt carrier)
const RECIP = new Set(['ak47', 'galil', 'mac10', 'xm1014']);
// When a rack happens: from 0.64 of an empty magazine reload to 0.95 (the sounds in audio.js are timed to it), and
// during a draw (DRAW_RACK, a share of the draw).
export const RELOAD_RACK = [0.64, 0.95];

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

export function poseViewModel(vm, st) {
  const d = vm.userData, u = d.parts, gun = d.gun;
  if (!u) return;
  const kind = u.kind, dt = Math.min(0.05, Math.max(0.001, st.dt || 1 / 60));
  const A = d.anim || (d.anim = { shellW: 0 });
  // ---- moving parts back to rest ----
  if (u.mag && d.rest.mag) { u.mag.position.copy(d.rest.mag.p); u.mag.rotation.copy(d.rest.mag.r); u.mag.visible = true; }
  if (u.slide) u.slide.position.copy(d.rest.slide);
  if (u.pump) u.pump.position.copy(d.rest.pump);
  if (u.bolt) { u.bolt.position.copy(d.rest.bolt.p); u.bolt.rotation.copy(d.rest.bolt.r); }
  if (u.handle) u.handle.position.copy(d.rest.handle);
  if (u.hammer) u.hammer.rotation.x = 0;
  const gp = _gp.set(0, kind === 'bomb' ? -0.03 : 0, kind === 'bomb' ? -0.06 : 0), gr = _gr.set(0, 0, 0);
  if (u.rot) gr.copy(u.rot);        // a melee weapon is tipped forward in the fist

  // ---- where the hands normally hold the gun ----
  const R0 = _R0.copy(u.grip), L0 = _L0.copy(u.fore || u.grip);
  if (u.foreKind === 'under' || u.foreKind === 'pump') L0.y += 0.026;   // the handguard sits in the curl of the fingers
  if (u.foreKind === 'under') L0.z -= 0.03;
  const R = _R.copy(R0), L = _L.copy(L0);
  const qHold = holdQuat(u);
  const qR = _qR.setFromEuler(_e.set(-(u.gripTilt || 0), 0, 0));
  const qR0 = _qR0.copy(qR);
  const fit = d.fit || (d.fit = fitHands(d, u, gun, R0, qR, L0, qHold));
  let wMag = 0, wOver = 0, wBolt = 0, wRackR = 0;     // how far each hand has turned from its normal hold
  let slideBack = 0;

  // ---- firing: pistol slides blow back (and lock open on an empty magazine) ----
  if (u.slide) {
    const f = st.fireT;
    slideBack = f < 0.025 ? sm(f / 0.025) : 1 - sm((f - 0.025) / 0.07);
    if (st.empty && st.reload < 0) slideBack = 1;
    slideBack *= 0.026;
  }
  // ---- MAG-7 pump after each shot: quick back, quick forward ----
  if (u.pump && st.pump >= 0) {
    const k = st.pump, back = (sm(k / 0.42) - sm((k - 0.52) / 0.42)) * (u.stroke || 0.055);
    u.pump.position.z += back;
    L.z += back;
    gr.x -= 0.6 * back; gp.z += 0.15 * back;
  }
  // where the left hand racks this gun (null: it doesn't), and how far through a rack we are (draw, inspect check)
  const side = u.pump ? 'pump' : u.bolt ? 'bolt' : u.slide ? 'top' : !u.charge || u.kind === 'melee' || u.kind === 'bomb' ? null
    : u.charge.x > 0.02 ? 'right' : u.charge.x < -0.02 ? 'left' : 'top';
  let partBack = 0, wSide = 0, wElbow = 0, wOpen = 0;   // wOpen: left fingers opened to leave or take the hold
  // the gun is pushed out a little while it is racked, so a handle near the back (pistol slides, M4s) and the hand
  // pulling it are not right in front of your eye
  const reach = side && side !== 'bolt' && side !== 'pump' ? 0.03 + 0.6 * Math.max(0, u.charge.z + (u.slide ? 0.054 : (u.stroke || 0.05))) : 0;

  // ---- the left hand racks the slide / charging handle / pump: reach, pull, let go (it slams forward), back to
  // the hold. k: 0–1 through it; from: where the hand starts; depth below 1: a chamber check (pull it a little,
  // look, ease it home). Fingers and palm turn over the top (or flat on the left side for a handle on the left). ----
  // a way for the left hand round the gun from a to b (gun space): out past its left side, and over the top to a
  // handle on the right (going round the right side would swing the forearm through the magazine), so the hand
  // never cuts through the receiver on the way
  const roundGun = (a, b) => {
    const z0 = Math.min(a.z, b.z) - 0.04, z1 = Math.max(a.z, b.z) + 0.04, P = fit.pts;
    let x0 = Infinity, y1 = -Infinity, xc = 0, n = 0;
    for (let i = 0; i < P.length; i += 3) if (P[i + 2] > z0 && P[i + 2] < z1 && P[i + 1] > Math.min(a.y, b.y) - 0.06) { x0 = Math.min(x0, P[i]); y1 = Math.max(y1, P[i + 1]); xc += P[i]; n++; }
    if (!n) return [];
    xc /= n;
    const xL = x0 - 0.05, yT = y1 + 0.04, way = [new V3(Math.min(a.x, xL), a.y, a.z)];
    if (b.x > xc + 0.01) way.push(new V3(xL, yT, (a.z + b.z) / 2), new V3(b.x, yT, b.z));
    else way.push(new V3(Math.min(b.x, xL), Math.max(b.y, a.y), b.z));
    return way;
  };
  const rackLeft = (k, from, depth = 1, under = false) => {
    under = under && !u.mag;                                 // (a magazine gun: the magazine is in the way below)
    const stroke = (u.slide ? 0.03 : (u.stroke || 0.05)) * depth;
    if (side === 'pump') {
      // the hand already holds the pump: back, then pushed forward again
      const back = (depth >= 1 ? sm((k - 0.34) / 0.14) - sm((k - 0.6) / 0.14) : sm((k - 0.3) / 0.16) * (1 - sm((k - 0.58) / 0.16))) * stroke;
      curveV(L, [[0, from, 1], [0.3, L0, 1]], Math.min(k, 0.3));
      L.z += back; partBack = back;
      return;
    }
    const C = u.charge.clone();
    if (u.slide) { C.z += 0.024; C.y -= 0.012; }               // pinch the back of the slide, over the top
    const pull = sm((k - 0.34) / 0.14);
    const full = depth >= 1, t0 = full ? 0.5 : 0.7;
    const back = (full ? (k < 0.48 ? pull : 1 - sm((k - 0.48) / 0.035)) : pull * (1 - sm((k - 0.56) / 0.12))) * stroke;
    const hand = full && k >= 0.48 ? stroke : back;            // a full rack: the hand stays back as the part slams home
    const left = side === 'left';
    // the hand lets go of (and takes) its hold straight down, with the fingers open, so they don't sweep through it
    // (only where nothing hangs below the hold, such as a magazine)
    const below = (X) => {
      const P = fit.pts;
      for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i] - X.x) < 0.035 && Math.abs(P[i + 2] - X.z) < 0.06 && P[i + 1] < X.y - 0.01 && P[i + 1] > X.y - 0.09) return X.clone();
      return X.clone().add(_drop.set(0, -0.06, 0.005));
    };
    if (k < 0.34) {
      const fromB = under ? below(from) : from, way = roundGun(fromB, C);
      if (under) curveV(L, [[0, from, 1], [0.07, fromB], ...way.map((p, i) => [0.07 + 0.23 * (i + 1) / (way.length + 1), p]), [0.34, C, 1]], k);
      else curveV(L, [[0, from, 1], ...way.map((p, i) => [0.3 * (i + 1) / (way.length + 1), p]), [0.34, C, 1]], k);
    } else if (k < t0) { L.copy(C); L.z += hand; }
    else {
      const Ce = C.clone(); Ce.z += hand;
      if (under) {
        const L0b = below(L0), way = roundGun(L0b, Ce).reverse();
        curveV(L, [[t0, Ce, 1], ...way.map((p, i) => [t0 + (0.84 - t0) * (i + 1) / (way.length + 1), p]), [0.84, L0b], [0.92, L0b, 1], [1, L0, 1]], k);
      } else {
        const way = roundGun(L0, Ce).reverse();
        curveV(L, [[t0, Ce, 1], ...way.map((p, i) => [t0 + (1 - t0) * 0.85 * (i + 1) / (way.length + 1), p]), [1, L0, 1]], k);
      }
    }
    if (under) wOpen = Math.max(wOpen, sm(k / 0.03) * (1 - sm((k - 0.1) / 0.08)) + sm((k - 0.82) / 0.06) * (1 - sm((k - 0.95) / 0.05)));
    partBack = back;
    const w = under ? sm(k / 0.26) * (1 - sm((k - t0 - 0.02) / Math.min(0.3, 0.8 - t0)))   // (turned back while still below)
      : sm(k / 0.26) * (1 - sm((k - t0 - 0.04) / Math.min(0.32, 0.9 - t0)));   // (fully back on the hold before it ends)
    if (left) wSide = Math.max(wSide, w); else wOver = Math.max(wOver, w);
    wElbow = Math.max(wElbow, left ? 0.4 * w : w);
  };
  // ---- the right hand works a bolt: to the knob, lift, pull, push, down, back to the grip. depth below 1: a
  // chamber check (lift and pull it a little) ----
  const workBolt = (k, depth = 1) => {
    const lift = sm((k - 0.15) / 0.1) - sm((k - 0.64) / 0.1);
    const pull = (sm((k - 0.26) / 0.15) - sm((k - 0.47) / 0.15)) * depth;
    u.bolt.rotation.z = d.rest.bolt.r.z + lift * 1.15;
    u.bolt.position.z += pull * (u.stroke || 0.075);
    u.bolt.updateMatrix();
    const knob = _tmp.copy(u.charge).sub(d.rest.bolt.p).applyMatrix4(u.bolt.matrix);   // where the knob is now
    const off = _tmp2.set(0.012, -0.022, 0.028);
    const knob0 = u.charge.clone().add(off), mid = R0.clone().lerp(knob0, 0.5).add(new V3(0.03, -0.02, 0.02));
    if (k < 0.14) curveV(R, [[0, R0], [0.07, mid], [0.14, knob0, 1]], k);
    else if (k < 0.76) R.copy(knob).add(off);
    else curveV(R, [[0.76, knob0, 1], [0.87, mid], [1, R0, 1]], k);
    const w = sm(k / 0.12) * (1 - sm((k - 0.8) / 0.18));
    wBolt = Math.max(wBolt, w);
    // turn the rifle a little so you can see the bolt being worked
    gr.z += 0.16 * w; gr.x -= 0.05 * w; gp.y -= 0.02 * w; gp.x += 0.01 * w;
    gp.z += 0.004 * depth * bump(k, 0.36, 0.48);          // the bolt hits the back
  };
  // ---- the right hand racks a charging handle on the right side (AK-47, XM1014), the way it is done on a real
  // one: off the grip, up to the knob, pull it back and let it go (it slams forward), back to the grip. The left hand
  // keeps the handguard, so no forearm crosses the gun. depth below 1: a chamber check (pull it a little, ease it
  // home) ----
  const rackRight = (k, depth = 1) => {
    const stroke = (u.stroke || 0.05) * depth, full = depth >= 1, t0 = full ? 0.5 : 0.7;
    const pull = sm((k - 0.34) / 0.14);
    const back = (full ? (k < 0.48 ? pull : 1 - sm((k - 0.48) / 0.035)) : pull * (1 - sm((k - 0.56) / 0.12))) * stroke;
    const hand = full && k >= 0.48 ? stroke : back;            // a full rack: the hand stays back as the handle slams home
    const C = fit.pinch ? u.charge.clone().sub(fit.pinch) : u.charge.clone().add(RACK_R_OFF);
    const mid = R0.clone().lerp(C, 0.5).add(_rr.set(0.05, -0.015, 0.02));
    if (k < 0.34) curveV(R, [[0, R0, 1], [0.17, mid], [0.34, C, 1]], k);
    else if (k < t0) { R.copy(C); R.z += hand; }
    else {
      const Ce = C.clone(); Ce.z += hand;
      // (onto the grip from its right side, so the fingers close round it rather than sweep into it)
      curveV(R, [[t0, Ce, 1], [t0 + (1 - t0) * 0.45, mid.clone().setZ((Ce.z + R0.z) / 2)], [t0 + (1 - t0) * 0.82, R0.clone().add(_rr.set(0.022, -0.004, 0.004))], [1, R0, 1]], k);
    }
    partBack = back;
    wRackR = Math.max(wRackR, sm(k / 0.26) * (1 - sm((k - t0 - 0.02) / Math.min(0.28, 0.84 - t0))));   // (turned back before it reaches the grip)
  };
  // how the gun turns for a rack: in, hold, out
  const tiltRack = (k, amt = 1) => {
    const T = RACK_TILT[side];
    if (!T) return 0;
    const w = amt * sm(k / 0.22) * (1 - sm((k - 0.72) / 0.26));
    gp.x += T[0] * w; gp.y += T[1] * w; gp.z += T[2] * w - reach * w; gr.x += T[3] * w; gr.y += T[4] * w; gr.z += T[5] * w;
    return w;
  };
  const idle = st.reload < 0 && st.shell < 0;

  // ---- bolt-action cycle after each shot ----
  if (u.bolt && st.bolt >= 0) workBolt(st.bolt);
  // ---- the charging handle rides with the bolt carrier on each shot (AK, Galil, MAC-10, XM1014) ----
  if (u.handle && RECIP.has(d.weapon) && st.fireT < 0.09) {
    const f = st.fireT, rec = f < 0.016 ? sm(f / 0.016) : 1 - sm((f - 0.016) / 0.05);
    u.handle.position.z += rec * (u.stroke || 0.05);
  }
  // ---- racking while the gun comes up (every draw: chambering a round) ----
  const drawRk = side && idle && st.drawRack && st.draw >= 0 ? (st.draw - DRAW_RACK[0]) / (DRAW_RACK[1] - DRAW_RACK[0]) : -1;
  if (drawRk > 0 && drawRk < 1) {
    if (side === 'bolt') workBolt(drawRk);
    else if (side === 'right') { tiltRack(drawRk); rackRight(drawRk); }
    else { tiltRack(drawRk); rackLeft(drawRk, L0.clone(), 1, true); }
  }
  // ---- the chamber check during an inspect: pull it back a little, look, let it go ----
  if (side && idle && st.check > 0 && st.check < 1) {
    if (side === 'bolt') workBolt(st.check, 0.35);
    else if (side === 'right') { rackRight(st.check, 0.4); gp.z -= 0.6 * reach * sm(st.check / 0.2) * (1 - sm((st.check - 0.75) / 0.25)); }
    else { rackLeft(st.check, L0.clone(), 0.4, true); gp.z -= 0.6 * reach * sm(st.check / 0.2) * (1 - sm((st.check - 0.75) / 0.25)); }
  }

  // ---- magazine reload ----
  const reloading = st.reload >= 0 && u.mag && st.shell < 0;
  let magHeld = false;      // the magazine is in the left hand
  if (reloading) {
    const k = st.reload, pistol = kind === 'pistol';
    // lift the gun towards the middle and roll it so you can see the magazine change
    const tilt = sm(k / 0.14) * (1 - sm((k - 0.84) / 0.16));
    // while racking, the gun turns a little so you see the side with the handle
    const RK = RACK_TILT[u.boltCatch ? 'left' : side];
    const wRack = st.reloadEmpty && RK ? sm((k - 0.62) / 0.1) * (1 - sm((k - (u.boltCatch ? 0.8 : 0.86)) / 0.1)) : 0;
    const RP = (RELOAD_POSE[kind] || RELOAD_POSE.rifle).map((v, i) => v + ((RK ? RK[i] : v) - v) * wRack);
    gp.z -= reach * wRack * (u.boltCatch ? 0 : 1);
    gp.x += RP[0] * tilt; gp.y += RP[1] * tilt; gp.z += RP[2] * tilt; gr.x += RP[3] * tilt; gr.y += RP[4] * tilt; gr.z += RP[5] * tilt;
    gp.y -= 0.008 * bump(k, 0.17, 0.32);           // tug as the magazine comes out
    gr.x += 0.07 * bump(k, 0.615, 0.7);            // jolt as the new one is slapped home
    gp.y += 0.006 * bump(k, 0.615, 0.68);

    const rest = d.rest.mag;
    const axis = _ax.set(0, -1, 0).applyEuler(rest.r);            // the way the magazine slides out
    const grab = (rot) => _go.copy(u.magGrab || new V3(0, -0.15, 0)).applyEuler(rot).addScaledVector(axis, -0.012);
    const H = (out) => new V3().copy(rest.p).addScaledVector(axis, out).add(grab(rest.r));   // hand holding the magazine pulled `out`
    const H0 = H(0), pouch = H0.clone().add(new V3(-0.13, -0.36, 0.14));
    // how far it is pulled before it swings away, and where the new one lines up: past the magazine's own length,
    // so a long one (MAC-10) is clear of the grip before it moves off its line
    const ML = magLength(u), OUT = Math.max(0.168, ML + 0.015), LINE = Math.max(0.21, ML + 0.05), NEAR = Math.max(0.13, ML - 0.03);
    let carried = false;      // the magazine moves with the hand
    // left hand path
    if (k < 0.14) {
      // out to the side and down, then up to the magazine's base from underneath (coming straight down from the
      // handguard would sweep the fingers through the magazine)
      curveV(L, [[0, L0], [0.06, L0.clone().lerp(H0, 0.45).add(new V3(-0.07, -0.03, 0.02))], [0.115, H0.clone().addScaledVector(axis, 0.045).add(new V3(-0.02, 0, 0.01))], [0.14, H0, 1]], k);
    } else if (k < 0.3) {
      const out = 0.008 * sm((k - 0.15) / 0.03) + (OUT - 0.008) * sm((k - 0.18) / 0.12);
      L.copy(H(out)); carried = true;
    } else if (k < 0.44) {
      const H1 = H(OUT);
      curveV(L, [[0.3, H1, 1], [0.36, H1.clone().add(new V3(-0.075, -0.035, 0.06))], [0.44, pouch, 1]], k);   // off to the side, clear of the falling magazine
      // the old magazine drops away
      const t = k - 0.3, fall = OUT + 2 * t + 26 * t * t;
      u.mag.position.addScaledVector(axis, fall);
      u.mag.position.x -= 0.4 * t * t; u.mag.rotation.x += 6 * t * t;
      u.mag.visible = fall < 0.5;
    } else if (k < 0.62) {
      curveV(L, [[0.44, pouch, 1], [0.5, H(LINE).add(new V3(-0.025, -0.035, 0.02))], [0.54, H(NEAR)], [0.585, H(0.04)], [0.62, H0, 1]], k);   // lined up below the well before it goes in
      carried = true;
      // the new magazine comes up at a slight angle and is straight by the time it reaches the well
      u.mag.rotation.x = rest.r.x + 0.2 * (1 - sm((k - 0.44) / 0.07));
    } else {
      // slap it home, then back to the hold — or rack the slide / charging handle first
      const slap = H0.clone().addScaledVector(axis, -0.006 * bump(k, 0.615, 0.65));
      const rack = st.reloadEmpty && u.charge;
      if (rack && u.boltCatch) {
        // slap the bolt release on the left side; the bolt slams home
        const bc = u.boltCatch, near = bc.clone().add(new V3(-0.035, -0.01, 0.015));
        curveV(L, [[0.64, slap, 1], [0.7, near], [0.735, bc, 1], [0.765, near], [0.9, L0, 1]], k);
        wOver = 0; wMag = 0;
        A.wPress = sm((k - 0.64) / 0.06) * (1 - sm((k - 0.77) / 0.08));
        gp.z += 0.005 * bump(k, 0.735, 0.78); gr.x += 0.03 * bump(k, 0.735, 0.79);
      } else if (rack && side === 'bolt') {
        // bolt-action: the left hand goes back under the stock, the right hand works the bolt
        curveV(L, [[0.64, slap, 1], [0.74, slap.clone().lerp(L0, 0.5).add(new V3(-0.03, -0.04, 0.02))], [0.86, L0, 1]], k);
        const bk = (k - 0.66) / 0.29;
        if (bk > 0 && bk < 1) workBolt(bk);
      } else if (rack && side === 'right') {
        // the left hand goes back to the handguard while the right hand comes off the grip to the handle
        curveV(L, [[0.64, slap, 1], [0.71, slap.clone().lerp(L0, 0.5).add(new V3(-0.03, -0.04, 0.02))], [0.79, L0, 1]], k);
        const rk = (k - RELOAD_RACK[0]) / (RELOAD_RACK[1] - RELOAD_RACK[0]);
        rackRight(rk);
        gp.z += 0.005 * bump(rk, 0.48, 0.62);      // it slams home
      } else if (rack) {
        // rack the slide / charging handle / pump: the slide is locked open until it is pulled
        const rk = (k - RELOAD_RACK[0]) / (RELOAD_RACK[1] - RELOAD_RACK[0]);
        rackLeft(rk, slap);
        if (u.slide && rk < 0.48) partBack = Math.max(partBack, 0.026);
        gp.z += 0.005 * bump(rk, 0.48, 0.62);      // it slams home
      } else curveV(L, [[0.64, slap, 1], [0.68, slap.clone().addScaledVector(axis, 0.035).add(new V3(-0.015, 0, 0.01))], [0.76, slap.clone().lerp(L0, 0.55).add(new V3(-0.07, -0.03, 0.02))], [0.86, L0, 1]], k);   // down off the magazine's base first
      if (rack && side === 'right') wOpen = Math.max(wOpen, sm((k - 0.69) / 0.04) * (1 - sm((k - 0.78) / 0.04)));   // (back on the handguard sooner)
      else if (!rack || side === 'bolt') wOpen = Math.max(wOpen, sm((k - 0.7) / 0.05) * (1 - sm((k - 0.82) / 0.04)));   // fingers open to take the hold again
    }
    magHeld = carried;
    if (carried) {
      // the magazine is wherever the hand holding it is
      u.mag.position.copy(L).sub(grab(u.mag.rotation));
      // near the well it runs on its track
      const dv = _tmp.copy(u.mag.position).sub(rest.p), along = dv.dot(axis);
      u.mag.position.addScaledVector(dv.addScaledVector(axis, -along), -(1 - sm((along - 0.1) / 0.07)));
    }
    wMag = sm(k / 0.12) * (1 - sm((k - (st.reloadEmpty && u.charge ? 0.64 : 0.67)) / 0.1));
    if (st.reloadEmpty && u.boltCatch) wMag *= 1 - (A.wPress || 0);
    if (st.reloadEmpty && u.slide && k < 0.64) slideBack = 0.026;     // stays open until racked
    if (st.reloadEmpty && u.boltCatch) wElbow = Math.max(wElbow, A.wPress || 0);
  }

  // ---- shotgun shells, one at a time, into the loading port underneath ----
  A.shellW += ((st.shell >= 0 ? 1 : 0) - A.shellW) * (1 - Math.exp(-dt * 7));
  const sw = sm(A.shellW);
  if (sw > 0.001) { gr.z -= 0.34 * sw; gr.x += 0.16 * sw; gr.y += 0.2 * sw; gp.y += 0.04 * sw; gp.x -= 0.03 * sw; }
  let shellAt = null;
  if (st.shell >= 0 && u.port) {
    const k = st.shell, port = u.port;
    const ready = port.clone().add(new V3(-0.01, -0.06, 0.06));
    const pouch = port.clone().add(new V3(-0.09, -0.22, 0.11));
    const entry = port.clone().add(new V3(0, -0.045, 0.045)), inside = port.clone().add(new V3(0, -0.014, -0.012));
    curveV(L, [[0, ready], [0.3, pouch, 1], [0.6, entry], [0.74, inside, 1], [1, ready]], k);
    wMag = 1;
    if (k > 0.3 && k < 0.8) {
      shellAt = L.clone().add(new V3(0, 0.024, -0.012));
      if (k > 0.74) shellAt.add(new V3(0, 0.01, -0.05).multiplyScalar(sm((k - 0.74) / 0.06)));
    }
  }

  // ---- one-handed moments (the Deagle spin): the left hand drops out of the way ----
  const trick = st.trick || null, oneHand = trick ? trick.oneHand : 0;
  if (oneHand > 0) {
    // a spot below the screen (camera space) turned into gun space, so it stays below the screen
    // however the gun is turned
    vm.updateMatrix();
    _gm4.compose(gp, _qt.setFromEuler(_e.set(gr.x, gr.y, gr.z)), _one);
    const away = _tmp2.set(-0.2, -0.45, -0.2).applyMatrix4(_inv.copy(vm.matrix).invert()).applyMatrix4(_gm4.invert());
    L.lerp(away, sm(oneHand));
  }

  // ---- a rack moves the slide / handle / pump ----
  if (partBack > 0) {
    if (u.slide) slideBack = Math.max(slideBack, partBack);
    else if (u.pump) u.pump.position.z += partBack;
    else if (u.handle) u.handle.position.z += partBack;
  }
  // ---- hammer follows the slide ----
  if (u.slide) u.slide.position.z += slideBack;
  // (the slide's back face pushes it, so it is ahead early on: it swings back quickly as the slide starts to move)
  if (u.hammer) { const c = clamp01(slideBack / 0.026); u.hammer.rotation.x = (HAMMER[d.weapon] || 1.35) * (1 - (1 - c) ** HAMMER_LEAD); }
  if (u.shroud && u.bolt) u.shroud.position.copy(u.bolt.position);

  // ---- gun pose, smoothed against sudden changes ----
  settle(A, 'gp', gp, dt); settle(A, 'gr', gr, dt, 20);
  gun.position.copy(gp);
  gun.rotation.set(gr.x, gr.y, gr.z);
  gun.updateMatrix();
  // what the hands hold on to: normally the gun itself
  const base = _gunM.copy(gun.matrix), baseQ = _gunQ.copy(gun.quaternion);
  const frameR = _frameR.copy(base), qFrameR = _qFrameR.copy(baseQ);
  if (trick) {
    // a spin: the gun turns forwards round the trigger finger while the hand only flicks
    const pv = _pv.fromArray(trick.pivot);
    if (trick.wrist) { frameR.multiply(aboutPivot(_ms, pv, trick.wrist)); qFrameR.multiply(_qt.setFromAxisAngle(XAX, trick.wrist)); }
    if (trick.spin) {
      _ms2.copy(base).multiply(aboutPivot(_ms, pv, trick.spin)).decompose(gun.position, gun.quaternion, gun.scale);
      gun.updateMatrix();
    }
  }

  // ---- a hanging sling (MAC-10): swings and settles (swingSling, above) ----
  if (u.slingSegs) swingSling(vm, gun, u, A, st, dt);

  // ---- hands: position in gun space (jumps soaked up), turned for what they are doing ----
  if (oneHand > 0 && A.L) { A.L.prev.copy(L); } else settle(A, 'L', L, dt, 9);   // (a quick rack is a move, not a jump)
  settle(A, 'R', R, dt);
  const qL = _qL.copy(qHold);
  if (wMag > 0) qL.slerp(Q_MAG, wMag);
  if (wOver > 0) qL.slerp(Q_OVER, wOver);
  const wPress = Math.max(wSide, reloading && st.reloadEmpty && u.boltCatch ? (A.wPress || 0) : 0);
  if (wPress > 0) qL.slerp(wSide > 0 ? Q_PRESS : Q_CATCH, wPress);
  if (wBolt > 0) qR.slerp(Q_BOLT, wBolt);
  if (wRackR > 0) qR.slerp(Q_RACKR, wRackR);
  settleQ(A, 'qL', qL, dt, 0.03);   // (the left hand's turns are paced already: a long lag leaves it turned on its hold)
  settleQ(A, 'qR', qR, dt);
  // fingers: the fitted grip, blended into the shape for whatever the hand is doing
  const PR = A.PR || (A.PR = new Float32Array(POSE_N)), PL = A.PL || (A.PL = new Float32Array(POSE_N));
  lerpPose(PR, fit.right, PRESET.bolt, wBolt);
  if (wRackR > 0) lerpPose(PR, PR, PRESET.bolt, wRackR);
  lerpPose(PL, fit.left, st.shell < 0 && fit.mag ? fit.mag : PRESET.mag, wMag);
  if (wOver > 0) lerpPose(PL, PL, PRESET.over, wOver);
  if (wPress > 0) lerpPose(PL, PL, wSide > 0 ? PRESET.over : PRESET.press, wPress);
  if (wOpen > 0) lerpPose(PL, PL, PRESET.open, wOpen);
  d.handR.userData.rig.apply(PR); d.handL.userData.rig.apply(PL);
  placeHand(d.handR, R, qR, frameR, qFrameR);
  placeHand(d.handL, L, qL, base, baseQ);
  // …kept out of the gun: on the way round it, a hand slides over it rather than through it (hands.js)
  if (!d.keep) { const skip = new Set(); if (u.slingSegs) for (const sg of u.slingSegs) sg.traverse(o => skip.add(o)); d.keep = keeper(vm, gun, skip); }
  // (only while a hand is off its fitted hold: held as fitted, it is already clear of the gun)
  const off = (P, H, X0, fitP) => { if (P.distanceToSquared(X0) > 2.5e-7) return true; for (let i = 0; i < POSE_N; i++) if (Math.abs(H[i] - fitP[i]) > 0.003) return true; return false; };
  const moving = reloading || st.shell >= 0 || slideBack > 0 || partBack > 0;
  // the left hand first: what it carries goes with it, and sits in the hand rather than through it (gun space);
  // then the right hand, round the magazine wherever that ended up
  // a carried magazine and the hand round it go together just as they were fitted, so the fingers wrap it rather
  // than sink into it: in and near the well the magazine runs on its track and the hand holds it where it is, further
  // out the magazine goes wherever the hand goes
  let wFree = 0;
  if (magHeld && fit.magRel) {
    const rest = d.rest.mag;
    wFree = sm((_tmp.copy(u.mag.position).sub(rest.p).dot(_ax.set(0, -1, 0).applyEuler(rest.r)) - 0.09) / 0.07);
    if (wFree < 1) {
      _mg.copy(base).multiply(fit.magPar).multiply(u.mag.matrix.compose(u.mag.position, u.mag.quaternion, u.mag.scale)).multiply(_mg2.copy(fit.magRel).invert());
      _mg.decompose(_mp, _mq, _msc);
      d.handL.position.lerp(_mp, 1 - wFree); d.handL.quaternion.slerp(_mq, 1 - wFree);
    }
    attachMag(d, u, fit, base, wFree);
  }
  const movedL = _movedL.set(0, 0, 0); heldOff.set(0, 0, 0);
  let keptL = false;
  if (moving || off(L, PL, L0, fit.left) || qL.angleTo(qHold) > 0.005) { movedL.copy(keepHandOut(d.keep, d.handL, PL, true, magHeld ? u.mag : null, magHeld ? null : _home.subVectors(L0, L).applyMatrix3(_m3.setFromMatrix4(base)))); keptL = true; }
  if (magHeld && !fit.magRel) movedL.add(heldOff);
  if (movedL.lengthSq() > 0) {
    movedL.applyMatrix3(_m3.setFromMatrix4(base).invert());
    // (only once it is out of its well: in the well it can only slide along it)
    if (magHeld && !fit.magRel) {
      const out = _tmp.copy(u.mag.position).sub(d.rest.mag.p).dot(_ax.set(0, -1, 0).applyEuler(d.rest.mag.r));
      u.mag.position.addScaledVector(movedL, sm((out - 0.08) / 0.06));
    }
    if (shellAt) shellAt.add(movedL);
  }
  if (magHeld && fit.magRel) attachMag(d, u, fit, base, wFree);
  if (moving || wBolt > 0 || wRackR > 0 || trick || qR.angleTo(qR0) > 0.005 || off(R, PR, R0, fit.right)) keepHandOut(d.keep, d.handR, PR, !keptL || magHeld, null, _homeR.subVectors(R0, R).applyMatrix3(_m3.setFromMatrix4(frameR)));

  // a shell in the left hand while loading
  if (shellAt) {
    if (!d.shellMesh) {
      d.shellMesh = new THREE.Group();
      const r = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.05, 12), new THREE.MeshStandardMaterial({ color: '#b3262a', roughness: 0.5 }));
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.0102, 0.0102, 0.014, 12), new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.8, roughness: 0.3 }));
      r.rotation.x = b.rotation.x = Math.PI / 2; b.position.z = 0.03;
      d.shellMesh.add(r, b);
      gun.add(d.shellMesh);
    }
    d.shellMesh.visible = true;
    d.shellMesh.position.copy(shellAt);
  } else if (d.shellMesh) d.shellMesh.visible = false;

  // ---- forearms: from each wrist to an elbow that hangs from the shoulder ----
  // The elbows are anchored to the camera rather than the gun (so they stay put when the gun
  // turns) and follow the hands part of the way when the hands travel (reloads, racking).
  vm.updateMatrix();
  _inv.copy(vm.matrix).invert();
  const H = st.hold || [vm.position.x, vm.position.y, vm.position.z];
  _bp.set(H[0], H[1], H[2]);
  _base.compose(_bp, _bq.setFromEuler(_e.set(H[4] || 0, H[3] || 0, 0)), _bs.copy(vm.scale));
  _shift.subVectors(vm.position, _bp).multiplyScalar(0.6);
  const elbow = (hand, rest, anchor, out) => {
    // how far the hand has travelled from its normal place, in camera space
    _tmp.copy(hand.position).sub(rest).applyQuaternion(vm.quaternion).multiplyScalar(vm.scale.x);
    return out.copy(anchor).applyMatrix4(_base).add(_shift).addScaledVector(_tmp, 0.55).applyMatrix4(_inv);
  };
  const wristOf = (hand) => _wr2.copy(hand.userData.wrist).applyMatrix4(hand.matrix);
  // the wrist limit and keeping the forearm out of the gun, taken in turns until both hold
  const arm = (hand, el) => {
    const w = wristOf(hand);
    _want.copy(el);
    for (let i = 0; i < 4; i++) { keepArmOut(d.keep, w, el); clampWrist(hand, w, el); if (!_clamped) break; }
    if (_clamped || armPen(d.keep, w, el) > 0.001) swingArm(d.keep, hand, w, el, _want);
    else if (hand.userData.armMemo) hand.userData.armMemo.ok = false;
    return el;
  };
  aimForearm(d.armR, d.handR, arm(d.handR, elbow(d.handR, R0, d.elbowR, _elR)));
  const anchorL = wElbow > 0 ? _anc.copy(d.elbowL).lerp(ELBOW_OUT, wElbow) : d.elbowL;
  aimForearm(d.armL, d.handL, arm(d.handL, elbow(d.handL, L0, anchorL, _elL)));
}
// A real wrist only bends so far: about 60° toward the palm, 50° back, 22° toward the thumb and 32° toward the little
// finger (a little inside what a wrist can do, so it never looks forced). The forearm leaves the hand within that cone
// round the back of the palm; an elbow that would bend the wrist further is swung round to the edge of the cone, at
// the same distance from the wrist.
const WRIST_LIM = { flex: 1.05, ext: 0.87, rad: 0.38, uln: 0.56 };
let _clamped = false;
const _wm = new THREE.Matrix4(), _wi = new THREE.Matrix4(), _dl = new V3();
export function wristBend(hand, toElbow) {
  const r = hand.userData.rig;
  _wm.multiplyMatrices(hand.matrix, r.mesh.matrix).multiply(r.palm.matrix);
  _dl.copy(toElbow).transformDirection(_wi.copy(_wm).invert());
  return [Math.atan2(_dl.x, _dl.z), Math.atan2(-_dl.y, _dl.z)];     // + toward the palm, + toward the thumb
}
// when the gun is in the way of every forearm the wrist allows straight off, look round the whole range the wrist
// allows for the forearm that is clear of the gun and closest to where the elbow wanted to be (starting from where
// this forearm was last frame, so it doesn't flick between two ways round)
const _want = new V3(), _try = new V3(), _best = new V3(), _wd = new V3();
function swingArm(K, hand, wrist, elbow, want) {
  const len = _wd.subVectors(want, wrist).length(), memo = hand.userData.armMemo ||= { f: 0, dv: 0, ok: false };
  wristBend(hand, _wd);
  const cost = (f, dv) => {
    _dl.set(Math.tan(f), -Math.tan(dv), 1).transformDirection(_wm);
    _try.copy(wrist).addScaledVector(_dl, len);
    return armPen(K, wrist, _try) * 400 + _try.distanceTo(want) + (memo.ok ? 0.3 * Math.hypot(f - memo.f, dv - memo.dv) * len : 0);
  };
  let bf = 0, bd = 0, bc = Infinity;
  const consider = (f, dv) => {
    const k = Math.hypot(f / (f > 0 ? WRIST_LIM.flex : WRIST_LIM.ext), dv / (dv > 0 ? WRIST_LIM.rad : WRIST_LIM.uln));
    if (k > 1) { f /= k; dv /= k; }
    const c = cost(f, dv); if (c < bc) { bc = c; bf = f; bd = dv; }
  };
  if (memo.ok) consider(memo.f, memo.dv);
  { const [f, dv] = wristBend(hand, _wd.subVectors(elbow, wrist)); consider(f, dv); }
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) consider(i / 3 * (i > 0 ? WRIST_LIM.flex : WRIST_LIM.ext), j / 3 * (j > 0 ? WRIST_LIM.rad : WRIST_LIM.uln));
  for (let step = 0.12; step > 0.01; step /= 2) { const f0 = bf, d0 = bd; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) consider(f0 + a * step, d0 + b * step * 0.5); }
  memo.f = bf; memo.dv = bd; memo.ok = true;
  wristBend(hand, _wd);    // (puts the hand's frame back in _wm)
  _dl.set(Math.tan(bf), -Math.tan(bd), 1).transformDirection(_wm);
  return elbow.copy(wrist).addScaledVector(_dl, len);
}
function clampWrist(hand, wrist, elbow) {
  const len = _dir.subVectors(elbow, wrist).length();
  let [f, dv] = wristBend(hand, _dir);
  const k = Math.hypot(f / (f > 0 ? WRIST_LIM.flex : WRIST_LIM.ext), dv / (dv > 0 ? WRIST_LIM.rad : WRIST_LIM.uln));
  _clamped = k > 1.001;
  if (k <= 1) return elbow;
  f /= k; dv /= k;
  _dl.set(Math.tan(f), -Math.tan(dv), 1).transformDirection(_wm);
  return elbow.copy(wrist).addScaledVector(_dl, len);
}
const _mg = new THREE.Matrix4(), _mg2 = new THREE.Matrix4(), _mp = new V3(), _mq = new THREE.Quaternion(), _msc = new V3();
const ELBOW_OUT = new V3(-0.42, -0.58, -0.3), _anc = new V3(), _wr2 = new V3();
const RACK_R_OFF = new V3(0.012, -0.022, 0.028), _rr = new V3();   // the right hand's place by the knob (as on a bolt)
const _inv = new THREE.Matrix4(), _base = new THREE.Matrix4(), _bp = new V3(), _bq = new THREE.Quaternion(), _bs = new V3();
const _shift = new V3(), _elR = new V3(), _elL = new V3(), _wr = new V3(), _dir = new V3(), _gm4 = new THREE.Matrix4(), _one = new V3(1, 1, 1);

// the carried magazine where the hand holding it has it (gun space), weighted by w against where it is now
function attachMag(d, u, fit, base, w) {
  if (w <= 0) return;
  d.handL.updateMatrix();
  _mg.copy(base).invert().multiply(d.handL.matrix).multiply(fit.magRel);
  _mg.premultiply(_mg2.copy(fit.magPar).invert()).decompose(_mp, _mq, _msc);
  u.mag.position.lerp(_mp, w); u.mag.quaternion.slerp(_mq, w);
}
// frame: the gun's matrix (or the hand's own frame during a spin), frameQ: its turn
function placeHand(hand, localPos, localQuat, frame, frameQ) {
  hand.position.copy(localPos).applyMatrix4(frame);
  hand.quaternion.copy(frameQ).multiply(localQuat);
}
// turning by `a` round the x axis through the point pv
function aboutPivot(out, pv, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return out.makeRotationX(a).setPosition(0, pv.y - (c * pv.y - s * pv.z), pv.z - (s * pv.y + c * pv.z));
}
const XAX = new V3(1, 0, 0), _pv = new V3(), _ms = new THREE.Matrix4(), _ms2 = new THREE.Matrix4();
const _movedL = new V3(), _m3 = new THREE.Matrix3(), _qR0 = new THREE.Quaternion(), _gunM = new THREE.Matrix4(), _gunQ = new THREE.Quaternion(), _frameR = new THREE.Matrix4(), _qFrameR = new THREE.Quaternion();

function aimForearm(arm, hand, elbow) {
  hand.updateMatrix();
  const wrist = _wr.copy(hand.userData.wrist).applyMatrix4(hand.matrix);
  const dir = _dir.subVectors(elbow, wrist);
  const len = dir.length();
  arm.position.copy(wrist);
  arm.quaternion.setFromUnitVectors(UP, dir.normalize());
  arm.scale.set(1, len, 1);
}
