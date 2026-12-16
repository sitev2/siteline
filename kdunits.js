// Kingdoms: the troops' rules and how they get about. No three.js, no page: the host (kdhost.js) runs it, the screens read
// the stats from it (the stats card), check_kingdoms.mjs tests it.
// - KD_UNITS: every troop type's numbers (health, attack, armour, range, speed, sight, training time) and what it beats
//   (strong) / loses to (weak): the classic counters (spears beat horses, horses beat archers, archers beat foot soldiers
//   at range, swords beat spears). Stage 2 (v7.8) trains the first four from the castle; more come with research (stage 4).
// - NavGrid: the walking grid (one cell per 2 m height-grid cell): sea, rock and steep ground are closed, castles (and later
//   buildings) are blocked out. flow(x, z) = a "flow field" towards a spot (one route search shared by a whole group).
// - formation(): where each of a group goes round the spot they were sent to (soldiers in front, archers behind).
import { KD_SIZE, KD_CELL, ROCK, heightAt, kindAt } from './kdmap.js';

// vs: damage × against a type (the counters); bld: damage × against buildings and castles; pierce: armour counts half;
// splash: m round where it lands; min: closest it can shoot; need: research; at: where it is trained; carry: a ship's room
export const KD_UNITS = {
  worker: {
    name: 'Worker', role: 'work', hp: 60, atk: 4, arm: 0, range: 1.3, rate: 1.3, speed: 3.3, sight: 14, train: 6, cost: { food: 30 }, bld: 0.4,
    vs: {}, strong: [], weak: ['swordsman', 'spearman', 'archer', 'knight'],
    desc: 'Gathers wood, stone, gold and food, and builds. Only fights when it has to.',
  },
  swordsman: {
    name: 'Swordsman', role: 'foot', hp: 150, atk: 15, arm: 4, range: 1.5, rate: 1.0, speed: 2.9, sight: 16, train: 10, cost: { food: 40, gold: 20 }, bld: 0.35,
    vs: { spearman: 1.5, worker: 1.5, crossbowman: 1.3, ram: 1.5, catapult: 1.5, trebuchet: 1.5 }, strong: ['spearman', 'worker', 'crossbowman'], weak: ['archer', 'knight'],
    desc: 'Mail, a sword and a shield. Tough in a fight up close; archers wear it down from afar.',
  },
  spearman: {
    name: 'Spearman', role: 'foot', hp: 115, atk: 11, arm: 2, range: 2.3, rate: 1.1, speed: 3.0, sight: 16, train: 9, cost: { food: 35, wood: 15 }, bld: 0.3,
    vs: { knight: 3 }, strong: ['knight'], weak: ['swordsman', 'archer'],
    desc: 'A long spear: keeps riders at bay and hits from a little further than a sword.',
  },
  archer: {
    name: 'Archer', role: 'ranged', hp: 70, atk: 9, arm: 0, range: 18, rate: 1.6, speed: 3.1, sight: 22, train: 11, cost: { food: 30, wood: 25 }, bld: 0.08,
    vs: { swordsman: 1.6, spearman: 1.6, worker: 1.2 }, strong: ['swordsman', 'spearman'], weak: ['knight', 'swordsman'],
    desc: 'Shoots from far behind the line. Weak up close: keep it behind your soldiers.',
  },
  knight: {
    name: 'Knight', role: 'horse', hp: 220, atk: 18, arm: 5, range: 1.8, rate: 1.1, speed: 5.4, sight: 18, train: 16, cost: { food: 80, gold: 60 }, bld: 0.25, need: 'horses',
    vs: { archer: 2, crossbowman: 2, worker: 2, catapult: 2, trebuchet: 2 }, strong: ['archer', 'crossbowman', 'catapult'], weak: ['spearman'],
    desc: 'A rider in armour: fast, hits hard and rides down archers. Spears stop it.',
  },
  crossbowman: {
    name: 'Crossbowman', role: 'ranged', hp: 85, atk: 16, arm: 1, range: 20, rate: 2.4, speed: 2.9, sight: 23, train: 13, cost: { food: 40, wood: 30, gold: 20 }, bld: 0.15, pierce: true, need: 'crossbows',
    vs: { knight: 1.5, swordsman: 1.3 }, strong: ['knight', 'swordsman'], weak: ['swordsman', 'archer'],
    desc: 'Slow to load, but its bolts go through armour: good against knights.',
  },
  ram: {
    name: 'Battering ram', role: 'siege', hp: 520, atk: 50, arm: 10, range: 1.8, rate: 2.5, speed: 1.8, sight: 12, train: 20, cost: { wood: 120, gold: 40 }, bld: 3, need: 'siegecraft', onlyBld: true,
    vs: {}, strong: [], weak: ['swordsman', 'knight'],
    desc: 'A roofed log on wheels for gates, walls and castles. Arrows bounce off it; swords don\'t.',
  },
  catapult: {
    name: 'Catapult', role: 'siege', hp: 200, atk: 40, arm: 2, range: 30, min: 6, rate: 4.5, splash: 3, speed: 1.6, sight: 30, train: 25, cost: { wood: 150, stone: 60, gold: 80 }, bld: 2, need: 'siegecraft',
    vs: {}, strong: [], weak: ['knight', 'swordsman'],
    desc: 'Hurls stones over walls: smashes buildings and hits everyone where they land.',
  },
  trebuchet: {
    name: 'Trebuchet', role: 'siege', hp: 240, atk: 110, arm: 2, range: 46, min: 10, rate: 8, splash: 2, speed: 1.2, sight: 46, train: 32, cost: { wood: 200, stone: 100, gold: 150 }, bld: 2.5, unitMul: 0.25, need: 'trebuchets',
    vs: {}, strong: [], weak: ['knight', 'swordsman'],
    desc: 'The biggest siege engine: knocks down castles from very far away. Slow and helpless up close.',
  },
  boat: {
    name: 'Transport boat', role: 'ship', hp: 300, atk: 0, arm: 3, range: 0, rate: 1, speed: 5.2, sight: 18, train: 15, cost: { wood: 90, gold: 20 }, bld: 0, carry: 10, need: 'shipbuilding',
    vs: {}, strong: [], weak: ['warship'],
    desc: 'Carries up to 10 troops across the sea.',
  },
  warship: {
    name: 'Warship', role: 'ship', hp: 600, atk: 16, arm: 4, range: 22, rate: 1.6, speed: 4.2, sight: 26, train: 25, cost: { wood: 180, gold: 80 }, bld: 0.6, need: 'warships',
    vs: { boat: 2, warship: 1.2 }, strong: ['boat'], weak: [],
    desc: 'Archers on deck: sinks boats and shoots at anyone near the shore.',
  },
};
export const KD_UNIT_IDS = Object.keys(KD_UNITS);
export const unitIndex = (type) => KD_UNIT_IDS.indexOf(type);
// what a unit is doing (sent to the screens as a number)
// (3 and 6–10: workers' jobs; 9 and 10 carry a load home, drawn on their back)
export const ST = { idle: 0, wander: 1, march: 2, chop: 3, fight: 4, dead: 5, build: 6, farm: 7, dig: 8, carryWood: 9, carryStone: 10, walk: 11, aboard: 12, sail: 13, attack: 14 };
export const ST_NAME = ['Standing guard', 'Wandering about', 'Marching to orders', 'Chopping wood', 'Fighting', 'Fallen', 'Building', 'Farming', 'Digging stone', 'Carrying wood home', 'Carrying stone home', 'Going to work', 'On a boat', 'Sailing', 'Going to fight'];
export const WORKING = new Set([ST.chop, ST.build, ST.farm, ST.dig]);
export const UNIT_R = 0.45;           // a unit's body radius (m): they keep about two of these apart
export const isShip = (type) => KD_UNITS[type] && KD_UNITS[type].role === 'ship';
export const isSiege = (type) => KD_UNITS[type] && KD_UNITS[type].role === 'siege';
// how hard one hit lands: attack (+ blacksmith) × the counter, less the target's armour (+ its blacksmith, + plate armour)
export function hitDamage(att, target, attBoost = 0, defBoost = 0) {
  const A = KD_UNITS[att], D = KD_UNITS[target];
  const mul = (A.vs[target] || 1) * (A.unitMul || 1) * (A.onlyBld ? 0 : 1);
  const arm = (D.arm + defBoost) * (A.pierce ? 0.5 : 1) * (A.role === 'ranged' && D.role === 'siege' ? 2.5 : 1);
  return (A.atk + attBoost) * mul * 10 / (10 + arm);
}

