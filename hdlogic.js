// Blend In: the numbers, the tasks, the powers, the random outfits and the walking grid. No three.js: the same code
// runs on the host (hdhost.js), on every screen (hdgame.js) and in check_hide.mjs.
// One player a round is the hunter (first person, a pistol, 3 tries); everyone else hides as one of the town's NPCs
// (a crowd of people in random clothes who walk about and do small jobs). Free-for-all: everyone collects points.
import { RUN } from './drphys.js';

export const HD = {
  rounds: [5, 8, 12],
  roundTime: { task: 180, gem: 150 },   // s a round lasts
  pick: 20,          // s to pick your powers before the first round (ends early when everyone is ready)
  wait: 12,          // s at most to wait for everyone's game to load
  intro: 7,          // s the hiders get to blend in while the hunter can't see (start of each round)
  end: 8,            // s between rounds (who was who is shown)
  tries: 3,          // the hunter's shots on innocent people a round
  shotGap: 0.85,     // s between shots
  cooldown: 45,      // s a power takes to come back
  powerDelay: 10,    // s into a round before powers work
  points: { catch: 3, catchAll: 2, task: 1, list: 1, gem: 1, gold: 3, survive: 3, trap: 1 },
  listSize: 3,       // tasks on a hider's list (a finished list gives a bonus and a new list)
  taskReach: 1.3,    // m from a task spot to start it
  gemReach: 1.6,
  stuck: 3.5,        // s a hider stays stuck in a trap mine
  mineDrop: 3,       // gems a hider drops when caught in a mine (Gem grab)
  maxMines: 3,
  smoke: { r: 4.6, time: 9 },
  xray: 4.5,         // s the hunter sees hiders through walls
  hint: { time: 12, r: 13, off: 8 },     // the hint ring: how long, its size, how far its middle may be from the hider
  gemLife: [18, 34], // s a gem lies before it moves on
};
export const HD_MODES = { task: { name: 'Task mode', short: 'Tasks' }, gem: { name: 'Gem grab', short: 'Gems' } };

// how people move (drphys.js stepRunner): hiders walk at a townsperson's pace and may sprint (it gives them away);
// the hunter walks faster. Nobody slides or climbs; a small jump.
const BASE = { ...RUN, accel: 14, stop: 16, air: 4, jumpV: 4.8, hopGain: 0, hopWin: 0, bleed: 8, canSlide: false, canClimb: false, R: 0.3, H: 1.75, eye: 1.6, step: 0.32 };
export const MOVE = {
  walk: { ...BASE, speed: 1.55, hopMax: 5 },
  sprint: { ...BASE, speed: 4.6, hopMax: 5, accel: 18 },
  hunt: { ...BASE, speed: 3.4, hopMax: 5.4, accel: 20, stop: 22, R: 0.32 },
  huntRun: { ...BASE, speed: 5.2, hopMax: 5.4, accel: 20, stop: 22, R: 0.32 },
};
export const NPC_SPEED = [1.25, 1.65];   // m/s a townsperson walks (each their own)
export const JOG = 2.9;

// ---------- poses (what a person's body is doing) ----------
// anim codes travel in the snapshots: 0 stand, 1 walk, 2 task (arg = the task's pose), 3 emote (arg), 4 pick up, 5 stuck, 6 jump
export const A = { stand: 0, walk: 1, task: 2, emote: 3, pick: 4, stuck: 5, air: 6 };
export const POSES = ['use', 'sit', 'crouch', 'read', 'sweep', 'water', 'drink', 'warm', 'scope', 'reach', 'fish', 'call'];
export const EMOTES = ['phone', 'wave', 'stretch', 'look'];
export const EMOTE_NAMES = { phone: 'Check your phone', wave: 'Wave', stretch: 'Stretch', look: 'Look around' };

