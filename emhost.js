// Empires (experimental, test account only): a 20-minute war of nations on a flat map, 1–8 people + bot nations.
// Its own mode, separate from Conquest (it only borrows Conquest's map maker, cqmap.js). Runs on the host: the host's
// browser and the home server. Owns the map, every nation's troops and gold, attacks pushing borders tile by tile,
// buildings (cities, forts, ports, missile silos, SAM sites), boats and warships, research, missiles and nuclear
// strikes with their fallout, and diplomacy (alliances that last until broken, gifts, embargoes, trade, quick messages).
// Screens only send what their player asks for (em* messages) and draw what comes back.
import { makeCqMap, waterBodies, rle, WATER, TERRAIN_COST } from './cqmap.js';

export const EM_W = 300, EM_H = 200;
// the maps (all our own shapes; fixed seeds, the same every game) and the random one
export const EM_MAPS = {
  random: { name: 'A new world', sub: 'random every game' },
  pangaea: { name: 'Pangaea', sub: 'one huge continent', shape: 'continent', seed: 50311 },
  triad: { name: 'Three Realms', sub: 'three lands, narrow seas', shape: 'tri', seed: 70417 },
  bay: { name: 'Kingsbay', sub: 'a continent round a deep bay', shape: 'bay', seed: 61283 },
  isles: { name: 'Thousand Isles', sub: 'islands: ports and navies matter', shape: 'archipelago', seed: 33091 },
  inland: { name: 'The Inland Sea', sub: 'a ring of land round a sea', shape: 'ring', seed: 81779 },
  straits: { name: 'The Straits', sub: 'two lands across a strait', shape: 'twin', seed: 12007 },
};
export const EM_MAP_IDS = Object.keys(EM_MAPS);
export const emMapName = (id) => (EM_MAPS[id] || EM_MAPS.random).name;
export function makeEmMap(id, seed) {
  return makeCqMap(EM_MAPS[id] ? id : 'random', seed, { W: EM_W, H: EM_H, maps: EM_MAPS, shapes: ['continent', 'tri', 'bay', 'archipelago', 'ring', 'twin'], scale: 40 });
}

export const EM = {
  maxNations: 16,
  nations: [6, 8, 10, 12, 16],     // nations in a game (people + bots), lobby / Practice choice
  spawnTime: 20,                   // s to pick where you start
  matchTime: 1200,                 // s of play (20 minutes): then the most land wins (with its allies)
  winShare: 0.8,                   // hold this share of the land and you win at once
  step: 0.1,
  startR: 4, startTroops: 2500, neutralCost: 4,
  // buildings: price rises with each one you build (step); tech = needs that research
  build: {
    city: { k: 1, cost: 1000, step: 0.55, name: 'City' },
    fort: { k: 2, cost: 600, step: 0.35, name: 'Fort' },
    port: { k: 3, cost: 800, step: 0.5, name: 'Port' },
    silo: { k: 4, cost: 3000, step: 0.6, name: 'Missile silo', tech: 'rocketry' },
    sam: { k: 5, cost: 2500, step: 0.45, name: 'SAM site', tech: 'radar' },
  },
  cityCap: 4000, cityGold: 4, fortR: 7, fortMul: 2.2,
  boatSpeed: 12, maxBoats: 3, minBoat: 50,
  // diplomacy: alliances last until broken; at most 2 allies each (blocs of 3)
  maxAllies: 2, askTime: 20, traitorTime: 60, sayGap: 1.5,
  trade: 0.05, tradeMax: 0.35,      // gold +5 % for each trading partner (allies count twice), at most +35 %
  // warships: built at a port, fight enemy boats and warships on their sea
  ship: { cost: 2000, step: 0.5, max: 4, hp: 100, speed: 6, range: 6, see: 18, boatDmg: 300, boatPct: 0.45, slow: 0.4, shipDmg: 14, patrol: 10 },
  // strikes from a missile silo; SAM sites near the target try to shoot them down
  strike: {
    missile: { cost: 2500, r: 4, tech: 'rocketry', name: 'Missile', sam: 0.9 },
    nuke: { cost: 10000, r: 13, tech: 'atomics', name: 'Nuke', fall: 45, sam: 0.7 },
    hbomb: { cost: 25000, r: 22, tech: 'hydrogen', name: 'Hydrogen bomb', fall: 60, sam: 0.45 },
  },
  siloReload: 12, samR: 18, samReload: 8,
  // research: bought once, keeps working all game
  tech: {
    farming: { cost: 1500, name: 'Farming', line: 'Troops grow 30% faster' },
    trade: { cost: 1500, name: 'Trade routes', line: 'Gold +30%' },
    drill: { cost: 2000, name: 'Drill', line: 'Attacks lose 15% fewer troops' },
    walls: { cost: 2500, name: 'Stone walls', line: 'Your land is 25% harder to take' },
    navigation: { cost: 1500, name: 'Navigation', line: 'Boats 50% faster, 2 more at sea' },
    radar: { cost: 2000, name: 'Radar', line: 'Unlocks SAM sites (shoot down missiles)' },
    rocketry: { cost: 3000, name: 'Rocketry', line: 'Unlocks missile silos and missiles' },
    conscription: { cost: 2500, name: 'Conscription', line: 'Troop limit +20%', needs: 'farming' },
    industry: { cost: 3000, name: 'Industry', line: 'Buildings 25% cheaper', needs: 'trade' },
    logistics: { cost: 3000, name: 'Logistics', line: 'Attacks push 35% faster', needs: 'drill' },
    steel: { cost: 3000, name: 'Steel hulls', line: 'Warships 50% tougher and stronger', needs: 'navigation' },
    atomics: { cost: 8000, name: 'Atomics', line: 'Unlocks the nuke', needs: 'rocketry' },
    hydrogen: { cost: 16000, name: 'Fusion', line: 'Unlocks the hydrogen bomb', needs: 'atomics' },
  },
};
export const EM_TECH_IDS = Object.keys(EM.tech);
export const EM_BUILD_KINDS = Object.keys(EM.build);
export const EM_KIND_OF = ['', 'city', 'fort', 'port', 'silo', 'sam'];
export const EM_STRIKES = Object.keys(EM.strike);
// quick messages ({n} = a nation's name; 7 goes to your allies only)
export const EM_SAYS = ['Hello!', 'Help me!', 'Thanks!', 'Truce?', 'Sorry!', 'Watch out!', 'Good game!', 'Attack {n}!', 'Don\'t attack me!', 'Ally with me?'];
export const SAY_ALLIES = 7;

// bot nations: when they expand / go to war, how bold, how often they build; when they may strike people
const BOT = {
  easy: { think: 2.2, expandAt: 0.55, expandR: 0.25, warAt: 0.85, warR: 0.35, dare: 0.45, build: 0.35, forts: 0, boat: 0.15, grace: 240, ally: 0.5, tech: 0.4, nukeAt: 9999, missileAt: 600, ships: 1 },
  normal: { think: 1.4, expandAt: 0.42, expandR: 0.35, warAt: 0.72, warR: 0.42, dare: 0.62, build: 0.6, forts: 0.3, boat: 0.3, grace: 90, ally: 0.35, tech: 0.65, nukeAt: 480, missileAt: 300, ships: 2 },
  hard: { think: 0.8, expandAt: 0.3, expandR: 0.45, warAt: 0.58, warR: 0.52, dare: 0.82, build: 0.85, forts: 0.6, boat: 0.45, grace: 20, ally: 0.2, tech: 0.9, nukeAt: 260, missileAt: 160, ships: 3 },
};
const BOT_TECH = ['farming', 'trade', 'drill', 'rocketry', 'walls', 'radar', 'atomics', 'navigation', 'conscription', 'logistics', 'industry', 'hydrogen', 'steel'];
const BOT_NAMES = ['Aldmere', 'Kestovia', 'Thornwall', 'Sunmark', 'Velloria', 'Draskon', 'Isenfeld', 'Marrowgate', 'Ostmark', 'Pellucid', 'Rimeholt', 'Sablecoast', 'Tarvesh', 'Umberly', 'Wyncrest', 'Zarrow', 'Brightfen', 'Coldharbor'];
const fin = Number.isFinite;

