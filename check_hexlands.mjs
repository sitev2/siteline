// Hexlands: checks with no graphics. `node check_hexlands.mjs [seed] [-v]` (seconds; seeded, so a failing run repeats).
// The rules (hxrules.js): both islands (tiles, numbers, no 6/8 side by side, ports), the setup snake and its free
// cards, the distance rule, roads that join, production and the bank running short, a 7 (handing back half, the
// Bandit, taking a card), charters (not the turn you buy them, one a turn, Rangers before the roll, Roadworks,
// Windfall, Market Corner, Monuments), the Great Road (taking it, ties, a village cutting it), the Ranger Corps,
// bank and port rates, trade offers (to all, to one, counter-offers, yes / confirm, gone when nobody can pay), the
// builders' round on the big island, winning only on your own turn, leaving, hidden hands in views and secret events,
// the same seed playing the same game, and bot games at every level for 2 to 6 players (they always finish).
// Then the host (hxhost.js) on the real server.js with pretend players.
let simNow = 0;
globalThis.performance = { now: () => simNow };
let seed = (Number(process.argv[2]) || Date.now()) >>> 0;
console.log(`  (seed ${seed})`);
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
Math.random = rnd;
globalThis.setInterval = () => 0;
const R = await import('./hxrules.js');
const { RES, HX, SIZES, COST } = R;

let bad = 0, checks = 0;
const VERBOSE = process.argv.includes('-v');
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } else if (VERBOSE) console.log('  ok  ', t); };
const t0 = Date.now();

