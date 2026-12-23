// node check_open.mjs — open games and removing a player, on the real server/server.mjs with a pretend 'ws' (the list itself
// over real HTTP on this computer) and the screen's own reading of the list (opengames.js). Checks: rooms start closed and
// only the leader opens them; what the list says and what it never says; full, empty and left rooms are off it; removing
// someone (only the leader, not a bot, not themselves), in the lobby and in every kind of game, and that the same device
// can't come back while others with the same name can; a namesake on another device never gets a held seat.
import { register } from 'node:module';
import { EventEmitter } from 'node:events';
import { readRooms, sortRooms } from './opengames.js';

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
  close() { this.terminate(); }
  terminate() { if (this.readyState === 1) this.gone(); }
  say(m) { this.emit('message', JSON.stringify(m)); }
  gone() { this.readyState = 3; this.emit('close'); }
}
const PORT = process.env.PORT = String(20000 + process.pid % 20000);
const out = console.log; console.log = () => {};
await import('./server/server.mjs');
const wait = (ms) => new Promise(r => setTimeout(r, ms));
await wait(100);
const wss = globalThis.__fakeWss[0];
const MODES = ['wingman', 'dm', 'br', 'fpv', 'lz', 'cd', 'dr', 'hd', 'bg', 'es', 'hx', 'kd'];
let bad = 0, n = 0;
const ok = (c, t) => { out(c ? '  ok ' : 'FAIL ', t); if (!c) bad++; };
const dev = () => `dev${String(++n).padStart(21, '0')}`;
const conn = () => { const w = new FakeWS(); wss.emit('connection', w, {}); return w; };
const last = (w, t) => [...w.got].reverse().find(m => m.t === t);
const roster = (w) => (last(w, 'roster') || last(w, 'welcome')).roster;
const names = (w) => roster(w).map(p => p.name).join(' ');
const idOf = (w) => last(w, 'room').id;
const make = (name, extra = {}) => { const w = conn(); w.dev = dev(); w.say({ t: 'create', name, dev: w.dev, ...extra }); w.code = last(w, 'room').code; return w; };
const join = (code, name, d = dev()) => { const w = conn(); w.dev = d; w.say({ t: 'join', code, name, dev: d }); return w; };
const raw = async () => { const r = await fetch(`http://localhost:${PORT}/rooms`); return { r, text: await r.text() }; };
const list = async () => readRooms(JSON.parse((await raw()).text), MODES);

out('the list');
const a = make('Ann'), b = join(a.code, 'Ben');
ok((await list()).length === 0 && last(b, 'roster').settings.open === false, 'a new room is closed: not on the list');
b.say({ t: 'openRoom', on: true });
ok((await list()).length === 0, 'somebody who isn\'t the leader can\'t open it');
a.say({ t: 'openRoom', on: 'yes' }); a.say({ t: 'settings', open: true });
ok((await list()).length === 0, 'only the switch itself opens it (true or false)');
a.say({ t: 'openRoom', on: true });
let L = await list();
ok(L.length === 1 && L[0].code === a.code && L[0].host === 'Ann' && L[0].mode === 'wingman' && L[0].what === 'outpost' && L[0].n === 2 && L[0].max === 4 && !L[0].on, 'the leader opens it: on the list with the mode, the map and 2 / 4');
ok(last(b, 'roster').settings.open === true, 'everyone in the room can see that it is open');
const { r, text } = await raw();
ok(r.headers.get('access-control-allow-origin') === '*' && /json/.test(r.headers.get('content-type')) && !/Ben|dev0|p\d/.test(text), 'the page may read it, and it holds nobody\'s name but the leader\'s, no ids or keys');
ok(/SITELINE server is running/.test(await (await fetch(`http://localhost:${PORT}/`)).text()), 'the status page is unchanged');
const c = join(a.code, 'Cat'), d = join(a.code, 'Dan');
ok((await list()).length === 0 && /full/.test((last(join(a.code, 'Eve'), 'error') || {}).text || ''), 'full (4 / 4): off the list, and a fifth is turned away');
d.say({ t: 'bye' });
ok((await list())[0]?.n === 3, 'somebody leaves: back on it');
a.say({ t: 'startMatch' });
ok((await list())[0]?.on === true, 'the match starts: still on it, marked as playing');
a.say({ t: 'openRoom', on: false });
ok((await list()).length === 0, 'the leader can close it during the match');
const o = make('Olga', { open: true });
ok((await list()).length === 1 && last(o, 'roster').settings.open === true, 'a room made from the Open games screen is open from the start');
o.say({ t: 'settings', mode: 'br', l1: true }); o.say({ t: 'settings', stage: 1 });
L = await list();
ok(L[0].mode === 'br' && L[0].what === 1 && L[0].max === 6, 'the Backrooms: the level, and room for 6');
o.gone();
ok((await list()).length === 0, 'nobody connected (only a held seat): off the list');

