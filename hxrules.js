// Hexlands: the rules (no three.js). A hex-island trading game: the classic settle-trade-build rules, with our own names,
// cards and look (never the classic game's name, card text or art). Runs on the host (hxhost.js: the host's browser and the
// home server), in the checks (check_hexlands.mjs); the screens (hxgame.js) read its tables and helpers to show costs, legal
// spots and which buttons may be pressed.
//
// 2–4 players: the standard island (19 tiles). 5–6 players: the big island (30 tiles, more of everything) and the
// builders' round (after each turn every other player in order may build or buy a charter, no trading, no cards played).
//
// The host decides everything: dice, card shuffles and the island come from the state's own seeded random numbers, so the
// same seed and the same intents play the same game again. The island itself is made from s.bseed alone (makeBoard), so a
// screen builds the exact same island from the two numbers in the view. Screens only send intents:
//   setup:  place { v } (a village) · road { e }
//   a turn: roll · play { card, r?, r2? } · discard { give } · bandit { h } · steal { from } · build { what: road | village |
//           town, e | v } · charter · bank { give, get } · offer { to, give, get } · accept { id } · reject { id } ·
//           confirm { id, with } · cancel { id } · end · pass (the builders' round) · skip (the rest of a Roadworks card)
// act(state, seat, intent) → { ok, error, events } changes the state; events say what happened (for the animations).
// Events with `see` carry a secret (a stolen card, a bought charter): the host strips the `hide` fields for everyone else.
//
// Interface for the host: init(n, opts, rng) · view(s, seat) · act(s, seat, a) · current(s) · result(s) · plies(s) ·
// autoAct(s, seat) (what a turn timer does for someone) · leave(s, seat) (their pieces and cards go back) · standings(s) ·
// bot(s, seat, level, rng) → one intent or null · answer(s, seat, offer, level, rng) → true / false.

// ---------- the tables ----------
export const RES = ['t', 'c', 'w', 'g', 's'];
export const RES_NAMES = { t: 'Timber', c: 'Clay', w: 'Wool', g: 'Grain', s: 'Stone' };
export const RES_COLORS = { t: '#3f8f4a', c: '#c8643c', w: '#a8d86a', g: '#f2c544', s: '#8a95a8' };
export const TERRAIN = {
  forest: { name: 'Forest', r: 't', col: '#2f7a3c' },
  pits: { name: 'Clay pits', r: 'c', col: '#c4683f' },
  meadow: { name: 'Meadow', r: 'w', col: '#8fcf5a' },
  farm: { name: 'Farmland', r: 'g', col: '#e8c04a' },
  quarry: { name: 'Quarry', r: 's', col: '#8b93a3' },
  waste: { name: 'Badlands', r: null, col: '#d9b98a' },
};
export const COST = {
  road: { t: 1, c: 1 },
  village: { t: 1, c: 1, w: 1, g: 1 },
  town: { g: 2, s: 3 },
  charter: { w: 1, g: 1, s: 1 },
};
export const BUILD_NAMES = { road: 'Road', village: 'Village', town: 'Town', charter: 'Charter' };
// the charters (development cards), our own names and words
export const CARDS = {
  ranger: { name: 'Ranger', text: 'Move the Bandit to another tile and take a card from someone with a building there. Three or more Rangers can win the Ranger Corps.' },
  monument: { name: 'Monument', text: 'Worth 1 point. Kept secret until it wins you the game.' },
  roadworks: { name: 'Roadworks', text: 'Build 2 roads for free.' },
  windfall: { name: 'Windfall', text: 'Take any 2 resources from the bank.' },
  market: { name: 'Market Corner', text: 'Name a resource: every other player hands you all of theirs.' },
};
export const CARD_KINDS = ['ranger', 'monument', 'roadworks', 'windfall', 'market'];
export const HX = {
  win: 10,              // points to win (on your own turn)
  roads: 15, villages: 5, towns: 4,
  hand: 7,              // a 7 is rolled: everyone holding more than this hands back half
  roadMin: 5,           // the Great Road needs at least this many roads in a row…
  armyMin: 3,           // …the Ranger Corps at least this many Rangers played
  award: 2,             // points for each
  offers: 3,            // open offers the player whose turn it is may have
  longTurns: 120,       // turns per player: a game that somehow goes on this long ends with the most points winning
};
export const SIZES = {
  small: {
    rows: [3, 4, 5, 4, 3],
    tiles: { forest: 4, pits: 3, meadow: 4, farm: 4, quarry: 3, waste: 1 },
    nums: [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12],
    ports: ['any', 'any', 'any', 'any', 't', 'c', 'w', 'g', 's'],
    bank: 19,
    deck: { ranger: 14, monument: 5, roadworks: 2, windfall: 2, market: 2 },
  },
  big: {
    rows: [3, 4, 5, 6, 5, 4, 3],
    tiles: { forest: 6, pits: 5, meadow: 6, farm: 6, quarry: 5, waste: 2 },
    nums: [2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 8, 8, 8, 9, 9, 9, 10, 10, 10, 11, 11, 11, 12, 12],
    ports: ['any', 'any', 'any', 'any', 'any', 't', 'c', 'w', 'w', 'g', 's'],
    bank: 24,
    deck: { ranger: 20, monument: 5, roadworks: 3, windfall: 3, market: 3 },
  },
};
export const bigFor = (n) => n >= 5;
export const pips = (n) => (n ? 6 - Math.abs(7 - n) : 0);

