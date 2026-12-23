// Ranked 2v2 (v14.3): ranks, the badge, the rank card and board (Menu → Leaderboards), the ranks of the people in a
// room, and reporting a ranked match. The rating itself lives in the database (supabase.sql "Ranked 2v2": ranked_start /
// ranked_end / ranked_leave …), which only believes a result both teams' games report; the match's code comes from the
// game server (server.js `rk`).
import * as acct from './accounts.js';

const $ = (id) => document.getElementById(id);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };

// ---------- ranks ----------
export const START_RATING = 1000, PLACEMENT = 3, DIV = 50;      // (PLACEMENT: matches before a rank shows, as in ranked_board)
// each rank up to Diamond is three steps of 50 points; Master and Legend are one each
export const RANKS = [
  { id: 'bronze', name: 'Bronze', from: 750, color: '#c98a5b' },
  { id: 'silver', name: 'Silver', from: 900, color: '#b9c4cf' },
  { id: 'gold', name: 'Gold', from: 1050, color: '#e8b93f' },
  { id: 'platinum', name: 'Platinum', from: 1200, color: '#52c7b8' },
  { id: 'diamond', name: 'Diamond', from: 1350, color: '#6aa8ff' },
  { id: 'master', name: 'Master', from: 1500, color: '#c07bff', one: true },
  { id: 'legend', name: 'Legend', from: 1650, color: '#ff6b5e', one: true },
];
export function rankOf(rating, played = PLACEMENT) {
  const r = Math.max(0, Math.round(Number(rating) || 0));
  if (played < PLACEMENT) return { id: 'none', name: 'Unranked', div: 0, color: '#8b8f98', rating: r, left: PLACEMENT - played };
  let i = 0;
  while (i + 1 < RANKS.length && r >= RANKS[i + 1].from) i++;
  const T = RANKS[i], div = T.one ? 0 : Math.max(1, Math.min(3, Math.floor((r - T.from) / DIV) + 1));
  // the step this rating is on, and the next one up (Bronze 1 reaches down to 0)
  const from = T.one ? T.from : div === 1 && i === 0 ? 0 : T.from + (div - 1) * DIV;
  const to = T.one ? (RANKS[i + 1] ? RANKS[i + 1].from : null) : T.from + div * DIV;
  return { id: T.id, name: div ? `${T.name} ${div}` : T.name, div, color: T.color, rating: r, from, to, left: 0 };
}
// the badge: a shield with one to three stripes; Master a star, Legend a star in a filled shield
export function badge(rk, size = 18) {
  const star = '<path d="M12 6.4l1.7 3.5 3.8.5-2.8 2.7.7 3.8-3.4-1.8-3.4 1.8.7-3.8-2.8-2.7 3.8-.5z" fill="VAR"/>';
  const stripes = Array.from({ length: rk.div }, (_, i) => { const y = 14.6 - i * 3.4 + (rk.div - 1) * 1.7 - 1.2; return `<path d="M7.6 ${y.toFixed(1)}L12 ${(y - 2.7).toFixed(1)}l4.4 2.7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="square"/>`; }).join('');
  const inner = rk.id === 'none' ? '<path d="M9 12h6" stroke="currentColor" stroke-width="2"/>' : rk.id === 'master' ? star.replace('VAR', 'currentColor') : rk.id === 'legend' ? star.replace('VAR', '#fff') : stripes;
  return `<svg class="rk-badge" viewBox="0 0 24 24" width="${size}" height="${size}" style="color:${rk.color}" aria-hidden="true"><path d="M12 1.6l8.6 3v7.2c0 5-3.4 8.6-8.6 10.6-5.2-2-8.6-5.6-8.6-10.6V4.6z" fill="currentColor" fill-opacity="${rk.id === 'legend' ? '.85' : '.16'}" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>${inner}</svg>`;
}
// badge + words, as an element
export function rankTag(rating, played, { points = false, size = 18 } = {}) {
  const rk = rankOf(rating, played), s = el('span', 'rk-tag');
  s.innerHTML = badge(rk, size);
  s.appendChild(el('b', '', rk.name));
  if (points && rk.id !== 'none') s.appendChild(el('small', '', String(rk.rating)));
  s.title = rk.id === 'none' ? `Unranked: ${rk.left} more ranked match${rk.left === 1 ? '' : 'es'} for a rank` : `${rk.name}, ${rk.rating} points`;
  return s;
}

// the database hasn't got the ranked part yet (supabase.sql not run again since)
export const notSetUp = (e) => /could not find|schema cache|ranked_/i.test((e && e.raw) || '');
export const NOT_SET_UP = 'Ranked isn\'t set up in the database yet: the owner needs to run supabase.sql again (see SUPABASE.md).';

