// Peer-to-peer networking with PeerJS (WebRTC). The host's browser is the
// game server; other players connect to it using a short room code.
/* global Peer */
import { CONFIG } from './config.js';
import { startLog, watchRtc } from './netlog.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomCode(n = 5) {
  let s = '';
  for (let i = 0; i < n; i++) s += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
  return s;
}

export function normaliseCode(code) {
  return String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

// Direct (peer-to-peer) rooms connect players straight to each other: STUN (config.js iceServers) finds the route.
// There is no relay (TURN) any more: the owner removed Metered — online games go through the game server instead.
const matchmaker = () => (CONFIG.peerServer ? `${CONFIG.peerServer.host}:${CONFIG.peerServer.port}` : '0.peerjs.com');
const errText = (e) => `${(e && e.type) || 'error'}${e && e.message ? `: ${e.message}` : ''}`;

function makePeer(id) {
  if (typeof Peer === 'undefined') throw new Error('Networking library failed to load.');
  const config = { iceServers: CONFIG.iceServers };
  const opts = { config, debug: CONFIG.debug ? 2 : 0 };
  if (CONFIG.peerServer) Object.assign(opts, CONFIG.peerServer);
  return id ? new Peer(id, opts) : new Peer(opts);
}

function describe(err) {
  const t = err && err.type;
  if (t === 'peer-unavailable') return 'Room not found. Check the code and that the host is still in the lobby.';
  if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed') return 'Could not reach the matchmaking server (0.peerjs.com). This Wi-Fi may be blocking it.';
  if (t === 'browser-incompatible') return 'This browser does not support WebRTC multiplayer.';
  return (err && err.message) || 'Connection error';
}

// Direct rooms keep a dropped player's seat like the game server does (server/server.mjs RESUME_GRACE): while
// the host stays, a player whose link dropped (a locked iPad, a Wi-Fi blink) has 35 s to reconnect by itself.
const RESUME_GRACE = 35000;            // ms the host keeps the seat
const KEEP_MS = 40000;                 // ms of recent messages kept per player (a dead link can look open a while)
const KEEP_BYTES = 8 * 1024 * 1024;    // more than this to catch up = too much: they leave
const STALL_MS = 6000;                 // a link 'disconnected' this long counts as dropped (host)
const P2P_TRY = 30000;                 // ms a player's page keeps trying to reconnect
const P2P_HIDDEN = 4000;               // hidden this long: check the link when the page shows again
function randomKey() {
  const a = new Uint8Array(12);
  (globalThis.crypto || { getRandomValues: (b) => { for (let i = 0; i < b.length; i++) b[i] = Math.random() * 256; return b; } }).getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

// A random number this page makes up for itself once (it says nothing about who you are): a room's host can remove someone,
// and the room then knows this device if it tries to come back.
let device = null;
export function deviceId() {
  if (device) return device;
  try { const d = localStorage.getItem('siteline-dev'); if (/^[a-z0-9]{24}$/.test(d || '')) device = d; } catch (e) { /* storage blocked */ }
  if (!device) { device = randomKey(); try { localStorage.setItem('siteline-dev', device); } catch (e) { /* storage blocked: new on every visit */ } }
  return device;
}

export class HostNet {
  // logKind: 'host' logs from the start; 'invite' (a practice game's quiet invite room) only starts a log
  // when something goes wrong or a friend tries to join, so practice games don't fill the log
  // capacity(): how many people the room takes now, the host included (default CONFIG.maxPlayers)
  constructor({ onJoin, onMessage, onLeave, onError, capacity, logKind = 'host' }) {
    Object.assign(this, { onJoin, onMessage, onLeave, onError, capacity, logKind });
    this.conns = new Map();      // game id -> the live connection
    this.seats = new Map();      // game id -> { key, sent, log, head, first, bytes, held } (see keep())
    this.removed = new Set();    // devices the host removed: they can't come back into this room
    this.peer = null;
    this.code = null;
    this.log = logKind === 'host' ? startLog('host', { matchmaker: matchmaker() }) : null;
  }

  // the log, started on first use for an invite room
  note(text) {
    if (!this.log) this.log = startLog(this.logKind, { matchmaker: matchmaker(), code: this.code || undefined });
    this.log.event(text);
  }

  async open() {
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode();
      try {
        await this.tryOpen(code);
        this.code = code;
        if (this.log) { this.log.entry.info.code = code; this.log.end('connected', `room ${code} open`); }
        return code;
      } catch (e) {
        if (e && e.type === 'unavailable-id') { if (this.log) this.log.event(`matchmaking: code ${code} already taken, picking another`); continue; }
        const msg = describe(e);
        if (this.logKind !== 'invite') { this.note(`matchmaking: could not open room (${errText(e)})`); this.log.end('failed', msg); }
        throw new Error(msg);
      }
    }
    if (this.logKind !== 'invite') { this.note('matchmaking: no free room code after 5 tries'); this.log.end('failed', 'Could not create a room.'); }
    throw new Error('Could not create a room. Try again.');
  }

  tryOpen(code) {
    return new Promise((resolve, reject) => {
      if (this.log) this.log.event(`matchmaking: opening room ${code} on ${matchmaker()}`);
      const t0 = performance.now();
      const peer = makePeer(CONFIG.peerPrefix + code);
      const fail = (e) => { peer.destroy(); reject(e); };
      const timer = setTimeout(() => fail({ type: 'network', message: 'no answer within 15 s' }), 15000);
      peer.on('open', () => {
        clearTimeout(timer);
        if (this.log) this.log.event(`matchmaking: room open after ${Math.round(performance.now() - t0)} ms`);
        this.peer = peer;
        peer.off('error', fail);
        peer.on('error', (e) => { this.note(`matchmaking/peer error (${errText(e)})`); if (this.onError) this.onError(describe(e)); });
        peer.on('disconnected', () => { this.note('matchmaking: lost the server connection, reconnecting (friends can\'t join until it is back)'); if (!peer.destroyed) peer.reconnect(); });
        peer.on('open', () => { if (this.log) this.log.event('matchmaking: connected again'); });
        peer.on('connection', (conn) => this.accept(conn));
        resolve();
      });
      peer.on('error', (e) => { clearTimeout(timer); fail(e); });
    });
  }

  accept(conn) {
    const who = `player ${String(conn.peer).slice(0, 8)}`;
    this.note(`${who}: trying to connect`);
    const report = watchRtc(this.log, conn.peerConnection, who);
    let opened = false, gid = null, stall = null;
    const check = setTimeout(() => { if (!opened) { this.note(`${who}: still not connected after 20 s`); report(); } }, 20000);
    conn.on('open', () => { opened = true; clearTimeout(check); this.note(`${who}: connected`); report(); });
    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') {
        if (gid) return;
        const dev = typeof msg.dev === 'string' ? msg.dev.slice(0, 40) : null;
        if (dev && this.removed.has(dev)) {
          this.note(`${who}: was removed from this room, turned away`);
          conn.send({ t: 'full', removed: 1 });
          setTimeout(() => conn.close(), 300);
          return;
        }
        if (this.seats.size >= (this.capacity ? this.capacity() : CONFIG.maxPlayers) - 1) {
          this.note(`${who}: room full, turned away`);
          conn.send({ t: 'full' });
          setTimeout(() => conn.close(), 300);
          return;
        }
        this.note(`${who}: said hello, joining as "${String(msg.name || '').slice(0, 16)}"`);
        // the same player back on a new page (reloaded, or left without a goodbye) while their old seat is still held:
        // that old seat goes first, or the room would show them twice
        const nm = String(msg.name || '').trim().toLowerCase();
        for (const [sid, st] of [...this.seats]) if (st.held && nm && st.name === nm) this.drop(sid, 'came back on a new connection');
        gid = conn.peer;
        const key = randomKey();
        this.seats.set(gid, { key, sent: 0, log: [], head: 0, first: 0, bytes: 0, held: null, name: nm, dev });
        this.conns.set(gid, conn);
        try { conn.send({ t: 'session', id: gid, key }); } catch (e) { /* closing */ }
        this.onJoin(gid, msg.name);
      } else if (msg.t === 'resume') {
        if (gid) return;
        const id = String(msg.id || '');
        if (!this.takeBack(conn, id, String(msg.key || ''), Number(msg.got), who)) return;
        gid = id;
      } else if (msg.t === 'bye') {
        // left on purpose: no seat kept
        if (gid && this.conns.get(gid) === conn) { this.note(`${who}: left`); this.drop(gid, 'left'); }
      } else if (gid && this.conns.get(gid) === conn) {
        this.onMessage(gid, msg);
      }
    });
    const gone = (why) => {
      clearTimeout(check); clearTimeout(stall);
      if (conn.replaced) return;
      this.note(`${who}: ${why}`);
      report();
      if (gid && this.conns.get(gid) === conn) {
        this.conns.delete(gid);
        this.hold(gid);
      }
    };
    conn.on('close', () => gone('connection closed'));
    conn.on('error', (e) => gone(`connection error (${errText(e)})`));
    // a link that went quiet (a locked phone, Wi-Fi gone) can take ~30 s to close by itself: give up on it sooner
    const pc = conn.peerConnection;
    if (pc && pc.addEventListener) pc.addEventListener('iceconnectionstatechange', () => {
      const st = pc.iceConnectionState;
      clearTimeout(stall);
      if (st === 'disconnected' || st === 'failed') {
        stall = setTimeout(() => { if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') { gone('connection stalled'); try { conn.close(); } catch (e) { /* gone */ } } }, STALL_MS);
      }
    });
  }

  // A player whose connection dropped keeps their seat RESUME_GRACE: the game goes on sending to them (kept
  // in the seat's log) and doesn't hear they left. If their page reconnects in time it gets what it missed.
  hold(id) {
    const seat = this.seats.get(id);
    if (!seat) return;
    if (seat.held) clearTimeout(seat.held);
    seat.held = setTimeout(() => this.drop(id, 'did not come back'), RESUME_GRACE);
    this.note(`seat ${String(id).slice(0, 8)}: connection lost, keeping the seat ${RESUME_GRACE / 1000} s`);
  }

  // the host removed this player (server.js kick; they were just told): the link closes once that has gone out
  kick(id) {
    const seat = this.seats.get(id), c = this.conns.get(id);
    if (!seat) return;
    if (seat.dev) this.removed.add(seat.dev);
    if (c) { c.replaced = true; this.conns.delete(id); setTimeout(() => { try { c.close(); } catch (e) { /* gone */ } }, 500); }
    this.drop(id, 'removed by the host');
  }

  drop(id, why) {
    const seat = this.seats.get(id);
    if (!seat) return;
    if (seat.held) clearTimeout(seat.held);
    this.seats.delete(id);
    const c = this.conns.get(id);
    this.conns.delete(id);
    if (c) { c.replaced = true; try { c.close(); } catch (e) { /* gone */ } }
    this.note(`seat ${String(id).slice(0, 8)}: ${why}`);
    this.onLeave(id);
  }

  // {t:'resume', id, key, got} on a new connection: the same player is back (got = messages they had)
  takeBack(conn, id, key, got, who) {
    const seat = this.seats.get(id);
    const no = (why) => {
      this.note(`${who}: tried to come back, refused (${why})`);
      try { conn.send({ t: 'noresume' }); } catch (e) { /* closing */ }
      setTimeout(() => conn.close(), 300);
      return false;
    };
    if (!seat || seat.key !== key) return no('no such seat');
    if (!Number.isInteger(got) || got > seat.sent) return no('bad count');
    if (got < seat.first) { this.drop(id, 'missed too much to catch up'); return no('missed too much'); }
    const old = this.conns.get(id);
    if (old && old !== conn) { old.replaced = true; try { old.close(); } catch (e) { /* gone */ } }
    if (seat.held) { clearTimeout(seat.held); seat.held = null; }
    this.conns.set(id, conn);
    try {
      conn.send({ t: 'resumed' });
      for (let i = seat.head + (got - seat.first); i < seat.log.length; i++) conn.send(JSON.parse(seat.log[i].s));
    } catch (e) { /* closing: it will drop again */ }
    this.note(`${who}: came back as ${String(id).slice(0, 8)} (${seat.sent - got} messages caught up)`);
    return true;
  }

  // every message to a player is kept a while (KEEP_MS, and all of it while their seat is held), so one who
  // reconnects gets exactly what didn't reach them: a dead link can look open for many seconds
  keep(seat, msg) {
    const text = JSON.stringify(msg);
    const now = performance.now();
    seat.log.push({ s: text, at: now });
    seat.bytes += text.length;
    seat.sent++;
    if (seat.held) return seat.bytes <= KEEP_BYTES;
    while (seat.head < seat.log.length && (now - seat.log[seat.head].at > KEEP_MS || seat.bytes > KEEP_BYTES)) {
      seat.bytes -= seat.log[seat.head].s.length;
      seat.head++;
      seat.first++;
    }
    if (seat.head > 512) { seat.log.splice(0, seat.head); seat.head = 0; }
    return true;
  }

  send(id, msg) {
    const seat = this.seats.get(id);
    if (seat && !this.keep(seat, msg)) { this.drop(id, 'missed too much to catch up'); return; }
    const c = this.conns.get(id);
    if (c && c.open && !(seat && seat.held)) {
      try { c.send(msg); } catch (e) { /* channel closing */ }
    }
  }

  destroy() {
    if (this.log) this.log.end('left');
    for (const seat of this.seats.values()) if (seat.held) clearTimeout(seat.held);
    this.seats.clear();
    for (const c of this.conns.values()) { c.replaced = true; try { c.close(); } catch (e) { /* ignore */ } }
    this.conns.clear();
    if (this.peer) this.peer.destroy();
  }
}

