// supabase.sql on a real database (Postgres, started here in a temporary folder and thrown away again):
//   node check_sql.mjs [-v]
//  1. the whole file runs, and runs a second time over an existing game (the owner pastes it again after updates)
//  2. what a guest / a logged-in player may touch: no table except their own profile, no inside function
//  3. Ranked 2v2: every rule of ranked_start / ranked_end / ranked_leave with pretend players
// Needs the Postgres programs (GitHub's machines have them). Without them it says so and stops: that counts as a
// failure on GitHub, not on a computer that simply hasn't got them.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, existsSync, rmSync, readFileSync, chmodSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const V = process.argv.includes('-v');
const base = '/usr/lib/postgresql', ver = existsSync(base) ? readdirSync(base).filter(v => existsSync(join(base, v, 'bin/initdb'))).sort((a, b) => b - a)[0] : null;
if (!ver) { console.log('Postgres is not installed here, so supabase.sql was not checked.'); process.exit(process.env.CI ? 1 : 0); }
const bin = p => join(base, ver, 'bin', p);
let bad = 0, n = 0;
const ok = (c, t) => { n++; if (!c) { bad++; console.log('  FAIL', t); } else if (V) console.log('  ok', t); };

const dir = mkdtempSync(join(tmpdir(), 'siteline-sql-')), data = join(dir, 'data'), port = '5433';
const root = process.getuid && process.getuid() === 0;      // (Postgres refuses to run as root)
if (root) { chmodSync(dir, 0o777); }
const run = (cmd, args, opt = {}) => { const a = root ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]] : [cmd, args]; return spawnSync(a[0], a[1], { encoding: 'utf8', cwd: dir, maxBuffer: 1 << 26, ...opt }); };
const must = (r, what) => { if (r.status !== 0) { console.log(what, r.stderr || r.error); stop(); process.exit(1); } };
function stop() { if (existsSync(join(data, 'postmaster.pid'))) run(bin('pg_ctl'), ['-D', data, '-m', 'immediate', '-w', 'stop']); rmSync(dir, { recursive: true, force: true }); }
process.on('SIGINT', () => { stop(); process.exit(1); });

