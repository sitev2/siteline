// Every sound of the game. Most are recordings the owner picked by ear (recorded.js: take('gun_ak47')…); the others, and any
// recording that isn't here (yet), are built in code the first time they're needed (layered noise, tones and filters
// rendered into little sample buffers). Both are played through:
//   • 3D positioning (you hear where things are, in front or behind), with distance fading
//   • air absorption (far sounds lose their top end) and muffling through walls
//   • a reverb made for each map (bigger indoors), and a limiter so loud moments don't distort
// Plus a quiet ambience bed for each map.
import { WEAPONS } from './weapons.js';
import { vmClip } from './vmclips.js';
import { take, useSounds, isHere, fetchSounds } from './recorded.js';
export { fetchSounds };

let ctx = null, master = null, comp = null, verbIn = null, verbOut = null, convolver = null, ambBus = null;
let volume = 0.7, ambVolume = 0.6;
const L = { x: 0, y: 0, z: 0 };           // where the listener is
let env = { wet: 0.2, indoor: 0 };         // reverb amount for this map, and how indoors you are
let active = 0;                            // sounds playing right now (to keep phones happy)
const isTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  // master → limiter → speakers
  comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 8; comp.attack.value = 0.002; comp.release.value = 0.18;
  comp.connect(ctx.destination);
  master = ctx.createGain();
  master.gain.value = volume;
  master.connect(comp);
  // reverb send
  verbIn = ctx.createGain();
  convolver = ctx.createConvolver();
  verbOut = ctx.createGain();
  verbOut.gain.value = 1;
  verbIn.connect(convolver); convolver.connect(verbOut); verbOut.connect(master);
  convolver.buffer = impulse(1.1, 4000);
  if (gameKind) useSounds(ctx, gameKind);
  ambBus = ctx.createGain();
  ambBus.gain.value = ambVolume * 0.85;
  ambBus.connect(master);
}

// is the sound really on? (browsers keep it off until the player taps or presses something)
export const audioRunning = () => !!ctx && ctx.state === 'running';

// background sound level (0 = off), separate from the main volume
export function setAmbienceVolume(v) {
  ambVolume = v;
  if (ambBus) ambBus.gain.value = v * 0.85;
}

export function setVolume(v) {
  volume = v;
  if (master) master.gain.value = v;
}

// ---------- the room ----------
// each map's acoustics: how long the reverb rings, how much of it, how bright
const ROOMS = {
  pool: { decay: 3.4, wet: 0.42, damp: 6800 },      // big, hard, tiled halls: a long bright echo
  desert: { decay: 0.9, wet: 0.16, damp: 3200 },
  industrial: { decay: 2.1, wet: 0.3, damp: 5200 },
  snow: { decay: 0.75, wet: 0.13, damp: 2400 },
  harbour: { decay: 1.3, wet: 0.2, damp: 4200 },
  beach: { decay: 0.6, wet: 0.1, damp: 3600 },      // out in the open: hardly any echo
  quarry: { decay: 1.7, wet: 0.26, damp: 3800 },
  railyard: { decay: 1.2, wet: 0.19, damp: 3800 },
  village: { decay: 1.4, wet: 0.22, damp: 4000 },   // narrow stone streets
  tuscan: { decay: 1.3, wet: 0.2, damp: 4200 },
  backrooms: { decay: 0.8, wet: 0.2, damp: 2600 },   // carpet and ceiling tiles soak it up, but it goes on and on
  garage: { decay: 2.6, wet: 0.36, damp: 4600 },     // Backrooms Level 1: bare concrete decks, everything echoes
  courtyard: { decay: 2.1, wet: 0.3, damp: 3600 },   // the Courtyard: a tall roofed yard between stone walls, a long soft echo
  greenhills: { decay: 0.5, wet: 0.08, damp: 3400 },  // Green Hills: open land, nothing to throw a sound back
  temple: { decay: 1.8, wet: 0.28, damp: 3000 },     // Deathrun's temple: old stone halls
  house: { decay: 0.7, wet: 0.13, damp: 2800 },      // Board Games: a small room with a rug and panelled walls
  sunny: { decay: 0.45, wet: 0.07, damp: 4600 },     // Estates: a board out in the sunshine on a little island
};
let room = ROOMS.desert, gameKind = null;
// kind = which game this is (NEEDS in recorded.js): its recorded sounds are got ready
export function setRoom(theme, kind = 'match') {
  gameKind = kind;
  if (!ctx) return;
  useSounds(ctx, kind);
  room = ROOMS[theme] || ROOMS.desert;
  convolver.buffer = impulse(room.decay, room.damp);
  env.wet = room.wet;
}
// 0 = out in the open, 1 = under a roof (more reverb)
export function setIndoor(k) { env.indoor = k; }

// a stereo impulse response: a few early reflections, then a decaying tail that gets darker
function impulse(decay, damp) {
  const sr = ctx.sampleRate, n = Math.floor(sr * Math.min(3, decay * 1.3));
  const b = ctx.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const x = b.getChannelData(ch);
    for (let i = 0; i < n; i++) { const t = i / sr; x[i] = (Math.random() * 2 - 1) * Math.exp(-t * 6.9 / decay); }
    // the tail loses highs as it dies away: blend a dark copy in over time
    const dark = Float32Array.from(x); biquad(dark, 'lowpass', damp * 0.35, 0.7, sr);
    biquad(x, 'lowpass', damp, 0.7, sr);
    for (let i = 0; i < n; i++) { const k = Math.min(1, i / n * 2.2); x[i] = x[i] * (1 - k) + dark[i] * k * 1.3; }
    // early reflections
    for (let r = 0; r < 6; r++) {
      const at = Math.floor(sr * (0.006 + Math.random() * 0.045 + ch * 0.003)), g = 0.5 * Math.exp(-r * 0.35);
      for (let k = 0; k < 40 && at + k < n; k++) x[at + k] += (Math.random() * 2 - 1) * g * Math.exp(-k / 8);
    }
  }
  return b;
}

// ---------- the listener ----------
export function setListener(x, y, z, yaw, pitch) {
  if (!ctx) return;
  L.x = x; L.y = y; L.z = z;
  const li = ctx.listener;
  const fx = -Math.sin(yaw) * Math.cos(pitch), fy = Math.sin(pitch), fz = -Math.cos(yaw) * Math.cos(pitch);
  if (li.positionX) {
    const t = ctx.currentTime;
    li.positionX.setValueAtTime(x, t); li.positionY.setValueAtTime(y, t); li.positionZ.setValueAtTime(z, t);
    li.forwardX.setValueAtTime(fx, t); li.forwardY.setValueAtTime(fy, t); li.forwardZ.setValueAtTime(fz, t);
    li.upX.setValueAtTime(0, t); li.upY.setValueAtTime(1, t); li.upZ.setValueAtTime(0, t);
  } else {
    li.setPosition(x, y, z);
    li.setOrientation(fx, fy, fz, 0, 1, 0);
  }
}

// ---------- playing a buffer ----------
// o: { gain, pos: {x,y,z} (null = in your head), ref, roll (distance fading), air (metres for the
//      top end to fade), occ (0..1 behind walls), wet (reverb send), rate, when, lowpass, dest }
function play(buffer, o = {}) {
  if (!ctx || !buffer) return null;
  if (active > (isTouch ? 28 : 56) && !o.important) return null;
  const when = o.when || ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.playbackRate.value = o.rate || 1;
  let node = src;
  let gain = o.gain == null ? 1 : o.gain;
  let cutoff = o.lowpass || 22000;
  if (o.pos) {
    const d = Math.hypot(o.pos.x - L.x, o.pos.y - L.y, o.pos.z - L.z);
    cutoff = Math.min(cutoff, Math.max(500, 22000 * Math.exp(-d / (o.air || 40))));
    if (o.occ) { cutoff = Math.min(cutoff, 22000 - (22000 - 650) * o.occ); gain *= 1 - 0.5 * o.occ; }
  }
  if (cutoff < 18000) {
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = cutoff; f.Q.value = 0.5;
    node.connect(f); node = f;
  }
  const g = ctx.createGain();
  g.gain.value = gain;
  node.connect(g);
  let outNode = g;
  if (o.pos) {
    const p = ctx.createPanner();
    p.panningModel = isTouch ? 'equalpower' : 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = o.ref || 2; p.rolloffFactor = o.roll == null ? 1 : o.roll; p.maxDistance = 400;
    if (p.positionX) { p.positionX.value = o.pos.x; p.positionY.value = o.pos.y; p.positionZ.value = o.pos.z; }
    else p.setPosition(o.pos.x, o.pos.y, o.pos.z);
    g.connect(p); outNode = p;
  }
  outNode.connect(o.dest || master);
  const wet = (o.wet == null ? 0.5 : o.wet) * env.wet * (1 + env.indoor * 0.9);
  if (wet > 0.001 && !o.dest) {
    const s = ctx.createGain(); s.gain.value = wet;
    outNode.connect(s); s.connect(verbIn);
  }
  active++;
  src.onended = () => { active--; try { src.disconnect(); } catch (e) { /* already gone */ } };
  src.start(when);
  return src;
}

// a run of sounds at set times that can be cancelled (reloads, bolt actions…)
function sequence(events, base = {}) {
  if (!ctx) return () => {};
  const t0 = ctx.currentTime, srcs = [];
  for (const [at, name, o] of events) {
    const b = typeof name === 'string' ? sound(name) : name;
    const s = play(b, { gain: 0.5, wet: 0.25, ...base, ...(o || {}), when: t0 + at, rate: 0.96 + Math.random() * 0.08 });
    if (s) srcs.push([s, t0 + at]);
  }
  return () => { const now = ctx.currentTime; for (const [s, at] of srcs) if (at > now) { try { s.stop(); } catch (e) { /* done */ } } };
}

// ---------- building sounds out of samples ----------
const rnd = () => Math.random() * 2 - 1;
function buf(seconds, fill, channels = 1) {
  const sr = ctx.sampleRate, n = Math.max(1, Math.floor(seconds * sr));
  const b = ctx.createBuffer(channels, n, sr);
  for (let c = 0; c < channels; c++) fill(b.getChannelData(c), sr, c);
  return b;
}
// RBJ biquad filters run over an array
function biquad(x, type, f, q, sr) {
  const w = 2 * Math.PI * Math.min(f, sr * 0.45) / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
  let b0, b1, b2;
  if (type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
  else if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
  else { b0 = al; b1 = 0; b2 = -al; }
  const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i], y = (b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = xi; y2 = y1; y1 = y; x[i] = y;
  }
  return x;
}
// a band-passed noise burst whose centre frequency sweeps (scrapes, slides)
function sweepNoise(x, sr, at, dur, f0, f1, q, gain, decay = 0.4) {
  const n0 = Math.floor(at * sr), n = Math.floor(dur * sr);
  const tmp = new Float32Array(n);
  // filter in short blocks so the band can move
  const block = 128;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let b = 0; b < n; b += block) {
    const f = f0 * Math.pow(f1 / f0, b / n), w = 2 * Math.PI * f / sr, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
    const a0 = 1 + al, a1 = -2 * c, a2 = 1 - al;
    for (let i = b; i < Math.min(n, b + block); i++) {
      const t = i / n, e = Math.sin(Math.PI * Math.min(1, t / 0.15)) * (t < 0.15 ? 1 : Math.exp(-(t - 0.15) / decay));
      const xi = rnd() * e, y = (al * xi - al * x2 - a1 * y1 - a2 * y2) / a0;
      x2 = x1; x1 = xi; y2 = y1; y1 = y; tmp[i] = y;
    }
  }
  for (let i = 0; i < n && n0 + i < x.length; i++) x[n0 + i] += tmp[i] * gain;
}
// a short metallic click (band-passed impulse) at a time
function click(x, sr, at, f, q, gain, len = 0.012) {
  const n0 = Math.floor(at * sr), n = Math.floor(len * sr);
  const tmp = new Float32Array(n);
  for (let i = 0; i < n; i++) tmp[i] = rnd() * Math.exp(-i / (n * 0.18));
  biquad(tmp, 'bandpass', f, q, sr);
  for (let i = 0; i < n && n0 + i < x.length; i++) x[n0 + i] += tmp[i] * gain * 3;
}
// decaying sine partials (bells, pings, metal)
function partials(x, sr, at, list, gain) {
  const n0 = Math.floor(at * sr);
  for (const [f, a, d] of list) {
    const ph = Math.random() * 6.28;
    for (let i = 0; n0 + i < x.length; i++) {
      const t = i / sr, e = Math.exp(-t / d);
      if (e < 0.001) break;
      x[n0 + i] += Math.sin(ph + 2 * Math.PI * f * t) * a * e * gain * Math.min(1, t / 0.0015);
    }
  }
}
// a low thump: a sine that drops in pitch
function thump(x, sr, at, f0, f1, dur, gain, drive = 1) {
  const n0 = Math.floor(at * sr);
  let ph = 0;
  for (let i = 0; n0 + i < x.length; i++) {
    const t = i / sr, e = Math.exp(-t / dur);
    if (e < 0.001) break;
    const f = f1 + (f0 - f1) * Math.exp(-t / (dur * 0.35));
    ph += 2 * Math.PI * f / sr;
    const v = Math.sin(ph) * e * Math.min(1, t / 0.002);
    x[n0 + i] += (drive > 1 ? Math.tanh(v * drive) / Math.tanh(drive) : v) * gain;
  }
}
// filtered noise with an attack/decay envelope
function noiseHit(x, sr, at, type, f, q, dur, gain, attack = 0.001) {
  const n0 = Math.floor(at * sr), n = Math.min(x.length - n0, Math.floor(dur * 6 * sr));
  if (n <= 0) return;
  const tmp = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / sr; tmp[i] = rnd() * (t < attack ? t / attack : Math.exp(-(t - attack) / dur)); }
  biquad(tmp, type, f, q, sr);
  for (let i = 0; i < n; i++) x[n0 + i] += tmp[i] * gain;
}
// grains: lots of tiny clicks (crunching snow, gravel)
// little rising 'bloop's of air bubbles in water
function bubbles(x, sr, at, dur, count, gain) {
  for (let k = 0; k < count; k++) {
    const p = Math.floor((at + Math.random() * dur) * sr), f0 = 500 + Math.random() * 900, len = 0.012 + Math.random() * 0.02, a = gain * (0.4 + Math.random() * 0.6);
    let ph = 0;
    for (let i = 0; i < len * sr && p + i < x.length; i++) {
      const t = i / sr;
      ph += 6.283 * f0 * (1 + 1.4 * t / len) / sr;
      x[p + i] += Math.sin(ph) * a * Math.sin(Math.PI * t / len);
    }
  }
}
function grains(x, sr, at, dur, count, f, q, gain) {
  const tmp = new Float32Array(Math.floor((dur + 0.02) * sr));
  for (let k = 0; k < count; k++) {
    const p = Math.floor(Math.pow(Math.random(), 1.6) * dur * sr), a = Math.random() * (1 - p / tmp.length);
    for (let i = 0; i < 30 && p + i < tmp.length; i++) tmp[p + i] += rnd() * a * Math.exp(-i / 6);
  }
  biquad(tmp, 'bandpass', f, q, sr);
  const n0 = Math.floor(at * sr);
  for (let i = 0; i < tmp.length && n0 + i < x.length; i++) x[n0 + i] += tmp[i] * gain;
}
function normalize(x, peak = 0.9) {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] *= peak / m;
  // tiny fade-out so nothing clicks at the end
  const f = Math.min(x.length, 256);
  for (let i = 0; i < f; i++) x[x.length - 1 - i] *= i / f;
  return x;
}
// match loudness (not just the peak), keeping peaks under control
function normalizeRms(x, target, cap = 0.95) {
  let r = 0;
  for (let i = 0; i < x.length; i++) r += x[i] * x[i];
  r = Math.sqrt(r / x.length) || 1;
  for (let i = 0; i < x.length; i++) x[i] *= target / r;
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (m > cap) { softclip(x, 1.3); normalize(x, cap); }
  return x;
}
function softclip(x, drive) { const k = Math.tanh(drive); for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * drive) / k; }