// ---------- the ranks of the people in a room ----------
const cards = new Map();      // ticket → { at, r: [rating, played] | null }
let asking = false;
export const cardOf = (ticket) => (cards.get(ticket) || {}).r || null;
export function wantCards(tickets, done, maxAge = 60000) {
  const now = Date.now(), need = [...new Set(tickets.filter(Boolean))].filter(t => !cards.has(t) || now - cards.get(t).at > maxAge);
  if (!need.length || asking || !acct.accountsEnabled()) return;
  asking = true;
  for (const t of need) cards.set(t, { at: now, r: cardOf(t) });
  acct.rankedCards(need.slice(0, 16)).then(res => { for (const t of need) if (res && Array.isArray(res[t])) cards.set(t, { at: now, r: res[t] }); }, () => {}).finally(() => { asking = false; done(); });
}
export const forgetCards = () => cards.clear();

// ---------- a ranked match, from this player's side ----------
let match = null;      // { id, squad, in, over }
const again = async (fn, tries = 3) => { for (let i = 1; ; i++) { try { return await fn(); } catch (e) { if (i >= tries || (e && e.status >= 400 && e.status < 500)) throw e; await new Promise(r => setTimeout(r, 1500 * i)); } } };
export const inRanked = () => !!match && !match.over;

// the match begins (or I came back into it)
export async function begin(rk, myId, toast) {
  match = null;
  if (!rk || !rk.id) return;
  const m = match = { id: rk.id, squad: rk.squads ? rk.squads[myId] : undefined, in: false, over: false };
  if (!acct.loggedIn() || (m.squad !== 0 && m.squad !== 1)) return;
  try {
    const r = await again(() => acct.rankedStart(m.id, m.squad));
    m.in = !!(r && r.in);
    if (match === m && !m.in) toast('This match is already on: it doesn\'t count for your rank', 6000);
  } catch (e) { if (match === m) toast(notSetUp(e) ? NOT_SET_UP : `This match won't count for your rank: ${e.message}`, 7000); }
}
// I pressed Leave: a lost match for me (unless it is over, or I come back)
export function left(score) {
  const m = match; match = null;
  if (!m || m.over || !acct.loggedIn() || (score && Math.max(score.atk, score.def) >= 9)) return;
  acct.rankedLeave(m.id).catch(() => {});
}
// it is over: report it, and fill `box` on the results screen with what it did
export async function over(rk, box, isOpen) {
  const m = match && match.id === rk.id ? match : { id: rk.id };
  m.over = true;
  box.replaceChildren(el('span', 'rk-wait', 'Ranked: saving the result…'));
  box.classList.remove('hidden');
  if (!acct.loggedIn()) { box.replaceChildren(el('span', 'rk-wait', 'You weren\'t logged in: this match doesn\'t count for a rank')); return; }
  const ask = () => again(() => acct.rankedEnd(rk.id, rk.winner, rk.a, rk.b, rk.reason));
  for (let i = 0; ; i++) {
    let r;
    try { r = await ask(); } catch (e) { box.replaceChildren(el('span', 'rk-wait', notSetUp(e) ? NOT_SET_UP : `Ranked: couldn't save the result (${e.message})`)); return; }
    forgetCards();
    if (!r) { box.replaceChildren(el('span', 'rk-wait', 'This match didn\'t count for your rank')); return; }
    if (r.status === 'void') { box.replaceChildren(el('span', 'rk-wait', `This match doesn't count: ${r.why}`)); return; }
    if (r.status === 'done') { box.replaceChildren(...result(r)); return; }
    // (waiting for the other team's game to say the same)
    if (i >= 12) { box.replaceChildren(el('span', 'rk-wait', 'The other team\'s result hasn\'t come in. Your points follow within 45 minutes of the start of the match')); return; }
    if (i === 1) box.replaceChildren(el('span', 'rk-wait', 'Ranked: waiting for the other team\'s result…'));
    await new Promise(f => setTimeout(f, i < 4 ? 1200 : 4000));
    if (!isOpen()) return;
  }
}
function result(r) {
  const was = rankOf(r.before, r.played - 1), now = rankOf(r.rating, r.played), out = [];
  const d = el('span', `rk-delta ${r.delta > 0 ? 'up' : r.delta < 0 ? 'down' : ''}`, `${r.delta > 0 ? '+' : r.delta < 0 ? '−' : '±'}${Math.abs(r.delta)}`);
  out.push(rankTag(r.rating, r.played, { points: true, size: 26 }), d);
  const step = (x) => x.id === 'none' ? -1 : RANKS.findIndex(t => t.id === x.id) * 3 + x.div;
  if (now.id === 'none') out.push(el('span', 'rk-note', `${now.left} more match${now.left === 1 ? '' : 'es'} for your rank`));
  else if (was.id === 'none') out.push(el('span', 'rk-note', 'Your first rank'));
  else if (step(now) > step(was)) out.push(el('span', 'rk-note up', `Up to ${now.name}`));
  else if (step(now) < step(was)) out.push(el('span', 'rk-note', `Down to ${now.name}`));
  return out;
}

