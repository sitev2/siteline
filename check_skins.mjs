// node check_skins.mjs — the gun-skin catalogue in skins.js and its copy in supabase.sql must match:
// the same rarities and weights, cases and prices, skins (gun, name, rarity) and what each case holds. Also checks every
// skin is on a real gun, paints only real skin slots, and each case's odds add up to 100 %. Exit code 1 if anything fails.
import { readFileSync } from 'node:fs';
import { RARITIES, SKINS, CASES, SKIN_GUNS, CASE_PRICE, caseOdds, fakeRoll, TRADE_UP, nextRarity, tradeUpOdds } from './skins.js';
import { WEAPONS } from './weapons.js';

const SLOTS = ['body', 'furniture', 'mag', 'metal', 'detail', 'optic', 'suppressor', 'rubber'];   // models.js GUN_SKIN_SLOTS
let fails = 0;
const ok = (cond, what) => { if (!cond) { fails++; console.log('FAIL', what); } };

const sql = readFileSync(new URL('./supabase.sql', import.meta.url), 'utf8');
const part = sql.slice(sql.indexOf('-- ---------- gun skins and cases ----------'));
const block = (start) => { const i = part.indexOf(start); return i < 0 ? '' : part.slice(i, part.indexOf(';', i)); };
const tuples = (text) => [...text.matchAll(/\(([^()]*)\)/g)].map(m => m[1].split(',').map(v => v.trim().replace(/^'(.*)'$/, '$1')));

const rar = tuples(block('insert into public.skin_rarities')).filter(t => t.length === 3 && t[0] !== 'id');
ok(rar.length === RARITIES.length, `rarities: ${rar.length} in supabase.sql, ${RARITIES.length} in skins.js`);
RARITIES.forEach((r, i) => ok(rar[i] && rar[i][0] === r.id && +rar[i][1] === i && +rar[i][2] === r.weight, `rarity ${r.id} (rank ${i}, weight ${r.weight})`));

const cases = tuples(block('insert into public.skin_cases')).filter(t => t.length === 4 && t[0] !== 'id');
ok(cases.length === Object.keys(CASES).length, `cases: ${cases.length} in supabase.sql, ${Object.keys(CASES).length} in skins.js`);
for (const [id, c] of Object.entries(CASES)) {
  const t = cases.find(x => x[0] === id);
  ok(t && t[1] === c.name && +t[2] === c.price, `case ${id}: name / price`);
  ok(c.price === CASE_PRICE, `case ${id} costs ${c.price} (should be ${CASE_PRICE})`);
}
ok(block('update public.skin_cases set active = false').includes(Object.keys(CASES).map(k => `'${k}'`).join(', ')), 'the cases kept active');