// ---------- tasks (task spots on the maps) ----------
// name: on the hider's list; pose: what the body does; dur: s it takes (NPCs take 0.7–1.6× that)
export const TASKS = {
  stall: { name: 'Buy something at a stall', pose: 'use', dur: 5 },
  fountain: { name: 'Drink at the fountain', pose: 'drink', dur: 4 },
  bench: { name: 'Rest on a bench', pose: 'sit', dur: 6 },
  notice: { name: 'Read the noticeboard', pose: 'read', dur: 5 },
  cafe: { name: 'Sit at the café', pose: 'sit', dur: 6 },
  pigeons: { name: 'Feed the pigeons', pose: 'crouch', dur: 5 },
  flowers: { name: 'Water the flowers', pose: 'water', dur: 5 },
  sweep: { name: 'Sweep up', pose: 'sweep', dur: 5 },
  busstop: { name: 'Check the bus times', pose: 'read', dur: 4 },
  crates: { name: 'Check the crates', pose: 'crouch', dur: 5 },
  rope: { name: 'Coil a rope', pose: 'crouch', dur: 5 },
  fishbuy: { name: 'Buy fish', pose: 'use', dur: 5 },
  scope: { name: 'Look out to sea', pose: 'scope', dur: 5 },
  fishing: { name: 'Fish off the pier', pose: 'fish', dur: 7 },
  net: { name: 'Mend a net', pose: 'use', dur: 5 },
  ducks: { name: 'Feed the ducks', pose: 'crouch', dur: 5 },
  icecream: { name: 'Buy an ice cream', pose: 'use', dur: 5 },
  picnic: { name: 'Sit at a picnic table', pose: 'sit', dur: 6 },
  statue: { name: 'Admire the statue', pose: 'read', dur: 4 },
  swing: { name: 'Push a swing', pose: 'use', dur: 5 },
  cocoa: { name: 'Buy hot chocolate', pose: 'use', dur: 5 },
  firepit: { name: 'Warm your hands', pose: 'warm', dur: 6 },
  snowman: { name: 'Build the snowman', pose: 'crouch', dur: 6 },
  bauble: { name: 'Hang a bauble on the tree', pose: 'reach', dur: 4 },
  gifts: { name: 'Look at the gifts', pose: 'use', dur: 5 },
  shovel: { name: 'Shovel snow', pose: 'sweep', dur: 5 },
  ticket: { name: 'Buy a ticket', pose: 'use', dur: 5 },
  board: { name: 'Check the departures', pose: 'read', dur: 5 },
  kiosk: { name: 'Buy a newspaper', pose: 'use', dur: 4 },
  coffee: { name: 'Get a coffee', pose: 'use', dur: 5 },
  citymap: { name: 'Read the map', pose: 'read', dur: 4 },
  phonebox: { name: 'Make a phone call', pose: 'call', dur: 6 },
  luggage: { name: 'Check the luggage', pose: 'crouch', dur: 5 },
};

// ---------- powers ----------
// Picked before the match: one for when you hide, one for when you hunt. Each comes back after HD.cooldown s.
export const POWERS = {
  smoke: { side: 'hide', name: 'Smoke screen', icon: 'smoke', desc: 'A thick cloud round you for 9 s. Shots can\'t get through it.' },
  outfit: { side: 'hide', name: 'Change outfit', icon: 'shirt', desc: 'New random clothes, at once. Best done where the hunter can\'t see.' },
  mine: { side: 'hide', name: 'Trap mine', icon: 'mine', desc: 'Hidden at your feet. A hider who steps on it is stuck for a few seconds (and drops gems).' },
  xray: { side: 'hunt', name: 'See through walls', icon: 'eye', desc: 'For 4.5 s, hiders behind walls show up. Not those in plain sight.' },
  hint: { side: 'hunt', name: 'Hint', icon: 'target', desc: 'A ring on the ground somewhere round one hider, for 12 s.' },
  life: { side: 'hunt', name: 'Extra life', icon: 'heart', desc: 'One more try this round (once a round).' },
};
export const HIDE_POWERS = ['smoke', 'outfit', 'mine'];
export const HUNT_POWERS = ['xray', 'hint', 'life'];

