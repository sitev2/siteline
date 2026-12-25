// The easy things to forget with an update, checked with no graphics: `node check_files.mjs` (~2 s)
// - every .js and .mjs file can be read by the browser / Node (no typing mistakes that stop the whole game)
// - every game file another one imports exists, and is in a file list at the top of index.html (without it an update can
//   mix new and saved old files: that once was a black screen); nothing in the lists is missing
// - the `home` list is exactly what the home screen needs, and stays small (the menu waits for it)
// - the version: NUMBER in index.html = the newest entry in patchnotes.js, that entry has its longer text in
//   patchdetails.js, and the versions go down from there
// - the home server's files import nothing that needs a browser page or isn't in the repository
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { availableParallelism } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = dirname(fileURLToPath(import.meta.url)), at = (f) => join(root, f), read = (f) => readFileSync(at(f), 'utf8');
let bad = 0, checks = 0;
const ok = (c, t) => { checks++; if (!c) { bad++; console.log('  FAIL', t); } };

const LIBS = new Set(['three.module.js', 'three.core.js', 'peerjs.min.js', 'cannon-es.js']);    // (bundled, never changed: no version needed)
const ALONE = new Set(['sw.js', 'push-function.js']);           // (not loaded by the page: the service worker, the Supabase function)
const js = readdirSync(root).filter(f => f.endsWith('.js')), mjs = readdirSync(root).filter(f => f.endsWith('.mjs'));

// ---------- every file reads without a typing mistake ----------
{
  const todo = [...js.filter(f => !LIBS.has(f)), ...mjs, 'server/server.mjs'];
  const one = (f) => new Promise(done => {
    // (the .js files are modules, but there is no package.json to say so: read as text on the standard input)
    const p = execFile(process.execPath, ['--input-type=module', '--check', '-'], (err, out, e) => done(ok(!err, `${f} can't be read:\n${String(e).split('\n').slice(0, 5).join('\n')}`)));
    p.stdin.end(read(f));
  });
  await Promise.all(Array.from({ length: availableParallelism() }, async () => { for (let f; (f = todo.shift());) await one(f); }));
}

// ---------- imports and the file lists ----------
const html = read('index.html');
const block = (name) => { const m = html.match(new RegExp(`var ${name} = \\[([^\\]]*)\\]`)); ok(m, `index.html has its \`${name}\` list`); return m ? [...m[1].replace(/\/\/.*/g, '').matchAll(/'([\w.-]+)'/g)].map(x => x[1] + '.js') : []; };
const home = block('home'), rest = block('rest'), files = [...home, ...rest, 'patchdetails.js'], listed = new Set(files);
ok(listed.size === files.length, `in the file lists twice: ${files.filter((f, i) => files.indexOf(f) !== i).join(', ')}`);
for (const f of listed) ok(existsSync(at(f)), `index.html lists ${f}, which doesn't exist`);
const importsOf = (f) => [...read(f).matchAll(/(?:^|[\s;}])(?:import|export)\s*(?:[\w$*{][^'"();]*?\sfrom\s*)?['"](\.{1,2}\/[^'"]+)['"]|import\(\s*['"](\.{1,2}\/[^'"]+)['"]/g)].map(x => (x[1] || x[2]).replace(/\?.*/, '').replace(/^\.\//, ''));
const wanted = new Map();                 // file -> who imports it
for (const f of js) if (!LIBS.has(f) && !ALONE.has(f)) for (const g of importsOf(f)) { if (!wanted.has(g)) wanted.set(g, f); }
for (const [g, by] of wanted) {
  ok(existsSync(at(g)), `${by} imports ${g}, which doesn't exist`);
  ok(listed.has(g) || g === 'peerjs.min.js', `${g} (used by ${by}) is not in a file list (\`home\` / \`rest\`) in index.html`);
}
for (const g of importsOf('server/server.mjs')) ok(existsSync(join(root, 'server', g)), `server/server.mjs imports ${g}, which doesn't exist`);
ok(listed.has('main.js'), 'main.js is in the `home` list');
// what the home screen waits for: main.js and everything it imports at its top (not inside import('…')), and that stays small
const topOf = (f) => [...read(f).matchAll(/(?:^|[\s;}])(?:import|export)\s*(?:[\w$*{][^'"();]*?\sfrom\s*)?['"]([^'"]+)['"]/g)].map(x => x[1] === 'three' ? 'three.module.js' : x[1].replace(/^\.\//, ''));
const first = new Set(), into = (f) => { if (first.has(f) || !existsSync(at(f))) return; first.add(f); topOf(f).forEach(into); };
into('main.js');
for (const f of first) ok(home.includes(f), `the home screen waits for ${f}: put it in the \`home\` list in index.html, or bring it in later (PARTS in main.js)`);
for (const f of home) ok(first.has(f), `${f} is in the \`home\` list, but the home screen doesn't use it: it belongs in \`rest\``);
const kB = [...first].reduce((n, f) => n + gzipSync(read(f)).length, 0) / 1000;
ok(kB < 200, `the home screen's files are ${kB.toFixed(0)} kB, more than 200: the menu opens slowly on phones`);

// ---------- the recorded sounds: soundlist.js belongs to the snd-*.mp3 files next to it ----------
const { SOUNDS, PACKS } = await import('./soundlist.js');
for (const [p, { bytes, v }] of Object.entries(PACKS)) {
  const f = at(`snd-${p}.mp3`), b = existsSync(f) ? readFileSync(f) : null;
  ok(b && b.length === bytes && createHash('sha256').update(b).digest('hex').startsWith(v), `snd-${p}.mp3 is not the file soundlist.js was made for: run pack_sounds.mjs`);
}
for (const [id, s] of Object.entries(SOUNDS)) ok(PACKS[s.pack] && s.from + s.bytes <= PACKS[s.pack].bytes && s.takes.length, `${id} in soundlist.js points outside its file`);

// ---------- the version and the patch notes ----------
const num = (html.match(/var NUMBER = '([\d.]+)';/) || [])[1];
ok(num, "index.html has its version line (var NUMBER = '…';)");
const { PATCH_NOTES } = await import('./patchnotes.js'), { PATCH_DETAILS } = await import('./patchdetails.js');
ok(PATCH_NOTES[0].v === num, `the version is ${num}, but the newest patch note is ${PATCH_NOTES[0].v}`);
ok(Array.isArray(PATCH_DETAILS[num]) && PATCH_DETAILS[num].length, `version ${num} has no detailed patch note (patchdetails.js)`);
ok(PATCH_NOTES.every(n => n.items && n.items.length && n.items.every(t => typeof t === 'string' && t.trim()) && /^\d{4}-\d\d-\d\d$/.test(n.date)), 'every patch note has a date and text');
const val = (v) => { const [a, b = 0] = v.split('.').map(Number); return a * 1000 + b; }, vs = PATCH_NOTES.map(n => n.v).filter(Boolean);
for (let i = 1; i < vs.length; i++) ok(val(vs[i]) < val(vs[i - 1]), `patch notes out of order: ${vs[i]} comes after ${vs[i - 1]}`);

console.log(`${listed.size} game files in the lists (${home.length} for the home screen, ${kB.toFixed(0)} kB), version ${num}: ${bad ? `${bad} of ${checks} checks FAILED` : `all ${checks} checks passed`}`);
process.exit(bad ? 1 : 0);
