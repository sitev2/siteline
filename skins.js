// Gun skins and cases: the catalogue (no three.js, so node checks can read it too).
//
// The money is the account's balance (profiles.balance_cents in supabase.sql), earned only by playing:
// report_match pays 25 cents to $1.00 a reported match. It is never bought with real money and never cashed out.
// Every buy and every case roll happens in the database (supabase.sql: buy_case / open_case), never in the browser:
// this file only says what each skin LOOKS like and lists the same catalogue, so the shop can show it.
// supabase.sql holds a copy of CASES / SKINS / RARITIES (ids, guns, rarities, odds, prices); check_skins.mjs makes
// sure the two never drift apart. Change both together.
//
// A look paints the gun's skin slots (models.js GUN_SKIN_SLOTS: body, furniture, mag, metal, detail, optic,
// suppressor, rubber); a slot is '#rrggbb' or { color, metal, rough, emissive, pat… } (pat = a pattern, skinfx.js). Slots left out keep the gun's own look.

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
  // How the tiers step up (every case follows it, so a rarer skin always looks more special):
  //   common    plain field paint in the case's colours, matte
  //   uncommon  a two-colour pattern on the body
  //   rare      a three-colour pattern over the body and magazine, a coloured detail
  //   epic      a pattern with a metal finish (shines in the light) and matching steel parts
  //   legendary a polished pattern whose accent lines glow
  //   mythic    a glowing pattern that MOVES (it ripples or rises), and every part of the gun themed
  // Patterns are drawn in code (skinfx.js): pat, a / b / c colours, scale, glow, anim.

  // ---- Field Case: soldier's kit, woodland, workshop metal ----
  glock_sand: { gun: 'glock', name: 'Sand', rarity: 'common', look: { body: '#b59a6a', furniture: '#8a7350' } },
  mp9_olive: { gun: 'mp9', name: 'Olive Drab', rarity: 'common', look: { body: '#5d6b3e', furniture: '#4a5532', mag: '#3e472a' } },
  galil_moss: { gun: 'galil', name: 'Moss', rarity: 'uncommon', look: { body: { pat: 'camo', a: '#56693c', b: '#3a4a2a', c: '#3a4a2a' }, furniture: '#2f3a22' } },
  mag7_rust: { gun: 'mag7', name: 'Rust Bucket', rarity: 'uncommon', look: { body: { pat: 'splatter', a: '#6e5a48', b: '#8a4a2a', c: '#a8642e' }, furniture: '#4a3424' } },
  usp_slate: { gun: 'usp', name: 'Slate Digital', rarity: 'rare', look: {
    body: { pat: 'digital', a: '#5e6672', b: '#3e4550', c: '#8a929c' }, suppressor: { pat: 'digital', a: '#5e6672', b: '#3e4550', c: '#8a929c' },
    furniture: '#30363e', detail: '#c8a050' } },
  m4a4_forest: { gun: 'm4a4', name: 'Deep Woods', rarity: 'epic', look: {
    body: { pat: 'camo', a: '#3a5a32', b: '#24402a', c: '#6a6a40', metal: 0.55, rough: 0.35, scale: 22 },
    mag: { pat: 'camo', a: '#3a5a32', b: '#24402a', c: '#6a6a40', metal: 0.55, rough: 0.35, scale: 22 },
    furniture: '#2a3324', metal: { color: '#4a4e44', metal: 0.9, rough: 0.25 }, optic: { color: '#2a3a28', metal: 0.7, rough: 0.3 } } },
  ak47_copper: { gun: 'ak47', name: 'Copper Forge', rarity: 'legendary', look: {
    body: { pat: 'damascus', a: '#9a5a2a', b: '#d08a48', c: '#ffcf8a', metal: 0.9, rough: 0.25, glow: '#ff8a2a' },
    mag: { pat: 'damascus', a: '#9a5a2a', b: '#d08a48', c: '#ffcf8a', metal: 0.9, rough: 0.25, glow: '#ff8a2a' },
    furniture: { color: '#4a2a18', rough: 0.5 }, metal: { color: '#6a3a1e', metal: 0.95, rough: 0.2 } } },
  awp_gold: { gun: 'awp', name: 'Golden Harvest', rarity: 'mythic', look: {
    body: { pat: 'tiger', a: '#c89a3a', b: '#6a4a18', c: '#ffe8a0', metal: 0.95, rough: 0.2, glow: '#ffc040', anim: 1 },
    optic: { pat: 'tiger', a: '#c89a3a', b: '#6a4a18', c: '#ffe8a0', metal: 0.95, rough: 0.2, glow: '#ffc040', anim: 1 },
    furniture: { pat: 'tiger', a: '#c89a3a', b: '#6a4a18', c: '#ffe8a0', metal: 0.95, rough: 0.2, glow: '#ffc040', anim: 1 }, metal: { color: '#d8ae48', metal: 1, rough: 0.15 }, rubber: '#2a1e10', detail: { color: '#ffd870', emissive: '#8a5a10' } } },

  // ---- Neon Case: city nights, paint and light ----
  tec9_lime: { gun: 'tec9', name: 'Lime', rarity: 'common', look: { body: '#7cb83a', mag: '#4c7a22' } },
  mac10_cyan: { gun: 'mac10', name: 'Cyan', rarity: 'common', look: { body: '#2fa6b8', mag: '#1e6c7a' } },
  xm1014_violet: { gun: 'xm1014', name: 'Violet Stripe', rarity: 'uncommon', look: { body: { pat: 'stripes', a: '#5a3aa0', b: '#2a1e48', c: '#2a1e48' }, furniture: { pat: 'stripes', a: '#5a3aa0', b: '#2a1e48', c: '#2a1e48' } } },
  glock_pink: { gun: 'glock', name: 'Paint Splat', rarity: 'uncommon', look: { body: { pat: 'splatter', a: '#2a2a30', b: '#e0609a', c: '#e0609a' }, furniture: '#1a1a20' } },
  ssg08_teal: { gun: 'ssg08', name: 'Teal Grid', rarity: 'rare', look: {
    body: { pat: 'hex', a: '#1a5a5a', b: '#3ae0d0', c: '#12403e' }, optic: { pat: 'hex', a: '#1a5a5a', b: '#3ae0d0', c: '#12403e' },
    furniture: { pat: 'hex', a: '#1a5a5a', b: '#3ae0d0', c: '#12403e' }, detail: '#3ae0d0' } },
  deagle_magenta: { gun: 'deagle', name: 'Magenta Weave', rarity: 'epic', look: {
    body: { pat: 'carbon', a: '#2a0e24', b: '#c0309a', c: '#ff8ad0', metal: 0.75, rough: 0.28 },
    furniture: '#1a0a16', metal: { color: '#c0309a', metal: 0.9, rough: 0.2 } } },
  m4a1s_ultra: { gun: 'm4a1s', name: 'Ultraviolet Circuit', rarity: 'legendary', look: {
    body: { pat: 'circuit', a: '#1a1030', b: '#9a6aff', c: '#2a1a50', metal: 0.5, rough: 0.3, glow: '#7a3aff' },
    mag: { pat: 'circuit', a: '#1a1030', b: '#9a6aff', c: '#2a1a50', metal: 0.5, rough: 0.3, glow: '#7a3aff' },
    suppressor: { pat: 'circuit', a: '#1a1030', b: '#9a6aff', c: '#2a1a50', metal: 0.5, rough: 0.3, glow: '#7a3aff' },
    furniture: '#120a22', detail: { color: '#9a6aff', emissive: '#3a1a8a' } } },
  ak47_neon: { gun: 'ak47', name: 'Neon Rider', rarity: 'mythic', look: {
    body: { pat: 'stripes', a: '#14141c', b: '#1c1030', c: '#00d8ff', scale: 30, glow: '#00c8ff', anim: 1.2 },
    mag: { pat: 'circuit', a: '#14141c', b: '#ff2a90', c: '#20142a', glow: '#ff2a90', anim: 1.2 },
    furniture: { pat: 'stripes', a: '#101016', b: '#16101e', c: '#ff2a90', scale: 30, glow: '#ff2a90', anim: 1.2 },
    metal: { color: '#1a1a22', metal: 0.9, rough: 0.2 }, detail: { color: '#00d8ff', emissive: '#00a0c8' } } },

  // ---- Arctic Case: snow, ice and polar light ----
  usp_frost: { gun: 'usp', name: 'Frost', rarity: 'common', look: { body: '#c8d4de', furniture: '#9aa8b4', suppressor: '#c8d4de' } },
  mag7_ice: { gun: 'mag7', name: 'Ice', rarity: 'common', look: { body: '#9cc4e0', furniture: '#6a92b0' } },
  mp9_glacier: { gun: 'mp9', name: 'Snow Digital', rarity: 'uncommon', look: { body: { pat: 'digital', a: '#dfe6ec', b: '#8aa0b4', c: '#8aa0b4' }, furniture: '#5a6e80' } },
  tec9_storm: { gun: 'tec9', name: 'Storm Marble', rarity: 'uncommon', look: { body: { pat: 'marble', a: '#4a5562', b: '#c8d0d8', c: '#323a44' }, mag: '#2e3640' } },
  galil_white: { gun: 'galil', name: 'Whiteout', rarity: 'rare', look: {
    body: { pat: 'camo', a: '#e4e8ec', b: '#a8b4c0', c: '#5e6a78' }, mag: { pat: 'camo', a: '#e4e8ec', b: '#a8b4c0', c: '#5e6a78' },
    furniture: '#c4cad0', detail: '#4a8ac8' } },
  awp_polar: { gun: 'awp', name: 'Pack Ice', rarity: 'epic', look: {
    body: { pat: 'crystal', a: '#c8dcea', b: '#f4faff', c: '#7aa4c4', metal: 0.6, rough: 0.2 },
    optic: { pat: 'crystal', a: '#c8dcea', b: '#f4faff', c: '#7aa4c4', metal: 0.6, rough: 0.2 },
    furniture: { pat: 'crystal', a: '#c8dcea', b: '#f4faff', c: '#7aa4c4', metal: 0.6, rough: 0.2 }, rubber: '#2a3440', metal: { color: '#d8e4ee', metal: 1, rough: 0.12 } } },
  deagle_chrome: { gun: 'deagle', name: 'Mirror Frost', rarity: 'legendary', look: {
    body: { pat: 'crystal', a: '#d8dee4', b: '#bfefff', c: '#a8b4c0', metal: 1, rough: 0.1, glow: '#4ac8ff' },
    furniture: '#1a1c20', metal: { color: '#e6eaee', metal: 1, rough: 0.08 }, detail: { color: '#bfefff', emissive: '#1a6a9a' } } },
  m4a4_aurora: { gun: 'm4a4', name: 'Aurora', rarity: 'mythic', look: {
    body: { pat: 'aurora', a: '#0c1c2a', b: '#18e0a0', c: '#7a40e0', glow: '#18d890', anim: 1 },
    mag: { pat: 'aurora', a: '#0c1c2a', b: '#18e0a0', c: '#7a40e0', glow: '#18d890', anim: 1 },
    optic: { pat: 'aurora', a: '#0c1c2a', b: '#18e0a0', c: '#7a40e0', glow: '#18d890', anim: 1 },
    furniture: '#0a141c', metal: { color: '#1a2a34', metal: 0.9, rough: 0.2 }, detail: { color: '#7af0c8', emissive: '#18a070' } } },

  // ---- Ember Case: fire, forge and cooling lava ----
  mac10_brick: { gun: 'mac10', name: 'Brick', rarity: 'common', look: { body: '#9a4a3a', mag: '#6a3026' } },
  glock_clay: { gun: 'glock', name: 'Clay', rarity: 'common', look: { body: '#b0705a', furniture: '#7a4a3a' } },
  ssg08_ember: { gun: 'ssg08', name: 'Ember Tiger', rarity: 'uncommon', look: { body: { pat: 'tiger', a: '#b8602e', b: '#2a1a14', c: '#2a1a14' }, furniture: { pat: 'tiger', a: '#b8602e', b: '#2a1a14', c: '#2a1a14' } } },
  mp9_rustred: { gun: 'mp9', name: 'Scorched', rarity: 'uncommon', look: { body: { pat: 'splatter', a: '#8a3a2e', b: '#2a1a16', c: '#c8642e' }, furniture: '#4a1e18' } },
  m4a1s_sunset: { gun: 'm4a1s', name: 'Sunset', rarity: 'rare', look: {
    body: { pat: 'wave', a: '#5a2a4a', b: '#f0a040', c: '#d0503a' }, suppressor: { pat: 'wave', a: '#5a2a4a', b: '#f0a040', c: '#d0503a' },
    mag: { pat: 'wave', a: '#5a2a4a', b: '#f0a040', c: '#d0503a' }, furniture: '#3a1a22', detail: '#f0a040' } },
  xm1014_lava: { gun: 'xm1014', name: 'Cooled Lava', rarity: 'epic', look: {
    body: { pat: 'marble', a: '#2a1a16', b: '#e0602a', c: '#140c0a', metal: 0.6, rough: 0.3 },
    furniture: { pat: 'marble', a: '#2a1a16', b: '#e0602a', c: '#140c0a', metal: 0.6, rough: 0.3 }, metal: { color: '#3a2420', metal: 0.9, rough: 0.25 } } },
  awp_cinder: { gun: 'awp', name: 'Cinder Crack', rarity: 'legendary', look: {
    body: { pat: 'crystal', a: '#2a2220', b: '#ff7a2a', c: '#141010', metal: 0.5, rough: 0.35, glow: '#ff5a10' },
    optic: { pat: 'crystal', a: '#2a2220', b: '#ff7a2a', c: '#141010', metal: 0.5, rough: 0.35, glow: '#ff5a10' },
    furniture: { pat: 'crystal', a: '#2a2220', b: '#ff7a2a', c: '#141010', metal: 0.5, rough: 0.35, glow: '#ff5a10' }, metal: { color: '#c8602a', metal: 0.9, rough: 0.25 } } },
  deagle_inferno: { gun: 'deagle', name: 'Inferno', rarity: 'mythic', look: {
    body: { pat: 'flame', a: '#1a0e0c', b: '#e0401a', c: '#ffd060', scale: 30, glow: '#ff6a1a', anim: 1 },
    furniture: { color: '#140a08', rough: 0.5 }, metal: { color: '#3a1e16', metal: 0.9, rough: 0.2 }, detail: { color: '#ffa040', emissive: '#c84a10' } } },

  // ---- Dusk Case: evening sky, ink and stars ----
  xm1014_navy: { gun: 'xm1014', name: 'Navy', rarity: 'common', look: { body: '#2e3a5a', furniture: '#1e2740' } },
  deagle_plum: { gun: 'deagle', name: 'Plum', rarity: 'common', look: { body: '#5e3a5e', furniture: '#3e2640' } },
  galil_twilight: { gun: 'galil', name: 'Twilight Stripe', rarity: 'uncommon', look: { body: { pat: 'stripes', a: '#4a4a7a', b: '#2a2a4a', c: '#2a2a4a' }, furniture: '#26264a' } },
  usp_ink: { gun: 'usp', name: 'Ink Blot', rarity: 'uncommon', look: { body: { pat: 'splatter', a: '#5a6480', b: '#161a26', c: '#161a26' }, furniture: '#161a26', suppressor: '#22283a' } },
  ak47_indigo: { gun: 'ak47', name: 'Indigo Hive', rarity: 'rare', look: {
    body: { pat: 'hex', a: '#2e2e6a', b: '#8a8ae0', c: '#1e1e44' }, mag: { pat: 'hex', a: '#2e2e6a', b: '#8a8ae0', c: '#1e1e44' },
    furniture: '#24244e', detail: '#b0b0ff' } },
  mac10_starlit: { gun: 'mac10', name: 'Starlit', rarity: 'epic', look: {
    body: { pat: 'splatter', a: '#1a1c34', b: '#2a2050', c: '#f4f0ff', metal: 0.6, rough: 0.25 },
    mag: { pat: 'splatter', a: '#1a1c34', b: '#2a2050', c: '#f4f0ff', metal: 0.6, rough: 0.25 }, metal: { color: '#3a3e6a', metal: 0.95, rough: 0.2 } } },
  ssg08_midnight: { gun: 'ssg08', name: 'Midnight Steel', rarity: 'legendary', look: {
    body: { pat: 'damascus', a: '#141a2e', b: '#2a3458', c: '#8a9aff', metal: 0.85, rough: 0.2, glow: '#4a6aff' },
    optic: { pat: 'damascus', a: '#141a2e', b: '#2a3458', c: '#8a9aff', metal: 0.85, rough: 0.2, glow: '#4a6aff' },
    furniture: { pat: 'damascus', a: '#141a2e', b: '#2a3458', c: '#8a9aff', metal: 0.85, rough: 0.2, glow: '#4a6aff' }, metal: { color: '#6a7ad8', metal: 0.95, rough: 0.15 } } },
  glock_nebula: { gun: 'glock', name: 'Nebula', rarity: 'mythic', look: {
    body: { pat: 'aurora', a: '#140c28', b: '#c050ff', c: '#3a80ff', scale: 35, glow: '#a040e0', anim: 1.2 },
    furniture: { pat: 'aurora', a: '#0c0818', b: '#7a30c0', c: '#2a60d0', scale: 35, glow: '#6a30c0', anim: 1.2 },
    metal: { color: '#20163a', metal: 0.9, rough: 0.2 }, detail: { color: '#80b0ff', emissive: '#4060e0' } } },

  // ---- Vault Case (the rare weekly case): precious stone and metal, rare skins and up only ----
  glock_gilded: { gun: 'glock', name: 'Gilded Weave', rarity: 'rare', look: {
    body: { pat: 'carbon', a: '#1a1814', b: '#b89a52', c: '#f0d890' }, furniture: '#2a241a', detail: '#d8b860' } },
  mp9_pearl: { gun: 'mp9', name: 'Pearl', rarity: 'rare', look: {
    body: { pat: 'marble', a: '#ece6da', b: '#b8a8c8', c: '#d8e4e8', rough: 0.3 }, mag: { pat: 'marble', a: '#ece6da', b: '#b8a8c8', c: '#d8e4e8', rough: 0.3 },
    furniture: '#b8b0a2', detail: '#d8b860' } },
  mag7_onyx: { gun: 'mag7', name: 'Onyx Vein', rarity: 'rare', look: {
    body: { pat: 'marble', a: '#18181c', b: '#c8a850', c: '#2a2a30' }, furniture: '#0e0e10', metal: '#b89a52' } },
  m4a1s_regal: { gun: 'm4a1s', name: 'Regal Damask', rarity: 'epic', look: {
    body: { pat: 'damascus', a: '#3a2a5a', b: '#5a4280', c: '#d8b860', metal: 0.7, rough: 0.25 },
    mag: { pat: 'damascus', a: '#3a2a5a', b: '#5a4280', c: '#d8b860', metal: 0.7, rough: 0.25 },
    furniture: '#241a3a', suppressor: { color: '#c8a850', metal: 0.95, rough: 0.2 } } },
  galil_jade: { gun: 'galil', name: 'Imperial Jade', rarity: 'epic', look: {
    body: { pat: 'marble', a: '#2a7a5a', b: '#bfeedd', c: '#1a4a3a', metal: 0.45, rough: 0.18 },
    mag: { pat: 'marble', a: '#2a7a5a', b: '#bfeedd', c: '#1a4a3a', metal: 0.45, rough: 0.18 },
    furniture: '#1e4a3a', metal: { color: '#c8a850', metal: 0.95, rough: 0.2 } } },
  usp_royal: { gun: 'usp', name: 'Royal Seal', rarity: 'legendary', look: {
    body: { pat: 'hex', a: '#1e2a5a', b: '#e8c860', c: '#16204a', metal: 0.6, rough: 0.25, glow: '#e8b840' },
    furniture: '#121a3a', suppressor: { color: '#c8a850', metal: 0.95, rough: 0.2 }, detail: { color: '#e8c860', emissive: '#6a4a10' } } },
  ak47_obsidian: { gun: 'ak47', name: 'Obsidian Rift', rarity: 'legendary', look: {
    body: { pat: 'crystal', a: '#141418', b: '#ff2a40', c: '#0a0a0e', metal: 0.9, rough: 0.12, glow: '#e01030' },
    mag: { pat: 'crystal', a: '#141418', b: '#ff2a40', c: '#0a0a0e', metal: 0.9, rough: 0.12, glow: '#e01030' },
    furniture: '#0a0a0c', metal: { color: '#18181c', metal: 1, rough: 0.1 } } },
  awp_crown: { gun: 'awp', name: 'Crown Jewel', rarity: 'mythic', look: {
    body: { pat: 'damascus', a: '#c8a040', b: '#f0d070', c: '#ffffff', metal: 1, rough: 0.15, glow: '#ffd060', anim: 1 },
    optic: { pat: 'hex', a: '#f4f0e6', b: '#e8c860', c: '#e0dcd0', metal: 0.6, rough: 0.2, glow: '#ffd060', anim: 1 },
    furniture: { pat: 'marble', a: '#1a1520', b: '#d8b860', c: '#2a2030', rough: 0.3 },
    metal: { color: '#e8c860', metal: 1, rough: 0.15 }, rubber: '#1a1510', detail: { color: '#ffe8a0', emissive: '#a07a20' } } },
};

