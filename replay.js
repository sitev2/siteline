// Replays and highlights, the part without any graphics (owner's request, v15.1: "add replays and highlights for after a match").
// - Recorder: every player's own screen writes down what the host tells it during a 2v2 or deathmatch game: the 20 snapshots a
//   second (packed small: a long match is ~7 MB of memory) and what happened (shots, kills, the bomb, doors, dropped guns). The host
//   does nothing for it, so it works with every game server and in direct rooms, and nothing is sent anywhere.
// - Recording: the finished tape. pose(id, t) = where somebody was, msg(i) = snapshot i as the host sent it, events = the rest.
// - findHighlights(rec): the match's best moments (aces, clutches, quick kills, late defuses), the best one last.
// - reelTrack / fullTrack: which pieces of the tape to show, in order (Track).
// replayplay.js plays a track on the screen; main.js records and opens it. `node check_replay.mjs` checks all of it.
import { WEAPONS, itemName } from './weapons.js';

const PHASES = ['lobby', 'freeze', 'live', 'planted', 'end', 'over', 'dm', 'practice'];
const COLS = 17;             // numbers a player in a snapshot: who, x y z yaw pitch (× 100), alive, health, weapon, kills, deaths, side, use, ping, armour, flags, money
const HEAD = 18;             // numbers a snapshot: phase, clock, round, score × 2, seconds since the round began, the bomb × 9, first row, rows, spare
const MAX_SNAPS = 72000;     // an hour: what comes after isn't kept
const EVENTS = new Set(['shot', 'swing', 'kill', 'round', 'phase', 'planted', 'defused', 'explode', 'roundEnd', 'halftime', 'drops', 'bombDrop', 'door', 'doorKick', 'roster', 'hit']);
const JUMP = 6;              // m between two snapshots: they were moved (a new round, a respawn), not walking
const STEP_MS = 49;          // two snapshots are never closer together than this (the host makes one every 50 ms)
const TAIL = 30;            // snapshots added after a deathmatch's winning kill

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const copy = (o) => JSON.parse(JSON.stringify(o));
const num = (v) => (Number.isFinite(v) ? v : 0);

// is this start message a game that gets a replay? (2v2 and deathmatch, bots too; not the range, the tutorial or the other modes)
export const recordable = (start) => !!start && !start.practice && (start.mode === 'dm' || start.mode === 'wingman' || start.mode === undefined);

// a typed array that grows
class Grow {
  constructor(Type, size) { this.a = new Type(size); this.n = 0; }
  room(k) { if (this.n + k > this.a.length) { const b = new this.a.constructor(Math.max(this.a.length * 2, this.n + k)); b.set(this.a); this.a = b; } }
  done() { return this.a.slice(0, this.n); }
}

export class Recorder {
  constructor(start, myId) {
    this.start = copy({ map: start.map, variant: start.variant, mode: start.mode === 'dm' ? 'dm' : 'wingman', doors: start.doors || null, roster: start.roster || [], night: !!(start.settings && start.settings.night) });
    this.myId = myId;
    this.wall = Date.now() - performance.now();      // (the time of day: a replay has the weather the match had)
    this.T = new Grow(Float64Array, 4096);
    this.H = new Grow(Float32Array, 4096 * HEAD);
    this.P = new Grow(Int16Array, 4096 * 4 * COLS);
    this.strs = []; this.strIdx = new Map();
    this.events = [];            // { at: when it came, i: snapshots before it, m, own: a shot of mine (from this screen, not the host) }
    this.ping = 0;
    this.lastRoster = '';
  }
  str(s) {
    if (s == null) return -1;
    let i = this.strIdx.get(s);
    if (i === undefined) { i = this.strs.length; this.strs.push(s); this.strIdx.set(s, i); }
    return i;
  }

