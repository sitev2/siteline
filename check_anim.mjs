// Checks the first-person reloads and inspects (vmclips.js, played by anim.js) on every gun, with no browser: node check_anim.mjs [gun]
//   every clip starts and ends exactly at rest, nothing jumps (also when a clip is cut short), hands and fingers move at speeds a
//   person can manage, fingers and wrists only bend as far as they can, hands never go through the gun or each other, the hand is on
//   the slide / handle while it is pulled, magazines only appear and vanish out of sight, elbows stay out of view, and every sound
//   comes with what you see
// node check_anim.mjs --paths works out how wide each hand has to swing on its way to miss the gun, and writes vmpaths.js (run it after
//   changing a clip's hands or gun poses, or for a new gun). node check_anim.mjs <gun> --tune prints SLIP and LOW for anim.js
import { Solid } from './check_solid.mjs';
const THREE = await import('three');
const M = await import('./models.js');
const A = await import('./anim.js');
const { WEAPONS } = await import('./weapons.js');
const { CLIP_DATA } = await import('./vmclips.js');

const V3 = THREE.Vector3, only = process.argv.slice(2, 3).find(a => a[0] !== '-'), PATHS = process.argv.includes('--paths'), VERBOSE = process.argv.includes('-v');
const ALL = [...Object.keys(WEAPONS), 'c4', 'spoon'];
if (!only) {
  const { spawn } = await import('node:child_process'), { cpus } = await import('node:os'), todo = ['m4a4', 'ak47', 'awp', ...ALL.filter(id => !['m4a4', 'ak47', 'awp'].includes(id))], res = {}, me = new URL(import.meta.url).pathname; let bad = 0;
  const work = async () => { for (let id; (id = todo.shift());) await new Promise(done => { let out = ''; const p = spawn(process.execPath, [me, id, ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'inherit'] }); p.stdout.on('data', d => { out += d; }); p.on('close', c => { res[id] = out; if (c) bad++; done(); }); }); };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(8, cpus().length)) }, work));
  if (PATHS) {
    const rows = ALL.flatMap(id => res[id].split('\n').filter(l => /^\{/.test(l)).flatMap(l => Object.entries(JSON.parse(l))));
    (await import('node:fs')).writeFileSync(new URL('./vmpaths.js', import.meta.url), `// How a hand swings out on its way (metres right, up, back; how far it lifts off and comes down palm first; when it turns, how far the fingers open), where the way written in vmclips.js would\n// take it through that gun. Made by \`node check_anim.mjs --paths\`: don't change it by hand\nexport const HAND_PATHS = {\n${rows.map(([k, v]) => `  '${k}': [${v.join(', ')}],\n`).join('')}};\n`);
    console.log(ALL.map(id => res[id].split('\n').filter(l => l[0] === '#').join('\n')).filter(Boolean).join('\n')); process.exit(bad ? 1 : 0);
  }
  for (const id of ALL) process.stdout.write(res[id].split('\n').filter(l => l && !/^THREE/.test(l)).map(l => l + '\n').join(''));
  console.log(bad ? `${bad} guns with problems` : 'all good'); process.exit(bad ? 1 : 0);
}
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } };
// what counts as too much (`by`: on the way past, or the first finger slipping out of the trigger guard: gone in a frame or two). Speeds are on screen (metres and turns a second), depths in mm
const MAX = { hand: 4.8, turn: 34, finger: 40, gun: 3.2, gunTurn: 26, on: 5, by: 13.5, spin: 16, hands: 9, wrist: 0.90 };
const HOLD = { pistol: [0.088, -0.088, -0.28, 0.1], smg: [0.11, -0.11, -0.25, 0.15], shotgun: [0.13, -0.125, -0.25, 0.18], rifle: [0.14, -0.13, -0.26, 0.2], sniper: [0.14, -0.135, -0.25, 0.18], bomb: [0.0, -0.14, -0.3], melee: [0.115, -0.135, -0.3, 0.1] };
M.setModelDetail('low');
const id = only, W = WEAPONS[id], DT = 1 / 120;
function fresh() { const vm = M.makeViewModel(id, 'atk'); vm.scale.setScalar(0.85); const H = HOLD[vm.userData.parts.kind] || HOLD.rifle; vm.position.set(H[0], H[1], H[2]); vm.updateMatrix(); vm.userData.H = H; return vm; }
const step = (vm, st, dt = DT) => A.poseViewModel(vm, { reload: -1, shell: -1, inspect: -1, bolt: -1, pump: -1, fireT: 9, empty: false, hold: vm.userData.H, dt, ...st });
const state = (name, k, dur) => (name === 'inspect' ? { inspect: k * dur } : name === 'rack' ? { inspect: k * dur, show: 'rack' } : name === 'shell' ? { shell: k } : { reload: k, reloadEmpty: name === 'empty', empty: name === 'empty' });

