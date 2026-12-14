// Balance check for every gun (owner's request, v9.3): shots and time to kill at 10 m and 30 m,
// body (chest) and head, with no armour and with Kevlar + helmet, worked out with the REAL damage code
// in weapons.js (rawDamage + applyArmor, applied hit by hit like server.js does).
//   node check_weapons.mjs           the tables + the musts (exit code 1 if a must fails)
//   node check_weapons.mjs --plain   the kill table only, as plain text (for pull requests)
//
// Shotguns: every pellet's spread is a disc of the gun's standing spread (game.js fireOnce), so only some
// pellets land on a body far away. The table counts the expected pellets on a body (chest, stomach and arms: about a 0.28 m circle) or a
// head (0.1 m) at that distance, at least one.
import { WEAPONS, WEAPON_LIST, rawDamage, applyArmor, runSpeed, ACCURATE_SPEED, MONEY, TAGGING, tagAmount } from './weapons.js';

const plain = process.argv.includes('--plain');
const DISTS = [10, 30];
const HP = 100, ARMOR = 100;
const TORSO_R = 0.28, HEAD_R = 0.1;

function pelletsOn(w, dist, part) {
  if (w.pellets <= 1) return 1;
  const cone = Math.max(1e-6, dist * w.stand);
  const r = part === 'head' ? HEAD_R : TORSO_R;
  return Math.max(1, Math.min(w.pellets, Math.round(w.pellets * Math.min(1, (r / cone) ** 2))));
}

// shots to kill one target: hits applied one by one, armour wearing down as the server does it
export function shotsToKill(w, dist, part, armored) {
  let hp = HP, armor = armored ? ARMOR : 0;
  const n = pelletsOn(w, dist, part);
  for (let shot = 1; shot <= 60; shot++) {
    for (let i = 0; i < n; i++) {
      const s = applyArmor(rawDamage(w, part, dist), part, armor, armored, w.armorPen);
      hp -= s.hp; armor = Math.max(0, armor - s.armor);
    }
    if (hp <= 0.5) return shot;        // the server rounds damage; under half a point left counts as dead
  }
  return Infinity;
}

const ttk = (w, n) => (n === Infinity ? Infinity : (n - 1) * w.interval);
const fmtT = t => (t === Infinity ? '  -  ' : t === 0 ? ' 0   ' : t.toFixed(2).padStart(5));
const pad = (s, n) => String(s).padEnd(n);

const rows = [];
for (const id of WEAPON_LIST) {
  const w = WEAPONS[id];
  const row = { id, name: w.name, w, cells: [] };
  for (const d of DISTS) for (const part of ['chest', 'head']) for (const arm of [false, true]) {
    const n = shotsToKill(w, d, part, arm);
    row.cells.push({ d, part, arm, n, t: ttk(w, n) });
  }
  rows.push(row);
}

// ---- the kill table ----
const head1 = '                    |            10 m                     |            30 m';
const head2 = 'gun          price |  body    body+A   head    head+H    |  body    body+A   head    head+H';
console.log(plain ? 'Shots to kill (time to kill in seconds), 100 hp. +A = Kevlar, +H = Kevlar + helmet.' : '\n== Shots to kill (time to kill, s) — 100 hp; +A = Kevlar 100, +H = Kevlar + helmet ==');
console.log(head1); console.log(head2);
for (const r of rows) {
  const cell = c => `${String(c.n === Infinity ? '-' : c.n).padStart(2)} ${fmtT(c.t)}`;
  const at = d => {
    const c = r.cells.filter(x => x.d === d);
    const get = (part, arm) => c.find(x => x.part === part && x.arm === arm);
    return [get('chest', false), get('chest', true), get('head', false), get('head', true)].map(cell).join(' ');
  };
  console.log(`${pad(r.name, 12)} ${String(r.w.price).padStart(5)} | ${at(10)} | ${at(30)}`);
}
if (plain) process.exit(0);

// ---- damage per hit + economy ----
console.log('\n== Damage per hit (one bullet / pellet) and money ==');
console.log('gun          dmg  head x  pen%  keep/500u  rpm   10m chest  30m chest  30m head+H  price  kill $  kills to pay back');
for (const { w } of rows) {
  const c10 = rawDamage(w, 'chest', 10), c30 = rawDamage(w, 'chest', 30);
  const h30 = applyArmor(rawDamage(w, 'head', 30), 'head', ARMOR, true, w.armorPen).hp;
  console.log(`${pad(w.name, 12)} ${String(w.damage).padStart(3)}  ${w.head.toFixed(2).padStart(5)}  ${(w.armorPen * 100).toFixed(1).padStart(5)}  ${w.rangeMod.toFixed(3).padStart(8)}  ${String(w.rpm).padStart(4)}  ${c10.toFixed(1).padStart(9)}  ${c30.toFixed(1).padStart(9)}  ${h30.toFixed(1).padStart(10)}  ${String(w.price).padStart(5)}  ${String(w.reward).padStart(6)}  ${(w.price / w.reward).toFixed(1).padStart(6)}`);
}