// ---------- the sound library (built on first use, then reused) ----------
const cache = new Map();
function sound(name, variants = 1) {
  return take(`make_${name}`) || made(variants > 1 ? `${name}#${Math.floor(Math.random() * variants)}` : name, MAKERS[name] || MAKERS.click);
}
// a sound made in code, kept for the next time
function made(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}
const MAKERS = {
  // mechanisms
  click: () => buf(0.05, (x, sr) => { click(x, sr, 0, 3200, 3, 0.8); click(x, sr, 0.012, 1900, 3, 0.5); normalize(x, 0.8); }),
  dry: () => buf(0.08, (x, sr) => { click(x, sr, 0, 2600, 4, 0.7, 0.008); click(x, sr, 0.035, 1500, 3, 0.5); noiseHit(x, sr, 0.035, 'lowpass', 600, 0.7, 0.01, 0.3); normalize(x, 0.7); }),
  magOut: () => buf(0.25, (x, sr) => { click(x, sr, 0, 2800, 5, 0.7); sweepNoise(x, sr, 0.02, 0.16, 1400, 3200, 2.5, 0.9); normalize(x, 0.8); }),
  magIn: () => buf(0.22, (x, sr) => { sweepNoise(x, sr, 0, 0.12, 1100, 2400, 2.5, 0.7); normalize(x, 0.6); }),
  magSeat: () => buf(0.15, (x, sr) => { click(x, sr, 0, 2400, 4, 1); click(x, sr, 0.006, 1300, 3, 0.7); thump(x, sr, 0, 220, 140, 0.03, 0.6); noiseHit(x, sr, 0, 'lowpass', 500, 0.7, 0.02, 0.4); normalize(x, 0.9); }),
  slap: () => buf(0.12, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 900, 0.7, 0.018, 1); thump(x, sr, 0, 160, 100, 0.03, 0.6); normalize(x, 0.7); }),
  magDrop: () => buf(0.45, (x, sr) => {
    for (const [at, a] of [[0, 1], [0.09, 0.55], [0.15, 0.3], [0.2, 0.15]]) { click(x, sr, at, 1500 + Math.random() * 900, 2.5, a); noiseHit(x, sr, at, 'lowpass', 400, 0.7, 0.015, a * 0.6); partials(x, sr, at, [[2300, 0.2, 0.03], [3700, 0.12, 0.02]], a); }
    normalize(x, 0.8);
  }),
  slideBack: () => buf(0.12, (x, sr) => { click(x, sr, 0, 2600, 4, 0.5); sweepNoise(x, sr, 0.005, 0.07, 3200, 2000, 3, 0.8); normalize(x, 0.7); }),
  slideSlam: () => buf(0.2, (x, sr) => { click(x, sr, 0, 3100, 4, 1); click(x, sr, 0.003, 1400, 3, 0.8); partials(x, sr, 0, [[2650, 0.25, 0.05], [4150, 0.18, 0.035], [6100, 0.1, 0.02]], 1); normalize(x, 0.9); }),
  handlePull: () => buf(0.16, (x, sr) => { click(x, sr, 0, 2200, 4, 0.6); click(x, sr, 0.03, 1800, 4, 0.4); sweepNoise(x, sr, 0.01, 0.1, 2400, 1500, 2.5, 0.8); click(x, sr, 0.1, 1600, 3, 0.6); normalize(x, 0.75); }),
  handleRelease: () => buf(0.22, (x, sr) => { sweepNoise(x, sr, 0, 0.03, 1500, 2600, 2, 0.5); click(x, sr, 0.03, 2300, 3, 1); click(x, sr, 0.034, 1100, 2.5, 0.9); partials(x, sr, 0.03, [[1850, 0.2, 0.06], [3300, 0.14, 0.04]], 1); thump(x, sr, 0.03, 180, 120, 0.03, 0.4); normalize(x, 0.9); }),
  boltLift: () => buf(0.08, (x, sr) => { click(x, sr, 0, 2100, 4, 0.8); click(x, sr, 0.02, 3000, 5, 0.4); normalize(x, 0.6); }),
  boltBack: () => buf(0.18, (x, sr) => { sweepNoise(x, sr, 0, 0.13, 2600, 1500, 2.5, 0.9); click(x, sr, 0.13, 1700, 3, 0.8); normalize(x, 0.75); }),
  boltForward: () => buf(0.16, (x, sr) => { sweepNoise(x, sr, 0, 0.11, 1500, 2700, 2.5, 0.9); click(x, sr, 0.11, 2200, 3, 0.7); normalize(x, 0.75); }),
  boltLock: () => buf(0.14, (x, sr) => { click(x, sr, 0, 2600, 4, 1); click(x, sr, 0.004, 1200, 3, 0.7); partials(x, sr, 0, [[2400, 0.2, 0.04]], 1); normalize(x, 0.85); }),
  pumpBack: () => buf(0.16, (x, sr) => { click(x, sr, 0, 1600, 3, 0.8); sweepNoise(x, sr, 0.005, 0.1, 1300, 800, 2, 1); thump(x, sr, 0.09, 150, 110, 0.03, 0.5); normalize(x, 0.85); }),
  pumpForward: () => buf(0.18, (x, sr) => { sweepNoise(x, sr, 0, 0.08, 800, 1400, 2, 0.9); click(x, sr, 0.08, 2100, 3, 1); click(x, sr, 0.085, 1000, 2.5, 0.8); thump(x, sr, 0.08, 170, 110, 0.04, 0.5); normalize(x, 0.9); }),
  shellIn: () => buf(0.2, (x, sr) => { click(x, sr, 0, 2800, 4, 0.6); sweepNoise(x, sr, 0.01, 0.06, 1600, 2300, 2.5, 0.6); click(x, sr, 0.07, 1700, 3, 0.9); thump(x, sr, 0.07, 200, 130, 0.03, 0.4); normalize(x, 0.8); }),
  rustle: () => buf(0.3, (x, sr) => { sweepNoise(x, sr, 0, 0.25, 2500, 4500, 0.7, 0.8, 0.6); normalize(x, 0.4); }),
  // bullets hitting you, your hits on others
  // three hits you can tell apart without looking (owner's request, v9.4):
  //   body   — a dull, wet thwack (no ring at all)
  //   head   — no helmet: a dry, sharp crack-and-crunch, high and short, no ring
  //   helmet — a headshot through a helmet: a bright steel "tink" that rings on
  hitBody: () => buf(0.14, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 900, 0.8, 0.022, 1, 0.0015); noiseHit(x, sr, 0, 'bandpass', 1500, 1.2, 0.012, 0.5); thump(x, sr, 0, 230, 140, 0.035, 0.75, 1.5); normalize(x, 0.8); }),
  hitHead: () => buf(0.16, (x, sr) => { nwave(x, sr, 0, 0.15, 0.9); click(x, sr, 0, 5200, 2, 0.6, 0.008); noiseHit(x, sr, 0, 'highpass', 3000, 0.8, 0.006, 0.9); partials(x, sr, 0.002, [[820 + Math.random() * 60, 0.5, 0.022], [1610, 0.25, 0.014]], 1); grains(x, sr, 0.004, 0.05, 26, 3400, 1, 1.2); thump(x, sr, 0, 300, 180, 0.02, 0.4); normalize(x, 0.85); }),
  hitHelmet: () => buf(0.42, (x, sr) => { click(x, sr, 0, 4400, 3, 0.7, 0.008); const f = 2350 + Math.random() * 120; partials(x, sr, 0, [[f, 0.6, 0.13], [f * 1.57, 0.42, 0.09], [f * 2.33, 0.28, 0.06], [f * 3.4, 0.14, 0.035]], 1); thump(x, sr, 0, 420, 260, 0.02, 0.25); normalize(x, 0.8); }),
  kill: () => buf(0.35, (x, sr) => { thump(x, sr, 0, 190, 90, 0.09, 1, 2); noiseHit(x, sr, 0, 'lowpass', 700, 0.7, 0.04, 0.5); partials(x, sr, 0.02, [[1320, 0.12, 0.14], [1980, 0.08, 0.1]], 1); normalize(x, 0.9); }),
  // a headshot kill: the kill thump with the head's own hit on top (bare: the crack and crunch; helmet: the steel ring)
  killHead: () => buf(0.45, (x, sr) => { thump(x, sr, 0, 210, 100, 0.09, 1, 2); nwave(x, sr, 0, 0.15, 0.7); click(x, sr, 0, 5200, 2, 0.5, 0.008); noiseHit(x, sr, 0, 'highpass', 3000, 0.8, 0.006, 0.7); partials(x, sr, 0.002, [[820, 0.4, 0.03], [1610, 0.2, 0.02]], 1); grains(x, sr, 0.004, 0.07, 34, 3400, 1, 1.4); partials(x, sr, 0.05, [[1760, 0.12, 0.16], [2640, 0.07, 0.1]], 1); normalize(x, 0.9); }),
  killHelmet: () => buf(0.55, (x, sr) => { thump(x, sr, 0, 210, 100, 0.09, 1, 2); click(x, sr, 0, 4400, 3, 0.5, 0.008); partials(x, sr, 0, [[2400, 0.42, 0.18], [3770, 0.3, 0.12], [5590, 0.18, 0.08]], 1); partials(x, sr, 0.05, [[1760, 0.12, 0.18], [2640, 0.07, 0.12]], 1); normalize(x, 0.9); }),
  // you got hit
  hurt: () => buf(0.3, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 520, 0.8, 0.07, 1); thump(x, sr, 0, 120, 70, 0.1, 0.9, 2); partials(x, sr, 0.01, [[230, 0.15, 0.15]], 1); normalize(x, 0.9); }),
  // the bomb
  beep: () => buf(0.12, (x, sr) => { for (let i = 0; i < x.length; i++) { const t = i / sr, e = t < 0.004 ? t / 0.004 : Math.exp(-(t - 0.004) / 0.035); const ph = 2 * Math.PI * 1950 * t; x[i] = (Math.sin(ph) * 0.8 + Math.sign(Math.sin(ph)) * 0.15) * e; } normalize(x, 0.8); }),
  keypad: () => buf(0.12, (x, sr) => { const pairs = [[697, 1209], [770, 1336], [852, 1477], [941, 1336], [697, 1477], [852, 1209]]; const [a, b] = pairs[Math.floor(Math.random() * pairs.length)]; for (let i = 0; i < x.length; i++) { const t = i / sr, e = Math.min(1, t / 0.003) * (t < 0.07 ? 1 : Math.exp(-(t - 0.07) / 0.01)); x[i] = (Math.sin(6.283 * a * t) + Math.sin(6.283 * b * t)) * 0.5 * e; } click(x, sr, 0, 3000, 3, 0.2); normalize(x, 0.7); }),
  defuse: () => buf(0.15, (x, sr) => { click(x, sr, 0, 3400, 4, 0.8); noiseHit(x, sr, 0.03, 'highpass', 5500, 0.7, 0.008, 0.5); click(x, sr, 0.05, 1800, 3, 0.4); normalize(x, 0.6); }),
  explosion: () => buf(3.6, (x, sr) => {
    noiseHit(x, sr, 0, 'highpass', 1500, 0.7, 0.004, 0.8);             // crack
    thump(x, sr, 0, 70, 26, 0.9, 1.6, 3);                              // the big boom
    noiseHit(x, sr, 0, 'lowpass', 240, 0.7, 1.3, 2.2, 0.01);           // rumble
    noiseHit(x, sr, 0, 'lowpass', 1300, 0.7, 0.32, 1.1, 0.002);        // blast
    for (let k = 0; k < 70; k++) {                                     // debris pattering down
      const at = 0.25 + Math.pow(Math.random(), 1.5) * 2.2;
      click(x, sr, at, 1500 + Math.random() * 3000, 2, 0.12 * Math.exp(-(at - 0.25) / 1.2));
    }
    softclip(x, 1.4); normalize(x, 0.95);
  }),
  // menus and round events
  buy: () => buf(0.3, (x, sr) => { partials(x, sr, 0, [[1046, 0.6, 0.06], [2093, 0.2, 0.04]], 1); partials(x, sr, 0.07, [[1568, 0.6, 0.1], [3136, 0.2, 0.06]], 1); noiseHit(x, sr, 0.07, 'highpass', 7000, 0.7, 0.04, 0.15); normalize(x, 0.6); }),
  deny: () => buf(0.2, (x, sr) => { for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = Math.sign(Math.sin(6.283 * 196 * t)) * Math.exp(-t / 0.08) * Math.min(1, t / 0.004); } biquad(x, 'lowpass', 1200, 0.7, sr); normalize(x, 0.5); }),
  chimeUp: () => buf(0.9, (x, sr) => { const bell = (at, f) => partials(x, sr, at, [[f, 0.6, 0.35], [f * 2.76, 0.2, 0.18], [f * 5.4, 0.08, 0.08]], 1); bell(0, 659); bell(0.11, 988); normalize(x, 0.55); }),
  chimeDown: () => buf(0.9, (x, sr) => { const bell = (at, f) => partials(x, sr, at, [[f, 0.6, 0.35], [f * 2.76, 0.2, 0.18], [f * 5.4, 0.08, 0.08]], 1); bell(0, 523); bell(0.12, 392); normalize(x, 0.55); }),
  ui: () => buf(0.05, (x, sr) => { partials(x, sr, 0, [[1800, 0.5, 0.012]], 1); click(x, sr, 0, 3500, 2, 0.2); normalize(x, 0.5); }),
  // the spoon: a swing through the air, a ringing bonk on a body, a clink on a wall
  swoosh: () => buf(0.26, (x, sr) => { sweepNoise(x, sr, 0, 0.2, 500, 2600, 1.6, 1, 0.5); sweepNoise(x, sr, 0.03, 0.16, 2400, 900, 2.2, 0.5, 0.5); normalize(x, 0.6); }),
  spoonHit: () => buf(0.6, (x, sr) => { thump(x, sr, 0, 240, 130, 0.05, 0.9, 2); noiseHit(x, sr, 0, 'lowpass', 900, 0.7, 0.025, 0.6); const f = 1480 + Math.random() * 120; partials(x, sr, 0.004, [[f, 0.55, 0.16], [f * 2.71, 0.35, 0.11], [f * 5.2, 0.18, 0.06]], 1); normalize(x, 0.9); }),
  spoonWall: () => buf(0.35, (x, sr) => { click(x, sr, 0, 3200, 3, 0.8); const f = 2300 + Math.random() * 300; partials(x, sr, 0, [[f, 0.5, 0.07], [f * 2.4, 0.3, 0.045], [f * 4.1, 0.15, 0.025]], 1); noiseHit(x, sr, 0, 'lowpass', 700, 0.7, 0.012, 0.4); normalize(x, 0.7); }),
  // a dropped gun hitting the floor
  drop: () => buf(0.4, (x, sr) => { thump(x, sr, 0, 160, 90, 0.04, 0.7); noiseHit(x, sr, 0, 'lowpass', 700, 0.7, 0.03, 0.6); for (const [at, a] of [[0, 0.8], [0.1, 0.4], [0.17, 0.2]]) { click(x, sr, at, 1200 + Math.random() * 1200, 2, a); partials(x, sr, at, [[1700, 0.15, 0.04], [2900, 0.1, 0.03]], a); } normalize(x, 0.8); }),
  casing: () => buf(0.25, (x, sr) => { const f = 4200 + Math.random() * 1500; for (const [at, a] of [[0, 1], [0.06 + Math.random() * 0.03, 0.5], [0.12, 0.2]]) partials(x, sr, at, [[f, 0.5 * a, 0.03], [f * 1.63, 0.3 * a, 0.02], [f * 2.4, 0.15 * a, 0.012]], 1); normalize(x, 0.6); }),
};

// footsteps by surface (a few variations of each)
const STEP = {
  sand: (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 900, 0.7, 0.03, 1, 0.006); grains(x, sr, 0, 0.06, 30, 2800, 1, 0.5); },
  gravel: (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 1500, 0.7, 0.025, 0.7, 0.004); grains(x, sr, 0, 0.08, 70, 2400, 0.8, 1.2); },
  snow: (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 300, 0.7, 0.025, 0.6, 0.004); grains(x, sr, 0, 0.1, 110, 3400, 1.4, 1.4); partials(x, sr, 0.02, [[1150 + Math.random() * 300, 0.04, 0.03]], 1); },
  hard: (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 700, 0.7, 0.012, 1); thump(x, sr, 0, 150, 100, 0.02, 0.5); noiseHit(x, sr, 0.045, 'bandpass', 2200, 2, 0.008, 0.6); },
  metal: (x, sr) => { thump(x, sr, 0, 140, 90, 0.03, 0.8); partials(x, sr, 0, [[420 + Math.random() * 40, 0.3, 0.07], [1030, 0.2, 0.05], [1870, 0.12, 0.035], [2950, 0.08, 0.025]], 1); noiseHit(x, sr, 0, 'bandpass', 3000, 2, 0.006, 0.5); },
  // grass (Green Hills): a soft swish of a boot through short grass
  grass: (x, sr) => { noiseHit(x, sr, 0, 'bandpass', 1500, 0.6, 0.05, 0.55, 0.012); grains(x, sr, 0.004, 0.09, 46, 3300, 0.8, 1.1); thump(x, sr, 0, 120, 90, 0.025, 0.22); },
  wood: (x, sr) => { thump(x, sr, 0, 210, 170, 0.05, 0.7); partials(x, sr, 0, [[430, 0.3, 0.035], [910, 0.12, 0.02]], 1); noiseHit(x, sr, 0, 'bandpass', 900, 1.5, 0.02, 0.5); },
  // wet tiles (the Poolrooms): a bare-ish slap of a damp boot sole on glazed tiles
  tile: (x, sr) => { noiseHit(x, sr, 0, 'highpass', 1800, 0.8, 0.006, 0.9); noiseHit(x, sr, 0, 'bandpass', 1100, 1.2, 0.02, 0.8); thump(x, sr, 0, 170, 110, 0.02, 0.45); noiseHit(x, sr, 0.03, 'bandpass', 3200, 2, 0.01, 0.25); },
  // wading: a sloshing push through the water, a splash, droplets and bubbles
  water: (x, sr) => {
    noiseHit(x, sr, 0, 'lowpass', 650, 0.7, 0.09, 0.9, 0.03);
    noiseHit(x, sr, 0.03, 'bandpass', 1900 + Math.random() * 600, 0.9, 0.07, 0.7, 0.012);
    grains(x, sr, 0.05, 0.16, 26, 3600, 1.2, 0.9);
    bubbles(x, sr, 0.04, 0.16, 6, 0.25);
    thump(x, sr, 0, 120, 80, 0.05, 0.3);
  },
};
function stepBuffer(surface, land) {
  const real = take(`${land ? 'land' : 'step'}_${STEP[surface] ? surface : 'hard'}`);
  if (real) return real;
  const key = `${land ? 'land' : 'step'}:${surface}#${Math.floor(Math.random() * 4)}`;
  if (!cache.has(key)) {
    cache.set(key, buf(land ? 0.45 : surface === 'water' ? 0.38 : 0.3, (x, sr) => {
      (STEP[surface] || STEP.hard)(x, sr);
      if (land) { thump(x, sr, 0, 110, 55, 0.09, 1, 2); noiseHit(x, sr, 0.01, 'bandpass', 2600, 1, 0.05, 0.25); (STEP[surface] || STEP.hard)(x, sr); }
      normalizeRms(x, land ? 0.15 : 0.11);
    }));
  }
  return cache.get(key);
}

// ---------- gunshots ----------
// Every gun has its own voice (VOICE), built in layers so you can tell them apart with your eyes shut:
//   crack — the bullet's sharp supersonic snap (an N-wave + a hiss of high noise)
//   body  — the bang itself: a few resonant bands of noise (the gun's "tone") and a broad blast
//   boom  — the low punch you feel in your chest
//   mech  — the gun's own metal: the AK's heavy bolt clank, the M4's tight spring ping, the Deagle's slide ring…
//   tail  — the bang rolling back off the world (plus a couple of slaps for the big guns)
// Each shot is then matched to the old loudness for its kind of gun (LOUD), so footsteps stay as easy to hear as before.
// 3 variations each; distance, walls and the map's reverb are added when it plays (playShot), as before.
const MECH = { glock: 'slide', usp: 'slide', deagle: 'slide', tec9: 'handle', mac10: 'handle', mp9: 'handle', mag7: 'pump', xm1014: 'shell', galil: 'handle', ak47: 'handle', m4a4: 'ar', m4a1s: 'ar', ssg08: 'bolt', awp: 'bolt' };
// crack: [N-wave length ms, gain, hiss highpass Hz, hiss length s, hiss gain]
// body: [[centre Hz, Q, decay s, gain]…]   blast: [lowpass Hz, decay s, gain]   boom: [from Hz, to Hz, length s, gain, drive]
// mech: [[at s, Hz, decay s, gain]…] (ringing metal partials) + clicks [[at, Hz, Q, gain]]
// tail: [lowpass Hz, length s, gain, slaps [[delay s, gain]…]]   grit: extra drive (rough, loose guns)
const VOICE = {
  // pistols
  glock: { crack: [0.25, 0.5, 3800, 0.0015, 0.7], body: [[1650, 1.4, 0.035, 1.3], [3100, 2, 0.018, 0.5]], blast: [3600, 0.03, 0.7], boom: [330, 150, 0.03, 0.8, 1.6],
    mech: [[0.028, 2900, 0.015, 0.12], [0.062, 2200, 0.012, 0.1]], clicks: [[0.028, 3400, 5, 0.16], [0.062, 2600, 5, 0.14]], tail: [900, 0.16, 0.38, []], grit: 1.4 },
  usp: { crack: [0.2, 0.3, 4200, 0.001, 0.4], body: [[1300, 1.2, 0.05, 1.3], [2400, 1.8, 0.02, 0.4]], blast: [3000, 0.04, 0.8], boom: [290, 130, 0.04, 0.9, 1.6],
    mech: [[0.03, 2500, 0.018, 0.12], [0.068, 1900, 0.015, 0.1]], clicks: [[0.03, 2800, 5, 0.16], [0.068, 2200, 5, 0.14]], tail: [800, 0.2, 0.4, []], grit: 1.5 },
  tec9: { crack: [0.25, 0.45, 4400, 0.0015, 0.9], body: [[1900, 2.2, 0.03, 1.2], [3600, 3, 0.03, 0.6]], blast: [4200, 0.025, 0.6], boom: [300, 160, 0.025, 0.6, 1.5],
    mech: [[0.02, 3700, 0.05, 0.16], [0.02, 5300, 0.035, 0.1]], clicks: [[0.02, 4200, 6, 0.15]], tail: [1000, 0.15, 0.35, []], grit: 1.3 },
  deagle: { crack: [0.5, 0.9, 2600, 0.003, 1.0], body: [[700, 1, 0.09, 1.5], [1350, 1.4, 0.05, 0.8]], blast: [2200, 0.07, 1.2], boom: [220, 70, 0.09, 1.6, 2.4],
    mech: [[0.035, 1250, 0.09, 0.18], [0.035, 2950, 0.06, 0.12], [0.08, 1900, 0.04, 0.1]], clicks: [[0.035, 2300, 4, 0.22], [0.08, 1700, 4, 0.18]], tail: [700, 0.45, 0.6, [[0.11, 0.3]]], grit: 1.8 },
  // SMGs
  mac10: { crack: [0.2, 0.35, 3000, 0.002, 0.8], body: [[1350, 0.8, 0.04, 1.3], [2700, 1.2, 0.03, 0.9]], blast: [3800, 0.03, 0.9], boom: [260, 140, 0.03, 0.7, 1.6],
    mech: [[0.012, 1500, 0.03, 0.12]], clicks: [[0.012, 1500, 2, 0.22], [0.026, 2600, 3, 0.12]], tail: [1100, 0.18, 0.4, []], grit: 2.4 },     // buzzy and papery
  mp9: { crack: [0.25, 0.5, 4200, 0.0015, 0.7], body: [[1750, 1.6, 0.035, 1.3], [3300, 2.5, 0.02, 0.5]], blast: [4000, 0.03, 0.7], boom: [300, 150, 0.03, 0.7, 1.5],
    mech: [[0.015, 3500, 0.025, 0.12], [0.015, 6100, 0.012, 0.06]], clicks: [[0.015, 3900, 6, 0.14]], tail: [1000, 0.16, 0.36, []], grit: 1.3 },      // tight and snappy
  // shotguns
  mag7: { crack: [0.3, 0.5, 2500, 0.003, 0.8], body: [[520, 0.8, 0.12, 1.6], [1050, 1, 0.07, 0.9]], blast: [1900, 0.11, 1.5], boom: [170, 55, 0.13, 1.6, 2.6],
    mech: [[0.04, 900, 0.05, 0.08]], clicks: [], tail: [650, 0.6, 0.75, [[0.13, 0.35], [0.29, 0.18]]], grit: 2.0 },
  xm1014: { crack: [0.3, 0.55, 2700, 0.003, 0.8], body: [[600, 0.9, 0.1, 1.5], [1250, 1.1, 0.06, 0.9]], blast: [2100, 0.1, 1.4], boom: [180, 60, 0.12, 1.5, 2.4],
    mech: [[0.05, 2100, 0.03, 0.12], [0.05, 3300, 0.02, 0.08]], clicks: [[0.05, 2400, 4, 0.2]], tail: [700, 0.55, 0.7, [[0.12, 0.3], [0.27, 0.15]]], grit: 1.8 },
  // rifles
  galil: { crack: [0.35, 0.8, 3000, 0.002, 0.9], body: [[1000, 1.1, 0.06, 1.4], [2050, 1.6, 0.035, 0.7]], blast: [3000, 0.05, 1.0], boom: [240, 105, 0.05, 1.1, 2.0],
    mech: [[0.02, 1400, 0.04, 0.14], [0.02, 2600, 0.025, 0.08]], clicks: [[0.02, 1700, 3, 0.18]], tail: [800, 0.32, 0.5, [[0.1, 0.18]]], grit: 1.9 },
  ak47: { crack: [0.4, 0.85, 2600, 0.002, 0.8], body: [[800, 0.9, 0.08, 1.6], [1650, 1.2, 0.04, 0.8]], blast: [2600, 0.06, 1.2], boom: [220, 85, 0.07, 1.4, 2.6],
    mech: [[0.024, 950, 0.05, 0.2], [0.024, 2350, 0.03, 0.12], [0.03, 3900, 0.015, 0.06]], clicks: [[0.024, 1200, 2, 0.26], [0.032, 2100, 3, 0.12]], tail: [700, 0.38, 0.6, [[0.1, 0.22]]], grit: 2.7 },   // heavy, chunky, rough
  m4a4: { crack: [0.3, 1.0, 3600, 0.0018, 1.0], body: [[1150, 1.5, 0.05, 1.4], [2600, 2.2, 0.03, 0.8]], blast: [3800, 0.04, 0.9], boom: [270, 115, 0.045, 1.0, 1.7],
    mech: [[0.018, 3100, 0.03, 0.14], [0.018, 5200, 0.018, 0.08], [0.024, 650, 0.06, 0.06]], clicks: [[0.018, 3300, 6, 0.14]], tail: [950, 0.3, 0.48, [[0.09, 0.15]]], grit: 1.4 },  // tight, bright, clean, a spring ping
  m4a1s: { crack: [0.3, 1.0, 3600, 0.0018, 1.0], body: [[1200, 1.5, 0.045, 1.4], [2700, 2.2, 0.03, 0.8]], blast: [3800, 0.04, 0.9], boom: [270, 120, 0.045, 1.0, 1.7],
    mech: [[0.018, 3200, 0.03, 0.14], [0.018, 5300, 0.018, 0.08]], clicks: [[0.018, 3400, 6, 0.14]], tail: [950, 0.3, 0.48, [[0.09, 0.15]]], grit: 1.4 },
  // snipers
  ssg08: { crack: [0.5, 1.2, 4200, 0.0025, 1.2], body: [[650, 1.1, 0.11, 1.4], [1500, 1.6, 0.05, 0.7]], blast: [2600, 0.08, 1.1], boom: [200, 70, 0.09, 1.3, 2.0],
    mech: [[0.01, 2600, 0.12, 0.08], [0.01, 4300, 0.08, 0.05]], clicks: [], tail: [750, 0.7, 0.75, [[0.14, 0.32], [0.33, 0.16]]], grit: 1.6 },   // a sharp whip and a ringing barrel
  awp: { crack: [0.7, 1.3, 2800, 0.004, 1.3], body: [[420, 0.9, 0.16, 1.7], [950, 1.1, 0.08, 1.0]], blast: [1800, 0.13, 1.6], boom: [150, 42, 0.17, 2.0, 3.0],
    mech: [[0.01, 1700, 0.1, 0.06]], clicks: [], tail: [550, 1.0, 0.95, [[0.16, 0.42], [0.38, 0.26], [0.65, 0.12]]], grit: 2.2 },     // a huge boom that rolls on
};
// how loud each kind of gun is (the loudness of the first 0.35 s; the same as the old shots, so the mix doesn't change)
const LOUD = { pistol: 0.295, smg: 0.32, rifle: 0.38, shotgun: 0.448, sniper: 0.487, silenced: 0.117 };
// the bullet's crack: a short N-shaped pressure jump (what a supersonic bullet sounds like close up)
function nwave(x, sr, at, ms, gain) {
  const n0 = Math.floor(at * sr), n = Math.max(2, Math.floor(ms / 1000 * sr));
  for (let i = 0; i <= n && n0 + i < x.length; i++) x[n0 + i] += (1 - 2 * i / n) * gain;
}
// scale so the first `win` seconds have this loudness, keeping the peaks under `cap`
function matchLoud(x, sr, target, win = 0.35, cap = 0.95) {
  for (let pass = 0; pass < 3; pass++) {
    const n = Math.min(x.length, Math.floor(win * sr));
    let r = 0; for (let i = 0; i < n; i++) r += x[i] * x[i];
    r = Math.sqrt(r / n) || 1;
    const k = target / r;
    let m = 0; for (let i = 0; i < x.length; i++) { x[i] *= k; m = Math.max(m, Math.abs(x[i])); }
    if (m <= cap) break;
    for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] / m * 1.6) / Math.tanh(1.6) * cap;   // round the peaks off, then measure again
  }
  // rounding the peaks off can leave it a little louder than asked: never louder
  const n = Math.min(x.length, Math.floor(win * sr));
  let r = 0; for (let i = 0; i < n; i++) r += x[i] * x[i];
  r = Math.sqrt(r / n) || 1;
  if (r > target) for (let i = 0; i < x.length; i++) x[i] *= target / r;
  const f = Math.min(x.length, 256);
  for (let i = 0; i < f; i++) x[x.length - 1 - i] *= i / f;
  return x;
}
function gunBuffer(w, silenced) {
  const v = VOICE[w.id] || VOICE.galil, type = w.type;
  const big = { sniper: 1, shotgun: 0.85, rifle: 0.6, smg: 0.4, pistol: 0.3 }[type] || 0.5;
  const j = (val, k = 0.06) => val * (1 + (Math.random() - 0.5) * 2 * k);
  if (silenced) {
    // a "pfft" through the can, the gun's own action much clearer than the shot
    const rifle = type !== 'pistol';
    return buf(0.42, (x, sr) => {
      noiseHit(x, sr, 0, 'highpass', 4500, 0.7, 0.002, 0.25);
      noiseHit(x, sr, 0, 'bandpass', j(rifle ? 1500 : 1900), 0.9, j(rifle ? 0.035 : 0.025), 1);
      noiseHit(x, sr, 0.002, 'bandpass', j(rifle ? 3300 : 4100), 1.5, 0.012, 0.35);
      thump(x, sr, 0, j(rifle ? 220 : 260), rifle ? 100 : 120, rifle ? 0.055 : 0.04, 0.7);
      noiseHit(x, sr, 0.004, 'lowpass', 900, 0.7, 0.06, 0.25);
      for (const [at, f, d, g] of v.mech) partials(x, sr, at, [[j(f, 0.03), g * 1.4, d]], 1);
      for (const [at, f, q, g] of v.clicks) click(x, sr, at, j(f, 0.04), q, g * 1.4);
      if (rifle) click(x, sr, 0.045, 1300, 3, 0.16);      // the bolt carrier coming home
      matchLoud(x, sr, LOUD.silenced);
    });
  }
  const dur = Math.min(1.7, 0.25 + v.tail[1] * 1.3 + big * 0.2);
  return buf(dur, (x, sr) => {
    const n = x.length;
    // crack
    nwave(x, sr, 0, j(v.crack[0], 0.1), v.crack[1]);
    noiseHit(x, sr, 0, 'highpass', j(v.crack[2]), 0.7, v.crack[3], v.crack[4]);
    // body: the gun's own tone bands, then the broad blast
    for (const [f, q, d, g] of v.body) noiseHit(x, sr, 0, 'bandpass', j(f), q, j(d, 0.1), g, 0.0012);
    noiseHit(x, sr, 0, 'lowpass', j(v.blast[0]), 0.7, j(v.blast[1], 0.1), v.blast[2], 0.0008);
    // boom: the low punch and a chesty mid thud
    const [b0, b1, bd, bg, bdr] = v.boom;
    thump(x, sr, 0, j(b0), b1, bd, bg, bdr);
    noiseHit(x, sr, 0, 'lowpass', 480, 0.7, 0.02 + big * 0.04, 0.6 + big * 0.5, 0.001);
    // the action: ringing metal and clicks
    for (const [at, f, d, g] of v.mech) partials(x, sr, j(at, 0.05), [[j(f, 0.03), g, d]], 1);
    for (const [at, f, q, g] of v.clicks) click(x, sr, j(at, 0.05), j(f, 0.04), q, g);
    // grit: drive the front of the bang (rougher guns are driven harder)
    const front = Math.min(n, Math.floor(0.08 * sr)), gk = Math.tanh(v.grit);
    for (let i = 0; i < front; i++) x[i] = Math.tanh(x[i] * v.grit) / gk;
    // tail: the bang rolling back off the world, plus slaps off far walls
    const [tl, tlen, tg, slaps] = v.tail;
    const tail = new Float32Array(n);
    for (let i = 0; i < n; i++) { const t = i / sr; tail[i] = t < 0.012 ? 0 : rnd() * Math.exp(-(t - 0.012) / (tlen * 0.6)) * Math.min(1, (t - 0.012) / 0.025); }
    biquad(tail, 'lowpass', j(tl), 0.7, sr);
    for (let i = 0; i < n; i++) x[i] += tail[i] * tg;
    for (const [at, g] of slaps) noiseHit(x, sr, j(at, 0.12), 'lowpass', tl * 1.3, 0.7, 0.03 + big * 0.03, g, 0.004);
    matchLoud(x, sr, LOUD[type] || LOUD.rifle);
  });
}
function gunSound(id, silenced) {
  const real = silenced === !!WEAPONS[id].silenced && take(`gun_${id}`);
  if (real) return real;
  const key = `gun:${id}:${silenced ? 1 : 0}#${Math.floor(Math.random() * 3)}`;
  if (!cache.has(key)) cache.set(key, gunBuffer(WEAPONS[id], silenced));
  return cache.get(key);
}
// build a gun's sounds ahead of time (so the first shot doesn't stutter)
export function warmGun(id) {
  if (!ctx || !WEAPONS[id] || isHere(`gun_${id}`)) return;
  const w = WEAPONS[id];
  for (let v = 0; v < 3; v++) {
    const key = `gun:${id}:${w.silenced ? 1 : 0}#${v}`;
    if (!cache.has(key)) cache.set(key, gunBuffer(w, !!w.silenced));
  }
}

