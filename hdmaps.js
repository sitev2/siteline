// Blend In: the five maps (our own designs). No three.js: the host, the screens and check_hide.mjs all load them.
// A map is a flat ground (y 0) from x 0…W, z 0…D, ringed by buildings / fences / walls, with solid boxes for
// collision (and for the walking grid and shots), decorations ('props', drawn by hdview.js) and task spots
// ('stations': where a person stands or sits to do a job, which way they face, and the job).
// Only the Grand Station has a roof; the other four are in the open air.
import { HdNav, rng, TASKS } from './hdlogic.js';

// a prop's own frame: x across, z towards its front (where a person stands to use it). rot turns it (radians, like
// three.js rotation.y): local (x, z) → world (x cos r + z sin r, −x sin r + z cos r). A person facing the prop's
// front from in front of it has yaw = rot; one facing out has yaw = rot + π.
const toWorld = (x, z, lx, lz, r) => [x + lx * Math.cos(r) + lz * Math.sin(r), z - lx * Math.sin(r) + lz * Math.cos(r)];
export const faceYaw = (dx, dz) => Math.atan2(-dx, -dz);

// collision (rects [x0, z0, x1, z1, height, y0]) and task spots ([x, z, 'in' | 'out', kind]) of each prop, in its own frame
const PROPS = {
  bench: { col: () => [[-0.9, -0.28, 0.9, 0.28, 0.9]], st: (o) => [[-0.45, 0.45, 'out', o.task || 'bench'], [0.45, 0.45, 'out', o.task || 'bench']] },
  bench2: { col: () => [[-1.8, -0.55, 1.8, 0.55, 0.9]], st: (o) => [[-1.2, 0.72, 'out', o.task || 'bench'], [0, 0.72, 'out', o.task || 'bench'], [1.2, 0.72, 'out', o.task || 'bench'], [-1.2, -0.72, 'back', o.task || 'bench'], [0, -0.72, 'back', o.task || 'bench'], [1.2, -0.72, 'back', o.task || 'bench']] },
  lamp: { col: () => [[-0.13, -0.13, 0.13, 0.13, 4]] },
  tree: { col: (o) => [[-0.28 * (o.s || 1), -0.28 * (o.s || 1), 0.28 * (o.s || 1), 0.28 * (o.s || 1), 3]] },
  pine: { col: (o) => [[-0.35 * (o.s || 1), -0.35 * (o.s || 1), 0.35 * (o.s || 1), 0.35 * (o.s || 1), 3]] },
  planter: { col: () => [[-0.85, -0.85, 0.85, 0.85, 0.6]] },
  stall: { col: () => [[-1.5, -0.75, 1.5, 0.75, 1.05]], st: (o) => [[-0.75, 1.22, 'in', o.task || 'stall'], [0.75, 1.22, 'in', o.task || 'stall']] },
  cart: { col: () => [[-1.0, -0.6, 1.0, 0.6, 1.1]], st: (o) => [[0, 1.05, 'in', o.task || 'icecream']] },
  kiosk: { col: () => [[-1.6, -1.4, 1.6, 1.4, 3]], st: (o) => [[-0.7, 1.85, 'in', o.task || 'kiosk'], [0.7, 1.85, 'in', o.task || 'kiosk']] },
  table: { col: () => [[-0.42, -0.42, 0.42, 0.42, 0.78], [-0.22, 0.52, 0.22, 0.92, 0.5], [-0.22, -0.92, 0.22, -0.52, 0.5]], st: (o) => [[0, 0.95, 'in', o.task || 'cafe'], [0, -0.95, 'back2', o.task || 'cafe']] },
  picnic: { col: () => [[-1.0, -0.85, 1.0, 0.85, 0.78]], st: (o) => [[-0.5, 1.2, 'in', 'picnic'], [0.5, 1.2, 'in', 'picnic'], [-0.5, -1.2, 'back2', 'picnic'], [0.5, -1.2, 'back2', 'picnic']] },
  notice: { col: () => [[-0.95, -0.12, 0.95, 0.12, 2.2]], st: (o) => [[-0.5, 0.72, 'in', o.task || 'notice'], [0.5, 0.72, 'in', o.task || 'notice']] },
  flowerbox: { col: () => [[-1.0, -0.35, 1.0, 0.35, 0.6]], st: () => [[0, 0.85, 'in', 'flowers']] },
  bed: { col: (o) => [[-(o.w || 3) / 2, -0.8, (o.w || 3) / 2, 0.8, 0.45]], st: (o) => [[0, 1.25, 'in', 'flowers'], ...((o.w || 3) > 3 ? [[-1.4, 1.25, 'in', 'flowers']] : [])] },
  bin: { col: () => [[-0.25, -0.25, 0.25, 0.25, 0.95]] },
  bollard: { col: () => [[-0.16, -0.16, 0.16, 0.16, 0.9]] },
  busstop: { col: () => [[-1.9, -0.8, 1.9, -0.6, 2.5], [-1.9, -0.8, -1.75, 0.2, 2.5], [1.75, -0.8, 1.9, 0.2, 2.5], [-1.2, -0.6, 1.2, -0.15, 0.9]], st: () => [[-0.6, 0.05, 'out', 'bench'], [0.6, 0.05, 'out', 'bench'], [1.4, 0.75, 'side', 'busstop']] },
  crates: { col: (o) => [[-0.65, -0.65, 0.65, 0.65, o.h || 1.3]], st: (o) => (o.task === false ? [] : [[0, 1.05, 'in', 'crates']]) },
  barrels: { col: () => [[-0.75, -0.4, 0.75, 0.4, 1.0]] },
  rope: { col: () => [[-0.45, -0.45, 0.45, 0.45, 0.35]], st: () => [[0, 0.95, 'in', 'rope']] },
  netrack: { col: () => [[-1.3, -0.15, 1.3, 0.15, 1.9]], st: () => [[-0.6, 0.7, 'in', 'net'], [0.6, 0.7, 'in', 'net']] },
  telescope: { col: () => [[-0.14, -0.14, 0.14, 0.14, 1.3]], st: () => [[0, 0.62, 'in', 'scope']] },
  crane: { col: () => [[-1.2, -1.2, 1.2, 1.2, 9]] },
  statue: { col: () => [[-0.9, -0.9, 0.9, 0.9, 3.4]], st: () => [[-0.6, 1.6, 'in', 'statue'], [0.6, 1.6, 'in', 'statue']] },
  swings: { col: () => [[-2.3, -0.25, -2.0, 0.25, 2.6], [2.0, -0.25, 2.3, 0.25, 2.6]], st: () => [[-0.9, 1.5, 'in', 'swing'], [0.9, 1.5, 'in', 'swing']] },
  slide: { col: () => [[-0.6, -2.2, 0.6, 2.2, 2.2]] },
  chalet: { col: () => [[-2.0, -1.6, 2.0, 1.4, 3.2]], st: (o) => [[-0.8, 1.95, 'in', o.task || 'gifts'], [0.8, 1.95, 'in', o.task || 'gifts']] },
  snowman: { col: () => [[-0.5, -0.5, 0.5, 0.5, 1.7]], st: () => [[0, 0.95, 'in', 'snowman']] },
  logs: { col: () => [[-1.0, -0.25, 1.0, 0.25, 0.5]] },
  sled: { col: () => [[-0.4, -0.75, 0.4, 0.75, 0.4]] },
  ticket: { col: () => [[-0.42, -0.3, 0.42, 0.3, 1.8]], st: () => [[0, 0.72, 'in', 'ticket']] },
  phone: { col: () => [[-0.42, -0.22, 0.42, 0.22, 2.1]], st: () => [[0, 0.62, 'in', 'phonebox']] },
  mapstand: { col: () => [[-0.75, -0.12, 0.75, 0.12, 2.1]], st: () => [[-0.4, 0.7, 'in', 'citymap'], [0.4, 0.7, 'in', 'citymap']] },
  trolley: { col: () => [[-0.5, -0.9, 0.5, 0.9, 1.1]], st: () => [[0.95, 0, 'side', 'luggage']] },
  pillar: { col: () => [[-0.5, -0.5, 0.5, 0.5, 14]] },
  clock: { col: () => [[-1.6, -1.6, 1.6, 1.6, 4]] },
  hedge: { col: (o) => [[-(o.w || 4) / 2, -0.45, (o.w || 4) / 2, 0.45, 1.4]] },
  boat: { col: () => [] },
  pigeons: { col: () => [] },
  umbrella: { col: () => [] },
  lights: { col: () => [] },
  well: { col: () => [[-0.9, -0.9, 0.9, 0.9, 0.95]], st: () => [[0, 1.35, 'in', 'fountain']] },
  fishstall: { col: () => [[-1.6, -0.8, 1.6, 0.8, 1.05]], st: () => [[-0.8, 1.27, 'in', 'fishbuy'], [0.8, 1.27, 'in', 'fishbuy']] },
};

