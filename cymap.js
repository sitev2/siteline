// The Courtyard: a Backrooms level after Level 1 (the garage). ONE fixed, hand-made layout (not random), like the
// garage. A tall roofed courtyard at dusk, with apartment blocks on all four sides: four floors of flats behind rows of
// small square windows, galleries (balconies) round the courtyard on floors 1–3, two long open stairs up the west and
// east facades and a closed stairwell in the north block. The roof is 20 m up, with skylights. In the middle of the
// courtyard: a round wooden deck with the trapdoor (the way out). The players come up the lift shaft in the middle of
// the south facade (the lift car is the start room). No three.js in here: the host, every player and the home server
// build the same world from it.
//
//   x runs west → east (0…64), z north → south (0…54); 1 m of solid edge all round.
//   The courtyard's facades: west x 12, east x 52, north z 12, south z 42. Each block is 11 m deep.
//   Floors f = 0…3 at y = f × 3.2 (2.9 m clear, 0.3 m slabs). Above the blocks' top floor: two storeys of windows
//   nobody can reach (12.8–20 m), then the courtyard's roof.
import { rng, brLevel } from './brmap.js';
import { CELL } from './world.js';

export const CY = {
  size: [64, 54],
  H: 3.2,               // one storey
  floors: 4,            // floors with flats (0…3)
  clear: 2.9,           // floor to ceiling in the flats
  door: 2.2,            // doorway height
  sill: 1.1, winTop: 2.1,      // the small square windows (1 × 1 m)
  top: 12.8,            // where the flats end (the storeys above are only windows)
  roof: 20,             // the courtyard's roof (skylights)
  court: { x0: 12, z0: 12, x1: 52, z1: 42 },        // the facade lines
  air: { x0: 14.5, z0: 14.5, x1: 49.5, z1: 39.5 },   // the open air column inside the gallery rails
  gal: 2.5,             // gallery depth (from the facade into the courtyard; its outer 0.5 m is the railing)
  unit: 5,              // one flat's width along the facade
};
export const floorY = f => f * CY.H;
// which floor a height is on (0…3)
export const floorOf = y => Math.max(0, Math.min(CY.floors - 1, Math.floor((y + 1.2) / CY.H)));
// the keys: 2 for each player in the game (the host hides them in different rooms, spread over every floor)
export const KEYS_PER_PLAYER = 2;
export const keysFor = players => Math.max(1, players) * KEYS_PER_PLAYER;
export const cyLevel = v => brLevel(String(v == null ? '' : v).split(':').pop());
// two layouts (the variant is "<style>:<difficulty>"): 'photo' (the default: cyphoto.js, as in the owner's reference
// photo) and 'galleries' (this file: the first version, with galleries and open stairs)
export const cyStyle = v => (String(v == null ? '' : v).split(':')[0] === 'galleries' ? 'galleries' : 'photo');
export const cyVariant = (style, level) => `${style === 'galleries' ? 'galleries' : 'photo'}:${brLevel(level)}`;

// ---------- the keys and the trapdoor (both layouts: they share plan.rooms, plan.trap) ----------
export const KEY_REACH = 2.0;          // the host lets you take a key from this far (the hand button shows from 1.55 m)
export const TRAP_REACH = 2.4;         // and put one in the trapdoor from this far from its middle
export const TRAP_DELAY = 1.4;         // the last key in: the trapdoor's bolts go back, then it swings up (s)
// where the keys go this game: n of them, each in a different room, a few on every floor (the floors in turn, in a
// random order; a flat with no key yet first), each on one of its room's spots. rand: 0…1 (the host: Math.random)
export function pickKeys(plan, n, rand = Math.random) {
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const byFloor = [...Array(CY.floors)].map((_, f) => shuffle(plan.rooms.map((r, i) => i).filter(i => plan.rooms[i].f === f && plan.rooms[i].spots.length)));
  const order = shuffle([...Array(CY.floors).keys()]), out = [];
  for (let g = 0; out.length < n && g < n * 8 + 8; g++) {
    const list = byFloor[order[g % order.length]];
    if (!list.length) continue;
    let k = list.findIndex(i => !out.some(o => plan.rooms[o.room].unit === plan.rooms[i].unit));
    if (k < 0) k = 0;
    const room = list.splice(k, 1)[0];
    out.push({ room, spot: Math.floor(rand() * plan.rooms[room].spots.length) });
  }
  return out;
}
// the trapdoor open (its square is a hole: you drop through) or shut (floor again). Host and every player do this.
export function setTrapOpen(world, open) {
  const T = world.def.cy.trap;
  if (!world.pitGrid) world.pitGrid = new Uint8Array(world.w * world.h);
  for (let iz = Math.round(T.z0 / CELL); iz < Math.round(T.z1 / CELL); iz++) for (let ix = Math.round(T.x0 / CELL); ix < Math.round(T.x1 / CELL); ix++) world.pitGrid[iz * world.w + ix] = open ? 1 : 0;
  world.ver = (world.ver || 0) + 1;
}

