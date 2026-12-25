// Replays and highlights (replay.js) with no graphics: `node check_replay.mjs [seed]` (~8 s). Exit code 1 if something fails.
// Whole bot games on the real server.js, recorded the way a player's screen does it: every snapshot comes back off the tape as it
// went on, an internet hiccup is smoothed out again, my own shots come before my kills; the highlights (made-up rounds where the
// right answer is known, and real games) and the pieces of tape they show.
let simNow = 1000;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
let seed = Number(process.argv[2]) || 1;
const rand = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
Math.random = rand;
const { Server } = await import('./server.js');
const { Recorder, recordable, findHighlights, findMoments, killsOf, reelTrack, fullTrack, marksOf, REEL } = await import('./replay.js');
let bad = 0;
const ok = (c, t) => { console.log(c ? '  ok  ' : '  FAIL', t); if (!c) bad++; };

// one whole bot game, watched by "Ann" (she stands still). late(msg) → how much later than sent it arrives (ms)
function game(cfg, { late = null, keep = false, clock = null } = {}) {
  let R = null, tape = null, over = null, at = 0, starts = 0, busy = 0;
  const raw = [], line = [];
  const S = new Server({ practice: false, ownerId: 'a', localId: null, send: (id, m) => { if (id === 'a') { at = Math.max(at, simNow + (late ? late(m) : 0)); line.push([at, JSON.parse(JSON.stringify(m))]); } } });
  S.addPlayer('a', 'Ann');
  const drain = () => {
    while (line.length && line[0][0] <= simNow) {
      const [, m] = line.shift();
      if (m.t === 'start') { starts++; R = recordable(m) ? new Recorder(m, 'a') : null; }
      else if (m.t === 'over') { over = m; tape = R && R.finish(m); R = null; }
      else if (R) { if (clock) busy = Math.max(busy, simNow) + 0.05 + rand() * 1.05; R.message(m, clock ? clock(busy) : simNow); if (keep && m.t === 'snap') raw.push(m); }
    }
  };
  S.startBotGame(cfg);
  for (let i = 0; i < 20 * 60 * 45 && !over; i++) { simNow += 50; S.tick(); drain(); }
  simNow += 60000; drain();
  return { S, tape, over, raw, starts };
}
// (the clocks are kept as 32-bit numbers: 5.35 comes back as 5.3499999)
const norm = (m) => JSON.stringify(m, (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v === undefined ? null : v));

// While time stands still for the bullet: every picture has the shot in it and not the kill, nor what falls out of the victim's hands
function stands(tape, reel) {
  const bad = [];
  for (const cut of reel.cuts) {
    const h = cut.hold; if (!h || !h.o) continue;
    const kill = tape.events.find(e => e.m.t === 'kill' && e.m.victim === h.victim && Math.abs(e.t - cut.slow) < 0.01), shot = tape.events.find(e => e.m.t === 'shot' && e.m.id === h.who && e.t === h.t);
    for (let p = cut.p0 + h.t - cut.from; p < cut.p0 + h.t - cut.from + h.ms; p += 7.3) {
      const t = reel.timeIn(cut, p), i = tape.at(t);
      if (!shot || shot.t > t) { bad.push(`${h.t.toFixed(3)}: no shot yet`); break; }
      if (kill.t <= t || !tape.alive(i, h.victim)) { bad.push(`${h.t.toFixed(3)}: dead already`); break; }
    }
  }
  return bad.join(', ');
}