class Builder {
  constructor(def) {
    this.def = def;
    this.boxes = []; this.props = []; this.stations = []; this.water = []; this.paths = []; this.buildings = [];
  }
  // a solid box (collision; mat = how hdview.js draws it, null = invisible)
  solid(x0, z0, x1, z1, h = 3, mat = null, y0 = 0, extra = {}) {
    const b = { x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), y0, y1: y0 + h, m: 1, mat, ...extra };
    this.boxes.push(b);
    return b;
  }
  // a building (solid, drawn with a facade on the side that faces the play area: face 'n' | 's' | 'e' | 'w')
  building(x0, z0, x1, z1, h, o = {}) {
    this.solid(x0, z0, x1, z1, h, null, 0, { bld: true });
    this.buildings.push({ x0, z0, x1, z1, h, ...o });
  }
  prop(k, x, z, rot = 0, o = {}) {
    const P = PROPS[k];
    if (!P) throw new Error(`no prop ${k}`);
    this.props.push({ k, x, z, rot, ...o });
    for (const [a, b, c, d, h, y0 = 0] of P.col(o)) {
      const pts = [toWorld(x, z, a, b, rot), toWorld(x, z, c, b, rot), toWorld(x, z, c, d, rot), toWorld(x, z, a, d, rot)];
      const xs = pts.map(p => p[0]), zs = pts.map(p => p[1]);
      this.solid(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), h, null, y0, { prop: k });
    }
    if (P.st && o.task !== false) for (const [lx, lz, how, kind] of P.st(o)) {
      const [wx, wz] = toWorld(x, z, lx, lz, rot);
      // 'in': facing the prop (−z); 'out' / 'back': facing away (sitting with the seat behind); 'side': facing −x; 'back2': the far side facing in
      const yaw = how === 'in' ? rot : how === 'out' ? rot + Math.PI : how === 'back' ? rot : how === 'back2' ? rot + Math.PI : rot - Math.PI / 2;
      this.station(kind, wx, wz, yaw, { sit: how === 'out' || how === 'back' ? 'back' : kind === 'cafe' ? 'chair' : kind === 'picnic' ? 'front' : null });
    }
  }
  station(kind, x, z, yaw, o = {}) {
    if (!TASKS[kind]) throw new Error(`no task ${kind}`);
    this.stations.push({ i: this.stations.length, kind, x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, yaw, ...o });
  }
  // task spots in a ring round a point, facing it
  ring(kind, cx, cz, r, n, a0 = 0) {
    for (let k = 0; k < n; k++) { const a = a0 + (k / n) * Math.PI * 2, x = cx + Math.sin(a) * r, z = cz + Math.cos(a) * r; this.station(kind, x, z, faceYaw(cx - x, cz - z)); }
  }
  // water: a solid edge nobody can walk into (drawn as water by hdview.js)
  pool(x0, z0, x1, z1, o = {}) { this.solid(x0, z0, x1, z1, 2, null, -1, { water: true, noShot: true }); this.water.push({ x0, z0, x1, z1, ...o }); }
  path(pts, w = 3) { this.paths.push({ pts, w }); }
}

