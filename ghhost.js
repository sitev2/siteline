// Green Hills' days and nights (owner's design; stage 3), run by the host (the host's browser or the home server).
// A day is noon all day long (5 / 4 / 3 minutes by difficulty). For its last 20 s a low rumble comes from the sky — the
// only warning: no clock, nothing on screen — then the sun drops and it is night: pitch black, with only red eyes. About
// 50 of them drop out of the sky and hunt down anyone outside, fast. They come into houses through the front doors (a
// locked one holds them only 3 s) and kill anyone they touch, but they never open a closet: a closet is the only safe
// place. After about 20 s they vanish, then the sun comes back up: morning. One life a night: whoever they catch watches
// the others until morning, then comes back where they fell. Everyone left in the hills caught in the same night: the
// level is lost (it starts again).
import { GH, hx, hz, houseAt } from './ghmap.js';

export const GH_DAY = { easy: 300, normal: 240, hard: 180 };          // a day's length (s), the warning included
export const GH_CLOCK = { warn: 20, dusk: 2.5, night: 20, vanish: 1.4, dawn: 3.2 };
export const GH_MON = {
  levels: { easy: { n: 44, speed: 6.4 }, normal: { n: 50, speed: 7.2 }, hard: { n: 56, speed: 8 } },
  reach: 0.8,          // how close one has to come to get you (m)
  bash: 3,             // how long a locked front door holds them (s)
  inside: 5.2,         // their speed in a house (m/s)
  prowl: 2.2,          // walking past the closets (m/s)
  high: 45,            // how high they fall from
  gravity: 26,
};
const PHASES = ['day', 'warn', 'dusk', 'night', 'vanish', 'dawn'];
export const ghPhaseLen = (ph, level) => (ph === 'day' ? (GH_DAY[level] || 240) - GH_CLOCK.warn : GH_CLOCK[ph]);

