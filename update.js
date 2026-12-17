// Updates by itself (owner's request, v12.2: "make it so that the game autoupdates when in lobby").
// Every couple of minutes (only while the page is showing) it reads the published index.html and its version
// NUMBER. When a newer version is out and the player is on the home screen, or waiting in a game-server room's
// lobby, it shows "Updating to version X in 5…" and reloads; in a room it comes straight back into the same
// room afterwards (main.js joins it again: the seat is kept 35 s, the same name takes it back).
// Never during a match, a practice game, the loading screen, or while hosting a direct (peer-to-peer) room (a
// reload would close it for everyone): the update then waits until the player is back on the home screen.
//
// Safe guards:
// - the check and the reload both put a fresh ?vcheck / ?upd in the address, so no saved (cached) copy of the old
//   page can come back; the game files then load with the new page's ?v= (index.html), so they are new too
// - a reload that still brings the old page (or the same new one keeps failing) is tried at most MAX_TRIES times
//   in RETRY_MS; after that it waits and shows a one-time "reload to update" note instead (no reload loop)
// - only a HIGHER number updates (a check that reads an older page does nothing)
// - typing (name, room code, chat…) in the last TYPING_MS, a friend's invite pop-up or an open overlay puts it off

export const UPDATE = {
  CHECK_MS: 120000,      // how often the published page is read while the page is showing
  FIRST_MS: 20000,       // the first check, this long after the page opened
  COUNT_S: 5,            // the notice counts down this many seconds before reloading
  TYPING_MS: 15000,      // a key pressed this recently puts the update off
  MAX_TRIES: 3,          // reloads to one version before giving up for RETRY_MS
  RETRY_MS: 15 * 60000,
  REJOIN_MS: 90000,      // the room is joined again after the reload only if the reload was this recent
};

const KEY = 'siteline-update';   // sessionStorage (this tab only): { to, n, t, room }