// ---------- the four blocks, in each one's own frame ----------
// u runs along the facade (world x for north / south, world z for west / east), w goes into the block from the
// facade line (0 = the facade's courtyard face, 11 = the back of the block).
const SIDES = {
  N: { line: 12, sign: -1, n: 8 },     // facade z = 12, the block lies north of it
  S: { line: 42, sign: 1, n: 8 },
  W: { line: 12, sign: -1, n: 6 },     // facade x = 12, the block lies west of it
  E: { line: 52, sign: 1, n: 6 },
};
const U0 = 12;                         // every row of flats starts at 12 along its facade
const alongX = side => side === 'N' || side === 'S';
// a rectangle in a block's frame → [x0, z0, x1, z1]
export function rectOf(side, u0, w0, u1, w1) {
  const s = SIDES[side], a = s.line + s.sign * w0, b = s.line + s.sign * w1, lo = Math.min(a, b), hi = Math.max(a, b);
  return alongX(side) ? [u0, lo, u1, hi] : [lo, u0, hi, u1];
}
export function pointOf(side, u, w) { const s = SIDES[side], d = s.line + s.sign * w; return alongX(side) ? { x: u, z: d } : { x: d, z: u }; }
// the facade's normal, out into the courtyard
export const outward = side => (side === 'N' ? [0, 1] : side === 'S' ? [0, -1] : side === 'W' ? [1, 0] : [-1, 0]);
// flats that aren't flats: the north block's stairwell, the south block's lift shaft (and the blank wall either side)
const SKIP = { N: [3], S: [3, 4], W: [], E: [] };

