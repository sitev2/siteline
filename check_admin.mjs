// Admin cheat panel (v13.2): only a seat the database confirms as admin gets admOk and god mode, on the real host code
// (server.js) with a pretend database; and the client-side switches in adminpanel.js.
//   node check_admin.mjs
let simNow = 0;
globalThis.performance = { now: () => simNow };
globalThis.setInterval = () => 0;
// pretend database: admin_claim stores codes for admins, admin_check answers once
const claimed = new Map();      // nonce → user
const ADMINS = new Set(['test123']);
const calls = [];
globalThis.fetch = async (url, opt) => {
  const body = JSON.parse(opt.body);
  calls.push({ url, body });
  if (!/\/rpc\/admin_check$/.test(url)) return { ok: false, json: async () => null };
  const u = claimed.get(body.p_nonce);
  claimed.delete(body.p_nonce);
  return { ok: true, json: async () => !!u && ADMINS.has(u) };
};
const { Server } = await import('./server.js');
const P = await import('./adminpanel.js');
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } else console.log('  ok', t); };
const flush = () => new Promise(r => setTimeout(r, 0));

const sent = [];
const S = new Server({ send: (id, msg) => sent.push({ id, msg }), practice: false, ownerId: 'a', localId: null });
S.addPlayer('a', 'Ann');
S.addPlayer('b', 'test123');      // a guest who only CALLS themselves test123
S.addPlayer('c', 'Cleo');         // logged in as the real test123 account
const nonceOf = (id) => (sent.find(s => s.id === id && s.msg.t === 'admNonce') || {}).msg?.n;
ok(['a', 'b', 'c'].every(id => /^[a-z0-9]{24}$/.test(nonceOf(id) || '')), 'every seat gets its own 24-character code');
ok(new Set(['a', 'b', 'c'].map(nonceOf)).size === 3, 'the codes are all different');
ok(sent.filter(s => s.msg.t === 'admNonce').every(s => s.msg.n === nonceOf(s.id)), 'a code is sent only to its own seat');

// cheat before being confirmed: ignored
S.receive('b', { t: 'cheat', god: true });
ok(!S.players.get('b').god, 'god mode refused before the database confirms the seat');

// the guest named test123 says "adm" without an admin account (it can't claim the code): refused
S.receive('b', { t: 'adm' }); await flush(); await flush();
ok(!S.players.get('b').admin && !sent.some(s => s.id === 'b' && s.msg.t === 'admOk'), 'the name test123 alone unlocks nothing');
// it can't try again with the same code
const before = calls.length;
S.receive('b', { t: 'adm' }); await flush();
ok(calls.length === before, 'one database check per seat');

// the real admin account claims its seat's code, then says "adm": confirmed
claimed.set(nonceOf('c'), 'test123');
S.receive('c', { t: 'adm' }); await flush(); await flush();
const c = S.players.get('c');
ok(c.admin && sent.some(s => s.id === 'c' && s.msg.t === 'admOk'), 'the admin account is confirmed (admOk)');
ok(calls.some(x => x.body.p_nonce === nonceOf('c')), 'the host checked exactly that seat\'s code');

// someone else replaying the admin's code on their own seat: the database already used it up
S.receive('a', { t: 'adm' }); await flush(); await flush();
ok(!S.players.get('a').admin, 'another seat is not confirmed');

// god mode: guns and the bomb don't hurt the confirmed admin
S.receive('c', { t: 'cheat', god: true });
ok(c.god, 'god mode on for the confirmed admin');
c.alive = true; c.hp = 100;
S.damage(c, S.players.get('a'), { hp: 80, armor: 0, part: 'chest' }, 'ak47', [0, 0, 0]);
ok(c.hp === 100, 'a gun hit does nothing with god mode on');
S.receive('c', { t: 'cheat', god: false });
S.damage(c, S.players.get('a'), { hp: 30, armor: 0, part: 'chest' }, 'ak47', [0, 0, 0]);
ok(c.hp === 70, 'with god mode off the hit counts again');
const a = S.players.get('a'); a.alive = true; a.hp = 100;
S.damage(a, c, { hp: 30, armor: 0, part: 'chest' }, 'ak47', [0, 0, 0]);
ok(a.hp === 70, 'other players still take damage normally');

// client side (adminpanel.js): nothing works until the host confirms; a cheated game pays nothing
const out = [];
P.setSender(m => out.push(m));
P.resetRoom();
P.set('wall', true);
ok(!P.cheat('wall'), 'switches do nothing before the host confirms the account');
P.newGame();
ok(!P.usedThisGame(), 'an unconfirmed game still pays');
P.setVerified(true);
ok(P.cheat('wall') && P.usedThisGame(), 'once confirmed, the wall hack works and the game pays nothing');
P.set('wall', false);
P.newGame();
ok(!P.usedThisGame(), 'the next game with every cheat off pays again');
P.set('god', true);
ok(out.some(m => m.t === 'cheat' && m.god === true) && P.usedThisGame(), 'god mode tells the host, and that game pays nothing');
P.set('god', false);
P.resetRoom();
ok(!P.cheat('speed') && !P.isVerified(), 'a new room needs confirming again');

console.log(bad ? `${bad} FAILED` : 'admin panel: all checks passed');
process.exit(bad ? 1 : 0);