const cat = tuples(block('insert into public.skin_catalog')).filter(t => t.length === 5 && t[0] !== 'id');
ok(cat.length === Object.keys(SKINS).length, `skins: ${cat.length} in supabase.sql, ${Object.keys(SKINS).length} in skins.js`);
for (const [id, s] of Object.entries(SKINS)) {
  const t = cat.find(x => x[0] === id);
  ok(t && t[1] === s.gun && t[2] === s.name && t[3] === s.rarity, `skin ${id}: gun / name / rarity`);
  ok(SKIN_GUNS.includes(s.gun) && WEAPONS[s.gun], `skin ${id} is on a real gun (${s.gun})`);
  ok(RARITIES.some(r => r.id === s.rarity), `skin ${id} has a real rarity`);
  for (const [slot, v] of Object.entries(s.look || {})) {
    ok(SLOTS.includes(slot), `skin ${id} paints a real slot (${slot})`);
    const col = typeof v === 'string' ? v : v.color;
    ok(!col || /^#[0-9a-f]{6}$/i.test(col), `skin ${id} ${slot} colour ${col}`);
  }
}
const active = block('update public.skin_catalog set active = false');
for (const id of Object.keys(SKINS)) ok(active.includes(`'${id}'`), `skin ${id} kept active`);

const want = tuples(part.slice(part.indexOf('with want (case_id, skin_id) as (values'), part.indexOf('with want (case_id, skin_id) as (values') + 4000).split(')\n')[0] + ')')
  .filter(t => t.length === 2 && CASES[t[0]]);
const pairs = new Set(want.map(t => t.join('/')));
let n = 0;
for (const [id, c] of Object.entries(CASES)) for (const s of c.skins) { n++; ok(pairs.has(`${id}/${s}`), `case ${id} holds ${s} in supabase.sql`); ok(SKINS[s], `case ${id}: ${s} is a skin`); }
ok(pairs.size === n, `case contents: ${pairs.size} pairs in supabase.sql, ${n} in skins.js`);

for (const id of Object.keys(CASES)) {
  const odds = caseOdds(id), total = odds.reduce((a, t) => a + t.chance, 0);
  ok(Math.abs(total - 1) < 1e-9, `case ${id} odds add up to 100 % (${(total * 100).toFixed(3)} %)`);
  for (let i = 0; i < 200; i++) ok(CASES[id].skins.includes(fakeRoll(id)), `case ${id}: the reel only shows its own skins`);
}

// the payout in report_match: 25 to 100 cents, and it keeps the old caps
const rm = sql.slice(sql.indexOf('create or replace function public.report_match'), sql.indexOf('$$;', sql.indexOf('create or replace function public.report_match')));
ok(/greatest\(25, least\(bonus, 100\)\)/.test(rm), 'report_match pays 25 to 100 cents');
ok(/interval '2 minutes'/.test(rm), 'report_match keeps the 2-minute limit');
ok(!/random\(\)/.test(rm), 'report_match pays by performance, not at random');

// the daily stock: 3 cases a day, the same for everyone, and only those can be bought
const fnBody = (name) => { const a = sql.indexOf(`create or replace function public.${name}(`); return a < 0 ? '' : sql.slice(a, sql.indexOf('end $$;', a)); };
ok(/limit 3/.test(sql.slice(sql.indexOf('function public.case_stock_ids'), sql.indexOf('function public.case_stock()'))), 'case_stock_ids picks 3 cases');
ok(/case_stock_ids\(\(now\(\) at time zone 'utc'\)::date\)/.test(fnBody('buy_case')), 'buy_case only sells today\'s cases');
ok(/case_stock_ids\(\(now\(\) at time zone 'utc'\)::date\)/.test(fnBody('open_case')), 'open_case only buys today\'s cases');
const tradeSql = sql.slice(sql.indexOf('-- ---------- trading skins and cases'), sql.indexOf('-- ---------- games of chance'));
ok(tradeSql.length > 100 && !/update public\.profiles|balance_cents\s*=/.test(tradeSql), 'trading never changes a balance');
// the rare weekly case(s): the same in both, never in the daily rotation
const wk = (sql.match(/set weekly = case id ([^;]*) end;/) || [, ''])[1];
const wkSql = Object.fromEntries([...wk.matchAll(/when '([a-z0-9_]+)' then (\d+)/g)].map(m => [m[1], +m[2]]));
const wkJs = Object.fromEntries(Object.entries(CASES).filter(([, c]) => c.weekly).map(([id, c]) => [id, c.weekly]));
ok(JSON.stringify(wkSql) === JSON.stringify(wkJs) && Object.keys(wkJs).length >= 1, `weekly cases: ${JSON.stringify(wkSql)} in supabase.sql, ${JSON.stringify(wkJs)} in skins.js`);
ok(/active and weekly is null/.test(fnBody('case_stock_ids') || sql.slice(sql.indexOf('function public.case_stock_ids'), sql.indexOf('function public.case_stock()'))), 'weekly cases stay out of the daily 3');
ok(/returning n into sold/.test(fnBody('buy_case')), 'buy_case takes the weekly stock in one step');
// gambling: every game in the database, limits there, never callable by guests, the house keeps ~5 %
{
  const g = sql.slice(sql.indexOf('-- ---------- games of chance'));
  for (const f of ['gamble_coin', 'gamble_dice', 'duel_create', 'duel_cancel', 'duel_accept', 'duel_list'])
    ok(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon;`).test(sql) && !new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to [^;]*anon`).test(sql), `${f}: logged-in players only`);
  for (const f of ['gamble_take', 'duel_expire']) ok(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon, authenticated;`).test(sql), `${f}: no direct access`);
  ok(/select 5 \$\$/.test(fnBody('gamble_min') || g) && /select 500 \$\$/.test(fnBody('gamble_max') || g), 'bets $0.05 to $5.00');
  const take = fnBody('gamble_take') || '';
  ok(/for update/.test(take) && /Not enough balance/.test(take) && /gamble_min\(\)/.test(take) && /gamble_max\(\)/.test(take), 'gamble_take: locks, checks the limits and the balance');
  ok(/p_bet \* 19 \/ 10/.test(fnBody('gamble_coin') || ''), 'coin flip pays 1.9x (95 % back)');
  ok(/p_bet \* 95 \/ p_chance/.test(fnBody('gamble_dice') || ''), 'dice pays 95 / chance (95 % back)');
  ok(/d\.bet \* 2/.test(fnBody('duel_accept') || '') && /order by id for update/.test(fnBody('duel_accept') || ''), 'duel: winner gets both bets, both players locked in order');
  ok(!/balance_cents\s*=\s*\d/.test(g), 'gambling never sets a balance to a fixed number');
  let rtp = 0; for (let c = 5; c <= 90; c++) rtp = Math.max(rtp, (c / 100) * Math.floor(100 * 95 / c) / 100);
  ok(rtp <= 0.95 + 1e-9, `dice never pays back more than 95 % (worst ${rtp.toFixed(4)})`);
}
// v10.5: Roulette, Rocket, Slots — logged-in only, the database rolls, the house keeps about 5 %
{
  for (const f of ['gamble_roulette', 'gamble_rocket', 'gamble_slots'])
    ok(new RegExp(`revoke all on function public\\.${f}\\([^)]*\\) from public, anon;`).test(sql) && !new RegExp(`grant execute on function public\\.${f}\\([^)]*\\) to [^;]*anon`).test(sql) && /gamble_take\(me, p_bet\)/.test(fnBody(f)), `${f}: logged-in players only, takes the bet through gamble_take`);
  ok(/'roulette', 'rocket', 'slots'/.test(sql), 'gamble_log takes the new games');
  // roulette: 18 of 37 for 1.95x, 1 of 37 for 35x
  ok(/p_bet \* 195 \/ 100/.test(fnBody('gamble_roulette')) && /p_bet \* 35/.test(fnBody('gamble_roulette')) && /skin_rand\(37\)/.test(fnBody('gamble_roulette')), 'roulette pays 1.95x / 35x on 37 numbers');
  ok(18 / 37 * 1.95 <= 0.95 && 35 / 37 <= 0.95, `roulette pays back ${(18 / 37 * 195).toFixed(1)} % / ${(35 / 37 * 100).toFixed(1)} %`);
  // rocket: the exact chance the crash point reaches each target, from the database's own sum
  const rk = fnBody('gamble_rocket');
  ok(/95000000 \/ \(public\.skin_rand\(1000000\) \+ 1\)/.test(rk) && /p_target < 110 or p_target > 5000/.test(rk), 'rocket: crash point rolled in the database, targets 1.10x to 50x');
  let worst = 0;
  for (let t = 110; t <= 5000; t += 7) { let n = 0; for (let u = 1; u <= 1000000; u++) { if (Math.min(1000000, Math.floor(95000000 / u)) >= t) n++; else break; } worst = Math.max(worst, n / 1e6 * t / 100); }
  ok(worst <= 0.95 + 1e-9, `rocket never pays back more than 95 % (worst ${(worst * 100).toFixed(2)} %)`);
  // slots: every one of the 20³ outcomes, with the database's weights and table
  const sl = fnBody('gamble_slots') + fnBody('slot_reel');
  ok(/array\[5, 10, 30, 80, 250\]/.test(sl) && /array\[1, 2, 4\]/.test(sl) && /r < 8 then 0 when r < 14 then 1 when r < 17 then 2 when r < 19 then 3 else 4/.test(sl), 'slots: the table and reel weights');
  const W = [8, 6, 3, 2, 1]; let back = 0;
  for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) for (let c = 0; c < 5; c++) {
    const p = W[a] * W[b] * W[c] / 8000;
    let m = 0;
    if (a === b && b === c) m = [5, 10, 30, 80, 250][a];
    else { const two = a === b || a === c ? a : b === c ? b : -1; if (two >= 2) m = [1, 2, 4][two - 2]; }
    back += p * m;
  }
  ok(back <= 0.95 && back > 0.9, `slots pay back ${(back * 100).toFixed(1)} %`);
}
// v10.5: trade-ups — 10 of one rarity for 1 of the next, in the database, logged-in only
{
  const tu = fnBody('trade_up');
  ok(/revoke all on function public\.trade_up\(bigint\[\]\) from public, anon;/.test(sql) && /grant execute on function public\.trade_up\(bigint\[\]\) to authenticated;/.test(sql), 'trade_up: logged-in players only');
  ok(/<> 10 then raise/.test(tu) && TRADE_UP === 10, 'trade_up takes exactly 10 (and skins.js says 10)');
  ok(/i\.user_id = me/.test(tu) && /lo <> hi/.test(tu) && /for update/.test(tu), 'trade_up: own skins only, one rarity, the profile locked');
  ok(/delete from public\.skin_items where id = any\(ids\) and user_id = me/.test(tu) && !/balance_cents/.test(tu), 'trade_up uses the 10 up and never touches the balance');
  ok(/'tradeup'\)/.test(sql.slice(sql.indexOf('skin_log_kind_check check'))), 'skin_log takes trade-ups');
  ok(nextRarity('common') === 'uncommon' && nextRarity('legendary') === 'mythic' && nextRarity('mythic') === null, 'skins.js: the rarity ladder');
  for (const r of RARITIES.slice(0, -1).map(x => x.id)) {
    const ten = Object.keys(SKINS).filter(id => SKINS[id].rarity === r).slice(0, 10);
    while (ten.length < 10) ten.push(ten[0]);
    const o = tradeUpOdds(ten), tot = o.reduce((a, x) => a + x.chance, 0);
    ok(o.length && Math.abs(tot - 1) < 1e-9 && o.every(x => SKINS[x.skin].rarity === nextRarity(r)), `trade-up odds from ${r}: all ${nextRarity(r)}, add up to 100 %`);
  }
}
// v10.5: money for every mode (earn_play): 25 to 75 cents, its own 2-minute limit, no stats
{
  const ep = fnBody('earn_play');
  ok(/greatest\(25, least\(bonus, 75\)\)/.test(ep) && /interval '2 minutes'/.test(ep) && /last_earn = now\(\)/.test(ep), 'earn_play pays 25 to 75 cents, once every 2 minutes');
  ok(!/kills|matches_played|weapon_kills|last_report =/.test(ep), 'earn_play never changes stats');
  ok(/revoke all on function public\.earn_play\(text, boolean, integer\) from public, anon;/.test(sql), 'earn_play: logged-in players only');
}
console.log(fails ? `\n${fails} check(s) failed` : `skins: ${Object.keys(SKINS).length} skins in ${Object.keys(CASES).length} cases, skins.js and supabase.sql match`);
process.exit(fails ? 1 : 0);