// ---------- furniture (in a flat's frame: u from the flat's inside wall, w as above) ----------
// kind: what garview-style drawing it gets (cyview.js); h: how tall (solid up to there: '_furn' spans); spots: where a
// key can lie on it (y above the floor). The front room's doorway is at u 0.5…2 (kept clear), its window at u 2.5…3.5,
// the way through to the back room at u 2.5…4 (w 5.5…6).
const FRONT = [
  { name: 'kitchen', furn: [
    { kind: 'counter', u0: 4, w0: 0.5, u1: 4.5, w1: 3, h: 0.9, spots: [[4.22, 1.2, 0.92], [4.22, 2.5, 0.92]] },
    { kind: 'table', u0: 1, w0: 3, u1: 2, w1: 4, h: 0.75, spots: [[1.45, 3.55, 0.77]] },
  ] },
  { name: 'living', furn: [
    { kind: 'sofa', u0: 0, w0: 3.5, u1: 1, w1: 5.5, h: 0.8, spots: [[0.82, 4.4, 0.5]] },
    { kind: 'shelf', u0: 4, w0: 1, u1: 4.5, w1: 3, h: 1.8, spots: [[4.26, 1.6, 0.97], [4.26, 2.45, 1.37]] },
  ] },
  { name: 'bare', furn: [
    { kind: 'wardrobe', u0: 0, w0: 4, u1: 0.5, w1: 5.5, h: 2.0, spots: [] },
    { kind: 'sideboard', u0: 4, w0: 1, u1: 4.5, w1: 3, h: 0.85, spots: [[4.24, 1.5, 0.87], [4.24, 2.6, 0.87]] },
  ] },
];
const BACK = [
  { name: 'bedroom', furn: [
    { kind: 'bed', u0: 0, w0: 8.5, u1: 1.5, w1: 10.5, h: 0.5, spots: [[1.2, 9.5, 0.55]] },
    { kind: 'nightstand', u0: 0, w0: 8, u1: 0.5, w1: 8.5, h: 0.55, spots: [[0.25, 8.25, 0.57]] },
    { kind: 'wardrobe', u0: 4, w0: 8.5, u1: 4.5, w1: 10.5, h: 2.0, spots: [] },
  ] },
  { name: 'store', furn: [
    { kind: 'shelf', u0: 0, w0: 6.5, u1: 0.5, w1: 9.5, h: 1.8, spots: [[0.24, 7.2, 0.97], [0.24, 8.7, 1.37]] },
    { kind: 'boxes', u0: 3, w0: 9.5, u1: 4.5, w1: 10.5, h: 0.7, spots: [[3.6, 10.0, 0.72]] },
  ] },
  { name: 'empty', furn: [
    { kind: 'mattress', u0: 2.5, w0: 9, u1: 4.5, w1: 10.5, h: 0.2, spots: [[3.5, 9.8, 0.22]] },
    { kind: 'chair', u0: 0, w0: 6.5, u1: 0.5, w1: 7, h: 0.5, spots: [[0.25, 6.75, 0.5]] },
  ] },
];
// every front room has a board of hooks by its door (a key can hang there)
const HOOK = { u: 0.04, w: 2.6, y: 1.5 };

// ---------- the open stairs and the galleries ----------
// west stair: x 14.5–17 (inner rail 14.5–15, steps 15–16.5, outer rail 16.5–17), climbing south (+z);
// east stair: x 47–49.5 (outer rail 47–47.5, steps 47.5–49, inner rail 49–49.5), climbing north (−z).
// Each flight is 5 m (10 steps of 0.32 m), with a 2 m landing level with the gallery at the top of each.
const STAIRS = [
  { side: 'W', x0: 14.5, x1: 17, walk: [15, 16.5], inner: [14.5, 15], outer: [16.5, 17], dir: 1, z: 17 },
  { side: 'E', x0: 47, x1: 49.5, walk: [47.5, 49], inner: [49, 49.5], outer: [47, 47.5], dir: -1, z: 37 },
];
const FLIGHT = 5, LANDING = 2;
// the flights of a stair: [{ z0, z1, h0, h1 }] (z0 < z1) and its landings [{ z0, z1, y, f }]
export function stairParts(s) {
  const flights = [], landings = [];
  let z = s.z;
  for (let f = 0; f < CY.floors - 1; f++) {
    const a = z, b = z + s.dir * FLIGHT, c = b + s.dir * LANDING;
    flights.push({ z0: Math.min(a, b), z1: Math.max(a, b), h0: floorY(f), h1: floorY(f + 1), up: s.dir });
    landings.push({ z0: Math.min(b, c), z1: Math.max(b, c), y: floorY(f + 1), f: f + 1 });
    z = c;
  }
  return { flights, landings, end: s.dir > 0 ? [z, z + 0.5] : [z - 0.5, z] };
}
// the closed stairwell in the north block (flat 3's place): two flights a storey, with a half landing at the back
const WELL = { x0: 27.5, x1: 32, z0: 1.5, z1: 11.5, a: [27.5, 29.5], b: [30, 32], wall: [29.5, 30], front: [10, 11.5], back: [1.5, 4], run: [4, 10], door: [28, 31.5] };

// the lift (the start room): the car fills its shaft, 3 × 3 m, in the middle of the south facade; its door faces north
const LIFT = { x0: 30.5, z0: 42.5, x1: 33.5, z1: 45.5, door: [31, 33], shaft: [30, 42, 34, 46], top: 16, roof: 2.6 };

