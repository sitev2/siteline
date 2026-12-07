// Conquest (experimental, test account only) on the host: the host's browser and the home server. Owns the map, every
// nation's troops and gold, the attacks pushing borders tile by tile, buildings, boats, alliances and the bot nations.
// Screens only send what their player asks for (cqSpawn / cqAttack / cqCancel / cqBuild / cqAlly / cqDeny / cqBreak)
// and draw what comes back: every tick (10 a second) the tiles that changed hands, everyone's numbers and the boats.
import { makeCqMap, waterBodies, rle, WATER, TERRAIN_COST, CQ_MAPS, cqMapName } from './cqmap.js';

export const CQ = {
  maxNations: 12,
  nations: [4, 6, 8, 10, 12],     // nations in a game (players + bots), lobby / Practice choice
  spawnTime: 15,                   // s to pick where you start
  matchTime: 600,                  // s of play (10 minutes): then the most land wins
  winShare: 0.8,                   // hold this share of the land and you win at once
  step: 0.1,                       // s per host step
  startR: 4,                       // radius of the land you start with
  startTroops: 2500,
  neutralCost: 4,                  // troops a plains tile of empty land costs
  build: {
    city: { k: 1, cost: 1000, step: 0.6, name: 'City' },     // +4000 troop cap, +4 gold a second
    fort: { k: 2, cost: 600, step: 0.35, name: 'Fort' },     // land round it is 2.2× as hard to take
    port: { k: 3, cost: 800, step: 0.5, name: 'Port' },      // boats sail from here
  },
  cityCap: 4000, cityGold: 4, fortR: 7, fortMul: 2.2,
  boatSpeed: 12, maxBoats: 3, minBoat: 50,
  allyTime: 180, askTime: 20, traitorTime: 30,
};
export const BUILD_KINDS = ['city', 'fort', 'port'];
const KIND_OF = ['', 'city', 'fort', 'port'];
// bot nations: when they expand (share of their cap), how much they send, how bold they are, how often they build
const BOT = {
  easy: { think: 2.2, expandAt: 0.55, expandR: 0.25, warAt: 0.85, warR: 0.35, dare: 0.45, build: 0.35, forts: 0, boat: 0.15, grace: 120, ally: 0.5 },
  normal: { think: 1.4, expandAt: 0.42, expandR: 0.35, warAt: 0.7, warR: 0.45, dare: 0.65, build: 0.6, forts: 0.3, boat: 0.3, grace: 45, ally: 0.35 },
  hard: { think: 0.8, expandAt: 0.3, expandR: 0.45, warAt: 0.55, warR: 0.55, dare: 0.85, build: 0.85, forts: 0.6, boat: 0.45, grace: 0, ally: 0.2 },
};
const BOT_NAMES = ['Varnholt', 'Eskaria', 'Duneholm', 'Morrow Isles', 'Tessaly', 'Kael', 'Brannoch', 'Ostravia', 'Lirien', 'Corvane', 'Halmar', 'Zephyria', 'Quorra', 'Ulmark'];
const fin = Number.isFinite;