out('reading the list');
ok(readRooms('SITELINE server is running.', MODES) === null && readRooms({}, MODES) === null, 'an older server\'s answer is no list');
const odd = [{ code: 'ABCDE', mode: 'wingman', what: 'outpost', host: '<b>x', n: 1, max: 4 }, { code: 'AB', mode: 'wingman', n: 1, max: 4 }, { code: 'ABCDF', mode: 'toString', n: 1, max: 4 }, { code: 'ABCDG', mode: 'dm', n: 8, max: 8 }, { code: 'ABCDH', mode: 'dm', what: { a: 1 }, n: 3, max: 8, on: true }, null];
const R = readRooms({ rooms: odd }, MODES);
ok(R.length === 2 && R[1].what === null, 'odd rooms are left out, odd details too');
ok(sortRooms([{ code: 'A', n: 3, on: true }, { code: 'B', n: 1, on: false }, { code: 'C', n: 2, on: false }]).map(x => x.code).join('') === 'CBA', 'rooms in their lobby come first, then the fuller ones');

out('removing somebody');
const k = make('Kim', { open: true }), v = join(k.code, 'Vic'), w = join(k.code, 'Wes');
v.say({ t: 'kick', id: idOf(w) });
ok(names(k) === 'Kim Vic Wes', 'only the leader can');
k.say({ t: 'kick', id: idOf(k) }); k.say({ t: 'kick', id: 'p99999' }); k.say({ t: 'kick' });
ok(names(k) === 'Kim Vic Wes', 'not themselves, nor somebody who isn\'t there');
k.say({ t: 'kick', id: idOf(v) });
ok(names(k) === 'Kim Wes' && !!last(v, 'kicked'), 'the leader removes Vic: Vic is told and gone');
ok(/Vic was removed by the host/.test((last(w, 'toast') || {}).text || ''), 'the others are told');
const seen = v.got.length; k.say({ t: 'team', team: 'def' }); v.say({ t: 'chat', text: 'hi' });
ok(v.got.length === seen, 'nothing more reaches Vic, nor the other way round');
ok(/removed you/.test((last(join(k.code, 'Vicky', v.dev), 'error') || {}).text || '') && names(k) === 'Kim Wes', 'the same device can\'t come back, under another name either');
join(k.code, 'Vic');
ok(names(k) === 'Kim Wes Vic', 'somebody else who is also called Vic can');
const res = conn(); res.say({ t: 'resume', code: k.code, id: idOf(v), key: last(v, 'room').key });
ok(!!last(res, 'error'), 'Vic\'s old seat can\'t be taken back');
await wait(1100);
ok(v.readyState === 3, 'and the connection is closed a second later');

out('in every kind of game');
const START = { wingman: {}, dm: {}, br: {}, fpv: { fpvOk: true }, lz: { fpvOk: true }, cd: { fpvOk: true }, dr: { drOk: true }, hd: { hdOk: true }, bg: { bgOk: true }, es: { esOk: true }, hx: { hxOk: true }, kd: { kdOk: true } };
for (const mode of MODES) {
  const h = make('Hal'), x = join(h.code, 'Xia'), y = join(h.code, 'Yan');
  h.say({ t: 'settings', ...START[mode] }); h.say({ t: 'settings', mode });
  h.say({ t: 'startMatch' });
  const on = !!last(h, 'start') && !!last(x, 'start');
  h.say({ t: 'openRoom', on: true });
  const listed = (await list()).find(q => q.code === h.code);
  x.say({ t: 'kick', id: idOf(y) });
  const still = names(h).includes('Yan');
  h.say({ t: 'kick', id: idOf(x) });
  await wait(60);                                 // (a tick of the game without them)
  ok(on && listed && listed.on && listed.mode === mode && still && !names(h).includes('Xia') && !!last(x, 'kicked') && !last(h, 'error'), `${mode}: opened, listed and somebody removed while it is being played`);
  for (const q of [h, x, y]) q.say({ t: 'bye' });
}

out('a namesake');
const s = make('Sam'), t1 = join(s.code, 'Tom');
s.gone();                                         // (Sam's screen locks: the seat is held, Sam still leads)
const thief = join(s.code, 'Sam');
ok(roster(thief).filter(p => p.name === 'Sam').length === 2 && roster(thief).find(p => p.owner).id === idOf(s), 'another device with the same name gets a seat of its own, not the leader\'s');
const s2 = join(s.code, 'Sam', s.dev);
ok(roster(s2).find(p => p.owner).id === idOf(s2) && roster(t1).length === 3, 'Sam\'s own device gets the seat and the lead back');

out(bad ? `\n${bad} check(s) FAILED` : '\nopen games: all checks passed');
process.exit(bad ? 1 : 0);