// the courtyard: four raised grass beds round the wooden circle, the trapdoor in its middle, skylights in the roof
const BEDS = [[19, 17, 27, 23], [37, 17, 45, 23], [19, 31, 27, 37], [37, 31, 45, 37]];
const CIRCLE = { x: 32, z: 27, r: 3.5 };
const TRAP = { x0: 31, z0: 26, x1: 33, z1: 28 };
const SKY_X = [15, 22.5, 30, 37.5, 45], SKY_Z = [17, 25, 33], SKY = 4;

const WARM = [1.0, 0.66, 0.36], LAMP = [1.0, 0.8, 0.58], SODIUM = [1.0, 0.55, 0.22], CAR = [0.95, 0.9, 0.78];

// The whole plan as plain data (the same on every computer): where everything is.
function makePlan(level) {
  const R = rng(4242);
  const plan = { level, style: 'galleries', roof: CY.roof, storeys: 6, sides: Object.keys(SIDES), stairs: STAIRS.map(s => ({ ...s, ...stairParts(s) })), well: WELL, wells: [], halls: [], hallLamps: [], lift: LIFT, beds: BEDS.map(([x0, z0, x1, z1]) => ({ x0, z0, x1, z1 })), circle: CIRCLE, trap: TRAP };
  plan.skylights = [];
  for (const z of SKY_Z) for (const x of SKY_X) plan.skylights.push({ x0: x, z0: z, x1: x + SKY, z1: z + SKY });
  // ---- the flats: which can be entered (2 a side on every floor, now and then two side by side with a hole
  // knocked through between them), which are lit ----
  plan.units = [];
  for (let f = 0; f < CY.floors; f++) for (const side of plan.sides) {
    const ks = [...Array(SIDES[side].n).keys()].filter(k => !SKIP[side].includes(k));
    let pick;
    if (R() < 0.5) {
      const pairs = ks.filter(k => ks.includes(k + 1));
      const k = pairs[Math.floor(R() * pairs.length)];
      pick = [k, k + 1];
    } else {
      const a = ks[Math.floor(R() * ks.length)];
      let b = ks[Math.floor(R() * ks.length)];
      for (let g = 0; g < 20 && Math.abs(b - a) < 2; g++) b = ks[Math.floor(R() * ks.length)];
      pick = [a, b];
    }
    for (const k of ks) {
      const open = pick.includes(k), lit = R() < (open ? 0.38 : 0.15), backLit = R() < 0.25;
      const u = { side, k, f, a: U0 + k * CY.unit, open, lit, backLit: open && lit && backLit, hole: open && pick.includes(k + 1) && pick.length === 2 && Math.abs(pick[0] - pick[1]) === 1 && k === Math.min(...pick), front: Math.floor(R() * FRONT.length), back: Math.floor(R() * BACK.length), door: R() };
      plan.units.push(u);
    }
  }
  // ---- the rooms you can go into, and where a key can lie in each ----
  plan.rooms = [];
  for (const u of plan.units) {
    if (!u.open) continue;
    const y = floorY(u.f), ua = u.a + 0.5;
    for (const [part, tpl, w0, w1] of [['front', FRONT[u.front], 0.5, 5.5], ['back', BACK[u.back], 6, 10.5]]) {
      const [x0, z0, x1, z1] = rectOf(u.side, ua, w0, ua + 4.5, w1);
      const furn = tpl.furn.map(fu => ({ kind: fu.kind, h: fu.h, rect: rectOf(u.side, ua + fu.u0, fu.w0, ua + fu.u1, fu.w1), n: outward(u.side), side: u.side }));
      const spots = [];
      for (const fu of tpl.furn) for (const [su, sw, sy] of fu.spots) { const p = pointOf(u.side, ua + su, sw); spots.push({ x: p.x, y: y + sy, z: p.z, on: fu.kind }); }
      if (part === 'front') { const p = pointOf(u.side, ua + HOOK.u, HOOK.w); spots.push({ x: p.x, y: y + HOOK.y, z: p.z, on: 'hook' }); }
      const lit = part === 'front' ? u.lit : u.backLit;
      plan.rooms.push({ unit: plan.units.indexOf(u), part, kind: tpl.name, f: u.f, side: u.side, x0, z0, x1, z1, furn, spots, lit, hook: part === 'front' ? pointOf(u.side, ua + HOOK.u, HOOK.w) : null });
    }
  }
  // ---- the windows in the facades (for drawing; the real ones are holes in the wall into a room) ----
  // real: a room behind it (an open flat's front window). Sealed flats show two windows and no door.
  plan.windows = [];
  const win = (side, u0, f, y, lit, real) => {
    const p = pointOf(side, u0 + 0.5, 0), [nx, nz] = outward(side);
    plan.windows.push({ side, x: p.x, z: p.z, y, nx, nz, w: 1, h: 1, lit, real, f });
  };
  for (const u of plan.units) {
    const y = floorY(u.f);
    if (u.open) win(u.side, u.a + 3, u.f, y + CY.sill, u.lit, true);
    else { win(u.side, u.a + 1.25, u.f, y + CY.sill, u.lit, false); win(u.side, u.a + 3, u.f, y + CY.sill, u.lit, false); }
  }
  // the two storeys above the flats: windows all the way along (over the lift shaft too, beside it)
  for (const side of plan.sides) for (let k = 0; k < SIDES[side].n; k++) for (const s of [4, 5]) {
    const a = U0 + k * CY.unit, lit = R() < 0.11;
    for (const du of [1.25, 3]) {
      const u0 = a + du;
      if (side === 'S' && u0 + 1 > LIFT.shaft[0] - 0.4 && u0 < LIFT.shaft[2] + 0.4 && s === 4) continue;
      win(side, u0, s, floorY(s) + CY.sill, lit && (du === 1.25 || R() < 0.7), false);
    }
  }
  // ---- lights (cyview.js bakes them): room lamps, the lit windows of flats nobody can enter, lamps on the galleries,
  // the lamp posts round the circle, the lift car's own lamp ----
  plan.lights = [];
  const L = (x, y, z, col, k, kind, extra = {}) => plan.lights.push({ x, y, z, col, k, kind, ...extra });
  for (const r of plan.rooms) if (r.lit) L((r.x0 + r.x1) / 2, floorY(r.f) + 2.62, (r.z0 + r.z1) / 2, WARM, 1.25, 'bulb', { f: r.f });
  for (const w of plan.windows) if (w.lit && !w.real) L(w.x + w.nx * 0.35, w.y + 0.5, w.z + w.nz * 0.35, WARM, 0.5, 'win', { n: [w.nx, 0, w.nz], f: w.f });
  for (let f = 0; f < CY.floors; f++) for (const side of plan.sides) {
    const n = SIDES[side].n;
    for (const k of side === 'N' || side === 'S' ? [2, 6] : [1, 5]) {
      if (k >= n) continue;
      const p = pointOf(side, U0 + k * CY.unit + 0.25, -0.16), on = R() < 0.6;
      const [nx, nz] = outward(side);
      plan.lights.push({ x: p.x, y: floorY(f) + 2.45, z: p.z, col: LAMP, k: on ? 0.85 : 0, kind: 'wall', on, f, n: [nx, 0, nz] });
    }
  }
  for (const f of [0, 1, 2, 3]) if (f === 0 || R() < 0.6) L((WELL.x0 + WELL.x1) / 2, floorY(f) + 2.6, (WELL.front[0] + WELL.front[1]) / 2, LAMP, 0.7, 'bulb', { f });
  plan.posts = [{ x: 27, z: 27, on: true }, { x: 37, z: 27, on: false }, { x: 32, z: 22, on: false }, { x: 32, z: 32, on: true }];
  for (const p of plan.posts) if (p.on) L(p.x + 0.25, 3.45, p.z + 0.25, SODIUM, 1.9, 'post');
  L((LIFT.x0 + LIFT.x1) / 2, 2.45, (LIFT.z0 + LIFT.z1) / 2, CAR, 1.0, 'bulb', { f: 0, car: true });
  // ---- the courtyard's planting: bushes and a small tree on each bed, benches facing the circle ----
  plan.bushes = []; plan.trees = []; plan.benches = [];
  for (const b of plan.beds) {
    const cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    plan.trees.push({ x: Math.round((cx + (R() - 0.5) * 3) * 2) / 2, z: Math.round((cz + (R() - 0.5) * 1.5) * 2) / 2 });
    for (let i = 0; i < 3; i++) {
      const x = Math.round((b.x0 + 1 + R() * (b.x1 - b.x0 - 3)) * 2) / 2, z = Math.round((b.z0 + 1 + R() * (b.z1 - b.z0 - 3)) * 2) / 2;
      if (plan.trees.some(t => Math.abs(t.x - x) < 1.6 && Math.abs(t.z - z) < 1.6) || plan.bushes.some(o => Math.abs(o.x - x) < 1.6 && Math.abs(o.z - z) < 1.6)) continue;
      plan.bushes.push({ x, z, w: 1 + (R() < 0.5 ? 0.5 : 0), d: 1 });
    }
  }
  plan.benches = [{ x0: 28.5, z0: 21, x1: 30.5, z1: 21.5, n: [0, 1] }, { x0: 33.5, z0: 32.5, x1: 35.5, z1: 33, n: [0, -1] }, { x0: 24, z0: 25.5, x1: 24.5, z1: 27.5, n: [1, 0] }, { x0: 39.5, z0: 26.5, x1: 40, z1: 28.5, n: [-1, 0] }];
  // where everyone starts (in the lift car, facing the courtyard), and where the figure starts (stage 3: far away)
  plan.start = { x: 32, y: 0, z: 44, yaw: 0 };
  plan.monster = { x: 59.5, y: floorY(2), z: 16 };
  return plan;
}

