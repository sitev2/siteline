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

const MR = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (r, h, seg = 8, r2 = r) => new THREE.CylinderGeometry(r2, r, h, seg);
// a box stretched from point a to point b (oars, ropes), w thick
const stick = (a, b, w) => {
  const A = new THREE.Vector3(...a), D = new THREE.Vector3(...b).sub(A), len = D.length();
  return [box(w, w, len), new THREE.Matrix4().compose(A.addScaledVector(D, 0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), D.normalize()), new THREE.Vector3(1, 1, 1))];
};
// a ship's hull (bow towards +z): rings across it from the stern to the bow, each a gunwale, a bilge and the keel on
// both sides. len / beam / depth in metres; y0 = the gunwale's height amidships (the sheer rises towards both ends).
// inner: the inside of the hull (a lighter wood) instead of the outside. Triangles face outwards (inwards for inner).
function hullGeo(len, beam, depth, y0, inner = false, stern = 0.55) {
  const STA = 14, ring = [];
  for (let k = 0; k <= STA; k++) {
    const t = k / STA, z = -len / 2 + t * len;
    // half-beam: a rounded stern, full amidships, drawn to a point at the bow
    const w = (beam / 2) * (t < 0.3 ? stern + (1 - stern) * Math.sin((t / 0.3) * Math.PI / 2) : t < 0.62 ? 1 : Math.cos(((t - 0.62) / 0.38) * Math.PI / 2) ** 0.85) * (inner ? 0.9 : 1);
    const sheer = y0 + 0.16 * len * ((t - 0.45) ** 2) * (t > 0.45 ? 1.4 : 1);
    const keel = y0 - depth * (t > 0.85 ? 1 - (t - 0.85) / 0.15 * 0.6 : 1) + (inner ? depth * 0.25 : 0);
    const bil = y0 - depth * 0.62 + (inner ? depth * 0.1 : 0);
    ring.push([[-w, sheer, z], [-w * 0.82, bil, z], [0, keel, z], [w * 0.82, bil, z], [w, sheer, z]]);
  }
  const P = [];
  const tri = (a, b, c) => { if (inner) P.push(...a, ...b, ...c); else P.push(...a, ...c, ...b); };
  for (let k = 0; k < STA; k++) for (let i = 0; i < 4; i++) {
    const a = ring[k][i], b = ring[k][i + 1], c = ring[k + 1][i + 1], d = ring[k + 1][i];
    tri(a, c, b); tri(a, d, c);
  }
  // the transom (the flat stern)
  if (!inner) {
    const r = ring[0]; tri(r[0], r[1], r[2]); tri(r[0], r[2], r[4]); tri(r[2], r[3], r[4]);
    // the gunwale: a rim from the outside of the planks to the inside (you looked down between the two)
    for (let k = 0; k < STA; k++) for (const s of [0, 4]) {
      const a = ring[k][s], b = ring[k + 1][s], a2 = [a[0] * 0.89, a[1], a[2]], b2 = [b[0] * 0.89, b[1], b[2]];
      if (s) { tri(a, b, b2); tri(a, b2, a2); } else { tri(a, b2, b); tri(a, a2, b2); }
    }
    const [w, y, z] = r[4]; tri([-w * 0.89, y, z], [w * 0.89, y, z + 0.08], [w * 0.89, y, z]); tri([-w * 0.89, y, z], [-w * 0.89, y, z + 0.08], [w * 0.89, y, z + 0.08]);
  } else {
    // the inside of the stern
    const r = ring[0].map(p => [p[0] * 1.06, p[1], p[2] + 0.08]); tri(r[0], r[1], r[2]); tri(r[0], r[2], r[4]); tri(r[2], r[3], r[4]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  return g;
}
// the same surface seen from its other side (a lining)
function insideOut(geo) {
  const g = geo.toNonIndexed(), p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < p.count; i += 3) for (const a of [p, n]) { const x = a.getX(i + 1), y = a.getY(i + 1), z = a.getZ(i + 1); a.setXYZ(i + 1, a.getX(i + 2), a.getY(i + 2), a.getZ(i + 2)); a.setXYZ(i + 2, x, y, z); }
  for (let i = 0; i < n.count; i++) n.setXYZ(i, -n.getX(i), -n.getY(i), -n.getZ(i));
  return g;
}
// a flat deck inside a hull at height y (the same plan as hullGeo, a little narrower), from z0 to z1 along it
function deckGeo(len, beam, y, z0 = -len / 2, z1 = len / 2, shrink = 0.86, stern = 0.55) {
  const STA = 12, P = [], hw = (z) => {
    const t = (z + len / 2) / len;
    return (beam / 2) * shrink * (t < 0.3 ? stern + (1 - stern) * Math.sin((t / 0.3) * Math.PI / 2) : t < 0.62 ? 1 : Math.max(0, Math.cos(((t - 0.62) / 0.38) * Math.PI / 2)) ** 0.85);
  };
  for (let k = 0; k < STA; k++) {
    const za = z0 + (z1 - z0) * k / STA, zb = z0 + (z1 - z0) * (k + 1) / STA, wa = hw(za), wb = hw(zb);
    P.push(-wa, y, za, wb, y, zb, wa, y, za, -wa, y, za, -wb, y, zb, wb, y, zb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  return g;
}

// each type: parts per bone ('body', 'legL', 'legR', 'armL', 'armR'), each part [geometry, colour, matrix, tinted?]
function designFoot(type) {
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
  add('body', box(0.485, 0.07, 0.32), 0x5a3a1e, MR(0, 0.82, 0));                      // (wider than every coat: they flickered)
  add('body', box(0.06, 0.05, 0.02), 0xd9b04a, MR(0, 0.82, 0.16));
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
    // hood: round the back and sides of the head, open at the face, with a drooping point; its cape lies on the shoulders
    const hood = new THREE.SphereGeometry(0.228, 12, 7, Math.PI / 2 + 0.85, Math.PI * 2 - 1.7, 0, Math.PI * 0.74);
    add('body', hood, WHITE, MR(0, 1.57, -0.005), true);
    add('body', insideOut(hood).scale(0.975, 0.975, 0.975), 0x8c8c8c, MR(0, 1.57, -0.005), true);                 // its lining
    add('body', new THREE.ConeGeometry(0.18, 0.34, 8), WHITE, MR(0, 1.85, -0.07, -0.4), true);
    add('body', new THREE.CylinderGeometry(0.15, 0.27, 0.12, 8).scale(1, 1, 0.68), WHITE, MR(0, 1.41, 0), true);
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

// the rest (stage 4): a knight on his horse, a crossbowman, the siege engines and the ships. Bones as for people, plus the
// horse's back legs (legBL, legBR); a siege engine's moving arm is 'armR'; ships are one body
function design(type) {
  if (FOOT.has(type)) return designFoot(type);
  const P = { body: [], legL: [], legR: [], legBL: [], legBR: [], armL: [], armR: [] };
  const add = (bone, g, c, m, tint = false) => P[bone].push([g, c, m, tint]);
  const BROWN = 0x7a4f2e, HORSE = 0x8a5a36, MANE = 0x3a2518, CLOTH = 0xf0e6d0;
  if (type === 'knight') {
    // the horse: body, neck, head, tail, a cloth over it in the kingdom's colour; legs swing in diagonal pairs
    add('body', box(0.62, 0.62, 1.5), HORSE, MR(0, 1.2, 0));
    add('body', box(0.3, 0.75, 0.34), HORSE, MR(0, 1.65, 0.75, 0.6));          // (it leans forwards, up to the head)
    add('body', box(0.26, 0.3, 0.58), HORSE, MR(0, 1.95, 1.08, 0.2));
    add('body', box(0.08, 0.6, 0.12), MANE, MR(0, 1.78, 0.58, 0.6));
    for (const x of [-0.08, 0.08]) add('body', box(0.06, 0.13, 0.05), HORSE, MR(x, 2.14, 0.9));
    add('body', box(0.14, 0.55, 0.12), MANE, MR(0, 1.05, -0.8, 0.5));
    add('body', box(0.7, 0.5, 1.3), WHITE, MR(0, 1.12, -0.05), true);            // caparison
    add('body', box(0.48, 0.12, 0.6), 0x5a3a1e, MR(0, 1.55, -0.05));            // saddle
    // the rider: seated, legs down the horse's sides, mail and a tabard, a helmet with a plume
    for (const x of [-0.34, 0.34]) add('body', box(0.14, 0.55, 0.2), 0x55565f, MR(x, 1.35, 0.05));
    add('body', box(0.42, 0.5, 0.26), IRON, MR(0, 1.95, -0.05));
    add('body', box(0.38, 0.44, 0.03), WHITE, MR(0, 1.93, 0.09), true);
    add('body', new THREE.IcosahedronGeometry(0.18, 1), STEEL, MR(0, 2.38, -0.05));
    add('body', box(0.3, 0.05, 0.03), DARK, MR(0, 2.4, 0.12));                    // the visor's slit
    add('body', new THREE.ConeGeometry(0.07, 0.35, 6), WHITE, MR(0, 2.62, -0.1, -0.4), true);   // plume
    // horse legs: front ones at z +0.55, back at −0.55 (pivots at each hip)
    for (const bone of ['legL', 'legR', 'legBL', 'legBR']) { add(bone, box(0.15, 0.95, 0.17), HORSE, MR(0, -0.47, 0)); add(bone, box(0.17, 0.12, 0.2), MANE, MR(0, -0.92, 0.02)); }
    // arms: a lance forward in the right, the reins in the left; a shield
    for (const bone of ['armL', 'armR']) { add(bone, box(0.12, 0.42, 0.13), IRON, MR(0, -0.2, 0)); add(bone, new THREE.IcosahedronGeometry(0.07, 0), 0x3a3a3a, MR(0, -0.44, 0)); }
    add('armR', cyl(0.03, 3, 6), WOOD, MR(0, -0.44, 0.9, Math.PI / 2 - 0.15));
    add('armR', new THREE.ConeGeometry(0.06, 0.3, 6), STEEL, MR(0, -0.22, 2.4, Math.PI / 2 - 0.15));
    add('armL', box(0.06, 0.55, 0.42), WHITE, MR(0.1, -0.25, 0.05), true);
  } else if (type === 'crossbowman') {
    const P2 = designFoot('archer');
    for (const b of Object.keys(P2)) P[b] = P2[b].filter(p => !(b === 'armL') && !(b === 'body' && p[3] && p[2].elements[13] > 1.5));   // (no bow, no hood)
    for (const bone of ['armL']) { add(bone, box(0.13, 0.48, 0.14), 0x6b7a4a, MR(0, -0.23, 0)); add(bone, new THREE.IcosahedronGeometry(0.075, 0), SKIN, MR(0, -0.52, 0)); }
    add('body', cyl(0.3, 0.03, 12), IRON, MR(0, 1.68, 0));                             // kettle hat
    add('body', new THREE.SphereGeometry(0.2, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2), IRON, MR(0, 1.68, 0));
    add('body', box(0.47, 0.5, 0.29), 0xc9b48a, MR(0, 1.1, 0));                       // padded jacket
    add('body', box(0.3, 0.4, 0.04), WHITE, MR(0, 1.12, 0.15), true);
    // the crossbow, held forward in the right hand: a stock and the bow across its front
    add('armR', box(0.07, 0.08, 0.7), WOOD, MR(0, -0.5, 0.28));
    add('armR', box(0.7, 0.05, 0.05), 0x5a5a5a, MR(0, -0.48, 0.58));
  } else if (type === 'ram') {
    // a wheeled frame with a sloping roof, the log (with an iron head) hanging under it on ropes
    add('body', box(1.3, 0.16, 3.2), BROWN, MR(0, 0.45, 0));
    for (const x of [-0.72, 0.72]) for (const z of [-1.1, 1.1]) add('body', cyl(0.42, 0.14, 10), 0x5a3a20, MR(x, 0.42, z, 0, 0, Math.PI / 2));
    for (const x of [-0.6, 0.6]) for (const z of [-1.4, 0, 1.4]) add('body', box(0.12, 1.7, 0.12), BROWN, MR(x, 1.3, z));
    // (sloping down to the sides, off a ridge pole; a cloth in the kingdom's colour lies over the back of it)
    for (const s of [-1, 1]) {
      add('body', box(0.96, 0.08, 3.4), 0x8a6a40, MR(s * 0.42, 2.25, 0, 0, 0, -s * 0.55));
      add('body', box(0.98, 0.03, 1.0), WHITE, MR(s * 0.45, 2.297, -0.95, 0, 0, -s * 0.55), true);
    }
    add('body', box(0.13, 0.13, 3.44), 0x5a3a20, MR(0, 2.5, 0));
    for (const z of [-0.5, 0.9]) add('body', box(1.3, 0.09, 0.09), BROWN, MR(0, 2.07, z));      // (the beams the log hangs from)
    add('armR', cyl(0.2, 2.9, 8), 0x6b4a2c, MR(0, -0.75, 0.25, Math.PI / 2));
    add('armR', new THREE.CylinderGeometry(0.22, 0.26, 0.35, 8), 0x3c3f44, MR(0, -0.75, 1.85, Math.PI / 2));
    for (const z of [-0.5, 0.9]) add('armR', box(0.03, 0.75, 0.03), 0xb89a6a, MR(0, -0.37, z));
  } else if (type === 'catapult') {
    add('body', box(1.4, 0.2, 2.6), BROWN, MR(0, 0.55, 0));
    for (const x of [-0.78, 0.78]) for (const z of [-0.9, 0.9]) add('body', cyl(0.42, 0.14, 10), 0x5a3a20, MR(x, 0.45, z, 0, 0, Math.PI / 2));
    for (const x of [-0.55, 0.55]) { add('body', box(0.16, 1.3, 0.16), BROWN, MR(x, 1.2, 0.35)); add('body', box(0.14, 1.2, 0.14), BROWN, MR(x, 1.0, -0.2, 0.7)); }
    add('body', box(1.3, 0.14, 0.18), BROWN, MR(0, 1.85, 0.35));                     // the cross bar it hits
    add('body', box(0.06, 0.6, 0.5), WHITE, MR(0.72, 0.95, -0.8), true);              // a banner on the side
    // the arm: pivot at the axle, the bucket at its end (thrown forward and up when it fires)
    add('armR', box(0.16, 0.16, 2.0), 0x6b4a2c, MR(0, 0, -0.9));
    add('armR', box(0.45, 0.22, 0.45), 0x5a3a20, MR(0, 0.12, -1.85));
    add('armR', new THREE.IcosahedronGeometry(0.17, 0), 0x9a958c, MR(0, 0.3, -1.85));
  } else if (type === 'trebuchet') {
    add('body', box(1.8, 0.22, 3.2), BROWN, MR(0, 0.35, 0));
    for (const x of [-0.8, 0.8]) { add('body', box(0.18, 3.4, 0.18), BROWN, MR(x, 1.9, -0.55, 0.32)); add('body', box(0.18, 3.4, 0.18), BROWN, MR(x, 1.9, 0.55, -0.32)); }
    add('body', box(1.9, 0.16, 0.16), 0x5a3a20, MR(0, 3.45, 0));                    // the axle
    add('body', box(1.6, 0.06, 0.9), WHITE, MR(0, 0.55, -1.2), true);
    // the long arm, its counterweight box and the sling
    add('armR', box(0.16, 0.16, 4.6), 0x6b4a2c, MR(0, 0, -0.9));
    add('armR', box(0.9, 0.8, 0.8), 0x4a4a4a, MR(0, -0.45, 1.35));
    add('armR', box(0.03, 0.9, 0.03), 0xb89a6a, MR(0, -0.45, -3.2));
    add('armR', new THREE.IcosahedronGeometry(0.2, 0), 0x9a958c, MR(0, -0.92, -3.2));
  } else if (type === 'boat') {
    // a longboat: a tapered clinker hull with a raised stem, a plank floor and three benches, a mast with a square sail
    // in the kingdom's colour, three oars a side reaching down to the water and a steering oar at the stern
    const L = 4.4, B = 1.7, HULL = 0x7a4f2e, IN = 0xa77a4a;
    add('body', hullGeo(L, B, 0.62, 0.42), HULL);
    add('body', hullGeo(L, B, 0.62, 0.42, true), IN);
    add('body', deckGeo(L, B, 0.08, -L / 2 + 0.2, L / 2 - 0.35, 0.72), 0x8a6238);
    for (const s2 of [-1, 1]) add('body', box(0.05, 0.05, L * 0.8), 0x5a3a1e, MR(s2 * B * 0.43, 0.3, -0.05));            // a strake line
    add('body', box(0.1, 0.62, 0.14), HULL, MR(0, 0.86, L / 2 - 0.05, 0.35));                                           // the stem post
    add('body', box(0.09, 0.3, 0.12), HULL, MR(0, 0.85, L / 2 + 0.12, 1.0));
    for (const z of [-0.9, 0, 0.9]) add('body', box(B * 0.78, 0.07, 0.26), 0x6b4a2c, MR(0, 0.28, z));                 // benches
    add('body', cyl(0.06, 3.1, 6), WOOD, MR(0, 1.75, 0.1));
    add('body', box(2.0, 0.07, 0.07), WOOD, MR(0, 2.95, 0.12));
    add('body', box(1.9, 1.55, 0.05), WHITE, MR(0, 2.15, 0.14, 0.06), true);                                            // the sail
    add('body', box(0.05, 0.2, 0.34), WHITE, MR(0, 3.38, 0.25), true);                                                  // a pennant
    // oars: from inside the hull, over the gunwale, out and down to the water, swept back a little
    for (const s2 of [-1, 1]) for (const z of [-0.9, 0, 0.9]) { const [g, m] = stick([s2 * 0.35, 0.55, z], [s2 * 1.85, -0.12, z - 0.45], 0.06); add('body', g, WOOD, m); }
    { const [g, m] = stick([0.45, 0.8, -L / 2 + 0.3], [0.62, -0.15, -L / 2 - 0.7], 0.07); add('body', g, WOOD, m); }       // steering oar
  } else if (type === 'warship') {
    // a cog: a deep broad hull, a deck, a fore castle and a taller stern castle with rails, shields in the kingdom's
    // colour along the sides, a big square sail with a pale cross, a pennant, archers on deck
    const L = 6.6, B = 2.5, HULL = 0x6b4428, DECK = 0xa77a4a;
    add('body', hullGeo(L, B, 0.95, 0.75, false, 0.82), HULL);
    add('body', hullGeo(L, B, 0.95, 0.75, true, 0.82), 0x8a5a36);
    add('body', deckGeo(L, B, 0.5, -L / 2 + 0.1, L / 2 - 0.5, 0.86, 0.82), DECK);
    for (const s2 of [-1, 1]) { add('body', box(0.06, 0.07, L * 0.86), 0x3f2a18, MR(s2 * B * 0.47, 0.5, -0.1)); add('body', box(0.06, 0.07, L * 0.8), 0x3f2a18, MR(s2 * B * 0.43, 0.2, -0.1)); }
    // the stern castle: a box on the deck with a floor on top and a rail round it
    add('body', box(B * 0.7, 0.85, 1.5), 0x8a5a36, MR(0, 0.92, -L / 2 + 1.15));
    add('body', box(B * 0.76, 0.08, 1.62), DECK, MR(0, 1.38, -L / 2 + 1.15));
    for (const s2 of [-1, 1]) add('body', box(0.06, 0.3, 1.6), 0x5a3a1e, MR(s2 * B * 0.37, 1.57, -L / 2 + 1.15));
    add('body', box(B * 0.76, 0.3, 0.06), 0x5a3a1e, MR(0, 1.57, -L / 2 + 0.36));
    // the fore castle
    add('body', box(B * 0.5, 0.5, 0.9), 0x8a5a36, MR(0, 0.85, L / 2 - 1.25));
    add('body', box(B * 0.56, 0.07, 1.0), DECK, MR(0, 1.12, L / 2 - 1.25));
    add('body', box(0.12, 0.7, 0.16), HULL, MR(0, 1.15, L / 2 - 0.15, 0.45));                                         // the stem
    for (const s2 of [-1, 1]) for (let z = -1.0; z <= 1.2; z += 0.55) add('body', cyl(0.24, 0.06, 10), WHITE, MR(s2 * B * 0.49, 0.68, z, 0, 0, Math.PI / 2), true);   // shields
    add('body', cyl(0.09, 4.6, 6), WOOD, MR(0, 2.8, 0.2));
    add('body', box(3.0, 0.1, 0.1), WOOD, MR(0, 4.3, 0.3));
    add('body', box(2.8, 2.3, 0.06), WHITE, MR(0, 3.12, 0.32, 0.07), true);
    add('body', box(0.45, 2.3, 0.07), CLOTH, MR(0, 3.12, 0.36, 0.07));                                                   // a pale cross on the sail
    add('body', box(2.8, 0.42, 0.07), CLOTH, MR(0, 3.3, 0.37, 0.07));
    add('body', box(0.05, 0.28, 0.5), WHITE, MR(0, 5.0, 0.4), true);                                                   // a pennant
    // archers on deck and on the stern castle
    for (const [x, y, z] of [[-0.55, 0.5, -0.5], [0.55, 0.5, 1.0], [0.3, 1.42, -L / 2 + 1.1]]) { add('body', box(0.32, 0.5, 0.22), 0x6b7a4a, MR(x, y + 0.27, z)); add('body', new THREE.IcosahedronGeometry(0.15, 0), SKIN, MR(x, y + 0.65, z)); }
  }
  return P;
}
// each type's joints: where each bone turns (x, y, z), and how it moves ('foot' people, 'horse', 'siege' arm, 'ship')
const FOOT = new Set(['worker', 'swordsman', 'spearman', 'archer']);
const RIG = {};
for (const t of ['worker', 'swordsman', 'spearman', 'archer', 'crossbowman']) RIG[t] = { kind: 'foot', legL: [0.12, 0.78, 0], legR: [-0.12, 0.78, 0], armL: [0.31, 1.3, 0], armR: [-0.31, 1.3, 0] };
RIG.knight = { kind: 'horse', legL: [0.2, 0.95, 0.55], legR: [-0.2, 0.95, 0.55], legBL: [0.2, 0.95, -0.55], legBR: [-0.2, 0.95, -0.55], armL: [0.28, 2.12, -0.05], armR: [-0.28, 2.12, -0.05] };
RIG.ram = { kind: 'siege', armR: [0, 2.05, 0] };
RIG.catapult = { kind: 'siege', armR: [0, 0.75, 0.35] };
RIG.trebuchet = { kind: 'siege', armR: [0, 3.45, 0] };
RIG.boat = { kind: 'ship' };
RIG.warship = { kind: 'ship' };

// how each type holds its arms (radians forward from hanging, at rest), and how much they swing walking
const POSE = {
  worker: { armL: [0, 1], armR: [-0.25, 0.5] },
  swordsman: { armL: [-0.55, 0.25], armR: [-0.35, 0.45] },
  spearman: { armL: [-0.5, 0.25], armR: [-0.2, 0.2] },
  archer: { armL: [-0.45, 0.3], armR: [0, 1] },
  crossbowman: { armL: [-0.9, 0.2], armR: [-1.1, 0.15] },
  knight: { armL: [-0.7, 0.15], armR: [-0.2, 0.1] },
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
    this.q = new THREE.Quaternion(); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(UNIT_SCALE, UNIT_SCALE, UNIT_SCALE); this.s2 = new THREE.Vector3();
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
        // aboard a boat: not drawn
        if (u.hide) { m.makeScale(0, 0, 0); for (const p of T.parts) p.mesh.setMatrixAt(i, m); return; }
        m.compose(v, q, s);
        if (u.fall) { if (RIG[type].kind === 'ship') { l.makeRotationZ(Math.min(1, u.fall) * 0.5); } else if (RIG[type].kind === 'siege') l.makeScale(1, Math.max(0.25, 1 - u.fall * 0.7), 1); else l.makeRotationX(-Math.min(1, u.fall) * Math.PI / 2); m.multiply(l); }
        const R = RIG[type], sw = Math.sin(u.walk) * u.amp;
        for (const p of T.parts) {
          if (p.bone === 'body') { p.mesh.setMatrixAt(i, m); continue; }
          const piv = R[p.bone];
          let a = 0;
          if (R.kind === 'siege') a = u.act ? -Math.max(0, Math.sin(u.act)) * (type === 'ram' ? 0.6 : 1.6) : 0;          // the arm (or the ram's log) swings when it fires
          else if (p.bone === 'legL' || p.bone === 'legBR') a = sw * (R.kind === 'horse' ? 0.5 : 0.7);
          else if (p.bone === 'legR' || p.bone === 'legBL') a = -sw * (R.kind === 'horse' ? 0.5 : 0.7);
          else { const [base, k] = (POSE[type] || POSE.worker)[p.bone]; const left = p.bone === 'armL'; a = base + (left ? -sw : sw) * 0.6 * k + (u.act && !left ? Math.sin(u.act) * 0.9 : 0); }
          l.makeRotationX(a);
          l.setPosition(piv[0], piv[1], piv[2]);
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
      // a ship's ring goes round the whole hull
      const big = RIG[u.type] && RIG[u.type].kind === 'ship' ? (u.type === 'warship' ? 3.9 : 2.9) : 1;
      m.compose(v, q.identity(), big === 1 ? s : this.s2.copy(s).multiplyScalar(big));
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
