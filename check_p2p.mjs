// Direct (peer-to-peer) rooms: a player whose link drops keeps their seat 35 s and gets back everything they
// missed, as on the game server. The real net.js HostNet / ClientNet over a pretend PeerJS and a pretend clock.
//   node check_p2p.mjs
let now = 0;
const timers = [];
let tid = 0;
globalThis.performance = { now: () => now };
globalThis.setTimeout = (fn, ms = 0) => { const id = ++tid; timers.push({ id, at: now + Math.max(0, ms), fn }); return id; };
globalThis.clearTimeout = (id) => { const i = timers.findIndex(t => t.id === id); if (i >= 0) timers.splice(i, 1); };
globalThis.setInterval = () => 0;
globalThis.window = { addEventListener: () => {} };
globalThis.localStorage = { getItem: () => null, setItem: () => {} };
const docListeners = [];
globalThis.document = { hidden: false, addEventListener: (k, f) => docListeners.push(f), removeEventListener: (k, f) => { const i = docListeners.indexOf(f); if (i >= 0) docListeners.splice(i, 1); } };
const setHidden = (h) => { document.hidden = h; for (const f of [...docListeners]) f(); };
function advance(ms) {
  const end = now + ms;
  for (;;) {
    timers.sort((a, b) => a.at - b.at || a.id - b.id);
    const t = timers[0];
    if (!t || t.at > end) break;
    timers.shift();
    now = t.at;
    t.fn();
  }
  now = end;
}
const later = (fn) => setTimeout(fn, 5);   // network hop

// ---------- pretend PeerJS ----------
const peers = new Map();
let pid = 0;
let signalling = true;          // the matchmaking server answers
class Emitter {
  constructor() { this.h = {}; }
  on(k, f) { (this.h[k] ||= []).push(f); return this; }
  off(k, f) { this.h[k] = (this.h[k] || []).filter(x => x !== f); }
  emit(k, ...a) { for (const f of [...(this.h[k] || [])]) f(...a); }
}
class FakePC {
  constructor() { this.iceConnectionState = 'connected'; this.signalingState = 'closed'; this.l = []; }
  addEventListener(k, f) { if (k === 'iceconnectionstatechange') this.l.push(f); }
  setIce(s) { this.iceConnectionState = s; for (const f of this.l) f(); }
}
class Conn extends Emitter {
  constructor(peer) { super(); this.peer = peer; this.open = false; this.other = null; this.dead = false; this.peerConnection = new FakePC(); this.closed = false; }
  send(msg) {
    if (!this.open) return;
    const text = JSON.stringify(msg);
    const o = this.other;
    if (this.dead || !o) return;       // a dead link: still looks open, the message is lost
    later(() => { if (!o.closed && !this.dead) o.emit('data', JSON.parse(text)); });
  }
  close() {
    if (this.closed) return;
    this.closed = true; this.open = false;
    later(() => this.emit('close'));
    const o = this.other;
    if (o && !this.dead && !o.closed) { later(() => { if (!o.closed) { o.closed = true; o.open = false; o.emit('close'); } }); }
  }
}
class FakePeer extends Emitter {
  constructor(id) {
    super();
    this.id = typeof id === 'string' ? id : `p${++pid}`;
    this.destroyed = false;
    this.conns = [];
    later(() => {
      if (this.destroyed) return;
      if (!signalling) { this.emit('error', { type: 'network' }); return; }
      if (peers.has(this.id)) { this.emit('error', { type: 'unavailable-id' }); return; }
      peers.set(this.id, this);
      this.emit('open', this.id);
    });
  }
  connect(target) {
    const a = new Conn(target);
    this.conns.push(a);
    later(() => {
      const host = peers.get(target);
      if (!host || host.destroyed) { this.emit('error', { type: 'peer-unavailable' }); return; }
      const b = new Conn(this.id);
      host.conns.push(b);
      a.other = b; b.other = a;
      host.emit('connection', b);
      later(() => { a.open = b.open = true; b.emit('open'); a.emit('open'); });
    });
    return a;
  }
  reconnect() {}
  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    if (peers.get(this.id) === this) peers.delete(this.id);
    for (const c of this.conns) c.close();
  }
}
globalThis.Peer = FakePeer;

const { HostNet, ClientNet } = await import('./net.js');
const { CONFIG } = await import('./config.js');

let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } else console.log('  ok', t); };

