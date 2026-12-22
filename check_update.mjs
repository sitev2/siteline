// node check_update.mjs — the game updating itself (update.js) on a pretend page: pretend clock, address, storage
// and published index.html. Checks it updates on the home screen and in a game-server room's lobby (and comes back to
// the room), waits during a match / while hosting a direct room / while typing, never loops when a reload keeps
// bringing the old page, ignores an older published page, and doesn't read the page while it's hidden.
// Exit code 1 if anything fails.
import { initAutoUpdate, newerVersion, pageVersion, UPDATE } from './update.js';
import { readFileSync } from 'node:fs';

let fails = 0;
const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) fails++; };

// ---- a pretend browser tab ----
function makeTab({ published = '12.2', href = 'https://sitev2.github.io/siteline/' } = {}) {
  let now = 1_000_000;
  const timers = [];   // { at, f, every }
  const listeners = {};
  const store = new Map();
  const tab = {
    published, fetches: [], reloads: [], cleaned: [], toasts: [], notes: [], offline: false,
    spot: { kind: 'menu' },
    href,
    document: {
      hidden: false,
      addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); },
    },
    storage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    fire(t) { for (const f of listeners[t] || []) f({}); },
    // run the clock forward ms milliseconds, step by step (async work between steps)
    async run(ms) {
      const end = now + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const t = timers[0];
        if (!t || t.at > end) break;
        now = t.at;
        if (t.every) t.at += t.every; else timers.shift();
        t.f();
        await new Promise(r => setImmediate(r));
      }
      now = end;
    },
  };
  tab.env = {
    fetch: async (url) => {
      tab.fetches.push(url);
      if (tab.offline) throw new Error('offline');
      return { ok: true, text: async () => `<script>var NUMBER = '${tab.published}';</script>` };
    },
    get location() { return { href: tab.href }; },
    storage: tab.storage,
    document: tab.document,
    setTimeout: (f, ms) => { const t = { at: now + ms, f }; timers.push(t); return t; },
    clearTimeout: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
    setInterval: (f, ms) => { const t = { at: now + ms, f, every: ms }; timers.push(t); return t; },
    now: () => now,
    reload: (url) => { tab.reloads.push(url); tab.stopped = true; timers.length = 0; },   // the page is gone
    clean: (url) => { tab.cleaned.push(url); tab.href = url; },
  };
  // open the page (again): a new script on the same tab (sessionStorage kept)
  tab.open = (version, href) => {
    timers.length = 0;
    if (href) tab.href = href;
    tab.stopped = false;
    tab.upd = initAutoUpdate({
      version, env: tab.env,
      spot: () => tab.spot,
      beforeReload: (c) => { tab.before = c; },
      notice: (text) => { const n = { text, gone: false }; tab.notes.push(n); return { set: (t) => { n.text = t; }, remove: () => { n.gone = true; } }; },
      toast: (text) => tab.toasts.push(text),
    });
    return tab.upd;
  };
  return tab;
}
const sec = (s) => s * 1000;

// ---- version numbers ----
ok(newerVersion('12.2', '12.1') && newerVersion('12.10', '12.9') && newerVersion('13.0', '12.9'), 'newer numbers: 12.2 > 12.1, 12.10 > 12.9, 13.0 > 12.9');
ok(!newerVersion('12.1', '12.1') && !newerVersion('12.0', '12.1') && !newerVersion('', '12.1') && !newerVersion('abc', '12.1'), 'not newer: same, lower, empty, not a number');
ok(pageVersion(readFileSync(new URL('./index.html', import.meta.url), 'utf8')) != null, 'the real index.html: its NUMBER line is found');

