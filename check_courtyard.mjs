// Checks the Courtyard with no graphics, on the real map code — both layouts: 'photo' (cyphoto.js, the default, as in
// the owner's reference photo) and 'galleries' (cymap.js, the first version):
//   from the start (the lift car) a player can walk to the trapdoor, every floor, every room that can be entered, and
//   reach every key spot in every room from inside it; with every door shut, every room's door can still be walked to;
//   every way up joins all four floors on its own (photo: each of the four stairwells, from its doorway on the
//   courtyard; galleries: the west stair, the east stair, the stairwell); photo: every corridor on every floor;
//   galleries: every gallery; nobody can walk off anything (a player's width, the real collision code); the rooms with
//   keys can be spread over every floor; the figure's walking grid gets everywhere from its start.
//   Usage: node check_courtyard.mjs [map] [galleries]   (map: print every floor of the photo layout, or the galleries one)
import { resolveMap } from './maps.js';
import { World, CELL, STEP, PLAYER_RADIUS } from './world.js';
import { NavGrid } from './bots.js';
import { CY, floorY, floorOf, keysFor, inAir, cyVariant } from './cymap.js';

let bad = 0;
const fail = (t) => { bad++; console.log('  FAIL', t); };
const flood = (nav, from, block = null) => {
  const seen = new Uint8Array(nav.n), q = [from];
  if (from < 0) return seen;
  seen[from] = 1;
  for (let k = 0; k < q.length; k++) {
    const i = q[k], e = nav.edges[i];
    for (let j = 0; j < e.length; j += 2) {
      const t = e[j];
      // walking only (up or down a step): no dropping off ledges
      if (seen[t] || Math.abs(nav.y[t] - nav.y[i]) > STEP + 0.01 || (block && block(t))) continue;
      seen[t] = 1; q.push(t);
    }
  }
  return seen;
};
// is there a walking spot near (x, y, z) that was reached?
const near = (nav, seen, x, y, z, r = 1.6) => {
  for (let i = 0; i < nav.n; i++) if (seen[i] && Math.abs(nav.y[i] - y) < 0.3 && Math.hypot(nav.x[i] - x, nav.z[i] - z) < r) return true;
  return false;
};

