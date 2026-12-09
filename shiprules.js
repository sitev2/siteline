// Board Games: Battleship rules (no three.js: host, home server, checks). Two seats, a 10 x 10 sea each, a fleet of
// five ships (our own names: Flagship 5, Frigate 4, Corvette 3, Gunboat 3, Patrol boat 2). First each player puts
// their fleet down by hand on their own screen and sends it with Ready ({ fleet: [[x, y, d] × 5] }, d 0 = along x,
// 1 = along y; { unready: 1 } takes it back while the other is not ready yet). Once both are ready, seat 0 fires
// first, one shot a turn ({ c: cell 0…99 }, cell = y * 10 + x). A hit does not give another shot. Sinking the whole
// fleet wins. view() never shows a seat the other's ships (only the ones already sunk) until the game is over;
// watchers see the shots and the sunk ships, not the fleets.
export const SHIPS = [['Flagship', 5], ['Frigate', 4], ['Corvette', 3], ['Gunboat', 3], ['Patrol boat', 2]];
export const N = 10;
export const cellsOf = (x, y, d, len) => { const out = []; for (let i = 0; i < len; i++) out.push(d ? (y + i) * N + x : y * N + x + i); return out; };

// why a fleet can't be used (null = it is fine)
export function fleetProblem(fleet) {
  if (!Array.isArray(fleet) || fleet.length !== SHIPS.length) return 'Put all five ships down';
  const used = new Set();
  for (let i = 0; i < SHIPS.length; i++) {
    const f = fleet[i];
    if (!Array.isArray(f) || f.length < 3) return 'Put all five ships down';
    const [x, y, d] = f.map(Number), len = SHIPS[i][1];
    if (![x, y].every(Number.isInteger) || (d !== 0 && d !== 1)) return 'That is not a ship';
    if (x < 0 || y < 0 || (d ? y + len : x + len) > N || (d ? x : y) >= N) return 'A ship is off the sea';
    for (const c of cellsOf(x, y, d, len)) { if (used.has(c)) return 'Two ships overlap'; used.add(c); }
  }
  return null;
}
// a random fleet that fits (bots, the Randomise button)
export function randomFleet(rng = Math.random) {
  for (;;) {
    const used = new Set(), fleet = [];
    let ok = true;
    for (const [, len] of SHIPS) {
      let placed = false;
      for (let t = 0; t < 200 && !placed; t++) {
        const d = rng() < 0.5 ? 0 : 1, x = Math.floor(rng() * (d ? N : N - len + 1)), y = Math.floor(rng() * (d ? N - len + 1 : N));
        const cells = cellsOf(x, y, d, len);
        if (cells.some(c => used.has(c))) continue;
        for (const c of cells) used.add(c);
        fleet.push([x, y, d]); placed = true;
      }
      if (!placed) { ok = false; break; }
    }
    if (ok) return fleet;
  }
}

export function newShips() {
  return { game: 'ships', ph: 'place', fleets: [null, null], ready: [false, false], shots: [[], []], turn: 0, moves: 0, last: null, result: null };
}
// the ship of `seat`'s fleet at cell c (index or -1)
function shipAt(s, seat, c) {
  const f = s.fleets[seat];
  if (!f) return -1;
  for (let i = 0; i < f.length; i++) if (cellsOf(f[i][0], f[i][1], f[i][2], SHIPS[i][1]).includes(c)) return i;
  return -1;
}
// is ship i of `seat` sunk? (every cell hit by the other seat)
function sunk(s, seat, i) {
  const f = s.fleets[seat][i], hits = new Set(s.shots[1 - seat].filter(t => t.hit).map(t => t.c));
  return cellsOf(f[0], f[1], f[2], SHIPS[i][1]).every(c => hits.has(c));
}
export function sunkList(s, seat) { return s.fleets[seat] ? SHIPS.map((_, i) => sunk(s, seat, i)) : SHIPS.map(() => false); }