  // every message of the match, as it comes in (now: performance.now())
  message(m, now) {
    if (m.t === 'snap') return this.snap(m, now);
    if (!EVENTS.has(m.t) || this.T.n >= MAX_SNAPS) return;
    if (m.t === 'roster') {
      // (it is sent for every small change: only kept when the players, their sides or their guns' looks changed)
      const roster = (m.roster || []).map(r => ({ id: r.id, name: r.name, team: r.team, dummy: r.dummy, bot: r.bot, xh: r.xh, sk: r.sk, gs: r.gs })), key = JSON.stringify(roster);
      if (key === this.lastRoster) return;
      this.lastRoster = key;
      this.events.push({ at: now, i: this.T.n, m: { t: 'roster', roster: JSON.parse(key) } });
      return;
    }
    this.events.push({ at: now, i: this.T.n, m: copy(m) });
  }

  // what I send: the host tells everyone else about my shots, not me
  sent(m, now) {
    if (this.T.n >= MAX_SNAPS) return;
    if (m.t === 'shot') this.events.push({ at: now + this.ping * 0.9, own: true, m: copy({ t: 'shot', id: this.myId, w: m.w, o: m.o, e: (m.e || []).slice(0, 3), s: m.s }) });
    else if (m.t === 'melee') this.events.push({ at: now + this.ping * 0.9, own: true, m: { t: 'swing', id: this.myId, stab: m.stab ? 1 : 0, hit: m.hit ? 2 : m.wall ? 1 : 0 } });
  }

  snap(m, now) {
    const { T, H, P } = this;
    if (T.n >= MAX_SNAPS || !Array.isArray(m.p) || !Array.isArray(m.b)) return;
    T.room(1); H.room(HEAD); P.room(m.p.length * COLS);
    const row0 = P.n / COLS, h = H.a, b = m.b;
    let k = H.n;
    h[k++] = PHASES.indexOf(m.ph); h[k++] = num(m.tl); h[k++] = num(m.rd); h[k++] = num(m.sc && m.sc[0]); h[k++] = num(m.sc && m.sc[1]); h[k++] = num(m.bs);
    h[k++] = num(b[0]); h[k++] = this.str(b[1]); h[k++] = num(b[2]); h[k++] = num(b[3]); h[k++] = num(b[4]); h[k++] = num(b[5]); h[k++] = this.str(b[6]); h[k++] = this.str(b[7]); h[k++] = num(b[8]);
    h[k++] = row0; h[k++] = m.p.length; h[k++] = 0;
    H.n = k;
    const a = P.a;
    let j = P.n;
    const put = (v) => { a[j++] = Math.max(-32768, Math.min(32767, Math.round(num(v)))); };
    for (const p of m.p) {
      put(this.str(p[0]));
      for (let c = 1; c <= 5; c++) put(num(p[c]) * 100);
      put(p[6]); put(p[7]); put(this.str(p[8])); for (let c = 9; c < COLS; c++) put(p[c]);
      if (p[0] === this.myId) this.ping = Math.max(0, Math.min(400, num(p[13])));
    }
    P.n = j;
    T.a[T.n++] = now;
  }

  // A deathmatch is over the moment somebody makes the winning kill: no snapshot shows it any more. So the tape gets another
  // 1.5 s in which everybody stands still, whoever was killed after the last snapshot is dead, and the kills are counted
  tail() {
    const { T, H, P } = this, n = T.n, h0 = H.n - HEAD, row0 = H.a[h0 + 15], rows = H.a[h0 + 16], from = row0 * COLS, late = this.events.filter(e => e.i >= n && e.m.t === 'kill');
    T.room(TAIL); H.room(HEAD * TAIL); P.room(rows * COLS * TAIL);
    for (let k = 1; k <= TAIL; k++) {
      H.a.copyWithin(H.n, h0, h0 + HEAD); H.a[H.n + 15] = P.n / COLS; H.n += HEAD;
      P.a.copyWithin(P.n, from, from + rows * COLS);
      for (let r = P.n; r < P.n + rows * COLS; r += COLS) {
        const id = this.strs[P.a[r]];
        for (const { m } of late) { if (m.victim === id) { P.a[r + 6] = P.a[r + 7] = 0; P.a[r + 10]++; } else if (m.killer === id) P.a[r + 9]++; }
      }
      P.n += rows * COLS;
      T.a[n - 1 + k] = T.a[n - 1] + 50 * k;
    }
    T.n += TAIL;
  }

