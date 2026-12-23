// Admin cheat panel (owner's request): wall hack, aim assist and other cheats, ONLY for the admin account
// (public.admins in supabase.sql, filled from the username test123).
// How the account is checked: when you join a room, the host gives your seat a one-time code (`admNonce`). Only an admin
// account can register that code in the database (`admin_claim`); the host then asks the database whether the code
// belongs to an admin (`admin_check`, single use) and only then answers `admOk`. Nothing the player's page says about
// itself (its name, a flag) unlocks anything. God mode is applied by the host (server.js `p.god`, only when `p.admin`);
// the other cheats run on your own screen and only while the host has confirmed you.
// Coins and stats: a game in which any cheat was switched on pays nothing and saves no stats (main.js reportToAccount).
export const CHEATS = [
  ['wall', 'Wall hack', 'See every enemy through walls'],
  ['aim', 'Aim assist', 'Locks onto the head of the nearest enemy you can see near your crosshair'],
  ['ammo', 'Infinite ammo', 'Your magazine never empties'],
  ['recoil', 'No recoil', 'No spray, kick or spread: every bullet goes on the crosshair'],
  ['god', 'God mode', 'Guns and the bomb can\'t hurt you'],
  ['speed', 'Speed boost', 'Run 1.6 times faster'],
];
export const SPEED_K = 1.6;

const on = {};
let verified = false;      // the host checked this account in the database (admOk)
let off = false;           // a ranked match: no cheats at all, for nobody
let used = false;          // a cheat was on at some point in the current game
let send = () => {};

export const cheat = (k) => verified && !off && !!on[k];
export const isVerified = () => verified && !off;
export function setOff(v) { off = !!v; }
export const anyOn = () => CHEATS.some(([k]) => on[k]);
export const usedThisGame = () => used;
export const isOn = (k) => !!on[k];

export function setSender(fn) { send = fn || (() => {}); }

// a new room: not confirmed until its host says so
export function resetRoom() { verified = false; }

export function setVerified(v) {
  verified = !!v;
  if (verified) {
    if (on.god) send({ t: 'cheat', god: true });
    if (anyOn()) used = true;
  }
}

// a game starts: it only counts as cheated if a cheat is on (or gets switched on) during it
export function newGame() {
  used = isVerified() && anyOn();
  if (isVerified() && on.god) send({ t: 'cheat', god: true });      // (a ranked match had switched it off on the host)
}

export function set(k, v) {
  if (!CHEATS.some(([c]) => c === k)) return;
  on[k] = !!v;
  if (on[k] && isVerified()) used = true;
  if (k === 'god' && isVerified()) send({ t: 'cheat', god: on[k] });
}