// opts: { pos (null for your own gun), silenced, occ (0..1 behind walls) }
export function playShot(weaponId, opts = {}) {
  if (!ctx) return;
  const w = WEAPONS[weaponId]; if (!w) return;
  const silenced = !!opts.silenced;
  const b = gunSound(weaponId, silenced);
  const loud = w.sound.gain;
  if (!opts.pos) {
    play(b, { gain: loud * 0.8, wet: 0.7, rate: 0.97 + Math.random() * 0.06, important: true });
    return;
  }
  const d = Math.hypot(opts.pos.x - L.x, opts.pos.z - L.z);
  play(b, { pos: opts.pos, gain: loud * 1.4, ref: silenced ? 2 : 4, roll: silenced ? 1.6 : 0.75, air: silenced ? 18 : 55, occ: opts.occ, wet: 0.8, rate: 0.97 + Math.random() * 0.06, important: true });
  // far-off shots roll back off the world a moment later
  if (!silenced && d > 22) {
    play(b, { pos: opts.pos, gain: loud * 0.8, ref: 6, roll: 0.5, lowpass: 450, occ: opts.occ, wet: 1.4, rate: 0.9, when: ctx.currentTime + 0.1 + d / 140 });
  }
}

// ---------- bullets hitting the world (v9.4): each surface has its own sound ----------
// stone (and concrete, brick, plaster), metal, wood, water, dirt (sand, gravel, grass) and snow; 4 variations each.
// Now and then a bullet glances off stone or metal and whines away (a ricochet).
function whine(x, sr, at, f0, f1, dur, gain) {
  const n0 = Math.floor(at * sr);
  let ph = 0;
  for (let i = 0; i < dur * sr && n0 + i < x.length; i++) {
    const t = i / sr, k = t / dur, f = f0 * Math.pow(f1 / f0, k) * (1 + 0.012 * Math.sin(t * 2 * Math.PI * 38));
    ph += 2 * Math.PI * f / sr;
    x[n0 + i] += Math.sin(ph) * gain * Math.min(1, t / 0.01) * Math.pow(1 - k, 1.6);
  }
}
const IMPACT = {
  stone: (x, sr) => { click(x, sr, 0, 3000, 1.5, 0.9, 0.006); noiseHit(x, sr, 0, 'bandpass', 1900, 1, 0.018, 1); thump(x, sr, 0, 260, 160, 0.02, 0.45); grains(x, sr, 0.01, 0.16, 26, 3000, 1.1, 0.9); },
  metal: (x, sr) => { click(x, sr, 0, 4200, 2, 0.8, 0.006); const f = 1500 + Math.random() * 900; partials(x, sr, 0, [[f, 0.55, 0.12], [f * 1.48, 0.38, 0.08], [f * 2.17, 0.24, 0.05], [f * 3.06, 0.12, 0.03]], 1); thump(x, sr, 0, 340, 200, 0.015, 0.25); },
  wood: (x, sr) => { thump(x, sr, 0, 330, 210, 0.03, 0.8, 1.5); partials(x, sr, 0, [[560 + Math.random() * 80, 0.35, 0.03], [1240, 0.18, 0.018]], 1); noiseHit(x, sr, 0, 'bandpass', 1300, 1.3, 0.015, 0.6); grains(x, sr, 0.008, 0.08, 14, 2200, 1.2, 0.6); },
  water: (x, sr) => { noiseHit(x, sr, 0, 'highpass', 2500, 0.7, 0.004, 0.6); thump(x, sr, 0, 520, 260, 0.025, 0.55); noiseHit(x, sr, 0.004, 'bandpass', 1500, 0.9, 0.05, 0.8, 0.004); grains(x, sr, 0.03, 0.25, 30, 4000, 1.2, 0.8); bubbles(x, sr, 0.02, 0.18, 8, 0.25); },
  dirt: (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 1100, 0.7, 0.03, 1, 0.002); thump(x, sr, 0, 180, 100, 0.03, 0.6); grains(x, sr, 0.01, 0.18, 40, 2600, 0.9, 1); },
  snow: (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 700, 0.7, 0.03, 0.9, 0.003); grains(x, sr, 0, 0.12, 60, 3600, 1.3, 1.1); thump(x, sr, 0, 150, 90, 0.025, 0.35); },
};
function impactBuffer(surface, rico) {
  const real = take(`imp_${IMPACT[surface] ? surface : 'stone'}${rico ? 'Rico' : ''}`);
  if (real) return real;
  const key = `imp:${surface}:${rico ? 1 : 0}#${Math.floor(Math.random() * 4)}`;
  if (!cache.has(key)) {
    cache.set(key, buf(rico ? 0.6 : surface === 'water' ? 0.34 : 0.26, (x, sr) => {
      (IMPACT[surface] || IMPACT.stone)(x, sr);
      if (rico) { const f = 2600 + Math.random() * 1400; whine(x, sr, 0.01, f, f * (0.55 + Math.random() * 0.15), 0.32 + Math.random() * 0.2, 0.5); }
      normalizeRms(x, 0.13);
    }));
  }
  return cache.get(key);
}
// a bullet stopping at pos. opts: { occ, near (your own shot: a bit louder) }
export function playImpact(surface, pos, opts = {}) {
  if (!ctx || !pos) return;
  const rico = (surface === 'stone' || surface === 'metal') && Math.random() < 0.12;
  play(impactBuffer(surface, rico), { pos, gain: opts.near ? 0.55 : 0.45, ref: 1.5, roll: 1.2, air: 30, occ: opts.occ, wet: 0.35, rate: 0.92 + Math.random() * 0.16 });
}

// how loud footsteps are on this map (1 = normal; the owner asked for quieter ones on some maps)
let stepVol = 1;
export function setStepVolume(k) { stepVol = k; }
// opts: { pos, surface, occ, walk } — no pos for your own feet
export function playStep(opts = {}) {
  if (!ctx) return;
  const b = stepBuffer(opts.surface || 'hard', false);
  if (!opts.pos) { play(b, { gain: 0.22 * stepVol, wet: 0.15, rate: 0.92 + Math.random() * 0.16 }); return; }
  play(b, { pos: opts.pos, gain: 1.1 * stepVol, ref: 1.5, roll: 1.5, air: 25, occ: opts.occ, wet: 0.3, rate: 0.92 + Math.random() * 0.16 });
}
export function playLand(opts = {}) {
  if (!ctx) return;
  const b = stepBuffer(opts.surface || 'hard', true);
  const k = (0.5 + (opts.hard || 0) * 0.5) * stepVol;
  if (!opts.pos) { play(b, { gain: 0.35 * k, wet: 0.2 }); return; }
  play(b, { pos: opts.pos, gain: 1.3 * k, ref: 1.5, roll: 1.3, air: 25, occ: opts.occ, wet: 0.35 });
}

// ---------- weapon handling, in time with the animations (vmclips.js has the times) ----------
// each returns a function that cancels whatever hasn't played yet
// Real guns sound different, so the AKs, the M4s and the pistols have their own magazines and actions (the Desert Eagle's
// heavy slide is the .45's in 'slideBack' / 'slideSlam', the Tec-9 has no slide); every other gun shares the common ones.
const AK = { magOut: 'mag_rifleAK_out', magSeat: 'mag_rifleAK_in', handlePull: 'action_ak_back', handleRelease: 'action_ak_release' };
const M4 = { magOut: 'mag_rifleM4_out', magSeat: 'mag_rifleM4_in', handlePull: 'action_m4_back', handleRelease: 'action_m4_release' };
const PMAG = { magOut: 'mag_pistol_out', magSeat: 'mag_pistol_in' }, PISTOL = { ...PMAG, slideBack: 'action_pistol_back', slideSlam: 'action_pistol_release' };
const OWN = { ak47: AK, galil: AK, m4a4: M4, m4a1s: M4, glock: PISTOL, usp: PISTOL, deagle: PMAG, tec9: PMAG };
const gunPart = (weaponId, name) => (OWN[weaponId] && OWN[weaponId][name] && take(OWN[weaponId][name])) || sound(name);
const clipSounds = (clip, dur, id) => (clip && clip.snd && ctx ? sequence(clip.snd.map(([t, name, gain]) => [t * dur, gunPart(id, name), name === 'magDrop' && !isHere('make_magDrop') ? { gain, lowpass: 3500 } : { gain }])) : () => {});
export function reloadSequence(weaponId, empty) {
  const w = WEAPONS[weaponId]; if (!w) return () => {};
  return clipSounds(vmClip(weaponId, w.reloadType === 'shell' ? 'shell' : empty ? 'empty' : 'tac'), w.reload, weaponId);
}
export function inspectSequence(weaponId, name) { const c = vmClip(weaponId, name || 'inspect'); return clipSounds(c, c && c.dur, weaponId); }
// working a bolt-action rifle after a shot
export function boltSequence(weaponId) {
  const w = WEAPONS[weaponId]; if (!w) return () => {};
  const I = w.interval;
  return sequence([[0.15 * I, 'boltLift', { gain: 0.55 }], [0.27 * I, 'boltBack', { gain: 0.55 }], [0.5 * I, 'boltForward', { gain: 0.55 }], [0.66 * I, 'boltLock', { gain: 0.65 }]]);
}
// the MAG-7's pump after a shot
export function pumpSequence(weaponId) {
  const w = WEAPONS[weaponId]; if (!w) return () => {};
  return sequence([[0.12, 'pumpBack', { gain: 0.6 }], [0.12 + w.interval * 0.7 * 0.55, 'pumpForward', { gain: 0.65 }]]);
}
// pulling a gun out
export function playEquip(weaponId) {
  if (!ctx) return;
  if (weaponId === 'spoon') { sequence([[0, 'rustle', { gain: 0.2 }], [0.16, 'spoonWall', { gain: 0.16 }]]); return; }
  const m = MECH[weaponId];
  if (weaponId) warmGun(weaponId);
  if (m === 'slide') sequence([[0, 'rustle', { gain: 0.15 }], [0.25, gunPart(weaponId, 'slideBack'), { gain: 0.35 }], [0.32, gunPart(weaponId, 'slideSlam'), { gain: 0.4 }]]);
  else if (m === 'bolt') sequence([[0, 'rustle', { gain: 0.2 }], [0.3, 'boltLock', { gain: 0.4 }]]);
  else if (m === 'pump') sequence([[0, 'rustle', { gain: 0.2 }], [0.3, 'pumpForward', { gain: 0.35 }]]);
  else if (m) sequence([[0, 'rustle', { gain: 0.2 }], [0.3, gunPart(weaponId, 'handleRelease'), { gain: 0.35 }]]);
  else sequence([[0, 'rustle', { gain: 0.25 }]]);
}
// the spoon. opts: { pos (null for your own), occ }
function spoonSound(name, opts, gain) {
  const o = opts || {};
  play(sound(name), o.pos ? { pos: o.pos, gain: gain * 1.6, ref: 1.5, roll: 1.3, air: 25, occ: o.occ, wet: 0.3, rate: 0.95 + Math.random() * 0.1 }
    : { gain, wet: 0.15, rate: 0.95 + Math.random() * 0.1 });
}
export function playSwing(opts) { spoonSound('swoosh', opts, 0.4); }
export function playSpoonHit(opts) { spoonSound('spoonHit', opts, 0.6); }
export function playSpoonWall(opts) { spoonSound('spoonWall', opts, 0.4); }
export function playDryFire() { play(sound('dry'), { gain: 0.5, wet: 0.2 }); }
export function playReload() { play(sound('magOut'), { gain: 0.4 }); }   // (kept for anything still calling it)
export function playBolt() { play(sound('boltBack'), { gain: 0.4 }); }

