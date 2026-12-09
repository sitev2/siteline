// Board Games: the host side (no three.js). Runs in the host's browser and on the home server (server.js imports it).
// Made in Server.startBoardGames(cfg); Server.tick hands it the clock (tick), Server.receive every bg… message (msg).
// It seats the players, owns the game's state, checks every intent against the rules file of that game
// (chessrules.js, checkrules.js, c4rules.js, …), runs the clocks / move timers on real time, plays the bots, and sends
// each player their OWN view of the state (Battleship's fleets stay secret).
//
// Every rules file exposes the same small interface:
//   init(seats, opts, rng) → state · view(state, seat) (seat −1 = a watcher) · act(state, seat, intent) → { ok, error, events }
//   current(state) → the seats that may act now · result(state) → null | { winner: seat | −1 (draw), reason }
//   bot(state, seat, level, rng) → one intent · timeout(state, seat) (a clock ran out) · plies(state)
//   optional: timeoutMove(state, seat, rng) (a move / turn timer ran out: what is done for them), resign(state, seat),
//   leave(state, seat), standings(state), botDraw(state, seat) (does a bot accept a draw offer?)
//
// Messages in:  bgReady · bgAct { a: intent } · bgSync · bgSay { i } · bgResign · bgDraw { k: 'offer' | 'yes' | 'no' }
// Messages out: bg { n, s } (s = that player's view, below) · bgfx { n, ev } (just before the state it belongs to:
//               animations and sounds) · bgt { c, run, left } (clocks, once a second) · bgEv { k: say | left | back | … }
//               · bgNo { text } (an intent was refused, in plain words)

import { CHESS } from './chessrules.js';
import { CHECKERS } from './checkrules.js';
import { C4 } from './c4rules.js';
import { SHIPS_RULES } from './shiprules.js';

