// Kingdoms: the troops on your screen. Little toy-like people, all made in code and clearly different by type (a worker
// in a straw hat with an axe, a swordsman in mail with a helmet, sword and kite shield, a spearman with a kettle hat, a long
// spear and a round shield, an archer in a hood with a bow and a quiver). Their tunic, tabard, hood and shield are in their
// kingdom's colour.
// Hundreds of them are cheap: every type is drawn as a few InstancedMeshes, one per moving part (body, each leg, each arm),
// each in two versions (fixed colours, and the parts tinted with the kingdom's colour). Every frame each troop's parts get
// their matrices from where it is, which way it faces and how far its walk has got (legs and arms swing).
import * as THREE from 'three';
import { mergeParts } from './kdview.js';
import { KD_UNIT_IDS, ST } from './kdunits.js';

export const UNIT_SCALE = 1.25;            // the people are drawn a bit bigger than life, so they read from above
const CAP = 8 * 90;                        // most troops of one type on the map
const SKIN = 0xf1c9a1, DARK = 0x2a1d14, BOOT = 0x4a3020, WOOD = 0x8b5e34, STEEL = 0xc9ced6, IRON = 0x8e959e, WHITE = 0xffffff;
const HIP = [0.12, 0.78], SHOULDER = [0.31, 1.3];

const MR = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, seg = 8, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg);

