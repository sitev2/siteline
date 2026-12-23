// SITELINE dedicated game server.
// Runs the same match rules as the browser version (../server.js), one
// instance per room, and talks to players over WebSockets.
//
//   node server.mjs            → listens on port 8787
//   set PORT=9000 && node server.mjs   (Windows) to change the port
//
// Open http://localhost:8787 in a browser to check it's running.

import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Server, cleanName } from '../server.js';
import { CONFIG, RULES } from '../config.js';

const PORT = Number(process.env.PORT || 8787);
const MAX_ROOMS = Number(process.env.MAX_ROOMS || 50);
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const started = new Date();

const rooms = new Map();     // code -> { code, game, sockets: Map<playerId, ws> }
let nextId = 1;

const log = (...a) => console.log(new Date().toLocaleTimeString(), ...a);

function newCode() {
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
    if (!rooms.has(c)) return c;
  }
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) {
    try { ws.send(JSON.stringify(msg)); } catch { /* closing */ }
  }
}

function createRoom() {
  const code = newCode();
  const room = { code, sockets: new Map(), keys: new Map(), held: new Map(), devs: new Map(), removed: new Set(), game: null };
  room.game = new Server({
    ownerId: null,
    localId: null,
    send: (id, msg) => { const ws = room.sockets.get(id); if (ws) send(ws, msg); else holdMessage(room, id, msg); },
    onKick: (id) => kickPlayer(room, id),
  });
  // a game that throws stays inside its own room: the error is logged and that one message / tick is dropped
  const tick = room.game.tick;
  room.game.tick = function () {
    try { return tick.call(this); } catch (e) { gameError(room, 'tick', e); }
  };
  rooms.set(code, room);
  log(`room ${code} created (${rooms.size} open)`);
  return room;
}

// errors from one room's game: logged (not every one, if it keeps failing); a room that keeps throwing
// (ROOM_MAX_ERRORS within a minute) is closed with a message to its players, so it can't spin for ever — other rooms carry on
const ROOM_MAX_ERRORS = 200;
function gameError(room, where, e) {
  const now = Date.now();
  if (!room.errFrom || now - room.errFrom > 60000) { room.errFrom = now; room.errors = 0; }   // a fresh minute: count again
  room.errors++;
  room.errTotal = (room.errTotal || 0) + 1;
  if (room.errors <= 5 || room.errors % 50 === 0) log(`room ${room.code}: error in ${where} (#${room.errTotal}):`, e && e.stack || e);
  if (room.errors >= ROOM_MAX_ERRORS && rooms.has(room.code)) {
    log(`room ${room.code}: too many errors, closing it`);
    for (const ws of room.sockets.values()) { send(ws, { t: 'error', text: 'This game hit a problem on the server and was closed. Please start a new one.' }); ws.player = null; }
    room.sockets.clear();
    try { closeRoom(room); } catch (err) { rooms.delete(room.code); log(`room ${room.code}: error while closing:`, err); }
  }
}

function closeRoom(room) {
  for (const h of room.held.values()) clearTimeout(h.timer);
  room.held.clear();
  room.game.destroy();
  rooms.delete(room.code);
  log(`room ${room.code} closed (${rooms.size} open)`);
}

// ---------- open games ----------
// The home screen's "Open games" list: GET /rooms → { rooms: [...] }. Only rooms whose leader opened them to everyone
// (settings.open), with somebody connected and a free place. Just what the list shows: the leader's name, the mode, `what`
// (the map, level or board game), how many are in; nobody else's name.
function openRooms() {
  const out = [];
  for (const room of rooms.values()) {
    const g = room.game, s = g.settings, n = g.humans().length, max = g.roomMax(), lead = g.players.get(g.ownerId);
    if (!s.open || !room.sockets.size || !lead || n >= max || (s.mode === 'br' && s.stage === 4)) continue;      // (stage 4: a test version)
    const what = { wingman: s.map, dm: s.map, br: s.stage || 0, fpv: s.fpvMap, bg: s.bgGame }[s.mode];
    out.push({ code: room.code, host: lead.name, mode: s.mode, what: what ?? null, n, max, on: g.phase !== 'lobby' });
  }
  return out;
}

// The leader removed someone (server.js kick): their seat goes at once, and this device can't come back into this room.
// (dev: a random number their page made up for itself, net.js deviceId; kept only as long as the room is open)
function kickPlayer(room, id) {
  const ws = room.sockets.get(id), dev = room.devs.get(id);
  if (dev) room.removed.add(dev);
  if (ws) { ws.player = null; setTimeout(() => { if (!ws.player) try { ws.close(4001, 'removed by the host'); } catch { /* gone */ } }, 1000); }
  dropPlayer(room, id, 'was removed by the leader');
}

