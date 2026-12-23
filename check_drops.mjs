// Guns on the floor keep the skin of whoever bought them, on the real host code with pretend players.
//   node check_drops.mjs [seed]
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
// (every random number comes from the seed, so a run that fails can be repeated)
let seed = Number(process.argv[2]) || 1;
Math.random = () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const { Server } = await import('./server.js'), { WEAPONS } = await import('./weapons.js');
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } else console.log('  ok', t); };
const tick = (S, secs) => { for (let t = 0; t < Math.round(secs * 20); t++) { simNow += 50; S.tick(); } };
const A = 'a'.repeat(16), B = 'b'.repeat(16);
const log = [];
const S = new Server({ send: (id, m) => log.push([id, typeof m === 'string' ? JSON.parse(m) : m]), practice: false, ownerId: 'a', localId: null });
S.addPlayer('a', 'Ann'); S.addPlayer('b', 'Ben'); S.addPlayer('c', 'Cat');
const say = (id, m) => S.receive(id, m), P = id => S.players.get(id);
const last = t => { for (let i = log.length - 1; i >= 0; i--) if (log[i][1].t === t) return log[i][1]; return null; };
say('a', { t: 'sk', k: A }); say('b', { t: 'sk', k: B });      // (Cat is a guest: no ticket)
ok(P('a').sk === A && P('b').sk === B && !P('c').sk, 'two players logged in, one guest');
say('a', { t: 'settings', mode: 'wingman', map: 'foundry' });
S.startMatch(); tick(S, 1);
ok(S.phase !== 'lobby', `a match is on (${S.phase})`);
const all = ['a', 'b', 'c'].map(P);
for (const p of all) p.money = 16000;
const gsOf = id => { S.broadcastRoster(); return last('roster').roster.find(p => p.id === id).gs; };
const drops = () => [...S.drops.values()].filter(d => d.kind === 'gun'), clear = () => { S.drops.clear(); };
const by = (p, w) => drops().find(d => d.w === w);
const stand = (p, d) => { p.x = d.x; p.y = d.y; p.z = d.z; };
const am = w => [WEAPONS[w].mag, WEAPONS[w].reserve || 0];
const [a, b, c] = all;
const gun = a.team === 'atk' ? 'ak47' : 'm4a4', gb = b.team === 'atk' ? 'ak47' : 'm4a4';

