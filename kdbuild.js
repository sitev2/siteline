// Kingdoms: buildings and resources (no three.js: the host, the screens and check_kingdoms.mjs all use it). Stage 3 (v7.9).
// Four resources: gold, wood, stone, food. Every building has three tiers (upgrades), a cost per tier, health, a footprint
// (metres, before turning: w across, d deep; turned in quarter turns), how long it takes a worker to build, and what it
// does. Buildings go "freely" anywhere on your own land: within reach of your castle or of your other buildings, on dry
// ground (a mine next to rocks, a port on the coast with its pier over the water), away from enemy land.
import { KD_SIZE, KD_CELL, WATER, ROCK, heightAt, kindAt } from './kdmap.js';

export const RES = ['gold', 'wood', 'stone', 'food'];
export const RES_NAME = { gold: 'Gold', wood: 'Wood', stone: 'Stone', food: 'Food' };
export const START_RES = { gold: 150, wood: 200, stone: 100, food: 200 };

// cost: one per tier (tier 1 = building it, 2 and 3 = upgrades). hp: tier 1 health (+35 % a tier). time: worker-seconds
// to build (upgrades: the same again × the tier). w × d: the footprint; solid: the part nobody walks through ([w, d, off]:
// off = how far back from the middle it sits; the rest, e.g. a farm's fields, is open ground). jobs: workers it takes.
export const KD_BUILD = {
  house: {
    name: 'House', w: 6, d: 6, hp: 450, time: 14, cap: [5, 4, 4],
    cost: [{ wood: 40 }, { wood: 40, stone: 20 }, { wood: 30, stone: 60 }],
    desc: 'Room for 5 more troops (+4 with each upgrade). Workers can drop wood and stone here.',
  },
  farm: {
    name: 'Farm', w: 12, d: 12, solid: [5, 5, 3.5], hp: 350, time: 16, jobs: [2, 3, 4], rate: [0.5, 0.65, 0.8],
    cost: [{ wood: 50 }, { wood: 50, gold: 30 }, { wood: 60, gold: 80 }],
    desc: 'Workers grow food in its fields (2 at first, up to 4).',
  },
  mine: {
    name: 'Mine', w: 8, d: 8, hp: 600, time: 20, jobs: [3, 4, 5], rate: [0.3, 0.4, 0.5], gold: [0.15, 0.2, 0.28], rock: true,
    cost: [{ wood: 70 }, { wood: 60, stone: 40 }, { wood: 60, stone: 80, gold: 60 }],
    desc: 'Built against rocks: workers dig stone and some gold.',
  },
  barracks: {
    name: 'Barracks', w: 11, d: 8, hp: 900, time: 26, train: ['swordsman', 'spearman', 'archer', 'crossbowman', 'knight'], speed: [1, 0.85, 0.7],
    cost: [{ wood: 100, stone: 40 }, { wood: 80, stone: 80, gold: 60 }, { stone: 140, gold: 140 }],
    desc: 'Trains swordsmen, spearmen and archers; crossbowmen and knights after research (faster with each upgrade).',
  },
  tower: {
    name: 'Tower', w: 4, d: 4, hp: 750, time: 18, range: [22, 26, 30], shot: [12, 17, 23], rate: 1.6,
    cost: [{ wood: 40, stone: 70 }, { stone: 80, gold: 40 }, { stone: 120, gold: 90 }],
    desc: 'A stone watchtower with archers on top: shoots at enemies in range.',
  },
  wall: {
    name: 'Wall', w: 2, d: 2, hp: 400, time: 3, wall: true,
    cost: [{ stone: 6 }, { stone: 8 }, { stone: 12 }],
    desc: 'Stone wall, built in a line (click where it starts, then where it ends). Blocks enemies until broken.',
  },
  gate: {
    name: 'Gate', w: 6, d: 2, hp: 800, time: 12, gate: true,
    cost: [{ wood: 30, stone: 30 }, { stone: 50, gold: 20 }, { stone: 80, gold: 50 }],
    desc: 'A gate for your walls: your troops walk through, enemies have to break it.',
  },
  blacksmith: {
    name: 'Blacksmith', w: 8, d: 7, hp: 650, time: 22, boost: [1, 2, 3],
    cost: [{ wood: 80, stone: 50, gold: 40 }, { stone: 60, gold: 100 }, { stone: 100, gold: 200 }],
    desc: 'Better weapons and armour: +1 attack and +1 armour for all your troops (+2, +3 when upgraded).',
  },
  market: {
    name: 'Market', w: 9, d: 9, hp: 600, time: 20, income: [0.4, 0.7, 1.0], trade: [0.4, 0.5, 0.6],
    cost: [{ wood: 100, gold: 40 }, { wood: 60, stone: 40, gold: 60 }, { stone: 80, gold: 120 }],
    desc: 'Brings in gold by itself, and trades wood, stone and food for gold (and back).',
  },
  port: {
    name: 'Port', w: 10, d: 10, solid: [10, 5, 2.5], hp: 650, time: 22, fish: [0.3, 0.45, 0.6], coast: true, train: ['boat', 'warship'], speed: [1, 0.85, 0.7],
    cost: [{ wood: 120 }, { wood: 80, stone: 40 }, { wood: 80, stone: 60, gold: 80 }],
    desc: 'On the coast, its pier over the water: fishing boats bring food, and it builds transport boats and warships (after research).',
  },
  workshop: {
    name: 'Siege workshop', w: 11, d: 10, hp: 800, time: 28, train: ['ram', 'catapult', 'trebuchet'], speed: [1, 0.85, 0.7],
    cost: [{ wood: 120, stone: 60, gold: 60 }, { wood: 100, gold: 100 }, { wood: 100, stone: 60, gold: 160 }],
    desc: 'Builds siege engines: battering rams and catapults (after Siegecraft), trebuchets (after Trebuchets).',
  },
};
export const KD_BUILD_IDS = Object.keys(KD_BUILD);