console.log('a whole 2v2 against bots');
{
  const { tape, over, raw } = game({ kind: 'match', map: 'outpost', level: 'normal', side: 'atk' }, { keep: true });
  ok(!!tape && tape.T.length === raw.length, `the tape holds all ${raw.length} snapshots (${(tape.length / 60000).toFixed(1)} min, ${((tape.P.byteLength + tape.H.byteLength + tape.T.byteLength) / 1e6).toFixed(1)} MB)`);
  let wrong = 0; for (let i = 0; i < raw.length; i += 7) if (norm(tape.msg(i)) !== norm(raw[i])) { if (!wrong++) console.log(norm(raw[i]), '\n', norm(tape.msg(i))); }
  ok(!wrong, 'and gives them back as the host sent them');
  const rounds = over.score.atk + over.score.def;
  ok(tape.rounds.length === rounds && tape.rounds.every((r, i) => r.n === i + 1 && r.winner && r.live > r.from && r.end > r.live && r.to >= r.end), `${tape.rounds.length} rounds, each with its start, its end and who won (the score says ${rounds})`);
  const kills = killsOf(tape), stats = over.stats.reduce((s, p) => s + p.kills, 0);
  ok(kills.length === stats, `${kills.length} kills (the results say ${stats})`);
  const clips = findHighlights(tape);
  for (const c of clips) console.log(`        ${c.best ? 'BEST ' : ''}${c.title} — ${c.name}: ${c.sub} [${c.score.toFixed(0)}] ${c.pieces.map(p => ((p.to - p.from) / 1000).toFixed(1) + ' s').join(' + ')}`);
  ok(clips.length >= REEL.min && clips.length <= REEL.max && clips[clips.length - 1].best && clips.slice(0, -1).every((c, i, a) => !i || a[i - 1].t <= c.t), `${clips.length} highlights in the order they happened, the best one last`);
  ok(clips.every(c => c.pieces.length && c.pieces.every((p, i) => p.to > p.from && p.from >= 0 && p.to <= tape.length && (!i || p.from > c.pieces[i - 1].to))), 'every clip is on the tape, its pieces in order');
  ok(clips.every(c => c.kills.every(k => c.pieces.some(p => k.t >= p.from + 300 && k.t <= p.to - 200))), 'every kill of a clip is shown, with the seconds before it');
  ok(clips.every(c => c.kills.every(k => tape.alive(Math.max(0, tape.at(k.t - 60)), c.who))), 'the player you watch is alive in it');
  const reel = reelTrack(tape, clips), full = fullTrack(tape);
  ok(reel.chapters.length === clips.length && reel.length > 5000 && reel.length < 120000, `the reel is ${(reel.length / 1000).toFixed(0)} s long`);
  ok(full.chapters.length === rounds && full.length < tape.length && full.length > tape.length * 0.7, `the whole match is ${(full.length / 60000).toFixed(1)} min with the waits cut short`);
  let off = 0; for (let p = 0; p < full.length; p += 977) if (Math.abs(full.place(full.time(p)) - p) > 1.5) off++;
  ok(!off, 'a place on the timeline and a time on the tape belong together, both ways');
  // every highlight's last kill once more: the tape stands still at the shot while the camera goes on (replaycam.js)
  const again = reel.cuts.filter(c => c.again);
  ok(again.length === clips.length && again.every((c, i) => c.chapter === i && c.from < c.slow && c.to > c.slow && c.slow === clips[i].last), 'every highlight ends with its last moment once more');
  ok(again.every((c, i) => !clips[i].kills.some(k => k.t === c.slow) === !c.hold) && again.filter(c => c.hold).every(({ from, hold: h, slow }) => h.t >= from && h.t <= slow && slow - h.t < 450 && h.ms >= 1000 && h.ms <= 1900 && h.who !== h.victim), 'time stands still at the shot');
  // ... with the shot fired and the one it hits still on their feet (this pretend clock gives a shot and its kill the same time, as Safari's and
  // Firefox's often do: they count whole milliseconds)
  ok(stands(tape, reel) === '', `at the shot it is fired, and nobody has fallen yet ${stands(tape, reel)}`);
  let back = 0; for (let p = 0, c = 0, t = reel.time(0); p < reel.length; p += 16) { const n = reel.cutAt(p), q = reel.time(p); if (n === c && (q < t || q - t > 16.001)) back++; if (reel.holding(reel.cuts[n], p) && Math.abs(q - reel.cuts[n].hold.t) > 0.01) back++; c = n; t = q; }
  ok(!back, 'and the tape never runs backwards or jumps inside a piece');
  const marks = marksOf(tape, full);
  ok(marks.every(m => m.p >= 0 && m.p <= full.length) && marks.filter(m => m.kind === 'kill' || m.kind === 'mine').length > kills.length * 0.9, `${marks.length} marks on the timeline`);
  // moving about: nobody jumps between two pictures, except at a new round
  let worst = 0, a = {}, b = {};
  for (const id of tape.ids(0)) for (let t = 5000; t < Math.min(tape.length, 200000); t += 16) {
    const p = tape.pose(id, t, a), q = tape.pose(id, t + 16, b);
    if (p && q && tape.rounds.every(r => Math.abs(r.from - t) > 200)) worst = Math.max(worst, Math.hypot(p.x - q.x, p.z - q.z));
  }
  ok(worst < 0.35, `players move smoothly (at most ${(worst * 100).toFixed(0)} cm from one picture to the next)`);
}

