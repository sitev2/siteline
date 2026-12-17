// node check_update_room.mjs — the game server side of updating in a room's lobby (update.js + server/server.mjs):
// a page that updates closes its connection without a goodbye, so the seat is held; the new page joins with the same
// name and takes it back. Checks the player is in the room once, the room leader stays the leader (and nobody else is
// told they lead meanwhile), and a room where everyone updates at once stays open. Runs the real server/server.mjs
// with a pretend 'ws' (nothing to install, no network). Exit code 1 if anything fails.
import { register } from 'node:module';
import { EventEmitter } from 'node:events';

// a pretend 'ws' package: server.mjs gets this instead
globalThis.__fakeWss = [];
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec === 'ws') return { url: 'data:text/javascript,' + encodeURIComponent(
      'import { EventEmitter } from "node:events";' +
      'export class WebSocketServer extends EventEmitter { constructor() { super(); this.clients = new Set(); globalThis.__fakeWss.push(this); } }' +
      'export default { WebSocketServer };'), shortCircuit: true };
    return next(spec, ctx);
  }`));
class FakeWS extends EventEmitter {
  constructor() { super(); this.readyState = 1; this.got = []; }
  send(t) { this.got.push(JSON.parse(t)); }
  ping() {}
  terminate() { this.gone(); }
  say(m) { this.emit('message', JSON.stringify(m)); }
  gone() { this.readyState = 3; this.emit('close'); }     // the page reloaded: the connection just closes
}

process.env.PORT = process.env.PORT || '18799';
const out = console.log; console.log = () => {};            // (the server's own log stays quiet)
await import('./server/server.mjs');
await new Promise(r => setTimeout(r, 100));

const wss = globalThis.__fakeWss[0];
const conn = () => { const w = new FakeWS(); wss.emit('connection', w, {}); return w; };
const last = (w, t) => [...w.got].reverse().find(m => m.t === t);
const room = (w) => { const r = last(w, 'roster') || last(w, 'welcome'); return r ? r.roster : []; };
const leader = (w) => (room(w).find(p => p.owner) || {}).name;
let bad = 0;
const ok = (c, t) => { out(c ? 'ok  ' : 'FAIL', t); if (!c) bad++; };

const a = conn(); a.say({ t: 'create', name: 'Ann' });
const code = last(a, 'room').code;
const b = conn(); b.say({ t: 'join', code, name: 'Ben' });
ok(leader(b) === 'Ann', 'Ann made the room and leads it; Ben joined');

a.gone();                                                   // Ann's page updates in the lobby
const seen = b.got.length;
const a2 = conn(); a2.say({ t: 'join', code, name: 'Ann' });
ok(room(a2).filter(p => p.name === 'Ann').length === 1 && room(a2).length === 2, 'Ann is back, in the room once (2 players)');
ok(leader(a2) === 'Ann' && leader(b) === 'Ann', 'Ann is still the room leader');
ok(!b.got.slice(seen).some(m => m.t === 'toast' && /room leader/.test(m.text)), 'Ben was never told "You are now the room leader"');

b.gone();                                                   // Ben's page updates
const b2 = conn(); b2.say({ t: 'join', code, name: 'Ben' });
ok(leader(b2) === 'Ann' && room(b2).length === 2, 'Ben is back too; Ann still leads');

a2.gone(); b2.gone();                                       // both update at the same moment
const a3 = conn(); a3.say({ t: 'join', code, name: 'Ann' });
const b3 = conn(); b3.say({ t: 'join', code, name: 'Ben' });
ok(!a3.got.some(m => m.t === 'error') && !b3.got.some(m => m.t === 'error') && room(b3).length === 2 && leader(b3) === 'Ann',
  'both updated at once: the room stayed open, both are back, Ann leads');

a3.say({ t: 'bye' });                                        // leaving on purpose is unchanged
ok(leader(b3) === 'Ben' && b3.got.some(m => m.t === 'toast' && /room leader/.test(m.text)), 'Ann leaving on purpose still hands the lead to Ben, as before');

out(bad ? `\n${bad} check(s) FAILED` : '\nall checks passed');
process.exit(bad ? 1 : 0);