// ---- the gun as solids: what stays still, and each part that moves (in its own space) ----
function tris(o, skip) {
  const out = [], v = new V3(), walk = (q, m) => { if (skip.includes(q)) return; if (q.isMesh) { const p = q.geometry.attributes.position, I = q.geometry.index, n = I ? I.count : p.count; for (let i = 0; i < n; i++) { v.fromBufferAttribute(p, I ? I.getX(i) : i).applyMatrix4(m); out.push(v.x, v.y, v.z); } } for (const c of q.children) { c.updateMatrix(); walk(c, m.clone().multiply(c.matrix)); } };
  walk(o, new THREE.Matrix4()); return new Float32Array(out);
}
function solid(o, skip) {
  const T = tris(o, skip); if (!T.length) return null;
  const lo = [9, 9, 9], hi = [-9, -9, -9]; for (let i = 0; i < T.length; i++) { lo[i % 3] = Math.min(lo[i % 3], T[i]); hi[i % 3] = Math.max(hi[i % 3], T[i]); }
  const cell = Math.max(0.0015, Math.max(...hi.map((h, i) => h - lo[i])) / 330);
  return new Solid(T, [lo.map(v => v - cell * 4), hi.map((h, i) => Math.ceil((h - lo[i]) / cell) + 8), cell]);
}
const vm = fresh(), d = vm.userData, u = d.parts; for (let i = 0; i < 40; i++) step(vm, {});
const moving = [u.slide, u.handle, u.pump, u.bolt, u.mag].filter(Boolean), extra = [...(u.slingSegs || []), u.hammer].filter(Boolean);
const flat = o => { const c = o.clone(); c.position.set(0, 0, 0); c.rotation.set(0, 0, 0); c.scale.set(1, 1, 1); c.updateMatrix(); return c; };
const melee = u.kind === 'melee', body = solid(flat(d.gun), []) && (() => { const g = d.gun, p = g.position.clone(), q = g.quaternion.clone(); g.position.set(0, 0, 0); g.quaternion.identity(); const s = solid(g, [...moving, ...extra]); g.position.copy(p); g.quaternion.copy(q); return s; })();
const parts = moving.map(o => { const p = o.position.clone(), q = o.quaternion.clone(); o.position.set(0, 0, 0); o.quaternion.identity(); const s = solid(o, []); o.position.copy(p); o.quaternion.copy(q); return { o, s, name: o === u.mag ? 'magazine' : o === u.bolt ? 'bolt' : o === u.slide ? 'slide' : o === u.pump ? 'pump' : 'handle' }; }).filter(p => p.s);
const depth = (s, v) => { const { LO, DIM, MM } = s; for (let k = 0; k < 3; k++) { const a = [v.x, v.y, v.z][k]; if (a < LO[k] + MM * 2 || a > LO[k] + (DIM[k] - 2) * MM) return 0; } return Math.max(0, -s.at(v.x, v.y, v.z)); };

