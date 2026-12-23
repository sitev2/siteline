// Player accounts with Supabase (optional). Talks to Supabase's REST API directly,
// so no extra library is needed. Fill in supabaseUrl + supabaseAnonKey in config.js
// (see SUPABASE.md); while they're empty the game simply runs in guest mode.
import { CONFIG } from './config.js';

const STORE = 'siteline-session';
let session = null;     // { access_token, refresh_token, expires_at, user: { id, email } }
let profile = null;     // row from public.profiles
const listeners = new Set();

export const accountsEnabled = () => !!(CONFIG.supabaseUrl && CONFIG.supabaseAnonKey);
export const currentProfile = () => profile;
export const loggedIn = () => !!(session && profile);
export function onAccountChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const emit = () => { for (const fn of listeners) { try { fn(profile); } catch (e) { /* ignore */ } } };

function base() { return CONFIG.supabaseUrl.replace(/\/+$/, ''); }

async function call(path, { method = 'GET', body, auth = true, headers = {} } = {}) {
  if (auth) await freshSession();
  // New-style keys (sb_publishable_…) go only in the apikey header; the older anon keys (eyJ…)
  // are also accepted as a bearer token. A logged-in player sends their own session token.
  const bearer = auth && session ? session.access_token : (/^sb_/.test(CONFIG.supabaseAnonKey) ? null : CONFIG.supabaseAnonKey);
  const res = await fetch(base() + path, {
    method,
    headers: {
      apikey: CONFIG.supabaseAnonKey,
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      'Content-Type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { data = text; }
  if (!res.ok) {
    const msg = (data && (data.msg || data.message || data.error_description || data.error)) || `Request failed (${res.status})`;
    // (.raw / .status: what the server really said — code that falls back to an older database function
    // must look at these, not at the friendly text)
    const err = new Error(friendly(String(msg)));
    err.raw = String(msg); err.status = res.status;
    throw err;
  }
  return data;
}

function friendly(msg) {
  if (/invalid login/i.test(msg)) return 'Wrong username or password.';
  if (/already registered|already exists/i.test(msg)) return 'That username is taken.';
  if (/email not confirmed/i.test(msg)) return "This account was made while Supabase still asked for email confirmation. The game's owner can fix it (see SUPABASE.md).";
  if (/password/i.test(msg) && /6/.test(msg)) return 'The password needs at least 6 characters.';
  if (/rate limit|too many/i.test(msg)) return 'Too many tries — wait a minute and try again.';
  if (/same.*password|different from the old/i.test(msg)) return 'That\'s your current password. Choose a different one.';
  if (/could not find the function|schema cache/i.test(msg)) return 'Friends aren\'t set up in the database yet: the owner needs to run supabase.sql again (see SUPABASE.md).';
  return msg;
}

function saveSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || (Date.now() / 1000 + (s.expires_in || 3600)), user: s.user } : null;
  try { if (session) localStorage.setItem(STORE, JSON.stringify(session)); else localStorage.removeItem(STORE); } catch (e) { /* ignore */ }
}

async function freshSession() {
  if (!session) return;
  if (session.expires_at - Date.now() / 1000 > 60) return;
  try {
    const s = await call('/auth/v1/token?grant_type=refresh_token', { method: 'POST', body: { refresh_token: session.refresh_token }, auth: false });
    saveSession(s);
  } catch (e) { saveSession(null); profile = null; emit(); }
}

// Accounts use a username and password only: no real email. Supabase still needs an email
// address, so the game makes one from the username that never receives mail
// (needs "Confirm email" turned OFF in Supabase, see SUPABASE.md). Accounts made earlier
// with a real email can still log in with that email.
const PLAYER_DOMAIN = 'players.siteline.invalid';
const USERNAME = /^[A-Za-z0-9_]{3,16}$/;
function loginEmail(nameOrEmail) {
  const v = String(nameOrEmail || '').trim();
  if (v.includes('@')) return v;
  if (!USERNAME.test(v)) throw new Error('Type your username (3–16 letters, numbers or _).');
  return `${v.toLowerCase()}@${PLAYER_DOMAIN}`;
}

// ---------- public API ----------
export async function initAccounts() {
  if (!accountsEnabled()) return;
  try { session = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { session = null; }
  if (session) {
    try { await loadProfile(); } catch (e) { saveSession(null); profile = null; }
    emit();
  }
}

export async function loadProfile() {
  if (!session) return null;
  const rows = await call(`/rest/v1/profiles?id=eq.${session.user.id}&select=*`);
  profile = rows && rows[0] || null;
  return profile;
}

export async function usernameFree(name) {
  return !!(await call('/rest/v1/rpc/username_available', { method: 'POST', body: { name }, auth: false }));
}

export async function signUp(username, password) {
  username = String(username || '').trim();
  if (!USERNAME.test(username)) throw new Error('Usernames are 3–16 letters, numbers or _.');
  if (String(password || '').length < 6) throw new Error('The password needs at least 6 characters.');
  if (!(await usernameFree(username))) throw new Error('That username is taken.');
  const res = await call('/auth/v1/signup', { method: 'POST', body: { email: loginEmail(username), password, data: { username } }, auth: false });
  if (!res || !res.access_token) {
    // Supabase is still set to confirm emails, which can't work without a real address
    throw new Error("Sign-up needs one Supabase setting changed by the game's owner: turn off \"Confirm email\" (see SUPABASE.md).");
  }
  saveSession(res);
  await loadProfile();
  emit();
}

export async function logIn(nameOrEmail, password) {
  const s = await call('/auth/v1/token?grant_type=password', { method: 'POST', body: { email: loginEmail(nameOrEmail), password }, auth: false });
  saveSession(s);
  await loadProfile();
  emit();
}

// Change password while logged in (also how a player finishes after the owner reset it).
export async function setNewPassword(password) {
  if (String(password || '').length < 6) throw new Error('The password needs at least 6 characters.');
  await call('/auth/v1/user', { method: 'PUT', body: { password } });
}

export function logOut() {
  if (session) call('/auth/v1/logout', { method: 'POST' }).catch(() => {});
  saveSession(null);
  profile = null;
  emit();
}

// keybinds, crosshair, phone layout and graphics, saved to the account
let saveTimer = null;
export function saveAccountSettings(settings) {
  if (!loggedIn()) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    call(`/rest/v1/profiles?id=eq.${session.user.id}`, { method: 'PATCH', body: { settings }, headers: { Prefer: 'return=minimal' } })
      .catch(e => console.warn('Could not save settings to the account', e));
  }, 1500);
}