// ---------- feedback ----------
// your hit on someone: head (helmet = the helmet took it: a steel ring; no helmet: a dry crack) or body
export function playHit(head, helmet) { play(sound(head ? (helmet ? 'hitHelmet' : 'hitHead') : 'hitBody'), { gain: head ? 0.5 : 0.45, wet: 0.05, important: true }); }
export function playKill(head, helmet) { play(sound(head ? (helmet ? 'killHelmet' : 'killHead') : 'kill'), { gain: 0.55, wet: 0.1, important: true }); }
// ---------- the Backrooms monster ----------
const MON = {
  // a step: a hard metal tip on carpet, a rattle of its joints
  step: () => buf(0.5, (x, sr) => { click(x, sr, 0, 900, 3, 0.9, 0.02); thump(x, sr, 0, 120, 70, 0.06, 0.8); partials(x, sr, 0.01, [[640 + Math.random() * 200, 0.25, 0.12], [1730, 0.15, 0.08], [2950, 0.08, 0.05]], 1); for (let k = 0; k < 4; k++) click(x, sr, 0.06 + k * 0.035 + Math.random() * 0.02, 2600 + Math.random() * 1500, 6, 0.25); normalize(x, 0.8); }),
  // the scream when it sees you: a scraping metallic shriek bending down
  screech: () => buf(2.2, (x, sr) => {
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const t = i / sr, e = Math.min(1, t / 0.05) * Math.exp(-Math.max(0, t - 0.6) * 2.2);
      const f = 1180 - 520 * Math.min(1, t / 1.6) + 60 * Math.sin(t * 47);
      let v = 0; for (let h = 1; h < 9; h++) v += Math.sin(6.283 * f * h * t * (1 + h * 0.013)) / h;
      x[i] = Math.tanh(v * 2.4) * e * 0.5 + (Math.random() * 2 - 1) * e * 0.25;
    }
    biquad(x, 'bandpass', 1800, 0.6, sr);
    normalize(x, 0.9);
  }),
  // a fast clicking rattle while it runs
  rattle: () => buf(0.35, (x, sr) => { for (let k = 0; k < 9; k++) click(x, sr, k * 0.035, 1800 + Math.random() * 2600, 5, 0.4 + Math.random() * 0.4); normalize(x, 0.6); }),
  // caught: a deafening burst right in your face
  grab: () => buf(1.6, (x, sr) => {
    for (let i = 0; i < x.length; i++) {
      const t = i / sr, e = Math.exp(-t * 1.6);
      let v = 0; for (let h = 1; h < 12; h++) v += Math.sin(6.283 * (340 + 90 * Math.sin(t * 31)) * h * t) / h;
      x[i] = Math.tanh(v * 4) * e * 0.55 + (Math.random() * 2 - 1) * e * 0.45;
    }
    thump(x, sr, 0, 90, 40, 0.4, 1);
    normalize(x, 0.95);
  }),
};
// doors: a latch and a creak opening, a thud and a latch shutting, a handle rattled hard (it is coming through)
const DOOR = {
  open: () => buf(1.0, (x, sr) => {
    click(x, sr, 0, 2600, 5, 0.6); click(x, sr, 0.02, 1500, 4, 0.4);
    for (let i = 0; i < 0.7 * sr; i++) { const t = i / sr, f = 210 + 90 * Math.sin(t * 5) + 40 * t; x[Math.floor(0.08 * sr) + i] += Math.sign(Math.sin(6.283 * f * t)) * Math.sin(Math.PI * t / 0.7) * 0.12; }
    biquad(x, 'bandpass', 900, 1.5, sr); normalize(x, 0.6);
  }),
  // a deadbolt shot home (or drawn back): a short metal slide and a clack (Green Hills' front doors)
  bolt: () => buf(0.4, (x, sr) => { noiseHit(x, sr, 0, 'bandpass', 2600, 2, 0.06, 0.5, 0.01); click(x, sr, 0.07, 3200, 6, 0.8); partials(x, sr, 0.07, [[1850, 0.25, 0.05], [3900, 0.12, 0.03]], 1); thump(x, sr, 0.07, 180, 120, 0.03, 0.4); normalize(x, 0.7); }),
  shut: () => buf(0.7, (x, sr) => { thump(x, sr, 0, 110, 60, 0.12, 1); noiseHit(x, sr, 0, 'lowpass', 700, 0.7, 0.05, 0.6); click(x, sr, 0.03, 2200, 5, 0.5); normalize(x, 0.8); }),
  // a heavy kick against a shut door: a deep boom, the frame shaking
  kick: () => buf(0.9, (x, sr) => {
    thump(x, sr, 0, 75, 40, 0.2, 1); noiseHit(x, sr, 0, 'lowpass', 900, 0.8, 0.09, 0.9);
    click(x, sr, 0.005, 1700, 4, 0.5); for (let k = 0; k < 4; k++) click(x, sr, 0.06 + k * 0.05, 2400 + Math.random() * 800, 5, 0.3 - k * 0.05);
    normalize(x, 0.95);
  }),
  // the door giving way: wood splitting, the leaves crashing to the floor
  break: () => buf(1.6, (x, sr) => {
    thump(x, sr, 0, 70, 35, 0.25, 1);
    for (let k = 0; k < 14; k++) noiseHit(x, sr, Math.random() * 0.25, 'bandpass', 1200 + Math.random() * 2500, 2, 0.02 + Math.random() * 0.05, 0.6 + Math.random() * 0.4);
    thump(x, sr, 0.42, 95, 50, 0.16, 0.9); noiseHit(x, sr, 0.42, 'lowpass', 800, 0.7, 0.12, 0.8);
    thump(x, sr, 0.55, 110, 60, 0.12, 0.6);
    normalize(x, 0.95);
  }),
  rattle: () => buf(1.3, (x, sr) => {
    for (let k = 0; k < 7; k++) { const at = k * 0.13 + Math.random() * 0.04; click(x, sr, at, 1900 + Math.random() * 900, 4, 0.7); click(x, sr, at + 0.03, 1200, 3, 0.4); if (k % 3 === 0) thump(x, sr, at, 120, 80, 0.06, 0.6); }
    normalize(x, 0.75);
  }),
};
// the Backrooms: sparks, things taking people, and sounds that aren't really there
const BRS = {
  // Green Hills: the last 20 s of the day, a low rumble from the sky that keeps growing (rolling swells, a deep hum
  // under it), then the sun drops
  skyRumble: () => buf(21, (x, sr) => {
    let lp = 0, lp2 = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr, grow = Math.min(1, 0.12 + Math.pow(t / 20, 1.6) * 0.95) * (t > 20.2 ? Math.max(0, 1 - (t - 20.2) / 0.8) : 1);
      lp += ((Math.random() * 2 - 1) - lp) * 0.012; lp2 += (lp - lp2) * 0.02;
      const swell = 0.55 + 0.45 * Math.sin(t * 0.9 + Math.sin(t * 0.37) * 2.2) * Math.sin(t * 0.23 + 1.1);
      x[i] = (lp2 * 9 * swell + Math.sin(6.283 * (31 + 5 * Math.sin(t * 0.2)) * t) * 0.25 + Math.sin(6.283 * 46.5 * t) * 0.08) * grow;
    }
    normalize(x, 0.9);
  }),
  // one of them landing out of the sky: a heavy soft blow into the turf
  ghLand: () => buf(0.9, (x, sr) => { thump(x, sr, 0, 70, 38, 0.24, 1); noiseHit(x, sr, 0, 'lowpass', 600, 0.7, 0.12, 0.7); sweepNoise(x, sr, 0, 0.18, 2400, 400, 1, 0.25, 0.1); normalize(x, 0.85); }),
  // an electrical zap and crackle from a failing tube
  spark: () => buf(0.6, (x, sr) => {
    for (let k = 0; k < 6; k++) { const at = Math.random() * 0.35; noiseHit(x, sr, at, 'highpass', 2500 + Math.random() * 3000, 0.7, 0.01 + Math.random() * 0.03, 0.6 + Math.random() * 0.4); }
    for (let i = 0; i < 0.12 * sr; i++) { const t = i / sr; x[i] += Math.sign(Math.sin(6.283 * 120 * t)) * Math.exp(-t * 30) * 0.4; }
    normalize(x, 0.7);
  }),
  // something fast coming down out of the ceiling: a rush of air, a crunch, gone
  ceiling: () => buf(1.4, (x, sr) => { sweepNoise(x, sr, 0, 0.3, 1800, 300, 1.2, 1, 0.2); thump(x, sr, 0.22, 90, 45, 0.25, 1); noiseHit(x, sr, 0.22, 'lowpass', 1200, 0.7, 0.12, 0.8); sweepNoise(x, sr, 0.3, 0.6, 300, 1600, 1.2, 0.7, 0.3); normalize(x, 0.9); }),
  // round the corner: a thud against the wall and a scrape
  corner: () => buf(1.0, (x, sr) => { thump(x, sr, 0, 120, 55, 0.18, 1); noiseHit(x, sr, 0.01, 'bandpass', 900, 1, 0.25, 0.6, 0.01); sweepNoise(x, sr, 0.08, 0.4, 2400, 600, 2, 0.5, 0.25); normalize(x, 0.85); }),
  // a whisper (formant-filtered breath)
  whisper: () => buf(1.6, (x, sr) => {
    const n = x.length, a = new Float32Array(n), b = new Float32Array(n);
    for (let i = 0; i < n; i++) { a[i] = Math.random() * 2 - 1; b[i] = Math.random() * 2 - 1; }
    biquad(a, 'bandpass', 900 + Math.random() * 400, 4, sr); biquad(b, 'bandpass', 2400 + Math.random() * 600, 5, sr);
    for (let i = 0; i < n; i++) { const t = i / sr, syl = Math.max(0, Math.sin(t * (9 + Math.sin(t * 2) * 3))); x[i] = (a[i] + b[i] * 0.6) * syl * Math.sin(Math.PI * t / 1.6); }
    normalize(x, 0.5);
  }),
  // the thing in the ceiling spitting something back out: a wet hacking cough from up in the dark
  spit: () => buf(0.9, (x, sr) => {
    sweepNoise(x, sr, 0, 0.18, 400, 1400, 1.5, 0.8, 0.12);
    noiseHit(x, sr, 0.16, 'bandpass', 700, 1.4, 0.22, 0.9, 0.01);
    thump(x, sr, 0.17, 140, 70, 0.12, 0.6);
    noiseHit(x, sr, 0.42, 'lowpass', 500, 0.8, 0.2, 0.35);
    normalize(x, 0.8);
  }),
  // a rubber suit being torn open from the inside: stretching creaks, then ripping
  tear: () => buf(1.0, (x, sr) => {
    for (let k = 0; k < 5; k++) noiseHit(x, sr, k * 0.05, 'bandpass', 300 + k * 120, 3, 0.05, 0.35);
    sweepNoise(x, sr, 0.26, 0.22, 900, 4200, 1.6, 1, 0.08);
    for (let k = 0; k < 8; k++) noiseHit(x, sr, 0.28 + Math.random() * 0.25, 'highpass', 1800 + Math.random() * 2500, 0.8, 0.02 + Math.random() * 0.04, 0.5 + Math.random() * 0.4);
    thump(x, sr, 0.3, 110, 55, 0.12, 0.7);
    normalize(x, 0.85);
  }),
  // slow, wet breathing right behind you: a long inhale, a rattling exhale
  breath: () => buf(2.6, (x, sr) => {
    const n = x.length, a = new Float32Array(n);
    for (let i = 0; i < n; i++) a[i] = Math.random() * 2 - 1;
    biquad(a, 'bandpass', 650, 1.2, sr);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const inh = t < 1.1 ? Math.sin(Math.PI * t / 1.1) * 0.55 : 0;
      const exh = t > 1.3 && t < 2.5 ? Math.sin(Math.PI * (t - 1.3) / 1.2) * (1 + 0.5 * Math.sign(Math.sin(t * 2 * Math.PI * 38))) : 0;
      x[i] = a[i] * (inh + exh * 0.9);
    }
    normalize(x, 0.6);
  }),
  // your own heart: lub-dub
  heart: () => buf(0.5, (x, sr) => { thump(x, sr, 0, 62, 38, 0.11, 1); thump(x, sr, 0.17, 55, 34, 0.09, 0.7); normalize(x, 0.9); }),
  // something heavy and round hitting the carpet
  thud: () => buf(0.5, (x, sr) => { thump(x, sr, 0, 95, 50, 0.14, 1); noiseHit(x, sr, 0, 'lowpass', 600, 0.7, 0.06, 0.4); normalize(x, 0.8); }),
  // the tall one: a metal foot coming down on carpet over concrete
  clank: () => buf(0.45, (x, sr) => {
    thump(x, sr, 0, 120, 55, 0.08, 1); noiseHit(x, sr, 0, 'bandpass', 1700 + Math.random() * 500, 2.5, 0.035, 0.5);
    click(x, sr, 0.003, 820 + Math.random() * 260, 3, 0.7); click(x, sr, 0.012, 2300 + Math.random() * 900, 5, 0.35); click(x, sr, 0.05 + Math.random() * 0.03, 1500, 4, 0.2);
    normalize(x, 0.8);
  }),
  // the motor in its neck: a short rising whine that stops dead
  servo: () => buf(0.3, (x, sr) => {
    const n = Math.floor(0.16 * sr);
    for (let i = 0; i < n; i++) { const t = i / sr, f = 420 + 5200 * t; x[i] += (Math.sign(Math.sin(6.283 * f * t)) * 0.25 + Math.sin(6.283 * f * 2.01 * t) * 0.2) * Math.min(1, i / 200) * (i > n - 80 ? (n - i) / 80 : 1); }
    click(x, sr, 0.16, 1900, 4, 0.9); thump(x, sr, 0.16, 140, 80, 0.04, 0.5);
    normalize(x, 0.6);
  }),
  // a body slammed down by it: a deep heavy hit, its arm ringing
  slam: () => buf(0.9, (x, sr) => {
    thump(x, sr, 0, 78, 34, 0.3, 1); noiseHit(x, sr, 0, 'lowpass', 520, 0.7, 0.1, 0.9);
    click(x, sr, 0.004, 640, 3, 0.5); click(x, sr, 0.02, 1750 + Math.random() * 400, 5, 0.3);
    normalize(x, 0.95);
  }),
  // ---- the Courtyard's figure ----
  // its foot coming down: a soft heavy step, and a dry crackle like folded card
  figStep: () => buf(0.4, (x, sr) => {
    thump(x, sr, 0, 92 + Math.random() * 18, 46, 0.08, 0.9);
    noiseHit(x, sr, 0.004, 'bandpass', 2200 + Math.random() * 900, 1.6, 0.03, 0.22);
    for (let k = 0; k < 3; k++) click(x, sr, 0.01 + Math.random() * 0.05, 3000 + Math.random() * 2500, 6, 0.12);
    normalize(x, 0.7);
  }),
  // it has seen you: a long dry intake of air that rises, then its neck cracks round
  figSee: () => buf(1.1, (x, sr) => {
    sweepNoise(x, sr, 0, 0.42, 260, 3200, 2.2, 0.8, 0.5);
    click(x, sr, 0.43, 1400, 3, 1); click(x, sr, 0.45, 3600, 6, 0.6); thump(x, sr, 0.43, 160, 70, 0.06, 0.7);
    for (let i = Math.floor(0.45 * sr); i < x.length; i++) { const t = i / sr - 0.45; x[i] += (Math.sin(6.283 * 58 * t) + Math.sin(6.283 * 61.5 * t)) * 0.18 * Math.exp(-t * 4); }
    normalize(x, 0.95);
  }),
  // pulled apart: the suit tearing four times over, each with a heavy pop
  rip: () => buf(1.3, (x, sr) => {
    for (let k = 0; k < 4; k++) {
      const at = 0.02 + k * 0.07 + Math.random() * 0.02;
      sweepNoise(x, sr, at, 0.12, 800, 4600, 1.4, 0.9, 0.06);
      thump(x, sr, at + 0.05, 120, 50, 0.1, 0.8);
      for (let j = 0; j < 4; j++) noiseHit(x, sr, at + Math.random() * 0.15, 'highpass', 2000 + Math.random() * 2500, 0.8, 0.02, 0.4);
    }
    noiseHit(x, sr, 0.5, 'lowpass', 500, 0.7, 0.25, 0.35);
    normalize(x, 0.95);
  }),
  // ---- Level 1 (the garage) ----
  // the main breaker thrown: a heavy clack, then the tubes pinging on
  power: () => buf(1.8, (x, sr) => { thump(x, sr, 0, 150, 60, 0.12, 1); click(x, sr, 0, 900, 3, 0.9); for (let k = 0; k < 9; k++) click(x, sr, 0.25 + k * 0.13 + Math.random() * 0.06, 2400 + Math.random() * 2000, 9, 0.35); for (let i = Math.floor(0.2 * sr); i < x.length; i++) { const t = i / sr; x[i] += Math.sin(6.283 * 100 * t) * 0.12 * Math.min(1, (t - 0.2) * 2) * Math.max(0, 1 - (t - 1.2) / 0.6); } normalize(x, 0.8); }),
  // one click of the shutter's ratchet, and the slats rattling
  ratchet: () => buf(0.3, (x, sr) => { click(x, sr, 0, 1500 + Math.random() * 500, 5, 0.9); click(x, sr, 0.012, 3400, 8, 0.4); noiseHit(x, sr, 0.02, 'bandpass', 2600, 2, 0.12, 0.35); thump(x, sr, 0, 180, 110, 0.04, 0.4); normalize(x, 0.6); }),
  // the lift: doors rumbling shut, a clunk, the motor taking up the weight and climbing
  liftRide: () => buf(4.5, (x, sr) => {
    sweepNoise(x, sr, 0, 1.2, 500, 260, 1.5, 0.6, 0.6); thump(x, sr, 1.25, 110, 50, 0.2, 1); click(x, sr, 1.25, 700, 3, 0.6);
    for (let i = Math.floor(1.5 * sr); i < x.length; i++) { const t = i / sr - 1.5, e = Math.min(1, t / 0.5) * Math.min(1, (3 - t) / 0.8), f = 48 + 30 * Math.min(1, t / 1.2); x[i] += (Math.sin(6.283 * f * t) * 0.5 + Math.sin(6.283 * f * 2.02 * t) * 0.25 + Math.sign(Math.sin(6.283 * f * 6 * t)) * 0.05) * Math.max(0, e); }
    normalize(x, 0.85);
  }),
  // a drop of water landing
  drip: () => buf(0.35, (x, sr) => { const f = 900 + Math.random() * 900; for (let i = 0; i < 0.12 * sr; i++) { const t = i / sr; x[i] += Math.sin(6.283 * (f + 2600 * t) * t) * Math.exp(-t * 38) * 0.8; } click(x, sr, 0, 2600, 6, 0.3); normalize(x, 0.5); }),
  // re-forming as somebody else: a quiet run of clicks that slows and stops, a soft rubbery settling
  shiftSettle: () => buf(1.3, (x, sr) => { let at = 0; for (let k = 0; k < 14; k++) { click(x, sr, at, 900 + Math.random() * 900, 8, 0.5 * (1 - k / 16)); at += 0.04 + k * 0.009; } sweepNoise(x, sr, 0, 0.9, 900, 300, 2, 0.3, 0.3); normalize(x, 0.45); }),
  // ---- the take-over ("pulled inside"), one sound per stage ----
  // grab: a wet snap as the tendrils shoot out, the slap as they close round someone, a struggle in the rubber
  takeGrab: () => buf(0.9, (x, sr) => {
    sweepNoise(x, sr, 0, 0.18, 600, 2600, 1.6, 0.9, 0.12);
    for (let k = 0; k < 4; k++) { const at = 0.12 + k * 0.035; noiseHit(x, sr, at, 'bandpass', 900 + k * 300, 1.4, 0.03, 0.7); thump(x, sr, at, 160, 90, 0.05, 0.5); }
    for (let k = 0; k < 6; k++) noiseHit(x, sr, 0.3 + Math.random() * 0.5, 'bandpass', 380 + Math.random() * 300, 3, 0.05, 0.3);
    normalize(x, 0.9);
  }),
  // open: the suit splitting down the front (a long tearing creak of rubber), a deep wet breath out of the dark
  takeOpen: () => buf(1.1, (x, sr) => {
    for (let k = 0; k < 6; k++) noiseHit(x, sr, k * 0.04, 'bandpass', 260 + k * 90, 3, 0.05, 0.35);
    sweepNoise(x, sr, 0.15, 0.45, 700, 3600, 1.8, 0.9, 0.1);
    for (let k = 0; k < 10; k++) click(x, sr, 0.18 + Math.random() * 0.4, 600 + Math.random() * 1600, 6, 0.4);
    const a = new Float32Array(x.length); for (let i = 0; i < a.length; i++) a[i] = rnd(); biquad(a, 'bandpass', 420, 1.1, sr);
    for (let i = Math.floor(0.4 * sr); i < x.length; i++) { const t = i / sr - 0.4; x[i] += a[i] * Math.sin(Math.PI * Math.min(1, t / 0.65)) * 0.5; }
    thump(x, sr, 0.42, 70, 40, 0.3, 0.6);
    normalize(x, 0.85);
  }),
  // swallow: a deep pulling suction, gulps, the air going out of something
  takeSwallow: () => buf(1.0, (x, sr) => {
    sweepNoise(x, sr, 0, 0.8, 1400, 160, 2.2, 1, 0.35);
    for (const at of [0.08, 0.36, 0.6]) { thump(x, sr, at, 120, 45, 0.16, 1, 1.6); noiseHit(x, sr, at, 'lowpass', 420, 0.8, 0.09, 0.6); }
    bubbles(x, sr, 0.1, 0.8, 26, 0.4);
    normalize(x, 0.9);
  }),
  // close: the two halves clapping shut, a heavy wet slap and a squelch
  takeClose: () => buf(0.8, (x, sr) => {
    thump(x, sr, 0, 95, 42, 0.22, 1, 2); noiseHit(x, sr, 0, 'lowpass', 900, 0.8, 0.08, 0.9);
    click(x, sr, 0.004, 700, 3, 0.6); noiseHit(x, sr, 0.03, 'bandpass', 1500, 1.5, 0.05, 0.4);
    bubbles(x, sr, 0.12, 0.4, 10, 0.3); sweepNoise(x, sr, 0.15, 0.35, 900, 300, 2, 0.35, 0.2);
    normalize(x, 0.95);
  }),
  // re-form: settling into its new shape (rubber creaks, small joints clicking into place, a breath)
  takeForm: () => buf(0.9, (x, sr) => {
    let at = 0; for (let k = 0; k < 11; k++) { click(x, sr, at, 800 + Math.random() * 1100, 7, 0.55 * (1 - k / 13)); at += 0.03 + k * 0.008; }
    for (let k = 0; k < 4; k++) noiseHit(x, sr, 0.1 + k * 0.12, 'bandpass', 300 + Math.random() * 250, 3, 0.06, 0.35);
    sweepNoise(x, sr, 0.35, 0.5, 500, 300, 1.2, 0.3, 0.3);
    normalize(x, 0.6);
  }),
  // ---- the Courtyard ----
  // the lift coming up from the garage: the motor straining under the car, cables ticking past, slowing, a heavy stop
  liftArrive: () => buf(3.4, (x, sr) => {
    for (let i = 0; i < Math.floor(2.55 * sr); i++) {
      const t = i / sr, e = Math.min(1, t / 0.35) * Math.min(1, (2.55 - t) / 0.6), f = 52 + 10 * Math.sin(t * 0.9) - 8 * Math.max(0, t - 1.6);
      x[i] += (Math.sin(6.283 * f * t) * 0.45 + Math.sin(6.283 * f * 2.01 * t) * 0.22 + Math.sign(Math.sin(6.283 * f * 5 * t)) * 0.04) * e;
    }
    for (let k = 0; k < 11; k++) click(x, sr, 0.15 + k * 0.2 + Math.random() * 0.05, 600 + Math.random() * 400, 4, 0.25);
    sweepNoise(x, sr, 0, 2.5, 180, 120, 1.2, 0.25, 0.4);
    thump(x, sr, 2.55, 85, 40, 0.25, 1.2); click(x, sr, 2.55, 500, 3, 0.9); noiseHit(x, sr, 2.56, 'lowpass', 600, 0.7, 0.12, 0.6);
    normalize(x, 0.85);
  }),
  // its doors sliding apart: a long rumble on their runners, a knock as they stop
  liftDoors: () => buf(1.3, (x, sr) => { sweepNoise(x, sr, 0, 0.9, 380, 240, 1.6, 0.7, 0.7); for (let k = 0; k < 6; k++) click(x, sr, 0.05 + k * 0.14, 900 + Math.random() * 500, 5, 0.25); thump(x, sr, 0.92, 140, 80, 0.06, 0.7); click(x, sr, 0.92, 1200, 4, 0.5); normalize(x, 0.6); }),
  // a key picked up: brass on brass, a light jingle and a scrape
  keyPick: () => buf(0.5, (x, sr) => { partials(x, sr, 0, [[2900, 0.4, 0.12], [4400, 0.25, 0.08], [6100, 0.12, 0.05]], 1); partials(x, sr, 0.07, [[3300, 0.3, 0.1], [5200, 0.15, 0.06]], 1); noiseHit(x, sr, 0.01, 'bandpass', 3600, 1.4, 0.05, 0.25); normalize(x, 0.5); }),
  // a key into the trapdoor's lock: the scrape going in, a heavy click as it turns
  keyIn: () => buf(0.8, (x, sr) => { sweepNoise(x, sr, 0, 0.18, 2200, 3400, 2, 0.4, 0.3); click(x, sr, 0.26, 1500, 3, 0.9); thump(x, sr, 0.26, 180, 110, 0.05, 0.6); click(x, sr, 0.29, 2800, 6, 0.4); partials(x, sr, 0.27, [[1250, 0.2, 0.25]], 1); normalize(x, 0.75); }),
  // the last key: the bolts shoot back one after another, the old wood creaks as the trapdoor swings up, a thud
  trapOpen: () => buf(3.2, (x, sr) => {
    for (let k = 0; k < 4; k++) { thump(x, sr, k * 0.18, 140 - k * 10, 70, 0.08, 0.8); click(x, sr, k * 0.18, 900, 3, 0.6); }
    for (let i = Math.floor(0.9 * sr); i < Math.floor(2.3 * sr); i++) { const t = i / sr - 0.9, f = 70 + 40 * Math.sin(t * 3.1) + 20 * t; x[i] += Math.sign(Math.sin(6.283 * f * t)) * 0.18 * Math.sin(Math.PI * t / 1.4) * (0.7 + 0.3 * Math.sin(t * 37)); }
    thump(x, sr, 2.35, 70, 35, 0.3, 1.2); noiseHit(x, sr, 2.36, 'lowpass', 500, 0.7, 0.2, 0.6);
    normalize(x, 0.85);
  }),
  // ---- the fuses and the crank ----
  // a fuse picked up: a light ceramic clink and a scrape of card
  fusePick: () => buf(0.35, (x, sr) => { partials(x, sr, 0, [[2300, 0.4, 0.05], [3900, 0.25, 0.03]], 1); noiseHit(x, sr, 0.01, 'bandpass', 2600, 1.2, 0.03, 0.3); normalize(x, 0.5); }),
  // a fuse pushed into its slot: a firm click as the clips take it, a lamp relay ticking over
  fuseIn: () => buf(0.6, (x, sr) => { click(x, sr, 0, 1700, 4, 0.9); thump(x, sr, 0, 210, 140, 0.03, 0.5); click(x, sr, 0.03, 3100, 8, 0.4); click(x, sr, 0.22, 2400, 10, 0.35); for (let i = Math.floor(0.22 * sr); i < Math.floor(0.42 * sr); i++) { const t = i / sr - 0.22; x[i] += Math.sin(6.283 * 100 * t) * 0.08 * Math.exp(-t * 12); } normalize(x, 0.7); }),
  // the box with no fuse in your hand: an empty slot's dull clack
  fuseEmpty: () => buf(0.25, (x, sr) => { click(x, sr, 0, 900, 3, 0.7); thump(x, sr, 0, 180, 120, 0.03, 0.4); normalize(x, 0.45); }),
  // a mistake at the crank: the pawl slipping, the shutter dropping back a notch with a loud metal clank
  crankSlip: () => buf(1.0, (x, sr) => {
    for (let k = 0; k < 5; k++) click(x, sr, k * 0.025, 1300 + Math.random() * 400, 5, 0.6);
    thump(x, sr, 0.13, 140, 70, 0.12, 1, 2); partials(x, sr, 0.13, [[380, 0.5, 0.35], [940, 0.3, 0.25], [1720, 0.2, 0.15], [2650, 0.1, 0.1]], 1);
    noiseHit(x, sr, 0.13, 'bandpass', 2200, 1, 0.08, 0.5);
    normalize(x, 0.95);
  }),
  // three knocks on the other side of a wall
  knock: () => buf(1.3, (x, sr) => { for (const at of [0, 0.32, 0.64]) { thump(x, sr, at, 170, 110, 0.07, 1); noiseHit(x, sr, at, 'lowpass', 700, 0.7, 0.03, 0.5); } normalize(x, 0.7); }),
};
// ---------- the Poolrooms ----------
const POOLS = {
  // a pressure plate going down (or up): a dull stone clunk
  clunk: () => buf(0.5, (x, sr) => { thump(x, sr, 0, 140, 70, 0.08, 1, 1.5); noiseHit(x, sr, 0, 'lowpass', 600, 0.7, 0.03, 0.6); click(x, sr, 0, 1500, 2, 0.3); normalize(x, 0.8); }),
  // a tiled bridge rising out of (or sinking into) the water: a deep stone grind, water pouring off it
  grind: () => buf(1.6, (x, sr) => {
    for (let i = 0; i < x.length; i++) { const t = i / sr, e = Math.min(1, t / 0.15) * Math.min(1, (1.5 - t) / 0.3); x[i] += rnd() * 0.25 * Math.max(0, e) * (0.6 + 0.4 * Math.sin(t * 37)); }
    biquad(x, 'lowpass', 240, 1.2, sr);
    thump(x, sr, 0, 70, 50, 0.4, 0.5); sweepNoise(x, sr, 0.2, 1.3, 1600, 900, 0.8, 0.35, 0.5); bubbles(x, sr, 0.3, 1.1, 14, 0.25);
    normalize(x, 0.8);
  }),
  // turning a big brass valve: a stiff metal squeak and the ratchet inside
  squeak: () => buf(0.7, (x, sr) => {
    const f = 900 + Math.random() * 400;
    for (let i = 0; i < 0.5 * sr; i++) { const t = i / sr, e = Math.sin(Math.PI * t / 0.5); x[i] += Math.sin(6.283 * (f + 180 * Math.sin(t * 23)) * t) * 0.25 * e * (0.7 + 0.3 * Math.sin(t * 90)); }
    for (let k = 0; k < 4; k++) click(x, sr, 0.05 + k * 0.13, 2200, 4, 0.35);
    normalize(x, 0.5);
  }),
  // the valve reaching its end: a clank down the pipe, and water gurgling through
  clank: () => buf(1.8, (x, sr) => { thump(x, sr, 0, 160, 90, 0.06, 0.8); partials(x, sr, 0, [[420, 0.3, 0.4], [1130, 0.15, 0.25], [2010, 0.08, 0.15]], 1); bubbles(x, sr, 0.2, 1.4, 34, 0.6); sweepNoise(x, sr, 0.2, 1.4, 300, 700, 2, 0.4, 0.5); normalize(x, 0.7); }),
  // a pipe gurgling (hot water on its way)
  gurgle: () => buf(1.6, (x, sr) => { bubbles(x, sr, 0, 1.4, 40, 0.8); sweepNoise(x, sr, 0, 1.5, 250, 600, 2.5, 0.45, 0.5); normalize(x, 0.55); }),
  // steam: a soft hiss off hot water
  hiss: () => buf(2.4, (x, sr) => { for (let i = 0; i < x.length; i++) { const t = i / sr; x[i] = rnd() * Math.min(1, t / 0.6, (2.4 - t) / 0.6) * (0.8 + 0.2 * Math.sin(t * 3.1)); } biquad(x, 'highpass', 2600, 0.7, sr); biquad(x, 'lowpass', 7000, 0.7, sr); normalize(x, 0.3); }),
  // the drain wheel won't turn: it rattles against its catch
  rattle: () => buf(0.5, (x, sr) => { for (let k = 0; k < 5; k++) { click(x, sr, k * 0.06, 1400 + Math.random() * 800, 3, 0.6); thump(x, sr, k * 0.06, 220, 160, 0.02, 0.3); } normalize(x, 0.6); }),
  // the catch dropping away: a heavy brass clunk
  unlock: () => buf(0.9, (x, sr) => { thump(x, sr, 0, 120, 60, 0.15, 1, 2); partials(x, sr, 0, [[310, 0.4, 0.5], [780, 0.25, 0.3], [1490, 0.12, 0.2]], 1); click(x, sr, 0, 1800, 2, 0.4); normalize(x, 0.85); }),
  // the plug opening: ten seconds of rushing water swirling away, and a deep gurgle at the end
  drain: () => buf(11, (x, sr) => {
    for (let i = 0; i < x.length; i++) { const t = i / sr, e = Math.min(1, t / 1.2) * Math.min(1, Math.max(0, (10.5 - t) / 2.5)); x[i] = rnd() * e * (0.7 + 0.3 * Math.sin(t * 2.3)); }
    biquad(x, 'lowpass', 900, 0.8, sr);
    thump(x, sr, 0, 60, 40, 1.2, 0.6); bubbles(x, sr, 0.5, 9.5, 220, 0.5); bubbles(x, sr, 8.5, 2.2, 60, 0.9);
    normalize(x, 0.85);
  }),
  // into a slide: a rising whoosh
  whoosh: () => buf(0.8, (x, sr) => { sweepNoise(x, sr, 0, 0.7, 400, 2800, 1.2, 1, 0.6); thump(x, sr, 0, 90, 60, 0.12, 0.4); normalize(x, 0.7); }),
  // rushing water all the way down the tube (about five seconds)
  rush: () => buf(5.4, (x, sr) => {
    for (let i = 0; i < x.length; i++) { const t = i / sr, e = Math.min(1, t / 0.3) * Math.min(1, (5.4 - t) / 0.4); x[i] = rnd() * e * (0.75 + 0.25 * Math.sin(t * 7.3) * Math.sin(t * 2.1)); }
    biquad(x, 'bandpass', 1300, 0.5, sr); bubbles(x, sr, 0, 5.2, 120, 0.4);
    normalize(x, 0.7);
  }),
  // a body (or a floatie) hitting water: a big splash
  splash: () => buf(1.3, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 900, 0.7, 0.12, 1, 0.005); noiseHit(x, sr, 0.02, 'bandpass', 2400, 0.8, 0.15, 0.8, 0.01); grains(x, sr, 0.08, 0.9, 70, 3800, 1.2, 0.8); bubbles(x, sr, 0.1, 0.9, 30, 0.4); thump(x, sr, 0, 90, 55, 0.1, 0.6); normalize(x, 0.9); }),
  // a swimming stroke: hands through the water, a little slosh
  stroke: () => buf(0.7, (x, sr) => { sweepNoise(x, sr, 0, 0.45, 700, 1500, 1.2, 0.7, 0.5); grains(x, sr, 0.1, 0.45, 22, 3200, 1.2, 0.5); bubbles(x, sr, 0.15, 0.4, 8, 0.3); normalize(x, 0.5); }),
  // a floatie: a rubbery squeak, or a hollow thump when it hits something
  rubber: () => buf(0.35, (x, sr) => { const f = 700 + Math.random() * 500; for (let i = 0; i < 0.22 * sr; i++) { const t = i / sr; x[i] += Math.sin(6.283 * (f + 900 * t) * t) * Math.exp(-t * 14) * 0.6; } thump(x, sr, 0, 180, 120, 0.05, 0.5); normalize(x, 0.6); }),
  bonk: () => buf(0.4, (x, sr) => { thump(x, sr, 0, 210, 140, 0.07, 1); noiseHit(x, sr, 0, 'bandpass', 700, 1, 0.03, 0.4); normalize(x, 0.7); }),
};
export function playPool(kind, pos = null, occ = 0, gain = 1, rate = 1) {
  if (!ctx || !POOLS[kind]) return;
  const key = `pool:${kind}#${Math.floor(Math.random() * 2)}`;
  play(take(`pool_${kind}`) || made(key, POOLS[kind]), { pos, gain, rate, ref: pos ? 3 : 1, roll: 0.9, air: 50, occ, wet: 0.55, important: kind === 'drain' || kind === 'rush' || kind === 'whoosh' });
}