console.log('a deathmatch against bots, and one with doors');
for (const cfg of [{ kind: 'dm', map: 'quarry', level: 'hard', count: 5 }, { kind: 'dm', map: 'backroomsdm', level: 'normal', count: 4 }]) {
  const { tape, over } = game(cfg);
  const clips = findHighlights(tape), full = fullTrack(tape);
  for (const c of clips) console.log(`        ${c.best ? 'BEST ' : ''}${c.title} — ${c.name}: ${c.sub} [${c.score.toFixed(0)}]`);
  ok(!!tape && tape.dm && killsOf(tape).length === over.stats.reduce((s, p) => s + p.kills, 0), `${cfg.map}: ${killsOf(tape).length} kills on the tape`);
  ok(clips.length >= REEL.min && clips.every(c => c.kills.length && !/Round/.test(c.sub)), `${clips.length} highlights`);
  ok(full.chapters.length === 1 && full.length === tape.length, 'the whole match in one piece');
  // (the winning kill ends the match at once: no snapshot of the host shows it)
  const last = killsOf(tape).pop(), end = tape.T.length - 1, m = tape.msg(end), top = Math.max(...over.stats.map(p => p.kills));
  ok(tape.length - last.t > 1200 && !tape.alive(end, last.victim) && tape.alive(end, last.killer) && Math.max(...m.p.map(r => r[9])) === top, `the winning kill is on it, with ${((tape.length - last.t) / 1000).toFixed(1)} s to see it (${top} kills)`);
  // (shorter when they fall themselves right after it)
  ok(clips.every(c => c.pieces.every(p => { for (let i = Math.max(0, tape.at(p.from + 60)); tape.T[i] < Math.min(p.to, c.last); i++) if (!tape.alive(i, c.who)) return false; return true; })), 'none starts while the player is still waiting to come back');
  ok(clips.every(c => c.pieces.at(-1).to - c.kills.at(-1).t > 490), 'every highlight goes on a moment after its last kill');
  if (cfg.map === 'backroomsdm') ok(Array.isArray(tape.doors) && tape.doors.length > 0 && tape.events.some(e => e.m.t === 'door'), 'the doors are on it');
}

console.log('clocks: whole milliseconds, and fractions of one');
for (const [what, clock] of [['whole', t => Math.floor(t)], ['tenths', t => Math.round(t * 10) / 10]]) {
  // (each message is worked on a little later than the one before it: 0.05–1.1 ms, as measured in a browser)
  const { tape } = game({ kind: 'match', map: 'foundry', level: 'hard', side: 'def' }, { clock });
  let same = 0, after = 0, n = 0;
  for (const k of tape.events.filter(e => e.m.t === 'kill' && e.m.killer && e.m.killer !== e.m.victim && e.m.w !== 'bomb')) {
    const s = tape.events.filter(e => e.m.t === 'shot' && e.m.id === k.m.killer && e.t <= k.t + 5 && e.t > k.t - 400).pop(); n++;
    if (!s) continue; if (s.t === k.t) same++; if (s.t > k.t) after++;
  }
  ok(n > 10 && !same && !after, `${what}: each of ${n} kills comes after its shot (${same} at the same time, ${after} before it)`);
  const every = findMoments(tape).filter(m => m.kills.length).map(m => ({ who: m.who, kills: m.kills, last: m.kills.at(-1).t, pieces: [{ from: Math.max(0, m.kills.at(-1).t - 1000), to: m.kills.at(-1).t + 500 }] }));
  const reel = reelTrack(tape, every); ok(every.length > 5 && stands(tape, reel) === '', `${what}: ${every.length} instant replays stand still between the two ${stands(tape, reel)}`);
}