  // the match is over: the finished tape (null: nothing worth keeping)
  finish(over) {
    if (this.T.n < 40) return null;
    if (this.start.mode === 'dm') this.tail();
    const n = this.T.n;
    const arr = this.T.done(), T = Float64Array.from(arr);
    // An internet hiccup holds snapshots back and then delivers them all at once. Counting back from the last one, no two are
    // closer together than the host makes them: a hiccup during the match is smooth again on the tape
    for (let i = n - 2; i >= 0; i--) T[i] = Math.min(arr[i], T[i + 1] - STEP_MS);
    const t0 = T[0];
    for (let i = 0; i < n; i++) T[i] -= t0;
    const ev = this.events;
    for (const e of ev) if (e.own) e.i = after(arr, e.at);
    for (const e of ev) {
      const lo = e.i > 0 ? T[e.i - 1] : 0, hi = e.i < n ? T[e.i] : Infinity;
      e.t = Math.max(0, Math.min(hi, Math.max(lo, e.at - t0)));
    }
    // A shot comes before the kill it made, so that time can stand still between the two (reelTrack). Mine is timed by the ping, which is
    // never exact; the others' come right before their kill: at the same time where the clock counts whole milliseconds (iPad, iPhone,
    // Firefox) or after a hiccup
    const fired = new Map();
    for (const e of ev) {
      const { t, id, killer } = e.m;
      if (t === 'shot') { if (fired.has(id)) fired.get(id).push(e); else fired.set(id, [e]); }
      const shots = t === 'kill' && fired.get(killer) || [];
      for (let i = shots.length - 1; i >= 0 && shots[i].t >= e.t; i--) shots[i].t = Math.max(0, e.t - 1);
    }
    const events = ev.map((e, k) => ({ t: e.t, k, m: e.m })).sort((a, b) => a.t - b.t || a.k - b.k).map(e => ({ t: e.t, m: e.m }));
    return new Recording({ ...this.start, wall: this.wall + t0, myId: this.myId, T, H: this.H.done(), P: this.P.done(), strs: this.strs, events, over: copy({ winner: over && over.winner, reason: over && over.reason, score: over && over.score }) });
  }
}

// how many of the sorted times are ≤ t
function after(times, t) {
  let lo = 0, hi = times.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] <= t) lo = m + 1; else hi = m; }
  return lo;
}

export class Recording {
  constructor(o) {
    Object.assign(this, o);
    this.dm = this.mode === 'dm';
    this.length = this.T[this.T.length - 1];
    this.names = new Map();          // everyone who was ever in it: id → { name, bot }
    for (const r of this.roster) this.names.set(r.id, { name: r.name, bot: !!r.bot });
    for (const e of this.events) if (e.m.t === 'roster') for (const r of e.m.roster) this.names.set(r.id, { name: r.name, bot: !!r.bot });
    this.rounds = this.findRounds();
  }
  name(id) { const n = this.names.get(id); return n ? n.name : '?'; }

  // the last snapshot at time t (−1: before the first)
  at(t) { return after(this.T, t) - 1; }
  head(i, c) { return this.H[i * HEAD + c]; }
  phase(i) { return PHASES[this.head(i, 0)] || 'live'; }
  // where somebody's numbers start in snapshot i (−1: not in it)
  row(i, id) {
    if (i < 0 || i >= this.T.length) return -1;
    const who = this.strs.indexOf(id), r0 = this.head(i, 15), n = this.head(i, 16), P = this.P;
    for (let r = r0; r < r0 + n; r++) if (P[r * COLS] === who) return r * COLS;
    return -1;
  }
  alive(i, id) { const r = this.row(i, id); return r >= 0 && this.P[r + 6] === 1; }
  side(i, id) { const r = this.row(i, id); return r < 0 ? null : ['atk', 'def', 'ffa', 'monster'][this.P[r + 11]]; }
  ids(i) { const out = [], r0 = this.head(i, 15), n = this.head(i, 16); for (let r = r0; r < r0 + n; r++) out.push(this.strs[this.P[r * COLS]]); return out; }

