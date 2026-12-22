// Four maps only FPV drones fly over (dronemaps.js: existingMaps). They are never offered for 2v2, deathmatch or the range.
//   arena    The Pool Hall: one tall, bright hall in the Poolrooms' look (poolview.js draws it from the plan below): a tiled
//            court on the west side, a low wall, and a pool with an alcove at each end on the east side
//   sandbar  a sunny sand bar in the sea: beach huts on a boardwalk, dunes, a lifeguard tower (theme 'beach')
//   piazza   a village square: houses all round, a church and its tower, paving (theme 'village')
//   summit   a snowy mountain station: red huts, a fence, crates and a snowcat truck (theme 'snow')
// No three.js in here: the host, every player and the home server build the same world from it.
import { POOL } from './poolmap.js';

// ---------- The Pool Hall ----------
//   x runs west → east (0…44), z north → south (0…18). The deck is at POOL.G (3 m), the water at POOL.WY, the roof's
//   underside at POOL.ROOF. The glazed outer walls are 0.5 m thick; beyond them is open sky.
const { G, WY, ROOF } = POOL;
const ROOFT = ROOF + 0.4;
const W = 44, D = 18;
const COURT = { x0: 2, z0: 2, x1: 17, z1: 16, cx: 9.5, cz: 9 };
const DIVIDER = { x0: 17, x1: 18, h: 1.6 };      // the low wall between the court and the pool

const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const sdBox = (x, z, x0, z0, x1, z1, rad) => {
  const dx = Math.abs(x - (x0 + x1) / 2) - ((x1 - x0) / 2 - rad), dz = Math.abs(z - (z0 + z1) / 2) - ((z1 - z0) / 2 - rad);
  return Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) + Math.min(Math.max(dx, dz), 0) - rad;
};