// case id → { name, price (cents), color (its picture), skins }
export const CASES = {
  field: { name: 'Field Case', price: CASE_PRICE, color: '#7d725e', skins: ['glock_sand', 'mp9_olive', 'galil_moss', 'mag7_rust', 'usp_slate', 'm4a4_forest', 'ak47_copper', 'awp_gold'] },
  neon: { name: 'Neon Case', price: CASE_PRICE, color: '#7d6478', skins: ['tec9_lime', 'mac10_cyan', 'xm1014_violet', 'glock_pink', 'ssg08_teal', 'deagle_magenta', 'm4a1s_ultra', 'ak47_neon'] },
  arctic: { name: 'Arctic Case', price: CASE_PRICE, color: '#66798a', skins: ['usp_frost', 'mag7_ice', 'mp9_glacier', 'tec9_storm', 'galil_white', 'awp_polar', 'deagle_chrome', 'm4a4_aurora'] },
  ember: { name: 'Ember Case', price: CASE_PRICE, color: '#85695c', skins: ['mac10_brick', 'glock_clay', 'ssg08_ember', 'mp9_rustred', 'm4a1s_sunset', 'xm1014_lava', 'awp_cinder', 'deagle_inferno'] },
  dusk: { name: 'Dusk Case', price: CASE_PRICE, color: '#6c6b82', skins: ['xm1014_navy', 'deagle_plum', 'galil_twilight', 'usp_ink', 'ak47_indigo', 'mac10_starlit', 'ssg08_midnight', 'glock_nebula'] },
  // the rare one: only `weekly` for sale each week for the whole game (Monday 00:00 UTC), never in the daily 3
  vault: { name: 'Vault Case', price: CASE_PRICE, color: '#857d68', weekly: 1, skins: ['glock_gilded', 'mp9_pearl', 'mag7_onyx', 'm4a1s_regal', 'galil_jade', 'usp_royal', 'ak47_obsidian', 'awp_crown'] },
};

