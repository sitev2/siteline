// Opens the real game in a browser and starts every mode, to catch what stops it from running at all (a black screen, a
// crash while loading, a missing file): `node check_page.mjs [names…] [--part 1/3] [--shots folder] [--list]`
// For each one: a fresh page, the Practice game started, the loading screen gone, a few seconds of play, then: no errors,
// and the picture isn't blank. It checks that a mode STARTS and draws; how it plays is what the other checks are for.
// Nothing leaves this computer: the page is served from this folder and every other address is blocked (so no accounts,
// no game servers, no test rooms). Needs Playwright (`npm install playwright-core` anywhere NODE_PATH points to) and a
// Chrome / Chromium (Playwright's own, or CHROME=/path/to/chrome).
import { createServer } from 'node:http';
import { EventEmitter } from 'node:events';
import { createRequire, register } from 'node:module';
import { mkdirSync, readFile, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flickerScan } from './check_planes.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(n); return i < 0 ? null : args.splice(i, 2)[1]; };
const part = (opt('--part') || '1/1').split('/').map(Number), shots = opt('--shots'), list = args.includes('--list');
const names = args.filter(a => a[0] !== '-');

// every mode, and every map or level that is drawn by its own code
const match = (map) => ({ kind: 'match', map, level: 'easy', behavior: 'move', side: 'atk', count: 1 });
const dm = (map) => ({ kind: 'dm', map, level: 'easy', behavior: 'move', side: 'atk', count: 3 });
const br = (stage) => ({ kind: 'br', level: 'easy', stage, l1: true, l2: true, l3: true, cyOk: true, ghOk: true, l5: true });
const bg = (game) => ({ kind: 'bg', game, level: 'easy', bots: 1, clock: 0, move: 0 });
const GAMES = {
  menu: null, opening: 'opening', openingold: 'opening',      // (…old: as an iPad from before 2023 sees it)
  blip: 'blip',            // (the connection drops while the page opens)
  inarow: 'inarow',        // (many games in one visit: nothing of them stays in the graphics memory)
  warmup: 'warmup', warmguest: 'warmup',      // (warming up on the practice range while you wait in a room's lobby, yours or somebody else's)
  admin: 'admin',          // (the admin account's panel: every switch, in Practice, on the warm-up range and online)
  rooms: 'rooms',          // (Level 0 draws only the rooms you can see: nothing you should see may be missing)
  taken: 'taken',          // (a phone takes the 3D picture away for a moment, e.g. while another app is open)
  dronemaps: 'dronemaps',  // (the drone maps no other line here opens, each on High, Medium and Low graphics)
  snow: 'snow',            // (the winter maps while it snows: flakes in the open, none under a roof, by day and at night, on every graphics setting)
  flicker1: 'flicker', flicker2: 'flicker', flicker3: 'flicker', flicker4: 'flicker',      // (no two surfaces fight for the same place on any map: check_planes.mjs)
  replay: 'replay', replaydm: 'replay', replaylobby: 'replay',      // (highlights and the full replay of a match: watching, jumping about, the ways out; in a room while the others play on)
  sounds: 'sounds',        // (every recorded sound unpacks, starts on time and is the one the game plays; without the files the old ones play)
  buttons: 'buttons',      // (the touch buttons of every kind of game, on phones and an iPad: none on top of another)
  range: { kind: 'range', map: 'outpost', level: 'easy', behavior: 'still', count: 3 },
  outpost: match('outpost'), foundry: match('foundry'), frostline: match('frostline'), canal: match('canal'), flame: match('flame'),
  quarry: dm('quarry'), railyard: dm('railyard'), backroomsdm: dm('backroomsdm'),
  backrooms: br(0), garage: br(1), poolrooms: br(2), courtyard: br(3), greenhills: br(5),
  drones: { kind: 'fpv', map: 'meadow', laps: 1 }, laser: { kind: 'lz', bots: 2, rounds: 3, level: 'easy' }, carts: { kind: 'cd', size: 1, side: 'carts', half: 1, level: 'easy' },
  deathrun: { kind: 'dr', learn: false, map: 'random', bots: 2, rounds: 4, level: 'easy' }, blendin: { kind: 'hd', mode: 'task', map: 'market', bots: 3, rounds: 5, level: 'easy' },
  kingdoms: { kind: 'kd', map: 'twin', sandbox: false, bots: 2, level: 'easy' },
  chess: bg('chess'), checkers: bg('check'), connect4: bg('c4'), battleship: bg('ships'),
  estates: { kind: 'es', bots: 2, level: 'easy', time: 0, short: false, park: false }, hexlands: { kind: 'hx', bots: 2, level: 'easy', turn: 0 },
};
const unknown = names.filter(n => !(n in GAMES));
if (unknown.length) { console.log(`Not a name here: ${unknown.join(', ')}. Names: ${Object.keys(GAMES).join(', ')}`); process.exit(1); }
const todo = (names.length ? names : Object.keys(GAMES)).filter((n, i) => i % part[1] === part[0] - 1);
if (list) { console.log(todo.join('\n')); process.exit(0); }

// ---------- this folder as a website ----------
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const web = createServer((q, r) => {
  const p = normalize(decodeURIComponent(new URL(q.url, 'http://x').pathname)).replace(/^[\\/]+/, '') || 'index.html';
  readFile(join(ROOT, p), (e, data) => { r.writeHead(e || p.startsWith('..') ? 404 : 200, { 'content-type': TYPES[extname(p)] || 'application/octet-stream' }); r.end(e || p.startsWith('..') ? 'not found' : data); });
});
await new Promise(done => web.listen(0, '127.0.0.1', done));
const HOME = `http://127.0.0.1:${web.address().port}/`;

// ---------- the browser ----------
const need = createRequire(import.meta.url);
let pw = null;
for (const n of ['playwright', 'playwright-core']) { try { pw = pw || need(n); } catch (e) { /* the other name */ } }
if (!pw) { console.log('Playwright is not installed here (npm install playwright-core, and NODE_PATH to its node_modules folder).'); process.exit(1); }
const browser = await pw.chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--mute-audio',
  '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'] });       // (no address can be looked up, for WebRTC too)
if (shots) mkdirSync(shots, { recursive: true });