// how they get about inside a house: places in the house's own frame (u, w, floor) and the straight walks between them
export const HOUSE_NAV = {
  nodes: [
    [5, -2.2, 0], [5, 0.25, 0], [5.75, 1.2, 0], [5.8, 3, 0], [6.75, 2.5, 0], [8.2, 4.5, 0],      // 0 outside the door … 5 the kitchen
    [6, 5.2, 0], [4.3, 5.9, 0], [3.25, 6, 0], [1.8, 4, 0],                                     // 6 by the closet, 7–9 the living room
    [4.25, 1.0, 0], [4.25, 2.9, 0.5], [4.25, 4.75, 1], [4.4, 5.7, 1], [3.25, 6, 1], [1.8, 4, 1],         // 10–12 the stairs, 13 the landing, 14–15 bedroom
    [6, 4.4, 1], [6, 1.5, 1], [6.75, 1.5, 1], [8.2, 4, 1], [6, 5.35, 1],                  // 16–17 the walkway, 18–19 bedroom, 20 by the closet
  ],
  edges: [[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [3, 6], [6, 7], [7, 8], [8, 9], [2, 10], [10, 11], [11, 12], [12, 13], [13, 14], [14, 15],
    [13, 16], [16, 17], [17, 18], [18, 19], [16, 20], [13, 20]],
  closetFront: [6, 20],                 // where they stop and stand, outside each closet (floor 0, floor 1)
  loops: [[6, 3, 7], [20, 16, 13]],     // and walk to and fro past it
};
const NAV_N = HOUSE_NAV.nodes.length;
const NEXT = (() => {
  // the next place on the shortest walk from a to b (all pairs, it's tiny)
  const adj = Array.from({ length: NAV_N }, () => []);
  for (const [a, b] of HOUSE_NAV.edges) { adj[a].push(b); adj[b].push(a); }
  const len = (a, b) => Math.hypot(HOUSE_NAV.nodes[a][0] - HOUSE_NAV.nodes[b][0], HOUSE_NAV.nodes[a][1] - HOUSE_NAV.nodes[b][1]) + Math.abs(HOUSE_NAV.nodes[a][2] - HOUSE_NAV.nodes[b][2]) * 2;
  const next = [];
  for (let s = 0; s < NAV_N; s++) {
    const dist = new Array(NAV_N).fill(Infinity), first = new Array(NAV_N).fill(-1), done = new Array(NAV_N).fill(false);
    dist[s] = 0;
    for (;;) {
      let u = -1;
      for (let i = 0; i < NAV_N; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
      if (u < 0) break;
      done[u] = true;
      for (const v of adj[u]) { const d = dist[u] + len(u, v); if (d < dist[v]) { dist[v] = d; first[v] = u === s ? v : first[u]; } }
    }
    next.push(first);
  }
  return next;
})();

export class GhHost {
  constructor(server) {
    this.S = server;
    this.level = GH_DAY[server.settings.level] ? server.settings.level : 'normal';
    this.lv = GH_MON.levels[this.level];
    this.ph = 'day'; this.t = 0; this.n = 0;      // the phase, how long it has run, how many nights so far
    this.mons = [];
    this.sendAt = 0;
    this.bash = new Map();                        // front door → { t0, last } (being broken in)
    this.plan = server.world.def.gh;
    // the houses in 100 m buckets (to steer round them)
    this.hb = new Map();
    for (const h of this.plan.houses) {
      for (let bz = Math.floor((h.z0 - 3) / 100); bz <= Math.floor((h.z1 + 3) / 100); bz++) for (let bx = Math.floor((h.x0 - 3) / 100); bx <= Math.floor((h.x1 + 3) / 100); bx++) {
        const k = bx * 1000 + bz;
        if (!this.hb.has(k)) this.hb.set(k, []);
        this.hb.get(k).push(h);
      }
    }
    this.doorOf = new Map();
    server.world.doors.forEach((d, i) => { if (d.role === 'front') this.doorOf.set(d.house, i); });
  }

  dur() { return ghPhaseLen(this.ph, this.level); }
  dark() { return this.ph === 'dusk' || this.ph === 'night' || this.ph === 'vanish'; }
  // for the start message (a late joiner): the clock and where they are
  state() { return { ph: this.ph, t: Math.round(this.t * 10) / 10, dur: this.dur(), n: this.n, m: this.packed() }; }
  packed() {
    const out = [];
    for (const m of this.mons) out.push(Math.round(m.x * 10), Math.round(m.y * 10), Math.round(m.z * 10), Math.round(m.yaw * 100), m.st === 'wait' ? 0 : m.st === 'fall' ? 1 : m.st === 'gone' ? 3 : 2);
    return out;
  }

  tick(dt) {
    const S = this.S;
    this.t += dt;
    if (this.t >= this.dur()) {
      this.t = 0;
      this.ph = PHASES[(PHASES.indexOf(this.ph) + 1) % PHASES.length];
      if (this.ph === 'night') { this.n++; this.startNight(); }
      if (this.ph === 'vanish') for (const m of this.mons) m.goneAt = Math.random() * (GH_CLOCK.vanish - 0.2);
      if (this.ph === 'dawn') { this.mons = []; this.bash.clear(); }
      if (this.ph === 'day') this.morning();
      S.broadcast({ t: 'ghTime', ph: this.ph, dur: this.dur(), n: this.n });
    }
    if (this.mons.length) {
      for (const m of this.mons) this.step(m, dt);
      if (this.ph === 'vanish') for (const m of this.mons) if (m.st !== 'gone' && this.t >= m.goneAt) m.st = 'gone';
      this.sendAt -= dt;
      if (this.sendAt <= 0) { this.sendAt = 0.1; S.broadcast({ t: 'ghm', m: this.packed() }); }
    }
    // everyone still in the hills caught this night: nobody is left to wait for the morning with — the level is lost
    if (this.dark()) {
      const hs = S.humans().filter(p => !p.escaped);
      if (hs.length && hs.every(p => !p.alive) && hs.some(p => p.ghWait)) {
        for (const p of hs) { p.ghWait = null; p.respawning = false; }
        S.brCheck();
      }
    }
  }

  // ---------- night ----------
  // Most of them come down round whoever is outside (8 for each, 25–70 m off); the rest round the houses people are
  // hiding in (they walk the halls, past the closets), or anywhere near the others.
  startNight() {
    const S = this.S, plan = this.plan;
    const live = S.humans().filter(p => p.alive && !p.escaped);
    const exposed = live.filter(p => p.hide == null), hidden = live.filter(p => p.hide != null);
    const hideHouses = [...new Set(hidden.map(p => S.world.doors[p.hide].house))];
    this.mons = [];
    for (let k = 0; k < this.lv.n; k++) {
      let cx, cz, r0, r1, prowl = null;
      if (exposed.length && k < exposed.length * 8) { const p = exposed[k % exposed.length]; cx = p.x; cz = p.z; r0 = 25; r1 = 70; }
      else if (hideHouses.length && k % 3 !== 2) { const h = plan.houses.find(o => o.id === hideHouses[k % hideHouses.length]); prowl = h.id; cx = (h.x0 + h.x1) / 2; cz = (h.z0 + h.z1) / 2; r0 = 16; r1 = 45; }
      else { const p = live[k % Math.max(1, live.length)] || plan.spawns[0]; cx = p.x; cz = p.z; r0 = 30; r1 = 110; }
      let x = cx, z = cz;
      for (let tries = 0; tries < 30; tries++) {
        const a = Math.random() * Math.PI * 2, d = r0 + Math.random() * (r1 - r0);
        x = Math.max(6, Math.min(GH.W - 6, cx + Math.cos(a) * d)); z = Math.max(6, Math.min(GH.D - 6, cz + Math.sin(a) * d));
        if (!this.nearHouse(x, z, 4)) break;
      }
      const g = plan.heightAt(x, z);
      this.mons.push({ id: k, x, y: g + GH_MON.high, z, yaw: Math.random() * 6.28, vy: 0, st: 'wait', delay: 0.2 + Math.random() * 2.4, home: -1, node: -1, tgt: null, prowl, think: Math.random() * 0.3, loop: 0, wait: 0, wander: null });
    }
  }

  // the houses round a point (within pad m of its walls)
  nearHouse(x, z, pad) {
    const list = this.hb.get(Math.floor(x / 100) * 1000 + Math.floor(z / 100));
    return !!list && list.some(h => x > h.x0 - pad && x < h.x1 + pad && z > h.z0 - pad && z < h.z1 + pad);
  }
  housesNear(x, z) { return this.hb.get(Math.floor(x / 100) * 1000 + Math.floor(z / 100)) || []; }
  nodePos(h, i) { const n = HOUSE_NAV.nodes[i]; return { x: hx(h, n[0], n[1]), z: hz(h, n[0], n[1]), f: n[2] }; }
  houseOf(id) { return this.plan.houses.find(h => h.id === id) || null; }

  // where a player is: { h, floor } in a house, or null outside
  where(p) { return houseAt(this.plan, p.x, p.z, p.y); }

  // outside: the next point to run for on the way to (gx, gz), round any house in the way (its corners, 1.4 m off)
  steer(m, gx, gz) {
    const E = 1.4;
    let best = null;
    for (const h of [...this.housesNear(m.x, m.z), ...this.housesNear((m.x + gx) / 2, (m.z + gz) / 2)]) {
      const b = { x0: h.x0 - E, z0: h.z0 - E, x1: h.x1 + E, z1: h.z1 + E };
      if (!segBox(m.x, m.z, gx, gz, b)) continue;
      const d = Math.hypot(m.x - (b.x0 + b.x1) / 2, m.z - (b.z0 + b.z1) / 2);
      if (!best || d < best.d) best = { d, b };
    }
    if (!best) return { x: gx, z: gz };
    const b = best.b, inset = { x0: b.x0 + 0.05, z0: b.z0 + 0.05, x1: b.x1 - 0.05, z1: b.z1 - 0.05 };
    let pick = null;
    for (const [cx, cz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) {
      if (segBox(m.x, m.z, cx, cz, inset)) continue;
      const c = Math.hypot(cx - m.x, cz - m.z) + Math.hypot(gx - cx, gz - cz);
      if (!pick || c < pick.c) pick = { c, x: cx, z: cz };
    }
    // (on the box's edge already, round the corner: the nearest corner along it)
    if (!pick) for (const [cx, cz] of [[b.x0, b.z0], [b.x1, b.z0], [b.x0, b.z1], [b.x1, b.z1]]) { const c = Math.hypot(cx - m.x, cz - m.z) + Math.hypot(gx - cx, gz - cz); if (!pick || c < pick.c) pick = { c, x: cx, z: cz }; }
    return pick;
  }

  // move straight towards (x, z) at speed v; true when there
  moveTo(m, x, z, v, dt, inside) {
    const dx = x - m.x, dz = z - m.z, d = Math.hypot(dx, dz);
    if (d < 0.05) return true;
    const s = Math.min(d, v * dt);
    m.x += dx / d * s; m.z += dz / d * s;
    m.yaw = Math.atan2(-dx, -dz);
    // on the ground (outside they leap fences: they stand on whatever is less than 1.3 m up)
    m.y = this.S.world.groundAt(m.x, m.z, 0.25, m.y, inside ? 0.6 : 1.3);
    return s >= d - 1e-6;
  }

  // a front door in the way: open if it is shut, broken in if it is locked (GH_MON.bash s); true once it is open
  door(i) {
    const S = this.S, d = S.world.doors[i];
    if (!d || d.open) return true;
    if (!d.locked) { S.doorAt[i] = 0; S.toggleDoor(i, true, null); return true; }
    const now = S.timer, b = this.bash.get(i) || { t0: now, last: -9 };
    this.bash.set(i, b);
    if (now - b.last >= 0.75) { b.last = now; S.broadcast({ t: 'doorKick', i, swing: 1 }); }
    if (now - b.t0 >= GH_MON.bash) { this.bash.delete(i); S.ghLock(i, false, null); S.doorAt[i] = 0; S.toggleDoor(i, true, null); return true; }
    return false;
  }

  step(m, dt) {
    const S = this.S;
    if (m.st === 'gone') return;
    if (m.st === 'wait') { m.delay -= dt; if (m.delay <= 0) m.st = 'fall'; return; }
    if (m.st === 'fall') {
      m.vy -= GH_MON.gravity * dt; m.y += m.vy * dt;
      const g = this.plan.heightAt(m.x, m.z);
      if (m.y <= g) { m.y = g; m.vy = 0; m.st = 'go'; }
      return;
    }
    if (this.ph !== 'night') return;        // (vanishing: they stand still and fade)
    // who to go for: the nearest player who isn't in a closet (looked at again now and then)
    m.think -= dt;
    if (m.think <= 0) {
      m.think = 0.3;
      let best = null;
      for (const p of S.humans()) {
        if (!p.alive || p.escaped || p.hide != null) continue;
        const d = Math.hypot(p.x - m.x, p.z - m.z) + Math.abs(p.y - m.y) * 2;
        // (the ones that came down by a house where someone hides stay and walk its halls, unless someone is close)
        if (m.prowl != null && d > 30) continue;
        if (!best || d < best.d) best = { d, p };
      }
      m.tgt = best ? best.p.id : null;
    }
    const p = m.tgt && S.players.get(m.tgt);
    if (p && p.alive && !p.escaped && p.hide == null) this.hunt(m, p, dt);
    else this.prowl(m, dt);
    // anyone it touches (in the same place: both outside, or both in the same house)
    for (const q of S.humans()) {
      if (!q.alive || q.escaped || q.hide != null) continue;
      if (Math.hypot(q.x - m.x, q.z - m.z) > GH_MON.reach || Math.abs(q.y - m.y) > 1.6) continue;
      const w = this.where(q);
      if ((w ? w.h.id : -1) !== m.home) continue;
      S.ghCatch(m, q);
    }
  }

  // go after a player: outside straight for them (round the houses); into their house through its front door, then
  // along the halls and stairs to them
  hunt(m, p, dt) {
    const w = this.where(p), tid = w ? w.h.id : -1, v = this.lv.speed;
    if (m.home >= 0 && m.home !== tid) return this.leave(m, dt, v);
    if (m.home < 0) {
      if (tid < 0) { const s = this.steer(m, p.x, p.z); this.moveTo(m, s.x, s.z, v, dt, false); return; }
      return this.enter(m, w.h, dt, v);
    }
    // in the same house: along the walks to the place nearest them, then straight at them
    const h = w.h, goal = this.nearestNode(h, p.x, p.z, w.floor);
    if (m.node === goal || (Math.hypot(p.x - m.x, p.z - m.z) < 2.2 && Math.abs(p.y - m.y) < 0.8)) { this.moveTo(m, p.x, p.z, Math.min(v, GH_MON.inside), dt, true); return; }
    this.walkTo(m, h, goal, Math.min(v, GH_MON.inside), dt);
  }

  // in through a house's front door: to its doorstep (outside), the door, then in
  enter(m, h, dt, v) {
    const out = this.nodePos(h, 0);
    const s = Math.hypot(out.x - m.x, out.z - m.z) > 0.6 ? this.steer(m, out.x, out.z) : out;
    if (!this.moveTo(m, s.x, s.z, v, dt, false) || s !== out && Math.hypot(out.x - m.x, out.z - m.z) > 0.6) return;
    if (!this.door(this.doorOf.get(h.id))) return;
    m.home = h.id; m.node = 0;
  }
  // out of the house it is in (by the front door)
  leave(m, dt, v) {
    const h = this.houseOf(m.home);
    if (!h) { m.home = -1; return; }
    if (m.node === 0) { m.home = -1; m.node = -1; return; }
    if (m.node === 1 && !this.door(this.doorOf.get(h.id))) return;
    this.walkTo(m, h, 0, Math.min(v, GH_MON.inside), dt);
  }
  // one walk along the house's places towards node `goal`
  walkTo(m, h, goal, v, dt) {
    if (m.node === goal) return true;
    const nx = NEXT[m.node][goal];
    if (nx < 0) return true;
    if (m.node === 0 && nx === 1 && !this.door(this.doorOf.get(h.id))) return false;
    const P = this.nodePos(h, nx);
    if (this.moveTo(m, P.x, P.z, v, dt, true)) m.node = nx;
    return m.node === goal;
  }
  nearestNode(h, x, z, floor) {
    let best = -1, bd = Infinity;
    HOUSE_NAV.nodes.forEach((n, i) => {
      if (i === 0 || Math.abs(n[2] - floor) > 0.5) return;
      const d = Math.hypot(hx(h, n[0], n[1]) - x, hz(h, n[0], n[1]) - z);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  // nobody to go for: walk the halls of a house where someone hides, to and fro past the closet (its red eyes in the gap),
  // or wander about near the others
  prowl(m, dt) {
    const S = this.S;
    let house = m.prowl != null ? this.houseOf(m.prowl) : null;
    // (the closets of that house that someone is in)
    const occupied = house ? [0, 1].filter(fl => S.world.doors.some((d, i) => d.role === 'closet' && d.house === house.id && d.floor === fl && S.ghSt.hide.has(i))) : [];
    if (house && !occupied.length) { m.prowl = null; house = null; }
    if (!house && m.home < 0 && S.ghSt.hide.size && m.id % 3 !== 2) {
      // (pick a house where someone is hiding)
      const ids = [...new Set([...S.ghSt.hide.keys()].map(i => S.world.doors[i].house))];
      m.prowl = ids[m.id % ids.length]; house = this.houseOf(m.prowl);
    }
    if (house) {
      if (m.home !== house.id) { if (m.home >= 0) return this.leave(m, dt, GH_MON.inside); return this.enter(m, house, dt, this.lv.speed * 0.6); }
      const fl = occupied[m.id % occupied.length], loop = HOUSE_NAV.loops[fl];
      if (m.wait > 0) { m.wait -= dt; return; }
      if (this.walkTo(m, house, loop[m.loop % loop.length], GH_MON.prowl, dt)) {
        m.wait = m.node === HOUSE_NAV.closetFront[fl] ? 1 + Math.random() * 2 : 0.3 + Math.random();
        m.loop = (m.loop + 1 + (Math.random() < 0.3 ? 1 : 0)) % loop.length;
      }
      return;
    }
    if (m.home >= 0) return this.leave(m, dt, GH_MON.inside);
    if (!m.wander || Math.hypot(m.wander.x - m.x, m.wander.z - m.z) < 1) {
      const live = S.humans().filter(p => p.alive && !p.escaped);
      const c = live.length ? live[m.id % live.length] : m;
      const a = Math.random() * Math.PI * 2, d = 10 + Math.random() * 40;
      m.wander = { x: Math.max(6, Math.min(GH.W - 6, c.x + Math.cos(a) * d)), z: Math.max(6, Math.min(GH.D - 6, c.z + Math.sin(a) * d)) };
    }
    const s = this.steer(m, m.wander.x, m.wander.z);
    this.moveTo(m, s.x, s.z, GH_MON.prowl * 1.4, dt, false);
  }

  // ---------- morning ----------
  // the sun is back: whoever was caught in the night comes back where they fell (or, joined in the dark, by a teammate)
  morning() {
    const S = this.S;
    for (const p of S.humans()) {
      if (!p.ghWait || p.escaped) continue;
      const at = p.ghWait === 'late' ? S.ghMateSpot(p) : p.ghBack;
      p.ghWait = null; p.respawning = false;
      if (at) S.ghRespawn(p, at); else S.brSpawn(p);
    }
  }
}

// does the segment (ax, az) → (bx, bz) pass through the box?
function segBox(ax, az, bx, bz, b) {
  let t0 = 0, t1 = 1;
  const dx = bx - ax, dz = bz - az;
  for (const [p, d, lo, hi] of [[ax, dx, b.x0, b.x1], [az, dz, b.z0, b.z1]]) {
    if (Math.abs(d) < 1e-9) { if (p <= lo || p >= hi) return false; continue; }
    let u0 = (lo - p) / d, u1 = (hi - p) / d;
    if (u0 > u1) [u0, u1] = [u1, u0];
    t0 = Math.max(t0, u0); t1 = Math.min(t1, u1);
    if (t0 >= t1) return false;
  }
  return true;
}
