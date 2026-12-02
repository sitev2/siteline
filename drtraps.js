// Deathrun traps: what each one does over time. No three.js — the same code decides deaths on your screen, moves the
// host's bot runners and runs in check_deathrun.mjs; drview.js draws them from the same numbers.
// A trap's clock t starts when it goes off (0.3 s after the Killer presses its button: the warning click). t < 0 or
// t ≥ dur = idle. Every trap kills (the Return Gate only sends you back to the start), resets by itself, and can be
// used again 6.5 s after its button was pressed.
import { RUN } from './drphys.js';

export const WARN = 0.3;         // s of clicking before a trap goes off
export const COOLDOWN = 6.5;     // s from a press until that button works again
export const CREDIT = 5;         // s after a trap went off in which a fall into its pit still counts as the Killer's

const R = RUN.R;
const cl = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const ramp = (t, a, b) => cl((t - a) / (b - a));
const smooth = (k) => k * k * (3 - 2 * k);
const box = (x0, y0, z0, x1, y1, z1, extra) => ({ x0, y0, z0, x1, y1, z1, m: 1, ...extra });
// does the runner (feet p, height h) overlap the box?
const hits = (r, x0, y0, z0, x1, y1, z1) => r.p[0] + R > x0 && r.p[0] - R < x1 && r.p[2] + R > z0 && r.p[2] - R < z1 && r.p[1] + r.h > y0 && r.p[1] < y1;
const inRect = (r, tr, pad = 0) => r.p[0] > tr.x0 - pad && r.p[0] < tr.x1 + pad && r.p[2] > tr.z0 - pad && r.p[2] < tr.z1 + pad;
const onFloor = (r, y) => r.ground && Math.abs(r.p[1] - y) < 0.12;
// distance from the runner's body (a vertical segment) to a point
function capDist(r, x, y, z) {
  const a = r.p[1] + R, b = r.p[1] + r.h - R, cy = y < a ? a : y > b ? b : y;
  return Math.hypot(r.p[0] - x, cy - y, r.p[2] - z);
}
// 2D distance from (px, pz) to the segment a–b
function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz;
  const k = l ? cl(((px - ax) * dx + (pz - az) * dz) / l) : 0;
  return Math.hypot(px - ax - dx * k, pz - az - dz * k);
}

