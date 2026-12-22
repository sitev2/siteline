// Deathrun courses: one long run along +x from a start room (a gate opens at GO) to a finish line, split into
// sections, most with one trap (some are rest spots). The Killer's walkway runs along the course's −z side, high
// up (WY), with a button for every trap. Everything is boxes (drphys.js collides with them; drview.js draws them).
// No three.js here: the host, the home server and check_deathrun.mjs build the same courses.
import { TRAPS, trapDur } from './drtraps.js';

export const WY = 8;              // the walkway's floor height
export const CW = 4;              // half the course's usual width (z −4 … 4)
const WZ0 = -8.6, WZ1 = -5.6;     // the walkway (z)
export const BTN_Z = -5.8;        // buttons on the walkway's railing
export const BTN_REACH = 2.2;     // m from the Killer to a button
const INV = null;                 // invisible (no material)

class Builder {
  constructor(id, name, theme) {
    this.c = {
      id, name, theme, boxes: [], ladders: [], traps: [], hazards: [], route: [], deco: [], stripes: [], lamps: [], indoor: [],
      sections: [], spawns: [], killer: null, gate: null, finish: null, floorMin: 0, WY, BTN_Z,
    };
    this.y = 0;
  }
  // a solid box (who: 3 both, 1 runners only, 2 the Killer only; mat null = invisible)
  box(x0, y0, z0, x1, y1, z1, mat, who = 3, extra = {}) {
    const b = { x0: Math.min(x0, x1), y0: Math.min(y0, y1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), y1: Math.max(y0, y1), z1: Math.max(z0, z1), m: who, mat, ...extra };
    this.c.boxes.push(b);
    return b;
  }
  floor(x0, x1, z0 = -CW, z1 = CW, y = this.y, mat = 'floor') { return this.box(x0, y - 1, z0, x1, y, z1, mat); }
  // the course's side walls for x0…x1 (from yb up to yt)
  sides(x0, x1, yb = this.y - 1, yt = this.y + 5, mat = this.wallMat || 'wall', zl = -CW, zr = CW) {
    this.box(x0, yb, zl - 0.6, x1, yt, zl, mat);
    this.box(x0, yb, zr, x1, yt, zr + 0.6, mat);
    // (invisible above: nobody climbs or is thrown on to the walls to skip the traps)
    this.box(x0, yt, zl - 0.6, x1, 80, zl, INV, 1);
    this.box(x0, yt, zr, x1, 80, zr + 0.6, INV, 1);
  }
  ladder(x, y0, y1, z0, z1, n) { this.c.ladders.push({ x0: x - 0.3, x1: x + 0.05, y0, y1, z0, z1, lad: true, n, m: 3 }); }
  hazard(x0, y0, z0, x1, y1, z1, trap) { this.c.hazards.push({ x0, y0, z0, x1, y1, z1, trap }); }
  // a spiked pit under x0…x1 × z0…z1 (its walls, the spikes at the bottom, the deadly part)
  pit(x0, x1, z0, z1, trap, depth = 7) {
    const y = this.y, yb = y - depth;
    this.box(x0, yb - 1, z0, x1, yb, z1, 'pit');
    this.box(x0 - 0.5, yb, z0, x0, y - 1, z1, 'pit');
    this.box(x1, yb, z0, x1 + 0.5, y - 1, z1, 'pit');
    this.c.deco.push({ k: 'spikebed', x0, x1, z0, z1, y: yb });
    this.hazard(x0, yb - 1, z0 - 1, x1, yb + 1.6, z1 + 1, trap);
  }
  node(x, z, a, extra = {}) { this.c.route.push({ x, y: extra.y ?? this.y, z, a, ...extra }); }
  stripe(x0, x1, z0 = -CW, z1 = CW, y = this.y) { this.c.stripes.push({ x0, x1, z0, z1, y }); }
  roof(x0, x1, y = 12) {
    this.box(x0, y, WZ0 - 0.6, x1, y + 0.6, CW + 0.6, 'ceil');
    // (indoors: the far wall goes all the way up to the roof)
    this.box(x0, this.c.floorLow ?? -8, CW + 0.6, x1, y, CW + 0.9, 'wall2', 3);
    this.c.indoor.push([x0, x1, y]);
    for (let x = x0 + 4; x < x1 - 1; x += 8) this.c.lamps.push({ x, y: y - 0.05, z: -1 });
  }
  // a trap and its button on the walkway (bx: where along the walkway)
  trap(tr, bx) {
    const i = this.c.traps.length;
    tr.btn = { x: bx, y: WY + 1.05, z: BTN_Z };
    tr.dur = trapDur(tr);
    this.c.traps.push(tr);
    return i;
  }
  section(name, x0, x1, trap = -1, indoor = false) { this.c.sections.push({ name, x0, x1, trap, indoor }); }
}

// ---------- the pieces a course is made of ----------
// each takes the builder and where to start (x), builds its part at the current floor height (b.y) and returns where
// it ends. Corridor z −CW … CW.
const P = {};

