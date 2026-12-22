// Weapon data and damage rules. Numbers come from the SITELINE design brief
// (CS-style values). Distances in the brief are in game units: 1 unit = 0.0254 m.
//
//   team:   'atk' (attackers / T side), 'def' (defenders / CT side) or 'both'
//   slot:   'primary' or 'secondary' (pistols)
//   speed:  running speed in units per second while the gun is in your hands
//   pen:    wall penetration power (2.5 best, 1 weakest) — see penMetres()
//   rangeMod: share of damage kept per 500 units of distance
//   Inaccuracy values are in radians (the radius of the random spread cone):
//     stand = standing still, move = extra at full running speed,
//     air = extra while airborne, fire = extra added per shot, recover = seconds to recover it
export const U = 0.0254;              // metres per game unit
export const TOP_SPEED = 250;         // u/s — running with the bomb in your hands, the fastest you can go
export const ACCURATE_SPEED = 0.34;   // accurate again below 34 % of the weapon's max speed
// "Tagging": getting shot slows you down for a moment (game.js `me.tag`). The slow-down is scaled by the damage of
// the hit (v9.3: a Glock bullet through armour used to slow you as much as an AWP shot): `min` of the full slow-down
// for a scratch, all of it from `full` damage up. It wears off over `time` seconds.
export const TAGGING = { slow: 0.45, time: 0.5, min: 0.3, full: 30 };
export function tagAmount(dmg) { return Math.max(TAGGING.min, Math.min(1, TAGGING.min + (1 - TAGGING.min) * Math.max(0, dmg) / TAGGING.full)); }