// each type: parts per bone ('body', 'legL', 'legR', 'armL', 'armR'), each part [geometry, colour, matrix, tinted?]
function design(type) {
  const P = { body: [], legL: [], legR: [], armL: [], armR: [] };
  const add = (bone, g, c, m, tint = false) => P[bone].push([g, c, m, tint]);
  const trousers = { worker: 0x6b4a2c, swordsman: 0x55565f, spearman: 0x4f3d2b, archer: 0x3f5a36 }[type];
  const sleeve = { worker: 0xd2b184, swordsman: IRON, spearman: 0x8a6440, archer: 0x6b7a4a }[type];
  // legs (the hip is the pivot: they hang down from it) and boots
  for (const [bone, s] of [['legL', 1], ['legR', -1]]) {
    add(bone, box(0.16, 0.6, 0.18), trousers, MR(0, -0.32, 0));
    add(bone, box(0.18, 0.16, 0.27), BOOT, MR(0, -0.7, 0.035));
    void s;
  }
  // arms (the shoulder is the pivot) and hands
  for (const bone of ['armL', 'armR']) {
    add(bone, box(0.13, 0.48, 0.14), sleeve, MR(0, -0.23, 0));
    add(bone, new THREE.IcosahedronGeometry(0.075, 0), SKIN, MR(0, -0.52, 0));
  }
  // the body: torso, belt, neck, head, eyes
  add('body', new THREE.CylinderGeometry(0.06, 0.07, 0.1, 6), SKIN, MR(0, 1.4, 0));
  add('body', new THREE.IcosahedronGeometry(0.19, 1), SKIN, MR(0, 1.56, 0));
  for (const x of [-0.07, 0.07]) add('body', box(0.04, 0.05, 0.02), DARK, MR(x, 1.59, 0.178));
  add('body', box(0.46, 0.07, 0.28), 0x5a3a1e, MR(0, 0.82, 0));
  add('body', box(0.06, 0.05, 0.02), 0xd9b04a, MR(0, 0.82, 0.145));
  if (type === 'worker') {
    add('body', box(0.44, 0.56, 0.26), WHITE, MR(0, 1.08, 0), true);                 // tunic
    add('body', box(0.44, 0.14, 0.27), WHITE, MR(0, 0.72, 0), true);                 // its hem
    add('body', cyl(0.31, 0.03, 12), 0xe2c46a, MR(0, 1.71, 0));                      // straw hat
    add('body', cyl(0.12, 0.17, 10, 0.17), 0xd8b85a, MR(0, 1.8, 0));
    add('body', box(0.2, 0.22, 0.1), 0x9a7a4a, MR(0.2, 0.9, -0.12, 0, 0, 0.2));      // a pouch
    // an axe in the right hand, held forwards
    add('armR', cyl(0.028, 0.78, 6), WOOD, MR(0, -0.52, 0.28, Math.PI / 2));
    add('armR', box(0.04, 0.2, 0.16), STEEL, MR(0, -0.46, 0.6));
  } else if (type === 'swordsman') {
    add('body', box(0.44, 0.56, 0.26), IRON, MR(0, 1.08, 0));                        // mail
    add('body', box(0.4, 0.5, 0.03), WHITE, MR(0, 1.06, 0.14), true);                // tabard, front and back
    add('body', box(0.4, 0.5, 0.03), WHITE, MR(0, 1.06, -0.14), true);
    add('body', box(0.46, 0.18, 0.29), WHITE, MR(0, 0.7, 0), true);                  // its skirt
    add('body', cyl(0.205, 0.16, 10), STEEL, MR(0, 1.64, 0));                        // helmet
    add('body', new THREE.SphereGeometry(0.205, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), STEEL, MR(0, 1.71, 0));
    add('body', box(0.035, 0.14, 0.04), STEEL, MR(0, 1.57, 0.2));                    // nose guard
    for (const bone of ['armL', 'armR']) add(bone, box(0.17, 0.12, 0.18), STEEL, MR(0, -0.03, 0));   // pauldrons
    // sword: forwards and up out of the right hand
    add('armR', box(0.05, 0.08, 0.05), WOOD, MR(0, -0.52, 0.06));
    add('armR', box(0.22, 0.04, 0.06), 0xc9a24a, MR(0, -0.52, 0.12));
    add('armR', box(0.045, 0.1, 0.72), STEEL, MR(0, -0.52, 0.5));
    // kite shield on the left arm (outside), with a boss
    add('armL', box(0.06, 0.62, 0.44), WHITE, MR(0.11, -0.3, 0.06), true);
    add('armL', box(0.07, 0.66, 0.06), IRON, MR(0.115, -0.3, 0.06));
    add('armL', new THREE.IcosahedronGeometry(0.06, 0), STEEL, MR(0.15, -0.26, 0.06));
  } else if (type === 'spearman') {
    add('body', box(0.44, 0.56, 0.26), WHITE, MR(0, 1.08, 0), true);                 // tunic
    add('body', box(0.46, 0.4, 0.28), 0x8a6440, MR(0, 1.13, 0));                     // leather jerkin over it
    add('body', box(0.46, 0.16, 0.28), WHITE, MR(0, 0.71, 0), true);
    add('body', cyl(0.3, 0.03, 12), IRON, MR(0, 1.68, 0));                            // kettle hat
    add('body', new THREE.SphereGeometry(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), IRON, MR(0, 1.68, 0));
    // a long spear, upright in the right hand
    add('armR', cyl(0.026, 2.7, 6), WOOD, MR(0, -0.2, 0.06));
    add('armR', new THREE.ConeGeometry(0.06, 0.28, 6), STEEL, MR(0, 1.29, 0.06));
    // round shield
    add('armL', cyl(0.29, 0.05, 12), WHITE, MR(0.11, -0.3, 0.05, 0, 0, Math.PI / 2), true);
    add('armL', new THREE.IcosahedronGeometry(0.06, 0), STEEL, MR(0.15, -0.3, 0.05));
  } else if (type === 'archer') {
    add('body', box(0.44, 0.56, 0.26), WHITE, MR(0, 1.08, 0), true);                 // tunic
    add('body', box(0.46, 0.16, 0.28), WHITE, MR(0, 0.71, 0), true);
    add('body', new THREE.ConeGeometry(0.24, 0.42, 8), WHITE, MR(0, 1.74, -0.02, -0.2), true);   // hood
    add('body', box(0.42, 0.22, 0.05), WHITE, MR(0, 1.42, -0.12), true);              // its cape
    add('body', box(0.08, 0.6, 0.04), 0x5a3a1e, MR(0, 1.08, 0.14, 0, 0, 0.6));        // quiver strap
    add('body', cyl(0.07, 0.52, 8), WOOD, MR(0.12, 1.2, -0.19, 0.25, 0, -0.3));       // quiver
    for (const x of [0.06, 0.12, 0.18]) add('body', box(0.03, 0.08, 0.03), WHITE, MR(x, 1.5, -0.24, 0.25, 0, -0.3));
    // bow in the left hand: grip, two limbs bending back, the string
    add('armL', box(0.05, 0.14, 0.05), WOOD, MR(0, -0.52, 0.08));
    add('armL', box(0.035, 0.5, 0.035), WOOD, MR(0, -0.28, 0.02, -0.35));
    add('armL', box(0.035, 0.5, 0.035), WOOD, MR(0, -0.76, 0.02, 0.35));
    add('armL', box(0.008, 0.88, 0.008), 0xeeeeee, MR(0, -0.52, -0.1));
  }
  return P;
}

