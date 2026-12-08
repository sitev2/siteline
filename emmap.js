// Empires (experimental, test account only): the map. A grid of tiles seen from above, each water, plains, hills or
// mountains. Made on the host only (seeded) and sent to everyone as run-lengths, so every screen has exactly the same map.
// Fixed maps are fixed seeds + shapes (the same every game); 'random' is a new world every game. All our own shapes.
// No three.js here: the host (emhost.js), the home server, the screens (emgame.js) and check_empires.mjs use it.

export const EM_W = 300, EM_H = 200;
export const WATER = 0, PLAIN = 1, HILL = 2, MOUNT = 3;
// how much harder a tile is to take (troops a tile × this)
export const TERRAIN_COST = [0, 1, 1.6, 2.5];
export const TERRAIN_NAME = ['Water', 'Plains', 'Hills', 'Mountains'];

// the maps (shape + seed, the same every game) and the random one
export const EM_MAPS = {
  random: { name: 'A new world', sub: 'random every game' },
  pangaea: { name: 'Pangaea', sub: 'one huge continent', shape: 'continent', seed: 50311 },
  triad: { name: 'Three Realms', sub: 'three lands, narrow seas', shape: 'tri', seed: 70417 },
  bay: { name: 'Kingsbay', sub: 'a continent round a deep bay', shape: 'bay', seed: 61283 },
  isles: { name: 'Thousand Isles', sub: 'islands: ports and navies matter', shape: 'archipelago', seed: 33091 },
  inland: { name: 'The Inland Sea', sub: 'a ring of land round a sea', shape: 'ring', seed: 81779 },
  straits: { name: 'The Straits', sub: 'two lands across a strait', shape: 'twin', seed: 12007 },
};
export const EM_MAP_IDS = Object.keys(EM_MAPS);
export const emMapName = (id) => (EM_MAPS[id] || EM_MAPS.random).name;
const SHAPES = ['continent', 'tri', 'bay', 'archipelago', 'ring', 'twin'];
const SCALE = 40;          // the size of the land's lumps (noise), in tiles

