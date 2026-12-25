// Puts recorded sounds into the game's sound files (needs ffmpeg; not used by the game itself):
//   node pack_sounds.mjs step_sand=a.wav,b.wav,c.wav door_open=d.wav      add or replace sounds (each file = one take)
//   node pack_sounds.mjs --list picks.json                                the same from a file: { "step_sand": ["a.wav", …], … }
//   node pack_sounds.mjs --drop bg_click                                  take one out (the game goes back to the sound made in code)
// Every other sound keeps its bytes, so nothing gets worse by being packed again. Writes snd-*.mp3 and soundlist.js.
// A file = its sounds' own little mp3s one after another. Each of those is: a tick at MARK s (recorded.js finds it, because
// browsers add a different bit of silence at the start of an mp3), then the takes, the first at 0.1 s.
import { readFileSync, writeFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url)), SR = 48000, MARK = 0.02, GAP = 0.06;
const PACK = { gun: 'guns', make: 'guns', mag: 'guns', action: 'guns', imp: 'guns', step: 'guns', land: 'guns', door: 'rooms', br: 'rooms', mon: 'rooms', pool: 'rooms' };   // (all others: 'modes')
const packOf = (id) => PACK[id.split('_')[0]] || 'modes', file = (p) => join(root, `snd-${p}.mp3`);

const add = {}, drop = new Set(), args = process.argv.slice(2);
while (args.length) {
  const a = args.shift();
  if (a === '--list') Object.assign(add, JSON.parse(readFileSync(args.shift(), 'utf8')));
  else if (a === '--drop') drop.add(args.shift());
  else { const [id, f] = a.split('='); add[id] = f.split(','); }
}

// what is there now
const old = existsSync(join(root, 'soundlist.js')) ? (await import('./soundlist.js')).SOUNDS : {}, bytes = {};
for (const [id, s] of Object.entries(old)) if (!drop.has(id)) bytes[id] = { mp3: readFileSync(file(s.pack)).subarray(s.from, s.from + s.bytes), takes: s.takes };

const tmp = mkdtempSync(join(tmpdir(), 'snd-'));
for (const [id, files] of Object.entries(add)) {
  if (!/^[a-z]+_\w+$/i.test(id)) throw new Error(`${id}: not a sound's name`);
  const parts = [new Float32Array(Math.round(0.1 * SR))], takes = []; let n = parts[0].length;
  parts[0][Math.round(MARK * SR)] = 0.9; parts[0][Math.round(MARK * SR) + 1] = -0.9;
  for (const f of files) {
    const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 28 });
    const x = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
    takes.push([+(n / SR).toFixed(5), +(x.length / SR).toFixed(4)]);
    parts.push(x, new Float32Array(Math.round(GAP * SR))); n += x.length + Math.round(GAP * SR);
  }
  const all = new Float32Array(n); let at = 0; for (const p of parts) { all.set(p, at); at += p.length; }
  writeFileSync(join(tmp, 'a.raw'), Buffer.from(all.buffer));
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', join(tmp, 'a.raw'), '-map_metadata', '-1', '-fflags', '+bitexact', '-id3v2_version', '0', '-write_xing', '0', '-b:a', '112k', join(tmp, 'a.mp3')]);
  bytes[id] = { mp3: readFileSync(join(tmp, 'a.mp3')), takes };
}
rmSync(tmp, { recursive: true });

const packs = {}, list = {};
for (const id of Object.keys(bytes).sort()) {
  const p = packOf(id), b = packs[p] || (packs[p] = { parts: [], n: 0 });
  list[id] = { pack: p, from: b.n, bytes: bytes[id].mp3.length, takes: bytes[id].takes };
  b.parts.push(bytes[id].mp3); b.n += bytes[id].mp3.length;
}
for (const [p, b] of Object.entries(packs)) { const all = Buffer.concat(b.parts); writeFileSync(file(p), all); b.v = createHash('sha256').update(all).digest('hex').slice(0, 10); }
writeFileSync(join(root, 'soundlist.js'), `// Which recorded sound is where in the snd-*.mp3 files. Written by pack_sounds.mjs: don't edit it by hand.
// takes = [starts at (s), length (s)] of every variation; MARK = where the tick in front of them is.
export const MARK = ${MARK};
// PACKS: how big each file is, and v = its fingerprint: a device only fetches it again when its sounds changed
export const PACKS = ${JSON.stringify(Object.fromEntries(Object.entries(packs).map(([p, b]) => [p, { bytes: b.n, v: b.v }])))};
export const SOUNDS = {
${Object.entries(list).map(([id, s]) => `  ${id}: { pack: '${s.pack}', from: ${s.from}, bytes: ${s.bytes}, takes: ${JSON.stringify(s.takes)} },`).join('\n')}
};
`);
console.log(`${Object.keys(list).length} sounds:`, Object.entries(packs).map(([p, b]) => `snd-${p}.mp3 ${(b.n / 1000).toFixed(0)} kB`).join(', '));