export class ClientNet {
  // onStatus (optional) gets short progress texts while connecting
  // onReconnect(state) (optional): 'trying' / 'back' while a dropped link reconnects by itself
  constructor({ onMessage, onClose, onStatus, onReconnect }) {
    Object.assign(this, { onMessage, onClose, onStatus, onReconnect });
    this.peer = null;
    this.conn = null;
    this.closed = false;
    this.session = null;     // { code, id, key } from the host's 'session' message: lets this page take its seat back
    this.got = 0;            // messages from the host's game so far (the host replays from here after a drop)
    this.lastAt = 0;
    this.resuming = null;    // { until, timer, peer } while reconnecting
    this.hiddenAt = 0;
    this.onVis = () => {
      if (this.closed || !this.session) return;
      if (document.hidden) { this.hiddenAt = performance.now(); return; }
      const away = this.hiddenAt ? performance.now() - this.hiddenAt : 0;
      this.hiddenAt = 0;
      if (this.resuming) { this.tryResume(); return; }
      if (away < P2P_HIDDEN) return;
      // the screen was locked: if nothing comes from the host soon (it pings every 2 s), the link died meanwhile
      const shown = performance.now();
      clearTimeout(this.visTimer);
      this.visTimer = setTimeout(() => { if (!this.resuming && !this.closed && this.lastAt < shown) this.dropped('page was hidden', true); }, 3000);
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVis);
  }