console.log('a bad connection');
{
  // up to 30 ms of jitter, and every ~20 s everything stops for 1.5 s and then arrives at once
  let stuck = 0;
  const late = () => { if (rand() < 0.0006) stuck = simNow + 1500; return Math.max(rand() * 30, stuck - simNow) + 40; };
  const { tape } = game({ kind: 'match', map: 'foundry', level: 'normal', side: 'def' }, { late });
  let min = 1e9, max = 0, long = 0; for (let i = 1; i < tape.T.length; i++) { const g = tape.T[i] - tape.T[i - 1]; min = Math.min(min, g); max = Math.max(max, g); if (g > 140) long++; }
  ok(min >= 48.9 && long <= 2, `snapshots are ${min.toFixed(0)}–${max.toFixed(0)} ms apart on the tape (${long} gaps)`);
  let order = 0; for (let i = 1; i < tape.events.length; i++) if (tape.events[i].t < tape.events[i - 1].t) order++;
  ok(!order, 'everything that happened is in order');
  // a kill and the snapshot that shows them dead still belong together
  const kills = tape.events.filter(e => e.m.t === 'kill');
  ok(kills.every(k => { const i = tape.at(k.t); return !tape.alive(Math.min(tape.T.length - 1, i + 2), k.m.victim); }), 'whoever is killed is dead in the next snapshot');
}

console.log('my own shots');
{
  const row = (id, x, team, alive = 1, ping = 80) => [id, x, 0, 5, 1.5, 0, alive, 100, 'ak47', 0, 0, team, 0, ping, 100, 1, 800];
  const R = new Recorder({ map: 'outpost', mode: 'wingman', roster: [{ id: 'a', name: 'Ann', team: 'atk' }, { id: 'b', name: 'Bob', team: 'def' }] }, 'a');
  let dead = false;
  for (let i = 0; i < 200; i++) {
    const now = 5000 + i * 50;
    if (i === 60) R.sent({ t: 'shot', w: 'ak47', o: [1, 1.6, 5], e: [[9, 1.6, 5]], s: 0, hits: [{ id: 'b' }] }, now);
    if (i === 61) { dead = true; R.message({ t: 'kill', killer: 'a', victim: 'b', w: 'ak47', head: true, from: [1, 1.6, 5] }, now + 12); }     // (62 ms after the shot, sooner than the ping says)
    R.message({ t: 'snap', ph: 'live', tl: 90, rd: 1, sc: [0, 0], bs: 20, b: [1, 'a', 0, 0, 0, 0, null, null, 10], p: [row('a', 1, 0), row('b', 9, 1, dead ? 0 : 1)] }, now + 12);
  }
  const tape = R.finish({ winner: 'atk', reason: 'elim', score: { atk: 1, def: 0 } }), shot = tape.events.find(e => e.m.t === 'shot'), kill = tape.events.find(e => e.m.t === 'kill');
  ok(shot && shot.m.id === 'a' && shot.t < kill.t && kill.t - shot.t < 80, `the shot is on the tape ${(kill.t - shot.t).toFixed(0)} ms before the kill`);
}

