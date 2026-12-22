// How everyone else reloads (models.js animateModel + anim.js poseHeld), measured without a browser: every gun, every clip, 60 times
// a second on a whole player model. Hands stay on their arms and get where they should, elbows stay out of the body, nothing jumps
// (also when it is cut short, or the gun is switched half way), and afterwards everything is back as it was.
//   node check_reload.mjs [gun] [-v]
import './check_solid.mjs';
const THREE = await import('./three.module.js'), M = await import('./models.js'), A = await import('./anim.js'), { WEAPONS } = await import('./weapons.js');
const V3 = THREE.Vector3, VERBOSE = process.argv.includes('-v'), only = process.argv.slice(2).find(a => WEAPONS[a]);
let bad = 0; const said = new Set(), ok = (c, t) => { if (!c) { bad++; if (!said.has(t)) console.log('  FAIL', t); said.add(t); } };
const DT = 1 / 60, MAX = { hand: 6, elbow: 6, gun: 3.2, miss: 25, body: 20 };
const guns = Object.keys(WEAPONS).filter(id => WEAPONS[id].reload && (!only || id === only));
const P0 = new V3();
for (const id of guns) {
  const P = M.makePlayerModel('atk', 'Mara', false); M.setModelWeapon(P, id);
  const w = WEAPONS[id], names = w.reloadType === 'shell' ? ['shell', 'rack'] : ['tac', 'empty'], u = P.gunHolder.children[0].userData;
  const step = rl => M.animateModel(P, DT, { speed: 0, pitch: 0, reload: rl });
  const shot = () => {
    P.root.updateMatrixWorld(true); const s = {}, inv = P.armR.sh.parent.matrixWorld.clone().invert();
    for (const [h, arm] of [['R', P.armR], ['L', P.armL]]) {
      const on = arm.hand.userData.on; s[h] = on.localToWorld(on.userData.wrist.clone()).applyMatrix4(inv); s[h + 'o'] = on.getWorldPosition(new V3()).applyMatrix4(inv); s[h + 'e'] = arm.el.getWorldPosition(new V3()).applyMatrix4(inv); s[h + 'on'] = on;
      s[h + 'q'] = on.getWorldQuaternion(new THREE.Quaternion());
    }
    const g = P.gunHolder.children[0]; s.g = g.getWorldPosition(new V3()).applyMatrix4(inv); s.gq = g.getWorldQuaternion(new THREE.Quaternion()); s.inv = inv; return s;
  };
  for (let i = 0; i < 60; i++) step(null);
  const rest = shot(); const top = {}; const hit = (k, v, at) => { if (!top[k] || v > top[k][0]) top[k] = [v, at]; };
  const look = (s, was, at) => {
    for (const h of ['R', 'L']) {
      hit('hand', s[h].distanceTo(was[h]) / DT, at + ' ' + h); hit('elbow', s[h + 'e'].distanceTo(was[h + 'e']) / DT, at + ' ' + h);
      // how far the elbow is inside the body and its vest (the arms' space: the shoulders at x ±0.215, the front -z)
      const e = s[h + 'e']; hit('body', 1000 * Math.min(0.235 - (h === 'R' ? e.x : -e.x), 0.225 + e.z), at + ' ' + h);
    }
    hit('gun', s.g.distanceTo(was.g) / DT, at);
    // where the hand should be (the clip) and where the arm got to
    if (P.rlBusy && P.held) for (const h of ['R', 'L']) { const H = P.rlHands && P.rlHands[h]; if (H) hit('miss', 1000 * P0.copy(H.wrist).applyMatrix4(P.gunHolder.matrix).distanceTo(s[h + 'o']), at + ' ' + h); }
  };
  for (const name of names) {
    const loops = name === 'shell' ? 4 : 1, dur = name === 'rack' ? A.inspectLength(id, 'rack') : w.reload; let was = shot();
    for (const k of Object.keys(top)) delete top[k];
    for (let t = 0; t < dur * loops; t += DT) { step({ name, k: (t / dur) % 1 }); const s = shot(); look(s, was, `${name} ${(t / dur).toFixed(2)}`); was = s; }
    for (let t = 0; t < 1.2; t += DT) { step(null); const s = shot(); look(s, was, `${name} after ${t.toFixed(2)}`); was = s; }
    for (const h of ['R', 'L']) ok(was[h].distanceTo(rest[h]) < 0.004 && !P.rlBusy && was[h + 'on'] === rest[h + 'on'], `${id} ${name}: the ${h === 'R' ? 'right' : 'left'} hand ends ${(1000 * was[h].distanceTo(rest[h])).toFixed(1)} mm from where it was${P.rlBusy ? ', still busy' : ''}`);
    ok(was.g.distanceTo(rest.g) < 0.002, `${id} ${name}: the gun ends ${(1000 * was.g.distanceTo(rest.g)).toFixed(1)} mm off`);
    if (u.mag) ok(u.mag.visible && u.mag.position.distanceTo(P.held.rest.mag.p) < 1e-4 && !(P.held.mag2 && P.held.mag2.visible), `${id} ${name}: the magazine is not back in the gun`);
    for (const k of Object.keys(top)) ok(top[k][0] <= MAX[k], `${id} ${name}: ${k} ${top[k][0].toFixed(1)} at ${top[k][1]}`);
    console.log(`${id.padEnd(8)}${name.padEnd(6)}`, Object.keys(MAX).map(k => top[k] ? `${k} ${top[k][0].toFixed(1)}${VERBOSE ? ` (${top[k][1]})` : ''}` : '').filter(Boolean).join(' | '));
  }
  // cut short (they fired, switched, were hit) at any moment
  for (const k of Object.keys(top)) delete top[k];
  for (let c = 0.07; c < 1; c += 0.13) for (const name of names) {
    let was = shot(); for (let t = 0; t < c; t += DT / 1.5) { step({ name, k: t }); was = shot(); }
    for (let t = 0; t < 1; t += DT) { step(null); const s = shot(); look(s, was, `${name} cut at ${c.toFixed(2)} + ${t.toFixed(2)}`); was = s; }
    ok(was.L.distanceTo(rest.L) < 0.006 && was.R.distanceTo(rest.R) < 0.006, `${id} ${name} cut at ${c.toFixed(2)}: hands not back`);
  }
  for (const k of ['hand', 'gun']) ok(top[k][0] <= 8, `${id} cut short: ${k} ${top[k][0].toFixed(1)} at ${top[k][1]}`);
  // the gun is switched half way: the new one is whole and held as usual
  for (let t = 0; t < 0.4; t += DT) step({ name: names[0], k: t }); M.setModelWeapon(P, id === 'ak47' ? 'glock' : 'ak47'); for (let i = 0; i < 40; i++) step(null);
  ok(!P.rlBusy && P.armL.hand.userData.on.visible, `${id}: switched half way, hands not back`);
}
console.log(bad ? `${bad} FAILED` : 'reloading: all good');
process.exit(bad ? 1 : 0);