// points on a glove as it is worn (every third one), in the view model's space
function skin(h, every = 3) {
  const g = h.children[0].geometry, p = g.attributes.position, I = g.attributes.skinIndex.array, S = g.attributes.skinWeight.array, B = h.userData.bones, out = [], v = new V3(), t = new V3();
  for (let i = 0; i < p.count; i += every) { const s = new V3(); v.fromBufferAttribute(p, i); for (let k = 0; k < 4; k++) { const w = S[i * 4 + k]; if (w) s.addScaledVector(t.copy(v).applyMatrix4(B[I[i * 4 + k]].matrixWorld), w); } out.push(s.applyMatrix4(h.matrix)); }
  return out;
}
const fist = (() => { const I = d.handR.children[0].geometry.index.array, g = d.handR.children[0].geometry, full = skin(d.handR, 1), inv = d.gun.matrix.clone().invert(), T = []; for (const i of I) full[i].clone().applyMatrix4(inv).toArray(T, T.length); const o = new THREE.Object3D(), b = new THREE.BufferGeometry(); b.setAttribute('position', new THREE.Float32BufferAttribute(T, 3)); o.add(new THREE.Mesh(b)); return solid(o, []); })();
const angle = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))), pct = k => `${(k * 100).toFixed(0)}%`;
const shot = () => ({ g: d.gun.position.clone(), gq: d.gun.quaternion.clone(), R: palm(d.handR), L: palm(d.handL), Rq: d.handR.quaternion.clone(), Lq: d.handL.quaternion.clone(), Rf: d.handR.userData.fingers.slice(), Lf: d.handL.userData.fingers.slice() });
const palm = h => new V3(0, 0.058, 0.014).applyQuaternion(h.quaternion).add(h.position);
const seen = (v, pad = 0) => { const p = v.clone().applyMatrix4(vm.matrix), t = Math.tan(34 * Math.PI / 180), z = -p.z; return z > 0.01 && Math.abs(p.y) < z * t * (1 - pad) && Math.abs(p.x) < z * t * 2.17 * (1 - pad); };