function makePlan() {
  const plan = { arena: true, level: 'normal' };
  plan.pillars = [];
  plan.rings = [];
  // the pool: the main basin and the alcove at each end melted into it
  const P = { name: 'pitch', boxes: [[21.5, 3.5, 38.5, 14.5, 0.5], [20, 7, 22, 11, 0.25], [38, 7, 40, 11, 0.25]], k: 0.5, bottom: G - 1.8, clip: [18, 2, 42, 16] };
  const o = { ...P, id: 0, y: WY, bites: [] };
  o.raw = (x, z) => { let d = 1e9; for (const b of P.boxes) d = smin(d, sdBox(x, z, ...b), P.k); return d; };
  o.sdf = o.raw;
  o.x0 = 19; o.z0 = 2.5; o.x1 = 41; o.z1 = 15.5;
  plan.pools = [o];
  const Wc = W * 2, Dc = D * 2;
  plan.poolGrid = new Int8Array(Wc * Dc).fill(-1);
  for (let iz = Math.floor(o.z0 * 2); iz < Math.ceil(o.z1 * 2); iz++) for (let ix = Math.floor(o.x0 * 2); ix < Math.ceil(o.x1 * 2); ix++) {
    if (o.sdf(ix * 0.5 + 0.25, iz * 0.5 + 0.25) < 0.3) plan.poolGrid[iz * Wc + ix] = 0;
  }
  plan.poolAt = (x, z) => { const ix = Math.floor(x * 2), iz = Math.floor(z * 2); return ix < 0 || iz < 0 || ix >= Wc || iz >= Dc ? -1 : plan.poolGrid[iz * Wc + ix]; };
  plan.shallows = [];
  // windows: tall arches in the south wall (the low sun comes in through them) and round-topped ones in the west wall;
  // a row of small capsules high in the north wall
  const O = [];
  const snap = v => Math.round(v * 2) / 2;
  for (let x = 4.5; x < 41; x += 4.25) O.push({ axis: 'z', a0: 16, a1: 16.5, u0: x - 0.9, u1: x + 0.9, y0: G + 0.8, y1: G + 4.6, shape: 'arch', out: 1 });
  for (const z of [5.5, 12.5]) O.push({ axis: 'x', a0: 1.5, a1: 2, u0: z - 1, u1: z + 1, y0: G + 1, y1: G + 4.4, shape: 'arch', out: -1 });
  for (let x = 6; x < 40; x += 7) O.push({ axis: 'z', a0: 1.5, a1: 2, u0: x - 1.5, u1: x + 1.5, y0: G + 5.2, y1: G + 6.2, shape: 'capsule', out: -1 });
  for (const q of O) { q.u0 = snap(q.u0); q.u1 = snap(q.u1); }
  plan.openings = O;
  plan.slant = null;
  // skylights: over the court and over the pool (one round one over each middle)
  const S = [];
  const sky = (x0, z0, x1, z1, round = false) => S.push({ x0, z0, x1, z1, round });
  sky(4, 4, 6.5, 6.5); sky(12.5, 4, 15, 6.5); sky(4, 11.5, 6.5, 14); sky(12.5, 11.5, 15, 14); sky(8.5, 8, 10.5, 10, true);
  sky(24, 5, 27, 7); sky(33, 5, 36, 7); sky(24, 11, 27, 13); sky(33, 11, 36, 13); sky(29, 8, 31, 10, true);
  plan.skylights = S;
  plan.rooms = [{ name: 'hall', x0: 2, z0: 2, x1: 42, z1: 16, y0: 0, y1: ROOF, wall: 'tile', ceil: 'big', cove: 0.6 }];
  plan.roomAt = (x, y, z) => plan.rooms.find(r => x >= r.x0 - 0.01 && x <= r.x1 + 0.01 && z >= r.z0 - 0.01 && z <= r.z1 + 0.01 && y >= r.y0 - 0.01 && y <= r.y1 + 0.01) || null;
  plan.ladders = [];
  plan.exit = null; plan.lift = null; plan.tower = null; plan.well = null; plan.drain = null; plan.lanes = null; plan.grottoSteam = null;
  plan.valves = []; plan.bridges = []; plan.slides = [];
  plan.noClimb = []; plan.climbOK = () => false;
  // five floaties adrift on the pool
  plan.floaties = [
    { name: 'red', x: 30, z: 9, color: '#d83a2e', stripe: '#f4f1ea' },
    { name: 'yellow', x: 25, z: 6, color: '#f2c227', stripe: null },
    { name: 'blue', x: 34.5, z: 5.5, color: '#2f6fd8', stripe: '#f4f1ea' },
    { name: 'green', x: 26.5, z: 12, color: '#3aa95a', stripe: null },
    { name: 'pink', x: 36, z: 11.5, color: '#e7609b', stripe: '#f4f1ea' },
  ];
  // painted lines in pale blue tile: the court's edge and centre line, the pool's lane lines
  const C = COURT, st = [];
  const line = (x0, z0, x1, z1, y = G, wk = 0) => st.push({ x0, z0, x1, z1, y, wk });
  line(C.x0 + 0.6, C.z0 + 0.6, C.x1 - 0.6, C.z0 + 0.75); line(C.x0 + 0.6, C.z1 - 0.75, C.x1 - 0.6, C.z1 - 0.6);
  line(C.x0 + 0.6, C.z0 + 0.6, C.x0 + 0.75, C.z1 - 0.6); line(C.x1 - 0.75, C.z0 + 0.6, C.x1 - 0.6, C.z1 - 0.6);
  line(C.cx - 0.075, C.z0 + 0.6, C.cx + 0.075, C.z1 - 0.6);
  for (const z of [6.25, 9, 11.75]) line(23, z - 0.15, 37, z + 0.15, G - 1.8, 1);
  plan.stripes = st;
  plan.drains = [[19, 3], [19, 15], [41, 3], [41, 15], [3, 3], [3, 15], [16, 3], [16, 15]].map(([x, z]) => ({ x, y: G, z }));
  // beyond the glazed walls: open sky (poolview.js draws nothing there)
  plan.outdoors = (ix, iz) => ix < 3 || iz < 3 || ix >= W * 2 - 3 || iz >= D * 2 - 3;
  plan.sunBox = { c: [22, 6.5, 9], box: [1.5, 0, 1.5, W - 1.5, ROOFT, D - 1.5] };
  return plan;
}

