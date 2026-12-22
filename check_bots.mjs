// Plays fast bot-vs-bot games with no graphics, to check bot changes work and see how rounds go.
//   node check_bots.mjs                      → 3 bomb matches on outpost, normal bots
//   node check_bots.mjs foundry hard 5       → 5 matches on foundry with hard bots
//   node check_bots.mjs quarry normal 2 dm   → 2 deathmatches on quarry
//   node check_bots.mjs aim [seed]           → checks (exit code 1 if one fails): bots aim at the part of you they can see (over a
//                                              crate only the head), nobody stands about with empty guns, no long standoffs
let simNow = 0;
globalThis.performance = { now: () => simNow };   // run the game clock as fast as the computer can
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
const [map = 'outpost', level = 'normal', n = '3', kind = 'match'] = process.argv.slice(2);
if (map === 'aim') {
  let seed = Number(process.argv[3]) || 1, bad = 0;
  Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const ok = (c, t) => { console.log(c ? '  ok  ' : '  FAIL', t); if (!c) bad++; };
  const game = (map, level, count) => { const S = new Server({ send: () => {}, practice: false, ownerId: 'a', localId: null }); S.addPlayer('a', 'Ann'); S.startBotGame({ kind: 'dm', map, level, count }); return S; };
  // wherever two people can see each other, the bot aims where a bullet gets through
  for (const map of ['quarry', 'railyard', 'foundry']) {
    const S = game(map, 'hard', 3), b = [...S.bots.values()][0], q = S.players.get('a'), nav = S.navGrid();
    const put = (p) => { const i = nav.randomNode(); p.x = nav.x[i] + 0.07 * Math.random() + 0.01; p.y = nav.y[i]; p.z = nav.z[i] + 0.07 * Math.random() + 0.01; };    // (off the grid: a line right through a corner can come out either way)
    let seen = 0, wrong = 0, crate = 0;
    for (let k = 0; k < 6000; k++) {
      put(b.p); put(q);
      const d = Math.hypot(q.x - b.p.x, q.z - b.p.z);
      if (d < 3 || !b.canSee(q)) continue;
      seen++;
      for (const head of [false, true]) {
        b.aimHead = head;
        const ey = b.p.y + 1.62, h = b.aimHeight(q), way = (up) => {
          const dy = q.y + up - ey, l = Math.hypot(d, dy), t = S.world.trace(b.p.x, ey, b.p.z, (q.x - b.p.x) / l, dy / l, (q.z - b.p.z) / l, l);
          return (!t.solid || t.t >= l - 0.3) && !t.pen.some(([a]) => a < l - 0.3);
        };
        if (!head && !way(1.2)) crate++;
        if (!way(h) && [1, 1.2, 1.6].some(way)) wrong++;
      }
    }
    ok(seen > 300 && !wrong, `${map}: of ${seen} times a bot saw someone, it aimed at cover ${wrong} times (the chest was hidden ${crate} times)`);
  }
  // you (standing still) and three bots: they keep fighting
  for (const level of ['easy', 'normal', 'hard']) {
    let worst = 0, dry = 0, kills = 0;
    for (let g = 0; g < 10; g++) {
      const S = game('quarry', level, 3), empty = new Map();
      let last = simNow, lk = 0;
      for (let i = 0; i < 20 * 300 && S.phase === 'dm'; i++) {
        simNow += 50; S.tick();
        let k = 0;
        for (const p of S.players.values()) {
          k += p.kills;
          if (!p.bot) continue;
          const guns = ['primary', 'secondary'].filter(s => p.inv[s]), none = p.alive && guns.every(s => p.ammo[s] && p.ammo[s][0] + p.ammo[s][1] === 0);
          empty.set(p.id, none ? (empty.get(p.id) || 0) + 0.05 : 0); dry = Math.max(dry, empty.get(p.id));
        }
        if (k !== lk) { lk = k; last = simNow; }
        worst = Math.max(worst, (simNow - last) / 1000);
      }
      kills += lk;
    }
    ok(worst < 90 && dry < 2, `quarry, ${level}: 10 games, ${kills} kills, never longer than ${worst.toFixed(0)} s without one, never ${dry < 0.1 ? 'out of bullets' : `out of bullets for more than ${dry.toFixed(1)} s`}`);
  }
  console.log(bad ? `${bad} FAILED` : 'bots aiming: all checks passed');
  process.exit(bad ? 1 : 0);
}
for (let m = 1; m <= +n; m++) {
  const S = new Server({ send: () => {}, practice: false, ownerId: 'nobody', localId: null });
  S.startBotGame({ kind, map, level, side: 'atk', count: 4 });
  const ends = {};
  let lastPhase = '', plants = 0;
  const endRound = S.endRound.bind(S);
  S.endRound = (winner, reason, ...rest) => { ends[`${winner} ${reason}`] = (ends[`${winner} ${reason}`] || 0) + 1; return endRound(winner, reason, ...rest); };
  for (let i = 0; i < 20 * 60 * 40 && S.phase !== 'over'; i++) {
    simNow += 50;
    S.tick();
    // (bot games keep the 'live' phase after a plant, so watch the bomb itself)
    const st = S.bomb && S.bomb.state;
    if (st !== lastPhase) { if (st === 'planted') plants++; lastPhase = st; }
  }
  const players = [...S.players.values()].map(p => `${p.name} ${p.kills}/${p.deaths}`).join(', ');
  if (kind === 'dm') console.log(`game ${m}: ${players}`);
  else console.log(`match ${m}: squads ${S.squadScore[0]}-${S.squadScore[1]}, plants ${plants}, round ends ${JSON.stringify(ends)}\n   ${players}`);
}
process.exit(0);