// ---------- the maps ----------
export const HD_MAPS = {
  market: { name: 'Market Square', desc: 'A sunny old-town square: stalls, a fountain, a café', theme: 'sunny', W: 60, D: 50, npcs: 26, build: buildMarket },
  harbour: { name: 'Harbour', desc: 'Piers, crates and fishing boats by the sea', theme: 'sunny', W: 64, D: 50, npcs: 24, build: buildHarbour },
  park: { name: 'City Park', desc: 'Paths, a duck pond, a playground and picnic tables', theme: 'sunny', W: 60, D: 54, npcs: 26, build: buildPark },
  winter: { name: 'Winter Fair', desc: 'A snowy fair: wooden huts, an ice rink, fire pits', theme: 'winter', W: 58, D: 50, npcs: 24, build: buildWinter },
  station: { name: 'Grand Station', desc: 'A great railway hall under a glass roof', theme: 'station', indoor: true, W: 64, D: 42, npcs: 28, build: buildStation },
};
export const HD_MAP_IDS = Object.keys(HD_MAPS);
export const isHdMap = (id) => !!HD_MAPS[id];
export const hdMapName = (id) => (HD_MAPS[id] ? HD_MAPS[id].name : 'Blend In');

function edgeRow(b, side, list, W, D, depth = 6) {
  // a row of buildings along one side of the map: list = [[from, to, height, style, colour, shop?], …]
  for (const [a, c, h, style, col, shop] of list) {
    if (side === 'n') b.building(a, 0, c, depth, h, { face: 's', style, col, shop });
    if (side === 's') b.building(a, D - depth, c, D, h, { face: 'n', style, col, shop });
    if (side === 'w') b.building(0, a, depth, c, h, { face: 'e', style, col, shop });
    if (side === 'e') b.building(W - depth, a, W, c, h, { face: 'w', style, col, shop });
  }
}

