// Admin screen (read-only), only for the accounts listed in supabase.sql (public.admins).
// Shows game-wide numbers (players, playtime, matches, devices, the last 30 days), the game servers and every
// player's stats, playtime and online status, with a detail view per player.
// No emails, passwords or chat text: the database never sends those.
import * as acct from './accounts.js';
import { CONFIG } from './config.js';
import { WEAPONS } from './weapons.js';

const $ = (id) => document.getElementById(id);
let isAdmin = false;
let players = [];
let overview = null;
let timer = null;
let hooks = null;   // { isOpen() }
let sortKey = 'last_seen', sortDir = -1;
let chartKind = 'seconds';
let detailName = null;

const BR_NAMES = ['Not escaped yet', 'Escaped Level 0', 'Escaped Level 1 (the garage)', 'Escaped the Poolrooms'];
const DEVICE_NAMES = { pc: 'PC', phone: 'Phone', tablet: 'Tablet / iPad', unknown: 'Not known yet' };

// the players table: label, value to sort by, text to show
const COLS = [
  ['Player', p => p.username.toLowerCase(), null],
  ['Status', p => p.online ? 2e15 : (p.last_seen ? new Date(p.last_seen).getTime() : 0), p => p.online ? (p.activity || 'Online') : when(p.last_seen), 'last_seen'],
  ['Playtime', p => p.play_seconds || 0, p => dur(p.play_seconds)],
  ['Today', p => p.play_today || 0, p => dur(p.play_today)],
  ['7 days', p => p.play_7d || 0, p => dur(p.play_7d)],
  ['Sessions', p => p.sessions || 0, p => opt(p.sessions)],
  ['Device', p => p.device || '', p => p.device ? DEVICE_NAMES[p.device] : '—'],
  ['Joined', p => new Date(p.created_at).getTime(), p => new Date(p.created_at).toLocaleDateString()],
  ['Matches', p => p.matches_played, p => `${num(p.matches_played)} (${num(p.matches_won)} won)`],
  ['K / D', p => p.kills, p => `${num(p.kills)} / ${num(p.deaths)}`],
  ['K/D', p => p.deaths ? p.kills / p.deaths : p.kills, p => kd(p)],
  ['HS%', p => p.kills ? p.headshots / p.kills : 0, p => hs(p)],
  ['Favourite', p => fav(p), p => fav(p) || '—'],
  ['Backrooms', p => p.br_level || 0, p => p.br_level ? `${p.br_level} of 3` : '—'],
  ['Last match', p => p.last_report ? new Date(p.last_report).getTime() : 0, p => when(p.last_report)],
  ['Friends', p => p.friends, p => num(p.friends)],
  ['Msgs (7 d)', p => p.messages_7d, p => num(p.messages_7d)],
  ['Balance', p => p.balance_cents, p => money(p.balance_cents)],
];

export function initAdmin(h) {
  hooks = h;
  $('admin-refresh').addEventListener('click', refresh);
  $('admin-search').addEventListener('input', drawPlayers);
  $('admin-detail-close').addEventListener('click', () => { detailName = null; $('admin-detail').classList.add('hidden'); });
  for (const b of document.querySelectorAll('#admin-chart-kind button')) {
    b.addEventListener('click', () => { chartKind = b.dataset.k; drawChart(); });
  }
  // sortable headers
  const tr = document.createElement('tr');
  COLS.forEach(([label, , , key], i) => {
    const th = cell('th', label);
    th.dataset.i = i;
    th.addEventListener('click', () => {
      const k = key || i;
      if (sortKey === k) sortDir = -sortDir; else { sortKey = k; sortDir = i === 0 ? 1 : -1; }
      drawPlayers();
    });
    tr.appendChild(th);
  });
  $('admin-head').appendChild(tr);
  acct.onAccountChange(check);
  check();
}

async function check() {
  isAdmin = false;
  if (acct.loggedIn()) {
    try { isAdmin = !!(await acct.isAdmin()); } catch (e) { isAdmin = false; }
  }
  $('btn-admin').classList.toggle('hidden', !isAdmin);
}