export class EmpireHost {
  // cfg: { map ('random' | fixed id), nations (total, people + bots), level, practice, seed, spawnTime, matchTime }
  constructor(server, cfg) {
    this.s = server;
    this.cfg = cfg;
    this.level = BOT[cfg.level] ? cfg.level : 'normal';
    this.map = makeEmMap(cfg.map, cfg.seed);
    const { W, H, t } = this.map;
    this.W = W; this.H = H; this.t = t;
    this.own = new Int16Array(W * H).fill(-1);
    this.bld = new Int8Array(W * H);
    this.ready = new Map();            // silo / SAM tile → clock when it can fire again
    this.fall = new Float32Array(W * H);     // fallout: no one can take the tile until this clock
    this.zones = [];                   // fallout zones for the screens: { x, y, r, until }
    this.mark = new Int32Array(W * H); this.stamp = 0;
    this.water = waterBodies(this.map);
    this.mass = this.landmasses();
    this.coast = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      if (t[i] === WATER) continue;
      for (const n of [i - 1, i + 1, i - W, i + W]) if (t[n] === WATER && this.water.sizes[this.water.body[n]] >= 40) { this.coast[i] = 1; break; }
    }
    this.N = [];
    this.changes = [];
    this.boats = []; this.boatId = 1;
    this.ships = []; this.shipId = 1;
    this.missiles = []; this.missileId = 1;
    this.ph = 'spawn'; this.clock = 0; this.phT = 0; this.acc = 0; this.tradeT = 0;
    this.gone = new Map();
    this.seed = (this.map.seed % 2147483646) + 1;
    const total = Math.max(2, Math.min(EM.maxNations, cfg.nations | 0 || 8));
    for (const p of this.people()) if (this.N.length < EM.maxNations) this.addNation(p);
    while (this.N.length < Math.max(total, this.N.length + (this.N.length < 2 ? 1 : 0))) this.addNation(null);
    for (const n of this.N) if (n.bot) this.botSpawn(n);
    this.broadcastState();
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  people() { return [...this.s.players.values()].filter(p => !p.dummy && !p.bot); }
  nationOf(id) { return this.N.find(n => n.id === id) || null; }
  matchTime() { return this.cfg.matchTime ?? EM.matchTime; }
  landmasses() {
    const { W, H, t } = this, m = new Int32Array(W * H).fill(-1), stack = [];
    let k = 0;
    for (let i = 0; i < W * H; i++) {
      if (t[i] === WATER || m[i] >= 0) continue;
      m[i] = k; stack.push(i);
      while (stack.length) { const j = stack.pop(); for (const n of [j - 1, j + 1, j - W, j + W]) if (t[n] !== WATER && m[n] < 0) { m[n] = k; stack.push(n); } }
      k++;
    }
    return m;
  }

  // ---------- nations ----------
  addNation(p) {
    const i = this.N.length;
    const used = new Set(this.N.map(n => n.name.toLowerCase()));
    const name = p ? p.name : BOT_NAMES.find(b => !used.has(b.toLowerCase())) || `Nation ${i + 1}`;
    const n = {
      i, id: p ? p.id : null, name, bot: !p, human: !!p, alive: true, spawned: false, spawn: -1,
      troops: EM.startTroops, gold: 0, tiles: 0, cap: 1000, border: new Set(),
      bought: { city: 0, fort: 0, port: 0, silo: 0, sam: 0, ship: 0 }, cities: 0, forts: [], ports: [], silos: [], sams: [],
      tech: new Set(), attacks: [], allies: new Set(), asks: new Map(), embargo: new Set(), partners: 0,
      traitor: 0, outAt: null, by: null, think: this.rnd() * 2, peak: 0, said: -9,
      stats: { conquered: 0, strikes: 0, shot: 0, sunk: 0 },
    };
    this.N.push(n);
    if (p) this.hadHuman = true;
    return n;
  }
  join(p) {
    const back = this.gone.get(p.name.toLowerCase());
    if (back != null && this.N[back] && this.N[back].alive && this.N[back].id == null) {
      const n = this.N[back]; this.gone.delete(p.name.toLowerCase());
      n.id = p.id; n.bot = false; n.human = true;
      this.event({ k: 'back', n: n.i });
      this.broadcastState();
      return 'back';
    }
    if (this.ph !== 'spawn') return 'watch';
    let n = this.N.length < EM.maxNations ? this.addNation(p) : null;
    if (!n) {
      n = this.N.find(q => q.bot && q.id == null && !q.human);
      if (!n) return 'watch';
      this.clearSpawn(n);
      Object.assign(n, { id: p.id, name: p.name, bot: false, human: true, spawned: false });
    }
    this.broadcastState();
    return 'play';
  }
  leave(p) {
    const n = this.nationOf(p.id);
    if (!n) return;
    n.id = null;
    if (n.alive) {
      n.bot = true;
      this.gone.set(p.name.toLowerCase(), n.i);
      this.event({ k: 'left', n: n.i });
    }
    this.broadcastState();
    this.checkEnd();
  }
  has(n, tech) { return !tech || n.tech.has(tech); }

  // ---------- tiles ----------
  setOwner(i, o) {
    const old = this.own[i];
    if (old === o) return;
    const { W, t } = this;
    this.own[i] = o;
    this.changes.push(i, o + 1);
    if (old >= 0) { const N = this.N[old]; N.tiles--; N.border.delete(i); if (this.bld[i]) this.recountBuildings(N); }
    if (o >= 0) { const N = this.N[o]; N.tiles++; if (N.tiles > N.peak) N.peak = N.tiles; if (this.bld[i]) this.recountBuildings(N); }
    for (const k of [i, i - 1, i + 1, i - W, i + W]) {
      if (t[k] === WATER) continue;
      const ow = this.own[k];
      if (ow < 0) continue;
      const b = this.own[k - 1] !== ow && t[k - 1] !== WATER || this.own[k + 1] !== ow && t[k + 1] !== WATER || this.own[k - W] !== ow && t[k - W] !== WATER || this.own[k + W] !== ow && t[k + W] !== WATER;
      if (b) this.N[ow].border.add(k); else this.N[ow].border.delete(k);
    }
    if (old >= 0 && this.N[old].tiles === 0 && this.N[old].alive && this.ph === 'play') this.eliminate(this.N[old], o >= 0 ? o : this.blame ?? -1);
  }
  recountBuildings(n) {
    n.cities = 0; n.forts = []; n.ports = []; n.silos = []; n.sams = [];
    for (const i of this.buildings()) {
      if (this.own[i] !== n.i) continue;
      const k = this.bld[i];
      if (k === 1) n.cities++; else if (k === 2) n.forts.push(i); else if (k === 3) n.ports.push(i); else if (k === 4) n.silos.push(i); else if (k === 5) n.sams.push(i);
    }
    this.bldDirty = true;
  }
  buildings() {
    if (!this.bldList) { this.bldList = []; for (let i = 0; i < this.bld.length; i++) if (this.bld[i]) this.bldList.push(i); }
    return this.bldList;
  }
  wreck(i) {
    // a building destroyed (strikes)
    if (!this.bld[i]) return;
    const o = this.own[i];
    this.bld[i] = 0; this.bldList = null; this.ready.delete(i);
    if (o >= 0) this.recountBuildings(this.N[o]);
    this.bldDirty = true;
  }