P.start = (b, x, o = {}) => {
  // a small room with a gate at x (the gate shuts the way out until GO)
  const x0 = x - 12, y = b.y;
  b.floor(x0, x);
  b.sides(x0, x, y - 1, y + 4.2, 'wall');
  b.box(x0 - 0.6, y - 1, -CW - 0.6, x0, y + 4.2, CW + 0.6, 'wall');
  b.box(x0, y + 4.2, -CW - 0.6, x, y + 4.8, CW + 0.6, 'ceil');
  b.c.indoor.push([x0, x, y + 4.2]);
  b.c.lamps.push({ x: x0 + 6, y: y + 4.15, z: 0 });
  b.c.gate = { x0: x, y0: y, z0: -CW, x1: x + 0.35, y1: y + 4.2, z1: CW };
  b.box(x, y + 4.2, -CW, x + 0.35, y + 4.8, CW, 'trim');
  for (const sx of [-9, -6, -3]) for (const sz of [-1.6, 1.6]) b.c.spawns.push({ x: x + sx, y, z: sz, yaw: -Math.PI / 2 });
  b.c.killer = { x: x - 2, y: WY, z: -7.1, yaw: -Math.PI / 2 };
  b.node(x + 2, 0);
  b.section(o.name || 'the start', x0, x);
  return x;
};

// a plain stretch (a rest spot) with optional hurdles to jump, a bar to slide under, a wall to climb
P.run = (b, x, o = {}) => {
  const len = o.len || 18, y = b.y;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + (o.wallH || 3.2));
  let cx = x + 4;
  for (const h of o.items || []) {
    if (h === 'hurdle') {
      b.box(cx, y, -CW, cx + 0.8, y + 0.9, CW, 'crate');
      b.node(cx - 1.6, 0, 'jump'); b.node(cx + 2.2, 0);
      cx += 9;
    } else if (h === 'bar') {
      // a pipe across at 1.05 … 1.5 m: slide under it
      b.box(cx, y + 1.05, -CW, cx + 0.5, y + 1.5, CW, 'pipe');
      b.box(cx, y + 1.5, -CW, cx + 0.5, y + 4, CW, 'wall2');
      b.node(cx - 2.4, 0, 'slide'); b.node(cx + 2, 0);
      cx += 9;
    } else if (h === 'wall') {
      // a 2.3 m wall: jump and climb up, then drop down the other side
      b.box(cx, y, -CW, cx + 1.2, y + 2.3, CW, 'wall2');
      b.node(cx - 1.4, 0, 'jump', { r: 0.5 }); b.node(cx + 0.6, 0, null, { y: y + 2.3 }); b.node(cx + 3, 0);
      cx += 9;
    }
  }
  b.node(x + len - 1, 0);
  b.section(o.name || 'a rest spot', x, x + len, -1, o.indoor);
  return x + len;
};

// up a ladder onto a higher floor (dy up)
P.climb = (b, x, o = {}) => {
  const dy = o.dy || 3, y = b.y, len = 10;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + dy + 3);
  // the face to climb, with a ladder up its middle
  const xf = x + len;
  b.box(xf, y - 1, -CW, xf + 6, y + dy, CW, 'wall2');
  b.ladder(xf, y, y + dy + 0.3, -0.6, 0.6, [-1, 0]);
  b.c.deco.push({ k: 'ladder', x: xf, y0: y, y1: y + dy, z: 0 });
  b.node(xf - 1.2, 0); b.node(xf - 0.25, 0, 'ladder', { r: 0.4, y: y }); b.node(xf + 1.2, 0, null, { y: y + dy, r: 0.6 });
  b.y = y + dy;
  b.floor(xf, xf + 6);
  b.sides(xf, xf + 6, y + dy - 1, y + dy + 3);
  b.node(xf + 5, 0);
  b.section(o.name || 'the ladder', x, xf + 6);
  return xf + 6;
};

// a drop down (dy) onto a lower floor: no fall damage
P.drop = (b, x, o = {}) => {
  const dy = o.dy || 3, y = b.y, len = 6;
  b.floor(x, x + len);
  b.sides(x, x + len, y - dy - 1, y + 3);
  b.y = y - dy;
  const x2 = x + len;
  b.box(x2 - 0.01, y - dy - 1, -CW, x2, y - 1, CW, 'wall2');
  b.floor(x2, x2 + 8);
  b.sides(x2, x2 + 8, y - dy - 1, y + 1);
  b.node(x2 + 3, 0, null, { y: y - dy, r: 1.2 });
  b.node(x2 + 7, 0);
  b.section(o.name || 'the drop', x, x2 + 8);
  return x2 + 8;
};

// ---------- the trap sections ----------
const T = {};
const look = (o, def) => ({ name: o.name, verb: o.verb, style: o.style || def });

T.pit = (b, x, o = {}) => {
  const y = b.y, len = 26, a = x + 10, c = x + 15.5;
  b.floor(x, a); b.floor(c, x + len);
  b.sides(x, x + len, y - 8, y + 4);
  const i = b.trap({ type: 'pit', x0: a, x1: c, z0: -CW, z1: CW, y, ...look(o) }, a - 1);
  b.pit(a, c, -CW, CW, i);
  b.node(x + 5, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the trapdoor', x, x + len, i, o.indoor);
  return x + len;
};

T.spikes = (b, x, o = {}) => {
  const y = b.y, len = 24, a = x + 10, c = x + 13.5;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'spikes', x0: a, x1: c, z0: -CW, z1: CW, y, hgt: 1, ...look(o) }, a - 1);
  b.stripe(a, c);
  b.node(x + 5, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the spikes', x, x + len, i, o.indoor);
  return x + len;
};