// research (stage 4, v8.0): done at the castle, one at a time. need: research that has to come first
export const RESEARCH = {
  masonry: { name: 'Masonry', cost: { stone: 80, gold: 60 }, time: 35, desc: 'Tier 2 for every building.' },
  architecture: { name: 'Architecture', cost: { stone: 150, gold: 150 }, time: 50, need: 'masonry', desc: 'Tier 3 for every building.' },
  fletching: { name: 'Fletching', cost: { wood: 100, gold: 80 }, time: 35, desc: 'Archers, crossbowmen, towers and the castle shoot 3 m further and +2 harder.' },
  crossbows: { name: 'Crossbows', cost: { wood: 120, gold: 100 }, time: 40, desc: 'Crossbowmen at the barracks: bolts that go through armour.' },
  horses: { name: 'Horse breeding', cost: { food: 150, gold: 100 }, time: 40, desc: 'Knights at the barracks: fast riders that ride down archers.' },
  plate: { name: 'Plate armour', cost: { stone: 100, gold: 150 }, time: 50, need: 'masonry', desc: '+2 armour for every soldier.' },
  siegecraft: { name: 'Siegecraft', cost: { wood: 150, stone: 50, gold: 80 }, time: 45, desc: 'Battering rams and catapults at the siege workshop.' },
  trebuchets: { name: 'Trebuchets', cost: { wood: 200, stone: 100, gold: 150 }, time: 60, need: 'siegecraft', desc: 'Trebuchets at the siege workshop: they knock castles down from very far away.' },
  shipbuilding: { name: 'Shipbuilding', cost: { wood: 150, gold: 50 }, time: 35, desc: 'Transport boats at the port: carry 10 troops across the sea.' },
  warships: { name: 'Warships', cost: { wood: 200, gold: 120 }, time: 50, need: 'shipbuilding', desc: 'Warships at the port: archers on deck that sink boats.' },
  farming: { name: 'Crop rotation', cost: { wood: 80, gold: 60 }, time: 30, desc: 'Farms grow 30% more.' },
  mining: { name: 'Deep mining', cost: { wood: 100, gold: 80 }, time: 30, desc: 'Mines dig 30% more.' },
};
export const RESEARCH_IDS = Object.keys(RESEARCH);
// what an upgrade to a tier needs researched first
export const TIER_NEEDS = { 2: 'masonry', 3: 'architecture' };
export const buildIndex = (t) => KD_BUILD_IDS.indexOf(t);
export const TIERS = 3;
export const REACH = { castle: 62, building: 24, enemy: 26, gap: 1.0 };   // own land; how close to someone else's things
export const CAP = { base: 15, max: 80 };
export const GOLD_FOR = { load: 2, built: 10, upgraded: 20, income: 0.5, kill: 4, killShare: 0.1, wreck: 0.15, research: 15 };   // gold earned for doing things (income: castle, a second; kill: + killShare of what it cost; wreck: of what a building cost)
export const DROP_TYPES = ['house'];                                          // where workers may drop wood and stone (and the castle)
export const NODE = { tree: 40, rock: 70, treeRegrow: 240, treeJobs: 2, rockJobs: 3, load: 10, chop: 2, dig: 1.5 };
export const BUILDERS = 4;                                                    // workers on one building at once