function joinRoom(ws, room, name, dev) {
  dev = typeof dev === 'string' && /^[a-z0-9]{16,40}$/.test(dev) ? dev : null;
  if (dev && room.removed.has(dev)) { send(ws, { t: 'error', text: 'The host removed you from that room.' }); return; }
  // the same player back on a new connection (left without a goodbye, reloaded) while their old seat is still
  // held: that old seat goes first (the room stays open for them), or the room would show them twice
  // (a room leader who comes back this way, e.g. after the page updated itself in the lobby, stays the leader)
  const nm = cleanName(name).toLowerCase();
  let wasLeader = false;
  for (const hid of [...room.held.keys()]) {
    const old = room.game.players.get(hid);
    // (somebody else with the same name, on another device, doesn't get their seat)
    if (old && old.name.toLowerCase() === nm && !(dev && room.devs.get(hid) && room.devs.get(hid) !== dev)) {
      if (hid === room.game.ownerId) { wasLeader = true; room.game.ownerId = null; }   // (no "you are now the leader" to the others)
      dropPlayer(room, hid, 'came back on a new connection', true);
    }
  }
  const max = room.game.roomMax ? room.game.roomMax() : CONFIG.maxPlayers;   // 4 for 2v2, 6 for deathmatch and the Backrooms
  if (room.game.humans().length >= max) {      // real people only (the Backrooms monster doesn't count)
    send(ws, { t: 'error', text: `That room is full (${max} players max).` });
    return;
  }
  const id = `p${nextId++}`;
  const key = randomBytes(12).toString('hex');
  ws.player = { id, room };
  room.sockets.set(id, ws);
  room.keys.set(id, key);
  if (dev) room.devs.set(id, dev);
  if (wasLeader || !room.game.ownerId || !room.game.players.has(room.game.ownerId)) room.game.ownerId = id;
  send(ws, { t: 'room', code: room.code, id, key });
  room.game.addPlayer(id, name);
  log(`${id} (${String(name).slice(0, 16)}) joined ${room.code} — ${room.game.humans().length} in room`);
}

// ---------- a dropped connection keeps its seat for a while ----------
// An iPad / phone that locks its screen freezes the page and its connection closes. The player stays in the
// game for RESUME_GRACE seconds (standing still); everything the game sends them meanwhile is kept, and if
// their page reconnects in time ({t:'resume'}) it gets it all in order and carries on as if nothing happened.
const RESUME_GRACE = Number(process.env.RESUME_GRACE || 35);                 // s (the page waits ~30 s before giving up; a little slack)
const RESUME_MAX_BYTES = 8 * 1024 * 1024; // more than this kept for one player = too much to catch up: they leave

function leave(ws) {
  const p = ws.player;
  if (!p) return;
  ws.player = null;
  const { room, id } = p;
  if (room.sockets.get(id) !== ws) return;          // already replaced by a resumed connection
  room.sockets.delete(id);
  if (!room.game.players.has(id) || !rooms.has(room.code)) { dropPlayer(room, id); return; }
  const hold = { buf: [], bytes: 0, timer: null };
  hold.timer = setTimeout(() => { if (room.held.get(id) === hold) dropPlayer(room, id, 'did not come back'); }, RESUME_GRACE * 1000);
  room.held.set(id, hold);
  log(`${id} lost connection to ${room.code}, keeping the seat ${RESUME_GRACE} s`);
}

function dropPlayer(room, id, why = 'left', keepOpen = false) {
  const hold = room.held.get(id);
  if (hold) { clearTimeout(hold.timer); room.held.delete(id); }
  room.keys.delete(id);
  room.devs.delete(id);
  room.sockets.delete(id);
  if (!rooms.has(room.code)) return;
  try { room.game.removePlayer(id); } catch (e) { gameError(room, 'leave', e); }
  if (!rooms.has(room.code)) return;
  log(`${id} ${why} (${room.code})`);
  if (!keepOpen && room.sockets.size === 0 && room.held.size === 0) closeRoom(room);
}

// what the game sends a player whose connection is down waits here
function holdMessage(room, id, msg) {
  const hold = room.held.get(id);
  if (!hold) return;
  const text = JSON.stringify(msg);
  hold.buf.push(text);
  hold.bytes += text.length;
  if (hold.bytes > RESUME_MAX_BYTES) dropPlayer(room, id, 'missed too much to catch up');
}

