// Plays every gun's first-person animations with no browser (the view-model block of game.js, simplified) and checks:
//   nothing turns too far (the gun's total turn on screen during draw, inspect, reloads, racks, shots and the
//   chamber check stays within the limits below; the Deagle spin and the spoon swing are tricks and left out),
//   no position or turn is ever NaN, every gun with a slide / charging handle / pump / bolt racks on the draw
//   (the part moves back and comes home), empty reloads rack, the inspect has a chamber check, and the parts are back
//   at rest afterwards, and no hand ever crumples (fingers pushed into each other, crossed over their neighbours,
//   one curled far tighter than the next, or the thumb sunk into the fingers), and no arm ever comes down from the top
//   of the screen. High and Low detail.
//   node check_anim.mjs          (add a weapon id to print its numbers, e.g. node check_anim.mjs ak47)
import { register } from 'node:module';
const THREE_URL = new URL('./three.module.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(
  `export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(THREE_URL)}, shortCircuit: true } : n(s, c); }`));
// tiny DOM stand-ins: the models draw their textures into canvases, which are not needed here
const ctx2d = new Proxy({}, { get: (t, k) => {
  if (k === 'measureText') return () => ({ width: 10 });
  if (k === 'createImageData' || k === 'getImageData') return (w, h) => ({ data: new Uint8ClampedArray((w | 0 || 1) * (h | 0 || 1) * 4), width: w, height: h });
  if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createPattern') return () => ({ addColorStop() {} });
  return k in t ? t[k] : () => {};
}, set: (t, k, v) => { t[k] = v; return true; } });
globalThis.document = { createElement: () => ({ width: 1, height: 1, getContext: () => ctx2d, style: {} }) };
globalThis.window = globalThis.window || { innerWidth: 1280, innerHeight: 720 };
globalThis.localStorage = { getItem: () => null, setItem() {} };

const THREE = await import('three');
const M = await import('./models.js');
const A = await import('./anim.js');
const Hd = await import('./hands.js');
const { WEAPONS } = await import('./weapons.js');

// the most the gun may turn on screen, in radians (about 30°, 40° and 35°)
const MAX = { pitch: 0.52, yaw: 0.7, roll: 0.6 };
const only = process.argv[2];
let bad = 0;
const ok = (c, t) => { if (!c) { bad++; console.log('  FAIL', t); } };
const HOLD = { pistol: [0.088, -0.088, -0.28, 0.1], smg: [0.11, -0.11, -0.25, 0.15], shotgun: [0.13, -0.125, -0.25, 0.18], rifle: [0.14, -0.13, -0.26, 0.2], sniper: [0.14, -0.135, -0.25, 0.18], bomb: [0, -0.14, -0.3], melee: [0.115, -0.135, -0.3, 0.1] };
// how crumpled a hand may look: fingers sunk into each other (m), the thumb into the fingers (m), a finger crossed
// over its neighbour (rad), one finger's whole curl past the next's (rad)
// how high an arm may reach on screen (1 = the top edge): no arm comes down from above
const SKY = 0.9, TOPF = 1 / Math.tan(68 * Math.PI / 360), va = new THREE.Vector3();
const KNOT = { fingers: 0.016, thumb: 0.018, cross: 0.35, curl: 2.6 };   // (a pinch on a bolt or handle: index loose, the rest tucked, comes to about 2.2; the Galil's fist round its left knob 2.5)
function crumple(P) {
  const B = [0, 1, 2, 3, 4].map(c => { const b = []; Hd.handBalls(P, c, (x, y, z, r) => b.push([x, y, z, r])); return b; });
  let fingers = 0, thumb = 0;
  for (let a = 0; a < 5; a++) for (let b = a + 1; b < 5; b++) for (let i = 0; i < B[a].length; i++) for (let j = 0; j < B[b].length; j++) {
    // (the balls by the knuckles sit side by side anyway)
    if (b < 4 ? (i < 2 || j < 2) : (i < 3 && j < 3)) continue;
    const p = B[a][i], q = B[b][j], d = p[3] + q[3] - Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    if (b < 4) fingers = Math.max(fingers, d); else thumb = Math.max(thumb, d);
  }
  let cross = 0, curl = 0;
  const s = [0, 1, 2, 3].map(c => P[7 + c * 4] + P[8 + c * 4] + P[9 + c * 4]);
  for (let c = 0; c < 3; c++) { cross = Math.max(cross, P[10 + c * 4] - P[6 + c * 4]); curl = Math.max(curl, Math.abs(s[c] - s[c + 1])); }
  return { fingers, thumb, cross, curl };
}
const qv = new THREE.Quaternion(), qt = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ');