function buildMarket(b) {
  const W = 60, D = 50;
  b.ground = 'cobbles';
  edgeRow(b, 'n', [[0, 9, 13, 'town', '#d9b98a'], [9, 17, 11, 'town', '#c96f4a', { name: 'BAKERY', col: '#6a2e1e' }], [17, 26, 14, 'town', '#e8dcc0'], [26, 34, 16, 'hall', '#cfc3a8'], [34, 42, 12, 'town', '#9bb3a0', { name: 'BOOKS', col: '#24413a' }], [42, 51, 13, 'town', '#e2c46a'], [51, 60, 11, 'town', '#b98a72']], W, D);
  edgeRow(b, 's', [[0, 8, 12, 'town', '#a9b8c9'], [8, 16, 14, 'town', '#e6d4b0', { name: 'PHARMACY', col: '#2a6a4a' }], [16, 25, 12, 'town', '#d48a6a'], [25, 35, 13, 'town', '#ebe3d2'], [35, 44, 15, 'tower', '#c9b48e'], [44, 52, 12, 'town', '#c6d0a8', { name: 'FLOWERS', col: '#7a2a4a' }], [52, 60, 13, 'town', '#d9a873']], W, D);
  edgeRow(b, 'w', [[6, 15, 12, 'town', '#e0c9a0'], [15, 25, 14, 'town', '#b5c4ce'], [25, 35, 11, 'town', '#d6a87e', { name: 'TAILOR', col: '#3a2a5a' }], [35, 44, 13, 'town', '#e7dcc6']], W, D);
  edgeRow(b, 'e', [[6, 16, 12, 'town', '#cbb38e'], [16, 34, 13, 'town', '#ead7b2', { name: 'CAFÉ SOLE', col: '#7a3a1e' }], [34, 44, 14, 'town', '#a6b9a8']], W, D);
  // the fountain in the middle (round basin, a column with bowls)
  const fx = 30, fz = 25;
  b.solid(fx - 3.1, fz - 1.4, fx + 3.1, fz + 1.4, 0.7, null); b.solid(fx - 1.4, fz - 3.1, fx + 1.4, fz + 3.1, 0.7, null); b.solid(fx - 2.4, fz - 2.4, fx + 2.4, fz + 2.4, 0.7, null);
  b.solid(fx - 0.5, fz - 0.5, fx + 0.5, fz + 0.5, 3.6, null);
  b.props.push({ k: 'fountain', x: fx, z: fz, r: 3.2 });
  b.ring('fountain', fx, fz, 3.75, 4, Math.PI / 4);
  // market stalls along the north side (customers face north)
  const awn = ['#c8402e', '#2e7ac8', '#e0a52a', '#3a9a5a', '#d46aa0', '#7a5ac8'];
  [11, 17, 23, 37, 43, 49].forEach((x, i) => b.prop('stall', x, 10.2, 0, { col: awn[i], goods: i }));
  // the café's tables on the east side, with umbrellas
  for (const [x, z] of [[47, 19], [47, 24], [47, 29], [51, 21.5], [51, 26.5], [51, 31.5]]) { b.prop('table', x, z, Math.PI / 2); b.prop('umbrella', x, z, 0, { col: '#e8e2d2', col2: '#7a3a1e' }); }
  // benches round the fountain, facing it
  b.prop('bench', fx, fz - 7, 0); b.prop('bench', fx, fz + 7, Math.PI); b.prop('bench', fx - 8, fz, -Math.PI / 2); b.prop('bench', fx + 8, fz, Math.PI / 2);
  b.prop('notice', 9.2, 22, Math.PI / 2); b.prop('notice', 9.2, 31, Math.PI / 2);
  b.prop('busstop', 20, 42.6, Math.PI);
  for (const x of [28, 32, 36]) b.prop('flowerbox', x + 4, 43.3, Math.PI);
  b.prop('flowerbox', 12, 43.3, Math.PI);
  for (const [x, z] of [[14, 18], [14, 34], [40, 37], [20, 36], [42, 15.5]]) { b.prop('planter', x, z); b.prop('tree', x, z, 0, { s: 1, planter: true }); }
  for (const [x, z] of [[9, 12], [9, 40], [24, 15], [36, 35], [44, 41], [53, 13], [53, 39], [24, 35.5]]) b.prop('lamp', x, z);
  for (const [x, z] of [[19, 15], [41, 33.5], [8.8, 27]]) b.prop('bin', x, z);
  b.prop('pigeons', 23.5, 30); b.prop('pigeons', 36.5, 19.5);
  b.station('pigeons', 22.8, 31, faceYaw(0.6, -0.8)); b.station('pigeons', 37.3, 18.6, faceYaw(-0.6, 0.8)); b.station('pigeons', 25, 29, faceYaw(-0.8, 0.5));
  b.station('sweep', 16, 25, faceYaw(1, 0)); b.station('sweep', 44, 37, faceYaw(-1, 0)); b.station('sweep', 28, 39, faceYaw(0, -1));
  b.path([[30, 6], [30, 44]], 4); b.path([[6, 25], [54, 25]], 4);
  b.hunter = { x: 30, z: 13.5, yaw: Math.PI };
}