export const costOf = (type, tier) => KD_BUILD[type].cost[Math.min(TIERS, Math.max(1, tier)) - 1];
export function canAfford(res, cost, n = 1) { for (const r of RES) if ((cost[r] || 0) * n > (res[r] || 0) + 1e-9) return false; return true; }
export function pay(res, cost, n = 1) { for (const r of RES) res[r] = (res[r] || 0) - (cost[r] || 0) * n; }
export function refund(res, cost, k = 1) { for (const r of RES) res[r] = (res[r] || 0) + Math.floor((cost[r] || 0) * k); }
export const costText = (cost, n = 1) => RES.filter(r => cost[r]).map(r => `${Math.round(cost[r] * n)} ${r}`).join(', ');
export const hpOf = (type, tier) => Math.round(KD_BUILD[type].hp * (1 + 0.35 * (Math.max(1, tier) - 1)));

// the footprint once turned: rot 0–3 quarter turns; returns half sizes along x and z
export function halfSize(type, rot) { const B = KD_BUILD[type]; return rot & 1 ? [B.d / 2, B.w / 2] : [B.w / 2, B.d / 2]; }
// the solid part's rectangle: { x0, z0, x1, z1 } (a farm's barn, a port's land end)
export function solidRect(type, x, z, rot) {
  const B = KD_BUILD[type];
  if (!B.solid) { const [hx, hz] = halfSize(type, rot); return { x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz }; }
  const [sw, sd, off] = B.solid;
  // "back" = −d in the building's own frame; rot turns that frame by quarter turns (0: back = −z)
  const bx = [0, -1, 0, 1][rot & 3], bz = [-1, 0, 1, 0][rot & 3];
  const cx = x + bx * off, cz = z + bz * off, hw = (rot & 1 ? sd : sw) / 2, hd = (rot & 1 ? sw : sd) / 2;
  return { x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd };
}
// the grid cells (2 m) whose middles fall inside a rectangle
export function rectCells(r, N = KD_SIZE / KD_CELL) {
  const out = [];
  const i0 = Math.max(0, Math.ceil(r.x0 / KD_CELL - 0.5)), i1 = Math.min(N - 1, Math.floor(r.x1 / KD_CELL - 0.5));
  const j0 = Math.max(0, Math.ceil(r.z0 / KD_CELL - 0.5)), j1 = Math.min(N - 1, Math.floor(r.z1 / KD_CELL - 0.5));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) out.push(j * N + i);
  return out;
}
// the cells a wall from a to b covers (one cell wide, never only touching at a corner: no gaps to slip through), at most `max`
export function wallCells(ax, az, bx, bz, max = 40, N = KD_SIZE / KD_CELL) {
  const i0 = Math.floor(ax / KD_CELL), j0 = Math.floor(az / KD_CELL), i1 = Math.floor(bx / KD_CELL), j1 = Math.floor(bz / KD_CELL);
  const steps = Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0)), out = [];
  const put = (i, j) => { if (i >= 0 && j >= 0 && i < N && j < N && out.length < max) { const c = j * N + i; if (!out.includes(c)) out.push(c); } };
  let pi = i0, pj = j0;
  put(pi, pj);
  for (let s = 1; s <= steps; s++) {
    const ni = i0 + Math.round((s * (i1 - i0)) / steps), nj = j0 + Math.round((s * (j1 - j0)) / steps);
    if (ni !== pi && nj !== pj) put(ni, pj);
    put(ni, nj);
    pi = ni; pj = nj;
  }
  return out;
}