  // snapshot i again, as the host sent it
  msg(i) {
    const s = (v) => (v < 0 ? null : this.strs[v]), h = (c) => this.head(i, c), p = [], P = this.P;
    for (let r = h(15), end = h(15) + h(16); r < end; r++) {
      const o = r * COLS;
      p.push([s(P[o]), P[o + 1] / 100, P[o + 2] / 100, P[o + 3] / 100, P[o + 4] / 100, P[o + 5] / 100, P[o + 6], P[o + 7], s(P[o + 8]), ...P.subarray(o + 9, o + COLS)]);
    }
    return { t: 'snap', ph: this.phase(i), tl: h(1), rd: h(2), sc: [h(3), h(4)], bs: h(5), b: [h(6), s(h(7)), h(8), h(9), h(10), h(11), s(h(12)), s(h(13)), h(14)], p };
  }

  // where somebody was at time t, smoothly between the snapshots. `now`: the time on the screen when t looks a little ahead of it:
  // a jump to another place (a new round) isn't shown before it happens. null: not in the game then
  pose(id, t, out = {}, now = t) {
    let i = Math.max(0, this.at(t));
    let a = this.row(i, id);
    if (a < 0) return null;
    const P = this.P, T = this.T, n = T.length;
    if (t > now && i > 0 && T[i] > now) {
      const j = Math.max(0, this.at(now)), b = this.row(j, id);
      if (b >= 0 && far(P, a, b)) { i = j; a = b; t = now; }
    }
    const b = i + 1 < n ? this.row(i + 1, id) : -1;
    const k = b < 0 || far(P, a, b) || t <= T[i] ? 0 : Math.min(1, (t - T[i]) / (T[i + 1] - T[i]));
    const mix = (c) => (k ? P[a + c] + (P[b + c] - P[a + c]) * k : P[a + c]) / 100;
    out.x = mix(1); out.y = mix(2); out.z = mix(3);
    const yaw = P[a + 4] / 100, pitch = P[a + 5] / 100;
    if (!k) { out.yaw = yaw; out.pitch = pitch; return out; }
    // looking about: a curve through the snapshots round it, so the view doesn't turn in little straight pieces
    const before = i > 0 ? this.row(i - 1, id) : -1, next = i + 2 < n ? this.row(i + 2, id) : -1;
    const turn = (c, w) => {
      const p1 = P[a + c] / 100, d = (r) => { const v = P[r + c] / 100 - p1; return w ? wrap(v) : v; };
      const p2 = d(b), p0 = before >= 0 && !far(P, a, before) ? d(before) : -p2, p3 = next >= 0 && !far(P, b, next) ? p2 + (w ? wrap(d(next) - p2) : d(next) - p2) : p2 * 2;
      const m1 = (p2 - p0) / 2, m2 = p3 / 2, k2 = k * k, k3 = k2 * k;
      const v = (k3 - 2 * k2 + k) * m1 + (-2 * k3 + 3 * k2) * p2 + (k3 - k2) * m2;
      // (never past either end by more than a hair: after a flick the curve would swing beyond the target)
      const lo = Math.min(0, p2) - 0.012, hi = Math.max(0, p2) + 0.012;
      return p1 + Math.max(lo, Math.min(hi, v));
    };
    out.yaw = wrap(turn(4, true)); out.pitch = turn(5, false);
    return out;
  }