// ---------- the trap types ----------
// name / verb: for the kill feed ("Mara was crushed by the Press"); maps can rename (tr.name).
// lead: s from going off to when it is deadliest (the bot Killer fires that much ahead of a runner).
// react: what a bot runner caught inside does on the warning click: 'go' (run on), 'back', 'jump', 'slide'.
export const TRAPS = {
  // the floor drops away: two hinged panels over a spiked pit (the pit itself is a hazard in the map)
  pit: {
    name: 'the Trapdoor', verb: 'fell through', dur: 3.6, lead: 0.1, react: 'go',
    open: (t) => (t < 0 ? 0 : t < 0.15 ? t / 0.15 : t < 3 ? 1 : t < 3.4 ? 1 - (t - 3) / 0.4 : 0),
    solids(tr, t, out) { if (this.open(t) < 0.12) out.push(box(tr.x0, tr.y - 0.25, tr.z0, tr.x1, tr.y, tr.z1)); },
  },
  // spikes shoot up out of the floor
  spikes: {
    name: 'the Floor Spikes', verb: 'was spiked by', dur: 2.0, lead: 0.1, react: 'jump',
    up: (t) => (t < 0 ? 0 : t < 0.1 ? t / 0.1 : t < 1.6 ? 1 : t < 2 ? 1 - (t - 1.6) / 0.4 : 0),
    kill(tr, t, r) { const u = this.up(t); return u > 0.3 && inRect(r, tr, R * 0.5) && r.p[1] < tr.y + u * (tr.hgt || 1) - 0.05; },
  },
  // spikes shoot out of the side walls, a block at a time, left and right
  wallspikes: {
    name: 'the Wall Spikes', verb: 'was skewered by', dur: 1.7, lead: 0.1, react: 'go',
    ext: (t) => (t < 0 ? 0 : t < 0.1 ? t / 0.1 : t < 1.3 ? 1 : t < 1.7 ? 1 - (t - 1.3) / 0.4 : 0),
    kill(tr, t, r) {
      const e = this.ext(t) * tr.reach;
      if (e < 0.3 || r.p[1] > tr.y + 2.3) return false;
      for (const [a, b, side] of tr.blocks) {
        if (r.p[0] + R < a || r.p[0] - R > b) continue;
        if (side > 0 ? r.p[2] + R > tr.z1 - e : r.p[2] - R < tr.z0 + e) return true;
      }
      return false;
    },
  },
  // a heavy block comes down from the ceiling
  press: {
    name: 'the Press', verb: 'was crushed by', dur: 3.0, lead: 0.45, react: 'go',
    bottom(tr, t) {
      const top = tr.y + (tr.top || 4.2), low = tr.y + 0.5;
      if (t < 0) return top;
      if (t < 0.5) { const k = t / 0.5; return top - (top - low) * k * k; }
      if (t < 1.6) return low;
      if (t < 3) return low + (top - low) * smooth((t - 1.6) / 1.4);
      return top;
    },
    solids(tr, t, out) { const b = this.bottom(tr, t); out.push(box(tr.x0, b, tr.z0, tr.x1, b + 0.8, tr.z1)); },
    kill(tr, t, r) { if (t < 0 || t > 1.6) return false; const b = this.bottom(tr, t); return hits(r, tr.x0, b - 0.02, tr.z0, tr.x1, b + 0.8, tr.z1) && b < r.p[1] + r.h - 0.04; },
  },
  // two walls slide in from the sides and meet in the middle
  walls: {
    name: 'the Closing Walls', verb: 'was squashed by', dur: 2.6, lead: 0.7, react: 'go',
    shut: (t) => (t < 0 ? 0 : t < 0.8 ? smooth(t / 0.8) : t < 1.5 ? 1 : t < 2.6 ? 1 - smooth((t - 1.5) / 1.1) : 0),
    faces(tr, t) { const c = this.shut(t), zm = (tr.z0 + tr.z1) / 2; return [tr.z0 + c * (zm - tr.z0), tr.z1 - c * (tr.z1 - zm)]; },
    solids(tr, t, out) {
      if (t < 0 || t >= this.dur) return;
      const [a, b] = this.faces(tr, t), H = tr.H || 4;
      out.push(box(tr.x0, tr.y, tr.z0 - 1.5, tr.x1, tr.y + H, a, { push: [0, 1] }));
      out.push(box(tr.x0, tr.y, b, tr.x1, tr.y + H, tr.z1 + 1.5, { push: [0, -1] }));
    },
    kill(tr, t, r) {
      if (this.shut(t) < 0.5) return false;
      const [a, b] = this.faces(tr, t);
      return b - a < 2 * R + 0.12 && r.p[0] + R * 0.5 > tr.x0 && r.p[0] - R * 0.5 < tr.x1 && r.p[2] > a - R && r.p[2] < b + R && r.p[1] < tr.y + (tr.H || 4);
    },
  },
  // pendulum blades swing across the path, one after another
  blade: {
    name: 'the Pendulum', verb: 'was sliced by', dur: 0, lead: 0.4, react: 'back',
    P: 1.7, th0: 1.2,
    duration(tr) { return (tr.blades.length - 1) * 0.35 + 3 * this.P; },
    angle(tr, k, t) {
      const tk = k * 0.35;
      if (t < tk || t >= tk + 3 * this.P) return this.th0;
      return this.th0 * Math.cos(2 * Math.PI * (t - tk) / this.P);
    },
    centre(tr, k, t) {
      const a = this.angle(tr, k, t), zc = (tr.z0 + tr.z1) / 2, L = tr.L || 5;
      return [tr.blades[k], tr.y + (tr.pivot || 6) - L * Math.cos(a), zc + L * Math.sin(a), a];
    },
    kill(tr, t, r) {
      if (t < 0) return false;
      for (let k = 0; k < tr.blades.length; k++) {
        const [x, y, z, a] = this.centre(tr, k, t);
        if (Math.abs(a) > 1.1) continue;
        if (hits(r, x - 0.75, y - 0.55, z - 0.25, x + 0.75, y + 0.55, z + 0.25)) return true;
      }
      return false;
    },
  },
  // a bar at knee height sweeps round in a circle: jump it
  spinbar: {
    name: 'the Sweeper', verb: 'was swept away by', dur: 4.8, lead: 0.4, react: 'jump',
    rise: (t) => (t < 0 ? 0 : t < 0.25 ? t / 0.25 : t < 4.5 ? 1 : t < 4.8 ? 1 - (t - 4.5) / 0.3 : 0),
    ang(tr, t) { return (tr.a0 || 0) + (t < 0 ? 0 : (tr.w || 3.6) * t); },
    hub(tr) { return box(tr.cx - 0.35, tr.y, tr.cz - 0.35, tr.cx + 0.35, tr.y + 0.6, tr.cz + 0.35); },
    solids(tr, t, out) { out.push(this.hub(tr)); },
    kill(tr, t, r) {
      if (this.rise(t) < 0.6 || r.p[1] > tr.y + (tr.hgt || 0.45) + 0.12) return false;
      const a = this.ang(tr, t), L = tr.len, c = Math.cos(a) * L, s = Math.sin(a) * L;
      return segDist(r.p[0], r.p[2], tr.cx - c, tr.cz - s, tr.cx + c, tr.cz + s) < R + 0.12;
    },
  },
  // a big ball comes down at the far end and rolls back along the path: get into a side alcove
  boulder: {
    name: 'the Boulder', verb: 'was flattened by', dur: 0, lead: 0, react: 'side',
    speed: 12,
    centre(tr, t) {
      const rad = tr.rad || 2;
      if (t < 0.4) { const k = t < 0 ? 0 : t / 0.4; return [tr.x1, tr.y + rad + (tr.drop || 0) * (1 - k * k), tr.z]; }
      const x = tr.x1 - this.speed * (t - 0.4);
      // (at the tunnel's start it drops into a slot in the floor)
      return x > tr.x0 ? [x, tr.y + rad, tr.z] : [tr.x0, tr.y + rad - (tr.x0 - x) * 2, tr.z];
    },
    duration(tr) { return 0.4 + (tr.x1 - tr.x0) / this.speed + 0.4; },
    kill(tr, t, r) { if (t < 0.2) return false; const [x, y, z] = this.centre(tr, t); return x > tr.x0 + 0.05 && y > tr.y && capDist(r, x, y, z) < (tr.rad || 2) + R * 0.8; },
  },
  // rows of flame jets, the even rows then the odd ones
  fire: {
    name: 'the Flames', verb: 'was burnt by', dur: 2.2, lead: 0.05, react: 'back',
    row: (k, t) => (t < 0 ? 0 : k % 2 === 0 ? (t < 1.1 ? cl(t / 0.08) : 0) : (t >= 1.1 && t < 2.2 ? cl((t - 1.1) / 0.08) : 0)),
    kill(tr, t, r) {
      if (r.p[2] < tr.z0 || r.p[2] > tr.z1 || r.p[1] > tr.y + 3) return false;
      return tr.rows.some((x, k) => this.row(k, t) > 0.5 && Math.abs(r.p[0] - x) < 0.55 + R * 0.6);
    },
  },
  // beams across the path: low ones to jump, high ones to slide under
  lasers: {
    name: 'the Lasers', verb: 'was zapped by', dur: 3.5, lead: 0, react: 'beam',
    on: (t) => t >= 0 && t < 3.5,
    kill(tr, t, r) {
      if (!this.on(t) || r.p[2] < tr.z0 || r.p[2] > tr.z1) return false;
      for (const b of tr.beams) {
        if (Math.abs(r.p[0] - b.x) >= R + 0.05) continue;
        for (const h of b.h2 ? [b.h, b.h2] : [b.h]) if (r.p[1] < tr.y + h + 0.04 && r.p[1] + r.h > tr.y + h - 0.04) return true;
      }
      return false;
    },
  },
  // the floor becomes a belt carrying you sideways off the edge
  conveyor: {
    name: 'the Conveyor', verb: 'was dumped by', dur: 4, lead: 0.2, react: 'go',
    run: (t) => (t < 0 || t >= 4 ? 0 : Math.min(1, t / 0.25)),
    zone(tr, t, r, z) { const k = this.run(t); if (k && inRect(r, tr, R) && onFloor(r, tr.y)) z.cz = (z.cz || 0) + tr.vz * k; },
  },
  // big fans blow you sideways off a narrow walkway (much harder in the air)
  fans: {
    name: 'the Fans', verb: 'was blown off by', dur: 3.2, lead: 0.2, react: 'go',
    run: (t) => (t < 0 || t >= 3.2 ? 0 : Math.min(1, t / 0.2)),
    zone(tr, t, r, z) {
      const k = this.run(t);
      if (!k || r.p[0] < tr.x0 || r.p[0] > tr.x1 || r.p[1] > tr.y + 6 || r.p[1] < tr.y - 8) return;
      if (Math.sign(tr.vz) * (r.p[2] - (tr.vz > 0 ? tr.z0 : tr.z1)) < -0.2) return;
      z.cz = (z.cz || 0) + tr.vz * k * (r.ground ? 1 : 1.8);
    },
  },
  // platforms over a pit flip over
  flippers: {
    name: 'the Flippers', verb: 'was flipped by', dur: 2.6, lead: 0.2, react: 'go',
    ang: (t) => (t < 0 ? 0 : t < 0.25 ? 1.75 * t / 0.25 : t < 2.2 ? 1.75 : t < 2.6 ? 1.75 * (1 - (t - 2.2) / 0.4) : 0),
    solids(tr, t, out) { if (this.ang(t) < 0.35) for (const [a, b] of tr.plates) out.push(box(a, tr.y - 0.3, tr.z0, b, tr.y, tr.z1)); },
  },
  // a plank bridge breaks from the middle outwards, and comes back
  bridge: {
    name: 'the Rickety Bridge', verb: 'fell with', dur: 4.8, lead: 0.1, react: 'go',
    n: (tr) => Math.max(1, Math.round((tr.x1 - tr.x0) / 0.5)),
    gone(tr, i, t) { const n = this.n(tr), tb = 0.035 * Math.abs(i - (n - 1) / 2); return t >= tb && t < 4.5; },
    solids(tr, t, out) {
      const n = this.n(tr), w = (tr.x1 - tr.x0) / n;
      for (let i = 0; i < n; i++) if (!this.gone(tr, i, t)) out.push(box(tr.x0 + i * w, tr.y - 0.2, tr.z0, tr.x0 + (i + 1) * w, tr.y, tr.z1));
    },
  },
  // crates (rocks, icicles) drop from above where the marks on the floor are
  crates: {
    name: 'the Falling Crates', verb: 'was flattened by', dur: 4.5, lead: 0.9, react: 'back',
    hgt: 9,
    y(tr, k, t) { const tk = k * 0.15; if (t < tk) return tr.y + this.hgt; const d = 10 * (t - tk) * (t - tk); return Math.max(tr.y, tr.y + this.hgt - d); },
    falling(tr, k, t) { return t >= k * 0.15 && this.y(tr, k, t) > tr.y + 0.01; },
    solids(tr, t, out) {
      if (t < 0 || t >= 4 || tr.style === 'icicle') return;
      tr.drops.forEach((d, k) => { const y = this.y(tr, k, t); if (y <= tr.y + 0.01) out.push(box(d.x - d.s / 2, tr.y, d.z - d.s / 2, d.x + d.s / 2, tr.y + d.s, d.z + d.s / 2)); });
    },
    kill(tr, t, r) {
      if (t < 0) return false;
      return tr.drops.some((d, k) => { if (!this.falling(tr, k, t)) return false; const y = this.y(tr, k, t); return hits(r, d.x - d.s / 2, y, d.z - d.s / 2, d.x + d.s / 2, y + d.s, d.z + d.s / 2); });
    },
  },
  // a launch pad in the floor throws you over the side wall
  pad: {
    name: 'the Launch Pad', verb: 'was launched by', dur: 2.0, lead: 0, react: 'jump',
    zone(tr, t, r, z) { if (t >= 0 && t < 2 && inRect(r, tr) && onFloor(r, tr.y)) { z.lx = tr.launch[0]; z.ly = tr.launch[1]; z.lz = tr.launch[2]; } },
  },
  // heavy doors slam shut across the path, one after another
  doors: {
    name: 'the Slammer', verb: 'was slammed by', dur: 0, lead: 0.1, react: 'back',
    shut(k, t) { const tk = k * 0.25; return t < tk ? 0 : t < tk + 0.12 ? (t - tk) / 0.12 : t < tk + 1.4 ? 1 : t < tk + 1.9 ? 1 - (t - tk - 1.4) / 0.5 : 0; },
    duration(tr) { return (tr.doors.length - 1) * 0.25 + 1.9; },
    solids(tr, t, out) { tr.doors.forEach((x, k) => { if (this.shut(k, t) > 0.85) out.push(box(x - 0.25, tr.y, tr.za, x + 0.25, tr.y + (tr.H || 3.4), tr.zb)); }); },
    kill(tr, t, r) {
      if (t < 0 || r.p[2] < tr.za - R || r.p[2] > tr.zb + R) return false;
      return tr.doors.some((x, k) => { const d = t - k * 0.25; return d > 0.04 && d < 0.2 && Math.abs(r.p[0] - x) < 0.25 + R - 0.04; });
    },
  },
  // circular saws run up and down tracks across the path
  saws: {
    name: 'the Saws', verb: 'was sawn by', dur: 5, lead: 0.3, react: 'jump',
    up: (t) => (t < 0 ? 0 : t < 0.2 ? t / 0.2 : t < 4.8 ? 1 : t < 5 ? 1 - (t - 4.8) / 0.2 : 0),
    z(tr, k, t) { const zc = (tr.z0 + tr.z1) / 2, A = (tr.z1 - tr.z0) / 2 - 0.4; return zc + A * Math.sin(2 * Math.PI * Math.max(0, t) / (tr.P || 1.6) + tr.saws[k].ph); },
    kill(tr, t, r) {
      if (this.up(t) < 0.6 || r.p[1] > tr.y + 0.62) return false;
      return tr.saws.some((s, k) => Math.abs(r.p[0] - s.x) < R + 0.06 && Math.abs(r.p[2] - this.z(tr, k, t)) < 0.6);
    },
  },
  // the floor tiles go live in a chequer pattern, then the other half
  electric: {
    name: 'the Live Floor', verb: 'was fried by', dur: 2.4, lead: 0.05, react: 'back',
    live(tr, i, j, t) { return (i + j) % 2 === 0 ? t >= 0 && t < 1.2 : t >= 1.2 && t < 2.4; },
    kill(tr, t, r) {
      if (t < 0 || !inRect(r, tr) || !onFloor(r, tr.y)) return false;
      const T = tr.tile || 2, i = Math.floor((r.p[0] - tr.x0) / T), j = Math.floor((r.p[2] - tr.z0) / T);
      return this.live(tr, i, j, t);
    },
  },
  // an archway that sends whoever runs through it back to the start of the course
  tele: {
    name: 'the Return Gate', verb: 'was sent back by', dur: 2.5, lead: 0, react: 'back', noKill: true,
    zone(tr, t, r, z) { if (t >= 0 && t < 2.5 && Math.abs(r.p[0] - tr.x) < 0.4 && r.p[2] > tr.z0 && r.p[2] < tr.z1 && r.p[1] < tr.y + (tr.H || 4)) z.tele = tr.back; },
  },
  // water rushes into a sunken channel: stay up on the stepping stones
  flood: {
    name: 'the Flood', verb: 'was swept away by', dur: 3.0, lead: 0.4, react: 'go',
    level(tr, t) { const lo = tr.y - 0.6, hi = tr.y + (tr.depth || 1.5); return t < 0 ? lo : t < 0.6 ? lo + (hi - lo) * smooth(t / 0.6) : t < 2.2 ? hi : t < 3 ? hi - (hi - lo) * (t - 2.2) / 0.8 : lo; },
    kill(tr, t, r) { return t >= 0 && inRect(r, tr) && this.level(tr, t) > r.p[1] + 0.25; },
  },
  // (our own) pistons punch out of the wall, one after another, off the walkway
  pistons: {
    name: 'the Pistons', verb: 'was punched off by', dur: 0, lead: 0.1, react: 'go',
    ext(k, t) { const tk = k * 0.22; const d = t - tk; return d < 0 ? 0 : d < 0.1 ? d / 0.1 : d < 0.35 ? 1 : d < 0.8 ? 1 - (d - 0.35) / 0.45 : 0; },
    duration(tr) { return (tr.xs.length - 1) * 0.22 + 0.8; },
    head(tr, k, t) { const x = tr.xs[k], e = this.ext(k, t) * tr.reach; return [x - 0.7, tr.y + 0.1, tr.z0 - 0.4, x + 0.7, tr.y + 2.1, tr.z0 + e]; },
    solids(tr, t, out) { tr.xs.forEach((x, k) => { if (this.ext(k, t) > 0.05) { const h = this.head(tr, k, t); out.push(box(...h, { push: [0, 1] })); } }); },
    zone(tr, t, r, z) {
      tr.xs.forEach((x, k) => { const d = t - k * 0.22; if (d >= 0 && d < 0.14 && hits(r, ...this.head(tr, k, t))) { z.lx = 1.5; z.ly = 4.5; z.lz = 12; } });
    },
  },
  // (our own) darts fly out of holes in both walls: low ones to jump, high ones to slide under
  darts: {
    name: 'the Darts', verb: 'was hit by', dur: 2.4, lead: 0, react: 'back',
    waves: [[0, 0.35], [0.7, 1.45], [1.4, 0.35], [2.1, 1.45]],
    kill(tr, t, r) {
      if (t < 0 || !inRect(r, tr)) return false;
      for (const [tw, h] of this.waves) if (t >= tw && t < tw + 0.3 && r.p[1] < tr.y + h + 0.04 && r.p[1] + r.h > tr.y + h - 0.04) return true;
      return false;
    },
  },
  // (our own) a round platform over a pit spins up and flings you off
  turntable: {
    name: 'the Turntable', verb: 'was flung off by', dur: 3.5, lead: 0.5, react: 'go',
    spin: (t) => (t < 0 || t >= 3.5 ? 0 : t < 0.2 ? t / 0.2 : t < 3.2 ? 1 : (3.5 - t) / 0.3),
    ang(tr, t) { return t <= 0 ? 0 : (tr.w || 1.9) * (t < 0.2 ? t * t / 0.4 : t - 0.1); },
    solids(tr, t, out) {
      const Rr = tr.rad, a = Rr * 0.92, b = Rr * 0.62;
      out.push(box(tr.cx - a, tr.y - 0.3, tr.cz - b, tr.cx + a, tr.y, tr.cz + b));
      out.push(box(tr.cx - b, tr.y - 0.3, tr.cz - a, tr.cx + b, tr.y, tr.cz + a));
    },
    zone(tr, t, r, z) {
      const k = this.spin(t);
      if (!k || !onFloor(r, tr.y)) return;
      const dx = r.p[0] - tr.cx, dz = r.p[2] - tr.cz, d = Math.hypot(dx, dz);
      if (d > tr.rad + 0.2 || d < 0.01) return;
      const w = (tr.w || 1.9) * k, out = 6 * k * Math.min(1, 0.35 + d / tr.rad);
      z.cx = (z.cx || 0) - dz * w + dx / d * out;
      z.cz = (z.cz || 0) + dx * w + dz / d * out;
    },
  },
};
for (const k of Object.keys(TRAPS)) TRAPS[k].id = k;