// ---------- random numbers (seeded: the same seed gives the same outfit everywhere) ----------
export function rng(seed) {
  let a = (seed >>> 0) || 1;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pick = (r, a) => a[Math.floor(r() * a.length) % a.length];
const weighted = (r, list) => { let t = 0; for (const [, w] of list) t += w; let x = r() * t; for (const [v, w] of list) { x -= w; if (x <= 0) return v; } return list[0][0]; };

// ---------- outfits ----------
// Nobody can be told apart by their model: every person (townsperson or hider) is a random mix of these.
const SKINS = ['#f3d2b8', '#eac0a0', '#d9a57f', '#c28a60', '#a06c48', '#7d5236', '#5c3b27', '#f6dcc6'];
const HAIRS = ['#1b1512', '#2e211a', '#4a3224', '#6b4a2e', '#8c6239', '#b5874f', '#d6b37a', '#9a9a96', '#e0ddd4', '#7a2f1c'];
const CLOTH = ['#2b4c7e', '#3b6fb0', '#79a7d9', '#1f6f5c', '#4e8a3a', '#9cb34a', '#c9a227', '#e0b84a', '#d46a2a', '#b83a2e',
  '#8e2b40', '#d77a9a', '#7a4d9a', '#4c3d7a', '#f2efe6', '#d9d4c7', '#9a968c', '#5c5a55', '#2c2b29', '#7b5a3c', '#a87a4c', '#c8b08a', '#355e3b', '#8a2f2f'];
const DENIM = ['#2f4a72', '#3d5f8f', '#22344f', '#5677a3', '#3a3f4a'];
const TROUSERS = ['#2c2b29', '#4a4740', '#6b6252', '#8a7b60', '#c2b08a', '#3c4a3a', '#5a3f2e', '#2a3346', '#7a7a78', '#d8d0bf'];
const SHOES = ['#1c1a18', '#3b2a1e', '#6a4a30', '#f0eeea', '#8a8a88', '#b83a2e', '#2b4c7e', '#c8b08a'];
// winter: warmer clothes; the station: more coats and bags; the harbour / park: lighter clothes
const THEME_BIAS = {
  winter: { tops: [[0, 1], [1, 3], [2, 3], [3, 4], [4, 1], [5, 4], [6, 1]], hats: [[0, 3], [1, 1], [2, 5], [3, 1], [4, 0.5], [5, 1], [6, 1]], legs: [[0, 4], [1, 4], [2, 0.2], [3, 1]], scarf: 0.4 },
  station: { tops: [[0, 2], [1, 2], [2, 3], [3, 2], [4, 3], [5, 3], [6, 1]], hats: [[0, 7], [1, 1], [2, 1], [3, 1.4], [4, 0.5], [5, 0.8], [6, 1]], legs: [[0, 3], [1, 4], [2, 0.6], [3, 1.4]], scarf: 0.12 },
  sunny: { tops: [[0, 5], [1, 1.5], [2, 1.5], [3, 1], [4, 3], [5, 0.4], [6, 1]], hats: [[0, 5], [1, 2.5], [2, 0.4], [3, 1], [4, 1.5], [5, 0.6], [6, 0.8]], legs: [[0, 4], [1, 2.5], [2, 3], [3, 1.6]], scarf: 0.03 },
};
// hair: 0 cropped, 1 short, 2 long, 3 ponytail, 4 curly, 5 bun, 6 bald
// hat: 0 none, 1 cap, 2 beanie, 3 trilby, 4 bucket hat, 5 beret, 6 headphones
// top: 0 t-shirt, 1 hoodie, 2 open jacket, 3 jumper, 4 shirt, 5 long coat, 6 waistcoat
// legs: 0 jeans, 1 trousers, 2 shorts, 3 skirt
// acc: 0 none, 1 glasses, 2 sunglasses, 3 scarf, 4 backpack, 5 shoulder bag, 6 tie
export function outfit(seed, theme = 'sunny') {
  const r = rng(seed * 7919 + 13);
  const B = THEME_BIAS[theme] || THEME_BIAS.sunny;
  const top = weighted(r, B.tops), legs = weighted(r, B.legs);
  let hat = weighted(r, B.hats);
  const hair = Math.floor(r() * 7);
  let acc = weighted(r, [[0, 5], [1, 1.6], [2, 1.2], [3, 0.6], [4, 1.4], [5, 1.4], [6, 0.6]]);
  if (r() < B.scarf) acc = 3;
  if (acc === 6 && top !== 4 && top !== 6 && top !== 2) acc = 0;
  if (hair === 6 && hat === 0 && r() < 0.3) hat = 1;
  const topCol = pick(r, CLOTH);
  let top2 = pick(r, CLOTH);
  if (top2 === topCol) top2 = CLOTH[(CLOTH.indexOf(topCol) + 7) % CLOTH.length];
  return {
    seed, skin: pick(r, SKINS), hair, hairCol: pick(r, HAIRS), hat, hatCol: pick(r, CLOTH),
    top, topCol, top2, pattern: r() < 0.22 ? 1 : r() < 0.2 ? 2 : 0,
    legs, legCol: legs === 0 ? pick(r, DENIM) : legs === 3 ? pick(r, CLOTH) : pick(r, TROUSERS),
    shoes: pick(r, SHOES), acc, accCol: pick(r, CLOTH),
    tall: 0.93 + r() * 0.13, girth: 0.9 + r() * 0.22,
  };
}

// ---------- the walking grid (townspeople, bots) ----------
// One cell every 0.5 m over the map. A cell is shut if anything stands there at body height (widened by a body's
// half-width). Paths: A* (8 ways, no corner cutting), then pulled straight where a straight line is clear.
export const NAV_CELL = 0.5;
export class HdNav {
  constructor(map, R = 0.36) {
    const C = NAV_CELL;
    this.W = Math.ceil(map.W / C); this.D = Math.ceil(map.D / C);
    this.shut = new Uint8Array(this.W * this.D);
    for (let k = 0; k < this.D; k++) for (let i = 0; i < this.W; i++) if (i === 0 || k === 0 || i === this.W - 1 || k === this.D - 1) this.shut[k * this.W + i] = 1;
    for (const b of map.boxes) {
      if (b.y1 < 0.25 || b.y0 > 1.7 || b.walk) continue;
      const i0 = Math.max(0, Math.floor((b.x0 - R) / C)), i1 = Math.min(this.W - 1, Math.floor((b.x1 + R) / C));
      const k0 = Math.max(0, Math.floor((b.z0 - R) / C)), k1 = Math.min(this.D - 1, Math.floor((b.z1 + R) / C));
      for (let k = k0; k <= k1; k++) for (let i = i0; i <= i1; i++) {
        // (the cell's middle must be within R of the box to count: an exact widened box)
        const cx = (i + 0.5) * C, cz = (k + 0.5) * C;
        const dx = Math.max(b.x0 - cx, 0, cx - b.x1), dz = Math.max(b.z0 - cz, 0, cz - b.z1);
        if (dx * dx + dz * dz < R * R) this.shut[k * this.W + i] = 1;
      }
    }
    this.n = this.W * this.D;
    this.g = new Float32Array(this.n); this.from = new Int32Array(this.n); this.seen = new Uint32Array(this.n); this.stamp = 0;
    this.heap = new Int32Array(this.n * 4); this.hf = new Float32Array(this.n * 4);
    // the open cells joined to the biggest open area (anything walled off is ignored by random picks)
    this.main = this.region();
  }
  cell(x, z) { const i = Math.floor(x / NAV_CELL), k = Math.floor(z / NAV_CELL); return i < 0 || k < 0 || i >= this.W || k >= this.D ? -1 : k * this.W + i; }
  open(x, z) { const c = this.cell(x, z); return c >= 0 && !this.shut[c]; }
  mid(c) { return [((c % this.W) + 0.5) * NAV_CELL, (Math.floor(c / this.W) + 0.5) * NAV_CELL]; }
  region() {
    const mark = new Int32Array(this.n).fill(-1);
    let best = -1, bestN = 0, id = 0;
    const q = new Int32Array(this.n);
    for (let s = 0; s < this.n; s++) {
      if (this.shut[s] || mark[s] >= 0) continue;
      let h = 0, t = 0; q[t++] = s; mark[s] = id; let cnt = 0;
      while (h < t) {
        const c = q[h++]; cnt++;
        const i = c % this.W, k = (c - i) / this.W;
        for (const [di, dk] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const ni = i + di, nk = k + dk;
          if (ni < 0 || nk < 0 || ni >= this.W || nk >= this.D) continue;
          const nc = nk * this.W + ni;
          if (!this.shut[nc] && mark[nc] < 0) { mark[nc] = id; q[t++] = nc; }
        }
      }
      if (cnt > bestN) { bestN = cnt; best = id; }
      id++;
    }
    const out = new Uint8Array(this.n);
    for (let c = 0; c < this.n; c++) out[c] = mark[c] === best ? 1 : 0;
    this.mainCount = bestN;
    return out;
  }
  reachable(x, z) { const c = this.cell(x, z); return c >= 0 && !!this.main[c]; }
  // the nearest cell of the main area to a spot (within max m), or -1
  nearest(x, z, max = 4) {
    const c0 = this.cell(x, z);
    if (c0 >= 0 && this.main[c0]) return c0;
    const ci = Math.floor(x / NAV_CELL), ck = Math.floor(z / NAV_CELL), R = Math.ceil(max / NAV_CELL);
    let best = -1, bd = 1e9;
    for (let k = Math.max(0, ck - R); k <= Math.min(this.D - 1, ck + R); k++) for (let i = Math.max(0, ci - R); i <= Math.min(this.W - 1, ci + R); i++) {
      const c = k * this.W + i;
      if (!this.main[c]) continue;
      const d = (i - ci) * (i - ci) + (k - ck) * (k - ck);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  }
  randomSpot(r) {
    for (let n = 0; n < 400; n++) { const c = Math.floor(r() * this.n); if (this.main[c]) { const [x, z] = this.mid(c); return [x + (r() - 0.5) * 0.3, z + (r() - 0.5) * 0.3]; } }
    return this.mid(this.main.indexOf(1));
  }
  // a straight line between two spots crosses only open cells
  clear(ax, az, bx, bz) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.ceil(d / (NAV_CELL * 0.45));
    for (let s = 1; s < n; s++) { const t = s / n; const c = this.cell(ax + (bx - ax) * t, az + (bz - az) * t); if (c < 0 || this.shut[c]) return false; }
    return true;
  }
  // A path of points [[x, z]…] from a to b (b itself at the end), or null. max: cells to look at, at most
  path(ax, az, bx, bz, max = 20000) {
    const s = this.nearest(ax, az), t = this.nearest(bx, bz);
    if (s < 0 || t < 0) return null;
    if (s === t || this.clear(ax, az, bx, bz)) return [[bx, bz]];
    const W = this.W, st = ++this.stamp, g = this.g, from = this.from, seen = this.seen;
    const ti = t % W, tk = (t - ti) / W;
    const H = (c) => { const i = c % W, k = (c - i) / W, dx = Math.abs(i - ti), dk = Math.abs(k - tk); return (dx + dk + (1.4142 - 2) * Math.min(dx, dk)); };
    // a binary heap of (f, cell)
    const heap = this.heap, hf = this.hf; let hn = 0;
    const push = (c, f) => { let i = hn++; while (i > 0) { const p = (i - 1) >> 1; if (hf[p] <= f) break; heap[i] = heap[p]; hf[i] = hf[p]; i = p; } heap[i] = c; hf[i] = f; };
    const pop = () => { const top = heap[0], lc = heap[--hn], lf = hf[hn]; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && hf[c + 1] < hf[c]) c++; if (hf[c] >= lf) break; heap[i] = heap[c]; hf[i] = hf[c]; i = c; } heap[i] = lc; hf[i] = lf; return top; };
    seen[s] = st; g[s] = 0; from[s] = -1; push(s, H(s));
    let found = false, looked = 0;
    const N8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
    while (hn > 0 && looked < max) {
      const c = pop(); looked++;
      if (c === t) { found = true; break; }
      const i = c % W, k = (c - i) / W, gc = g[c];
      for (const [di, dk, w] of N8) {
        const ni = i + di, nk = k + dk;
        if (ni < 0 || nk < 0 || ni >= W || nk >= this.D) continue;
        const nc = nk * W + ni;
        if (this.shut[nc]) continue;
        if (di && dk && (this.shut[k * W + ni] || this.shut[nk * W + i])) continue;     // (no cutting corners)
        const ng = gc + w;
        if (seen[nc] === st && ng >= g[nc]) continue;
        seen[nc] = st; g[nc] = ng; from[nc] = c;
        if (hn < heap.length - 1) push(nc, ng + H(nc));
      }
    }
    if (!found) return null;
    const cells = [];
    for (let c = t; c >= 0; c = from[c]) cells.push(c);
    cells.reverse();
    // pull it straight: from each point, go to the farthest one still in a clear line
    const pts = cells.map(c => this.mid(c));
    pts[pts.length - 1] = [bx, bz];
    const out = [];
    let cx = ax, cz = az, idx = 0;
    while (idx < pts.length - 1) {
      let far = idx + 1;
      for (let j = pts.length - 1; j > idx + 1; j--) if (this.clear(cx, cz, pts[j][0], pts[j][1])) { far = j; break; }
      out.push(pts[far]); cx = pts[far][0]; cz = pts[far][1]; idx = far;
    }
    if (!out.length) out.push([bx, bz]);
    return out;
  }
}

