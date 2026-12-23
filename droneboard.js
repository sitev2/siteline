// Leaderboards: Menu → Leaderboards. Ranked 2v2 (ranked.js draws that tab), and the FPV drones' (owner's request, v7.0): best lap on each race circuit, and Laser Drones
// (online matches without bots: wins, then kills). Read from Supabase (supabase.sql: drone_board); guests can look, a
// logged-in player's results are added when a race / match ends (submitDroneResult, from main.js's results screen).
import * as acct from './accounts.js';
import { DRONE_MAPS } from './dronemaps.js';
import { drawRanked } from './ranked.js';

const $ = (id) => document.getElementById(id);
const BOARDS = [['ranked', 'Ranked 2v2'], ...Object.entries(DRONE_MAPS).filter(([, m]) => m.kind === 'race').map(([id, m]) => [id, m.name]), ['laser', 'Laser Drones']];
let current = BOARDS[0][0], hooks = null;

export const fmtLap = (ms) => { if (!(ms >= 0)) return '—'; const s = ms / 1000, m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(2)}`; };
const cell = (tag, text) => { const el = document.createElement(tag); el.textContent = text; return el; };

export function initDroneBoard(h) {
  hooks = h;
  const tabs = $('dboard-tabs');
  for (const [id, name] of BOARDS) {
    const b = cell('button', name);
    b.className = 'tab'; b.dataset.board = id;
    b.addEventListener('click', () => { current = id; draw(); });
    tabs.appendChild(b);
  }
  $('dboard-refresh').addEventListener('click', draw);
}

export function openDroneBoard(board) {
  if (board && BOARDS.some(([id]) => id === board)) current = board;
  draw();
}

async function draw() {
  for (const t of $('dboard-tabs').children) t.classList.toggle('selected', t.dataset.board === current);
  const msg = $('dboard-msg'), body = $('dboard-rows'), head = $('dboard-head'), mine = $('dboard-me');
  const laser = current === 'laser', card = $('dboard-card');
  card.classList.add('hidden');
  if (current === 'ranked') {
    const turn = draw.turn = {};
    body.replaceChildren(); mine.textContent = '';
    return drawRanked({ head, body, mine, how: $('dboard-how'), msg, card, live: () => draw.turn === turn && current === 'ranked' });
  }
  head.replaceChildren(...(laser ? ['#', 'Pilot', 'Wins', 'Rounds won', 'Kills', 'Matches'] : ['#', 'Pilot', 'Best lap']).map(t => cell('th', t)));
  body.replaceChildren();
  mine.textContent = '';
  $('dboard-how').textContent = laser
    ? 'Online Laser Drones matches (no bots). Most matches won first, then kills.'
    : 'Your best lap on this circuit, from any race (Practice too). Fastest first.';
  if (!acct.accountsEnabled()) { msg.textContent = 'The leaderboard needs player accounts, which aren\'t set up for this game.'; return; }
  msg.textContent = 'Loading…';
  const want = current; draw.turn = null;
  let res;
  try { res = await acct.droneBoard(current); } catch (e) {
    if (want !== current) return;
    msg.textContent = /could not find|schema cache|drone_board/i.test(e.raw || '') ? 'The leaderboard isn\'t set up in the database yet: the owner needs to run supabase.sql again (see SUPABASE.md).' : e.message;
    return;
  }
  if (want !== current) return;
  const top = (res && res.top) || [], me = res && res.me;
  const myName = acct.loggedIn() ? (acct.currentProfile().username || '').toLowerCase() : null;
  top.forEach((r, i) => {
    const tr = document.createElement('tr');
    const vals = laser ? [i + 1, r.name, r.wins, r.rounds, r.kills, r.matches] : [i + 1, r.name, fmtLap(r.ms)];
    for (const v of vals) tr.appendChild(cell('td', v));
    if (myName && String(r.name).toLowerCase() === myName) tr.className = 'me';
    body.appendChild(tr);
  });
  msg.textContent = top.length ? '' : laser ? 'No matches on the board yet: play an online Laser Drones match.' : 'No laps on the board yet: be the first!';
  if (me) mine.textContent = laser ? `You: #${me.rank} · ${me.wins} win${me.wins === 1 ? '' : 's'} · ${me.kills} kills in ${me.matches} match${me.matches === 1 ? '' : 'es'}` : `Your best: ${fmtLap(me.ms)} · #${me.rank}`;
  else if (!acct.loggedIn()) mine.textContent = 'Log in to an account to get on the board.';
  else mine.textContent = laser ? 'You aren\'t on this board yet.' : 'You haven\'t set a lap here yet.';
}

// called when a drone race / Laser Drones match ends: adds a logged-in player's result. Returns a line for the
// results screen ("Best lap … #3 on the leaderboard"), or null.
export async function submitDroneResult(msg, myId, practice) {
  if (!acct.accountsEnabled() || !acct.loggedIn()) return null;
  try {
    if (msg.lz) {
      const st = msg.standings || [], mine = st.find(r => r.id === myId);
      if (practice || !mine || st.some(r => r.bot) || st.length < 2 || !(msg.rounds > 0)) return null;
      const top = st[0], tie = st[1] && st[1].wins === top.wins && st[1].kills === top.kills;
      await acct.droneLaserReport(top.id === myId && !tie, mine.wins, mine.kills);
      return 'Added to the Laser Drones leaderboard.';
    }
    if (!msg.race || !DRONE_MAPS[msg.map] || DRONE_MAPS[msg.map].kind !== 'race') return null;
    const mine = (msg.results || []).find(r => r.id === myId);
    if (!mine || !(mine.best > 0) || mine.late) return null;
    const r = await acct.droneLap(msg.map, mine.best * 1000);
    if (!r) return null;
    const isNew = Math.abs(r.best - Math.round(mine.best * 1000)) <= 1;
    return `${isNew ? 'New personal best' : 'Your best lap'} on ${DRONE_MAPS[msg.map].name}: ${fmtLap(r.best)} · #${r.rank} on the leaderboard`;
  } catch (e) {
    return null;      // (no leaderboard in the database yet, or offline: the results screen just doesn't say)
  }
}