// '12.10' > '12.9' > '12.1'; anything that isn't a version number is null
export function parseVersion(s) {
  const m = /^\s*(\d+(?:\.\d+)*)\s*$/.exec(String(s == null ? '' : s));
  return m ? m[1].split('.').map(Number) : null;
}
export function newerVersion(a, b) {     // true when version a is higher than version b
  const x = parseVersion(a), y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d) return d > 0;
  }
  return false;
}
// the version NUMBER written in a copy of index.html (the line `var NUMBER = '12.1';`)
export function pageVersion(html) {
  const m = /var\s+NUMBER\s*=\s*['"](\d+(?:\.\d+)*)['"]/.exec(String(html || ''));
  return m ? m[1] : null;
}

function readState(store) {
  try { const s = JSON.parse(store.getItem(KEY) || 'null'); return s && typeof s === 'object' ? s : null; } catch (e) { return null; }
}
function writeState(store, s) {
  try { if (s) store.setItem(KEY, JSON.stringify(s)); else store.removeItem(KEY); } catch (e) { /* storage unavailable */ }
}

// opts:
//   version: this page's NUMBER (window.SITELINE_NUMBER)
//   spot(): where the player is: { kind: 'menu' } | { kind: 'room', code } (safe to update) | { kind: 'wait', why } | null
//   beforeReload(): called just before the reload (main.js lets the room keep the seat: no goodbye)
//   notice(text) → { set(text), remove() }: the on-screen note (main.js: a toast that stays)
//   toast(text, ms): a short note
//   env: for the check script (fetch, location, storage, timers, document, now); the real page by default
export function initAutoUpdate(opts) {
  const env = opts.env || {
    fetch: (...a) => fetch(...a),
    location, storage: sessionStorage, document,
    setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
    setInterval: (f, ms) => setInterval(f, ms),
    now: () => Date.now(),
    reload: (url) => location.replace(url),
    clean: (url) => history.replaceState(history.state, '', url),
  };
  const mine = String(opts.version || '');
  const st = {
    latest: null,          // the newest version the last check found (when newer than this page)
    checking: false,
    lastCheck: env.now() + UPDATE.FIRST_MS - UPDATE.CHECK_MS,   // (so the every-5-s timer leaves the first check to FIRST_MS)
    count: null,           // the countdown while it runs: { left, timer, note, kind }
    lastKey: -1e12,
    warned: '',            // the version the "reload to update" / "after this match" note was shown for
  };

  // ---- after a reload this script made ----
  const result = { updated: null, rejoin: null };
  const saved = readState(env.storage);
  if (saved && saved.to) {
    if (!newerVersion(saved.to, mine)) {
      // it worked: this page is the version it reloaded for (or newer)
      result.updated = mine;
      if (saved.room && env.now() - (saved.t || 0) < UPDATE.REJOIN_MS) result.rejoin = saved.room;
      writeState(env.storage, null);
    }
    // else: the reload still brought an older page; the counts stay, so it can't loop (see go())
  }
  // take ?upd out of the address again (it only made the reload skip the saved page)
  try {
    const u = new URL(env.location.href);
    if (u.searchParams.has('upd')) { u.searchParams.delete('upd'); env.clean(u.toString()); }
  } catch (e) { /* not a normal page address */ }

  // a key or a tap on a text field: the player is busy typing
  if (env.document && env.document.addEventListener) {
    env.document.addEventListener('keydown', () => { st.lastKey = env.now(); }, true);
    env.document.addEventListener('input', () => { st.lastKey = env.now(); }, true);
  }

  async function check() {
    if (st.checking || !mine) return;
    if (env.document && env.document.hidden) return;        // not while the page isn't showing (checked again when it shows)
    st.checking = true;
    st.lastCheck = env.now();
    try {
      const u = new URL(env.location.href);
      u.search = ''; u.hash = '';
      u.searchParams.set('vcheck', String(env.now()));
      const res = await env.fetch(u.toString(), { cache: 'no-store', credentials: 'same-origin' });
      if (res && res.ok) {
        const v = pageVersion(await res.text());
        if (v && newerVersion(v, mine)) st.latest = v;
      }
    } catch (e) { /* offline or the page couldn't be read: try again next time */ }
    st.checking = false;
    consider();
  }

  function busyTyping() { return env.now() - st.lastKey < UPDATE.TYPING_MS; }

  function where() {
    let s = null;
    try { s = opts.spot ? opts.spot() : null; } catch (e) { s = null; }
    if (s && (s.kind === 'menu' || s.kind === 'room') && busyTyping()) return { kind: 'wait', why: 'typing' };
    return s;
  }

  // too many tries to this version lately: don't reload again for a while
  function blocked(to) {
    const s = readState(env.storage);
    return !!(s && s.to === to && (s.n || 0) >= UPDATE.MAX_TRIES && env.now() - (s.t || 0) < UPDATE.RETRY_MS);
  }

  function consider() {
    const to = st.latest;
    if (!to || st.count) return;
    if (blocked(to)) {
      if (st.warned !== to + 'b') { st.warned = to + 'b'; opts.toast && opts.toast(`Version ${to} is out. Reload the page to get it.`, 8000); }
      return;
    }
    const s = where();
    if (!s) return;
    if (s.kind === 'wait') {
      // hosting a direct room: say once that it comes later (not in a match, and not for typing: that's a moment)
      if (s.why === 'host' && st.warned !== to) { st.warned = to; opts.toast && opts.toast(`Version ${to} is out. It installs by itself when you're back on the home screen.`, 7000); }
      return;
    }
    startCount(to, s);
  }

  function say(to, kind, left) {
    return kind === 'room'
      ? `New version ${to}: updating in ${left}… You'll be back in this room right after.`
      : `New version ${to}: updating in ${left}…`;
  }

  function startCount(to, s) {
    const c = st.count = { to, kind: s.kind, room: s.code || null, left: UPDATE.COUNT_S, timer: null, note: null };
    c.note = opts.notice ? opts.notice(say(to, c.kind, c.left)) : null;
    const step = () => {
      if (st.count !== c) return;
      const now = where();
      // moved somewhere it mustn't reload (started a game, opened a room, began typing…): put it off
      if (!now || now.kind === 'wait' || now.kind !== c.kind || (now.kind === 'room' && now.code !== c.room)) { stopCount(); return; }
      c.left--;
      if (c.left <= 0) { go(c); return; }
      if (c.note) c.note.set(say(to, c.kind, c.left));
      c.timer = env.setTimeout(step, 1000);
    };
    c.timer = env.setTimeout(step, 1000);
  }

  function stopCount() {
    const c = st.count;
    if (!c) return;
    st.count = null;
    env.clearTimeout(c.timer);
    if (c.note) c.note.remove();
  }

  function go(c) {
    if (c.note) c.note.set(`Updating to version ${c.to}…`);
    const s = readState(env.storage);
    const n = s && s.to === c.to && env.now() - (s.t || 0) < UPDATE.RETRY_MS ? (s.n || 0) + 1 : 1;
    writeState(env.storage, { to: c.to, n, t: env.now(), room: c.kind === 'room' ? c.room : null });
    try { if (opts.beforeReload) opts.beforeReload(c); } catch (e) { /* reload anyway */ }
    const u = new URL(env.location.href);
    u.hash = '';
    u.searchParams.set('upd', c.to);
    env.reload(u.toString());
  }

  // checks: the first one FIRST_MS after opening, then every CHECK_MS; again when the page shows after being hidden
  env.setInterval(() => {
    if (env.now() - st.lastCheck >= UPDATE.CHECK_MS - 1000) check();
    else consider();                       // a version already found: try again now the player may have moved
  }, 5000);
  if (env.document && env.document.addEventListener) {
    env.document.addEventListener('visibilitychange', () => {
      if (env.document.hidden) return;
      if (env.now() - st.lastCheck > 30000) check(); else consider();
    });
  }

  return {
    ...result,
    check, consider,
    get latest() { return st.latest; },
    get counting() { return !!st.count; },
  };
}