// ---------- shots ----------
// How far along a ray (o + d·t, d of length 1) the first solid box is (Infinity if none within max).
export function rayBoxes(boxes, o, d, max = 80) {
  let best = max;
  for (const b of boxes) {
    if (b.noShot) continue;
    let t0 = 0, t1 = best, ok = true;
    for (let a = 0; a < 3 && ok; a++) {
      const lo = a === 0 ? b.x0 : a === 1 ? b.y0 : b.z0, hi = a === 0 ? b.x1 : a === 1 ? b.y1 : b.z1;
      if (Math.abs(d[a]) < 1e-9) { if (o[a] < lo || o[a] > hi) ok = false; continue; }
      let ta = (lo - o[a]) / d[a], tb = (hi - o[a]) / d[a];
      if (ta > tb) { const q = ta; ta = tb; tb = q; }
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) ok = false;
    }
    if (ok && t0 < best) best = t0;
  }
  return best;
}
// where a ray first goes into a smoke cloud (Infinity if it doesn't)
export function raySmoke(smokes, o, d, now) {
  let best = Infinity;
  for (const s of smokes) {
    if (now > s.until) continue;
    const cx = s.x - o[0], cy = (s.y || 0) + 1.4 - o[1], cz = s.z - o[2];
    const t = cx * d[0] + cy * d[1] + cz * d[2];
    const dd = cx * cx + cy * cy + cz * cz - t * t, r = HD.smoke.r * 0.85;
    if (dd > r * r) continue;
    const t0 = t - Math.sqrt(r * r - dd);
    if (t0 + 2 * Math.sqrt(r * r - dd) < 0) continue;
    best = Math.min(best, Math.max(0, t0));
  }
  return best;
}
// How far along a ray a person standing at (x, y, z) is hit (or Infinity): the body an upright cylinder from the
// feet to the shoulders, the head a ball. low: sitting / crouching (shorter). tol: extra width (the host allows a
// little for lag).
export function rayPerson(o, d, x, y, z, tol = 0, low = false) {
  const r = 0.27 + tol, top = y + (low ? 1.0 : 1.42), hy = y + (low ? 1.17 : 1.6), hr = 0.16 + tol;
  let best = Infinity;
  const ox = o[0] - x, oz = o[2] - z, a = d[0] * d[0] + d[2] * d[2];
  if (a > 1e-9) {
    const b = ox * d[0] + oz * d[2], c = ox * ox + oz * oz - r * r, disc = b * b - a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      for (const t of [(-b - sq) / a, (-b + sq) / a]) {
        if (t < 0) continue;
        const py = o[1] + d[1] * t;
        if (py >= y && py <= top) { best = t; break; }
      }
    }
  }
  // in through the top or the bottom
  if (Math.abs(d[1]) > 1e-9) for (const py of [y, top]) {
    const t = (py - o[1]) / d[1];
    if (t > 0 && t < best) { const px = o[0] + d[0] * t - x, pz = o[2] + d[2] * t - z; if (px * px + pz * pz <= r * r) best = t; }
  }
  const cx = x - o[0], cy = hy - o[1], cz = z - o[2], tc = cx * d[0] + cy * d[1] + cz * d[2];
  const dd = cx * cx + cy * cy + cz * cz - tc * tc;
  if (dd <= hr * hr) { const t = tc - Math.sqrt(hr * hr - dd); if (t > 0 && t < best) best = t; }
  return best;
}
// is this pose low (sitting, crouching)? (anim code, its argument)
// sitting moves the body off its task spot (the hips over the seat, not where the feet were): metres along the way
// the person faces (+ forwards). 'back' = a bench behind them, 'front' = a picnic bench (legs under the table),
// 'chair' = a café chair. The host checks shots against it and the screens draw it (hdmodel.js animatePerson sit).
export const SIT_SHIFT = { back: -0.36, front: 0.5, chair: 0.22 };
// where a figure's body is: (x, z) moved by the sit shift (yaw: the way it faces is (−sin yaw, −cos yaw))
export function bodySpot(x, z, yaw, st) {
  const k = st && st.sit ? SIT_SHIFT[st.sit] || 0 : 0;
  return k ? [x - Math.sin(yaw) * k, z - Math.cos(yaw) * k] : [x, z];
}
export const lowPose = (anim, arg) => (anim === A.task && (POSES[arg] === 'sit' || POSES[arg] === 'crouch')) || anim === A.pick;

export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const angDiff = (a, b) => { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; };