  // the rounds of a 2v2: { n, from, live (the wait at the start is over), end, to, winner, reason, score }
  findRounds() {
    const out = [];
    if (this.dm) return out;
    for (const { t, m } of this.events) {
      const r = out[out.length - 1];
      if (m.t === 'round') { if (r) r.to = t; out.push({ n: m.round, from: t, live: null, end: null, to: this.length, winner: null, reason: null, score: null }); }
      else if (!r) continue;
      else if (m.t === 'phase' && m.phase === 'live' && r.live == null) r.live = t;
      else if (m.t === 'roundEnd' && r.end == null) { r.end = t; r.winner = m.winner; r.reason = m.reason; r.score = m.score; }
    }
    // (joined in the middle of a round: what is on the tape before the first new round)
    if (!out.length || out[0].from > 3000) out.unshift({ n: this.head(0, 2) || 1, from: 0, live: 0, end: null, to: out.length ? out[0].from : this.length, winner: null, reason: null, score: null, part: true });
    for (const r of out) if (r.live == null) r.live = Math.min(r.to, r.from);
    return out;
  }
  roundAt(t) { let r = null; for (const q of this.rounds) if (q.from <= t) r = q; return r; }
}
const far = (P, a, b) => Math.hypot(P[a + 1] - P[b + 1], P[a + 3] - P[b + 3]) > JUMP * 100;

// ---------- the highlights ----------
export const REEL = {
  max: 6, min: 3,            // clips in a reel
  good: 24,                  // points a moment needs to be shown for itself (below: only to reach `min`)
  lead: 3400, tail: 1500,    // ms shown before a kill and after it
  gap: 2600,                 // ms between two shown pieces that are joined up instead of cut
  chain: 5500,               // deathmatch: kills this close together belong to one moment
};
const NUM = ['', 'One', 'Double', 'Triple', 'Quadruple'];
const many = (n) => (n < NUM.length ? `${NUM[n]} kill` : `${n} kills in a row`);

// every kill that counts (not of a teammate, not by the bomb): { t, killer, victim, w, head, d (m), i (snapshot) }
export function killsOf(rec) {
  const out = [], a = {}, b = {};
  for (const { t, m } of rec.events) {
    if (m.t !== 'kill' || !m.killer || m.killer === m.victim || !WEAPONS[m.w] && m.w !== 'spoon') continue;
    const i = Math.max(0, rec.at(t));
    if (!rec.dm && rec.side(i, m.killer) === rec.side(i, m.victim)) continue;
    const p = rec.pose(m.killer, t, a), q = rec.pose(m.victim, t, b);
    out.push({ t, killer: m.killer, victim: m.victim, w: m.w, head: !!m.head, i, d: p && q ? Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) : 0 });
  }
  return out;
}

const worth = (k) => 10 + (k.head ? 4 : 0) + (k.d > 25 ? Math.min(8, (k.d - 25) * 0.4) : 0);
const where = (rec, t) => { const r = rec.roundAt(t); return r ? `Round ${r.n}` : ''; };