// The home screen opens before the rest of the game is here (loader.js): with everything else held back it must work, a
// button must wait for its part and then carry on by itself, Cancel must work, and so must trying again after the internet
// was gone; once the rest is here, a game starts without any connection at all.
async function opening(ctx, page, errors, old) {
  // (Safari before 17 can't fetch a file without running it: loader.js then brings the parts in one by one)
  if (old) await page.addInitScript(() => { const s = DOMTokenList.prototype.supports; DOMTokenList.prototype.supports = function (t) { return t === 'modulepreload' ? false : s.call(this, t); }; });
  let hold = true, fail = false, waiting = [];
  const rest = new Set(readFileSync(join(ROOT, 'index.html'), 'utf8').match(/var rest = \[([^\]]*)\]/)[1].replace(/\/\/.*/g, '').match(/[\w.-]+(?=')/g));
  // (which of those files have really arrived. "The network is quiet" isn't enough: it is quiet too while a file that was lost
  // waits to be fetched again, and the connection was then cut too early: failed twice on GitHub, Dec 2026)
  const got = new Set();
  page.on('requestfinished', r => { const u = new URL(r.url()); if (isRest(u)) got.add(u.pathname.slice(1).replace(/\.js$/, '')); });
  const isRest = (u) => String(u).startsWith(HOME) && rest.has(u.pathname.slice(1).replace(/\.js$/, ''));
  await ctx.route(isRest, r => { if (fail) r.abort(); else if (hold) waiting.push(r); else r.continue(); });
  const release = () => { hold = false; for (const r of waiting.splice(0)) r.continue(); };
  const open = (id) => page.evaluate(i => !document.getElementById(i).classList.contains('hidden'), id);
  const until = (id, on = true) => page.waitForFunction(([i, o]) => document.getElementById(i).classList.contains('hidden') !== o, [id, on], { timeout: START });
  const tap = (id) => page.evaluate(i => document.getElementById(i).click(), id);
  const want = (c, t) => { if (!c) errors.push(t); };
  await page.goto(HOME + '?debug', { waitUntil: 'domcontentloaded', timeout: START });
  await until('menu');
  for (const [b, s] of [['btn-settings', 'settings'], ['btn-account', 'account'], ['btn-friends', 'friends']]) {
    await tap(b); want(await open(s), `with the rest held back, ${b} doesn't open its screen`);
    if (s === 'settings') await page.evaluate(() => { for (const t of document.querySelectorAll('#settings .tab')) t.click(); });
    await page.evaluate(i => document.querySelector(`#${i} .back`).click(), s); want(await open('menu'), `${s}: Back doesn't go to the menu`);
  }
  await tap('btn-practice'); want(await open('loading') && !(await open('practice')), 'Practice pressed too early: no loading box');
  await tap('btn-cancel-load'); want(await open('menu') && !(await open('loading')), 'Cancel while a part loads doesn\'t go back to the menu');
  await tap('btn-practice');
  release(); await until('practice'); want(!(await open('loading')), 'the loading box stays after Practice opened');
  await page.evaluate(() => document.querySelector('#practice .back').click());
  // everything arrives by itself; then no connection at all, and games from three different parts start
  for (const end = Date.now() + START; got.size < rest.size;) {
    if (Date.now() > end) throw new Error(`these files never arrived by themselves: ${[...rest].filter(f => !got.has(f)).join(', ')}`);
    await page.waitForTimeout(100);
  }
  fail = true;
  for (const n of ['chess', 'deathrun']) {
    await page.evaluate(c => window.__app.practice(c), GAMES[n]);
    await page.waitForFunction(() => window.__app.game && !window.__app.state.starting, null, { timeout: START });
    await tap('btn-leave'); want(await open('menu'), `${n}: Leave doesn't go to the menu`);
  }
  // a page opened while the internet fails: it says so, and works once it is back
  await page.goto(HOME + '?debug&again', { waitUntil: 'domcontentloaded', timeout: START });
  await until('menu');
  const offline = u => String(u).includes('vcheck=');
  await ctx.route(offline, r => r.abort());
  await tap('btn-practice'); await page.waitForSelector('#toasts .toast', { timeout: START });
  want(/didn't load/.test(await page.textContent('#toasts')), 'a part that fails to load isn\'t explained'); want(!(await open('loading')), 'the loading box stays after a part failed');
  fail = false; await ctx.unroute(offline);
  await tap('btn-practice'); await until('practice');
}

// The connection drops while the page opens: whatever was lost, the player ends up with a home screen whose buttons work and
// nothing missing behind it, or (the file never comes) with words and a button, not with a dead screen.
async function blip(ctx, page, errors) {
  const lose = async (files, times, what, then) => {
    const left = Object.fromEntries(files.map(f => [f, times]));
    const mine = (u) => u.pathname.slice(1) in left;
    await ctx.route(mine, r => { const f = new URL(r.request().url()).pathname.slice(1); if (left[f]-- > 0) r.abort('connectionreset'); else r.continue(); });
    try { await page.goto(HOME + '?debug', { waitUntil: 'domcontentloaded', timeout: START }); await then(); } catch (e) { errors.push(`${what}: ${String(e.message || e).split('\n')[0]}`); }
    await page.evaluate(() => sessionStorage.clear()); await ctx.unroute(mine);
  };
  const works = async () => {
    await page.waitForFunction(() => window.__app && !document.getElementById('boot-note') && getComputedStyle(document.body).margin === '0px', null, { timeout: START });
    await page.evaluate(() => document.getElementById('btn-practice').click());
    await page.waitForFunction(() => !document.getElementById('practice').classList.contains('hidden'), null, { timeout: START });
  };
  await lose(['net.js'], 1, 'one file lost once', works);
  await lose(['net.js', 'friends.js'], 2, 'two files lost twice', works);
  await lose(['style.css', 'ui.css'], 2, 'the style sheets lost twice', works);
  await lose(['maps.js', 'three.core.js', 'bgchess.js'], 1, 'files behind the menu lost', async () => {
    const come = page.waitForEvent('requestfinished', { predicate: r => r.url().includes('/bgchess.js'), timeout: START });
    await works(); await come;      // (the last of the three comes by itself, nobody asked for it)
  });
  await lose(['opengames.js'], 99, 'a file that never comes', async () => {
    await page.waitForSelector('#boot-note button', { timeout: START });
    if (!/didn't load completely/.test(await page.textContent('#boot-note'))) errors.push('a file that never comes: the note doesn\'t say so');
  });
}

// Several games one after another, without closing the page: each must give its 3D picture back when it ends. (Each used to stay
// behind: ~50 MB a game on a phone, until the browser closed the page, v14.7.)
const startGame = async (page, n) => {
  await page.evaluate(c => window.__app.practice(c), GAMES[n]);
  await page.waitForFunction(() => window.__app.game && !window.__app.state.starting && document.getElementById('game-loading').classList.contains('hidden'), null, { timeout: START, polling: 200 });
};
async function inarow(page, errors) {
  await page.addInitScript(() => {
    const all = window.__pictures = [], get = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, o) { const c = get.call(this, kind, o); if (c && /webgl/.test(kind) && !all.includes(c)) all.push(c); return c; };
  });
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  // (one of every kind of game: each has its own way of ending)
  for (const n of ['chess', 'outpost', 'drones', 'deathrun', 'kingdoms', 'estates', 'hexlands', 'blendin']) {
    await startGame(page, n);
    const now = await page.evaluate(() => { const on = window.__pictures.filter(c => !c.isContextLost()).length; document.getElementById('btn-leave').click(); return on; });
    const left = await page.evaluate(() => window.__pictures.filter(c => !c.isContextLost() || c.canvas.width > 1).length);
    if (now !== 1) errors.push(`${n}: ${now} 3D pictures in use during the game, not 1`);
    if (left) errors.push(`${n}: its 3D picture stays in memory after leaving`);
  }
}
// The recorded sounds (recorded.js): every one unpacks at both sample rates phones and computers use, with something in every
// take and nothing of the tick in front of it; each play function really plays the recording; and with the files missing the
// game still makes a sound.
async function sounds(page, errors) {
  await page.route(/snd-\w+\.mp3/, r => r.abort());
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  const spy = () => {
    window.__played = [];
    AudioBufferSourceNode.prototype.start = function () { window.__played.push(this.buffer); if (this.onended) this.onended(); };
  };
  const all = async () => {
    const a = await import('./audio.js'), rec = await import('./recorded.js'), { SOUNDS } = await import('./soundlist.js'), { WEAPONS } = await import('./weapons.js'), bad = [];
    const at = { x: 1, y: 0, z: 1 }, own = { screech: () => a.playScreech(at) };
    const how = {
      gun: k => a.playShot(k, { silenced: !!WEAPONS[k].silenced }), door: k => a.playDoor(at, k), br: k => a.playBR(k, at), mon: k => own[k](), pool: k => a.playPool(k, at),
      dr: k => a.playDrone(k, at), run: k => a.playRun(k, at), kd: k => a.playKd(k, at), bg: k => a.playBg(k), es: k => a.playEs(k),
      step: k => a.playStep({ surface: k }), land: k => a.playLand({ surface: k }),
      imp: k => { const r = Math.random, rico = /Rico$/.test(k); Math.random = () => (rico ? 0.01 : 0.5); try { a.playImpact(k.replace('Rico', ''), at); } finally { Math.random = r; } },
    };
    // (the parts of reloads and the hits: through everything that plays them)
    const many = () => {
      for (const id of Object.keys(WEAPONS)) { a.reloadSequence(id, true); a.reloadSequence(id, false); a.boltSequence(id); a.pumpSequence(id); a.playEquip(id); a.inspectSequence(id); if (WEAPONS[id].reloadType === 'shell') a.inspectSequence(id, 'rack'); }
      for (const h of [0, 1]) for (const s of [0, 1]) { a.playHit(h, s); a.playKill(h, s); }
      a.playHurt('body', false); a.playExplosion(at); a.playDrop(at); a.playCasing(at); a.playDryFire();
    };
    return { a, rec, SOUNDS, bad, how, many };
  };
  await page.evaluate(`window.__all = ${all}; (${spy})()`);
  await page.waitForFunction(() => window.__app && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: START });
  // the files don't come: every sound is the one made in code
  const quiet = await page.evaluate(async () => {
    const { a, rec, SOUNDS, how, many } = await window.__all(), none = [];
    a.initAudio(); a.setRoom('desert', 'match');
    for (const id of Object.keys(SOUNDS)) { const [g, k] = id.split(/_(.*)/); window.__played = []; if (how[g]) { how[g](k); if (!window.__played.length || !window.__played[0]) none.push(id); } }
    window.__played = []; many(); if (window.__played.length < 60) none.push('reloads');
    if (rec.__recTest.ready.size) none.push('(the files were not held back)');
    return none;
  });
  if (quiet.length) errors.push(`silent when the sound files don't load: ${quiet.slice(0, 12).join(', ')}`);
  await page.unroute(/snd-\w+\.mp3/);
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: START });
  await page.evaluate(`window.__all = ${all}; (${spy})()`);
  const r = await page.evaluate(async () => {
    const { a, rec, SOUNDS, bad, how, many } = await window.__all(), T = rec.__recTest, ids = Object.keys(SOUNDS), len = {};
    for (const rate of [44100, 48000]) {
      const c = new OfflineAudioContext(1, 1, rate), next = ids.slice();
      await Promise.all([0, 1, 2, 3].map(async () => { for (let id; (id = next.shift());) {
        const s = SOUNDS[id], u = await T.unpack(id, c);
        u.takes.forEach((b, i) => {
          const x = b.getChannelData(0), n = x.length; let top = 0, first = 0;
          for (let j = 0; j < n; j++) top = Math.max(top, Math.abs(x[j]));
          while (first < n && Math.abs(x[first]) < top * 0.02) first++;
          if (top < 0.03 || top > 1.3) bad.push(`${id} take ${i} at ${rate}: loudest ${top.toFixed(2)}`);
          if (Math.abs(n / rate - s.takes[i][1]) > 0.02) bad.push(`${id} take ${i} at ${rate}: ${(n / rate).toFixed(2)} s, not ${s.takes[i][1]}`);
          // (the same start in both: the tick was found)
          const key = `${id} ${i}`; if (len[key] != null && Math.abs(len[key] - first / rate) > 0.004) bad.push(`${key} starts at ${(len[key] * 1000).toFixed(0)} ms at one rate and ${(first / rate * 1000).toFixed(0)} ms at the other`); len[key] = first / rate;
        });
      } }));
    }
    // played by the game: what is heard is one of its takes
    a.initAudio();
    const heard = new Set();
    for (const kind of ['match', 'br', 'hd', 'dr', 'fpv', 'kd', 'bg', 'es']) {
      a.setRoom('desert', kind); await Promise.all([...T.groups.values()]);
      const have = [...T.ready.keys()], whose = new Map(have.flatMap(id => T.ready.get(id).takes.map(b => [b, id])));
      for (const id of have) { const [g, k] = id.split(/_(.*)/); if (!how[g]) continue; window.__played = []; how[g](k); if (whose.get(window.__played[0]) !== id) bad.push(`${id} is not what the game plays in a '${kind}' game`); else heard.add(id); }
      if (kind === 'match') { window.__played = []; many(); for (const b of window.__played) heard.add(whose.get(b)); }
      if (kind === 'kd' && have.some(id => id.startsWith('gun_'))) bad.push('the guns stay in memory in a Kingdoms game');
    }
    for (const id of ids) if (!heard.has(id)) bad.push(`${id} is never played`);
    return { bad, n: ids.length };
  });
  errors.push(...r.bad.slice(0, 20));
  console.log(`      ${r.n} recorded sounds`);
}
// The 3D picture goes and comes back empty: the game must look the same again (Outpost's walls stayed darker without their
// reflections, the Poolrooms lost their patches of sunlight).
async function taken(page, errors) {
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  await page.addStyleTag({ content: 'body.check *{visibility:hidden!important} body.check #stage canvas{visibility:visible!important}' });
  const look = async () => {
    await page.evaluate(() => document.body.classList.add('check'));
    const png = (await page.screenshot()).toString('base64');
    return page.evaluate(async b => {
      document.body.classList.remove('check');
      const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode();
      const c = document.createElement('canvas'); c.width = 32; c.height = 18; const g = c.getContext('2d'); g.drawImage(im, 0, 0, 32, 18);
      return [...g.getImageData(0, 0, 32, 18).data].filter((v, i) => i % 4 < 3);
    }, png);
  };
  for (const n of ['range', 'poolrooms', 'chess', 'drones']) {
    await startGame(page, n);
    await page.waitForTimeout(1200);
    // (your gun comes up during the first second of the game's own clock, which runs slower on a slow computer: with the first
    // picture taken before that, the second one "looked different" by just the gun)
    await page.waitForFunction(() => { const g = window.__app.game, up = g.me && g.me.deployUntil; return !up || g.clock > up + 0.3; }, null, { timeout: START, polling: 100 });
    const before = await look();
    const back = await page.evaluate(async () => {
      const c = window.__app.game.renderer.getContext(), x = c.getExtension('WEBGL_lose_context'), rest = (ms) => new Promise(r => setTimeout(r, ms));
      x.loseContext(); await rest(400); x.restoreContext(); await rest(2500);
      return !c.isContextLost();
    });
    const after = await look(), off = before.reduce((s, v, i) => s + Math.abs(v - after[i]), 0) / before.length;
    if (!back) errors.push(`${n}: the 3D picture didn't come back`);
    else if (off > 5) errors.push(`${n}: looks different after the 3D picture came back (${off.toFixed(1)} of 255 on average)`);
    if (process.env.SHOW) console.log(`    ${n}: ${off.toFixed(2)}`);
    await page.evaluate(() => document.getElementById('btn-leave').click());
  }
}