// After a real match (not practice or bots): add the stats; every reported match adds 25 cents to $1.00 by how well
// you played (worked out in the database, supabase.sql report_match).
// stats: { mode, won, kills, deaths, headshots, damage, roundsWon, weaponKills: { ak47: 3, … } }
export async function reportMatch(stats) {
  if (!loggedIn()) return null;
  const res = await call('/rest/v1/rpc/report_match', {
    method: 'POST',
    body: {
      p_mode: stats.mode, p_won: !!stats.won, p_kills: stats.kills | 0, p_deaths: stats.deaths | 0, p_headshots: stats.headshots | 0,
      p_damage: stats.damage | 0, p_rounds_won: stats.roundsWon | 0, p_weapon_kills: stats.weaponKills || {},
    },
  });
  await loadProfile();
  emit();
  return res;
}

// Any other finished game (every mode, Practice and bot games too): only money, never stats. 25 cents for playing,
// + 25 for a win, + up to 25 for how well you did (supabase.sql earn_play: at most one every 2 minutes).
export async function earnPlay(mode, won, points) {
  if (!loggedIn()) return null;
  const res = await rpc('earn_play', { p_mode: String(mode), p_won: !!won, p_points: Math.max(0, points | 0) });
  if (res && profile && typeof res.balance_cents === 'number') profile.balance_cents = res.balance_cents;
  emit();
  return res;
}

// Daily reward (v10.6): collects today's login-streak money once a UTC day. null if not logged in or the database lacks it.
export async function claimDaily() {
  if (!loggedIn()) return null;
  try {
    const res = await rpc('claim_daily');
    if (res && profile && typeof res.balance_cents === 'number') profile.balance_cents = res.balance_cents;
    emit();
    return res;
  } catch (e) { console.warn('Daily reward not available', e); return null; }
}

// The Backrooms: remember on the account how far this player has got (1 escaped Level 0, 2 escaped Level 1, 3 escaped
// the Poolrooms), so it follows them to other devices. Quietly does nothing if the database hasn't got it yet (supabase.sql not re-run).
export async function unlockBrLevel(level) {
  if (!loggedIn() || ((profile.br_level | 0) >= level)) return;
  try {
    const v = await call('/rest/v1/rpc/unlock_br_level', { method: 'POST', body: { p_level: level } });
    profile.br_level = Math.max(profile.br_level | 0, v | 0);
  } catch (e) { console.warn('Could not save the Backrooms unlock to the account', e); }
}