must(run(bin('initdb'), ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-sync', '-E', 'UTF8']), 'initdb:');
must(run(bin('pg_ctl'), ['-D', data, '-w', '-l', join(dir, 'log'), '-o', `-c listen_addresses='' -c port=${port} -k ${dir} -c fsync=off -c full_page_writes=off`, 'start']), 'start:');
const psql = (sql, args = []) => spawnSync('psql', ['-h', dir, '-p', port, '-U', 'postgres', '-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', ...args], { input: sql, encoding: 'utf8', maxBuffer: 1 << 26 });

try {
  // ---- what Supabase brings along: the roles, the accounts table, who is asking ----
  let r = psql(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth; create schema extensions; grant usage on schema public, auth, extensions to anon, authenticated, service_role;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, encrypted_password text, raw_user_meta_data jsonb, email_confirmed_at timestamptz, updated_at timestamptz, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant execute on function auth.uid() to anon, authenticated, service_role;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;`);
  ok(r.status === 0, `the pretend Supabase is ready ${r.stderr}`);
  const file = readFileSync(new URL('./supabase.sql', import.meta.url), 'utf8');
  r = psql(file); ok(r.status === 0, `supabase.sql runs on an empty project: ${r.stderr.split('\n').filter(l => /ERROR/.test(l)).join(' ')}`);

  const NAMES = ['Ann', 'Ben', 'Cat', 'Dan', 'Eve', 'test123'], U = {};
  for (const name of NAMES) U[name] = psql(`insert into auth.users (email, raw_user_meta_data) values ('${name}@x', '{"username":"${name}"}') returning id;`).stdout.trim();
  // as a player (or a guest): the answer, or { err }
  const as = (who, sql) => {
    const q = psql(`select set_config('request.jwt.claim.sub', '${who ? U[who] : ''}', false) \\g /dev/null\nset role ${who ? 'authenticated' : 'anon'};\n${sql}`);
    if (q.status !== 0) return { err: q.stderr.replace(/^.*?ERROR:\s*/s, '').split('\n')[0] };
    const t = q.stdout.trim(); try { return JSON.parse(t); } catch { return t; }
  };
  const boss = sql => psql(sql).stdout.trim();
  const profile0 = as('Ann', `select report_match('wingman', true, 12, 5, 4, 1500, 9, '{"ak47":12}');`);
  ok(profile0.bonus_cents >= 25 && profile0.bonus_cents <= 100, `a 2v2 match pays (${JSON.stringify(profile0)})`);
  r = psql(file); ok(r.status === 0, `supabase.sql runs again over a game with players: ${r.stderr.split('\n').filter(l => /ERROR/.test(l)).join(' ')}`);
  ok(+boss(`select balance_cents from public.profiles where username = 'Ann'`) === profile0.bonus_cents, 'and keeps what the players had');

  // ---- who may touch what ----
  const open = boss(`select string_agg(c.relname, ' ') from pg_class c join pg_namespace s on s.oid = c.relnamespace where s.nspname = 'public' and c.relkind = 'r'
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete') or has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') or not c.relrowsecurity) and c.relname <> 'profiles'`);
  ok(open === '', `no table can be reached from outside (${open || 'none'})`);
  ok(!boss(`select has_table_privilege('anon', 'public.profiles', 'select,insert,update,delete')`).includes('t') || as(null, 'select count(*) from public.profiles;') === 0, 'a guest sees no profiles');
  ok(as('Ben', 'select count(*) from public.profiles;') === 1, 'a player sees only their own profile');
  ok(!!as('Ben', `update public.profiles set balance_cents = 99999;`).err, "a player can't write their balance");
  for (const f of ['ranked_settle(text)', 'ranked_due(uuid)', 'ranked_line(text, uuid)'])
    ok(boss(`select has_function_privilege('anon', 'public.${f}', 'execute') or has_function_privilege('authenticated', 'public.${f}', 'execute')`) === 'f', `${f} is for the inside only`);
  for (const f of ['ranked_start(text, integer)', 'ranked_end(text, integer, integer, integer, text)', 'ranked_leave(text)', 'ranked_me()'])
    ok(boss(`select has_function_privilege('anon', 'public.${f}', 'execute')::text || has_function_privilege('authenticated', 'public.${f}', 'execute')::text`) === 'falsetrue', `${f}: players only, no guests`);

  // ---- Ranked 2v2 ----
  let seq = 0;
  const code = () => `m${String(++seq).padStart(23, '0')}`;
  const start = (m, who, squad) => as(who, `select ranked_start('${m}', ${squad});`);
  const end = (m, who, w, a, b, why = 'score') => as(who, `select ranked_end('${m}', ${w}, ${a}, ${b}, '${why}');`);
  const leave = (m, who) => as(who, `select ranked_leave('${m}');`);
  const me = who => as(who, 'select ranked_me();');
  const older = (m, mins) => boss(`update public.ranked_matches set started_at = now() - interval '${mins} minutes' where id = '${m}'`);
  const status = m => boss(`select status || coalesce(': ' || why, '') from public.ranked_matches where id = '${m}'`);
  const tomorrow = () => boss(`update public.ranked_matches set done_at = done_at - interval '25 hours', started_at = started_at - interval '25 hours'`);
  const two = (m, mins = 20) => { start(m, 'Ann', 0); start(m, 'Ben', 0); start(m, 'Cat', 1); start(m, 'Dan', 1); older(m, mins); };

  ok(me('Ann').rating === 1000 && me('Ann').played === 0 && me('Ann').last.length === 0, 'everyone starts at 1000');
  ok(as(null, 'select ranked_board();').top.length === 0, 'the board starts empty, a guest may look');
  ok(!!as(null, `select ranked_start('${code()}', 0);`).err, "a guest can't play ranked");
  ok(/bad match/.test(start('x', 'Ann', 0).err) && /bad match/.test(start(code(), 'Ann', 2).err), 'a nonsense code or squad is refused');

  let m = code(); two(m);
  let e = end(m, 'Ann', 0, 9, 4);
  ok(e.status === 'open' && e.delta === null, 'one team reported: it waits for the other');
  ok(me('Ann').waiting === 1 && me('Ann').rating === 1000, 'and nothing has changed yet');
  e = end(m, 'Cat', 0, 9, 4);
  ok(e.status === 'done' && e.delta === -24 && e.rating === 976 && e.played === 1, `the other team agrees: it counts (${JSON.stringify(e)})`);
  e = end(m, 'Ann', 0, 9, 4);
  ok(e.status === 'done' && e.delta === 24 && e.rating === 1024, 'the winner asks again and sees +24');
  ok(me('Ben').rating === 1024 && me('Dan').rating === 976, 'their team mates moved too');
  ok(me('Ben').last[0].won === true && me('Ben').last[0].versus === 'Cat, Dan' && me('Ben').last[0].mine === 9 && me('Dan').last[0].mine === 4, 'the match is in everyone\'s list');
  end(m, 'Dan', 1, 4, 9); end(m, 'Ann', 0, 9, 4);
  ok(me('Dan').rating === 976 && me('Ann').played === 1, 'reporting again or differently afterwards changes nothing');

  m = code(); two(m); end(m, 'Ann', 0, 9, 4); end(m, 'Cat', 1, 4, 9);
  ok(status(m) === 'void: the teams reported different results' && me('Ann').played === 1, 'different results: it doesn\'t count');
  m = code(); two(m); end(m, 'Dan', -1, 8, 8, 'draw'); e = end(m, 'Ben', -1, 8, 8, 'draw');
  ok(e.status === 'done' && e.delta < 0 && me('Dan').rating > 976 && me('Dan').drawn === 1, `a draw takes a little from the stronger team (${e.delta})`);
  m = code(); two(m, 1); end(m, 'Ann', 0, 9, 0); end(m, 'Cat', 0, 9, 0);
  ok(status(m) === 'void: it was too short', '9 rounds in a minute don\'t count');
  for (const [w, a, b, why] of [[0, 8, 4, 'score'], [1, 9, 4, 'score'], [-1, 7, 7, 'draw'], [0, 10, 3, 'score'], [0, 9, 9, 'score'], ['null', 9, 1, 'score'], [0, 9, 1, 'magic'], [-1, 3, 3, 'forfeit']]) {
    m = code(); two(m); ok(/bad result/.test(end(m, 'Ann', w, a, b, why).err), `an impossible result is refused (${w} ${a}–${b} ${why})`);
  }
  tomorrow();

  // one team never reports
  m = code(); two(m); let before = me('Ann').rating; end(m, 'Ann', 0, 9, 7);
  ok(status(m) === 'open', 'the losers shut the page: it waits');
  older(m, 46); let mine = me('Ann');
  ok(status(m) === 'done' && mine.rating > before && mine.waiting === 0, 'and counts 45 minutes after the start');
  // everyone on the other team pressed Leave
  m = code(); two(m, 3); before = me('Cat').rating; leave(m, 'Cat'); ok(status(m) === 'open', 'one of them leaves: the match goes on');
  leave(m, 'Dan'); e = end(m, 'Ben', 0, 5, 2, 'forfeit');
  ok(e.status === 'done' && e.delta > 0 && me('Cat').rating < before && me('Cat').last[0].left === true, 'the whole team left: the others win at once');
  m = code(); two(m, 0); leave(m, 'Cat'); leave(m, 'Dan'); end(m, 'Ben', 0, 0, 0, 'forfeit');
  ok(status(m) === 'void: it was too short', 'leaving in the first minute counts for nobody');
  // one leaves, the team mate still wins it
  m = code(); two(m); before = [me('Ann').rating, me('Ben').rating]; leave(m, 'Ann'); end(m, 'Ben', 0, 9, 8); end(m, 'Dan', 0, 9, 8);
  ok(me('Ann').rating < before[0] && me('Ben').rating > before[1] && me('Ann').last[0].left && !me('Ann').last[0].won, 'whoever walked out loses, the team mate who stayed wins');
  m = code(); two(m); before = me('Ann').rating; leave(m, 'Ann'); ok(start(m, 'Ann', 0).in === true, 'coming back is fine, even late'); end(m, 'Ann', 0, 9, 8); end(m, 'Dan', 0, 9, 8);
  ok(me('Ann').rating > before, 'and then it counts normally');
  // who may be in a match
  m = code(); two(m, 5); ok(start(m, 'Eve', 1).in === false, 'nobody new gets in later'); ok(end(m, 'Eve', 1, 0, 9) === '', 'and an outsider has no say');
  m = code(); start(m, 'Ann', 0); start(m, 'Ben', 0); ok(start(m, 'Eve', 0).in === false, 'no more than two a team');
  m = code(); start(m, 'Ann', 0); start(m, 'Ann', 1); older(m, 20); end(m, 'Ann', 0, 9, 0);
  ok(status(m).startsWith('void: the other team was not logged in'), "nobody plays against themselves");
  // the daily limit
  tomorrow();
  const day = []; for (let i = 0; i < 9; i++) { m = code(); start(m, 'Eve', 0); start(m, 'Dan', 1); older(m, 20); end(m, 'Eve', 0, 9, 1); end(m, 'Dan', 0, 9, 1); day.push(status(m)); }
  ok(day.slice(0, 8).every(s => s === 'done') && day[8] === 'void: you have played each other 8 times today', `eight matches a day against the same player (${day[8]})`);
  const eve = me('Eve'); ok(eve.played === 8 && eve.won === 8 && eve.rating > 1080 && eve.peak === eve.rating, `1v1 works too: Eve is at ${eve.rating}`);
  const gains = eve.last.map(x => x.delta).reverse(); ok(gains.every((d, i) => i === 0 || d <= gains[i - 1]) && gains[7] >= 1, `beating someone weaker pays less and less (${gains.join(' ')})`);
  // a rating never goes under 0, a stranger's win counts by the ratings
  boss(`update public.ranked_players set rating = 5 where user_id = '${U.Dan}'`); tomorrow(); m = code(); start(m, 'Ben', 0); start(m, 'Dan', 1); older(m, 20); end(m, 'Ben', 1, 3, 9); e = end(m, 'Dan', 1, 3, 9);
  ok(e.delta >= 30, `an upset pays nearly all there is (+${e.delta})`); boss(`update public.ranked_players set rating = 5 where user_id in ('${U.Dan}', '${U.Ben}')`);
  tomorrow(); m = code(); start(m, 'Ben', 0); start(m, 'Dan', 1); older(m, 20); end(m, 'Ben', 0, 9, 3); e = end(m, 'Dan', 0, 9, 3); ok(e.rating === 0 && e.delta === -5, 'a rating stops at 0');
  // both reports at the same moment
  boss(`update public.ranked_players set rating = 1000, played = 20`); tomorrow(); m = code(); two(m);
  const sh = NAMES.slice(0, 4).map(who => `psql -h ${dir} -p ${port} -U postgres -X -q -At -c "select set_config('request.jwt.claim.sub', '${U[who]}', false)" -c "set role authenticated" -c "select ranked_end('${m}', 0, 9, 2, 'score')" &`).join('\n') + '\nwait\n';
  writeFileSync(join(dir, 'all.sh'), sh); const q = spawnSync('bash', [join(dir, 'all.sh')], { encoding: 'utf8' });
  ok(!/ERROR|deadlock/i.test(q.stderr) && me('Ann').rating === 1016 && me('Dan').rating === 984 && me('Ann').played === 21, `four reports at once count once ${q.stderr}`);
  // the board and the cards in a room
  const board = as('Ben', 'select ranked_board();');
  ok(board.top.length === 5 && board.top.every((x, i) => !i || x.rating <= board.top[i - 1].rating) && board.me.name === 'Ben' && board.me.rank >= 1, `the board, best first (${board.top.map(x => `${x.name} ${x.rating}`).join(', ')})`);
  ok(!JSON.stringify(board).includes(U.Ann), 'the board shows names, never account numbers');
  boss(`update public.ranked_players set played = 2 where user_id = '${U.Eve}'`);
  ok(as(null, 'select ranked_board();').top.length === 4 && as('Eve', 'select ranked_board();').me.rank === null, 'under 3 matches: not on the board yet');
  const t = ['Ann', 'test123'].map(w => as(w, 'select skin_ticket();')), cards = as(null, `select ranked_cards(array['${t[0]}', '${t[1]}', 'nobody0000000000']);`);
  ok(cards[t[0]][0] === 1016 && cards[t[1]][0] === 1000 && cards[t[1]][1] === 0 && Object.keys(cards).length === 2, 'the ranks in a room, by ticket');
  boss(`delete from auth.users where id = '${U.Cat}'`); ok(as(null, 'select ranked_board();').top.length === 3, 'a deleted account leaves the board');
} catch (e) { bad++; console.log('  FAIL', e); }
stop();
console.log(bad ? `${bad} of ${n} database checks FAILED` : `supabase.sql on Postgres ${ver}: all ${n} checks passed`);
process.exit(bad ? 1 : 0);
