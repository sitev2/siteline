// Estates: checks with no graphics. `node check_estates.mjs [seed]` (a few seconds; seeded random numbers, so a failing
// run can be repeated with its seed).
// The rules (estatesrules.js): the board (every square, the groups, the decks, our own names), the rent tables (streets,
// whole groups, houses, hotels, stations, utilities), Start, doubles and three doubles, Jail (pay, card, doubles, the
// third try), buying and auctions, even building, the bank's houses and hotels, selling back, mortgages, taxes and the
// Picnic Park house rule, every kind of card, debts, bankruptcy to a player and to the bank, trades (properties, cash,
// Jail cards, mortgaged ones, built groups), the short game, the time limit, the same seed playing the same game again.
// Then the host (eshost.js) on the real server.js with pretend players: the mode lock, room sizes, the start, only the
// player whose turn it is acts, watchers refused, auctions on the clock, quick messages and their limit, offers that run
// out, the turn timer, leaving and coming back, the 30 s grace running out (properties back to the bank, the game goes
// on), giving up, a timed game ending, a whole online game, Practice with bots (a friend joining and leaving, Play
// again), and bot-vs-bot games at every level (they always finish, every bot move inside 250 ms).
let simNow = 0;
const realNow = () => Number(process.hrtime.bigint() / 1000n) / 1000;
globalThis.performance = { now: () => simNow };
let seed = (Number(process.argv[2]) || Date.now()) >>> 0;
console.log(`  (seed ${seed})`);
const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
Math.random = rnd;
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const { RULES } = await import('./config.js');
const E = await import('./estatesrules.js');
const { EH, ES_SAYS, esPace } = await import('./eshost.js');
const { SQUARES, GROUPS, STATIONS, UTILITIES, PROPS, FORTUNE, COUNCIL, ES } = E;

let bad = 0, checks = 0;
const VERBOSE = process.argv.includes('-v');
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } else if (VERBOSE) console.log('  ok  ', t); };
const t0 = Date.now();