// ---------- made-up rounds: the right answer is known ----------
// script: [seconds, message] with players a, m (attackers) and x, y (defenders); a kill also marks them dead
function made(script, { me = 'a', over = { winner: 'atk', reason: 'elim', score: { atk: 9, def: 3 } }, secs = 60, mode = 'wingman', tl = () => 60 } = {}) {
  const teams = mode === 'dm' ? { a: 2, m: 2, x: 2, y: 2 } : { a: 0, m: 0, x: 1, y: 1 }, dead = new Set(), at = { a: [0, 0], m: [2, 0], x: [15, 0], y: [15, 4] };
  const R = new Recorder({ map: 'outpost', mode, roster: Object.keys(teams).map(id => ({ id, name: id.toUpperCase(), team: ['atk', 'def', 'ffa'][teams[id]] })) }, me);
  const S = script.slice().sort((p, q) => p[0] - q[0]);
  let ph = mode === 'dm' ? 'dm' : 'freeze', rd = 1;
  for (let i = 0; i < secs * 20; i++) {
    const now = i * 50;
    while (S.length && S[0][0] * 1000 <= now) {
      const m = S.shift()[1];
      if (m.t === 'round') { dead.clear(); ph = 'freeze'; rd = m.round; }
      if (m.t === 'phase') ph = m.phase;
      if (m.t === 'planted') ph = 'planted';
      if (m.t === 'kill') dead.add(m.victim);
      if (m.t === 'back') { dead.delete(m.id); continue; }
      R.message(m, now);
    }
    R.message({ t: 'snap', ph, tl: tl(now / 1000), rd, sc: [0, 0], bs: 0, b: [ph === 'planted' ? 3 : 1, 'a', 5, 0, 5, 0, null, null, 10], p: Object.keys(teams).map(id => [id, at[id][0], 0, at[id][1], 0, 0, dead.has(id) ? 0 : 1, 100, 'ak47', 0, 0, teams[id], 0, 30, 0, 0, 800]) }, now);
  }
  return R.finish(over);
}
const K = (killer, victim, o = {}) => ({ t: 'kill', killer, victim, w: 'ak47', head: false, from: [0, 1, 0], ...o });
const round = (n) => ({ t: 'round', round: n, spawns: {}, score: { atk: 0, def: 0 } }), live = { t: 'phase', phase: 'live' }, end = (winner, reason = 'elim') => ({ t: 'roundEnd', winner, reason, score: { atk: 1, def: 0 } });