export class ConquestHost {
  // cfg: { map ('random' | fixed id), nations (total, players + bots), level, practice }
  constructor(server, cfg) {
    this.s = server;
    this.cfg = cfg;
    this.level = BOT[cfg.level] ? cfg.level : 'normal';
    this.map = makeCqMap(CQ_MAPS[cfg.map] ? cfg.map : 'random', cfg.seed);
    const { W, H, t } = this.map;
    this.W = W; this.H = H; this.t = t;
    this.own = new Int16Array(W * H).fill(-1);
    this.bld = new Int8Array(W * H);
    this.mark = new Int32Array(W * H); this.stamp = 0;
    this.water = waterBodies(this.map);
    this.mass = this.landmasses();
    this.coast = new Uint8Array(W * H);       // land tile next to a sea big enough for boats
    for (let i = 0; i < W * H; i++) {
      if (t[i] === WATER) continue;
      for (const n of [i - 1, i + 1, i - W, i + W]) if (t[n] === WATER && this.water.sizes[this.water.body[n]] >= 40) { this.coast[i] = 1; break; }
    }
    this.N = [];                      // the nations
    this.changes = [];                // [tile, owner + 1, …] since the last step
    this.boats = []; this.boatId = 1;
    this.ph = 'spawn'; this.clock = 0; this.phT = 0; this.acc = 0;
    this.gone = new Map();            // name → nation index of a player who left (theirs again if they come back)
    this.seed = (this.map.seed % 2147483646) + 1;
    const total = Math.max(2, Math.min(CQ.maxNations, cfg.nations | 0 || 8));
    for (const p of this.people()) if (this.N.length < CQ.maxNations) this.addNation(p);
    while (this.N.length < Math.max(total, this.N.length + (this.N.length < 2 ? 1 : 0))) this.addNation(null);
    for (const n of this.N) if (n.bot) this.botSpawn(n);
    this.broadcastState();
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }
  people() { return [...this.s.players.values()].filter(p => !p.dummy && !p.bot); }
  nationOf(id) { return this.N.find(n => n.id === id) || null; }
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
    let name = p ? p.name : BOT_NAMES.find(b => !used.has(b.toLowerCase())) || `Nation ${i + 1}`;
    const n = {
      i, id: p ? p.id : null, name, bot: !p, human: !!p, alive: true, spawned: false, spawn: -1,
      troops: CQ.startTroops, gold: 0, tiles: 0, cap: 1000, border: new Set(),
      bought: { city: 0, fort: 0, port: 0 }, cities: 0, forts: [], ports: [],
      attacks: [], allies: new Map(), asks: new Map(), traitor: 0, outAt: null, by: null, think: this.rnd() * 2, peak: 0,
    };
    this.N.push(n);
    if (p) this.hadHuman = true;
    return n;
  }
  // a player joins: in the spawn phase they get a nation (a bot's, if the game is full); later they watch, unless it
  // is someone coming back, who gets their nation back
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
    let n = this.N.length < CQ.maxNations ? this.addNation(p) : null;
    if (!n) {
      // the game is full: they take a bot nation's place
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
      n.bot = true;      // a bot rules their nation until they come back
      this.gone.set(p.name.toLowerCase(), n.i);
      this.event({ k: 'left', n: n.i });
    }
    this.broadcastState();
    this.checkEnd();
  }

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
    if (old >= 0 && this.N[old].tiles === 0 && this.N[old].alive && this.ph === 'play') this.eliminate(this.N[old], o);
  }
  recountBuildings(n) {
    // (buildings belong to whoever holds the tile: they change hands with it)
    n.cities = 0; n.forts = []; n.ports = [];
    for (const i of this.buildings()) {
      if (this.own[i] !== n.i) continue;
      const k = this.bld[i];
      if (k === 1) n.cities++; else if (k === 2) n.forts.push(i); else if (k === 3) n.ports.push(i);
    }
    this.bldDirty = true;
  }
  buildings() {
    if (!this.bldList) { this.bldList = []; for (let i = 0; i < this.bld.length; i++) if (this.bld[i]) this.bldList.push(i); }
    return this.bldList;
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
    // not too close to anyone else's start, and on land big enough to live on
    const x = i % W, y = (i / W) | 0;
    for (const q of this.N) if (q !== n && q.spawned) { const qx = q.spawn % W, qy = (q.spawn / W) | 0; if ((qx - x) ** 2 + (qy - y) ** 2 < 12 * 12) return false; }
    return true;
  }
  placeSpawn(n, i) {
    this.clearSpawn(n);
    const { W, t } = this, x = i % W, y = (i / W) | 0, R = CQ.startR;
    for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
      if (dx * dx + dy * dy > R * R + 1) continue;
      const k = (y + dy) * W + (x + dx);
      if (t[k] !== WATER && this.own[k] < 0 && this.mass[k] === this.mass[i]) this.setOwner(k, n.i);
    }
    n.spawned = true; n.spawn = i;
    this.bld[i] = 1; this.bldList = null;       // the capital: a city
    this.recountBuildings(n);
  }
  // a spot far from everyone else (bots, and players who don't pick)
  botSpawn(n) {
    const { t } = this, sizes = this.massSizes || (this.massSizes = this.countMasses());
    let best = -1, bestD = -1;
    for (let k = 0; k < 60; k++) {
      const i = Math.floor(this.rnd() * t.length);
      if (t[i] === WATER || this.own[i] >= 0 || sizes[this.mass[i]] < 200) continue;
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
    switch (m.t) {
      case 'cqSpawn':
        if (this.ph !== 'spawn') return;
        if (this.canSpawn(n, m.i)) { this.placeSpawn(n, m.i); this.broadcastState(); }
        else this.s.send(p.id, { t: 'toast', text: 'Pick empty land, not too close to another nation' });
        return;
      case 'cqAttack': if (this.ph === 'play') this.order(n, m.i, m.r); return;
      case 'cqCancel': if (this.ph === 'play') this.cancel(n, m.to); return;
      case 'cqBuild': if (this.ph === 'play') this.build(n, m.i, m.k); return;
      case 'cqAlly': if (this.ph === 'play') this.ask(n, m.n); return;
      case 'cqDeny': if (this.ph === 'play') this.deny(n, m.n); return;
      case 'cqBreak': if (this.ph === 'play') this.breakAlly(n, m.n); return;
    }
  }
  tell(n, text) { if (n.id && !n.bot) this.s.send(n.id, { t: 'toast', text }); }

  // an order on a tile: attack its owner over the border, or by boat when there is no way over land
  order(n, i, r) {
    const { t } = this;
    if (!fin(i) || i < 0 || i >= t.length || t[i] === WATER) return;
    r = fin(r) ? Math.max(0.01, Math.min(1, r)) : 0.3;
    const to = this.own[i];
    if (to === n.i) return;
    if (to >= 0 && this.allied(n, this.N[to])) { this.tell(n, `You are allied with ${this.N[to].name}`); return; }
    const troops = Math.floor(n.troops * r);
    if (troops < 1) return;
    if (this.landBorder(n, to, this.mass[i])) { this.attack(n, to, troops); return; }
    const res = this.sendBoat(n, i, troops);
    if (res !== true) this.tell(n, res);
  }
  // does n touch `to` (-1 = empty land) on landmass m?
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
      // they are attacking us too: the two armies meet first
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
    n.troops += Math.floor(a.troops * 0.8);       // (a fifth is lost pulling back)
  }

  // ---------- attacks (each step) ----------
  tileCost(n, to, i) {
    const tc = TERRAIN_COST[this.t[i]];
    if (to < 0) return CQ.neutralCost * tc;
    const d = this.N[to];
    const dens = d.troops / Math.max(1, d.tiles);
    let c = tc * (5 + dens * 1.1);
    if (d.forts.length) { const { W } = this, x = i % W, y = (i / W) | 0; for (const f of d.forts) if ((f % W - x) ** 2 + (((f / W) | 0) - y) ** 2 <= CQ.fortR * CQ.fortR) { c *= CQ.fortMul; break; } }
    if (d.traitor > this.clock) c *= 0.7;
    return c;
  }
  runAttack(n, a) {
    const { W, own, t, mark } = this;
    if (a.to >= 0 && (!this.N[a.to].alive || this.allied(n, this.N[a.to]))) return false;
    const st = ++this.stamp, cands = [], score = [];
    for (const i of n.border) {
      for (const k of [i - 1, i + 1, i - W, i + W]) {
        if (own[k] !== a.to || t[k] === WATER) continue;
        if (mark[k] !== st) { mark[k] = st; cands.push(k); score.push(0); }
      }
    }
    if (!cands.length) return false;
    // how much of the front moves this step
    const ratio = a.to < 0 ? 1 : a.troops / (a.troops + this.N[a.to].troops * 0.5 + 1);
    const frac = a.to < 0 ? 0.3 : 0.06 + 0.3 * ratio;
    const take = Math.max(1, Math.round(cands.length * frac));
    // tiles hemmed in by more of ours go first (smooth fronts), with a little luck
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

  // ---------- buildings ----------
  price(n, kind) { const b = CQ.build[kind]; return Math.round(b.cost * (1 + b.step * n.bought[kind])); }
  canBuild(n, i, kind) {
    const { W, t } = this;
    if (!CQ.build[kind] || !fin(i) || i < 0 || i >= t.length || t[i] === WATER || this.own[i] !== n.i) return 'Build on your own land';
    if (kind === 'port' && !this.coast[i]) return 'A port goes on the coast';
    const x = i % W, y = (i / W) | 0;
    for (const b of this.buildings()) if (Math.abs(b % W - x) <= 2 && Math.abs(((b / W) | 0) - y) <= 2) return 'Too close to another building';
    if (n.gold < this.price(n, kind)) return `Not enough gold (${this.price(n, kind)} needed)`;
    return true;
  }
  build(n, i, kind) {
    const ok = this.canBuild(n, i, kind);
    if (ok !== true) { this.tell(n, ok); return false; }
    n.gold -= this.price(n, kind);
    n.bought[kind]++;
    this.bld[i] = CQ.build[kind].k; this.bldList = null;
    this.recountBuildings(n);
    this.broadcastState();
    return true;
  }

  // ---------- boats ----------
  // a boat from the nearest port to the coast nearest the tile picked; true, or why not
  sendBoat(n, i, troops) {
    if (!n.ports.length) return 'No border there. Build a port on your coast to send boats';
    if (this.boats.filter(b => b.n === n.i).length >= CQ.maxBoats) return `At most ${CQ.maxBoats} boats at sea at once`;
    if (troops < CQ.minBoat) return 'Too few troops for a boat';
    const { W, H, t, own, coast } = this, to = own[i];
    // where it lands: the coast tile of the same owner nearest the tile picked
    let land = -1, best = 1e9;
    const x0 = i % W, y0 = (i / W) | 0;
    for (let dy = -18; dy <= 18; dy++) for (let dx = -18; dx <= 18; dx++) {
      const x = x0 + dx, y = y0 + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const k = y * W + x;
      if (!coast[k] || own[k] !== to) continue;
      const d = dx * dx + dy * dy;
      if (d < best) { best = d; land = k; }
    }
    if (land < 0) return 'No coast to land on near there';
    // sail: a search over the water from the landing spot back to one of our ports
    const portWater = new Map();
    for (const p of n.ports) for (const k of [p - 1, p + 1, p - W, p + W]) if (t[k] === WATER) portWater.set(k, p);
    const prev = new Int32Array(W * H).fill(-2), queue = [];
    for (const k of [land - 1, land + 1, land - W, land + W]) if (t[k] === WATER && prev[k] === -2) { prev[k] = -1; queue.push(k); }
    let found = -1;
    for (let q = 0; q < queue.length && found < 0; q++) {
      const k = queue[q];
      if (portWater.has(k)) { found = k; break; }
      const x = k % W;
      for (const m of [x > 0 ? k - 1 : -1, x < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && m < t.length && t[m] === WATER && prev[m] === -2) { prev[m] = k; queue.push(m); }
    }
    if (found < 0) return 'Your ports can\'t sail there';
    const path = [portWater.get(found)];
    for (let k = found; k !== -1; k = prev[k]) path.push(k);
    path.push(land);
    n.troops -= troops;
    this.boats.push({ id: this.boatId++, n: n.i, troops, path, p: 0, to: land });
    return true;
  }
  stepBoats(dt) {
    for (const b of [...this.boats]) {
      const n = this.N[b.n];
      if (!n.alive) { this.boats.splice(this.boats.indexOf(b), 1); continue; }
      b.p += CQ.boatSpeed * dt;
      if (b.p < b.path.length - 1) continue;
      this.boats.splice(this.boats.indexOf(b), 1);
      const to = this.own[b.to];
      if (to === n.i || (to >= 0 && this.allied(n, this.N[to]))) { n.troops += b.troops; continue; }
      // the landing: take the beach, then fight on from it
      const cost = this.tileCost(n, to, b.to) * 1.5;
      if (b.troops < cost) { this.event({ k: 'sunk', n: n.i, to }); continue; }
      b.troops -= cost;
      if (to >= 0) { const d = this.N[to]; d.troops = Math.max(0, d.troops - d.troops / Math.max(1, d.tiles)); }
      this.setOwner(b.to, n.i);
      if (to >= 0 && !this.N[to].alive) { n.troops += b.troops; continue; }
      const a = n.attacks.find(q => q.to === to);
      if (a) a.troops += b.troops; else n.attacks.push({ to, troops: b.troops });
    }
  }

  // ---------- alliances ----------
  allied(a, b) { const u = a.allies.get(b.i); return u != null && u > this.clock; }
  ask(n, j) {
    const o = this.N[j];
    if (!o || o === n || !o.alive) return;
    if (this.allied(n, o)) return;
    // they asked us first: that's a yes
    if ((o.asks.get(n.i) || 0) > this.clock) { this.makeAlly(n, o); return; }
    if ((n.asks.get(j) || 0) > this.clock) { this.tell(n, `Still waiting for ${o.name}`); return; }
    n.asks.set(j, this.clock + CQ.askTime);
    if (o.bot) { o.answer = o.answer || []; o.answer.push({ from: n.i, at: this.clock + 1 + this.rnd() * 2 }); }
    else if (o.id) this.s.send(o.id, { t: 'cqAsk', from: n.i, time: CQ.allyTime });
    this.tell(n, `Alliance asked of ${o.name}`);
  }
  deny(n, j) {
    const o = this.N[j];
    if (!o || !(o.asks.get(n.i) > this.clock)) return;
    o.asks.delete(n.i);
    this.tell(o, `${n.name} said no to an alliance`);
  }
  makeAlly(a, b) {
    const until = this.clock + CQ.allyTime;
    a.allies.set(b.i, until); b.allies.set(a.i, until);
    a.asks.delete(b.i); b.asks.delete(a.i);
    // armies on the way to each other turn back
    for (const [x, y] of [[a, b], [b, a]]) { const at = x.attacks.find(q => q.to === y.i); if (at) { x.attacks.splice(x.attacks.indexOf(at), 1); x.troops += at.troops; } }
    this.event({ k: 'ally', a: a.i, b: b.i });
    this.broadcastState();
  }
  breakAlly(n, j) {
    const o = this.N[j];
    if (!o || !this.allied(n, o)) return;
    n.allies.delete(j); o.allies.delete(n.i);
    n.traitor = this.clock + CQ.traitorTime;
    this.event({ k: 'break', a: n.i, b: j });
    this.broadcastState();
  }

  // ---------- the bot nations ----------
  botThink(n) {
    const L = BOT[this.level], { W, own, t } = this;
    // alliance asks
    if (n.answer && n.answer.length) {
      for (const q of [...n.answer]) {
        if (q.at > this.clock) continue;
        n.answer.splice(n.answer.indexOf(q), 1);
        const o = this.N[q.from];
        if (!o.alive || !((o.asks.get(n.i) || 0) > this.clock)) continue;
        const yes = o.troops > n.troops * 0.8 || this.rnd() < L.ally + 0.1;
        if (yes) this.makeAlly(n, o); else this.deny(n, o.i);
      }
    }
    // who is next to us
    let neutral = false;
    const nbs = new Set();
    for (const i of n.border) for (const k of [i - 1, i + 1, i - W, i + W]) { if (t[k] === WATER) continue; const o = own[k]; if (o < 0) neutral = true; else if (o !== n.i) nbs.add(o); }
    // build
    if (this.rnd() < L.build) {
      const strong = [...nbs].map(j => this.N[j]).filter(o => !this.allied(n, o) && o.troops > n.troops * 0.8);
      if (strong.length && this.rnd() < L.forts && n.gold >= this.price(n, 'fort')) this.botBuild(n, 'fort', true);
      else if (!neutral && !n.ports.length && n.gold >= this.price(n, 'port')) this.botBuild(n, 'port');
      else if (n.gold >= this.price(n, 'city')) this.botBuild(n, 'city');
    }
    const busy = n.attacks.reduce((s, a) => s + a.troops, 0);
    if (busy > n.troops * 1.5) return;
    if (neutral && n.troops > n.cap * L.expandAt) { this.attack(n, -1, Math.floor(n.troops * L.expandR)); return; }
    if (n.troops > n.cap * L.warAt) {
      // the weakest neighbour we may attack
      // (near our cap, troops are wasted waiting: then anyone will do)
      const full = n.troops > n.cap * 0.92;
      let pick = null;
      for (const j of nbs) {
        const o = this.N[j];
        if (this.allied(n, o) || (o.human && this.clock < L.grace)) continue;
        if ((full || o.troops < n.troops * L.dare) && (!pick || o.troops / Math.max(1, o.tiles) < pick.troops / Math.max(1, pick.tiles))) pick = o;
      }
      if (pick) { this.attack(n, pick.i, Math.floor(n.troops * L.warR)); return; }
      // by sea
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
    // now and then, ask a much stronger neighbour for an alliance
    if (this.rnd() < L.ally * 0.15) {
      for (const j of nbs) { const o = this.N[j]; if (!this.allied(n, o) && o.troops > n.troops * 1.8 && !((n.asks.get(j) || 0) > this.clock)) { this.ask(n, j); break; } }
    }
  }
  botBuild(n, kind, front = false) {
    const own = this.own, list = [];
    for (let k = 0; k < 50; k++) {
      const i = Math.floor(this.rnd() * own.length);
      if (own[i] !== n.i) continue;
      if (kind === 'port' && !this.coast[i]) continue;
      if (kind === 'city' && n.border.has(i)) continue;
      if (front !== n.border.has(i) && kind === 'fort') continue;
      if (this.canBuild(n, i, kind) === true) list.push(i);
      if (list.length >= 3) break;
    }
    if (list.length) this.build(n, list[0], kind);
    else if (kind === 'port' || kind === 'fort') {
      // (few random hits on the coast or the front: look through them all)
      for (const i of n.border) if ((kind !== 'port' || this.coast[i]) && this.canBuild(n, i, kind) === true) { this.build(n, i, kind); return; }
      if (kind === 'port') for (let i = 0; i < own.length; i++) if (own[i] === n.i && this.coast[i] && this.canBuild(n, i, kind) === true) { this.build(n, i, kind); return; }
    }
  }

  // ---------- the clock ----------
  tick(dt) {
    if (this.ph === 'over') return;
    this.acc += Math.min(dt, 0.5);
    while (this.acc >= CQ.step) { this.acc -= CQ.step; this.step(CQ.step); if (this.ph === 'over') return; }
  }
  step(dt) {
    this.clock += dt; this.phT += dt;
    if (this.ph === 'spawn') {
      if (this.phT >= (this.cfg.spawnTime ?? CQ.spawnTime)) {
        for (const n of this.N) if (!n.spawned) this.botSpawn(n);
        this.ph = 'play'; this.phT = 0; this.clock = 0;
        this.event({ k: 'go' });
        this.broadcastState();
      }
      this.send();
      return;
    }
    let structure = false;
    for (const n of this.N) {
      if (!n.alive) continue;
      // troops grow toward the cap your land allows (slower as you near it); gold from your land and cities
      n.cap = 1200 + 55 * Math.pow(n.tiles, 0.82) + CQ.cityCap * n.cities;
      if (n.troops < n.cap) n.troops += (10 + Math.pow(n.troops, 0.72) / 3) * (1 - n.troops / n.cap) * dt;
      else n.troops -= (n.troops - n.cap) * 0.02 * dt;
      n.gold += (2 + n.tiles * 0.012 + n.cities * CQ.cityGold) * dt;
      for (const [j, u] of n.allies) if (u <= this.clock) { n.allies.delete(j); this.N[j].allies.delete(n.i); this.event({ k: 'end', a: n.i, b: j }); structure = true; }
    }
    for (const n of this.N) {
      if (!n.alive) continue;
      for (const a of [...n.attacks]) {
        if (!n.alive) break;
        if (!this.runAttack(n, a)) { const k = n.attacks.indexOf(a); if (k >= 0) { n.attacks.splice(k, 1); n.troops += Math.max(0, a.troops); } }
      }
    }
    this.stepBoats(dt);
    for (const n of this.N) if (n.alive && n.bot && (n.think -= dt) <= 0) { n.think = BOT[this.level].think * (0.7 + this.rnd() * 0.6); this.botThink(n); }
    if (structure || this.bldDirty) { this.bldDirty = false; this.broadcastState(); }
    this.send();
    this.checkEnd();
  }
  eliminate(n, by) {
    n.alive = false; n.outAt = this.clock; n.by = by;
    n.attacks = []; n.troops = 0;
    for (const o of this.N) { o.allies.delete(n.i); n.allies.delete(o.i); o.attacks = o.attacks.filter(a => a.to !== n.i || (o.troops += a.troops, false)); }
    if (by >= 0) this.N[by].gold += n.gold;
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
    else if (top && top.tiles >= this.map.land * CQ.winShare) reason = 'land';
    else if (this.clock >= (this.cfg.matchTime ?? CQ.matchTime)) reason = 'time';
    else if (this.hadHuman && !alive.some(n => n.human && n.id)) reason = 'out';      // every player is out (or gone): no one left to play for
    if (!reason) return;
    this.ph = 'over';
    this.send();
    this.s.cqOver(this.results(reason));
  }
  results(reason) {
    const st = this.N.map(n => ({ n: n.i, id: n.id, name: n.name, bot: n.bot && !n.human, alive: n.alive, tiles: n.tiles, pct: Math.round(1000 * n.tiles / this.map.land) / 10, peak: Math.round(1000 * n.peak / this.map.land) / 10, out: n.outAt, troops: Math.floor(n.troops) }));
    st.sort((a, b) => (b.alive - a.alive) || (b.tiles - a.tiles) || ((b.out || 0) - (a.out || 0)) || (b.peak - a.peak));
    return { standings: st, reason, winner: st[0] ? st[0].n : -1, map: this.map.name, time: Math.round(this.clock) };
  }

  // ---------- to the screens ----------
  event(e) { this.s.broadcast({ t: 'cqEv', ...e }); }
  nationsInfo() {
    return this.N.map(n => ({ i: n.i, id: n.id, name: n.name, bot: n.bot, human: n.human, alive: n.alive, spawn: n.spawn,
      allies: [...n.allies].filter(([, u]) => u > this.clock).map(([j, u]) => [j, Math.round(u - this.clock)]), traitor: n.traitor > this.clock ? 1 : 0,
      bought: n.bought, by: n.by }));
  }
  // everything but the tiles (those come as changes every step; the whole grid only at the start)
  state(full = false) {
    const s = { ph: this.ph, t: Math.round(this.phT * 10) / 10, clock: Math.round(this.clock * 10) / 10, nations: this.nationsInfo(), bld: this.buildings().map(i => [i, this.bld[i]]), spawnTime: this.cfg.spawnTime ?? CQ.spawnTime, matchTime: this.cfg.matchTime ?? CQ.matchTime };
    if (full) Object.assign(s, { map: { id: this.map.id, name: this.map.name, W: this.W, H: this.H, t: rle(this.t), land: this.map.land }, own: rle(this.own) });
    return s;
  }
  broadcastState() { this.s.broadcast({ t: 'cq', s: this.state() }); }
  send() {
    const nums = [];
    for (const n of this.N) nums.push(Math.floor(n.troops), Math.floor(n.gold), n.tiles, Math.floor(n.cap));
    const atk = [];
    for (const n of this.N) for (const a of n.attacks) atk.push(n.i, a.to, Math.floor(a.troops));
    const boats = [];
    for (const b of this.boats) {
      const k = Math.min(b.path.length - 1, Math.floor(b.p)), f = Math.min(1, b.p - k), a = b.path[k], c = b.path[Math.min(b.path.length - 1, k + 1)];
      const x = (a % this.W) * (1 - f) + (c % this.W) * f, y = ((a / this.W) | 0) * (1 - f) + ((c / this.W) | 0) * f;
      boats.push(b.id, b.n, Math.round(x * 10), Math.round(y * 10), Math.floor(b.troops));
    }
    this.s.broadcast({ t: 'cqt', c: this.changes, n: nums, a: atk, b: boats, ph: this.ph, pt: Math.round(this.phT * 10) / 10, clock: Math.round(this.clock * 10) / 10 });
    this.changes = [];
  }
}
export { cqMapName, KIND_OF };