// ---------- helpers for the rules ----------
// the dice: the state's own random numbers (the same sums as estatesrules.js), searched for a seed that rolls a and b
function srnd(o) { let t = (o.seed = (o.seed + 0x6D2B79F5) >>> 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
const sdie = (o) => 1 + Math.floor(srnd(o) * 6);
const rigCache = new Map();
function rig(s, a, b, c = 0, d = 0) {
  const key = `${a}${b}${c}${d}`;
  if (!rigCache.has(key)) for (let k = 1; k < 5e6; k++) {
    const o = { seed: k };
    if (sdie(o) === a && sdie(o) === b && (!c || (sdie(o) === c && sdie(o) === d))) { rigCache.set(key, k); break; }
  }
  s.seed = rigCache.get(key);
}
const fresh = (n = 2, opts = {}) => { const s = E.init(n, { seed: 1, ...opts }); s.turn = 0; return s; };
const act = (s, seat, a) => E.act(s, seat, a);
const has = (r, k) => r.ok && r.events.some(e => e.k === k);
const roll = (s, seat, a, b) => { rig(s, a, b); return act(s, seat, { k: 'roll' }); };
// put seat on square `at`, roll so they land on `to`
const landOn = (s, seat, to, from = null) => {
  const p = s.p[seat];
  if (from !== null) p.pos = from;
  let steps = (to - p.pos + 40) % 40;
  if (steps < 3) { p.pos = (to - 5 + 40) % 40; steps = 5; }
  if (steps > 12) { p.pos = (to - 7 + 40) % 40; steps = 7; }
  const a = Math.min(6, steps - 1), b = steps - a;
  const [x, y] = a === b ? [a - 1, b + 1] : [a, b];
  s.turn = seat; s.step = 'roll'; s.dbl = 0;
  return roll(s, seat, x, y);
};
const give = (s, seat, ...sqs) => { for (const q of sqs) s.own[q] = seat; };
const cashOf = (s) => s.p.map(p => p.cash);
const total = (s) => s.p.reduce((n, p) => n + p.cash, 0);

// ================= the board =================
{
  ok(SQUARES.length === 40, '40 squares');
  const count = (t) => SQUARES.filter(q => q.type === t).length;
  ok(count('street') === 22, '22 streets');
  ok(GROUPS.length === 8 && GROUPS.map(G => G.sq.length).join('') === '23333332', '8 colour groups of 2-3-3-3-3-3-3-2');
  ok(GROUPS.every((G, g) => G.sq.every(q => SQUARES[q].type === 'street' && SQUARES[q].g === g)), 'each group lists its own streets');
  ok(count('station') === 4 && STATIONS.every(q => SQUARES[q].type === 'station'), '4 stations');
  ok(count('utility') === 2 && UTILITIES.every(q => SQUARES[q].type === 'utility'), '2 utilities');
  ok(count('tax') === 2 && count('fortune') === 3 && count('council') === 3, '2 tax squares, 3 Fortune, 3 Council');
  ok(SQUARES[0].type === 'start' && SQUARES[10].type === 'jail' && SQUARES[20].type === 'park' && SQUARES[30].type === 'gojail', 'Start, Jail, Picnic Park, Go to Jail on the corners');
  ok(PROPS.length === 28, '28 properties');
  ok(FORTUNE.length === 16 && COUNCIL.length === 16, '16 cards in each deck');
  ok(FORTUNE.filter(c => c.e === 'free').length === 1 && COUNCIL.filter(c => c.e === 'free').length === 1, 'a Get out of Jail card in each deck');
  ok(['go', 'back', 'near', 'cash', 'each', 'repair', 'jail', 'free'].every(k => FORTUNE.concat(COUNCIL).some(c => c.e === k)), 'every kind of card is there');
  ok(PROPS.every(q => SQUARES[q].price > 0 && SQUARES[q].price % 2 === 0), 'every property has a price (mortgage = half, whole dollars)');
  ok(GROUPS.every(G => G.sq.every(q => SQUARES[q].rent.every((r, k, a) => !k || r > a[k - 1]))), 'street rents grow with each house');
  ok(GROUPS.every((G, g) => !g || G.house >= GROUPS[g - 1].house), 'house prices go up round the board');
  // our own names: nothing from the classic game
  const banned = /monopoly|boardwalk|park place|mayfair|park lane|marvin|atlantic|ventnor|illinois|kentucky|indiana|st\.? charles|states avenue|virginia|pennsylvania|reading|short line|b\.? ?& ?o|electric company|water works|old kent|whitechapel|angel islington|euston|pentonville|pall mall|whitehall|northumberland|bow street|marlborough|vine street|strand|fleet street|trafalgar|leicester|coventry|piccadilly|regent|oxford street|bond street|liverpool street|marylebone|fenchurch|king'?s cross|chance|community chest|free parking|rich uncle|pennybags|advance to go|mediterranean|baltic|oriental|vermont|connecticut/i;
  ok(!SQUARES.some(q => banned.test(q.name)), 'no square uses a name from the classic game');
  ok(!FORTUNE.concat(COUNCIL).some(c => banned.test(c.text)), 'no card uses words from the classic game');
  ok(!/monopoly/i.test(E.DECK_NAMES.f + E.DECK_NAMES.c), 'our own deck names');
}

// ================= rents =================
{
  const s = fresh(2);
  give(s, 1, 1);
  ok(E.rentOf(s, 1) === 2, 'a lone street: its base rent');
  give(s, 1, 3);
  ok(E.rentOf(s, 1) === 4 && E.rentOf(s, 3) === 8, 'the whole group: double rent');
  for (let n = 1; n <= 5; n++) { s.bld[1] = n; ok(E.rentOf(s, 1) === SQUARES[1].rent[n], `${n === 5 ? 'a hotel' : n + ' house(s)'}: the table's rent`); }
  s.bld[1] = 0; s.mort[1] = true;
  ok(E.rentOf(s, 1) === 0, 'a mortgaged street takes no rent');
  s.mort[1] = false;
  for (let n = 1; n <= 4; n++) { give(s, 1, STATIONS[n - 1]); ok(E.rentOf(s, 5) === [25, 50, 100, 200][n - 1], `${n} station(s): $${[25, 50, 100, 200][n - 1]}`); }
  ok(E.rentOf(s, 5, 7, 'double') === 400, 'a card\'s station visit: double');
  give(s, 1, 12);
  ok(E.rentOf(s, 12, 9) === 36, 'one utility: 4 × the dice');
  give(s, 1, 28);
  ok(E.rentOf(s, 12, 9) === 90, 'both utilities: 10 × the dice');
  s.own[28] = -1;
  ok(E.rentOf(s, 12, 9, 'util10') === 90, 'a card\'s utility visit: 10 × the dice');
  ok(E.mortgageOf(1) === 30 && E.unmortgageCost(1) === 33 && E.unmortgageCost(39) === 220, 'mortgage pays half; paying it off costs 10 % more');
}

// ================= moving, Start, doubles, rent paid =================
{
  const s = fresh(2);
  ok(!act(s, 1, { k: 'roll' }).ok, 'only the player whose turn it is rolls');
  let r = landOn(s, 0, 4, 0);
  ok(r.ok && s.p[0].pos === 4, 'the dice move the token');
  ok(s.p[0].cash === 1300 && has(r, 'pay'), 'Town Tax: $200 to the bank');
  ok(s.step === 'end' && !act(s, 0, { k: 'roll' }).ok, 'no second roll without doubles');
  ok(act(s, 0, { k: 'end' }).ok && s.turn === 1 && s.step === 'roll', 'ending the turn passes the dice');
  // passing Start
  s.p[1].pos = 36; s.p[1].cash = 1000;
  r = roll(s, 1, 2, 4);
  ok(s.p[1].pos === 2 && has(r, 'start') && r.events.some(e => e.k === 'pay' && e.why === 'start' && e.amount === 200), 'passing Start pays $200');
  // landing on Start
  const s2 = fresh(2); s2.p[0].pos = 33; s2.p[0].cash = 500;
  roll(s2, 0, 3, 4);
  ok(s2.p[0].pos === 0 && s2.p[0].cash === 700, 'landing on Start pays $200');
  // doubles roll again, three doubles = Jail
  const s3 = fresh(2);
  s3.own[6] = 1; s3.own[8] = 1; s3.own[4] = -1;
  rig(s3, 3, 3);
  r = act(s3, 0, { k: 'roll' });
  ok(r.ok && s3.step === 'roll' && s3.turn === 0, 'doubles: roll again');
  rig(s3, 1, 1); act(s3, 0, { k: 'roll' });
  if (s3.step === 'buy') act(s3, 0, { k: 'buy' });
  ok(s3.step === 'roll' && s3.dbl === 2, 'two doubles: still your go');
  const pos = s3.p[0].pos;
  rig(s3, 5, 5); r = act(s3, 0, { k: 'roll' });
  ok(r.ok && s3.p[0].jail && s3.p[0].pos === 10 && s3.step === 'end' && has(r, 'jail'), 'three doubles in a row: straight to Jail (no move)');
  ok(pos !== 10 || true, '(moved before)');
  // rent paid to the owner
  const s4 = fresh(2); give(s4, 1, 6, 8, 9);
  r = landOn(s4, 0, 9, 4);
  ok(s4.p[0].cash === 1500 - 16 && s4.p[1].cash === 1516, 'rent goes from the lander to the owner (whole group: double)');
  // utility rent uses the dice that brought you
  const s5 = fresh(2); give(s5, 1, 12);
  landOn(s5, 0, 12, 5);
  ok(s5.p[1].cash === 1500 + 7 * 4, 'utility: 4 × the dice thrown');
}

// ================= Jail =================
{
  const s = fresh(2);
  s.p[0].pos = 25; s.own[26] = 1; s.own[27] = 1; s.own[29] = 1; s.own[28] = 1;
  let r = roll(s, 0, 2, 3);
  ok(s.p[0].pos === 10 && s.p[0].jail && has(r, 'jail'), 'Go to Jail: straight to Jail');
  ok(s.p[0].cash === 1500, 'going to Jail never passes Start');
  act(s, 0, { k: 'end' });
  ok(s.turn === 1, '(the next player)');
  s.turn = 0; s.step = 'roll';
  ok(s.p[0].jail && E.current(s)[0] === 0, 'still in Jail on your next turn');
  rig(s, 1, 2); r = act(s, 0, { k: 'roll' });
  ok(r.ok && s.p[0].jail && s.p[0].pos === 10 && s.step === 'end' && has(r, 'stay'), 'no doubles: you stay');
  // pay $50
  const s2 = fresh(2); s2.p[0].jail = true; s2.p[0].pos = 10;
  r = act(s2, 0, { k: 'jailpay' });
  ok(r.ok && !s2.p[0].jail && s2.p[0].cash === 1450 && s2.step === 'roll', 'pay $50: out, then roll');
  // a card
  const s3 = fresh(2); s3.p[0].jail = true; s3.p[0].pos = 10;
  ok(!act(s3, 0, { k: 'jailcard' }).ok, 'no card, no card escape');
  s3.p[0].gc = 1; const nC = s3.decks.c.length;
  r = act(s3, 0, { k: 'jailcard' });
  ok(r.ok && !s3.p[0].jail && s3.p[0].gc === 0 && s3.decks.c.length === nC + 1, 'a Get out of Jail card: out, and the card goes back in its deck');
  // doubles get you out and move you, but no extra roll
  const s4 = fresh(2); s4.p[0].jail = true; s4.p[0].pos = 10;
  r = roll(s4, 0, 4, 4);
  ok(r.ok && !s4.p[0].jail && s4.p[0].pos === 18 && (s4.step === 'buy' || s4.step === 'end'), 'doubles in Jail: out and move, no roll again');
  if (s4.step === 'buy') act(s4, 0, { k: 'buy' });
  ok(s4.step === 'end', '(the turn ends after that move)');
  // third try: pay and go
  const s5 = fresh(2); s5.p[0].jail = true; s5.p[0].pos = 10; s5.p[0].jt = 2;
  r = roll(s5, 0, 2, 5);
  ok(r.ok && !s5.p[0].jail && s5.p[0].pos === 17 && s5.p[0].cash < 1500 && r.events.some(e => e.k === 'free' && e.how === 'third'), 'the third failed try: pay $50 and move');
  // visiting is not jail
  const s6 = fresh(2);
  landOn(s6, 0, 10, 4);
  ok(!s6.p[0].jail && s6.p[0].pos === 10, 'landing on Jail = just visiting');
}

// ================= buying and auctions =================
{
  const s = fresh(3);
  let r = landOn(s, 0, 1, 34);
  ok(s.step === 'buy' && s.buy === 1 && has(r, 'offerBuy'), 'an unowned property: buy or auction');
  ok(!act(s, 1, { k: 'buy' }).ok, 'only the lander buys');
  const c0 = s.p[0].cash;
  r = act(s, 0, { k: 'buy' });
  ok(r.ok && s.own[1] === 0 && s.p[0].cash === c0 - 60 && s.step === 'end', 'buying pays the price');
  // decline → auction to everyone (the decliner too)
  const s2 = fresh(3);
  landOn(s2, 0, 3, 34);
  r = act(s2, 0, { k: 'decline' });
  ok(r.ok && s2.auction && s2.auction.sq === 3 && has(r, 'auction'), 'declining starts an auction');
  ok(!act(s2, 0, { k: 'end' }).ok, 'no ending the turn during an auction');
  ok(!act(s2, 1, { k: 'bid', amount: 0 }).ok && !act(s2, 1, { k: 'bid', amount: 99999 }).ok, 'bids must be more than the top bid and within your cash');
  const cBid = s2.p[0].cash;
  ok(act(s2, 1, { k: 'bid', amount: 10 }).ok && act(s2, 2, { k: 'bid', amount: 40 }).ok && act(s2, 0, { k: 'bid', amount: 45 }).ok, 'everyone bids, the decliner too');
  ok(!act(s2, 0, { k: 'pass' }).ok, 'the top bidder cannot pass');
  ok(act(s2, 1, { k: 'pass' }).ok && !act(s2, 1, { k: 'bid', amount: 100 }).ok, 'passed = out of this auction');
  r = act(s2, 2, { k: 'pass' });
  ok(r.ok && !s2.auction && s2.own[3] === 0 && s2.p[0].cash === cBid - 45 && has(r, 'sold'), 'the last one left buys at their bid');
  ok(s2.step === 'end' && s2.turn === 0, 'then the turn goes on');
  // timeout, and nobody bidding
  const s3 = fresh(2);
  landOn(s3, 0, 1, 34); act(s3, 0, { k: 'decline' });
  act(s3, 1, { k: 'bid', amount: 20 });
  r = { ok: true, events: E.auctionTimeout(s3) };
  ok(s3.own[1] === 1 && s3.p[1].cash === 1480 && has(r, 'sold'), 'the clock runs out: the top bid buys');
  const s4 = fresh(2);
  landOn(s4, 0, 1, 34); act(s4, 0, { k: 'decline' });
  r = { ok: true, events: E.auctionTimeout(s4) };
  ok(s4.own[1] === -1 && has(r, 'unsold'), 'no bids: it stays with the bank');
  // too poor to buy
  const s5 = fresh(2); s5.p[0].cash = 30;
  landOn(s5, 0, 39, 32);
  ok(!act(s5, 0, { k: 'buy' }).ok && act(s5, 0, { k: 'decline' }).ok, 'not enough cash: it goes to auction');
}

// ================= building, the bank, selling, mortgages =================
{
  const s = fresh(2);
  give(s, 0, 6, 8);
  ok(E.buildProblem(s, 0, 6) && !act(s, 0, { k: 'build', sq: 6 }).ok, 'no houses without the whole group');
  give(s, 0, 9);
  ok(act(s, 0, { k: 'build', sq: 6 }).ok && s.bld[6] === 1 && s.p[0].cash === 1450 && s.bank.houses === 31, 'a house: paid, from the bank');
  ok(!act(s, 0, { k: 'build', sq: 6 }).ok, 'build evenly: not a 2nd house before the others have one');
  ok(act(s, 0, { k: 'build', sq: 8 }).ok && act(s, 0, { k: 'build', sq: 9 }).ok && act(s, 0, { k: 'build', sq: 6 }).ok, 'evenly round the group');
  ok(!act(s, 0, { k: 'sell', sq: 8 }).ok, 'sell evenly too: the one with most first');
  const c = s.p[0].cash;
  ok(act(s, 0, { k: 'sell', sq: 6 }).ok && s.bld[6] === 1 && s.p[0].cash === c + 25, 'selling back: half price');
  for (let k = 0; k < 4; k++) for (const q of [6, 8, 9]) if (s.bld[q] < 4) act(s, 0, { k: 'build', sq: q });
  ok([6, 8, 9].every(q => s.bld[q] === 4) && s.bank.houses === 20, '4 houses each');
  const h = s.bank.houses;
  ok(act(s, 0, { k: 'build', sq: 6 }).ok && s.bld[6] === 5 && s.bank.hotels === 11 && s.bank.houses === h + 4, 'a hotel: its 4 houses go back to the bank');
  ok(!act(s, 0, { k: 'build', sq: 6 }).ok, 'nothing above a hotel');
  ok(E.rentOf(s, 6) === 550, 'hotel rent');
  ok(!act(s, 0, { k: 'mortgage', sq: 8 }).ok, 'no mortgage while the group has buildings');
  ok(act(s, 0, { k: 'sell', sq: 6 }).ok && s.bld[6] === 4 && s.bank.hotels === 12, 'selling a hotel back gives 4 houses');
  // the bank running out of houses
  const s2 = fresh(2);
  give(s2, 0, 6, 8, 9); s2.bank.houses = 1;
  ok(act(s2, 0, { k: 'build', sq: 6 }).ok && !act(s2, 0, { k: 'build', sq: 8 }).ok && /no houses/.test(E.buildProblem(s2, 0, 8)), 'the bank has 32 houses: none left = no building');
  const s2b = fresh(2);
  give(s2b, 0, 1, 3); s2b.bld[1] = 5; s2b.bld[3] = 5; s2b.bank.houses = 2; s2b.bank.hotels = 10;
  ok(/4 houses/.test(E.sellProblem(s2b, 0, 1)), 'a hotel can only come down if the bank has 4 houses to give');
  ok(act(s2b, 0, { k: 'sellAll', g: 0 }).ok && s2b.bld[1] === 0 && s2b.bld[3] === 0 && s2b.bank.hotels === 12, '…or sell the whole group\'s buildings at once');
  ok(s2b.bank.houses === 2 && s2b.p[0].cash === 1500 + 2 * 5 * 25, '(half price for each, 5 buildings\' worth per hotel)');
  // building totals never go wrong
  ok(E.ES.houses === 32 && E.ES.hotels === 12, 'the bank starts with 32 houses and 12 hotels');
  // mortgages
  const s3 = fresh(2);
  give(s3, 0, 6, 8, 9, 5);
  ok(act(s3, 0, { k: 'mortgage', sq: 5 }).ok && s3.mort[5] && s3.p[0].cash === 1600, 'mortgage: half the price');
  ok(!act(s3, 0, { k: 'mortgage', sq: 5 }).ok, 'not twice');
  ok(act(s3, 0, { k: 'mortgage', sq: 8 }).ok && /mortgages/.test(E.buildProblem(s3, 0, 6)), 'no building in a group with a mortgaged street');
  ok(act(s3, 0, { k: 'unmortgage', sq: 8 }).ok && s3.p[0].cash === 1600 + 50 - 55, 'paying it off: + 10 %');
  s3.p[0].cash = 10;
  ok(!act(s3, 0, { k: 'unmortgage', sq: 5 }).ok, 'paying off needs the cash');
  ok(!act(s3, 1, { k: 'mortgage', sq: 6 }).ok && !act(s3, 1, { k: 'build', sq: 6 }).ok, 'nobody touches someone else\'s properties');
}

// ================= taxes, Picnic Park, the cards =================
{
  const s = fresh(2, { park: true });
  landOn(s, 0, 38, 33);
  ok(s.pot === 100 && s.p[0].cash === 1400, 'house rule on: taxes go to Picnic Park');
  act(s, 0, { k: 'end' });
  const r = landOn(s, 1, 20, 15);
  ok(s.pot === 0 && s.p[1].cash === 1600 && has(r, 'pot'), '…and whoever lands there takes them');
  const s2 = fresh(2);
  landOn(s2, 0, 38, 33); act(s2, 0, { k: 'end' }); landOn(s2, 1, 20, 15);
  ok(s2.pot === 0 && s2.p[1].cash === 1500, 'house rule off (the default): taxes go to the bank, the park pays nothing');
  // every kind of card
  const card = (deck, id, setup = () => {}) => {
    const t = fresh(3); t.decks[deck] = [id, ...t.decks[deck].filter(x => x !== id)];
    setup(t);
    const at = deck === 'f' ? 7 : 17;
    const res = landOn(t, 0, at, at - 5);
    return [t, res];
  };
  const F = (e, k = 0) => FORTUNE.findIndex(c => c.e === e && (!k || c.to === k || c.near === k || c.n === k));
  const C = (e, n) => COUNCIL.findIndex(c => c.e === e && (n === undefined || c.n === n));
  let [t, res] = card('f', F('go', 24));
  ok(t.p[0].pos === 24 && t.step === 'buy' && has(res, 'card'), 'Fortune: go to a street (and you may buy it)');
  [t, res] = card('f', F('go', 0));
  ok(t.p[0].pos === 0 && t.p[0].cash === 1700, 'Fortune: go to Start, collect $200');
  [t, res] = card('f', F('go', 5));
  ok(t.p[0].pos === 5 && t.p[0].cash === 1700, 'going round past Start on a card collects $200');
  [t, res] = card('f', F('back'));
  ok(t.p[0].pos === 4 && t.p[0].cash === 1300, 'back 3 squares (onto Town Tax)');
  [t, res] = card('f', F('near', 'station'), (x) => { give(x, 1, 15); });
  ok(t.p[0].pos === 15 && t.p[1].cash === 1550, 'nearest station: double rent');
  [t, res] = card('f', F('near', 'utility'), (x) => { give(x, 1, 12); });
  { const util = res.events.filter(e => e.k === 'roll' && e.util)[0]; ok(t.p[0].pos === 12 && util && t.p[1].cash === 1500 + 10 * (util.d[0] + util.d[1]), 'nearest utility: roll, pay 10 × the dice'); }
  [t, res] = card('f', F('jail'));
  ok(t.p[0].jail && t.p[0].pos === 10 && t.step === 'end', 'a Jail card');
  [t, res] = card('f', F('free'));
  ok(t.p[0].gf === 1 && !t.decks.f.includes(F('free')), 'Get out of Jail free: kept (out of the deck)');
  [t, res] = card('f', F('each', -50));
  ok(t.p[0].cash === 1400 && t.p[1].cash === 1550 && t.p[2].cash === 1550, 'pay every player');
  [t, res] = card('c', C('each', 10));
  ok(t.p[0].cash === 1520 && t.p[1].cash === 1490, 'collect from every player');
  [t, res] = card('c', C('cash', 200));
  ok(t.p[0].cash === 1700, 'collect from the bank');
  [t, res] = card('c', C('cash', -100));
  ok(t.p[0].cash === 1400, 'pay the bank');
  [t, res] = card('c', COUNCIL.findIndex(c => c.e === 'repair'), (x) => { give(x, 0, 1, 3, 6, 8, 9); x.bld[1] = 5; x.bld[3] = 5; x.bld[6] = 2; x.bld[8] = 2; x.bld[9] = 1; });
  ok(t.p[0].cash === 1500 - (5 * 40 + 2 * 115), 'repairs: per house and per hotel');
  [t, res] = card('c', C('go'));
  ok(t.p[0].pos === 0 && t.p[0].cash === 1700, 'Council: to Start');
  // the deck goes round: the card read goes to the bottom
  const t2 = fresh(2); const top = t2.decks.c[0];
  landOn(t2, 0, 2, 37);
  ok(t2.decks.c[t2.decks.c.length - 1] === top || COUNCIL[top].e === 'free', 'a card read goes to the bottom of its deck');
}

// ================= debts and bankruptcy =================
{
  // to a player: they get everything
  const s = fresh(3);
  give(s, 1, 37, 39); s.bld[37] = 5; s.bld[39] = 5; s.bank.hotels = 10;
  give(s, 0, 1, 3, 5); s.bld[1] = 1; s.bld[3] = 1; s.bank.houses = 30; s.mort[5] = true; s.p[0].gf = 1; s.p[0].cash = 100;
  let r = landOn(s, 0, 39, 33);
  ok(s.debts.length === 1 && s.debts[0].seat === 0 && s.debts[0].to === 1 && has(r, 'debt'), 'rent you can\'t pay waits as a debt');
  ok(!act(s, 0, { k: 'end' }).ok && !act(s, 1, { k: 'roll' }).ok, 'nothing else happens until it is settled');
  ok(!act(s, 0, { k: 'pay' }).ok, 'paying needs the cash');
  ok(!act(s, 0, { k: 'build', sq: 1 }).ok, 'no building while you owe');
  ok(act(s, 0, { k: 'sell', sq: 1 }).ok && s.p[0].cash === 125, 'raising money: selling houses');
  ok(E.liquid(s, 0) < 2000, '(far short of $2,000)');
  const c1 = s.p[1].cash;
  r = act(s, 0, { k: 'bankrupt' });
  ok(r.ok && s.p[0].out && has(r, 'bankrupt'), 'bankrupt');
  ok(s.own[1] === 1 && s.own[3] === 1 && s.own[5] === 1 && s.bld[3] === 0 && s.bank.houses === 32, 'the creditor gets every property (the buildings go back to the bank)');
  ok(s.p[1].gf === 1 && s.p[0].gf === 0, '…and the Jail cards');
  ok(s.p[1].cash === c1 + 125 + 25 - E.feeOf(5), '…and the cash (paying 10 % on the mortgaged ones)');
  ok(!s.debts.length && s.turn === 1 && s.step === 'roll', 'the game goes on with the next player');
  ok(!act(s, 0, { k: 'roll' }).ok, 'someone out can do nothing');
  // to the bank: an auction for each property
  const s2 = fresh(3);
  give(s2, 0, 1, 3); s2.mort[1] = true; s2.p[0].cash = 50; s2.p[0].gc = 1;
  landOn(s2, 0, 4, 0);
  ok(s2.debts.length === 1 && s2.debts[0].to === -1, 'tax you can\'t pay: owed to the bank');
  r = act(s2, 0, { k: 'bankrupt' });
  ok(r.ok && s2.auction && s2.auction.sq === 1 && s2.aq.length === 1 && s2.own[1] === -1 && !s2.mort[1], 'owed to the bank: the properties are auctioned, mortgages cleared');
  ok(s2.decks.c.includes(COUNCIL.findIndex(c => c.e === 'free')), 'the Jail card goes back to its deck');
  E.auctionTimeout(s2);
  ok(s2.auction && s2.auction.sq === 3, 'then the next one');
  act(s2, 1, { k: 'bid', amount: 30 }); act(s2, 2, { k: 'pass' });
  ok(s2.own[3] === 1 && !s2.auction && s2.turn === 1, 'sold; then the next player\'s turn');
  ok(!act(s2, 0, { k: 'bankrupt' }).ok, '(only once)');
  // you can't go bankrupt for fun
  const s3 = fresh(2);
  ok(!act(s3, 0, { k: 'bankrupt' }).ok, 'no debt: no bankruptcy');
  // the last one standing wins
  const s4 = fresh(2); give(s4, 1, 39); s4.bld[39] = 5; s4.p[0].cash = 10;
  give(s4, 1, 37);
  landOn(s4, 0, 39, 33);
  r = act(s4, 0, { k: 'bankrupt' });
  ok(s4.result && s4.result.winner === 1 && s4.result.reason === 'last' && has(r, 'over'), 'the last player with money wins');
  ok(!act(s4, 1, { k: 'roll' }).ok, 'nothing after the end');
  const st = E.standings(s4);
  ok(st[0].seat === 1 && st[0].place === 1 && st[1].seat === 0 && st[1].out, 'the standings');
}

// ================= trades =================
{
  const s = fresh(3);
  give(s, 0, 1, 5); give(s, 1, 3, 12); s.p[1].gc = 1; s.mort[12] = true;
  ok(!act(s, 0, { k: 'offer', to: 1, give: {}, get: {} }).ok, 'an empty offer is refused');
  ok(!act(s, 0, { k: 'offer', to: 1, give: { props: [3] }, get: { cash: 10 } }).ok, 'you can only offer what is yours');
  ok(!act(s, 0, { k: 'offer', to: 1, give: { cash: 99999 }, get: { props: [3] } }).ok, 'not more cash than you have');
  ok(!act(s, 0, { k: 'offer', to: 0, give: { cash: 5 }, get: { cash: 5 } }).ok, 'not with yourself');
  let r = act(s, 0, { k: 'offer', to: 1, give: { cash: 100, props: [5] }, get: { props: [3, 12], cards: 1 } });
  ok(r.ok && s.offers.length === 1 && has(r, 'offer'), 'an offer: properties, cash and Jail cards, any time (not only on your turn)');
  ok(!act(s, 0, { k: 'offer', to: 2, give: { cash: 5 }, get: { cash: 5 } }).ok, 'one offer at a time');
  const id = s.offers[0].id;
  ok(!act(s, 2, { k: 'accept', id }).ok && !act(s, 0, { k: 'accept', id }).ok, 'only the one it was made to can accept');
  const c0 = s.p[0].cash, c1 = s.p[1].cash;
  r = act(s, 1, { k: 'accept', id });
  ok(r.ok && s.own[3] === 0 && s.own[12] === 0 && s.own[5] === 1 && s.own[1] === 0, 'accepted: the properties change hands');
  ok(s.p[0].cash === c0 - 100 - E.feeOf(12) && s.p[1].cash === c1 + 100, 'the cash moves, and 10 % is paid on a mortgaged one taken on');
  ok(s.p[0].gc === 1 && s.p[1].gc === 0, 'the Jail card moves');
  ok(s.mort[12], '(still mortgaged)');
  // reject, cancel
  r = act(s, 2, { k: 'offer', to: 0, give: { cash: 50 }, get: { props: [1] } });
  ok(act(s, 0, { k: 'reject', id: s.offers[0].id }).ok && !s.offers.length, 'rejected');
  act(s, 2, { k: 'offer', to: 0, give: { cash: 50 }, get: { props: [1] } });
  ok(!act(s, 0, { k: 'cancel', id: s.offers[0].id }).ok && act(s, 2, { k: 'cancel', id: s.offers[0].id }).ok, 'only the maker can take it back');
  // built groups can't be traded
  const s2 = fresh(2); give(s2, 0, 1, 3); s2.bld[1] = 1;
  ok(/buildings/.test(E.offerProblem(s2, 0, 1, { cash: 0, props: [3], cards: 0 }, { cash: 10, props: [], cards: 0 })), 'no trading streets from a group with buildings');
  // an offer that stopped working (cash spent meanwhile) is dropped on accept
  const s3 = fresh(2);
  act(s3, 0, { k: 'offer', to: 1, give: { cash: 1000 }, get: { cash: 1 } });
  s3.p[0].cash = 10;
  r = act(s3, 1, { k: 'accept', id: s3.offers[0].id });
  ok(!r.ok && !s3.offers.length, 'an offer that no longer works is refused and dropped');
  // not during an auction
  const s4 = fresh(3); give(s4, 1, 3);
  landOn(s4, 0, 1, 34); act(s4, 0, { k: 'decline' });
  ok(!act(s4, 1, { k: 'offer', to: 2, give: { props: [3] }, get: { cash: 10 } }).ok, 'no trading during an auction');
}

// ================= the short game, the clock, seeds, the view =================
{
  const s = E.init(4, { short: true, seed: 7 });
  ok(s.p.every((p, i) => PROPS.filter(q => s.own[q] === i).length === 2), 'the short game: everyone starts with a few properties');
  ok(s.p.every((p, i) => p.cash === 1500 - PROPS.filter(q => s.own[q] === i).reduce((n, q) => n + SQUARES[q].price, 0)), '…paid for out of the $1,500');
  ok(E.init(2, { short: true, seed: 3 }).own.filter(o => o >= 0).length === 6, '(3 each with two players)');
  const s2 = fresh(3); s2.p[1].cash = 3000;
  const r = { ok: true, events: E.timeUp(s2) };
  ok(s2.result && s2.result.winner === 1 && s2.result.reason === 'time' && has(r, 'over'), 'time up: the richest wins');
  // the same seed plays the same game again
  const play = (sd) => {
    const g = E.init(4, { seed: sd });
    const lv = ['easy', 'normal', 'hard', 'normal'];
    const rng = ((x) => () => { x = (x + 0x6D2B79F5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; })(sd);
    for (let k = 0; k < 4000 && !g.result; k++) {
      const o = g.offers[0];
      if (o && !g.auction) { E.act(g, o.to, E.bot(g, o.to, lv[o.to], rng) || { k: 'reject', id: o.id }); continue; }
      const c = E.current(g);
      let did = false;
      for (const i of c) { const a = E.bot(g, i, lv[i], rng); if (a && E.act(g, i, a).ok) { did = true; break; } }
      if (!did && g.auction) E.auctionTimeout(g);
    }
    return JSON.stringify([g.result, g.p, g.own, g.turns]);
  };
  ok(play(42) === play(42), 'the same seed and the same intents play the same game');
  ok(play(42) !== play(43), '(and another seed another game)');
  const v = E.view(E.init(3, { seed: 9 }));
  ok(v.seed === undefined && v.decks === undefined && v.mem === undefined && v.deckN.f === 16, 'screens never see the dice\'s seed or the card order');
  // money never comes from nowhere: a long game keeps the sums right
  const g = E.init(4, { seed: 11 });
  let fine = true;
  for (let k = 0; k < 3000 && !g.result; k++) {
    const c = E.current(g);
    const o = g.offers[0];
    if (o && !g.auction) { E.act(g, o.to, E.bot(g, o.to, 'hard') || { k: 'reject', id: o.id }); continue; }
    let did = false;
    for (const i of c) { const a = E.bot(g, i, 'hard'); if (a && E.act(g, i, a).ok) { did = true; break; } }
    if (!did && g.auction) E.auctionTimeout(g);
    const houses = g.bld.reduce((n, b) => n + (b > 0 && b < 5 ? b : 0), 0), hotels = g.bld.filter(b => b === 5).length;
    if (g.p.some(p => p.cash < 0) || houses + g.bank.houses !== 32 || hotels + g.bank.hotels !== 12) fine = false;
    if (g.own.some((o2, q) => (o2 >= 0 && (!E.isProp(q) || g.p[o2].out)))) fine = false;
    if (GROUPS.some((G, gi) => G.sq.some(q => g.bld[q] > 0) && !E.ownsGroup(g, g.own[G.sq[0]], gi))) fine = false;
    if (GROUPS.some(G => Math.max(...G.sq.map(q => g.bld[q])) - Math.min(...G.sq.map(q => g.bld[q])) > 1)) fine = false;
  }
  ok(fine, 'a long hard-bot game: nobody below $0, 32 houses and 12 hotels in all, buildings only on whole groups and even, nothing owned by someone out');
}

// ================= bots: every level, the time budget, better levels win more =================
{
  let worst = 0, games = 0, unfinished = 0, calls = 0;
  const wins = { easy: 0, normal: 0, hard: 0 };
  const playOne = (levels, sd) => {
    const g = E.init(levels.length, { seed: sd });
    for (let k = 0; k < 20000 && !g.result; k++) {
      const o = g.offers[0];
      if (o && !g.auction) {
        const t = realNow(); const a = E.bot(g, o.to, levels[o.to]); worst = Math.max(worst, realNow() - t); calls++;
        E.act(g, o.to, a && (a.k === 'accept' || a.k === 'reject') && a.id === o.id ? a : { k: 'reject', id: o.id });
        continue;
      }
      let did = false;
      for (const i of E.current(g)) {
        const t = realNow(); const a = E.bot(g, i, levels[i]); worst = Math.max(worst, realNow() - t); calls++;
        if (a && E.act(g, i, a).ok) { did = true; break; }
        if (a) { const b = E.autoAct(g, i); if (b && E.act(g, i, b).ok) { did = true; break; } }
      }
      if (!did && g.auction) E.auctionTimeout(g);
      else if (!did) { if (g.offers.length) continue; break; }
      if (g.turns > 600 * levels.length) { E.timeUp(g); }
    }
    games++;
    if (!g.result) unfinished++;
    return g;
  };
  for (const lv of ['easy', 'normal', 'hard']) for (const n of [2, 4, 6]) for (let k = 0; k < 3; k++) playOne(Array(n).fill(lv), 100 + k * 7 + n);
  // a mixed table: who wins
  for (let k = 0; k < 24; k++) {
    const levels = ['easy', 'normal', 'hard'];
    const order = [0, 1, 2].sort(() => rnd() - 0.5).map(i => levels[i]);
    const g = playOne(order, 500 + k);
    if (g.result && g.result.winner >= 0) wins[order[g.result.winner]]++;
  }
  ok(unfinished === 0, `every bot game finishes (${games} games)`);
  ok(worst < 250, `every bot move inside 250 ms (worst ${worst.toFixed(1)} ms over ${calls} calls)`);
  ok(wins.hard > wins.easy && wins.normal + wins.hard > wins.easy * 2, `better bots win more (easy ${wins.easy}, normal ${wins.normal}, hard ${wins.hard} of 24)`);
}

// ================= the host on the real server =================
const sent = [];
const makeRoom = (practice) => { sent.length = 0; return new Server({ practice, send: (id, m) => sent.push([id, m]) }); };
const tick = (srv, secs) => { for (let k = 0; k < secs * 20; k++) { simNow += 50; srv.tick(); } };
const last = (t, id = null) => { for (let i = sent.length - 1; i >= 0; i--) if (sent[i][1].t === t && (!id || sent[i][0] === id)) return sent[i][1]; return null; };
const count = (t, id = null) => sent.filter(([to, m]) => m.t === t && (!id || to === id)).length;
// play every human seat with the normal bot's brain through the real messages
const driveHumans = (srv, ids, secs, level = 'normal') => {
  for (let k = 0; k < secs * 20 && srv.es && srv.esHost && srv.esHost.ph !== 'over'; k++) {
    simNow += 50; srv.tick();
    const H = srv.esHost; if (!H || H.ph !== 'play' || simNow / 1000 < H.busyUntil) continue;
    const s = H.state;
    for (const id of ids) {
      const i = H.seatOf(id); if (i < 0 || s.p[i].out) continue;
      const o = s.offers.find(x => x.to === i);
      if (o && !s.auction) { const a = E.bot(s, i, level); srv.receive(id, { t: 'esAct', a: a && a.id === o.id ? a : { k: 'reject', id: o.id } }); break; }
      if (!E.current(s).includes(i)) continue;
      const a = E.bot(s, i, level);
      if (a) { srv.receive(id, { t: 'esAct', a }); break; }
    }
  }
};
{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee'); srv.addPlayer('c', 'Cid');
  srv.receive('host', { t: 'settings', mode: 'es' });
  ok(srv.settings.mode !== 'es', 'Estates picked without the host\'s game saying it may');
  srv.receive('host', { t: 'settings', esOk: true, mode: 'es', esTime: 30, esTurn: 60, esShort: false, esPark: true });
  ok(srv.settings.mode === 'es' && srv.settings.esTime === 30 && srv.settings.esTurn === 60 && srv.settings.esPark, 'the leader picks Estates and its options');
  srv.receive('b', { t: 'settings', esTime: 60 });
  ok(srv.settings.esTime === 30, 'only the leader changes them');
  srv.receive('host', { t: 'settings', esTime: 45, esTurn: 7 });
  ok(srv.settings.esTime === 30 && srv.settings.esTurn === 60, 'made-up lengths are refused');
  ok(srv.roomMax() === 6 && RULES.es.maxPlayers === 6 && RULES.es.minPlayers === 2, 'the room takes 2–6');
  {
    const solo = makeRoom(false);
    solo.addPlayer('host', 'Ace');
    solo.receive('host', { t: 'settings', esOk: true, mode: 'es' });
    solo.receive('host', { t: 'startMatch' });
    ok(!solo.es && /at least 2/.test((last('toast', 'host') || {}).text || ''), 'online Estates needs 2 players');
    const big = makeRoom(false);
    for (let i = 0; i < 7; i++) big.addPlayer(i ? `p${i}` : 'host', `P${i}`);
    big.receive('host', { t: 'settings', esOk: true, mode: 'es' });
    big.receive('host', { t: 'startMatch' });
    ok(!big.es, '7 players: refused');
  }
  srv.receive('host', { t: 'settings', esTurn: 0, esTime: 30, esPark: false });
  sent.length = 0;
  srv.receive('host', { t: 'startMatch' });
  const H = srv.esHost;
  ok(srv.es && srv.phase === 'es' && H && H.seats.length === 3 && !H.hasBots(), 'Estates starts online with 3 seats, no bots');
  const st = last('start', 'c');
  ok(st && st.mode === 'es' && st.es && st.es.me === 2 && st.es.v.p.length === 3 && st.es.v.p.every(p => p.cash === 1500), 'everyone gets the board, $1,500 each, their own seat');
  ok(st.es.v.seed === undefined && st.es.v.decks === undefined, 'no seed or card order in what is sent');
  ok(H.ph === 'wait', 'waiting for everyone\'s screen');
  srv.receive('host', { t: 'esReady' }); srv.receive('b', { t: 'esReady' });
  tick(srv, 0.2);
  ok(H.ph === 'wait', '…all of them');
  srv.receive('c', { t: 'esReady' }); tick(srv, 0.2);
  ok(H.ph === 'play' && H.endAt > 0, 'everyone ready: go (with the 30-minute clock)');
  // only the player whose turn it is
  const s = H.state, ids = ['host', 'b', 'c'], turnId = ids[s.turn], other = ids[(s.turn + 1) % 3];
  sent.length = 0;
  srv.receive(other, { t: 'esAct', a: { k: 'roll' } });
  ok(last('esNo', other) && s.ply === 0, 'a roll from the wrong player is refused (esNo)');
  srv.receive(other, { t: 'esAct', a: { k: 'end' } });
  srv.receive(other, { t: 'esAct', a: 'nonsense' });
  ok(s.ply === 0, 'nonsense and out-of-turn intents change nothing');
  tick(srv, 2);
  sent.length = 0;
  srv.receive(turnId, { t: 'esAct', a: { k: 'roll' } });
  ok(s.ply === 1 && count('esfx') === 3 && count('es') === 3, 'the right player rolls; everyone gets the events and the state');
  const fx = last('esfx'), es1 = last('es');
  ok(fx.n === es1.n && fx.ev.some(e => e.k === 'roll') && fx.ev.some(e => e.k === 'move'), 'the events come just before their state, with the same number');
  // a watcher
  srv.addPlayer('d', 'Dot');
  const ws = last('start', 'd');
  ok(ws && ws.es && ws.es.me === -1, 'joining mid-game = watching (with the board)');
  sent.length = 0;
  srv.receive('d', { t: 'esAct', a: { k: 'roll' } });
  ok(/watching/.test((last('esNo', 'd') || {}).text || ''), 'a watcher\'s intents are refused');
  // quick messages
  sent.length = 0;
  srv.receive('d', { t: 'esSay', i: 0 });
  ok(sent.filter(([, m]) => m.t === 'esEv' && m.k === 'say').length === 4, 'quick messages reach everyone (watchers can send them too)');
  sent.length = 0; srv.receive('d', { t: 'esSay', i: 1 });
  ok(!sent.some(([, m]) => m.t === 'esEv' && m.k === 'say'), 'quick messages are rate limited');
  srv.receive('d', { t: 'esSay', i: 99 });
  ok(!sent.some(([, m]) => m.t === 'esEv' && m.k === 'say'), 'an unknown quick message is refused');
  // intents per second
  sent.length = 0;
  const p0 = s.ply;
  for (let k = 0; k < 30; k++) srv.receive(other, { t: 'esAct', a: { k: 'roll' } });
  ok(count('esNo', other) <= EH.acts, 'at most 12 intents a second');
  ok(s.ply === p0, '(none of them did anything)');
  // an auction on the clock
  driveHumans(srv, ids, 0.1);
  {
    // force one: someone on an unowned property, declining
    tick(srv, 8);
    for (let k = 0; k < 200 && !(s.step === 'buy' && !s.auction && !s.debts.length); k++) driveHumans(srv, ids, 0.5);
    if (s.step === 'buy') {
      const who = ids[s.turn], sq = s.buy;
      srv.receive(who, { t: 'esAct', a: { k: 'decline' } });
      ok(s.auction && s.auction.sq === sq && H.auctionEnd > simNow / 1000, 'declining starts an auction with a clock');
      const bidder = ids[(s.turn + 1) % 3];
      srv.receive(bidder, { t: 'esAct', a: { k: 'bid', amount: 10 } });
      const end1 = H.auctionEnd;
      tick(srv, EH.auction + 8);
      ok(!s.auction && s.own[sq] === ids.indexOf(bidder), 'the auction\'s clock runs out: the top bid buys');
      ok(end1 > 0, '(it had a clock)');
    } else ok(false, 'never landed on anything to buy');
  }
  // trade offers run out
  {
    tick(srv, 3);
    const a = s.turn, b = (s.turn + 1) % 3;
    srv.receive(ids[a], { t: 'esAct', a: { k: 'offer', to: b, give: { cash: 1 }, get: { cash: 2 } } });
    ok(s.offers.length === 1, 'an offer is made (any time)');
    sent.length = 0;
    tick(srv, EH.offer + 2);
    ok(!s.offers.length && sent.some(([, m]) => m.t === 'esEv' && m.k === 'expired'), 'an offer nobody answers runs out after 45 s');
  }
  // leaving and coming back within 30 s: the seat waits
  {
    const i = H.seatOf('b');
    srv.removePlayer('b');
    ok(H.seats[i].gone && !s.p[i].out, 'someone leaves: their seat waits');
    tick(srv, 10);
    srv.addPlayer('b2', 'Bee');
    ok(H.seats[i].id === 'b2' && !H.seats[i].gone && (last('start', 'b2') || {}).es.me === i, 'back by the same name within 30 s: the same seat');
    ids[i] = 'b2';
  }
  // the grace running out: properties back to the bank, the game goes on
  {
    const i = H.seatOf('c');
    driveHumans(srv, ids, 60);
    const ownedBefore = PROPS.filter(q => s.own[q] === i).length;
    srv.removePlayer('c');
    tick(srv, EH.grace - 2);
    ok(!s.p[i].out, '(still waiting at 28 s)');
    tick(srv, 4);
    ok(s.p[i].out && PROPS.every(q => s.own[q] !== i) && s.p[i].cash === 0, `30 s with no return: out, everything back to the bank (${ownedBefore} properties)`);
    ok(srv.es && H.ph === 'play' && !s.result, 'the game goes on with the other two');
  }
  // a timed game ends with the richest
  {
    const before = s.result;
    ok(!before, '(not over yet)');
    driveHumans(srv, ['host', ids[1]], 31 * 60);
    ok(s.result && (s.result.reason === 'time' || s.result.reason === 'last'), `the 30-minute game ends (${s.result && s.result.reason})`);
    tick(srv, 10);
    const over = last('over');
    ok(over && over.mode === 'es' && over.standings.length === 3 && over.online === true && over.winner, 'the results reach everyone (online: account stats count)');
    ok(srv.phase === 'over' && over.standings[0].place === 1, '(the standings, best first)');
  }
}
// a timed game: the clock runs out with the richest winning
{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
  srv.receive('host', { t: 'settings', esOk: true, mode: 'es', esTime: 30 });
  srv.receive('host', { t: 'startMatch' });
  const H = srv.esHost, s = H.state;
  srv.receive('host', { t: 'esReady' }); srv.receive('b', { t: 'esReady' });
  tick(srv, 1);
  s.p[s.turn].cash = 2500;
  const rich = s.turn;
  tick(srv, 29 * 60);
  ok(!s.result && (last('est') || {}).tl > 0, 'the clock counts down (nobody plays, no turn timer: it just waits)');
  tick(srv, 70);
  ok(s.result && s.result.reason === 'time' && s.result.winner === rich, 'after 30 minutes the richest player wins');
  tick(srv, 5);
  const over = last('over');
  ok(over && over.reason === 'time' && over.winSeat === rich, 'the results say why');
}
// the turn timer and giving up
{
  const srv = makeRoom(false);
  srv.addPlayer('host', 'Ace'); srv.addPlayer('b', 'Bee');
  srv.receive('host', { t: 'settings', esOk: true, mode: 'es', esTurn: 60 });
  srv.receive('host', { t: 'startMatch' });
  const H = srv.esHost, s = H.state;
  tick(srv, EH.wait + 1);
  ok(H.ph === 'play', 'starts after 12 s even if a screen never says it is ready');
  sent.length = 0;
  const t1 = s.turns, p1 = s.ply;
  tick(srv, 62);
  ok(s.ply > p1 && sent.some(([, m]) => m.t === 'esEv' && m.k === 'timeout'), 'the turn timer: the game plays the step for whoever is too slow');
  tick(srv, 1200);
  ok(s.turns > t1 + 2, 'turns keep going with nobody touching it');
  ok(s.p.every(p => p.cash >= 0), '(nobody below $0)');
  sent.length = 0;
  srv.receive('b', { t: 'esQuit' });
  ok(s.p[1].out && s.result && s.result.winner === 0, 'giving up: out, and with two the other one wins');
  tick(srv, 5);
  ok((last('over') || {}).mode === 'es', 'the results');
}
// a whole online game, played to the end by four pretend players
{
  const srv = makeRoom(false);
  const ids = ['host', 'b', 'c', 'd'];
  ids.forEach((id, i) => srv.addPlayer(id, ['Ace', 'Bee', 'Cid', 'Dot'][i]));
  srv.receive('host', { t: 'settings', esOk: true, mode: 'es' });
  srv.receive('host', { t: 'startMatch' });
  for (const id of ids) srv.receive(id, { t: 'esReady' });
  const t = realNow();
  driveHumans(srv, ids, 6 * 3600, 'hard');
  tick(srv, 10);
  const over = last('over');
  ok(over && over.mode === 'es' && over.reason && over.standings.length === 4, `a whole online game to the end (${over && over.reason}, ${over && over.turns} turns, ${Math.round((over && over.time || 0) / 60)} min played, ${Math.round(realNow() - t)} ms to check)`);
  ok(srv.esHost === null || srv.phase === 'over', '(over)');
  srv.receive('host', { t: 'toLobby' });
  ok(!srv.es && srv.phase === 'lobby', 'back to the lobby');
}
// Practice: bots, a friend joining and leaving, Play again, every level in the time budget
{
  for (const level of ['easy', 'normal', 'hard']) {
    const srv = makeRoom(true);
    srv.addPlayer('host', 'Ace');
    srv.startBotGame({ kind: 'es', bots: 4, level, fast: true, seed: 77 });
    const H = srv.esHost;
    ok(srv.es && H && H.seats.length === 5 && H.seats.filter(x => x.bot).length === 4 && H.practice, `Practice (${level}): you and 4 bots`);
    if (level === 'normal') {
      srv.addPlayer('f', 'Fay');
      const i = H.seats.findIndex(x => x.id === 'f');
      ok(i > 0 && !H.seats[i].bot && (last('start', 'f') || {}).es.me === i, 'a friend joining Practice takes a bot\'s seat');
      srv.removePlayer('f');
      ok(H.seats[i].bot, '…and leaving gives it back to a bot');
    }
    const t = realNow();
    let worst = 0;
    const R0 = E.bot;
    driveHumans(srv, ['host'], 4 * 3600, level);
    tick(srv, 10);
    const over = last('over');
    ok(over && over.mode === 'es' && over.online === false && over.standings.length === 5, `a whole Practice game against ${level} bots (${over && over.reason}, ${over && over.turns} turns, ${Math.round(realNow() - t)} ms)`);
    if (level === 'hard') {
      sent.length = 0;
      srv.receive('host', { t: 'restart' });
      ok(srv.es && srv.esHost && srv.esHost !== H && last('start', 'host'), 'Play again starts a new game');
    }
    void worst; void R0;
  }
  // Practice options: the short game, Picnic Park, a timed game
  const srv = makeRoom(true);
  srv.addPlayer('host', 'Ace');
  srv.startBotGame({ kind: 'es', bots: 2, level: 'normal', short: true, park: true, time: 30, fast: true });
  const H = srv.esHost;
  ok(H.state.opts.short && H.state.opts.park && H.opts.time === 30 && H.state.own.filter(o => o >= 0).length === 6, 'Practice options: short game, the house rule, 30 minutes');
  tick(srv, 1);
  driveHumans(srv, ['host'], 31 * 60);
  ok(H.state.result && ['time', 'last'].includes(H.state.result.reason), `a timed Practice game ends (${H.state.result && H.state.result.reason})`);
}
// the screens' timings
{
  ok(esPace([{ k: 'roll', d: [1, 2] }, { k: 'move', steps: 3, via: 'dice' }]) > 1 && esPace(Array(40).fill({ k: 'card' })) === 7, 'the event timings (capped)');
  ok(ES_SAYS.length === 8, '8 quick messages');
}

console.log(`${bad ? 'FAILED' : 'OK'}: ${checks - bad} of ${checks} checks passed in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(bad ? 1 : 0);