// ---------- the walking grid ----------
export const NAV_N = KD_SIZE / KD_CELL;          // 160 cells a side
const FREE = 0, SEA = 1, HARD = 2, BLOCK = 3;
const INF = 1e9;
const NB = [[1, 0, 10], [-1, 0, 10], [0, 1, 10], [0, -1, 10], [1, 1, 14], [-1, 1, 14], [1, -1, 14], [-1, -1, 14]];

export class NavGrid {
  // opts.sea: the grid for ships (open water is free, everything else closed)
  constructor(map, opts = {}) {
    this.map = map;
    const N = NAV_N;
    this.N = N;
    this.sea = !!opts.sea;
    this.owner = new Int16Array(N * N).fill(-1);  // whose building stands on a cell (soldiers can plan to break through it)
    this.base = new Uint8Array(N * N);       // the ground: free / sea / rock-or-steep
    this.block = new Uint16Array(N * N);     // how many things stand on each cell (castles, buildings, walls)
    this.gate = new Int16Array(N * N).fill(-1);   // a finished gate: open for its kingdom only (−1: no gate)
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i + 0.5) * KD_CELL, z = (j + 0.5) * KD_CELL;
      const y = heightAt(map, x, z);
      let lo = Infinity, hi = -Infinity;
      for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const h = heightAt(map, x + dx, z + dz); if (h < lo) lo = h; if (h > hi) hi = h; }
      if (this.sea) this.base[j * N + i] = y < -0.6 && hi < -0.15 && i > 0 && j > 0 && i < N - 1 && j < N - 1 ? FREE : HARD;
      else this.base[j * N + i] = y < 0.1 || lo < 0.02 ? SEA : kindAt(map, x, z) === ROCK || hi - lo > 1.7 ? HARD : FREE;
    }
    this.cache = new Map();                   // flow fields by target cell (a few kept)
    this.ver = 0;                             // goes up whenever something is blocked or freed
  }
  cell(x, z) { const N = this.N, i = Math.floor(x / KD_CELL), j = Math.floor(z / KD_CELL); return i < 0 || j < 0 || i >= N || j >= N ? -1 : j * N + i; }
  centre(c) { return { x: ((c % this.N) + 0.5) * KD_CELL, z: (Math.floor(c / this.N) + 0.5) * KD_CELL }; }
  // k: whose troop asks (a kingdom's own gates are open to it; −1: nobody's)
  freeCell(c, k = -1) { return c >= 0 && this.base[c] === FREE && !this.block[c] && (this.gate[c] < 0 || this.gate[c] === k); }
  free(x, z, k = -1) { return this.freeCell(this.cell(x, z), k); }
  isSea(x, z) { const c = this.cell(x, z); return c < 0 || this.base[c] === SEA; }
  // block (+1) or free (−1) every cell whose middle lies within r of (x, z)
  mark(x, z, r, d = 1) {
    const N = this.N, i0 = Math.max(0, Math.floor((x - r) / KD_CELL)), i1 = Math.min(N - 1, Math.floor((x + r) / KD_CELL));
    const j0 = Math.max(0, Math.floor((z - r) / KD_CELL)), j1 = Math.min(N - 1, Math.floor((z + r) / KD_CELL));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cx = (i + 0.5) * KD_CELL - x, cz = (j + 0.5) * KD_CELL - z;
      if (cx * cx + cz * cz <= r * r) { const c = j * N + i; this.block[c] = Math.max(0, this.block[c] + d); }
    }
    this.ver++; this.cache.clear();
  }
  // block (+1) or free (−1) a list of cells (buildings, walls); own = whose they are (−1 to forget)
  markCells(cells, d = 1, own = null) { for (const c of cells) { this.block[c] = Math.max(0, this.block[c] + d); if (own !== null) this.owner[c] = own; } this.ver++; this.cache.clear(); }
  // a cell someone else's soldiers could break through (another kingdom's building, wall or gate)
  breachable(c, k) { return c >= 0 && this.base[c] === FREE && this.owner[c] >= 0 && this.owner[c] !== k && (this.block[c] > 0 || (this.gate[c] >= 0 && this.gate[c] !== k)); }
  // cells that are a gate of kingdom k (k = −1: not a gate any more)
  setGate(cells, k) { for (const c of cells) this.gate[c] = k; this.ver++; this.cache.clear(); }
  // the nearest free cell's middle to (x, z) (searching outwards; null if none within `max` m). skip: cells not to use
  nearestFree(x, z, max = 40, skip = null, k = -1) {
    const c0 = this.cell(Math.max(0, Math.min(KD_SIZE - 0.01, x)), Math.max(0, Math.min(KD_SIZE - 0.01, z)));
    if (this.freeCell(c0, k) && !(skip && skip.has(c0))) return this.centre(c0);
    const N = this.N, ci = c0 % N, cj = Math.floor(c0 / N), R = Math.ceil(max / KD_CELL);
    let best = null, bd = Infinity;
    for (let r = 1; r <= R && !best; r++) {
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= N || j >= N) continue;
        const c = j * N + i;
        if (!this.freeCell(c, k) || (skip && skip.has(c))) continue;
        const p = this.centre(c), d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (d < bd) { bd = d; best = p; }
      }
    }
    return best;
  }
  // the nearest free cell to (x, z) (within `max` m) that also passes test(c); returns its middle (+ .cell, + .v = what
  // the test returned) or null. Searches outwards ring by ring and takes the nearest of the first ring with a match.
  nearestWhere(x, z, max, test, k = -1) {
    const N = this.N, ci = Math.floor(x / KD_CELL), cj = Math.floor(z / KD_CELL), R = Math.ceil(max / KD_CELL);
    let best = null, bd = Infinity;
    for (let r = 0; r <= R; r++) {
      for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r || i < 0 || j < 0 || i >= N || j >= N) continue;
        const c = j * N + i;
        if (!this.freeCell(c, k)) continue;
        const p = this.centre(c), d = (p.x - x) * (p.x - x) + (p.z - z) * (p.z - z);
        if (d >= bd || d > max * max) continue;
        const v = test(c, p);
        if (v) { bd = d; best = { x: p.x, z: p.z, cell: c, v }; }
      }
      // a match in this ring: one further out can still be nearer (corners), so look one ring more, then stop
      if (best && r * KD_CELL > Math.sqrt(bd) + KD_CELL) break;
    }
    return best;
  }
  // steering: the farthest point along a field's way (up to `reach` m) that can be gone to in a straight line from
  // (x, z) — so ships head for where they are going instead of zig-zagging from cell to cell
  ahead(f, x, z, reach = 18, who = -1) {
    let p = this.next(f, x, z);
    if (!p) return null;
    let q = p;
    for (let n = 0; n < 12 && q.cell !== f.cell; n++) {
      q = this.next(f, q.x, q.z);
      if (!q || Math.hypot(q.x - x, q.z - z) > reach || !this.line(x, z, q.x, q.z, who)) break;
      p = q;
    }
    return p;
  }
  // can you walk straight from a to b? (checked every half metre)
  line(ax, az, bx, bz, who = -1) {
    const d = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(d / 0.5));
    for (let k = 1; k <= n; k++) if (!this.free(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n, who)) return false;
    return true;
  }
  // a flow field to (x, z): every reachable cell's walking cost to it (10 a straight step, 14 diagonal).
  // No cutting corners past a closed cell. Kept for re-use (the last 12 targets) until the grid changes.
  // k: whose troops walk it (their own gates are open). breach: through other kingdoms' walls, gates and buildings too
  // (at a cost: round them when that is shorter), for soldiers who will knock them down
  flow(x, z, k = -1, breach = false) {
    const t = this.nearestFree(x, z, 40, null, k);
    if (!t) return null;
    const tc = this.cell(t.x, t.z), key = (tc * 16 + k + 1) * 2 + (breach ? 1 : 0);
    let f = this.cache.get(key);
    if (f) { this.cache.delete(key); this.cache.set(key, f); return f; }
    const N = this.N, dist = new Float32Array(N * N).fill(INF);
    const heap = new Heap();
    dist[tc] = 0; heap.push(tc, 0);
    while (heap.size) {
      const [c, d] = heap.pop();
      if (d > dist[c]) continue;
      const i = c % N, j = (c - i) / N;
      for (const [di, dj, w] of NB) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
        const n = nj * N + ni;
        const open = this.freeCell(n, k), wall = !open && breach && this.breachable(n, k);
        if (!open && !wall) continue;
        if (di && dj && (wall || !this.freeCell(j * N + ni, k) || !this.freeCell(nj * N + i, k))) continue;
        const nd = d + w + (wall ? 70 : 0);
        if (nd < dist[n]) { dist[n] = nd; heap.push(n, nd); }
      }
    }
    f = { dist, x: t.x, z: t.z, cell: tc, ver: this.ver, k, breach };
    this.cache.set(key, f);
    if (this.cache.size > 24) this.cache.delete(this.cache.keys().next().value);
    return f;
  }
  // how far (x, z) is from the field's spot, walking (metres; Infinity: it can't get there)
  left(f, x, z) { const c = this.cell(x, z); return !f || c < 0 || f.dist[c] >= INF ? Infinity : f.dist[c] / 10 * KD_CELL; }
  // can (x, z) walk to the field's spot at all?
  reach(f, x, z) { const c = this.cell(x, z); return !!f && c >= 0 && f.dist[c] < INF; }
  // the way to go from (x, z) along a field: the middle of the best neighbouring cell (or the spot itself when close)
  next(f, x, z) {
    const c = this.cell(x, z);
    if (c < 0 || !f) return null;
    if (c === f.cell) return { x: f.x, z: f.z, cell: c };
    const N = this.N, i = c % N, j = (c - i) / N;
    let best = -1, bd = f.dist[c] < INF ? f.dist[c] : INF;
    for (const [di, dj] of NB) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= N || nj >= N) continue;
      const n = nj * N + ni;
      if (f.dist[n] < bd && (!di || !dj || (this.freeCell(n, f.k) && this.freeCell(j * N + ni, f.k) && this.freeCell(nj * N + i, f.k)))) { bd = f.dist[n]; best = n; }
    }
    if (best < 0) return null;
    const p = this.centre(best);
    p.cell = best;
    return p;
  }
}