// ---- 1. home screen: a newer version → notice, count down, reload with a fresh address ----
{
  const tab = makeTab();
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + 100);
  ok(tab.fetches.length === 1 && /\?vcheck=\d+$/.test(tab.fetches[0]) && !tab.fetches[0].includes('#'), `first check after ${UPDATE.FIRST_MS / 1000} s reads index.html with a fresh ?vcheck`);
  ok(tab.notes.length === 1 && /12\.2/.test(tab.notes[0].text) && /5/.test(tab.notes[0].text), 'a notice shows: new version 12.2, updating in 5');
  await tab.run(sec(3));
  ok(tab.reloads.length === 0 && /in 2/.test(tab.notes[0].text), 'it counts down (2 left after 3 s), no reload yet');
  await tab.run(sec(3));
  ok(tab.reloads.length === 1 && tab.reloads[0] === 'https://sitev2.github.io/siteline/?upd=12.2', 'after 5 s it reloads to ?upd=12.2 (a fresh copy of the page)');
  // the new page opens
  const u = tab.open('12.2', tab.reloads[0]);
  ok(u.updated === '12.2' && !u.rejoin, 'the new page knows it was updated (to say "Updated to version 12.2"), no room to rejoin');
  ok(tab.href === 'https://sitev2.github.io/siteline/', 'the ?upd is taken out of the address again');
  ok(tab.storage.getItem('siteline-update') == null, 'the update note in this tab is cleared');
  tab.fetches.length = 0;
  await tab.run(UPDATE.FIRST_MS + UPDATE.CHECK_MS * 2);
  ok(tab.reloads.length === 1 && tab.fetches.length >= 2, 'up to date: it keeps checking but never reloads again');
}

// ---- 2. other address parts are kept (?server=, ?debug) ----
{
  const tab = makeTab({ href: 'https://sitev2.github.io/siteline/?server=wss://x.example&debug#top' });
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + sec(6));
  ok(tab.reloads[0] === 'https://sitev2.github.io/siteline/?server=wss%3A%2F%2Fx.example&debug=&upd=12.2', 'the reload keeps ?server and ?debug, drops #top');
  ok(!tab.fetches[0].includes('server='), 'the check reads the plain page (no ?server)');
}

// ---- 3. in a match: nothing until back in the room lobby; then it updates and comes back to the room ----
{
  const tab = makeTab();
  tab.spot = { kind: 'wait', why: 'game' };
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + UPDATE.CHECK_MS * 3);
  ok(tab.reloads.length === 0 && tab.notes.length === 0 && tab.toasts.length === 0, 'mid-match: no notice, no toast, no reload (for 6 minutes)');
  tab.spot = { kind: 'room', code: '1ABCDE' };       // the match ended: back in the lobby
  await tab.run(sec(5));
  ok(tab.notes.length === 1 && /back in this room/.test(tab.notes[0].text), 'back in the lobby: the notice says you will be back in this room');
  await tab.run(sec(6));
  ok(tab.reloads.length === 1 && tab.before && tab.before.room === '1ABCDE', 'it reloads (the page is told first, so the room keeps the seat)');
  const u = tab.open('12.2', tab.reloads[0]);
  ok(u.updated === '12.2' && u.rejoin === '1ABCDE', 'after the reload: join room 1ABCDE again');
}

// ---- 4. the room rejoin is skipped when the reload came long after (the seat is gone by then) ----
{
  const tab = makeTab();
  tab.spot = { kind: 'room', code: 'K7Q2P' };
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + sec(6));
  ok(tab.reloads.length === 1, 'a direct-room guest in the lobby updates too');
  await tab.run(UPDATE.REJOIN_MS + 1000);   // the page took ages to open
  const u = tab.open('12.2', tab.reloads[0]);
  ok(u.updated === '12.2' && !u.rejoin, `a reload that took over ${UPDATE.REJOIN_MS / 1000} s doesn't try to rejoin`);
}

// ---- 5. the countdown stops when the player moves on (starts a game / another room / types) ----
{
  const tab = makeTab();
  tab.spot = { kind: 'room', code: '1ABCDE' };
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + sec(2));
  ok(tab.notes.length === 1 && !tab.notes[0].gone, 'counting down in the lobby');
  tab.spot = { kind: 'wait', why: 'game' };           // the leader started the match
  await tab.run(sec(10));
  ok(tab.reloads.length === 0 && tab.notes[0].gone, 'the match started: the countdown stops, the notice goes, no reload');
  tab.spot = { kind: 'menu' };
  await tab.run(sec(5));
  ok(tab.notes.length === 2, 'back on the home screen: a new countdown');
  tab.fire('keydown');                               // typing a room code
  await tab.run(sec(10));
  ok(tab.reloads.length === 0 && tab.notes[1].gone, 'a key pressed: the countdown stops');
  await tab.run(UPDATE.TYPING_MS);
  await tab.run(sec(12));
  ok(tab.reloads.length === 1, `${UPDATE.TYPING_MS / 1000} s after the last key it counts down again and updates`);
}

