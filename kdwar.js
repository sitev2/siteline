// Kingdoms: war (stage 4, v8.0) — added onto KingdomHost (kdhost.js: Object.assign(KingdomHost.prototype, WAR)), so the host
// file stays readable. Runs on the host's browser and the home server.
// - Fighting: a troop attacks a target (a troop, a building or a castle): walks up to its range, then hits every `rate` s
//   (kdunits.js hitDamage: attack × the counter, less armour; buildings and castles take × `bld`). Archers, crossbowmen,
//   catapults, trebuchets, warships, towers and castles shoot (the screens get the shot to draw: `shots`). Catapults and
//   trebuchets hit everything round where the stone lands.
// - On their own: idle soldiers go for enemies who come within sight (and give up 28 m from their spot); someone hit hits
//   back; siege engines and warships shoot whatever is in range; towers and castles shoot the nearest enemy.
// - The player commands the fights: {t:'kdCmd', k:'attack', ids, unit | b | castle}. Marching soldiers whose way is shut by
//   someone's walls, gates or buildings break through them (NavGrid's breach flow: through them at a cost).
// - Ships: transport boats carry 10 troops ('board': troops walk to it and get on; 'unload': it sails to the shore and puts
//   them off), warships shoot. They sail on their own grid (this.sea).
// - Research at the castle ({t:'kdResearch', id}); upgrades to tier 2 / 3 need Masonry / Architecture.
// - A castle at 0 health: that kingdom is out: its troops fall and its buildings collapse. Its player can ask to join a
//   kingdom still standing ({t:'kdAsk', n}); its player answers ({t:'kdAnswer', from, yes}); then both rule it together.
import { KD_SIZE, KD_CELL } from './kdmap.js';
import { KD_UNITS, KD_UNIT_IDS, ST, hitDamage, isShip, isSiege, formation } from './kdunits.js';
import { KD_BUILD, RESEARCH, GOLD_FOR, RES, solidRect, canAfford, pay, besideSpot, costOf } from './kdbuild.js';

export const WAR = {
  leash: 28,            // m an idle soldier chases someone from its spot
  scan: 0.5,            // s between idle troops looking round for enemies
  castleRange: 26, castleShot: 18, castleRate: 1.2,
  castleR: 13.5,        // m: a castle's walls from its middle (for reaching it: just past the ground it blocks)
  plate: 2,             // plate armour's extra armour
  fletch: 3,            // fletching: + range (and +2 attack)
  askTime: 60,          // s a request to join waits for an answer
};
export const SHOT = { arrow: 0, bolt: 1, stone: 2, rock: 3, tower: 4 };

const role = (u) => KD_UNITS[u.type].role;
const fighter = (u) => role(u) !== 'work' && KD_UNITS[u.type].atk > 0;
const radiusOf = (u) => (isShip(u.type) ? 2.4 : isSiege(u.type) ? 1.3 : 0.45);