export function openAdmin() {
  refresh();
  clearInterval(timer);
  timer = setInterval(() => { if (hooks.isOpen()) refresh(); else { clearInterval(timer); timer = null; } }, 15000);
}

// ---------- formatting ----------
const num = (n) => Number(n || 0).toLocaleString();
const opt = (n) => n == null ? '—' : num(n);
const money = (c) => `$${(Number(c || 0) / 100).toFixed(2)}`;
const pct = (a, b) => b ? `${Math.round(a / b * 100)}%` : '—';
const kd = (p) => p.deaths ? (p.kills / p.deaths).toFixed(2) : String(p.kills || 0);
const hs = (p) => p.kills ? `${Math.round(p.headshots / p.kills * 100)}%` : '—';
function fav(p) {
  const f = Object.entries(p.weapon_kills || {}).sort((a, b) => b[1] - a[1])[0];
  return f && WEAPONS[f[0]] ? WEAPONS[f[0]].name : '';
}
// a length of time in plain words: 45 s, 12 min, 3 h 20 min, 154 h
function dur(s) {
  if (s == null) return '—';
  s = Math.round(Number(s));
  if (s === 0) return '0 min';
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.round(s / 60)} min`;
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h >= 100 || !m ? `${num(h)} h` : `${h} h ${m} min`;
}
function when(iso) {
  if (!iso) return 'never';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 90) return 'now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}
const dayName = (d) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
function cell(tag, text, cls) {
  const el = document.createElement(tag);
  el.textContent = text;
  if (cls) el.className = cls;
  return el;
}
function tiles(el, rows) {
  el.innerHTML = '';
  for (const [k, v, tip] of rows) {
    const d = cell('div', '', 'stat');
    d.append(cell('small', k), cell('b', v));
    if (tip) d.title = tip;
    el.appendChild(d);
  }
}
// horizontal bars: [[label, value, text]]
function bars(el, rows, empty) {
  el.innerHTML = '';
  if (!rows.length) { el.appendChild(cell('p', empty, 'note')); return; }
  const max = Math.max(...rows.map(r => r[1]), 1);
  for (const [label, v, text] of rows) {
    const row = cell('div', '', 'hbar');
    const fill = cell('span', '', 'hbar-fill');
    fill.style.width = `${Math.max(1, v / max * 100)}%`;
    row.append(cell('span', label, 'hbar-label'), cell('span', '', 'hbar-track'), cell('span', text, 'hbar-val'));
    row.children[1].appendChild(fill);
    el.appendChild(row);
  }
}
// a small column chart: days = [{ day, value, tip }]
function columns(el, days, fmt) {
  el.innerHTML = '';
  const max = Math.max(...days.map(d => d.value), 1);
  for (const d of days) {
    const c = cell('div', '', 'vbar');
    const f = cell('span', '');
    f.style.height = `${d.value ? Math.max(3, d.value / max * 100) : 0}%`;
    c.appendChild(f);
    c.title = `${dayName(d.day)}: ${d.tip || fmt(d.value)}`;
    el.appendChild(c);
  }
  const axis = el.nextElementSibling;
  if (axis && axis.classList.contains('vbar-axis') && days.length) {
    axis.innerHTML = '';
    axis.append(cell('span', dayName(days[0].day)), cell('span', `highest: ${fmt(max)}`), cell('span', 'today'));
  }
}

// ---------- loading ----------
async function refresh() {
  $('admin-msg').textContent = 'Loading…';
  $('admin-msg').classList.remove('bad');
  try {
    const [o, list] = await Promise.all([acct.adminOverview(), acct.adminPlayers()]);
    players = list || [];
    overview = o;
    drawOverview(o);
    drawPlayers();
    if (detailName) openDetail(detailName, true);
    $('admin-msg').textContent = `Updated ${new Date().toLocaleTimeString()} · refreshes every 15 s while open`;
  } catch (e) {
    $('admin-msg').textContent = e.message;
    $('admin-msg').classList.add('bad');
  }
  checkServers();
}

function drawOverview(o) {
  const free = 500;   // MB on Supabase's free plan
  const old = o.play_total === undefined;   // supabase.sql not re-run since the playtime update
  $('admin-old').classList.toggle('hidden', !old);
  const avgSession = o.sessions ? o.play_total / o.sessions : null;
  tiles($('admin-stats'), [
    ['Players', num(o.players)], ['Online now', num(o.online_now)],
    ['In a game now', old ? '—' : num(o.in_game_now)],
    ['Most online today', old ? '—' : num(o.peak_today)],
    ['Most online ever', old ? '—' : num(o.peak_ever), o.peak_ever_day ? `on ${dayName(o.peak_ever_day)}` : ''],
    ['Active today', num(o.active_24h)], ['Active this week', num(o.active_7d)],
    ['Active this month', old ? '—' : num(o.active_30d)],
    ['New today', old ? '—' : num(o.new_24h)], ['New this week', num(o.new_7d)],
  ]);
  tiles($('admin-play'), [
    ['Playtime (all)', old ? '—' : dur(o.play_total), 'Time with the game open, logged-in players only'],
    ['In games (all)', old ? '—' : dur(o.game_total), 'Not counting menus and lobbies'],
    ['Playtime today', old ? '—' : dur(o.play_today)],
    ['Playtime this week', old ? '—' : dur(o.play_7d)],
    ['Sessions', old ? '—' : num(o.sessions), 'A new session starts after 5 minutes away'],
    ['Average session', avgSession == null ? '—' : dur(avgSession)],
    ['Longest session', old ? '—' : dur(o.longest_session)],
    ['Average per player', old || !o.players ? '—' : dur(o.play_total / o.players)],
  ]);
  tiles($('admin-game'), [
    ['Matches (all time)', num(o.matches)], ['Finished a match today', num(o.matches_24h)],
    ['Kills (all time)', num(o.kills)], ['Headshots', o.headshots == null ? '—' : `${num(o.headshots)} (${pct(o.headshots, o.kills)})`],
    ['Damage dealt', o.damage == null ? '—' : num(o.damage)],
    ['Friendships', num(o.friendships)], ['Friend requests waiting', num(o.pending_requests)],
    ['Game invites open', num(o.invites_now)], ['Messages today', num(o.messages_24h)], ['Messages this week', num(o.messages_7d)],
    ['Notifications on', o.push_players == null ? '—' : `${num(o.push_players)} players`, o.push_devices != null ? `${num(o.push_devices)} devices` : ''],
    ['Balance handed out', money(o.balance_total)],
    ['Database size', `${o.db_mb} MB`, `${Math.round(o.db_mb / free * 100)}% of the free plan's ${free} MB`],
  ]);
  const acts = Object.entries(o.activities || {}).sort((a, b) => b[1] - a[1]);
  $('admin-activity').textContent = acts.length ? `Right now: ${acts.map(([a, n]) => `${n} ${a.toLowerCase()}`).join(' · ')}` : 'Nobody is online right now.';

  const modes = Object.entries(o.modes || {}).map(([k, v]) => [k, Number(v)]).sort((a, b) => b[1] - a[1]);
  const modeTotal = modes.reduce((t, m) => t + m[1], 0);
  bars($('admin-modes'), modes.map(([k, v]) => [k, v, `${dur(v)} · ${pct(v, modeTotal)}`]), 'No playtime counted yet.');
  const devs = Object.entries(o.devices || {}).sort((a, b) => b[1] - a[1]);
  bars($('admin-devices'), devs.map(([k, v]) => [DEVICE_NAMES[k] || k, v, `${num(v)} players`]), 'Not known yet.');
  const br = Object.entries(o.br_levels || {}).filter(([k]) => +k > 0).sort((a, b) => a[0] - b[0]);
  bars($('admin-br'), br.map(([k, v]) => [BR_NAMES[k] || `Level ${k}`, v, `${num(v)} players`]), 'Nobody has escaped Level 0 yet.');
  drawChart();
}

