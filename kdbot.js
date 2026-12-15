// Kingdoms: the Practice bot kingdoms (stage 5, v8.3). No three.js: it runs on the host (kdhost.js makes one KdBot per bot
// kingdom in Practice; never online). A bot plays by the same rules as a player: it pays for everything, its workers find
// work by themselves exactly like a player's, it places buildings through the same placement check, trains, researches,
// upgrades, defends what it has and sends its army at a neighbour in waves. Difficulty (KD_BOT) changes how often it
// thinks, how many workers and buildings it aims for, how early and how big its attacks are, and how far it researches.
import { KD_UNITS, KD_UNIT_IDS, ST, isShip, isSiege } from './kdunits.js';
import { KD_BUILD, RESEARCH, canAfford, costOf, halfSize, placeProblem, CAP, TIER_NEEDS, rectCells, solidRect } from './kdbuild.js';
import { KD_SIZE } from './kdmap.js';

export const KD_BOT_NAMES = ['Ironvale', 'Ashford', 'Brightmoor', 'Stonecrest', 'Thornwick', 'Duskmere', 'Highgarde'];
// think: s between decisions · workers: how many it aims for at first (+1 every 2 min, up to 22) · farms most it builds ·
// wave: s into the match of its first attack · army: soldiers it gathers for it (+grow each wave) · again: s between waves ·
// towers / sites: towers it builds, building sites at once · tech: what it researches, in order · up: upgrades its buildings
export const KD_BOT = {
  easy: { think: 1.6, workers: 8, farms: 2, wave: 600, army: 9, grow: 2, again: 260, towers: 0, sites: 1, up: false, mix: { swordsman: 3, spearman: 2, archer: 2 },
    tech: ['farming', 'fletching'] },
  normal: { think: 1.0, workers: 11, farms: 3, wave: 400, army: 13, grow: 3, again: 190, towers: 1, sites: 2, up: true, mix: { swordsman: 3, spearman: 2, archer: 3, crossbowman: 2, knight: 1 },
    tech: ['farming', 'fletching', 'masonry', 'plate', 'crossbows', 'mining', 'horses', 'siegecraft'] },
  hard: { think: 0.7, workers: 14, farms: 4, wave: 280, army: 15, grow: 4, again: 140, towers: 2, sites: 2, up: true, mix: { swordsman: 3, spearman: 2, archer: 3, crossbowman: 3, knight: 2 },
    tech: ['farming', 'masonry', 'fletching', 'plate', 'horses', 'crossbows', 'siegecraft', 'mining', 'architecture'] },
};
const TAU = Math.PI * 2;
const soldier = (u) => { const T = KD_UNITS[u.type]; return T.role !== 'work' && !isShip(u.type) && T.atk > 0; };
// the way a building faces (rot 0–3): its front (+z turned by rot quarter turns)
const FRONT = [[0, 1], [1, 0], [0, -1], [-1, 0]];

export class KdBot {
  constructor(host, k, level = 'normal') {
    this.h = host; this.k = k;
    this.L = KD_BOT[level] || KD_BOT.normal;
    this.level = KD_BOT[level] ? level : 'normal';
    this.t = host.rand() * this.L.think;          // (bots don't all think in the same step)
    this.wave = null;                             // the army it has sent: { tgt (kingdom index), ids, start }
    this.nextWave = this.L.wave * (0.9 + host.rand() * 0.2);
    this.armyWant = this.L.army;
    this.noPlace = {};                            // type → clock until it tries to place it again
    this.lastRs = 0;                              // when it last started research
  }
  step(dt) {
    if (this.k.out || this.h.ph !== 'play') return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = this.L.think;
    this.think();
  }

  // ---------- what it has ----------
  mine() { const out = []; for (const u of this.h.units.values()) if (u.k === this.k.i && u.st !== ST.dead) out.push(u); return out; }
  blds(type = null) { const out = []; for (const b of this.h.buildings.values()) if (b.k === this.k.i && (!type || b.type === type)) out.push(b); return out; }
  queued() { let n = this.k.q.length; for (const b of this.blds()) n += b.q.length; return n; }

