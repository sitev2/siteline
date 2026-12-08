// Kingdoms: the maps. No three.js, no page: the host, the home server, the screens and
// check_kingdoms.mjs all build the same map from these numbers. Every map is an island world KD_SIZE metres square:
// a height grid every KD_CELL m (sea level y = 0), what grows where (sand, grass, forest, rock), the trees and rocks, and
// eight castle spots spread round it. Only + − × ÷ and sqrt decide the ground (the same map in every browser).
// The owner's plan: three maps, all with water (islands, ports, ships), voted for in the lobby (most votes wins).

export const KD_SIZE = 320;                    // metres a side
export const KD_CELL = 2;                      // the height grid's spacing (m)
export const KD_N = KD_SIZE / KD_CELL + 1;     // grid points a side (161)
export const WATER = 0, SAND = 1, GRASS = 2, FOREST = 3, ROCK = 4;
export const KIND_NAME = ['Water', 'Sand', 'Grass', 'Forest', 'Rock'];
export const CASTLE_R = 10;                    // a castle's footprint (m round its middle)
export const CASTLE_GAP = 46;                  // castles at least this far apart (middle to middle)

// the three maps. ready: false = shown in the lobby's vote as "coming soon" (built in a later stage)
export const KD_MAPS = {
  crown: { name: 'Crown Isle', desc: 'One big island with a lake in its heart and small islands round it.', ready: true },
  twin: { name: 'Twin Shores', desc: 'Two islands face each other across a narrow sea, joined by one sandbar.', ready: true },
  reach: { name: 'Seven Isles', desc: 'A ring of islands round a sheltered bay, linked by narrow causeways.', ready: true },
};
export const KD_MAP_IDS = Object.keys(KD_MAPS);
export const kdReady = (id) => !!(KD_MAPS[id] && KD_MAPS[id].ready);
export const kdMapName = (id) => (KD_MAPS[id] ? KD_MAPS[id].name : 'Kingdoms');

// ---- noise (integer hashing + smooth interpolation: plain arithmetic, the same everywhere) ----
function hash(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, -1640531535);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function noise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z), fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(ix, iz, seed), b = hash(ix + 1, iz, seed), c = hash(ix, iz + 1, seed), d = hash(ix + 1, iz + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, z, seed, oct = 4) {
  let s = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { s += amp * noise(x * f, z * f, seed + o * 31); norm += amp; amp *= 0.5; f *= 2.03; }
  return s / norm;
}
const bump = (d, r) => { const k = 1 - (d * d) / (r * r); return k > 0 ? k * k : 0; };
const dist = (ax, az, bx, bz) => Math.sqrt((ax - bx) * (ax - bx) + (az - bz) * (az - bz));
// a small seeded random for placing things (trees, rocks)
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- each map's shape: "land" > 0, sea < 0 ----
const C = KD_SIZE / 2;
const SHAPES = {
  // one big round-ish island, a lake in the middle, a few islets off its coast
  crown: {
    seed: 7,
    land(x, z) {
      const d = dist(x, z, C, C);
      let v = 1 - d / 126;
      v += (fbm(x / 52, z / 52, 11) - 0.5) * 0.62;          // a wiggly coast: bays and headlands
      v -= 1.65 * bump(d, 30);                              // the lake in its heart
      for (const [ix, iz, r] of [[54, 52, 15], [266, 50, 12], [270, 268, 16], [50, 266, 12]]) v += 0.9 * bump(dist(x, z, ix, iz), r);
      return v;
    },
    // the castles' spots: round the island, ~90 m from its middle
    spots: [[160, 70], [224, 96], [250, 160], [224, 224], [160, 250], [96, 224], [70, 160], [96, 96]],
  },
  // two long islands, west and east, with a narrow sea between them; one low sandbar (a ford) crosses it in the middle
  twin: {
    seed: 53,
    land(x, z) {
      const isle = (cx) => { const dx = (x - cx) / 66, dz = (z - C) / 128; return 1 - Math.sqrt(dx * dx + dz * dz); };
      let v = Math.max(isle(90), isle(230)) * 1.3;
      v += (fbm(x / 46, z / 46, 29) - 0.5) * 0.5;
      // the strait: open water down the middle, but for the sandbar
      const ch = bump(x - C, 20);
      if (ch > 0) v = v * (1 - ch) + ch * (Math.abs(z - C) < 11 ? 0.09 : -0.4);
      return v;
    },
    // four castle spots on each island, listed round the map: spot i and i + 4 are on different islands
    spots: [[84, 62], [104, 128], [104, 194], [84, 258], [236, 258], [216, 194], [216, 128], [236, 62]],
  },
  // seven islands in a ring round a sheltered bay (one long island holds two castles), each joined to the next by a
  // narrow sand causeway; a rocky islet sits in the middle of the bay
  reach: {
    seed: 67,
    land(x, z) {
      const P = SLOTS, R = 31;
      let v = -1;
      // the long island: slots 0 and 1 joined (a capsule); the others round
      v = Math.max(v, 1 - segDist(x, z, P[0][0], P[0][1], P[1][0], P[1][1]) / R);
      for (let i = 2; i < 8; i++) v = Math.max(v, 1 - dist(x, z, P[i][0], P[i][1]) / R);
      v *= 1.25;
      v += (fbm(x / 30, z / 30, 47) - 0.5) * 0.42;
      v = Math.max(v, 0.85 * bump(dist(x, z, C, C), 13) - 0.05);   // the islet in the bay
      // the causeways (1–2, 2–3 … 7–0): low sand, about 8 m wide
      for (let i = 1; i < 8; i++) {
        const a = P[i], b = P[(i + 1) % 8], d = segDist(x, z, a[0], a[1], b[0], b[1]);
        if (d < 4.5) v = Math.max(v, 0.09);
      }
      return v;
    },
    spots: null,                                            // (SLOTS, below)
  },
};
// Seven Isles: eight castle places on a ring round the bay (slots 0 and 1 share the long island)
const SLOTS = [];
for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * Math.PI * 2; SLOTS.push([Math.round(C + Math.cos(a) * 102), Math.round(C + Math.sin(a) * 102)]); }
SHAPES.reach.spots = SLOTS;
function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
  let t = l2 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return dist(x, z, ax + dx * t, az + dz * t);
}