// The map definition the World is built from (same shape as the maps in maps.js).
export function arenaMap() {
  const plan = makePlan();
  return {
    name: 'The Pool Hall',
    description: 'A tiled court and a pool under the skylights.',
    mode: 'fly',
    theme: 'pool',
    size: [W, D],
    massHeight: ROOFT,
    level: 'normal',
    pool: plan,
    // the pool's smooth sides only stop you once you are down in it (as in the Poolrooms)
    solid(x, z, r, y, step) {
      if (y + step < G - 0.02) {
        const i = plan.poolAt(x, z);
        if (i >= 0 && plan.pools[i].sdf(x, z) > -r) return true;
      }
      return false;
    },
    build(b) {
      const air = (x0, z0, x1, z1, y0, y1) => b.cut(x0, z0, x1, z1, y0, y1);
      air(0, 0, W, D, ROOFT, 99);
      b.open(0, 0, 1.5, D); b.open(W - 1.5, 0, W, D); b.open(0, 0, W, 1.5); b.open(0, D - 1.5, W, D);
      // the hall
      air(2, 2, W - 2, D - 2, G, ROOF);
      // the low wall between the court and the pool
      b.add(DIVIDER.x0, 2, DIVIDER.x1, D - 2, G, G + DIVIDER.h, 'mass');
      // windows (glazed) and skylights
      for (const o of plan.openings) {
        const r = o.axis === 'x' ? [o.a0, o.u0, o.a1, o.u1] : [o.u0, o.a0, o.u1, o.a1];
        air(r[0], r[1], r[2], r[3], o.y0, o.y1);
        if (o.out) b.add(r[0], r[1], r[2], r[3], o.y0, o.y1, '_glass');
      }
      for (const s of plan.skylights) air(s.x0, s.z0, s.x1, s.z1, ROOF, 99);
      // the pool: dug out of the deck cell by cell
      const p = plan.pools[0], body = b.body({ y: WY, bottom: p.bottom, pool: 0, name: p.name });
      const Wc = W * 2;
      for (let iz = 0; iz < D * 2; iz++) for (let ix = 0; ix < Wc; ix++) {
        if (plan.poolGrid[iz * Wc + ix] < 0) continue;
        const x = ix * 0.5, z = iz * 0.5;
        air(x, z, x + 0.5, z + 0.5, p.bottom, G);
        b.wet(body, x, z, x + 0.5, z + 0.5);
      }
      // six starting pads in a ring on the court, facing out
      for (let k = 0; k < 6; k++) {
        const a = k / 6 * Math.PI * 2 + 0.3, x = COURT.cx + Math.cos(a) * 4.6, z = COURT.cz + Math.sin(a) * 4.2;
        b.spawn('atk', x, z, Math.atan2(x - COURT.cx, z - COURT.cz));
      }
      b.spawn('def', COURT.cx, COURT.cz, 0);
    },
  };
}

// ---------- Sandbar, Piazza and Summit ----------
const EAST = -Math.PI / 2, WEST = Math.PI / 2;
const SIZE = [44, 34];
const spawns = (b) => { b.spawn('atk', 17, 17, EAST); b.spawn('def', 27, 17, WEST); };