console.log('which moments count');
{
  // an ace, with a quiet round before it
  let tape = made([[0, round(1)], [3, live], [10, K('x', 'm')], [14, K('a', 'x')], [20, K('y', 'a')], [20, end('def')], [26, round(2)], [29, live], [36, K('a', 'x', { head: true })], [38, K('a', 'y')], [38, end('atk')]]);
  let c = findHighlights(tape), top = c[c.length - 1];
  ok(top.title === 'Ace' && top.who === 'a' && /Round 2/.test(top.sub) && /1 headshot/.test(top.sub), `both enemies: "${top.title}" (${top.sub})`);
  ok(top.pieces.length === 1 && top.pieces[0].from >= 29000 - 1500 && top.pieces[0].to >= 39000, 'one clip from before the first kill to after the last');
  // alone against two, and won
  tape = made([[0, round(1)], [3, live], [8, K('x', 'm')], [15, K('a', 'x')], [31, K('a', 'y')], [31, end('atk')]]);
  c = findHighlights(tape); top = c[c.length - 1];
  ok(top.title === 'Ace: 1 against 2' && top.who === 'a', `the last one standing: "${top.title}"`);
  ok(top.pieces.length === 2, 'the 16 seconds between its kills are cut out');
  tape = made([[0, round(1)], [3, live], [6, K('a', 'x')], [8, K('y', 'm')], [15, K('a', 'y')], [15, end('atk')]]);
  ok(findMoments(tape).some(m => m.title === 'Ace' && m.who === 'a'), 'one before and one after the teammate fell: still an ace');
  // a teammate's death by a teammate's gun, the bomb's kills, falling over yourself: nothing to be proud of
  tape = made([[0, round(1)], [3, live], [8, K('a', 'm')], [10, K('a', 'a')], [12, { ...K(null, 'x'), w: 'bomb' }], [14, end('atk')]]);
  ok(!findHighlights(tape).length, 'team kills, own goals and the bomb are no highlights (nothing to show: an empty reel)');
  // defused at the last moment with an enemy alive
  tape = made([[0, round(1)], [3, live], [8, K('a', 'y')], [12, { t: 'planted', site: 'A', by: 'a', x: 5, y: 0, z: 5 }], [50, { t: 'defused', by: 'x' }], [50, end('def', 'defuse')]], { me: 'x', tl: (s) => (s > 12 ? Math.max(0, 52 - s) : 60) });
  c = findHighlights(tape); top = c[c.length - 1];
  ok(top.who === 'x' && /Defuse|1 against/.test(top.title) && /2\.\d s left/.test(top.sub) && /both enemies alive/.test(top.sub), `a late defuse: "${top.title}" (${top.sub})`);
  // after the round is over it no longer counts
  tape = made([[0, round(1)], [3, live], [8, K('a', 'x')], [9, end('atk', 'time')], [11, K('a', 'y')]]);
  ok(findMoments(tape).every(m => m.kills.length < 2), 'a kill after the round was decided is not part of it');
  // the spoon is a secret: never by name
  tape = made([[0, round(1)], [3, live], [8, { ...K('a', 'x'), w: 'spoon' }], [9, { ...K('a', 'y'), w: 'spoon' }], [9, end('atk')]]);
  c = findHighlights(tape);
  ok(c.length && !/spoon/i.test(JSON.stringify(c.map(q => [q.title, q.sub]))), 'the secret stays one');
  // mine is always in it, even if it isn't one of the best
  const busy = []; for (let r = 0; r < 8; r++) busy.push([r * 12, round(r + 1)], [r * 12 + 2, live], [r * 12 + 6, K('x', 'a')], [r * 12 + 7, K('x', 'm')], [r * 12 + 7, end('def')]);
  busy.push([96, round(9)], [98, live], [102, K('a', 'x')], [103, K('y', 'a')], [104, K('y', 'm')], [104, end('def')]);
  tape = made(busy, { secs: 112, over: { winner: 'def', reason: 'elim', score: { atk: 0, def: 9 } } });
  c = findHighlights(tape);
  ok(c.length === REEL.max && c.filter(q => q.who === 'a').length === 1 && c[c.length - 1].who === 'y', 'my own best moment is always in the reel, the best of the match still last');
  // dying straight after it: the clip ends with it
  const mine = c.find(q => q.who === 'a');
  ok(mine.pieces[mine.pieces.length - 1].to < 103400, 'and it stops when its player falls');
  // deathmatch: kills close together
  tape = made([[5, K('a', 'x')], [6, { t: 'back', id: 'x' }], [7, K('a', 'y')], [8, { t: 'back', id: 'y' }], [10, K('a', 'm')], [30, K('x', 'y')], [31, { t: 'back', id: 'y' }], [50, K('a', 'x')]], { mode: 'dm', over: { winner: 'a', reason: 'kills' } });
  c = findHighlights(tape);
  ok(c.some(q => q.title === 'Triple kill' && q.who === 'a') && c.some(q => q.title === 'The winning kill'), `deathmatch: ${c.map(q => `"${q.title}"`).join(', ')}`);
}

console.log('what gets a replay');
ok(recordable({ mode: 'dm' }) && recordable({ mode: 'wingman' }) && !recordable({ mode: 'wingman', practice: true }) && !recordable({ mode: 'br' }) && !recordable({ mode: 'kd' }), '2v2 and deathmatch, not the range or the other modes');
{ const R = new Recorder({ map: 'outpost', mode: 'dm', roster: [] }, 'a'); ok(R.finish({}) === null, 'a match that ended before it began leaves no tape'); }