if (process.argv.includes('--tune')) {
  // the least the hand has to move so that it stays out of the gun with the magazine home / the bolt handle down
  const { SLIP, LOW } = A.__test(), worst = (name, key, side) => { const c = A.clipFor(id, name); let deep = 0; if (!c) return 0; const T = c[side].filter(e => key.includes(e[2])); for (const e of T) for (let i = 0; i <= 12; i++) { const k = e[0] + (e[1] - e[0]) * i / 12; step(vm, state(name, 0.5, c.dur)); for (let j = 0; j < 30; j++) step(vm, state(name, k, c.dur), 0.05); d.gun.updateMatrix(); const inv = d.gun.matrix.clone().invert(); for (const v of skin(side === 'L' ? d.handL : d.handR, 5)) { const q = v.applyMatrix4(inv); deep = Math.max(deep, depth(body, q), side === 'L' ? depth(fist, q) : 0); } } return deep * 1000; };
  if (u.mag) for (const s of [0, 0.010, 0.016, 0.022, 0.028, 0.034, 0.040, 0.046, 0.052, 0.060, 0.068]) { SLIP[id] = s; const w = Math.max(worst('empty', ['new'], 'L'), worst('tac', ['old', 'new'], 'L')); console.log(id, 'slip', s, w.toFixed(1)); if (w < 3.5) break; }
  if (u.bolt) { let best = [99]; for (const x of [0, 0.006, 0.012, 0.018, 0.024]) for (const y of [-0.012, 0, 0.008, 0.016]) for (const zz of [0, 0.010]) { LOW[id] = [x, y, zz]; const w = worst('empty', ['bolt'], 'R'), s = w + Math.hypot(x, y, zz) * 150; if (s < best[0]) best = [s, w, LOW[id]]; } console.log(id, 'low', JSON.stringify(best)); }
  process.exit(0);
}
if (PATHS) {
  const out = {};
  for (const name of ['tac', 'empty', 'shell', 'rack', 'inspect']) {
    const c = A.clipFor(id, name); if (!c) continue;
    for (const h of ['L', 'R']) for (let i = 1; c[h] && i < c[h].length; i++) {
      const a = c[h][i - 1][1], e = c[h][i], b = e[0], g = h === 'L' ? d.handL : d.handR, M7 = 21; if (b - a < 1e-4) continue;
      // (the gun and its parts at each moment of the way are worked out once)
      const at = Array.from({ length: M7 }, (_, j) => a + (b - a) * (j + 0.5) / M7), free = h === 'L' && !c.spin;
      const deep = most => { let D = 0; for (let j = 0; j < 12; j++) step(vm, state(name, at[0], c.dur), 0.05); for (const k of at) { step(vm, state(name, k, c.dur)); const inv = d.gun.matrix.clone().invert(), P = skin(g, 5).map(v => v.applyMatrix4(inv)), on = parts.filter(p => p.o.visible && !(p.o === u.mag && c.old && c.old.fall && k > c.old.fall[0] && k < c.old.gone)).map(p => { p.o.updateMatrix(); return [p.s, p.o.matrix.clone().invert()]; }), t = new V3(); for (const v of P) { D = Math.max(D, depth(body, v), free ? depth(fist, v) : 0); for (const [s, m] of on) D = Math.max(D, depth(s, t.copy(v).applyMatrix4(m))); } if (D * 1000 > most) break; } return D * 1000; };
      const o0 = e[3] || {}, arc0 = o0.arc || [0, 0, 0], fast = () => { let m = 0, w = null; for (let j = 0; j <= 48; j++) { step(vm, state(name, a + (b - a) * j / 48, c.dur)); const p = palm(g); if (w) m = Math.max(m, p.distanceTo(w) / ((b - a) * c.dur / 48)); w = p; } return m; }, slow = v => Math.max(0, v - 4.2) * 12, d0 = deep(99); if (d0 < 4 && fast() < 4.4) continue;
      // a search from the way as written: small changes first, then wherever it leads
      const X0 = [...arc0, 0.05, 0.05, 0, o0.open == null ? 0.55 : o0.open], W = [40, 40, 40, 40, 40, 3, 3], SP = [0.10, 0.07, 0.07, 0.04, 0.04, 0.25, 0.4]; let best = [Math.max(0, d0 - 3) * 1.3 + slow(fast()), X0, d0]; const E = c[h][i];
      const put = x => { E[3] = { ...o0, arc: x.slice(0, 3), peel: x.slice(3, 5), turn: x[5], open: x[6] }; }, tryIt = x => { if (x[3] < 0 || x[4] < 0 || x[3] > 0.16 || x[4] > 0.16 || Math.abs(x[5]) > 0.45 || x[6] < 0 || x[6] > 1) return; const far = Math.hypot(...x.map((v, q) => (v - X0[q]) * W[q])); if (far >= best[0]) return; put(x); const D = deep((best[0] - far) / 1.3 + 3.2); let s = far + Math.max(0, D - 3) * 1.3; if (s >= best[0]) return; s += slow(fast()); if (s < best[0]) best = [s, x, D]; };
      let z = 41 + i * 97; const rnd = () => (z = (z * 48271) % 2147483647) / 2147483647, gs = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(6.2831853 * rnd());
      for (let n = 0; n < 700; n++) { const w = n < 300 ? 1.2 : n < 520 ? 0.45 : 0.15, from = n % 4 === 0 && n < 360 ? X0 : best[1]; tryIt(from.map((v, q) => (rnd() < 0.35 ? v : v + gs() * SP[q] * w))); }
      put(best[1]); out[`${id} ${name} ${h}${i}`] = best[1].map(v => +v.toFixed(3)); console.log(`# ${id} ${name} ${h}${i} (${pct(a)}-${pct(b)}): ${d0.toFixed(1)} -> ${best[2].toFixed(1)} mm, ${best[1].map(v => v.toFixed(3))}`);
    }
  }
  console.log(JSON.stringify(out)); process.exit(0);
}
// --place <clip> <index in L>: the least a hand-placed hand has to be moved to stay out of the gun
if (process.argv.includes('--place')) {
  const [name, ix] = process.argv.slice(process.argv.indexOf('--place') + 1), c = A.clipFor(id, name), e = c.L[+ix], P0 = e[2].palm.slice(), k = (e[0] + e[1]) / 2, F = { ...e[2] }; e[2] = F; let best = [1e9];
  const at = p => { F.palm = p; for (let j = 0; j < 12; j++) step(vm, state(name, k, c.dur), 0.05); const inv = d.gun.matrix.clone().invert(); let D = 0; for (const v of skin(d.handL, 6)) { v.applyMatrix4(inv); D = Math.max(D, depth(body, v)); for (const q of parts) if (q.o.visible) { q.o.updateMatrix(); D = Math.max(D, depth(q.s, v.clone().applyMatrix4(q.o.matrix.clone().invert()))); } } return D * 1000; };
  const tryIt = p => { const far = Math.hypot(...p.map((v, i) => v - P0[i])) * 150; if (far >= best[0]) return; const D = at(p), s = far + Math.max(0, D - 2) * 3; if (s < best[0]) best = [s, p, D]; };
  const G5 = [-0.04, -0.03, -0.02, -0.01, 0, 0.01, 0.02]; for (const x of G5) for (const y of G5) for (const zz of [-0.02, 0, 0.02]) tryIt([P0[0] + x, P0[1] + y, P0[2] + zz]);
  for (const w of [0.006, 0.003, 0.0015]) for (let r = 0; r < 2; r++) { const B = best[1]; for (const q of [0, 1, 2]) for (const s of [-w, w]) { const n = B.slice(); n[q] += s; tryIt(n); } }
  console.log(id, name, ix, 'was', at(P0).toFixed(1), 'now', best[2].toFixed(1), 'palm', JSON.stringify(best[1].map(v => +v.toFixed(4)))); process.exit(0);
}
if (process.argv.includes('--finger')) {
  const { OFF } = A.__test(), O = OFF[id] = OFF[id] || OFF.any.slice(), c = A.clipFor(id, 'tac') || A.clipFor(id, 'shell'), rows = [];
  for (const x of [0.5, 0.7, 1]) for (const y of [0, 0.3, 0.5]) for (const zz of [0, 0.15, 0.3, 0.45]) { O.splice(0, 3, x, y, zz); let D = 0; const at = []; for (let i = 0; i <= 12; i++) { c.finger = [[0, i / 12]]; for (let j = 0; j < 3; j++) step(vm, state('tac', 0.001 + i * 1e-4, c.dur), 0.05); const inv = d.gun.matrix.clone().invert(); let e = 0; for (const v of skin(d.handR, 4)) e = Math.max(e, depth(body, v.applyMatrix4(inv))); D = Math.max(D, e); at.push((e * 1000).toFixed(0)); } rows.push([D * 1000, x, y, zz, at.join(' ')]); }
  rows.sort((a, b) => a[0] - b[0]); console.log(id, JSON.stringify(rows.slice(0, 3)), 'first', JSON.stringify(rows.find(r => r[1] === 0.5 && r[2] === 0.3 && r[3] === 0.45))); process.exit(0);
}
const rest = shot(), clips = ['tac', 'empty', 'shell', 'rack', 'inspect'].filter(n => A.clipFor(id, n));
if (W) ok(clips.includes(W.reloadType === 'shell' ? 'shell' : 'tac') && (W.reloadType === 'shell' || clips.includes('empty')), `${id} has no reload`);
ok(clips.includes('inspect'), `${id} has no inspect`);
for (const name of clips) {
  const c = A.clipFor(id, name), dur = c.dur, N = Math.round(dur / DT), tag = `${id} ${name}`, top = { hand: [0], turn: [0], finger: [0], gun: [0], gunTurn: [0], on: [0], by: [0], spin: [0], hands: [0], wrist: [0] }, hit = (k, v, at, note = '') => { if (v > top[k][0]) top[k] = [v, at, note]; };
  if (name !== 'shell' && name !== 'inspect') ok(name === 'rack' || Math.abs(dur - W.reload) < 1e-9, `${tag}: ${dur} s, but the gun reloads in ${W.reload}`);
  for (let i = 0; i < 40; i++) step(vm, name === 'shell' ? state(name, 0, dur) : name === 'rack' ? state('shell', 0.9999, 1) : {});
  let was = null, view = 0;
  const holds = T => T && T.some(e => e[2] !== 'hold');
  for (let i = 0; i <= N; i++) {
    const k = Math.min(1 - 1e-6, i / N); step(vm, state(name, k, dur)); const s = shot();
    for (const q of [s.g, s.R, s.L]) ok(Number.isFinite(q.x + q.y + q.z), `${tag} ${pct(k)}: lost`);
    if (was) {
      // (the hands' speeds on screen; the gun is 0.85 of life size)
      hit('gun', s.g.distanceTo(was.g) / DT, k); hit('gunTurn', c.spin ? 0 : angle(s.gq, was.gq) / DT, k);
      for (const h of ['R', 'L']) { hit('hand', s[h].distanceTo(was[h]) / DT, k, h); hit('turn', angle(s[h + 'q'], was[h + 'q']) / DT, k, h); s[h + 'f'].forEach((v, j) => hit('finger', Math.abs(v - was[h + 'f'][j]) / DT * (j < 16 ? 1 : 0.7), k, h + j)); }
    }
    was = s;
    for (const h of ['R', 'L']) s[h + 'f'].slice(0, 16).forEach((v, j) => ok(j % 4 === 0 ? Math.abs(v) < 0.42 : v > -0.42 && v < 1.95, `${tag} ${pct(k)}: ${h} finger ${j >> 2} bends ${v.toFixed(2)}`));
    for (const [h, arm] of [[d.handR, d.armR], [d.handL, d.armL]]) {
      if (!arm.visible) continue;
      const out = h.userData.out.clone().applyQuaternion(h.quaternion), dir = new V3(0, 1, 0).applyQuaternion(arm.quaternion); hit('wrist', Math.acos(Math.min(1, out.dot(dir))), k, h === d.handR ? 'R' : 'L');
      ok(!seen(arm.position.clone().addScaledVector(dir, arm.scale.y)), `${tag} ${pct(k)}: ${h === d.handR ? 'right' : 'left'} elbow in view`);
    }
    if (i % 4) continue;
    // hands through the gun, its parts, and each other
    d.gun.updateMatrix(); const inv = d.gun.matrix.clone().invert(), hands = d.handL.visible ? [['R', d.handR, c.R], ['L', d.handL, c.L]] : [['R', d.handR, c.R]], pts = {};
    for (const [h, g, T] of hands) {
      const mid = h === 'R' && c.finger && c.finger.some((e, q) => q && c.finger[q - 1][1] !== e[1] && k > c.finger[q - 1][0] && k < e[0]), on = !mid && (!T || T.some(e => k >= e[0] && k <= e[1])), key = on && !(c.spin && k > c.spin.turn[0][0] - 0.02 && k < c.spin.turn[c.spin.turn.length - 1][0] + 0.02) ? 'on' : c.spin && h === 'R' && !mid ? 'spin' : 'by', P = pts[h] = skin(g);
      let deep = 0, what = '';
      for (const v of P) { const q = v.clone().applyMatrix4(inv), e = depth(body, q); if (e > deep) { deep = e; what = 'gun'; } for (const p of parts) { if (!p.o.visible || (p.o === u.mag && c.old && c.old.fall && k > c.old.fall[0] && k < c.old.gone)) continue; p.o.updateMatrix(); const f = depth(p.s, q.clone().applyMatrix4(p.o.matrix.clone().invert())); if (f > deep) { deep = f; what = p.name; } } }
      hit(key, deep * 1000, k, `${h} ${what}`);
    }
    // (the right hand on the grip, as a solid, against the left one)
    if (pts.L && !c.spin && (!c.R || c.R.some(e => e[2] === 'hold' && k >= e[0] && k <= e[1]))) { let deep = 0; for (const v of pts.L) deep = Math.max(deep, depth(fist, v.clone().applyMatrix4(inv))); hit('hands', deep * 1000, k); }
    if (d.gun.children.length && seen(new V3(0, 0.02, -0.05).applyMatrix4(d.gun.matrix), -0.1)) view++;
  }
  const last = shot(), loose = name === 'shell';
  if (!loose) {
    ok(last.g.distanceTo(rest.g) < 4e-4 && angle(last.gq, rest.gq) < 4e-3, `${tag}: the gun ends ${(last.g.distanceTo(rest.g) * 1000).toFixed(2)} mm, ${angle(last.gq, rest.gq).toFixed(4)} rad from rest`);
    for (const h of ['R', 'L']) ok(last[h].distanceTo(rest[h]) < 1e-3 && angle(last[h + 'q'], rest[h + 'q']) < 0.01 && last[h + 'f'].every((v, j) => Math.abs(v - rest[h + 'f'][j]) < 0.02), `${tag}: hand ${h} doesn't end where it began (${(last[h].distanceTo(rest[h]) * 1000).toFixed(1)} mm)`);
  }
  for (const k of Object.keys(top)) ok(top[k][0] <= MAX[k], `${tag}: ${({ hand: 'a hand moves at', turn: 'a hand turns at', finger: 'a finger bends at', gun: 'the gun moves at', gunTurn: 'the gun turns at', on: 'holding, a hand is this many mm into it:', by: 'passing, a hand goes this many mm into it:', spin: 'spinning, it goes this many mm into the open hand:', hands: 'hands into each other, mm:', wrist: 'a wrist bends' })[k]} ${top[k][0].toFixed(2)} (at ${pct(top[k][1])} ${top[k][2]}; most ${MAX[k]})`);
  ok(view > (N / 4) * 0.8, `${tag}: the gun is out of view ${pct(1 - view / (N / 4))} of the time`);

  // ---- magazines come and go out of sight ----
  const magSeen = () => { let n = 0; const m = d.mag2 && d.mag2.visible ? d.mag2 : u.mag; const b = new THREE.Box3().setFromObject(flat(m)); d.gun.updateMatrix(); m.updateMatrix(); for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) if (seen(new V3(x, y, z).applyMatrix4(m.matrix).applyMatrix4(d.gun.matrix))) n++; return n; };
  if (u.mag && c.newm) { const v = fresh(), k = c.newm.hand + 1e-3; for (let t = 0; t <= k; t += DT / dur) step(vm, state(name, t, dur)); step(vm, state(name, k, dur)); ok(!magSeen(), `${tag}: the new magazine appears in view`); }
  if (u.mag && c.old && !c.old.stay) { for (let t = 0; t < c.old.gone - 1e-3; t += DT / dur) step(vm, state(name, t, dur)); step(vm, state(name, c.old.gone - 1e-3, dur)); if (d.mag2) d.mag2.visible = false; ok(!magSeen(), `${tag}: the old magazine vanishes in view`); for (let i = 0; i < 40; i++) step(vm, {}); }

  // ---- the hand is there while the part moves ----
  if (c.part && !u.pump) { const T = c.L.find(e => e[2] === 'rack'); ok(T, `${tag}: nobody pulls it`); for (let i = 1; i < c.part.length; i++) { const [t0, a] = c.part[i - 1], [t1, b] = c.part[i]; if (b > a) ok(T && t0 >= T[0] - 1e-6 && t1 <= T[1] + 1e-6, `${tag}: it moves back at ${pct(t0)} with no hand on it`); if (b < a * 0.5 && T) ok(Math.abs(t0 - T[1]) < 0.012, `${tag}: let go at ${pct(T[1])}, it flies at ${pct(t0)}`); } }
  // ---- sounds with what you see ----
  const near = (t, L, w = 0.014) => L.some(q => Math.abs(q - t) <= w), sn = c.snd || [], gate = (L, v, dir) => { const o = []; for (let i = 1; i < (L || []).length; i++) if (dir > 0 ? L[i][1] > L[i - 1][1] : L[i][1] < L[i - 1][1]) o.push(L[i - 1][0], L[i][0]); return o; };
  const seat = [c.newm, c.old && c.old.stay ? c.old : null].filter(Boolean).map(m => m.gun[m.gun.length - 1][0]), back = gate(c.part, 0, 1), fwd = gate(c.part, 0, -1);
  const WHEN = { magSeat: seat, slideBack: back, handlePull: back, pumpBack: back, slideSlam: fwd, handleRelease: c.part ? fwd : (c.kicks || []).map(e => e[0]), boltLift: gate(c.lift, 0, 1), boltLock: gate(c.lift, 0, -1), boltBack: gate(c.pull, 0, 1), boltForward: gate(c.pull, 0, -1), magOut: c.old ? c.old.gun.map(e => e[0]) : [] };
  let prev = -1; for (const [t, s, g] of sn) { ok(t >= prev && t < 1 && g > 0 && g <= 1, `${tag}: sound ${s} at ${t}`); prev = t; if (WHEN[s]) ok(near(t, WHEN[s], s === 'pumpForward' ? 0.03 : 0.03), `${tag}: ${s} at ${t}, but it happens at ${WHEN[s].map(v => v.toFixed(3))}`); }
  if (name !== 'inspect') ok(sn.length > 1, `${tag}: hardly any sound`);
  if (seat.length && c.newm) ok(sn.some(e => e[1] === 'magSeat'), `${tag}: the magazine goes in without a sound`);
  if (back.length) ok(sn.some(e => /Back|Pull/.test(e[1])) && sn.some(e => /Slam|Release|Forward/.test(e[1])), `${tag}: racked without a sound`);
  console.log(`${id.padEnd(7)} ${name.padEnd(7)} ${dur.toFixed(2)} s | hand ${top.hand[0].toFixed(1)} m/s, turns ${top.turn[0].toFixed(0)}, fingers ${top.finger[0].toFixed(0)}, wrist ${top.wrist[0].toFixed(2)} | gun ${top.gun[0].toFixed(1)} m/s | into the gun: holding ${top.on[0].toFixed(1)} (${pct(top.on[1] || 0)} ${top.on[2]}), passing ${top.by[0].toFixed(1)} (${pct(top.by[1] || 0)} ${top.by[2]}), hands ${top.hands[0].toFixed(1)} (${pct(top.hands[1] || 0)})`);
}

