// Estates: the host side (no three.js). Runs in the host's browser and on the home server (server.js imports it).
// Made in Server.startEstates(cfg); Server.tick hands it the clock (tick), Server.receive every es… message (msg).
// It seats the players, owns the game's state (estatesrules.js decides every rule and every dice roll), runs the
// timers on real time (auctions, offers, an optional turn timer, a timed game), plays the bots, and sends everyone the
// state and the events (the screens animate them; the state never waits for an animation).
//
// Messages in:  esReady · esSync · esSay { i } · esAct { a: intent } · esQuit (give up: your properties go back to the bank)
// Messages out: es { n, s } (s = stateFor: the board, the seats, the timers) · esfx { n, ev: [events] } (just before the
//               state they belong to) · est { tl, tt, ts, al, ol } (timers, once a second) · esEv { k: go | say | left |
//               back | took | timeout | expired | gone | quit } · esNo { text } (an intent was refused, in plain words)

import { ESTATES as R } from './estatesrules.js';

// quick messages (buttons; icons on the screens, no emojis)
export const ES_SAYS = ['Good luck', 'Nice one', 'Ouch', 'Your turn', 'Deal?', 'No deal', 'Hurry up', 'Good game'];
// each seat's token and colour (esmodels.js draws the tokens)
export const ES_TOKENS = ['lantern', 'kite', 'key', 'teapot', 'sailboat', 'rocket'];
export const ES_TOKEN_NAMES = ['Lantern', 'Kite', 'Key', 'Teapot', 'Sailboat', 'Rocket'];
export const ES_COLORS = ['#ff5a6e', '#2fb4ff', '#ffc22e', '#34d17c', '#a86cff', '#ff8a3d'];
export const EH = {
  wait: 12,             // s at most for everyone's screen to load
  grace: 30,            // s someone who left has to come back before their properties go back to the bank
  sayGap: 1.2,          // s between quick messages
  acts: 12,             // intents a second at most
  auction: 12,          // s an auction runs…
  bidMore: 6,           // …and at least this long after each bid
  offer: 45,            // s a trade offer waits for an answer
  times: [0, 30, 60],   // a timed game: minutes (0 = play to the end)
  turns: [0, 60, 120],  // s for each step of a turn (0 = no limit); then the game does it for you
  over: 2.5,            // s between the last event and the results
};
const BOT_NAMES = ['BOT Biscuit', 'BOT Juniper', 'BOT Pepper', 'BOT Clover', 'BOT Maple'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// how long the screens take to show a list of events (s): the bots wait for it, so you can follow what they do.
// esgame.js plays the events with the same timings.
export function esPace(ev) {
  let t = 0;
  for (const e of ev || []) switch (e.k) {
    case 'roll': t += e.util ? 0.9 : 1.05; break;
    case 'move': t += e.via === 'jail' ? 0.9 : 0.25 + Math.abs(e.steps) * (e.via === 'back' ? 0.2 : 0.16); break;
    case 'card': t += 2.2; break;
    case 'buy': case 'sold': case 'unsold': t += 0.7; break;
    case 'jail': t += 0.6; break;
    case 'auction': t += 0.6; break;
    case 'pay': t += e.why === 'rent' || e.why === 'gift' || e.why === 'card' ? 0.6 : 0.1; break;
    case 'bankrupt': case 'gone': t += 1.4; break;
    case 'trade': t += 1.0; break;
    case 'build': case 'sell': case 'mortgage': case 'unmortgage': t += 0.25; break;
    case 'free': t += 0.4; break;
  }
  return Math.min(t, 7);
}

export class EstatesHost {
  // opts: { practice, level, bots (Practice: 1–5 bot players), time (minutes), short, park, turn (s), seed, rng, fast }
  constructor(server, opts = {}) {
    this.S = server;
    this.practice = !!opts.practice;
    this.level = ['easy', 'normal', 'hard'].includes(opts.level) ? opts.level : 'normal';
    this.rng = opts.rng || Math.random;
    this.paceK = opts.fast ? 0.2 : 1;
    const humans = server.humans();
    this.seats = [];
    if (this.practice) {
      const me = humans.find(p => p.id === server.ownerId) || humans[0];
      if (me) this.seats.push(this.seatFor(me));
      const want = clamp(1 + (opts.bots | 0 || 1), 2, 6);
      for (const p of humans) if (p !== me && this.seats.length < want) this.seats.push(this.seatFor(p));
      while (this.seats.length < want) this.seats.push(this.botSeat(this.seats.length));
    } else for (const p of humans.slice(0, 6)) this.seats.push(this.seatFor(p));
    this.seats.forEach((s, i) => { s.tok = i; s.col = ES_COLORS[i]; });
    this.opts = {
      time: EH.times.includes(opts.time) ? opts.time : 0,
      turn: EH.turns.includes(opts.turn) ? opts.turn : 0,
      short: !!opts.short, park: !!opts.park,
    };
    this.state = R.init(this.seats.length, { short: this.opts.short, park: this.opts.park, seed: opts.seed }, this.rng);
    this.ph = 'wait';
    this.waitUntil = this.now() + EH.wait;
    this.n = 1;
    this.startAt = 0; this.endAt = 0;
    this.auctionEnd = 0;
    this.offerAt = new Map();        // offer id → when it was made
    this.deadline = 0; this.deadKey = ''; this.deadSeat = -1;
    this.botAt = new Map(); this.botFast = new Set(); this.botFails = new Map();
    this.answerAt = new Map();       // offer id → when a bot answers it
    this.busyUntil = 0;              // the screens are still showing the last events until then
    this.tickT = 0;
    this.overAt = 0;
  }
  now() { return performance.now() / 1000; }
  seatFor(p) { return { id: p.id, name: p.name, bot: false, gone: false, ready: p.id === this.S.localId }; }
  botSeat(i) { return { id: `esbot${i}`, name: BOT_NAMES[(i - 1 + BOT_NAMES.length) % BOT_NAMES.length], bot: true, gone: false, ready: true }; }
  seatOf(id) { return this.seats.findIndex(s => s.id === id && !s.gone && !s.quit); }
  hasBots() { return this.seats.some(s => s.bot); }

  // ---------- what everyone sees ----------
  timers() {
    const now = this.now(), ms = (t) => Math.max(0, Math.round((t - now) * 1000));
    const ol = [];
    for (const o of this.state.offers) if (this.offerAt.has(o.id)) ol.push([o.id, ms(this.offerAt.get(o.id) + EH.offer)]);
    return {
      tl: this.endAt ? ms(this.endAt) : -1,
      tt: this.deadline ? ms(this.deadline) : -1, ts: this.deadline ? this.deadSeat : -1,
      al: this.state.auction && this.auctionEnd ? ms(this.auctionEnd) : -1,
      ol,
    };
  }
  stateFor(id, v = null) {
    return {
      ph: this.ph, n: this.n, me: this.seatOf(id), practice: this.practice, level: this.level, opts: this.opts,
      seats: this.seats.map(s => ({ id: s.id, name: s.name, bot: s.bot, gone: !!s.gone, quit: !!s.quit, tok: s.tok, col: s.col })),
      v: v || R.view(this.state), ...this.timers(),
      played: this.startAt ? Math.round(this.now() - this.startAt) : 0,
    };
  }
  sendState(ev = null) {
    this.n++;
    const v = R.view(this.state);
    for (const p of this.S.humans()) {
      if (ev && ev.length) this.S.send(p.id, { t: 'esfx', n: this.n, ev });
      this.S.send(p.id, { t: 'es', n: this.n, s: this.stateFor(p.id, v) });
    }
  }
  ev(e, except = null) { for (const p of this.S.humans()) if (p.id !== except) this.S.send(p.id, { t: 'esEv', ...e }); }

  // ---------- the flow ----------
  begin() {
    if (this.ph !== 'wait') return;
    this.ph = 'play';
    this.startAt = this.now();
    if (this.opts.time) this.endAt = this.startAt + this.opts.time * 60;
    this.busyUntil = this.now() + 1;
    this.armTimer();
    this.ev({ k: 'go' });
    this.sendState();
  }
  // one intent for a seat (people, bots and timers all come through here)
  apply(seat, a, quiet = false) {
    if (this.ph !== 'play') return { ok: false, error: 'Not yet' };
    const r = R.act(this.state, seat, a);
    if (!r.ok) return r;
    this.after(r.events || []);
    if (!quiet) this.sendState(r.events);
    this.checkOver();
    return r;
  }
  // after something happened: the auction and offer timers, the bots' pace, the turn timer
  after(ev) {
    const now = this.now();
    for (const e of ev) {
      if (e.k === 'auction') this.auctionEnd = now + esPace(ev) * this.paceK + EH.auction;
      else if (e.k === 'bid') this.auctionEnd = Math.max(this.auctionEnd, now + EH.bidMore);
      else if (e.k === 'offer') this.offerAt.set(e.id, now);
      else if (e.k === 'trade' || e.k === 'reject' || e.k === 'cancel') { this.offerAt.delete(e.id); this.answerAt.delete(e.id); }
    }
    if (!this.state.auction) this.auctionEnd = 0;
    this.busyUntil = Math.max(this.busyUntil, now) + esPace(ev) * this.paceK;
    for (const k of [...this.botAt.keys()]) if (!R.current(this.state).includes(k)) this.botAt.delete(k);
    this.armTimer();
  }
  // the turn timer: starts again for each step of a turn (rolling, buying, paying a debt…)
  armTimer() {
    const s = this.state, c = R.current(s);
    if (!this.opts.turn || this.ph !== 'play' || s.result || s.auction || c.length !== 1) { this.deadline = 0; this.deadKey = ''; this.deadSeat = -1; return; }
    const key = `${c[0]}:${s.turns}:${s.step}:${s.dbl}:${s.debts.length}`;
    if (key !== this.deadKey) { this.deadKey = key; this.deadSeat = c[0]; this.deadline = Math.max(this.now(), this.busyUntil) + this.opts.turn; }
  }
  checkOver() {
    if (!this.state.result || this.ph === 'over') return;
    this.ph = 'over';
    this.deadline = 0; this.auctionEnd = 0;
    this.sendState();
    this.overAt = Math.max(this.now(), this.busyUntil) + EH.over;
  }
  // the results for the over screen
  overMsg() {
    const s = this.state, res = s.result || { winner: -1, reason: 'last' }, win = res.winner >= 0 ? this.seats[res.winner] : null;
    const standings = R.standings(s).map(r => ({ ...r, id: this.seats[r.seat].id, name: this.seats[r.seat].name, bot: this.seats[r.seat].bot, tok: this.seats[r.seat].tok, col: this.seats[r.seat].col }));
    return {
      winner: win ? win.id : null, winnerName: win ? win.name : '', winSeat: res.winner, reason: res.reason, standings,
      turns: s.turns, time: this.startAt ? Math.round(this.now() - this.startAt) : 0, seats: this.seats.map(x => x.id),
      online: !this.practice && !this.hasBots(),
    };
  }
  // a seat is gone for good (grace over, or they gave up): its properties go back to the bank and the game goes on
  drop(i, k) {
    const s = this.seats[i];
    s.quit = true; s.gone = false; s.goneAt = Infinity;
    this.botAt.delete(i);
    const ev = R.leave(this.state, i);
    this.after(ev);
    this.ev({ k, name: s.name, seat: i });
    this.sendState(ev);
    this.checkOver();
  }

  tick() {
    const now = this.now(), s = this.state;
    if (this.ph === 'wait') {
      if (now >= this.waitUntil || this.seats.every(x => x.bot || x.ready || x.gone)) this.begin();
      return;
    }
    if (this.ph === 'over') {
      if (this.overAt && now >= this.overAt) { this.overAt = 0; this.S.esOver(this.overMsg()); }
      return;
    }
    // somebody left and did not come back in time
    for (let i = 0; i < this.seats.length; i++) {
      const x = this.seats[i];
      if (x.gone && now - x.goneAt > EH.grace) { this.drop(i, 'gone'); if (this.ph !== 'play') return; }
    }
    // a timed game: the richest wins when the clock runs out
    if (this.endAt && now >= this.endAt) {
      const ev = R.timeUp(s);
      this.after(ev); this.sendState(ev); this.checkOver();
      return;
    }
    // an auction's time is up: the top bid buys it
    if (s.auction && this.auctionEnd && now >= this.auctionEnd) {
      const ev = R.auctionTimeout(s);
      this.after(ev); this.sendState(ev); this.checkOver();
      return;
    }
    // trade offers nobody answered
    for (const o of s.offers) {
      const at = this.offerAt.get(o.id);
      if (at === undefined) { this.offerAt.set(o.id, now); continue; }
      if (now - at > EH.offer) {
        this.offerAt.delete(o.id);
        if (this.apply(o.from, { k: 'cancel', id: o.id }).ok) this.ev({ k: 'expired', id: o.id, from: o.from, to: o.to });
        return;
      }
    }
    // a step's timer ran out: the game does it for them (rolls, passes on buying, ends the turn, raises money for a debt)
    if (this.deadline && now >= this.deadline) {
      const seat = this.deadSeat;
      this.deadline = 0; this.deadKey = '';
      let done = 0, all = [];
      for (let k = 0; k < 20; k++) {
        const c = R.current(s);
        if (s.result || s.auction || c.length !== 1 || c[0] !== seat) break;
        const a = R.autoAct(s, seat), r = a ? R.act(s, seat, a) : { ok: false };
        if (!r.ok) break;
        done++; all = all.concat(r.events || []);
        if (a.k === 'end' || a.k === 'roll') break;      // (one step: the next one gets its own time)
      }
      if (done) { this.after(all); this.ev({ k: 'timeout', seat }); this.sendState(all); this.checkOver(); }
      return;
    }
    if (now < this.busyUntil) return;
    // people gone for a moment don't hold up an auction (they pass); their own turn waits for them
    if (s.auction) for (const i of R.current(s)) if (this.seats[i] && this.seats[i].gone && s.auction.high !== i) { this.apply(i, { k: 'pass' }); return; }
    // offers to bots: they answer after a moment (not during an auction)
    if (!s.auction) for (const o of s.offers) {
      const b = this.seats[o.to];
      if (!b || !b.bot) continue;
      if (!this.answerAt.has(o.id)) { this.answerAt.set(o.id, now + 1.2 + this.rng() * 0.8); continue; }
      if (now < this.answerAt.get(o.id)) continue;
      this.answerAt.delete(o.id);
      const a = R.bot(s, o.to, this.level, this.rng);
      const yes = a && a.k === 'accept' && a.id === o.id;
      this.apply(o.to, { k: yes ? 'accept' : 'reject', id: o.id });
      return;
    }
    // the bots: a short think, then one intent
    for (const seat of R.current(s)) {
      const x = this.seats[seat];
      if (!x || !x.bot) continue;
      if (!this.botAt.has(seat)) { this.botAt.set(seat, now + this.think(seat)); continue; }
      if (now < this.botAt.get(seat)) continue;
      this.botAt.delete(seat);
      const a = R.bot(s, seat, this.level, this.rng);
      if (!a) { this.botAt.set(seat, now + 0.6); continue; }         // (nothing to do yet: the top bidder waits)
      let r = this.apply(seat, a);
      if (!r.ok) { const b = R.autoAct(s, seat); r = b ? this.apply(seat, b) : r; }
      if (!r.ok) {
        const f = (this.botFails.get(seat) || 0) + 1;
        this.botFails.set(seat, f);
        if (f >= 3) this.drop(seat, 'quit');                          // (should never happen: the checks play thousands of games)
      } else {
        this.botFails.delete(seat);
        if (['build', 'sell', 'sellAll', 'mortgage', 'unmortgage', 'offer', 'pay', 'jailpay', 'jailcard'].includes(a.k)) this.botFast.add(seat);
      }
      return;
    }
    this.tickT -= 1 / 20;
    if (this.tickT <= 0 && (this.endAt || this.deadline || this.auctionEnd || s.offers.length)) {
      this.tickT = 1;
      const msg = { t: 'est', ...this.timers() };
      for (const p of this.S.humans()) this.S.send(p.id, msg);
    }
  }
  // how long a bot thinks before its next intent
  think(seat) {
    const r = this.rng() * this.paceK;
    if (this.botFast.delete(seat)) return 0.3 * this.paceK + r * 0.2;
    if (this.state.auction) return 0.5 * this.paceK + r * 0.9;
    return 0.55 * this.paceK + r * 0.6;
  }

  // ---------- messages ----------
  msg(p, m) {
    const seat = this.seatOf(p.id), now = this.now();
    switch (m.t) {
      case 'esReady': { const x = this.seats[seat]; if (x) x.ready = true; return; }
      case 'esSync': this.S.send(p.id, { t: 'es', n: this.n, s: this.stateFor(p.id) }); return;
      case 'esSay': {
        if (!Number.isInteger(m.i) || !ES_SAYS[m.i] || now - (p.esSayAt || 0) < EH.sayGap) return;
        p.esSayAt = now;
        this.ev({ k: 'say', id: p.id, name: p.name, i: m.i, seat });
        return;
      }
      case 'esAct': {
        if (seat < 0 || (this.state.p[seat] && this.state.p[seat].out)) { this.S.send(p.id, { t: 'esNo', text: seat < 0 ? 'You are watching this game' : 'You are out of this game' }); return; }
        p.esActs = (p.esActs || []).filter(t => now - t < 1);
        if (p.esActs.length >= EH.acts) return;
        p.esActs.push(now);
        if (this.ph !== 'play') { this.S.send(p.id, { t: 'esNo', text: this.ph === 'wait' ? 'The game is about to start' : 'The game is over' }); return; }
        const r = this.apply(seat, m.a && typeof m.a === 'object' ? m.a : {});
        if (!r.ok) this.S.send(p.id, { t: 'esNo', text: r.error || 'Not allowed', n: this.n });
        return;
      }
      case 'esQuit':
        if (seat >= 0 && this.ph === 'play' && !this.state.p[seat].out) this.drop(seat, 'quit');
        return;
    }
  }

  // ---------- people coming and going ----------
  // → 'back' (their seat again), 'seat' (a bot's seat in Practice), 'watch'
  join(p) {
    const name = p.name.toLowerCase();
    const i = this.seats.findIndex(s => s.gone && !s.bot && !s.quit && s.name.toLowerCase() === name);
    if (i >= 0 && this.ph !== 'over') {
      Object.assign(this.seats[i], { id: p.id, gone: false, ready: true, goneAt: 0 });
      this.ev({ k: 'back', name: p.name, seat: i }, p.id);
      this.armTimer();
      this.sendState();
      return 'back';
    }
    const b = this.practice && this.ph !== 'over' ? this.seats.findIndex((s, j) => s.bot && !this.state.p[j].out) : -1;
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
    const i = this.seats.findIndex(s => s.id === p.id && !s.gone);
    if (i < 0) { this.sendState(); return; }
    const s = this.seats[i];
    if (s.quit || this.ph === 'over' || this.state.result || this.state.p[i].out) { s.gone = true; s.goneAt = Infinity; return; }
    // Practice: a friend who leaves gives the seat back to a bot
    if (this.practice && s.friend) {
      Object.assign(s, { ...this.botSeat(i), tok: s.tok, col: s.col, friend: false });
      this.sendState();
      return;
    }
    Object.assign(s, { gone: true, goneAt: this.now() });
    // their offers are off
    const ev = [];
    for (const o of this.state.offers.slice()) {
      const r = o.from === i ? R.act(this.state, i, { k: 'cancel', id: o.id }) : o.to === i ? R.act(this.state, i, { k: 'reject', id: o.id }) : null;
      if (r && r.ok) ev.push(...r.events);
    }
    this.after(ev);
    this.ev({ k: 'left', name: s.name, seat: i, wait: EH.grace });
    this.sendState(ev);
  }
}

// how each ending reads on the screens
export const ES_REASONS = {
  last: 'Everyone else went bankrupt', time: 'Time up: the richest player wins', long: 'A very long game: the richest player wins',
};