export const WEAPONS = {
  // ---------------- pistols ----------------
  glock: {
    name: 'Glock-18', type: 'pistol', slot: 'secondary', team: 'atk', price: 200, reward: 300,
    damage: 30, head: 4, armorPen: 0.47, rpm: 400, mag: 20, reserve: 60, reload: 2.3, deploy: 1.0,
    speed: 240, rangeMod: 0.85, pen: 1, auto: false, alt: 'burst',
    stand: 0.0045, move: 0.035, air: 0.22, fire: 0.03, recover: 0.3, kick: [0.018, 0.008],
    burstInterval: 0.055, burstCooldown: 0.5, burstSpread: 0.012,
    blurb: 'Free attacker pistol. Big magazine; right-click for 3-round burst.',
    sound: { freq: 1500, decay: 0.08, gain: 0.42, thump: 170 },
  },
  usp: {
    name: 'USP-S', type: 'pistol', slot: 'secondary', team: 'def', price: 200, reward: 300,
    damage: 35, head: 4, armorPen: 0.505, rpm: 352, mag: 12, reserve: 24, reload: 2.2, deploy: 1.0,
    speed: 240, rangeMod: 0.91, pen: 1, auto: false, silenced: true,
    stand: 0.0035, move: 0.04, air: 0.25, fire: 0.03, recover: 0.3, kick: [0.02, 0.007],
    blurb: 'Free defender pistol. Silenced.',
    sound: { freq: 1250, decay: 0.09, gain: 0.48, thump: 160 },
  },
  tec9: {
    name: 'Tec-9', type: 'pistol', slot: 'secondary', team: 'atk', price: 500, reward: 300,
    damage: 33, head: 4, armorPen: 0.906, rpm: 500, mag: 18, reserve: 54, reload: 2.6, deploy: 1.0,
    speed: 240, rangeMod: 0.79, pen: 1, auto: false,
    stand: 0.004, move: 0.018, air: 0.08, fire: 0.035, recover: 0.35, kick: [0.022, 0.01],
    blurb: 'Hits hard through armour and stays accurate on the run.',
    sound: { freq: 1350, decay: 0.09, gain: 0.5, thump: 150 },
  },
  deagle: {
    name: 'Desert Eagle', type: 'pistol', slot: 'secondary', team: 'both', price: 700, reward: 300,
    damage: 53, head: 3.9, armorPen: 0.932, rpm: 266, mag: 7, reserve: 21, reload: 2.2, deploy: 1.0,
    speed: 230, rangeMod: 0.85, pen: 2, auto: false,
    stand: 0.0055, move: 0.085, air: 0.3, fire: 0.06, recover: 0.45, kick: [0.06, 0.018],
    blurb: 'One headshot kills, even through a helmet. Heavy kick.',
    sound: { freq: 700, decay: 0.2, gain: 0.75, thump: 90 },
  },
  // ---------------- shotguns ----------------
  mag7: {
    name: 'MAG-7', type: 'shotgun', slot: 'primary', team: 'def', price: 1300, reward: 900,
    damage: 30, pellets: 8, head: 4, armorPen: 0.75, rpm: 70, mag: 5, reserve: 15, reload: 2.5, deploy: 1.0,
    speed: 225, rangeMod: 0.45, pen: 1, auto: false,
    stand: 0.035, move: 0.02, air: 0.12, fire: 0.0, recover: 0.3, kick: [0.07, 0.02],
    blurb: 'Close-range shotgun. Reloads the whole magazine at once.',
    sound: { freq: 480, decay: 0.3, gain: 0.85, thump: 65 },
  },
  xm1014: {
    name: 'XM1014', type: 'shotgun', slot: 'primary', team: 'both', price: 2000, reward: 900,
    damage: 20, pellets: 6, head: 4, armorPen: 0.8, rpm: 171, mag: 7, reserve: 32, reload: 0.6, reloadType: 'shell', deploy: 1.0,
    speed: 215, rangeMod: 0.7, pen: 1, auto: true,
    stand: 0.04, move: 0.03, air: 0.15, fire: 0.0, recover: 0.3,
    spray: [[0,0],[2,30],[-3,54],[4,74],[-2,90],[5,103],[1,113]],
    reset: [0.4, 4],
    blurb: 'Automatic shotgun. Shreds anyone up close.',
    sound: { freq: 520, decay: 0.26, gain: 0.8, thump: 70 },
  },
  // ---------------- SMGs ----------------
  mac10: {
    name: 'MAC-10', type: 'smg', slot: 'primary', team: 'atk', price: 1050, reward: 600,
    damage: 29, head: 4, armorPen: 0.575, rpm: 800, mag: 30, reserve: 90, reload: 2.6, deploy: 1.0,
    speed: 240, rangeMod: 0.8, pen: 1, auto: true,
    stand: 0.008, move: 0.02, air: 0.1, fire: 0.006, recover: 0.35,
    spray: [[0,0],[1,8],[-1,17],[2,26],[0,35],[3,43],[1,51],[4,57],[2,63],[-2,67],[-6,71],[-4,74],[-9,76],[-12,79],[-10,81],
      [-14,83],[-11,85],[-7,86],[-9,88],[-4,89],[0,91],[-2,92],[3,93],[6,94],[4,96],[8,97],[5,98],[9,99],[7,100],[10,101]],
    reset: [0.09, 7],
    blurb: 'Cheap and very accurate on the move. Weak against armour.',
    sound: { freq: 1400, decay: 0.08, gain: 0.42, thump: 160 },
  },
  mp9: {
    name: 'MP9', type: 'smg', slot: 'primary', team: 'def', price: 1250, reward: 600,
    damage: 26, head: 4, armorPen: 0.6, rpm: 857, mag: 30, reserve: 60, reload: 2.1, deploy: 1.2,
    speed: 240, rangeMod: 0.87, pen: 1, auto: true,
    stand: 0.007, move: 0.025, air: 0.05, fire: 0.006, recover: 0.33,
    spray: [[0,0],[-1,9],[1,19],[0,29],[2,39],[1,48],[3,56],[5,62],[3,68],[6,72],[9,76],[7,80],[11,83],[13,85],[10,87],
      [13,89],[9,91],[5,92],[7,94],[2,95],[-1,96],[1,97],[-3,98],[-6,99],[-4,100],[-7,101],[-4,102],[-1,103],[-3,104],[0,105]],
    reset: [0.08, 7.5],
    blurb: 'Fastest fire rate. Unusually accurate while jumping.',
    sound: { freq: 1600, decay: 0.07, gain: 0.4, thump: 170 },
  },
  // ---------------- rifles ----------------
  galil: {
    name: 'Galil AR', type: 'rifle', slot: 'primary', team: 'atk', price: 1800, reward: 300,
    damage: 30, head: 4, armorPen: 0.775, rpm: 666, mag: 35, reserve: 140, reload: 3.0, deploy: 1.1,
    speed: 215, rangeMod: 0.98, pen: 2, auto: true,
    stand: 0.0035, move: 0.13, air: 0.33, fire: 0.008, recover: 0.4,
    spray: [[0,0],[0,11],[-1,24],[0,39],[2,54],[3,69],[3,83],[2,96],[0,107],[-4,116],[-11,122],[-19,126],[-26,129],[-30,132],
      [-29,135],[-23,137],[-14,138],[-4,139],[7,141],[16,143],[22,144],[24,146],[21,147],[14,148],[5,149],[-4,150],[-11,151],
      [-15,152],[-14,153],[-9,154],[-3,155],[3,156],[7,157],[9,158],[8,159]],
    reset: [0.13, 4],
    blurb: 'Cheap rifle with a 35-round magazine.',
    sound: { freq: 950, decay: 0.12, gain: 0.55, thump: 115 },
  },
  ak47: {
    name: 'AK-47', type: 'rifle', slot: 'primary', team: 'atk', price: 2700, reward: 300,
    damage: 36, head: 4, armorPen: 0.775, rpm: 600, mag: 30, reserve: 90, reload: 2.5, deploy: 1.0,
    speed: 215, rangeMod: 0.98, pen: 2, auto: true,
    stand: 0.003, move: 0.14, air: 0.35, fire: 0.008, recover: 0.4,
    spray: [[0,0],[-1,12],[1,28],[3,48],[2,70],[4,92],[7,112],[9,128],[8,142],[4,152],[-6,158],[-18,162],[-30,164],[-40,167],
      [-46,172],[-44,176],[-34,177],[-20,176],[-6,178],[8,181],[20,183],[30,184],[36,186],[32,189],[22,190],[12,189],[6,191],
      [10,194],[18,195],[24,196]],
    reset: [0.14, 3.6],
    blurb: 'One headshot kills, even through a helmet.',
    sound: { freq: 850, decay: 0.14, gain: 0.6, thump: 105 },
  },
  m4a4: {
    name: 'M4A4', type: 'rifle', slot: 'primary', team: 'def', price: 2900, reward: 300,
    damage: 33, head: 4, armorPen: 0.7, rpm: 666, mag: 30, reserve: 120, reload: 3.1, deploy: 1.1,
    speed: 225, rangeMod: 0.97, pen: 2, auto: true,
    stand: 0.0028, move: 0.12, air: 0.33, fire: 0.007, recover: 0.38,
    spray: [[0,0],[0,10],[1,22],[2,36],[1,50],[3,64],[5,77],[6,88],[5,97],[3,104],[-2,110],[-8,114],[-13,117],[-16,120],
      [-14,122],[-8,124],[-1,125],[6,127],[12,128],[15,130],[14,131],[9,132],[4,133],[0,134],[-3,135],[-5,136],[-3,137],
      [1,138],[4,139],[6,140]],
    reset: [0.12, 4.5],
    blurb: 'Fast-firing defender rifle with a 30-round magazine.',
    sound: { freq: 1000, decay: 0.11, gain: 0.55, thump: 120 },
  },
  m4a1s: {
    name: 'M4A1-S', type: 'rifle', slot: 'primary', team: 'def', price: 2900, reward: 300,
    damage: 38, head: 3.475, armorPen: 0.7, rpm: 600, mag: 20, reserve: 60, reload: 3.1, deploy: 1.1,
    speed: 225, rangeMod: 0.94, pen: 2, auto: true, silenced: true,
    stand: 0.0025, move: 0.12, air: 0.33, fire: 0.007, recover: 0.36,
    spray: [[0,0],[0,9],[1,20],[1,32],[2,45],[3,57],[5,68],[6,77],[6,84],[4,90],[1,94],[-3,97],[-7,99],[-9,101],[-9,103],
      [-6,104],[-2,105],[2,106],[5,107],[6,108]],
    reset: [0.11, 5.5],
    blurb: 'Silenced and very accurate. Only 20 rounds.',
    sound: { freq: 1100, decay: 0.1, gain: 0.55, thump: 125 },
  },
  // ---------------- snipers ----------------
  ssg08: {
    name: 'SSG 08', type: 'sniper', slot: 'primary', team: 'both', price: 1700, reward: 300,
    damage: 88, head: 4, armorPen: 0.85, rpm: 48, mag: 10, reserve: 20, reload: 3.7, deploy: 1.0,
    speed: 230, rangeMod: 0.98, pen: 2.5, auto: false, alt: 'scope', zoom: [40, 15], bolt: true,
    stand: 0.05, scoped: 0.0006, move: 0.12, air: 0.035, fire: 0.0, recover: 0.3, kick: [0.05, 0.01],
    blurb: 'Light sniper. Deadly headshots and great accuracy in the air.',
    sound: { freq: 560, decay: 0.3, gain: 0.85, thump: 75 },
  },
  awp: {
    name: 'AWP', type: 'sniper', slot: 'primary', team: 'both', price: 4750, reward: 100,
    damage: 115, head: 4, armorPen: 0.975, rpm: 41, mag: 5, reserve: 10, reload: 3.7, deploy: 1.3,
    speed: 200, scopedSpeed: 100, rangeMod: 0.99, pen: 2.5, auto: false, alt: 'scope', zoom: [40, 10], bolt: true,
    stand: 0.09, scoped: 0.0003, move: 0.2, air: 0.5, fire: 0.0, recover: 0.3, kick: [0.07, 0.012],
    blurb: 'One body shot kills anywhere except the legs. Slow to rechamber.',
    sound: { freq: 380, decay: 0.45, gain: 1.0, thump: 55 },
  },
};