T.press = (b, x, o = {}) => {
  const y = b.y, len = 26, a = x + 10.5, c = x + 15.5;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 6);
  const i = b.trap({ type: 'press', x0: a, x1: c, z0: -CW, z1: CW, y, top: 4.2, ...look(o) }, a);
  // its frame: two pillars each side and a beam over the top (inside the side walls)
  b.c.deco.push({ k: 'pressframe', x0: a, x1: c, y, top: 4.2 });
  b.stripe(a, c);
  b.node(x + 5, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the press', x, x + len, i, o.indoor);
  return x + len;
};

T.saws = (b, x, o = {}) => {
  const y = b.y, len = 28, xs = [x + 8, x + 11.5, x + 15, x + 18.5];
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'saws', x0: x + 7, x1: x + 19.5, z0: -CW, z1: CW, y, P: 1.6, saws: xs.map((sx, k) => ({ x: sx, ph: k * Math.PI / 2 })), ...look(o) }, x + 7);
  for (const sx of xs) b.stripe(sx - 0.3, sx + 0.3);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the saws', x, x + len, i, o.indoor);
  return x + len;
};

T.lasers = (b, x, o = {}) => {
  // low beams to jump, high pairs (1.25 and 2.05 m: no jumping over them) to slide under, 9 m apart (a jump or a
  // slide is over before the next one)
  const y = b.y, len = 42;
  const beams = [{ x: x + 8, h: 0.4 }, { x: x + 17, h: 1.25, h2: 2.05 }, { x: x + 26, h: 0.4 }, { x: x + 35, h: 1.25, h2: 2.05 }];
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'lasers', x0: x + 7, x1: x + 36, z0: -CW, z1: CW, y, beams, ...look(o) }, x + 6);
  for (const bm of beams) b.stripe(bm.x - 0.25, bm.x + 0.25);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the lasers', x, x + len, i, o.indoor);
  return x + len;
};

T.conveyor = (b, x, o = {}) => {
  // a 4 m walkway (z −4 … 0) beside a pit: the floor becomes a belt towards the pit
  const y = b.y, len = 32, a = x + 4, c = x + len - 4;
  b.floor(x, a); b.floor(c, x + len);
  b.floor(a, c, -CW, 0, y, 'belt');
  b.sides(x, x + len, y - 8, y + 3);
  const i = b.trap({ type: 'conveyor', x0: a, x1: c, z0: -CW, z1: 0, y, vz: 6.5, ...look(o) }, a + 2);
  b.pit(a, c, 0, CW, i);
  b.stripe(a, c, -0.6, 0);
  b.node(x + 2, -2, null, { safe: i }); b.node(c + 1, -2); b.node(x + len - 1, 0);
  b.section(o.label || 'the conveyor', x, x + len, i, o.indoor);
  return x + len;
};

T.flippers = (b, x, o = {}) => {
  const y = b.y, a = x + 5, plates = [];
  b.floor(x, a);
  let cx = a;
  for (let k = 0; k < 4; k++) {
    plates.push([cx, cx + 3]);
    cx += 3;
    b.box(cx, y - 1, -CW, cx + 1.2, y, CW, 'floor');      // a fixed strip between plates
    b.c.deco.push({ k: 'pillar', x: cx + 0.6, z: 0, y0: y - 7, y1: y - 1, w: 1.2 });
    cx += 1.2;
  }
  const end = cx + 6;
  b.floor(cx, end);
  b.sides(x, end, y - 8, y + 3);
  const i = b.trap({ type: 'flippers', x0: a, x1: cx, z0: -CW, z1: CW, y, plates, ...look(o) }, a + 1);
  b.pit(a, cx, -CW, CW, i);
  b.node(x + 2, 0, null, { safe: i }); b.node(end - 1, 0);
  b.section(o.label || 'the flippers', x, end, i, o.indoor);
  return end;
};

T.walls = (b, x, o = {}) => {
  // the course narrows to z −3 … 3 between two moving walls (they wait in the side walls)
  const y = b.y, len = 24, a = x + 9, c = x + 15;
  b.floor(x, x + len);
  b.sides(x, a, y - 1, y + 5); b.sides(c, x + len, y - 1, y + 5);
  b.box(a, y - 1, -CW - 1.8, c, y + 5, -CW - 1.2, 'wall'); b.box(a, y - 1, CW + 1.2, c, y + 5, CW + 1.8, 'wall');
  const i = b.trap({ type: 'walls', x0: a, x1: c, z0: -3, z1: 3, y, H: 4, ...look(o) }, a);
  b.box(a, y + 4, -CW - 1.2, c, y + 5, -3, 'wall'); b.box(a, y + 4, 3, c, y + 5, CW + 1.2, 'wall');
  b.stripe(a, c, -3, 3);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the closing walls', x, x + len, i, o.indoor);
  return x + len;
};

T.electric = (b, x, o = {}) => {
  const y = b.y, len = 26, a = x + 6, c = x + 18;
  b.floor(x, a); b.floor(c, x + len);
  b.floor(a, c, -CW, CW, y, 'tiles');
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'electric', x0: a, x1: c, z0: -CW, z1: CW, y, tile: 2, ...look(o) }, a);
  b.node(x + 3, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the live floor', x, x + len, i, o.indoor);
  return x + len;
};

