// Hexlands: the host side (no three.js). Runs in the host's browser and on the home server (server.js imports it).
// Made in Server.startHexlands(cfg); Server.tick hands it the clock (tick), Server.receive every hx… message (msg).
// It seats the players, owns the game's state (hxrules.js decides every rule and every dice roll), runs the timers on
// real time (trade offers, an optional turn timer), plays the bots, and sends everyone their own view of the state and
// the events (the screens animate them; the state never waits for an animation). Each screen only gets its own secrets:
// another player's charter or a stolen card arrive with the secret part taken out.
//
// Messages in:  hxReady · hxSync · hxSay { i } · hxAct { a: intent } · hxQuit (give up: your pieces come off the island)
// Messages out: hx { n, s } (s = stateFor: the island's seed, the seats, your view, the timers) · hxfx { n, ev } (just
//               before the state they belong to) · hxt { tt, ts, ol } (timers, once a second) · hxEv { k: go | say |
//               left | back | took | timeout | expired | gone | quit } · hxNo { text } (an intent was refused)

import { HEXLANDS as R, boardOf } from './hxrules.js';

// quick messages (buttons; icons on the screens, no emojis)
export const HX_SAYS = ['Good luck', 'Nice one', 'Ouch', 'Anyone trade?', 'Deal?', 'No deal', 'Hurry up', 'Good game'];
export const HX_COLORS = ['#ff5a6e', '#2fb4ff', '#ffc22e', '#34d17c', '#a86cff', '#ff8a3d'];
export const HX_COLOR_NAMES = ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange'];
export const HH = {
  wait: 12,             // s at most for everyone's screen to load
  grace: 45,            // s someone who left has to come back before their pieces come off the island
  sayGap: 1.2,          // s between quick messages
  acts: 14,             // intents a second at most
  offer: 45,            // s a trade offer waits for answers
  botOffer: 14,         // s a bot's own offer waits
  turns: [0, 60, 120],  // s for each step of a turn (0 = no limit); then the game does it for you
  over: 3,              // s between the last event and the results
};
const BOT_NAMES = ['BOT Thistle', 'BOT Barley', 'BOT Flint', 'BOT Rowan', 'BOT Marigold'];
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// how long the screens take to show a list of events (s): the bots wait for it, so you can follow what they do.
// hxgame.js plays the events with the same timings.
export function hxPace(ev) {
  let t = 0;
  for (const e of ev || []) switch (e.k) {
    case 'roll': t += 1.25; break;
    case 'prod': t += e.gains && e.gains.length ? 0.9 + Math.min(0.6, e.gains.length * 0.08) : 0.2; break;
    case 'place': t += e.what === 'road' ? 0.55 : 0.75; break;
    case 'charter': t += 0.9; break;
    case 'play': t += 1.0; break;
    case 'seven': t += 0.6; break;
    case 'bandit': t += 0.8; break;
    case 'steal': t += 0.8; break;
    case 'trade': case 'bank': t += 0.8; break;
    case 'discard': t += 0.3; break;
    case 'award': t += 1.1; break;
    case 'turn': t += 0.25; break;
    case 'out': t += 1.0; break;
  }
  return Math.min(t, 6);
}

// an event as one seat may see it: the secret part (another player's charter, the card taken by the Bandit) taken out
export function eventFor(e, seat) {
  if (!e.hide || (e.see && e.see.includes(seat))) return e;
  const o = { ...e };
  for (const k of e.hide) delete o[k];
  return o;
}

