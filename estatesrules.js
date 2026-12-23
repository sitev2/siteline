// Estates: the rules (no three.js). A property-trading board game: the classic rules, with our own names, cards and look.
// Runs on the host (eshost.js: the host's browser and the home server), in the checks (check_estates.mjs), and the
// screens (esgame.js) read its tables and helpers to show prices, rents and which buttons may be pressed.
//
// The host decides everything: dice come from the state's own seeded random numbers (s.seed), so the same seed and the
// same intents play the same game again. Screens only send intents:
//   roll · buy · decline · bid { amount } · pass · build { sq } · sell { sq } · sellAll { g } · mortgage { sq } ·
//   unmortgage { sq } · jailpay · jailcard · pay · bankrupt · end · offer { to, give, get } · accept { id } ·
//   reject { id } · cancel { id }     (give / get = { cash, props: [sq…], cards })
// act(state, seat, intent) → { ok, error, events } changes the state; events say what happened (for the animations).
//
// Interface for the host: init(seats, opts, rng) · view(s, seat) · act(s, seat, a) · current(s) · result(s) · plies(s) ·
// timeUp(s) (a timed game's clock ran out) · auctionTimeout(s) · autoAct(s, seat) (what a turn timer does for someone) ·
// leave(s, seat) (their assets go back to the bank) · standings(s) · bot(s, seat, level, rng) → one intent or null.

export const ES = {
  cash: 1500,            // each player's money at the start
  pass: 200,             // landing on or passing Start
  jailFee: 50,
  houses: 32, hotels: 12,
  jail: 10, goJail: 30, park: 20,
  longTurns: 400,        // turns per player: a game that somehow goes on this long ends with the richest winning
  short: [3, 2],         // the short game: properties dealt to each player (2 players, more)
};

// the eight colour groups (candy bright on a cream board), their house price and squares
export const GROUPS = [
  { id: 'cocoa', name: 'Cocoa', col: '#a8673f', house: 50, sq: [1, 3] },
  { id: 'sky', name: 'Sky', col: '#5cc8f2', house: 50, sq: [6, 8, 9] },
  { id: 'bubblegum', name: 'Bubblegum', col: '#f468b4', house: 100, sq: [11, 13, 14] },
  { id: 'tangerine', name: 'Tangerine', col: '#ff9a2e', house: 100, sq: [16, 18, 19] },
  { id: 'cherry', name: 'Cherry', col: '#f2434b', house: 150, sq: [21, 23, 24] },
  { id: 'lemon', name: 'Lemon', col: '#ffd93d', house: 150, sq: [26, 27, 29] },
  { id: 'mint', name: 'Mint', col: '#3cc985', house: 200, sq: [31, 32, 34] },
  { id: 'blueberry', name: 'Blueberry', col: '#5a66e8', house: 200, sq: [37, 39] },
];
export const STATIONS = [5, 15, 25, 35];
export const UTILITIES = [12, 28];
const st = (name, g, price, rent) => ({ type: 'street', name, g, price, rent });
// rent: [no houses, 1, 2, 3, 4 houses, a hotel]
export const SQUARES = [
  { type: 'start', name: 'Start' },
  st('Pebble Lane', 0, 60, [2, 10, 30, 90, 160, 250]),
  { type: 'council', name: 'Council' },
  st('Mossy Row', 0, 60, [4, 20, 60, 180, 320, 450]),
  { type: 'tax', name: 'Town Tax', tax: 200 },
  { type: 'station', name: 'Lighthouse Station', price: 200 },
  st('Kite Hill', 1, 100, [6, 30, 90, 270, 400, 550]),
  { type: 'fortune', name: 'Fortune' },
  st('Breezy Walk', 1, 100, [6, 30, 90, 270, 400, 550]),
  st('Cloud Street', 1, 120, [8, 40, 100, 300, 450, 600]),
  { type: 'jail', name: 'Jail' },
  st('Lollipop Lane', 2, 140, [10, 50, 150, 450, 625, 750]),
  { type: 'utility', name: 'Sunbeam Power', price: 150 },
  st('Sherbet Square', 2, 140, [10, 50, 150, 450, 625, 750]),
  st('Taffy Row', 2, 160, [12, 60, 180, 500, 700, 900]),
  { type: 'station', name: 'Orchard Station', price: 200 },
  st('Marigold Way', 3, 180, [14, 70, 200, 550, 750, 950]),
  { type: 'council', name: 'Council' },
  st('Apricot Court', 3, 180, [14, 70, 200, 550, 750, 950]),
  st('Sunset Drive', 3, 200, [16, 80, 220, 600, 800, 1000]),
  { type: 'park', name: 'Picnic Park' },
  st('Poppy Parade', 4, 220, [18, 90, 250, 700, 875, 1050]),
  { type: 'fortune', name: 'Fortune' },
  st('Ruby Road', 4, 220, [18, 90, 250, 700, 875, 1050]),
  st('Rosehip Avenue', 4, 240, [20, 100, 300, 750, 925, 1100]),
  { type: 'station', name: 'Carousel Station', price: 200 },
  st('Buttercup Bay', 5, 260, [22, 110, 330, 800, 975, 1150]),
  st('Honeycomb Hill', 5, 260, [22, 110, 330, 800, 975, 1150]),
  { type: 'utility', name: 'Bubbling Springs', price: 150 },
  st('Sunflower Terrace', 5, 280, [24, 120, 360, 850, 1025, 1200]),
  { type: 'gojail', name: 'Go to Jail' },
  st('Fern Gardens', 6, 300, [26, 130, 390, 900, 1100, 1275]),
  st('Willow Crescent', 6, 300, [26, 130, 390, 900, 1100, 1275]),
  { type: 'council', name: 'Council' },
  st('Clover Heights', 6, 320, [28, 150, 450, 1000, 1200, 1400]),
  { type: 'station', name: 'Windmill Station', price: 200 },
  { type: 'fortune', name: 'Fortune' },
  st('Harbour View', 7, 350, [35, 175, 500, 1100, 1300, 1500]),
  { type: 'tax', name: 'Fancy Hat Tax', tax: 100 },
  st('Starlight Point', 7, 400, [50, 200, 600, 1400, 1700, 2000]),
];
export const STATION_RENT = [25, 50, 100, 200];
export const PROPS = SQUARES.map((q, i) => i).filter(i => isProp(i));
export function isProp(sq) { const t = SQUARES[sq] && SQUARES[sq].type; return t === 'street' || t === 'station' || t === 'utility'; }
export const mortgageOf = (sq) => SQUARES[sq].price / 2;
export const unmortgageCost = (sq) => Math.ceil(mortgageOf(sq) * 11 / 10);     // (whole-number sums: 30 → 33, 75 → 83)
export const feeOf = (sq) => Math.ceil(mortgageOf(sq) / 10);