// all moments of a match, each with its points: { who, score, title, notes, kills, marks (the times to show), t }
export function findMoments(rec) {
  const kills = killsOf(rec), out = [];
  const add = (who, ks, score, title, marks, notes = []) => {
    const hs = ks.filter(k => k.head).length, long = Math.max(0, ...ks.map(k => k.d));
    if (hs && !/headshot/i.test(title)) notes.push(hs === 1 ? (ks.length === 1 ? 'headshot' : '1 headshot') : `${hs} headshots`);
    if (long > 30) notes.push(`${Math.round(long)} m`);
    out.push({ who, score, title, notes, kills: ks, marks: marks.sort((x, y) => x - y), t: Math.min(...marks) });
  };
  if (rec.dm) {
    const last = kills[kills.length - 1], by = new Map();
    for (const k of kills) { if (!by.has(k.killer)) by.set(k.killer, []); by.get(k.killer).push(k); }
    for (const [who, ks] of by) {
      let run = [];
      const close = () => {
        if (!run.length) return;
        const n = run.length, win = run.includes(last) && rec.over.reason === 'kills' && rec.over.winner === who;
        const score = run.reduce((s, k) => s + worth(k), 0) + (n - 1) * 8 + (win ? 12 : 0);
        add(who, run, score, win ? (n > 1 ? `${many(n)} to win the match` : 'The winning kill') : n > 1 ? many(n) : run[0].head ? 'Headshot' : 'Kill', run.map(k => k.t));
        run = [];
      };
      const fell = rec.events.filter(e => e.m.t === 'kill' && e.m.victim === who).map(e => e.t);
      for (const k of ks) {
        const p = run[run.length - 1];
        if (p && (k.t - p.t > REEL.chain || fell.some(t => t > p.t && t <= k.t))) close();      // (too long ago, or killed in between)
        run.push(k);
      }
      close();
    }
    return out;
  }
  rec.rounds.forEach((r, ri) => {
    const inR = kills.filter(k => k.t >= r.from && k.t < r.to), final = ri === rec.rounds.length - 1;
    const i0 = Math.max(0, rec.at((r.end ?? r.to) - 1));
    const def = rec.events.find(e => e.m.t === 'defused' && e.t >= r.from && e.t < r.to);
    for (const who of new Set([...inR.map(k => k.killer), ...(def && def.m.by ? [def.m.by] : [])])) {
      // (after the round is decided a kill is only for show)
      const ks = inR.filter(k => k.killer === who && (r.end == null || k.t <= r.end + 50)), side = rec.side(i0, who);
      const defused = def && def.m.by === who ? def : null;
      if (!side || (!ks.length && !defused)) continue;
      const start = Math.max(0, rec.at(r.live)), all = rec.ids(start), foes = all.filter(id => rec.side(start, id) && rec.side(start, id) !== side && rec.side(start, id) !== 'ffa'), mates = all.filter(id => id !== who && rec.side(start, id) === side);
      const won = r.winner === side, ace = foes.length > 1 && ks.length >= foes.length;
      let score = ks.reduce((s, k) => s + worth(k), 0), title = ks.length > 1 ? many(ks.length) : ks.length ? (ks[0].head ? 'Headshot' : 'Kill') : '';
      const notes = [], marks = ks.map(k => k.t);
      if (ks.length > 1 && ks[ks.length - 1].t - ks[0].t < 5000) { score += 7; notes.push(`in ${Math.max(1, Math.round((ks[ks.length - 1].t - ks[0].t) / 1000))} s`); }
      if (ace) { score += 18; title = 'Ace'; }
      // alone against the rest, and won it
      if (won && mates.length) {
        const fell = mates.map(id => rec.events.filter(e => e.m.t === 'kill' && e.m.victim === id && e.t >= r.from && e.t <= (r.end ?? r.to)).map(e => e.t)[0]);
        if (fell.every(t => t != null) && rec.alive(i0, who)) {
          const alone = Math.max(...fell), i = Math.max(0, rec.at(alone + 60)), left = foes.filter(id => rec.alive(i, id)).length;
          if (left > 0 && (ks.some(k => k.t > alone) || defused)) { score += left > 1 ? 24 + 6 * left : 9; if (!ace) title = `Won 1 against ${left}`; else if (left > 1) title = `Ace: 1 against ${left}`; }
        }
      }
      if (defused) {
        const i = Math.max(0, rec.at(defused.t - 80)), left = rec.head(i, 6) === 3 || rec.phase(i) === 'planted' ? rec.head(i, 1) : 99, alive = foes.filter(id => rec.alive(i, id)).length;
        score += 6 + (left < 8 ? 14 - left : 0) + alive * 12;
        marks.push(defused.t);
        if (left < 8) notes.push(`defused with ${left.toFixed(1)} s left`); else notes.push('defused the bomb');
        if (alive) notes.push(alive > 1 ? 'with both enemies alive' : 'with an enemy alive');
        if (!title || title === 'Kill' || title === 'Headshot') title = 'Defuse';
      } else if (final && won && r.reason === 'elim' && ks.length === 1 && r.end - ks[0].t < 200) title = 'The winning kill';
      if (final && won && rec.over.winner === side && marks.length) { score += 10; notes.push('won the match'); }
      add(who, ks, score, title, marks, notes);
    }
  });
  return out;
}

