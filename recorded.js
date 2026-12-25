// The recorded sounds (v15.4; the owner picked each one by ear, against the sound made in code): real guns, reloads, doors,
// hits and so on, in three files (snd-guns / snd-rooms / snd-modes.mp3; soundlist.js says what is where, pack_sounds.mjs makes both).
//   take('gun_ak47')      one of its variations (never the same one twice running), or null: not recorded, or not here yet.
//                         audio.js then plays the sound it makes in code, so a slow or lost connection never means silence
//   useSounds(ctx, mode)  a game of this kind starts: get what it needs ready and forget the rest (memory on phones)
//   fetchSounds()         bring the files in quietly behind the menu, so a game has them at once, also without internet
import { SOUNDS, PACKS, MARK } from './soundlist.js';

const files = new Map();             // pack -> its bytes (a promise)
const ready = new Map();             // id -> { takes: [AudioBuffer…], last }
const groups = new Map();            // the first word of the ids ('gun', 'door'…) -> its sounds are being unpacked / unpacked
const idsOf = {};
for (const id of Object.keys(SOUNDS)) { const g = id.split('_')[0]; (idsOf[g] || (idsOf[g] = [])).push(id); }
let ctx = null;

// what each kind of game needs (anything else that is asked for comes in when it is first heard)
const NEEDS = {
  match: ['gun', 'make', 'mag', 'action', 'imp', 'step', 'land', 'door'], br: ['br', 'mon', 'door', 'pool', 'make', 'step', 'land'],
  hd: ['gun', 'imp', 'step', 'land'], dr: ['run', 'step', 'land'], fpv: ['dr', 'make', 'pool'], kd: ['kd'], bg: ['bg'], es: ['es'],      // (es: Estates and Hexlands)
};

const pause = (ms) => new Promise(r => setTimeout(r, ms));
function pack(name) {
  if (files.has(name)) return files.get(name);
  const get = () => fetch(`snd-${name}.mp3?v=${PACKS[name].v}`).then(r => { if (!r.ok) throw new Error(`snd-${name}: ${r.status}`); return r.arrayBuffer(); })
    // (a half-loaded file, or one from another version: not this one)
    .then(b => { if (b.byteLength !== PACKS[name].bytes) throw new Error(`snd-${name}: ${b.byteLength} bytes`); return b; });
  const p = get().catch(() => pause(1500).then(get));
  p.catch(() => files.delete(name));        // tried again the next time it is wanted
  files.set(name, p);
  return p;
}
export async function fetchSounds() {
  for (const wait of [0, 4000, 15000]) {
    await pause(wait);
    let lost = 0;
    for (const name of Object.keys(PACKS)) { try { await pack(name); } catch (e) { lost++; } }
    if (!lost) return;
  }
}

// one sound out of its file → a buffer for each take. The tick in front says where the sound really starts in this browser.
async function unpack(id, c = ctx) {
  const s = SOUNDS[id], b = await pack(s.pack);
  const all = await new Promise((yes, no) => { const p = c.decodeAudioData(b.slice(s.from, s.from + s.bytes), yes, no); if (p && p.catch) p.catch(no); });
  const x = all.getChannelData(0), sr = all.sampleRate;
  let at = 0, top = 0;
  for (let i = 0, n = Math.min(x.length, Math.floor(0.16 * sr)); i < n; i++) {
    const v = Math.abs(x[i]);
    if (v > top * 1.02) { if (top > 0.3 && i > at + 0.012 * sr) break; top = v; at = i; }       // (the tick, not the first take after it)
  }
  const shift = at / sr - MARK, edge = 0.0015;
  const takes = s.takes.map(([t, len]) => {
    const from = Math.max(0, Math.round((t + shift - edge) * sr)), n = Math.min(x.length - from, Math.ceil((len + edge) * sr)), out = c.createBuffer(1, Math.max(1, n), sr), y = out.getChannelData(0);
    y.set(x.subarray(from, from + n));
    for (let i = 0, k = Math.round(edge * sr); i < k && i < n; i++) y[i] *= i / k;
    for (let i = 0, k = Math.min(n, 256); i < k; i++) y[n - 1 - i] *= i / k;
    return out;
  });
  return { takes, last: -1 };
}
function want(group) {
  if (!ctx || groups.has(group) || !idsOf[group]) return groups.get(group);
  const todo = idsOf[group].slice(), here = {};
  // (a few at a time: this can run while you play)
  const lane = async () => { for (let id; (id = todo.shift());) { const r = await unpack(id); if (groups.get(group) === here.p) ready.set(id, r); } };
  here.p = Promise.all([lane(), lane(), lane()]).catch((e) => { if (groups.get(group) === here.p) groups.delete(group); here.failed = Date.now(); lost.set(group, Date.now()); });
  groups.set(group, here.p);
  return here.p;
}
const lost = new Map();              // a group that didn't come: not asked for again for a while

export function useSounds(context, mode) {
  if (context) ctx = context;
  const list = NEEDS[mode] || NEEDS.match;
  for (const g of [...groups.keys()]) if (!list.includes(g)) { groups.delete(g); for (const id of idsOf[g]) ready.delete(id); }
  return Promise.all(list.map(want));
}
export function take(id) {
  const r = ready.get(id);
  if (!r) {
    const g = id.split('_')[0];
    if (SOUNDS[id] && ctx && !groups.has(g) && Date.now() - (lost.get(g) || 0) > 20000) want(g);
    return null;
  }
  const n = r.takes.length;
  let k = Math.floor(Math.random() * n);
  if (k === r.last && n > 1) k = (k + 1) % n;
  r.last = k;
  return r.takes[k];
}
export const isHere = (id) => ready.has(id);
export const __recTest = { ready, groups, unpack };       // (for check_page.mjs sounds)