for (const [id, w] of Object.entries(WEAPONS)) {
  w.id = id;
  w.pellets = w.pellets || 1;
  w.interval = 60 / w.rpm;
  w.reloadType = w.reloadType || 'mag';
  w.scopedSpeed = w.scopedSpeed || w.speed;
  w.recoilPattern = w.auto ? (w.spray ? sprayTable(w) : makePattern(w)) : null;
  // recoil reset: [seconds after the last bullet before the spray comes back down, bullets a second it comes down at]
  w.reset = w.reset || [w.interval * 1.4, 5];
}

// ---------------- the bomb as a held item (never bought) ----------------
// The bomb, when you hold it in your hands (key 5). Only the carrier has it.
export const BOMB_ITEM = {
  id: 'c4', name: 'Bomb', type: 'bomb', slot: 'bomb', speed: TOP_SPEED, scopedSpeed: TOP_SPEED, deploy: 0.3,
  stand: 0, move: 0, air: 0, fire: 0, recover: 0.3,
};

// ---------------- the secret spoon (never bought, never dropped) ----------------
// A melee weapon that works like a CS knife. Only players whose name is in SPOON_OWNERS get one
// (the host decides: see `spoon` in server.js). It is deliberately NOT in WEAPONS, so it never
// shows up in the buy menu, on the floor or in account stats.
//   slash (fire): quick swings — `damage` on the first swing, `quick` on swings straight after it
//   stab (alt):   slow and short, hits much harder
//   `back`: damage when you hit someone from behind. Ranges in metres, times in seconds.
export const SPOON_OWNERS = ['y1kes', 'test123'];
export const SPOON = {
  id: 'spoon', name: 'Spoon', type: 'melee', slot: 'melee', speed: TOP_SPEED, scopedSpeed: TOP_SPEED, deploy: 0.5,
  stand: 0, move: 0, air: 0, fire: 0, recover: 0.3, alt: 'stab', reward: 1500, armorPen: 0.85,
  slash: { damage: 40, quick: 25, back: 90, range: 48 * U, miss: 0.4, hit: 0.5 },
  stab: { damage: 65, quick: 65, back: 180, range: 32 * U, miss: 1.0, hit: 1.0 },
};
export function hasSpoon(name) { return SPOON_OWNERS.includes(String(name || '').trim().toLowerCase()); }