function play(id, detail) {
  const w = WEAPONS[id];
  M.setModelDetail(detail);
  const vm = M.makeViewModel(id, 'def');
  vm.scale.setScalar(0.85);
  const u = vm.userData.parts, rest = vm.userData.rest;
  const rackable = !!u.charge && u.kind !== 'melee' && u.kind !== 'bomb';
  const H = HOLD[u.kind] || HOLD.rifle, dt = 1 / 60;
  const R = { z: 0, zv: 0, p: 0, pv: 0, r: 0, rv: 0 };
  let clock = 0, deployUntil = -1, inspectAt = -1, reloading = 0, reloadEmpty = false, lastFire = -99, mag = w.mag;
  const worst = {}, moved = {}, knot = {}, sky = {};
  // the finger pose each hand was last given
  const posed = {};
  for (const [hn, h] of [['left', vm.userData.handL], ['right', vm.userData.handR]]) {
    const rig = h.userData.rig, apply = rig.apply.bind(rig), r = posed[hn] = { P: null };
    rig.apply = (Q) => { r.P = Float32Array.from(Q); apply(Q); };
  }
  const step = (what) => {
    clock += dt;
    if (reloading > 0) { reloading -= dt; if (reloading <= 0) { reloading = 0; mag = w.mag; } }
    for (const [x, v, k, c] of [['z', 'zv', 190, 17], ['p', 'pv', 150, 13], ['r', 'rv', 110, 11]]) { R[v] += (-k * R[x] - c * R[v]) * dt; R[x] += R[v] * dt; }
    const draw = deployUntil > clock ? Math.min(1, (deployUntil - clock) / w.deploy) : 0;
    let P = A.drawPose(w.type, draw, rackable), trick = null, check = -1, magCheck = -1;
    if (inspectAt >= 0) {
      const ip = A.inspectPose(id, w.type, clock - inspectAt);
      if (!ip) inspectAt = -1;
      else {
        P = P.map((v, i) => v + ip[i]);
        trick = A.inspectTrick(id, w.type, clock - inspectAt);
        check = A.inspectCheck(id, w.type, clock - inspectAt, Math.sign(u.charge ? u.charge.x : 0));
        magCheck = A.inspectMag(id, w.type, clock - inspectAt, Math.sign(u.charge ? u.charge.x : 0));
      }
    }
    vm.position.set(H[0] + P[0], H[1] + P[1], H[2] + R.z + P[2]);
    vm.rotation.set(R.p + P[3], P[4], R.r + P[5]);
    const sinceShot = clock - lastFire;
    A.poseViewModel(vm, {
      reload: reloading > 0 && w.reloadType !== 'shell' ? 1 - reloading / w.reload : -1,
      shell: reloading > 0 && w.reloadType === 'shell' ? 1 - reloading / w.reload : -1,
      reloadEmpty, empty: mag === 0, fireT: sinceShot, hold: H, dt, trick,
      bolt: w.bolt && sinceShot < w.interval ? sinceShot / w.interval : -1,
      pump: id === 'mag7' && sinceShot > 0.12 && sinceShot < 0.12 + w.interval * 0.7 ? (sinceShot - 0.12) / (w.interval * 0.7) : -1,
      draw: draw > 0 ? 1 - draw : -1, drawRack: rackable, check, magCheck,
    });
    for (const [hn, r] of Object.entries(posed)) if (r.P) { const c = crumple(r.P), K = knot[what] || (knot[what] = {}); for (const k in c) if (!K[k] || c[k] > K[k][0]) K[k] = [c[k], hn, +(clock).toFixed(2)]; r.P = null; }
    // no arm comes down from the top of the screen (owner: "the arm is literally coming from the sky"): every arm
    // vertex in front of the eye stays below the top 5 % of a 16:9 screen at the game's 68° view
    vm.updateMatrixWorld(true);
    for (const k of ['armL', 'upperL', 'armR', 'upperR']) {
      const o = vm.userData[k]; if (!o || !o.visible) continue;
      o.traverse(m => { if (!m.isMesh || !m.visible || !m.geometry) return; const a = m.geometry.attributes.position;
        for (let i = 0; i < a.count; i += 3) { va.fromBufferAttribute(a, i).applyMatrix4(m.matrixWorld); if (va.z > -0.01) continue;
          const x = TOPF / (16 / 9) * va.x / -va.z, y = TOPF * va.y / -va.z;
          if (Math.abs(x) < 1 && y > (sky[what] || [-9])[0]) sky[what] = [y, k, +(clock).toFixed(2)]; } });
    }
    // the gun's whole turn on screen (the view model's and the gun's own), unless a trick is under way
    const g = vm.userData.gun;
    qv.setFromEuler(vm.rotation).multiply(qt.setFromEuler(g.rotation));
    e.setFromQuaternion(qv, 'YXZ');
    const W = worst[what] || (worst[what] = { pitch: 0, yaw: 0, roll: 0 });
    const spinning = trick && (Math.abs(trick.spin || 0) > 0.01 || Math.abs(trick.wrist || 0) > 0.01);
    // (only while the gun can be seen: the start of a draw is below the screen)
    if (!spinning && !(draw > 0.55)) { W.pitch = Math.max(W.pitch, Math.abs(e.x)); W.yaw = Math.max(W.yaw, Math.abs(e.y)); W.roll = Math.max(W.roll, Math.abs(e.z)); }
    for (const o of [vm, g, vm.userData.handL, vm.userData.handR]) for (const n of [o.position.x, o.position.y, o.position.z, o.rotation.x, o.rotation.y, o.rotation.z]) if (!Number.isFinite(n)) { ok(false, `${id} ${detail} ${what}: not a number`); return; }
    // how far the part a rack moves has gone back
    const part = u.slide ? u.slide.position.z - rest.slide.z : u.pump ? u.pump.position.z - rest.pump.z : u.bolt ? u.bolt.position.z - rest.bolt.p.z : u.handle ? u.handle.position.z - rest.handle.z : 0;
    moved[what] = Math.max(moved[what] || 0, part);
  };
  const run = (what, sec) => { for (let i = Math.round(sec / dt); i > 0; i--) step(what); };
  const atRest = () => {
    const near = (a, b) => a.distanceTo(b) < 1e-4;
    return (!u.slide || near(u.slide.position, rest.slide)) && (!u.pump || near(u.pump.position, rest.pump)) &&
      (!u.handle || near(u.handle.position, rest.handle)) && (!u.bolt || near(u.bolt.position, rest.bolt.p));
  };
  run('idle', 0.3);
  deployUntil = clock + w.deploy; run('draw', w.deploy + 0.3);
  inspectAt = clock; run('inspect', 6);
  if (w.reload && w.mag) {
    mag = Math.max(1, (w.mag / 2) | 0);
    reloading = w.reload; reloadEmpty = false; run('reload', w.reload + 0.4);
    if (w.reloadType !== 'shell') { mag = 0; reloading = w.reload; reloadEmpty = true; run('empty reload', w.reload + 0.4); }
    for (let i = 0; i < 3; i++) { lastFire = clock; recoilKick(); run('shots', Math.max(0.12, w.interval || 0.1)); }
    run('shots', 1.5);
  }
  function recoilKick() { A.recoilKick(R, w, Math.min(1.7, 0.45 + (w.damage * (w.pellets || 1)) / 70), () => 1); }
  return { worst, moved, knot, sky, rackable, atRest: atRest(), u };
}