// how each type holds its arms (radians forward from hanging, at rest), and how much they swing walking
const POSE = {
  worker: { armL: [0, 1], armR: [-0.25, 0.5] },
  swordsman: { armL: [-0.55, 0.25], armR: [-0.35, 0.45] },
  spearman: { armL: [-0.5, 0.25], armR: [-0.2, 0.2] },
  archer: { armL: [-0.45, 0.3], armR: [0, 1] },
};

export class TroopView {
  constructor(scene, shadows = true) {
    this.scene = scene;
    this.types = {};
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    this.mat = mat;
    for (const type of KD_UNIT_IDS) {
      const P = design(type), parts = [];
      for (const bone of Object.keys(P)) for (const tint of [false, true]) {
        const list = P[bone].filter(p => p[3] === tint);
        if (!list.length) continue;
        const mesh = new THREE.InstancedMesh(mergeParts(list.map(([g, c, m]) => [g, c, m])), mat, CAP);
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = shadows && bone === 'body'; mesh.receiveShadow = false;
        if (tint) { mesh.setColorAt(0, new THREE.Color(1, 1, 1)); mesh.instanceColor.setUsage(THREE.DynamicDrawUsage); }
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        scene.add(mesh);
        parts.push({ bone, tint, mesh });
      }
      this.types[type] = { parts, list: [] };
    }
    // the rings under selected troops
    const rg = new THREE.RingGeometry(0.62, 0.82, 24);
    rg.rotateX(-Math.PI / 2);
    this.rings = new THREE.InstancedMesh(rg, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false }), CAP * 2);
    this.rings.count = 0; this.rings.frustumCulled = false; this.rings.renderOrder = 4;
    this.rings.setColorAt(0, new THREE.Color(1, 1, 1));
    scene.add(this.rings);
    // loads on workers' backs: a bundle of logs, a block of stone
    const logs = mergeParts([0, 1, 2].map(i => [cyl(0.09, 0.75, 6), WOOD, MR(-0.1 + (i % 2) * 0.2, 0.08 + (i === 2 ? 0.16 : 0), 0, 0, 0, Math.PI / 2)]));
    const block = mergeParts([[box(0.36, 0.3, 0.3), 0xa8a39a, MR(0, 0.1, 0, 0.2, 0.3, 0)], [box(0.42, 0.06, 0.06), 0x6b4a2c, MR(0, 0.3, 0)]]);
    this.loads = { [ST.carryWood]: new THREE.InstancedMesh(logs, mat, CAP), [ST.carryStone]: new THREE.InstancedMesh(block, mat, CAP) };
    for (const l of Object.values(this.loads)) { l.count = 0; l.frustumCulled = false; l.castShadow = shadows; scene.add(l); }
    this.m = new THREE.Matrix4(); this.l = new THREE.Matrix4(); this.o = new THREE.Matrix4();
    this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(UNIT_SCALE, UNIT_SCALE, UNIT_SCALE);
    this.up = new THREE.Vector3(0, 1, 0); this.c = new THREE.Color();
  }
  // a troop appears / goes (u: the screen's record of it, with .type and .col)
  add(u) {
    const T = this.types[u.type];
    if (!T || T.list.length >= CAP) return;
    u.slot = T.list.length;
    T.list.push(u);
    this.c.set(u.col);
    for (const p of T.parts) if (p.tint) { p.mesh.setColorAt(u.slot, this.c); p.mesh.instanceColor.needsUpdate = true; }
  }
  remove(u) {
    const T = this.types[u.type];
    if (!T || u.slot == null || T.list[u.slot] !== u) return;
    const last = T.list.pop();
    if (last !== u) {
      T.list[u.slot] = last; last.slot = u.slot;
      this.c.set(last.col);
      for (const p of T.parts) if (p.tint) { p.mesh.setColorAt(last.slot, this.c); p.mesh.instanceColor.needsUpdate = true; }
    }
    u.slot = null;
  }
  // every frame: each troop's parts from where it stands (u.rx, u.ry, u.rz, u.rh) and its walk (u.walk, u.amp). grow: drawn
  // bigger when the camera is far away, so they stay easy to see
  update(selected = [], grow = 1) {
    const { m, l, o, q, v, s, up } = this;
    s.setScalar(UNIT_SCALE * grow);
    const loadN = { [ST.carryWood]: 0, [ST.carryStone]: 0 };
    for (const type of KD_UNIT_IDS) {
      const T = this.types[type], pose = POSE[type];
      for (const p of T.parts) p.mesh.count = T.list.length;
      T.list.forEach((u, i) => {
        q.setFromAxisAngle(up, u.rh);
        v.set(u.rx, u.ry, u.rz);
        m.compose(v, q, s);
        if (u.fall) { l.makeRotationX(-Math.min(1, u.fall) * Math.PI / 2); m.multiply(l); }
        const sw = Math.sin(u.walk) * u.amp;
        for (const p of T.parts) {
          if (p.bone === 'body') { p.mesh.setMatrixAt(i, m); continue; }
          const leg = p.bone === 'legL' || p.bone === 'legR', left = p.bone === 'legL' || p.bone === 'armL';
          let a;
          if (leg) a = (left ? sw : -sw) * 0.7;
          else { const [base, k] = pose[p.bone]; a = base + (left ? -sw : sw) * 0.6 * k + (u.act && !left ? Math.sin(u.act) * 0.9 : 0); }
          l.makeRotationX(a);
          l.setPosition(left ? (leg ? HIP[0] : SHOULDER[0]) : -(leg ? HIP[0] : SHOULDER[0]), leg ? HIP[1] : SHOULDER[1], 0);
          o.multiplyMatrices(m, l);
          p.mesh.setMatrixAt(i, o);
        }
        const L = this.loads[u.st];
        if (L) { l.makeTranslation(0, 1.12, -0.27); o.multiplyMatrices(m, l); L.setMatrixAt(loadN[u.st]++, o); }
      });
      for (const p of T.parts) p.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const [st, L] of Object.entries(this.loads)) { L.count = loadN[st]; L.instanceMatrix.needsUpdate = true; }
    // selection rings
    const R = this.rings;
    let n = 0;
    for (const [u, col] of selected) {
      if (n >= R.instanceMatrix.count) break;
      v.set(u.rx, u.ry + 0.08, u.rz);
      m.compose(v, q.identity(), s);
      R.setMatrixAt(n, m);
      R.setColorAt(n, this.c.set(col));
      n++;
    }
    R.count = n;
    R.instanceMatrix.needsUpdate = true;
    if (R.instanceColor) R.instanceColor.needsUpdate = true;
  }
  setShadows(on) { for (const T of Object.values(this.types)) for (const p of T.parts) p.mesh.castShadow = on && p.bone === 'body'; for (const L of Object.values(this.loads)) L.castShadow = on; }
  dispose() {
    for (const T of Object.values(this.types)) for (const p of T.parts) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.dispose(); }
    this.scene.remove(this.rings); this.rings.geometry.dispose(); this.rings.material.dispose(); this.rings.dispose();
    for (const L of Object.values(this.loads)) { this.scene.remove(L); L.geometry.dispose(); L.dispose(); }
    this.mat.dispose();
  }
}