  // ---------- the spawn phase ----------
  clearSpawn(n) {
    if (!n.spawned) return;
    for (let i = 0; i < this.own.length; i++) if (this.own[i] === n.i) { this.setOwner(i, -1); if (this.bld[i]) { this.bld[i] = 0; this.bldList = null; } }
    n.spawned = false; n.spawn = -1; n.border.clear(); n.cities = 0;
  }
  canSpawn(n, i) {
    const { W, t } = this;
    if (!fin(i) || i < 0 || i >= t.length || t[i] === WATER || this.own[i] >= 0) return false;
    const sizes = this.massSizes || (this.massSizes = this.countMasses());
    if (sizes[this.mass[i]] < 60) return false;
    const x = i % W, y = (i / W) | 0;
    for (const q of this.N) if (q !== n && q.spawned) { const qx = q.spawn % W, qy = (q.spawn / W) | 0; if ((qx - x) ** 2 + (qy - y) ** 2 < 14 * 14) return false; }
    return true;
  }
  placeSpawn(n, i) {
    this.clearSpawn(n);
    const { W, t } = this, x = i % W, y = (i / W) | 0, R = EM.startR;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > R * R + 1) continue;
      const k = (y + dy) * W + (x + dx);
      if (t[k] !== WATER && this.own[k] < 0 && this.mass[k] === this.mass[i]) this.setOwner(k, n.i);
    }
    n.spawned = true; n.spawn = i;
    this.bld[i] = 1; this.bldList = null;       // the capital: a city
    this.recountBuildings(n);
  }
  botSpawn(n) {
    const { t } = this, sizes = this.massSizes || (this.massSizes = this.countMasses());
    let best = -1, bestD = -1;
    for (let k = 0; k < 80; k++) {
      const i = Math.floor(this.rnd() * t.length);
      if (t[i] === WATER || this.own[i] >= 0 || sizes[this.mass[i]] < 250) continue;
      let d = 1e9;
      const x = i % this.W, y = (i / this.W) | 0;
      for (const q of this.N) if (q !== n && q.spawned) { const qx = q.spawn % this.W, qy = (q.spawn / this.W) | 0; d = Math.min(d, (qx - x) ** 2 + (qy - y) ** 2); }
      if (d > bestD) { bestD = d; best = i; }
    }
    if (best < 0) for (let i = 0; i < t.length; i++) if (t[i] !== WATER && this.own[i] < 0) { best = i; break; }
    if (best >= 0) this.placeSpawn(n, best);
  }
  countMasses() { const s = []; for (let i = 0; i < this.mass.length; i++) if (this.mass[i] >= 0) s[this.mass[i]] = (s[this.mass[i]] || 0) + 1; return s; }

  // ---------- messages from the players ----------
  msg(p, m) {
    const n = this.nationOf(p.id);
    if (!n || !n.alive) return;
    if (m.t === 'emSpawn') {
      if (this.ph !== 'spawn') return;
      if (this.canSpawn(n, m.i)) { this.placeSpawn(n, m.i); this.broadcastState(); }
      else this.s.send(p.id, { t: 'toast', text: 'Pick empty land, not too close to another nation' });
      return;
    }
    if (this.ph !== 'play') return;
    switch (m.t) {
      case 'emAttack': this.order(n, m.i, m.r); return;
      case 'emCancel': this.cancel(n, m.to); return;
      case 'emBuild': this.build(n, m.i, m.k); return;
      case 'emTech': this.research(n, m.k); return;
      case 'emStrike': { const r = this.launch(n, m.i, m.k); if (r !== true) this.tell(n, r); return; }
      case 'emShip': { const r = this.shipOrder(n, m.i); if (r !== true) this.tell(n, r); return; }
      case 'emAlly': this.ask(n, m.n); return;
      case 'emDeny': this.deny(n, m.n); return;
      case 'emBreak': this.breakAlly(n, m.n); return;
      case 'emGive': this.give(n, m.n, m.k, m.r); return;
      case 'emEmbargo': this.toggleEmbargo(n, m.n); return;
      case 'emSay': this.say(n, m.m, m.n); return;
    }
  }
  tell(n, text) { if (n.id && !n.bot) this.s.send(n.id, { t: 'toast', text }); }

  // ---------- attacks ----------
  order(n, i, r) {
    const { t } = this;
    if (!fin(i) || i < 0 || i >= t.length || t[i] === WATER) return;
    r = fin(r) ? Math.max(0.01, Math.min(1, r)) : 0.3;
    const to = this.own[i];
    if (to === n.i) return;
    if (to >= 0 && this.allied(n, this.N[to])) { this.tell(n, `You are allied with ${this.N[to].name}`); return; }
    if (to < 0 && this.fall[i] > this.clock) { this.tell(n, 'Fallout: nobody can take that land yet'); return; }
    const troops = Math.floor(n.troops * r);
    if (troops < 1) return;
    if (this.landBorder(n, to, this.mass[i])) { this.attack(n, to, troops); return; }
    const res = this.sendBoat(n, i, troops);
    if (res !== true) this.tell(n, res);
  }
  landBorder(n, to, m) {
    const { W, own, t, mass } = this;
    for (const i of n.border) for (const k of [i - 1, i + 1, i - W, i + W]) if (own[k] === to && t[k] !== WATER && mass[k] === m) return true;
    return false;
  }
  attack(n, to, troops) {
    troops = Math.min(troops, Math.floor(n.troops));
    if (troops < 1) return;
    n.troops -= troops;
    if (to >= 0) {
      const back = this.N[to].attacks.find(a => a.to === n.i);
      if (back) {
        const m = Math.min(back.troops, troops);
        back.troops -= m; troops -= m;
        if (back.troops <= 0) this.N[to].attacks.splice(this.N[to].attacks.indexOf(back), 1);
        if (troops <= 0) return;
      }
    }
    const a = n.attacks.find(q => q.to === to);
    if (a) a.troops += troops; else n.attacks.push({ to, troops });
  }
  cancel(n, to) {
    const a = n.attacks.find(q => q.to === to);
    if (!a) return;
    n.attacks.splice(n.attacks.indexOf(a), 1);
    n.troops += Math.floor(a.troops * 0.8);
  }
  tileCost(n, to, i) {
    const tc = TERRAIN_COST[this.t[i]] * (this.has(n, 'drill') ? 0.85 : 1);
    if (to < 0) return EM.neutralCost * tc;
    const d = this.N[to];
    const dens = d.troops / Math.max(1, d.tiles);
    let c = tc * (5 + dens * 1.1);
    if (d.forts.length) { const { W } = this, x = i % W, y = (i / W) | 0; for (const f of d.forts) if ((f % W - x) ** 2 + (((f / W) | 0) - y) ** 2 <= EM.fortR * EM.fortR) { c *= EM.fortMul; break; } }
    if (this.has(d, 'walls')) c *= 1.25;
    if (d.traitor > this.clock) c *= 0.7;
    return c;
  }
  runAttack(n, a) {
    const { W, own, t, mark, fall } = this;
    if (a.to >= 0 && (!this.N[a.to].alive || this.allied(n, this.N[a.to]))) return false;
    const st = ++this.stamp, cands = [], score = [];
    for (const i of n.border) {
      for (const k of [i - 1, i + 1, i - W, i + W]) {
        if (own[k] !== a.to || t[k] === WATER || (a.to < 0 && fall[k] > this.clock)) continue;
        if (mark[k] !== st) { mark[k] = st; cands.push(k); score.push(0); }
      }
    }
    if (!cands.length) return false;
    const ratio = a.to < 0 ? 1 : a.troops / (a.troops + this.N[a.to].troops * 0.5 + 1);
    const frac = (a.to < 0 ? 0.3 : 0.06 + 0.3 * ratio) * (this.has(n, 'logistics') ? 1.35 : 1);
    const take = Math.max(1, Math.round(cands.length * frac));
    for (let c = 0; c < cands.length; c++) {
      const k = cands[c];
      score[c] = (own[k - 1] === n.i) + (own[k + 1] === n.i) + (own[k - W] === n.i) + (own[k + W] === n.i) + this.rnd() * 1.6 - TERRAIN_COST[t[k]] * 0.4;
    }
    const order = cands.map((_, c) => c).sort((p, q) => score[q] - score[p]);
    const d = a.to >= 0 ? this.N[a.to] : null;
    for (let j = 0; j < take && j < order.length; j++) {
      const k = cands[order[j]];
      if (own[k] !== a.to) continue;
      const cost = this.tileCost(n, a.to, k);
      if (a.troops < cost) { a.troops = 0; return false; }
      a.troops -= cost;
      if (d) d.troops = Math.max(0, d.troops - (d.troops / Math.max(1, d.tiles)) * 0.9);
      this.setOwner(k, n.i);
      if (d && !d.alive) return false;
    }
    return a.troops >= 1;
  }

  // ---------- buildings and research ----------
  price(n, kind) {
    const b = EM.build[kind] || EM.ship;
    return Math.round(b.cost * (1 + b.step * (n.bought[kind] || 0)) * (this.has(n, 'industry') ? 0.75 : 1));
  }
  canBuild(n, i, kind) {
    const { W, t } = this, b = EM.build[kind];
    if (!b) return 'Nothing to build';
    if (!this.has(n, b.tech)) return `Research ${EM.tech[b.tech].name} first`;
    if (!fin(i) || i < 0 || i >= t.length || t[i] === WATER || this.own[i] !== n.i) return 'Build on your own land';
    if (kind === 'port' && !this.coast[i]) return 'A port goes on the coast';
    const x = i % W, y = (i / W) | 0;
    for (const q of this.buildings()) if (Math.abs(q % W - x) <= 2 && Math.abs(((q / W) | 0) - y) <= 2) return 'Too close to another building';
    if (n.gold < this.price(n, kind)) return `Not enough gold (${this.price(n, kind)} needed)`;
    return true;
  }
  build(n, i, kind) {
    const ok = this.canBuild(n, i, kind);
    if (ok !== true) { this.tell(n, ok); return false; }
    n.gold -= this.price(n, kind);
    n.bought[kind]++;
    this.bld[i] = EM.build[kind].k; this.bldList = null;
    if (kind === 'silo' || kind === 'sam') this.ready.set(i, this.clock + 3);
    this.recountBuildings(n);
    this.broadcastState();
    return true;
  }
  canResearch(n, k) {
    const T = EM.tech[k];
    if (!T) return 'No such research';
    if (n.tech.has(k)) return 'Already researched';
    if (T.needs && !n.tech.has(T.needs)) return `Research ${EM.tech[T.needs].name} first`;
    if (n.gold < T.cost) return `Not enough gold (${T.cost} needed)`;
    return true;
  }
  research(n, k) {
    const ok = this.canResearch(n, k);
    if (ok !== true) { this.tell(n, ok); return false; }
    n.gold -= EM.tech[k].cost;
    n.tech.add(k);
    if (k === 'atomics' || k === 'hydrogen') this.event({ k: 'tech', n: n.i, tech: k });     // everyone hears of it
    this.broadcastState();
    return true;
  }

  // ---------- strikes ----------
  launch(n, i, kind) {
    const S = EM.strike[kind], { W, t } = this;
    if (!S) return 'No such weapon';
    if (!this.has(n, S.tech)) return `Research ${EM.tech[S.tech].name} first`;
    if (!fin(i) || i < 0 || i >= t.length) return 'Pick a target on the map';
    if (!n.silos.length) return 'Build a missile silo first';
    const o = this.own[i];
    if (o === n.i && kind === 'missile') return 'That is your own land';
    if (o >= 0 && o !== n.i && this.allied(n, this.N[o])) return `You are allied with ${this.N[o].name}`;
    if (n.gold < S.cost) return `Not enough gold (${S.cost} needed)`;
    const tx = i % W, ty = (i / W) | 0;
    let silo = -1, best = 1e18;
    for (const s of n.silos) {
      if ((this.ready.get(s) || 0) > this.clock) continue;
      const d = (s % W - tx) ** 2 + (((s / W) | 0) - ty) ** 2;
      if (d < best) { best = d; silo = s; }
    }
    if (silo < 0) return 'Your silos are reloading';
    n.gold -= S.cost;
    n.stats.strikes++;
    this.ready.set(silo, this.clock + EM.siloReload);
    const dist = Math.sqrt(best), dur = (kind === 'missile' ? 2.5 : 4.5) + dist / (kind === 'missile' ? 35 : 28);
    const m = { id: this.missileId++, n: n.i, kind, from: silo, to: i, t: 0, dur, tried: false };
    this.missiles.push(m);
    if (kind !== 'missile') {
      // a nuke: everyone hears of it (the target's people get a warning)
      this.event({ k: 'launch', n: n.i, kind, at: o, x: tx, y: ty });
    } else if (o >= 0 && this.N[o].id) this.s.send(this.N[o].id, { t: 'emEv', k: 'incoming', n: n.i, kind, x: tx, y: ty });
    return true;
  }
  missilePos(m) {
    const W = this.W, f = Math.min(1, m.t / m.dur);
    return { x: (m.from % W) * (1 - f) + (m.to % W) * f, y: ((m.from / W) | 0) * (1 - f) + ((m.to / W) | 0) * f };
  }
  stepMissiles(dt) {
    const { W } = this;
    for (const m of [...this.missiles]) {
      m.t += dt;
      // coming down: SAM sites round the target (not the launcher's or its allies') get one try each
      if (!m.tried && m.t >= m.dur * 0.6) {
        m.tried = true;
        const tx = m.to % W, ty = (m.to / W) | 0, L = this.N[m.n];
        let down = false;
        for (const q of this.N) {
          if (!q.alive || q === L || this.allied(L, q) || down) continue;
          for (const s of q.sams) {
            if ((this.ready.get(s) || 0) > this.clock) continue;
            if ((s % W - tx) ** 2 + (((s / W) | 0) - ty) ** 2 > EM.samR * EM.samR) continue;
            this.ready.set(s, this.clock + EM.samReload);
            if (this.rnd() < EM.strike[m.kind].sam) {
              down = true; q.stats.shot++;
              const p = this.missilePos(m);
              this.event({ k: 'shot', n: m.n, by: q.i, kind: m.kind, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, sx: s % W, sy: (s / W) | 0 });
              break;
            }
          }
        }
        if (down) { this.missiles.splice(this.missiles.indexOf(m), 1); continue; }
      }
      if (m.t < m.dur) continue;
      this.missiles.splice(this.missiles.indexOf(m), 1);
      this.impact(m);
    }
  }
  impact(m) {
    const { W, H, t, own } = this, S = EM.strike[m.kind], R = S.r;
    const cx = m.to % W, cy = (m.to / W) | 0;
    const lost = new Map(), hit = [];
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const d2 = dx * dx + dy * dy;
      if (d2 > R * R) continue;
      const k = y * W + x;
      if (t[k] === WATER) continue;
      hit.push(k);
      if (this.bld[k]) this.wreck(k);
      const o = own[k];
      if (o >= 0) lost.set(o, (lost.get(o) || 0) + 1);
    }
    // troops lost where it hit
    for (const [o, c] of lost) {
      const d = this.N[o], dens = d.troops / Math.max(1, d.tiles);
      d.troops = Math.max(0, d.troops - dens * c * (m.kind === 'missile' ? 3 : 2.5));
    }
    if (m.kind !== 'missile') {
      // a nuclear strike: the land in the middle is wiped clean (the edge ragged) and nobody can take it for a while
      const until = this.clock + S.fall;
      this.blame = m.n;
      for (const k of hit) {
        const dx = k % W - cx, dy = ((k / W) | 0) - cy, d = Math.sqrt(dx * dx + dy * dy) / R;
        if (d > 0.72 && this.rnd() < (d - 0.72) / 0.28) continue;
        this.fall[k] = until;
        if (own[k] >= 0) this.setOwner(k, -1);
      }
      this.blame = null;
      this.zones.push({ x: cx, y: cy, r: R, until });
      // ships caught in the blast sink
      for (const s of [...this.ships]) { const p = this.shipPos(s); if ((p.x - cx) ** 2 + (p.y - cy) ** 2 <= R * R) this.sinkShip(s, m.n); }
      for (const b of [...this.boats]) { const p = this.boatPos(b); if ((p.x - cx) ** 2 + (p.y - cy) ** 2 <= R * R) { this.boats.splice(this.boats.indexOf(b), 1); this.event({ k: 'sunk', n: b.n, by: m.n }); } }
      this.broadcastState();
    }
    this.event({ k: 'boom', n: m.n, kind: m.kind, x: cx, y: cy, r: R });
  }

  // ---------- boats ----------
  sendBoat(n, i, troops) {
    if (!n.ports.length) return 'No border there. Build a port on your coast to send boats';
    if (this.boats.filter(b => b.n === n.i).length >= EM.maxBoats + (this.has(n, 'navigation') ? 2 : 0)) return 'Too many boats at sea at once';
    if (troops < EM.minBoat) return 'Too few troops for a boat';
    const { W, H, t, own, coast } = this, to = own[i];
    let land = -1, best = 1e9;
    const x0 = i % W, y0 = (i / W) | 0;
    for (let dy = -18; dy <= 18; dy++) for (let dx = -18; dx <= 18; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = y * W + x;
      if (!coast[k] || own[k] !== to || (to < 0 && this.fall[k] > this.clock)) continue;
      const d = dx * dx + dy * dy;
      if (d < best) { best = d; land = k; }
    }
    if (land < 0) return 'No coast to land on near there';
    const starts = new Map();
    for (const p of n.ports) for (const k of [p - 1, p + 1, p - W, p + W]) if (t[k] === WATER) starts.set(k, p);
    const path = this.seaPath([land - 1, land + 1, land - W, land + W].filter(k => t[k] === WATER), (k) => starts.has(k));
    if (!path) return 'Your ports can\'t sail there';
    path.reverse();
    path.unshift(starts.get(path[0]));
    path.push(land);
    n.troops -= troops;
    this.boats.push({ id: this.boatId++, n: n.i, troops, start: troops, path, p: 0, to: land, slow: 0 });
    return true;
  }
  // a search over the water from `from` (tiles) until goal(k) is true: the path [from … goal], or null
  seaPath(from, goal, limit = Infinity) {
    const { W, t } = this, prev = this.prevBuf || (this.prevBuf = new Int32Array(t.length)), st = ++this.stamp, mark = this.mark, queue = [];
    for (const k of from) if (t[k] === WATER && mark[k] !== st) { mark[k] = st; prev[k] = -1; queue.push(k); }
    for (let q = 0; q < queue.length && q < limit; q++) {
      const k = queue[q];
      if (goal(k)) { const path = []; for (let j = k; j !== -1; j = prev[j]) path.push(j); return path.reverse(); }
      const x = k % W;
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < t.length && t[m] === WATER && mark[m] !== st) { mark[m] = st; prev[m] = k; queue.push(m); }
    }
    return null;
  }
  pathPos(path, p) {
    const W = this.W, k = Math.min(path.length - 1, Math.floor(p)), f = Math.min(1, Math.max(0, p - k)), a = path[k], c = path[Math.min(path.length - 1, k + 1)];
    return { x: (a % W) * (1 - f) + (c % W) * f, y: ((a / W) | 0) * (1 - f) + ((c / W) | 0) * f };
  }
  boatPos(b) { return this.pathPos(b.path, b.p); }
  stepBoats(dt) {
    for (const b of [...this.boats]) {
      const n = this.N[b.n];
      if (!n.alive) { this.boats.splice(this.boats.indexOf(b), 1); continue; }
      // under a warship's fire a boat crawls (it has to turn and weave)
      b.p += EM.boatSpeed * (this.has(n, 'navigation') ? 1.5 : 1) * (b.slow > 0 ? EM.ship.slow : 1) * dt;
      b.slow = Math.max(0, b.slow - dt);
      if (b.p < b.path.length - 1) continue;
      this.boats.splice(this.boats.indexOf(b), 1);
      const to = this.own[b.to];
      if (to === n.i || (to >= 0 && this.allied(n, this.N[to]))) { n.troops += b.troops; continue; }
      if (to < 0 && this.fall[b.to] > this.clock) { n.troops += b.troops * 0.5; continue; }
      const cost = this.tileCost(n, to, b.to) * 1.5;
      if (b.troops < cost) { this.event({ k: 'failed', n: n.i, to }); continue; }
      b.troops -= cost;
      if (to >= 0) { const d = this.N[to]; d.troops = Math.max(0, d.troops - d.troops / Math.max(1, d.tiles)); }
      this.setOwner(b.to, n.i);
      if (to >= 0 && !this.N[to].alive) { n.troops += b.troops; continue; }
      const a = n.attacks.find(q => q.to === to);
      if (a) a.troops += b.troops; else n.attacks.push({ to, troops: b.troops });
    }
  }

  // ---------- warships ----------
  // a tap with the navy tool: your port = build a warship there; water = send your nearest warship on that sea there
  shipOrder(n, i) {
    const { t, W } = this;
    if (!fin(i) || i < 0 || i >= t.length) return 'Tap one of your ports, or the sea';
    if (t[i] !== WATER) {
      if (this.bld[i] !== 3 || this.own[i] !== n.i) return 'Tap one of your ports to build a warship';
      if (this.ships.filter(s => s.n === n.i).length >= EM.ship.max) return `At most ${EM.ship.max} warships`;
      const price = this.price(n, 'ship');
      if (n.gold < price) return `Not enough gold (${price} needed)`;
      const sea = [i - 1, i + 1, i - W, i + W].find(k => t[k] === WATER && this.water.sizes[this.water.body[k]] >= 40);
      if (sea == null) return 'That port has no open sea';
      n.gold -= price; n.bought.ship++;
      const hp = EM.ship.hp * (this.has(n, 'steel') ? 1.5 : 1);
      this.ships.push({ id: this.shipId++, n: n.i, home: sea, path: [sea], p: 0, hp, max: hp, goal: -1, foe: null, repath: 0 });
      return true;
    }
    const mine = this.ships.filter(s => s.n === n.i && this.water.body[this.shipTile(s)] === this.water.body[i]);
    if (!mine.length) return this.ships.some(s => s.n === n.i) ? 'None of your warships is on that sea' : 'You have no warships: tap one of your ports to build one';
    const x = i % W, y = (i / W) | 0;
    mine.sort((a, b) => { const p = this.shipPos(a), q = this.shipPos(b); return ((p.x - x) ** 2 + (p.y - y) ** 2) - ((q.x - x) ** 2 + (q.y - y) ** 2); });
    const s = mine[0];
    s.goal = i; s.home = i; s.foe = null;
    this.routeShip(s, i);
    return true;
  }
  shipTile(s) { const k = Math.min(s.path.length - 1, Math.round(s.p)); return s.path[k]; }
  shipPos(s) { return this.pathPos(s.path, s.p); }
  routeShip(s, goal) {
    const from = this.shipTile(s), W = this.W, gx = goal % W, gy = (goal / W) | 0;
    const path = this.seaPath([from], (k) => k === goal || (Math.abs(k % W - gx) <= 1 && Math.abs(((k / W) | 0) - gy) <= 1), 40000);
    s.path = path || [from]; s.p = 0;
  }
  sinkShip(s, by) {
    const k = this.ships.indexOf(s);
    if (k < 0) return;
    this.ships.splice(k, 1);
    if (by >= 0 && this.N[by]) this.N[by].stats.sunk++;
    const p = this.shipPos(s);
    this.event({ k: 'shipSunk', n: s.n, by, x: Math.round(p.x), y: Math.round(p.y) });
  }
  enemy(a, b) { return a !== b && !this.allied(this.N[a], this.N[b]); }
  // where to meet a boat: the first point on its way the warship can reach before it does (else where it lands)
  intercept(s, p, b) {
    const W = this.W, sp = EM.boatSpeed * (this.has(this.N[b.n], 'navigation') ? 1.5 : 1), last = b.path.length - 1;
    for (let j = Math.ceil(b.p); j <= last; j++) {
      const k = b.path[j], x = k % W, y = (k / W) | 0, d = Math.sqrt((x - p.x) ** 2 + (y - p.y) ** 2) - EM.ship.range * 0.6;
      if (d / EM.ship.speed <= (j - b.p) / sp) return { x, y };
    }
    const k = b.path[Math.max(0, last - 1)];
    return { x: k % W, y: (k / W) | 0 };
  }
  stepShips(dt) {
    const S = EM.ship, { W, t } = this;
    for (const s of [...this.ships]) {
      const n = this.N[s.n];
      if (!n.alive) { this.ships.splice(this.ships.indexOf(s), 1); continue; }
      const p = this.shipPos(s), body = this.water.body[this.shipTile(s)], mul = this.has(n, 'steel') ? 1.5 : 1;
      // fight: enemy boats and warships in range
      let fought = false;
      for (const b of [...this.boats]) {
        if (!this.enemy(s.n, b.n)) continue;
        const q = this.boatPos(b);
        if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 > S.range * S.range) continue;
        b.troops -= (S.boatDmg + S.boatPct * b.start) * mul * dt; b.slow = 0.25; fought = true;
        if (b.troops <= 0) { this.boats.splice(this.boats.indexOf(b), 1); n.stats.sunk++; this.event({ k: 'sunk', n: b.n, by: s.n }); }
        break;
      }
      if (!fought) for (const o of this.ships) {
        if (o === s || !this.enemy(s.n, o.n)) continue;
        const q = this.shipPos(o);
        if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 > S.range * S.range) continue;
        o.hp -= S.shipDmg * mul * dt; fought = true;
        if (o.hp <= 0) this.sinkShip(o, s.n);
        break;
      }
      // where to: the nearest enemy boat or warship it can see, else its patrol spot
      if ((s.repath -= dt) <= 0) {
        s.repath = 1.2 + this.rnd() * 0.6;
        let foe = null, fd = S.see * S.see;
        for (const b of this.boats) {
          if (!this.enemy(s.n, b.n)) continue;
          const q = this.boatPos(b), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2;
          if (d < fd) { fd = d; foe = this.intercept(s, p, b); }
        }
        for (const o of this.ships) { if (o === s || !this.enemy(s.n, o.n)) continue; const q = this.shipPos(o), d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2; if (d < fd) { fd = d; foe = q; } }
        if (foe) {
          const k = Math.round(foe.y) * W + Math.round(foe.x);
          if (t[k] === WATER && this.water.body[k] === body && k !== s.path[s.path.length - 1]) this.routeShip(s, k);
        } else if (s.p >= s.path.length - 1) {
          // patrol round its spot
          const hx = s.home % W, hy = (s.home / W) | 0;
          for (let k = 0; k < 12; k++) {
            const x = hx + Math.round((this.rnd() - 0.5) * 2 * S.patrol), y = hy + Math.round((this.rnd() - 0.5) * 2 * S.patrol), j = y * W + x;
            if (x < 0 || y < 0 || x >= W || y >= this.H || t[j] !== WATER || this.water.body[j] !== body) continue;
            this.routeShip(s, j); break;
          }
        }
      }
      if (!fought) s.p = Math.min(s.path.length - 1, s.p + S.speed * dt);
    }
  }

  // ---------- diplomacy ----------
  allied(a, b) { return !!a && !!b && a.allies.has(b.i); }
  ask(n, j) {
    const o = this.N[j];
    if (!o || o === n || !o.alive || this.allied(n, o)) return;
    if (n.traitor > this.clock) { this.tell(n, 'Nobody trusts a traitor: wait a while'); return; }
    if (o.traitor > this.clock) { this.tell(n, `${o.name} just betrayed an ally: nobody can ally with them yet`); return; }
    if (n.allies.size >= EM.maxAllies) { this.tell(n, `At most ${EM.maxAllies} allies`); return; }
    if (o.allies.size >= EM.maxAllies) { this.tell(n, `${o.name} already has ${EM.maxAllies} allies`); return; }
    if ((o.asks.get(n.i) || 0) > this.clock) { this.makeAlly(n, o); return; }
    if ((n.asks.get(j) || 0) > this.clock) { this.tell(n, `Still waiting for ${o.name}`); return; }
    n.asks.set(j, this.clock + EM.askTime);
    if (o.bot) { o.answer = o.answer || []; o.answer.push({ from: n.i, at: this.clock + 1 + this.rnd() * 2 }); }
    else if (o.id) this.s.send(o.id, { t: 'emAsk', from: n.i });
    this.tell(n, `Alliance asked of ${o.name}`);
  }
  deny(n, j) {
    const o = this.N[j];
    if (!o || !(o.asks.get(n.i) > this.clock)) return;
    o.asks.delete(n.i);
    this.tell(o, `${n.name} said no to an alliance`);
  }
  makeAlly(a, b) {
    a.allies.add(b.i); b.allies.add(a.i);
    a.asks.delete(b.i); b.asks.delete(a.i);
    a.embargo.delete(b.i); b.embargo.delete(a.i);
    for (const [x, y] of [[a, b], [b, a]]) { const at = x.attacks.find(q => q.to === y.i); if (at) { x.attacks.splice(x.attacks.indexOf(at), 1); x.troops += at.troops; } }
    this.event({ k: 'ally', a: a.i, b: b.i });
    this.broadcastState();
    this.checkEnd();
  }
  breakAlly(n, j) {
    const o = this.N[j];
    if (!o || !this.allied(n, o)) return;
    n.allies.delete(j); o.allies.delete(n.i);
    n.traitor = this.clock + EM.traitorTime;
    this.event({ k: 'break', a: n.i, b: j });
    this.broadcastState();
  }
  // gold or troops to an ally (r = share of yours)
  give(n, j, kind, r) {
    const o = this.N[j];
    if (!o || !o.alive || !this.allied(n, o)) { this.tell(n, 'You can only send help to an ally'); return; }
    r = fin(r) ? Math.max(0.05, Math.min(1, r)) : 0.25;
    if (kind === 'gold') {
      const g = Math.floor(n.gold * r);
      if (g < 1) return;
      n.gold -= g; o.gold += g;
      this.event({ k: 'gift', a: n.i, b: j, gold: g });
    } else {
      const tr = Math.floor(n.troops * r);
      if (tr < 1) return;
      n.troops -= tr; o.troops += tr;
      this.event({ k: 'gift', a: n.i, b: j, troops: tr });
    }
  }
  toggleEmbargo(n, j) {
    const o = this.N[j];
    if (!o || o === n) return;
    if (n.embargo.has(j)) { n.embargo.delete(j); this.event({ k: 'embargo', a: n.i, b: j, on: 0 }); }
    else {
      if (this.allied(n, o)) { this.tell(n, 'You can\'t cut trade with an ally'); return; }
      n.embargo.add(j); this.event({ k: 'embargo', a: n.i, b: j, on: 1 });
    }
    this.updateTrade();
    this.broadcastState();
  }
  say(n, k, j) {
    if (!Number.isInteger(k) || k < 0 || k >= EM_SAYS.length) return;
    if (this.clock - n.said < EM.sayGap) return;
    n.said = this.clock;
    const e = { t: 'emEv', k: 'say', from: n.i, m: k, n: fin(j) && this.N[j] ? j : -1 };
    if (k === SAY_ALLIES) {
      if (e.n < 0) return;
      for (const q of [n, ...[...n.allies].map(i => this.N[i])]) if (q.id && !q.bot) this.s.send(q.id, e);
      return;
    }
    this.s.broadcast(e);
  }
  // who trades with whom: neighbours by land, and nations that both have ports; not while at war or under embargo
  updateTrade() {
    const { W, own, t } = this;
    const nb = this.N.map(() => new Set());
    for (const n of this.N) {
      if (!n.alive) continue;
      for (const i of n.border) for (const k of [i - 1, i + 1, i - W, i + W]) { const o = own[k]; if (o >= 0 && o !== n.i && t[k] !== WATER) nb[n.i].add(o); }
    }
    for (const n of this.N) {
      if (!n.alive) { n.partners = 0; continue; }
      let p = 0;
      for (const o of this.N) {
        if (o === n || !o.alive || n.embargo.has(o.i) || o.embargo.has(n.i)) continue;
        if (n.attacks.some(a => a.to === o.i) || o.attacks.some(a => a.to === n.i)) continue;
        if (!nb[n.i].has(o.i) && !(n.ports.length && o.ports.length)) continue;
        p += this.allied(n, o) ? 2 : 1;
      }
      n.partners = p;
    }
  }
  goldMul(n) {
    let m = 1 + Math.min(EM.tradeMax, n.partners * EM.trade);
    if (this.has(n, 'trade')) m *= 1.3;
    if (n.traitor > this.clock) m *= 0.5;
    return m;
  }

  // ---------- the bot nations ----------
  botThink(n) {
    const L = BOT[this.level], { W, own, t } = this;
    if (n.answer && n.answer.length) {
      for (const q of [...n.answer]) {
        if (q.at > this.clock) continue;
        n.answer.splice(n.answer.indexOf(q), 1);
        const o = this.N[q.from];
        if (!o.alive || !((o.asks.get(n.i) || 0) > this.clock)) continue;
        const yes = n.allies.size < EM.maxAllies && o.allies.size < EM.maxAllies && o.traitor <= this.clock && (o.troops > n.troops * 0.8 || this.rnd() < L.ally + 0.1);
        if (yes) this.makeAlly(n, o); else this.deny(n, o.i);
      }
    }
    let neutral = false;
    const nbs = new Set();
    for (const i of n.border) for (const k of [i - 1, i + 1, i - W, i + W]) { if (t[k] === WATER) continue; const o = own[k]; if (o < 0) { if (this.fall[k] <= this.clock) neutral = true; } else if (o !== n.i) nbs.add(o); }
    // research: the next on its list it can do (it saves up for it)
    const goal = BOT_TECH.find(k => !n.tech.has(k) && (!EM.tech[k].needs || n.tech.has(EM.tech[k].needs)));
    if (goal && this.rnd() < L.tech && n.gold >= EM.tech[goal].cost) this.research(n, goal);
    // gold kept back from cities: for that research, and for a nuke once it has atomics
    const keep = (goal && this.rnd() < L.tech ? EM.tech[goal].cost * 0.8 : 0) + (this.has(n, 'atomics') && this.clock >= L.nukeAt - 120 ? EM.strike.nuke.cost : 0);
    // build
    if (this.rnd() < L.build) {
      const strong = [...nbs].map(j => this.N[j]).filter(o => !this.allied(n, o) && o.troops > n.troops * 0.8);
      const nukes = this.N.some(o => o !== n && o.alive && o.tech.has('atomics') && !this.allied(n, o));
      if (this.has(n, 'radar') && nukes && n.sams.length < 1 + (this.level === 'hard' ? 2 : 0) && n.gold >= this.price(n, 'sam')) this.botBuild(n, 'sam');
      else if (this.has(n, 'rocketry') && n.silos.length < (this.level === 'hard' ? 2 : 1) && n.gold >= this.price(n, 'silo')) this.botBuild(n, 'silo');
      else if (strong.length && this.rnd() < L.forts && n.gold >= this.price(n, 'fort')) this.botBuild(n, 'fort', true);
      else if (!neutral && !n.ports.length && n.gold >= this.price(n, 'port')) this.botBuild(n, 'port');
      else if (n.ports.length && this.ships.filter(s => s.n === n.i).length < L.ships && this.boats.some(b => this.enemy(n.i, b.n)) && n.gold >= this.price(n, 'ship')) this.shipOrder(n, n.ports[Math.floor(this.rnd() * n.ports.length)]);
      else if (n.gold >= this.price(n, 'city') + keep) this.botBuild(n, 'city');
    }
    // strikes
    if (n.silos.length) this.botStrike(n, L, nbs);
    // help an ally under attack
    for (const j of n.allies) {
      const o = this.N[j];
      if (o.alive && this.N.some(q => q.attacks.some(a => a.to === j)) && n.troops > n.cap * 0.8 && this.rnd() < 0.1) { this.give(n, j, 'troops', 0.2); break; }
    }
    const busy = n.attacks.reduce((s, a) => s + a.troops, 0);
    if (busy > n.troops * 1.5) return;
    if (neutral && n.troops > n.cap * L.expandAt) { this.attack(n, -1, Math.floor(n.troops * L.expandR)); return; }
    if (n.troops > n.cap * L.warAt) {
      const full = n.troops > n.cap * 0.92;
      let pick = null;
      for (const j of nbs) {
        const o = this.N[j];
        if (this.allied(n, o) || (o.human && this.clock < L.grace)) continue;
        if ((full || o.troops < n.troops * L.dare) && (!pick || o.troops / Math.max(1, o.tiles) < pick.troops / Math.max(1, pick.tiles))) pick = o;
      }
      if (pick) { this.attack(n, pick.i, Math.floor(n.troops * L.warR)); return; }
      if (n.ports.length && this.rnd() < L.boat && !this.boats.some(b => b.n === n.i)) {
        for (let k = 0; k < 40; k++) {
          const i = Math.floor(this.rnd() * t.length);
          if (!this.coast[i] || own[i] === n.i) continue;
          const o = own[i] >= 0 ? this.N[own[i]] : null;
          if (o && (this.allied(n, o) || o.troops > n.troops * L.dare || (o.human && this.clock < L.grace))) continue;
          if (this.landBorder(n, own[i], this.mass[i])) continue;
          if (this.sendBoat(n, i, Math.floor(n.troops * L.warR)) === true) return;
        }
      }
    }
    if (n.allies.size < EM.maxAllies && n.traitor <= this.clock && this.rnd() < L.ally * 0.12) {
      for (const j of nbs) { const o = this.N[j]; if (!this.allied(n, o) && o.traitor <= this.clock && o.allies.size < EM.maxAllies && o.troops > n.troops * 1.8 && !((n.asks.get(j) || 0) > this.clock)) { this.ask(n, j); break; } }
    }
  }
  // a bot with a silo: a nuke at the leader (or its strongest enemy neighbour), or a missile at a fort / SAM / silo
  botStrike(n, L, nbs) {
    if (this.rnd() > 0.35) return;
    const free = n.silos.some(s => (this.ready.get(s) || 0) <= this.clock);
    if (!free) return;
    const may = (o) => o && o.alive && o !== n && !this.allied(n, o) && (!o.human || this.clock >= L.grace);
    const lead = this.N.filter(o => o.alive).sort((a, b) => b.tiles - a.tiles)[0];
    for (const kind of ['hbomb', 'nuke']) {
      if (!this.has(n, EM.strike[kind].tech) || n.gold < EM.strike[kind].cost || this.clock < L.nukeAt) continue;
      let target = may(lead) && lead.tiles > Math.max(n.tiles * 1.3, this.map.land * 0.15) ? lead : null;
      if (!target) for (const j of nbs) { const o = this.N[j]; if (may(o) && (!target || o.tiles > target.tiles) && o.tiles > n.tiles * 0.7) target = o; }
      if (!target || (target.human && this.clock < L.nukeAt + 60)) continue;
      if (kind === 'nuke' && this.has(n, 'hydrogen') && n.gold < EM.strike.hbomb.cost && this.rnd() < 0.5) continue;     // (rather save for the big one)
      const i = this.bestBlast(n, target, EM.strike[kind].r);
      if (i >= 0 && this.launch(n, i, kind) === true) return;
    }
    // (with atomics in reach, it saves up for the nuke instead of firing small missiles)
    const saving = this.has(n, 'atomics') && this.clock >= L.nukeAt - 120 && n.gold < EM.strike.nuke.cost * 1.3;
    if (!saving && this.has(n, 'rocketry') && n.gold >= EM.strike.missile.cost * 2 && this.clock >= L.missileAt && this.rnd() < 0.35) {
      for (const j of nbs) {
        const o = this.N[j];
        if (!may(o)) continue;
        const goal = [...o.sams, ...o.silos, ...o.forts];
        if (!goal.length) continue;
        if (this.launch(n, goal[Math.floor(this.rnd() * goal.length)], 'missile') === true) return;
      }
    }
  }
  // where a blast of radius R hits most of `o`'s land and little of ours or our allies'
  bestBlast(n, o, R) {
    const { W, own } = this, tiles = [];
    for (let k = 0; k < 400 && tiles.length < 24; k++) { const i = Math.floor(this.rnd() * own.length); if (own[i] === o.i) tiles.push(i); }
    let best = -1, bs = 0;
    for (const i of tiles) {
      const cx = i % W, cy = (i / W) | 0;
      let sc = 0;
      for (let dy = -R; dy <= R; dy += 3) for (let dx = -R; dx <= R; dx += 3) {
        if (dx * dx + dy * dy > R * R) continue;
        const x = cx + dx, y = cy + dy;
        if (x < 0 || y < 0 || x >= W || y >= this.H) continue;
        const w = own[y * W + x];
        if (w === o.i) sc += 1 + (this.bld[y * W + x] ? 4 : 0);
        else if (w === n.i || (w >= 0 && this.allied(n, this.N[w]))) sc -= 3;
      }
      if (sc > bs) { bs = sc; best = i; }
    }
    return best;
  }
  botBuild(n, kind, front = false) {
    const own = this.own, list = [];
    for (let k = 0; k < 50; k++) {
      const i = Math.floor(this.rnd() * own.length);
      if (own[i] !== n.i) continue;
      if (kind === 'port' && !this.coast[i]) continue;
      if ((kind === 'city' || kind === 'silo' || kind === 'sam') && n.border.has(i)) continue;
      if (front !== n.border.has(i) && kind === 'fort') continue;
      if (this.canBuild(n, i, kind) === true) list.push(i);
      if (list.length >= 3) break;
    }
    if (list.length) this.build(n, list[0], kind);
    else if (kind === 'port' || kind === 'fort') {
      for (const i of n.border) if ((kind !== 'port' || this.coast[i]) && this.canBuild(n, i, kind) === true) { this.build(n, i, kind); return; }
      if (kind === 'port') for (let i = 0; i < own.length; i++) if (own[i] === n.i && this.coast[i] && this.canBuild(n, i, kind) === true) { this.build(n, i, kind); return; }
    }
  }

  // ---------- the clock ----------
  tick(dt) {
    if (this.ph === 'over') return;
    this.acc += Math.min(dt, 0.5);
    while (this.acc >= EM.step) { this.acc -= EM.step; this.step(EM.step); if (this.ph === 'over') return; }
  }
  step(dt) {
    this.clock += dt; this.phT += dt;
    if (this.ph === 'spawn') {
      if (this.phT >= (this.cfg.spawnTime ?? EM.spawnTime)) {
        for (const n of this.N) if (!n.spawned) this.botSpawn(n);
        this.ph = 'play'; this.phT = 0; this.clock = 0;
        this.event({ k: 'go' });
        this.updateTrade();
        this.broadcastState();
      }
      this.send();
      return;
    }
    if ((this.tradeT -= dt) <= 0) { this.tradeT = 2; this.updateTrade(); }
    for (const n of this.N) {
      if (!n.alive) continue;
      n.cap = (1200 + 55 * Math.pow(n.tiles, 0.82) + EM.cityCap * n.cities) * (this.has(n, 'conscription') ? 1.2 : 1);
      if (n.troops < n.cap) n.troops += (10 + Math.pow(n.troops, 0.72) / 3) * (1 - n.troops / n.cap) * (this.has(n, 'farming') ? 1.3 : 1) * dt;
      else n.troops -= (n.troops - n.cap) * 0.02 * dt;
      n.gold += (2 + n.tiles * 0.012 + n.cities * EM.cityGold) * this.goldMul(n) * dt;
    }
    for (const n of this.N) {
      if (!n.alive) continue;
      for (const a of [...n.attacks]) {
        if (!n.alive) break;
        if (!this.runAttack(n, a)) { const k = n.attacks.indexOf(a); if (k >= 0) { n.attacks.splice(k, 1); n.troops += Math.max(0, a.troops); } }
      }
    }
    this.stepBoats(dt);
    this.stepShips(dt);
    this.stepMissiles(dt);
    const before = this.zones.length;
    this.zones = this.zones.filter(z => z.until > this.clock);
    if (this.zones.length !== before) this.bldDirty = true;
    for (const n of this.N) if (n.alive && n.bot && (n.think -= dt) <= 0) { n.think = BOT[this.level].think * (0.7 + this.rnd() * 0.6); this.botThink(n); }
    if (this.bldDirty) { this.bldDirty = false; this.broadcastState(); }
    this.send();
    this.checkEnd();
  }
  eliminate(n, by) {
    n.alive = false; n.outAt = this.clock; n.by = by;
    n.attacks = []; n.troops = 0;
    for (const o of this.N) { o.allies.delete(n.i); n.allies.delete(o.i); o.attacks = o.attacks.filter(a => a.to !== n.i || (o.troops += a.troops, false)); }
    this.ships = this.ships.filter(s => s.n !== n.i);
    this.boats = this.boats.filter(b => b.n !== n.i);
    if (by >= 0) { this.N[by].gold += n.gold; this.N[by].stats.conquered++; }
    n.gold = 0;
    this.event({ k: 'out', n: n.i, by });
    this.broadcastState();
  }
  checkEnd() {
    if (this.ph !== 'play') return;
    const alive = this.N.filter(n => n.alive);
    const top = alive.slice().sort((a, b) => b.tiles - a.tiles)[0];
    let reason = null;
    if (alive.length <= 1) reason = 'last';
    else if (top && top.tiles >= this.map.land * EM.winShare) reason = 'land';
    else if (alive.every(a => alive.every(b => a === b || this.allied(a, b)))) reason = 'bloc';     // everyone left is allied: they win together
    else if (this.clock >= this.matchTime()) reason = 'time';
    else if (this.hadHuman && !alive.some(n => n.human && n.id)) reason = 'out';
    if (!reason) return;
    this.ph = 'over';
    this.send();
    this.s.emOver(this.results(reason));
  }
  results(reason) {
    const land = this.map.land;
    const st = this.N.map(n => ({ n: n.i, id: n.id, name: n.name, bot: n.bot && !n.human, alive: n.alive, tiles: n.tiles, pct: Math.round(1000 * n.tiles / land) / 10, peak: Math.round(1000 * n.peak / land) / 10, out: n.outAt, ...n.stats, tech: n.tech.size, allies: [...n.allies] }));
    st.sort((a, b) => (b.alive - a.alive) || (b.tiles - a.tiles) || ((b.out || 0) - (a.out || 0)) || (b.peak - a.peak));
    const top = st[0];
    // the winner and, unless one nation won alone by land, its allies with it
    const winners = !top ? [] : reason === 'bloc' ? st.filter(r => r.alive).map(r => r.n) : reason === 'land' || reason === 'last' ? [top.n] : [top.n, ...top.allies];
    return { standings: st, reason, winner: top ? top.n : -1, winners, map: this.map.name, time: Math.round(this.clock) };
  }

  // ---------- to the screens ----------
  event(e) { this.s.broadcast({ t: 'emEv', ...e }); }
  nationsInfo() {
    return this.N.map(n => ({ i: n.i, id: n.id, name: n.name, bot: n.bot, human: n.human, alive: n.alive, spawn: n.spawn,
      allies: [...n.allies], embargo: [...n.embargo], traitor: n.traitor > this.clock ? Math.ceil(n.traitor - this.clock) : 0,
      bought: n.bought, tech: [...n.tech], partners: n.partners, by: n.by }));
  }
  state(full = false) {
    const s = { ph: this.ph, t: Math.round(this.phT * 10) / 10, clock: Math.round(this.clock * 10) / 10, nations: this.nationsInfo(), bld: this.buildings().map(i => [i, this.bld[i]]),
      zones: this.zones.map(z => [z.x, z.y, z.r, Math.round(z.until * 10) / 10]), spawnTime: this.cfg.spawnTime ?? EM.spawnTime, matchTime: this.matchTime() };
    if (full) Object.assign(s, { map: { id: this.map.id, name: this.map.name, W: this.W, H: this.H, t: rle(this.t), land: this.map.land }, own: rle(this.own) });
    return s;
  }
  broadcastState() { this.s.broadcast({ t: 'em', s: this.state() }); }
  send() {
    const nums = [];
    for (const n of this.N) nums.push(Math.floor(n.troops), Math.floor(n.gold), n.tiles, Math.floor(n.cap), Math.round(this.goldMul(n) * 100));
    const atk = [];
    for (const n of this.N) for (const a of n.attacks) atk.push(n.i, a.to, Math.floor(a.troops));
    const boats = [];
    for (const b of this.boats) { const p = this.boatPos(b); boats.push(b.id, b.n, Math.round(p.x * 10), Math.round(p.y * 10), Math.floor(b.troops)); }
    const ships = [];
    for (const s of this.ships) { const p = this.shipPos(s); ships.push(s.id, s.n, Math.round(p.x * 10), Math.round(p.y * 10), Math.round(100 * s.hp / s.max)); }
    const mis = [];
    for (const m of this.missiles) mis.push(m.id, m.n, EM_STRIKES.indexOf(m.kind), m.from, m.to, Math.round(m.t * 100), Math.round(m.dur * 100));
    // silos and SAM sites still reloading: [tile, tenths of a second left]
    const rel = [];
    for (const [i, at] of this.ready) if (at > this.clock && this.bld[i]) rel.push(i, Math.ceil((at - this.clock) * 10));
    this.s.broadcast({ t: 'emt', c: this.changes, n: nums, a: atk, b: boats, w: ships, m: mis, r: rel, ph: this.ph, pt: Math.round(this.phT * 10) / 10, clock: Math.round(this.clock * 10) / 10 });
    this.changes = [];
  }
}