function buildHarbour(b) {
  const W = 64, D = 50, Q = 32;          // the quay's edge (the sea beyond, but for the piers)
  b.ground = 'quay';
  edgeRow(b, 'n', [[0, 13, 11, 'warehouse', '#8a5a44'], [13, 26, 12, 'warehouse', '#5a6a78'], [26, 38, 10, 'warehouse', '#9a8a6a', { name: 'HARBOUR STORES', col: '#1e3a4a' }], [38, 51, 12, 'warehouse', '#6a7a5a'], [51, 64, 11, 'warehouse', '#a46a4a']], W, D, 7);
  b.building(0, 7, 5, Q, 9, { face: 'e', style: 'town', col: '#d8cfb8', shop: { name: 'FISH MARKET', col: '#1e4a6a' } });
  b.building(59, 7, 64, Q, 10, { face: 'w', style: 'town', col: '#c9d4d8', shop: { name: 'HARBOUR OFFICE', col: '#2a3a5a' } });
  // the sea, with three piers out into it (the third ends round a little lighthouse)
  const piers = [[10, 14, 47], [30, 34, 48], [50, 54, 44]];
  // (the water between the piers; the lighthouse pier widens to 48.5–55.5 round the lighthouse, z 41–47.5)
  b.pool(0, Q, 10, D); b.pool(14, Q, 30, D); b.pool(34, Q, 48.5, D); b.pool(55.5, Q, W, D);
  b.pool(10, 47, 14, D); b.pool(30, 48, 34, D);
  b.pool(48.5, 47.5, 55.5, D);
  b.water.push({ x0: -200, z0: Q, x1: 264, z1: 260, sea: true });
  for (const [a, c, e] of piers) b.props.push({ k: 'pier', x0: a, x1: c, z0: Q - 0.2, z1: e });
  b.props.push({ k: 'pier', x0: 48.5, x1: 55.5, z0: 41, z1: 47.5 });
  b.pool(48.5, 32, 50, 41); b.pool(54, 32, 55.5, 41);
  b.solid(50.6, 43.8, 53.4, 46.6, 12, null); b.props.push({ k: 'lighthouse', x: 52, z: 45.2 });
  // boats moored beside the piers (drawn only, in the water)
  b.prop('boat', 7.2, 41, 0, { col: '#c8402e' }); b.prop('boat', 17, 43, 0.06, { col: '#2e6aa8' }); b.prop('boat', 27, 39.5, -0.05, { col: '#e8e2d2' }); b.prop('boat', 37.2, 42.5, 0, { col: '#3a8a5a' }); b.prop('boat', 46, 37, 0.04, { col: '#e0a52a' }); b.prop('boat', 58, 40, -0.03, { col: '#8a2f3a' });
  // bollards and benches along the quay, telescopes looking out to sea
  for (let k = 3; k < W - 3; k += 6) if (!piers.some(([a, c]) => k > a - 1 && k < c + 1)) b.prop('bollard', k, Q - 0.5);
  b.prop('bench', 21, 30.2, 0); b.prop('bench', 41, 30.2, 0); b.prop('bench', 57, 30.2, 0);
  b.prop('telescope', 25, 31.2, Math.PI); b.prop('telescope', 45, 31.2, Math.PI); b.prop('telescope', 32, 47.2, Math.PI);
  b.station('fishing', 11, 46.3, Math.PI); b.station('fishing', 13, 46.3, Math.PI); b.station('fishing', 30.8, 44, Math.PI / 2); b.station('fishing', 33.2, 40, -Math.PI / 2);
  b.station('fishing', 49.2, 47, Math.PI);
  // the quay: crates, barrels, ropes, nets, the crane, the fish stall
  b.prop('fishstall', 9, 13.5, 0); b.prop('fishstall', 9, 22, 0);
  for (const [x, z, h] of [[19, 12, 2.6], [20.3, 12, 1.3], [19, 13.3, 1.3], [44, 20, 2.6], [45.3, 20, 1.3], [44, 21.3, 1.3], [28, 21, 1.3], [53, 13, 2.6], [36, 12.5, 1.3]]) b.prop('crates', x, z, 0, { h, task: h < 2 ? undefined : false });
  b.prop('barrels', 24, 11, 0); b.prop('barrels', 49, 24, Math.PI / 2); b.prop('barrels', 37, 26, 0);
  b.prop('rope', 15, 28.5); b.prop('rope', 38, 29); b.prop('rope', 55, 27);
  b.prop('netrack', 30, 10.5, 0); b.prop('netrack', 15, 20, Math.PI / 2);
  b.prop('crane', 33, 17); b.props.push({ k: 'craneArm', x: 33, z: 17 });
  b.prop('notice', 56, 9.2, 0, { task: 'notice' });
  for (const [x, z] of [[6.5, 9], [21, 25], [41, 15], [57, 20], [27.5, 29]]) b.prop('lamp', x, z);
  b.station('sweep', 25, 17, faceYaw(1, 0)); b.station('sweep', 50, 17, faceYaw(-1, 0));
  b.prop('pigeons', 40, 22);
  b.station('pigeons', 40.6, 23, faceYaw(-0.6, -0.8));
  b.hunter = { x: 32, z: 9.5, yaw: Math.PI };
}