function resume(ws, msg) {
  const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const room = rooms.get(code);
  const id = String(msg.id || '');
  if (!room || !room.keys.has(id) || room.keys.get(id) !== String(msg.key || '') || !room.game.players.has(id)) {
    send(ws, { t: 'error', text: 'That game is no longer waiting for you.' });
    return;
  }
  const old = room.sockets.get(id);
  if (old && old !== ws) { old.player = null; try { old.terminate(); } catch { /* gone */ } }
  const hold = room.held.get(id);
  if (hold) { clearTimeout(hold.timer); room.held.delete(id); }
  ws.player = { id, room };
  room.sockets.set(id, ws);
  send(ws, { t: 'room', code: room.code, id, key: room.keys.get(id), resumed: 1 });
  if (hold) for (const text of hold.buf) { try { ws.send(text); } catch { /* closing */ } }
  log(`${id} came back to ${room.code}${hold ? ` (${hold.buf.length} messages caught up)` : ''}`);
}

// ---------- HTTP: status page + WebSocket upgrade ----------
const httpServer = http.createServer((req, res) => {
  if (String(req.url).split('?')[0] === '/rooms') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ rooms: openRooms() }));
    return;
  }
  const players = [...rooms.values()].reduce((n, r) => n + r.sockets.size + r.held.size, 0);   // (a player whose connection dropped a moment ago still counts)
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Access-Control-Allow-Origin': '*' });
  res.end(`SITELINE server is running.\nRooms: ${rooms.size}\nPlayers online: ${players}\nUp since: ${started.toLocaleString()}\n`);
});

const wss = new WebSocketServer({ server: httpServer, maxPayload: 16 * 1024 });

wss.on('connection', (ws, req) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.msgBudget = 0;

  ws.on('message', (raw) => {
    // simple flood protection: ~120 messages a second is far above normal play
    if (++ws.msgBudget > 240) return;
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg || typeof msg !== 'object') return;

    if (!ws.player) {
      if (msg.t === 'create') {
        if (rooms.size >= MAX_ROOMS) { send(ws, { t: 'error', text: 'The server is full right now. Try again later.' }); return; }
        const room = createRoom();
        if (msg.open === true) room.game.settings.open = true;      // (made from the Open games screen)
        try { joinRoom(ws, room, msg.name, msg.dev); } catch (e) { gameError(room, 'create', e); }
      } else if (msg.t === 'join') {
        const code = String(msg.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        const room = rooms.get(code);
        if (!room) send(ws, { t: 'error', text: 'Room not found. Check the code and that the room is still open.' });
        else { try { joinRoom(ws, room, msg.name, msg.dev); } catch (e) { gameError(room, 'join', e); } }
      } else if (msg.t === 'resume') {
        resume(ws, msg);
      }
      return;
    }
    const room = ws.player.room;
    // left on purpose: no seat kept (rejoining meanwhile used to show the player twice)
    if (msg.t === 'bye') { const id = ws.player.id; ws.player = null; dropPlayer(room, id, 'left'); return; }
    try { room.game.receive(ws.player.id, msg); }
    catch (e) { gameError(room, `message '${String(msg.t).slice(0, 20)}' from ${ws.player && ws.player.id}`, e); }
  });

  ws.on('close', () => leave(ws));
  ws.on('error', () => leave(ws));
});

// refill flood budgets and drop dead connections
setInterval(() => { for (const ws of wss.clients) ws.msgBudget = 0; }, 2000);
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch { /* closing */ }
  }
}, 15000);

httpServer.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`\nPort ${PORT} is already in use — the server is probably already running in another window.\nClose the other window, or set a different PORT.\n`);
    process.exit(1);
  }
  throw e;
});
wss.on('error', () => { /* reported by httpServer */ });

httpServer.listen(PORT, () => {
  log(`SITELINE server listening on port ${PORT}`);
  log(`Check it at http://localhost:${PORT}  —  ${RULES.teamSize}v${RULES.teamSize}, first to ${RULES.winRounds}`);
});

// last safety net: anything not caught above is logged and the server keeps running for everyone else
process.on('uncaughtException', (e) => { log('uncaught error (server keeps running):', e && e.stack || e); });
process.on('unhandledRejection', (e) => { log('unhandled promise rejection (server keeps running):', e && e.stack || e); });

process.on('SIGINT', () => { log('shutting down'); process.exit(0); });