// the cards: 16 Fortune and 16 Council, our own words. e = what happens
//   go (to a square; collect if passing Start) · back (squares) · near (station | utility) · cash (+/−) · each (pay / get from
//   every player) · repair [house, hotel] · jail · free (get out of Jail free: kept)
export const FORTUNE = [
  { text: 'A strong tailwind lifts your kite: fly to Start and collect $200.', e: 'go', to: 0 },
  { text: 'Your cousin invites you to tea on Rosehip Avenue. Go there (collect $200 if you pass Start).', e: 'go', to: 24 },
  { text: 'Skip down to Lollipop Lane for an ice lolly (collect $200 if you pass Start).', e: 'go', to: 11 },
  { text: 'Your blender broke! Hurry to the nearest utility. If someone owns it, roll and pay them ten times the dice.', e: 'near', near: 'utility' },
  { text: 'All aboard! Ride to the nearest station. If someone owns it, pay them double the rent.', e: 'near', near: 'station' },
  { text: 'Toot toot! Hop on to the nearest station. If someone owns it, pay them double the rent.', e: 'near', near: 'station' },
  { text: 'Your lemonade stand had a bumper day: collect $50.', e: 'cash', n: 50 },
  { text: 'A friendly guard owes you a favour: Get out of Jail free. Keep this card until you need it.', e: 'free' },
  { text: 'Oops, wrong turn at the duck pond: go back 3 squares.', e: 'back', n: 3 },
  { text: 'Caught juggling oranges on the tram! Go straight to Jail. Do not pass Start.', e: 'jail' },
  { text: 'Spring cleaning time: pay $25 for every house and $100 for every hotel you own.', e: 'repair', house: 25, hotel: 100 },
  { text: 'You parked your bicycle on a flower bed: pay a $15 fine.', e: 'cash', n: -15 },
  { text: 'Take a day trip to Lighthouse Station (collect $200 if you pass Start).', e: 'go', to: 5 },
  { text: 'Wander along the seafront to Starlight Point.', e: 'go', to: 39 },
  { text: 'You were voted Mayor of the picnic! Pay every player $50 for the party.', e: 'each', n: -50 },
  { text: 'Your treehouse savings have grown: collect $150.', e: 'cash', n: 150 },
];
export const COUNCIL = [
  { text: 'Skip all the way to Start and collect $200.', e: 'go', to: 0 },
  { text: 'The bank\'s calculator hiccupped in your favour: collect $200.', e: 'cash', n: 200 },
  { text: 'Your goldfish needed the vet: pay $50.', e: 'cash', n: -50 },
  { text: 'You sold your old comic books: collect $50.', e: 'cash', n: 50 },
  { text: 'The town owes you one: Get out of Jail free. Keep this card until you need it.', e: 'free' },
  { text: 'You tooted your horn at midnight. Go straight to Jail. Do not pass Start.', e: 'jail' },
  { text: 'Your piggy bank is full to the brim: collect $100.', e: 'cash', n: 100 },
  { text: 'The council refunds your dog licence: collect $20.', e: 'cash', n: 20 },
  { text: 'Happy birthday! Collect $10 from every player.', e: 'each', n: 10 },
  { text: 'Your prize pumpkin won a ribbon: collect $100.', e: 'cash', n: 100 },
  { text: 'A trip to the dentist: pay $100.', e: 'cash', n: -100 },
  { text: 'Swimming lessons for the summer: pay $50.', e: 'cash', n: -50 },
  { text: 'You helped plan the town fair: collect $25.', e: 'cash', n: 25 },
  { text: 'Fresh paint for every fence: pay $40 for every house and $115 for every hotel you own.', e: 'repair', house: 40, hotel: 115 },
  { text: 'Second place in the pie contest: collect $10.', e: 'cash', n: 10 },
  { text: 'A long-lost aunt leaves you $100 in her teapot.', e: 'cash', n: 100 },
];
export const DECKS = { f: FORTUNE, c: COUNCIL };
export const DECK_NAMES = { f: 'Fortune', c: 'Council' };