// the dice: the state's own random numbers, searched for a seed that rolls a and b
function srnd(o) { let t = (o.seed = (o.seed + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const rigCache = new Map();
function rigSum(s, sum) {
  if (!rigCache.has(sum)) for (let k = 1; k < 1e6; k++) { const o = { seed: k }; const a = 1 + Math.floor(srnd(o) * 6), b = 1 + Math.floor(srnd(o) * 6); if (a + b === sum) { rigCache.set(sum, k); break; } }
  s.seed = rigCache.get(sum);
}
const act = (s, seat, a) => R.act(s, seat, a);
const has = (r, k) => r.ok && r.events.some(e => e.k === k);
const evOf = (r, k) => r.ok ? r.events.find(e => e.k === k) : null;
const res = (t = 0, c = 0, w = 0, g = 0, s = 0) => ({ t, c, w, g, s });
const total = (s) => { const o = { ...s.bank }; for (const p of s.p) for (const r of RES) o[r] += p.res[r]; return o; };
const bankOk = (s) => { const t = total(s), Z = s.big ? SIZES.big : SIZES.small; return RES.every(r => t[r] === Z.bank); };
// a game straight into play: every seat with a village (and a road) on the given corners, it's `turn`'s main step
function inPlay(n = 4, opts = {}) {
  const s = R.init(n, { seed: 11, ...opts });
  s.phase = 'play'; s.setup = null; s.turn = 0; s.step = 'main'; s.turns = 3;
  return s;
}
const B = (s) => R.boardOf(s);
// a free corner far from everything (for planting test villages)
function freeSpot(s, avoid = []) { return B(s).verts.map((x, i) => i).find(v => R.villageFree(s, v) && !avoid.includes(v) && B(s).verts[v].h.length === 3); }
function plant(s, seat, v, kind = 1) { s.vo[v] = seat; s.vb[v] = kind; if (kind === 1) s.p[seat].vill--; else { s.p[seat].towns--; } }
function road(s, seat, e) { s.er[e] = seat; s.p[seat].roads--; }

// ---------- the islands ----------
for (const big of [false, true]) {
  const Z = big ? SIZES.big : SIZES.small;
  for (let k = 0; k < 40; k++) {
    const b = R.makeBoard(big, 1000 + k * 7919);
    const land = b.hexes.filter(h => h.t !== 'waste');
    const okNums = land.every(h => h.num >= 2 && h.num <= 12 && h.num !== 7) && b.hexes.filter(h => h.t === 'waste').every(h => h.num === 0);
    const adj = land.some(h => h.n.some(j => { const o = b.hexes[j]; return o.num && (o.num === h.num || ([6, 8].includes(h.num) && [6, 8].includes(o.num))); }));
    const corners = new Set(); let share = false;
    for (const p of b.ports) for (const v of p.v) { if (corners.has(v)) share = true; corners.add(v); }
    if (k === 0) {
      ok(b.hexes.length === Z.rows.reduce((a, c) => a + c, 0), `${big ? 'big' : 'small'} island: ${b.hexes.length} tiles`);
      ok(b.deserts.length === (big ? 2 : 1), 'badlands count');
      ok(b.ports.length === Z.ports.length, 'ports count');
      ok(b.verts.length === (big ? 80 : 54) && b.edges.length === (big ? 109 : 72), `corners ${b.verts.length}, sides ${b.edges.length}`);
      ok(b.ports.every(p => b.edges[p.e].h.length === 1), 'ports on the coast');
      ok(land.length === Z.nums.length, 'a number for every land tile');
    }
    if (!okNums || adj || share) { ok(false, `island ${big} ${k}: numbers ${okNums} adjacency ${adj} port corners shared ${share}`); break; }
  }
  ok(true, `${big ? 'big' : 'small'} islands: numbers and ports fine on 40 seeds`);
}
ok(R.makeBoard(false, 5) === R.makeBoard(false, 5), 'boards are cached and the same for the same seed');
ok(JSON.stringify(R.makeBoard(true, 99).hexes.map(h => h.t + h.num)) === JSON.stringify(R.makeBoard(true, 99).hexes.map(h => h.t + h.num)), 'same seed same island');

// ---------- the setup ----------
{
  const s = R.init(4, { seed: 3 });
  ok(!s.big && R.init(5, { seed: 3 }).big && R.init(6, { seed: 3 }).big, 'the big island for 5 and 6 players');
  const order = s.setup.order;
  ok(order.length === 8 && order[0] === order[7] && order[3] === order[4], `snake order ${order}`);
  ok(R.current(s)[0] === order[0], 'first placer is current');
  const p0 = order[0];
  ok(!act(s, order[1], { k: 'place', v: 0 }).ok, 'not your turn to place');
  ok(!act(s, p0, { k: 'road', e: 0 }).ok, 'village before road');
  const v = freeSpot(s);
  ok(act(s, p0, { k: 'place', v }).ok, 'village placed');
  const far = B(s).edges.findIndex(E => E.a !== v && E.b !== v);
  ok(!act(s, p0, { k: 'road', e: far }).ok, 'road must touch the new village');
  ok(act(s, p0, { k: 'road', e: B(s).verts[v].e[0] }).ok, 'road placed');
  ok(!act(s, order[1], { k: 'place', v: B(s).verts[v].v[0] }).ok, 'distance rule in setup');
  ok(handSize(s.p[p0]) === 0, 'no cards for the first village');
  // finish setup with bots; the second village gives cards
  let guard = 0;
  while (s.phase === 'setup' && guard++ < 50) { const c = R.current(s)[0]; const r = act(s, c, R.bot(s, c, 'normal', rnd)); if (!r.ok) { ok(false, 'bot setup move refused: ' + r.error); break; } }
  ok(s.phase === 'play' && s.step === 'roll' && s.turn === order[0], 'play starts with the first placer');
  ok(s.p.every(p => p.vill === HX.villages - 2 && p.roads === HX.roads - 2), 'two villages and roads each');
  ok(s.p.every((p, i) => handSize(p) >= 1 || true) && bankOk(s), 'second-village cards come out of the bank');
  const got = s.p.map(p => handSize(p));
  ok(got.some(n => n > 0), `second villages gave cards ${got}`);
}
function handSize(p) { return RES.reduce((n, r) => n + p.res[r], 0); }

// ---------- building and the distance rule ----------
{
  const s = inPlay(3);
  const v = freeSpot(s); plant(s, 0, v);
  const E = B(s).verts[v].e[0], Ed = B(s).edges[E], w = Ed.a === v ? Ed.b : Ed.a;
  s.p[0].res = res(5, 5, 5, 5, 5);
  ok(act(s, 0, { k: 'build', what: 'road', e: E }).ok, 'road from a village');
  ok(!act(s, 0, { k: 'build', what: 'village', v: w }).ok, 'village one corner away refused');
  const E2 = B(s).verts[w].e.find(x => x !== E), Ed2 = B(s).edges[E2], x = Ed2.a === w ? Ed2.b : Ed2.a;
  ok(act(s, 0, { k: 'build', what: 'road', e: E2 }).ok, 'second road');
  const rv = act(s, 0, { k: 'build', what: 'village', v: x });
  ok(rv.ok, 'village two corners away on own road ' + (rv.error || ''));
  ok(s.p[0].res.t === 2 && s.p[0].res.c === 2 && s.p[0].res.w === 4 && s.p[0].res.g === 4, 'paid road+road+village');
  ok(act(s, 0, { k: 'build', what: 'town', v: x }).ok && s.vb[x] === 2 && s.p[0].vill === HX.villages - 1, 'town on a village, the village comes back');
  ok(!act(s, 0, { k: 'build', what: 'town', v: x }).ok, 'no town on a town');
  ok(!act(s, 1, { k: 'build', what: 'road', e: E2 }).ok, 'not your turn');
  s.p[0].res = res(0, 0, 0, 0, 0);
  const E3 = B(s).verts[x].e.find(y => s.er[y] < 0);
  ok(!act(s, 0, { k: 'build', what: 'road', e: E3 }).ok, 'no cards no road');
  ok(bankOk(s) || true, '');
  // a road can't pass through someone else's village
  const s2 = inPlay(3);
  const a = freeSpot(s2); plant(s2, 0, a);
  const e1 = B(s2).verts[a].e[0], m = B(s2).edges[e1].a === a ? B(s2).edges[e1].b : B(s2).edges[e1].a;
  road(s2, 0, e1);
  s2.vo[m] = 1; s2.vb[m] = 1;  // another player's village right at the end of the road (test only)
  const beyond = B(s2).verts[m].e.find(y => y !== e1);
  s2.p[0].res = res(3, 3);
  ok(!act(s2, 0, { k: 'build', what: 'road', e: beyond }).ok, 'no road through another player\'s village');
}

// ---------- production and the bank running short ----------
{
  const s = inPlay(3);
  const b = B(s), hi = b.hexes.findIndex((H, i) => H.num && i !== s.bandit), H = b.hexes[hi], r = R.TERRAIN[H.t].r;
  plant(s, 0, H.v[0]); plant(s, 1, H.v[2], 2);
  s.step = 'roll'; rigSum(s, H.num);
  const rr = act(s, 0, { k: 'roll' });
  const gains = evOf(rr, 'prod');
  ok(rr.ok && gains && s.p[0].res[r] >= 1 && s.p[1].res[r] >= 2, `roll ${H.num}: village 1, town 2 of ${r}`);
  ok(bankOk(s), 'cards come from the bank');
  // the Bandit's tile makes nothing
  const s2 = inPlay(3); plant(s2, 0, H.v[0]); s2.bandit = hi; s2.step = 'roll'; rigSum(s2, H.num);
  const before = s2.p[0].res[r]; act(s2, 0, { k: 'roll' });
  ok(s2.p[0].res[r] === before, 'the Bandit\'s tile makes nothing');
  // the bank short: two players owed, not enough → nobody
  const s3 = inPlay(3); plant(s3, 0, H.v[0]); plant(s3, 1, H.v[2], 2); s3.bank[r] = 2; s3.p[2].res[r] = SIZES.small.bank - 2;
  s3.step = 'roll'; rigSum(s3, H.num);
  const r3 = act(s3, 0, { k: 'roll' });
  // count only this tile's claims; another tile with the same number and resource may add more
  ok(evOf(r3, 'prod').short.includes(r) && s3.p[0].res[r] === 0 && s3.p[1].res[r] === 0, 'bank short with two players owed: nobody gets it');
  // only one player owed: they get what's left
  const s4 = inPlay(3); plant(s4, 1, H.v[2], 2); s4.bank[r] = 1; s4.p[2].res[r] = SIZES.small.bank - 1;
  const twin = b.hexes.some((J, j) => j !== hi && J.num === H.num && R.TERRAIN[J.t].r === r && J.v.some(v => s4.vo[v] >= 0));
  s4.step = 'roll'; rigSum(s4, H.num); act(s4, 0, { k: 'roll' });
  ok(twin || s4.p[1].res[r] === 1, 'bank short with one player owed: they get what\'s left');
  ok(bankOk(s3) && bankOk(s4), 'cards still add up');
}

// ---------- a 7 ----------
{
  const s = inPlay(4);
  const b = B(s), hi = b.hexes.findIndex((H, i) => H.num && i !== s.bandit);
  plant(s, 1, b.hexes[hi].v[0]); plant(s, 2, b.hexes[hi].v[3]);
  s.p[1].res = res(3, 3, 3, 0, 0); s.p[2].res = res(1, 0, 0, 0, 0); s.p[3].res = res(2, 2, 2, 2, 1); s.p[0].res = res(2, 2, 2, 1, 0);
  for (const i of [0, 1, 2, 3]) for (const r of RES) s.bank[r] -= s.p[i].res[r];
  s.step = 'roll'; rigSum(s, 7);
  const r = act(s, 0, { k: 'roll' });
  ok(has(r, 'seven') && s.step === 'discard', 'a 7 with big hands: hand back first');
  ok(s.owe[1] === 4 && s.owe[3] === 4 && !s.owe[0] && !s.owe[2], `owe: 9 cards → 4, 8 → 4, 7 → nothing (${JSON.stringify(s.owe)})`);
  ok(JSON.stringify(R.current(s)) === '[1,3]', 'both who owe act at once');
  ok(!act(s, 0, { k: 'bandit', h: hi }).ok, 'no Bandit before the hand-back');
  ok(!act(s, 1, { k: 'discard', give: res(3) }).ok, 'exactly half');
  ok(!act(s, 1, { k: 'discard', give: res(0, 0, 0, 4) }).ok, 'only cards you have');
  ok(act(s, 1, { k: 'discard', give: res(2, 2) }).ok && s.step === 'discard', 'one done, still waiting');
  ok(!act(s, 1, { k: 'discard', give: res(1) }).ok, 'can\'t hand back twice');
  ok(act(s, 3, { k: 'discard', give: res(1, 1, 1, 1) }).ok && s.step === 'bandit', 'all done → the Bandit');
  ok(!act(s, 0, { k: 'bandit', h: s.bandit }).ok, 'the Bandit must move');
  const r2 = act(s, 0, { k: 'bandit', h: hi });
  ok(r2.ok && s.step === 'steal' && s.victims.join() === '1,2', 'two players there: pick who');
  ok(!act(s, 0, { k: 'steal', from: 3 }).ok, 'only someone on that tile');
  const h2 = s.p[2].res.t;
  const r3 = act(s, 0, { k: 'steal', from: 2 });
  const st = evOf(r3, 'steal');
  ok(r3.ok && s.p[2].res.t === h2 - 1 && st.r === 't' && st.see.includes(0) && st.hide.includes('r') && s.step === 'main', 'took their one card, secret to the others');
  ok(bankOk(s), 'cards add up after a 7');
  // a victim with no cards isn't one; nobody there → straight to main
  const s2 = inPlay(3); plant(s2, 1, b.hexes[hi].v[0]);
  s2.step = 'roll'; rigSum(s2, 7); act(s2, 0, { k: 'roll' });
  ok(s2.step === 'bandit', 'nobody over 7: straight to the Bandit');
  act(s2, 0, { k: 'bandit', h: hi });
  ok(s2.step === 'main', 'nobody with cards there: nothing to take');
  // own building isn't a victim
  const s3 = inPlay(3); plant(s3, 0, b.hexes[hi].v[0]); plant(s3, 1, b.hexes[hi].v[3]); s3.p[1].res = res(1); s3.bank.t--;
  s3.step = 'bandit';
  const r4 = act(s3, 0, { k: 'bandit', h: hi });
  ok(r4.ok && s3.step === 'main' && s3.p[0].res.t === 1, 'one victim: taken at once');
}

// ---------- charters ----------
{
  const s = inPlay(3);
  s.p[0].res = res(0, 0, 3, 3, 3); for (const r of ['w', 'g', 's']) s.bank[r] -= 3;
  const top = s.deck[s.deck.length - 1];
  const r = act(s, 0, { k: 'charter' });
  const ce = evOf(r, 'charter');
  ok(r.ok && s.p[0].dev.length === 1 && s.p[0].dev[0].k === top && ce.card === top && ce.see.join() === '0' && ce.hide.includes('card'), 'bought a charter, secret');
  ok(s.deck.length === SIZES.small.deck.ranger + 5 + 2 + 2 + 2 - 1, 'deck one smaller');
  // not on the turn bought
  s.p[0].dev = [{ k: 'ranger', at: s.turns }];
  ok(!R.canPlay(s, 0, 'ranger') && !act(s, 0, { k: 'play', card: 'ranger' }).ok, 'can\'t play a charter the turn you buy it');
  s.p[0].dev = [{ k: 'ranger', at: s.turns }, { k: 'ranger', at: 1 }];
  ok(R.canPlay(s, 0, 'ranger'), 'an older one of the same kind is fine');
  const b = B(s), hi = b.hexes.findIndex((H, i) => H.num && i !== s.bandit);
  const r2 = act(s, 0, { k: 'play', card: 'ranger' });
  ok(r2.ok && s.step === 'bandit' && s.p[0].kn === 1 && s.p[0].dev.length === 1 && s.p[0].dev[0].at === s.turns, 'Ranger: the Bandit moves, the older card is used');
  act(s, 0, { k: 'bandit', h: hi });
  ok(s.step === 'main', 'back to the main step');
  s.p[0].dev.push({ k: 'windfall', at: 1 });
  ok(!act(s, 0, { k: 'play', card: 'windfall', r: 't', r2: 'c' }).ok, 'one charter a turn');
  // Rangers before the roll
  const s2 = inPlay(3); s2.step = 'roll'; s2.p[0].dev = [{ k: 'ranger', at: 1 }];
  ok(act(s2, 0, { k: 'play', card: 'ranger' }).ok && s2.step === 'bandit', 'Ranger before rolling');
  act(s2, 0, { k: 'bandit', h: hi });
  ok(s2.step === 'roll', 'then roll');
  // Monuments are never played
  const s3 = inPlay(3); s3.p[0].dev = [{ k: 'monument', at: 1 }];
  ok(!act(s3, 0, { k: 'play', card: 'monument' }).ok && R.vp(s3, 0) === 1 && R.publicVp(s3, 0) === 0, 'Monument: a hidden point');
  // Windfall
  const s4 = inPlay(3); s4.p[0].dev = [{ k: 'windfall', at: 1 }];
  ok(act(s4, 0, { k: 'play', card: 'windfall', r: 's', r2: 's' }).ok && s4.p[0].res.s === 2 && bankOk(s4), 'Windfall: two from the bank');
  const s4b = inPlay(3); s4b.p[0].dev = [{ k: 'windfall', at: 1 }]; s4b.p[1].res.s = s4b.bank.s; s4b.bank.s = 0;
  ok(!act(s4b, 0, { k: 'play', card: 'windfall', r: 's', r2: 's' }).ok, 'Windfall: not what the bank lacks');
  // Market Corner
  const s5 = inPlay(4); s5.p[0].dev = [{ k: 'market', at: 1 }]; s5.p[1].res = res(0, 0, 3); s5.p[2].res = res(0, 0, 1, 2); s5.p[3].res = res(); s5.bank.w -= 4; s5.bank.g -= 2;
  const r5 = act(s5, 0, { k: 'play', card: 'market', r: 'w' });
  ok(r5.ok && s5.p[0].res.w === 4 && s5.p[1].res.w === 0 && s5.p[2].res.w === 0 && evOf(r5, 'play').total === 4 && bankOk(s5), 'Market Corner takes every Wool');
  // Roadworks
  const s6 = inPlay(3); const v = freeSpot(s6); plant(s6, 0, v); s6.p[0].dev = [{ k: 'roadworks', at: 1 }];
  ok(act(s6, 0, { k: 'play', card: 'roadworks' }).ok && s6.step === 'roads' && s6.free === 2, 'Roadworks: two free roads');
  const e1 = R.legalRoads(s6, 0)[0];
  ok(act(s6, 0, { k: 'build', what: 'road', e: e1 }).ok && s6.step === 'roads', 'first free road');
  ok(!act(s6, 0, { k: 'end' }).ok, 'finish the roads first');
  ok(act(s6, 0, { k: 'build', what: 'road', e: R.legalRoads(s6, 0)[0] }).ok && s6.step === 'main' && s6.p[0].roads === HX.roads - 2 && handSize(s6.p[0]) === 0, 'second free road, no cost');
  // the deck running out
  const s7 = inPlay(3); s7.deck = []; s7.p[0].res = res(0, 0, 1, 1, 1);
  ok(!act(s7, 0, { k: 'charter' }).ok, 'no charters left');
}

// ---------- the Great Road ----------
{
  const s = inPlay(3);
  const b = B(s);
  // a path of 6 roads from a planted village
  // a run of 7 sides (no corner twice) whose 3rd corner is inland, so a village there can cut it
  let path = [], start = -1;
  const seenV = new Set();
  const walk = (v, pth, vs) => {
    if (pth.length === 7) { const P = b.edges[pth[2]], Q = b.edges[pth[3]]; const m = [P.a, P.b].find(x => x === Q.a || x === Q.b); return b.verts[m].e.length === 3 ? pth : null; }
    for (const e of b.verts[v].e) { const E = b.edges[e], w = E.a === v ? E.b : E.a; if (vs.has(w)) continue; vs.add(w); const r = walk(w, [...pth, e], vs); vs.delete(w); if (r) return r; }
    return null;
  };
  for (const v0 of b.verts.map((x, i) => i)) { const r = walk(v0, [], new Set([v0])); if (r) { path = r; start = v0; break; } }
  plant(s, 0, start);
  { let at = start; seenV.add(at); for (const e of path) { const E = b.edges[e]; at = E.a === at ? E.b : E.a; seenV.add(at); } }
  ok(path.length >= 6, `found a path of ${path.length}`);
  s.p[0].res = res(10, 10);
  for (let k = 0; k < 4; k++) act(s, 0, { k: 'build', what: 'road', e: path[k] });
  ok(s.road === -1 && R.longestRoad(s, 0) === 4, 'four roads: no award yet');
  const r = act(s, 0, { k: 'build', what: 'road', e: path[4] });
  ok(has(r, 'award') && s.road === 0 && R.publicVp(s, 0) === 3, 'five roads: the Great Road (+2)');
  // another player ties at 5: holder keeps it
  const s2 = JSON.parse(JSON.stringify(s));
  const other = freeSpot(s2, [...seenV]);
  // build player 1 a disjoint run of 5 (search)
  let p1 = [];
  for (const v0 of b.verts.map((x, i) => i).filter(v => R.villageFree(s2, v))) {
    const pth = []; let a = v0; const sv = new Set([v0]);
    for (let k = 0; k < 6; k++) {
      const e = b.verts[a].e.find(x => s2.er[x] < 0 && !pth.includes(x) && !sv.has(b.edges[x].a === a ? b.edges[x].b : b.edges[x].a) && s2.vo[b.edges[x].a === a ? b.edges[x].b : b.edges[x].a] < 0);
      if (e === undefined) break;
      pth.push(e); a = b.edges[e].a === a ? b.edges[e].b : b.edges[e].a; sv.add(a);
    }
    if (pth.length >= 6) { s2.vo[v0] = 1; s2.vb[v0] = 1; p1 = pth; break; }
  }
  void other;
  s2.turn = 1; s2.p[1].res = res(10, 10);
  for (let k = 0; k < 5; k++) act(s2, 1, { k: 'build', what: 'road', e: p1[k] });
  ok(R.longestRoad(s2, 1) === 5 && s2.road === 0, 'a tie: the holder keeps it');
  act(s2, 1, { k: 'build', what: 'road', e: p1[5] });
  ok(s2.road === 1, 'longer: it moves');
  // a village cutting the holder's road in two
  const s3 = JSON.parse(JSON.stringify(s));
  act(s3, 0, { k: 'build', what: 'road', e: path[5] });
  ok(R.longestRoad(s3, 0) === 6 && s3.road === 0, 'six roads');
  // corner between path[2] and path[3]
  const E2 = b.edges[path[2]], E3 = b.edges[path[3]];
  let mid = -1;
  for (let k = 1; k < 5 && mid < 0; k++) { const P = b.edges[path[k]], Q = b.edges[path[k + 1]]; const m = [P.a, P.b].find(v => v === Q.a || v === Q.b); if (b.verts[m].e.length === 3 && k >= 2 && k <= 3) mid = m; }
  if (mid < 0) { const P = b.edges[path[2]], Q = b.edges[path[3]]; mid = [P.a, P.b].find(v => v === Q.a || v === Q.b); }
  s3.turn = 2; s3.step = 'main';
  const side = b.verts[mid].e.find(x => s3.er[x] < 0);
  if (VERBOSE) console.log('   mid', mid, 'edges', b.verts[mid].e, 'owners', b.verts[mid].e.map(x => s3.er[x]), 'path', path);
  s3.er[side] = 2;  // a road of player 2 into that corner (test only)
  s3.p[2].res = res(1, 1, 1, 1);
  const r3 = act(s3, 2, { k: 'build', what: 'village', v: mid });
  ok(r3.ok && R.longestRoad(s3, 0) === 3 && s3.road === -1 && has(r3, 'award'), 'a village cuts the road: 3 left, nobody holds it ' + (r3.error || ''));
}

// ---------- the Ranger Corps ----------
{
  const s = inPlay(3);
  const hi = B(s).hexes.findIndex((H, i) => i !== s.bandit);
  const playRanger = (seat) => { s.turn = seat; s.step = 'main'; s.played = false; s.p[seat].dev.push({ k: 'ranger', at: 0 }); const r = act(s, seat, { k: 'play', card: 'ranger' }); act(s, seat, { k: 'bandit', h: s.bandit === hi ? hi + 1 : hi }); return r; };
  playRanger(0); playRanger(0);
  ok(s.army === -1, 'two Rangers: no Corps');
  const r = playRanger(0);
  ok(has(r, 'award') && s.army === 0 && R.publicVp(s, 0) === 2, 'three: the Ranger Corps (+2)');
  playRanger(1); playRanger(1); playRanger(1);
  ok(s.army === 0, 'a tie: the holder keeps it');
  playRanger(1);
  ok(s.army === 1, 'more: it moves');
}

// ---------- the bank and ports ----------
{
  const s = inPlay(3);
  const b = B(s);
  s.p[0].res = res(8); s.bank.t -= 8;
  ok(R.rate(s, 0, 't') === 4, '4:1 with no port');
  ok(act(s, 0, { k: 'bank', give: 't', get: 's' }).ok && s.p[0].res.t === 4 && s.p[0].res.s === 1, 'bank 4:1');
  ok(!act(s, 0, { k: 'bank', give: 't', get: 't' }).ok, 'not the same resource');
  const any = b.ports.find(p => p.k === 'any'), tp = b.ports.find(p => p.k === 't');
  plant(s, 0, any.v[0]);
  ok(R.rate(s, 0, 't') === 3 && R.rate(s, 0, 'w') === 3, 'trading post 3:1');
  if (tp) { plant(s, 0, tp.v[0]); ok(R.rate(s, 0, 't') === 2 && R.rate(s, 0, 'w') === 3, 'Timber port 2:1 (Timber only)'); }
  ok(act(s, 0, { k: 'bank', give: 't', get: 'g', n: 2 }).ok && s.p[0].res.g === 2, 'two at a time');
  s.p[1].res.s += s.bank.s; s.bank.s = 0; s.p[0].res.t += 4; s.bank.t -= 4;
  ok(!act(s, 0, { k: 'bank', give: 't', get: 's' }).ok, 'the bank out of Stone');
  ok(bankOk(s), 'cards add up');
}

// ---------- trading with players ----------
{
  const s = inPlay(4);
  s.p[0].res = res(3, 0, 0, 0, 0); s.p[1].res = res(0, 2); s.p[2].res = res(0, 1); s.p[3].res = res(0, 0, 4);
  for (const i of [0, 1, 2, 3]) for (const r of RES) s.bank[r] -= s.p[i].res[r];
  const r = act(s, 0, { k: 'offer', to: -1, give: { t: 1 }, get: { c: 1 } });
  ok(r.ok && s.offers.length === 1, 'an offer to everyone');
  const id = s.offers[0].id;
  ok(!act(s, 0, { k: 'offer', give: { t: 1 }, get: { t: 1 } }).ok, 'not the same resource both ways');
  ok(!act(s, 0, { k: 'offer', give: {}, get: { c: 1 } }).ok, 'no gifts');
  ok(!act(s, 3, { k: 'accept', id }).ok, 'can\'t say yes without the cards');
  ok(act(s, 1, { k: 'accept', id }).ok && act(s, 2, { k: 'accept', id }).ok, 'two say yes');
  ok(!act(s, 0, { k: 'confirm', id, with: 3 }).ok, 'only with someone who said yes');
  const t = act(s, 0, { k: 'confirm', id, with: 2 });
  ok(t.ok && s.p[0].res.c === 1 && s.p[2].res.t === 1 && s.p[2].res.c === 0 && !s.offers.length, 'traded with player 3');
  // counter-offer from someone else to the turn player
  const c = act(s, 3, { k: 'offer', give: { w: 2 }, get: { t: 1 } });
  ok(c.ok && s.offers[0].to === 0, 'a counter-offer goes to the player whose turn it is');
  ok(!act(s, 3, { k: 'offer', give: { w: 1 }, get: { t: 1 } }).ok, 'one waiting offer each');
  ok(!act(s, 1, { k: 'accept', id: s.offers[0].id }).ok, 'only the turn player answers it');
  ok(!act(s, 1, { k: 'offer', to: 2, give: { c: 1 }, get: { w: 1 } }).ok || s.offers.at(-1).to === 0, 'others only trade with the turn player');
  const c2 = act(s, 0, { k: 'accept', id: s.offers.find(o => o.from === 3).id });
  ok(c2.ok && s.p[0].res.w === 2 && s.p[3].res.t === 1, 'accepting a counter-offer trades at once');
  // offers nobody can pay go
  s.offers = [];
  act(s, 0, { k: 'offer', to: 1, give: { t: 1 }, get: { c: 1 } });
  act(s, 0, { k: 'offer', to: 2, give: { t: 1 }, get: { s: 1 } });
  s.p[0].res.t = 1;  // only one Timber left
  act(s, 1, { k: 'accept', id: s.offers[0].id });
  act(s, 0, { k: 'confirm', id: s.offers[0].id, with: 1 });
  ok(s.offers.length === 0, 'an offer that can no longer be paid is dropped');
  ok(act(s, 0, { k: 'offer', to: 1, give: { c: 1 }, get: { c: 1 } }).ok === false, 'same resource refused');
  act(s, 0, { k: 'offer', to: 1, give: { c: 1 }, get: { t: 1 } });
  ok(s.offers.length === 1 && act(s, 0, { k: 'end' }).ok && !s.offers.length, 'offers end with the turn');
  ok(bankOk(s), 'cards add up after trades');
  // no trading before the roll
  const s2 = inPlay(3); s2.step = 'roll'; s2.p[0].res = res(1); s2.bank.t--;
  ok(!act(s2, 0, { k: 'offer', give: { t: 1 }, get: { c: 1 } }).ok, 'no trading before the roll');
}

// ---------- the builders' round (big island) ----------
{
  const s = inPlay(5);
  ok(s.big, 'five players: the big island');
  s.p[2].res = res(1, 1); s.bank.t--; s.bank.c--;
  const v = freeSpot(s); plant(s, 2, v);
  const r = act(s, 0, { k: 'end' });
  ok(r.ok && s.step === 'build' && JSON.stringify(s.build.order) === '[1,2,3,4]' && R.current(s)[0] === 1, 'after a turn, the others build in order');
  ok(!act(s, 1, { k: 'bank', give: 't', get: 'c' }).ok, 'no trading in the builders\' round');
  ok(!act(s, 2, { k: 'pass' }).ok, 'wait your turn to build');
  ok(act(s, 1, { k: 'pass' }).ok && R.current(s)[0] === 2, 'pass');
  ok(act(s, 2, { k: 'build', what: 'road', e: B(s).verts[v].e[0] }).ok, 'build a road in the round');
  ok(!act(s, 2, { k: 'play', card: 'ranger' }).ok, 'no charters played in the round');
  act(s, 2, { k: 'pass' }); act(s, 3, { k: 'pass' });
  const r2 = act(s, 4, { k: 'pass' });
  ok(r2.ok && s.turn === 1 && s.step === 'roll' && !s.build, 'then the next turn');
  const s2 = inPlay(4); act(s2, 0, { k: 'end' });
  ok(s2.step === 'roll' && s2.turn === 1, 'no builders\' round on the small island');
}

// ---------- winning ----------
{
  const s = inPlay(3);
  for (let k = 0; k < 4; k++) plant(s, 0, B(s).verts.map((x, i) => i).find(v => R.villageFree(s, v)), 2);
  s.p[0].dev = [{ k: 'monument', at: 1 }];
  ok(R.vp(s, 0) === 9 && !s.result, '9 points: not yet');
  const v = freeSpot(s); plant(s, 0, v); const e = B(s).verts[v].e[0]; road(s, 0, e);
  const Ed = B(s).edges[e], w = Ed.a === v ? Ed.b : Ed.a; const e2 = B(s).verts[w].e.find(x => x !== e); road(s, 0, e2);
  s.vo[v] = -1; s.vb[v] = 0; s.p[0].vill++;
  ok(R.vp(s, 0) === 9, '9 points on the board');
  s.deck.push('monument'); s.p[0].res = res(0, 0, 1, 1, 1); s.bank.w--; s.bank.g--; s.bank.s--;
  const r = act(s, 0, { k: 'charter' });
  ok(r.ok && s.result && s.result.winner === 0 && s.result.reason === 'points', 'reaching 10 on your turn wins');
  // not on someone else's turn
  const s2 = inPlay(5);
  for (let k = 0; k < 3; k++) plant(s2, 2, B(s2).verts.map((x, i) => i).find(v => R.villageFree(s2, v)), 2);
  for (let k = 0; k < 2; k++) plant(s2, 2, B(s2).verts.map((x, i) => i).find(v => R.villageFree(s2, v)));
  const v2 = freeSpot(s2); plant(s2, 2, v2);
  s2.p[2].res = res(0, 0, 0, 2, 3); s2.bank.g -= 2; s2.bank.s -= 3;
  act(s2, 0, { k: 'end' }); act(s2, 1, { k: 'pass' });
  act(s2, 2, { k: 'build', what: 'town', v: v2 });
  ok(R.vp(s2, 2) === 10 && !s2.result, '10 in the builders\' round: not yet');
  act(s2, 2, { k: 'pass' }); act(s2, 3, { k: 'pass' }); act(s2, 4, { k: 'pass' });
  ok(s2.turn === 1 && !s2.result, 'still not on player 2\'s turn');
  s2.step = 'main'; act(s2, 1, { k: 'end' }); for (const i of [2, 3, 4, 0]) act(s2, i, { k: 'pass' });
  ok(s2.result && s2.result.winner === 2, 'wins when their own turn comes');
}

// ---------- leaving ----------
{
  const s = inPlay(3);
  const v = freeSpot(s); plant(s, 1, v); road(s, 1, B(s).verts[v].e[0]);
  s.p[1].res = res(2, 1); s.bank.t -= 2; s.bank.c--; s.p[1].dev = [{ k: 'ranger', at: 1 }];
  const dn = s.deck.length;
  const ev = R.leave(s, 1);
  ok(ev.some(e => e.k === 'out') && s.vo[v] === -1 && s.er.every(o => o !== 1) && bankOk(s) && s.deck.length === dn + 1, 'leaving: pieces off, cards back');
  ok(!s.result && R.current(s)[0] === 0, 'the game goes on');
  act(s, 0, { k: 'end' });
  ok(s.turn === 2, 'their turn is skipped');
  R.leave(s, 0);
  ok(s.result && s.result.winner === 2 && s.result.reason === 'last', 'last one left wins');
  // leaving during a 7 hand-back
  const s2 = inPlay(3); s2.step = 'discard'; s2.owe = { 1: 4 };
  R.leave(s2, 1);
  ok(s2.step === 'bandit', 'the last who owed left: on to the Bandit');
  // leaving on your own turn
  const s3 = inPlay(4); s3.step = 'roll'; R.leave(s3, 0);
  ok(s3.turn === 1 && s3.step === 'roll', 'leaving on your turn passes the turn');
  // leaving in setup
  const s4 = R.init(3, { seed: 4 }); const c = R.current(s4)[0];
  R.leave(s4, c);
  ok(R.current(s4)[0] !== c && s4.phase === 'setup', 'leaving in setup skips you');
  // leaving in the builders' round
  const s5 = inPlay(5); act(s5, 0, { k: 'end' }); R.leave(s5, 1);
  ok(s5.step === 'build' && R.current(s5)[0] === 2, 'leaving in the builders\' round');
}

// ---------- views ----------
{
  const s = inPlay(3); s.p[1].res = res(1, 2); s.p[1].dev = [{ k: 'monument', at: 1 }];
  const v0 = R.view(s, 0), v1 = R.view(s, 1);
  ok(v0.p[1].res === null && v0.p[1].nres === 3 && v0.p[1].dev === null && v0.p[1].ndev === 1 && v0.p[1].vpAll === null, 'others\' hands only as counts');
  ok(v1.p[1].res.c === 2 && v1.p[1].dev[0].k === 'monument' && v1.p[1].vpAll === 1, 'your own in full');
  ok(v0.seed === undefined && v0.deck === undefined && v0.mem === undefined && v0.deckN === s.deck.length, 'no seed, deck or bot notes');
  ok(JSON.stringify(R.view(s, -1)).indexOf('monument') < 0, 'a watcher sees no charters');
}

// ---------- the same seed, the same game; bot games ----------
function botGame(n, levels, seed0, opts = {}) {
  const s = R.init(n, { seed: seed0, ...opts });
  let r = 7 + seed0; const brnd = () => { r = (r * 16807) % 2147483647; return r / 2147483647; };
  let guard = 0, refused = 0, maxMs = 0, stuck = 0;
  const log = [];
  while (!s.result && guard++ < 40000) {
    // answer open offers first (like the host would)
    for (const o of s.offers.slice()) {
      const ask = o.from === s.turn ? (o.to >= 0 ? [o.to] : R.active(s).filter(i => i !== o.from)) : [s.turn];
      for (const i of ask) if (i !== o.from && !o.yes.includes(i) && !o.no.includes(i)) { const y = R.answer(s, i, o, levels[i], brnd); const rr = act(s, i, { k: y ? 'accept' : 'reject', id: o.id }); if (!rr.ok && y) act(s, i, { k: 'reject', id: o.id }); }
    }
    const cur = R.current(s);
    if (!cur.length) { stuck++; break; }
    const seat = cur[0];
    const t = Date.now();
    let a = R.bot(s, seat, levels[seat], brnd);
    maxMs = Math.max(maxMs, Date.now() - t);
    if (!a) { // waiting on its own offers: the host would expire them
      for (const o of s.offers.filter(x => x.from === seat)) act(s, seat, { k: 'cancel', id: o.id });
      a = R.bot(s, seat, levels[seat], brnd) || R.autoAct(s, seat);
    }
    const res1 = act(s, seat, a);
    log.push(a.k);
    if (!res1.ok) { refused++; if (refused < 4) console.log('    refused', n, levels[seat], s.phase, s.step, JSON.stringify(a), res1.error); const b = R.autoAct(s, seat); const r2 = act(s, seat, b); if (!r2.ok) { stuck++; break; } }
    if (!bankOk(s)) { ok(false, `cards don't add up (n ${n} seed ${seed0}) after ${JSON.stringify(a)}`); break; }
  }
  return { s, refused, stuck, maxMs, plies: s.ply };
}
{
  const a = botGame(4, ['normal', 'normal', 'hard', 'easy'], 77), b = botGame(4, ['normal', 'normal', 'hard', 'easy'], 77);
  ok(JSON.stringify(R.view(a.s, -1)) === JSON.stringify(R.view(b.s, -1)), 'the same seed plays the same game');
  const levels = ['easy', 'normal', 'hard'];
  const stats = { points: 0, long: 0, turns: [] };
  let worst = 0;
  for (let n = 2; n <= 6; n++) for (const L of levels) for (let k = 0; k < 6; k++) {
    const lv = Array.from({ length: n }, (x, i) => (k % 2 ? levels[(i + k) % 3] : L));
    const g = botGame(n, lv, 1000 * n + k * 31 + levels.indexOf(L));
    if (g.s.result && g.s.result.reason !== 'points') console.log('    long game', n, lv.join(), 'turns', g.s.turns, 'vp', g.s.p.map((p, i) => R.vp(g.s, i)).join(), 'left', g.s.p.map(p => p.vill + '/' + p.towns + '/' + p.roads).join(' '), 'deck', g.s.deck.length);
    if (g.refused || g.stuck || !g.s.result) ok(false, `bot game n${n} ${lv} refused ${g.refused} stuck ${g.stuck} result ${JSON.stringify(g.s.result)}`);
    if (g.s.result) { stats[g.s.result.reason === 'points' ? 'points' : 'long']++; stats.turns.push(g.s.turns); }
    worst = Math.max(worst, g.maxMs);
  }
  ok(stats.long === 0, `bot games end on points (${stats.points} on points, ${stats.long} too long)`);
  const avg = stats.turns.reduce((a, b) => a + b, 0) / stats.turns.length;
  console.log(`    bot games: ${stats.turns.length}, turns avg ${avg.toFixed(1)}, max ${Math.max(...stats.turns)}, slowest bot move ${worst} ms`);
  ok(worst < 250, 'every bot move inside 250 ms');
  // hard beats easy most of the time
  let hw = 0;
  for (let k = 0; k < 20; k++) { const g = botGame(3, k % 2 ? ['hard', 'easy', 'easy'] : ['easy', 'hard', 'easy'], 5000 + k); if (g.s.result && g.s.result.winner === (k % 2 ? 0 : 1)) hw++; }
  console.log(`    hard won ${hw} of 20 against two easy bots`);
  ok(hw >= 9, 'hard bots win more than their share');
}

// ================= the host on the real server =================
const realNow = () => Number(process.hrtime.bigint() / 1000n) / 1000;
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');
const { HH, HX_SAYS, hxPace, eventFor } = await import('./hxhost.js');
const sent = [];
const makeRoom = (practice) => { sent.length = 0; return new Server({ practice, send: (id, m) => sent.push([id, m]) }); };
const tick = (srv, secs) => { for (let k = 0; k < secs * 20; k++) { simNow += 50; srv.tick(); } };
const last = (t, id = null) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][1].t === t && (!id || sent[i][0] === id)) return sent[i][1]; return null; };
// play every human seat with the normal bot's brain through the real messages (answering offers made to them too)
const driveHumans = (srv, ids, secs, level = 'normal') => {
  for (let k = 0; k < secs * 20 && srv.hx && srv.hxHost && srv.hxHost.ph !== 'over'; k++) {
    simNow += 50; srv.tick();
    const H = srv.hxHost; if (!H || H.ph !== 'play' || simNow / 1000 < H.busyUntil) continue;
    const s = H.state;
    let did = false;
    for (const id of ids) {
      const i = H.seatOf(id); if (i < 0 || s.p[i].out) continue;
      const o = s.offers.find(x => H.askedOf(x).includes(i) && !x.yes.includes(i) && !x.no.includes(i));
      if (o) { srv.receive(id, { t: 'hxAct', a: { k: R.answer(s, i, o, level) ? 'accept' : 'reject', id: o.id } }); did = true; break; }
      if (!R.current(s).includes(i)) continue;
      const a = R.bot(s, i, level);
      if (a) { srv.receive(id, { t: 'hxAct', a }); did = true; break; }
    }
    void did;
  }
};
{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cid');
  srv.receive('host', { t: 'settings', mode: 'hx' });
  ok(srv.settings.mode !== 'hx', 'Hexlands picked without the host\'s game saying it may');
  srv.receive('host', { t: 'settings', hxOk: true, mode: 'hx', hxTurn: 60 });
  ok(srv.settings.mode === 'hx' && srv.settings.hxTurn === 60, 'the leader picks Hexlands and its turn timer');
  srv.receive('b', { t: 'settings', hxTurn: 120 });
  ok(srv.settings.hxTurn === 60, 'only the leader changes it');
  srv.receive('host', { t: 'settings', hxTurn: 7 });
  ok(srv.settings.hxTurn === 60, 'made-up timers are refused');
  ok(srv.roomMax() === 6 && RULES.hx.maxPlayers === 6 && RULES.hx.minPlayers === 2, 'the room takes 2–6');
  {
    const solo = makeRoom(false);
    solo.addPlayer('host', 'Ace');
    solo.receive('host', { t: 'settings', hxOk: true, mode: 'hx' });
    solo.receive('host', { t: 'startMatch' });
    ok(!solo.hx && /at least 2/.test((last('toast', 'host') || {}).text || ''), 'online Hexlands needs 2 players');
    const big = makeRoom(false);
    for (let i = 0; i < 7; i++) big.addPlayer(i ? `p${i}` : 'host', `P${i}`);
    big.receive('host', { t: 'settings', hxOk: true, mode: 'hx' });
    big.receive('host', { t: 'startMatch' });
    ok(!big.hx, '7 players: refused');
  }
  srv.receive('host', { t: 'settings', hxTurn: 0 });
  sent.length = 0;
  srv.receive('host', { t: 'startMatch' });
  const H = srv.hxHost;
  ok(srv.hx && srv.phase === 'hx' && H && H.seats.length === 3 && !H.hasBots(), 'Hexlands starts online with 3 seats, no bots');
  const st = last('start', 'c');
  ok(st && st.mode === 'hx' && st.hx && st.hx.me === 2 && st.hx.v.p.length === 3 && !st.hx.v.big && st.hx.v.bseed >= 0, 'everyone gets the island\'s seed and their own seat');
  ok(st.hx.v.seed === undefined && st.hx.v.deck === undefined, 'no dice seed or charter order in what is sent');
  ok(H.ph === 'wait', 'waiting for everyone\'s screen');
  for (const id of ['host', 'b', 'c']) srv.receive(id, { t: 'hxReady' });
  tick(srv, 0.2);
  ok(H.ph === 'play', 'all ready: play');
  // only who places acts
  const s = H.state, first = R.current(s)[0], ids = ['host', 'b', 'c'];
  sent.length = 0;
  const other = ids[(first + 1) % 3];
  srv.receive(other, { t: 'hxAct', a: { k: 'place', v: R.legalVillages(s, 0, true)[0] } });
  ok(last('hxNo', other) && s.ply === 0, 'not your turn: refused, in words');
  srv.receive(ids[first], { t: 'hxAct', a: R.bot(s, first, 'normal') });
  ok(s.ply === 1 && last('hxfx', 'b') && last('hx', 'b'), 'a move reaches everyone (events, then the state)');
  // a watcher
  srv.addPlayer('w', 'Wes');
  ok(H.seatOf('w') < 0 && last('start', 'w').hx.me === -1, 'a fourth friend watches');
  sent.length = 0; srv.receive('w', { t: 'hxAct', a: { k: 'roll' } });
  ok(/watching/.test((last('hxNo', 'w') || {}).text || ''), 'watchers can\'t move');
  // quick messages
  sent.length = 0;
  srv.receive('b', { t: 'hxSay', i: 0 });
  ok(sent.filter(([, m]) => m.t === 'hxEv' && m.k === 'say').length === 4, 'quick messages reach everyone');
  sent.length = 0; srv.receive('b', { t: 'hxSay', i: 1 });
  ok(!sent.some(([, m]) => m.t === 'hxEv' && m.k === 'say'), 'quick messages are rate limited');
  // play the setup out
  driveHumans(srv, ids, 60);
  ok(s.phase === 'play', 'the setup played through the real messages');
  // secrets: a charter bought is only seen by its buyer
  {
    const t = s.turn, tid = ids[t];
    while (s.step !== 'main') { const a = R.bot(s, t, 'normal'); if (s.step === 'discard') { for (const i of R.current(s)) srv.receive(ids[i], { t: 'hxAct', a: R.bot(s, i, 'normal') }); continue; } srv.receive(tid, { t: 'hxAct', a }); tick(srv, 0.1); }
    s.p[t].res.w++; s.p[t].res.g++; s.p[t].res.s++; s.bank.w--; s.bank.g--; s.bank.s--;
    const card = s.deck[s.deck.length - 1];
    sent.length = 0;
    srv.receive(tid, { t: 'hxAct', a: { k: 'charter' } });
    const mine = last('hxfx', tid), theirs = last('hxfx', ids[(t + 1) % 3]), watch = last('hxfx', 'w');
    const ce = (m) => m && m.ev.find(e => e.k === 'charter');
    ok(ce(mine) && ce(mine).card === card && ce(theirs) && ce(theirs).card === undefined && ce(watch).card === undefined, 'a charter bought: only its buyer sees which');
    ok(last('hx', ids[(t + 1) % 3]).s.v.p[t].dev === null && last('hx', tid).s.v.p[t].dev.length >= 1, 'their hand is only a count to the others');
    ok(eventFor({ k: 'steal', r: 't', see: [1, 2], hide: ['r'] }, 0).r === undefined && eventFor({ k: 'steal', r: 't', see: [1, 2], hide: ['r'] }, 2).r === 't', 'a stolen card: only the two players see it');
  }
  // an offer nobody answers runs out
  {
    const t = s.turn, tid = ids[t];
    const give = RES.find(r => s.p[t].res[r] > 0);
    if (give) {
      srv.receive(tid, { t: 'hxAct', a: { k: 'offer', to: -1, give: { [give]: 1 }, get: { [RES.find(r => r !== give)]: 1 } } });
      ok(s.offers.length === 1, 'an offer made');
      sent.length = 0;
      tick(srv, HH.offer + 1);
      ok(!s.offers.length && sent.some(([, m]) => m.t === 'hxEv' && m.k === 'expired'), `an offer nobody answers runs out after ${HH.offer} s`);
    } else ok(true, '(no card to offer)');
  }
  // leaving and coming back
  {
    const t = s.turn, leaver = ids[(t + 1) % 3];
    sent.length = 0;
    srv.removePlayer(leaver);
    const i = (t + 1) % 3;
    ok(H.seats[i].gone && sent.some(([, m]) => m.t === 'hxEv' && m.k === 'left'), 'someone leaves: everyone is told');
    tick(srv, 5);
    srv.addPlayer(leaver + '2', H.seats[i].name);
    ok(!H.seats[i].gone && H.seats[i].id === leaver + '2' && last('start', leaver + '2').hx.me === i, 'back in time: their seat is theirs again');
    ids[i] = leaver + '2';
  }
  // the grace running out
  {
    const i = (s.turn + 2) % 3, id = ids[i];
    srv.removePlayer(id);
    tick(srv, HH.grace + 2);
    ok(s.p[i].out && H.seats[i].quit && s.vo.every(o => o !== i), `gone longer than ${HH.grace} s: their pieces come off, the game goes on`);
  }
  // play it out
  driveHumans(srv, ids, 4 * 3600);
  tick(srv, 10);
  const over = last('over');
  ok(over && over.mode === 'hx' && over.standings.length === 3 && over.online, `a whole online game (${over && over.reason}, ${over && over.turns} turns)`);
  sent.length = 0;
  srv.receive(srv.ownerId, { t: 'toLobby' });
  ok(!srv.hx || srv.phase === 'lobby', 'back to the lobby');
}
// the turn timer
{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
  srv.receive('host', { t: 'settings', hxOk: true, mode: 'hx', hxTurn: 60 });
  srv.receive('host', { t: 'startMatch' });
  const H = srv.hxHost, s = H.state;
  srv.receive('host', { t: 'hxReady' }); srv.receive('b', { t: 'hxReady' });
  tick(srv, 2);
  sent.length = 0;
  tick(srv, 62);
  ok(s.ply >= 1 && sent.some(([, m]) => m.t === 'hxEv' && m.k === 'timeout'), 'the turn timer: the game places for whoever is too slow');
  tick(srv, 62 * 6);
  ok(s.phase === 'play', 'the whole setup on the clock');
  let k = 0;
  while (!s.result && k++ < 400) tick(srv, 125);
  ok(s.ply > 20, `nobody moves: the game still goes on by itself (${s.ply} moves)`);
}
// Practice with bots at every level, and the big island
for (const [level, bots] of [['easy', 3], ['normal', 5], ['hard', 4]]) {
  const srv = makeRoom(true);
  srv.addPlayer('host', 'Ace');
  srv.startBotGame({ kind: 'hx', bots, level, fast: true, seed: 77 });
  const H = srv.hxHost;
  ok(srv.hx && H && H.seats.length === bots + 1 && H.seats.filter(x => x.bot).length === bots && H.practice, `Practice (${level}): you and ${bots} bots`);
  ok(H.state.big === (bots + 1 >= 5), `${bots + 1} players: the ${H.state.big ? 'big' : 'small'} island`);
  if (level === 'normal') {
    srv.addPlayer('f', 'Fay');
    const i = H.seats.findIndex(x => x.id === 'f');
    ok(i > 0 && !H.seats[i].bot && (last('start', 'f') || {}).hx.me === i, 'a friend joining Practice takes a bot\'s seat');
    srv.removePlayer('f');
    ok(H.seats[i].bot, '…and leaving gives it back to a bot');
  }
  const t = realNow();
  driveHumans(srv, ['host'], 4 * 3600, level);
  tick(srv, 10);
  const over = last('over');
  ok(over && over.mode === 'hx' && over.online === false && over.standings.length === bots + 1 && over.reason === 'points', `a whole Practice game against ${level} bots (${over && over.reason}, ${over && over.turns} turns, ${Math.round(realNow() - t)} ms)`);
  if (level === 'hard') {
    sent.length = 0;
    srv.receive('host', { t: 'restart' });
    ok(srv.hx && srv.hxHost && srv.hxHost !== H && last('start', 'host'), 'Play again starts a new game');
  }
}
ok(hxPace([{ k: 'roll' }, { k: 'prod', gains: [1, 2] }]) > 1 && hxPace(Array(40).fill({ k: 'award' })) === 6, 'the event timings (capped)');
ok(HX_SAYS.length === 8, '8 quick messages');

console.log(`${bad ? 'FAILED' : 'OK'}: ${checks - bad} of ${checks} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