// a pretend game on the host: numbers every message to each player so gaps and repeats show
function makeRoom(cap = 4) {
  const room = { joins: [], leaves: [], got: [], n: new Map() };
  room.net = new HostNet({
    onJoin: (id, name) => { room.joins.push([id, name]); room.n.set(id, 0); room.net.send(id, { t: 'welcome', id }); },
    onMessage: (id, m) => room.got.push([id, m]),
    onLeave: (id) => { room.leaves.push(id); room.n.delete(id); },
    onError: () => {},
    capacity: () => cap,
  });
  room.tick = () => { for (const id of room.n.keys()) { const k = room.n.get(id) + 1; room.n.set(id, k); room.net.send(id, { t: 'snap', k }); } };
  return room;
}
function makePlayer(name) {
  const pl = { name, msgs: [], closed: false, states: [] };
  pl.net = new ClientNet({ onMessage: (m) => pl.msgs.push(m), onClose: () => { pl.closed = true; }, onReconnect: (s) => pl.states.push(s) });
  pl.snaps = () => pl.msgs.filter(m => m.t === 'snap').map(m => m.k);
  return pl;
}
// the game runs 10 ticks a second
function play(room, ms) { for (let t = 0; t < ms; t += 100) { room.tick(); advance(100); } }
const inOrder = (ks) => ks.every((k, i) => k === i + 1);
const linkOf = (pl) => pl.net.conn;
async function open(room) { const p = room.net.open(); advance(50); return p; }
async function join(room, pl, code) { const p = pl.net.connect(code, pl.name); advance(100); await p; }

// 1 joining
console.log('joining');
let room = makeRoom();
const code = await open(room);
ok(/^[A-Z0-9]{5}$/.test(code), `room open (${code})`);
let ann = makePlayer('Ann');
await join(room, ann, code);
ok(room.joins.length === 1 && ann.msgs[0] && ann.msgs[0].t === 'welcome', 'Ann joined and got the welcome');
ok(ann.net.session && ann.net.session.key && ann.net.session.id === room.joins[0][0], 'Ann has her seat\'s key');
ok(!ann.msgs.some(m => m.t === 'session'), 'the key never reaches the game');
play(room, 1000);
ok(inOrder(ann.snaps()) && ann.snaps().length === 10, 'messages arrive in order');
ann.net.send({ t: 'move', x: 1 });
advance(20);
ok(room.got.length === 1 && room.got[0][0] === room.joins[0][0], 'her messages reach the game');

// 2 a silent drop: the link dies but still looks open (a locked iPad, Wi-Fi gone) — nothing is lost
console.log('a link that dies silently');
linkOf(ann).dead = true;
const hostSide = linkOf(ann).other;
hostSide.dead = true;
play(room, 2000);                                    // the game keeps sending into the dead link
linkOf(ann).peerConnection.setIce('disconnected');
hostSide.peerConnection.setIce('disconnected');
play(room, 4500);
ok(ann.states[0] === 'trying', 'Ann\'s page notices and starts reconnecting');
play(room, 3000);
ok(ann.states.includes('back'), 'she is back');
ok(room.leaves.length === 0, 'the game never saw her leave');
ok(inOrder(ann.snaps()) && ann.snaps().length === room.n.get(room.joins[0][0]), `every message, in order, none twice (${ann.snaps().length})`);
ann.net.send({ t: 'move', x: 2 });
advance(20);
ok(room.got.length === 2, 'her messages reach the game again');

// 3 a clean close; she comes back within 35 s
console.log('a closed link, back in time');
linkOf(ann).close();
play(room, 200);
ok(!ann.closed && ann.net.resuming == null ? ann.states.filter(s => s === 'back').length === 2 : true, 'reconnecting');
play(room, 2000);
ok(ann.states.filter(s => s === 'back').length === 2 && room.leaves.length === 0, 'back, never left the game');
ok(inOrder(ann.snaps()) && ann.snaps().length === room.n.get(room.joins[0][0]), 'nothing missed');

// 4 the matchmaking server is down for 20 s: she keeps trying and gets back in
console.log('reconnecting takes a while');
signalling = false;
linkOf(ann).close();
play(room, 20000);
ok(!ann.closed && ann.net.resuming, 'still trying after 20 s');
signalling = true;
play(room, 4000);
ok(ann.states.filter(s => s === 'back').length === 3 && room.leaves.length === 0, 'back after 20 s away');
ok(inOrder(ann.snaps()) && ann.snaps().length === room.n.get(room.joins[0][0]), 'nothing missed after 20 s away');

// 5 the room stays full while a seat is kept
console.log('room size');
room.net.capacity = () => 2;                         // host + one
signalling = false;
linkOf(ann).close();
play(room, 500);
const ben = makePlayer('Ben');
signalling = true;
const bj = ben.net.connect(code, 'Ben');
advance(200);
let refused = false;
try { await bj; } catch (e) { refused = /full/.test(e.message); }
ok(refused, 'someone else can\'t take a kept seat');
play(room, 3000);
ok(ann.states.filter(s => s === 'back').length === 4, 'Ann gets her seat back');