// ---------- small helpers ----------
const no = (error) => ({ ok: false, error });
const int = (v) => Number.isInteger(v);
// the state's own random numbers (mulberry32): dice and card shuffles, the same every time for the same seed
function rnd(s) {
  let t = (s.seed = (s.seed + 0x6D2B79F5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const die = (s) => 1 + Math.floor(rnd(s) * 6);
function shuffle(s, a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

export const groupOf = (sq) => SQUARES[sq].type === 'street' ? SQUARES[sq].g : -1;
export const ownsGroup = (s, seat, g) => GROUPS[g].sq.every(q => s.own[q] === seat);
export const groupBuilt = (s, g) => GROUPS[g].sq.some(q => s.bld[q] > 0);
export const active = (s) => s.p.map((p, i) => i).filter(i => !s.p[i].out);
export const houseCost = (sq) => GROUPS[SQUARES[sq].g].house;
// the rent someone pays landing on sq (dice = the roll that brought them; special: 'double' station / 'util10' utility cards)
export function rentOf(s, sq, dice = 7, special = null) {
  const Q = SQUARES[sq], o = s.own[sq];
  if (o < 0 || s.mort[sq]) return 0;
  if (Q.type === 'street') { const b = s.bld[sq]; return b > 0 ? Q.rent[b] : Q.rent[0] * (ownsGroup(s, o, Q.g) ? 2 : 1); }
  if (Q.type === 'station') { const n = STATIONS.filter(q => s.own[q] === o).length; return STATION_RENT[n - 1] * (special === 'double' ? 2 : 1); }
  if (Q.type === 'utility') { const n = UTILITIES.filter(q => s.own[q] === o).length; return dice * (special === 'util10' || n === 2 ? 10 : 4); }
  return 0;
}
// what a player is worth: cash, properties at their price (mortgaged: half), buildings at what they cost
export function worth(s, seat) {
  const p = s.p[seat];
  if (!p || p.out) return 0;
  let w = p.cash;
  for (const q of PROPS) if (s.own[q] === seat) {
    w += s.mort[q] ? mortgageOf(q) : SQUARES[q].price;
    if (s.bld[q]) w += s.bld[q] * houseCost(q);
  }
  return w;
}
// everything a player could raise right now: cash + half of every building + every mortgage not yet taken
export function liquid(s, seat) {
  const p = s.p[seat];
  let w = p.cash;
  for (const q of PROPS) if (s.own[q] === seat) {
    if (s.bld[q]) w += Math.floor(s.bld[q] * houseCost(q) / 2);
    if (!s.mort[q]) w += mortgageOf(q);
  }
  return w;
}
const hotelsOf = (s, seat) => PROPS.filter(q => s.own[q] === seat && s.bld[q] === 5).length;
const housesOf = (s, seat) => PROPS.reduce((n, q) => n + (s.own[q] === seat && s.bld[q] > 0 && s.bld[q] < 5 ? s.bld[q] : 0), 0);

// why a building can't go up on sq (null = it can)
export function buildProblem(s, seat, sq) {
  const Q = SQUARES[sq];
  if (!Q || Q.type !== 'street') return 'Only streets get houses';
  if (s.own[sq] !== seat) return 'That is not yours';
  if (!ownsGroup(s, seat, Q.g)) return `You need every ${GROUPS[Q.g].name} street first`;
  if (GROUPS[Q.g].sq.some(q => s.mort[q])) return 'Pay off the mortgages in this group first';
  const b = s.bld[sq];
  if (b >= 5) return 'It already has a hotel';
  if (b > Math.min(...GROUPS[Q.g].sq.map(q => s.bld[q]))) return 'Build evenly: the other streets in the group first';
  if (b === 4 ? s.bank.hotels < 1 : s.bank.houses < 1) return b === 4 ? 'The bank has no hotels left' : 'The bank has no houses left';
  if (s.p[seat].cash < GROUPS[Q.g].house) return 'Not enough cash';
  return null;
}
export function sellProblem(s, seat, sq) {
  const Q = SQUARES[sq];
  if (!Q || Q.type !== 'street' || s.own[sq] !== seat) return 'That is not yours';
  const b = s.bld[sq];
  if (!b) return 'Nothing built there';
  if (b < Math.max(...GROUPS[Q.g].sq.map(q => s.bld[q]))) return 'Sell evenly: the other streets in the group first';
  if (b === 5 && s.bank.houses < 4) return 'The bank has not got 4 houses to give back: sell the whole group\'s buildings';
  return null;
}
export function mortgageProblem(s, seat, sq) {
  if (!isProp(sq) || s.own[sq] !== seat) return 'That is not yours';
  if (s.mort[sq]) return 'Already mortgaged';
  const g = groupOf(sq);
  if (g >= 0 && groupBuilt(s, g)) return 'Sell the buildings in this group first';
  return null;
}
// a property can only change hands with no buildings anywhere in its group
export function tradeable(s, sq) { const g = groupOf(sq); return isProp(sq) && !(g >= 0 && groupBuilt(s, g)); }

// ---------- the state ----------
// opts: { short (deal properties at the start), park (taxes and fines go to Picnic Park, the next one there takes them),
//         seed }
export function init(n, opts = {}, rng = Math.random) {
  const s = {
    seed: (int(opts.seed) ? opts.seed : Math.floor(rng() * 4294967296)) >>> 0,
    opts: { short: !!opts.short, park: !!opts.park },
    p: [],
    own: SQUARES.map(() => -1), bld: SQUARES.map(() => 0), mort: SQUARES.map(() => false),
    bank: { houses: ES.houses, hotels: ES.hotels }, pot: 0,
    turn: 0, step: 'roll', dbl: 0, again: false, dice: [0, 0], buy: -1,
    auction: null, aq: [], debts: [], offers: [], offerId: 1,
    decks: { f: [], c: [] }, turns: 0, ply: 0, outs: [], result: null, mem: {},
  };
  for (let i = 0; i < n; i++) s.p.push({ cash: ES.cash, pos: 0, jail: false, jt: 0, gf: 0, gc: 0, out: false });
  s.decks.f = shuffle(s, FORTUNE.map((c, i) => i));
  s.decks.c = shuffle(s, COUNCIL.map((c, i) => i));
  if (s.opts.short) {
    const pool = shuffle(s, PROPS.slice()), k = ES.short[n <= 2 ? 0 : 1];
    for (let r = 0; r < k; r++) for (let i = 0; i < n; i++) { const q = pool.pop(); s.own[q] = i; s.p[i].cash -= SQUARES[q].price; }
  }
  s.turn = Math.floor(rnd(s) * n);
  return s;
}
export const plies = (s) => s.ply;
export const result = (s) => s.result;
export function current(s) {
  if (s.result) return [];
  if (s.auction) return active(s).filter(i => !s.auction.out[i]);
  if (s.debts.length) return [s.debts[0].seat];
  if (s.step === 'next') return [];
  return [s.turn];
}
// what a screen may see: everything but the dice's seed, the order of the card decks and the bots' notes
export function view(s) {
  const { seed, decks, mem, ...rest } = s;
  return JSON.parse(JSON.stringify({ ...rest, deckN: { f: decks.f.length, c: decks.c.length } }));
}

// ---------- money ----------
// to: a seat, -1 the bank, -2 the Picnic Park pot
function transfer(s, from, to, amount, why, ev) {
  if (amount <= 0) return;
  if (from >= 0) s.p[from].cash -= amount;
  if (to >= 0 && s.p[to].out) to = -1;
  if (to >= 0) s.p[to].cash += amount; else if (to === -2) s.pot += amount;
  ev.push({ k: 'pay', from, to, amount, why });
}
const fines = (s) => (s.opts.park ? -2 : -1);
// money someone has to pay: it waits in the queue (s.debts) until they have it; settle pays what can be paid now
function charge(s, seat, to, amount, why, ev) {
  if (amount <= 0) return;
  s.debts.push({ seat, to, amount, why });
  settle(s, ev);
}
function settle(s, ev) {
  while (s.debts.length) {
    const d = s.debts[0], p = s.p[d.seat];
    if (p.out) { s.debts.shift(); continue; }
    if (p.cash < d.amount) { if (!d.told) { d.told = true; ev.push({ k: 'debt', seat: d.seat, to: d.to, amount: d.amount, why: d.why }); } return false; }
    s.debts.shift();
    transfer(s, d.seat, d.to, d.amount, d.why, ev);
  }
  return true;
}

// ---------- moving ----------
function move(s, seat, steps, via, ev) {
  const p = s.p[seat], from = p.pos, to = ((from + steps) % 40 + 40) % 40;
  const passed = steps > 0 && from + steps >= 40;
  p.pos = to;
  ev.push({ k: 'move', seat, from, to, steps, via, start: passed });
  if (passed) { transfer(s, -1, seat, ES.pass, 'start', ev); ev.push({ k: 'start', seat }); }
}
function toJail(s, seat, why, ev) {
  const p = s.p[seat];
  ev.push({ k: 'move', seat, from: p.pos, to: ES.jail, steps: 0, via: 'jail', start: false });
  p.pos = ES.jail; p.jail = true; p.jt = 0;
  ev.push({ k: 'jail', seat, why });
  if (seat === s.turn) { s.again = false; s.dbl = 0; s.step = 'end'; }
}
// what happens on the square someone stops on
function land(s, seat, ev, special = null) {
  const p = s.p[seat], sq = p.pos, Q = SQUARES[sq];
  ev.push({ k: 'land', seat, sq });
  if (isProp(sq)) {
    const o = s.own[sq];
    if (o < 0) { s.buy = sq; s.step = 'buy'; ev.push({ k: 'offerBuy', seat, sq }); return; }
    if (o === seat || s.mort[sq]) return;
    let dice = s.dice[0] + s.dice[1];
    if (special === 'util10') { const a = die(s), b = die(s); dice = a + b; ev.push({ k: 'roll', seat, d: [a, b], util: true }); }
    const r = rentOf(s, sq, dice, special);
    charge(s, seat, o, r, 'rent', ev);
    return;
  }
  switch (Q.type) {
    case 'tax': charge(s, seat, fines(s), Q.tax, 'tax', ev); return;
    case 'gojail': toJail(s, seat, 'square', ev); return;
    case 'park': if (s.opts.park && s.pot > 0) { const a = s.pot; s.pot = 0; transfer(s, -2, seat, a, 'pot', ev); ev.push({ k: 'pot', seat, amount: a }); } return;
    case 'fortune': draw(s, seat, 'f', ev); return;
    case 'council': draw(s, seat, 'c', ev); return;
  }
}
// a Fortune or Council card: read out, then done (Get out of Jail cards are kept)
function draw(s, seat, deck, ev) {
  const d = s.decks[deck];
  if (!d.length) return;
  const id = d.shift(), card = DECKS[deck][id], p = s.p[seat];
  ev.push({ k: 'card', seat, deck, id, text: card.text });
  if (card.e === 'free') { if (deck === 'f') p.gf++; else p.gc++; return; }     // (kept: not back in the deck until used)
  d.push(id);
  switch (card.e) {
    case 'go': move(s, seat, (card.to - p.pos + 40) % 40 || 40, 'card', ev); land(s, seat, ev); return;
    case 'back': move(s, seat, -card.n, 'back', ev); land(s, seat, ev); return;
    case 'near': {
      const list = card.near === 'station' ? STATIONS : UTILITIES;
      const to = list.find(q => q > p.pos) ?? list[0];
      move(s, seat, (to - p.pos + 40) % 40, 'card', ev);
      land(s, seat, ev, card.near === 'station' ? 'double' : 'util10');
      return;
    }
    case 'cash': if (card.n > 0) transfer(s, -1, seat, card.n, 'card', ev); else charge(s, seat, fines(s), -card.n, 'card', ev); return;
    case 'each':
      for (const q of active(s)) if (q !== seat) {
        if (card.n > 0) charge(s, q, seat, card.n, 'gift', ev); else charge(s, seat, q, -card.n, 'card', ev);
      }
      return;
    case 'repair': charge(s, seat, fines(s), housesOf(s, seat) * card.house + hotelsOf(s, seat) * card.hotel, 'repair', ev); return;
    case 'jail': toJail(s, seat, 'card', ev); return;
  }
}
// the turn's next step once a move is over: roll again after doubles, else end the turn
const afterMove = (s) => (s.again ? 'roll' : 'end');

// ---------- auctions ----------
function startAuction(s, sq, ev) {
  s.auction = { sq, bid: 0, high: -1, out: s.p.map(p => p.out), n: 0 };
  ev.push({ k: 'auction', sq });
}
function closeAuction(s, ev) {
  const a = s.auction;
  if (!a) return;
  s.auction = null;
  if (a.high >= 0 && s.p[a.high].cash >= a.bid && !s.p[a.high].out) {
    transfer(s, a.high, -1, a.bid, 'auction', ev);
    s.own[a.sq] = a.high;
    ev.push({ k: 'sold', sq: a.sq, seat: a.high, amount: a.bid });
  } else ev.push({ k: 'unsold', sq: a.sq });
}
export function auctionTimeout(s) { const ev = []; if (!s.auction) return ev; closeAuction(s, ev); flow(s, ev); s.ply++; return ev; }

// ---------- turns ----------
function nextTurn(s, ev) {
  const n = s.p.length;
  for (let k = 1; k <= n; k++) {
    const i = (s.turn + k) % n;
    if (!s.p[i].out) {
      s.turn = i; s.step = 'roll'; s.dbl = 0; s.again = false; s.buy = -1; s.turns++;
      ev.push({ k: 'turn', seat: i });
      return;
    }
  }
}
// what happens by itself once nothing is waiting: debts paid when there's cash, the bank's auctions, the next turn, the end
function flow(s, ev) {
  for (let guard = 0; guard < 50 && !s.result; guard++) {
    if (!settle(s, ev)) break;
    if (s.auction) break;
    if (s.aq.length) { startAuction(s, s.aq.shift(), ev); break; }
    if (s.step === 'next') { nextTurn(s, ev); continue; }
    break;
  }
  checkEnd(s, ev);
}
function checkEnd(s, ev) {
  if (s.result) return;
  const left = active(s);
  if (left.length <= 1) { s.result = { winner: left.length ? left[0] : -1, reason: 'last' }; ev.push({ k: 'over', winner: s.result.winner, reason: 'last' }); return; }
  if (s.turns >= ES.longTurns * s.p.length) { richest(s, 'long'); ev.push({ k: 'over', winner: s.result.winner, reason: 'long' }); }
}
function richest(s, reason) {
  let best = -1, w = -1;
  for (const i of active(s)) { const v = worth(s, i); if (v > w) { w = v; best = i; } }
  s.auction = null; s.debts = []; s.aq = [];
  s.result = { winner: best, reason };
}
// a timed game's clock ran out: the richest wins
export function timeUp(s) { const ev = []; if (!s.result) { richest(s, 'time'); ev.push({ k: 'over', winner: s.result.winner, reason: 'time' }); s.ply++; } return ev; }

// ---------- out of the game ----------
// everything someone owns goes back to the bank (buildings into the bank's stock, mortgages cleared); toAuction: put the
// properties up for auction (a bankruptcy to the bank), else they just go back unowned (someone who left)
function toBank(s, seat, toAuction, ev) {
  const p = s.p[seat], props = PROPS.filter(q => s.own[q] === seat);
  for (const q of props) {
    if (s.bld[q] === 5) s.bank.hotels++; else s.bank.houses += s.bld[q];
    s.bld[q] = 0; s.mort[q] = false; s.own[q] = -1;
  }
  for (; p.gf > 0; p.gf--) s.decks.f.push(FORTUNE.findIndex(c => c.e === 'free'));
  for (; p.gc > 0; p.gc--) s.decks.c.push(COUNCIL.findIndex(c => c.e === 'free'));
  p.cash = 0;
  if (toAuction) s.aq.push(...props);
  return props;
}
function goOut(s, seat, ev) {
  const p = s.p[seat];
  p.out = true; p.jail = false;
  s.outs.push(seat);
  s.debts = s.debts.filter(d => d.seat !== seat);
  for (const d of s.debts) if (d.to === seat) d.to = -1;
  dropOffers(s, (o) => o.from === seat || o.to === seat, ev);
  if (s.auction) { s.auction.out[seat] = true; if (s.auction.high === seat) { s.auction.high = -1; s.auction.bid = 0; } auctionCheck(s, ev); }
  if (s.turn === seat) { s.step = 'next'; s.buy = -1; }
}
// an auction with nobody left to outbid the top bid is over
function auctionCheck(s, ev) {
  const A = s.auction;
  if (!A) return;
  const left = active(s).filter(i => !A.out[i]);
  if (!left.length || (left.length === 1 && A.high === left[0])) closeAuction(s, ev);
}
function bankrupt(s, seat, ev) {
  const d = s.debts.find(x => x.seat === seat), to = d ? d.to : -1, p = s.p[seat];
  // the buildings go back to the bank for half their price first
  for (const q of PROPS) if (s.own[q] === seat && s.bld[q]) {
    p.cash += Math.floor(s.bld[q] * houseCost(q) / 2);
    if (s.bld[q] === 5) s.bank.hotels++; else s.bank.houses += s.bld[q];
    s.bld[q] = 0;
  }
  ev.push({ k: 'bankrupt', seat, to });
  if (to >= 0 && !s.p[to].out) {
    // a player is owed: they get everything (paying 10 % on the mortgaged properties they take on, as far as they can)
    const c = s.p[to];
    if (p.cash > 0) transfer(s, seat, to, p.cash, 'bankrupt', ev);
    for (const q of PROPS) if (s.own[q] === seat) {
      s.own[q] = to;
      if (s.mort[q]) { const f = Math.min(c.cash, feeOf(q)); if (f > 0) transfer(s, to, -1, f, 'fee', ev); }
    }
    c.gf += p.gf; c.gc += p.gc; p.gf = 0; p.gc = 0;
  } else toBank(s, seat, true, ev);
  p.cash = 0;
  goOut(s, seat, ev);
}
// someone left for good (or resigned): their assets go back to the bank and the game goes on
export function leave(s, seat) {
  const ev = [];
  const p = s.p[seat];
  if (!p || p.out || s.result) return ev;
  toBank(s, seat, false, ev);
  ev.push({ k: 'gone', seat });
  goOut(s, seat, ev);
  flow(s, ev);
  s.ply++;
  return ev;
}

// ---------- trades ----------
function dropOffers(s, f, ev) { const gone = s.offers.filter(f); s.offers = s.offers.filter(o => !f(o)); for (const o of gone) ev.push({ k: 'cancel', id: o.id, from: o.from, to: o.to }); }
const side = (x) => ({ cash: int(x && x.cash) && x.cash > 0 ? x.cash : 0, props: Array.isArray(x && x.props) ? [...new Set(x.props.filter(q => int(q) && isProp(q)))] : [], cards: int(x && x.cards) && x.cards > 0 ? x.cards : 0 });
// why an offer can't go ahead as it stands (null = it can)
export function offerProblem(s, from, to, give, get) {
  if (from === to || !s.p[to] || s.p[to].out || s.p[from].out) return 'Pick another player';
  if (!give.cash && !give.props.length && !give.cards && !get.cash && !get.props.length && !get.cards) return 'Put something in the offer';
  if (!(give.props.length || give.cash || give.cards) || !(get.props.length || get.cash || get.cards)) return 'Each side has to give something';
  for (const [who, x] of [[from, give], [to, get]]) {
    const p = s.p[who];
    if (x.cash > p.cash) return who === from ? 'You have not got that much cash' : 'They have not got that much cash';
    if (x.cards > p.gf + p.gc) return 'Not that many Get out of Jail cards';
    for (const q of x.props) {
      if (s.own[q] !== who) return `${SQUARES[q].name} is not ${who === from ? 'yours' : 'theirs'}`;
      if (!tradeable(s, q)) return `Sell the buildings on the ${GROUPS[groupOf(q)].name} group before trading ${SQUARES[q].name}`;
    }
  }
  // the 10 % on mortgaged properties taken on is paid at once
  const feeFrom = get.props.reduce((n, q) => n + (s.mort[q] ? feeOf(q) : 0), 0), feeTo = give.props.reduce((n, q) => n + (s.mort[q] ? feeOf(q) : 0), 0);
  if (s.p[from].cash - give.cash + get.cash < feeFrom) return 'Not enough cash for the 10 % on the mortgaged properties';
  if (s.p[to].cash - get.cash + give.cash < feeTo) return 'They have not got enough cash for the 10 % on the mortgaged properties';
  return null;
}
function doTrade(s, o, ev) {
  const P = s.p;
  const move = (a, b, x) => {
    if (x.cash) transfer(s, a, b, x.cash, 'trade', ev);
    for (const q of x.props) s.own[q] = b;
    for (let k = 0; k < x.cards; k++) { if (P[a].gf > 0) { P[a].gf--; P[b].gf++; } else { P[a].gc--; P[b].gc++; } }
  };
  move(o.from, o.to, o.give); move(o.to, o.from, o.get);
  for (const q of o.give.props) if (s.mort[q]) transfer(s, o.to, -1, feeOf(q), 'fee', ev);
  for (const q of o.get.props) if (s.mort[q]) transfer(s, o.from, -1, feeOf(q), 'fee', ev);
  ev.push({ k: 'trade', id: o.id, from: o.from, to: o.to, give: o.give, get: o.get });
}

// ---------- the intents ----------
export function act(s, seat, a) {
  if (s.result) return no('The game is over');
  if (!a || typeof a !== 'object') return no('Not allowed');
  const p = s.p[seat];
  if (!p || p.out) return no('You are out of this game');
  const ev = [];
  const myTurn = s.turn === seat && !s.auction && !s.debts.length;
  const free = !s.auction;      // building, selling, mortgaging and trading: any time but during an auction
  const r = (() => {
    switch (a.k) {
      case 'roll': {
        if (!myTurn || s.step !== 'roll') return 'Not now';
        const d1 = die(s), d2 = die(s), dbl = d1 === d2;
        s.dice = [d1, d2];
        ev.push({ k: 'roll', seat, d: [d1, d2], jail: p.jail });
        if (p.jail) {
          if (dbl) { p.jail = false; p.jt = 0; ev.push({ k: 'free', seat, how: 'doubles' }); s.again = false; }
          else if (++p.jt >= 3) { p.jail = false; p.jt = 0; ev.push({ k: 'free', seat, how: 'third' }); s.again = false; charge(s, seat, fines(s), ES.jailFee, 'jail', ev); }
          else { ev.push({ k: 'stay', seat, tries: p.jt }); s.step = 'end'; return null; }
        } else if (dbl) {
          if (++s.dbl >= 3) { toJail(s, seat, 'doubles', ev); return null; }
          s.again = true;
        } else s.again = false;
        s.step = afterMove(s);
        move(s, seat, d1 + d2, 'dice', ev);
        land(s, seat, ev);
        return null;
      }
      case 'jailpay':
        if (!myTurn || s.step !== 'roll' || !p.jail) return 'Not now';
        if (p.cash < ES.jailFee) return 'Not enough cash';
        transfer(s, seat, fines(s), ES.jailFee, 'jail', ev);
        p.jail = false; p.jt = 0;
        ev.push({ k: 'free', seat, how: 'pay' });
        return null;
      case 'jailcard': {
        if (!myTurn || s.step !== 'roll' || !p.jail) return 'Not now';
        if (p.gf + p.gc < 1) return 'You have no Get out of Jail card';
        const deck = p.gf > 0 ? 'f' : 'c';
        if (deck === 'f') p.gf--; else p.gc--;
        s.decks[deck].push(DECKS[deck].findIndex(c => c.e === 'free'));
        p.jail = false; p.jt = 0;
        ev.push({ k: 'free', seat, how: 'card' });
        return null;
      }
      case 'buy': {
        if (!myTurn || s.step !== 'buy') return 'Not now';
        const q = s.buy, price = SQUARES[q].price;
        if (p.cash < price) return 'Not enough cash (mortgage something first, or pass it to an auction)';
        transfer(s, seat, -1, price, 'buy', ev);
        s.own[q] = seat; s.buy = -1;
        ev.push({ k: 'buy', seat, sq: q, price });
        s.step = afterMove(s);
        return null;
      }
      case 'decline': {
        if (!myTurn || s.step !== 'buy') return 'Not now';
        const q = s.buy;
        s.buy = -1; s.step = afterMove(s);
        startAuction(s, q, ev);
        return null;
      }
      case 'bid': {
        const A = s.auction;
        if (!A || A.out[seat]) return 'Not now';
        if (!int(a.amount) || a.amount <= A.bid) return `Bid more than $${A.bid}`;
        if (a.amount > p.cash) return 'You have not got that much cash';
        A.bid = a.amount; A.high = seat; A.n++;
        ev.push({ k: 'bid', seat, amount: a.amount });
        return null;
      }
      case 'pass': {
        const A = s.auction;
        if (!A || A.out[seat]) return 'Not now';
        if (A.high === seat) return 'You have the top bid';
        A.out[seat] = true;
        ev.push({ k: 'apass', seat });
        auctionCheck(s, ev);
        return null;
      }
      case 'build': {
        if (!free) return 'Not during an auction';
        if (s.debts.some(d => d.seat === seat)) return 'Pay what you owe first';
        const why = buildProblem(s, seat, a.sq);
        if (why) return why;
        const q = a.sq, c = houseCost(q);
        if (p.cash < c) return 'Not enough cash';
        transfer(s, seat, -1, c, 'build', ev);
        if (s.bld[q] === 4) { s.bank.hotels--; s.bank.houses += 4; } else s.bank.houses--;
        s.bld[q]++;
        ev.push({ k: 'build', seat, sq: q, n: s.bld[q] });
        return null;
      }
      case 'sell': {
        if (!free) return 'Not during an auction';
        const why = sellProblem(s, seat, a.sq);
        if (why) return why;
        const q = a.sq;
        if (s.bld[q] === 5) { s.bank.hotels++; s.bank.houses -= 4; } else s.bank.houses++;
        s.bld[q]--;
        transfer(s, -1, seat, houseCost(q) / 2, 'sell', ev);
        ev.push({ k: 'sell', seat, sq: q, n: s.bld[q] });
        return null;
      }
      case 'sellAll': {
        if (!free) return 'Not during an auction';
        const G = Number.isInteger(a.g) ? GROUPS[a.g] : null;
        if (!G || !ownsGroup(s, seat, a.g) || !groupBuilt(s, a.g)) return 'Nothing to sell there';
        let back = 0;
        for (const q of G.sq) { if (s.bld[q] === 5) s.bank.hotels++; else s.bank.houses += s.bld[q]; back += s.bld[q] * G.house / 2; s.bld[q] = 0; ev.push({ k: 'sell', seat, sq: q, n: 0 }); }
        transfer(s, -1, seat, back, 'sell', ev);
        return null;
      }
      case 'mortgage': {
        if (!free) return 'Not during an auction';
        const why = mortgageProblem(s, seat, a.sq);
        if (why) return why;
        s.mort[a.sq] = true;
        transfer(s, -1, seat, mortgageOf(a.sq), 'mortgage', ev);
        ev.push({ k: 'mortgage', seat, sq: a.sq });
        return null;
      }
      case 'unmortgage': {
        if (!free) return 'Not during an auction';
        if (!isProp(a.sq) || s.own[a.sq] !== seat || !s.mort[a.sq]) return 'Not mortgaged';
        const c = unmortgageCost(a.sq);
        if (p.cash < c) return 'Not enough cash';
        s.mort[a.sq] = false;
        transfer(s, seat, -1, c, 'unmortgage', ev);
        ev.push({ k: 'unmortgage', seat, sq: a.sq });
        return null;
      }
      case 'pay': {
        const d = s.debts[0];
        if (!d || d.seat !== seat) return 'You owe nothing';
        if (p.cash < d.amount) return `You need $${d.amount - p.cash} more: sell or mortgage something`;
        return null;      // (flow pays it)
      }
      case 'bankrupt': {
        if (!s.debts.some(d => d.seat === seat)) return 'You can only go bankrupt when you owe more than you can pay';
        bankrupt(s, seat, ev);
        return null;
      }
      case 'end':
        if (!myTurn || s.step !== 'end') return s.step === 'roll' && myTurn ? 'Roll first' : 'Not now';
        nextTurn(s, ev);
        return null;
      case 'offer': {
        if (!free) return 'Not during an auction';
        if (!int(a.to)) return 'Pick a player';
        if (s.offers.some(o => o.from === seat)) return 'You already have an offer waiting';
        const give = side(a.give), get = side(a.get);
        const why = offerProblem(s, seat, a.to, give, get);
        if (why) return why;
        const o = { id: s.offerId++, from: seat, to: a.to, give, get };
        s.offers.push(o);
        ev.push({ k: 'offer', id: o.id, from: seat, to: a.to });
        return null;
      }
      case 'accept': {
        if (!free) return 'Not during an auction';
        const o = s.offers.find(x => x.id === a.id);
        if (!o || o.to !== seat) return 'That offer is gone';
        const why = offerProblem(s, o.from, o.to, o.give, o.get);
        if (why) { dropOffers(s, x => x === o, ev); return `The offer no longer works: ${why}`; }
        s.offers = s.offers.filter(x => x !== o);
        doTrade(s, o, ev);
        return null;
      }
      case 'reject': {
        const o = s.offers.find(x => x.id === a.id);
        if (!o || o.to !== seat) return 'That offer is gone';
        s.offers = s.offers.filter(x => x !== o);
        ev.push({ k: 'reject', id: o.id, from: o.from, to: o.to });
        return null;
      }
      case 'cancel': {
        const o = s.offers.find(x => x.id === a.id);
        if (!o || o.from !== seat) return 'That offer is gone';
        dropOffers(s, x => x === o, ev);
        return null;
      }
    }
    return 'Not allowed';
  })();
  if (r) return no(r);
  flow(s, ev);
  s.ply++;
  return { ok: true, events: ev };
}

// the places once it's over: the winner, then whoever is still in by what they're worth, then the last to go out
export function standings(s) {
  const res = s.result || { winner: -1 };
  const stay = active(s).sort((a, b) => (b === res.winner) - (a === res.winner) || worth(s, b) - worth(s, a));
  const order = [...stay, ...s.outs.slice().reverse()];
  return order.map((seat, i) => ({ seat, place: i + 1, cash: s.p[seat].cash, worth: worth(s, seat), out: s.p[seat].out }));
}

// ---------- the bots ----------
// easy: buys at random, bids low, hardly builds · normal: buys most things and builds when it can · hard: values colour
// groups (completing its own, blocking others'), keeps a cash buffer for the rents it could land on, builds to 3 houses
// first, proposes and answers trades sensibly
const HEAT = [0.85, 0.95, 1.05, 1.25, 1.2, 1.05, 1.0, 1.05];     // how often each group is landed on (orange and red the most)
const hash = (a, b, c = 0) => { let h = (a * 374761393 + b * 668265263 + c * 2147483647) >>> 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
// the most rent this player could land on next time round (their cash buffer)
function danger(s, seat) {
  let m = 0;
  for (const q of PROPS) if (s.own[q] >= 0 && s.own[q] !== seat) m = Math.max(m, rentOf(s, q, 8));
  return m;
}
function buffer(s, seat, level) {
  if (level === 'easy') return 0;
  if (level === 'normal') return 60;
  return Math.max(150, Math.min(500, danger(s, seat) * 0.6));
}
// how much a set of holdings is worth to someone (own: an owner array, after or before a trade; cash: what they would
// have then — a hard bot also counts what it could build on a complete group with that cash)
function holding(own, s, seat, level, cash = s.p[seat].cash) {
  let v = 0;
  const k = level === 'hard' ? 1.6 : 1.0;
  for (const q of PROPS) if (own[q] === seat) v += s.mort[q] ? SQUARES[q].price * 0.55 : SQUARES[q].price;
  GROUPS.forEach((G, g) => {
    const n = G.sq.filter(q => own[q] === seat).length;
    const tot = G.sq.reduce((t, q) => t + SQUARES[q].price, 0);
    if (n === G.sq.length) v += tot * k * (level === 'hard' ? HEAT[g] : 1) + (level === 'hard' ? Math.min(Math.max(0, cash), G.house * 3 * n) * 0.8 : 0);
    else if (n === G.sq.length - 1 && n > 0) v += tot * (level === 'hard' ? 0.35 : level === 'normal' ? 0.2 : 0);
  });
  const st = STATIONS.filter(q => own[q] === seat).length;
  v += [0, 0, 60, 160, 320][st];
  if (UTILITIES.every(q => own[q] === seat)) v += 60;
  return v;
}
// what someone else holds in complete groups is a danger to me (a hard bot: more so when they have the cash to build)
function threat(own, s, seat, level, cash = null) {
  let v = 0;
  for (const i of active(s)) if (i !== seat) GROUPS.forEach((G) => {
    if (!G.sq.every(q => own[q] === i)) return;
    const c = cash && cash[i] != null ? cash[i] : s.p[i].cash;
    v += G.sq.reduce((t, q) => t + SQUARES[q].price, 0) + (level === 'hard' ? Math.min(Math.max(0, c), G.house * 3 * G.sq.length) * 0.6 : 0);
  });
  return v;
}
// what a trade is worth to `seat` (positive = good for them)
function tradeGain(s, o, seat, level) {
  const after = s.own.slice();
  for (const q of o.give.props) after[q] = o.to;
  for (const q of o.get.props) after[q] = o.from;
  const mine = seat === o.from, other = mine ? o.to : o.from;
  const cash = mine ? o.get.cash - o.give.cash : o.give.cash - o.get.cash;
  const cards = (mine ? o.get.cards - o.give.cards : o.give.cards - o.get.cards) * 30;
  const fees = (mine ? o.get.props : o.give.props).reduce((n, q) => n + (s.mort[q] ? feeOf(q) : 0), 0);
  const tk = level === 'hard' ? 1.1 : level === 'normal' ? 0.6 : 0.2;
  const myCash = s.p[seat].cash + cash - fees, cashAfter = s.p.map(p => p.cash);
  cashAfter[seat] = myCash; cashAfter[other] -= cash;
  return holding(after, s, seat, level, myCash) - holding(s.own, s, seat, level) + cash + cards - fees - tk * (threat(after, s, seat, level, cashAfter) - threat(s.own, s, seat, level));
}
// what a property is worth to someone, for buying and bidding
function propValue(s, sq, seat, level) {
  const after = s.own.slice(); after[sq] = seat;
  let v = holding(after, s, seat, level) - holding(s.own, s, seat, level);
  if (level === 'hard') {
    // keeping a group out of someone else's hands
    const g = groupOf(sq);
    if (g >= 0) for (const i of active(s)) if (i !== seat && GROUPS[g].sq.filter(q => s.own[q] === i).length === GROUPS[g].sq.length - 1) v += SQUARES[sq].price * 0.6;
  }
  return v;
}
// raise money for a debt: mortgage what matters least, then sell houses, then mortgage the rest. null = nothing left
function raise(s, seat) {
  const mine = PROPS.filter(q => s.own[q] === seat);
  const inGroup = (q) => { const g = groupOf(q); return g >= 0 && ownsGroup(s, seat, g); };
  const cheap = mine.filter(q => !s.mort[q] && !inGroup(q) && !mortgageProblem(s, seat, q)).sort((a, b) => SQUARES[a].price - SQUARES[b].price);
  if (cheap.length) return { k: 'mortgage', sq: cheap[0] };
  // sell the top building of the least valuable built group
  const built = mine.filter(q => s.bld[q] > 0).sort((a, b) => houseCost(a) - houseCost(b) || s.bld[b] - s.bld[a]);
  for (const q of built) if (!sellProblem(s, seat, q)) return { k: 'sell', sq: q };
  if (built.length) return { k: 'sellAll', g: groupOf(built[0]) };
  const rest = mine.filter(q => !mortgageProblem(s, seat, q)).sort((a, b) => SQUARES[a].price - SQUARES[b].price);
  if (rest.length) return { k: 'mortgage', sq: rest[0] };
  return null;
}
function buildChoice(s, seat, level, budget) {
  let best = null, bestScore = -1;
  GROUPS.forEach((G, g) => {
    if (!ownsGroup(s, seat, g) || G.sq.some(q => s.mort[q])) return;
    const low = Math.min(...G.sq.map(q => s.bld[q]));
    if (low >= 5) return;
    if (level === 'hard' && low >= 3 && GROUPS.some((H, h) => h !== g && ownsGroup(s, seat, h) && !H.sq.some(q => s.mort[q]) && Math.min(...H.sq.map(q => s.bld[q])) < 3)) return;
    if (G.house > budget) return;
    for (const q of G.sq) {
      if (buildProblem(s, seat, q)) continue;
      const Q = SQUARES[q], gain = (Q.rent[s.bld[q] + 1] - (s.bld[q] ? Q.rent[s.bld[q]] : Q.rent[0] * 2)) / G.house * (level === 'hard' ? HEAT[g] : 1);
      if (gain > bestScore) { bestScore = gain; best = q; }
    }
  });
  return best;
}
// the game has gone on a while and this bot has no complete group yet: it is more willing to deal
const staleFor = (s, seat) => s.turns > 25 * s.p.length && !GROUPS.some((G, g) => ownsGroup(s, seat, g));
// a trade a bot would like (normal: now and then, hard: every turn): a street of a group it has a share of (more so the
// last one it needs), a station when it has some, for cash or a swap that is fair to the other side too
function tradeIdea(s, seat, level) {
  const me = s.p[seat], mem = (s.mem[seat] = s.mem[seat] || { tried: {} });
  if (mem.turn === s.turns) return null;
  mem.turn = s.turns;
  if (level === 'normal' && hash(seat, s.turns, 11) > 0.35) return null;
  const buf = buffer(s, seat, level), n = s.p.length;
  let best = null, bestGain = level === 'hard' ? 40 : 80;
  const targets = [];
  const stale = staleFor(s, seat);
  GROUPS.forEach((G) => { const mine = G.sq.filter(q => s.own[q] === seat).length; if (mine && mine < G.sq.length && (level !== 'hard' || stale || mine === G.sq.length - 1)) for (const q of G.sq) if (s.own[q] >= 0 && s.own[q] !== seat) targets.push(q); });
  if (STATIONS.filter(q => s.own[q] === seat).length >= 2) for (const q of STATIONS) if (s.own[q] >= 0 && s.own[q] !== seat) targets.push(q);
  for (const q of targets) {
    const o = s.own[q];
    if (s.p[o].out || !tradeable(s, q)) continue;
    const key = `${o}:${q}`;
    if (mem.tried[key] != null && s.turns - mem.tried[key] < 8 * n) continue;
    const tries = [{ give: { cash: Math.round(SQUARES[q].price * 1.1 / 10) * 10, props: [], cards: 0 }, get: { cash: 0, props: [q], cards: 0 } }];
    for (const x of PROPS) if (s.own[x] === seat && x !== q && tradeable(s, x) && groupOf(x) !== groupOf(q)) tries.push({ give: { cash: 0, props: [x], cards: 0 }, get: { cash: 0, props: [q], cards: 0 } });
    const theirs = s.mem.lv && s.mem.lv[o] ? s.mem.lv[o] : 'normal';
    const need = theirs === 'hard' ? 35 : 20;      // (what they want to gain before they say yes)
    for (const t of tries) {
      // just enough cash on top that it is worth it to them, if I can spare it
      const base = { from: seat, to: o, give: { ...t.give }, get: t.get };
      const g0 = tradeGain(s, base, o, theirs);
      const extra = g0 >= need ? 0 : Math.ceil((need - g0) / 10) * 10;
      const give = { ...t.give, cash: t.give.cash + extra };
      if (me.cash - give.cash < (level === 'hard' ? Math.max(200, buf) : buf * 0.6)) continue;
      const o2 = { from: seat, to: o, give, get: t.get };
      if (offerProblem(s, seat, o, give, t.get)) continue;
      if (tradeGain(s, o2, o, theirs) <= need - 5) continue;
      // (a hard bot also weighs what the other side gets out of it: no deal that helps them more than it helps me)
      const g = tradeGain(s, o2, seat, level) - (level === 'hard' ? (stale ? 0.4 : 0.8) * tradeGain(s, o2, o, 'hard') : 0);
      if (g > bestGain) { bestGain = g; best = { k: 'offer', to: o, give, get: t.get, key }; }
    }
  }
  if (!best) return null;
  mem.tried[best.key] = s.turns;
  delete best.key;
  return best;
}
export function bot(s, seat, level = 'normal', rng = Math.random) {
  if (s.result) return null;
  const p = s.p[seat];
  if (!p || p.out) return null;
  (s.mem.lv = s.mem.lv || {})[seat] = level;
  // 1 in debt: raise the money, pay, or give up
  const d = s.debts[0];
  if (d && d.seat === seat && !s.auction) {
    if (p.cash >= d.amount) return { k: 'pay' };
    if (liquid(s, seat) < d.amount) return { k: 'bankrupt' };
    return raise(s, seat) || { k: 'bankrupt' };
  }
  // 2 an auction
  const A = s.auction;
  if (A) {
    if (A.out[seat] || A.high === seat) return null;
    const price = SQUARES[A.sq].price;
    let max;
    if (level === 'easy') max = Math.min(p.cash, price * (0.35 + 0.55 * hash(seat, A.sq, s.turns)));
    else if (level === 'normal') max = Math.min(p.cash - 40, Math.max(propValue(s, A.sq, seat, 'normal'), price * 0.8) * (0.9 + 0.2 * hash(seat, A.sq, s.turns)));
    else max = Math.min(p.cash - buffer(s, seat, 'hard') * 0.4, propValue(s, A.sq, seat, 'hard') * 1.05);
    const step = A.bid < 100 ? 10 : A.bid < 400 ? 20 : 50;
    const next = Math.max(A.bid + step, level === 'easy' ? 10 : Math.round(price * 0.3 / 10) * 10);
    if (next <= max && next <= p.cash) return { k: 'bid', amount: next };
    return { k: 'pass' };
  }
  // 3 offers to me
  const o = s.offers.find(x => x.to === seat);
  if (o) {
    const g = tradeGain(s, o, seat, level === 'easy' ? 'normal' : level) - (level === 'hard' ? (staleFor(s, seat) ? 0.4 : 1.0) * tradeGain(s, o, o.from, 'hard') : 0);
    const yes = level === 'easy' ? g > 40 && hash(seat, o.id) < 0.5 : level === 'normal' ? g > 0 : g > 25;
    return { k: yes ? 'accept' : 'reject', id: o.id };
  }
  if (s.debts.length || s.turn !== seat || s.step === 'next') return null;
  const buf = buffer(s, seat, level);
  // 4 my turn: buying
  if (s.step === 'buy') {
    const q = s.buy, price = SQUARES[q].price, val = propValue(s, q, seat, level);
    let want;
    if (level === 'easy') want = p.cash >= price && hash(seat, q, s.turns) < 0.55;
    else if (level === 'normal') want = p.cash - price >= 50 || (p.cash >= price && val > price * 1.3);
    else want = p.cash - price >= Math.min(buf * 0.5, 60) || (val > price * 1.6 && p.cash >= price);
    if (want && p.cash >= price) return { k: 'buy' };
    // hard: mortgage odd properties to buy one that completes a group
    if (level === 'hard' && val > price * 2 && liquid(s, seat) - price > buf * 0.3) {
      const m = PROPS.filter(x => s.own[x] === seat && !mortgageProblem(s, seat, x) && !(groupOf(x) >= 0 && GROUPS[groupOf(x)].sq.filter(y => s.own[y] === seat).length >= GROUPS[groupOf(x)].sq.length - 1)).sort((a, b) => SQUARES[a].price - SQUARES[b].price);
      if (m.length) return { k: 'mortgage', sq: m[0] };
    }
    return { k: 'decline' };
  }
  // 5 my turn, before rolling / before ending: look after my properties
  if (level !== 'easy' || hash(seat, s.turns, 7) < 0.3) {
    // pay off mortgages in groups I hold (so I can build), then others when rich
    const mortg = PROPS.filter(q => s.own[q] === seat && s.mort[q]).sort((a, b) => {
      const ga = groupOf(a), gb = groupOf(b);
      return (gb >= 0 && ownsGroup(s, seat, gb)) - (ga >= 0 && ownsGroup(s, seat, ga)) || unmortgageCost(a) - unmortgageCost(b);
    });
    for (const q of mortg) {
      const g = groupOf(q), key = g >= 0 && ownsGroup(s, seat, g);
      if (p.cash - unmortgageCost(q) >= buf * (key ? 1 : 2.5) + 50) return { k: 'unmortgage', sq: q };
    }
    // (hard: the first three houses on a group pay back best, so it builds those with only a small reserve)
    const early = level === 'hard' && GROUPS.some((G, g) => ownsGroup(s, seat, g) && !G.sq.some(q => s.mort[q]) && Math.min(...G.sq.map(q => s.bld[q])) < 3);
    const b = buildChoice(s, seat, level, p.cash - (early ? Math.min(buf, 60) : buf));
    if (b !== null) return { k: 'build', sq: b };
  }
  if (level !== 'easy' && s.step === 'roll' && !s.offers.some(x => x.from === seat)) {
    const t = tradeIdea(s, seat, level);
    if (t) return t;
  }
  if (s.step === 'roll') {
    if (p.jail) {
      // early on, get out and buy things; later, sit in jail and let the others land on my streets
      const unowned = PROPS.filter(q => s.own[q] < 0).length;
      const stay = level === 'hard' ? unowned < 6 && danger(s, seat) > 300 : level === 'normal' ? unowned < 4 : hash(seat, s.turns, 3) < 0.5;
      if (!stay && p.gf + p.gc > 0) return { k: 'jailcard' };
      if (!stay && p.cash >= ES.jailFee + buf) return { k: 'jailpay' };
    }
    return { k: 'roll' };
  }
  if (s.step === 'end') return { k: 'end' };
  return null;
}
// a turn timer ran out (or nobody is there to play it): what is done for them, one intent at a time
export function autoAct(s, seat) {
  if (s.result || !s.p[seat] || s.p[seat].out) return null;
  const d = s.debts[0];
  if (d && d.seat === seat) {
    if (s.p[seat].cash >= d.amount) return { k: 'pay' };
    if (liquid(s, seat) < d.amount) return { k: 'bankrupt' };
    return raise(s, seat) || { k: 'bankrupt' };
  }
  if (s.auction) return !s.auction.out[seat] && s.auction.high !== seat ? { k: 'pass' } : null;
  if (s.turn !== seat) return null;
  if (s.step === 'roll') return { k: 'roll' };
  if (s.step === 'buy') return { k: 'decline' };
  if (s.step === 'end') return { k: 'end' };
  return null;
}

export const ESTATES = { init, view, act, current, result, plies, timeUp, auctionTimeout, autoAct, leave, standings, bot, worth };
