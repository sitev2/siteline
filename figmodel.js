// The Courtyard's figure: how it looks and moves on the players' screens (figure.js is its brain, on the host).
// Our own design (owner's brief: "a tall black humanoid made of flat polygons"): about 2.6 m of matt black, cut
// into flat facets like folded card, too thin, with arms that hang past its knees and long three-fingered hands. The
// head is a flat-cut shard with no face at all, tipped a little to one side. It walks slowly and evenly, runs with
// both arms reaching out in front, stops dead when it sees you (the head snaps round first), bends down to look out
// of windows, ducks under door frames, pushes doors open or hammers them in, and pulls the one it catches apart.
import * as THREE from 'three';

const H = { hip: 1.36, thigh: 0.66, shin: 0.64, torso: 0.8, neck: 0.13, uarm: 0.72, farm: 0.68, hand: 0.27 };

// a faceted, tapering prism hanging down from its top (sides: how many flat faces)
function shard(len, r0, r1, sides = 5, twist = 0.3) {
  const g = new THREE.CylinderGeometry(r0, r1, len, sides, 1);
  g.rotateY(twist);
  g.translate(0, -len / 2, 0);
  return g.toNonIndexed();
}

export function makeFigureModel() {
  const skin = new THREE.MeshStandardMaterial({ color: '#08080a', roughness: 0.52, metalness: 0.18, flatShading: true });
  const deep = new THREE.MeshStandardMaterial({ color: '#030304', roughness: 0.8, metalness: 0.05, flatShading: true });
  const add = (p, geo, mat = skin, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, mat); o.position.set(x, y, z); o.castShadow = true; p.add(o); return o; };
  const grp = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };

  const root = new THREE.Group();
  const hips = grp(root, 0, H.hip, 0);
  // pelvis: a flat wedge
  const pel = add(hips, new THREE.CylinderGeometry(0.17, 0.13, 0.22, 5, 1).toNonIndexed());
  pel.scale.set(1.15, 1, 0.7);
  // legs: long thin shards, a sharp knee, a flat blade of a foot
  const legs = [-1, 1].map(s => {
    const thigh = grp(hips, s * 0.1, -0.04, 0);
    add(thigh, shard(H.thigh, 0.092, 0.056, 5, s * 0.4));
    const knee = grp(thigh, 0, -H.thigh, 0);
    add(knee, new THREE.OctahedronGeometry(0.065, 0), deep).scale.set(1, 1.3, 1.2);
    add(knee, shard(H.shin, 0.062, 0.036, 4, s * 0.2));
    const ankle = grp(knee, 0, -H.shin, 0);
    const foot = add(ankle, new THREE.CylinderGeometry(0.02, 0.05, 0.26, 4, 1).toNonIndexed(), skin, 0, -0.03, -0.08);
    foot.rotation.x = Math.PI / 2; foot.scale.set(1.4, 1, 0.5);
    return { thigh, knee, ankle };
  });
  // body: a tall narrow chest that widens to sharp shoulders, the waist pinched
  const spine = grp(hips, 0, 0.06, 0);
  const waist = add(spine, new THREE.CylinderGeometry(0.13, 0.15, 0.34, 5, 1).toNonIndexed(), skin, 0, 0.17, 0);
  waist.scale.set(1, 1, 0.72);
  const chest = grp(spine, 0, 0.36, 0);
  const rib = add(chest, new THREE.CylinderGeometry(0.28, 0.14, 0.46, 6, 1).toNonIndexed(), skin, 0, 0.21, 0);
  rib.scale.set(1, 1, 0.56); rib.rotation.y = 0.12;
  add(chest, new THREE.OctahedronGeometry(0.06, 0), deep, 0, 0.3, -0.08).scale.set(1.6, 2.2, 0.5);    // (a hollow at the breastbone)
  // arms: hang from sharp shoulder points almost to the knees; three long fingers and a thumb spur
  const arms = [-1, 1].map(s => {
    const sh = grp(chest, s * 0.3, 0.4, 0);
    add(sh, new THREE.TetrahedronGeometry(0.07, 0), skin, s * 0.02, 0.02, 0).rotation.set(0.4, s * 0.6, 0.3);
    add(sh, shard(H.uarm, 0.064, 0.044, 4, s * 0.5));
    const el = grp(sh, 0, -H.uarm, 0);
    add(el, new THREE.OctahedronGeometry(0.04, 0), deep).scale.set(1, 1.4, 1);
    add(el, shard(H.farm, 0.05, 0.032, 4, -s * 0.3));
    const wr = grp(el, 0, -H.farm, 0);
    add(wr, new THREE.CylinderGeometry(0.045, 0.03, 0.09, 4, 1).toNonIndexed(), skin, 0, -0.04, 0).scale.set(1, 1, 0.45);
    const fingers = [-1, 0, 1].map(k => {
      const f = grp(wr, k * 0.022, -0.08, 0);
      add(f, shard(H.hand - Math.abs(k) * 0.04, 0.011, 0.004, 3, k));
      f.rotation.z = k * 0.07 * s;
      return f;
    });
    const thumb = grp(wr, -s * 0.03, -0.06, -0.02);
    add(thumb, shard(0.1, 0.01, 0.004, 3));
    thumb.rotation.set(-0.5, 0, s * 0.5);
    return { sh, el, wr, fingers, thumb, side: s };
  });
  // neck and head: a thin stalk and a long flat-cut shard of a head, no face
  const neck = grp(chest, 0, 0.44, 0.01);
  add(neck, new THREE.CylinderGeometry(0.035, 0.05, H.neck, 4, 1).toNonIndexed(), skin, 0, H.neck / 2, 0);
  const head = grp(neck, 0, H.neck, 0);
  const skull = add(head, new THREE.OctahedronGeometry(0.15, 0), skin, 0, 0.14, -0.015);
  skull.scale.set(0.72, 1.32, 0.86); skull.rotation.set(0.12, 0.45, 0.05);
  const jaw = add(head, new THREE.TetrahedronGeometry(0.1, 0), skin, 0, 0.03, -0.05);
  jaw.scale.set(0.8, 0.9, 0.7); jaw.rotation.set(0.6, 0.3, 0.2);
  root.traverse(o => { if (o.isMesh) o.frustumCulled = true; });

  return {
    root, hips, spine, chest, neck, head, legs, arms,
    handL: arms[0].wr, handR: arms[1].wr,
    monster: true, figure: true,
    t: 0, nt: 0, mode: 'idle', phase: 0, s: {}, twitch: 0, twitchAt: 1.5, stepHit: false, lastFoot: 0,
  };
}