function buildPark(b) {
  const W = 60, D = 54;
  b.ground = 'grass';
  // the park's railings and the trees beyond them
  b.solid(0, 0, W, 1.2, 1.8, null, 0, { fence: true }); b.solid(0, D - 1.2, W, D, 1.8, null, 0, { fence: true });
  b.solid(0, 0, 1.2, D, 1.8, null, 0, { fence: true }); b.solid(W - 1.2, 0, W, D, 1.8, null, 0, { fence: true });
  b.props.push({ k: 'railing', W, D });
  // the duck pond in two halves, the wooden bridge between them
  const pz0 = 19, pz1 = 33;
  b.pool(9, pz0 + 1, 21, pz1 - 1, { round: true }); b.pool(10.5, pz0, 19.5, pz1);
  b.pool(24, pz0 + 1, 33, pz1 - 1, { round: true }); b.pool(25.5, pz0, 31.5, pz1);
  b.water.push({ x0: 20.5, z0: pz0 + 3, x1: 24.5, z1: pz1 - 3, under: true });
  // the ponds' outlines (drawn rounded off by hdview.js)
  for (const [a, c] of [[9, 21], [24, 33]]) b.props.push({ k: 'pond', pts: [[a, pz0 + 1], [a + 1.5, pz0 + 1], [a + 1.5, pz0], [c - 1.5, pz0], [c - 1.5, pz0 + 1], [c, pz0 + 1], [c, pz1 - 1], [c - 1.5, pz1 - 1], [c - 1.5, pz1], [a + 1.5, pz1], [a + 1.5, pz1 - 1], [a, pz1 - 1]] });
  b.solid(20.9, pz0 + 2.2, 21.1, pz1 - 2.2, 1.0, null); b.solid(23.9, pz0 + 2.2, 24.1, pz1 - 2.2, 1.0, null);
  b.props.push({ k: 'bridge', x0: 21, x1: 24, z0: pz0 + 2.2, z1: pz1 - 2.2 });
  for (const [x, z, yaw] of [[8.2, 26, -Math.PI / 2], [15, 18.2, Math.PI], [15, 33.8, 0], [28.5, 18.2, Math.PI], [33.8, 26, Math.PI / 2], [28.5, 33.8, 0]]) b.station('ducks', x, z, yaw);
  b.props.push({ k: 'ducks', pools: [[15, 26], [28.5, 26]] });
  // the gazebo (benches inside), the statue, the playground, picnic tables, the ice cream cart
  const gx = 46, gz = 13;
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2 + Math.PI / 6; b.solid(gx + Math.sin(a) * 3.6 - 0.14, gz + Math.cos(a) * 3.6 - 0.14, gx + Math.sin(a) * 3.6 + 0.14, gz + Math.cos(a) * 3.6 + 0.14, 3, null); }
  b.props.push({ k: 'gazebo', x: gx, z: gz });
  b.prop('bench', gx - 1.7, gz - 1.0, Math.PI * 0.82); b.prop('bench', gx + 1.7, gz - 1.0, -Math.PI * 0.82);
  b.prop('statue', 43, 29, Math.PI / 2);
  b.prop('swings', 44, 41, Math.PI); b.prop('slide', 52, 44, 0);
  b.props.push({ k: 'sandpit', x: 50, z: 36 });
  b.prop('picnic', 10, 44, 0); b.prop('picnic', 17, 47, 0.2); b.prop('picnic', 24, 43.5, -0.15); b.prop('picnic', 8, 9, Math.PI / 2);
  b.prop('cart', 33, 41, Math.PI, { col: '#f2a0b8', task: 'icecream' });
  b.prop('bench', 30, 10, 0); b.prop('bench', 18, 10, 0); b.prop('bench', 36, 30, Math.PI / 2); b.prop('bench', 54, 26, -Math.PI / 2); b.prop('bench', 36, 48, Math.PI);
  b.prop('bed', 24, 5.5, 0, { w: 4 }); b.prop('bed', 38, 21, Math.PI, { w: 3 }); b.prop('bed', 54, 33, -Math.PI / 2, { w: 3 }); b.prop('bed', 5, 34, Math.PI / 2, { w: 3 });
  b.prop('notice', 3.2, 16, Math.PI / 2, { task: 'notice' });
  for (const [x, z, s] of [[5, 4.5, 1.3], [12, 3.5, 1], [37, 4, 1.2], [55, 4.5, 1.1], [4, 50, 1.2], [30, 50.5, 1.3], [56, 50, 1], [55, 18, 1.2], [40, 36, 1], [3.5, 40, 1.1], [21, 38.5, 0.9], [36.5, 14, 1.1], [56.5, 30, 1]]) b.prop('tree', x, z, 0, { s });
  for (const [x, z, w, r] of [[46, 50.8, 8, 0], [14, 50.8, 6, 0], [50.6, 21, 4, Math.PI / 2]]) b.prop('hedge', x, z, r, { w });
  for (const [x, z] of [[22, 15], [40, 26], [36, 44], [12, 38], [50, 8]]) b.prop('lamp', x, z);
  for (const [x, z] of [[26, 10.5], [41, 44]]) b.prop('bin', x, z);
  b.station('sweep', 20, 40, faceYaw(1, 0)); b.station('sweep', 48, 28, faceYaw(0, 1)); b.station('sweep', 12, 13, faceYaw(1, 0));
  b.path([[2, 14], [20, 14], [38, 14], [46, 9]], 3); b.path([[22.5, 2], [22.5, 52]], 3); b.path([[22.5, 38], [36, 38], [48, 30], [58, 30]], 3); b.path([[36, 14], [36, 38]], 2.6);
  b.hunter = { x: 22.5, z: 4, yaw: Math.PI };
}

