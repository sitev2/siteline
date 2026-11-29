// The Courtyard, as in the owner's reference photo (the default layout; cymap.js keeps the first version, with
// galleries and open stairs, as "The Courtyard (galleries)"). ONE fixed, hand-made layout. A tall roofed courtyard
// at dusk: plain pale walls on all four sides, eight storeys of small square windows in an even grid (most dark, a few
// lit warm), a frosted glass roof 25.6 m up, grass panels cut by paved paths on the ground, the round wooden deck with
// the trapdoor in the middle. No balconies, no outside stairs: the walls are bare.
// Behind the windows of the lowest four storeys are flats. Every floor has a corridor right round the building behind
// them; four stairwells (one in each block) join the floors, each with a doorway onto the courtyard at the bottom; some
// flats can be entered from the corridor (their windows are real holes onto the courtyard), the rest are locked. The
// players come up the lift shaft in the middle of the south wall (the lift car is the start room).
//
//   The blocks (in their own frame, cymap.js rectOf): w 0–0.5 the wall with the windows · 0.5–5 the flats' rooms ·
//   5–5.5 wall · 5.5–7.5 the corridor · 7.5–8 wall · 8–10.5 small back rooms (some) · then solid to the edge.
import { rng } from './brmap.js';
import { CY, floorY, rectOf, pointOf, outward, cyLevel } from './cymap.js';

export const PHOTO = { roof: 25.6, storeys: 8, hall: [5.5, 7.5] };
const SIDES = { N: 8, S: 8, W: 6, E: 6 };          // flats' places along each wall (5 m each)
const U0 = 12;
const alongX = side => side === 'N' || side === 'S';
// the stairwells (each in the place of two flats) and the lift shaft (south, in the middle)
const WELLS = { N: 1, S: 5, W: 3, E: 1 };          // the first of the two places
const isWell = (side, k) => k === WELLS[side] || k === WELLS[side] + 1;
const isLift = (side, k) => side === 'S' && (k === 3 || k === 4);
// window places in a flat's 5 m: a regular grid, 2.5 m apart all the way along every wall
const WIN = [1, 3.5];

// ---------- furniture (in a room's frame: u from the room's inside wall, w as in the block) ----------
// A front room (u 0–4.5, w 0.5–5): its windows at u 0.5–1.5 and 3–4, its door from the corridor at u 1–2.5 (w 5;
// the leaf swings in, kept clear). A back room (u 0–4.5, w 8–10.5): its door at u 1.5–3 (w 7.5–8).
const FRONT = [
  { name: 'kitchen', furn: [
    { kind: 'counter', u0: 0, w0: 0.5, u1: 0.5, w1: 3, h: 0.9, spots: [[0.26, 1.2, 0.92], [0.26, 2.5, 0.92]] },
    { kind: 'table', u0: 2.5, w0: 1.5, u1: 3.5, w1: 2.5, h: 0.75, spots: [[3.0, 2.0, 0.77]] },
  ] },
  { name: 'living', furn: [
    { kind: 'sofa', u0: 3.5, w0: 1.5, u1: 4.5, w1: 3.5, h: 0.8, spots: [[3.68, 2.6, 0.5]] },
    { kind: 'shelf', u0: 0, w0: 1, u1: 0.5, w1: 3, h: 1.8, spots: [[0.24, 1.6, 0.97], [0.24, 2.45, 1.37]] },
  ] },
  { name: 'bare', furn: [
    { kind: 'wardrobe', u0: 4, w0: 1, u1: 4.5, w1: 2.5, h: 2.0, spots: [] },
    { kind: 'sideboard', u0: 0, w0: 1, u1: 0.5, w1: 3, h: 0.85, spots: [[0.24, 1.5, 0.87], [0.24, 2.6, 0.87]] },
  ] },
];
const BACK = [
  { name: 'bedroom', furn: [
    { kind: 'bed', u0: 0, w0: 8.5, u1: 1.5, w1: 10.5, h: 0.5, spots: [[1.2, 9.6, 0.55]] },
    { kind: 'wardrobe', u0: 4, w0: 9, u1: 4.5, w1: 10.5, h: 2.0, spots: [] },
  ] },
  { name: 'store', furn: [
    { kind: 'shelf', u0: 4, w0: 8, u1: 4.5, w1: 10.5, h: 1.8, spots: [[4.24, 8.9, 0.97], [4.24, 9.8, 1.37]] },
    { kind: 'boxes', u0: 0, w0: 9.5, u1: 1.5, w1: 10.5, h: 0.7, spots: [[0.8, 9.9, 0.72]] },
  ] },
  { name: 'empty', furn: [
    { kind: 'mattress', u0: 3, w0: 9, u1: 4.5, w1: 10.5, h: 0.2, spots: [[3.7, 9.8, 0.22]] },
    { kind: 'chair', u0: 0, w0: 8, u1: 0.5, w1: 8.5, h: 0.5, spots: [[0.25, 8.25, 0.5]] },
  ] },
];
// every front room has a board of hooks on its corridor wall, past the door (a key can hang there)
const HOOK = { u: 3.3, w: 4.96, y: 1.5 };