T.fans = (b, x, o = {}) => {
  // a narrow walkway (z −4 … −1.5) with a pit on the far side; fans in the near wall blow you off it
  const y = b.y, len = 32, a = x + 4, c = x + len - 4;
  b.floor(x, a); b.floor(c, x + len);
  b.floor(a, c, -CW, -1.5);
  b.sides(x, x + len, y - 8, y + 4);
  const i = b.trap({ type: 'fans', x0: a, x1: c, z0: -CW, z1: CW, y, vz: 5.5, ...look(o) }, a + 3);
  b.pit(a, c, -1.5, CW, i);
  for (let fx = a + 2.5; fx < c - 1; fx += 5) b.c.deco.push({ k: 'fan', x: fx, y: y + 1.6, z: -CW, trap: i });
  b.stripe(a, c, -2.1, -1.5);
  b.node(x + 2, -2.7, null, { safe: i }); b.node(c + 1, -2.7); b.node(x + len - 1, 0);
  b.section(o.label || 'the fans', x, x + len, i, o.indoor);
  return x + len;
};

T.pistons = (b, x, o = {}) => {
  // a 3 m walkway (z −4 … −1) beside a pit; pistons punch out of the near wall in turn (stand between them)
  const y = b.y, len = 30, a = x + 4, c = x + len - 4, xs = [];
  for (let px = a + 3; px < c - 1; px += 3.6) xs.push(px);
  b.floor(x, a); b.floor(c, x + len);
  b.floor(a, c, -CW, -1);
  b.sides(x, x + len, y - 8, y + 4);
  const i = b.trap({ type: 'pistons', x0: a, x1: c, z0: -CW, z1: -1, y, xs, reach: 3.4, ...look(o) }, a + 3);
  b.pit(a, c, -1, CW, i);
  for (const px of xs) b.stripe(px - 0.7, px + 0.7, -CW, -1);
  b.node(x + 2, -2.5, null, { safe: i }); b.node(c + 1, -2.5); b.node(x + len - 1, 0);
  b.section(o.label || 'the pistons', x, x + len, i, o.indoor);
  return x + len;
};

T.crates = (b, x, o = {}) => {
  const y = b.y, len = 26, s = o.style === 'icicle' ? 0.9 : 1.4;
  const drops = [[6, -2], [8, 2.2], [10.5, -0.3], [12.5, 2.6], [14.5, -2.4], [17, 0.6], [19, -1.6]].map(([dx, z]) => ({ x: x + dx, z, s }));
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'crates', x0: x + 5, x1: x + 20, z0: -CW, z1: CW, y, drops, ...look(o, 'crate') }, x + 5);
  for (const d of drops) b.c.deco.push({ k: 'mark', x: d.x, z: d.z, s: d.s, y });
  b.node(x + 3, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the falling crates', x, x + len, i, o.indoor);
  return x + len;
};

T.tele = (b, x, o = {}) => {
  const y = b.y, len = 18, g = x + 9;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 5);
  const i = b.trap({ type: 'tele', x: g, x0: g - 0.5, x1: g + 0.5, z0: -CW, z1: CW, y, H: 4.2, back: { ...b.c.backTo }, ...look(o) }, g - 1);
  b.c.deco.push({ k: 'arch', x: g, y, H: 4.2 });
  b.stripe(g - 0.5, g + 0.5);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the return gate', x, x + len, i, o.indoor);
  return x + len;
};

// spears shoot out of the side walls, a block at a time, left then right: weave to the safe side
T.wallspikes = (b, x, o = {}) => {
  const y = b.y, len = 28, reach = 4.6;
  const blocks = [[x + 8, x + 11, 1], [x + 11, x + 14, -1], [x + 14, x + 17, 1], [x + 17, x + 20, -1]];
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'wallspikes', x0: x + 8, x1: x + 20, z0: -CW, z1: CW, y, blocks, reach, ...look(o) }, x + 7);
  for (const [a, c, side] of blocks) b.stripe(a, c, side > 0 ? CW - reach : -CW, side > 0 ? CW : -CW + reach);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the wall spikes', x, x + len, i, o.indoor);
  return x + len;
};

// pendulum blades swing across the path one after another
T.blade = (b, x, o = {}) => {
  const y = b.y, len = 28, blades = [x + 9, x + 14, x + 19];
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 2.6);
  const i = b.trap({ type: 'blade', x0: x + 8, x1: x + 20, z0: -CW, z1: CW, y, blades, pivot: 6, L: 5, ...look(o) }, x + 7);
  for (const bx of blades) b.stripe(bx - 0.8, bx + 0.8);
  b.c.deco.push({ k: 'beam', x0: x + 7, x1: x + 21, y: y + 6.2 });
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the pendulums', x, x + len, i, o.indoor);
  return x + len;
};

// rows of fire jets: stand between the rows
T.fire = (b, x, o = {}) => {
  const y = b.y, len = 28, rows = [x + 8, x + 11, x + 14, x + 17, x + 20];
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'fire', x0: x + 7.3, x1: x + 20.7, z0: -CW, z1: CW, y, rows, ...look(o) }, x + 6);
  for (const rx of rows) b.stripe(rx - 0.55, rx + 0.55);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the fire jets', x, x + len, i, o.indoor);
  return x + len;
};

// a plank bridge over a chasm: it breaks from the middle outwards
T.bridge = (b, x, o = {}) => {
  const y = b.y, a = x + 6, c = x + 16, len = 22;
  b.floor(x, a); b.floor(c, x + len);
  b.sides(x, x + len, y - 8, y + 3);
  const i = b.trap({ type: 'bridge', x0: a, x1: c, z0: -1.5, z1: 1.5, y, ...look(o) }, a);
  b.pit(a, c, -CW, CW, i);
  for (const z of [-1.7, 1.7]) for (const px of [a - 0.2, c + 0.2]) b.c.deco.push({ k: 'post', x: px, z, y, h: 1.4 });
  b.node(x + 3, 0, null, { safe: i }); b.node(c + 1, 0); b.node(x + len - 1, 0);
  b.section(o.label || 'the bridge', x, x + len, i, o.indoor);
  return x + len;
};

