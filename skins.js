// Gun skins and cases: the catalogue (no three.js, so node checks can read it too).
//
// The money is the account's balance (profiles.balance_cents in supabase.sql), earned only by playing:
// report_match pays 25 cents to $1.00 a reported match. It is never bought with real money and never cashed out.
// Every buy and every case roll happens in the database (supabase.sql: buy_case / open_case), never in the browser:
// this file only says what each skin LOOKS like and lists the same catalogue, so the shop can show it.
// supabase.sql holds a copy of CASES / SKINS / RARITIES (ids, guns, rarities, odds, prices); check_skins.mjs makes
// sure the two never drift apart. Change both together.
//
// The skins below are PLACEHOLDERS (plain recolours) to test the flow; the real designs come later.
// A look paints the gun's skin slots (models.js GUN_SKIN_SLOTS: body, furniture, mag, metal, detail, optic,
// suppressor, rubber); a slot is '#rrggbb' or { color, metal, rough, emissive }. Slots left out keep the gun's own look.

// rarity tiers, commonest first. weight = chance out of 1000 that a case gives this tier (spread evenly over the case's
// skins of that tier; a case with no skin of a tier shares its chance out over the tiers it has). Colours: ui.css --ui-r-*.
export const RARITIES = [
  { id: 'common', name: 'Common', weight: 550 },
  { id: 'uncommon', name: 'Uncommon', weight: 270 },
  { id: 'rare', name: 'Rare', weight: 120 },
  { id: 'epic', name: 'Epic', weight: 45 },
  { id: 'legendary', name: 'Legendary', weight: 12 },
  { id: 'mythic', name: 'Mythic', weight: 3 },
];
export const RARITY = Object.fromEntries(RARITIES.map((r, i) => [r.id, { ...r, rank: i }]));

// every gun that can wear a skin (weapons.js WEAPONS; not the bomb or the spoon)
export const SKIN_GUNS = ['glock', 'usp', 'tec9', 'deagle', 'mac10', 'mp9', 'mag7', 'xm1014', 'galil', 'ak47', 'm4a4', 'm4a1s', 'ssg08', 'awp'];

export const CASE_PRICE = 50;          // cents, every case (the database has its own copy per case)
export const MAX_ITEMS = 2000;         // skins one account can hold (the database refuses more)