// the lift (the start room): the car fills its shaft, 3 × 3 m, in the middle of the south wall; its door faces north.
// Over the car the shaft runs up the wall behind glass (a tall slot of light in the wall).
const LIFT = { x0: 30.5, z0: 42.5, x1: 33.5, z1: 45.5, door: [31, 33], shaft: [30, 42, 34, 46], top: 22.4, roof: 2.6 };
// the ground: a paved walk round the walls; inside it grass, cut by paths from its corners to a path round the circle
const GRASS = { x0: 15, z0: 15, x1: 49, z1: 39 };
const CIRCLE = { x: 32, z: 27, r: 3.5 };
const TRAP = { x0: 31, z0: 26, x1: 33, z1: 28 };

const WARM = [1.0, 0.66, 0.36], HALL = [0.95, 0.86, 0.68], CAR = [0.95, 0.9, 0.78];

// the courtyard's ground at a point: 'grass', 'path' or 'pave' (the walk round the walls; the wooden circle is on top)
export function groundKind(x, z) {
  const G = GRASS;
  if (x < G.x0 || x > G.x1 || z < G.z0 || z > G.z1) return 'pave';
  const cx = CIRCLE.x, cz = CIRCLE.z;
  if (Math.hypot(x - cx, z - cz) < CIRCLE.r + 1.6) return 'path';
  for (const [ax, az] of [[G.x0, G.z0], [G.x1, G.z0], [G.x0, G.z1], [G.x1, G.z1]]) {
    const dx = cx - ax, dz = cz - az, L = Math.hypot(dx, dz), t = ((x - ax) * dx + (z - az) * dz) / (L * L);
    if (t > -0.05 && t < 1 && Math.abs((x - ax) * dz - (z - az) * dx) / L < 0.8) return 'path';
  }
  if (Math.abs(x - cx) < 0.8 || Math.abs(z - cz) < 0.8) return 'path';
  return 'grass';
}

