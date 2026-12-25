// Every check with no graphics, side by side: `node check_all.mjs` (~2 min on 4 cores; GitHub does it for every pull request,
// see .github/workflows/checks.yml). `--part 2/3` = a third of them, `--list` = what would run, `--seed 5` = other random
// numbers, and words pick checks by name (`node check_all.mjs kingdoms cy_`). Exit code 1 if one fails.
// - The random numbers are the same every time (each check's own seed, and Math.random in the ones without), so a red cross
//   means something changed in the game and not bad luck. For new luck: `--seed`, or a check on its own.
// - `timed` checks also measure how long the host takes to think. They run after the others, a few at a time, and one that
//   fails is run once more by itself: with the same random numbers a real problem fails again, a busy computer doesn't.
// - A check_*.mjs that isn't named here still runs, with no arguments: a new check can't be forgotten.
// The browser check (check_page.mjs) is separate: it needs a Chrome.
import { spawn } from 'node:child_process';
import { appendFileSync, readdirSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url)), args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(n); return i < 0 ? d : args.splice(i, 2)[1]; };
const [part, parts] = opt('--part', '1/1').split('/').map(Number), SEED = Number(opt('--seed', 1)) || 1, LIST = args.includes('--list');
const only = args.filter(a => a[0] !== '-');
const LIMIT = 240;                        // s: a check that takes longer is stopped and counts as failed

// name, arguments, about how long (s; only used to share the work out), timed
const J = (cmd, secs = 2, timed = false) => ({ cmd, secs, timed });
const JOBS = [
  ...['outpost', 'foundry', 'frostline', 'canal', 'flame', 'quarry small', 'quarry large', 'railyard small', 'railyard large', 'backroomsdm small', 'backroomsdm large'].map(m => J(`check_map ${m}`, 1)),
  ...[0, 15, 30, 45].map(n => J(`check_br 15 0 all ${n}`, 20)),
  ...['easy', 'normal', 'hard'].map(l => J(`check_br_monster ${l} ${SEED}`, 4)),
  ...['easy', 'normal', 'hard'].map(l => J(`check_shifter ${l} 12 ${SEED}`, 4)),
  J('check_greenhills', 25), J('check_gloves', 100), J('check_anim', 30), J('check_pool', 8), J('check_cy_run', 7), J('check_deathrun', 6), J('check_gar', 5),
  J(`check_cartdrones ${SEED}`, 4), J(`check_bots aim ${SEED}`, 11),
  J('check_figure', 6, true), J(`check_hide ${SEED}`, 9, true), J(`check_boardgames ${SEED}`, 12, true), J(`check_estates ${SEED}`, 2, true), J(`check_hexlands ${SEED}`, 8, true), J(`check_kingdoms ${SEED}`, 16, true),
];
// not checks by themselves: this file, the browser check, what two others share, and the bots' practice matches (numbers to read, no pass or fail; `check_bots aim` above is a check)
const NOT = new Set(['check_all', 'check_page', 'check_solid', 'check_bots', 'check_planes']);
const known = new Set(JOBS.map(j => j.cmd.split(' ')[0]));
for (const f of readdirSync(ROOT)) { const n = f.replace(/\.mjs$/, ''); if (/^check_\w+\.mjs$/.test(f) && !known.has(n) && !NOT.has(n)) JOBS.push(J(n)); }

// this part's share: the longest first, each to the part with the least so far
const load = Array(parts).fill(0), mine = [];
for (const j of [...JOBS].sort((a, b) => b.secs - a.secs || (a.cmd < b.cmd ? -1 : 1))) {
  if (only.length && !only.some(o => j.cmd.includes(o))) continue;
  const p = load.indexOf(Math.min(...load));
  load[p] += j.secs;
  if (p === part - 1) mine.push(j);
}
if (LIST) { for (const j of mine) console.log(`node ${j.cmd.replace(' ', '.mjs ').replace(/^(\S+?)(\.mjs)?( |$)/, '$1.mjs$3')}${j.timed ? '   (timed)' : ''}`); process.exit(0); }
if (!mine.length) { console.log('No check by that name.'); process.exit(1); }

// Math.random from a seed, put in before the check starts (checks with random numbers of their own put theirs over it)
const seeded = `let s=${SEED}>>>0;Math.random=()=>{s=(s+0x6D2B79F5)>>>0;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return((t^(t>>>14))>>>0)/4294967296}`;
const env = { ...process.env, NODE_OPTIONS: `${process.env.NODE_OPTIONS || ''} --import data:text/javascript,${encodeURIComponent(seeded)}`.trim() };
function run(j) {
  return new Promise(done => {
    const [name, ...a] = j.cmd.split(' '), t0 = Date.now();
    let out = '', late = false;
    const p = spawn(process.execPath, [`${name}.mjs`, ...a], { cwd: ROOT, env });
    const stop = setTimeout(() => { late = true; p.kill('SIGKILL'); }, LIMIT * 1000);
    p.stdout.on('data', d => { out += d; }); p.stderr.on('data', d => { out += d; });
    p.on('close', code => { clearTimeout(stop); done({ j, ok: code === 0, out: late ? `${out}\n(stopped: longer than ${LIMIT} s)` : out, secs: (Date.now() - t0) / 1000 }); });
  });
}
const results = [];
async function runAll(jobs, side) {
  const todo = [...jobs];
  await Promise.all(Array.from({ length: Math.max(1, side) }, async () => {
    for (let j; (j = todo.shift());) {
      let r = await run(j);
      r.again = !r.ok && j.timed;
      results.push(r);
      console.log(`${r.ok ? ' ok ' : r.again ? 'AGAIN' : 'FAIL'} ${j.cmd}  (${r.secs.toFixed(1)} s)`);
    }
  }));
}
const t0 = Date.now(), cores = availableParallelism();
await runAll(mine.filter(j => !j.timed), cores);
await runAll(mine.filter(j => j.timed), Math.floor(cores / 2));
for (const r of results.filter(r => r.again)) {
  const first = r.out, b = await run(r.j);
  Object.assign(r, b);
  console.log(`${b.ok ? ' ok ' : 'FAIL'} ${r.j.cmd}  (${b.secs.toFixed(1)} s, second try by itself${b.ok ? `; the first: ${(first.match(/FAIL.*/) || ['?'])[0]}` : ''})`);
}

const bad = results.filter(r => !r.ok), GH = !!process.env.GITHUB_ACTIONS;
for (const r of bad) {
  console.log(`\n${'='.repeat(20)} ${r.j.cmd} FAILED ${'='.repeat(20)}`);
  console.log(r.out.split('\n').slice(-60).join('\n'));
  if (GH) console.log(`::error title=${r.j.cmd}::${(r.out.match(/FAIL.*/) || ['failed, see the log'])[0].slice(0, 300)}`);
}
const line = `${results.length - bad.length} of ${results.length} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)} s${bad.length ? `; FAILED: ${bad.map(r => r.j.cmd).join(', ')}` : ''}`;
console.log('\n' + line);
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${bad.length ? '❌' : '✅'} ${line}\n\n`);
process.exit(bad.length ? 1 : 0);