// Anything you can hold: a gun, the bomb or the spoon
export function itemDef(id) { return WEAPONS[id] || (id === 'c4' ? BOMB_ITEM : id === 'spoon' ? SPOON : null); }
export function itemName(id) {
  if (id === 'bomb') return 'bomb';
  const d = itemDef(id);
  return d ? d.name : String(id);
}

// Buy menu order (also keyboard order inside each group)
export const WEAPON_LIST = ['glock', 'usp', 'tec9', 'deagle', 'mac10', 'mp9', 'mag7', 'xm1014', 'galil', 'ak47', 'm4a4', 'm4a1s', 'ssg08', 'awp'];
export const BUY_GROUPS = [
  { name: 'Pistols', ids: ['glock', 'usp', 'tec9', 'deagle'] },
  { name: 'SMGs & shotguns', ids: ['mac10', 'mp9', 'mag7', 'xm1014'] },
  { name: 'Rifles', ids: ['galil', 'ak47', 'm4a4', 'm4a1s'] },
  { name: 'Snipers', ids: ['ssg08', 'awp'] },
];
export const STARTER_PISTOL = { atk: 'glock', def: 'usp' };

export const EQUIPMENT = {
  vest: { name: 'Kevlar vest', price: 650, team: 'both', blurb: 'Protects chest, stomach and arms.' },
  vesthelm: { name: 'Kevlar + helmet', price: 1000, team: 'both', blurb: 'Also protects your head.' },
  helmet: { name: 'Helmet', price: 350, team: 'both', blurb: 'Needs a full (100) vest.' },
  kit: { name: 'Defuse kit', price: 400, team: 'def', blurb: 'Defuse in 5 s instead of 10 s.' },
};