function buildWinter(b) {
  const W = 58, D = 50;
  b.ground = 'snow';
  edgeRow(b, 'n', [[0, 10, 9, 'lodge', '#7a4a32'], [10, 22, 10, 'lodge', '#9a5a3a'], [22, 36, 12, 'lodge', '#6a3a2a', { name: 'MOUNTAIN LODGE', col: '#f2e2c0' }], [36, 47, 9, 'lodge', '#8a5a3a'], [47, 58, 10, 'lodge', '#7a3a2a']], W, D, 5);
  edgeRow(b, 's', [[0, 12, 9, 'lodge', '#8a5a3a'], [12, 24, 8, 'lodge', '#6a4a3a'], [24, 34, 10, 'lodge', '#9a6a4a'], [34, 46, 9, 'lodge', '#7a4a2a'], [46, 58, 9, 'lodge', '#8a4a32']], W, D, 5);
  b.solid(0, 5, 2.2, D - 5, 6, null, 0, { firs: 'w' }); b.solid(W - 2.2, 5, W, D - 5, 6, null, 0, { firs: 'e' });
  b.props.push({ k: 'firwall', W, D });
  // the great tree in the middle
  b.solid(27.8, 23.8, 30.2, 26.2, 8, null); b.props.push({ k: 'bigtree', x: 29, z: 25 });
  b.ring('bauble', 29, 25, 2.25, 6, 0.3);
  // the ice rink (boards round it, two ways in); skaters' benches
  const rx0 = 6, rz0 = 9, rx1 = 22, rz1 = 21;
  b.solid(rx0, rz0, rx1, rz0 + 0.2, 1.0); b.solid(rx0, rz1 - 0.2, rx0 + 6, rz1, 1.0); b.solid(rx0 + 9, rz1 - 0.2, rx1, rz1, 1.0);
  b.solid(rx0, rz0, rx0 + 0.2, rz1, 1.0); b.solid(rx1 - 0.2, rz0, rx1, rz0 + 4, 1.0); b.solid(rx1 - 0.2, rz0 + 7, rx1, rz1, 1.0);
  b.props.push({ k: 'rink', x0: rx0, z0: rz0, x1: rx1, z1: rz1, gaps: [['s', rx0 + 6, rx0 + 9], ['e', rz0 + 4, rz0 + 7]] });
  b.prop('bench', 10, 23, Math.PI); b.prop('bench', 25, 13, Math.PI / 2);
  // huts along the north and east, the cocoa stand, fire pits with log seats, snowmen, sleds
  [[30, 7.4, 0, 'gifts'], [36, 7.4, 0, 'gifts'], [42, 7.4, 0, 'cocoa'], [48, 7.4, 0, 'gifts']].forEach(([x, z, r, t], i) => b.prop('chalet', x, z, r, { task: t, col: ['#c8402e', '#2e7a4a', '#7a4a2a', '#2e5aa8'][i] }));
  [[53.4, 18, -Math.PI / 2, 'gifts'], [53.4, 25, -Math.PI / 2, 'cocoa'], [53.4, 32, -Math.PI / 2, 'gifts']].forEach(([x, z, r, t], i) => b.prop('chalet', x, z, r, { task: t, col: ['#e0a52a', '#8a2f3a', '#3a8a8a'][i] }));
  b.prop('stall', 40, 31, Math.PI / 2, { task: 'cocoa', col: '#7a3a1e', goods: 'cups' });
  for (const [cx, cz] of [[17, 35], [39, 41]]) {
    b.solid(cx - 0.65, cz - 0.65, cx + 0.65, cz + 0.65, 0.45, null); b.props.push({ k: 'firepit', x: cx, z: cz });
    b.ring('firepit', cx, cz, 1.35, 4, Math.PI / 4);
    for (let k = 0; k < 3; k++) { const a = k / 3 * Math.PI * 2; b.prop('logs', cx + Math.sin(a) * 2.7, cz + Math.cos(a) * 2.7, a + Math.PI / 2); }
  }
  b.prop('snowman', 8, 41, 0); b.prop('snowman', 46, 17, Math.PI / 2); b.prop('snowman', 27, 41.5, Math.PI);
  b.prop('sled', 24, 37, 0.4); b.prop('sled', 49, 41, -0.3); b.prop('sled', 4.5, 27, 1.2);
  for (const [x, z, s] of [[4, 8, 1], [8, 30, 1.2], [23, 30, 0.9], [34, 17, 1], [46, 37, 1.1], [33, 34, 0.8], [13, 44, 1], [51, 44, 0.9], [4, 44, 1.1], [24.5, 8.5, 0.9]]) b.prop('pine', x, z, 0, { s });
  for (const [x, z] of [[15, 27], [34, 26], [46, 12], [22, 42]]) b.prop('lamp', x, z, 0, { winter: true });
  b.prop('notice', 3.4, 33, Math.PI / 2, { task: 'notice' });
  b.station('shovel', 20, 27, faceYaw(1, 0)); b.station('shovel', 36, 37, faceYaw(0, 1)); b.station('shovel', 47, 28, faceYaw(-1, 0)); b.station('shovel', 12, 6.5, faceYaw(1, 0));
  b.props.push({ k: 'lights', from: [6, 6], to: [52, 6] }, { k: 'lights', from: [29, 25], to: [16, 33] }, { k: 'lights', from: [29, 25], to: [44, 31] }, { k: 'lights', from: [29, 25], to: [36, 9] });
  b.path([[29, 5], [29, 45]], 4); b.path([[2, 30], [56, 30]], 3.5);
  b.hunter = { x: 29, z: 44, yaw: 0 };
}