const ids = Object.keys(WEAPONS).filter(id => !only || id === only);
for (const detail of ['high', 'low']) {
  for (const id of ids) {
    const r = play(id, detail);
    const w = WEAPONS[id];
    for (const [what, W] of Object.entries(r.worst)) {
      if (id === 'spoon' && what === 'draw') continue;
      for (const ax of ['pitch', 'yaw', 'roll']) ok(W[ax] <= MAX[ax], `${id} ${detail} ${what}: turns ${ax} ${W[ax].toFixed(2)} (most ${MAX[ax]})`);
    }
    if (r.rackable) {
      ok(r.moved.draw > 0.004, `${id} ${detail}: no rack on the draw (${(r.moved.draw || 0).toFixed(3)})`);
      ok(r.moved.inspect > 0.002, `${id} ${detail}: no chamber check in the inspect (${(r.moved.inspect || 0).toFixed(3)})`);
      if (w.reloadType !== 'shell' && w.mag && !r.u.boltCatch) ok(r.moved['empty reload'] > 0.004, `${id} ${detail}: no rack on an empty reload`);
    }
    ok(r.atRest, `${id} ${detail}: parts not back at rest`);
    for (const [what, K] of Object.entries(r.knot)) for (const [k, lim] of Object.entries(KNOT)) if (K[k]) ok(K[k][0] <= lim, `${id} ${detail} ${what}: ${K[k][1]} hand crumpled, ${k} ${K[k][0].toFixed(3)} (most ${lim}) at ${K[k][2]}s`);
    for (const [what, S] of Object.entries(r.sky)) ok(S[0] <= SKY, `${id} ${detail} ${what}: an arm (${S[1]}) comes down from the top of the screen (${S[0].toFixed(2)}, most ${SKY}) at ${S[2]}s`);
    if (only || process.env.VERBOSE) {
      console.log(id, detail, Object.entries(r.worst).map(([k, W]) => `${k} p${W.pitch.toFixed(2)} y${W.yaw.toFixed(2)} r${W.roll.toFixed(2)}`).join(' | '));
      console.log('   part travel', Object.entries(r.moved).map(([k, v]) => `${k} ${v.toFixed(3)}`).join(', '));
    }
  }
}
console.log(bad ? `${bad} FAILED` : `all good (${ids.length} weapons, High and Low)`);
process.exit(bad ? 1 : 0);