export const WAR_METHODS = {
  // ---------- looking things up ----------
  // all troops on the map in 16 m squares (rebuilt every step), for finding enemies nearby
  buildGrid() {
    const G = new Map();
    for (const u of this.units.values()) {
      if (u.st === ST.dead || u.aboard) continue;
      const key = Math.floor(u.x / 16) * 64 + Math.floor(u.z / 16);
      let l = G.get(key);
      if (!l) G.set(key, l = []);
      l.push(u);
    }
    this.grid = G;
  },
  // the nearest enemy troop within r of (x, z) (filter: which kinds count)
  nearestEnemy(x, z, k, r, filter = null) {
    const G = this.grid, r2 = r * r;
    let best = null, bd = r2;
    const i0 = Math.floor((x - r) / 16), i1 = Math.floor((x + r) / 16), j0 = Math.floor((z - r) / 16), j1 = Math.floor((z + r) / 16);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const l = G && G.get(i * 64 + j);
      if (!l) continue;
      for (const v of l) {
        if (v.k === k || this.friends(k, v.k)) continue;
        const d = (v.x - x) ** 2 + (v.z - z) ** 2;
        if (d < bd && (!filter || filter(v))) { bd = d; best = v; }
      }
    }
    return best;
  },
  // the nearest enemy building (or castle) within r: { b } or { castle }
  nearestEnemyBuilding(x, z, k, r) {
    let best = null, bd = r;
    for (const b of this.buildings.values()) {
      if (b.k === k || this.friends(k, b.k)) continue;
      const d = this.rectDist(b, x, z);
      if (d < bd) { bd = d; best = { b }; }
    }
    for (const c of this.kings) {
      if (c.i === k || c.out) continue;
      const d = Math.hypot(c.x - x, c.z - z) - WAR.castleR;
      if (d < bd) { bd = d; best = { castle: c }; }
    }
    return best;
  },
  // two kingdoms on the same side? (only when someone joined: one rules both — never between kingdoms otherwise)
  friends() { return false; },
  rectDist(b, x, z) {
    const r = solidRect(b.type, b.x, b.z, b.rot);
    return Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));
  },
  // a troop's target (or null if it is gone): { kind, obj, x, z, dist (to its edge) }
  targetOf(u) {
    const t = u.tgt;
    if (!t) return null;
    if (t.u != null) {
      const v = this.units.get(t.u);
      if (!v || v.st === ST.dead || v.aboard) return null;
      return { kind: 'u', obj: v, x: v.x, z: v.z, dist: Math.hypot(v.x - u.x, v.z - u.z) - radiusOf(v) };
    }
    if (t.b != null) {
      const b = this.buildings.get(t.b);
      if (!b) return null;
      return { kind: 'b', obj: b, x: b.x, z: b.z, dist: this.rectDist(b, u.x, u.z) };
    }
    if (t.c != null) {
      const c = this.kings[t.c];
      if (!c || c.out) return null;
      return { kind: 'c', obj: c, x: c.x, z: c.z, dist: Math.hypot(c.x - u.x, c.z - u.z) - WAR.castleR };
    }
    return null;
  },
  rangeOf(u) {
    const T = KD_UNITS[u.type], k = this.kings[u.k];
    return T.range + (k && k.tech.has('fletching') && (T.role === 'ranged' || u.type === 'warship') ? WAR.fletch : 0);
  },
  boostOf(k, type, def = false) {
    const K = this.kings[k];
    if (!K) return 0;
    const T = KD_UNITS[type];
    if (T.role === 'siege' || T.role === 'ship') return 0;
    let b = K.boost || 0;
    if (def && K.tech.has('plate') && T.role !== 'work') b += WAR.plate;
    if (!def && K.tech.has('fletching') && T.role === 'ranged') b += 2;
    return b;
  },

  // ---------- orders ----------
  // attack: m.unit (a troop id), m.b (a building id) or m.castle (a kingdom index)
  attackOrder(k, list, m) {
    let tgt = null;
    if (m.unit != null) { const v = this.units.get(m.unit | 0); if (v && v.k !== k.i && v.st !== ST.dead) tgt = { u: v.id }; }
    else if (m.b != null) { const b = this.buildings.get(m.b | 0); if (b && b.k !== k.i) tgt = { b: b.id }; }
    else if (m.castle != null) { const c = this.kings[m.castle | 0]; if (c && c.i !== k.i && !c.out) tgt = { c: c.i }; }
    if (!tgt) return false;
    let n = 0;
    for (const u of list) {
      if (!fighter(u) && role(u) !== 'work') continue;
      if (KD_UNITS[u.type].onlyBld && tgt.u != null) continue;
      if (role(u) === 'ship' && !KD_UNITS[u.type].atk) continue;
      this.dropJob(u);
      this.setAttack(u, tgt, false);
      n++;
    }
    return n > 0;
  },
  setAttack(u, tgt, auto, back = null) {
    u.task = 'attack'; u.tgt = tgt; u.auto = auto; u.af = null; u.st = ST.attack; u.cd = Math.min(u.cd || 0, 0.4);
    u.back = back;                     // what to go back to after (a march that ran into a wall)
    if (!auto) { u.ax = u.x; u.az = u.z; u.hold = this.clock + 25; }
    u.wbest = Infinity; u.wstuck = 0;
  },
  // a place a boat can lie (`dock`, on the water) with dry land right by it (`land`), nearest to (x, z): only water the
  // boat can sail to (sf: the sea's flow field to the boat). skip: water cells already taken by other boats in the same order.
  // tf (the walking field of the troops who are to get on, from (x, z)): only land they can walk to, and the shortest WALK
  // decides, not the straight line. On Seven Isles the nearest shore can be across the water: the troops walked right
  // round the bay for it and gave up on the way
  dockNear(x, z, sf, k, tf = null, max = 90, skip = null) {
    const nav = this.nav, sea = this.sea;
    if (tf) {
      const N = sea.N, ci = Math.floor(x / KD_CELL), cj = Math.floor(z / KD_CELL), R = Math.ceil(max / KD_CELL), LAND = 9;
      let best = null, bw = Infinity;
      // ring by ring; no walk is shorter than the straight line, so stop once a ring can't hold a shorter one
      for (let r = 0; r <= R && r * KD_CELL - LAND * 1.5 - KD_CELL * 2 < bw; r++) {
        for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i += j === cj - r || j === cj + r ? 1 : Math.max(1, r * 2)) {
          if (i < 0 || j < 0 || i >= N || j >= N) continue;
          const c = j * N + i;
          if (!sea.freeCell(c) || sf.dist[c] >= 1e9 || (skip && skip.has(c))) continue;
          const p = sea.centre(c);
          if (Math.hypot(p.x - x, p.z - z) > max) continue;
          const q = nav.nearestFree(p.x, p.z, LAND, null, k);
          if (!q || !nav.reach(tf, q.x, q.z)) continue;
          const w = nav.left(tf, q.x, q.z) + Math.hypot(q.x - p.x, q.z - p.z) * 0.1;
          if (w < bw) { bw = w; best = { x: p.x, z: p.z, cell: c, lx: q.x, lz: q.z }; }
        }
      }
      return best;
    }
    const d = this.sea.nearestWhere(x, z, max, (c, p) => {
      if (sf.dist[c] >= 1e9 || (skip && skip.has(c))) return null;
      return nav.nearestFree(p.x, p.z, 9, null, k);
    });
    return d ? { x: d.x, z: d.z, cell: d.cell, lx: d.v.x, lz: d.v.z } : null;
  },
  // board: the boat sails to the shore nearest the troops (water it can reach, land they can walk to) and anchors there;
  // they walk to that spot on the shore and get on when the boat is there (or as soon as they are right by it)
  boardOrder(k, list, m) {
    const ship = this.units.get(m.ship | 0);
    if (!ship || ship.k !== k.i || ship.type !== 'boat' || ship.st === ST.dead) return false;
    let land = list.filter(u => !isShip(u.type) && !u.aboard);
    if (!land.length) return false;
    const room = KD_UNITS.boat.carry - (ship.cargo || []).length;
    if (room <= 0) { this.event({ k: 'full', n: k.i, u: ship.id }); return true; }
    // the troop nearest the middle of the group: the others must be able to walk to where it can
    let cx = 0, cz = 0;
    for (const u of land) { cx += u.x; cz += u.z; }
    cx /= land.length; cz /= land.length;
    const lead = land.reduce((a, u) => (Math.hypot(u.x - cx, u.z - cz) < Math.hypot(a.x - cx, a.z - cz) ? u : a));
    const tf = this.nav.flow(lead.x, lead.z, k.i);
    if (!tf) return false;
    land = land.filter(u => this.nav.reach(tf, u.x, u.z));
    // already lying right by them: get on where it is
    const sf = this.sea.flow(ship.x, ship.z);
    if (!sf) return false;
    const dock = this.dockNear(lead.x, lead.z, sf, k.i, tf);
    if (!dock) { this.event({ k: 'boatfar', n: k.i, u: ship.id }); return true; }
    if (Math.hypot(dock.x - ship.x, dock.z - ship.z) > 4 || ship.task === 'sail') this.shipTo(ship, dock.x, dock.z, 'dock');
    ship.dock = dock;
    // the nearest ones first (a full boat leaves the rest on the shore)
    land.sort((a, b) => Math.hypot(a.x - dock.lx, a.z - dock.lz) - Math.hypot(b.x - dock.lx, b.z - dock.lz));
    for (const u of land) {
      this.dropJob(u);
      u.task = 'board'; u.ship = ship.id; u.st = ST.march; u.wf = null; u.wbest = Infinity; u.wstuck = 0; u.tgt = null; u.back = null;
      u.hold = this.clock + 30; u.boardBy = this.clock + 150;
    }
    return true;
  },
  // unload: a transport sails to the shore by (x, z) and puts its troops off there (no x, z: the shore nearest it)
  unloadOrder(k, ships, m) {
    const here = !Number.isFinite(m.x) || !Number.isFinite(m.z);
    let n = 0;
    const taken = new Set();
    for (const s of ships) {
      if (s.type !== 'boat') continue;
      const sf = this.sea.flow(s.x, s.z);
      if (!sf) continue;
      const x = here ? s.x : m.x, z = here ? s.z : m.z;
      const dock = this.dockNear(x, z, sf, k.i, null, here ? 120 : 60, taken);
      if (!dock) { this.event({ k: 'noland', n: k.i, u: s.id }); continue; }
      // boats in the same order lie a little apart
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) taken.add(dock.cell + dj * this.sea.N + di);
      if (!this.shipTo(s, dock.x, dock.z, 'unload')) continue;
      s.land = here ? { x: dock.lx, z: dock.lz } : { x: m.x, z: m.z };
      n++;
    }
    return n > 0;
  },
  shipTo(s, x, z, why = 'sail') {
    const f = this.sea.flow(x, z, s.k);
    if (!f || !this.sea.reach(f, s.x, s.z)) return false;
    s.task = 'sail'; s.field = f; s.gx = f.x; s.gz = f.z; s.why = why; s.st = ST.sail; s.best = Infinity; s.stuck = 0; s.tgt = null; s.retry = 0;
    // a new order for the boat: troops walking to it for an earlier one stop waiting for it there
    if (why !== 'dock') s.dock = null;
    if (why !== 'unload') s.land = null;
    return true;
  },
  // a group order for ships (move: sail there)
  shipMove(ships, x, z) {
    let n = 0;
    ships.forEach((s, i) => {
      const a = (i / Math.max(1, ships.length)) * Math.PI * 2, r = ships.length > 1 ? 4 + ships.length * 0.6 : 0;
      if (this.shipTo(s, x + Math.cos(a) * r, z + Math.sin(a) * r)) n++;
    });
    return n > 0;
  },

  // ---------- every step ----------
  stepWar(dt) {
    this.buildGrid();
    // towers and castles shoot the nearest enemy in range
    for (const c of this.kings) {
      if (c.out) continue;
      c.cd = (c.cd || 0) - dt;
      if (c.cd > 0) continue;
      const r = WAR.castleRange + (c.tech.has('fletching') ? WAR.fletch : 0) + WAR.castleR;
      const v = this.nearestEnemy(c.x, c.z, c.i, r);
      if (!v) continue;
      c.cd = WAR.castleRate;
      this.shoot(SHOT.tower, c.x, c.z, v.x, v.z);
      this.hurt(v, WAR.castleShot * 10 / (10 + KD_UNITS[v.type].arm + this.boostOf(v.k, v.type, true)), { k: c.i, castle: true });
    }
    for (const b of this.buildings.values()) {
      if (b.type !== 'tower' || b.tier < 1) continue;
      const B = KD_BUILD.tower, K = this.kings[b.k];
      b.cd = (b.cd || 0) - dt;
      if (b.cd > 0 || K.out) continue;
      const r = B.range[b.tier - 1] + (K.tech.has('fletching') ? WAR.fletch : 0);
      const v = this.nearestEnemy(b.x, b.z, b.k, r);
      if (!v) continue;
      b.cd = B.rate;
      this.shoot(SHOT.tower, b.x, b.z, v.x, v.z);
      this.hurt(v, B.shot[b.tier - 1] * 10 / (10 + KD_UNITS[v.type].arm + this.boostOf(v.k, v.type, true)), { k: b.k });
    }
    // research
    for (const k of this.kings) {
      if (k.out || !k.rs) continue;
      k.rs.left -= dt;
      if (k.rs.left <= 0) {
        k.tech.add(k.rs.id);
        this.event({ k: 'researched', n: k.i, id: k.rs.id });
        this.earn(k, 'gold', GOLD_FOR.research);
        k.rs = null;
        this.sendState();
      }
    }
    // join requests that nobody answered
    for (const [from, a] of this.asks) if (this.clock > a.until) this.asks.delete(from);
  },
  // an idle troop looks round: enemies near → go for them (soldiers), shoot (siege engines, warships)
  lookRound(u) {
    if ((u.scanT = (u.scanT || 0) - 0.1) > 0) return false;
    u.scanT = WAR.scan + (u.id % 5) * 0.03;
    const T = KD_UNITS[u.type];
    if (!T.atk || role(u) === 'work') return false;
    if (role(u) === 'siege' || role(u) === 'ship') {
      // they hold their place: shoot whatever is in range
      const r = this.rangeOf(u);
      if (!T.onlyBld) { const v = this.nearestEnemy(u.x, u.z, u.k, r, (v) => !T.min || Math.hypot(v.x - u.x, v.z - u.z) >= T.min); if (v) { this.setAttack(u, { u: v.id }, true); u.stay = true; return true; } }
      const b = this.nearestEnemyBuilding(u.x, u.z, u.k, T.onlyBld ? 6 : r);
      if (b) { this.setAttack(u, b.b ? { b: b.b.id } : { c: b.castle.i }, true); u.stay = !T.onlyBld; return true; }
      return false;
    }
    const v = this.nearestEnemy(u.x, u.z, u.k, T.sight);
    if (v) { this.setAttack(u, { u: v.id }, true); u.stay = false; return true; }
    return false;
  },
  // one step of a troop with a target
  stepAttack(u, dt) {
    const T = KD_UNITS[u.type], t = this.targetOf(u);
    if (!t) { this.afterFight(u); return; }
    // auto fights: don't chase too far from home
    if (u.auto && Math.hypot(u.x - u.ax, u.z - u.az) > WAR.leash && !u.stay) { this.afterFight(u); return; }
    const range = this.rangeOf(u);
    u.cd = (u.cd || 0) - dt;
    if (t.dist <= range + 0.15 && (!T.min || t.dist >= T.min)) {
      // in range: face it and hit when ready
      const want = Math.atan2(t.x - u.x, t.z - u.z);
      let d = (want - u.h) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
      u.h += Math.max(-10 * dt, Math.min(10 * dt, d));
      u.st = ST.fight;
      if (u.cd <= 0) { u.cd = T.rate * (0.92 + this.rand() * 0.16); this.strike(u, t); }
      return;
    }
    if (u.stay) {
      // siege engines and warships left alone: only what comes into range
      if (u.auto) { this.afterFight(u); return; }
    }
    // too close for a catapult: step back
    if (T.min && t.dist < T.min) { this.stepToward(u, u.x - (t.x - u.x), u.z - (t.z - u.z), dt, 1); u.st = ST.attack; return; }
    u.st = ST.attack;
    if (isShip(u.type)) {
      // sail towards it (as close as the water goes)
      if (!u.af || Math.hypot((u.afx ?? 0) - t.x, (u.afz ?? 0) - t.z) > 4) { u.af = this.sea.flow(t.x, t.z, u.k); u.afx = t.x; u.afz = t.z; }
      const n = u.af ? this.sea.ahead(u.af, u.x, u.z) : null;
      // no way there, or as near as the water goes and still out of range: give up (it can't reach it from the sea)
      if (!n || !this.sea.reach(u.af, u.x, u.z) || (Math.hypot(u.af.x - u.x, u.af.z - u.z) < 2.5 && t.dist > range + 0.15)) {
        if (!u.auto) this.event({ k: 'noreach', n: u.k, u: u.id });
        this.afterFight(u); return;
      }
      this.sailStep(u, n.x, n.z, dt, Math.hypot(u.af.x - u.x, u.af.z - u.z));
      return;
    }
    // walk up to it: a building or castle — to the nearest open spot beside it; a troop — to it
    let gx = t.x, gz = t.z;
    if (t.kind === 'b') { const s = besideSpot(this.nav, t.obj.type, t.obj.x, t.obj.z, t.obj.rot, u.x, u.z, u.k); if (s) { gx = s.x; gz = s.z; } }
    if (t.kind === 'c') {
      // a spot right under the castle's walls on this side (or, when that one doesn't reach, further round: u.side)
      const a = Math.atan2(u.z - t.z, u.x - t.x) + (u.side ? ((u.side + 1) >> 1) * 0.45 * (u.side & 1 ? 1 : -1) : 0);
      if (!u.cspot || u.cspot.side !== (u.side || 0)) { const p = this.nav.nearestFree(t.x + Math.cos(a) * 14.4, t.z + Math.sin(a) * 14.4, 4, null, u.k); u.cspot = p ? { x: p.x, z: p.z, side: u.side || 0 } : { x: t.x + Math.cos(a) * 14.4, z: t.z + Math.sin(a) * 14.4, side: u.side || 0, bad: true }; }
      gx = u.cspot.x; gz = u.cspot.z;
      if (u.cspot.bad) { u.side = (u.side || 0) + 1; u.cspot = null; if (u.side > 14) { if (u.auto) this.afterFight(u); u.side = 0; } return; }
    }
    const w = this.walk(u, gx, gz, dt, 0.4, true);
    if (w === 'wall') return;                  // (it turned to a wall in the way: walk() set that as the target)
    if (w === 'fail' || (w === 'here' && t.dist > range + 0.15)) {
      // can't get to it from here: try further round; soldiers that went by themselves give up after a while
      u.side = (u.side || 0) + 1; u.cspot = null; u.wf = null; u.wbest = Infinity;
      if (u.side > 14) { u.side = 0; if (u.auto) this.afterFight(u); }
    }
  },
  // after a fight (target gone or too far): back to what it was doing (a march), else home to its spot
  afterFight(u) {
    const back = u.back;
    u.tgt = null; u.auto = false; u.stay = false; u.back = null;
    if (back) { u.task = 'march'; u.gx = back.gx; u.gz = back.gz; u.field = back.field; u.st = ST.march; u.best = Infinity; u.stuck = 0; return; }
    if (isShip(u.type)) { u.task = 'guard'; u.st = ST.idle; u.wait = 1; return; }
    if (Math.hypot(u.x - u.ax, u.z - u.az) > 3 && !isSiege(u.type)) {
      const f = this.nav.flow(u.ax, u.az, u.k);
      if (f && this.nav.reach(f, u.x, u.z)) { u.task = 'march'; u.field = f; u.gx = u.ax; u.gz = u.az; u.st = ST.march; u.best = Infinity; u.stuck = 0; return; }
    }
    this.guard(u, u.x, u.z);
  },
  // a hit: melee or a shot (shots also go to the screens to draw)
  strike(u, t) {
    const T = KD_UNITS[u.type];
    const shot = u.type === 'archer' || u.type === 'warship' ? SHOT.arrow : u.type === 'crossbowman' ? SHOT.bolt : u.type === 'catapult' ? SHOT.stone : u.type === 'trebuchet' ? SHOT.rock : -1;
    if (shot >= 0) this.shoot(shot, u.x, u.z, t.x, t.z);
    if (T.splash) {
      // a stone: everyone and everything round where it lands
      const R = T.splash;
      for (const v of [...this.units.values()]) {
        if (v.st === ST.dead || v.aboard || v.k === u.k || Math.hypot(v.x - t.x, v.z - t.z) > R) continue;
        this.hurt(v, hitDamage(u.type, v.type, this.boostOf(u.k, u.type), this.boostOf(v.k, v.type, true)) * (v === t.obj ? 1 : 0.6), u);
      }
      for (const b of [...this.buildings.values()]) if (b.k !== u.k && this.rectDist(b, t.x, t.z) < R) this.hurtBuilding(b, (T.atk + this.boostOf(u.k, u.type)) * T.bld, u);
      for (const c of this.kings) if (c.i !== u.k && !c.out && Math.hypot(c.x - t.x, c.z - t.z) < WAR.castleR + R) this.hurtCastle(c, (T.atk) * T.bld, u);
      return;
    }
    if (t.kind === 'u') this.hurt(t.obj, hitDamage(u.type, t.obj.type, this.boostOf(u.k, u.type), this.boostOf(t.obj.k, t.obj.type, true)), u);
    else if (t.kind === 'b') this.hurtBuilding(t.obj, (T.atk + this.boostOf(u.k, u.type)) * T.bld, u);
    else this.hurtCastle(t.obj, (T.atk + this.boostOf(u.k, u.type)) * T.bld, u);
  },
  shoot(kind, fx, fz, tx, tz) { this.shots.push(kind, Math.round(fx * 10), Math.round(fz * 10), Math.round(tx * 10), Math.round(tz * 10)); },
  // damage to a troop (by: the troop that did it, or { k } for a tower / castle)
  hurt(v, dmg, by) {
    if (v.st === ST.dead || !(dmg > 0)) return;
    v.hp -= dmg * (0.9 + this.rand() * 0.2);
    if (v.hp <= 0) { this.kill(v, by); return; }
    // hit back: idle soldiers (and workers hit up close) turn on whoever hit them
    if (by && by.id != null && by.st !== ST.dead && v.task !== 'attack' && v.task !== 'march' && !v.aboard) {
      const T = KD_UNITS[v.type];
      const close = Math.hypot(by.x - v.x, by.z - v.z) < 3;
      if (T.atk && (T.role !== 'work' || close) && !(T.onlyBld)) { this.dropJob(v); this.setAttack(v, { u: by.id }, true); }
    }
  },
  kill(v, by) {
    v.hp = 0; v.st = ST.dead;
    this.dropJob(v);
    const K = this.kings[v.k];
    if (K) K.lost = (K.lost || 0) + 1;
    if (by && by.k != null) {
      const A = this.kings[by.k];
      if (A && A.i !== v.k) {
        A.kills = (A.kills || 0) + 1;
        if (by.id != null) by.kills = (by.kills || 0) + 1;
        const c = KD_UNITS[v.type].cost;
        this.earn(A, 'gold', GOLD_FOR.kill + RES.reduce((s, r) => s + (c[r] || 0), 0) * GOLD_FOR.killShare);
      }
    }
    // a boat that sinks takes its troops with it
    if (v.cargo) for (const id of v.cargo) { const c = this.units.get(id); if (c && c.st !== ST.dead) { c.aboard = null; this.kill(c, by); } }
    if (v.aboard) { const s = this.units.get(v.aboard); if (s && s.cargo) s.cargo = s.cargo.filter(i => i !== v.id); }
    this.units.delete(v.id);
    this.dels.push([v.id, 1]);
  },
  hurtBuilding(b, dmg, by) {
    if (!(dmg > 0) || !this.buildings.has(b.id)) return;
    b.hp -= dmg;
    if (b.hp > 0) return;
    const A = by && this.kings[by.k];
    if (A && A.i !== b.k) {
      A.wrecked = (A.wrecked || 0) + 1;
      const c = costOf(b.type, 1);
      this.earn(A, 'gold', RES.reduce((s, r) => s + (c[r] || 0), 0) * GOLD_FOR.wreck);
    }
    this.event({ k: 'wrecked', n: b.k, b: b.id, type: b.type, by: A ? A.i : -1, x: Math.round(b.x), z: Math.round(b.z) });
    this.removeBuilding(b, false);
  },
  hurtCastle(c, dmg, by) {
    if (c.out || !(dmg > 0)) return;
    this.damage(c.i, dmg, by && by.k != null ? by.k : -1);
  },
  // a kingdom whose castle fell: its troops fall where they stand, its buildings collapse
  fall(k) {
    for (const u of [...this.units.values()]) if (u.k === k.i && u.st !== ST.dead) this.kill(u, null);
    for (const b of [...this.buildings.values()]) if (b.k === k.i) { this.event({ k: 'wrecked', n: b.k, b: b.id, type: b.type, by: -1, x: Math.round(b.x), z: Math.round(b.z) }); this.removeBuilding(b, false); }
    k.q = []; k.rs = null;
    // anyone who had joined this kingdom is out with it
    k.mates = [];
  },

  // ---------- ships ----------
  // one step of a ship sailing towards (tx, tz) (on its own grid; ships keep apart). goal: metres left to where it is
  // going in the end (it slows down coming in, so it doesn't circle round the spot)
  sailStep(s, tx, tz, dt, goal = Infinity) {
    const dx = tx - s.x, dz = tz - s.z, dl = Math.hypot(dx, dz);
    if (dl < 1e-4) return;
    const want = Math.atan2(dx, dz);
    let d = (want - s.h) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2;
    s.h += Math.max(-1.6 * dt, Math.min(1.6 * dt, d));
    // a ship can't turn on the spot: slow while it comes round, and coming in to its spot
    const turn = Math.abs(d), sp = KD_UNITS[s.type].speed * Math.max(0.25, Math.cos(Math.min(turn, 1.4))) * Math.min(1, Math.max(0.35, goal / 7));
    const step = Math.min(dl, sp * dt);
    const free = (a) => { const nx = s.x + Math.sin(a) * step, nz = s.z + Math.cos(a) * step; return this.sea.free(nx, nz) ? [nx, nz] : null; };
    // along its heading; if that runs aground, a little to either side; then straight at the next spot
    let p = free(s.h);
    for (const o of [0.35, -0.35, 0.7, -0.7]) { if (p) break; p = free(s.h + o); }
    if (!p) p = free(want);
    if (p) { s.x = p[0]; s.z = p[1]; }
    else {
      // wedged on a corner: back off towards the middle of its own cell
      const c = this.sea.centre(this.sea.cell(s.x, s.z));
      s.x += (c.x - s.x) * Math.min(1, dt * 2); s.z += (c.z - s.z) * Math.min(1, dt * 2);
    }
    this.carry(s);
  },
  // the troops on a boat go where it goes
  carry(s) { for (const id of s.cargo || []) { const c = this.units.get(id); if (c) { c.x = s.x; c.z = s.z; c.h = s.h; } } },
  stepShip(s, dt) {
    if (s.task === 'attack') { this.stepAttack(s, dt); return; }
    if (s.task === 'sail') {
      const d = Math.hypot(s.gx - s.x, s.gz - s.z);
      let n = null;
      if (d < 1.2) n = null;
      else if (d < 18 && this.sea.line(s.x, s.z, s.gx, s.gz)) n = { x: s.gx, z: s.gz };
      else n = this.sea.ahead(s.field, s.x, s.z);
      const left = n && (n.x !== s.gx || n.z !== s.gz) ? this.sea.left(s.field, s.x, s.z) : d;
      if (left < s.best - 0.2) { s.best = left; s.stuck = 0; } else s.stuck += dt;
      if (!n || d < 1.2 || s.stuck > 6) {
        // held up (another ship in the way, a corner): try again once before settling for where it is
        if (s.stuck > 6 && d > 4 && !s.retry) { s.retry = 1; s.stuck = 0; s.best = Infinity; return; }
        // there (or as near as it gets)
        const why = s.why;
        s.task = 'guard'; s.st = ST.idle; s.wait = 1;
        if (why === 'unload') this.unload(s);
        // couldn't get to the troops waiting for it: they stop waiting (unless it is near enough to them anyway)
        if (why === 'dock' && s.dock && Math.hypot(s.x - s.dock.x, s.z - s.dock.z) > 8) { s.dock = null; this.event({ k: 'boatfar', n: s.k, u: s.id }); }
        return;
      }
      this.sailStep(s, n.x, n.z, dt, left);
      s.st = ST.sail;
      return;
    }
    // anchored: warships watch for enemies
    s.st = ST.idle;
    if (this.ph === 'play') this.lookRound(s);
  },
  // a troop gets on a boat (if there is room)
  getOn(u, s) {
    s.cargo = s.cargo || [];
    if (s.cargo.length >= KD_UNITS[s.type].carry) { this.guard(u, u.x, u.z); this.event({ k: 'full', n: u.k, u: s.id }); return false; }
    s.cargo.push(u.id);
    this.dropJob(u);
    u.aboard = s.id; u.task = 'aboard'; u.st = ST.aboard; u.x = s.x; u.z = s.z; u.h = s.h; u.tgt = null; u.wf = null; u.field = null;
    return true;
  },
  // troops on their way to board: walk to the spot on the shore where the boat will lie; get on once it is there
  // (or whenever it is right by them)
  stepBoard(u, dt) {
    const s = this.units.get(u.ship);
    if (!s || s.st === ST.dead || this.clock > (u.boardBy ?? Infinity)) { this.guard(u, u.x, u.z); return; }
    const near = Math.hypot(s.x - u.x, s.z - u.z), anchored = s.task !== 'sail', dk = s.dock;
    if (near < 5.5) { this.getOn(u, s); return; }
    if (!dk) {
      // the boat was sent somewhere else: get on only if it lies right here, else wait where they are
      if (anchored && near < 14) { u.st = ST.march; if (this.walk(u, s.x, s.z, dt, 0.8) !== 'go') this.getOn(u, s); return; }
      this.guard(u, u.x, u.z); return;
    }
    const atShore = Math.hypot(dk.lx - u.x, dk.lz - u.z) < 7;
    // at the shore with the boat lying by it (boats stay in deeper water, a few metres out): wade out and get on
    if (atShore && anchored && Math.hypot(s.x - dk.x, s.z - dk.z) < 8 && near < 16) { this.getOn(u, s); return; }
    const w = this.walk(u, dk.lx, dk.lz, dt, 2.5);
    u.st = w === 'go' ? ST.march : ST.idle;
    if (w === 'fail') { this.guard(u, u.x, u.z); this.event({ k: 'noway', n: u.k }); }
  },
  // a transport at the shore: everyone off, onto the land by it (towards where they were sent)
  unload(s) {
    if (!s.cargo || !s.cargo.length) return;
    const land = s.land || { x: s.x, z: s.z }, list = [];
    // the land nearest the boat, on the side it was sent to
    const k = this.units.get(s.cargo[0]) ? this.units.get(s.cargo[0]).k : s.k;
    const p = this.nav.nearestFree(s.x + (land.x - s.x) * 0.15, s.z + (land.z - s.z) * 0.15, 16, null, k);
    if (!p) { this.event({ k: 'noland', n: s.k, u: s.id }); return; }
    const used = new Set();
    for (const id of s.cargo) {
      const u = this.units.get(id);
      if (!u) continue;
      // each on a cell of its own round that spot (so nobody is stuck inside anybody, or out on a rock)
      const q = this.nav.nearestFree(p.x, p.z, 10, used, u.k) || p;
      used.add(this.nav.cell(q.x, q.z));
      u.aboard = null; u.ship = null; u.x = q.x; u.z = q.z; u.st = ST.idle;
      list.push(u);
    }
    s.cargo = s.cargo.filter(id => !list.some(u => u.id === id));
    if (!list.length) { this.event({ k: 'noland', n: s.k, u: s.id }); return; }
    let fx = land.x - s.x, fz = land.z - s.z;
    if (Math.hypot(fx, fz) < 1) { fx = p.x - s.x; fz = p.z - s.z; }
    if (Math.hypot(fx, fz) < 1) { fx = 1; fz = 0; }
    const fl = Math.hypot(fx, fz);
    for (const f of formation(this.nav, list, p.x + fx / fl * 4, p.z + fz / fl * 4, fx, fz)) { this.guard(f.u, f.u.x, f.u.z); f.u.task = 'stroll'; f.u.gx = f.x; f.u.gz = f.z; f.u.ax = f.x; f.u.az = f.z; f.u.stuck = 0; f.u.hold = this.clock + 20; }
    s.land = null;
    this.event({ k: 'landed', n: s.k, u: s.id, c: list.length });
  },
  // where a port's ships come out: the water off its pier
  portWater(b) {
    const fx = [0, 1, 0, -1][b.rot & 3], fz = [1, 0, -1, 0][b.rot & 3];
    return this.sea.nearestFree(b.x + fx * 8, b.z + fz * 8, 20);
  },

  // ---------- research ----------
  research(k, id) {
    const R = Object.hasOwn(RESEARCH, id) ? RESEARCH[id] : null;
    if (!R || k.tech.has(id) || k.rs || (R.need && !k.tech.has(R.need))) return 'no';
    if (!canAfford(k.res, R.cost)) return 'money';
    pay(k.res, R.cost);
    k.rs = { id, left: R.time };
    this.sendState();
    return '';
  },

  // ---------- out of the game, and joining someone ----------
  ask(p, n) {
    const me = this.kings.find(k => k.id === p.id);
    const to = this.kings[n | 0];
    if (!me || !me.out || !to || to.out || to.gone || to.bot || this.ph !== 'play') return false;
    if (this.kings.some(k => k.mates.includes(p.id))) return false;
    this.asks.set(p.id, { n: to.i, until: this.clock + WAR.askTime });
    this.server.send(to.id, { t: 'kdEv', k: 'ask', from: p.id, name: p.name, n: me.i });
    this.server.send(p.id, { t: 'kdEv', k: 'asked', n: to.i });
    return true;
  },
  answer(p, m) {
    const to = this.kings.find(k => k.id === p.id && !k.out && !k.gone);
    const a = this.asks.get(m.from);
    if (!to || !a || a.n !== to.i) return;
    this.asks.delete(m.from);
    const who = this.kings.find(k => k.id === m.from);
    if (!m.yes || !who) { this.server.send(m.from, { t: 'kdEv', k: 'refused', n: to.i }); return; }
    to.mates.push(m.from);
    this.event({ k: 'joined', n: to.i, who: who.i, name: who.name });
    this.sendState();
  },
};