function buildStation(b) {
  const W = 64, D = 42;
  b.ground = 'terrazzo';
  b.indoor = true;
  // the hall's walls (drawn by hdview.js), the roof is drawn only (glass, steel)
  b.solid(0, 0, W, 1, 14); b.solid(0, D - 1, W, D, 14); b.solid(0, 0, 1, D, 14); b.solid(W - 1, 0, W, D, 14);
  // the platform: a train stands along it; past it the tracks (out of reach)
  b.solid(1, 1, W - 1, 8.4, 4.2, null, 0, { train: true });
  b.props.push({ k: 'trains', z: 4.7, x0: 3, x1: 61 });
  b.props.push({ k: 'platform', z: 8.4 });
  // pillars in two rows, the clock in the middle, kiosks, benches, ticket machines, the departures board
  for (const z of [14, 34]) for (let x = 8; x <= 56; x += 12) b.prop('pillar', x, z);
  b.prop('clock', 32, 24);
  b.ring('board', 32, 24, 2.25, 4, Math.PI / 4);
  b.prop('kiosk', 16, 24, 0, { task: 'kiosk', col: '#2a5a8a', sign: 'NEWS' }); b.prop('kiosk', 48, 24, 0, { task: 'coffee', col: '#6a3a1e', sign: 'COFFEE' });
  for (const [x, z] of [[24, 18], [40, 18], [24, 30], [40, 30]]) b.prop('bench2', x, z, 0);
  for (let k = 0; k < 4; k++) b.prop('ticket', 1.8, 14 + k * 2.2, Math.PI / 2);
  for (let k = 0; k < 3; k++) b.prop('phone', 62.25, 16 + k * 2.5, -Math.PI / 2);
  b.props.push({ k: 'departures', x: 32, z: D - 1.05, w: 14 });
  for (const x of [27, 30.5, 34, 37.5]) b.station('board', x, 37.8, Math.PI);
  b.prop('mapstand', 10, 37, 0); b.prop('mapstand', 54, 11.5, Math.PI);
  b.prop('trolley', 20, 11, Math.PI / 2); b.prop('trolley', 44, 11.2, Math.PI / 2); b.prop('trolley', 58, 36, 0);
  // shop fronts on the south wall
  b.props.push({ k: 'shopfront', x0: 3, x1: 15, z: D - 1, name: 'BAKERY', col: '#8a4a2a' }, { k: 'shopfront', x0: 47, x1: 61, z: D - 1, name: 'FLOWERS', col: '#3a6a3a' });
  b.prop('stall', 9, 38.6, Math.PI, { task: 'stall', col: '#8a4a2a', goods: 'bread' }); b.prop('flowerbox', 54, 39.8, Math.PI); b.prop('flowerbox', 51, 39.8, Math.PI);
  for (const [x, z] of [[18, 36.5], [46, 12], [60, 26], [4, 30]]) b.prop('bin', x, z);
  b.station('sweep', 12, 20, faceYaw(1, 0)); b.station('sweep', 52, 30, faceYaw(-1, 0)); b.station('sweep', 32, 12, faceYaw(0, 1));
  b.hunter = { x: 32, z: 38.5, yaw: 0 };
}

// ---------- loading ----------
const cache = new Map();
export function loadHdMap(id) {
  if (!HD_MAPS[id]) id = HD_MAP_IDS[0];
  if (cache.has(id)) return cache.get(id);
  const def = HD_MAPS[id];
  const b = new Builder(def);
  def.build(b);
  // the floor everyone stands on, and walls round the edge (nobody leaves the map)
  b.boxes.push({ x0: -40, y0: -1, z0: -40, x1: def.W + 40, y1: 0, z1: def.D + 40, m: 1, mat: null, floor: true, walk: true });
  for (const [x0, z0, x1, z1] of [[-2, -2, def.W + 2, 0], [-2, def.D, def.W + 2, def.D + 2], [-2, -2, 0, def.D + 2], [def.W, -2, def.W + 2, def.D + 2]]) b.solid(x0, z0, x1, z1, 30, null);
  const map = {
    id, name: def.name, theme: def.theme, indoor: !!def.indoor, W: def.W, D: def.D, npcs: def.npcs,
    boxes: b.boxes, props: b.props, stations: b.stations, water: b.water, paths: b.paths, buildings: b.buildings,
    ground: b.ground, hunter: b.hunter,
  };
  map.nav = new HdNav(map);
  // task spots nobody can reach are left out (checked by check_hide.mjs: there should be none)
  // (a spot may stand right against its prop, closer than the walking grid's margin: it counts when a walkable
  // cell is within 1.1 m, the way in)
  const all = map.stations.length;
  map.stations = map.stations.filter(s => map.nav.nearest(s.x, s.z, 1.1) >= 0).map((s, i) => ({ ...s, i }));
  map.dropped = all - map.stations.length;
  map.kinds = [...new Set(map.stations.map(s => s.kind))];
  // where gems can appear: open spots on the main walking area, 3.5 m apart, clear of task spots
  const r = rng(id.length * 977 + def.W * 31 + def.D);
  map.gemSpots = [];
  for (let n = 0; n < 4000 && map.gemSpots.length < 34; n++) {
    const [x, z] = map.nav.randomSpot(r);
    const c = map.nav.cell(x, z), i = c % map.nav.W, k = (c - i) / map.nav.W;
    let roomy = true;
    for (let dk = -1; dk <= 1 && roomy; dk++) for (let di = -1; di <= 1; di++) { const cc = (k + dk) * map.nav.W + i + di; if (!map.nav.main[cc]) { roomy = false; break; } }
    if (!roomy) continue;
    if (map.gemSpots.some(g => Math.hypot(g.x - x, g.z - z) < 3.5)) continue;
    if (map.stations.some(s => Math.hypot(s.x - x, s.z - z) < 1.4)) continue;
    map.gemSpots.push({ x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
  }
  cache.set(id, map);
  return map;
}