// The whole plan as plain data (the same on every computer): where everything is.
function makePlan(level) {
  const R = rng(5151);
  const plan = { level, style: 'photo', roof: PHOTO.roof, storeys: PHOTO.storeys, glassRoof: true, sides: Object.keys(SIDES), lift: LIFT, circle: CIRCLE, trap: TRAP, grass: GRASS, ground: groundKind };
  // (what the galleries version has and this one hasn't)
  Object.assign(plan, { stairs: [], well: null, beds: [], trees: [], bushes: [], benches: [], posts: [], skylights: [] });
  // ---- the stairwells: two flats' places each; a doorway onto the courtyard at the bottom, onto the corridor on every floor ----
  plan.wells = plan.sides.map(side => {
    const a = U0 + WELLS[side] * CY.unit, ua = a + 0.5;
    return { side, a, ua, rect: rectOf(side, ua, 0.5, ua + 9.5, 5), land: [ua, ua + 2], run: [ua + 2, ua + 7.5], half: [ua + 7.5, ua + 9.5], laneA: [0.5, 2.5], wall: [2.5, 3], laneB: [3, 5], door: [ua + 0.5, ua + 2] };
  });
  // ---- the corridors (one ring round the building on every floor) ----
  const [h0, h1] = PHOTO.hall;
  plan.halls = [rectOf('N', U0 - h1, h0, 52 + h1, h1), rectOf('S', U0 - h1, h0, 52 + h1, h1), rectOf('W', U0 - h0, h0, 42 + h0, h1), rectOf('E', U0 - h0, h0, 42 + h0, h1)];
  // ---- the flats: which can be entered on each floor (1–2 a side, never next door to each other), which are lit ----
  plan.units = [];
  for (let f = 0; f < CY.floors; f++) for (const side of plan.sides) {
    const ks = [...Array(SIDES[side]).keys()].filter(k => !isWell(side, k) && !isLift(side, k));
    const n = side === 'N' || (side === 'E' && f % 2) || (side === 'W' && !(f % 2)) ? 2 : 1;
    const pick = [];
    for (let g = 0; pick.length < n && g < 200; g++) { const k = ks[Math.floor(R() * ks.length)]; if (!pick.includes(k) && pick.every(o => Math.abs(o - k) > 1)) pick.push(k); }
    for (const k of ks) {
      const open = pick.includes(k);
      plan.units.push({ side, k, f, a: U0 + k * CY.unit, open, lit: R() < (open ? 0.4 : 0.11), back: open && R() < 0.6, front: Math.floor(R() * FRONT.length), backKind: Math.floor(R() * BACK.length), door: R(), backDoor: R() });
    }
  }
  // ---- the rooms you can go into, and where a key can lie in each ----
  plan.rooms = [];
  for (const u of plan.units) {
    if (!u.open) continue;
    const y = floorY(u.f), ua = u.a + 0.5;
    const parts = [['front', FRONT[u.front], 0.5, 5]];
    if (u.back) parts.push(['back', BACK[u.backKind], 8, 10.5]);
    for (const [part, tpl, w0, w1] of parts) {
      const [x0, z0, x1, z1] = rectOf(u.side, ua, w0, ua + 4.5, w1);
      const furn = tpl.furn.map(fu => ({ kind: fu.kind, h: fu.h, rect: rectOf(u.side, ua + fu.u0, fu.w0, ua + fu.u1, fu.w1), side: u.side }));
      const spots = [];
      for (const fu of tpl.furn) for (const [su, sw, sy] of fu.spots) { const p = pointOf(u.side, ua + su, sw); spots.push({ x: p.x, y: y + sy, z: p.z, on: fu.kind }); }
      const hook = part === 'front' ? pointOf(u.side, ua + HOOK.u, HOOK.w) : null;
      if (hook) spots.push({ x: hook.x, y: y + HOOK.y, z: hook.z, on: 'hook' });
      // (hookN: which way the hook board faces: into the room, away from the corridor)
      const [onx, onz] = outward(u.side);
      plan.rooms.push({ unit: plan.units.indexOf(u), part, kind: tpl.name, f: u.f, side: u.side, x0, z0, x1, z1, furn, spots, lit: part === 'front' && u.lit, hook, hookN: [onx, onz] });
    }
  }
  // ---- the windows: a regular grid over every wall, 8 storeys high (real ones are holes into a flat you can enter) ----
  plan.windows = [];
  const unitOf = (side, k, f) => plan.units.find(o => o.side === side && o.k === k && o.f === f);
  for (const side of plan.sides) for (let k = 0; k < SIDES[side]; k++) for (let s = 0; s < PHOTO.storeys; s++) {
    const a = U0 + k * CY.unit, u = s < CY.floors ? unitOf(side, k, s) : null, lit = u ? u.lit : R() < 0.1;
    const well = isWell(side, k) ? plan.wells.find(o => o.side === side) : null;
    for (const du of WIN) {
      const u0 = a + du, p = pointOf(side, u0 + 0.5, 0), [nx, nz] = outward(side);
      if (side === 'S' && u0 + 1 > LIFT.shaft[0] - 0.01 && u0 < LIFT.shaft[2] + 0.01 && s * CY.H < LIFT.top) continue;      // (the lift's glass slot)
      if (well && s === 0 && u0 < well.door[1] + 0.01 && u0 + 1 > well.door[0] - 0.01) continue;      // (the stairwell's doorway)
      plan.windows.push({ side, x: p.x, z: p.z, y: floorY(s) + CY.sill, nx, nz, w: 1, h: 1, lit: !well && lit, real: !!(u && u.open), f: s });
    }
  }
  // ---- lights (cyview.js bakes them): lamps in the lit flats, lamps along the corridors (some dead), the stairwells'
  // landings, the lift car's lamp; the lit windows of locked flats glow out a little ----
  plan.lights = [];
  const L = (x, y, z, col, k, kind, extra = {}) => plan.lights.push({ x, y, z, col, k, kind, ...extra });
  for (const r of plan.rooms) if (r.lit) L((r.x0 + r.x1) / 2, floorY(r.f) + 2.62, (r.z0 + r.z1) / 2, WARM, 1.25, 'bulb', { f: r.f });
  for (const w of plan.windows) if (w.lit && !w.real) L(w.x + w.nx * 0.35, w.y + 0.5, w.z + w.nz * 0.35, WARM, 0.45, 'win', { n: [w.nx, 0, w.nz], f: w.f });
  plan.hallLamps = [];
  for (let f = 0; f < CY.floors; f++) for (const [x0, z0, x1, z1] of plan.halls) {
    const along = x1 - x0 > z1 - z0, len = along ? x1 - x0 : z1 - z0;
    for (let d = 4; d < len - 2; d += 8) {
      const x = along ? x0 + d : (x0 + x1) / 2, z = along ? (z0 + z1) / 2 : z0 + d, on = R() < 0.55;
      plan.hallLamps.push({ x, z, y: floorY(f) + CY.clear, f, on });
      if (on) L(x, floorY(f) + 2.75, z, HALL, 0.8, 'bulb', { f });
    }
  }
  for (const w of plan.wells) for (let f = 0; f < CY.floors; f++) {
    const p = pointOf(w.side, (w.land[0] + w.land[1]) / 2, 2.75), on = f === 0 || R() < 0.65;
    plan.hallLamps.push({ x: p.x, z: p.z, y: floorY(f) + CY.clear, f, on });
    if (on) L(p.x, floorY(f) + 2.6, p.z, HALL, 0.75, 'bulb', { f });
  }
  L((LIFT.x0 + LIFT.x1) / 2, 2.45, (LIFT.z0 + LIFT.z1) / 2, CAR, 1.0, 'bulb', { f: 0, car: true });
  // where everyone starts (in the lift car, facing the courtyard), and where the figure starts (the far corridor, upstairs)
  plan.start = { x: 32, y: 0, z: 44, yaw: 0 };
  plan.monster = { x: 5.5, y: floorY(2), z: 9 };
  return plan;
}