// the pieces of tape that show a moment: a few seconds before each kill to just after it, the waits between cut out
function pieces(rec, m) {
  const out = [], r = rec.roundAt(m.t), first = r ? Math.max(0, r.live - 1500) : 0;
  // (dead a moment later: the clip ends with it)
  const died = rec.events.find(e => e.m.t === 'kill' && e.m.victim === m.who && e.t > m.marks[m.marks.length - 1]);
  for (const t of m.marks) {
    // (deathmatch: not from before they came back into the game)
    let from = Math.max(first, t - REEL.lead);
    if (rec.dm) for (let i = Math.max(0, rec.at(t)); i >= 0 && rec.T[i] > from; i--) if (!rec.alive(i, m.who)) { from = Math.min(t - 300, rec.T[i] + 60); break; }
    const to = Math.min(rec.length, t + REEL.tail), p = out[out.length - 1];
    if (p && from - p.to < REEL.gap) p.to = to; else out.push({ from, to });
  }
  const end = out[out.length - 1], last = m.marks[m.marks.length - 1];
  if (died && died.t < end.to) end.to = Math.max(last + 500, died.t + 250);
  return out;
}

// the best moments, in the order they happened with the very best one last
export function findHighlights(rec, max = REEL.max) {
  const all = findMoments(rec).sort((a, b) => b.score - a.score || a.t - b.t), picked = [];
  const span = (m) => [m.marks[0] - REEL.lead, m.marks[m.marks.length - 1] + REEL.tail];
  const clash = (m) => picked.some(p => { const [a0, a1] = span(p), [b0, b1] = span(m), o = Math.min(a1, b1) - Math.max(a0, b0); return o > 0.5 * Math.min(a1 - a0, b1 - b0); });
  for (const m of all) {
    if (picked.length >= max || (m.score < REEL.good && picked.length >= REEL.min)) break;
    if (!clash(m)) picked.push(m);
  }
  // there is always one of your own in it, if you did anything
  if (!picked.some(m => m.who === rec.myId)) {
    const own = all.find(m => m.who === rec.myId);
    if (own) { if (picked.length >= max) picked.pop(); picked.push(own); }
  }
  if (!picked.length) return [];
  const best = picked.reduce((a, b) => (b.score > a.score ? b : a));
  const order = picked.filter(m => m !== best).sort((a, b) => a.t - b.t);
  order.push(best);
  return order.map(m => {
    const guns = [...new Set(m.kills.map(k => k.w).filter(w => WEAPONS[w]))].slice(0, 2).map(itemName);
    return { who: m.who, name: rec.name(m.who), mine: m.who === rec.myId, best: m === best && picked.length > 1, title: m.title, score: m.score, t: m.t, kills: m.kills,
      sub: [where(rec, m.t), ...guns, ...m.notes].filter(Boolean).join(' · '), last: m.marks[m.marks.length - 1], pieces: pieces(rec, m) };
  });
}