// the map: heights, what grows where, trees, rocks, castle spots
const cache = new Map();
export function loadKdMap(id) {
  if (!SHAPES[id]) id = 'crown';
  if (cache.has(id)) return cache.get(id);
  const m = makeKdMap(id);
  cache.set(id, m);
  return m;
}
function makeKdMap(id) {
  const S = SHAPES[id], N = KD_N, seed = S.seed;
  const H = new Float32Array(N * N), K = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = i * KD_CELL, z = j * KD_CELL;
    let v = S.land(x, z);
    const e = Math.min(x, z, KD_SIZE - x, KD_SIZE - z);
    if (e < 34) v -= ((34 - e) / 34) * 0.7;                  // the map's edge is always open sea
    let y, k;
    if (v < 0) { y = Math.max(-6, v * 22); k = WATER; }
    else {
      const up = Math.min(1, v * 7);                          // rises from the beach
      const hill = fbm(x / 64, z / 64, seed + 23);
      y = 0.18 + up * (0.4 + 2.4 * hill * hill);
      const rock = fbm(x / 26, z / 26, seed + 41, 3);
      if (rock > 0.66 && up > 0.8) y += (rock - 0.66) * 46;   // rocky outcrops (stone, later)
      const forest = fbm(x / 34, z / 34, seed + 57, 3);
      k = y < 0.62 ? SAND : rock > 0.69 && up > 0.8 ? ROCK : forest > 0.55 ? FOREST : GRASS;
    }
    const n = j * N + i;
    H[n] = Math.round(y * 1e4) / 1e4; K[n] = k;
  }
  const map = { id, name: KD_MAPS[id].name, size: KD_SIZE, N, H, K, spots: [], trees: [], rocks: [] };
  // castle spots: the listed ones, nudged to the nearest good place
  for (const [x, z] of S.spots) {
    const p = findSpot(map, x, z, map.spots);
    if (p) map.spots.push(p);
  }
  // trees: forest is thick, grass has a few; none on sand, rock or close to a castle spot's middle
  const r = rng(seed * 977 + 5);
  for (let z = 3; z < KD_SIZE - 3; z += 4.2) for (let x = 3; x < KD_SIZE - 3; x += 4.2) {
    const tx = x + (r() - 0.5) * 3.4, tz = z + (r() - 0.5) * 3.4, roll = r(), kind = kindAt(map, tx, tz), size = 0.8 + r() * 0.5, type = r();
    if (!(kind === FOREST ? roll < 0.78 : kind === GRASS ? roll < 0.025 : false)) continue;
    if (heightAt(map, tx, tz) < 0.4 || map.spots.some(s => dist(s.x, s.z, tx, tz) < CASTLE_R + 4)) continue;
    map.trees.push([Math.round(tx * 100) / 100, Math.round(tz * 100) / 100, Math.round(size * 100) / 100, type < 0.55 ? 0 : 1]);
  }
  // every castle spot gets a wood nearby (at least 30 trees within 42 m): nobody starts without wood
  for (const sp of map.spots) {
    const near = () => map.trees.filter(([x, z]) => { const d = dist(x, z, sp.x, sp.z); return d < 42 && d > CASTLE_R + 4; }).length;
    let n = near();
    for (let tries = 0; tries < 600 && n < 30; tries++) {
      const a = r() * Math.PI * 2, rr = 20 + r() * 22, tx = sp.x + Math.cos(a) * rr, tz = sp.z + Math.sin(a) * rr, kind = kindAt(map, tx, tz);
      if ((kind !== GRASS && kind !== FOREST) || heightAt(map, tx, tz) < 0.6) continue;
      if (map.spots.some(o => dist(o.x, o.z, tx, tz) < CASTLE_R + 6) || map.trees.some(([x, z]) => dist(x, z, tx, tz) < 2.6)) continue;
      map.trees.push([Math.round(tx * 100) / 100, Math.round(tz * 100) / 100, Math.round((0.85 + r() * 0.4) * 100) / 100, r() < 0.5 ? 0 : 1]);
      n++;
    }
  }
  // rocks: boulders on the outcrops, a few loose stones
  for (let z = 2; z < KD_SIZE - 2; z += 5) for (let x = 2; x < KD_SIZE - 2; x += 5) {
    const tx = x + (r() - 0.5) * 3, tz = z + (r() - 0.5) * 3, roll = r(), kind = kindAt(map, tx, tz), size = 0.7 + r() * 1.1;
    if (!(kind === ROCK ? roll < 0.55 : kind === GRASS ? roll < 0.006 : false)) continue;
    if (map.spots.some(s => dist(s.x, s.z, tx, tz) < CASTLE_R + 3)) continue;
    map.rocks.push([Math.round(tx * 100) / 100, Math.round(tz * 100) / 100, Math.round(size * 100) / 100]);
  }
  return map;
}