  think() {
    const h = this.h, k = this.k, units = this.mine();
    const workers = units.filter(u => KD_UNITS[u.type].role === 'work'), army = units.filter(soldier);
    this.defend(army);
    this.research();
    this.build(units, workers);
    this.train(units, workers, army);
    this.attack(army);
  }

  // ---------- defending: enemies near the castle or its buildings → every soldier not out on an attack goes for them ----------
  defend(army) {
    const h = this.h, k = this.k, mineB = this.blds();
    let foe = null, fd = Infinity;
    for (const u of h.units.values()) {
      if (u.k === k.i || u.st === ST.dead || u.aboard || isShip(u.type)) continue;
      // only soldiers, or anyone attacking something of ours (a neighbour's workers cutting trees nearby are no threat)
      const atUs = u.task === 'attack' && u.tgt && (u.tgt.c === k.i || (u.tgt.b != null && (h.buildings.get(u.tgt.b) || {}).k === k.i) || (u.tgt.u != null && (h.units.get(u.tgt.u) || {}).k === k.i));
      if (!atUs && (!soldier(u) || Math.hypot(u.x - h.kings[u.k].x, u.z - h.kings[u.k].z) < 40)) continue;
      // within 48 m of the castle or 22 m of one of its buildings
      const dc = Math.hypot(u.x - k.x, u.z - k.z);
      let db = Infinity;
      if (dc >= 48) for (const b of mineB) db = Math.min(db, Math.hypot(u.x - b.x, u.z - b.z));
      if (dc >= 48 && db >= 22) continue;
      const d = Math.min(dc, db + 26);
      if (d < fd) { fd = d; foe = u; }
    }
    if (!foe) return;
    const busy = new Set(this.wave ? this.wave.ids : []);
    const free = army.filter(u => !busy.has(u.id) && !isSiege(u.type) && u.task !== 'attack');
    // under real pressure (the castle hurt, or the attackers many) the attack wave comes home too
    if (this.wave && k.hp < k.max * 0.6) { this.callHome(); }
    if (free.length) h.order(k, { k: 'attack', ids: free.map(u => u.id), unit: foe.id });
  }

  // ---------- research: its list in order, one at a time, keeping something back for building ----------
  // (research due for a while: it stops building until it can pay, or buildings would always use the wood first)
  nextTech() {
    const k = this.k;
    for (const id of this.L.tech) { const R = RESEARCH[id]; if (!k.tech.has(id) && !(R.need && !k.tech.has(R.need))) return id; }
    return null;
  }
  techDue() { return !this.k.rs && this.h.clock > 120 && this.h.clock - this.lastRs > 180 && !!this.nextTech(); }
  research() {
    const k = this.k, t = this.h.clock;
    if (k.rs) { this.lastRs = t; return; }
    if (t < 100) return;
    const id = this.nextTech();
    if (!id) return;
    const R = RESEARCH[id];
    if (canAfford(k.res, { ...R.cost, wood: (R.cost.wood || 0) + (this.techDue() ? 0 : 30) }) && !this.h.research(k, id)) this.lastRs = t;
  }

