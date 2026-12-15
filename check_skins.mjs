// node check_skins.mjs — the gun-skin catalogue in skins.js and its copy in supabase.sql must match:
// the same rarities and weights, cases and prices, skins (gun, name, rarity) and what each case holds. Also checks every
// skin is on a real gun, paints only real skin slots, and each case's odds add up to 100 %. Exit code 1 if anything fails.
import { readFileSync } from 'node:fs';
import { RARITIES, SKINS, CASES, SKIN_GUNS, CASE_PRICE, caseOdds, fakeRoll } from './skins.js';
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
console.log(fails ? `\n${fails} check(s) failed` : `skins: ${Object.keys(SKINS).length} skins in ${Object.keys(CASES).length} cases, skins.js and supabase.sql match`);
process.exit(fails ? 1 : 0);