// heavy doors in three doorways slam shut, one after another
T.doors = (b, x, o = {}) => {
  const y = b.y, len = 26, doors = [x + 9, x + 13, x + 17], za = -2, zb = 2, H = 3.4;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4.5);
  for (const dx of doors) {
    b.box(dx - 0.3, y, -CW, dx + 0.3, y + H + 1.1, za, b.wallMat || 'wall');
    b.box(dx - 0.3, y, zb, dx + 0.3, y + H + 1.1, CW, b.wallMat || 'wall');
    b.box(dx - 0.3, y + H, za, dx + 0.3, y + H + 1.1, zb, b.wallMat || 'wall');
  }
  const i = b.trap({ type: 'doors', x0: x + 8.5, x1: x + 17.5, za, zb, z0: za, z1: zb, y, doors, H, ...look(o) }, x + 8);
  for (const dx of doors) b.stripe(dx - 0.6, dx + 0.6, za, zb);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the doors', x, x + len, i, o.indoor);
  return x + len;
};

// (our own) darts fly across from holes in both walls: low ones to jump, high ones to slide under
T.darts = (b, x, o = {}) => {
  const y = b.y, len = 26;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4);
  const i = b.trap({ type: 'darts', x0: x + 7, x1: x + 19, z0: -CW, z1: CW, y, ...look(o) }, x + 6);
  b.stripe(x + 7, x + 7.4); b.stripe(x + 18.6, x + 19);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the darts', x, x + len, i, o.indoor);
  return x + len;
};

// a big ball comes down at the far end of a narrow tunnel and rolls back along it: into a side alcove!
T.boulder = (b, x, o = {}) => {
  const y = b.y, len = 46, a = x + 5, c = x + 41, hw = 2.2;
  b.floor(x, x + len, -CW, CW);
  b.sides(x, a, y - 1, y + 4.2); b.sides(c, x + len, y - 1, y + 4.2);
  const alcoves = [];
  let side = 1;
  for (let ax = a + 4; ax < c - 3; ax += 7.5) { alcoves.push({ x: ax + 1.3, z: side * (CW - 0.4), x0: ax, x1: ax + 2.6, side }); side = -side; }
  // the tunnel's walls (z ±hw … ±CW), with the alcoves cut out of them
  for (const s of [-1, 1]) {
    let px = a;
    for (const al of alcoves.filter(q => q.side === s)) { b.box(px, y, s > 0 ? hw : -CW, al.x0, y + 4.2, s > 0 ? CW : -hw, b.wallMat || 'wall'); px = al.x1; }
    b.box(px, y, s > 0 ? hw : -CW, c, y + 4.2, s > 0 ? CW : -hw, b.wallMat || 'wall');
    b.box(a, y - 1, s > 0 ? CW : -CW - 0.6, c, y + 4.2, s > 0 ? CW + 0.6 : -CW, b.wallMat || 'wall');
  }
  b.box(a, y + 4.2, -CW - 0.6, c, y + 4.8, CW + 0.6, 'ceil');
  b.c.indoor.push([a, c, y + 4.2]);
  for (let lx = a + 3; lx < c; lx += 9) b.c.lamps.push({ x: lx, y: y + 4.15, z: 0 });
  const i = b.trap({ type: 'boulder', x0: a, x1: c, z: 0, z0: -hw, z1: hw, y, rad: 2, drop: 4.5, alcoves, ...look(o) }, a + 1);
  b.stripe(a, c, -hw, hw);
  b.node(x + 2, 0, null, { safe: i }); b.node(c + 2, 0); b.node(x + len - 1, 0);
  b.section(o.label || 'the boulder', x, x + len, i, o.indoor);
  return x + len;
};

// water rushes into a sunken channel: keep to the stepping stones
T.flood = (b, x, o = {}) => {
  const y = b.y, len = 30, a = x + 6, c = x + 24;
  b.floor(x, a); b.floor(c, x + len);
  b.floor(a, c, -CW, CW, y - 1, 'stone');
  b.sides(x, x + len, y - 2, y + 3);
  for (let sx = a + 0.6; sx < c - 0.8; sx += 2.4) b.box(sx, y - 1, -0.75, sx + 1.4, y + 0.3, 0.75, 'stone');
  const i = b.trap({ type: 'flood', x0: a, x1: c, z0: -CW, z1: CW, y: y - 1, depth: 1.4, ...look(o) }, a + 1);
  b.node(x + 3, 0, null, { safe: i }); b.node(c + 1, 0); b.node(x + len - 1, 0);
  b.section(o.label || 'the channel', x, x + len, i, o.indoor);
  return x + len;
};