// skin id → { gun, name, rarity, look }
export const SKINS = {
  // ---- Field Case: earthy colours ----
  glock_sand: { gun: 'glock', name: 'Sand', rarity: 'common', look: { body: '#b59a6a', furniture: '#8a7350' } },
  mp9_olive: { gun: 'mp9', name: 'Olive', rarity: 'common', look: { body: '#5d6b3e', furniture: '#4a5532' } },
  galil_moss: { gun: 'galil', name: 'Moss', rarity: 'uncommon', look: { body: '#4f6a3a', furniture: '#3c5030', mag: '#2f3d26' } },
  mag7_rust: { gun: 'mag7', name: 'Rust', rarity: 'uncommon', look: { body: '#8a4a2a', furniture: '#5a3020', metal: '#6a3a24' } },
  usp_slate: { gun: 'usp', name: 'Slate', rarity: 'rare', look: { body: '#56606e', furniture: '#3e4652', suppressor: '#56606e' } },
  m4a4_forest: { gun: 'm4a4', name: 'Forest', rarity: 'epic', look: { body: '#2f5a34', furniture: '#24442a', mag: '#1c3420', optic: '#2f5a34' } },
  ak47_copper: { gun: 'ak47', name: 'Copper', rarity: 'legendary', look: { body: { color: '#b8743a', metal: 0.85, rough: 0.3 }, furniture: '#4a2a18', mag: { color: '#9a5e2e', metal: 0.8, rough: 0.35 } } },
  awp_gold: { gun: 'awp', name: 'Gold', rarity: 'mythic', look: { body: { color: '#d8ae48', metal: 0.95, rough: 0.22 }, furniture: '#2a2418', optic: { color: '#d8ae48', metal: 0.95, rough: 0.22 }, metal: { color: '#c89c3c', metal: 0.9, rough: 0.25 } } },

  // ---- Neon Case: bright colours ----
  tec9_lime: { gun: 'tec9', name: 'Lime', rarity: 'common', look: { body: '#7cc63a', mag: '#4c8a22' } },
  mac10_cyan: { gun: 'mac10', name: 'Cyan', rarity: 'common', look: { body: '#2fb6c8', mag: '#1e7c8a' } },
  xm1014_violet: { gun: 'xm1014', name: 'Violet', rarity: 'uncommon', look: { body: '#6a3fb0', furniture: '#4a2a80' } },
  glock_pink: { gun: 'glock', name: 'Pink', rarity: 'uncommon', look: { body: '#e0609a', furniture: '#a83a6e' } },
  ssg08_teal: { gun: 'ssg08', name: 'Teal', rarity: 'rare', look: { body: '#1f8a86', furniture: '#16605e', optic: '#1f8a86' } },
  deagle_magenta: { gun: 'deagle', name: 'Magenta', rarity: 'epic', look: { body: { color: '#c0309a', metal: 0.7, rough: 0.3 }, furniture: '#3a1030' } },
  m4a1s_ultra: { gun: 'm4a1s', name: 'Ultraviolet', rarity: 'legendary', look: { body: '#5a2ad0', furniture: '#2a1470', mag: '#3a1a90', suppressor: '#5a2ad0', detail: { color: '#8a5aff', emissive: '#2a0a60' } } },
  ak47_neon: { gun: 'ak47', name: 'Neon', rarity: 'mythic', look: { body: { color: '#1a1a22', emissive: '#00c8ff' }, furniture: '#101016', mag: { color: '#1a1a22', emissive: '#ff2a90' }, detail: { color: '#202028', emissive: '#00c8ff' } } },

  // ---- Arctic Case: cold colours ----
  usp_frost: { gun: 'usp', name: 'Frost', rarity: 'common', look: { body: '#c8d4de', furniture: '#9aa8b4', suppressor: '#c8d4de' } },
  mag7_ice: { gun: 'mag7', name: 'Ice', rarity: 'common', look: { body: '#9cc4e0', furniture: '#6a92b0' } },
  mp9_glacier: { gun: 'mp9', name: 'Glacier', rarity: 'uncommon', look: { body: '#5c8eb8', furniture: '#3e6a90', mag: '#2e5070' } },
  tec9_storm: { gun: 'tec9', name: 'Storm', rarity: 'uncommon', look: { body: '#46525e', mag: '#2e3640', metal: '#6a7684' } },
  galil_white: { gun: 'galil', name: 'Whiteout', rarity: 'rare', look: { body: '#e4e8ec', furniture: '#c4cad0', mag: '#a8b0b8' } },
  awp_polar: { gun: 'awp', name: 'Polar', rarity: 'epic', look: { body: '#eef2f6', furniture: '#2a3440', optic: '#eef2f6', rubber: '#2a3440' } },
  deagle_chrome: { gun: 'deagle', name: 'Mirror', rarity: 'legendary', look: { body: { color: '#e6eaee', metal: 1, rough: 0.08 }, furniture: '#1a1c20', metal: { color: '#d8dce0', metal: 1, rough: 0.1 } } },
  m4a4_aurora: { gun: 'm4a4', name: 'Aurora', rarity: 'mythic', look: { body: { color: '#103a3a', emissive: '#18c890' }, furniture: '#0c1c24', mag: { color: '#14203a', emissive: '#7a40e0' }, optic: { color: '#103a3a', emissive: '#18c890' } } },
};

// case id → { name, price (cents), color (its picture), skins }
export const CASES = {
  field: { name: 'Field Case', price: CASE_PRICE, color: '#7d725e', skins: ['glock_sand', 'mp9_olive', 'galil_moss', 'mag7_rust', 'usp_slate', 'm4a4_forest', 'ak47_copper', 'awp_gold'] },
  neon: { name: 'Neon Case', price: CASE_PRICE, color: '#7d6478', skins: ['tec9_lime', 'mac10_cyan', 'xm1014_violet', 'glock_pink', 'ssg08_teal', 'deagle_magenta', 'm4a1s_ultra', 'ak47_neon'] },
  arctic: { name: 'Arctic Case', price: CASE_PRICE, color: '#66798a', skins: ['usp_frost', 'mag7_ice', 'mp9_glacier', 'tec9_storm', 'galil_white', 'awp_polar', 'deagle_chrome', 'm4a4_aurora'] },
};