// the games: rules, seats (min, max), which options apply
export const BG_GAMES = {
  chess: { rules: CHESS, name: 'Chess', seats: [2, 2], clock: true, draw: true, colors: ['#ece4d0', '#2b2a2e'], sides: ['White', 'Black'] },
  check: { rules: CHECKERS, name: 'Checkers', seats: [2, 2], clock: true, draw: true, colors: ['#c8302c', '#ece4d0'], sides: ['Red', 'White'] },
  c4: { rules: C4, name: 'Connect 4', seats: [2, 2], move: true, colors: ['#d8342c', '#f2c230'], sides: ['Red', 'Yellow'] },
  ships: { rules: SHIPS_RULES, name: 'Battleship', seats: [2, 2], colors: ['#4a8fd8', '#d86a3a'], sides: ['Blue fleet', 'Orange fleet'] },
};
export const BG_IDS = Object.keys(BG_GAMES);
export const addBgGame = (id, def) => { BG_GAMES[id] = def; if (!BG_IDS.includes(id)) BG_IDS.push(id); };
export const bgReady = (id) => !!BG_GAMES[id];
// quick messages (buttons)
export const BG_SAYS = ['Good game', 'Nice move', 'Your turn?', 'One more?', 'Hurry up', 'Good luck', 'Oops', 'Well played'];
export const BG = {
  wait: 12,           // s: at most this long for everyone's screen to load
  grace: 30,          // s a player who left mid-game has to come back before their seat is lost
  sayGap: 1.2,        // s between quick messages
  acts: 10,           // intents a second at most
  clocks: [0, 300, 600],      // chess / checkers: none, 5 or 10 minutes a side
  moves: [0, 20],             // Connect 4: s per move
  turns: [0, 60],             // Estates: s per turn
  over: 1.8,          // s between the last move and the results (so it is seen)
};
const BOT_NAMES = ['BOT Ada', 'BOT Rook', 'BOT Pip', 'BOT Moss'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class BoardHost {
  // opts: { game, practice, level, bots (Practice: bot seats, Estates 1–3), clock, move, turn, color: 'random' | 'host', rng }
  constructor(server, opts = {}) {
    this.S = server;
    this.game = BG_GAMES[opts.game] ? opts.game : 'chess';
    this.G = BG_GAMES[this.game]; this.R = this.G.rules;
    this.practice = !!opts.practice;
    this.level = ['easy', 'normal', 'hard'].includes(opts.level) ? opts.level : 'normal';
    this.rng = opts.rng || Math.random;
    this.realAt = this.realNow();
    const [lo, hi] = this.G.seats;
    const humans = server.humans();
    this.seats = [];
    if (this.practice) {
      const me = humans.find(p => p.id === server.ownerId) || humans[0];
      if (me) this.seats.push(this.seatFor(me));
      const want = clamp(1 + (opts.bots | 0 || 1), lo, hi);
      for (const p of humans) if (p !== me && this.seats.length < want) this.seats.push(this.seatFor(p));
      while (this.seats.length < want) this.seats.push({ id: `bgbot${this.seats.length}`, name: BOT_NAMES[this.seats.length % BOT_NAMES.length], bot: true, gone: false, ready: true });
    } else {
      for (const p of humans.slice(0, hi)) this.seats.push(this.seatFor(p));
      // chess / checkers / Connect 4: who plays first is random, unless the host keeps the first seat
      if (opts.color !== 'host' && this.seats.length === 2 && this.rng() < 0.5) this.seats.reverse();
    }
    this.opts = {
      clock: this.G.clock && BG.clocks.includes(opts.clock) ? opts.clock : 0,
      move: this.G.move && BG.moves.includes(opts.move) ? opts.move : 0,
      turn: this.G.turn && BG.turns.includes(opts.turn) ? opts.turn : 0,
    };
    this.state = this.R.init(this.seats.length, this.opts, this.rng);
    this.ph = 'wait';
    this.waitUntil = this.realNow() + BG.wait;
    this.n = 1;
    this.clock = this.opts.clock ? this.seats.map(() => this.opts.clock * 1000) : null;
    this.clockAt = 0;
    this.deadline = 0; this.deadSeat = -1; this.deadPly = -1;
    this.offer = null; this.lastOffer = this.seats.map(() => -999);
    this.botAt = new Map();
    this.tickT = 0;
    this.overAt = 0;
  }
  seatFor(p) { return { id: p.id, name: p.name, bot: false, gone: false, ready: p.id === this.S.localId }; }
  realNow() { return performance.now() / 1000; }
  seatOf(id) { return this.seats.findIndex(s => s.id === id && !s.gone); }
  humanSeats() { return this.seats.filter(s => !s.bot); }
  hasBots() { return this.seats.some(s => s.bot); }

  // ---------- what each player sees ----------
  stateFor(id) {
    const seat = this.seatOf(id), now = this.realNow();
    return {
      g: this.game, ph: this.ph, n: this.n, me: seat, practice: this.practice, level: this.level, opts: this.opts,
      seats: this.seats.map(s => ({ id: s.id, name: s.name, bot: s.bot, gone: s.gone })),
      v: this.R.view(this.state, seat),
      clock: this.clock ? this.clockNow().map(Math.round) : null, run: this.runSeat(),
      left: this.deadline ? Math.max(0, Math.round((this.deadline - now) * 1000)) : -1, dseat: this.deadline ? this.deadSeat : -1,
      offer: this.offer ? this.offer.from : -1,
      result: this.R.result(this.state),
    };
  }
  sendState(fx = null) {
    this.n++;
    for (const p of this.S.humans()) {
      if (fx && fx.length) for (const ev of fx) this.S.send(p.id, { t: 'bgfx', n: this.n, ...ev });
      this.S.send(p.id, { t: 'bg', n: this.n, s: this.stateFor(p.id) });
    }
  }
  ev(e, except = null) { for (const p of this.S.humans()) if (p.id !== except) this.S.send(p.id, { t: 'bgEv', ...e }); }

  // ---------- clocks ----------
  runSeat() { if (this.ph !== 'play' || this.R.result(this.state)) return -1; const c = this.R.current(this.state); return c.length === 1 ? c[0] : -1; }
  clockNow() {
    if (!this.clock) return null;
    const out = this.clock.slice(), r = this.runSeat();
    if (r >= 0 && this.clockAt) out[r] = Math.max(0, out[r] - (this.realNow() - this.clockAt) * 1000);
    return out;
  }
  settleClock() { if (this.clock) { this.clock = this.clockNow(); this.clockAt = this.realNow(); } }
  // the move / turn timer starts again whenever it is someone else's go (or a new move)
  armTimer() {
    const secs = this.opts.move || this.opts.turn;
    if (!secs || this.ph !== 'play' || this.R.result(this.state)) { this.deadline = 0; return; }
    const c = this.R.current(this.state), seat = c.length ? c[0] : -1, ply = this.R.plies(this.state);
    if (seat !== this.deadSeat || ply !== this.deadPly) { this.deadSeat = seat; this.deadPly = ply; this.deadline = seat >= 0 ? this.realNow() + secs : 0; }
  }

  // ---------- the flow ----------
  begin() {
    if (this.ph !== 'wait') return;
    this.ph = 'play';
    this.clockAt = this.realNow();
    this.armTimer();
    this.ev({ k: 'go' });
    this.sendState();
  }
  // apply one intent for a seat (people, bots and timers all come through here)
  apply(seat, a) {
    if (this.ph !== 'play') return { ok: false, error: 'Not yet' };
    this.settleClock();
    const r = this.R.act(this.state, seat, a);
    if (!r.ok) return r;
    if (this.offer) this.offer = null;
    for (const k of [...this.botAt.keys()]) if (!this.R.current(this.state).includes(k)) this.botAt.delete(k);
    this.armTimer();
    this.sendState(r.events || []);
    this.checkOver();
    return r;
  }
  checkOver() {
    const res = this.R.result(this.state);
    if (!res || this.ph === 'over') return;
    this.ph = 'over';
    this.deadline = 0;
    this.settleClock();
    this.sendState();
    this.overAt = this.realNow() + BG.over;
  }
  // the results for the over screen
  overMsg() {
    const res = this.R.result(this.state) || { winner: -1, reason: 'draw' };
    const winSeat = res.winner >= 0 ? this.seats[res.winner] : null;
    const standings = this.R.standings ? this.R.standings(this.state).map(r => ({ ...r, id: this.seats[r.seat].id, name: this.seats[r.seat].name, bot: this.seats[r.seat].bot }))
      : this.seats.map((s, i) => ({ seat: i, id: s.id, name: s.name, bot: s.bot, place: res.winner < 0 ? 1 : i === res.winner ? 1 : 2 }));
    return {
      game: this.game, winner: winSeat ? winSeat.id : null, winnerName: winSeat ? winSeat.name : '', winSeat: res.winner, reason: res.reason,
      draw: res.winner < 0, standings, moves: this.R.plies(this.state), seats: this.seats.map(s => s.id),
      online: !this.practice && !this.hasBots(),
    };
  }
  end(seat, reason) {
    // a 2-player game ends for the other seat; games with more seats use the rules' own resign / leave
    if (this.R.result(this.state)) return;
    if (this.seats.length === 2) this.state.result = { winner: 1 - seat, reason };
    else if (reason === 'resign' && this.R.resign) this.R.resign(this.state, seat);
    else if (this.R.leave) this.R.leave(this.state, seat);
    this.settleClock();
    this.sendState([{ k: reason, seat }]);
    this.checkOver();
  }

  tick() {
    const now = this.realNow();
    if (this.ph === 'wait') {
      if (now >= this.waitUntil || this.seats.every(s => s.bot || s.ready || s.gone)) this.begin();
      return;
    }
    if (this.ph === 'over') {
      if (this.overAt && now >= this.overAt) { this.overAt = 0; this.S.bgOver(this.overMsg()); }
      return;
    }
    // somebody left and did not come back in time
    for (let i = 0; i < this.seats.length; i++) {
      const s = this.seats[i];
      if (s.gone && now - s.goneAt > BG.grace) { s.goneAt = Infinity; this.end(i, 'left'); if (this.ph !== 'play') return; }
    }
    // the clocks: a flag falls
    if (this.clock) {
      const c = this.clockNow(), r = this.runSeat();
      if (r >= 0 && c[r] <= 0) { this.settleClock(); this.clock[r] = 0; this.R.timeout(this.state, r); this.sendState([{ k: 'flag', seat: r }]); this.checkOver(); return; }
    }
    // a move / turn timer ran out: the rules do something for them (a random disc, end the turn…)
    if (this.deadline && now >= this.deadline) {
      const seat = this.deadSeat;
      this.deadline = 0;
      const a = this.R.timeoutMove ? this.R.timeoutMove(this.state, seat, this.rng) : null;
      if (a && this.apply(seat, a).ok) this.ev({ k: 'timeout', seat });
      else { this.R.timeout(this.state, seat); this.sendState([{ k: 'flag', seat }]); this.checkOver(); }
      return;
    }
    // the bots: a short think, then one intent
    for (const seat of this.R.current(this.state)) {
      const s = this.seats[seat];
      if (!s || !s.bot) continue;
      if (!this.botAt.has(seat)) { this.botAt.set(seat, now + this.botDelay()); continue; }
      if (now < this.botAt.get(seat)) continue;
      this.botAt.delete(seat);
      let a = this.R.bot(this.state, seat, this.level, this.rng), r = a ? this.apply(seat, a) : { ok: false };
      if (!r.ok) { a = this.R.bot(this.state, seat, 'easy', this.rng); r = a ? this.apply(seat, a) : { ok: false }; }
      if (!r.ok) this.end(seat, 'resign');
      return;
    }
    // a draw offered to a bot: it answers after a moment
    if (this.offer && this.seats[1 - this.offer.from] && this.seats[1 - this.offer.from].bot && now >= this.offer.at + 1.2) {
      const bot = 1 - this.offer.from, yes = this.R.botDraw ? this.R.botDraw(this.state, bot) : false;
      this.answerDraw(bot, yes);
    }
    this.tickT -= 1 / 20;
    if (this.tickT <= 0 && (this.clock || this.deadline)) {
      this.tickT = 1;
      const msg = { t: 'bgt', c: this.clock ? this.clockNow().map(Math.round) : null, run: this.runSeat(), left: this.deadline ? Math.max(0, Math.round((this.deadline - now) * 1000)) : -1, dseat: this.deadline ? this.deadSeat : -1 };
      for (const p of this.S.humans()) this.S.send(p.id, msg);
    }
  }
  botDelay() {
    const r = this.rng();
    if (this.game === 'check' && this.state.jumping >= 0) return 0.45;
    return this.game === 'estates' ? 0.8 + r * 1.2 : this.game === 'c4' ? 0.6 + r * 0.8 : 0.6 + r * 1.0;
  }

  // ---------- messages ----------
  msg(p, m) {
    const seat = this.seatOf(p.id), now = this.realNow();
    switch (m.t) {
      case 'bgReady': { const s = this.seats[seat]; if (s) s.ready = true; return; }
      case 'bgSync': this.S.send(p.id, { t: 'bg', n: this.n, s: this.stateFor(p.id) }); return;
      case 'bgSay': {
        if (!Number.isInteger(m.i) || !BG_SAYS[m.i] || now - (p.bgSayAt || 0) < BG.sayGap) return;
        p.bgSayAt = now;
        this.ev({ k: 'say', id: p.id, name: p.name, i: m.i, seat });
        return;
      }
      case 'bgAct': {
        if (seat < 0) { this.S.send(p.id, { t: 'bgNo', text: 'You are watching this game' }); return; }
        p.bgActs = (p.bgActs || []).filter(t => now - t < 1);
        if (p.bgActs.length >= BG.acts) return;
        p.bgActs.push(now);
        if (this.ph !== 'play') { this.S.send(p.id, { t: 'bgNo', text: this.ph === 'wait' ? 'The game is about to start' : 'The game is over' }); return; }
        const r = this.apply(seat, m.a && typeof m.a === 'object' ? m.a : {});
        if (!r.ok) this.S.send(p.id, { t: 'bgNo', text: r.error || 'Not allowed', n: this.n });
        return;
      }
      case 'bgResign': if (seat >= 0 && this.ph === 'play') this.end(seat, 'resign'); return;
      case 'bgDraw': {
        if (seat < 0 || this.ph !== 'play' || !this.G.draw) return;
        if (m.k === 'offer') {
          const ply = this.R.plies(this.state);
          if (this.offer) return;
          if (ply - this.lastOffer[seat] < 20) { this.S.send(p.id, { t: 'bgNo', text: 'One draw offer every 10 moves' }); return; }
          this.lastOffer[seat] = ply;
          this.offer = { from: seat, at: now };
          this.sendState([{ k: 'offer', seat }]);
        } else if (this.offer && this.offer.from !== seat) this.answerDraw(seat, m.k === 'yes');
        return;
      }
    }
  }
  answerDraw(seat, yes) {
    if (!this.offer) return;
    this.offer = null;
    if (yes) { this.state.result = { winner: -1, reason: 'agreed' }; this.settleClock(); this.sendState([{ k: 'agreed' }]); this.checkOver(); }
    else this.sendState([{ k: 'declined', seat }]);
  }

  // ---------- people coming and going ----------
  // → 'back' (their seat again), 'seat' (a bot's seat in Practice), 'watch'
  join(p) {
    const name = p.name.toLowerCase();
    const i = this.seats.findIndex(s => s.gone && !s.bot && s.name.toLowerCase() === name && s.goneAt !== Infinity);
    if (i >= 0 && this.ph !== 'over') {
      Object.assign(this.seats[i], { id: p.id, gone: false, ready: true });
      this.ev({ k: 'back', name: p.name, seat: i }, p.id);
      this.sendState();
      return 'back';
    }
    const b = this.practice && this.ph !== 'over' ? this.seats.findIndex(s => s.bot) : -1;
    if (b >= 0) {
      this.botAt.delete(b);
      Object.assign(this.seats[b], { id: p.id, name: p.name, bot: false, gone: false, ready: true, friend: true });
      this.ev({ k: 'took', name: p.name, seat: b }, p.id);
      this.sendState();
      return 'seat';
    }
    this.sendState();
    return 'watch';
  }
  leave(p) {
    const i = this.seatOf(p.id);
    if (i < 0) { this.sendState(); return; }
    const s = this.seats[i];
    if (this.ph === 'over' || this.R.result(this.state)) { s.gone = true; s.goneAt = Infinity; return; }
    // Practice: a friend who leaves gives the seat back to a bot
    if (this.practice && s.friend) {
      Object.assign(s, { id: `bgbot${i}`, name: BOT_NAMES[i % BOT_NAMES.length], bot: true, gone: false, ready: true, friend: false });
      this.sendState();
      return;
    }
    Object.assign(s, { gone: true, goneAt: this.realNow() });
    if (this.offer) this.offer = null;
    this.ev({ k: 'left', name: s.name, seat: i, wait: BG.grace });
    // nobody left to play against: it ends now
    if (this.ph === 'wait') { this.end(i, 'left'); return; }
    if (!this.seats.some((q, j) => j !== i && !q.gone && !q.bot)) { s.goneAt = Infinity; this.end(i, 'left'); return; }
    this.sendState();
  }
}

// how each result reads on the screens (the over screen and the board)
export const BG_REASONS = {
  checkmate: 'Checkmate', stalemate: 'Stalemate: a draw', repetition: 'The same position three times: a draw',
  fifty: '50 moves with no capture or pawn move: a draw', material: 'Not enough pieces left to mate: a draw',
  time: 'Out of time', 'time-draw': 'Out of time, but the other side could not win: a draw', resign: 'Resigned',
  agreed: 'Draw agreed', left: 'The other player left', captured: 'Every piece taken', blocked: 'No moves left',
  quiet: '40 moves each with no capture: a draw', four: 'Four in a row', full: 'The frame is full: a draw', fleet: 'The whole fleet sunk',
};