  status(text) { if (this.onStatus && !this.closed) this.onStatus(text); }

  // Joins the room and resolves once the host has answered (one try of up to 20 s).
  async connect(code, name) {
    const log = this.log = startLog('join', { code, matchmaker: matchmaker() });
    this.code = code;
    try { await this.attempt(code, name, 20000, 'try 1'); log.end('connected'); }
    catch (e) {
      log.event(`try 1 failed: ${e.message}`);
      log.end('failed', e.message);
      this.destroy();
      throw new Error(e.message || 'Could not connect to the host.');
    }
  }

  // a message from the host on the live connection
  take(conn, msg) {
    if (this.conn !== conn || !msg || typeof msg !== 'object') return;
    if (msg.t === 'session') { if (msg.key) this.session = { code: this.code, id: String(msg.id), key: String(msg.key) }; return; }
    this.got++;
    this.lastAt = performance.now();
    this.onMessage(msg);
  }

  // a link 'disconnected' for a few seconds is gone (PeerJS only closes it once it has 'failed', ~30 s)
  watchLink(conn) {
    const pc = conn.peerConnection;
    if (!pc || !pc.addEventListener) return;
    let stall = null;
    pc.addEventListener('iceconnectionstatechange', () => {
      clearTimeout(stall);
      const bad = () => pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed';
      if (bad()) stall = setTimeout(() => { if (bad() && this.conn === conn) this.dropped('connection stalled', true); }, 4000);
    });
  }