export const MONEY = {
  start: 800, max: 16000,
  win: { elim: 3250, time: 3250, bomb: 3500, defuse: 3500 },
  lossLadder: [1400, 1900, 2400, 2900, 3400],
  plantTeamBonus: 600, plantBonus: 300, defuseBonus: 300,
  teamkill: -300,
  // small extras for nearly everything you do in a round (owner's request: "money from pretty much everything")
  extra: {
    headshot: 100,     // a kill with a headshot
    firstKill: 200,    // the round's first kill
    assist: 150,       // 40+ damage to someone a teammate then killed
    carrier: 200,      // killed the bomb carrier
    defuser: 300,      // killed someone defusing the bomb
    ace: 400,          // killed every enemy in the round yourself
    perDamage: 1,      // $ per point of damage dealt to enemies (paid at the round's end)
    survive: 200,      // alive at the round's end
    clutch: 300,       // won the round as the last one standing on your team
    mvp: 250,          // most damage on the winning team
  },
};

export function canTeamBuy(w, team) { return w.team === 'both' || w.team === team; }

// Running speed in metres per second for the gun in hand
export function runSpeed(w, scoped) { return (scoped ? w.scopedSpeed : w.speed) * U; }

// How much shoot-through cover (in metres) a bullet can cross
export function penMetres(w) { return w.pen * 1.2; }

// ---------- damage ----------
export const HITGROUP_MULT = { chest: 1, arms: 1, stomach: 1.25, legs: 0.75 };
export const HITGROUPS = ['head', 'chest', 'stomach', 'arms', 'legs'];

// Damage before armour: base × hitgroup × rangeMod ^ (distance / 500 units)
export function rawDamage(w, part, distMetres) {
  const mult = part === 'head' ? w.head : (HITGROUP_MULT[part] || 1);
  return w.damage * mult * Math.pow(w.rangeMod, distMetres / U / 500);
}

export function isArmored(part, armor, helmet) {
  if (armor <= 0 || part === 'legs') return false;
  return part !== 'head' || !!helmet;
}

// Split damage between health and armour. Returns { hp, armor } lost.
export function applyArmor(dmg, part, armor, helmet, armorPen) {
  if (!isArmored(part, armor, helmet)) return { hp: dmg, armor: 0 };
  let hp = dmg * armorPen;
  let ar = (dmg - hp) * 0.5;
  if (ar > armor) { hp = dmg - armor * 2; ar = armor; }
  return { hp, armor: ar };
}

// ---------- recoil ----------
// Hand-shaped spray patterns (`spray` in a gun's entry): where each bullet goes, counted from the first,
// as [right, up] in milliradians (1/1000 of a radian, about 1 cm at 10 m). Our own tables, shaped like the
// usual rifle sprays: the AK-47 climbs hard for ~10 bullets, pulls left, then right; the M4s climb less and
// drift gently; SMGs stay small and jittery. A table shorter than the magazine holds its last spot.
function sprayTable(w) {
  const out = w.spray.map(([x, y]) => [x / 1000, y / 1000]);
  while (out.length < w.mag) out.push(out[out.length - 1].slice());
  return out.slice(0, Math.max(1, w.mag));
}

// Recoil reset (per gun: `reset` = [wait, rate]): once `wait` seconds have passed since the last bullet, the spray
// comes back down at `rate` bullets a second (faster the further up it is). `idle` = seconds since the last bullet.
export function recoilRecover(w, idx, idle, dt) {
  const [wait, rate] = w.reset;
  if (idx <= 0 || idle <= wait) return idx;
  return Math.max(0, idx - dt * rate * (1 + idx / 2));
}