// ---------- signals: countdowns, GO, a whistle, a horn (Deathrun, Blend In, drones, carts) ----------
const CUES = {
  // a referee's whistle: someone is out
  whistle: () => buf(0.55, (x, sr) => { for (let i = 0; i < x.length; i++) { const t = i / sr, e = Math.min(1, t / 0.02) * Math.min(1, (0.5 - t) / 0.06); x[i] = Math.max(0, e) * Math.sin(6.283 * 2950 * t + Math.sin(6.283 * 32 * t) * 3) * (0.75 + 0.25 * Math.sin(6.283 * 32 * t)); } noiseHit(x, sr, 0, 'bandpass', 3000, 2, 0.4, 0.15, 0.02); normalize(x, 0.5); }),
  // a two-note air horn
  horn: () => buf(1.3, (x, sr) => { for (let i = 0; i < x.length; i++) { const t = i / sr, f = t < 0.45 ? 466 : 622, e = Math.min(1, t / 0.03) * (t < 1.15 ? 1 : Math.max(0, (1.3 - t) / 0.15)) * (Math.abs(t - 0.45) < 0.03 ? 0.5 : 1); let v = 0; for (let h = 1; h < 7; h++) v += Math.sign(Math.sin(6.283 * f * h * t)) / (h * h); x[i] = v * e * 0.4; } biquad(x, 'lowpass', 2400, 0.7, sr); normalize(x, 0.6); }),
  // riding along with a bullet in slow motion (highlights): a deep rush of air that swells until it hits (2 s; the rate stretches it)
  fly: () => buf(2, (x, sr) => {
    for (let i = 0; i < x.length; i++) x[i] = rnd();
    biquad(x, 'bandpass', 420, 0.7, sr); normalize(x, 0.6);
    let ph = 0;
    for (let i = 0; i < x.length; i++) { const t = i / sr, k = t / 2; ph += 6.283 * (38 + 34 * k * k) / sr; x[i] = (x[i] * (0.25 + 0.75 * k * k) + Math.sin(ph) * 0.5 * (0.4 + 0.6 * k)) * Math.min(1, t / 0.12) * Math.min(1, (2 - t) / 0.05); }
    normalize(x, 0.7);
  }),
  // the countdown: three blips and a higher one for GO
  count: () => buf(0.18, (x, sr) => { partials(x, sr, 0, [[880, 0.6, 0.07], [1760, 0.15, 0.04]], 1); normalize(x, 0.5); }),
  go: () => buf(0.5, (x, sr) => { partials(x, sr, 0, [[1320, 0.6, 0.16], [2640, 0.2, 0.08]], 1); partials(x, sr, 0.08, [[1760, 0.5, 0.2]], 1); normalize(x, 0.55); }),
};
export function playCue(kind, pos = null, gain = 1, rate = 1) {
  if (!ctx || !CUES[kind]) return;
  const key = `cue:${kind}`;
  if (!cache.has(key)) cache.set(key, CUES[kind]());
  play(cache.get(key), { pos, gain, rate, ref: pos ? 3 : 1, roll: 0.9, air: 50, wet: pos ? 0.5 : 0.15, important: true });
}

// ---------- FPV drones ----------
// The motors: one second of four slightly different whines (whole numbers of cycles, so it loops without a click),
// sped up and down with the throttle; prop wash and wind are noise loops whose loudness follows the speed.
const loopNoise = (seconds, fill) => buf(seconds, (x, sr) => {
  fill(x, sr);
  const f = Math.floor(0.08 * sr);      // fade the end into the start
  for (let i = 0; i < f; i++) { const k = i / f; x[x.length - f + i] = x[x.length - f + i] * (1 - k) + x[i] * k; }
});
let droneBufs = null;
function droneBuffers() {
  if (droneBufs) return droneBufs;
  const motor = buf(1, (x, sr) => {
    const fs = [180, 183, 177, 186];
    for (let i = 0; i < x.length; i++) {
      const t = i / sr;
      let v = 0;
      for (let m = 0; m < 4; m++) for (let h = 1; h <= 9; h++) v += Math.sin(6.2831853 * fs[m] * h * t + h * 1.3 + m) / (h * (h > 2 ? 1.4 : 1));
      x[i] = v * 0.05;
    }
  });
  const wash = loopNoise(2, (x, sr) => { for (let i = 0; i < x.length; i++) x[i] = rnd(); biquad(x, 'bandpass', 900, 0.6, sr); normalize(x, 0.5); });
  const wind = loopNoise(3, (x, sr) => { for (let i = 0; i < x.length; i++) x[i] = rnd(); biquad(x, 'lowpass', 500, 0.7, sr); biquad(x, 'lowpass', 900, 0.5, sr); normalize(x, 0.7); });
  droneBufs = { motor, wash, wind };
  return droneBufs;
}
// a drone's own sound. pos: null for yours (in your head), else it is placed in the world.
// .set(throttle 0…1, speed m/s, pos) every frame; .stop() when it goes.
export function droneVoice(pos = null) {
  if (!ctx) return null;
  const B = droneBuffers(), t0 = ctx.currentTime;
  const mk = (b, rate) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.playbackRate.value = rate; return s; };
  const motor = mk(B.motor, 0.6), wash = mk(B.wash, 1), wind = pos ? null : mk(B.wind, 1);
  const gm = ctx.createGain(), gw = ctx.createGain(), gwi = ctx.createGain();
  gm.gain.value = 0; gw.gain.value = 0; gwi.gain.value = 0;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = pos ? 5000 : 9000;
  motor.connect(gm); wash.connect(gw); gm.connect(lp); gw.connect(lp);
  let out = lp, pan = null;
  if (pos) {
    pan = ctx.createPanner();
    pan.panningModel = isTouch ? 'equalpower' : 'HRTF'; pan.distanceModel = 'inverse';
    pan.refDistance = 2.5; pan.rolloffFactor = 1.1; pan.maxDistance = 400;
    lp.connect(pan); out = pan;
  }
  out.connect(master);
  if (wind) { wind.connect(gwi); gwi.connect(master); wind.start(t0); }
  motor.start(t0, Math.random()); wash.start(t0, Math.random());
  let alive = true;
  return {
    set(f, speed, p) {
      if (!alive) return;
      const t = ctx.currentTime, on = f > 0.005;
      motor.playbackRate.setTargetAtTime(0.5 + f * 1.55 + Math.min(0.25, speed / 120), t, 0.03);
      gm.gain.setTargetAtTime(on ? (pos ? 0.9 : 0.16) * (0.35 + f * 0.9) : 0, t, 0.06);
      gw.gain.setTargetAtTime(on ? (pos ? 0.35 : 0.05) * (0.2 + f) : 0, t, 0.08);
      if (wind) { gwi.gain.setTargetAtTime(Math.min(0.5, (speed / 32) ** 2 * 0.5), t, 0.1); wind.playbackRate.setTargetAtTime(0.7 + Math.min(1, speed / 35), t, 0.1); }
      if (pan && p) {
        if (pan.positionX) { pan.positionX.setTargetAtTime(p.x, t, 0.04); pan.positionY.setTargetAtTime(p.y, t, 0.04); pan.positionZ.setTargetAtTime(p.z, t, 0.04); }
        else pan.setPosition(p.x, p.y, p.z);
      }
    },
    stop() {
      if (!alive) return;
      alive = false;
      const t = ctx.currentTime;
      for (const g of [gm, gw, gwi]) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, 0.05); }
      for (const s of [motor, wash, wind]) if (s) { try { s.stop(t + 0.3); } catch (e) { /* stopped */ } }
    },
  };
}
const DRS = {
  // a crash: carbon and plastic cracking, a thump, props clattering to a stop
  crash: () => buf(1.1, (x, sr) => { noiseHit(x, sr, 0, 'highpass', 1800, 0.7, 0.02, 1, 0.0005); thump(x, sr, 0, 160, 60, 0.12, 0.9, 2); for (let k = 0; k < 9; k++) click(x, sr, 0.03 + k * 0.045 + Math.random() * 0.02, 2500 + Math.random() * 2000, 3, 0.5 * Math.exp(-k * 0.3)); grains(x, sr, 0.02, 0.5, 30, 3200, 1.5, 0.5); normalize(x, 0.9); }),
  bump: () => buf(0.25, (x, sr) => { click(x, sr, 0, 2600, 2, 0.8); thump(x, sr, 0, 220, 120, 0.04, 0.5); normalize(x, 0.6); }),
  gate: () => buf(0.35, (x, sr) => { partials(x, sr, 0, [[1568, 0.6, 0.12], [2349, 0.35, 0.09], [3136, 0.15, 0.05]], 1); normalize(x, 0.5); }),
  lap: () => buf(0.8, (x, sr) => { partials(x, sr, 0, [[1047, 0.6, 0.18], [2093, 0.2, 0.1]], 1); partials(x, sr, 0.14, [[1568, 0.6, 0.3], [3136, 0.2, 0.12]], 1); normalize(x, 0.55); }),
  finish: () => buf(1.4, (x, sr) => { [1047, 1319, 1568, 2093].forEach((f, k) => partials(x, sr, k * 0.12, [[f, 0.55, 0.5], [f * 2, 0.15, 0.2]], 1)); normalize(x, 0.6); }),
  static: () => buf(0.6, (x, sr) => { for (let i = 0; i < x.length; i++) x[i] = rnd() * Math.min(1, (x.length - i) / (0.2 * sr)); biquad(x, 'highpass', 1200, 0.7, sr); normalize(x, 0.25); }),
  // Laser drones: the shot (a bright chirp falling fast, a little zap of noise at the start) ...
  laser: () => buf(0.5, (x, sr) => {
    let ph = 0, ph2 = 0;
    for (let i = 0; i < x.length; i++) {
      const t = i / sr, f = 2900 * Math.exp(-t * 11) + 420, e = Math.exp(-t * 6.5) * Math.min(1, t / 0.002);
      ph += 2 * Math.PI * f / sr; ph2 += 2 * Math.PI * f * 1.503 / sr;
      x[i] = (Math.sin(ph) * 0.7 + Math.sin(ph2) * 0.25 + Math.sign(Math.sin(ph * 0.5)) * 0.12) * e;
    }
    noiseHit(x, sr, 0, 'highpass', 3500, 0.7, 0.03, 0.4);
    normalize(x, 0.55);
  }),
  // ... a drone blowing up (a deep boom, a crack, burning bits crackling) ...
  boom: () => buf(1.8, (x, sr) => {
    thump(x, sr, 0, 90, 32, 0.6, 1.4, 2.2); noiseHit(x, sr, 0, 'lowpass', 900, 0.6, 0.5, 1.1, 0.002); noiseHit(x, sr, 0, 'highpass', 2200, 0.7, 0.06, 0.7);
    grains(x, sr, 0.05, 1.4, 70, 2800, 1.2, 0.35); for (let k = 0; k < 6; k++) click(x, sr, 0.08 + Math.random() * 0.6, 1800 + Math.random() * 2500, 3, 0.3);
    normalize(x, 0.95);
  }),
  // ... and the shot being ready again (a soft rising blip)
  ready: () => buf(0.16, (x, sr) => { partials(x, sr, 0, [[1320, 0.35, 0.06]], 1); partials(x, sr, 0.06, [[1980, 0.35, 0.08]], 1); normalize(x, 0.32); }),
};
// Green Hills' golf carts (ghcartview.js): a small petrol engine putt-putting, quicker with the speed and the pedal.
// positional = someone else's cart (heard from where it is); false = the one I sit in
export function cartVoice(positional = true) {
  if (!ctx) return null;
  const t0 = ctx.currentTime;
  const osc = ctx.createOscillator(), sub = ctx.createOscillator(), lfo = ctx.createOscillator();
  osc.type = 'sawtooth'; osc.frequency.value = 38; sub.type = 'square'; sub.frequency.value = 19; lfo.type = 'square'; lfo.frequency.value = 9;
  const am = ctx.createGain(), lfoG = ctx.createGain(), gsub = ctx.createGain(), out = ctx.createGain();
  am.gain.value = 0.5; lfoG.gain.value = 0.42; gsub.gain.value = 0.5; out.gain.value = 0;
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 2;
  lfo.connect(lfoG); lfoG.connect(am.gain);
  osc.connect(am); sub.connect(gsub); gsub.connect(am); am.connect(lp); lp.connect(out);
  let pan = null;
  if (positional) {
    pan = ctx.createPanner();
    pan.panningModel = isTouch ? 'equalpower' : 'HRTF'; pan.distanceModel = 'inverse';
    pan.refDistance = 3; pan.rolloffFactor = 1.2; pan.maxDistance = 200;
    out.connect(pan); pan.connect(master);
  } else out.connect(master);
  for (const o of [osc, sub, lfo]) o.start(t0);
  let alive = true;
  return {
    set(speed, pedal, p) {
      if (!alive) return;
      const t = ctx.currentTime, f = 34 + speed * 52 + pedal * 10;
      osc.frequency.setTargetAtTime(f, t, 0.08); sub.frequency.setTargetAtTime(f / 2, t, 0.08); lfo.frequency.setTargetAtTime(f / 4.2, t, 0.08);
      lp.frequency.setTargetAtTime(300 + speed * 700 + pedal * 350, t, 0.08);
      out.gain.setTargetAtTime((positional ? 0.5 : 0.1) * (0.5 + 0.3 * pedal + 0.35 * speed), t, 0.1);
      if (pan && p) {
        if (pan.positionX) { pan.positionX.setTargetAtTime(p.x, t, 0.04); pan.positionY.setTargetAtTime(p.y, t, 0.04); pan.positionZ.setTargetAtTime(p.z, t, 0.04); }
        else pan.setPosition(p.x, p.y, p.z);
      }
    },
    stop() {
      if (!alive) return;
      alive = false;
      const t = ctx.currentTime;
      out.gain.cancelScheduledValues(t); out.gain.setTargetAtTime(0, t, 0.08);
      for (const o of [osc, sub, lfo]) { try { o.stop(t + 0.4); } catch (e) { /* stopped */ } }
    },
  };
}

