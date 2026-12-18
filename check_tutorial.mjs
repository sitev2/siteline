// The tutorial (tutorial.js) on the real host code: the range it starts is empty, the targets it adds stand still and
// count as your kills, and the bomb you carry can be planted at A. (The coach card itself is browser-only.)
//   node check_tutorial.mjs
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
const { Server } = await import('./server.js');
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } else console.log('  ok', t); };
const tick = (S, secs) => { for (let t = 0; t < Math.round(secs * 20); t++) { simNow += 50; S.tick(); } };

const sent = [];
const S = new Server({ send: (id, m) => sent.push(m), practice: true, ownerId: 'host', localId: 'host' });
S.addPlayer('host', 'Me');
S.startBotGame({ kind: 'range', map: 'outpost', count: 0, behavior: 'still', level: 'easy', tutorial: true });
tick(S, 0.5);
const me = S.players.get('host');
ok(S.phase === 'practice' && S.settings.map === 'outpost', 'the practice range on Outpost');
ok([...S.players.values()].filter(p => p.dummy).length === 0, 'no targets until the tutorial adds them');
ok(me.alive && me.team === 'atk', 'you are an attacker, alive');
ok(S.bomb.state === 'carried' && S.bomb.carrier === 'host', 'you carry the bomb');

// three still targets, as tutorial.js adds them
const w = S.world, ids = [];
for (let k = 0; k < 3; k++) {
  const x = me.x + 3 * k - 3, z = me.z - 10;
  const p = S.addBot('def', { dummy: true, home: [x, z], x, y: w.groundAt(x, z, 0.38, 0), z, alive: true, yaw: 0, armor: 0, helmet: false, inv: { primary: null, secondary: 'usp' } },
    { kind: 'range', behavior: 'still', level: 'easy' }, ' (target)');
  p.w = 'usp';
  ids.push(p.id);
}
S.broadcastRoster();
tick(S, 2);
ok(ids.every(id => { const p = S.players.get(id); return p.alive && Math.hypot(p.x - p.home[0], p.z - p.home[1]) < 0.01; }), 'targets stay where they were put');
ok(me.alive && me.hp === 100, 'targets do not shoot back');
sent.length = 0;
const t0 = S.players.get(ids[0]);
S.kill(t0, me, 'glock', true);
const km = sent.find(m => m && m.t === 'kill');
ok(km && km.killer === 'host' && km.victim === ids[0], 'a target kill is reported as yours');
tick(S, 3.5);
ok(t0.alive, 'a target comes back 3 s later');

// plant at A
const A = w.sites.A;
Object.assign(me, { x: A.x, z: A.z, y: w.groundAt(A.x, A.z, 0.38, 0), use: true, moved: 0 });
sent.length = 0;
for (let t = 0; t < 100 && S.bomb.state !== 'planted'; t++) { me.use = true; me.moved = 0; tick(S, 0.05); }
ok(S.bomb.state === 'planted' && sent.some(m => m && m.t === 'planted' && m.by === 'host'), 'the bomb plants at A and says who planted it');
console.log(bad ? `${bad} FAILED` : 'tutorial: all checks passed');
process.exit(bad ? 1 : 0);