export const SHIPS_RULES = {
  id: 'ships', name: 'Battleship', seats: [2, 2],
  init() { return newShips(); },
  // seat sees its own fleet; of the other's only the sunk ships (all of them once it is over)
  view(s, seat) {
    const fleets = [0, 1].map(o => {
      const f = s.fleets[o];
      if (!f) return null;
      if (o === seat || s.result) return f.map(a => a.slice());
      const sk = sunkList(s, o);
      return f.map((a, i) => (sk[i] ? a.slice() : null));
    });
    return { game: 'ships', ph: s.ph, ready: s.ready.slice(), turn: s.turn, moves: s.moves, last: s.last, result: s.result, shots: s.shots.map(l => l.map(t => ({ ...t }))), fleets, sunk: [sunkList(s, 0), sunkList(s, 1)] };
  },
  current(s) { if (s.result) return []; if (s.ph === 'place') return [0, 1].filter(i => !s.ready[i]); return [s.turn]; },
  result(s) { return s.result; },
  plies(s) { return s.moves; },
  act(s, seat, a) {
    if (s.result) return { ok: false, error: 'The game is over' };
    a = a || {};
    if (s.ph === 'place') {
      if (a.unready) {
        if (!s.ready[seat]) return { ok: false, error: 'You are not ready yet' };
        s.ready[seat] = false; s.fleets[seat] = null;
        return { ok: true, events: [{ k: 'unready', seat }] };
      }
      if (s.ready[seat]) return { ok: false, error: 'Waiting for the other fleet' };
      const why = fleetProblem(a.fleet);
      if (why) return { ok: false, error: why };
      s.fleets[seat] = a.fleet.map(f => [Number(f[0]), Number(f[1]), Number(f[2])]);
      s.ready[seat] = true;
      const ev = [{ k: 'ready', seat }];
      if (s.ready[0] && s.ready[1]) { s.ph = 'fire'; s.turn = 0; ev.push({ k: 'battle' }); }
      return { ok: true, events: ev };
    }
    if (seat !== s.turn) return { ok: false, error: 'Not your turn' };
    const c = Number(a.c);
    if (!Number.isInteger(c) || c < 0 || c >= N * N) return { ok: false, error: 'Pick a square on their sea' };
    if (s.shots[seat].some(t => t.c === c)) return { ok: false, error: 'You already fired there' };
    const other = 1 - seat, i = shipAt(s, other, c);
    const shot = { c, hit: i >= 0 };
    s.shots[seat].push(shot);
    s.moves++;
    s.last = { by: seat, c };
    const ev = { k: 'shot', by: seat, c, hit: shot.hit ? 1 : 0, sunk: -1 };
    if (i >= 0 && sunk(s, other, i)) { ev.sunk = i; ev.name = SHIPS[i][0]; ev.ship = s.fleets[other][i].slice(); shot.sunk = i; }
    if (sunkList(s, other).every(Boolean)) s.result = { winner: seat, reason: 'fleet' };
    else s.turn = other;
    return { ok: true, events: [ev] };
  },
  timeout(s, seat) { s.result = { winner: 1 - seat, reason: 'time' }; return s.result; },
  bot(s, seat, level, rng = Math.random) {
    if (s.ph === 'place') return { fleet: randomFleet(rng) };
    return { c: shipsBot(s, seat, level, rng) };
  },
};

// ---------- the bots' aim ----------
// what `seat` knows of the other's sea: 0 unknown, 1 miss, 2 hit (ship not sunk yet), 3 a sunk ship
function knowledge(s, seat) {
  const k = new Int8Array(N * N);
  for (const t of s.shots[seat]) k[t.c] = t.hit ? 2 : 1;
  const sk = sunkList(s, 1 - seat), f = s.fleets[1 - seat];
  for (let i = 0; i < SHIPS.length; i++) if (sk[i]) for (const c of cellsOf(f[i][0], f[i][1], f[i][2], SHIPS[i][1])) k[c] = 3;
  return { k, left: SHIPS.map((x, i) => (sk[i] ? 0 : x[1])).filter(Boolean) };
}
const nb = (c) => { const x = c % N, y = (c / N) | 0, o = []; if (x > 0) o.push(c - 1); if (x < N - 1) o.push(c + 1); if (y > 0) o.push(c - N); if (y < N - 1) o.push(c + N); return o; };
const pick = (list, rng) => list[Math.floor(rng() * list.length)];

export function shipsBot(s, seat, level, rng = Math.random) {
  const { k, left } = knowledge(s, seat);
  const open = []; for (let c = 0; c < N * N; c++) if (!k[c]) open.push(c);
  if (!open.length) return 0;
  if (level === 'easy') return pick(open, rng);
  const hits = []; for (let c = 0; c < N * N; c++) if (k[c] === 2) hits.push(c);
  if (level === 'normal') {
    // target: finish a ship that was hit (along the line when two hits line up), else hunt on a checkerboard
    if (hits.length) {
      const line = [];
      for (const h of hits) for (const [dx, dy] of [[1, 0], [0, 1]]) {
        const x = h % N, y = (h / N) | 0;
        const nx = x + dx, ny = y + dy;
        if (nx < N && ny < N && k[ny * N + nx] === 2) {
          // walk both ways along the line to the first open cell
          for (const sgn of [1, -1]) {
            let cx = x, cy = y;
            while (cx >= 0 && cy >= 0 && cx < N && cy < N && k[cy * N + cx] === 2) { cx += dx * sgn; cy += dy * sgn; }
            if (cx >= 0 && cy >= 0 && cx < N && cy < N && !k[cy * N + cx]) line.push(cy * N + cx);
          }
        }
      }
      if (line.length) return pick(line, rng);
      const around = [...new Set(hits.flatMap(nb))].filter(c => !k[c]);
      if (around.length) return pick(around, rng);
    }
    const min = Math.min(...left);
    const par = open.filter(c => ((c % N) + ((c / N) | 0)) % Math.max(2, min) === 0);
    return pick(par.length ? par : open, rng);
  }
  // hard: how many ways each cell could hold a ship still afloat; ways through a hit count far more
  const score = new Float64Array(N * N);
  for (const len of left) for (let d = 0; d < 2; d++) for (let y = 0; y < (d ? N - len + 1 : N); y++) for (let x = 0; x < (d ? N : N - len + 1); x++) {
    const cells = cellsOf(x, y, d, len);
    let bad = false, through = 0;
    for (const c of cells) { if (k[c] === 1 || k[c] === 3) { bad = true; break; } if (k[c] === 2) through++; }
    if (bad) continue;
    const w = through ? 40 * through : 1;
    for (const c of cells) if (!k[c]) score[c] += w;
  }
  let best = -1, list = [];
  for (const c of open) { const v = score[c] + rng() * 0.01; if (v > best + 1e-9) { best = v; list = [c]; } }
  return list.length ? list[0] : pick(open, rng);
}