export function playDrone(kind, pos = null, gain = 1) {
  if (!ctx || !DRS[kind]) return;
  const key = `fpv:${kind}`;
  play(take(`dr_${kind}`) || made(key, DRS[kind]), { pos, gain, ref: pos ? 3 : 1, roll: 1, air: 60, wet: pos ? 0.4 : 0.05, important: kind !== 'bump', rate: kind === 'crash' || kind === 'bump' || kind === 'laser' || kind === 'boom' ? 0.92 + Math.random() * 0.16 : 1 });
}

// ---------- Deathrun ----------
// every trap's sound, made here like the rest. A trap's sound plays where the trap is (you hear the ones near you).
const loud = (x, sr, at, dur, f, q, gain, fade = 0.2) => {      // a held noise band (motors, wind, water)
  const n0 = Math.floor(at * sr), n = Math.floor(dur * sr), tmp = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / sr; tmp[i] = rnd() * Math.min(1, t / 0.05) * Math.min(1, (dur - t) / fade); }
  biquad(tmp, 'bandpass', f, q, sr);
  for (let i = 0; i < n && n0 + i < x.length; i++) x[n0 + i] += tmp[i] * gain;
};
const hum = (x, sr, at, dur, f, gain, wob = 0, harm = 6) => {      // a held buzzing tone (saws, motors, lasers)
  const n0 = Math.floor(at * sr), n = Math.floor(dur * sr);
  let ph = 0;
  for (let i = 0; i < n && n0 + i < x.length; i++) {
    const t = i / sr, e = Math.min(1, t / 0.06) * Math.min(1, (dur - t) / 0.15);
    ph += 2 * Math.PI * f * (1 + wob * Math.sin(t * 23)) / sr;
    let v = 0; for (let h = 1; h <= harm; h++) v += Math.sin(ph * h) / h;
    x[n0 + i] += v * e * gain;
  }
};
const RUNS = {
  // the warning: three quick relay clicks in 0.3 s
  click: () => buf(0.36, (x, sr) => { for (let k = 0; k < 3; k++) { click(x, sr, k * 0.1, 3200, 4, 0.7); click(x, sr, k * 0.1 + 0.004, 1400, 3, 0.4); } normalize(x, 0.6); }),
  button: () => buf(0.3, (x, sr) => { thump(x, sr, 0, 240, 120, 0.05, 0.8); click(x, sr, 0, 2400, 3, 0.6); click(x, sr, 0.09, 1800, 3, 0.3); normalize(x, 0.6); }),
  gate: () => buf(1.4, (x, sr) => { sweepNoise(x, sr, 0, 1.1, 300, 700, 2, 0.8, 0.6); hum(x, sr, 0, 1.0, 55, 0.2, 0.02); thump(x, sr, 1.05, 120, 60, 0.12, 0.9); click(x, sr, 1.05, 1500, 3, 0.4); normalize(x, 0.7); }),
  // the trapdoor: a latch, two hinged panels swinging down, a clang
  clank: () => buf(1.2, (x, sr) => { click(x, sr, 0, 2200, 3, 0.9); thump(x, sr, 0.02, 160, 70, 0.15, 0.9); partials(x, sr, 0.18, [[310, 0.4, 0.4], [780, 0.25, 0.25], [1530, 0.12, 0.15]], 1); noiseHit(x, sr, 0.18, 'lowpass', 900, 0.7, 0.05, 0.5); normalize(x, 0.8); }),
  spikes: () => buf(0.7, (x, sr) => { sweepNoise(x, sr, 0, 0.18, 1500, 5200, 1.5, 1, 0.12); for (let k = 0; k < 6; k++) click(x, sr, 0.02 + k * 0.012, 3800 + k * 200, 6, 0.5); partials(x, sr, 0.05, [[2100, 0.2, 0.25], [3300, 0.12, 0.18]], 1); normalize(x, 0.75); }),
  // the press: a hydraulic hiss, then a huge slam
  press: () => buf(2.0, (x, sr) => { noiseHit(x, sr, 0, 'highpass', 2600, 0.7, 0.2, 0.5, 0.05); thump(x, sr, 0.48, 70, 32, 0.4, 1.4, 2.5); noiseHit(x, sr, 0.48, 'lowpass', 600, 0.7, 0.12, 1); partials(x, sr, 0.48, [[140, 0.4, 0.6], [397, 0.2, 0.4]], 1); sweepNoise(x, sr, 1.5, 0.45, 2000, 900, 1, 0.25, 0.3); normalize(x, 0.95); }),
  // closing walls / stone doors: a heavy grind
  grind: () => buf(2.6, (x, sr) => { loud(x, sr, 0, 2.5, 180, 0.9, 1.2, 0.5); grains(x, sr, 0, 2.4, 260, 900, 0.8, 0.6); hum(x, sr, 0, 2.5, 48, 0.25, 0.05); thump(x, sr, 0.8, 90, 45, 0.25, 0.7); normalize(x, 0.8); }),
  whoosh: () => buf(0.7, (x, sr) => { sweepNoise(x, sr, 0, 0.6, 250, 900, 1.1, 1, 0.35); normalize(x, 0.6); }),
  spin: () => buf(4.8, (x, sr) => { hum(x, sr, 0, 4.7, 90, 0.4, 0.01, 8); loud(x, sr, 0, 4.7, 700, 1.2, 0.35); normalize(x, 0.5); }),
  roll: () => buf(3.2, (x, sr) => { thump(x, sr, 0, 90, 40, 0.3, 1.2, 2); loud(x, sr, 0.3, 2.8, 120, 0.8, 1.4, 0.6); grains(x, sr, 0.3, 2.8, 300, 600, 0.7, 0.5); normalize(x, 0.9); }),
  fire: () => buf(1.3, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 1200, 0.6, 0.05, 1, 0.01); loud(x, sr, 0, 1.2, 500, 0.5, 1.2, 0.2); grains(x, sr, 0, 1.1, 120, 2600, 1, 0.5); normalize(x, 0.85); }),
  laser: () => buf(3.5, (x, sr) => { click(x, sr, 0, 3000, 2, 0.6); hum(x, sr, 0, 3.4, 120, 0.25, 0.004, 10); loud(x, sr, 0, 3.4, 5200, 2, 0.12); normalize(x, 0.45); }),
  belt: () => buf(4.0, (x, sr) => { hum(x, sr, 0, 3.9, 60, 0.3, 0.02); for (let t = 0.05; t < 3.8; t += 0.09) click(x, sr, t, 900 + Math.random() * 300, 3, 0.25); normalize(x, 0.6); }),
  fans: () => buf(3.2, (x, sr) => { loud(x, sr, 0, 3.1, 260, 0.6, 1.4, 0.4); hum(x, sr, 0, 3.1, 38, 0.3, 0.03); normalize(x, 0.8); }),
  flip: () => buf(0.8, (x, sr) => { click(x, sr, 0, 1600, 3, 0.8); thump(x, sr, 0, 180, 90, 0.08, 0.8); partials(x, sr, 0.22, [[260, 0.4, 0.3], [640, 0.2, 0.2]], 1); noiseHit(x, sr, 0.22, 'lowpass', 1000, 0.7, 0.04, 0.5); normalize(x, 0.75); }),
  crack: () => buf(1.4, (x, sr) => { for (let k = 0; k < 10; k++) { const t = k * 0.05 + Math.random() * 0.03; click(x, sr, t, 900 + Math.random() * 1600, 1.5, 0.9 * Math.exp(-k * 0.12)); noiseHit(x, sr, t, 'bandpass', 1200, 0.8, 0.03, 0.4); } thump(x, sr, 0.5, 120, 60, 0.2, 0.5); normalize(x, 0.85); }),
  crash: () => buf(1.0, (x, sr) => { thump(x, sr, 0, 120, 55, 0.18, 1.2, 2); noiseHit(x, sr, 0, 'lowpass', 1400, 0.7, 0.06, 0.9); for (let k = 0; k < 6; k++) click(x, sr, 0.02 + k * 0.04, 700 + Math.random() * 900, 2, 0.4); normalize(x, 0.9); }),
  shatter: () => buf(1.0, (x, sr) => { noiseHit(x, sr, 0, 'highpass', 3000, 0.7, 0.08, 1); for (let k = 0; k < 14; k++) partials(x, sr, Math.random() * 0.35, [[2500 + Math.random() * 4000, 0.15, 0.08]], 1); thump(x, sr, 0, 140, 80, 0.06, 0.5); normalize(x, 0.75); }),
  boing: () => buf(0.9, (x, sr) => { for (let i = 0; i < 0.8 * sr; i++) { const t = i / sr; x[i] += Math.sin(2 * Math.PI * (180 + 260 * Math.exp(-t * 5) * Math.sin(t * 40)) * t) * Math.exp(-t * 4) * 0.6; } thump(x, sr, 0, 220, 90, 0.06, 0.6); normalize(x, 0.7); }),
  slam: () => buf(1.0, (x, sr) => { thump(x, sr, 0, 110, 45, 0.25, 1.4, 2.5); noiseHit(x, sr, 0, 'lowpass', 800, 0.7, 0.06, 0.9); partials(x, sr, 0, [[180, 0.3, 0.3], [520, 0.15, 0.2]], 1); normalize(x, 0.95); }),
  saw: () => buf(5.0, (x, sr) => { hum(x, sr, 0, 4.9, 190, 0.35, 0.01, 12); loud(x, sr, 0, 4.9, 3400, 3, 0.25); normalize(x, 0.6); }),
  zap: () => buf(2.4, (x, sr) => { for (let t = 0; t < 2.3; t += 0.02 + Math.random() * 0.05) noiseHit(x, sr, t, 'highpass', 2500, 0.7, 0.006, 0.4 + Math.random() * 0.6); hum(x, sr, 0, 2.35, 50, 0.3, 0, 14); normalize(x, 0.7); }),
  warp: () => buf(2.5, (x, sr) => { for (let i = 0; i < 2.4 * sr; i++) { const t = i / sr; x[i] += Math.sin(2 * Math.PI * (220 + 90 * Math.sin(t * 7)) * t) * 0.25 * Math.min(1, t / 0.2) * Math.min(1, (2.4 - t) / 0.3); } sweepNoise(x, sr, 0, 0.7, 400, 3000, 2, 0.5, 0.4); normalize(x, 0.55); }),
  flood: () => buf(3.0, (x, sr) => { loud(x, sr, 0, 2.9, 420, 0.5, 1.3, 0.8); bubbles(x, sr, 0, 2.8, 160, 0.5); thump(x, sr, 0, 80, 45, 0.3, 0.7); normalize(x, 0.85); }),
  piston: () => buf(0.6, (x, sr) => { noiseHit(x, sr, 0, 'highpass', 2000, 0.7, 0.04, 0.6); thump(x, sr, 0, 160, 70, 0.08, 1.1, 2); click(x, sr, 0, 1800, 3, 0.6); normalize(x, 0.8); }),
  dart: () => buf(0.5, (x, sr) => { for (let k = 0; k < 5; k++) { click(x, sr, k * 0.03, 2600, 2, 0.4); sweepNoise(x, sr, k * 0.03, 0.15, 3500, 1500, 3, 0.4, 0.1); } normalize(x, 0.6); }),
  turn: () => buf(3.5, (x, sr) => { for (let i = 0; i < 3.4 * sr; i++) { const t = i / sr; x[i] += Math.sin(2 * Math.PI * (70 + 60 * Math.min(1, t / 0.4)) * t) * 0.3 * Math.min(1, (3.4 - t) / 0.3); } loud(x, sr, 0, 3.4, 300, 0.8, 0.4); normalize(x, 0.6); }),
  // a runner caught (no gore): a dull hit and a low falling note
  death: () => buf(0.9, (x, sr) => { thump(x, sr, 0, 140, 50, 0.2, 1.1, 2); for (let i = 0; i < 0.7 * sr; i++) { const t = i / sr; x[i] += Math.sin(2 * Math.PI * (330 - 160 * t) * t) * Math.exp(-t * 3) * 0.25; } normalize(x, 0.75); }),
  finish: () => buf(1.6, (x, sr) => { [784, 988, 1175, 1568].forEach((f, k) => partials(x, sr, k * 0.11, [[f, 0.5, 0.55], [f * 2, 0.12, 0.25]], 1)); normalize(x, 0.6); }),
  ping: () => buf(1.2, (x, sr) => { partials(x, sr, 0, [[1320, 0.5, 0.5], [2640, 0.1, 0.2]], 1); partials(x, sr, 0.16, [[990, 0.35, 0.6]], 1); normalize(x, 0.4); }),
  slide: () => buf(0.8, (x, sr) => { sweepNoise(x, sr, 0, 0.75, 1800, 700, 0.8, 1, 0.5); grains(x, sr, 0, 0.7, 60, 2200, 1, 0.4); normalize(x, 0.45); }),
};
export function playRun(kind, pos = null, gain = 1) {
  if (!ctx || !RUNS[kind]) return;
  const key = `dr:${kind}`;
  play(take(`run_${kind}`) || made(key, RUNS[kind]), { pos, gain, ref: pos ? 4 : 1, roll: 1, air: 70, wet: pos ? 0.4 : 0.1, important: kind !== 'slide' && kind !== 'whoosh', rate: kind === 'crash' || kind === 'slam' ? 0.92 + Math.random() * 0.16 : 1 });
}
// Blend In (hdgame.js): a gem picked up (a gold one rings richer), a task done, a whole list done, the powers (smoke, new
// clothes, a mine set down and one going off, seeing through walls, the hint's ping, an extra life), the hunter catching
// a hider (a stinger) and shooting an innocent (a sour drop), and a soft tick for the last seconds
const HDS = {
  gem: () => buf(0.7, (x, sr) => { [1568, 2093, 2637].forEach((f, k) => partials(x, sr, k * 0.045, [[f, 0.4, 0.12], [f * 2.01, 0.1, 0.06]], 1)); sweepNoise(x, sr, 0, 0.25, 4000, 9000, 1, 0.08, 0.1); normalize(x, 0.45); }),
  gold: () => buf(1.1, (x, sr) => { [1319, 1661, 1976, 2637].forEach((f, k) => partials(x, sr, k * 0.06, [[f, 0.42, 0.25], [f * 2.01, 0.12, 0.12], [f * 3.02, 0.05, 0.08]], 1)); sweepNoise(x, sr, 0, 0.5, 3000, 10000, 1, 0.1, 0.2); normalize(x, 0.55); }),
  task: () => buf(0.8, (x, sr) => { partials(x, sr, 0, [[988, 0.45, 0.25], [1976, 0.08, 0.12]], 1); partials(x, sr, 0.11, [[1480, 0.45, 0.35], [2960, 0.08, 0.15]], 1); normalize(x, 0.4); }),
  list: () => buf(1.5, (x, sr) => { [784, 988, 1175, 1568].forEach((f, k) => partials(x, sr, k * 0.09, [[f, 0.45, k === 3 ? 0.6 : 0.25], [f * 2, 0.1, 0.15]], 1)); normalize(x, 0.5); }),
  smoke: () => buf(2.2, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 900, 0.7, 0.25, 0.9, 0.01); sweepNoise(x, sr, 0, 2.0, 5200, 700, 0.6, 0.8, 0.7); thump(x, sr, 0, 120, 60, 0.12, 0.5); normalize(x, 0.6); }),
  outfit: () => buf(0.9, (x, sr) => { sweepNoise(x, sr, 0, 0.45, 900, 5200, 0.9, 0.7, 0.2); for (let k = 0; k < 9; k++) partials(x, sr, 0.15 + k * 0.035, [[2400 + Math.random() * 2600, 0.12, 0.06]], 1); normalize(x, 0.45); }),
  mine: () => buf(0.5, (x, sr) => { click(x, sr, 0, 1500, 4, 0.8, 0.02); thump(x, sr, 0, 300, 160, 0.04, 0.5); partials(x, sr, 0.14, [[2200, 0.25, 0.05]], 1); partials(x, sr, 0.26, [[2200, 0.25, 0.05]], 1); normalize(x, 0.45); }),
  trap: () => buf(1.0, (x, sr) => { click(x, sr, 0, 2600, 3, 1, 0.015); thump(x, sr, 0, 260, 90, 0.08, 1, 2); for (let i = 0; i < 0.7 * sr; i++) { const t = i / sr; x[i] += Math.sin(2 * Math.PI * (260 + 140 * Math.sin(t * 34) * Math.exp(-t * 6)) * t) * Math.exp(-t * 5) * 0.4; } noiseHit(x, sr, 0, 'highpass', 2500, 0.7, 0.03, 0.4); normalize(x, 0.7); }),
  xray: () => buf(1.6, (x, sr) => { for (let i = 0; i < 1.5 * sr; i++) { const t = i / sr, e = Math.min(1, t / 0.08) * Math.exp(-t * 2.2); x[i] += (Math.sin(2 * Math.PI * 70 * t) * 0.7 + Math.sin(2 * Math.PI * 140.5 * t) * 0.25) * e; } sweepNoise(x, sr, 0, 1.2, 7000, 2500, 3, 0.25, 0.5); partials(x, sr, 0.02, [[1760, 0.18, 0.4], [2637, 0.1, 0.3]], 1); normalize(x, 0.6); }),
  hint: () => buf(1.4, (x, sr) => { partials(x, sr, 0, [[1175, 0.5, 0.35], [2350, 0.08, 0.2]], 1); partials(x, sr, 0.32, [[1175, 0.22, 0.4]], 1); partials(x, sr, 0.64, [[1175, 0.1, 0.4]], 1); normalize(x, 0.45); }),
  life: () => buf(1.2, (x, sr) => { [659, 880, 1319].forEach((f, k) => partials(x, sr, k * 0.1, [[f, 0.45, 0.3], [f * 2, 0.1, 0.18]], 1)); normalize(x, 0.45); }),
  caught: () => buf(1.8, (x, sr) => { thump(x, sr, 0, 150, 55, 0.25, 1, 2); [[220, 0], [262, 0.02], [330, 0.04], [440, 0.06]].forEach(([f, t]) => partials(x, sr, t, [[f, 0.35, 0.9], [f * 2, 0.12, 0.5], [f * 3, 0.05, 0.3]], 1)); sweepNoise(x, sr, 0, 0.6, 3000, 800, 0.7, 0.25, 0.3); normalize(x, 0.7); }),
  innocent: () => buf(1.3, (x, sr) => { for (let i = 0; i < 1.2 * sr; i++) { const t = i / sr, e = Math.min(1, t / 0.01) * Math.exp(-t * 2.4); x[i] += (Math.sin(2 * Math.PI * (311 - 90 * t) * t) + Math.sin(2 * Math.PI * (330 - 96 * t) * t)) * 0.3 * e; } thump(x, sr, 0, 110, 50, 0.2, 0.5); normalize(x, 0.55); }),
  ready: () => buf(0.5, (x, sr) => { partials(x, sr, 0, [[1047, 0.4, 0.12]], 1); partials(x, sr, 0.07, [[1568, 0.4, 0.2]], 1); normalize(x, 0.35); }),
  tick: () => buf(0.12, (x, sr) => { click(x, sr, 0, 2400, 6, 0.8, 0.01); normalize(x, 0.25); }),
  pick: () => buf(0.3, (x, sr) => { click(x, sr, 0, 1800, 4, 0.5, 0.02); partials(x, sr, 0.02, [[1320, 0.2, 0.06]], 1); normalize(x, 0.3); }),
};
export function playHide(kind, pos = null, gain = 1) {
  if (!ctx || !HDS[kind]) return;
  const key = `hd:${kind}`;
  if (!cache.has(key)) cache.set(key, HDS[kind]());
  play(cache.get(key), { pos, gain, ref: pos ? 4 : 1, roll: 0.9, air: 60, wet: pos ? 0.4 : 0.12, important: kind !== 'tick' && kind !== 'pick', rate: kind === 'gem' ? 0.97 + Math.random() * 0.06 : 1 });
}
// Kingdoms: battle sounds (all made here): swords clashing, a bow's twang, a stone landing, a building falling down, someone
// falling, a war horn (your kingdom is under attack), a ship's hull creaking
const KDS = {
  clash: () => buf(0.35, (x, sr) => { partials(x, sr, 0, [[2350, 0.5, 0.07], [3720, 0.35, 0.05], [5100, 0.2, 0.04]], 1); noiseHit(x, sr, 0, 'highpass', 3000, 0.5, 0.01, 1, 0.0004); normalize(x, 0.5); }),
  bow: () => buf(0.3, (x, sr) => { for (let i = 0; i < 0.22 * sr; i++) { const t = i / sr; x[i] += Math.sin(2 * Math.PI * (190 - 60 * t) * t) * Math.exp(-t * 22) * 0.6; } sweepNoise(x, sr, 0.01, 0.2, 2600, 900, 0.5, 0.5, 0.3); normalize(x, 0.4); }),
  thud: () => buf(0.9, (x, sr) => { thump(x, sr, 0, 120, 45, 0.18, 1, 2); grains(x, sr, 0.02, 0.6, 40, 1800, 1.2, 0.6); normalize(x, 0.8); }),
  crumble: () => buf(1.8, (x, sr) => { thump(x, sr, 0, 90, 35, 0.3, 1, 2); grains(x, sr, 0, 1.6, 90, 1500, 0.8, 0.9); sweepNoise(x, sr, 0.05, 1.5, 900, 200, 0.6, 0.7, 0.5); normalize(x, 0.9); }),
  fall: () => buf(0.45, (x, sr) => { thump(x, sr, 0, 160, 70, 0.08, 0.8, 2); click(x, sr, 0.02, 1600, 3, 0.3); normalize(x, 0.45); }),
  horn: () => buf(2.2, (x, sr) => { for (let i = 0; i < 2 * sr; i++) { const t = i / sr, env = Math.min(1, t * 4) * Math.min(1, (2 - t) * 2.5); const f = 146 + (t > 0.9 ? 49 : 0); x[i] += (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(4 * Math.PI * f * t) + 0.25 * Math.sin(6 * Math.PI * f * t)) * env * 0.35; } normalize(x, 0.55); }),
};
export function playKd(kind, pos = null, gain = 1) {
  if (!ctx || !KDS[kind]) return;
  const key = `kd:${kind}`;
  play(take(`kd_${kind}`) || made(key, KDS[kind]), { pos, gain, ref: pos ? 14 : 1, roll: 0.8, air: 160, wet: pos ? 0.25 : 0.1, important: kind === 'horn' || kind === 'crumble', rate: 0.94 + Math.random() * 0.12 });
}
// Board Games (bggame.js): a wooden piece set down, a capture, check, castling, a disc dropping, dice, a splash, a ship
// hit, coins, a jail door, a card flip, a win fanfare, a losing sting, your-turn chime, picking a piece up
const BGS = {
  click: () => buf(0.25, (x, sr) => { click(x, sr, 0, 1900, 4, 0.8, 0.02); thump(x, sr, 0, 420, 240, 0.03, 0.6); noiseHit(x, sr, 0, 'bandpass', 1200, 2, 0.02, 0.4); normalize(x, 0.55); }),
  pick: () => buf(0.15, (x, sr) => { click(x, sr, 0, 2600, 5, 0.4, 0.01); normalize(x, 0.25); }),
  capture: () => buf(0.45, (x, sr) => { click(x, sr, 0, 1700, 4, 0.8, 0.02); thump(x, sr, 0, 380, 200, 0.04, 0.6); click(x, sr, 0.07, 1500, 4, 0.7, 0.02); thump(x, sr, 0.07, 300, 180, 0.05, 0.5); sweepNoise(x, sr, 0.1, 0.28, 1800, 700, 1.2, 0.35, 0.3); normalize(x, 0.65); }),
  check: () => buf(1.0, (x, sr) => { partials(x, sr, 0, [[988, 0.5, 0.35], [1976, 0.15, 0.2], [1482, 0.12, 0.25]], 1); click(x, sr, 0, 1800, 4, 0.5, 0.02); normalize(x, 0.5); }),
  castle: () => buf(0.5, (x, sr) => { for (const t of [0, 0.16]) { click(x, sr, t, 1800, 4, 0.8, 0.02); thump(x, sr, t, 400, 230, 0.03, 0.6); } normalize(x, 0.55); }),
  drop: () => buf(0.6, (x, sr) => { for (const [t, a] of [[0, 1], [0.09, 0.45], [0.16, 0.2]]) { click(x, sr, t, 2300, 3, 0.8 * a, 0.03); thump(x, sr, t, 520, 300, 0.04, 0.5 * a); } noiseHit(x, sr, 0, 'highpass', 3000, 0.7, 0.05, 0.2); normalize(x, 0.6); }),
  dice: () => buf(0.9, (x, sr) => { for (let k = 0; k < 14; k++) { const t = Math.pow(k / 14, 1.5) * 0.75; click(x, sr, t, 1600 + Math.random() * 1600, 3, 0.7 * (1 - k / 16), 0.015); } normalize(x, 0.6); }),
  splash: () => buf(1.0, (x, sr) => { noiseHit(x, sr, 0, 'lowpass', 1400, 0.7, 0.12, 0.9, 0.004); bubbles(x, sr, 0.05, 0.7, 26, 0.35); sweepNoise(x, sr, 0, 0.5, 3000, 800, 0.6, 0.5, 0.3); normalize(x, 0.6); }),
  hit: () => buf(1.4, (x, sr) => { thump(x, sr, 0, 120, 40, 0.3, 1, 3); noiseHit(x, sr, 0, 'lowpass', 900, 0.7, 0.35, 0.9, 0.002); grains(x, sr, 0.05, 1.1, 70, 1400, 0.8, 0.6); normalize(x, 0.85); }),
  fire: () => buf(0.7, (x, sr) => { thump(x, sr, 0, 150, 55, 0.12, 1, 2); noiseHit(x, sr, 0, 'lowpass', 1600, 0.7, 0.12, 0.7, 0.002); sweepNoise(x, sr, 0.02, 0.45, 2200, 600, 0.6, 0.3, 0.3); normalize(x, 0.55); }),
  sink: () => buf(2.2, (x, sr) => { thump(x, sr, 0, 90, 30, 0.5, 1, 2); bubbles(x, sr, 0.2, 1.9, 60, 0.4); sweepNoise(x, sr, 0, 2, 600, 150, 0.7, 0.6, 0.8); normalize(x, 0.75); }),
  cash: () => buf(0.8, (x, sr) => { for (let k = 0; k < 6; k++) partials(x, sr, k * 0.06, [[2600 + k * 140, 0.35, 0.08], [5100 + k * 90, 0.15, 0.05]], 1); click(x, sr, 0.42, 900, 3, 0.6, 0.03); normalize(x, 0.5); }),
  jail: () => buf(1.2, (x, sr) => { partials(x, sr, 0, [[310, 0.5, 0.4], [720, 0.35, 0.3], [1190, 0.25, 0.2]], 1); thump(x, sr, 0, 140, 60, 0.15, 0.8, 2); noiseHit(x, sr, 0, 'bandpass', 2400, 3, 0.05, 0.4); normalize(x, 0.7); }),
  card: () => buf(0.35, (x, sr) => { sweepNoise(x, sr, 0, 0.18, 2500, 5000, 0.8, 0.7, 0.2); click(x, sr, 0.17, 3000, 3, 0.4, 0.01); normalize(x, 0.4); }),
  win: () => buf(2.0, (x, sr) => { [523, 659, 784, 1047].forEach((f, k) => partials(x, sr, k * 0.13, [[f, 0.5, 0.5], [f * 2, 0.12, 0.3], [f * 3, 0.05, 0.2]], 1)); partials(x, sr, 0.55, [[1047, 0.4, 0.9], [1319, 0.3, 0.9], [1568, 0.25, 0.9]], 1); normalize(x, 0.6); }),
  lose: () => buf(1.6, (x, sr) => { [392, 370, 349, 262].forEach((f, k) => partials(x, sr, k * 0.22, [[f, 0.5, k === 3 ? 0.8 : 0.3], [f * 2, 0.1, 0.2]], 1)); normalize(x, 0.5); }),
  turn: () => buf(0.9, (x, sr) => { partials(x, sr, 0, [[880, 0.4, 0.3], [1760, 0.08, 0.2]], 1); partials(x, sr, 0.12, [[1319, 0.35, 0.45]], 1); normalize(x, 0.4); }),
};
export function playBg(kind, gain = 1) {
  if (!ctx || !BGS[kind]) return;
  const key = `bg:${kind}`;
  play(take(`bg_${kind}`) || made(key, BGS[kind]), { gain, wet: 0.12, important: kind === 'win' || kind === 'lose' || kind === 'turn', rate: kind === 'click' || kind === 'drop' || kind === 'capture' ? 0.94 + Math.random() * 0.12 : 1 });
}
// Gun-skin cases (shop.js): a buy, the case unlocking, the reel's ticks as each skin slides past, and the reveal
// (brighter and longer the rarer the skin: rank 0 common … 5 mythic)
const CASE_SFX = {
  buy: () => buf(0.6, (x, sr) => { for (let k = 0; k < 4; k++) partials(x, sr, k * 0.05, [[2400 + k * 160, 0.35, 0.07], [4800 + k * 90, 0.12, 0.05]], 1); normalize(x, 0.45); }),
  open: () => buf(0.7, (x, sr) => { click(x, sr, 0, 1500, 4, 0.9, 0.02); thump(x, sr, 0, 260, 120, 0.06, 0.7); click(x, sr, 0.12, 2100, 4, 0.7, 0.015); sweepNoise(x, sr, 0.14, 0.4, 900, 3200, 0.8, 0.4, 0.3); normalize(x, 0.55); }),
  tick: () => buf(0.06, (x, sr) => { click(x, sr, 0, 3200, 6, 0.8, 0.008); normalize(x, 0.3); }),
};
for (let r = 0; r < 6; r++) {
  CASE_SFX['reveal' + r] = () => buf(1.0 + r * 0.3, (x, sr) => {
    const notes = [523, 659, 784, 1047, 1319, 1568].slice(0, 2 + Math.min(4, r));
    notes.forEach((f, k) => partials(x, sr, k * 0.08, [[f, 0.45, 0.35 + r * 0.08], [f * 2, 0.1, 0.25], [f * 3, 0.04 + r * 0.01, 0.2]], 1));
    if (r >= 3) sweepNoise(x, sr, 0, 0.5 + r * 0.1, 2000, 7000, 0.5, 0.15 + r * 0.04, 0.3);
    normalize(x, 0.4 + r * 0.05);
  });
}
export function playCase(kind, gain = 1) {
  if (!ctx || !CASE_SFX[kind]) return;
  const key = `case:${kind}`;
  if (!cache.has(key)) cache.set(key, CASE_SFX[kind]());
  play(cache.get(key), { gain, wet: 0.08, important: kind.startsWith('reveal'), rate: kind === 'tick' ? 0.96 + Math.random() * 0.08 : 1 });
}
// Estates (esgame.js): gentle, cheerful toy sounds. A gliding sine (boing, whistle), a soft brass note (the sad trombone)
function glide(x, sr, at, f0, f1, dur, gain, wob = 0, wobF = 18) {
  const n0 = Math.floor(at * sr), n = Math.floor(dur * sr);
  let ph = 0;
  for (let i = 0; i < n && n0 + i < x.length; i++) {
    const t = i / n, f = f0 * Math.pow(f1 / f0, t) * (1 + wob * Math.sin(2 * Math.PI * wobF * i / sr) * t);
    ph += 2 * Math.PI * f / sr;
    const e = Math.min(1, i / (0.004 * sr)) * Math.pow(1 - t, 1.6);
    x[n0 + i] += (Math.sin(ph) + 0.25 * Math.sin(2 * ph)) * e * gain;
  }
}
function brass(x, sr, at, f, dur, gain, bend = 1, vib = 0) {
  const n0 = Math.floor(at * sr), n = Math.floor(dur * sr);
  const ph = new Float32Array(7);
  for (let i = 0; i < n && n0 + i < x.length; i++) {
    const t = i / n, ff = f * (1 + (bend - 1) * t) * (1 + vib * Math.sin(2 * Math.PI * 5.5 * i / sr) * Math.min(1, t * 2));
    const e = Math.min(1, t / 0.08) * (t > 0.85 ? (1 - t) / 0.15 : 1);
    // the brightness opens and closes like a muted horn ("wah")
    const open = 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.4));
    let v = 0;
    for (let k = 1; k <= 6; k++) { ph[k] += 2 * Math.PI * ff * k / sr; v += Math.sin(ph[k]) * Math.pow(open, k - 1) / k; }
    x[n0 + i] += v * e * gain;
  }
}
const ESS = {
  dice: () => buf(1.0, (x, sr) => { for (let k = 0; k < 16; k++) { const t = Math.pow(k / 16, 1.4) * 0.8; click(x, sr, t, 1800 + Math.random() * 1800, 3, 0.75 * (1 - k / 18), 0.014); thump(x, sr, t, 520, 300, 0.02, 0.25 * (1 - k / 18)); } normalize(x, 0.55); }),
  hop: () => buf(0.3, (x, sr) => { glide(x, sr, 0, 260, 520, 0.14, 0.7); thump(x, sr, 0.0, 300, 160, 0.03, 0.4); normalize(x, 0.32); }),
  boing: () => buf(0.6, (x, sr) => { glide(x, sr, 0, 180, 420, 0.5, 0.8, 0.12, 16); thump(x, sr, 0, 240, 110, 0.06, 0.5); normalize(x, 0.45); }),
  coin: () => buf(0.7, (x, sr) => { for (let k = 0; k < 4; k++) partials(x, sr, k * 0.07, [[2400 + k * 180, 0.35, 0.09], [4800 + k * 220, 0.14, 0.06], [3300 + k * 120, 0.1, 0.07]], 1); normalize(x, 0.4); }),
  coins: () => buf(1.0, (x, sr) => { for (let k = 0; k < 9; k++) partials(x, sr, k * 0.055 + Math.random() * 0.02, [[2200 + Math.random() * 1200, 0.3, 0.08], [4600 + Math.random() * 1500, 0.12, 0.05]], 1); normalize(x, 0.45); }),
  pop: () => buf(0.35, (x, sr) => { glide(x, sr, 0, 700, 1300, 0.06, 0.8); thump(x, sr, 0, 900, 260, 0.03, 0.6); click(x, sr, 0, 2400, 4, 0.3, 0.01); normalize(x, 0.45); }),
  tada: () => buf(1.4, (x, sr) => { [523, 659, 784].forEach((f, k) => partials(x, sr, k * 0.07, [[f, 0.45, 0.25], [f * 2, 0.12, 0.15]], 1)); partials(x, sr, 0.3, [[1047, 0.45, 0.6], [1319, 0.3, 0.55], [1568, 0.25, 0.5], [2093, 0.08, 0.3]], 1); normalize(x, 0.45); }),
  trombone: () => buf(2.4, (x, sr) => { [[392, 0.32], [370, 0.32], [349, 0.32]].forEach(([f, d], k) => brass(x, sr, k * 0.36, f / 2, d, 0.6)); brass(x, sr, 1.08, 330 / 2, 1.1, 0.7, 0.94, 0.025); normalize(x, 0.42); }),
  card: () => buf(0.5, (x, sr) => { sweepNoise(x, sr, 0, 0.2, 2200, 5200, 0.8, 0.7, 0.2); click(x, sr, 0.2, 3200, 3, 0.3, 0.01); partials(x, sr, 0.22, [[1568, 0.25, 0.2], [2349, 0.12, 0.15]], 1); normalize(x, 0.4); }),
  gavel: () => buf(0.4, (x, sr) => { thump(x, sr, 0, 330, 160, 0.05, 1, 1.5); click(x, sr, 0, 1300, 3, 0.8, 0.02); noiseHit(x, sr, 0, 'bandpass', 900, 2, 0.03, 0.4); normalize(x, 0.55); }),
  sold: () => buf(1.0, (x, sr) => { for (const t of [0, 0.14]) { thump(x, sr, t, 330, 160, 0.05, 1, 1.5); click(x, sr, t, 1300, 3, 0.8, 0.02); } partials(x, sr, 0.3, [[784, 0.4, 0.3], [1175, 0.3, 0.35]], 1); normalize(x, 0.55); }),
  turn: () => buf(0.9, (x, sr) => { partials(x, sr, 0, [[1047, 0.35, 0.25], [2093, 0.06, 0.15]], 1); partials(x, sr, 0.11, [[1568, 0.32, 0.4]], 1); normalize(x, 0.38); }),
  start: () => buf(1.0, (x, sr) => { [784, 988, 1175, 1568].forEach((f, k) => partials(x, sr, k * 0.075, [[f, 0.4, 0.18], [f * 2, 0.08, 0.1]], 1)); normalize(x, 0.4); }),
  free: () => buf(0.8, (x, sr) => { glide(x, sr, 0, 500, 1400, 0.3, 0.7); partials(x, sr, 0.28, [[1319, 0.35, 0.3], [1760, 0.2, 0.25]], 1); normalize(x, 0.42); }),
  poof: () => buf(1.0, (x, sr) => { sweepNoise(x, sr, 0, 0.6, 600, 2200, 0.7, 0.9, 0.35); glide(x, sr, 0.0, 900, 200, 0.35, 0.4); thump(x, sr, 0, 200, 80, 0.1, 0.5); normalize(x, 0.5); }),
  win: () => buf(2.6, (x, sr) => { [523, 659, 784, 1047, 784, 1047].forEach((f, k) => partials(x, sr, k * 0.12, [[f, 0.45, 0.35], [f * 2, 0.1, 0.2], [f * 3, 0.04, 0.15]], 1)); partials(x, sr, 0.8, [[1047, 0.4, 1.2], [1319, 0.3, 1.2], [1568, 0.28, 1.2], [2093, 0.1, 0.8]], 1); grains(x, sr, 0.8, 1.2, 30, 5000, 1, 0.2); normalize(x, 0.55); }),
  tick: () => buf(0.12, (x, sr) => { click(x, sr, 0, 2600, 5, 0.6, 0.01); normalize(x, 0.22); }),
  no: () => buf(0.4, (x, sr) => { glide(x, sr, 0, 330, 260, 0.25, 0.6); normalize(x, 0.3); }),
};
export function playEs(kind, gain = 1) {
  if (!ctx || !ESS[kind]) return;
  const key = `es:${kind}`;
  play(take(`es_${kind}`) || made(key, ESS[kind]), { gain, wet: 0.08, important: kind === 'win' || kind === 'turn' || kind === 'trombone', rate: kind === 'hop' || kind === 'coin' || kind === 'pop' || kind === 'gavel' ? 0.95 + Math.random() * 0.1 : 1 });
}
// quiet, tense music: a low pulse, a slow two-note bass, a cold pad and the odd tick, made once per course (16 s loop)
let music = null;
export function startRunMusic(theme = 'factory') {
  if (!ctx) return;
  stopRunMusic();
  const root = { factory: 55, temple: 49, ice: 58.27 }[theme] || 55;
  const b = buf(16, (x, sr, ch) => {
    const n = x.length;
    for (let i = 0; i < n; i++) {
      const t = i / sr, bar = Math.floor(t / 4), f = root * (bar % 4 === 3 ? 1.0595 : 1);
      const pulse = Math.exp(-((t % 0.857) / 0.09));      // 70 a minute
      x[i] = Math.sin(2 * Math.PI * f * t) * (0.25 + 0.35 * pulse) * 0.6
        + Math.sin(2 * Math.PI * f * 1.5 * t + ch) * 0.06
        + Math.sin(2 * Math.PI * root * 4 * (1 + 0.003 * Math.sin(t * 0.7 + ch)) * t) * 0.03 * (0.5 + 0.5 * Math.sin(t * Math.PI / 8));
    }
    for (let k = 0; k < 18; k++) click(x, sr, 0.43 + k * 0.857, 5200, 6, 0.05);
    const pad = new Float32Array(n);
    for (let i = 0; i < n; i++) pad[i] = rnd();
    biquad(pad, 'bandpass', root * 8, 6, sr);
    for (let i = 0; i < n; i++) x[i] += pad[i] * 0.05 * (0.6 + 0.4 * Math.sin(i / sr * 0.4 + ch));
    const f = Math.floor(0.5 * sr);
    for (let i = 0; i < f; i++) { const k = i / f; x[i] = x[i] * k + x[n - f + i] * (1 - k); }
    normalize(x, 0.5);
  }, 2);
  const src = ctx.createBufferSource();
  src.buffer = b; src.loop = true; src.loopStart = 0.5; src.loopEnd = 16;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, ctx.currentTime);
  g.gain.linearRampToValueAtTime(0.32, ctx.currentTime + 3);
  src.connect(g); g.connect(ambBus);
  src.start();
  music = { src, g };
}
export function stopRunMusic() {
  if (!music || !ctx) return;
  const { src, g } = music;
  g.gain.cancelScheduledValues(ctx.currentTime);
  g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
  g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.6);
  try { src.stop(ctx.currentTime + 0.7); } catch (e) { /* stopped */ }
  music = null;
}