// a small binary heap of (cell, cost)
class Heap {
  constructor() { this.c = []; this.d = []; }
  get size() { return this.c.length; }
  push(c, d) {
    const C = this.c, D = this.d;
    let k = C.length;
    C.push(c); D.push(d);
    while (k > 0) { const p = (k - 1) >> 1; if (D[p] <= d) break; C[k] = C[p]; D[k] = D[p]; k = p; }
    C[k] = c; D[k] = d;
  }
  pop() {
    const C = this.c, D = this.d, top = [C[0], D[0]], c = C.pop(), d = D.pop(), n = C.length;
    if (n) {
      let k = 0;
      for (;;) {
        let m = 2 * k + 1;
        if (m >= n) break;
        if (m + 1 < n && D[m + 1] < D[m]) m++;
        if (D[m] >= d) break;
        C[k] = C[m]; D[k] = D[m]; k = m;
      }
      C[k] = c; D[k] = d;
    }
    return top;
  }
}

// where each of a group stands round (x, z): rows facing the way they marched (fx, fz), soldiers up front, archers
// next, workers at the back; each row as wide as the group is deep ×2. Returns [{ u, x, z }] (u = the unit given)
const RANK = { horse: 0, foot: 0, ranged: 1, siege: 2, work: 3, ship: 0 };
export function formation(nav, units, x, z, fx, fz) {
  const n = units.length, k = units.length ? units[0].k ?? -1 : -1;
  if (!n) return [];
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl; fz /= fl;
  const rx = -fz, rz = fx;               // to the right of the way they face
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * 2))), gap = 1.7;
  const list = [...units].sort((a, b) => (RANK[KD_UNITS[a.type].role] ?? 3) - (RANK[KD_UNITS[b.type].role] ?? 3));
  const out = [], used = new Set();
  for (let r = 0; r * cols < n; r++) {
    const row = list.slice(r * cols, r * cols + cols);
    // within a row: left to right as they stand now, so they don't cross over
    row.sort((a, b) => ((a.x - x) * rx + (a.z - z) * rz) - ((b.x - x) * rx + (b.z - z) * rz));
    row.forEach((u, c) => {
      const off = (c - (row.length - 1) / 2) * gap;
      let px = x + rx * off - fx * r * gap, pz = z + rz * off - fz * r * gap;
      // a place on closed ground (a tree-less rock, the sea, a wall): the nearest open cell nobody else was moved to
      const clash = out.some(o => Math.abs(o.x - px) < 0.8 && Math.abs(o.z - pz) < 0.8);
      if (!nav.free(px, pz, k) || clash) { const p = nav.nearestFree(px, pz, 16, used, k); if (p) { px = p.x; pz = p.z; } else { px = x + (c - row.length / 2) * 0.3; pz = z - r * 0.3; } }
      used.add(nav.cell(px, pz));
      out.push({ u, x: Math.max(0.5, Math.min(KD_SIZE - 0.5, px)), z: Math.max(0.5, Math.min(KD_SIZE - 0.5, pz)) });
    });
  }
  return out;
}

// how far a unit gets in one step on this ground (forests slow you a little)
export function stepSpeed(map, type, x, z) {
  const k = kindAt(map, x, z);
  return KD_UNITS[type].speed * (k === 3 ? 0.8 : 1);
}