// ---- cut short at any moment: nothing jumps ----
let z = 7; const rnd = () => (z = (z * 48271) % 2147483647) / 2147483647;
let worst = [0];
for (let i = 0; i < 40; i++) step(vm, {});
for (let run = 0; run < 24; run++) {
  const pick = clips[Math.floor(rnd() * clips.length)], c = A.clipFor(id, pick), stop = 0.05 + rnd() * 0.9; let was = null;
  for (let t = 0; t < c.dur * stop; t += DT) { step(vm, state(pick, t / c.dur, c.dur)); const s = shot(); if (was) for (const h of ['R', 'L', 'g']) { const v = s[h].distanceTo(was[h]) / DT; if (v > worst[0]) worst = [v, `${pick} from another, ${pct(t / c.dur)} ${h}`]; } was = s; }
  if (rnd() < 0.5) for (let t = 0; t < 0.12; t += DT) { step(vm, { fireT: t }); const s = shot(); for (const h of ['R', 'L', 'g']) { const v = s[h].distanceTo(was[h]) / DT; if (v > worst[0]) worst = [v, `${pick} cut at ${pct(stop)} by a shot, ${h}`]; } was = s; }
}
ok(worst[0] < 7, `${id}: cut short, something jumps: ${worst[0].toFixed(1)} m/s (${worst[1]})`);
if (VERBOSE) console.log('cut short, fastest', worst);
process.exit(bad ? 1 : 0);