  attempt(code, name, ms, label) {
    const log = this.log;
    return new Promise((resolve, reject) => {
      let settled = false, opened = false, signalled = false, peer, timer, replyTimer, report = null;
      const t0 = performance.now();
      const fail = async (message, final = false) => {
        if (settled) return;
        settled = true; clearTimeout(timer); clearTimeout(replyTimer);
        if (report) await report();
        try { peer && peer.destroy(); } catch (e) { /* already gone */ }
        if (this.peer === peer) { this.peer = null; this.conn = null; }
        reject(Object.assign(new Error(message), { final }));
      };
      const blocked = () => 'Found the room but couldn\'t connect to the host. This network (often school or work Wi-Fi) blocks direct connections between players. Games on the game server (6-character codes) still work. Tap “Check this Wi-Fi” to see what is blocked.';
      timer = setTimeout(() => {
        if (!signalled) fail('Could not reach the matchmaking server (0.peerjs.com). This Wi-Fi may be blocking it, or the server is busy — try again.', true);
        else fail(blocked());
      }, ms);
      try { peer = makePeer(); } catch (e) { fail(describe(e), true); return; }
      this.peer = peer;
      log.event(`${label}: contacting the matchmaking server (${matchmaker()})`);
      peer.on('error', (e) => {
        log.event(`${label}: error from PeerJS (${errText(e)})`);
        if (!settled) {
          const t = e && e.type;
          // a missing room or an unreachable matchmaking server won't change on a second try
          fail(describe(e), t === 'peer-unavailable' || t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed' || t === 'browser-incompatible');
        } else if ((e.type === 'peer-unavailable' || e.type === 'disconnected') && this.peer === peer) this.dropped(errText(e));
      });
      peer.on('open', () => {
        if (settled) return;
        signalled = true;
        log.event(`${label}: matchmaking server answered after ${Math.round(performance.now() - t0)} ms; asking for room ${code}`);
        this.status('Connecting to the host…');
        const conn = peer.connect(CONFIG.peerPrefix + code, { reliable: true, serialization: 'json' });
        this.conn = conn;
        report = watchRtc(log, conn.peerConnection, label);
        this.watchLink(conn);
        conn.on('open', () => {
          if (settled) return;
          opened = true;
          log.event(`${label}: connected to the host after ${Math.round(performance.now() - t0)} ms; saying hello`);
          report();
          this.status('Waiting for the host…');
          conn.send({ t: 'hello', name, dev: deviceId() });
          // the host answers straight away; don't wait the whole timeout for an answer that isn't coming
          clearTimeout(timer);
          replyTimer = setTimeout(() => fail('Connected to the host, but no answer came back. Try again.'), 10000);
        });
        conn.on('data', (msg) => {
          if (msg && msg.t === 'full') { fail(msg.removed ? 'The host removed you from that room.' : 'That room is full.', true); return; }
          const session = msg && msg.t === 'session';
          if (!settled && opened && !session) { settled = true; clearTimeout(timer); clearTimeout(replyTimer); log.event(`${label}: the host answered (${msg && msg.t})`); this.report = report; resolve(); }
          this.take(conn, msg);
        });
        conn.on('close', () => { if (settled) { if (this.conn === conn) this.dropped('the connection to the host closed'); } else if (opened) fail('The host closed the connection.'); });
        conn.on('error', (e) => { log.event(`${label}: connection error (${errText(e)})`); if (settled && this.conn === conn) this.dropped(`connection error (${errText(e)})`); });
      });
    });
  }

  // the link to the host is gone (or may be): reconnect and take the seat back, if the host gave us one
  dropped(why, force = false) {
    if (this.closed) return;
    if (!this.session) { this.lost(why); return; }
    if (this.log) this.log.event(`lost the host: ${why}; reconnecting`);
    const old = this.conn, oldPeer = this.peer;
    this.conn = null;
    this.peer = null;
    if (force || old) { try { old && old.close(); } catch (e) { /* gone */ } }
    if (oldPeer) { try { oldPeer.destroy(); } catch (e) { /* gone */ } }
    if (!this.resuming) {
      this.resuming = { until: performance.now() + P2P_TRY, timer: null, peer: null };
      if (this.onReconnect) this.onReconnect('trying');
    }
    this.tryResume();
  }

  tryResume() {
    const r = this.resuming;
    if (!r || this.closed) return;
    clearTimeout(r.timer);
    if (r.peer) { const p = r.peer; r.peer = null; try { p.destroy(); } catch (e) { /* gone */ } }
    if (performance.now() > r.until) { this.resuming = null; this.lost('could not reconnect'); return; }
    let peer;
    try { peer = makePeer(); } catch (e) { r.timer = setTimeout(() => this.tryResume(), 2000); return; }
    r.peer = peer;
    let answered = false;
    const retry = () => {
      if (answered || r.peer !== peer || this.resuming !== r) return;
      clearTimeout(r.timer);
      r.timer = setTimeout(() => this.tryResume(), 1500);
    };
    r.timer = setTimeout(retry, 9000);    // no answer in time: start over with a fresh link
    const { code, id, key } = this.session;
    peer.on('error', () => retry());
    peer.on('open', () => {
      if (r.peer !== peer) return;
      const conn = peer.connect(CONFIG.peerPrefix + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => conn.send({ t: 'resume', id, key, got: this.got }));
      conn.on('data', (msg) => {
        if (answered) { this.take(conn, msg); return; }
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'noresume') { answered = true; clearTimeout(r.timer); this.resuming = null; this.lost('the host no longer kept the seat'); return; }
        if (msg.t === 'resumed') {
          answered = true; clearTimeout(r.timer);
          this.resuming = null;
          this.peer = peer;
          this.conn = conn;
          this.lastAt = performance.now();
          this.watchLink(conn);
          if (this.log) this.log.event('reconnected to the host');
          if (this.onReconnect) this.onReconnect('back');
        }
      });
      conn.on('close', () => { if (!answered) retry(); else if (this.conn === conn) this.dropped('the connection to the host closed'); });
      conn.on('error', () => { if (!answered) retry(); else if (this.conn === conn) this.dropped('connection error'); });
    });
  }