// is this spot inside a room you can go into? (its index in plan.rooms, or -1)
export function roomAt(plan, x, y, z, pad = 0) {
  const f = floorOf(y);
  return plan.rooms.findIndex(r => r.f === f && x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad);
}
// is this point in the courtyard's open air (nothing over it but the roof)?
export const inAir = (x, z) => x > CY.air.x0 && x < CY.air.x1 && z > CY.air.z0 && z < CY.air.z1;
// over the trapdoor?
export const onTrap = (plan, x, z, pad = 0) => x > plan.trap.x0 - pad && x < plan.trap.x1 + pad && z > plan.trap.z0 - pad && z < plan.trap.z1 + pad;

// The map definition the World is built from (same shape as the maps in maps.js). variant = the difficulty.
export function courtyardMap(variant) {
  const level = cyLevel(variant);
  const plan = makePlan(level);
  const [W, D] = CY.size, { H, clear: CLEAR } = CY;
  return {
    name: 'The Courtyard (galleries)',
    description: 'Co-op escape: a tall courtyard at dusk, flats on every side. Find the keys, open the trapdoor.',
    mode: 'br',
    theme: 'courtyard',
    size: [W, D],
    massHeight: CY.roof,
    variant, level,
    cy: plan,
    build(b) {
      const C = CY.court;
      // the courtyard: open from the ground to the roof (its skylights cut out of the roof)
      b.open(C.x0, C.z0, C.x1, C.z1);
      b.add(C.x0, C.z0, C.x1, C.z1, CY.roof, CY.roof + 0.4, '_ceiling');
      for (const s of plan.skylights) b.cut(s.x0, s.z0, s.x1, s.z1, CY.roof - 0.1, CY.roof + 0.5);
      // ---- the flats: carved out of the solid blocks ----
      for (const u of plan.units) {
        if (!u.open) continue;
        const y = floorY(u.f), a = u.a, side = u.side;
        const cut = (u0, w0, u1, w1, y0, y1) => { const r = rectOf(side, u0, w0, u1, w1); b.cut(r[0], r[1], r[2], r[3], y0, y1); };
        cut(a + 0.5, 0.5, a + 5, 5.5, y, y + CLEAR);              // front room
        cut(a + 0.5, 6, a + 5, 10.5, y, y + CLEAR);               // back room
        cut(a + 3, 5.5, a + 4.5, 6, y, y + CY.door);              // the way through to the back room
        cut(a + 1, 0, a + 2.5, 0.5, y, y + CY.door);              // the front door's doorway
        cut(a + 3, 0, a + 4, 0.5, y + CY.sill, y + CY.winTop);    // its window
        if (u.hole) cut(a + 5, 2.5, a + 5.5, 4, y, y + 2.0);      // knocked through into the next flat
        const d = rectOf(side, a + 1, 0, a + 2.5, 0.5);
        b.door({ kind: 'way', v: !alongX(side), open: u.door < 0.62, y, unit: plan.units.indexOf(u) }, d[0], d[1], d[2], d[3]);
      }
      // furniture: solid where it stands (drawn by cyview.js)
      for (const r of plan.rooms) for (const fu of r.furn) {
        const y = floorY(r.f), [x0, z0, x1, z1] = fu.rect;
        b.add(x0, z0, x1, z1, y, y + fu.h, '_furn');
      }
      // ---- the galleries: a deck round the courtyard on floors 1–3, its railing on the outer edge ----
      const ring = [[C.x0, C.z0, C.x1, C.z0 + CY.gal], [C.x0, C.z1 - CY.gal, C.x1, C.z1], [C.x0, C.z0 + CY.gal, C.x0 + CY.gal, C.z1 - CY.gal], [C.x1 - CY.gal, C.z0 + CY.gal, C.x1, C.z1 - CY.gal]];
      const A = CY.air;
      for (let f = 1; f < CY.floors; f++) {
        const y = floorY(f);
        for (const [x0, z0, x1, z1] of ring) b.add(x0, z0, x1, z1, y - 0.3, y, 'deck');
        // the railing (see-through: pen), with a gap where a stair's landing meets it
        const gaps = plan.stairs.map(s => ({ x: s.side === 'W' ? A.x0 - 0.5 : A.x1, l: s.landings.find(l => l.f === f) }));
        const rail = (x0, z0, x1, z1) => {
          for (let z = z0; z < z1 - 1e-6; z += 0.5) for (let x = x0; x < x1 - 1e-6; x += 0.5) {
            if (gaps.some(g => Math.abs(g.x - x) < 0.01 && z >= g.l.z0 - 1e-6 && z < g.l.z1 - 1e-6)) continue;
            b.add(x, z, x + 0.5, z + 0.5, y, y + 1.1, '_rail', true);
          }
        };
        rail(A.x0 - 0.5, A.z0 - 0.5, A.x1 + 0.5, A.z0);
        rail(A.x0 - 0.5, A.z1, A.x1 + 0.5, A.z1 + 0.5);
        rail(A.x0 - 0.5, A.z0, A.x0, A.z1);
        rail(A.x1, A.z0, A.x1 + 0.5, A.z1);
      }
      // ---- the two open stairs ----
      const slab = (x0, z0, x1, z1, h) => b.add(x0, z0, x1, z1, h < 0.4 ? 0 : h - 0.3, h, 'stair');
      for (const s of plan.stairs) {
        for (const fl of s.flights) {
          const n = Math.round((fl.z1 - fl.z0) / 0.5);
          for (let k = 0; k < n; k++) {
            const z = fl.z0 + k * 0.5, up = fl.up > 0 ? k : n - 1 - k, h = fl.h0 + (fl.h1 - fl.h0) * (up + 1) / n;
            slab(s.walk[0], z, s.walk[1], z + 0.5, h);
            for (const r of [s.inner, s.outer]) b.add(r[0], z, r[1], z + 0.5, h, h + 1.1, '_rail', true);
          }
        }
        for (const l of s.landings) {
          slab(Math.min(s.walk[0], s.inner[0]), l.z0, Math.max(s.walk[1], s.inner[1]), l.z1, l.y);
          b.add(s.outer[0], l.z0, s.outer[1], l.z1, l.y, l.y + 1.1, '_rail', true);
        }
        const top = s.landings[s.landings.length - 1].y;
        b.add(s.x0, s.end[0], s.x1, s.end[1], top, top + 1.1, '_rail', true);
      }
      // ---- the closed stairwell (north block): a doorway onto every floor's gallery, two flights a storey ----
      {
        const w = WELL;
        b.cut(w.x0, w.z0, w.x1, w.z1, 0, floorY(CY.floors - 1) + CLEAR);
        for (let f = 0; f < CY.floors; f++) b.cut(w.door[0], w.z1, w.door[1], C.z0, floorY(f), floorY(f) + CY.door);
        b.add(w.wall[0], w.run[0], w.wall[1], w.run[1], 0, floorY(CY.floors - 1) + CLEAR, 'mass');
        for (let f = 1; f < CY.floors; f++) b.add(w.x0, w.front[0], w.x1, w.front[1], floorY(f) - 0.3, floorY(f), 'deck');
        // (the top floor: no flight on up, so a railing where it would start)
        const top = floorY(CY.floors - 1);
        b.add(w.a[0], w.run[1] - 0.5, w.a[1], w.run[1], top, top + 1.1, '_rail', true);
        for (let f = 0; f < CY.floors - 1; f++) {
          const y = floorY(f), half = y + H / 2;
          b.add(w.x0, w.back[0], w.x1, w.back[1], half - 0.3, half, 'deck');
          const n = Math.round((w.run[1] - w.run[0]) / 0.5);
          for (let k = 0; k < n; k++) {
            const z = w.run[0] + k * 0.5;
            // flight a climbs north (into the block) from the front landing to the half landing; b climbs back south
            slab(w.a[0], z, w.a[1], z + 0.5, y + (H / 2) * (n - k) / n);
            slab(w.b[0], z, w.b[1], z + 0.5, half + (H / 2) * (k + 1) / n);
          }
        }
      }
      // ---- the lift (the start room): the car fills the bottom of its shaft; above it the shaft runs up the facade
      // behind glass (see-through, nobody can get in) ----
      {
        const L = LIFT, [sx0, sz0, sx1, sz1] = L.shaft;
        b.cut(L.x0, L.z0, L.x1, L.z1, 0, L.roof);
        b.add(L.x0, L.z0, L.x1, L.z1, L.roof, L.roof + 0.2, '_liftroof');
        b.cut(L.x0, L.z0, L.x1, L.z1, L.roof + 0.2, L.top);
        b.cut(L.door[0], sz0, L.door[1], L.z0, 0, 2.4);
        b.cut(sx0, sz0, sx1, L.z0, floorY(1) - 0.3, L.top);
        b.add(sx0, sz0, sx1, L.z0, floorY(1) - 0.3, L.top, '_glass', true);
        void sx1; void sz1;
      }
      // ---- the courtyard: raised grass beds (step up onto them), bushes and trees on them, benches, lamp posts ----
      for (const p of plan.beds) b.add(p.x0, p.z0, p.x1, p.z1, 0, 0.3, 'bed');
      for (const t of plan.trees) b.add(t.x, t.z, t.x + 0.5, t.z + 0.5, 0.3, 3.2, '_trunk');
      for (const o of plan.bushes) b.add(o.x, o.z, o.x + o.w, o.z + o.d, 0.3, 1.25, '_bush');
      for (const o of plan.benches) b.add(o.x0, o.z0, o.x1, o.z1, 0, 0.46, '_bench');
      for (const p of plan.posts) b.add(p.x, p.z, p.x + 0.5, p.z + 0.5, 0, 3.6, '_post');
      // six spots in the lift car (online it takes up to 6 players: RULES.br), facing out of its door
      for (const [dx, dz] of [[-0.75, -0.2], [0, -0.2], [0.75, -0.2], [-0.75, 0.8], [0, 0.8], [0.75, 0.8]]) b.spawn('atk', plan.start.x + dx, plan.start.z + dz, plan.start.yaw);
      b.spawn('def', plan.monster.x, plan.monster.z, 0);
    },
  };
}