  // ---------- building: what it needs most, placed round its castle with room to walk between ----------
  build(units, workers) {
    const h = this.h, k = this.k, t = h.clock, L = this.L;
    // a site nobody has started after 2 minutes (its workers couldn't get there): pull it down (paid back in full)
    for (const b of this.blds()) if (b.tier === 0 && b.prog < 0.02 && t - (b.at || 0) > 120 && (!b.builders.size || t - (b.at || 0) > 180)) h.removeBuilding(b);
    const all = this.blds();
    const sites = all.filter(b => b.tier === 0 || b.up).length;
    // (the first research waits for nothing: short of wood, a bot used to keep building and only started it after 6 minutes)
    if (sites >= L.sites || (this.techDue() && (t - this.lastRs > 240 || !k.tech.size))) return;
    const count = (type) => all.filter(b => b.type === type).length;
    const finished = (type) => all.filter(b => b.type === type && b.tier >= 1).length;
    const room = k.cap - units.length - this.queued();
    const need = [];
    if (room <= 3 && k.cap < CAP.max && !all.some(b => b.type === 'house' && b.tier === 0)) need.push('house');
    if (count('farm') < Math.min(L.farms, 1 + Math.floor(workers.length / 6)) || (k.res.food < 30 && count('farm') < 2)) need.push('farm');
    // short of food with wood to spare: another farm or two
    else if (k.res.food < 80 && k.res.wood > 150 && count('farm') < L.farms + 2 && t > 300) need.push('farm');
    if (!count('barracks') && t > 40) need.push('barracks');
    if (!count('mine') && t > 120) need.push('mine');
    if (this.level !== 'easy' && !count('blacksmith') && t > 300) need.push('blacksmith');
    if (count('tower') < L.towers && t > 240 + count('tower') * 180) need.push('tower');
    if (this.level !== 'easy' && !count('market') && t > 480) need.push('market');
    if (this.level === 'hard' && count('barracks') < 2 && t > 540) need.push('barracks');
    if (k.tech.has('siegecraft') && !count('workshop') && finished('barracks')) need.push('workshop');
    if (room <= 6 && k.cap < CAP.max && t > 200 && !all.some(b => b.type === 'house' && b.tier === 0)) need.push('house');
    for (const type of need) {
      if ((this.noPlace[type] || 0) > t) continue;
      // can't pay yet: save up for it (nothing lower on the list gets built meanwhile)
      if (!canAfford(k.res, costOf(type, 1))) return;
      const p = this.findPlace(type);
      if (!p) { this.noPlace[type] = t + 45; continue; }
      if (!h.place(k, { type, x: p.x, z: p.z, rot: p.rot })) return;      // ('' = placed: one a think)
      this.noPlace[type] = t + 45;
    }
    // nothing new to build: upgrades (the barracks first: tier 2 trains knights), then houses when room is short
    if (!L.up || t < 360 || sites) return;
    const order = [...all.filter(b => b.type === 'barracks'), ...all.filter(b => b.type === 'farm'), ...(room <= 4 ? all.filter(b => b.type === 'house') : []), ...all.filter(b => b.type === 'tower')];
    for (const b of order) {
      if (b.tier < 1 || b.tier >= 3 || b.up || (TIER_NEEDS[b.tier + 1] && !k.tech.has(TIER_NEEDS[b.tier + 1]))) continue;
      if (!canAfford(k.res, costOf(b.type, b.tier + 1))) return;
      h.upgrade(k, b);
      return;
    }
  }
  // a place for a building: rings round the castle (towers: on the side facing the nearest enemy), facing the castle, never
  // on the road out of its gate, and with ~3 m to walk round every building
  findPlace(type) {
    const h = this.h, k = this.k, rnd = h.rand() * TAU, B = KD_BUILD[type];
    const g = { fx: KD_SIZE / 2 - k.x, fz: KD_SIZE / 2 - k.z }, gl = Math.hypot(g.fx, g.fz) || 1;
    g.fx /= gl; g.fz /= gl;
    let aim = null;
    if (type === 'tower') { const e = this.nearestEnemy(); if (e) aim = Math.atan2(e.z - k.z, e.x - k.x); }
    // only where its workers can walk to (from the castle's gate)
    const gp = { x: k.x + g.fx * 16, z: k.z + g.fz * 16 }, home = h.nav.flow(gp.x, gp.z, k.i);
    let tests = 12;                               // (the cut-off test below walks the island: a few a search)
    const memo = {};
    // (2.5 m apart: on a small island the ground that fits can be a band only a few metres wide)
    const rings = [];
    if (type === 'tower') rings.push(24, 28, 32);
    else for (let r = B.rock ? 22 : 21; r <= 57; r += 2.5) rings.push(r);
    for (const r of rings) {
      const n = Math.max(10, Math.round((r * TAU) / 5));
      for (let s = 0; s < n; s++) {
        const a = aim != null ? aim + ((s % 2 ? 1 : -1) * Math.ceil(s / 2) * TAU) / n * 0.5 : rnd + (s / n) * TAU;
        if (aim != null && s > n / 2) break;
        const x = Math.round((k.x + Math.cos(a) * r) * 2) / 2, z = Math.round((k.z + Math.sin(a) * r) * 2) / 2;
        // facing the castle
        let rot = 0, best = -2;
        for (let q = 0; q < 4; q++) { const d = (FRONT[q][0] * (k.x - x) + FRONT[q][1] * (k.z - z)) / r; if (d > best) { best = d; rot = q; } }
        if (!this.roomy(type, x, z, rot, g)) continue;
        if (home && !h.nav.reach(home, x, z)) continue;
        if (placeProblem(h.map, h.nav, h.kings, h.bList(), k, type, x, z, rot)) continue;
        if (tests-- <= 0) return null;
        if (this.cutsOff(type, x, z, rot, gp, memo)) continue;
        return { x, z, rot };
      }
    }
    return null;
  }
  // would its solid part cut its own kingdom's ground in two? (Seven Isles: a mine across the 8 m causeway to the next
  // island shut its farm site off, and the bot starved.) Walks the grid from the gate with and without it: nothing but
  // the building's own cells may drop out, and its workers must still reach a side of it
  cutsOff(type, x, z, rot, gp, memo = {}) {
    const nav = this.h.nav, k = this.k.i, N = nav.N;
    const start = nav.nearestFree(gp.x, gp.z, 12, null, k);
    if (!start) return true;
    const sr = solidRect(type, x, z, rot), solid = new Set(rectCells(sr));
    const walk = (skip) => {
      const seen = new Uint8Array(N * N), stack = new Int32Array(N * N), s0 = nav.cell(start.x, start.z);
      if (skip) for (const c of skip) seen[c] = 2;
      let top = 0, n = 0;
      seen[s0] = 1; stack[top++] = s0;
      const add = (q) => { if (!seen[q] && nav.freeCell(q, k)) { seen[q] = 1; stack[top++] = q; } };
      while (top) {
        const c = stack[--top], i = c % N;
        n++;
        if (i > 0) add(c - 1);
        if (i < N - 1) add(c + 1);
        if (c >= N) add(c - N);
        if (c < N * N - N) add(c + N);
      }
      return { n, seen };
    };
    const before = memo.before || (memo.before = walk(null)), after = walk(solid);
    let gone = 0;
    for (const c of solid) if (before.seen[c] === 1) gone++;
    if (after.n < before.n - gone - 6) return true;
    // a side its builders can stand on
    for (let a = sr.x0 - 1; a <= sr.x1 + 1.01; a += 1) for (const b of [sr.z0 - 1, sr.z1 + 1]) { const c = nav.cell(a, b); if (c >= 0 && after.seen[c] === 1) return false; }
    for (let b = sr.z0 - 1; b <= sr.z1 + 1.01; b += 1) for (const a of [sr.x0 - 1, sr.x1 + 1]) { const c = nav.cell(a, b); if (c >= 0 && after.seen[c] === 1) return false; }
    return true;
  }
  roomy(type, x, z, rot, g) {
    const k = this.k, [hx, hz] = halfSize(type, rot), gap = 3;
    // the road out of the gate (40 m) stays clear
    const dx = x - k.x, dz = z - k.z, along = dx * g.fx + dz * g.fz, side = Math.abs(-dx * g.fz + dz * g.fx);
    if (along > 0 && along < 46 && side < Math.max(hx, hz) + 6) return false;
    for (const b of this.h.buildings.values()) {
      const [bx, bz] = halfSize(b.type, b.rot);
      if (Math.abs(b.x - x) < hx + bx + gap && Math.abs(b.z - z) < hz + bz + gap) return false;
    }
    for (const q of this.h.kings) if (Math.abs(q.x - x) < hx + 16 && Math.abs(q.z - z) < hz + 16) return false;
    return true;
  }