export function trapDur(tr) { const T = TRAPS[tr.type]; return T.duration ? T.duration(tr) : T.dur; }
export function trapName(tr) { return tr.name || TRAPS[tr.type].name; }
export function trapVerb(tr) { return tr.verb || TRAPS[tr.type].verb; }

// ---------- all the traps of a course at one moment ----------
// times[i]: when trap i went off (on this clock), or null. now: the same clock.
export function trapT(course, times, i, now) {
  const at = times[i];
  if (at == null) return -1;
  const t = now - at;
  if (t < -WARN - 0.05) return -1;
  return t < trapDur(course.traps[i]) ? t : -1;
}
// the moving / changing solid boxes right now (plus the start gate while it is shut)
export function trapSolids(course, times, now, gateShut, out = []) {
  out.length = 0;
  course.traps.forEach((tr, i) => { const T = TRAPS[tr.type]; if (T.solids) T.solids(tr, trapT(course, times, i, now), out); });
  if (gateShut && course.gate) out.push({ ...course.gate, m: 1 });
  return out;
}
// what the traps do to a runner standing where r is: carried, thrown, sent back
export function trapZone(course, times, now, r) {
  const z = {};
  let any = false;
  course.traps.forEach((tr, i) => {
    const T = TRAPS[tr.type];
    if (!T.zone) return;
    const t = trapT(course, times, i, now);
    if (t < 0) return;
    T.zone(tr, t, r, z);
    any = true;
  });
  return any && (z.cx || z.cz || z.lx != null || z.tele) ? z : null;
}
// is the runner dead? → { i (trap), pit (fell into its pit) } or null
export function trapKill(course, times, now, r) {
  for (let i = 0; i < course.traps.length; i++) {
    const tr = course.traps[i], T = TRAPS[tr.type];
    if (!T.kill) continue;
    const t = trapT(course, times, i, now);
    if (t >= 0 && T.kill(tr, t, r)) return { i };
  }
  for (const h of course.hazards) if (hits(r, h.x0, h.y0, h.z0, h.x1, h.y1, h.z1)) return { i: h.trap, pit: true };
  if (r.p[1] < course.floorMin - 12) return { i: -1, pit: true };
  return null;
}
// is a runner at r in this trap's area (lights its button for the Killer; the bot Killer's aim)?
export function trapArea(tr) {
  if (tr.area) return tr.area;
  const T = TRAPS[tr.type];
  if (tr.type === 'spinbar' || tr.type === 'turntable') { const L = tr.len || tr.rad; return { x0: tr.cx - L, x1: tr.cx + L, z0: tr.cz - L, z1: tr.cz + L }; }
  if (tr.type === 'tele') return { x0: tr.x - 1, x1: tr.x + 1, z0: tr.z0, z1: tr.z1 };
  void T;
  return { x0: tr.x0, x1: tr.x1, z0: tr.z0 ?? tr.za, z1: tr.z1 ?? tr.zb };
}