export function favouriteWeapon(p) {
  const wk = (p && p.weapon_kills) || {};
  let best = null, n = 0;
  for (const [w, k] of Object.entries(wk)) if (k > n) { best = w; n = k; }
  return best;
}

// ---------- friends, online status and game invites (see supabase.sql) ----------
const rpc = (name, body = {}) => call(`/rest/v1/rpc/${name}`, { method: 'POST', body });
// what kind of device this is (only 'phone' / 'tablet' / 'pc'), for the admin screen's playtime numbers
function deviceKind() {
  const touch = (navigator.maxTouchPoints || 0) > 0 || 'ontouchstart' in window;
  if (!touch) return 'pc';
  return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}
// sends the room code (so friends can join) and the device kind; falls back step by step when supabase.sql
// hasn't been re-run yet: 3 = activity + room + device, 2 = activity + room, 1 = activity only
let beatArgs = 3;
const missingFn = (e) => e.status === 404 || /could not find the function|schema cache|heartbeat/i.test(e.raw || '');
export async function heartbeat(activity, room) {
  if (beatArgs === 3) {
    try { return await rpc('heartbeat', { p_activity: activity, p_room: room || null, p_device: deviceKind() }); } catch (e) {
      // (test e.raw / e.status, never e.message: that is the friendly text, and testing it made every heartbeat fail silently)
      if (!missingFn(e)) throw e;
      beatArgs = 2;
    }
  }
  if (beatArgs === 2) {
    try { return await rpc('heartbeat', { p_activity: activity, p_room: room || null }); } catch (e) {
      if (!missingFn(e)) throw e;
      beatArgs = 1;
    }
  }
  return rpc('heartbeat', { p_activity: activity });
}
export const friendList = () => rpc('friend_list');
export const addFriend = (name) => rpc('add_friend', { p_name: String(name || '').trim() });
export const answerFriend = (id, accept) => rpc('answer_friend', { p_other: id, p_accept: !!accept });
export const removeFriend = (id) => rpc('remove_friend', { p_other: id });
export const inviteFriend = (id, code) => rpc('invite_friend', { p_other: id, p_code: code });
export const dismissInvite = (id) => rpc('dismiss_invite', { p_id: id });
export const sendMessage = (id, body) => rpc('send_message', { p_to: id, p_body: body });
export const chatHistory = (id, after = 0) => rpc('chat_history', { p_other: id, p_after: after });
// notifications on phones / iPads: this device's subscription (see push.js, push-function.js, supabase.sql)
export const pushSave = (endpoint, p256dh, auth) => rpc('push_save', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth });
export const pushRemove = (endpoint) => rpc('push_remove', { p_endpoint: endpoint });
export const isAdmin = () => rpc('is_admin');
// admin panel (adminpanel.js): register the one-time code the room's host gave this seat (admins only, supabase.sql admin_claim)
export const adminClaim = (nonce) => rpc('admin_claim', { p_nonce: String(nonce) });
// FPV drone leaderboard (supabase.sql: drone_laps / drone_laser): anyone can read; logged in to add your own
export const droneLap = (map, ms) => rpc('drone_lap', { p_map: map, p_ms: Math.round(ms) });
export const droneLaserReport = (won, rounds, kills) => rpc('drone_laser_report', { p_won: !!won, p_rounds: rounds | 0, p_kills: kills | 0 });
// Kingdoms: one online match's numbers on the account (supabase.sql kd_report: at most once every 2 minutes)
// Board Games: one online game played (won / a draw) — supabase.sql bg_report
export const bgReport = (game, won, draw) => rpc('bg_report', { p_game: String(game), p_won: !!won, p_draw: !!draw }).then(() => loadProfile()).catch(() => null);
// Estates: one online game played (won, the place) — supabase.sql es_report
export const esReport = (won, rank) => rpc('es_report', { p_won: !!won, p_rank: rank | 0 }).then(() => loadProfile()).catch(() => null);
export const kdReport = (won, kills, lost, built, wrecked) => rpc('kd_report', { p_won: !!won, p_kills: kills | 0, p_lost: lost | 0, p_built: built | 0, p_wrecked: wrecked | 0 }).then(() => loadProfile()).catch(() => null);
export const droneBoard = (map) => call('/rest/v1/rpc/drone_board', { method: 'POST', body: { p_map: map }, auth: loggedIn() });
// Ranked 2v2 (supabase.sql ranked_*; used through ranked.js)
export const rankedStart = (id, squad) => rpc('ranked_start', { p_match: String(id), p_squad: squad | 0 });
export const rankedEnd = (id, winner, a, b, reason) => rpc('ranked_end', { p_match: String(id), p_winner: winner | 0, p_a: a | 0, p_b: b | 0, p_reason: String(reason) });
export const rankedLeave = (id) => rpc('ranked_leave', { p_match: String(id) });
export const rankedMe = () => rpc('ranked_me');
export const rankedBoard = () => call('/rest/v1/rpc/ranked_board', { method: 'POST', body: {}, auth: loggedIn() });
export const rankedCards = (tickets) => call('/rest/v1/rpc/ranked_cards', { method: 'POST', body: { p_tickets: tickets }, auth: loggedIn() });
// Gun skins and cases (supabase.sql: skins_mine / buy_case / open_case / equip_skin / unequip_skin / skin_loadouts).
// Every buy and every roll is decided by the database; these only ask. The balance in the profile follows the answers.
const setBalance = (r) => { if (r && profile && typeof r.balance === 'number') profile.balance_cents = r.balance; return r; };
export const skinsMine = () => rpc('skins_mine').then(setBalance);
export const buyCase = (id, count = 1) => rpc('buy_case', { p_case: String(id), p_count: count | 0 }).then(setBalance);
export const openCase = (id, buy = false) => rpc('open_case', { p_case: String(id), p_buy: !!buy }).then(setBalance);
export const tradeUp = (items) => rpc('trade_up', { p_items: items.map(n => n | 0) });
export const equipSkin = (item) => rpc('equip_skin', { p_item: item | 0 });
export const unequipSkin = (gun) => rpc('unequip_skin', { p_gun: String(gun) });
// games of chance with the balance (earn-only money): the database takes the bet, decides the result and pays out
export const gambleCoin = (bet, side) => rpc('gamble_coin', { p_bet: bet | 0, p_side: String(side) }).then(setBalance);
export const gambleDice = (bet, chance) => rpc('gamble_dice', { p_bet: bet | 0, p_chance: chance | 0 }).then(setBalance);
export const gambleRoulette = (bet, pick) => rpc('gamble_roulette', { p_bet: bet | 0, p_pick: String(pick) }).then(setBalance);
export const gambleRocket = (bet, target) => rpc('gamble_rocket', { p_bet: bet | 0, p_target: target | 0 }).then(setBalance);
export const gambleSlots = (bet) => rpc('gamble_slots', { p_bet: bet | 0 }).then(setBalance);
export const duelList = () => rpc('duel_list');
export const duelCreate = (bet, to = null) => rpc('duel_create', { p_bet: bet | 0, p_to: to ? String(to) : null }).then(setBalance);
export const duelCancel = (id) => rpc('duel_cancel', { p_id: id | 0 }).then(setBalance);
export const duelAccept = (id) => rpc('duel_accept', { p_id: id | 0 }).then(setBalance);
// trading skins and unopened cases with friends (never balance); the database checks and moves everything
export const tradeInventory = (name) => rpc('trade_inventory', { p_name: String(name) });
export const tradeOffer = (to, give, giveCases, get, getCases) => rpc('trade_offer', {
  p_to: String(to), p_give: give.map(n => n | 0), p_give_cases: giveCases || {}, p_get: get.map(n => n | 0), p_get_cases: getCases || {} });
export const tradeList = () => rpc('trade_list');
export const tradeAccept = (id) => rpc('trade_accept', { p_id: id | 0 });
export const tradeClose = (id) => rpc('trade_close', { p_id: id | 0 });
export const tradeWaiting = () => rpc('trade_waiting');
// what other players have equipped, by the tickets they show in the room (guests can read it too)
// today's 3 cases in the shop (the same for everyone; guests can read it too)
export const caseStock = () => call('/rest/v1/rpc/case_stock', { method: 'POST', body: {}, auth: loggedIn() });
export const skinLoadouts = (tickets) => call('/rest/v1/rpc/skin_loadouts', { method: 'POST', body: { p_tickets: tickets }, auth: loggedIn() });
export const adminOverview = () => rpc('admin_overview');
export const adminPlayers = () => rpc('admin_players');
export const adminPlayer = (name) => rpc('admin_player', { p_username: name });