// The real game server (server/server.mjs) in this process, with a pretend 'ws': the page's connection is handed to it, and so
// are pretend friends (friend(code, name) → { say(message), got, last(type) }).
let gameServer = null;
async function realServer() {
  if (gameServer) return gameServer;
  globalThis.__fakeWss = [];
  register('data:text/javascript,' + encodeURIComponent(`export async function resolve(spec, ctx, next) {
    if (spec === 'ws') return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent('import { EventEmitter } from "node:events"; export class WebSocketServer extends EventEmitter { constructor() { super(); this.clients = new Set(); globalThis.__fakeWss.push(this); } } export default { WebSocketServer };') };
    return next(spec, ctx); }`));
  const port = process.env.PORT = String(20000 + process.pid % 20000), say = console.log;
  console.log = () => {};
  await import('./server/server.mjs');
  await new Promise(r => setTimeout(r, 100));
  console.log = (...a) => { if (!/^\d+:\d\d:\d\d/.test(String(a[0]))) say(...a); };      // (not its log of rooms and players)
  const wss = globalThis.__fakeWss[0];
  const seat = (send) => { const w = new EventEmitter(); Object.assign(w, { readyState: 1, ping() {}, send, close: () => w.terminate(), terminate: () => { if (w.readyState === 1) { w.readyState = 3; w.emit('close'); } } }); wss.emit('connection', w, {}); return w; };
  let n = 0;
  gameServer = {
    port, seat,
    friend(code, name) {
      const got = [], w = seat(t => got.push(JSON.parse(t))), say = (m) => w.emit('message', JSON.stringify(m));
      say({ t: code ? 'join' : 'create', code, name, dev: `f${String(++n).padStart(23, '0')}` });
      return { say, got, last: (t) => [...got].reverse().find(m => m.t === t), leave: () => { say({ t: 'bye' }); w.terminate(); } };
    },
  };
  return gameServer;
}
async function warmup(page, errors, guest) {
  const S = await realServer(), addr = `127.0.0.1:${S.port}`;
  await page.route(u => u.host === addr, r => r.continue());
  await page.routeWebSocket(u => u.host === addr, ws => { const w = S.seat(t => ws.send(t)); ws.onMessage(t => w.emit('message', t)); ws.onClose(() => w.terminate()); });
  const want = (c, t) => { if (!c) errors.push(t); if (process.env.SHOW) console.log(`    ${c ? 'ok  ' : 'FAIL'} ${t}`); };
  const open = (id) => page.evaluate(i => !document.getElementById(i).classList.contains('hidden'), id);
  const until = (id, on = true) => page.waitForFunction(([i, o]) => document.getElementById(i).classList.contains('hidden') !== o, [id, on], { timeout: START });
  const tap = (id) => page.evaluate(i => document.getElementById(i).click(), id), text = (id) => page.evaluate(i => document.getElementById(i).textContent, id);
  const inGame = (warm) => page.waitForFunction(w => { const a = window.__app; return a.game && !a.state.starting && !!a.state.warm === w && document.getElementById('game-loading').classList.contains('hidden'); }, warm, { timeout: START });
  const now = () => page.evaluate(() => { const a = window.__app.state, g = a.game; return { warm: !!a.warm, game: !!g, targets: g ? [...g.remotes.values()].length : 0, map: g && g.world.def.name, mode: a.mode, roster: a.roster.map(p => p.name).join(' '), canvases: document.querySelectorAll('canvas#game-canvas').length }; });
  const warm = async () => { await tap('btn-warm'); await inGame(true); };
  const asGuest = async () => {
    // as a guest: the host starts while you are on the range, or while it is still loading; the host removes you; the host leaves
    for (const how of ['ready', 'loading', 'removed', 'gone']) {
      const host = S.friend(null, 'Hal'), room = host.last('room').code;
      await page.evaluate(c => { document.getElementById('code').value = c; document.getElementById('btn-join').click(); }, `1${room}`); await until('lobby');
      if (how === 'ready') want(/straight into the match/.test(await text('warm-text')), 'a guest is told that the match starts by itself');
      if (how === 'loading') { await tap('btn-warm'); await page.waitForFunction(() => window.__app.state.warm, null, { timeout: START }); } else { await warm(); await tap('btn-resume'); }
      if (how === 'removed') {
        host.say({ t: 'kick', id: host.last('roster').roster.find(p => p.name === 'Ann').id }); await until('menu');
        s = await now(); want(!s.warm && !s.game && /removed you/.test(await text('net-error-text')), 'removed from the room: the home screen says so');
      } else if (how === 'gone') {
        host.leave(); await page.waitForFunction(() => window.__app.state.roster.length === 1, null, { timeout: START });
        want((await now()).warm && await page.evaluate(() => document.body.classList.contains('is-host')), 'the host leaves: you stay on the range, and the room is yours');
        const eve = S.friend(room, 'Eve'); await until('lobby'); want((await now()).roster === 'Ann Eve', 'and the next one who joins brings you back to its lobby');
        eve.leave(); await tap('btn-leave-lobby'); await until('menu');
      } else {
        host.say({ t: 'startMatch' });
        await inGame(false); s = await now();
        want(!s.warm && s.game && s.roster.includes('Hal') && s.targets === 1 && s.canvases === 1 && !(await page.evaluate(() => window.__app.game.practice)), `the host starts ${how === 'loading' ? 'while the range is still loading' : 'while you are on the range'}: you are in the match`);
        want(await open('pause') && await text('btn-leave') === 'Leave match', 'and its menu is the match\'s again');
        await tap('btn-leave'); await until('menu');
      }
      host.leave();
    }
  };
  await page.goto(`${HOME}?debug&server=ws://${addr}`, { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  await page.fill('#name', 'Ann');
  let s;
  if (guest) { await asGuest(); return; }
  // alone in your own room
  await tap('btn-host'); await until('lobby');
  const code = (await text('room-code')).slice(1);
  want(/as soon as somebody joins/.test(await text('warm-text')), 'the lobby offers the warm-up');
  await warm();
  s = await now();
  want(s.targets >= 3 && s.mode === 'client' && s.roster === 'Ann' && !(await open('lobby')), 'the range opens with targets, and you are still in the room');
  want(await open('pause') && /Back to the lobby/.test(await text('btn-leave')) && await text('pause-title') === 'Warm-up' && await open('pause-invite'), 'its menu says so, with the way back and the invite link');
  await tap('btn-resume');
  // (your shots reach the range, not the room)
  const shot = await page.evaluate(() => { const W = window.__app.state.warm, f = W.server.receive.bind(W.server); return new Promise(r => { let n = 0; W.server.receive = (id, m) => { f(id, m); if (m.t === 'st' && ++n > 3) r(true); }; setTimeout(() => r(false), 8000); }); });
  want(shot, 'the range runs on this device');
  await tap('btn-leave'); await until('lobby');
  s = await now(); want(!s.warm && !s.game && s.canvases === 0 && s.roster === 'Ann', 'Back to the lobby: the range is gone, the room is not');
  // somebody joins: back to the lobby after 5 s
  await warm(); await tap('btn-resume');
  let ben = S.friend(code, 'Ben');
  await page.waitForFunction(() => /Ben joined. Back to the lobby/.test(document.getElementById('toasts').textContent), null, { timeout: START });
  want((await now()).warm, 'a friend joins: told at once, still on the range');
  await until('lobby'); s = await now();
  want(!s.warm && !s.game && s.roster === 'Ann Ben' && !(await page.evaluate(() => document.getElementById('btn-start').disabled)), 'and then back in the lobby, ready to start');
  // not alone any more: a third player doesn't pull you out, and one who leaves again within the 5 s doesn't either
  await warm(); await tap('btn-resume');
  const cat = S.friend(code, 'Cat'); await page.waitForTimeout(6000);
  want((await now()).warm && (await now()).roster === 'Ann Ben Cat', 'with company already there, the next one who joins doesn\'t pull you out');
  cat.leave(); ben.leave(); await page.waitForFunction(() => window.__app.state.roster.length === 1, null, { timeout: START });
  ben = S.friend(code, 'Ben'); await page.waitForTimeout(1500); ben.leave(); await page.waitForTimeout(5000);
  want((await now()).warm, 'somebody who is gone again within the 5 seconds: you stay');
  // leaving the page's room from the lobby after a warm-up
  await tap('btn-leave'); await until('lobby'); await tap('btn-leave-lobby'); await until('menu');
  s = await now(); want(!s.warm && !s.game && s.mode === null, 'Leave still leaves the room');
}

// Level 0 and the Backrooms deathmatch map draw only the rooms that can be seen from where you are (brview.js seeCells). From
// many spots, with doors shut, open and kicked in: 1. every cell a line of sight runs through is among the ones it lists;
// 2. the picture is the same as with everything drawn; 3. it really draws a lot less.
// Highlights and replays (replay.js, replayplay.js): a short bot match is played at many times the speed, then watched. What is on
// the screen must be what is on the tape, wherever you jump to; every button works and fits; only one 3D picture at a time; and
// every way out leads back to where you came from, or into the match if the room plays on.
async function replay(page, errors, online, dm) {
  const S = online ? await realServer() : null, addr = online ? `127.0.0.1:${S.port}` : '';
  if (online) {
    await page.route(u => u.host === addr, r => r.continue());
    await page.routeWebSocket(u => u.host === addr, ws => { const w = S.seat(t => ws.send(t)); ws.onMessage(t => w.emit('message', t)); ws.onClose(() => w.terminate()); });
  }
  const want = (c, t) => { if (!c) errors.push(t); if (process.env.SHOW) console.log(`    ${c ? 'ok  ' : 'FAIL'} ${t}`); };
  const open = (id) => page.evaluate(i => !document.getElementById(i).classList.contains('hidden'), id);
  const until = (id, on = true) => page.waitForFunction(([i, o]) => document.getElementById(i).classList.contains('hidden') !== o, [id, on], { timeout: START });
  const tap = (id) => page.evaluate(i => document.getElementById(i).click(), id), text = (id) => page.evaluate(i => document.getElementById(i).textContent, id);
  const watching = () => page.waitForFunction(() => { const a = window.__app.state; return a.replay && a.replay.game.wasWatch && document.getElementById('game-loading').classList.contains('hidden'); }, null, { timeout: START });
  const pictures = () => page.evaluate(() => window.__pictures.filter(c => !c.isContextLost()).length);
  await page.addInitScript((whole) => {
    const all = window.__pictures = [], get = HTMLCanvasElement.prototype.getContext, now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    HTMLCanvasElement.prototype.getContext = function (kind, o) { const c = get.call(this, kind, o); if (c && /webgl/.test(kind) && !all.includes(c)) all.push(c); return c; };
    let off = 0;      // (the clock can be put forward: a match of minutes in seconds)
    performance.now = whole ? () => Math.floor(now() + off) : () => now() + off; window.requestAnimationFrame = (f) => raf(t => f(t + off)); window.__later = (ms) => { off += ms; };
    // f(game, step): the replay step by step (60 a second) without drawing it
    window.__undrawn = (f) => {
      const g = window.__app.state.replay.game, frame = window.requestAnimationFrame, draw = g.renderer.render, none = () => {};
      window.requestAnimationFrame = none; g.renderer.render = none; if (g.post) g.post.render = none;
      const out = f(g, () => g.loop(g.last + 1000 / 60));
      window.requestAnimationFrame = frame; g.renderer.render = draw; if (g.post) delete g.post.render;
      return out;      // (the picture that was asked for before goes on by itself)
    };
  }, dm);      // (the deathmatch on a clock that counts whole milliseconds, as an iPad's does)
  const match = async (n, rounds) => {
    await startGame(page, n);
    await page.evaluate(async (rounds) => {
      const g = window.__app.state.server, over = () => !document.getElementById('over').classList.contains('hidden');
      g.settings.winRounds = rounds;
      for (let i = 0; i < 60000 && !over(); i++) { window.__later(50); g.tick(); await null; if (i % 1000 === 5) await new Promise(r => setTimeout(r, 0)); }
    }, rounds);
  };
  await page.goto(`${HOME}?debug${online ? `&server=ws://${addr}` : ''}`, { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  want(!(await open('btn-last')), 'nothing to watch before the first match');
  await match(dm ? 'quarry' : 'outpost', 2);
  want(await open('over') && await open('over-replay') && await open('btn-reel') && await open('btn-replay'), 'the results offer the highlights and the full replay');
  if (online) {
    // a guest watches the last match from the lobby; the host starts; then the host goes back to the lobby while you watch
    await tap('btn-over-leave'); await until('menu');
    await page.fill('#name', 'Ann');
    const host = S.friend(null, 'Hal'), room = host.last('room').code;
    await page.evaluate(c => { document.getElementById('code').value = c; document.getElementById('btn-join').click(); }, `1${room}`); await until('lobby');
    await tap('btn-last-lobby'); await watching();
    want(!(await open('lobby')) && await pictures() === 1, 'the last match opens from a room\'s lobby');
    await page.keyboard.press('Escape'); await until('lobby');
    want(await pictures() === 0 && await page.evaluate(() => window.__app.state.mode === 'client' && window.__app.state.roster.length === 2), 'Esc goes back to the lobby, still in the room');
    await tap('btn-last-lobby'); await watching();
    host.say({ t: 'startMatch' });
    await page.waitForFunction(() => { const a = window.__app; return a.game && !a.state.starting && !a.state.replay && document.getElementById('game-loading').classList.contains('hidden'); }, null, { timeout: START });
    want(await pictures() === 1 && await page.evaluate(() => !document.body.classList.contains('replay-mode') && document.getElementById('replay').classList.contains('hidden') && window.__app.game.remotes.size === 1 && !window.__app.game.rec), 'the host starts: the replay makes way for the match');
    host.say({ t: 'toLobby' }); await until('lobby');
    await tap('btn-last-lobby'); await watching();
    host.say({ t: 'kick', id: host.last('roster').roster.find(p => p.name === 'Ann').id }); await until('menu');
    want(await pictures() === 0 && !(await open('replay')) && /removed you/.test(await text('net-error-text')), 'removed from the room while you watch: the home screen says so');
    host.leave();
    return;
  }
  // ---- the highlights ----
  if (dm) { await tap('btn-over-leave'); await until('menu'); await tap('btn-last'); } else await tap('btn-reel'); await watching();
  want(await page.evaluate(() => !window.__app.game) && await pictures() === 1 && !(await open('over')), 'the replay opens, and the finished game\'s picture is gone');
  // what is on the screen at a place on the timeline, against the tape
  const look = (p) => page.evaluate(async (p) => {
    const R = window.__app.state.replay, g = R.game, rec = g.rec, frame = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    if (p != null) { g.playing = false; R.go(p); await frame(); await frame(); }
    let off = 0, wrong = 0;
    for (const r of g.remotes.values()) {
      const q = rec.pose(r.id, g.t + 50, {}, g.t);
      if (q) off = Math.max(off, Math.hypot(q.x - r.rp.x, q.y - r.rp.y, q.z - r.rp.z));
      if (r.alive !== !!rec.alive(rec.at(g.t), r.id)) wrong++;
    }
    const w = g.remotes.get(g.watch), c = g.camera.position, round = rec.rounds.filter(x => x.from <= g.t).pop();
    const dead = [...g.remotes.values()].filter(r => !r.alive).length;
    return { off, wrong, watch: g.watch, alive: w.alive, eye: Math.hypot(c.x - w.rp.x, c.z - w.rp.z), up: c.y - w.rp.y, bodies: g.ragdolls.list.length, dead, round: round ? round.n : 0, hud: g.round, p: g.p, len: g.track.length, chapter: g.chapter, clips: R.clips.length, who: g.track.chapters[g.chapter].who, kind: g.cams.kind, clean: g.cams.clean, rate: g.rate(), slow: g.track.cuts[g.c].slow, bar: document.getElementById('rp-title').textContent };
  }, p);
  let s = await look(50);
  want(s.watch === s.who && s.alive && s.kind === 'intro' && s.up > 1.7 && s.clean, 'a highlight begins above the player it is about');
  s = await look(1500);
  want(s.watch === s.who && s.alive && s.eye < 0.3 && s.up > 1.3 && !s.clean, 'and is seen through their eyes');
  // the last kill once more: played step by step without drawing. Where the camera is, and what it sees
  const film = await page.evaluate(() => window.__undrawn((g, step) => {
    const R = window.__app.state.replay, T = g.track, bad = [], V = g.camera.position, how = new Set();
    for (const cut of T.cuts.filter(c => c.again)) {
      g.playing = true; R.go(cut.p0); step();
      let was = null, still = 0, moved = 0, jump = 0, inWall = 0, hidden = 0, n = 0, named = 0, skulls = 0, gone = 0, far = 0, t = g.t;
      for (let i = 0; i < 900 && !g.over && T.cuts[g.c] === cut; i++) {
        const h = cut.hold, C = g.camera, d = was ? Math.hypot(V.x - was.x, V.y - was.y, V.z - was.z) : 0;
        if (h && T.holding(cut, g.p)) {
          still = Math.max(still, Math.abs(g.t - h.t)); moved += d;
          const q = g.remotes.get(h.victim); if (!q.alive || !q.model.root.visible) gone++;
        }
        // (the body is drawn where it falls from its first picture on)
        for (const q of g.ragdolls.list) for (const { mesh: { position: m }, body: { position: o } } of Object.values(q.parts)) far = Math.max(far, Math.hypot(m.x - o.x, m.y - o.y, m.z - o.z));
        if (was && g.cams.spot === was.spot && g.cams.other === was.other) jump = Math.max(jump, d);
        if (g.t < t) bad.push('time ran backwards');
        const at = (x, y, z) => { const dx = x - V.x, dy = y - V.y, dz = z - V.z, l = Math.hypot(dx, dy, dz) || 1; return { l, free: g.world.trace(V.x, V.y, V.z, dx / l, dy / l, dz / l, l).t }; };
        if (g.world.blocked(V.x, V.z, 0.02, V.y, 0, 0.02)) inWall++;
        // (the one who falls stays in the picture afterwards)
        const b = h && g.p > cut.p0 + h.t - cut.from + h.ms + 500 && g.ragdolls.chestOf(h.victim);
        if (b) { n++; const q = at(b.x, b.y + 0.1, b.z); if (q.free < q.l - 0.4) hidden++; }
        if (g.cams.eyes || !document.body.classList.contains('rp-clean') && i > 2) bad.push('not shown like a film');
        // (whom it hit has their name over them, and a skull only once the bullet has arrived)
        const hitTag = h && [...document.querySelectorAll('#rp-tags .hit')].find(e => e.style.display !== 'none'), landed = h && g.p > cut.p0 + h.t - cut.from + h.ms;
        if (hitTag) { named++; const q = g.remotes.get(h.victim); if (hitTag.textContent !== (h.victim === g.rec.myId ? 'You' : q.name)) bad.push(`the wrong name: ${hitTag.textContent}`); const skull = !!hitTag.querySelector('svg'); if (skull && !landed) bad.push(`a skull ${Math.round(cut.p0 + h.t - cut.from + h.ms - g.p)} ms before the bullet has arrived`); if (skull) skulls++; }
        was = { x: V.x, y: V.y, z: V.z, spot: g.cams.spot, other: g.cams.other }; t = g.t; how.add(cut.plan ? cut.plan.how : g.cams.kind); step();
      }
      if (cut.hold && (still > 0.01 || moved < 0.4)) bad.push(`the camera moved ${moved.toFixed(1)} m while time stood still (${still.toFixed(1)} ms)`);
      if (gone) bad.push(`whoever is hit is missing in ${gone} pictures while the bullet flies`);
      if (far > 0.6) bad.push(`a body is drawn ${far.toFixed(1)} m from where it falls`);
      if (cut.hold && (named < 40 || !skulls)) bad.push(`nobody says who was hit (${named}, ${skulls})`);
      if (jump > 1.6) bad.push(`the camera jumped ${jump.toFixed(1)} m`);
      if (inWall > 6) bad.push(`in a wall for ${inWall} pictures (${cut.plan && cut.plan.how})`);
      if (n && hidden > n * 0.5) bad.push(`the one who fell is hidden (${cut.plan && cut.plan.how})`);
    }
    g.playing = false;
    return { bad: [...new Set(bad)], how: [...how] };
  }));
  want(!film.bad.length, `every last kill once more, from outside (${film.how.join(', ')}) ${film.bad.join('; ')}`);
  const slow = await page.evaluate(() => { const g = window.__app.state.replay.game, c = g.track.cuts.find(c => c.slow != null); return c ? c.p0 + c.slow - c.from + 200 : null; });
  want(slow != null && (s = await look(slow)).rate < 0.5, 'slow motion round its last kill');
  if (dm) {
    await page.keyboard.press('Escape'); await until('menu');
    want(await pictures() === 0 && !(await open('over')), 'opened from the home screen, Esc goes back there');
    return;
  }
  // ---- the whole match: jumping back and forth ----
  await tap('rp-switch');
  const len = await page.evaluate(() => window.__app.state.replay.game.track.length), bad = [];
  for (const k of [0.1, 0.42, 0.97, 0.3, 0.49, 0.6, 0.05]) {
    s = await look(len * k);
    if (s.off > 0.05 || s.wrong || s.round !== s.hud || Math.abs(s.p - len * k) > 1500 || s.bodies !== s.dead) bad.push(`${k}: ${JSON.stringify(s)}`);
  }
  want(!bad.length, `everybody is where the tape says, wherever you jump to ${bad.join(' ')}`);
  await page.evaluate(() => { const R = window.__app.state.replay; R.go(2000); R.game.playing = true; R.setSpeed(1); R.setSpeed(1); });
  await page.waitForFunction(() => window.__app.state.replay.game.p > 9000, null, { timeout: START });
  s = await look(null); want(s.off < 0.6 && !s.wrong, `and while it plays at 4 times the speed (${s.off.toFixed(2)} m)`);
  // ---- the buttons and the keys ----
  const state = () => page.evaluate(() => { const g = window.__app.state.replay.game; return { on: g.playing && !g.over, speed: g.speed, cam: g.cams.mode, watch: g.watch, p: g.p, ch: g.track.chapterAt(g.p) }; });
  // (what should happen, however late the pictures come on a slow computer: never a fixed wait)
  const soon = (f, arg) => page.waitForFunction(f, arg, { timeout: 20_000 }).then(() => true, () => false);
  await page.evaluate(() => { const R = window.__app.state.replay; R.game.speed = 1; R.game.playing = false; });
  let a = await state(); await page.keyboard.press('Space'); let b = await state(); want(!a.on && b.on, 'Space plays');
  await tap('rp-play'); a = await state(); want(!a.on, 'and the button stops');
  await tap('rp-who-next'); b = await state(); want(b.watch !== a.watch, 'the next player');
  // ---- the cameras: every one from the list, where it stands and whether it sees them ----
  want((await state()).cam === 'auto', 'the director chooses the camera at first');
  for (const [id, fits] of [['eyes', s => s.eye < 0.1 && Math.abs(s.up - 1.62) < 0.3 && s.gun], ['follow', s => s.eye > 0.3 && s.eye < 3.5 && s.sees], ['top', s => s.up > 2 && s.pitch < -0.5 && s.sees], ['film', s => s.eye > 1.5 && s.sees], ['free', s => s.kind === 'free']]) {
    await tap('rp-cam'); const list = await open('rp-cams'); await page.evaluate(i => document.querySelector(`#rp-cams [data-cam=${i}]`).click(), id);
    const v = await page.evaluate(() => window.__undrawn((g, step) => {
      for (let i = 0; i < 90; i++) step();
      const w = g.remotes.get(g.watch), c = g.camera.position, x = w.rp.x - c.x, z = w.rp.z - c.z;
      // (head or chest: with a tall crate at their back only the head shows)
      const sees = [1.6, 1.2].some(h => { const y = w.rp.y + h - c.y, l = Math.hypot(x, y, z); return g.world.trace(c.x, c.y, c.z, x / l, y / l, z / l, l).t > l - 0.5; });
      return { kind: g.cams.kind, alive: w.alive, eye: Math.hypot(x, z), up: c.y - w.rp.y, pitch: g.camera.rotation.x, sees, gun: !!g.viewModel && g.viewModel.visible, plate: (() => {
        // (their plate stands over their head; through their eyes there are no names, and none closer than 1.15 m either (replaymarks.js): with a wall behind it the camera above them comes that close)
        const T = [...document.querySelectorAll('#rp-tags .star')].filter(e => e.style.display !== 'none'); if (g.cams.eyes || Math.hypot(x, w.rp.y + 1.98 - c.y, z) < 1.15) return !T.length;
        const r = T.length === 1 && T[0].getBoundingClientRect(), p = g.camera.position.clone().set(w.rp.x, w.rp.y + 1.98, w.rp.z).project(g.camera), px = (p.x + 1) / 2 * innerWidth, py = (1 - p.y) / 2 * innerHeight;
        return !!r && T[0].textContent === (w.id === g.rec.myId ? 'You' : w.name) && Math.abs(r.left + r.width / 2 - px) < 3 && (Math.abs(r.bottom - py) < 16 || py < 118);
      })(), shown: w.model.root.visible };
    }));
    want(list && !(await open('rp-cams')) && v.kind === id && v.alive && fits(v) && (id === 'free' || v.plate) && v.shown === (id !== 'eyes'), `camera: ${id} ${JSON.stringify(v)}`);
  }
  // ---- who is who: a line round everybody, the watched one's in white; on and off ----
  const marks = () => page.evaluate(() => window.__undrawn((g, step) => {
    step(); const w = g.remotes.get(g.watch), c = g.camera.position, out = { close: Math.hypot(w.rp.x - c.x, w.rp.y + 1.98 - c.y, w.rp.z - c.z) < 1.15, n: 0, off: 0, star: 0, names: [...document.querySelectorAll('#rp-tags > *')].filter(e => e.style.display !== 'none').length };
    for (const r of g.remotes.values()) for (const p of Object.values(r.model.rag)) { const m = p.seg.children.filter(c => c.userData.rim); if (m.length !== 1) return { broken: `${m.length} lines on one part` }; if (!m[0].material.depthTest) return { broken: 'seen through walls' }; out.n++; if (!m[0].material.visible) out.off++; if (m[0].material.uniforms.tint.value.getHexString() === 'ffffff') { out.star++; if (r.id !== g.watch) out.broken = 'white round somebody else'; } }
    return out;
  }));
  await page.keyboard.press('4'); let mk = await marks(); want(!mk.broken && mk.n >= 30 && !mk.off && mk.star > 8 && (mk.names >= 1 || mk.close), `everybody has their line and the watched one a white one ${JSON.stringify(mk)}`);
  await page.keyboard.press('n'); mk = await marks(); want(mk.off === mk.n && !mk.names, `N takes the names and lines away ${JSON.stringify(mk)}`);
  await tap('rp-cam'); await tap('rp-names'); mk = await marks(); want(!mk.off && (mk.names >= 1 || mk.close) && await open('rp-cams'), `and the button in the list brings them back ${JSON.stringify(mk)}`);
  await page.evaluate(() => window.__app.state.replay.menu(false)); await page.keyboard.press('6');
  const eye = () => page.evaluate(() => { const c = window.__app.state.replay.game.camera.position; return [c.x, c.y, c.z]; });
  const steps = (n) => page.evaluate(n => window.__undrawn((g, step) => { for (let i = 0; i < n; i++) step(); }), n);
  let e0 = await eye(); await page.keyboard.down('r'); await steps(42); await page.keyboard.up('r'); let e1 = await eye(); want(e1[1] > e0[1] + 0.3, 'the free camera flies');
  await steps(60); e0 = await eye(); await steps(30); e1 = await eye(); want(Math.hypot(e1[0] - e0[0], e1[1] - e0[1], e1[2] - e0[2]) < 0.05, 'and stops');
  await page.keyboard.press('c'); want((await state()).cam === 'auto', 'C goes round to the first again'); await page.keyboard.press('4'); want((await state()).cam === 'top', 'and 4 is the one from above');
  await tap('rp-next'); want(await soon(ch => { const g = window.__app.state.replay.game; return g.track.chapterAt(g.p) === ch; }, a.ch + 1), 'the next round'); b = await state();
  await page.keyboard.press('ArrowRight'); want(await soon(p => Math.abs(window.__app.state.replay.game.p - p - 10000) < 300, b.p), '10 seconds on');
  await tap('rp-speed'); want((await state()).speed === 2, 'faster');
  // ---- every button fits, on every screen ----
  for (const [width, height] of [...PHONES, [360, 640], [390, 844], [1280, 720]]) {
    await page.setViewportSize({ width, height }); await page.waitForTimeout(120);
    const out = await page.evaluate(() => {
      window.__app.state.replay.wake(); window.__app.state.replay.menu(false);
      const L = [...document.querySelectorAll('#rp-bar button, #rp-bar input')].map(b => ({ id: b.id, r: b.getBoundingClientRect() })).filter(b => b.r.width), out = [];
      if (L.length < 13) out.push(`only ${L.length} buttons`);
      for (const { id, r } of L) { if (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || r.top < innerHeight * 0.35) out.push(`${id} doesn't fit`); if (id !== 'rp-seek' && (r.height < 43 || r.width < 40)) out.push(`${id} is small (${r.width | 0} x ${r.height | 0})`); }
      L.forEach((a, i) => { for (const b of L.slice(i + 1)) if (Math.min(a.r.right - b.r.left, b.r.right - a.r.left, a.r.bottom - b.r.top, b.r.bottom - a.r.top) > 1) out.push(`${a.id} and ${b.id} lie over each other`); });
      window.__app.state.replay.menu(true);
      for (const b of document.querySelectorAll('#rp-cams button')) { const r = b.getBoundingClientRect(); if (document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) !== b || r.left < 0 || r.top < 0 || r.right > innerWidth || r.height < 43) out.push(`camera ${b.dataset.cam || b.id} doesn't fit`); }
      window.__app.state.replay.menu(false);
      return out;
    });
    want(!out.length, `the buttons at ${width} x ${height} ${out.join(', ')}`);
  }
  await page.setViewportSize({ width: 640, height: 360 });
  // ---- the end, and the ways out ----
  await page.evaluate(() => { const R = window.__app.state.replay; R.go(R.game.track.length - 300); R.game.playing = true; });
  await until('rp-end'); await tap('rp-again');
  want(await soon(() => { const g = window.__app.state.replay.game; return document.getElementById('rp-end').classList.contains('hidden') && g.p < 5000 && g.playing && !g.over; }), 'Watch again starts from the beginning');
  await tap('rp-close'); await until('over');
  want(!(await open('replay')) && await pictures() === 0 && await page.evaluate(() => !document.body.classList.contains('replay-mode')), 'Close goes back to the results, nothing stays behind');
  await tap('btn-to-lobby');      // (its words are "Play again" after a bot match)
  await page.waitForFunction(() => window.__app.game && !window.__app.state.starting && document.getElementById('game-loading').classList.contains('hidden'), null, { timeout: START });
  want(await pictures() === 1 && !(await open('over')), 'and Play again plays again');
  await tap('btn-leave'); await until('menu');
  want(await open('btn-last'), 'the home screen still has the last match');
}

async function rooms(page, errors) {
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  for (const n of ['backrooms', 'backroomsdm']) {
    await startGame(page, n);
    const r = await page.evaluate(async () => {
      const THREE = await import('three'), { seeCells } = await import('./brview.js');
      const g = window.__app.game, w = g.world, ud = g.mapGroup.userData, R = g.renderer, cam = g.camera.clone(), W = 320, H = 160;
      let s = 42; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      const solid = new Uint8Array(w.w * w.h); for (let z = 0; z < w.h; z++) for (let x = 0; x < w.w; x++) if (w.cellSpans(x, z).some(q => q.m[0] !== '_' && q.y0 < 1 && q.y1 > 1.5)) solid[z * w.w + x] = 1;
      const spot = () => { for (;;) { let x = rnd() * w.w, z = rnd() * w.h; if (rnd() < 0.5) { const d = w.doors[Math.floor(rnd() * w.doors.length)]; x = d.cx * 2 + (rnd() - 0.5) * 10; z = d.cz * 2 + (rnd() - 0.5) * 10; } if (x > 1 && z > 1 && x < w.w - 1 && z < w.h - 1 && [-0.4, 0.4].every(a => [-0.4, 0.4].every(b => !solid[Math.floor(z + b) * w.w + Math.floor(x + a)]))) return [x, z]; } };      // (20 cm off the walls: nobody's eyes get nearer)
      let missed = 0; const seen = new Int32Array(w.w * w.h);
      for (let k = 1; k <= 300; k++) {
        const [x, z] = spot(); seeCells(solid, w.w, w.h, x, z, seen, k);
        for (let a = 0; a < 720; a++) { const dx = Math.cos(a / 360 * Math.PI + 0.001), dz = Math.sin(a / 360 * Math.PI + 0.001); let ix = Math.floor(x), iz = Math.floor(z), tx = (dx > 0 ? ix + 1 - x : ix - x) / dx, tz = (dz > 0 ? iz + 1 - z : iz - z) / dz; for (;;) { const c = iz * w.w + ix; if (ix < 0 || iz < 0 || ix >= w.w || iz >= w.h || solid[c]) break; if (seen[c] !== k) { missed++; break; } if (tx < tz) { ix += Math.sign(dx); tx += Math.abs(1 / dx); } else { iz += Math.sign(dz); tz += Math.abs(1 / dz); } } }
      }
      w.doors.forEach((d, i) => ud.setDoor(i, i % 3 !== 0, i % 2 ? 1 : -1, true, i % 5 === 0));
      const rt = new THREE.WebGLRenderTarget(W, H), a = new Uint8Array(W * H * 4), b = new Uint8Array(W * H * 4), was = R.getRenderTarget(), auto = R.autoClear;
      cam.aspect = W / H; cam.updateProjectionMatrix(); R.autoClear = true; R.setRenderTarget(rt);
      for (const r of g.remotes.values()) if (r.model) r.model.root.visible = false;      // (only the place itself)
      const out = []; let some = 0, whole = 0;
      for (let k = 0; k < 40; k++) {
        const [x, z] = spot(); cam.position.set(x / 2, k % 8 === 7 ? 0.4 : k % 8 === 6 ? 2.1 : 1.6, z / 2); cam.rotation.set((rnd() - 0.5) * 0.9, rnd() * 6.283, 0, 'YXZ'); cam.updateMatrixWorld(true);
        ud.update(0, 0, cam.position, cam); R.render(g.scene, cam); some += R.info.render.triangles; R.readRenderTargetPixels(rt, 0, 0, W, H, a);
        ud.showAll(); R.render(g.scene, cam); whole += R.info.render.triangles; R.readRenderTargetPixels(rt, 0, 0, W, H, b);
        let off = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 12) { off++; i |= 3; }
        out.push(off);
      }
      R.setRenderTarget(was); R.autoClear = auto; rt.dispose();
      return { missed, worst: Math.max(...out), sum: out.reduce((p, q) => p + q, 0), share: some / whole };
    });
    // (a stray dot or two is what the old way showed through the hairline between two walls at the picture's edge)
    if (r.missed) errors.push(`${n}: ${r.missed} lines of sight reach cells it calls hidden`);
    if (r.worst > 12 || r.sum > 60) errors.push(`${n}: something you should see is missing (up to ${r.worst} dots in a picture, ${r.sum} in all)`);
    if (r.share > 0.3) errors.push(`${n}: still draws ${Math.round(r.share * 100)} % of the place`);
    if (process.env.SHOW) console.log(`    ${n}: ${JSON.stringify(r)}`);
    await page.evaluate(() => document.getElementById('btn-leave').click());
  }
}

// Touch buttons: with every button up that can be up at the same time, on screens from the smallest phone to an iPad, no two
// may lie on top of each other and none may stick out of the screen (Green Hills' lock button covered two others, v14.4).
const PHONES = [[568, 320], [667, 331], [750, 342], [844, 390], [932, 430], [1024, 768]];
const TOUCH = {      // the page's classes in that game: the buttons that come and go there
  '': ['btn-use', 'btn-alt', 'btn-light', 'btn-buy'], 'br-mode': ['btn-use', 'btn-light', 'btn-note', 'btn-map'], 'br-mode (Green Hills)': ['btn-use', 'btn-light', 'btn-note', 'btn-lock'],
  'br-mode pool-mode': ['btn-use'], 'br-mode pool-mode pool-ring': ['btn-use'], 'dr-mode': ['btn-slide', 'btn-trigger'], 'hd-mode hd-hide': ['btn-use', 'btn-alt', 'btn-emote'], 'hd-mode hd-hunt': ['btn-alt'],
};
async function buttons(page, errors) {
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: START });
  for (const [width, height] of PHONES) {
    await page.setViewportSize({ width, height });
    for (const [mode, up] of Object.entries(TOUCH)) errors.push(...await page.evaluate(([mode, up, size]) => {
      const cls = ['touch', 'in-game', ...mode.replace(/ \(.*/, '').split(' ').filter(Boolean)], all = [...document.querySelectorAll('#touch button')], was = document.body.className;
      document.body.classList.add(...cls);
      const hid = all.map(b => b.classList.contains('hidden')), out = [], at = `${mode || '2v2'}, ${size}`;
      for (const b of all) b.classList.toggle('hidden', b.classList.contains('hidden') && !up.includes(b.id));
      const L = all.map(b => ({ id: b.id, r: b.getBoundingClientRect(), round: /^50%|999/.test(getComputedStyle(b).borderRadius) })).filter(b => b.r.width > 0);
      if (L.length < 4) out.push(`${at}: only ${L.length} touch buttons show`);
      L.forEach((a, i) => {
        if (a.r.left < -1 || a.r.top < -1 || a.r.right > innerWidth + 1 || a.r.bottom > innerHeight + 1) out.push(`${at}: ${a.id} is partly off the screen`);
        for (const b of L.slice(i + 1)) {
          let o = Math.min(a.r.right - b.r.left, b.r.right - a.r.left, a.r.bottom - b.r.top, b.r.bottom - a.r.top);
          if (a.round && b.round) o = Math.min(o, (a.r.width + b.r.width) / 2 - Math.hypot((a.r.left + a.r.right - b.r.left - b.r.right) / 2, (a.r.top + a.r.bottom - b.r.top - b.r.bottom) / 2));
          if (o > 5) out.push(`${at}: ${a.id} and ${b.id} lie ${Math.round(o)} px over each other`);
        }
      });
      all.forEach((b, i) => b.classList.toggle('hidden', hid[i])); document.body.className = was;
      return out;
    }, [mode, up, `${width} x ${height}`]));
  }
}