  // ---------- training: workers at the castle, soldiers at the barracks, rams at the workshop ----------
  train(units, workers, army) {
    const h = this.h, k = this.k, L = this.L, t = h.clock;
    const room = k.cap - units.length - this.queued();
    if (room <= 0) return;
    const wantW = Math.min(22, L.workers + Math.floor(t / 120));
    const castleQ = k.q.length;
    if (workers.length + castleQ < wantW && castleQ < 2 && k.res.food >= 45) h.enqueue(k, null, 'worker');
    // soldiers: keep a little for the next building while there is little of it
    const spare = k.res.food > 70 && k.res.gold > 25;
    // no hoarding: a little more than the army it means to attack with
    if (!spare || army.length >= Math.ceil(this.armyWant * 1.4) + 4) return;
    for (const b of this.blds('barracks')) {
      if (b.tier < 1 || b.q.length >= 2) continue;
      const type = this.pickSoldier(b);
      if (type) h.enqueue(k, b, type);
    }
    for (const b of this.blds('workshop')) {
      if (b.tier < 1 || b.q.length >= 1) continue;
      const rams = units.filter(u => u.type === 'ram').length;
      if (rams < (this.level === 'hard' ? 3 : 2) && h.trainAt(k, b).includes('ram')) h.enqueue(k, b, 'ram');
      else if (this.level === 'hard' && units.filter(u => u.type === 'catapult').length < 2 && h.trainAt(k, b).includes('catapult')) h.enqueue(k, b, 'catapult');
    }
  }
  pickSoldier(b) {
    const h = this.h, k = this.k, can = h.trainAt(k, b).filter(t => this.L.mix[t]);
    let sum = 0;
    for (const t of can) sum += this.L.mix[t];
    let r = h.rand() * sum;
    for (const t of can) { r -= this.L.mix[t]; if (r <= 0) return canAfford(k.res, KD_UNITS[t].cost) ? t : null; }
    return null;
  }