export const skinLook = (id) => (SKINS[id] && SKINS[id].look) || null;
export const rarityOf = (id) => (SKINS[id] && SKINS[id].rarity) || 'common';

// The odds a case shows (the database rolls with the same numbers): [{ rarity, chance (0–1), skins: [ids] }], rarest last.
export function caseOdds(caseId) {
  const c = CASES[caseId];
  if (!c) return [];
  const tiers = RARITIES.filter(r => c.skins.some(s => SKINS[s].rarity === r.id));
  const total = tiers.reduce((a, r) => a + r.weight, 0);
  return tiers.map(r => ({ rarity: r.id, chance: r.weight / total, skins: c.skins.filter(s => SKINS[s].rarity === r.id) }));
}

// A random skin from a case with the real odds. ONLY for the picture (the reel of skins sliding past while a case
// opens): what you actually get is decided by the database before the reel starts.
export function fakeRoll(caseId, rnd = Math.random) {
  let r = rnd();
  for (const t of caseOdds(caseId)) {
    if (r < t.chance) return t.skins[Math.floor(rnd() * t.skins.length) % t.skins.length];
    r -= t.chance;
  }
  const c = CASES[caseId];
  return c ? c.skins[0] : null;
}

// ---------- what is equipped (this player) and what others have equipped ----------
// mine: gun → skin id, filled by shop.js from the database (skins_mine); game.js reads it with mySkin(gun).
let mine = {};
const listeners = new Set();
export function setMyLoadout(loadout) {
  mine = { ...(loadout || {}) };
  for (const fn of listeners) { try { fn(mine); } catch (e) { /* ignore */ } }
}
export const myLoadout = () => mine;
export const mySkin = (gun) => mine[gun] || null;
export function onLoadoutChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// The ticket this account shows in game rooms (supabase.sql skin_ticket): others' screens look up what it has equipped
// with it (skin_loadouts), so what they see comes from the database, never from what a player's browser claims.
let ticket = null;
export const setSkinTicket = (t) => { ticket = typeof t === 'string' && /^[a-z0-9]{16}$/.test(t) ? t : null; };
export const skinTicket = () => ticket;
export const TICKET_RE = /^[a-z0-9]{16}$/;

// ---------- other players' skins ----------
// game.js asks wantLoadouts([tickets]) whenever the room's roster changes; the answers (from the database, through the
// fetcher main.js sets: accounts.js skinLoadouts) are cached here for a minute. otherSkin(ticket, gun) = a skin id or null.
let fetcher = null;
const seen = new Map();          // ticket → { at (ms), guns: { gun: skin id } }
let pending = null;
export function setLoadoutFetcher(fn) { fetcher = fn; }
export function otherSkin(ticket, gun) {
  const e = ticket && seen.get(ticket);
  const id = e && e.guns[gun];
  return id && SKINS[id] && SKINS[id].gun === gun ? id : null;
}
export function wantLoadouts(tickets, maxAge = 60000) {
  if (!fetcher || pending) return;
  const now = Date.now();
  const ask = [...new Set(tickets)].filter(t => TICKET_RE.test(t || '') && (!seen.has(t) || now - seen.get(t).at > maxAge)).slice(0, 16);
  if (!ask.length) return;
  for (const t of ask) seen.set(t, { at: now, guns: (seen.get(t) || {}).guns || {} });   // (asked: not again for a minute, even if it fails)
  pending = Promise.resolve().then(() => fetcher(ask)).then(res => {
    for (const t of ask) seen.set(t, { at: Date.now(), guns: (res && res[t]) || {} });
  }).catch(() => null).finally(() => { pending = null; });
}