// o: { speed (m/s), mode (figure.js: idle look walk search run notice open force window catch), duck (0…1 under a
// door frame), lookYaw (its head, at whoever it is after: an angle from straight ahead) }
export function animateFigure(m, dt, o = {}) {
  const mode = o.mode || 'idle', speed = o.speed || 0;
  m.t += dt;
  if (mode !== m.mode) { m.mode = mode; m.nt = 0; }
  m.nt += dt;
  // every joint eases to where it is going; fast: when its head snaps onto someone, or it tears
  const S = m.s;
  const go = (key, target, rate) => { const c = S[key] ?? target; S[key] = c + (target - c) * Math.min(1, dt * rate); return S[key]; };
  const run = mode === 'run', walk = mode === 'walk' || mode === 'search' || run;
  const moving = walk && speed > 0.25;
  // its stride: long and even; the step clock follows how fast it really moves (its feet don't slide)
  const stride = run ? 1.9 : 1.25;
  if (moving) {
    const before = Math.floor(m.phase * 2);
    m.phase += dt * speed / (stride * 2);
    if (Math.floor(m.phase * 2) !== before) m.stepHit = true;
  }
  const ph = m.phase * Math.PI * 2, sw = moving ? Math.sin(ph) : 0, cw = moving ? Math.cos(ph) : 0;
  const amp = moving ? (run ? 0.62 : 0.42) * Math.min(1, speed / (run ? 3 : 1.2)) : 0;
  // now and then (standing still) one part twitches: a small sharp turn of the head
  m.twitchAt -= dt;
  if (m.twitchAt <= 0) { m.twitch = (Math.random() - 0.5) * 0.9; m.twitchAt = 1.2 + Math.random() * 3.5; }
  const still = mode === 'idle' || mode === 'look';
  const duck = Math.min(1, o.duck || 0);
  const catchT = mode === 'catch' ? m.nt : -1, tear = catchT > 0.72 && catchT < 1.4;

  // hips and lean
  const bob = moving ? -Math.abs(Math.cos(ph)) * (run ? 0.06 : 0.035) : 0;
  const bend = mode === 'window' ? 0.62 : mode === 'force' ? 0.3 + Math.max(0, Math.sin(m.nt * 14)) * 0.16 : mode === 'open' ? 0.18 : run ? 0.32 : walk ? 0.1 : mode === 'catch' ? 0.12 : 0.05;
  m.hips.position.y = H.hip + bob - go('drop', duck * 0.3 + (mode === 'window' ? 0.12 : 0), 6);
  m.spine.rotation.x = -go('bend', bend + duck * 0.42, mode === 'force' ? 22 : 5);
  m.spine.rotation.y = go('twist', moving ? sw * 0.12 : 0, 8);
  m.spine.rotation.z = go('lean', still ? 0.03 : 0, 3);
  m.chest.rotation.x = -go('hunch', 0.1 + (run ? 0.06 : 0), 4);

  // legs (a hanging part turns forward with a positive angle): the thigh swings, the knee folds back as the foot
  // comes forward; bent when it ducks under a door frame or bends down at a window
  m.legs.forEach((L, i) => {
    const s = i ? 1 : -1;
    const kneeBend = moving ? Math.max(0, cw * s) * (run ? 1.15 : 0.75) + 0.08 : 0.05;
    L.thigh.rotation.x = go('th' + i, sw * s * amp + duck * 0.55 + (mode === 'window' ? 0.3 : 0), 12);
    L.knee.rotation.x = -go('kn' + i, kneeBend + duck * 0.95 + (mode === 'window' ? 0.4 : 0), 12);
    L.ankle.rotation.x = go('an' + i, 0.05 + duck * 0.35, 8);
    L.thigh.rotation.z = s * 0.035;
  });

  // arms (forward = a positive angle; out to the side = side × a positive angle)
  const look = Math.max(-1.6, Math.min(1.6, o.lookYaw || 0));
  m.arms.forEach((A, i) => {
    const s = A.side;
    let shX = -0.04, shZ = s * 0.06, elX = 0.12, grip = 0.25, rate = 6;
    if (moving && !run) { shX = -sw * s * 0.5 * amp + 0.02; elX = 0.12 + Math.max(0, -sw * s) * 0.25; }
    if (run) { shX = 1.25 - sw * s * 0.12; shZ = s * 0.12; elX = 0.25; grip = 0.55; }
    if (mode === 'notice') { shX = 0.3; shZ = s * 0.22; elX = 0.4; grip = 0.75; rate = 14; }
    if (mode === 'window') { shX = 0.75; shZ = s * 0.16; elX = 0.35; grip = 0.4; }
    if (mode === 'open' && s > 0) { shX = 1.25; elX = 0.3; grip = 0.1; }
    if (mode === 'force') { const hit = Math.max(0, Math.sin(m.nt * 14)); shX = 1.3 + hit * 0.25; shZ = s * 0.1; elX = 0.2 + hit * 0.35; grip = 0.85; rate = 20; }
    if (mode === 'catch') {
      // arms out in front, hands together, holding them up; then they pull apart, hard; then they hang again
      if (catchT < 0.72) { shX = 1.2; shZ = s * -0.08; elX = 0.3; grip = 0.9; rate = 12; }     // (hands ~1.3 m out, ~1.9 m up)
      else if (tear) { shX = 1.15; shZ = s * 1.2; elX = 0.08; grip = 0.9; rate = 24; }
      else { shX = 0.15; shZ = s * 0.25; elX = 0.3; grip = 0.5; rate = 3; }
    }
    if (duck > 0.2 && !run && mode !== 'catch') shX += duck * 0.3;
    A.sh.rotation.x = go('shx' + i, shX, rate);
    A.sh.rotation.z = go('shz' + i, shZ, rate);
    A.el.rotation.x = go('elx' + i, elX, rate);
    A.wr.rotation.x = go('wr' + i, mode === 'window' ? -0.7 : 0.08, 6);
    const g = go('grip' + i, grip, rate);
    A.fingers.forEach((f, k) => { f.rotation.x = g * (0.8 + k * 0.1); });
  });

  // head (down = a negative angle): tipped a little to one side; at whoever it is after; scanning when it looks
  // about; a twitch now and then
  let hy = 0, hx = -0.08, hz = 0.12, hrate = 6;
  if (mode === 'notice' || mode === 'run' || (mode === 'catch' && catchT < 0.72)) { hy = look; hz = mode === 'notice' ? 0.38 : 0.16; hrate = mode === 'notice' ? 26 : 10; }
  else if (mode === 'look' || mode === 'search') hy = Math.sin(m.t * (mode === 'look' ? 0.9 : 1.6)) * 0.9;
  else if (still) { hy = m.twitch; hrate = 30; }
  if (mode === 'window') { hx = 0.5; hy = Math.sin(m.t * 0.35) * 0.35; }       // (bent down, looking out)
  if (mode === 'catch' && catchT >= 0.72) { hx = -0.4; hz = 0.3; }
  if (run) hx = 0.12;
  hx -= duck * 0.35;
  m.neck.rotation.y = go('hy', hy, hrate);
  m.neck.rotation.x = go('hx', hx, hrate);
  m.head.rotation.z = go('hz', hz, hrate);
}