  lost(why = 'connection lost') {
    if (this.closed) return;
    this.stop();
    if (this.log) {
      const log = this.log;
      log.event(`lost the host: ${why}`);
      (this.report ? this.report() : Promise.resolve()).then(() => log.end('lost', why));
    }
    if (this.onClose) this.onClose();
  }

  send(msg) {
    if (this.conn && this.conn.open && !this.resuming) {
      try { this.conn.send(msg); } catch (e) { /* closing */ }
    }
  }

  stop() {
    this.closed = true;
    clearTimeout(this.visTimer);
    if (this.resuming) {
      clearTimeout(this.resuming.timer);
      if (this.resuming.peer) { try { this.resuming.peer.destroy(); } catch (e) { /* gone */ } }
      this.resuming = null;
    }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVis);
  }

  destroy() {
    if (!this.closed && this.log) this.log.end('left');
    // leaving on purpose: tell the host, so it doesn't keep the seat for someone who isn't coming back
    if (!this.closed && this.conn && this.conn.open) { try { this.conn.send({ t: 'bye' }); } catch (e) { /* closing */ } }
    this.stop();
    const peer = this.peer;
    // (a moment's grace so the goodbye gets out before the link is torn down)
    if (peer) setTimeout(() => { try { peer.destroy(); } catch (e) { /* already gone */ } }, 150);
  }
}