// is this spot on my land? (near my castle or one of my finished-or-building non-wall buildings), and away from others'
export function ownLand(kings, buildings, k, x, z) {
  let mine = Math.hypot(k.x - x, k.z - z) <= REACH.castle;
  for (const q of kings) if (q !== k && !q.out && Math.hypot(q.x - x, q.z - z) < REACH.castle * 0.75) return false;
  for (const b of buildings) {
    if (KD_BUILD[b.type].wall) continue;
    const d = Math.hypot(b.x - x, b.z - z);
    if (b.k === k.i) { if (d <= REACH.building) mine = true; }
    else if (d < REACH.enemy) return false;
  }
  return mine;
}

// can kingdom k put a building of this type here? nav: the walking grid (blocked cells, troops don't matter: they are
// moved aside). Returns '' when it can, else why not (a short reason for the screen)
export function placeProblem(map, nav, kings, buildings, k, type, x, z, rot) {
  const B = KD_BUILD[type];
  if (!B) return 'unknown';
  const [hx, hz] = halfSize(type, rot);
  if (x - hx < 4 || z - hz < 4 || x + hx > KD_SIZE - 4 || z + hz > KD_SIZE - 4) return 'edge';
  if (!ownLand(kings, buildings, k, x, z)) return 'land';
  const all = rectCells({ x0: x - hx, z0: z - hz, x1: x + hx, z1: z + hz });
  const solid = new Set(rectCells(solidRect(type, x, z, rot)));
  let lo = Infinity, hi = -Infinity, sea = 0, land = 0;
  for (const c of all) {
    const p = nav.centre(c);
    if (nav.block[c] || (nav.gate && nav.gate[c] >= 0)) return 'busy';
    const y = heightAt(map, p.x, p.z), kind = kindAt(map, p.x, p.z);
    const wet = nav.base[c] === 1;
    if (wet) sea++; else land++;
    if (B.coast) { if (solid.has(c) && wet) return 'water'; }
    else if (wet) return 'water';
    if (!wet && (nav.base[c] === 2 || kind === ROCK)) return 'rock';
    if (!wet) { if (y < lo) lo = y; if (y > hi) hi = y; }
  }
  if (hi - lo > (B.wall ? 3 : 2.4)) return 'steep';
  if (B.coast && (sea < all.length * 0.3 || land < 4)) return 'coast';
  if (B.rock) {
    // a mine needs rock right next to it
    let rock = 0;
    const R = { x0: x - hx - 5, z0: z - hz - 5, x1: x + hx + 5, z1: z + hz + 5 };
    for (const c of rectCells(R)) { const p = nav.centre(c); if (nav.base[c] === 2 || kindAt(map, p.x, p.z) === ROCK) rock++; }
    if (rock < 4) return 'norock';
  }
  // don't build on top of castles
  for (const q of kings) if (Math.abs(q.x - x) < hx + 13 && Math.abs(q.z - z) < hz + 13) return 'busy';
  return '';
}
export const PLACE_WHY = {
  edge: 'Too close to the edge of the map', land: 'Not on your land: build near your castle or your other buildings, away from others',
  busy: 'Something is already there', water: 'It can\'t stand in the water', rock: 'Not on the rocks', steep: 'The ground is too steep',
  coast: 'A port goes on the coast, its pier over the water', norock: 'A mine has to go right next to rocks', unknown: 'You can\'t build that',
  money: 'Not enough resources',
};
// a worker's job spot round a building: the open ground just outside its solid part, nearest to (fx, fz)
export function besideSpot(nav, type, x, z, rot, fx, fz, k = -1) {
  const r = solidRect(type, x, z, rot);
  let best = null, bd = Infinity;
  for (let a = r.x0 - 1; a <= r.x1 + 1.01; a += 1) for (const b of [r.z0 - 1, r.z1 + 1]) consider(a, b);
  for (let b = r.z0 - 1; b <= r.z1 + 1.01; b += 1) for (const a of [r.x0 - 1, r.x1 + 1]) consider(a, b);
  function consider(a, b) { if (!nav.free(a, b, k)) return; const d = (a - fx) * (a - fx) + (b - fz) * (b - fz); if (d < bd) { bd = d; best = { x: a, z: b }; } }
  return best;
}
// how close (m) a worker has to stand to a building to work on it
export function nearBuilding(type, x, z, rot, px, pz, reach = 1.8) {
  const r = solidRect(type, x, z, rot);
  const dx = Math.max(r.x0 - px, 0, px - r.x1), dz = Math.max(r.z0 - pz, 0, pz - r.z1);
  return Math.hypot(dx, dz) <= reach;
}
export { WATER };