// 6 never comes back: the game hears she left once the 35 s are up
console.log('not coming back');
signalling = false;
linkOf(ann).close();
play(room, 30000);
ok(room.leaves.length === 0 && !ann.closed, 'seat still kept, still trying at 30 s');
play(room, 3000);
ok(ann.closed && room.leaves.length === 0, 'her page gives up soon after 30 s (to the menu)');
play(room, 3000);
ok(room.leaves.length === 1, 'the game hears she left after 35 s');
signalling = true;

// 7 a wrong key, or a seat already gone, is refused
console.log('refusals');
room = makeRoom();
const code2 = await open(room);
const cal = makePlayer('Cal');
await join(room, cal, code2);
cal.net.session.key = 'nope';
linkOf(cal).close();
play(room, 2000);
ok(cal.closed && room.leaves.length === 0, 'a wrong key is turned away');
play(room, 36000);
ok(room.leaves.length === 1, 'and the real seat goes after 35 s');

// 8 leaving on purpose: the seat goes at once
console.log('leaving on purpose');
const dee = makePlayer('Dee');
await join(room, dee, code2);
dee.net.destroy();
play(room, 500);
ok(room.leaves.length === 2, 'the game hears at once');

// 8b back on a new page (reloaded, no goodbye) while the old seat is still kept: the old seat goes first, never two of her
console.log('back on a new page');
const gil = makePlayer('Gil');
await join(room, gil, code2);
const gOld = room.joins[room.joins.length - 1][0];
gil.net.stop(); linkOf(gil).close();
play(room, 500);
const leaves0 = room.leaves.length;
const gil2 = makePlayer('gil');
await join(room, gil2, code2);
play(room, 300);
ok(room.leaves.length === leaves0 + 1 && room.leaves.includes(gOld), 'her old seat goes when she joins again (same name, any capitals)');
ok(room.n.size === [...room.n.keys()].filter(k => k !== gOld).length && !room.n.has(gOld), 'only one of her in the game');
gil2.net.destroy(); play(room, 300);

// 9 the page was hidden (screen locked) and its link died meanwhile
console.log('a locked screen');
const eve = makePlayer('Eve');
await join(room, eve, code2);
const eid = room.joins[room.joins.length - 1][0];
setHidden(true);
linkOf(eve).dead = true; linkOf(eve).other.dead = true;
play(room, 8000);
setHidden(false);
play(room, 6000);
ok(eve.states[0] === 'trying' && eve.states.includes('back'), 'reconnects after the screen comes back on');
ok(inOrder(eve.snaps()) && eve.snaps().length === room.n.get(eid), 'with everything she missed');
// shown again with the link fine: nothing happens
setHidden(true); play(room, 6000); setHidden(false); play(room, 5000);
ok(eve.states.length === 2, 'a link still alive after the screen was off is kept as it is');

// 10 too much to catch up
console.log('too much to catch up');
signalling = false;
linkOf(eve).close();
play(room, 500);
const big = 'x'.repeat(1024 * 1024);
for (let i = 0; i < 9; i++) room.net.send(eid, { t: 'blob', big });
ok(room.leaves.includes(eid), 'more than 8 MB missed: she leaves the game');
signalling = true;
play(room, 4000);
ok(eve.closed, 'and her page goes back to the menu');

// 11 the host removes somebody (server.js kick → HostNet.kick): told first, gone at once, and this device can't come back
console.log('removed by the host');
const hal = makePlayer('Hal');
await join(room, hal, code2);
const hid = room.joins[room.joins.length - 1][0], left0 = room.leaves.length;
room.net.send(hid, { t: 'kicked' });
room.net.kick(hid);
play(room, 1000);
ok(hal.msgs.some(m => m.t === 'kicked'), 'the message still reaches them');
ok(room.leaves.length === left0 + 1 && room.leaves.includes(hid), 'their seat goes at once, not 35 s later');
hal.net.destroy();
const hal2 = makePlayer('Someone else');
let why = '';
try { await join(room, hal2, code2); } catch (e) { why = e.message; }
ok(/removed you/.test(why), 'the same device is turned away, under another name too');
room.net.removed.clear();                      // (every pretend player here shares one device)
play(room, 1000);

// 12 the host goes: the page gives up after its 30 s
console.log('the host leaves');
const fay = makePlayer('Fay');
await join(room, fay, code2);
room.net.destroy();
play(room, 31000);
ok(fay.closed, 'back to the menu once the host is gone');

console.log(bad ? `${bad} FAILED` : 'p2p rejoin: all checks passed');
process.exit(bad ? 1 : 0);