// ---- seeded value noise ----
function hash(x, y, s) {
  let h = (x * 374761393 + y * 668265263 + s * 2246822519) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const smooth = (t) => t * t * (3 - 2 * t);
function noise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  const u = smooth(xf), v = smooth(yf);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, s, oct = 5) {
  let sum = 0, amp = 1, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { sum += noise(x * f, y * f, s + o * 101) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return sum / norm;
}
function rng(seed) {
  let s = (seed >>> 0) % 2147483647 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

// the land's outline: 1 in the middle of the land, 0 at the sea
function mask(shape, x, y, W, H, r) {
  const nx = x / W, ny = y / H;
  const ell = (cx, cy, rx, ry) => { const dx = (nx - cx) / rx, dy = (ny - cy) / ry; return 1 - Math.sqrt(dx * dx + dy * dy); };
  switch (shape) {
    case 'twin': return Math.max(ell(0.27, 0.5, 0.25, 0.42), ell(0.73, 0.5, 0.25, 0.42)) - (Math.abs(nx - 0.5) < 0.035 ? 0.6 : 0);
    case 'archipelago': {
      let m = -0.4;
      for (const [cx, cy, rr] of r.blobs) m = Math.max(m, ell(cx, cy, rr, rr * 1.5));
      return m * 1.4;
    }
    case 'ring': { const d = ell(0.5, 0.5, 0.47, 0.47), inner = ell(0.5, 0.5, 0.2, 0.25); return Math.min(d, 0.45 - inner * 1.3); }
    // three lands with narrow seas between them
    case 'tri': return Math.max(ell(0.22, 0.29, 0.19, 0.25), ell(0.78, 0.29, 0.19, 0.25), ell(0.5, 0.78, 0.23, 0.19)) * 1.5 - 0.25;
    // one land with a bay cut deep into it from the south
    case 'bay': return Math.min(ell(0.5, 0.48, 0.47, 0.45), 0.5 - ell(0.5, 0.95, 0.1, 0.42) * 1.4);
    default: return ell(0.5, 0.5, 0.48, 0.47);
  }
}

// flood regions of tiles where same(i) is true; returns [list of regions]
function regions(t, W, H, same) {
  const seen = new Uint8Array(W * H), out = [];
  const stack = [];
  for (let i = 0; i < W * H; i++) {
    if (seen[i] || !same(t[i])) continue;
    const reg = []; stack.push(i); seen[i] = 1;
    while (stack.length) {
      const k = stack.pop(); reg.push(k);
      const x = k % W, y = (k / W) | 0;
      if (x > 0 && !seen[k - 1] && same(t[k - 1])) { seen[k - 1] = 1; stack.push(k - 1); }
      if (x < W - 1 && !seen[k + 1] && same(t[k + 1])) { seen[k + 1] = 1; stack.push(k + 1); }
      if (y > 0 && !seen[k - W] && same(t[k - W])) { seen[k - W] = 1; stack.push(k - W); }
      if (y < H - 1 && !seen[k + W] && same(t[k + W])) { seen[k + W] = 1; stack.push(k + W); }
    }
    out.push(reg);
  }
  return out;
}

// make the map: { id, name, shape, W, H, t (Uint8Array of terrain), land (count of land tiles), seed }
export function makeEmMap(id, seed = null) {
  const def = EM_MAPS[id] && id !== 'random' ? EM_MAPS[id] : null;
  const s = def ? def.seed : (seed ?? Math.floor(Math.random() * 1e9));
  const r = rng(s);
  const shape = def ? def.shape : SHAPES[Math.floor(r() * SHAPES.length)];
  const W = EM_W, H = EM_H, sc = SCALE, rs = SCALE * 0.765;
  const extra = { blobs: [] };
  if (shape === 'archipelago') {
    // islands on a loose 4 × 3 grid (spread out, so they don't run together), one or two cells left as open sea
    const skip = new Set([Math.floor(r() * 12), Math.floor(r() * 12)]);
    for (let k = 0; k < 12; k++) if (!skip.has(k)) extra.blobs.push([(k % 4 + 0.5) / 4 + (r() - 0.5) * 0.08, (Math.floor(k / 4) + 0.5) / 3 + (r() - 0.5) * 0.1, 0.07 + r() * 0.035]);
  }
  const t = new Uint8Array(W * H);
  const e = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const n = fbm(x / sc, y / sc, s, 5);
      const m = mask(shape, x, y, W, H, extra);
      e[y * W + x] = n * 0.95 + m * 0.75 - 0.5;
    }
  }
  // sea level so that roughly the right share is land
  const target = shape === 'archipelago' ? 0.33 : shape === 'tri' ? 0.42 : shape === 'ring' ? 0.48 : 0.52;
  const sorted = Float32Array.from(e).sort();
  const sea = sorted[Math.floor(sorted.length * (1 - target))];
  // hills and mountain ranges: a ridged noise (thin lines of high ground) of its own, so ranges wind across the land
  // instead of one block in the middle; a little more of them further inland
  const rid = new Float32Array(W * H), landR = [];
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0;
    rid[i] = 1 - Math.abs(2 * fbm(x / rs, y / rs, s + 555, 4) - 1) + (e[i] - sea) * 0.35;
    if (e[i] > sea) landR.push(rid[i]);
  }
  landR.sort((a, b) => a - b);
  const mountAt = landR[Math.floor(landR.length * 0.92)] ?? 9, hillsAt = landR[Math.floor(landR.length * 0.72)] ?? 9;
  for (let i = 0; i < W * H; i++) {
    const x = i % W, y = (i / W) | 0;
    if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) { t[i] = WATER; continue; }
    t[i] = e[i] <= sea ? WATER : rid[i] > mountAt ? MOUNT : rid[i] > hillsAt ? HILL : PLAIN;
  }
  // tidy up: no specks of land (< 25 tiles) and no puddles (< 10 tiles)
  for (const reg of regions(t, W, H, v => v !== WATER)) if (reg.length < 25) for (const k of reg) t[k] = WATER;
  for (const reg of regions(t, W, H, v => v === WATER)) if (reg.length < 10) for (const k of reg) t[k] = PLAIN;
  let land = 0;
  for (let i = 0; i < W * H; i++) if (t[i] !== WATER) land++;
  return { id: def ? id : 'random', name: def ? def.name : 'A new world', shape, W, H, t, land, seed: s };
}

// water bodies: an id per water tile (-1 on land), so boats only sail where the water joins up
export function waterBodies(map) {
  const { W, H, t } = map;
  const body = new Int32Array(W * H).fill(-1), sizes = [];
  regions(t, W, H, v => v === WATER).forEach((reg, k) => { for (const i of reg) body[i] = k; sizes.push(reg.length); });
  return { body, sizes };
}

// run-length code of a byte / small int array: [value, count, value, count…]
export function rle(arr) {
  const out = [];
  let v = arr[0], n = 0;
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] === v) n++;
    else { out.push(v, n); v = arr[i]; n = 1; }
  }
  out.push(v, n);
  return out;
}
export function unrle(list, len, Type = Uint8Array) {
  const out = new Type(len);
  let k = 0;
  for (let i = 0; i < list.length; i += 2) { out.fill(list[i], k, k + list[i + 1]); k += list[i + 1]; }
  return out;
}