// ---------- dedicated server (WebSocket) ----------
// Used when CONFIG.serverUrl is set: every player connects to the same server,
// which runs the match. Same message format as peer-to-peer.
// A dropped connection (an iPad that locked its screen, a Wi-Fi blip) reconnects by itself: the server keeps
// the player's seat ~35 s (server/server.mjs RESUME_GRACE) and sends everything they missed. onReconnect(state)
// gets 'trying' / 'back' for the screen.
const RESUME_TRY = 30000;   // ms of trying before giving up
const RESUME_HIDDEN = 4000; // a page hidden this long (screen locked) reconnects when it shows again, in case its socket died silently

export class ServerNet {
  constructor({ onMessage, onClose, onReconnect }) {
    Object.assign(this, { onMessage, onClose, onReconnect });
    this.ws = null;
    this.closed = false;
    this.session = null;     // { url, code, id, key } from the server's 'room' message
    this.resuming = null;    // { until, timer } while reconnecting
    this.hiddenAt = 0;
    this.onVis = () => {
      if (this.closed || !this.session) return;
      if (document.hidden) { this.hiddenAt = performance.now(); return; }
      const away = this.hiddenAt ? performance.now() - this.hiddenAt : 0;
      this.hiddenAt = 0;
      if (this.resuming) { this.tryResume(); return; }        // try again at once
      if (away >= RESUME_HIDDEN) this.dropped('page was hidden', true);
    };
    if (typeof document !== 'undefined') document.addEventListener('visibilitychange', this.onVis);
  }