// ---------- the Ranked tab of the leaderboards ----------
const day = (t) => { const d = new Date(t); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
export async function drawRanked(ui) {
  const { head, body, mine, how, msg, card, live } = ui;
  head.replaceChildren(...['#', 'Player', 'Rank', 'Points', 'Won', 'Lost', 'Drawn'].map(t => el('th', '', t)));
  how.textContent = 'Everyone starts at 1,000 points. Beat a stronger team and you gain more, lose to a weaker one and you drop more. To play ranked, host a 2v2 room and switch on Ranked: everyone needs an account and the teams have to be even (1 against 1 or 2 against 2).';
  if (!acct.accountsEnabled()) { msg.textContent = 'Ranks need player accounts, which aren\'t set up for this game.'; return; }
  msg.textContent = 'Loading…';
  let b, me = null;
  try { [b, me] = await Promise.all([acct.rankedBoard(), acct.loggedIn() ? acct.rankedMe() : null]); } catch (e) { if (live()) msg.textContent = notSetUp(e) ? NOT_SET_UP : e.message; return; }
  if (!live()) return;
  const top = (b && b.top) || [], myName = acct.loggedIn() ? (acct.currentProfile().username || '').toLowerCase() : null;
  top.forEach((r, i) => {
    const tr = el('tr'), rank = el('td'); rank.appendChild(rankTag(r.rating, r.played));
    tr.append(el('td', '', String(i + 1)), el('td', '', r.name), rank, ...[r.rating, r.won, r.lost, r.drawn].map(v => el('td', '', String(v))));
    if (myName && String(r.name).toLowerCase() === myName) tr.className = 'me';
    body.appendChild(tr);
  });
  msg.textContent = top.length ? '' : `Nobody has a rank yet: be the first to finish ${PLACEMENT} ranked matches.`;
  if (!me) { mine.textContent = 'Log in to an account to get a rank.'; return; }
  mine.textContent = b.me && b.me.rank ? `You are #${b.me.rank}` : '';
  card.replaceChildren(...myCard(me));
  card.classList.remove('hidden');
}
// your own card: badge, points, how far to the next step, your last matches
function myCard(me) {
  const rk = rankOf(me.rating, me.played), big = el('div', 'rk-big'); big.innerHTML = badge(rk, 64);
  const mid = el('div', 'rk-mid'), h = el('div', 'rk-name', rk.name); h.style.color = rk.color;
  mid.append(h);
  if (rk.id === 'none') {
    mid.append(el('div', 'rk-sub', me.played ? `${rk.left} more ranked match${rk.left === 1 ? '' : 'es'} for your first rank` : `Play ${PLACEMENT} ranked matches for your first rank`));
  } else {
    mid.append(el('div', 'rk-sub', `${me.rating} points${rk.to ? ` · ${rk.to - me.rating} to ${rankOf(rk.to).name}` : ''}`));
    if (rk.to) { const bar = el('div', 'ui-progress'), i = el('i'); i.style.width = `${Math.round((me.rating - rk.from) / (rk.to - rk.from) * 100)}%`; i.style.background = rk.color; bar.appendChild(i); mid.append(bar); }
  }
  const line = el('div', 'rk-sub', me.played ? `${me.won} won · ${me.lost} lost${me.drawn ? ` · ${me.drawn} drawn` : ''} · best ${me.peak}` : '');
  mid.append(line);
  if (me.waiting) mid.append(el('div', 'rk-sub', `${me.waiting} match${me.waiting === 1 ? '' : 'es'} waiting for the other team's result`));
  const out = [big, mid];
  if (me.last && me.last.length) {
    const ul = el('ul', 'rk-last');
    for (const x of me.last.slice(0, 5)) {
      const li = el('li');
      li.append(el('b', x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : '', `${x.delta > 0 ? '+' : x.delta < 0 ? '−' : '±'}${Math.abs(x.delta)}`),
        el('span', '', `${x.left ? 'You left at' : x.won ? 'Won' : x.drawn ? 'Draw' : 'Lost'} ${x.mine}–${x.theirs} against ${x.versus || 'someone'}${x.won && x.mine < 9 ? ' (they left)' : ''}`), el('small', '', day(x.at)));
      ul.appendChild(li);
    }
    out.push(ul);
  }
  return out;
}