console.log('the camera of the instant replay (replaycam.js)');
{
  // made-up kills between places that see each other, on three tight maps: it may ease in before a wall, never hop past one in one picture,
  // and it is on its way while time stands still (stuck behind a post, it stood still in 1 of 1500)
  const { Cameras } = await import('./replaycam.js'), { World, EYE } = await import('./world.js'), { resolveMap } = await import('./maps.js');
  let kills = 0, worst = 0, hops = 0, walls = 0, stuck = 0; const how = {};
  for (const m of ['foundry', 'canal', 'outpost']) {
    const W = new World(resolveMap(m));
    const spot = () => { for (;;) { const x = rand() * W.width, z = rand() * W.depth, y = W.groundAt(x, z, 1.5, 0.3); if (y > -1 && y < 6 && !W.blocked(x, z, 0.3, y, 0, 1.8)) return { x, y, z }; } };
    for (let n = 0; n < 3000;) {
      const K = spot(), V = spot(), d = Math.hypot(K.x - V.x, K.z - V.z), o = [K.x, K.y + EYE, K.z], e = [V.x, V.y + 1.3, V.z], f = e.map((q, i) => q - o[i]), L = Math.hypot(...f);
      if (d < 1.5 || d > 45 || W.trace(...o, f[0] / L, f[1] / L, f[2] / L, L).t < L - 0.01) continue;
      n++; kills++;
      const ms = Math.round(1000 + Math.min(900, d * 28)), who = { k: { ...K, yaw: Math.atan2(-f[0], -f[2]), pitch: 0 }, v: { ...V, yaw: 0, pitch: 0 } }, hit = 900 + ms;
      const cut = { p0: 0, from: 0, to: 2300, len: 2300 + ms, again: true, chapter: 0, hold: { t: 900, ms, who: 'k', victim: 'v', head: false, o, ends: [e.map((q, i) => q + f[i] / L * 3)] } };
      const g = { scene: { add() {} }, world: W, settings: {}, tracers: [], remotes: new Map(), playing: false, speed: 1, reel: true, chapter: 0, c: 0, watch: 'k', track: { cuts: [cut], chapters: [{ p: 0 }] }, rec: { pose: (id) => ({ ...who[id] }), events: [] } };
      for (const id of ['k', 'v']) g.remotes.set(id, { id, alive: true, rp: who[id], model: null });
      g.ragdolls = { chestOf: (id) => (id === 'v' && g.p > hit ? { x: V.x, y: V.y + Math.max(0.25, 1.2 - (g.p - hit) / 600), z: V.z } : null) };
      const C = new Cameras(g); let was = null, hop = 0, wall = 0, moved = 0;
      for (let p = 0; p < cut.len; p += p > hit && p < hit + 750 ? 5.8 : 16.7) {
        g.p = p; g.t = p < 900 ? p : Math.max(900, p - ms); g.remotes.get('v').alive = p <= hit;
        C.choose(1 / 60, !p); const q = C.view(1 / 60);
        if (was && was.spot === C.spot && was.other === C.other) hop = Math.max(hop, Math.hypot(q.x - was.x, q.y - was.y, q.z - was.z));
        if (was && g.t === 900) moved += Math.hypot(q.x - was.x, q.y - was.y, q.z - was.z);
        if (W.blocked(q.x, q.z, 0.02, q.y, 0, 0.02)) wall++;
        was = { x: q.x, y: q.y, z: q.z, spot: C.spot, other: C.other };
      }
      how[cut.plan.how] = (how[cut.plan.how] || 0) + 1; worst = Math.max(worst, hop); if (hop > 1.6) hops++; if (wall > 6) walls++; if (moved < 0.1) stuck++;
    }
  }
  ok(!hops && how.bullet > 1000 && how.round > 500, `${kills} kills (${Object.entries(how).map(([k, n]) => `${n} ${k}`).join(', ')}): ${hops ? `it jumps in ${hops} of them` : 'it never jumps'} (at most ${worst.toFixed(1)} m from one picture to the next)`);
  ok(walls < kills * 0.002, `and isn't in a wall (${walls} times)`);
  ok(!stuck, `it never stands still together with time (${stuck} times)`);
}

console.log(bad ? `${bad} FAILED` : 'replays: all checks passed');
process.exit(bad ? 1 : 0);