// ---- 6. hosting a direct room: one note, no reload; it waits for the home screen ----
{
  const tab = makeTab();
  tab.spot = { kind: 'wait', why: 'host' };
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + UPDATE.CHECK_MS * 2);
  ok(tab.reloads.length === 0 && tab.toasts.length === 1 && /home screen/.test(tab.toasts[0]), 'hosting a direct room: one "installs when you\'re back on the home screen" note, no reload');
  tab.spot = { kind: 'menu' };
  await tab.run(sec(12));
  ok(tab.reloads.length === 1, 'back on the home screen: it updates');
}

// ---- 7. a reload that keeps bringing the old page: at most MAX_TRIES, then a note, no loop ----
{
  const tab = makeTab();
  tab.open('12.1');
  let loads = 0;
  for (let i = 0; i < 8; i++) {
    await tab.run(UPDATE.FIRST_MS + sec(7));
    if (tab.reloads.length > loads) { loads = tab.reloads.length; tab.open('12.1', tab.reloads[loads - 1]); }   // the old page came back
  }
  ok(loads === UPDATE.MAX_TRIES, `the old page came back every time: it reloaded ${loads} times (max ${UPDATE.MAX_TRIES}), then stopped`);
  ok(tab.toasts.some(t => /Reload the page/.test(t)), 'then it says once: version 12.2 is out, reload the page');
  await tab.run(UPDATE.RETRY_MS);
  await tab.run(UPDATE.CHECK_MS + sec(7));
  ok(tab.reloads.length === loads + 1, `after ${UPDATE.RETRY_MS / 60000} minutes it tries again`);
}

// ---- 8. an older published page, the page hidden, offline ----
{
  const tab = makeTab({ published: '12.0' });
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + UPDATE.CHECK_MS * 2);
  ok(tab.fetches.length >= 2 && tab.reloads.length === 0 && tab.notes.length === 0, 'the published page is older (12.0): nothing happens');
}
{
  const tab = makeTab();
  tab.document.hidden = true;
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + UPDATE.CHECK_MS * 3);
  ok(tab.fetches.length === 0, 'page hidden: it never reads the page');
  tab.document.hidden = false; tab.fire('visibilitychange');
  await new Promise(r => setImmediate(r));          // (the check's answer arrives)
  await tab.run(sec(6));
  ok(tab.fetches.length === 1 && tab.reloads.length === 1, 'shown again: it checks at once and updates');
}
{
  const tab = makeTab();
  tab.offline = true;
  tab.open('12.1');
  await tab.run(UPDATE.FIRST_MS + UPDATE.CHECK_MS);
  ok(tab.reloads.length === 0 && tab.notes.length === 0, 'offline: no update, no error');
  tab.offline = false;
  await tab.run(UPDATE.CHECK_MS + sec(7));
  ok(tab.reloads.length === 1, 'back online: the next check updates');
}

// ---- 9. the wiring in the real files ----
{
  const html = readFileSync(new URL('./index.html', import.meta.url), 'utf8');
  const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
  ok(/'update'/.test(html) && /window\.SITELINE_NUMBER = NUMBER/.test(html), 'index.html: update.js is in the files list and the page tells it its NUMBER');
  ok(/if \(!app\.updating\) cleanup\(\)/.test(main), 'main.js: an update reload sends no goodbye (the room keeps the seat)');
  // every game file that main.js loads, directly or through another, is in the files list: one left out keeps its old
  // saved copy after an update and is mixed with the new files (housestyles.js was missing from 12.4 to 13.9)
  const list = new Set([...html.match(/var files = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map(m => m[1] + '.js'));
  const loaded = new Set(['main.js']), left = [];
  for (const f of loaded) for (const m of readFileSync(new URL('./' + f, import.meta.url), 'utf8').matchAll(/(?:from|import|import\()\s*['"]\.\/([\w.-]+\.js)['"]/g)) {
    if (/^(three\.|cannon-es|peerjs)/.test(m[1])) continue;      // (the bundled libraries never change)
    if (!loaded.has(m[1])) { loaded.add(m[1]); if (!list.has(m[1])) left.push(m[1]); }
  }
  ok(loaded.size > 100 && !left.length, `index.html: all ${loaded.size} game files are in the files list${left.length ? `, except ${left.join(', ')}` : ''}`);
}

console.log(fails ? `\n${fails} check(s) FAILED` : '\nall checks passed');
process.exit(fails ? 1 : 0);