export function playBR(kind, pos = null, occ = 0, gain = 1) {
  const key = `br:${kind}#${Math.floor(Math.random() * 2)}`;
  play(take(`br_${kind}`) || made(key, BRS[kind]), { pos, gain, ref: pos ? 2.5 : 1, roll: 1.0, air: 40, occ, wet: kind === 'whisper' ? 0.15 : 0.45, important: kind === 'skyRumble' || kind === 'ceiling' || kind === 'corner' || kind === 'slam' || kind === 'servo' || kind === 'figSee' || kind === 'rip' || kind === 'power' || kind === 'liftRide' || kind === 'liftArrive' || kind === 'trapOpen' || kind === 'crankSlip' || kind.startsWith('take') });
}

// close to it: a low, distorted rumble that swells in your head (not in the world), with a sick wavering whine on
// top. One loop, its loudness follows how close it is (setDread 0 … 1). (It replaced the old screen grain.)
let dread = null;
export function setDread(level) {
  if (!ctx) return;
  level = Math.max(0, Math.min(1, level || 0));
  if (!dread) {
    if (level < 0.01) return;
    const b = buf(6, (x, sr) => {
      const n = x.length, a = new Float32Array(n), m = new Float32Array(n);
      for (let i = 0; i < n; i++) { a[i] = Math.random() * 2 - 1; m[i] = Math.random() * 2 - 1; }
      biquad(a, 'lowpass', 110, 0.9, sr); biquad(m, 'bandpass', 320, 1.6, sr);
      for (let i = 0; i < n; i++) {
        const t = i / sr, wob = 1 + 0.35 * Math.sin(2 * Math.PI * t / 1.5) + 0.2 * Math.sin(2 * Math.PI * t / 0.37);   // (loops cleanly: 6 s)
        x[i] = a[i] * 3.2 * wob + Math.sin(2 * Math.PI * 41 * t) * 0.35 * wob + m[i] * 0.9 * (0.6 + 0.4 * Math.sin(2 * Math.PI * t / 2))
          + Math.sin(2 * Math.PI * (2150 + 40 * Math.sin(2 * Math.PI * t / 3)) * t) * 0.025;
      }
      softclip(x, 2.2);
      normalize(x, 0.8);
    });
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = b; src.loop = true; g.gain.value = 0;
    src.connect(g); g.connect(master); src.start();
    dread = { src, g };
  }
  dread.g.gain.setTargetAtTime(level * level * 0.9, ctx.currentTime, 0.15);
}

// your heartbeat (not in the world: inside your head), louder and harder the closer it is
export function playHeart(gain = 1) {
  const key = 'br:heart';
  if (!cache.has(key)) cache.set(key, BRS.heart());
  play(cache.get(key), { gain: 0.35 + gain * 0.9, wet: 0, lowpass: 400, important: true });
}