// launch pads across the path throw you up and over into the pit beside the ledge that follows
T.pad = (b, x, o = {}) => {
  const y = b.y, len = 30, a = x + 8, c = x + 11.5, e = x + 26;
  b.floor(x, c);
  b.floor(c, e, -CW, -1.5); b.floor(e, x + len);
  b.sides(x, x + len, y - 8, y + 3);
  const i = b.trap({ type: 'pad', x0: a, x1: c, z0: -CW, z1: CW, y, launch: [5, 12, 6.5], ...look(o) }, a);
  b.pit(c, e, -1.5, CW, i);
  b.stripe(a, c);
  b.node(x + 4, 0, null, { safe: i }); b.node(c + 1, -2.7); b.node(e + 1, -2.7); b.node(x + len - 1, 0);
  b.section(o.label || 'the launch pads', x, x + len, i, o.indoor);
  return x + len;
};

// a bar sweeps round at knee height: jump it as it comes
T.spinbar = (b, x, o = {}) => {
  const y = b.y, len = 24, cx = x + 12;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 3);
  const i = b.trap({ type: 'spinbar', cx, cz: 0, y, len: 3.9, hgt: 0.45, w: 3.6, ...look(o) }, cx - 2);
  b.c.stripes.push({ x0: cx - 3.9, x1: cx + 3.9, z0: -3.9, z1: 3.9, y, ring: 1 });
  b.node(x + 4, -1.6, null, { safe: i }); b.node(cx, -1.6); b.node(x + len - 2, 0);
  b.section(o.label || 'the sweeper', x, x + len, i, o.indoor);
  return x + len;
};

// (our own) a round platform over a pit spins up and flings you off its edge
T.turntable = (b, x, o = {}) => {
  // narrow walkways on and off it (1.2 m): flung sideways, you miss them
  const y = b.y, len = 32, cx = x + 16, rad = 4.2, a = cx - rad * 0.92, c = cx + rad * 0.92;
  b.floor(x, a - 3); b.floor(a - 3, a, -0.6, 0.6); b.floor(c, c + 3, -0.6, 0.6); b.floor(c + 3, x + len);
  b.sides(x, x + len, y - 8, y + 3);
  const i = b.trap({ type: 'turntable', cx, cz: 0, y, rad, w: 3, ...look(o) }, cx - 2);
  b.pit(a - 3, c + 3, -CW, CW, i);
  b.stripe(a - 3, a, -0.6, 0.6); b.stripe(c, c + 3, -0.6, 0.6);
  b.node(x + 4, 0, null, { safe: i }); b.node(x + len - 2, 0);
  b.section(o.label || 'the turntable', x, x + len, i, o.indoor);
  return x + len;
};

P.finish = (b, x) => {
  const y = b.y, len = 14;
  b.floor(x, x + len);
  b.sides(x, x + len, y - 1, y + 4.2);
  b.box(x + len, y - 1, -CW - 0.6, x + len + 0.6, y + 4.2, CW + 0.6, 'wall');
  b.box(x + 2, y + 4.2, -CW - 0.6, x + len, y + 4.8, CW + 0.6, 'ceil');
  b.c.indoor.push([x + 2, x + len, y + 4.2]);
  b.c.lamps.push({ x: x + 8, y: y + 4.15, z: 0 });
  b.c.finish = { x: x + 1, z0: -CW, z1: CW, y };
  b.c.deco.push({ k: 'finish', x: x + 1, y });
  b.node(x + 4, 0); b.node(x + 8, 0);
  b.section('the finish', x, x + len);
  return x + len;
};

// the walkway, the boundary (invisible walls all round, up high) and what is left
function finishCourse(b, x0, x1) {
  const c = b.c;
  // the Killer's walkway (only they can stand on it), its railing, the back wall
  b.box(x0, WY - 0.4, WZ0, x1, WY, WZ1, 'grate', 2);
  b.box(x0, WY, WZ1 - 0.02, x1, WY + 1.0, WZ1, INV, 2);
  c.deco.push({ k: 'walkway', x0, x1, y: WY, z0: WZ0, z1: WZ1 });
  b.box(x0, WY - 6, WZ0 - 0.6, x1, WY + 6, WZ0, 'wall', 3);
  // between the course and the walkway: nobody gets across (up to the sky)
  b.box(x0 - 20, -30, WZ1, x1 + 20, 80, WZ1 + 0.3, INV, 3);
  b.box(x0 - 20, -30, CW + 0.6, x1 + 20, 80, CW + 1.2, INV, 3);
  b.box(x0 - 20, -30, WZ0 - 1.2, x1 + 20, 80, WZ0 - 0.6, INV, 3);
  b.box(x0 - 1.2, -30, WZ0 - 1, x0 - 0.6, 80, CW + 1, INV, 3);
  b.box(x1 + 0.6, -30, WZ0 - 1, x1 + 1.2, 80, CW + 1, INV, 3);
  c.bounds = { x0, x1, z0: WZ0 - 0.6, z1: CW + 0.6 };
  c.floorMin = Math.min(0, ...c.boxes.filter(q => q.mat).map(q => q.y1));
  c.L = c.finish.x;
  // where the Return Gate sends you
  for (const tr of c.traps) if (tr.type === 'tele') tr.back = { ...c.backTo };
  return c;
}