function drawChart() {
  for (const b of document.querySelectorAll('#admin-chart-kind button')) b.classList.toggle('on', b.dataset.k === chartKind);
  const days = (overview && overview.days) || [];
  const fmt = chartKind === 'seconds' ? dur : (n) => `${num(n)} ${chartKind === 'new' ? 'new' : 'players'}`;
  columns($('admin-chart'), days.map(d => ({
    day: d.day, value: Number(d[chartKind] || 0),
    tip: `${dur(d.seconds)} played · ${num(d.players)} players · most online ${num(d.peak)} · ${num(d.new)} new`,
  })), fmt);
}

function drawPlayers() {
  const q = $('admin-search').value.trim().toLowerCase();
  const list = players.filter(p => !q || p.username.toLowerCase().includes(q));
  const col = typeof sortKey === 'number' ? COLS[sortKey] : COLS.find(c => c[3] === sortKey);
  list.sort((a, b) => { const x = col[1](a), y = col[1](b); return (x < y ? -1 : x > y ? 1 : 0) * sortDir; });
  const ci = COLS.indexOf(col);
  for (const th of $('admin-head').querySelectorAll('th')) {
    th.classList.toggle('sorted', +th.dataset.i === ci);
    th.dataset.dir = sortDir > 0 ? '▲' : '▼';
  }
  const body = $('admin-players');
  body.innerHTML = '';
  for (const p of list) {
    const tr = document.createElement('tr');
    if (p.online) tr.className = 'online';
    if (p.username === detailName) tr.classList.add('picked');
    const name = cell('td', '');
    name.append(cell('span', '', 'fdot'), document.createTextNode(` ${p.username}${p.admin ? ' (admin)' : ''}`));
    tr.appendChild(name);
    for (const c of COLS.slice(1)) tr.appendChild(cell('td', c[2](p)));
    tr.addEventListener('click', () => openDetail(p.username));
    body.appendChild(tr);
  }
  $('admin-count').textContent = q ? `${list.length} of ${players.length} players` : `${players.length} players`;
}

