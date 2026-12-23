// "Open games" (v14.5): rooms on the game servers whose host opened them to everyone, listed on the home screen so that
// players without a friend's room code can find somebody to play with. The list is GET <server>/rooms (server/server.mjs
// openRooms); a room only gets on it when its leader ticks "Open game" (lobby or pause menu) or makes it from this screen.
// The home screen's button carries a badge with how many there are. Somebody playing Practice alone is told once about each
// room that is waiting for players (v14.6: few people wait in a lobby, more of them play the bots), and can join it from
// the pause menu; Settings → General switches that off.
import { cleanChat } from './filter.js';

const EVERY = 5000, EVERY_MENU = 20000;      // ms between looks: with the list open, on the home screen
const IDLE = 10 * 60000;                     // nobody touched the page this long: stop asking (a free server may sleep again)

// what the list may hold, whatever a server sends
export function readRooms(data, modes) {
  if (!data || !Array.isArray(data.rooms)) return null;      // (a server from before v14.5 answers with its status page)
  const out = [];
  for (const r of data.rooms.slice(0, 60)) {
    if (!r || typeof r.code !== 'string' || !/^[A-Z0-9]{5}$/.test(r.code) || !modes.includes(r.mode)) continue;
    const n = r.n | 0, max = r.max | 0;
    if (n < 1 || max > 16 || n >= max) continue;
    out.push({ code: r.code, mode: r.mode, what: typeof r.what === 'string' || Number.isInteger(r.what) ? r.what : null, host: cleanChat(String(r.host || ''), 16) || 'Player', n, max, on: !!r.on });
  }
  return out;
}
// rooms still in their lobby first (you play from the start), then the fuller ones
export const sortRooms = (list) => [...list].sort((a, b) => a.on - b.on || b.n - a.n || (a.code < b.code ? -1 : 1));

let H = null, timer = 0, last = null, touched = 0, shownKey = '', run = 0;
const told = new Set();                      // rooms this player has been told about
const $ = (id) => document.getElementById(id);

// hooks: servers() → [{ index, url, up }], wake() (a promise: a server answered or none did), modes, describe(room) →
// { title, detail, state }, join(code), host(), isOpen(), onMenu(), alone() (in Practice by themselves, wants to be told),
// found(room) (tell them), offer() (the room on offer changed)
export function initOpenGames(hooks) {
  H = hooks;
  $('open-refresh').addEventListener('click', () => { shownKey = ''; look(true); });
  $('open-host').addEventListener('click', () => H.host());
  touched = performance.now();
  for (const e of ['pointerdown', 'keydown']) document.addEventListener(e, () => { const back = performance.now() - touched > IDLE; touched = performance.now(); if (back) plan(0); }, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) plan(0); });
  plan(1500);
}

export function openOpenGames() {
  shownKey = '';
  render();
  look(true);
  plan(EVERY);      // (from the home screen's slow rhythm to this screen's)
}

function plan(ms) { clearTimeout(timer); timer = setTimeout(tick, ms); }
function tick() {
  const open = H.isOpen();
  if (!document.hidden && (open || H.onMenu() || H.alone()) && performance.now() - touched < IDLE) look(false);
  plan(open ? EVERY : EVERY_MENU);
}
// the room to offer somebody in Practice: still in its lobby, the fullest first
export const waiting = () => (last || []).find(r => !r.on) || null;
// is it still there, with a place? (asked again before leaving a Practice game for it)
export async function stillOpen(code) {
  const s = H.servers()[Number(code[0]) - 1], got = s ? await ask(s) : null;
  if (got) { last = sortRooms([...(last || []).filter(r => r.code[0] !== code[0]), ...got]); render(); }
  return !!got && got.some(r => r.code === code);
}
// a server has just answered (main.js): no need to wait for the next look
export function serverReady() { if (H && last === null) plan(0); }

async function ask(s) {
  const ctrl = new AbortController(), t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(`${String(s.url).replace(/^ws(s?):\/\//i, 'http$1://').replace(/\/+$/, '')}/rooms`, { cache: 'no-store', signal: ctrl.signal });
    const list = readRooms(await res.json(), H.modes);
    return list && list.map(r => ({ ...r, code: `${s.index + 1}${r.code}` }));      // (the server's place in front, like every room code)
  } catch (e) { return null; } finally { clearTimeout(t); }
}

// force: from the screen itself (wakes a sleeping server); otherwise only servers known to be up are asked
async function look(force) {
  const mine = ++run;
  let up = H.servers().filter(s => s.up);
  if (!up.length && force) {
    message('Waking the game server… (can take up to a minute)');
    await H.wake();
    if (mine !== run) return;
    up = H.servers().filter(s => s.up);
  }
  if (!up.length) { if (force || last) { last = null; render(H.servers().length ? 'The game server isn\'t answering, so there is no list right now. It may be offline, or this Wi-Fi blocks it.' : 'Open games need a game server.'); } return; }
  const got = await Promise.all(up.map(ask));
  if (mine !== run) return;
  const lists = got.filter(Boolean);
  if (!lists.length) { last = null; render('The list isn\'t available right now. Try again in a minute.'); return; }
  last = sortRooms(lists.flat());
  render();
}

function message(text) { const m = $('open-msg'); m.textContent = text; m.classList.toggle('hidden', !text); }

function render(problem = '') {
  const n = last ? last.length : 0, badge = $('open-n');
  badge.textContent = String(n);
  badge.classList.toggle('hidden', !n);
  $('btn-open').title = n ? `${n} open game${n > 1 ? 's' : ''} right now` : '';
  if (H.alone()) {
    const r = waiting();
    if (r && !told.has(r.code)) { told.add(r.code); H.found(r); }
    H.offer();
  }
  if (!H.isOpen()) return;
  message(problem || (last === null ? 'Looking for open games…' : n ? '' : 'Nobody has an open game right now. Open one yourself: others will see it here and can join you.'));
  const key = JSON.stringify(last);
  if (key === shownKey) return;                 // (unchanged: a button being pressed or highlighted stays)
  shownKey = key;
  const list = $('open-list'), had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.code : null;
  list.replaceChildren(...(last || []).map(row));
  list.classList.toggle('hidden', !n);
  if (had) { const b = list.querySelector(`button[data-code="${had}"]`); if (b) b.focus(); }
}

function row(r) {
  const d = H.describe(r), li = document.createElement('li'), text = document.createElement('div'), side = document.createElement('div');
  const el = (tag, cls, t) => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = t; return e; };
  text.className = 'open-text'; side.className = 'open-side';
  text.append(el('b', '', d.title), el('span', '', [d.detail, `${r.host}'s room`].filter(Boolean).join(' · ')), el('small', '', d.state));
  const count = el('span', 'open-count', `${r.n} / ${r.max}`), join = el('button', 'primary small', 'Join');
  count.title = `${r.n} of ${r.max} players`;
  join.dataset.code = r.code;
  join.setAttribute('aria-label', `Join ${r.host}'s room: ${d.title}, ${r.n} of ${r.max} players`);
  join.addEventListener('click', () => H.join(r.code));
  side.append(count, join);
  li.append(text, side);
  return li;
}