// ---------- the courses ----------
// The factory ("Steelworks"): presses, saws, lasers, belts, pistons — indoor halls and yards
function factory() {
  const b = new Builder('factory', 'Steelworks', 'factory');
  let x = 0;
  b.c.backTo = { x: 2, y: 0, z: 0, yaw: -Math.PI / 2 };
  // (indoor halls have concrete walls, the yards brick)
  const S = (fn, o = {}) => { b.wallMat = o.indoor ? 'wall2' : 'wall'; x = fn(b, x, o); };
  S(P.start, { indoor: true });
  S(T.pit, { indoor: true });
  S(T.spikes, { indoor: true });
  S(P.run, { len: 32, items: ['hurdle', 'hurdle', 'bar'], name: 'the hurdles' });
  S(P.climb, { dy: 3 });
  S(T.conveyor);
  S(T.press, { indoor: true });
  S(T.saws, { indoor: true });
  S(T.lasers, { indoor: true });
  S(P.drop, { dy: 3 });
  S(T.flippers);
  S(T.walls, { indoor: true });
  S(T.electric, { indoor: true });
  S(P.run, { len: 20, items: ['wall'], name: 'the wall' });
  S(T.fans);
  S(T.pistons);
  S(T.crates, { indoor: true });
  S(T.tele, { indoor: true });
  S(P.finish, { indoor: true });
  // the indoor halls' roofs (each indoor section)
  b.c.floorLow = Math.min(...b.c.boxes.filter(q => q.mat).map(q => q.y0));
  for (const s of b.c.sections) if (s.indoor) b.roof(s.x0, s.x1);
  return finishCourse(b, -14, x + 2);
}

// The temple ("Sunken Temple"): sandstone halls and courtyards, spears, blades, fire, a boulder, a flood
function temple() {
  const b = new Builder('temple', 'Sunken Temple', 'temple');
  let x = 0;
  b.c.backTo = { x: 2, y: 0, z: 0, yaw: -Math.PI / 2 };
  const S = (fn, o = {}) => { b.wallMat = o.indoor ? 'wall' : 'wall2'; x = fn(b, x, o); };
  S(P.start, { indoor: true });
  S(T.spikes, { indoor: true });
  S(T.wallspikes, { indoor: true, name: 'the Spear Walls' });
  S(P.run, { len: 24, items: ['hurdle', 'bar'], name: 'the courtyard' });
  S(T.blade, { indoor: true });
  S(T.fire, { name: 'the Fire Jets' });
  S(P.climb, { dy: 3 });
  S(T.bridge, { name: 'the Rope Bridge' });
  S(T.doors, { indoor: true, name: 'the Stone Doors' });
  S(T.darts, { indoor: true, name: 'the Dart Wall' });
  S(P.drop, { dy: 3 });
  S(T.boulder, { indoor: true });
  S(T.flood);
  S(T.walls, { indoor: true, name: 'the Crushing Walls' });
  S(P.run, { len: 20, items: ['wall'], name: 'the wall' });
  S(T.crates, { indoor: true, style: 'rock', name: 'the Falling Rocks', verb: 'was crushed by' });
  S(T.pit, { indoor: true });
  S(T.tele, { indoor: true, name: 'the Cursed Arch' });
  S(P.finish, { indoor: true });
  b.c.floorLow = Math.min(...b.c.boxes.filter(q => q.mat).map(q => q.y0));
  for (const s of b.c.sections) if (s.indoor) b.roof(s.x0, s.x1);
  return finishCourse(b, -14, x + 2);
}

// The ice course ("Frozen Peak"): a mountain pass in the snow (it snows here only), ice caves, a cabin at each end
function ice() {
  const b = new Builder('ice', 'Frozen Peak', 'ice');
  let x = 0;
  b.c.backTo = { x: 2, y: 0, z: 0, yaw: -Math.PI / 2 };
  const S = (fn, o = {}) => { b.wallMat = o.indoor ? 'wall' : 'wall2'; x = fn(b, x, o); };
  S(P.start, { indoor: true });
  S(T.pad);
  S(T.spinbar);
  S(T.flippers, { name: 'the Ice Floes' });
  S(P.run, { len: 24, items: ['hurdle', 'hurdle'], name: 'the drifts' });
  S(T.wallspikes, { indoor: true, name: 'the Ice Spikes' });
  S(T.turntable);
  S(P.climb, { dy: 3 });
  S(T.bridge, { name: 'the Ice Bridge' });
  S(T.fans, { name: 'the Blizzard Fans' });
  S(T.crates, { indoor: true, style: 'icicle', name: 'the Icicles', verb: 'was speared by' });
  S(P.drop, { dy: 3 });
  S(T.boulder, { name: 'the Avalanche', verb: 'was buried by' });
  S(T.doors, { name: 'the Gate Slam' });
  S(P.run, { len: 20, items: ['bar', 'wall'], name: 'the pipes' });
  S(T.pit, { name: 'the Thin Ice', verb: 'fell through' });
  S(T.spikes, { name: 'the Frost Spikes' });
  S(T.tele, { indoor: true });
  S(P.finish, { indoor: true });
  b.c.floorLow = Math.min(...b.c.boxes.filter(q => q.mat).map(q => q.y0));
  for (const s of b.c.sections) if (s.indoor) b.roof(s.x0, s.x1);
  return finishCourse(b, -14, x + 2);
}