// ---------- one player in detail ----------
async function openDetail(name, quiet) {
  const p = players.find(x => x.username === name);
  if (!p) return;
  detailName = name;
  const box = $('admin-detail');
  box.classList.remove('hidden');
  $('admin-detail-name').textContent = `${p.username}${p.admin ? ' (admin)' : ''}`;
  const status = p.online
    ? `Online now: ${p.activity || 'Online'}${p.room ? ` · room ${p.room}` : ''}${p.session_now != null ? ` · on for ${dur(p.session_now)}` : ''}`
    : `Last seen ${when(p.last_seen)}`;
  $('admin-detail-status').textContent = `${status} · joined ${new Date(p.created_at).toLocaleDateString()} · ${p.device ? DEVICE_NAMES[p.device] : 'device not known yet'}${p.push_devices ? ` · notifications on (${p.push_devices} device${p.push_devices > 1 ? 's' : ''})` : ''}`;
  const menuTime = p.play_seconds != null ? p.play_seconds - (p.game_seconds || 0) : null;
  tiles($('admin-d-play'), [
    ['Playtime', dur(p.play_seconds)], ['In games', dur(p.game_seconds)], ['In menus / lobbies', dur(menuTime)],
    ['Today', dur(p.play_today)], ['This week', dur(p.play_7d)], ['Days played', opt(p.days_played)],
    ['Sessions', opt(p.sessions)], ['Average session', p.sessions ? dur(p.play_seconds / p.sessions) : '—'],
    ['Longest session', dur(p.longest_session)],
  ]);
  tiles($('admin-d-stats'), [
    ['Matches', num(p.matches_played)], ['Won', `${num(p.matches_won)} (${pct(p.matches_won, p.matches_played)})`],
    ['Rounds won', num(p.rounds_won)], ['DM wins', num(p.dm_wins)],
    ['Kills', num(p.kills)], ['Deaths', num(p.deaths)], ['K/D', kd(p)], ['Headshots', `${num(p.headshots)} (${hs(p)})`],
    ['Damage', num(p.damage)], ['Damage a match', p.matches_played ? num(Math.round(p.damage / p.matches_played)) : '—'],
    ['Last match', when(p.last_report)], ['Backrooms', BR_NAMES[p.br_level || 0]],
    ['Balance', money(p.balance_cents)], ['Friends', num(p.friends)], ['Messages (7 d)', num(p.messages_7d)],
  ]);
  const modes = Object.entries(p.mode_seconds || {}).map(([k, v]) => [k, Number(v)]).sort((a, b) => b[1] - a[1]);
  const mt = modes.reduce((t, m) => t + m[1], 0);
  bars($('admin-d-modes'), modes.map(([k, v]) => [k, v, `${dur(v)} · ${pct(v, mt)}`]), 'No playtime counted yet.');
  const guns = Object.entries(p.weapon_kills || {}).map(([k, v]) => [WEAPONS[k] ? WEAPONS[k].name : k, Number(v)]).sort((a, b) => b[1] - a[1]);
  bars($('admin-d-guns'), guns.map(([k, v]) => [k, v, `${num(v)} kills`]), 'No kills yet.');
  if (!quiet) box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  drawPlayers();
  // playtime per day and friends' names come from a separate request
  try {
    const d = await acct.adminPlayer(name);
    if (detailName !== name) return;
    columns($('admin-d-chart'), (d.days || []).map(x => ({
      day: x.day, value: Number(x.seconds), tip: `${dur(x.seconds)} (${dur(x.game)} in games)`,
    })), dur);
    const fr = d.friends || [];
    $('admin-d-friends').textContent = (fr.length ? fr.map(f => f.name + (f.online ? ' (online)' : '')).join(', ') : 'No friends yet')
      + ` · requests: ${num(d.requests_in)} waiting for them, ${num(d.requests_out)} sent · messages sent: ${num(d.messages_total)}`
      + (d.first_day ? ` · playtime counted since ${dayName(d.first_day)}` : '');
  } catch (e) {
    $('admin-d-chart').innerHTML = '';
    $('admin-d-friends').textContent = /could not find|schema cache/i.test(e.raw || '') ? 'Re-run supabase.sql to see playtime per day and friends.' : e.message;
  }
}