export class HexlandsHost {
  // opts: { practice, level, bots (Practice: 1–5 bot players), turn (s), seed, rng, fast }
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
      const want = clamp(1 + (opts.bots | 0 || 2), 2, 6);
      for (const p of humans) if (p !== me && this.seats.length < want) this.seats.push(this.seatFor(p));
      while (this.seats.length < want) this.seats.push(this.botSeat(this.seats.length));
    } else for (const p of humans.slice(0, 6)) this.seats.push(this.seatFor(p));
    this.seats.forEach((s, i) => { s.col = HX_COLORS[i]; });
    this.opts = { turn: HH.turns.includes(opts.turn) ? opts.turn : 0 };
    this.state = R.init(this.seats.length, { seed: opts.seed }, this.rng);
    this.ph = 'wait';
    this.waitUntil = this.now() + HH.wait;
    this.n = 1;
    this.startAt = 0;
    this.offerAt = new Map();        // offer id → when it was made
    this.deadline = 0; this.deadKey = ''; this.deadSeats = [];
    this.botAt = new Map(); this.botFails = new Map();
    this.answerAt = new Map();       // "offer:seat" → when a bot answers it
    this.busyUntil = 0;              // the screens are still showing the last events until then
    this.tickT = 0;
    this.overAt = 0;
  }
  now() { return performance.now() / 1000; }
  seatFor(p) { return { id: p.id, name: p.name, bot: false, gone: false, ready: p.id === this.S.localId }; }
  botSeat(i) { return { id: `hxbot${i}`, name: BOT_NAMES[(i - 1 + BOT_NAMES.length) % BOT_NAMES.length], bot: true, gone: false, ready: true }; }
  seatOf(id) { return this.seats.findIndex(s => s.id === id && !s.gone && !s.quit); }
  hasBots() { return this.seats.some(s => s.bot); }

  // ---------- what everyone sees ----------
  timers() {
    const now = this.now(), ms = (t) => Math.max(0, Math.round((t - now) * 1000));
    const ol = [];
    for (const o of this.state.offers) if (this.offerAt.has(o.id)) ol.push([o.id, ms(this.offerAt.get(o.id) + this.offerLife(o))]);
    return { tt: this.deadline ? ms(this.deadline) : -1, ts: this.deadline ? this.deadSeats : [], ol };
  }
  offerLife(o) { const x = this.seats[o.from]; return x && x.bot ? HH.botOffer : HH.offer; }
  stateFor(id) {
    const me = this.seatOf(id);
    return {
      ph: this.ph, n: this.n, me, practice: this.practice, level: this.level, opts: this.opts,
      seats: this.seats.map(s => ({ id: s.id, name: s.name, bot: s.bot, gone: !!s.gone, quit: !!s.quit, col: s.col })),
      v: R.view(this.state, me), ...this.timers(),
      played: this.startAt ? Math.round(this.now() - this.startAt) : 0,
    };
  }
  sendState(ev = null) {
    this.n++;
    for (const p of this.S.humans()) {
      const me = this.seatOf(p.id);
      if (ev && ev.length) this.S.send(p.id, { t: 'hxfx', n: this.n, ev: ev.map(e => eventFor(e, me)) });
      this.S.send(p.id, { t: 'hx', n: this.n, s: this.stateFor(p.id) });
    }
  }
  ev(e, except = null) { for (const p of this.S.humans()) if (p.id !== except) this.S.send(p.id, { t: 'hxEv', ...e }); }

  // ---------- the flow ----------
  begin() {
    if (this.ph !== 'wait') return;
    this.ph = 'play';
    this.startAt = this.now();
    this.busyUntil = this.now() + 1.6;   // (the island rises on the screens first)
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
  after(ev) {
    const now = this.now();
    for (const e of ev) {
      if (e.k === 'offer') this.offerAt.set(e.id, now);
      else if (e.k === 'trade' || e.k === 'cancel') { this.offerAt.delete(e.id); for (const k of [...this.answerAt.keys()]) if (k.startsWith(`${e.id}:`)) this.answerAt.delete(k); }
    }
    this.busyUntil = Math.max(this.busyUntil, now) + hxPace(ev) * this.paceK;
    for (const k of [...this.botAt.keys()]) if (!R.current(this.state).includes(k)) this.botAt.delete(k);
    this.armTimer();
  }
  // the turn timer: starts again for each step (placing, rolling, the main part, handing back cards, the Bandit…)
  armTimer() {
    const s = this.state, c = R.current(s);
    if (!this.opts.turn || this.ph !== 'play' || s.result || !c.length) { this.deadline = 0; this.deadKey = ''; this.deadSeats = []; return; }
    const key = `${c.join(',')}:${s.turns}:${s.phase}:${s.step}:${s.setup ? s.setup.i + s.setup.need : ''}:${s.build ? s.build.i : ''}:${s.free}`;
    if (key !== this.deadKey) {
      this.deadKey = key; this.deadSeats = c.slice();
      // the main part of a turn gets twice as long (building and trading take a while)
      this.deadline = Math.max(this.now(), this.busyUntil) + this.opts.turn * (s.step === 'main' && s.phase === 'play' ? 2 : 1);
    }
  }
  checkOver() {
    if (!this.state.result || this.ph === 'over') return;
    this.ph = 'over';
    this.deadline = 0;
    this.sendState();
    this.overAt = Math.max(this.now(), this.busyUntil) + HH.over;
  }
  overMsg() {
    const s = this.state, res = s.result || { winner: -1, reason: 'last' }, win = res.winner >= 0 ? this.seats[res.winner] : null;
    const standings = R.standings(s).map(r => ({ ...r, id: this.seats[r.seat].id, name: this.seats[r.seat].name, bot: this.seats[r.seat].bot, col: this.seats[r.seat].col }));
    return {
      winner: win ? win.id : null, winnerName: win ? win.name : '', winSeat: res.winner, reason: res.reason, standings,
      turns: s.turns, time: this.startAt ? Math.round(this.now() - this.startAt) : 0, seats: this.seats.map(x => x.id),
      big: s.big, online: !this.practice && !this.hasBots(),
    };
  }
  // a seat is gone for good (grace over, or they gave up): its pieces come off the island and the game goes on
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
  // who still has to answer an offer: the one it was made to (or everyone else), or the turn player for a counter-offer
  askedOf(o) {
    const s = this.state;
    if (o.from !== s.turn) return [s.turn];
    return o.to >= 0 ? [o.to] : s.p.map((x, i) => i).filter(i => i !== o.from && !s.p[i].out);
  }

  tick() {
    const now = this.now(), s = this.state;
    if (this.ph === 'wait') {
      if (now >= this.waitUntil || this.seats.every(x => x.bot || x.ready || x.gone)) this.begin();
      return;
    }
    if (this.ph === 'over') {
      if (this.overAt && now >= this.overAt) { this.overAt = 0; this.S.hxOver(this.overMsg()); }
      return;
    }
    // somebody left and did not come back in time
    for (let i = 0; i < this.seats.length; i++) {
      const x = this.seats[i];
      if (x.gone && now - x.goneAt > HH.grace) { this.drop(i, 'gone'); if (this.ph !== 'play') return; }
    }
    // trade offers nobody answered
    for (const o of s.offers) {
      const at = this.offerAt.get(o.id);
      if (at === undefined) { this.offerAt.set(o.id, now); continue; }
      if (now - at > this.offerLife(o)) {
        this.offerAt.delete(o.id);
        if (this.apply(o.from, { k: 'cancel', id: o.id }).ok) this.ev({ k: 'expired', id: o.id, from: o.from, to: o.to });
        return;
      }
    }
    // a step's timer ran out: the game does it for them (places, rolls, hands back cards, moves the Bandit, ends the turn)
    if (this.deadline && now >= this.deadline) {
      const seats = this.deadSeats.slice();
      this.deadline = 0; this.deadKey = '';
      let done = 0, all = [];
      for (const seat of seats) for (let k = 0; k < 12; k++) {
        const c = R.current(s);
        if (s.result || !c.includes(seat)) break;
        const a = R.autoAct(s, seat), r = a ? R.act(s, seat, a) : { ok: false };
        if (!r.ok) break;
        done++; all = all.concat(r.events || []);
        if (a.k === 'end' || a.k === 'roll' || a.k === 'pass') break;   // (one step: the next one gets its own time)
      }
      if (done) { this.after(all); this.ev({ k: 'timeout', seats }); this.sendState(all); this.checkOver(); }
      return;
    }
    // people gone for a moment don't hold the others up when it isn't their own turn: their cards after a 7 and their
    // builders' round are done for them (their own turn waits for them, until the grace runs out)
    for (const i of R.current(s)) {
      const x = this.seats[i];
      if (x && x.gone && (s.step === 'discard' || s.step === 'build') && s.phase === 'play') {
        const a = R.autoAct(s, i);
        if (a && this.apply(i, a).ok) return;
      }
    }
    if (now < this.busyUntil) return;
    // offers to bots: they answer after a moment
    for (const o of s.offers) {
      for (const i of this.askedOf(o)) {
        const b = this.seats[i];
        if (!b || !b.bot || s.p[i].out || o.yes.includes(i) || o.no.includes(i)) continue;
        const key = `${o.id}:${i}`;
        if (!this.answerAt.has(key)) { this.answerAt.set(key, now + (0.9 + this.rng() * 1.1) * this.paceK); continue; }
        if (now < this.answerAt.get(key)) continue;
        this.answerAt.delete(key);
        const yes = R.answer(s, i, o, this.level, this.rng);
        const r = this.apply(i, { k: yes ? 'accept' : 'reject', id: o.id });
        if (!r.ok && yes) this.apply(i, { k: 'reject', id: o.id });
        return;
      }
    }
    // the bots: a short think, then one intent
    for (const seat of R.current(s)) {
      const x = this.seats[seat];
      if (!x || !x.bot) continue;
      if (!this.botAt.has(seat)) { this.botAt.set(seat, now + this.think()); continue; }
      if (now < this.botAt.get(seat)) continue;
      this.botAt.delete(seat);
      const a = R.bot(s, seat, this.level, this.rng);
      if (!a) { this.botAt.set(seat, now + 0.6); continue; }         // (waiting for answers to its offer)
      let r = this.apply(seat, a);
      if (!r.ok) { const b = R.autoAct(s, seat); r = b ? this.apply(seat, b) : r; }
      if (!r.ok) {
        const f = (this.botFails.get(seat) || 0) + 1;
        this.botFails.set(seat, f);
        if (f >= 3) this.drop(seat, 'quit');                          // (should never happen: the checks play hundreds of games)
      } else this.botFails.delete(seat);
      return;
    }
    this.tickT -= 1 / 20;
    if (this.tickT <= 0 && (this.deadline || s.offers.length)) {
      this.tickT = 1;
      const msg = { t: 'hxt', ...this.timers() };
      for (const p of this.S.humans()) this.S.send(p.id, msg);
    }
  }
  think() {
    const r = this.rng() * this.paceK, s = this.state;
    if (s.phase === 'setup') return 0.7 * this.paceK + r * 0.6;
    if (s.step === 'roll') return 0.5 * this.paceK + r * 0.4;
    return 0.45 * this.paceK + r * 0.5;
  }

  // ---------- messages ----------
  msg(p, m) {
    const seat = this.seatOf(p.id), now = this.now();
    switch (m.t) {
      case 'hxReady': { const x = this.seats[seat]; if (x) x.ready = true; return; }
      case 'hxSync': this.S.send(p.id, { t: 'hx', n: this.n, s: this.stateFor(p.id) }); return;
      case 'hxSay': {
        if (!Number.isInteger(m.i) || !HX_SAYS[m.i] || (p.hxSayAt !== undefined && now - p.hxSayAt < HH.sayGap)) return;
        p.hxSayAt = now;
        this.ev({ k: 'say', id: p.id, name: p.name, i: m.i, seat });
        return;
      }
      case 'hxAct': {
        if (seat < 0 || (this.state.p[seat] && this.state.p[seat].out)) { this.S.send(p.id, { t: 'hxNo', text: seat < 0 ? 'You are watching this game' : 'You are out of this game' }); return; }
        p.hxActs = (p.hxActs || []).filter(t => now - t < 1);
        if (p.hxActs.length >= HH.acts) return;
        p.hxActs.push(now);
        if (this.ph !== 'play') { this.S.send(p.id, { t: 'hxNo', text: this.ph === 'wait' ? 'The game is about to start' : 'The game is over' }); return; }
        const r = this.apply(seat, m.a && typeof m.a === 'object' ? m.a : {});
        if (!r.ok) this.S.send(p.id, { t: 'hxNo', text: r.error || 'Not allowed', n: this.n });
        return;
      }
      case 'hxQuit':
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
      Object.assign(s, { ...this.botSeat(i), col: s.col, friend: false });
      this.sendState();
      return;
    }
    Object.assign(s, { gone: true, goneAt: this.now() });
    // their offers are off, and they say no to the ones made to them
    const ev = [];
    for (const o of this.state.offers.slice()) {
      const r = o.from === i ? R.act(this.state, i, { k: 'cancel', id: o.id }) : this.askedOf(o).includes(i) && !o.no.includes(i) ? R.act(this.state, i, { k: 'reject', id: o.id }) : null;
      if (r && r.ok) ev.push(...r.events);
    }
    this.after(ev);
    this.ev({ k: 'left', name: s.name, seat: i, wait: HH.grace });
    this.sendState(ev);
  }
}
export { boardOf };

// how each ending reads on the screens
export const HX_REASONS = {
  points: 'First to 10 points', last: 'Everyone else left', long: 'A very long game: the most points wins',
};