// The baseplate (test account only): a big flat plate to try out the moves, no traps. The start room opens onto a
// 40 m wide plate: a straight runway (z −4 … 4) for hopping and sliding, and rows of things to test beside it —
// hurdles of rising height, walls to climb, bars to slide under, gaps to jump, steps, ladder towers. A finish line at
// the runway's far end (Learn mode times you). Falling between things only drops you on the plate.
function baseplate() {
  const b = new Builder('baseplate', 'Baseplate', 'base');
  b.c.backTo = { x: 2, y: 0, z: 0, yaw: -Math.PI / 2 };
  b.wallMat = 'wall2';
  P.start(b, 0, { indoor: true });
  const X1 = 160, Z1 = 40, y = 0;
  b.floor(0, X1 + 14, -CW, Z1);
  // the edge: a low wall all round, invisible above it
  const edge = (x0, z0, x1, z1) => { b.box(x0, y - 1, z0, x1, y + 1, z1, 'wall2'); b.box(x0, y + 1, z0, x1, 80, z1, INV, 3); };
  edge(-0.6, CW, 0, Z1);                   // west, beside the start room
  edge(0, Z1, X1 + 14, Z1 + 0.6);          // north
  edge(0, -CW - 0.6, X1 + 14, -CW);        // south (the runway's side)
  edge(X1 + 14, -CW - 0.6, X1 + 14.6, Z1 + 0.6);
  b.box(-14, -30, -CW - 1.2, X1 + 16, 80, -CW - 0.6, INV, 3);
  b.box(-14, -30, Z1 + 0.6, X1 + 16, 80, Z1 + 1.2, INV, 3);
  // hurdles (z 6 … 10): 0.5 m to 2.2 m
  let x = 10;
  for (const h of [0.5, 0.8, 1.0, 1.2, 1.4, 1.6, 1.8, 1.9, 2.0, 2.2]) { b.box(x, y, 6, x + 0.8, y + h, 10, 'crate'); x += 9; }
  // walls to climb (z 13 … 17): 1.5 m to 4 m
  x = 10;
  for (const h of [1.5, 2.0, 2.3, 2.6, 3.0, 3.4, 3.8]) { b.box(x, y, 13, x + 2, y + h, 17, 'wall'); x += 12; }
  // bars to slide under (z 20 … 24): the bar's underside 0.8 m to 1.5 m
  x = 10;
  for (const h of [0.8, 0.95, 1.05, 1.2, 1.5]) {
    b.box(x, y + h, 20, x + 0.5, y + h + 0.45, 24, 'pipe');
    b.box(x, y + h + 0.45, 20, x + 0.5, y + 4, 24, 'wall2');
    b.box(x, y, 19.4, x + 0.5, y + 4, 20, 'wall2'); b.box(x, y, 24, x + 0.5, y + 4, 24.6, 'wall2');
    x += 14;
  }
  // gaps to jump (z 27 … 31): 1 m high blocks, gaps of 2 … 9 m (a miss lands on the plate)
  x = 8;
  for (const g of [2, 3, 4, 5, 6, 7, 8, 9, 0]) { b.box(x, y, 27, x + 3, y + 1, 31, 'wall2'); x += 3 + g; }
  // steps (z 34 … 38): stairs of 0.25, 0.4, 0.5 and 0.55 m steps (0.5 is the most you walk up)
  x = 8;
  for (const st of [0.25, 0.4, 0.5, 0.55]) {
    for (let k = 0; k < 6; k++) b.box(x + k * 1.2, y, 34, x + k * 1.2 + 1.2, y + st * (k + 1), 38, 'wall2');
    b.box(x + 7.2, y, 34, x + 10, y + st * 6, 38, 'wall2');
    x += 18;
  }
  // ladder towers (z 34 … 38): 4 m and 8 m, a ladder up their west face
  for (const [tx, h] of [[90, 4], [104, 8]]) {
    b.box(tx, y, 34, tx + 4, y + h, 38, 'wall');
    b.ladder(tx, y, y + h + 0.3, 35.4, 36.6, [-1, 0]);
    b.c.deco.push({ k: 'ladder', x: tx, y0: y, y1: y + h, z: 36 });
  }
  b.node(X1, 0);
  b.section('the plate', 0, X1);
  b.c.finish = { x: X1, z0: -CW, z1: Z1, y };
  b.c.deco.push({ k: 'finish', x: X1, y });
  b.section('the finish', X1, X1 + 14);
  const c = b.c;
  c.bounds = { x0: -14, x1: X1 + 15, z0: -CW - 0.6, z1: Z1 + 0.6 };
  c.floorMin = -1;
  c.L = X1;
  c.test = true;
  return c;
}

export const DR_MAPS = {
  factory: { name: 'Steelworks', desc: 'A steel works: presses, saws, lasers, conveyor belts and pistons.', build: factory },
  temple: { name: 'Sunken Temple', desc: 'Sandstone halls: spears, pendulums, fire, a rolling boulder and a flood.', build: temple },
  ice: { name: 'Frozen Peak', desc: 'A snowy mountain pass: launch pads, ice floes, a turntable, icicles and an avalanche.', build: ice },
  // (test account only, Learn mode only: never in the random rotation)
  baseplate: { name: 'Baseplate', desc: 'A flat test plate: hurdles, walls, bars, gaps, steps and ladders. No traps.', build: baseplate, test: true },
};
export const DR_MAP_IDS = Object.keys(DR_MAPS).filter(id => !DR_MAPS[id].test);
export const DR_TEST_MAP_IDS = Object.keys(DR_MAPS).filter(id => DR_MAPS[id].test);
export const isDrMap = (id) => Object.hasOwn(DR_MAPS, id);
const cache = new Map();
export function loadCourse(id) {
  if (!DR_MAPS[id]) id = DR_MAP_IDS[0];
  if (!cache.has(id)) cache.set(id, DR_MAPS[id].build());
  return cache.get(id);
}
export function drMapName(id) { return DR_MAPS[id] ? DR_MAPS[id].name : 'Deathrun'; }
void TRAPS;