for (const [style, level] of [['photo', 'easy'], ['photo', 'normal'], ['photo', 'hard'], ['galleries', 'easy'], ['galleries', 'normal'], ['galleries', 'hard']]) {
  const t0 = Date.now(), variant = cyVariant(style, level);
  const w = new World(resolveMap('courtyard', variant)), plan = w.def.cy;
  if (plan.style !== style) fail(`asked for the ${style} layout, got ${plan.style}`);
  w.doors.forEach((d, i) => w.setDoor(i, true));
  const nav = new NavGrid(w);
  const start = nav.nearest(plan.start.x, plan.start.y, plan.start.z);
  if (start < 0 || Math.abs(nav.y[start]) > 0.05) fail('the start (the lift car) has no walking spot');
  const seen = flood(nav, start);
  const reach = (name, x, y, z, r = 1.6) => { if (!near(nav, seen, x, y, z, r)) fail(`cannot walk to ${name} (${x}, ${y}, ${z})`); };
  // every spawn in the car, the trapdoor, every gallery, every landing
  for (const s of w.spawns.atk) reach('a start spot', s.x, 0, s.z, 0.6);
  reach('the trapdoor', (plan.trap.x0 + plan.trap.x1) / 2, 0, (plan.trap.z0 + plan.trap.z1) / 2, 0.8);
  if (style === 'photo') {
    // every corridor on every floor (a ring round the building), every stairwell's doorway onto the courtyard
    for (let f = 0; f < CY.floors; f++) for (const [x0, z0, x1, z1] of plan.halls) reach(`the corridor ${x0}–${x1} × ${z0}–${z1} on floor ${f}`, (x0 + x1) / 2, floorY(f), (z0 + z1) / 2, 1);
    for (const wl of plan.wells) { const r = wl.rect; reach(`the ${wl.side} stairwell`, (r[0] + r[2]) / 2, 0, (r[1] + r[3]) / 2, 2.5); }
  }
  for (let f = 1; f < CY.floors && style === 'galleries'; f++) {
    const y = floorY(f), C = CY.court;
    reach(`the north gallery on floor ${f}`, 32, y, C.z0 + 1, 1);
    reach(`the south gallery on floor ${f}`, 22, y, C.z1 - 1, 1);
    reach(`the west gallery on floor ${f}`, C.x0 + 1, y, 33, 1);
    reach(`the east gallery on floor ${f}`, C.x1 - 1, y, 21, 1);
  }
  // every room you can go into, and every key spot in it from inside the room
  if (!plan.rooms.length) fail('no rooms');
  plan.rooms.forEach((r, k) => {
    const y = floorY(r.f), cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    let inside = 0;
    for (let i = 0; i < nav.n; i++) if (seen[i] && Math.abs(nav.y[i] - y) < 0.3 && nav.x[i] > r.x0 && nav.x[i] < r.x1 && nav.z[i] > r.z0 && nav.z[i] < r.z1) inside++;
    if (inside < 6) fail(`room ${k} (${r.side} floor ${r.f} ${r.part}) cannot be walked into (${inside} spots)`);
    if (!r.spots.length) fail(`room ${k} has nowhere for a key`);
    for (const S of r.spots) {
      let best = Infinity;
      for (let i = 0; i < nav.n; i++) {
        if (!seen[i] || Math.abs(nav.y[i] - y) > 0.3 || nav.x[i] < r.x0 || nav.x[i] > r.x1 || nav.z[i] < r.z0 || nav.z[i] > r.z1) continue;
        best = Math.min(best, Math.hypot(nav.x[i] - S.x, nav.z[i] - S.z));
      }
      if (!(best < 1.3)) fail(`room ${k} (${r.side} f${r.f} ${r.part} ${r.kind}): the key spot at ${S.x}, ${S.z} (${S.on}) is out of reach (${best.toFixed(2)} m)`);
      if (S.y - y < 0.15 || S.y - y > 1.7) fail(`room ${k}: a key spot at an odd height (${(S.y - y).toFixed(2)} m)`);
      if (floorOf(S.y) !== r.f) fail(`room ${k}: a key spot that floorOf puts on another floor`);
    }
    void cx; void cz;
  });
  // the keys can be spread: at least 3 rooms on every floor (12 keys for 6 players, a few on each floor)
  for (let f = 0; f < CY.floors; f++) {
    const n = plan.rooms.filter(r => r.f === f).length;
    if (n < Math.ceil(keysFor(6) / CY.floors)) fail(`only ${n} rooms on floor ${f}`);
  }
  if (plan.rooms.length < keysFor(6)) fail('fewer rooms than keys for 6 players');
  // ---- with every door shut: every flat's door is still reached from outside ----
  {
    const w2 = new World(resolveMap('courtyard', variant));
    w2.doors.forEach((d, i) => w2.setDoor(i, false));
    const nv = new NavGrid(w2), sn = flood(nv, nv.nearest(plan.start.x, plan.start.y, plan.start.z));
    w2.doors.forEach((d, i) => {
      // (in front of the door on the side that isn't its own room)
      const u = plan.units[d.unit], room = plan.rooms.find(r => r.unit === d.unit && r.part === (d.part || 'front'));
      let ok = false;
      for (const sg of [1, -1]) {
        const x = d.cx + d.nx * sg * 1.1, z = d.cz + d.nz * sg * 1.1;
        if (room && x > room.x0 && x < room.x1 && z > room.z0 && z < room.z1) continue;
        if (near(nv, sn, x, d.y, z, 0.9)) ok = true;
      }
      if (!ok) fail(`with the doors shut, cannot walk to door ${i} (${u.side} floor ${u.f} ${d.part || 'front'})`);
    });
    reach('(doors shut) the trapdoor', 32, 0, 27);
    if (!near(nv, sn, 32, 0, 27, 1)) fail('with the doors shut, the trapdoor cannot be reached');
  }
  // ---- each way up joins every floor on its own ----
  if (style === 'photo') {
    // each stairwell alone (the other three blocked) joins every floor's corridor, from the courtyard
    const inR = (r) => (t) => nav.x[t] > r[0] && nav.x[t] < r[2] && nav.z[t] > r[1] && nav.z[t] < r[3] && nav.y[t] > 0.2;
    plan.wells.forEach((wl, k) => {
      const others = plan.wells.filter((o, j) => j !== k).map(o => inR(o.rect));
      const s = flood(nav, start, t => others.some(b => b(t)));
      for (let f = 1; f < CY.floors; f++) for (const [x0, z0, x1, z1] of plan.halls) if (!near(nav, s, (x0 + x1) / 2, floorY(f), (z0 + z1) / 2, 1.2)) fail(`the ${wl.side} stairwell alone does not reach floor ${f}`);
    });
  }
  if (style === 'galleries') {
  const W_ = plan.stairs[0], E_ = plan.stairs[1], WL = plan.well;
  const inRect = (x0, z0, x1, z1) => (t) => nav.x[t] > x0 && nav.x[t] < x1 && nav.z[t] > z0 && nav.z[t] < z1 && nav.y[t] > 0.2;
  const blockW = inRect(W_.x0, 16, W_.x1, 39), blockE = inRect(E_.x0, 15, E_.x1, 38), blockWell = inRect(WL.x0, WL.z0, WL.x1, WL.z1);
  for (const [name, a, b] of [['the west stair', blockE, blockWell], ['the east stair', blockW, blockWell], ['the stairwell', blockW, blockE]]) {
    const s = flood(nav, start, t => a(t) || b(t));
    for (let f = 1; f < CY.floors; f++) if (!near(nav, s, 32, floorY(f), CY.court.z0 + 1, 1.2) || !near(nav, s, 22, floorY(f), CY.court.z1 - 1, 1.2)) fail(`${name} alone does not reach floor ${f}`);
  }
  }
  // ---- nobody walks (or is pushed) off a gallery or a stair. The figure's walking grid has no drop edges up there,
  // and a player (the real collision code, a player's width, in 0.5 m steps from the start) never falls more than 1 m ----
  for (let i = 0; i < nav.n; i++) {
    if (!seen[i] || nav.y[i] < 0.5) continue;
    const e = nav.edges[i];
    for (let j = 0; j < e.length; j += 2) if (nav.y[e[j]] < nav.y[i] - 1.0) fail(`a drop from ${nav.x[i]}, ${nav.y[i]}, ${nav.z[i]} down to ${nav.y[e[j]]}`);
  }
  {
    // (0.25 m steps: a gap exactly 1 m wide only lets a player through along its middle)
    const R = PLAYER_RADIUS, G = 0.25, key = (ix, iz, y) => (ix * 512 + iz) * 1024 + Math.round(y * 20), done = new Set(), q = [];
    const s0 = w.spawns.atk[0], ix0 = Math.floor(s0.x / G), iz0 = Math.floor(s0.z / G);
    q.push([ix0, iz0, 0]); done.add(key(ix0, iz0, 0));
    let falls = 0, top = 0;
    for (let k = 0; k < q.length; k++) {
      const [ix, iz, y] = q[k];
      top = Math.max(top, y);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const jx = ix + dx, jz = iz + dz, x = jx * G, z = jz * G;
        if (w.blocked(x, z, R, y)) continue;
        const g = w.groundAt(x, z, R, y);
        if (g < y - 1.0) { if (falls++ < 5) fail(`a player can fall ${(y - g).toFixed(1)} m at ${x}, ${z} (from ${y.toFixed(2)})`); continue; }
        const kk = key(jx, jz, g);
        if (done.has(kk)) continue;
        done.add(kk); q.push([jx, jz, g]);
      }
    }
    if (top < floorY(CY.floors - 1) - 0.01) fail(`a player walking from the start never gets above ${top.toFixed(2)} m`);
  }
  // nobody can stand in the courtyard's open air above the ground (only on the stairs and their landings)
  for (let i = 0; i < nav.n; i++) {
    if (!seen[i] || nav.y[i] < 0.5 || !inAir(nav.x[i], nav.z[i])) continue;
    const onStair = plan.stairs.some(s => nav.x[i] > s.x0 && nav.x[i] < s.x1);
    if (!onStair) fail(`a walking spot hanging in the air at ${nav.x[i]}, ${nav.y[i]}, ${nav.z[i]}`);
  }
  // ---- the figure: a route from its start to the start, the trapdoor and the top floor's far corner ----
  const m = nav.nearest(plan.monster.x, plan.monster.y, plan.monster.z);
  if (m < 0 || !seen[m]) fail('the figure starts somewhere nobody can walk to');
  const far = style === 'photo' ? [[5.5, floorY(3), 40], [58.5, floorY(1), 13], [32, floorY(2), 48.5]] : [[13, floorY(3), 40], [50, floorY(1), 13]];
  for (const [x, y, z] of [[plan.start.x, 0, plan.start.z], [32, 0, 27], ...far]) {
    if (!nav.path(m, nav.nearest(x, y, z), nav.n * 2)) fail(`no route for the figure to ${x}, ${y}, ${z}`);
  }
  const reached = seen.reduce((a, v) => a + v, 0);
  console.log(`${style} ${level}: ${nav.n} walking spots (${reached} reached), ${plan.rooms.length} rooms in ${plan.units.filter(u => u.open).length} flats, ${w.doors.length} doors, ${plan.windows.length} windows (${plan.windows.filter(x => x.lit).length} lit), ${plan.lights.length} lights · ${Date.now() - t0} ms`);
  if (process.argv[2] === 'map' && level === 'easy' && style === (process.argv[3] === 'galleries' ? 'galleries' : 'photo')) {
    for (let f = CY.floors - 1; f >= 0; f--) {
      console.log(`--- floor ${f} (y ${floorY(f)}) ---`);
      const y = floorY(f);
      for (let iz = 0; iz < w.h; iz += 1) {
        let row = '';
        for (let ix = 0; ix < w.w; ix++) {
          const sp = w.cellSpans(ix, iz), x = (ix + 0.5) * CELL, z = (iz + 0.5) * CELL;
          const solid = sp.some(s => s.y0 < y + 1.2 && s.y1 > y + 1.7 && !s.pen), rail = sp.some(s => s.pen && s.y0 < y + 1 && s.y1 > y + 0.5);
          const node = nav.standable(x, y, z);
          row += node ? '.' : rail ? '|' : solid ? '#' : f && !sp.some(s => Math.abs(s.y1 - y) < 0.4) ? ' ' : ',';
        }
        console.log(row);
      }
    }
  }
}
console.log(bad ? `${bad} problem(s)` : 'The Courtyard (both layouts): all checks passed');
process.exit(bad ? 1 : 0);