// The map definition the World is built from (same shape as the maps in maps.js). variant = "photo:<difficulty>".
export function courtyardPhotoMap(variant) {
  const level = cyLevel(variant);
  const plan = makePlan(level);
  const [W, D] = CY.size, { H, clear: CLEAR } = CY;
  return {
    name: 'The Courtyard',
    description: 'Co-op escape: a tall courtyard at dusk, flats behind every window. Find the keys, open the trapdoor.',
    mode: 'br',
    theme: 'courtyard',
    size: [W, D],
    massHeight: PHOTO.roof,
    variant, level,
    cy: plan,
    build(b) {
      const C = CY.court;
      // the courtyard: open from the ground to its glass roof
      b.open(C.x0, C.z0, C.x1, C.z1);
      b.add(C.x0, C.z0, C.x1, C.z1, PHOTO.roof, PHOTO.roof + 0.4, '_ceiling');
      const cut = (side, u0, w0, u1, w1, y0, y1) => { const r = rectOf(side, u0, w0, u1, w1); b.cut(r[0], r[1], r[2], r[3], y0, y1); };
      // ---- the corridors: a ring round the building on every floor ----
      for (let f = 0; f < CY.floors; f++) for (const [x0, z0, x1, z1] of plan.halls) b.cut(x0, z0, x1, z1, floorY(f), floorY(f) + CLEAR);
      // ---- the flats you can enter: the room (and its back room), the windows, the doors from the corridor ----
      for (const u of plan.units) {
        if (!u.open) continue;
        const y = floorY(u.f), a = u.a, side = u.side, v = !alongX(side);
        cut(side, a + 0.5, 0.5, a + 5, 5, y, y + CLEAR);
        for (const du of WIN) cut(side, a + du, 0, a + du + 1, 0.5, y + CY.sill, y + CY.winTop);
        cut(side, a + 1.5, 5, a + 3, 5.5, y, y + CY.door);
        const d = rectOf(side, a + 1.5, 5, a + 3, 5.5);
        b.door({ kind: 'way', v, open: u.door < 0.55, y, unit: plan.units.indexOf(u), part: 'front' }, d[0], d[1], d[2], d[3]);
        if (u.back) {
          cut(side, a + 0.5, 8, a + 5, 10.5, y, y + CLEAR);
          cut(side, a + 2, 7.5, a + 3.5, 8, y, y + CY.door);
          const e = rectOf(side, a + 2, 7.5, a + 3.5, 8);
          b.door({ kind: 'way', v, open: u.backDoor < 0.5, y, unit: plan.units.indexOf(u), part: 'back' }, e[0], e[1], e[2], e[3]);
        }
      }
      // furniture: solid where it stands (drawn by cyview.js)
      for (const r of plan.rooms) for (const fu of r.furn) {
        const y = floorY(r.f), [x0, z0, x1, z1] = fu.rect;
        b.add(x0, z0, x1, z1, y, y + fu.h, '_furn');
      }
      // ---- the stairwells: a doorway onto the courtyard at the bottom and onto the corridor on every floor; two
      // flights a storey (lane A by the windows climbs along the wall to a half landing, lane B climbs back) ----
      const slab = (x0, z0, x1, z1, h) => b.add(x0, z0, x1, z1, h < 0.4 ? 0 : h - 0.3, h, 'stair');
      for (const w of plan.wells) {
        const s = w.side, top = floorY(CY.floors - 1);
        const [x0, z0, x1, z1] = w.rect;
        b.cut(x0, z0, x1, z1, 0, top + CLEAR);
        cut(s, w.door[0], 0, w.door[1], 0.5, 0, CY.door);                              // onto the courtyard
        for (let f = 0; f < CY.floors; f++) cut(s, w.land[0], 5, w.land[1], 5.5, floorY(f), floorY(f) + CY.door);      // onto the corridor
        { const r = rectOf(s, w.run[0], w.wall[0], w.run[1], w.wall[1]); b.add(r[0], r[1], r[2], r[3], 0, top + CLEAR, 'mass'); }
        for (let f = 1; f < CY.floors; f++) { const r = rectOf(s, w.land[0], 0.5, w.land[1], 5); b.add(r[0], r[1], r[2], r[3], floorY(f) - 0.3, floorY(f), 'deck'); }
        const n = Math.round((w.run[1] - w.run[0]) / 0.5);
        for (let f = 0; f < CY.floors - 1; f++) {
          const y = floorY(f), half = y + H / 2;
          { const r = rectOf(s, w.half[0], 0.5, w.half[1], 5); b.add(r[0], r[1], r[2], r[3], half - 0.3, half, 'deck'); }
          for (let k = 0; k < n; k++) {
            const u = w.run[0] + k * 0.5;
            const ra = rectOf(s, u, w.laneA[0], u + 0.5, w.laneA[1]), rb = rectOf(s, u, w.laneB[0], u + 0.5, w.laneB[1]);
            slab(ra[0], ra[1], ra[2], ra[3], y + (H / 2) * (k + 1) / n);        // lane A climbs away from the landing
            slab(rb[0], rb[1], rb[2], rb[3], half + (H / 2) * (n - k) / n);     // lane B climbs back to it
          }
        }
        // (the top floor: no flight on up, so a railing where lane A would start)
        { const r = rectOf(s, w.run[0], w.laneA[0], w.run[0] + 0.5, w.laneA[1]); b.add(r[0], r[1], r[2], r[3], top, top + 1.1, '_rail', true); }
      }
      // ---- the lift (the start room): the car fills the bottom of its shaft; over it the shaft runs up the wall
      // behind glass (see-through, nobody can get in) ----
      {
        const L = LIFT, [sx0, sz0, sx1] = L.shaft;
        b.cut(L.x0, L.z0, L.x1, L.z1, 0, L.roof);
        b.add(L.x0, L.z0, L.x1, L.z1, L.roof, L.roof + 0.2, '_liftroof');
        b.cut(L.x0, L.z0, L.x1, L.z1, L.roof + 0.2, L.top);
        b.cut(L.door[0], sz0, L.door[1], L.z0, 0, 2.4);
        b.cut(sx0, sz0, sx1, L.z0, 2.9, L.top);
        b.add(sx0, sz0, sx1, L.z0, 2.9, L.top, '_glass', true);
      }
      // six spots in the lift car (online it takes up to 6 players: RULES.br), facing out of its door
      for (const [dx, dz] of [[-0.8, -0.55], [0, -0.55], [0.8, -0.55], [-0.8, 0.55], [0, 0.55], [0.8, 0.55]]) b.spawn('atk', plan.start.x + dx, plan.start.z + dz, plan.start.yaw);
      b.spawn('def', plan.monster.x, plan.monster.z, 0);
    },
  };
}