// ---- reading the map ----
export function heightAt(map, x, z) {
  const N = map.N, fx = Math.max(0, Math.min(N - 1.0001, x / KD_CELL)), fz = Math.max(0, Math.min(N - 1.0001, z / KD_CELL));
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, H = map.H, n = j * N + i;
  return H[n] * (1 - u) * (1 - v) + H[n + 1] * u * (1 - v) + H[n + N] * (1 - u) * v + H[n + N + 1] * u * v;
}
export function kindAt(map, x, z) {
  const N = map.N, i = Math.max(0, Math.min(N - 1, Math.round(x / KD_CELL))), j = Math.max(0, Math.min(N - 1, Math.round(z / KD_CELL)));
  return map.K[j * N + i];
}
export const inMap = (x, z, margin = 0) => x >= margin && z >= margin && x <= KD_SIZE - margin && z <= KD_SIZE - margin;
// the ground a castle would stand on: dry, not too steep, not rock
export function groundOk(map, x, z, r = CASTLE_R) {
  if (!inMap(x, z, r + 4)) return false;
  let lo = Infinity, hi = -Infinity;
  for (let dz = -r; dz <= r; dz += r / 3) for (let dx = -r; dx <= r; dx += r / 3) {
    if (dx * dx + dz * dz > r * r * 1.05) continue;
    const y = heightAt(map, x + dx, z + dz), k = kindAt(map, x + dx, z + dz);
    if (y < 0.3 || k === WATER || k === ROCK) return false;
    if (y < lo) lo = y;
    if (y > hi) hi = y;
  }
  return hi - lo < 2.6;
}
// can a castle go at (x, z)? others = [{x, z}] (the other castles)
export function castleOk(map, x, z, others = []) {
  if (!groundOk(map, x, z)) return false;
  for (const o of others) if (o && dist(o.x, o.z, x, z) < CASTLE_GAP) return false;
  return true;
}
// the nearest good spot to (x, z), searching outwards (null if none within 40 m)
export function findSpot(map, x, z, others = []) {
  for (let r = 0; r <= 40; r += 2) {
    const steps = r === 0 ? 1 : Math.max(8, Math.round(r * 1.6));
    for (let s = 0; s < steps; s++) {
      const a = (s / steps) * Math.PI * 2, px = Math.round(x + Math.cos(a) * r), pz = Math.round(z + Math.sin(a) * r);
      if (castleOk(map, px, pz, others)) return { x: px, z: pz };
    }
  }
  return null;
}
// the castle spots for n kingdoms: spread evenly round the map's eight, turned by `turn` (0–7)
export function spotsFor(map, n, turn = 0) {
  const L = map.spots.length, out = [];
  for (let k = 0; k < n; k++) out.push(map.spots[(Math.round((k * L) / n) + turn) % L]);
  return out;
}

// a small picture of the map (the lobby's vote cards): g = a 2D canvas context, w × h pixels
export function paintKdPreview(g, id, w, h) {
  const map = loadKdMap(id), img = g.createImageData(w, h), d = img.data;
  const COL = [[64, 160, 214], [236, 214, 150], [112, 190, 84], [58, 136, 64], [150, 146, 140]];
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) {
    const x = (px + 0.5) / w * KD_SIZE, z = (py + 0.5) / h * KD_SIZE, y = heightAt(map, x, z), k = kindAt(map, x, z);
    let c = COL[k];
    if (k === WATER) { const t = Math.max(0, Math.min(1, -y / 6)); c = [c[0] + (1 - t) * 50, c[1] + (1 - t) * 40, c[2] + (1 - t) * 10]; }
    else { const s = 0.88 + Math.min(0.25, y / 30); c = c.map(v => v * s); }
    const o = (py * w + px) * 4;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1;
  for (const s of map.spots) { const x = s.x / KD_SIZE * w, y = s.z / KD_SIZE * h; g.beginPath(); g.arc(x, y, Math.max(2, w / 60), 0, Math.PI * 2); g.fill(); g.stroke(); }
}