const START = 60_000, PLAY = 2500;        // longest wait for a mode to be ready; how long it then runs (ms)
// the picture itself, without the menus and the HUD over it: how many different colours it has
async function countColours(page, errors, file) {
  const hide = await page.addStyleTag({ content: 'body *{visibility:hidden!important} canvas.check-pic{visibility:visible!important}' });
  const has = await page.evaluate(() => { document.querySelectorAll('.check-pic').forEach(c => c.classList.remove('check-pic')); const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]; if (c) c.classList.add('check-pic'); return !!c; });
  if (!has) errors.push('there is no 3D picture on the page');
  const png = (await page.screenshot(file ? { path: file } : {})).toString('base64');
  const colours = await page.evaluate(async (b) => {
    const im = new Image(); im.src = 'data:image/png;base64,' + b; await im.decode();
    const c = document.createElement('canvas'); c.width = 160; c.height = 90;
    const g = c.getContext('2d'); g.drawImage(im, 0, 0, 160, 90);
    const d = g.getImageData(0, 0, 160, 90).data, seen = new Set();
    for (let i = 0; i < d.length; i += 4) seen.add((d[i] >> 3) << 10 | (d[i + 1] >> 3) << 5 | d[i + 2] >> 3);
    return seen.size;
  }, png);
  await hide.evaluate(n => n.remove());
  return colours;
}
// The drone maps (dronelook.js): each kind of ground and place has its own light and shaders, and changing the graphics in the
// middle of a flight builds the map again. A shader that a graphics chip refuses shows up as an error here.
async function dronemaps(page, errors) {
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  for (const map of ['bando', 'skyline', 'valley', 'hangar', 'canyon']) {
    GAMES.now = { kind: 'fpv', map, laps: 1 }; await startGame(page, 'now'); delete GAMES.now;
    for (const q of ['', 'low', 'medium']) {      // ('' = as the game starts here: High)
      if (q) await page.evaluate(async q => {
        const g = window.__app.game, { resolveGraphics } = await import('./graphics.js');
        g.applyGraphics(resolveGraphics({ preset: q, custom: {} }, false));
        for (let i = 0; i < 2; i++) await new Promise(r => requestAnimationFrame(r));
      }, q);
      const n = await countColours(page, errors, shots && join(shots, `dronemaps-${map}-${q || 'high'}.png`));
      if (n < 60) errors.push(`${map} on ${q || 'high'}: the picture is nearly blank (${n} different colours)`);
      if (process.env.SHOW) console.log(`    ${map} ${q || 'high'}: ${n} colours`);
    }
    await page.evaluate(() => document.getElementById('btn-leave').click());
  }
}
// The snow showers (snowfall.js) on all four winter maps. The same picture is drawn with and without the flakes: in the open there must
// be a difference, under a roof none at all; also when the graphics are changed, and after a phone took the 3D picture away.
async function snow(page, errors) {
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  await page.evaluate(() => {
    const frames = async (n) => { while (n--) await new Promise(r => requestAnimationFrame(r)); };
    window.__frames = frames;
    window.__fall = () => { const g = window.__app.game; return (g.mapGroup && g.mapGroup.userData.snow) || (g.view && g.view.snow) || null; };
    // how many of 320 × 180 dots change with the flakes, seen from (x, y, z) the way yaw / pitch looks
    window.__flakes = async ([x, y, z, yaw, pitch = 0]) => {
      const T = await import('./three.module.js'), g = window.__app.game, S = window.__fall(), R = g.renderer, cam = new T.PerspectiveCamera(70, 16 / 9, 0.05, 300);
      cam.rotation.order = 'YXZ'; cam.position.set(x, y, z); cam.rotation.set(pitch, yaw, 0); cam.updateMatrixWorld();
      const rt = new T.WebGLRenderTarget(320, 180), was = S.mesh.visible, pic = (on) => { S.mesh.visible = on; R.setRenderTarget(rt); R.clear(); R.render(g.scene, cam); const d = new Uint8Array(320 * 180 * 4); R.readRenderTargetPixels(rt, 0, 0, 320, 180, d); return d; };
      const a = pic(true), b = pic(false); S.mesh.visible = was; R.setRenderTarget(null); rt.dispose();
      let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 6) n++;
      return n;
    };
  });
  const want = (ok, text) => { if (!ok) errors.push(text); if (process.env.SHOW) console.log(`    ${ok ? 'ok ' : 'NO '} ${text}`); };
  const set = (k) => page.evaluate(async k => { window.__snow = k; await window.__frames(3); const S = window.__fall(), g = window.__app.game; return S && { fall: S.fall, n: S.geo.instanceCount, far: g.scene.fog.far }; }, k);
  const seen = (at) => page.evaluate(at => window.__flakes(at), at);
  const quality = (q) => page.evaluate(async q => { const { resolveGraphics } = await import('./graphics.js'); window.__app.game.applyGraphics(resolveGraphics({ preset: q, custom: {} }, false)); await window.__frames(3); return !!window.__fall(); }, q);
  const lab = { open: [16, 1.65, 12, -2.2], roof: [37, 1.65, 29.5, -Math.PI / 2] };
  const PLACES = {
    frostline: [match('frostline'), lab], night: [{ ...match('frostline'), night: true }, lab], summit: [{ kind: 'fpv', map: 'summit', laps: 1 }, { open: [22, 3, 30, 0] }],
    fair: [{ kind: 'hd', mode: 'task', map: 'winter', bots: 1, rounds: 5, level: 'easy' }, { open: [29, 1.7, 40, 0] }], peak: [{ kind: 'dr', learn: true, map: 'ice', bots: 0, rounds: 4, level: 'easy' }, { open: [20, 2, 0, -Math.PI / 2], roof: 'indoor' }],
  };
  for (const [name, [cfg, at]] of Object.entries(PLACES)) {
    GAMES.now = cfg; await startGame(page, 'now'); delete GAMES.now;
    const always = name === 'fair' || name === 'peak', dry = await set(0), wet = await set(1);
    if (!dry || !wet) { errors.push(`${name}: no snow at all`); continue; }
    want(always ? dry.n > 0 && dry.n < wet.n * 0.25 : dry.n === 0, `${name}: ${always ? 'only a few flakes' : 'no flakes'} between the showers (${dry.n})`);
    want(wet.far < dry.far && wet.far > dry.far * 0.85 || name === 'night', `${name}: only a little hazier in a shower (${dry.far.toFixed(0)} → ${wet.far.toFixed(0)} m)`);
    const open = await seen(at.open);
    want(open > (name === 'night' ? 60 : 300) && open < 9000, `${name}: flakes in the open (${open} of 57600 dots)`);
    // (the Frozen Peak: in the middle of its first covered stretch, looking at the wall)
    const roof = at.roof === 'indoor' ? await page.evaluate(() => { const c = window.__app.game.course, [a, b] = c.indoor[0]; return [(a + b) / 2, 1.7, 0, Math.PI, -0.1]; }) : at.roof;
    if (roof) { const n = await seen(roof); want(n === 0, `${name}: none under a roof (${n})`); }
    if (name === 'night') {
      // a graphics chip allows 16 pictures in one shader: with eight flashlights' shadows and the moon's there must still be room for the fresh snow (phones refuse to draw anything that needs more)
      const most = await page.evaluate(() => {
        const R = window.__app.game.renderer, gl = R.getContext(), S = new Set([gl.SAMPLER_2D, gl.SAMPLER_3D, gl.SAMPLER_CUBE, gl.SAMPLER_2D_SHADOW, gl.SAMPLER_2D_ARRAY, gl.SAMPLER_CUBE_SHADOW]); let most = 0;
        for (const { program: p } of R.info.programs) {
          let n = 0, fresh = false;
          for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(p, i); if (u.name === 'uTop') fresh = true; if (S.has(u.type) && !/ShadowMap/.test(u.name)) n += u.size; }
          if (fresh) most = Math.max(most, n);
        }
        return most;
      });
      want(most > 0 && most + 9 <= 16, `night: room for the fresh snow beside nine shadows (${most} + 9 of 16 pictures)`);
      const dark = open, lit = await page.evaluate(async at => { const g = window.__app.game, S = window.__fall(); g.updateFlashlights = () => {}; g.snowLamps = () => [{ p: { x: at[0], y: at[1], z: at[2] }, d: { x: -Math.sin(at[3]), y: 0, z: -Math.cos(at[3]) }, k: 0.8, row: -1 }]; await window.__frames(3); return window.__flakes(at); }, at.open);
      want(lit > dark, `night: a flashlight shows more of them (${dark} → ${lit})`);
    }
    if (name === 'frostline') {
      want(!(await quality('low')), 'frostline: none on Low graphics');
      want(await quality('medium'), 'frostline: back on Medium');
      await set(1);
      const back = await page.evaluate(async () => { const c = window.__app.game.renderer.getContext(), x = c.getExtension('WEBGL_lose_context'), rest = (ms) => new Promise(r => setTimeout(r, ms)); x.loseContext(); await rest(300); x.restoreContext(); await rest(1500); await window.__frames(2); return !c.isContextLost(); });
      const n = [await seen(at.open), await seen(at.roof)];
      want(back && n[0] > 150 && n[1] === 0, `frostline: the same after the 3D picture was taken away (${n})`);
    }
    if (shots) await countColours(page, errors, join(shots, `snow-${name}.png`));
    await page.evaluate(() => document.getElementById('btn-leave').click());
  }
}
// The admin panel (adminpanel.js), only for the admin account: with a pretend database that knows test123 as the admin, every
// switch must really do something where it should: in Practice (the range and a match with bots), on the lobby warm-up range
// and in an online match on the real game server (server/server.mjs), where god mode is the host's job.
async function admin(page, errors) {
  const { CONFIG } = await import('./config.js'), DB = CONFIG.supabaseUrl.replace(/\/+$/, '');
  const claimed = new Set();
  const answer = (path, body) => {
    if (/\/rpc\/is_admin$/.test(path)) return true;
    if (/\/rpc\/admin_claim$/.test(path)) { claimed.add(body.p_nonce); return null; }
    if (/\/rpc\/admin_check$/.test(path)) return claimed.delete(body.p_nonce);
    if (/\/rest\/v1\/profiles/.test(path)) return [{ id: 'u-admin', username: 'test123', balance_cents: 0 }];
    return /\/rpc\//.test(path) ? null : [];
  };
  // (the game server asks the database from Node: answered here too)
  const nodeFetch = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => String(url).startsWith(DB) ? { ok: true, json: async () => answer(new URL(url).pathname, JSON.parse(opt.body || '{}')) } : nodeFetch(url, opt);
  await page.route(u => String(u).startsWith(DB), r => { const q = r.request(); r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer(new URL(q.url()).pathname, q.postData() ? JSON.parse(q.postData()) : {})) }); });
  await page.addInitScript(() => { try { localStorage.setItem('siteline-session', JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 4e9, user: { id: 'u-admin' } })); localStorage.setItem('siteline-tutorial', '1'); } catch (e) { /* ignore */ } });
  const S = await realServer(), addr = `127.0.0.1:${S.port}`;
  await page.route(u => u.host === addr, r => r.continue());
  await page.routeWebSocket(u => u.host === addr, ws => { const w = S.seat(t => ws.send(t)); ws.onMessage(t => w.emit('message', t)); ws.onClose(() => w.terminate()); });
  const want = (c, t) => { if (!c) errors.push(t); if (process.env.SHOW) console.log(`    ${c ? 'ok  ' : 'FAIL'} ${t}`); };
  const until = (id, on = true) => page.waitForFunction(([i, o]) => document.getElementById(i).classList.contains('hidden') !== o, [id, on], { timeout: START });
  const tap = (id) => page.evaluate(i => document.getElementById(i).click(), id);
  const inGame = (warm) => page.waitForFunction(w => { const a = window.__app; return a.game && !a.state.starting && !!a.state.warm === w && document.getElementById('game-loading').classList.contains('hidden'); }, warm, { timeout: START });
  // the pause menu's panel (it only comes once the host has checked the account), every switch on
  const switchOn = async (where) => {
    const ok = await page.evaluate(async () => {
      for (let i = 0; i < 100 && !document.getElementById('pause-admin'); i++) { window.__app.game.onPause(); await new Promise(r => setTimeout(r, 100)); }
      const box = document.getElementById('pause-admin');
      if (box) for (const c of box.querySelectorAll('input')) { c.checked = true; c.dispatchEvent(new Event('change')); }
      document.getElementById('btn-resume').click();
      return box ? box.querySelectorAll('input').length : 0;
    });
    want(ok === 6, `${where}: the admin panel with its 6 switches is in the pause menu`);
    return ok === 6;
  };
  // what each client-side switch does on this screen (god mode is the host's: checked by the caller)
  const probe = (where) => page.evaluate(async () => {
    const g = window.__app.game, me = g.me, out = {}, wait = async (f, ms = 15000) => { for (const end = Date.now() + ms; !f() && Date.now() < end;) await new Promise(r => setTimeout(r, 100)); return f(); };
    out.targets = g.adminTargets().length;
    out.wall = await wait(() => g.xray && g.xray.size > 0);
    // (it leaves alone what a wall hides: stand 4 m from a target, where nothing is in between)
    const eye = () => me.pos.y + me.eyeOff, clear = (r) => {
      const dx = r.rp.x - me.pos.x, dy = r.rp.y + 1.6 - eye(), dz = r.rp.z - me.pos.z, d = Math.hypot(dx, dy, dz), tr = g.world.trace(me.pos.x, eye(), me.pos.z, dx / d, dy / d, dz / d, d);
      return !(tr.solid && tr.t < d - 0.3);
    };
    let t = null;
    for (const r of g.adminTargets()) {
      for (let k = 0; k < 8 && !t; k++) {
        const x = r.rp.x + Math.sin(k * Math.PI / 4) * 4, z = r.rp.z + Math.cos(k * Math.PI / 4) * 4;
        if (g.world.blocked(x, z, 0.4, r.rp.y, 0.1, 1.8)) continue;
        me.pos.x = x; me.pos.z = z; me.pos.y = r.rp.y;
        if (clear(r)) t = r;
      }
      if (t) break;
    }
    out.aim = false;
    if (t) {
      // (onto this one's head, or another's that came nearer the crosshair: bots move)
      const head = (r) => Math.atan2(-(r.rp.x - me.pos.x), -(r.rp.z - me.pos.z)), offFrom = (r) => Math.abs(Math.atan2(Math.sin(me.yaw - head(r)), Math.cos(me.yaw - head(r))));
      const off = () => Math.min(...g.adminTargets().map(offFrom));
      me.yaw = head(t) + 0.25;
      out.aimFrom = +offFrom(t).toFixed(3); out.aim = await wait(() => off() < 0.05); out.aimTo = +off().toFixed(3);
    }
    const a = g.ammoOf(me.weapon), mag = a.mag;
    let shots = 0;
    me.pitch = 1.4;      // (at the sky: nobody is hit)
    for (let i = 0; i < 6; i++) { me.nextShot = me.deployUntil = me.reloading = 0; if (g.fireOnce()) shots++; }
    out.ammo = shots === 6 && a.mag === mag;
    out.recoil = me.recP === 0 && me.recY === 0 && me.recoilIdx === 0 && me.fireInacc === 0;
    // running forward on flat ground for 1.5 s, with and without the boost
    const c = document.getElementById('adm-speed'), at = { x: me.pos.x, y: me.pos.y, z: me.pos.z }, set = v => { c.checked = v; c.dispatchEvent(new Event('change')); };
    const run = (on) => { set(on); let top = 0; me.vel.x = me.vel.y = me.vel.z = 0; for (let i = 0; i < 90; i++) { g.input.move.x = 0; g.input.move.y = 1; g.updateMovement(1 / 60, false); Object.assign(me.pos, at); top = Math.max(top, Math.hypot(me.vel.x, me.vel.z)); } g.input.move.y = 0; me.vel.x = me.vel.y = me.vel.z = 0; return top; };
    const fast = run(true), normal = run(false); set(true);
    out.speed = fast > normal * 1.55;
    out.speeds = [+fast.toFixed(2), +normal.toFixed(2)];
    return out;
  }).then(r => {
    want(r.targets > 0 && r.wall, `${where}: the wall hack shows the enemies (${r.targets} to show)`);
    want(r.aim, `${where}: aim assist turns onto a target (${r.aimFrom == null ? "none to try it on" : `${r.aimFrom} to ${r.aimTo} radians off its head`})`);
    want(r.ammo, `${where}: infinite ammo keeps the magazine full`);
    want(r.recoil, `${where}: no recoil leaves no kick or spray`);
    want(r.speed, `${where}: the speed boost runs 1.6 times as fast (${r.speeds.join(' against ')} m/s)`);
    return r;
  });
  // god mode on this device's own host (Practice, warm-up): a hit does nothing while it's on
  const godHere = (where, warm) => page.evaluate((warm) => {
    const A = window.__app.state, H = warm ? A.warm.server : A.server, p = H.players.get('host'), foe = [...H.players.values()].find(q => q !== p);
    const on = !!(p.god && p.admin), hp = p.hp = 100;
    p.alive = true;
    H.damage(p, foe, { hp: 40, armor: 0, part: 'chest' }, 'ak47', [0, 0, 0]);
    return { on, kept: p.hp === hp };
  }, warm).then(r => want(r.on && r.kept, `${where}: god mode is on at the host and a hit does nothing`));

  await page.goto(`${HOME}?debug&server=ws://${addr}`, { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app && window.__app.practice && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: START });
  // Practice: the range (its targets are dummies), then a match with bots
  for (const [where, cfg] of [['the practice range', { kind: 'range', map: 'outpost', level: 'easy', behavior: 'still', count: 3 }], ['a practice match', { kind: 'match', map: 'outpost', level: 'easy', behavior: 'still', side: 'atk', count: 1 }]]) {
    await page.evaluate(c => window.__app.practice(c), cfg);
    await inGame(false);
    if (await switchOn(where)) { await probe(where); await godHere(where, false); }
    await tap('btn-leave'); await until('menu');
  }
  // your own room on the game server: warm up on the range while you wait, then a real match with a friend
  await page.fill('#name', 'Ann');
  await tap('btn-host'); await until('lobby');
  const code = (await page.textContent('#room-code')).slice(1);
  await tap('btn-warm'); await inGame(true);
  if (await switchOn('the lobby warm-up')) {
    await probe('the lobby warm-up');
    await page.waitForFunction(() => { const p = window.__app.state.warm.server.players.get('host'); return p.admin && p.god; }, null, { timeout: START }).catch(() => {});
    await godHere('the lobby warm-up', true);
  }
  await tap('btn-leave'); await until('lobby');
  const ben = S.friend(code, 'Ben');
  await page.waitForFunction(() => window.__app.state.roster.length === 2, null, { timeout: START });
  await tap('btn-start'); await inGame(false);
  const where = 'an online match';
  // Ben (the game server's other player) walks up to 3 m in front of Ann once the round is live
  const roster = () => ben.last('roster').roster, annId = () => roster().find(p => p.name === 'Ann').id, benW = () => ({ atk: 'glock', def: 'usp' })[roster().find(p => p.name === 'Ben').team];
  for (const end = Date.now() + START; Date.now() < end && !(ben.last('snap') && ben.last('snap').ph === 'live');) await new Promise(r => setTimeout(r, 200));
  const annAt = () => { const q = ben.last('snap').p.find(r => r[0] === annId()); return { x: q[1], y: q[2], z: q[3], yaw: q[4], hp: q[7] }; };
  const a0 = annAt(), bx = a0.x - Math.sin(a0.yaw) * 3, bz = a0.z - Math.cos(a0.yaw) * 3;
  const benTo = (x, z) => ben.say({ t: 'st', rd: ben.last('snap').rd, x, y: a0.y, z, yaw: 0, pitch: 0, w: benW(), am: [0, 0, 20, 100] });
  for (let i = 0; i < 5; i++) { benTo(bx, bz); await new Promise(r => setTimeout(r, 150)); }
  if (await switchOn(where)) {
    await probe(where);
    // god mode: Ben shoots Ann from 1 m away, once with it on and once with it off
    const shootAnn = async () => {
      const { x, y, z } = annAt();
      benTo(x + 1, z);
      await new Promise(r => setTimeout(r, 300));
      ben.say({ t: 'shot', w: benW(), o: [x + 1, y + 1.6, z], e: [], hits: [{ id: annId(), part: 'chest', p: [x, y + 1.2, z] }], s: 0 });
      await new Promise(r => setTimeout(r, 600));
      return annAt().hp;
    };
    const withGod = await shootAnn();
    await page.evaluate(() => { const c = document.getElementById('adm-god'); c.checked = false; c.dispatchEvent(new Event('change')); });
    await new Promise(r => setTimeout(r, 400));
    const without = await shootAnn();
    want(withGod === 100 && without < 100, `${where}: god mode stops a friend's hit on the game server (health ${withGod}, and ${without} with it off)`);
  }
  ben.leave();
  globalThis.fetch = nodeFetch;
}
// Flickering walls (check_planes.mjs), map by map, on High graphics
const fpv = (map) => ({ kind: 'fpv', map, laps: 1 }), run = (map) => ({ kind: 'dr', learn: true, map, bots: 0, rounds: 4, level: 'easy' }), town = (map) => ({ kind: 'hd', mode: 'task', map, bots: 1, rounds: 5, level: 'easy' });
const FLICKER = {
  flicker1: { outpost: match('outpost'), foundry: match('foundry'), flame: match('flame'), courtyard: br(3), factory: run('factory'), market: town('market') },
  flicker2: { canal: match('canal'), frostline: match('frostline'), garage: br(1), skyline: fpv('skyline'), temple: run('temple'), harbour: town('harbour'), estates: GAMES.estates },
  flicker3: { quarry: dm('quarry'), railyard: dm('railyard'), laser: GAMES.laser, valley: fpv('valley'), ice: run('ice'), park: town('park'), hexlands: GAMES.hexlands },
  flicker4: { hangar: fpv('hangar'), bando: fpv('bando'), galleries: { ...br(4), cyGal: true }, poolrooms: br(2), winter: town('winter'), station: town('station'), kingdoms: GAMES.kingdoms },
};
async function flicker(page, errors, maps) {
  await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
  await page.waitForFunction(() => window.__app, null, { timeout: START });
  for (const [map, cfg] of Object.entries(maps)) {
    const t0 = Date.now();
    GAMES.now = cfg; await startGame(page, 'now'); delete GAMES.now;
    await page.evaluate(async () => { const { resolveGraphics } = await import('./graphics.js'); window.__app.game.applyGraphics(resolveGraphics({ preset: 'high', custom: {} }, false)); });
    await page.waitForTimeout(500);
    let r = await page.evaluate(flickerScan, {});
    if (r.triangles < 2000) errors.push(`${map}: only ${r.triangles} triangles looked at`);
    // (somebody walking past just then? what is really there is there again a moment later)
    if (r.found.length) { await page.waitForTimeout(1200); const again = await page.evaluate(flickerScan, {}); r.found = r.found.filter(f => again.found.some(g => g.what === f.what)); }
    for (const f of r.found.slice(0, 4)) errors.push(`${map}: two surfaces flicker at ${f.at.join(', ')} (${f.px} dots, seen from ${f.from.join(', ')}): ${f.what}`);
    if (process.env.SHOW) console.log(`    ${map}: ${r.triangles} triangles, ${r.pairs} pairs in one plane, ${r.found.length} flicker (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    await page.evaluate(() => document.getElementById('btn-leave').click());
  }
}
async function check(name) {
  const t0 = Date.now(), errors = [], lost = [];
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, serviceWorkers: 'block' });
  await ctx.route(u => !String(u).startsWith(HOME) && !/^(data|blob):/.test(String(u)), r => r.abort());
  await ctx.routeWebSocket(/.*/, ws => ws.close());        // (matchmaking and game servers: answered here, never reached)
  const page = await ctx.newPage();
  page.on('pageerror', e => errors.push(String((e && e.stack) || e).split('\n').slice(0, 4).join('\n      ')));
  page.on('console', m => { if (m.type() === 'error' && !/^Failed to load resource|ERR_FAILED|WebSocket connection|^ERROR PeerJS/.test(m.text())) errors.push('console: ' + m.text().slice(0, 400)); });
  page.on('response', r => { if (r.url().startsWith(HOME) && r.status() >= 400) errors.push(`missing file: ${r.url().slice(HOME.length)}`); });
  // (a download the browser lost by itself: shown when the check fails, so a bad moment of the build computer can be told from a
  // mistake in the game. ERR_FAILED = held back by a check here, ERR_ABORTED = the page went elsewhere)
  page.on('requestfailed', r => { const why = (r.failure() || {}).errorText || ''; if (r.url().startsWith(HOME) && !/ERR_FAILED|ERR_ABORTED/.test(why)) lost.push(`${r.url().slice(HOME.length).split('?')[0]} ${why}`); });
  let what = 'opening the home screen';
  try {
    if (GAMES[name] === 'opening') { await opening(ctx, page, errors, name === 'openingold'); what = 'ok'; throw null; }      // (done: straight to the end)
    if (GAMES[name] === 'blip') { await blip(ctx, page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'inarow') { await inarow(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'warmup') { await warmup(page, errors, name === 'warmguest'); what = 'ok'; throw null; }
    if (GAMES[name] === 'admin') { await admin(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'rooms') { await rooms(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'dronemaps') { await dronemaps(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'snow') { await snow(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'flicker') { await flicker(page, errors, FLICKER[name]); what = 'ok'; throw null; }
    if (GAMES[name] === 'taken') { await taken(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'replay') { await replay(page, errors, name === 'replaylobby', name === 'replaydm'); what = 'ok'; throw null; }
    if (GAMES[name] === 'sounds') { await sounds(page, errors); what = 'ok'; throw null; }
    if (GAMES[name] === 'buttons') { await buttons(page, errors); what = 'ok'; throw null; }
    // (the graphics stay on "auto", like a new player's; the picture is small because build computers have no graphics card)
    await page.addInitScript(() => { try { localStorage.setItem('siteline-tutorial', '1'); } catch (e) { /* ignore */ } });
    await page.goto(HOME + '?debug', { waitUntil: 'load', timeout: START });
    await page.waitForFunction(() => window.__app && !document.getElementById('menu').classList.contains('hidden'), null, { timeout: START });
    const cfg = GAMES[name];
    if (cfg) {
      what = 'starting the game';
      await page.evaluate(c => window.__app.practice(c), cfg);
      await page.waitForFunction(() => window.__app.game && !window.__app.state.starting && document.getElementById('game-loading').classList.contains('hidden'), null, { timeout: START, polling: 250 });
      what = 'playing';
      await page.waitForTimeout(PLAY);
      const colours = await countColours(page, errors, shots && join(shots, name + '.png'));
      if (colours < 12) errors.push(`the picture is blank (${colours} different colours)`);
      if (!(await page.evaluate(() => !!window.__app.game))) errors.push('the game closed by itself');
      what = `ok, ${colours} colours`;
    } else {
      await page.waitForTimeout(1000);
      if (shots) await page.screenshot({ path: join(shots, name + '.png') });
      const v = await page.textContent('#version');
      if (!/^Version \d/.test(v || '')) errors.push('the home screen shows no version');
      what = 'ok';
    }
  } catch (e) { if (e) errors.push(`stopped while ${what}: ${String(e.message || e).split('\n')[0]}`); }
  if (errors.length) {
    if (lost.length) errors.push(`lost downloads: ${lost.slice(0, 6).join(', ')}`);
    const at = await page.evaluate(() => ({ up: [...document.querySelectorAll('.screen:not(.hidden), .overlay:not(.hidden), #game-loading:not(.hidden), #boot-note')].map(e => e.id), says: document.getElementById('toasts').textContent.slice(0, 200) })).catch(() => null);
    if (at) errors.push(`on the screen then: ${at.up.join(', ') || 'no menu'}${at.says ? ` · "${at.says}"` : ''}`);
    if (shots) await page.screenshot({ path: join(shots, name + '-failed.png'), timeout: 5000 }).catch(() => {});
  }
  await ctx.close();
  console.log(`${errors.length ? 'FAIL' : ' ok '} ${name.padEnd(12)} ${((Date.now() - t0) / 1000).toFixed(1)} s${errors.length ? '' : ', ' + what}`);
  for (const e of [...new Set(errors)].slice(0, 10)) console.log('    ' + e);
  return !errors.length;
}
let bad = 0;
for (const n of todo) if (!(await check(n))) bad++;
await browser.close(); web.close();
console.log(bad ? `${bad} of ${todo.length} FAILED` : `all ${todo.length} started and drew`);
process.exit(bad ? 1 : 0);