// ---------- what is shown: pieces of the tape one after the other ----------
// A place on the track (p, ms from its start) ↔ a time on the tape (t). cuts: { from, to, p0, chapter }; chapters: { p, title, sub, who }
export class Track {
  constructor(cuts, chapters) {
    let p = 0;
    this.cuts = cuts.filter(c => c.to > c.from).map(c => { const o = { ...c, p0: p, len: c.to - c.from + (c.hold ? c.hold.ms : 0) }; p += o.len; return o; });
    this.length = p;
    this.chapters = chapters.map((c, i) => { const cut = this.cuts.find(x => x.chapter === i); return cut ? { ...c, p: cut.p0 } : null; }).filter(Boolean);
  }
  cutAt(p) { let i = 0; while (i + 1 < this.cuts.length && this.cuts[i + 1].p0 <= p) i++; return i; }
  time(p) { return this.timeIn(this.cuts[this.cutAt(p)], p); }
  // (hold { t, ms }: at t the tape stands still for ms while the camera goes on)
  timeIn(c, p) {
    const x = Math.max(0, Math.min(c.len, p - c.p0)), h = c.hold;
    return c.from + (!h || x < h.t - c.from ? x : Math.max(h.t - c.from, x - h.ms));
  }
  holding(c, p) { const h = c.hold, x = p - c.p0 - (h ? h.t - c.from : 0); return !!h && x >= 0 && x < h.ms; }
  // the place of a tape time (one that was cut out: where the next piece starts)
  place(t) { for (const c of this.cuts) { if (t < c.from) return c.p0; if (t <= c.to) return c.p0 + t - c.from; } return this.length; }
  chapterAt(p) { let i = 0; while (i + 1 < this.chapters.length && this.chapters[i + 1].p <= p) i++; return i; }
}

// slow: how long before and after a highlight's last kill the picture slows down
export const SLOW = { before: 130, after: 750, rate: 0.35 };
export function reelTrack(rec, clips) {
  const cuts = [];
  clips.forEach((c, i) => {
    c.pieces.forEach(p => cuts.push({ from: p.from, to: p.to, chapter: i, slow: c.last >= p.from && c.last <= p.to ? c.last : null }));
    // its last kill (or the defuse) once more, from outside: only the director shows this one (replaycam.js). Time stands still
    // at the shot, long enough to fly along with the bullet
    const k = c.kills.find(x => x.t === c.last), from = Math.max(0, c.last - 900), to = Math.min(rec.length, c.last + 1400);
    let shot = null;
    if (k) for (const e of rec.events) { if (e.t > k.t) break; if (e.m.t === 'shot' && e.m.id === c.who && e.t > k.t - 400) shot = e; }
    cuts.push({ from, to, chapter: i, slow: c.last, again: true, ...(k ? { hold: { t: Math.max(from, shot ? shot.t : k.t - 30), ms: Math.round(1000 + Math.min(900, k.d * 28)), who: c.who, victim: k.victim, head: k.head, o: shot && shot.m.o, ends: shot && shot.m.e } } : {}) });
  });
  return new Track(cuts, clips);
}

// the whole match: each round from 3 s before it goes live to a few seconds after it is decided
export function fullTrack(rec) {
  if (rec.dm) return new Track([{ from: 0, to: rec.length, chapter: 0 }], [{ title: 'The whole match', sub: '' }]);
  const cuts = [], names = { atk: 'Attackers', def: 'Defenders' }, why = { elim: 'enemies eliminated', time: 'time ran out', bomb: 'the bomb exploded', defuse: 'the bomb was defused' };
  const ch = rec.rounds.map((r, i) => {
    cuts.push({ from: Math.max(r.from, r.live - 3000), to: Math.min(r.to, r.end == null ? r.to : r.end + 4500), chapter: i });
    return { title: `Round ${r.n}`, sub: r.winner ? `${names[r.winner]} win: ${why[r.reason] || ''}` : '' };
  });
  return new Track(cuts, ch);
}

// the little marks on the full replay's timeline: { p, kind: 'kill' | 'mine' | 'bomb' | 'round' }
export function marksOf(rec, track) {
  const out = track.chapters.slice(1).map(c => ({ p: c.p, kind: 'round' }));
  const inside = (t) => track.cuts.some(c => t >= c.from && t <= c.to);
  for (const k of killsOf(rec)) if (inside(k.t)) out.push({ p: track.place(k.t), kind: k.killer === rec.myId ? 'mine' : 'kill' });
  for (const e of rec.events) if ((e.m.t === 'planted' || e.m.t === 'explode' || e.m.t === 'defused') && inside(e.t)) out.push({ p: track.place(e.t), kind: 'bomb' });
  return out;
}