export const FLY_MAPS = {
  sandbar: {
    name: 'Sandbar',
    description: 'A sunny sand bar out in the sea: beach huts on a boardwalk, dunes and a lifeguard tower.',
    mode: 'fly',
    theme: 'beach',
    size: SIZE,
    massHeight: 6,
    build(b) {
      b.open(0, 0, 44, 34);
      // the boardwalk and the beach huts behind it (north)
      b.wall(4, 2.5, 40, 5, 0.3, 'slab');
      for (const x of [7, 12, 17, 27, 32, 37]) { b.wall(x - 1.5, 0.5, x + 1.5, 2.5, 2.8, 'building'); b.roof(x - 1.75, 0.25, x + 1.75, 3, 2.8); }
      // dunes along the west and east ends
      for (const [z0, z1, h] of [[3, 8, 0.6], [8, 13, 1.1], [13, 18, 0.8], [18, 24, 1.2], [24, 30, 0.7]]) { b.wall(0.5, z0, 3, z1, h, 'low'); b.wall(41, z0 + 1, 43.5, z1 + 1, h * 0.9, 'low'); }
      // the lifeguard tower (south-east): four legs, a deck, a roof
      for (const [x, z] of [[36, 27], [38.5, 27], [36, 29.5], [38.5, 29.5]]) b.wall(x, z, x + 0.5, z + 0.5, 4.6, 'pillar');
      b.wall(36, 27, 39, 30, 2.2, 'platform'); b.cut(36.5, 27.5, 38.5, 29.5, 0, 1.9);
      b.roof(35.6, 26.6, 39.4, 30.4, 4.6);
      // a few things lying about (clear of the middle)
      b.barrel(5, 6); b.barrel(39, 6); b.box(8.5, 30, 10, 31.5); b.crate(30, 30, 32, 32, 1.2); b.box(4, 22, 5.5, 23.5);
      spawns(b);
    },
  },

  piazza: {
    name: 'Piazza',
    description: 'A paved village square with houses all round, a church and its bell tower.',
    mode: 'fly',
    theme: 'village',
    size: SIZE,
    massHeight: 8,
    village: { hMin: 6, hMax: 10.5, palette: ['#e6c9a0', '#dcae7a', '#d39b6a', '#e8d6b8', '#c98a5e', '#e3b98c', '#cf9f7a', '#efe3cc', '#d8b48a', '#e9cfa8'] },
    build(b) {
      // the church and its tower on the north side
      b.house(25, 0, 33, 5.5, { h: 11.5, mat: 'stone', color: '#dccaa6', roof: 'gable-z', kind: 'church', quoins: false, balcony: false, plants: false, chimney: false, shutters: null });
      b.house(33, 0, 37, 4, { h: 18, mat: 'stone', color: '#dccaa6', roof: 'tower', kind: 'tower', quoins: false, balcony: false, plants: false, chimney: false, shutters: null });
      // the square and the streets out of it
      b.open(9, 5.5, 35, 28.5);
      b.open(19, 0, 23, 5.5); b.open(0, 15, 9, 19); b.open(35, 16, 44, 20); b.open(19, 28.5, 23, 34);
      b.deco('paving', 9, 5.5, 35, 28.5);
      b.well(9.5, 6, 10.9, 7.4);
      b.cart(36, 16.5, 39, 18, '+x'); b.cart(4, 17, 7, 18.5, '-x');
      b.barrel(33.5, 26.5); b.barrel(9.6, 26.8);
      spawns(b);
    },
  },

  summit: {
    name: 'Summit',
    description: 'A snowy station high in the mountains: red huts, a fence, crates and a snowcat.',
    mode: 'fly',
    theme: 'snow',
    size: SIZE,
    massHeight: 3.2,          // (low stone walls round it: the mountains show over them)
    build(b) {
      b.open(3, 2, 41, 32);
      // red station huts on the north side, a store on the west
      b.wall(5, 2, 15, 6, 5, 'building'); b.roof(4.6, 1.6, 15.4, 6.4, 5);
      b.wall(28, 2, 38, 5.5, 4.2, 'building'); b.roof(27.6, 1.6, 38.4, 5.9, 4.2);
      b.wall(3, 12, 7, 22, 3.6, 'building'); b.roof(2.6, 11.6, 7.4, 22.4, 3.6);
      // a fence along the south, a generator, crates, barrels and the snowcat
      b.wall(4, 30, 40, 30.3, 1.3, 'fence');
      b.wall(36, 9, 39, 11.5, 2.4, 'machine');
      b.crate(37, 20, 39, 22); b.crate(37.5, 22.5, 39.5, 24, 1.2); b.box(9, 27, 10.5, 28.5); b.barrel(16, 7.5); b.barrel(30, 27.5);
      b.truck(18, 27, 25.5, 29.5, '+x');
      spawns(b);
    },
  },
};