// Trade-ups (supabase.sql trade_up): TRADE_UP skins of one rarity → 1 of the next. The database picks one of the 10 at
// random, then evenly a skin of the next rarity from a case that skin comes from (any skin of that rarity if none).
// tradeUpOdds(skin ids) = [{ skin, chance }] with the same numbers, for the screen.
export const TRADE_UP = 10;
export const nextRarity = (r) => { const i = RARITIES.findIndex(x => x.id === r); return i >= 0 && i < RARITIES.length - 1 ? RARITIES[i + 1].id : null; };
export function tradeUpOdds(skinIds) {
  const out = new Map(), ids = skinIds.filter(id => SKINS[id]);
  if (!ids.length) return [];
  const nxt = nextRarity(SKINS[ids[0]].rarity);
  if (!nxt) return [];
  const all = Object.keys(SKINS).filter(id => SKINS[id].rarity === nxt).sort();
  for (const id of ids) {
    const pool = [...new Set(Object.values(CASES).filter(c => c.skins.includes(id)).flatMap(c => c.skins))].filter(s => SKINS[s] && SKINS[s].rarity === nxt);
    const use = pool.length ? pool : all;
    for (const s of use) out.set(s, (out.get(s) || 0) + 1 / ids.length / use.length);
  }
  return [...out].map(([skin, chance]) => ({ skin, chance })).sort((a, b) => b.chance - a.chance || a.skin.localeCompare(b.skin));
}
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
let onTicket = () => {};
export function onSkinTicket(fn) { onTicket = fn; }      // (main.js: tell the room I'm in)
export const setSkinTicket = (t) => { const was = ticket; ticket = typeof t === 'string' && /^[a-z0-9]{16}$/.test(t) ? t : null; if (ticket !== was) onTicket(); };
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