// the game servers from config.js: do they answer from this network, and how fast?
async function checkServers() {
  const ul = $('admin-servers');
  const list = (CONFIG.servers || []).filter(s => s && s.url);
  if (!list.length) { ul.innerHTML = '<li>No game servers set up (direct connections only).</li>'; return; }
  ul.innerHTML = '';
  for (const s of list) {
    const li = cell('li', `${s.name}: checking…`);
    ul.appendChild(li);
    const t0 = performance.now();
    const ctrl = new AbortController();
    const stop = setTimeout(() => ctrl.abort(), 20000);
    fetch(s.url.replace(/^ws(s?):\/\//i, 'http$1://'), { cache: 'no-store', signal: ctrl.signal })
      .then(r => r.text())
      .then(t => {
        const ms = Math.round(performance.now() - t0);
        const rooms = /Rooms: (\d+)/.exec(t), online = /Players online: (\d+)/.exec(t);
        li.textContent = /SITELINE server is running/.test(t)
          ? `${s.name}: running ✓ · answered in ${ms} ms${ms > 3000 ? ' (it was probably asleep)' : ''} · ${rooms ? rooms[1] : '?'} rooms · ${online ? online[1] : '?'} players`
          : `${s.name}: answered, but not with the SITELINE status page`;
        li.className = 'ok';
      })
      .catch(() => { li.textContent = `${s.name}: no answer from this network (offline, asleep for too long, or blocked)`; li.className = 'bad'; })
      .finally(() => clearTimeout(stop));
  }
}