  // the connection is gone (or may be): start reconnecting
  dropped(why, force = false) {
    if (this.closed) return;
    if (!this.session) { this.lost(why); return; }
    if (this.log) this.log.event(`game server: ${why}; reconnecting`);
    const old = this.ws;
    if (old && force) { old.onclose = old.onerror = old.onmessage = null; try { old.close(); } catch { /* gone */ } }
    this.ws = null;
    if (!this.resuming) {
      this.resuming = { until: performance.now() + RESUME_TRY, timer: null };
      if (this.onReconnect) this.onReconnect('trying');
    }
    this.tryResume();
  }

  tryResume() {
    const r = this.resuming;
    if (!r || this.closed) return;
    clearTimeout(r.timer);
    if (performance.now() > r.until) { this.resuming = null; this.lost('could not reconnect'); return; }
    if (this.ws) { this.ws.onclose = this.ws.onerror = this.ws.onmessage = null; try { this.ws.close(); } catch { /* gone */ } }
    const { url, code, id, key } = this.session;
    let ws;
    try { ws = new WebSocket(url); } catch { r.timer = setTimeout(() => this.tryResume(), 2000); return; }
    this.ws = ws;
    let answered = false;
    const retry = () => { if (this.ws !== ws || answered) return; this.ws = null; r.timer = setTimeout(() => this.tryResume(), 2000); };
    r.timer = setTimeout(() => { if (!answered && this.ws === ws) { ws.onclose = ws.onerror = ws.onmessage = null; try { ws.close(); } catch { /* gone */ } retry(); } }, 6000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'resume', code, id, key }));
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (!answered) {
        if (msg.t === 'error') { answered = true; this.resuming = null; clearTimeout(r.timer); this.lost(`reconnect refused: ${msg.text}`); return; }
        if (msg.t === 'room') {
          answered = true; this.resuming = null; clearTimeout(r.timer);
          if (this.log) this.log.event('game server: reconnected');
          this.watch(ws);
          if (this.onReconnect) this.onReconnect('back');
          return;                      // (the same room: nothing to tell the game)
        }
      }
    };
    ws.onerror = () => {};
    ws.onclose = () => retry();
  }

  // a live connection: messages to the game, a close = reconnect
  watch(ws) {
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'room' && msg.key) this.session = { ...this.session, code: msg.code, id: msg.id, key: msg.key };
      this.onMessage(msg);
    };
    ws.onerror = () => {};
    ws.onclose = (ev) => { if (this.ws === ws) this.dropped(`connection closed (code ${ev.code})`); };
  }

  // action: { t: 'create', name } or { t: 'join', code, name }
  connect(url, action) {
    const log = this.log = startLog('server', { code: action.code || undefined, server: String(url).replace(/^wss?:\/\//, ''), action: action.t });
    const t0 = performance.now();
    return new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) { log.end('failed', err.message); this.destroy(); reject(err); } else { log.end('connected'); resolve(); }
      };
      const timer = setTimeout(() => done(new Error('The game server is not responding. It may be offline — try again later.')), 12000);
      let ws;
      log.event('game server: connecting');
      try { ws = new WebSocket(url); } catch (e) { done(new Error('The game server address in config.js is not valid.')); return; }
      this.ws = ws;
      ws.onopen = () => { log.event(`game server: connected after ${Math.round(performance.now() - t0)} ms`); ws.send(JSON.stringify(action)); };
      ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === 'error') { log.event(`game server said: ${msg.text}`); done(new Error(msg.text)); return; }
        if (msg.t === 'room') {
          log.event(`game server: in room ${msg.code || ''}`);
          if (msg.key) this.session = { url, code: msg.code, id: msg.id, key: msg.key };
          done();
          if (!this.closed) this.watch(ws);
        }
        this.onMessage(msg);
      };
      ws.onerror = () => { log.event('game server: connection error'); done(new Error('Could not reach the game server. It may be offline, or this network blocks it.')); };
      ws.onclose = (ev) => {
        log.event(`game server: connection closed (code ${ev.code}${ev.reason ? `, ${ev.reason}` : ''}${ev.wasClean ? '' : ', not cleanly'})`);
        if (!settled) done(new Error('Could not reach the game server. It may be offline, or this network blocks it.'));
        else this.lost(`closed with code ${ev.code}`);
      };
    });
  }

  lost(why = 'connection lost') {
    if (this.closed) return;
    this.stop();
    if (this.log) this.log.end('lost', why);
    if (this.onClose) this.onClose();
  }

  send(msg) {
    if (this.ws && this.ws.readyState === 1 && !this.resuming) {
      try { this.ws.send(JSON.stringify(msg)); } catch { /* closing */ }
    }
  }

  stop() {
    this.closed = true;
    if (this.resuming) { clearTimeout(this.resuming.timer); this.resuming = null; }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', this.onVis);
  }

  destroy() {
    if (!this.closed && this.log) this.log.end('left');
    // leaving on purpose: tell the server, so it doesn't keep the seat 35 s for someone who isn't coming back
    // (rejoining meanwhile used to show two of the same player)
    if (!this.closed && this.ws && this.ws.readyState === 1 && this.session) { try { this.ws.send(JSON.stringify({ t: 'bye' })); } catch { /* closing */ } }
    this.stop();
    if (this.ws) { this.ws.onclose = null; try { this.ws.close(); } catch { /* ignore */ } }
  }
}