export function playDoor(pos, kind, occ = 0) {
  const key = `door:${kind}`;
  const loud = kind === 'rattle' || kind === 'kick' || kind === 'break';
  play(take(`door_${kind}`) || made(key, DOOR[kind]), { pos, gain: kind === 'kick' || kind === 'break' ? 1.6 : kind === 'rattle' ? 1.3 : 0.9, ref: loud ? 4 : 2.5, roll: 1.0, air: 40, occ, wet: 0.5, rate: 0.92 + Math.random() * 0.16, important: loud });
}

const monSound = (k) => { const key = `mon:${k}#${k === 'step' ? Math.floor(Math.random() * 3) : 0}`; return take(`mon_${k}`) || made(key, MON[k]); };
export function playMonsterStep(pos, occ = 0, chase = false) {
  play(monSound('step'), { pos, gain: chase ? 1.4 : 1.0, ref: 3, roll: 1.1, air: 40, occ, wet: 0.5, rate: 0.85 + Math.random() * 0.25 });
  if (chase && Math.random() < 0.6) play(monSound('rattle'), { pos, gain: 0.8, ref: 3, roll: 1.1, air: 30, occ, wet: 0.4 });
}
export function playScreech(pos, occ = 0) { play(monSound('screech'), { pos, gain: 1.6, ref: 6, roll: 0.7, air: 60, occ, wet: 0.7, important: true }); }
export function playGrab() { play(monSound('grab'), { gain: 1.1, wet: 0.3, important: true }); }
// an exit door's hum: played once as you escape
export function playEscape() { play(sound('chimeUp'), { gain: 0.7, wet: 0.6, important: true, rate: 0.8 }); }

// you got hit; a headshot your helmet stopped also rings (muffled: it is on your own head)
export function playHurt(part, armored) {
  play(sound('hurt'), { gain: 0.6, wet: 0.05, important: true });
  if (part === 'head' && armored) play(sound('hitHelmet'), { gain: 0.35, wet: 0.05, lowpass: 3200, rate: 0.8, important: true });
}

// ---------- the bomb ----------
export function playBeep(pos) { play(sound('beep'), { pos, gain: 1.2, ref: 3, roll: 0.9, air: 45, wet: 0.6, important: true }); }
export function playKeypad(pos) { play(sound('keypad'), { pos, gain: 0.7, ref: 1.5, roll: 1.2, air: 30, wet: 0.4 }); }
export function playDefuseTick(pos) { play(sound('defuse'), { pos, gain: 0.7, ref: 1.5, roll: 1.2, air: 30, wet: 0.35 }); }
export function playExplosion(pos) {
  if (!ctx) return;
  const b = sound('explosion');
  play(b, { pos, gain: 2.6, ref: 8, roll: 0.45, air: 140, wet: 1.4, important: true });
  // its echo off the surroundings
  if (pos) play(b, { pos, gain: 0.9, ref: 10, roll: 0.4, lowpass: 380, wet: 2, when: ctx.currentTime + 0.25 + Math.hypot(pos.x - L.x, pos.z - L.z) / 160, rate: 0.85 });
}

// Green Hills: a golf cart blowing up (ghcartview.js boom) — the bomb's bang, plus a deeper, longer boom under it,
// and the crackle of things coming down after it
export function playBigBoom(pos) {
  if (!ctx) return;
  playExplosion(pos);
  const b = sound('explosion');
  play(b, { pos, gain: 3, ref: 12, roll: 0.35, air: 200, wet: 1.8, important: true, rate: 0.62 });
  play(b, { pos, gain: 1.4, ref: 14, roll: 0.3, lowpass: 260, wet: 2.4, important: true, rate: 0.5, when: ctx.currentTime + 0.12 });
  for (let i = 0; i < 6; i++) play(sound('drop'), { pos: { x: pos.x + (Math.random() - 0.5) * 16, y: pos.y, z: pos.z + (Math.random() - 0.5) * 16 }, gain: 0.9, ref: 3, roll: 0.9, air: 60, wet: 0.5, rate: 0.6 + Math.random() * 0.5, when: ctx.currentTime + 1.1 + Math.random() * 1.6 });
}

// ---------- menus / round events ----------
export function playBuy() { play(sound('buy'), { gain: 0.45, wet: 0 }); }
export function playDeny() { play(sound('deny'), { gain: 0.45, wet: 0 }); }
export function playChime(up = true) { play(sound(up ? 'chimeUp' : 'chimeDown'), { gain: 0.55, wet: 0.3 }); }
export function playClick() { play(sound('ui'), { gain: 0.5, wet: 0 }); }
export function playDrop(pos) { play(sound('drop'), { pos, gain: pos ? 1 : 0.4, ref: 1.5, roll: 1.2, air: 30, wet: 0.3, when: ctx ? ctx.currentTime + 0.28 : 0 }); }
export function playCasing(pos) { play(sound('casing'), { pos, gain: 0.25, ref: 1, roll: 1.5, air: 15, wet: 0.15, rate: 0.9 + Math.random() * 0.2 }); }

// ---------- ambience ----------
// a quiet looping bed for each map plus the odd distant sound
let amb = null;
const AMB = {
  desert: { wind: 0.6, windTone: 420, events: ['bird', 'bird', 'gust'] },
  industrial: { wind: 0.25, windTone: 300, hum: 0.5, events: ['clank', 'hiss', 'clank'] },
  snow: { wind: 1, windTone: 650, events: ['gust', 'gust', 'creak'] },
  harbour: { wind: 0.35, windTone: 380, water: 0.7, events: ['gull', 'gull', 'horn', 'gull'] },
  beach: { wind: 0.45, windTone: 360, water: 1, lap: 0.9, events: ['gull', 'gull', 'gust', 'gull'] },      // waves on the sand, gulls
  quarry: { wind: 0.55, windTone: 450, events: ['beeper', 'clank', 'gust'] },
  railyard: { wind: 0.4, windTone: 400, events: ['horn', 'clank', 'clank', 'bird'] },
  village: { wind: 0.3, windTone: 380, water: 0.35, lap: 0.6, events: ['bird', 'bell', 'bird', 'bird', 'bell', 'gust'] },
  tuscan: { wind: 0.35, windTone: 400, events: ['bird', 'bird', 'bell', 'gust', 'bird'] },
  backrooms: { buzz: 1, events: ['thud', 'creak', 'thud', 'clank'] },    // the endless fluorescent buzz
  garage: { hum: 1.3, buzz: 0.3, events: ['thud', 'creak', 'clank', 'hiss'] },      // a low electrical hum, the sodium lamps' buzz
  pool: { hum: 0.35, water: 0.3, lap: 0.5, events: ['drip', 'drip', 'drip'] },      // the Poolrooms: a soft air hum, water lapping, drips
  courtyard: { wind: 0.22, windTone: 260, hum: 0.1, events: ['creak', 'thud', 'creak', 'drip', 'clank'] },      // the Courtyard at dusk: air moving under the roof, the building settling
  poolout: { wind: 0.4, windTone: 520, events: ['bird', 'bird', 'bird', 'gust'] },   // out through the hatch: soft wind and birds
  greenhills: { wind: 0.42, windTone: 360, events: ['gust', 'gust', 'gust'] },
  hdmarket: { wind: 0.22, windTone: 380, murmur: 1, water: 0.15, events: ['bird', 'bell', 'bird', 'bird', 'gust'] },     // Blend In: a busy square (the fountain)
  hdharbour: { wind: 0.35, windTone: 380, water: 0.6, lap: 0.6, murmur: 0.75, events: ['gull', 'gull', 'horn', 'gull'] },
  hdpark: { wind: 0.32, windTone: 420, murmur: 0.6, water: 0.12, events: ['bird', 'bird', 'bird', 'gust', 'bird'] },
  hdwinter: { wind: 0.45, windTone: 600, murmur: 0.8, events: ['bell', 'gust', 'creak', 'gust'] },
  hdstation: { hum: 0.25, murmur: 1.25, events: ['horn', 'clank', 'thud', 'clank'] },
  temple: { wind: 0.3, windTone: 300, events: ['drip', 'thud', 'gust', 'drip'] },      // Deathrun's temple: air in the halls, water dripping, stone settling      // Green Hills by day: only a soft wind over the grass (nothing alive: no birds)
};
function ambienceBed(a, night) {
  const secs = 10;
  return buf(secs + 1, (x, sr, ch) => {
    const n = x.length;
    // wind: brownish noise, slowly swelling, its pitch drifting
    if (a.wind) {
      const w = new Float32Array(n);
      let y = 0;
      for (let i = 0; i < n; i++) { y = (y + rnd() * 0.08) * 0.995; w[i] = y; }
      biquad(w, 'lowpass', a.windTone * (night ? 0.8 : 1), 0.8, sr);
      const p1 = Math.random() * 6, p2 = Math.random() * 6;
      for (let i = 0; i < n; i++) { const t = i / sr; x[i] += w[i] * a.wind * 3 * (0.55 + 0.3 * Math.sin(t * 0.63 + p1 + ch) + 0.15 * Math.sin(t * 1.7 + p2)); }
    }
    // fluorescent lights: a 120 Hz buzz with a raspy top, drifting slightly, plus electrical hiss
    if (a.buzz) {
      const hiss = new Float32Array(n);
      for (let i = 0; i < n; i++) hiss[i] = rnd();
      biquad(hiss, 'bandpass', 6200, 0.8, sr);
      const p = Math.random() * 6;
      // one turn of the buzz (14 overtones) drawn up once and read over and over; its slow drift and swell are worked out
      // every 64 samples and joined up in between (all of it sample by sample held a game's start up by half a second)
      const N = 4096, wave = new Float32Array(N + 1), B = 64;
      for (let j = 0; j <= N; j++) for (let h = 1; h <= 14; h++) wave[j] += Math.sin(2 * Math.PI * h * j / N + h * h * 0.7 + ch) / (h * (h < 4 ? 1 : 1.6));
      const turns = (t) => 6.283 / (2 * Math.PI) * 120 * (1 + 0.0015 * Math.sin(t * 0.37 + p)) * t;
      const swell = (t) => 0.75 + 0.25 * Math.sin(t * 0.21 + p) + 0.08 * Math.sin(t * 2.9 + ch);
      for (let i0 = 0; i0 < n; i0 += B) {
        const t0 = i0 / sr, t1 = (i0 + B) / sr, end = Math.min(n, i0 + B);
        let q = turns(t0), s = swell(t0);
        const dq = (turns(t1) - q) / B, ds = (swell(t1) - s) / B;
        for (let i = i0; i < end; i++, q += dq, s += ds) {
          const j = (q - Math.floor(q)) * N, k = j | 0, v = wave[k] + (wave[k + 1] - wave[k]) * (j - k);
          x[i] += (v * 0.05 + hiss[i] * 0.06) * s * a.buzz;
        }
      }
    }
    // a crowd far off (Blend In): voices as breathy formant noise in syllables and phrases, too far to make out
    if (a.murmur) {
      const out = new Float32Array(n);
      for (let v = 0; v < 7; v++) {
        const w = new Float32Array(n);
        for (let i = 0; i < n; i++) w[i] = rnd();
        const lowV = Math.random() < 0.5;
        biquad(w, 'bandpass', (lowV ? 520 : 720) + Math.random() * 260, 2.2, sr);
        const w2 = new Float32Array(n);
        for (let i = 0; i < n; i++) w2[i] = rnd();
        biquad(w2, 'bandpass', (lowV ? 1150 : 1550) + Math.random() * 500, 3, sr);
        // syllables (0.1–0.28 s) grouped into phrases with pauses between
        let t = Math.random() * 1.5;
        while (t < secs) {
          const phrase = 0.8 + Math.random() * 2.2, end = t + phrase, loud = 0.5 + Math.random() * 0.5;
          while (t < end && t < secs) {
            const len = 0.1 + Math.random() * 0.18, i0 = Math.floor(t * sr), m = Math.floor(len * sr), g = loud * (0.6 + Math.random() * 0.4), mix = Math.random();
            for (let i = 0; i < m && i0 + i < n; i++) { const e = Math.sin(Math.PI * i / m); out[i0 + i] += (w[i0 + i] * (1 - mix * 0.6) + w2[i0 + i] * mix * 0.8) * e * e * g; }
            t += len + Math.random() * 0.06;
          }
          t += 0.4 + Math.random() * 1.6;
        }
      }
      biquad(out, 'lowpass', 1800, 0.7, sr);
      for (let i = 0; i < n; i++) x[i] += out[i] * a.murmur * 0.22;
    }
    if (a.hum) for (let i = 0; i < n; i++) { const t = i / sr; x[i] += (Math.sin(6.283 * 60 * t) * 0.5 + Math.sin(6.283 * 120 * t) * 0.3 + Math.sin(6.283 * 180 * t + ch) * 0.12) * a.hum * 0.08; }
    if (a.water) {
      const w = new Float32Array(n);
      for (let i = 0; i < n; i++) w[i] = rnd();
      biquad(w, 'lowpass', 420, 0.7, sr);
      for (let i = 0; i < n; i++) { const t = i / sr; x[i] += w[i] * a.water * 0.5 * Math.pow(0.5 + 0.5 * Math.sin(t * 1.9 + ch * 1.3 + Math.sin(t * 0.7) * 2), 2); }
    }
    // water lapping against the stone edges of the canals
    if (a.lap) {
      for (let k = 0; k < secs * 2.2; k++) {
        const at = Math.random() * (secs - 0.3), f = 380 + Math.random() * 500;
        noiseHit(x, sr, at, 'bandpass', f, 1.6, 0.05 + Math.random() * 0.07, 0.35 * a.lap * (0.5 + Math.random() * 0.5), 0.012);
        if (Math.random() < 0.35) bubbles(x, sr, at + 0.03, 0.1, 2, 0.04 * a.lap);
      }
    }
    // crickets at night (not in the snow or the steel works)
    if (night && !a.hum && a.windTone < 600) {
      for (let c = 0; c < 9; c++) {
        const at = Math.random() * secs, f = 4300 + Math.random() * 600;
        for (let p = 0; p < 6; p++) partials(x, sr, at + p * 0.045, [[f, 0.012, 0.012]], 1);
      }
    }
    // make the end flow back into the start
    const f = sr;
    for (let i = 0; i < f; i++) { const k = i / f; x[i] = x[i] * k + x[n - f + i] * (1 - k); }
    normalizeRms(x, 0.1, 0.6);
  }, 2);
}
const AMB_EVENT = {
  bird: () => buf(0.8, (x, sr) => { let at = 0; for (let k = 0; k < 3 + Math.floor(Math.random() * 3); k++) { const f = 2600 + Math.random() * 1500; for (let i = 0; i < 0.08 * sr; i++) { const t = i / sr; x[Math.floor(at * sr) + i] += Math.sin(6.283 * (f + 900 * Math.sin(t * 60)) * t) * Math.sin(Math.PI * t / 0.08) * 0.5; } at += 0.12 + Math.random() * 0.08; } normalize(x, 0.5); }),
  gull: () => buf(1.2, (x, sr) => { let at = 0; for (let k = 0; k < 2 + Math.floor(Math.random() * 3); k++) { const d = 0.22 + Math.random() * 0.12; for (let i = 0; i < d * sr; i++) { const t = i / sr, f = 1500 - 700 * (t / d) + 200 * Math.sin(t * 90); x[Math.floor(at * sr) + i] += (Math.sin(6.283 * f * t) + 0.4 * Math.sin(6.283 * 2 * f * t)) * Math.sin(Math.PI * t / d) * 0.4; } at += d + 0.06; } biquad(x, 'bandpass', 1600, 0.6, sr); normalize(x, 0.5); }),
  horn: () => buf(2.4, (x, sr) => { for (let i = 0; i < x.length; i++) { const t = i / sr, e = Math.min(1, t / 0.15) * (t < 1.8 ? 1 : Math.exp(-(t - 1.8) / 0.15)); let v = 0; for (let h = 1; h < 8; h++) v += Math.sin(6.283 * 110 * h * t) / h; x[i] = v * e * 0.4; } biquad(x, 'lowpass', 700, 0.7, sr); normalize(x, 0.5); }),
  clank: () => buf(1.2, (x, sr) => { partials(x, sr, 0, [[310 + Math.random() * 80, 0.5, 0.5], [780, 0.3, 0.35], [1440, 0.2, 0.2], [2310, 0.12, 0.12]], 1); noiseHit(x, sr, 0, 'lowpass', 800, 0.7, 0.03, 0.5); normalize(x, 0.5); }),
  hiss: () => buf(1.4, (x, sr) => { noiseHit(x, sr, 0, 'highpass', 3000, 0.7, 0.4, 0.6, 0.1); normalize(x, 0.35); }),
  // a drop of water falling into still water, somewhere in a tiled hall
  drip: () => buf(0.5, (x, sr) => { const f = 1100 + Math.random() * 900; for (let i = 0; i < 0.16 * sr; i++) { const t = i / sr; x[i] += Math.sin(6.283 * (f + 500 * t) * t) * Math.exp(-t * 34) * 0.5; } normalize(x, 0.3); }),
  beeper: () => buf(2.2, (x, sr) => { for (let p = 0; p < 4; p++) partials(x, sr, p * 0.5, [[1180, 0.5, 0.18]], 1); normalize(x, 0.4); }),
  gust: () => buf(2.5, (x, sr) => { sweepNoise(x, sr, 0, 2.4, 300, 900, 0.8, 1, 0.5); normalize(x, 0.5); }),
  // a church bell tolling a few times across the rooftops (bell partials: hum, prime, minor third, fifth, nominal)
  bell: () => buf(9, (x, sr) => {
    const f = 196 * Math.pow(2, Math.floor(Math.random() * 5) / 12), tolls = 2 + Math.floor(Math.random() * 3);
    for (let k = 0; k < tolls; k++) {
      const at = k * 1.9, a = k ? 0.9 : 1;
      partials(x, sr, at, [[f * 0.5, 0.5 * a, 2.6], [f, 0.7 * a, 1.9], [f * 1.19, 0.4 * a, 1.3], [f * 1.5, 0.28 * a, 1.0], [f * 2.0, 0.42 * a, 0.9], [f * 2.51, 0.18 * a, 0.6], [f * 3.01, 0.14 * a, 0.45], [f * 4.07, 0.08 * a, 0.3]], 1);
      click(x, sr, at, 2400, 2, 0.15 * a);
    }
    biquad(x, 'lowpass', 2600, 0.7, sr);
    const fl = Math.floor(1.5 * sr);
    for (let i = 0; i < fl; i++) x[x.length - fl + i] *= 1 - i / fl;   // fade so the ringing doesn't cut off
    normalize(x, 0.5);
  }),
  // something heavy somewhere in the walls
  thud: () => buf(1.6, (x, sr) => { thump(x, sr, 0, 70, 40, 0.3, 1); noiseHit(x, sr, 0, 'lowpass', 300, 0.7, 0.08, 0.5); if (Math.random() < 0.6) thump(x, sr, 0.45 + Math.random() * 0.3, 60, 38, 0.25, 0.7); normalize(x, 0.5); }),
  creak: () => buf(1.2, (x, sr) => { for (let i = 0; i < 0.9 * sr; i++) { const t = i / sr; x[i] = Math.sign(Math.sin(6.283 * (60 + 25 * Math.sin(t * 7)) * t)) * Math.sin(Math.PI * t / 0.9) * 0.3; } biquad(x, 'bandpass', 900, 2, sr); normalize(x, 0.35); }),
};
// start the ambience for a map (theme name from mapview.js); centre: middle of the map
export function startAmbience(theme, night, centre = { x: 0, z: 0 }, size = 50) {
  if (!ctx) return;
  stopAmbience();
  const a = AMB[theme] || AMB.desert;
  const src = ctx.createBufferSource();
  src.buffer = ambienceBed(a, night);
  src.loop = true; src.loopStart = 0; src.loopEnd = src.buffer.duration - 1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, ctx.currentTime);
  g.gain.linearRampToValueAtTime(night ? 0.3 : 0.4, ctx.currentTime + 2);
  src.connect(g); g.connect(ambBus);
  src.start();
  amb = { src, g, timer: 0 };
  // build the common sounds now, quietly, so nothing stutters the first time it's heard
  setTimeout(() => {
    if (!ctx) return;
    for (const n of ['beep', 'keypad', 'defuse', 'hitBody', 'hitHead', 'kill', 'killHead', 'hurt', 'magOut', 'magIn', 'magSeat', 'magDrop', 'slap', 'explosion', 'drop', 'casing']) sound(n);
  }, 1500);
  // now and then, something in the distance
  const next = () => {
    if (!amb) return;
    amb.timer = setTimeout(() => {
      if (!amb || !ctx) return;
      const kind = a.events[Math.floor(Math.random() * a.events.length)];
      const ang = Math.random() * Math.PI * 2, r = size * (0.7 + Math.random() * 0.6);
      const key = `amb:${kind}#${Math.floor(Math.random() * 2)}`;
      if (!cache.has(key)) cache.set(key, AMB_EVENT[kind]());
      play(cache.get(key), { pos: { x: centre.x + Math.cos(ang) * r, y: 8, z: centre.z + Math.sin(ang) * r }, gain: kind === 'horn' || kind === 'bell' ? 0.5 : 0.35, ref: 10, roll: 0.6, air: 120, wet: 1, dest: undefined });
      next();
    }, (7 + Math.random() * 14) * 1000);
  };
  next();
}
export function stopAmbience() {
  if (!amb || !ctx) return;
  const { src, g, timer } = amb;
  clearTimeout(timer);
  g.gain.cancelScheduledValues(ctx.currentTime);
  g.gain.setValueAtTime(g.gain.value, ctx.currentTime);
  g.gain.linearRampToValueAtTime(0, ctx.currentTime + 0.5);
  try { src.stop(ctx.currentTime + 0.6); } catch (e) { /* stopped */ }
  amb = null;
}

// for the automated sound checks only
export const __test = { sound: n => sound(n), gun: (id, sil) => gunBuffer(WEAPONS[id], sil), impact: (s, rico) => impactBuffer(s, rico), surfaces: () => Object.keys(IMPACT), step: (s, land) => stepBuffer(s, land), bed: (theme, night) => ambienceBed(AMB[theme] || AMB.desert, night), event: k => AMB_EVENT[k](), impulse: (d, damp) => impulse(d, damp), rate: () => ctx && ctx.sampleRate, tap: () => { const d = ctx.createMediaStreamDestination(); comp.connect(d); return d.stream; } };