say('a', { t: 'buy', item: gun }); say('b', { t: 'buy', item: gb });
ok(a.inv.primary === gun && b.inv.primary === gb, 'both bought a rifle');
ok(!gsOf('a') && !gsOf('b'), 'bought guns are their own');
// Ann throws hers; Ben swaps his for it
say('a', { t: 'drop', w: gun, am: am(gun) });
let d = by(a, gun);
ok(d && d.sk === A, "Ann's gun lies there with Ann's skin");
ok(last('drops').list.some(e => e[2] === gun && e[7] === A), 'every screen is told so');
stand(b, d); log.length = 0; say('b', { t: 'pick', id: d.id, am: am(gb) });
ok(b.inv.primary === gun && JSON.stringify(gsOf('b')) === JSON.stringify({ primary: [gun, A] }), "Ben holds it and it still has Ann's skin");
const iR = log.findIndex(e => e[1].t === 'roster'), iI = log.findIndex(e => e[0] === 'b' && e[1].t === 'inv');
ok(iR >= 0 && iR < iI, 'the skin is known before the gun is in hand');
const d2 = drops().find(x => x.w === gb && x.sk === B);
ok(!!d2, "Ben's own gun is on the floor with Ben's skin");
// Ben dies: both the gun he picked up and nothing of his own skin
clear(); S.kill(b, null, gun, false);
d = by(b, gun);
ok(d && d.sk === A, "Ben dies: the gun he had picked up still has Ann's skin");
ok(!b.gs || !b.gs.primary, 'Ben no longer has it');
// Ann gets her own back
stand(a, d); say('a', { t: 'pick', id: d.id });
ok(a.inv.primary === gun && !gsOf('a'), 'Ann has her own gun back');
// the guest's gun is plain in Ann's hands
clear(); S.addDrop('gun', gun, S.throwSpot(c), 'c', am(gun), null, S.gunTicket(c, 'primary'));
d = by(c, gun); ok(d.sk === null, "a guest's gun is plain");
stand(a, d); say('a', { t: 'pick', id: d.id, am: am(gun) });
ok(JSON.stringify(gsOf('a')) === JSON.stringify({ primary: [gun, null] }), "a guest's gun stays plain in Ann's hands");
// buying a new one: her own skin again; giving it back: the plain one again
const other = a.team === 'atk' ? 'galil' : 'm4a1s';
S.phase = 'buy'; a.money = 16000; const zone = S.canBuy; S.canBuy = () => true;
say('a', { t: 'buy', item: other });
if (a.inv.primary === other) {
  ok(!gsOf('a'), 'a newly bought gun is her own');
  say('a', { t: 'refund', item: other });
  if (a.inv.primary === gun) ok(JSON.stringify(gsOf('a')) === JSON.stringify({ primary: [gun, null] }), 'giving it back: the plain gun again'); else console.log('  (not given back:', a.inv.primary, ')');
} else ok(false, `could not buy ${other} (${S.phase})`);
S.canBuy = zone;
// a new round without dying keeps it; a fresh loadout starts clean
S.resetLoadout(a); ok(!a.gs && !gsOf('a'), 'a fresh loadout has no borrowed skins');
// a bot's gun has none, even after a real player's was picked up by it
const bot = { bot: true, sk: null, inv: { primary: 'ak47' }, gs: null }; ok(S.gunTicket(bot, 'primary') === null, "a bot's gun is plain");

// ---- reloading, told to every screen ----
const flags = id => { const s = S.snapshot() || last('snap'); return Object.values(s).find(v => Array.isArray(v) && Array.isArray(v[0])).find(e => e[0] === id)[15]; };
a.alive = true;
for (const [rl, want] of [[0, 0], [1, 64], [2, 320], [true, 64]]) { a.rl = 0; S.onState(a, { rd: S.round, x: a.x, y: a.y, z: a.z, yaw: 0, pitch: 0, w: a.w, rl }); ok((flags('a') & 320) === want, `rl ${rl}: the snapshot says ${flags('a') & 320}`); }

// bot matches: bots reload where everyone can see it (three of up to 5 minutes, two of them with easy bots: hard ones hit too
// often to run a gun empty much). Watched until the match is over (everybody stands still then, some in the middle of a
// reload), and a dead bot isn't reloading, as in the snapshot
{
  let tac = 0, empty = 0, stuck = 0;
  for (let n = 0; n < 3; n++) {
    const T = new Server({ send: () => {}, practice: false, ownerId: 'a', localId: null });
    T.addPlayer('a', 'Ann'); T.startBotGame({ kind: 'dm', map: 'quarry', bots: 5, level: n ? 'easy' : 'hard' });
    const since = new Map();
    for (let i = 0; i < 20 * 300 && T.phase !== 'over'; i++) { simNow += 50; T.tick(); for (const p of T.players.values()) { if (!p.bot) continue; if (p.rl && p.alive) { if (!since.has(p.id)) { since.set(p.id, simNow); p.rl === 2 ? empty++ : tac++; } if (simNow - since.get(p.id) > 5000) stuck++; } else since.delete(p.id); } }
  }
  ok(tac + empty > 15 && empty > 0, `bots in 3 matches: ${tac} reloads with rounds left, ${empty} from empty`);
  ok(!stuck, 'none of them reloads for ever');
}
console.log(bad ? `${bad} FAILED` : 'dropped guns: all checks passed');
process.exit(bad ? 1 : 0);