// ---------- small helpers ----------
const no = (error) => ({ ok: false, error });
const int = (v) => Number.isInteger(v);
// mulberry32 on an object's own seed: the dice, the shuffles, the island
function rndOf(o) {
  let t = (o.seed = (o.seed + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const rnd = (s) => rndOf(s);
function shuffleWith(o, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rndOf(o) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
export const handSize = (res) => RES.reduce((n, r) => n + (res[r] | 0), 0);
const emptyRes = () => ({ t: 0, c: 0, w: 0, g: 0, s: 0 });
export const hasRes = (res, need) => RES.every(r => (res[r] | 0) >= (need[r] | 0));
function addRes(res, d, k = 1) { for (const r of RES) if (d[r]) res[r] += d[r] * k; }
// a clean resource bundle from a screen: whole positive numbers of the five resources, nothing else
function bundle(x) {
  const o = emptyRes();
  if (!x || typeof x !== 'object') return o;
  for (const r of RES) { const n = x[r]; if (int(n) && n > 0 && n <= 99) o[r] = n; }
  return o;
}

// ---------- the island ----------
// Pointy-top hexes, 1 unit from centre to corner; rows of tiles (3-4-5-4-3 or 3-4-5-6-5-4-3). Every corner is a spot for a
// village (verts), every side a spot for a road (edges). Ports sit on coast edges, evenly round the island.
const boards = new Map();
const SQ3 = Math.sqrt(3);
export function makeBoard(big, bseed) {
  const key = `${big ? 1 : 0}:${bseed >>> 0}`;
  if (boards.has(key)) return boards.get(key);
  const Z = big ? SIZES.big : SIZES.small, o = { seed: bseed >>> 0 };
  const hexes = [];
  Z.rows.forEach((c, i) => { for (let j = 0; j < c; j++) hexes.push({ x: (j - (c - 1) / 2) * SQ3, y: (i - (Z.rows.length - 1) / 2) * 1.5, row: i }); });
  // corners and sides
  const verts = [], vkey = new Map(), edges = [], ekey = new Map();
  const vAt = (x, y) => {
    const k = `${Math.round(x * 100)},${Math.round(y * 100)}`;
    if (!vkey.has(k)) { vkey.set(k, verts.length); verts.push({ x, y, h: [], v: [], e: [], port: -1 }); }
    return vkey.get(k);
  };
  hexes.forEach((H, hi) => {
    H.v = []; H.e = []; H.n = [];
    for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; const vi = vAt(H.x + Math.cos(a), H.y + Math.sin(a)); H.v.push(vi); verts[vi].h.push(hi); }
    for (let k = 0; k < 6; k++) {
      const a = H.v[k], b = H.v[(k + 1) % 6], ek = a < b ? `${a}-${b}` : `${b}-${a}`;
      if (!ekey.has(ek)) { ekey.set(ek, edges.length); edges.push({ a: Math.min(a, b), b: Math.max(a, b), h: [] }); }
      const ei = ekey.get(ek);
      H.e.push(ei); edges[ei].h.push(hi);
    }
  });
  edges.forEach((E, ei) => { verts[E.a].e.push(ei); verts[E.b].e.push(ei); verts[E.a].v.push(E.b); verts[E.b].v.push(E.a); });
  hexes.forEach((H, hi) => { hexes.forEach((J, hj) => { if (hi !== hj && Math.hypot(H.x - J.x, H.y - J.y) < SQ3 + 0.01) H.n.push(hj); }); });
  // the tiles: shuffled terrain; numbers re-dealt until no 6 / 8 sits beside another 6 / 8 and no number beside itself
  const kinds = [];
  for (const [t, n] of Object.entries(Z.tiles)) for (let i = 0; i < n; i++) kinds.push(t);
  shuffleWith(o, kinds);
  kinds.forEach((t, i) => { hexes[i].t = t; hexes[i].num = 0; });
  const land = hexes.map((H, i) => i).filter(i => hexes[i].t !== 'waste');
  // the numbers: the 6s and 8s first, never side by side, then the rest with no number beside itself (random backtracking)
  const clash = (a, b) => a === b || ((a === 6 || a === 8) && (b === 6 || b === 8));
  for (let tries = 0; tries < 400; tries++) {
    const nums = shuffleWith(o, Z.nums.slice()).sort((a, b) => ((b === 6 || b === 8) - (a === 6 || a === 8)));
    const order = shuffleWith(o, land.slice());
    land.forEach(hi => { hexes[hi].num = 0; });
    let steps = 0;
    const place = (k) => {
      if (k === nums.length) return true;
      if (++steps > 4000) return false;
      const n = nums[k];
      for (const hi of order) {
        if (hexes[hi].num || hexes[hi].n.some(hj => hexes[hj].num && clash(n, hexes[hj].num))) continue;
        hexes[hi].num = n;
        if (place(k + 1)) return true;
        hexes[hi].num = 0;
      }
      return false;
    };
    if (place(0)) break;
  }
  // the ports: coast sides (one tile only), in order round the island, evenly spaced, never sharing a corner
  const coast = edges.map((E, i) => i).filter(i => edges[i].h.length === 1);
  const mid = (ei) => { const E = edges[ei]; return { x: (verts[E.a].x + verts[E.b].x) / 2, y: (verts[E.a].y + verts[E.b].y) / 2 }; };
  coast.sort((a, b) => Math.atan2(mid(a).y, mid(a).x) - Math.atan2(mid(b).y, mid(b).x));
  const kindsP = shuffleWith(o, Z.ports.slice()), ports = [], P = coast.length, step = P / kindsP.length, off = rndOf(o) * step;
  const usedV = new Set();
  for (let i = 0; i < kindsP.length; i++) {
    let idx = Math.floor(off + i * step) % P;
    for (let k = 0; k < P; k++) {
      const E = edges[coast[(idx + k) % P]];
      if (!usedV.has(E.a) && !usedV.has(E.b) && !verts[E.a].v.some(w => usedV.has(w)) && !verts[E.b].v.some(w => usedV.has(w))) { idx = (idx + k) % P; break; }
    }
    const ei = coast[idx], E = edges[ei], m = mid(ei), H = hexes[E.h[0]];
    const ang = Math.atan2(m.y - H.y, m.x - H.x);
    ports.push({ k: kindsP[i], e: ei, v: [E.a, E.b], x: m.x, y: m.y, ang });
    usedV.add(E.a); usedV.add(E.b);
    verts[E.a].port = ports.length - 1; verts[E.b].port = ports.length - 1;
  }
  const deserts = hexes.map((H, i) => i).filter(i => hexes[i].t === 'waste');
  const B = { big: !!big, bseed: bseed >>> 0, hexes, verts, edges, ports, deserts, rows: Z.rows };
  boards.set(key, B);
  if (boards.size > 24) boards.delete(boards.keys().next().value);
  return B;
}
export const boardOf = (s) => makeBoard(s.big, s.bseed);

// ---------- the state ----------
// opts: { seed, big (true for 5–6 players, decided by the player count when not given) }
export function init(n, opts = {}, rng = Math.random) {
  const s = {
    seed: (int(opts.seed) ? opts.seed : Math.floor(rng() * 4294967296)) >>> 0,
    n, big: typeof opts.big === 'boolean' ? opts.big : bigFor(n),
  };
  s.bseed = Math.floor(rnd(s) * 4294967296) >>> 0;
  const B = boardOf(s), Z = s.big ? SIZES.big : SIZES.small;
  Object.assign(s, {
    vb: B.verts.map(() => 0), vo: B.verts.map(() => -1), er: B.edges.map(() => -1),
    bandit: B.deserts[0],
    p: [],
    bank: { t: Z.bank, c: Z.bank, w: Z.bank, g: Z.bank, s: Z.bank },
    deck: [],
    phase: 'setup', setup: null,
    turn: 0, step: 'roll', after: 'main', dice: [0, 0], played: false, free: 0,
    owe: {},                 // seat → cards to hand back after a 7
    victims: [],             // who the Bandit may take a card from
    build: null,             // the builders' round (5–6 players): { order, i }
    offers: [], offerId: 1,
    road: -1, army: -1, rlen: [],
    turns: 0, ply: 0, outs: [], result: null, mem: {},
  });
  for (let i = 0; i < n; i++) s.p.push({ res: emptyRes(), dev: [], kn: 0, roads: HX.roads, vill: HX.villages, towns: HX.towns, out: false });
  s.rlen = s.p.map(() => 0);
  for (const [k, c] of Object.entries(Z.deck)) for (let i = 0; i < c; i++) s.deck.push(k);
  shuffleWith(s, s.deck);
  // the setup: everyone places a village and a road, then again in reverse order (the last one goes twice in a row)
  const first = Math.floor(rnd(s) * n), order = [];
  for (let i = 0; i < n; i++) order.push((first + i) % n);
  for (let i = n - 1; i >= 0; i--) order.push((first + i) % n);
  s.setup = { order, i: 0, need: 'village', last: -1 };
  s.turn = first;
  return s;
}
export const plies = (s) => s.ply;
export const result = (s) => s.result;
export const active = (s) => s.p.map((p, i) => i).filter(i => !s.p[i].out);
export function current(s) {
  if (s.result) return [];
  if (s.phase === 'setup') return s.setup && s.setup.i < s.setup.order.length ? [s.setup.order[s.setup.i]] : [];
  if (s.step === 'discard') return Object.keys(s.owe).map(Number).filter(i => s.owe[i] > 0 && !s.p[i].out).sort((a, b) => a - b);
  if (s.step === 'build') return s.build && s.build.i < s.build.order.length ? [s.build.order[s.build.i]] : [];
  return [s.turn];
}
// the points: villages 1, towns 2, the Great Road 2, the Ranger Corps 2 (public), Monuments 1 each (secret until the end)
export function publicVp(s, seat) {
  const p = s.p[seat];
  return (HX.villages - p.vill) + (HX.towns - p.towns) * 2 + (s.road === seat ? HX.award : 0) + (s.army === seat ? HX.award : 0);
}
export const monuments = (s, seat) => s.p[seat].dev.filter(d => d.k === 'monument').length;
export const vp = (s, seat) => publicVp(s, seat) + monuments(s, seat);
// what a screen may see: everything but the seed, the charter deck's order and the bots' notes; other players' hands
// only as counts (resources and charters), your own in full. Monuments show for everyone once the game is over.
export function view(s, seat = -1) {
  const { seed, deck, mem, p, ...rest } = s;
  const v = JSON.parse(JSON.stringify(rest));
  v.deckN = deck.length;
  v.p = p.map((x, i) => {
    const mine = i === seat, all = mine || !!s.result;
    return {
      res: mine ? { ...x.res } : null, nres: handSize(x.res),
      dev: mine ? x.dev.map(d => ({ ...d })) : null, ndev: x.dev.length,
      kn: x.kn, roads: x.roads, vill: x.vill, towns: x.towns, out: x.out,
      vp: publicVp(s, i), vpAll: all ? vp(s, i) : null, mon: all ? monuments(s, i) : null,
    };
  });
  v.owe = { ...s.owe };
  return v;
}

// ---------- where things may go ----------
const B_ = boardOf;
export function villageFree(s, v) {
  const B = B_(s);
  return v >= 0 && v < B.verts.length && s.vo[v] < 0 && !B.verts[v].v.some(w => s.vo[w] >= 0);
}
const touchesRoad = (s, v, seat) => B_(s).verts[v].e.some(e => s.er[e] === seat);
export function villageProblem(s, seat, v, setup = false) {
  const B = B_(s);
  if (!int(v) || v < 0 || v >= B.verts.length) return 'Pick a corner';
  if (s.vo[v] >= 0) return 'Something is already built there';
  if (B.verts[v].v.some(w => s.vo[w] >= 0)) return 'Too close to another village (one corner apart at least)';
  if (!setup && !touchesRoad(s, v, seat)) return 'A village must touch one of your roads';
  if (s.p[seat].vill <= 0) return 'You have no villages left (upgrade one to a town)';
  return '';
}
// a road: on a free side, joined to your own building, or to your own road through a corner nobody else has built on
export function roadProblem(s, seat, e, from = -1) {
  const B = B_(s);
  if (!int(e) || e < 0 || e >= B.edges.length) return 'Pick a side';
  if (s.er[e] >= 0) return 'There is already a road there';
  if (s.p[seat].roads <= 0) return 'You have no roads left';
  const E = B.edges[e];
  if (from >= 0) return E.a === from || E.b === from ? '' : 'The road must touch the village you just placed';
  for (const v of [E.a, E.b]) {
    if (s.vo[v] === seat) return '';
    if (s.vo[v] < 0 && B.verts[v].e.some(x => x !== e && s.er[x] === seat)) return '';
  }
  return 'A road must join your own road or building';
}
export function townProblem(s, seat, v) {
  const B = B_(s);
  if (!int(v) || v < 0 || v >= B.verts.length) return 'Pick one of your villages';
  if (s.vo[v] !== seat || s.vb[v] !== 1) return 'Only your own village can become a town';
  if (s.p[seat].towns <= 0) return 'You have no towns left';
  return '';
}
export const legalVillages = (s, seat, setup = false) => B_(s).verts.map((x, i) => i).filter(v => !villageProblem(s, seat, v, setup));
export const legalRoads = (s, seat, from = -1) => B_(s).edges.map((x, i) => i).filter(e => !roadProblem(s, seat, e, from));
export const legalTowns = (s, seat) => B_(s).verts.map((x, i) => i).filter(v => !townProblem(s, seat, v));
// the best ratio a player gets for giving `r` to the bank (4, a trading post 3, a port of that resource 2)
export function rate(s, seat, r) {
  const B = B_(s);
  let k = 4;
  for (const P of B.ports) if (P.v.some(v => s.vo[v] === seat)) { if (P.k === r) return 2; if (P.k === 'any') k = 3; }
  return k;
}
// a charter that may be played now (not bought this turn, one a turn, never a Monument, never in the builders' round)
export function canPlay(s, seat, k) {
  if (s.result || s.phase !== 'play' || s.turn !== seat || s.played || k === 'monument') return false;
  if (!(s.step === 'roll' || s.step === 'main')) return false;
  return s.p[seat].dev.some(d => d.k === k && d.at !== s.turns);
}

// ---------- the Great Road ----------
// the longest run of a player's roads, never through a corner someone else has built on
export function longestRoad(s, seat) {
  const B = B_(s), mine = [];
  s.er.forEach((o, e) => { if (o === seat) mine.push(e); });
  if (!mine.length) return 0;
  let best = 0;
  const used = new Uint8Array(B.edges.length);
  const blocked = (v) => s.vo[v] >= 0 && s.vo[v] !== seat;
  const dfs = (v, len) => {
    if (len > best) best = len;
    if (len > 0 && blocked(v)) return;
    for (const e of B.verts[v].e) {
      if (s.er[e] !== seat || used[e]) continue;
      used[e] = 1;
      const E = B.edges[e];
      dfs(E.a === v ? E.b : E.a, len + 1);
      used[e] = 0;
    }
  };
  const starts = new Set();
  for (const e of mine) { starts.add(B.edges[e].a); starts.add(B.edges[e].b); }
  for (const v of starts) dfs(v, 0);
  return best;
}
// who holds the Great Road: the holder keeps it on a tie; a single longest run of 5 or more takes it; otherwise nobody
function updateRoad(s, ev) {
  s.rlen = s.p.map((p, i) => (p.out ? 0 : longestRoad(s, i)));
  const h = s.road, best = Math.max(0, ...s.rlen);
  let nh;
  if (best < HX.roadMin) nh = -1;
  else {
    const top = s.rlen.map((n, i) => i).filter(i => s.rlen[i] === best);
    nh = h >= 0 && top.includes(h) ? h : top.length === 1 ? top[0] : -1;
  }
  if (nh !== h) { s.road = nh; ev.push({ k: 'award', what: 'road', seat: nh, from: h, len: best }); }
}
// the Ranger Corps: 3 or more Rangers played, and more than whoever holds it
function updateArmy(s, seat, ev) {
  const h = s.army, n = s.p[seat].kn;
  if (h === seat || n < HX.armyMin) return;
  if (h < 0 || n > s.p[h].kn) { s.army = seat; ev.push({ k: 'award', what: 'army', seat, from: h, n }); }
}

// ---------- the flow ----------
function checkWin(s, ev) {
  if (s.result || s.phase !== 'play') return;
  const live = active(s);
  if (live.length <= 1) { s.result = { winner: live.length ? live[0] : -1, reason: 'last' }; ev.push({ k: 'over', winner: s.result.winner, reason: 'last' }); return; }
  if (!s.p[s.turn].out && vp(s, s.turn) >= HX.win) {
    s.result = { winner: s.turn, reason: 'points' };
    ev.push({ k: 'over', winner: s.turn, reason: 'points', mon: monuments(s, s.turn) });
  }
}
function nextTurn(s, ev) {
  s.offers.length && dropOffers(s, () => true, ev);
  const live = active(s);
  if (!live.length) return;
  let t = s.turn;
  for (let k = 0; k < s.n; k++) { t = (t + 1) % s.n; if (!s.p[t].out) break; }
  s.turn = t; s.step = 'roll'; s.played = false; s.free = 0; s.after = 'main'; s.build = null; s.owe = {}; s.victims = [];
  s.turns++;
  ev.push({ k: 'turn', seat: t, turns: s.turns });
  checkWin(s, ev);
  if (!s.result && s.turns >= HX.longTurns * Math.max(1, live.length)) {
    const best = live.slice().sort((a, b) => vp(s, b) - vp(s, a) || a - b)[0];
    s.result = { winner: best, reason: 'long' };
    ev.push({ k: 'over', winner: best, reason: 'long' });
  }
}
// the end of a turn: on the big island everyone else gets a builders' round first (in turn order)
function endTurn(s, ev) {
  dropOffers(s, () => true, ev);
  if (s.big && !s.build) {
    const order = [];
    for (let k = 1; k < s.n; k++) { const i = (s.turn + k) % s.n; if (!s.p[i].out) order.push(i); }
    if (order.length) { s.build = { order, i: 0 }; s.step = 'build'; ev.push({ k: 'build', seat: order[0] }); return; }
  }
  nextTurn(s, ev);
}
function nextBuilder(s, ev) {
  const b = s.build;
  b.i++;
  while (b.i < b.order.length && s.p[b.order[b.i]].out) b.i++;
  if (b.i >= b.order.length) nextTurn(s, ev);
  else ev.push({ k: 'build', seat: b.order[b.i] });
}
function dropOffers(s, f, ev) {
  const gone = s.offers.filter(f);
  s.offers = s.offers.filter(o => !f(o));
  for (const o of gone) ev.push({ k: 'cancel', id: o.id, from: o.from });
}

// ---------- production ----------
// everyone next to a tile showing the number gets its resource (a town 2); if the bank can't pay everyone what a
// resource owes, nobody gets that resource (unless only one player is owed it: they get what's left)
function produce(s, sum, ev) {
  const B = B_(s), claims = [];
  B.hexes.forEach((H, hi) => {
    if (H.num !== sum || hi === s.bandit) return;
    const r = TERRAIN[H.t].r;
    for (const v of H.v) if (s.vo[v] >= 0 && !s.p[s.vo[v]].out) claims.push({ seat: s.vo[v], h: hi, r, n: s.vb[v] === 2 ? 2 : 1 });
  });
  const gains = [], short = [];
  for (const r of RES) {
    const cl = claims.filter(c => c.r === r);
    if (!cl.length) continue;
    const total = cl.reduce((a, c) => a + c.n, 0), who = new Set(cl.map(c => c.seat));
    if (total <= s.bank[r]) { for (const c of cl) gains.push(c); }
    else if (who.size === 1) {
      let left = s.bank[r];
      for (const c of cl) { const n = Math.min(c.n, left); left -= n; if (n) gains.push({ ...c, n }); }
      short.push(r);
    } else short.push(r);
  }
  for (const g of gains) { s.p[g.seat].res[g.r] += g.n; s.bank[g.r] -= g.n; }
  ev.push({ k: 'prod', sum, gains, short });
}
// a 7: everyone with more than 7 cards hands back half (rounded down), then the Bandit moves
function seven(s, ev) {
  s.owe = {};
  for (const i of active(s)) { const n = handSize(s.p[i].res); if (n > HX.hand) s.owe[i] = Math.floor(n / 2); }
  const list = Object.keys(s.owe).map(Number);
  ev.push({ k: 'seven', owe: list.map(i => ({ seat: i, n: s.owe[i] })) });
  s.step = list.length ? 'discard' : 'bandit';
  s.after = 'main';
}
function victimsAt(s, h, seat) {
  const B = B_(s), set = new Set();
  for (const v of B.hexes[h].v) { const o = s.vo[v]; if (o >= 0 && o !== seat && !s.p[o].out && handSize(s.p[o].res) > 0) set.add(o); }
  return [...set].sort((a, b) => a - b);
}
function stealFrom(s, seat, from, ev) {
  const res = s.p[from].res, n = handSize(res);
  if (!n) { ev.push({ k: 'steal', to: seat, from, none: true }); return; }
  let k = Math.floor(rnd(s) * n), r = RES[0];
  for (const x of RES) { if (k < res[x]) { r = x; break; } k -= res[x]; }
  res[r]--; s.p[seat].res[r]++;
  ev.push({ k: 'steal', to: seat, from, r, see: [seat, from], hide: ['r'] });
}
function afterBandit(s) { s.victims = []; s.step = s.after === 'roll' ? 'roll' : 'main'; }

// ---------- one intent ----------
export function act(s, seat, a) {
  if (!a || typeof a !== 'object' || typeof a.k !== 'string') return no('Unknown move');
  if (s.result) return no('The game is over');
  if (!int(seat) || seat < 0 || seat >= s.n || s.p[seat].out) return no('You are not in this game');
  const ev = [], P = s.p[seat], B = B_(s);
  const done = () => { s.ply++; checkWin(s, ev); return { ok: true, events: ev }; };
  const cur = current(s);

  // ---- the setup ----
  if (s.phase === 'setup') {
    const S = s.setup;
    if (cur[0] !== seat) return no('Wait for your turn to place');
    if (a.k === 'place') {
      if (S.need !== 'village') return no('Now place a road next to your village');
      const err = villageProblem(s, seat, a.v, true);
      if (err) return no(err);
      s.vo[a.v] = seat; s.vb[a.v] = 1; P.vill--;
      S.need = 'road'; S.last = a.v;
      ev.push({ k: 'place', seat, what: 'village', v: a.v, setup: true });
      // the second village brings one of each resource around it
      if (S.i >= s.n) {
        const gains = [];
        for (const h of B.verts[a.v].h) { const r = TERRAIN[B.hexes[h].t].r; if (r && s.bank[r] > 0) { s.bank[r]--; P.res[r]++; gains.push({ seat, h, r, n: 1 }); } }
        if (gains.length) ev.push({ k: 'prod', sum: 0, gains, short: [], setup: true });
      }
      s.ply++;
      return { ok: true, events: ev };
    }
    if (a.k === 'road') {
      if (S.need !== 'road') return no('Place a village first');
      const err = roadProblem(s, seat, a.e, S.last);
      if (err) return no(err);
      s.er[a.e] = seat; P.roads--;
      ev.push({ k: 'place', seat, what: 'road', e: a.e, setup: true });
      S.i++; S.need = 'village'; S.last = -1;
      while (S.i < S.order.length && s.p[S.order[S.i]].out) S.i++;
      if (S.i >= S.order.length) {
        s.phase = 'play'; s.setup = null;
        s.turn = S.order[0]; s.step = 'roll'; s.turns = 1;
        if (s.p[s.turn].out) { s.turn = active(s)[0]; }
        updateRoad(s, ev);
        ev.push({ k: 'turn', seat: s.turn, turns: s.turns, first: true });
      }
      s.ply++;
      checkWin(s, ev);
      return { ok: true, events: ev };
    }
    return no('Place your village and road first');
  }

  // ---- answers to trade offers (any time the offer stands) ----
  if (a.k === 'accept' || a.k === 'reject' || a.k === 'cancel' || a.k === 'confirm') {
    const o = s.offers.find(x => x.id === a.id);
    if (!o) return no('That offer is gone');
    if (a.k === 'cancel') {
      if (o.from !== seat) return no('Only who made an offer can take it back');
      dropOffers(s, x => x.id === o.id, ev);
      return done();
    }
    if (a.k === 'reject') {
      if (o.from === seat) return no('Take it back instead');
      if (o.from !== s.turn) { if (seat !== s.turn) return no('Not your offer to answer'); dropOffers(s, x => x.id === o.id, ev); ev.push({ k: 'answer', id: o.id, seat, yes: false }); return done(); }
      if (o.to >= 0 && o.to !== seat) return no('Not your offer to answer');
      o.no = [...new Set([...o.no, seat])]; o.yes = o.yes.filter(i => i !== seat);
      ev.push({ k: 'answer', id: o.id, seat, yes: false });
      return done();
    }
    if (a.k === 'accept') {
      if (o.from === seat) return no('That is your own offer');
      // a counter-offer to the player whose turn it is: accepting it trades at once
      if (o.from !== s.turn) {
        if (seat !== s.turn) return no('Not your offer to answer');
        return trade(s, o, seat, ev) || done();
      }
      if (o.to >= 0 && o.to !== seat) return no('Not your offer to answer');
      if (!hasRes(P.res, o.get)) return no('You don\'t have what they ask for');
      o.yes = [...new Set([...o.yes, seat])]; o.no = o.no.filter(i => i !== seat);
      ev.push({ k: 'answer', id: o.id, seat, yes: true });
      return done();
    }
    // confirm: the player whose turn it is trades with one of the players who said yes
    if (o.from !== seat || seat !== s.turn) return no('Not your offer');
    if (!o.yes.includes(a.with)) return no('They have not said yes');
    return trade(s, o, a.with, ev) || done();
  }

  // ---- a trade offer: the player whose turn it is to anyone (or one player); anyone else only to them ----
  if (a.k === 'offer') {
    const give = bundle(a.give), get = bundle(a.get), to = seat === s.turn ? (int(a.to) ? a.to : -1) : s.turn;
    const err = offerProblem(s, seat, to, give, get);
    if (err) return no(err);
    const o = { id: s.offerId++, from: seat, to, give, get, yes: [], no: [] };
    s.offers.push(o);
    ev.push({ k: 'offer', id: o.id, from: seat, to, give, get });
    return done();
  }

  // ---- the builders' round (5–6 players) ----
  if (s.step === 'build') {
    if (cur[0] !== seat) return no('Wait for your turn to build');
    if (a.k === 'pass' || a.k === 'end') { ev.push({ k: 'pass', seat }); nextBuilder(s, ev); return done(); }
    if (a.k === 'build') return buildIt(s, seat, a, ev) || done();
    if (a.k === 'charter') return buyCharter(s, seat, ev) || done();
    return no('In the builders\' round you may only build or buy a charter');
  }

  // ---- handing back cards after a 7 ----
  if (s.step === 'discard') {
    if (a.k !== 'discard') return no(s.owe[seat] ? 'Hand back half your cards first' : 'Waiting for the others to hand back cards');
    const need = s.owe[seat] | 0;
    if (!need) return no('You have nothing to hand back');
    const g = bundle(a.give);
    if (handSize(g) !== need) return no(`Hand back exactly ${need} card${need > 1 ? 's' : ''}`);
    if (!hasRes(P.res, g)) return no('You don\'t have those cards');
    addRes(P.res, g, -1); addRes(s.bank, g, 1);
    delete s.owe[seat];
    ev.push({ k: 'discard', seat, give: g });
    if (!Object.keys(s.owe).some(i => s.owe[i] > 0 && !s.p[i].out)) { s.owe = {}; s.step = 'bandit'; ev.push({ k: 'banditNow', seat: s.turn }); }
    return done();
  }

  if (s.turn !== seat) return no('Wait for your turn');

  // ---- the Bandit ----
  if (s.step === 'bandit') {
    if (a.k !== 'bandit') return no('Move the Bandit first');
    if (!int(a.h) || a.h < 0 || a.h >= B.hexes.length) return no('Pick a tile');
    if (a.h === s.bandit) return no('The Bandit has to move to another tile');
    const from = s.bandit;
    s.bandit = a.h;
    ev.push({ k: 'bandit', seat, from, to: a.h });
    const vic = victimsAt(s, a.h, seat);
    if (vic.length === 1) { stealFrom(s, seat, vic[0], ev); afterBandit(s); }
    else if (vic.length > 1) { s.victims = vic; s.step = 'steal'; }
    else afterBandit(s);
    return done();
  }
  if (s.step === 'steal') {
    if (a.k !== 'steal') return no('Pick who to take a card from');
    if (!s.victims.includes(a.from)) return no('Pick someone with a building on that tile');
    stealFrom(s, seat, a.from, ev);
    afterBandit(s);
    return done();
  }
  // ---- Roadworks: free roads ----
  if (s.step === 'roads') {
    if (a.k === 'skip') { s.free = 0; s.step = s.after; ev.push({ k: 'roadsDone', seat }); return done(); }
    if (a.k !== 'build' || a.what !== 'road') return no('Place your free roads first');
    const err = roadProblem(s, seat, a.e);
    if (err) return no(err);
    s.er[a.e] = seat; P.roads--; s.free--;
    ev.push({ k: 'place', seat, what: 'road', e: a.e, free: true });
    updateRoad(s, ev);
    if (s.free <= 0 || !legalRoads(s, seat).length) { s.free = 0; s.step = s.after; ev.push({ k: 'roadsDone', seat }); }
    return done();
  }

  // ---- charters (before or after rolling) ----
  if (a.k === 'play') {
    const k = a.card;
    if (!CARDS[k]) return no('Unknown card');
    if (k === 'monument') return no('Monuments are points: they win the game for you, they are never played');
    if (s.played) return no('One charter a turn');
    if (!P.dev.some(d => d.k === k)) return no('You don\'t have that card');
    if (!canPlay(s, seat, k)) return no('A charter can\'t be played on the turn you bought it');
    let extra = {};
    if (k === 'windfall') {
      const r1 = a.r, r2 = a.r2;
      if (!RES.includes(r1) || !RES.includes(r2)) return no('Pick two resources');
      const want = emptyRes(); want[r1]++; want[r2]++;
      if (!hasRes(s.bank, want)) return no('The bank doesn\'t have those');
      addRes(P.res, want, 1); addRes(s.bank, want, -1);
      extra = { got: want };
    } else if (k === 'market') {
      if (!RES.includes(a.r)) return no('Pick a resource');
      const took = [];
      for (const i of active(s)) if (i !== seat && s.p[i].res[a.r] > 0) { const n = s.p[i].res[a.r]; s.p[i].res[a.r] = 0; P.res[a.r] += n; took.push({ seat: i, n }); }
      extra = { r: a.r, took, total: took.reduce((x, t) => x + t.n, 0) };
    } else if (k === 'roadworks') {
      if (!P.roads || !legalRoads(s, seat).length) return no('There is nowhere to build a road');
    }
    P.dev.splice(P.dev.findIndex(d => d.k === k && d.at !== s.turns), 1);
    s.played = true;
    ev.push({ k: 'play', seat, card: k, ...extra });
    if (k === 'ranger') {
      P.kn++;
      updateArmy(s, seat, ev);
      s.after = s.step === 'roll' ? 'roll' : 'main';
      s.step = 'bandit';
    } else if (k === 'roadworks') {
      s.after = s.step === 'roll' ? 'roll' : 'main';
      s.free = Math.min(2, P.roads);
      s.step = 'roads';
    }
    return done();
  }

  if (s.step === 'roll') {
    if (a.k !== 'roll') return no('Roll the dice first');
    const d1 = 1 + Math.floor(rnd(s) * 6), d2 = 1 + Math.floor(rnd(s) * 6), sum = d1 + d2;
    s.dice = [d1, d2];
    ev.push({ k: 'roll', seat, dice: [d1, d2], sum });
    if (sum === 7) seven(s, ev);
    else { produce(s, sum, ev); s.step = 'main'; }
    return done();
  }

  // ---- the main part of a turn: build, buy, trade, play a charter, end ----
  if (s.step !== 'main') return no('Not now');
  switch (a.k) {
    case 'build': return buildIt(s, seat, a, ev) || done();
    case 'charter': return buyCharter(s, seat, ev) || done();
    case 'bank': {
      const g = a.give, r = a.get, times = int(a.n) && a.n > 0 && a.n <= 10 ? a.n : 1;
      if (!RES.includes(g) || !RES.includes(r)) return no('Pick what to give and what to get');
      if (g === r) return no('Pick two different resources');
      const k = rate(s, seat, g);
      if (P.res[g] < k * times) return no(`You need ${k * times} ${RES_NAMES[g]}`);
      if (s.bank[r] < times) return no(`The bank has no ${RES_NAMES[r]} left`);
      P.res[g] -= k * times; s.bank[g] += k * times; P.res[r] += times; s.bank[r] -= times;
      ev.push({ k: 'bank', seat, give: { [g]: k * times }, get: { [r]: times }, rate: k });
      return done();
    }
    case 'end': endTurn(s, ev); return done();
  }
  return no('Not now');
}
// trading with another player: only in the main part of a turn, only with the player whose turn it is, something for
// something (no gifts), never the same resource both ways
export function offerProblem(s, from, to, give, get) {
  if (s.phase !== 'play' || s.step !== 'main' || s.result) return 'Trading is only after the dice are rolled';
  if (handSize(give) === 0 || handSize(get) === 0) return 'A trade needs something on both sides';
  if (RES.some(r => give[r] && get[r])) return 'Don\'t put the same resource on both sides';
  if (!hasRes(s.p[from].res, give)) return 'You don\'t have what you offer';
  if (from === s.turn) {
    if (to !== -1 && (!int(to) || to < 0 || to >= s.n || to === from || s.p[to].out)) return 'Pick who to offer it to';
    if (s.offers.filter(o => o.from === from).length >= HX.offers) return `At most ${HX.offers} offers at a time`;
  } else {
    if (to !== s.turn) return 'You can only trade with the player whose turn it is';
    if (s.offers.some(o => o.from === from)) return 'You already have an offer waiting';
  }
  return '';
}
function trade(s, o, other, ev) {
  // o.give goes from o.from to the other player, o.get comes back
  const A = s.p[o.from], Bp = s.p[other];
  if (!Bp || Bp.out) return no('They left');
  if (!hasRes(A.res, o.give)) { dropOffers(s, x => x.id === o.id, ev); return no(o.from === s.turn ? 'You no longer have what you offered' : 'They no longer have what they offered'); }
  if (!hasRes(Bp.res, o.get)) return no('Not enough cards for that trade any more');
  addRes(A.res, o.give, -1); addRes(Bp.res, o.give, 1);
  addRes(Bp.res, o.get, -1); addRes(A.res, o.get, 1);
  s.offers = s.offers.filter(x => x.id !== o.id);
  ev.push({ k: 'trade', id: o.id, a: o.from, b: other, give: o.give, get: o.get });
  // offers nobody can pay any more go
  dropOffers(s, x => !hasRes(s.p[x.from].res, x.give), ev);
  for (const x of s.offers) x.yes = x.yes.filter(i => hasRes(s.p[i].res, x.get));
  return null;
}
function pay(s, seat, cost) { addRes(s.p[seat].res, cost, -1); addRes(s.bank, cost, 1); }
function buildIt(s, seat, a, ev) {
  const P = s.p[seat];
  if (a.what === 'road') {
    const err = roadProblem(s, seat, a.e);
    if (err) return no(err);
    if (!hasRes(P.res, COST.road)) return no('A road costs 1 Timber and 1 Clay');
    pay(s, seat, COST.road);
    s.er[a.e] = seat; P.roads--;
    ev.push({ k: 'place', seat, what: 'road', e: a.e });
    updateRoad(s, ev);
    return null;
  }
  if (a.what === 'village') {
    const err = villageProblem(s, seat, a.v);
    if (err) return no(err);
    if (!hasRes(P.res, COST.village)) return no('A village costs 1 Timber, 1 Clay, 1 Wool and 1 Grain');
    pay(s, seat, COST.village);
    s.vo[a.v] = seat; s.vb[a.v] = 1; P.vill--;
    ev.push({ k: 'place', seat, what: 'village', v: a.v });
    updateRoad(s, ev);            // (a village can cut someone's road in two)
    return null;
  }
  if (a.what === 'town') {
    const err = townProblem(s, seat, a.v);
    if (err) return no(err);
    if (!hasRes(P.res, COST.town)) return no('A town costs 2 Grain and 3 Stone');
    pay(s, seat, COST.town);
    s.vb[a.v] = 2; P.towns--; P.vill++;
    ev.push({ k: 'place', seat, what: 'town', v: a.v });
    return null;
  }
  return no('Build what?');
}
function buyCharter(s, seat, ev) {
  const P = s.p[seat];
  if (!s.deck.length) return no('No charters left');
  if (!hasRes(P.res, COST.charter)) return no('A charter costs 1 Wool, 1 Grain and 1 Stone');
  pay(s, seat, COST.charter);
  const k = s.deck.pop();
  P.dev.push({ k, at: s.turns });
  ev.push({ k: 'charter', seat, card: k, left: s.deck.length, see: [seat], hide: ['card'] });
  return null;
}

// ---------- leaving ----------
// a seat that left for good: its pieces come off the island, its cards go back, the game goes on
export function leave(s, seat) {
  const ev = [];
  const P = s.p[seat];
  if (!P || P.out || s.result) return ev;
  P.out = true;
  s.outs.push(seat);
  const B = B_(s);
  B.verts.forEach((x, v) => { if (s.vo[v] === seat) { s.vo[v] = -1; s.vb[v] = 0; } });
  s.er.forEach((o, e) => { if (o === seat) s.er[e] = -1; });
  addRes(s.bank, P.res, 1); P.res = emptyRes();
  for (const d of P.dev) s.deck.unshift(d.k);
  P.dev = [];
  ev.push({ k: 'out', seat });
  dropOffers(s, o => o.from === seat || o.to === seat, ev);
  for (const o of s.offers) { o.yes = o.yes.filter(i => i !== seat); o.no = o.no.filter(i => i !== seat); }
  if (s.army === seat) {
    s.army = -1;
    const best = Math.max(0, ...active(s).map(i => s.p[i].kn)), top = active(s).filter(i => s.p[i].kn === best);
    if (best >= HX.armyMin && top.length === 1) s.army = top[0];
    ev.push({ k: 'award', what: 'army', seat: s.army, from: seat });
  }
  updateRoad(s, ev);
  delete s.owe[seat];
  s.victims = s.victims.filter(i => i !== seat);
  const live = active(s);
  if (live.length <= 1) { checkWinLast(s, ev); s.ply++; return ev; }
  if (s.phase === 'setup') {
    const S = s.setup;
    if (S.order[S.i] === seat) {
      // (their village of this round, if placed, is already gone)
      S.need = 'village'; S.last = -1; S.i++;
      while (S.i < S.order.length && s.p[S.order[S.i]].out) S.i++;
      if (S.i >= S.order.length) { s.phase = 'play'; s.setup = null; s.turn = live[0]; s.step = 'roll'; s.turns = 1; ev.push({ k: 'turn', seat: s.turn, turns: 1, first: true }); }
    }
  } else if (s.step === 'build' && s.build) {
    if (s.build.order[s.build.i] === seat) nextBuilder(s, ev);
    else s.build.order = s.build.order.filter((i, k) => i !== seat || k < s.build.i);
  } else if (s.turn === seat) {
    s.step = 'main';
    nextTurn(s, ev);
  } else if (s.step === 'discard' && !Object.keys(s.owe).some(i => s.owe[i] > 0)) { s.owe = {}; s.step = 'bandit'; }
  else if (s.step === 'steal' && !s.victims.length) afterBandit(s);
  s.ply++;
  checkWin(s, ev);
  return ev;
}
function checkWinLast(s, ev) {
  if (s.result) return;
  const live = active(s);
  s.result = { winner: live.length ? live[0] : -1, reason: 'last' };
  ev.push({ k: 'over', winner: s.result.winner, reason: 'last' });
}
// the places once it's over: the winner, then by points, then whoever left (the last to go first)
export function standings(s) {
  const res = s.result || { winner: -1 };
  const stay = active(s).sort((a, b) => (b === res.winner) - (a === res.winner) || vp(s, b) - vp(s, a) || a - b);
  const order = [...stay, ...s.outs.slice().reverse()];
  return order.map((seat, i) => ({ seat, place: i + 1, vp: vp(s, seat), mon: monuments(s, seat), road: s.road === seat, army: s.army === seat, out: s.p[seat].out }));
}

// ---------- the bots ----------
// easy: places and builds a little at random, never trades with players · normal: good spots, builds what it can, trades
// with the bank to finish a build, answers offers that help it · hard: weighs scarce resources and ports, plans roads to
// the best free spot, uses the Bandit on the leader, offers trades, won't trade with someone close to winning
const W = { t: 1, c: 1, w: 0.85, g: 1, s: 1 };
const hash = (a, b, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// expected cards a roll for each resource (towns count twice; the Bandit's tile gives nothing)
export function income(s, seat, withBandit = true) {
  const B = B_(s), inc = emptyRes();
  B.verts.forEach((x, v) => {
    if (s.vo[v] !== seat) return;
    for (const h of x.h) { const H = B.hexes[h], r = TERRAIN[H.t].r; if (r && (!withBandit || h !== s.bandit)) inc[r] += pips(H.num) * s.vb[v] / 36; }
  });
  return inc;
}
function spotValue(s, v, seat, level) {
  const B = B_(s), X = B.verts[v], inc = income(s, seat, false), have = new Set(RES.filter(r => inc[r] > 0));
  let val = 0;
  const got = new Set();
  for (const h of X.h) {
    const H = B.hexes[h], r = TERRAIN[H.t].r;
    if (!r) continue;
    const p = pips(H.num);
    val += p * W[r] * (level === 'hard' ? (inc[r] < 0.1 ? 1.35 : inc[r] > 0.45 ? 0.8 : 1) : 1);
    if (!have.has(r) && !got.has(r)) val += level === 'easy' ? 0 : 1.6;
    got.add(r);
  }
  if (X.port >= 0) {
    const k = B.ports[X.port].k;
    if (k === 'any') val += level === 'hard' ? 2 : 1;
    else val += (inc[k] * 36 + X.h.reduce((a, h) => a + (TERRAIN[B.hexes[h].t].r === k ? pips(B.hexes[h].num) : 0), 0)) >= 5 ? 3 : 0.6;
  }
  return val;
}
function bestSpots(s, seat, level, list) { return list.map(v => ({ v, val: spotValue(s, v, seat, level) })).sort((a, b) => b.val - a.val || a.v - b.v); }
// spots one or two roads away from the network where a village could go (for planning roads)
function roadPlan(s, seat, level) {
  const B = B_(s), seen = new Map(), q = [];
  const ok = (v) => s.vo[v] < 0 || s.vo[v] === seat;
  B.verts.forEach((x, v) => { if (s.vo[v] === seat || (x.e.some(e => s.er[e] === seat) && ok(v))) { seen.set(v, { d: 0, first: -1 }); q.push(v); } });
  let best = null;
  while (q.length) {
    const v = q.shift(), info = seen.get(v);
    if (info.d > 0 && villageFree(s, v)) {
      const val = spotValue(s, v, seat, level) - info.d * 1.5;
      if (!best || val > best.val) best = { v, val, first: info.first, d: info.d };
    }
    if (info.d >= 5 || !ok(v) && info.d > 0) continue;
    for (const e of B.verts[v].e) {
      if (s.er[e] >= 0) continue;
      const E = B.edges[e], w = E.a === v ? E.b : E.a;
      if (seen.has(w) || !ok(w)) continue;
      seen.set(w, { d: info.d + 1, first: info.first >= 0 ? info.first : e });
      q.push(w);
    }
  }
  return best;
}
// what the bot wants next: { what, v?, e?, cost }
function goal(s, seat, level) {
  const P = s.p[seat];
  const vill = P.vill > 0 ? bestSpots(s, seat, level, legalVillages(s, seat)) : [];
  const towns = P.towns > 0 ? legalTowns(s, seat).map(v => ({ v, val: spotValue(s, v, seat, level) })).sort((a, b) => b.val - a.val) : [];
  const plan = P.roads > 0 && P.vill > 0 && !vill.length ? roadPlan(s, seat, level) : null;
  const list = [];
  if (vill.length) list.push({ what: 'village', v: vill[0].v, cost: COST.village, w: 10 + vill[0].val * 0.2 });
  if (towns.length) list.push({ what: 'town', v: towns[0].v, cost: COST.town, w: 9 + towns[0].val * 0.25 });
  if (plan && plan.first >= 0) list.push({ what: 'road', e: plan.first, cost: COST.road, w: 6 + plan.val * 0.1 });
  if (s.deck.length) list.push({ what: 'charter', cost: COST.charter, w: level === 'easy' ? 3 : 4.5 + (P.kn >= 2 ? 1 : 0) });
  // a road to win (or keep) the Great Road when it is close
  if (P.roads > 0 && level !== 'easy') {
    const mine = s.rlen[seat] | 0, top = Math.max(0, ...s.rlen.filter((n, i) => i !== seat));
    if (s.road !== seat && mine >= 3 && mine + 2 > top) {
      const e = roadExtend(s, seat);
      if (e >= 0) list.push({ what: 'road', e, cost: COST.road, w: 5.5 + (vp(s, seat) >= HX.win - 2 ? 4 : 0) });
    }
  }
  if (!list.length) return null;
  // what is closest to done counts a little more (fewer missing cards)
  for (const g of list) g.w -= missing(P.res, g.cost) * (level === 'hard' ? 1.2 : 0.8);
  list.sort((a, b) => b.w - a.w);
  return list[0];
}
function roadExtend(s, seat) {
  const now = longestRoad(s, seat);
  let best = -1, bl = now;
  for (const e of legalRoads(s, seat)) {
    s.er[e] = seat;
    const l = longestRoad(s, seat);
    s.er[e] = -1;
    if (l > bl) { bl = l; best = e; }
  }
  return best;
}
const missing = (res, cost) => RES.reduce((n, r) => n + Math.max(0, (cost[r] | 0) - (res[r] | 0)), 0);
// a bank trade that brings the goal closer without giving away what it needs
function bankFor(s, seat, cost) {
  const P = s.p[seat];
  const need = RES.filter(r => (P.res[r] | 0) < (cost[r] | 0) && s.bank[r] > 0);
  if (!need.length) return null;
  for (const g of RES.slice().sort((a, b) => (P.res[b] - (cost[b] | 0)) - (P.res[a] - (cost[a] | 0)))) {
    const k = rate(s, seat, g);
    if ((P.res[g] | 0) - (cost[g] | 0) >= k) return { k: 'bank', give: g, get: need[0] };
  }
  return null;
}
// which resource a Market Corner would bring in the most of (guessed from what the others' buildings make)
function marketPick(s, seat) {
  const sc = emptyRes();
  for (const i of active(s)) if (i !== seat) { const inc = income(s, i, false), n = handSize(s.p[i].res); for (const r of RES) sc[r] += inc[r] * n; }
  return RES.slice().sort((a, b) => sc[b] - sc[a])[0];
}
function leader(s, seat) {
  let best = -1, bv = -1;
  for (const i of active(s)) if (i !== seat) { const v = publicVp(s, i) + s.p[i].dev.length * 0.3; if (v > bv) { bv = v; best = i; } }
  return best;
}
function banditPick(s, seat, level, rng) {
  const B = B_(s), lead = leader(s, seat);
  const opts = B.hexes.map((H, h) => h).filter(h => h !== s.bandit);
  if (level === 'easy') {
    const nice = opts.filter(h => !B.hexes[h].v.some(v => s.vo[v] === seat));
    const pool = nice.length ? nice : opts;
    return pool[Math.floor(rng() * pool.length)];
  }
  let best = opts[0], bv = -1e9;
  for (const h of opts) {
    const H = B.hexes[h], p = pips(H.num);
    let val = 0;
    for (const v of H.v) {
      const o = s.vo[v];
      if (o < 0) continue;
      if (o === seat) val -= 3 * p * s.vb[v];
      else val += p * s.vb[v] * (o === lead ? (level === 'hard' ? 1.8 : 1.3) : 1) + (handSize(s.p[o].res) ? 0.6 : 0);
    }
    val += hash(h, s.turns, seat) * 0.3;
    if (val > bv) { bv = val; best = h; }
  }
  return best;
}
// which cards to hand back after a 7: keep what the goal needs, give the biggest piles first
function discardPick(s, seat, level) {
  const P = s.p[seat], n = s.owe[seat] | 0, g = goal(s, seat, level), cost = g ? g.cost : {};
  const left = { ...P.res }, give = emptyRes();
  for (let k = 0; k < n; k++) {
    const r = RES.slice().sort((a, b) => (left[b] - (cost[b] | 0) * 1.5) - (left[a] - (cost[a] | 0) * 1.5) || RES.indexOf(a) - RES.indexOf(b)).find(x => left[x] > 0);
    left[r]--; give[r]++;
  }
  return give;
}
export function bot(s, seat, level = 'normal', rng = Math.random) {
  if (s.result || !s.p[seat] || s.p[seat].out) return null;
  const P = s.p[seat], B = B_(s);
  const cur = current(s);
  if (!cur.includes(seat)) return null;
  if (s.phase === 'setup') {
    const S = s.setup;
    if (S.need === 'village') {
      const list = bestSpots(s, seat, level, legalVillages(s, seat, true));
      if (!list.length) return null;
      const k = level === 'easy' ? Math.floor(rng() * Math.min(8, list.length)) : level === 'normal' ? Math.floor(rng() * Math.min(2, list.length)) : 0;
      return { k: 'place', v: list[k].v };
    }
    // the road points toward the best spot next to it
    const roads = legalRoads(s, seat, S.last);
    let best = roads[0], bv = -1e9;
    for (const e of roads) {
      const E = B.edges[e], w = E.a === S.last ? E.b : E.a;
      let val = level === 'easy' ? rng() : 0;
      for (const e2 of B.verts[w].e) { const E2 = B.edges[e2], x = E2.a === w ? E2.b : E2.a; if (x !== S.last && villageFree(s, x)) val = Math.max(val, spotValue(s, x, seat, level)); }
      if (val > bv) { bv = val; best = e; }
    }
    return { k: 'road', e: best };
  }
  if (s.step === 'discard') return { k: 'discard', give: discardPick(s, seat, level) };
  if (s.step === 'build') {
    const g = goal(s, seat, level);
    if (g && hasRes(P.res, g.cost)) return g.what === 'charter' ? { k: 'charter' } : g.what === 'road' ? { k: 'build', what: 'road', e: g.e } : { k: 'build', what: g.what, v: g.v };
    if (hasRes(P.res, COST.town) && legalTowns(s, seat).length) return { k: 'build', what: 'town', v: legalTowns(s, seat)[0] };
    return { k: 'pass' };
  }
  if (s.turn !== seat) return null;
  if (s.step === 'bandit') return { k: 'bandit', h: banditPick(s, seat, level, rng) };
  if (s.step === 'steal') {
    const lead = leader(s, seat);
    const from = level !== 'easy' && s.victims.includes(lead) ? lead : s.victims.slice().sort((a, b) => s.p[b].res && handSize(s.p[b].res) - handSize(s.p[a].res))[0];
    return { k: 'steal', from };
  }
  if (s.step === 'roads') {
    const g = roadPlan(s, seat, level);
    const legal = legalRoads(s, seat);
    if (!legal.length) return { k: 'skip' };
    const ext = roadExtend(s, seat);
    return { k: 'build', what: 'road', e: g && g.first >= 0 && legal.includes(g.first) ? g.first : ext >= 0 ? ext : legal[0] };
  }
  const has = (k) => canPlay(s, seat, k);
  const onMe = B.hexes[s.bandit].v.some(v => s.vo[v] === seat);
  if (s.step === 'roll') {
    if (has('ranger') && level !== 'easy' && (onMe || (P.kn + 1 >= HX.armyMin && s.army !== seat && (s.army < 0 || P.kn + 1 > s.p[s.army].kn)))) return { k: 'play', card: 'ranger' };
    return { k: 'roll' };
  }
  if (s.step !== 'main') return null;
  // offers: wait for answers, then trade with whoever said yes (the one with the fewest points)
  const mine = s.offers.filter(o => o.from === seat);
  for (const o of mine) {
    if (o.yes.length) { const w = o.yes.slice().sort((a, b) => publicVp(s, a) - publicVp(s, b))[0]; return { k: 'confirm', id: o.id, with: w }; }
    const asked = o.to >= 0 ? [o.to] : active(s).filter(i => i !== seat);
    if (asked.every(i => o.no.includes(i))) return { k: 'cancel', id: o.id };
  }
  if (mine.length) return null;
  // the win, if one build away
  const pts = vp(s, seat);
  if (pts >= HX.win - 2) {
    if (pts >= HX.win - 1 && hasRes(P.res, COST.village) && legalVillages(s, seat).length) return { k: 'build', what: 'village', v: bestSpots(s, seat, level, legalVillages(s, seat))[0].v };
    if (hasRes(P.res, COST.town) && legalTowns(s, seat).length) return { k: 'build', what: 'town', v: legalTowns(s, seat)[0] };
  }
  // charters
  if (!s.played) {
    if (has('ranger') && (onMe || (level !== 'easy' && P.kn + 1 >= HX.armyMin && s.army !== seat && (s.army < 0 || P.kn + 1 > s.p[s.army].kn)))) return { k: 'play', card: 'ranger' };
    if (has('roadworks') && P.roads >= 2 && legalRoads(s, seat).length && (level === 'easy' || roadPlan(s, seat, level) || roadExtend(s, seat) >= 0)) return { k: 'play', card: 'roadworks' };
    if (has('windfall')) {
      const g = goal(s, seat, level), cost = g ? g.cost : COST.town;
      const need = []; for (const r of RES) for (let k = (P.res[r] | 0); k < (cost[r] | 0); k++) need.push(r);
      const avail = need.filter(r => s.bank[r] > 0);
      const r1 = avail[0] || RES.find(r => s.bank[r] > 1) || RES.find(r => s.bank[r] > 0);
      if (r1) {
        const b2 = { ...s.bank }; b2[r1]--;
        const r2 = avail.slice(1).find(r => b2[r] > 0) || (b2[r1] > 0 ? r1 : RES.find(r => b2[r] > 0));
        if (r2 && (avail.length || level === 'easy')) return { k: 'play', card: 'windfall', r: r1, r2 };
      }
    }
    if (has('market')) {
      const r = marketPick(s, seat), others = active(s).filter(i => i !== seat).reduce((n, i) => n + handSize(s.p[i].res), 0);
      if (others >= 6 || level === 'easy') return { k: 'play', card: 'market', r };
    }
    if (has('ranger') && level === 'hard' && s.bandit !== leaderHex(s, seat)) return { k: 'play', card: 'ranger' };
  }
  // building
  const g = goal(s, seat, level);
  const mem = s.mem[seat] || (s.mem[seat] = { turn: -1, offers: 0, banks: 0 });
  if (mem.turn !== s.turns) { mem.turn = s.turns; mem.offers = 0; mem.banks = 0; }
  if (g && hasRes(P.res, g.cost)) {
    if (level === 'easy' && rng() < 0.2) return { k: 'end' };
    return g.what === 'charter' ? { k: 'charter' } : g.what === 'road' ? { k: 'build', what: 'road', e: g.e } : { k: 'build', what: g.what, v: g.v };
  }
  // anything else it can afford that still helps
  if (hasRes(P.res, COST.town) && legalTowns(s, seat).length) return { k: 'build', what: 'town', v: legalTowns(s, seat)[0] };
  if (hasRes(P.res, COST.village) && legalVillages(s, seat).length) return { k: 'build', what: 'village', v: bestSpots(s, seat, level, legalVillages(s, seat))[0].v };
  if (g && mem.banks < (level === 'easy' ? 2 : 6)) {
    const t = bankFor(s, seat, g.cost);
    if (t) { mem.banks++; return t; }
  }
  // a trade with the other players: one card it has plenty of for one it misses
  if (g && level !== 'easy' && mem.offers < (level === 'hard' ? 2 : 1) && missing(P.res, g.cost) <= 2) {
    const need = RES.find(r => (P.res[r] | 0) < (g.cost[r] | 0));
    const spare = RES.slice().sort((a, b) => (P.res[b] - (g.cost[b] | 0)) - (P.res[a] - (g.cost[a] | 0))).find(r => r !== need && (P.res[r] | 0) - (g.cost[r] | 0) >= 1);
    if (need && spare) {
      mem.offers++;
      const giveN = level === 'hard' || (P.res[spare] | 0) - (g.cost[spare] | 0) < 2 ? 1 : 2;
      return { k: 'offer', to: -1, give: { [spare]: giveN }, get: { [need]: 1 } };
    }
  }
  // too many cards with a 7 coming: a charter or a road to spend them
  if (handSize(P.res) > HX.hand) {
    if (hasRes(P.res, COST.charter) && s.deck.length) return { k: 'charter' };
    const re = legalRoads(s, seat);
    if (hasRes(P.res, COST.road) && re.length && P.roads > 3) { const pl = roadPlan(s, seat, level); return { k: 'build', what: 'road', e: pl && pl.first >= 0 && re.includes(pl.first) ? pl.first : re[0] }; }
  }
  if (hasRes(P.res, COST.charter) && s.deck.length && (!g || g.what === 'charter' || handSize(P.res) >= (level === 'easy' ? 5 : 6))) return { k: 'charter' };
  return { k: 'end' };
}
function leaderHex(s, seat) { return banditPick(s, seat, 'hard', () => 0.5); }
// a bot answering a trade offer made to it: yes when it gets closer to what it wants and the other player isn't about to win
export function answer(s, seat, o, level = 'normal', rng = Math.random) {
  const P = s.p[seat];
  if (!P || P.out) return false;
  const mineGive = o.from === seat ? o.give : o.get, mineGet = o.from === seat ? o.get : o.give;
  if (!hasRes(P.res, mineGive)) return false;
  const other = o.from === seat ? -1 : o.from;
  if (other >= 0 && publicVp(s, other) >= (level === 'hard' ? HX.win - 2 : HX.win - 1)) return false;
  if (level === 'easy') return hash(o.id, seat, s.turns) < 0.35;
  const g = goal(s, seat, level), cost = g ? g.cost : COST.village;
  const after = { ...P.res }; addRes(after, mineGive, -1); addRes(after, mineGet, 1);
  const before = missing(P.res, cost), now = missing(after, cost);
  const nGive = handSize(mineGive), nGet = handSize(mineGet);
  if (now < before) return nGet >= nGive - (level === 'hard' ? 0 : 1);
  if (now === before && nGet > nGive) return true;
  return false;
}
// what a turn timer does for someone who didn't move in time (and for someone who left during a 7)
export function autoAct(s, seat) {
  const c = current(s);
  if (!c.includes(seat)) return null;
  if (s.phase === 'setup' || s.step === 'discard' || s.step === 'bandit' || s.step === 'steal') return bot(s, seat, 'easy', () => 0.37);
  if (s.step === 'roads') return { k: 'skip' };
  if (s.step === 'roll') return { k: 'roll' };
  if (s.step === 'build') return { k: 'pass' };
  if (s.step === 'main') return { k: 'end' };
  return null;
}

export const HEXLANDS = { init, view, act, current, result, plies, autoAct, leave, standings, bot, answer, vp };