// Fallback for guns without a `spray` table. Fixed spray pattern: cumulative [yaw, pitch] offsets (radians) for each bullet.
// `pattern` segments: [shots, up per shot, sideways per shot]; `sway`: [amplitude, period, first direction].
function makePattern(w) {
  const out = [[0, 0]];
  let yaw = 0, pitch = 0;
  const segs = w.pattern || [[w.mag, 0.01, 0]];
  let n = 0;
  for (const [shots, up, side] of segs) {
    for (let i = 0; i < shots && out.length < w.mag; i++) { pitch += up; yaw += side; out.push([yaw, pitch]); n++; }
  }
  const [amp, period, dir] = w.sway || [0, 1, 1];
  const centre = yaw;
  for (let i = 0; out.length < w.mag; i++) {
    pitch += 0.0025 * Math.max(0, 1 - i / 12);
    yaw = centre + dir * amp * Math.sin((i + 1) / period * Math.PI * 2 * 0.5) + dir * amp * 0.25 * Math.sin((i + 1) / period * Math.PI * 3);
    out.push([yaw, pitch]);
  }
  return out;
}

// Interpolated pattern offset for a (fractional) bullet index
export function patternAt(w, idx) {
  const p = w.recoilPattern;
  if (!p || idx <= 0) return [0, 0];
  const i = Math.min(p.length - 1, Math.floor(idx));
  const j = Math.min(p.length - 1, i + 1);
  const k = idx - Math.floor(idx);
  return [p[i][0] + (p[j][0] - p[i][0]) * k, p[i][1] + (p[j][1] - p[i][1]) * k];
}

// ---------- buy-menu silhouettes (120×40 viewBox, original drawings) ----------
export const WEAPON_ICONS = {
  glock: '<path d="M30 12h56v8H70l-3 4h-6l-4 15H45l4-15h-8l-2-4h-9z"/><path d="M58 22h6v6h-6z" opacity=".6"/>',
  usp: '<path d="M14 14h20v-2h56v8H72l-3 4h-7l-4 15H46l4-15h-8l-2-4H34v-2H14z"/>',
  tec9: '<path d="M20 15h66v7H64l-3 5h-6v11h-8V27h-6l-3 5h-6l3-10H20z"/><path d="M50 27h6v12h-6z"/>',
  deagle: '<path d="M22 10h68v11H72l-4 4h-7l-5 15H42l5-15h-7l-3-4H22z"/><path d="M30 13h52v2H30z" opacity=".5"/>',
  mac10: '<path d="M34 14h52v9H72v15h-9V23h-9l-3 6h-7l2-6H34zM86 16h14v4H86z"/>',
  mp9: '<path d="M22 14h66v8h-8l-3 4h-6v12h-8V26h-9l-3 7h-7l3-11H22zM88 16h16v4H88z"/><path d="M6 15h16v3H6z"/>',
  mag7: '<path d="M8 14h86v8H76v5H62l-3 10h-9l3-10H40v-5H8z"/><path d="M60 22h10v12H60z"/><path d="M94 16h20v4H94z"/>',
  xm1014: '<path d="M4 17h38l6-3h72v7H50v5H40l-8 10H18l8-10H4z"/><path d="M56 21h40v4H56z"/>',
  galil: '<path d="M4 16h20v-2h70v7h20v3H94v3H72l-2 4h-7l-4 8h-8l4-12H42l-6 10H24l6-12H4z"/>',
  ak47: '<path d="M2 18h32l4-4h58v6h20v3H96v3H72l2 4-6 9h-8l4-9-2-4H46l-6 10H26l6-12H2z"/><path d="M42 12h14v2H42z"/>',
  m4a4: '<path d="M2 16h36v-3h6v-4h22v4h26v6h18v3H98v4H70v8h-8v-8H48l-6 10H28l6-12H2z"/>',
  m4a1s: '<path d="M2 16h36v-3h6v-4h22v4h22v6h30v4H88v3H70v8h-8v-8H48l-6 10H28l6-12H2z"/>',
  ssg08: '<path d="M4 20h44v-4h70v4H62v4H46l-6 10h-8l4-10H26l-6 10H10l4-10H4z"/><rect x="40" y="8" width="26" height="6" rx="3"/>',
  awp: '<path d="M2 20h46v-4h70v5H64v5H46l-6 9h-9l4-9H24l-8 10H6l6-11H2z"/><rect x="38" y="6" width="30" height="8" rx="4"/>',
  spoon: '<ellipse cx="94" cy="20" rx="20" ry="12"/><path d="M12 15.5h46l18 2v5l-18 2H12a4.5 4.5 0 0 1 0-9z"/>',
};