// ---- movement accuracy ----
console.log(`\n== Movement accuracy (spread circle radius at 10 m, cm) — accurate below ${Math.round(ACCURATE_SPEED * 100)} % of top speed ==`);
console.log('gun          top m/s  accurate below  standing  running  in the air');
for (const { w } of rows) {
  const top = runSpeed(w, false);
  const still = (w.type === 'sniper' ? w.scoped : w.stand) * 1000;
  console.log(`${pad(w.name, 12)} ${top.toFixed(2).padStart(7)}  ${(top * ACCURATE_SPEED).toFixed(2).padStart(10)} m/s  ${still.toFixed(1).padStart(8)}  ${((w.stand + w.move) * 1000).toFixed(0).padStart(7)}  ${String(((w.type === 'sniper' ? w.scoped : w.stand) + w.air) * 1000 | 0).padStart(9)}`);
}
console.log('(snipers: standing and in the air are scoped; running is unscoped)');
console.log(`\n== Tagging: a hit slows you by up to ${TAGGING.slow * 100} %, gone after ${TAGGING.time} s ==`);
for (const [what, dmg] of [['Glock body through Kevlar', applyArmor(rawDamage(WEAPONS.glock, 'chest', 10), 'chest', 100, true, WEAPONS.glock.armorPen).hp],
  ['MP9 body, no armour', rawDamage(WEAPONS.mp9, 'chest', 10)], ['AK-47 body through Kevlar', applyArmor(rawDamage(WEAPONS.ak47, 'chest', 10), 'chest', 100, true, WEAPONS.ak47.armorPen).hp],
  ['AK-47 body, no armour', rawDamage(WEAPONS.ak47, 'chest', 10)], ['SSG 08 body through Kevlar', applyArmor(rawDamage(WEAPONS.ssg08, 'chest', 10), 'chest', 100, true, WEAPONS.ssg08.armorPen).hp]]) {
  console.log(`${pad(what, 28)} ${dmg.toFixed(0).padStart(3)} damage -> ${(tagAmount(dmg) * TAGGING.slow * 100).toFixed(0).padStart(2)} % slower`);
}

// ---- the musts ----
const fails = [];
let passed = 0;
const must = (ok, text) => { if (ok) passed++; else { console.log(`FAIL ${text}`); fails.push(text); } };
console.log('\n== Musts ==');
for (const d of [5, 10, 20, 30, 40]) {
  must(shotsToKill(WEAPONS.ak47, d, 'head', true) === 1, `AK-47 one headshot through a helmet at ${d} m`);
  must(shotsToKill(WEAPONS.deagle, d, 'head', true) === 1, `Desert Eagle one headshot through a helmet at ${d} m`);
  must(shotsToKill(WEAPONS.awp, d, 'chest', true) === 1, `AWP one body shot through Kevlar at ${d} m`);
  must(shotsToKill(WEAPONS.awp, d, 'stomach', true) === 1, `AWP one stomach shot through Kevlar at ${d} m`);
  must(shotsToKill(WEAPONS.awp, d, 'legs', false) > 1, `AWP leg shot does not kill at ${d} m`);
  must(shotsToKill(WEAPONS.ssg08, d, 'head', true) === 1, `SSG 08 one headshot through a helmet at ${d} m`);
  must(shotsToKill(WEAPONS.ssg08, d, 'chest', false) > 1, `SSG 08 body shot does not kill at ${d} m`);
}
for (const id of ['m4a4', 'm4a1s', 'galil', 'glock', 'usp', 'tec9', 'mac10', 'mp9']) {
  must(shotsToKill(WEAPONS[id], 10, 'head', true) > 1, `${WEAPONS[id].name} can't one-tap a helmet at 10 m (only the AK-47 / Deagle / snipers)`);
}
for (const id of ['usp', 'glock']) must(shotsToKill(WEAPONS[id], 10, 'head', false) === 1, `${WEAPONS[id].name} one-taps a bare head at 10 m`);
const ak = shotsToKill(WEAPONS.ak47, 10, 'chest', true), m4 = shotsToKill(WEAPONS.m4a4, 10, 'chest', true);
must(ak <= m4, 'AK-47 kills armoured bodies at least as fast (in shots) as the M4A4');
for (const { w } of rows) {
  must(w.price > 0 && w.reward > 0 && w.price <= MONEY.max, `${w.name}: price $${w.price}, kill reward $${w.reward}`);
  must(shotsToKill(w, 10, 'chest', true) < Infinity, `${w.name} can kill an armoured player at 10 m`);
}
if (fails.length) { console.log(`\n${fails.length} must(s) failed`); process.exit(1); }
console.log(`All ${passed} musts hold (AK-47 / Deagle one-tap helmets, AWP one body shot, SSG 08 headshots, nothing else one-taps a helmet, prices).`);