  // ---------- attacking: once its army is big enough, at the nearest kingdom it can walk to; home again when beaten ----------
  nearestEnemy() {
    const h = this.h, k = this.k;
    let best = null, bd = Infinity;
    for (const q of h.kings) {
      if (q === k || q.out) continue;
      // a human player a little more likely than another bot (it is their Practice game)
      const d = Math.hypot(q.x - k.x, q.z - k.z) * (q.bot ? 1.15 : 1);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  attack(army) {
    const h = this.h, k = this.k, t = h.clock;
    if (this.wave) {
      const tgt = h.kings[this.wave.tgt];
      const alive = this.wave.ids.map(id => h.units.get(id)).filter(u => u && u.st !== ST.dead);
      // beaten (most of it gone), or its target fell: home, and gather a bigger army for the next one
      if (!tgt || tgt.out || alive.length < Math.max(2, this.wave.n * 0.3)) { this.callHome(); return; }
      // anyone of the wave standing about (its fight over): on at the castle again
      const idle = alive.filter(u => u.task !== 'attack');
      if (idle.length) h.order(k, { k: 'attack', ids: idle.map(u => u.id), castle: tgt.i });
      return;
    }
    const fighters = army.filter(u => u.type !== 'catapult' && u.type !== 'trebuchet');
    if (t < this.nextWave || fighters.length < this.armyWant) return;
    const tgt = this.nearestEnemy();
    if (!tgt) return;
    const ids = army.filter(u => !isSiege(u.type) || u.type === 'ram' || this.level === 'hard').map(u => u.id);
    if (!h.order(k, { k: 'attack', ids, castle: tgt.i })) { this.nextWave = t + 30; return; }
    this.wave = { tgt: tgt.i, ids, n: ids.length, start: t };
  }
  callHome() {
    const h = this.h, k = this.k;
    if (!this.wave) return;
    const ids = this.wave.ids.filter(id => { const u = h.units.get(id); return u && u.st !== ST.dead; });
    if (ids.length) h.order(k, { k: 'home', ids });
    this.wave = null;
    this.nextWave = h.clock + this.L.again;
    this.armyWant = Math.min(40, this.armyWant + this.L.grow);
  }
}
