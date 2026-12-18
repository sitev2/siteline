// First-person hands (see makeViewModel in models.js, poseViewModel in anim.js).
//
// Each hand is ONE skinned mesh (one draw call per material) on a small skeleton: the palm, four fingers of three
// bones each and a thumb of three. It is built as a right hand; the left hand is the same hand mirrored (the hand
// group's scale.x = -1), so every pose and every fit below is worked out for a right hand only.
//
// The hand's own frame is the one anim.js places at a hold point (models.js: u.grip, u.fore…): the held part runs
// along y through the curl of the fingers, the fingers wrap round the front (-z) and come back along the left (-x),
// the back of the hand faces +x. Inside it the palm bone can sit anywhere: `fitHold` slides it until the palm rests on
// the part, then closes each finger round whatever the gun has there (its grip, trigger guard, handguard, pump, the
// other hand's fingers…) by cutting the gun's triangles at each finger's height and turning each joint until that
// finger part touches. The right index finger goes to the trigger instead (u.trig, found from the gun's trigger part).
//
// A pose is a flat array (POSE_N numbers), so poses blend with a plain lerp:
//   [0..2] palm position, [3..5] palm turn (Euler XYZ) in the hand's frame,
//   then per finger (index, middle, ring, little): spread (about x), and the curl of its three joints (about y),
//   then the thumb: three joints × Euler XYZ.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// ---- layout of a gloved right hand, in the palm bone's frame (metres): palm face at x = 0 (facing -x), knuckles of
// the fingers along z ≈ 0, the palm runs back to the wrist (+z), fingers point to -z when straight ----
const FINGERS = [
  // knuckle (x, y, z), bone lengths, radii (at each joint and the tip)
  { at: [0.0108, 0.0305, 0.000], L: [0.043, 0.026, 0.0215], r: [0.0098, 0.0091, 0.0084, 0.0074] },   // index
  { at: [0.0110, 0.0103, -0.003], L: [0.047, 0.029, 0.0235], r: [0.0100, 0.0093, 0.0086, 0.0076] },  // middle
  { at: [0.0108, -0.0098, -0.001], L: [0.044, 0.0275, 0.0225], r: [0.0096, 0.0089, 0.0082, 0.0072] }, // ring
  { at: [0.0102, -0.0290, 0.007], L: [0.035, 0.0215, 0.0195], r: [0.0087, 0.0080, 0.0074, 0.0065] },  // little
];
const THUMB = { at: [0.0075, 0.030, 0.050], L: [0.040, 0.031, 0.027], r: [0.0135, 0.0108, 0.0098, 0.0084] };
const WRIST = [0.0125, -0.003, 0.094];
export const POSE_N = 6 + 16 + 9;
export { FINGERS as HAND_FINGERS };

// ---------- geometry ----------
// a finger bone: a tapered capsule from the joint (0) to the next joint (-z), slightly flattened top to bottom, with
// round ends that overlap the next bone's, so a bent joint shows a round knuckle
function bone(len, r0, r1, hi, flat = 0.9, pad = 0) {
  const pts = [], nc = hi ? 4 : 2;
  for (let i = 0; i <= nc; i++) { const a = -Math.PI / 2 + (i / nc) * Math.PI / 2; pts.push(new THREE.Vector2(r0 * Math.cos(a), r0 * Math.sin(a))); }
  if (hi) pts.push(new THREE.Vector2(r0 + (r1 - r0) * 0.5 + pad, len * 0.5));
  for (let i = 0; i <= nc; i++) { const a = (i / nc) * Math.PI / 2; pts.push(new THREE.Vector2(r1 * Math.cos(a) + 1e-5, len + r1 * Math.sin(a))); }
  const g = new THREE.LatheGeometry(pts, hi ? 10 : 6);
  g.rotateX(-Math.PI / 2);         // along -z
  g.scale(flat, 1, 1);             // a little thinner back to front than side to side
  return g;
}
function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
// rounded slab: w across (x), h tall (y), d long (z)
function slab(w, h, d, r, hi) {
  if (!hi) return new THREE.BoxGeometry(w, h, d);
  r = Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  const g = new THREE.ExtrudeGeometry(roundedRect(d, h, r), { depth: Math.max(1e-4, w - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 2, curveSegments: 3 });
  g.translate(0, 0, -(w - 2 * r) / 2);
  g.rotateY(Math.PI / 2);
  return g;
}
// the palm: a thick plate whose outline (seen from the side, z along, y up) is wide at the knuckles and narrower at
// the wrist, bevelled all round so it reads as a padded glove
function palmGeo(hi) {
  const s = new THREE.Shape();
  const P = [[-0.008, 0.036], [0.010, 0.040], [0.050, 0.036], [0.084, 0.026], [0.093, 0.010], [0.093, -0.022], [0.080, -0.033], [0.030, -0.039], [0.002, -0.039], [-0.004, -0.030], [-0.009, 0.020]];
  s.moveTo(P[0][0], P[0][1]);
  for (let i = 1; i < P.length; i++) s.lineTo(P[i][0], P[i][1]);
  const b = hi ? 0.0075 : 0.004, t = 0.025;
  const g = new THREE.ExtrudeGeometry(s, { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b * 0.6, bevelSegments: hi ? 3 : 1, curveSegments: 2 });
  g.rotateY(-Math.PI / 2);         // shape x → z, extrusion → -x
  g.translate(t - b, 0, 0);        // palm face near x = 0, back at x ≈ 0.025
  g.scale(1, 1, 1);
  // a palm is a bit cupped: pull the middle of the face in, the heel and the knuckle edge stay
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (x < 0.012) p.setX(i, x + 0.0035 * Math.exp(-(((z - 0.04) / 0.035) ** 2) - ((y / 0.03) ** 2)));
    if (x > 0.016) p.setX(i, x - 0.003 * ((z - 0.045) / 0.05) ** 2);    // the back of the hand rounds off front and back
  }
  g.computeVertexNormals();
  return g;
}
// open tube along +z (a cuff round the wrist)
function tubeZ(r0, r1, len, hi, flat = 0.85) {
  const pts = [new THREE.Vector2(r0 * 0.94, 0), new THREE.Vector2(r0, 0.004), new THREE.Vector2(r1, len - 0.004), new THREE.Vector2(r1 * 0.94, len)];
  const g = new THREE.LatheGeometry(pts, hi ? 14 : 8);
  g.rotateX(Math.PI / 2);
  g.scale(flat, 1, 1);
  return g;
}
function ellipsoid(rx, ry, rz, hi) {
  const g = new THREE.SphereGeometry(1, hi ? 12 : 7, hi ? 8 : 5);
  g.scale(rx, ry, rz);
  return g;
}

// joins parts into one skinned geometry: parts = [{ geo, bone (index), mat (0 glove, 1 trim), m (Matrix4 into the bind pose) }]
function joinSkinned(parts) {
  parts.sort((a, b) => a.mat - b.mat);
  let nv = 0, ni = 0;
  for (const p of parts) { p.geo.applyMatrix4(p.m); if (!p.geo.index) p.geo.setIndex([...Array(p.geo.attributes.position.count).keys()]); nv += p.geo.attributes.position.count; ni += p.geo.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), si = new Uint16Array(nv * 4), sw = new Float32Array(nv * 4);
  const idx = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  const out = new THREE.BufferGeometry();
  let v = 0, i = 0, gStart = 0, cur = parts.length ? parts[0].mat : 0;
  for (const p of parts) {
    if (p.mat !== cur) { out.addGroup(gStart, i - gStart, cur); gStart = i; cur = p.mat; }
    const g = p.geo, a = g.attributes.position, n = g.attributes.normal;
    pos.set(a.array, v * 3); nor.set(n.array, v * 3);
    for (let k = 0; k < a.count; k++) { si[(v + k) * 4] = p.bone; sw[(v + k) * 4] = 1; }
    const gi = g.index.array;
    for (let k = 0; k < gi.length; k++) idx[i + k] = gi[k] + v;
    v += a.count; i += gi.length;
    g.dispose();
  }
  out.addGroup(gStart, i - gStart, cur);
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingSphere();
  out.boundingSphere.radius += 0.08;      // (the fingers move: keep it from being culled)
  return out;
}

const geoCache = new Map();
// A gloved right hand. side = -1 mirrors it into a left hand. mats = [glove, trim]. Returns a group whose
// userData holds: rig (the bones and apply(pose)), wrist (where the forearm starts, kept up to date by apply)
export function buildHand(side, mats, hi) {
  const h = new THREE.Group();
  // bones: 0 palm, 1–12 fingers (3 each), 13–15 thumb
  const bones = [];
  const palm = new THREE.Bone(); bones.push(palm);
  const f = [];
  for (const F of FINGERS) {
    const b1 = new THREE.Bone(), b2 = new THREE.Bone(), b3 = new THREE.Bone();
    b1.position.fromArray(F.at); b2.position.set(0, 0, -F.L[0]); b3.position.set(0, 0, -F.L[1]);
    palm.add(b1); b1.add(b2); b2.add(b3);
    bones.push(b1, b2, b3); f.push([b1, b2, b3]);
  }
  const t1 = new THREE.Bone(), t2 = new THREE.Bone(), t3 = new THREE.Bone();
  t1.position.fromArray(THUMB.at); t2.position.set(0, 0, -THUMB.L[0]); t3.position.set(0, 0, -THUMB.L[1]);
  palm.add(t1); t1.add(t2); t2.add(t3);
  bones.push(t1, t2, t3);

  const key = hi ? 'hi' : 'lo';
  let geo = geoCache.get(key);
  if (!geo) {
    const parts = [], M = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1));
    const add = (g, b, mat, m) => parts.push({ geo: g, bone: b, mat, m });
    // palm, the back-of-hand plate, the knuckle guard across the top of the fingers' bases
    add(palmGeo(hi), 0, 0, M(0, 0, 0));
    if (hi) {
      add(slab(0.005, 0.044, 0.034, 0.0045, hi), 0, 1, M(0.0258, 0.002, 0.04, 0, 0.05, 0));          // padded patch on the back of the hand
      add(slab(0.0055, 0.066, 0.012, 0.004, hi), 0, 1, M(0.0242, 0.0015, 0.006, 0, -0.18, 0));        // knuckle guard
    }
    // fingers
    FINGERS.forEach((F, i) => {
      const at = F.at;
      for (let j = 0; j < 3; j++) {
        const tip = j === 2;
        // bind pose: straight, each bone starts where the last ended
        const z0 = at[2] - (j > 0 ? F.L[0] : 0) - (j > 1 ? F.L[1] : 0);
        add(bone(F.L[j] - (tip ? F.r[3] * 0.4 : 0), F.r[j], F.r[j + 1], hi, 0.88, tip ? 0.0012 : 0.0006), 1 + i * 3 + j, 0, M(at[0], at[1], z0));
        // padded knuckle on the back of the first two bones
        if (hi && j === 1) add(slab(0.0035, F.r[j] * 1.3, F.L[j] * 0.45, 0.0016, hi), 1 + i * 3 + j, 1, M(at[0] + F.r[j] * 0.84, at[1], z0 - F.L[j] * 0.4));   // padded middle joint
      }
    });
    // thumb: the fleshy ball at its root, then three bones
    {
      const at = THUMB.at;
      add(ellipsoid(0.014, 0.016, 0.026, hi), 13, 0, M(at[0] - 0.002, at[1] - 0.006, at[2] - 0.016));
      for (let j = 0; j < 3; j++) {
        const z0 = at[2] - (j > 0 ? THUMB.L[0] : 0) - (j > 1 ? THUMB.L[1] : 0);
        add(bone(THUMB.L[j] - (j === 2 ? THUMB.r[3] * 0.4 : 0), THUMB.r[j], THUMB.r[j + 1], hi, 0.86, j === 2 ? 0.0012 : 0), 13 + j, 0, M(at[0], at[1], z0));
        if (hi && j === 1) add(slab(0.004, THUMB.r[j] * 1.3, THUMB.L[j] * 0.55, 0.0018, hi), 13 + j, 1, M(at[0] + THUMB.r[j] * 0.84, at[1], z0 - THUMB.L[j] * 0.45));
      }
    }
    // cuff round the wrist with its strap
    add(tubeZ(0.031, 0.034, 0.042, hi), 0, 0, M(WRIST[0] - 0.0005, WRIST[1], 0.068));
    add(tubeZ(0.0325, 0.0335, 0.012, hi, 0.87), 0, 1, M(WRIST[0] - 0.0005, WRIST[1], 0.084));
    if (hi) add(slab(0.008, 0.016, 0.014, 0.003, hi), 0, 1, M(WRIST[0] + 0.029, WRIST[1], 0.090));   // the strap's buckle tab
    geo = joinSkinned(parts);
    geoCache.set(key, geo);
  }
  const mesh = new THREE.SkinnedMesh(geo, mats);
  mesh.add(palm);
  mesh.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones));
  mesh.castShadow = false; mesh.frustumCulled = false;
  h.add(mesh);
  if (side < 0) h.scale.x = -1;
  const wrist = V(0, 0, 0);
  const rig = {
    palm, f, t: [t1, t2, t3], mesh,
    apply(P) {
      palm.position.set(P[0], P[1], P[2]); palm.rotation.set(P[3], P[4], P[5]);
      for (let i = 0; i < 4; i++) {
        const o = 6 + i * 4, [b1, b2, b3] = f[i];
        b1.rotation.set(P[o], P[o + 1], 0); b2.rotation.set(0, P[o + 2], 0); b3.rotation.set(0, P[o + 3], 0);
      }
      for (let j = 0; j < 3; j++) { const o = 22 + j * 3; rig.t[j].rotation.set(P[o], P[o + 1], P[o + 2]); }
      palm.updateMatrix();
      wrist.fromArray(WRIST).applyMatrix4(palm.matrix);
    },
  };
  h.userData = { rig, wrist, side };
  rig.apply(PRESET.rest);
  return h;
}

// ---------- poses ----------
const pose = (palmP, palmR, fingers, thumb) => Float32Array.from([...palmP, ...palmR, ...fingers.flat(), ...thumb.flat()]);
// where the palm sits when a pose is not fitted to a part: round a part about 3 cm thick at the hand's origin
const NOMINAL = [0.016, -0.002, -0.014];
export const PRESET = {
  rest: pose(NOMINAL, [0, 0, 0], [[0.04, 0.5, 0.6, 0.35], [0, 0.55, 0.65, 0.4], [-0.03, 0.6, 0.7, 0.45], [-0.07, 0.65, 0.75, 0.5]], [[0.2, 0.9, 0], [0, -0.7, 0], [0, -0.3, 0]]),
  // holding a magazine (or a shell) from below: fingers round its sides, thumb along the other side
  mag: pose(NOMINAL, [0, 0, 0], [[0.05, 1.05, 1.05, 0.55], [0, 1.1, 1.1, 0.6], [-0.04, 1.15, 1.15, 0.65], [-0.09, 1.2, 1.2, 0.7]], [[0.15, 1.2, 0.1], [0, -0.8, 0], [0, -0.35, 0]]),
  // over the top to grab a charging handle / slide: fingers hooked
  over: pose(NOMINAL, [0, 0, 0], [[0.06, 0.95, 1.25, 0.75], [0, 1.0, 1.3, 0.8], [-0.05, 1.05, 1.35, 0.85], [-0.1, 1.1, 1.4, 0.9]], [[0.25, 1.15, 0], [0, -0.5, 0], [0, -0.45, 0]]),
  // palm flat against the side (slapping a bolt release)
  // fingers loose and open: letting go of a hold, or about to take one
  open: pose(NOMINAL, [0, 0, 0], [[0.06, 0.25, 0.25, 0.12], [0, 0.25, 0.25, 0.12], [-0.05, 0.28, 0.25, 0.12], [-0.1, 0.3, 0.28, 0.14]], [[0.3, 0.6, 0.1], [0, -0.3, 0], [0, -0.15, 0]]),
  press: pose([0.012, 0, -0.03], [0, 0, 0], [[0.08, 0.12, 0.08, 0.05], [0, 0.1, 0.08, 0.05], [-0.06, 0.12, 0.1, 0.06], [-0.13, 0.16, 0.12, 0.08]], [[0.35, 0.55, 0.15], [0, -0.25, 0], [0, -0.1, 0]]),
  // fingers hooked round a knob (a charging handle or a bolt knob) with the palm against it, the thumb lying along
  // the side below them (not pressed into the fingers)
  hook: pose(NOMINAL, [0, 0, 0], [[0.05, 1.0, 1.05, 0.65], [0, 1.05, 1.1, 0.7], [-0.04, 1.1, 1.15, 0.75], [-0.08, 1.15, 1.2, 0.8]], [[0.3, 0.6, 0.1], [0, -0.3, 0], [0, -0.15, 0]]),
  // pinching a bolt knob between thumb and index, the other fingers tucked
  bolt: pose(NOMINAL, [0, 0, 0], [[0.05, 0.85, 0.8, 0.45], [0, 1.35, 1.45, 0.9], [-0.04, 1.4, 1.5, 0.95], [-0.08, 1.45, 1.55, 1.0]], [[0.3, 0.75, 0], [0, -0.35, 0], [0, -0.2, 0]]),
};
export function lerpPose(out, a, b, k) {
  if (k <= 0) { if (out !== a) out.set(a); return out; }
  if (k >= 1) { out.set(b); return out; }
  for (let i = 0; i < POSE_N; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}

// ---------- fitting a hand round a part ----------
// tris: Float32Array of triangles (9 numbers each) in the hand's own frame (mirrored for a left hand)
// slice(tris, y): the outline of the part at height y, as 2D segments [x0, z0, x1, z1, …]
function slice(tris, y, out) {
  for (let t = 0; t < tris.length; t += 9) {
    const ya = tris[t + 1] - y, yb = tris[t + 4] - y, yc = tris[t + 7] - y;
    if ((ya > 0 && yb > 0 && yc > 0) || (ya < 0 && yb < 0 && yc < 0)) continue;
    const pts = [];
    const edge = (i, j, da, db) => {
      if ((da > 0) === (db > 0) && da !== 0 && db !== 0) return;
      if (da === db) return;
      const k = da / (da - db);
      pts.push(tris[t + i] + (tris[t + j] - tris[t + i]) * k, tris[t + i + 2] + (tris[t + j + 2] - tris[t + i + 2]) * k);
    };
    edge(0, 3, ya, yb); edge(3, 6, yb, yc); edge(6, 0, yc, ya);
    if (pts.length >= 4) out.push(pts[0], pts[1], pts[2], pts[3]);
  }
  return out;
}
// distance² between 2D segments ab and cd
function segSeg2(ax, az, bx, bz, cx, cz, dx, dz) {
  const p2s = (px, pz, sx, sz, ex, ez) => {
    const vx = ex - sx, vz = ez - sz, l = vx * vx + vz * vz;
    let k = l > 0 ? ((px - sx) * vx + (pz - sz) * vz) / l : 0; k = k < 0 ? 0 : k > 1 ? 1 : k;
    const qx = sx + vx * k - px, qz = sz + vz * k - pz; return qx * qx + qz * qz;
  };
  // crossing?
  const o = (px, pz, qx, qz, rx, rz) => (qx - px) * (rz - pz) - (qz - pz) * (rx - px);
  const o1 = o(ax, az, bx, bz, cx, cz), o2 = o(ax, az, bx, bz, dx, dz), o3 = o(cx, cz, dx, dz, ax, az), o4 = o(cx, cz, dx, dz, bx, bz);
  if (((o1 > 0) !== (o2 > 0)) && ((o3 > 0) !== (o4 > 0))) return 0;
  return Math.min(p2s(ax, az, cx, cz, dx, dz), p2s(bx, bz, cx, cz, dx, dz), p2s(cx, cz, ax, az, bx, bz), p2s(dx, dz, ax, az, bx, bz));
}
function hits(segs, ax, az, bx, bz, r) {
  const r2 = r * r;
  const minx = Math.min(ax, bx) - r, maxx = Math.max(ax, bx) + r, minz = Math.min(az, bz) - r, maxz = Math.max(az, bz) + r;
  for (let i = 0; i < segs.length; i += 4) {
    const cx = segs[i], cz = segs[i + 1], dx = segs[i + 2], dz = segs[i + 3];
    if ((cx < minx && dx < minx) || (cx > maxx && dx > maxx) || (cz < minz && dz < minz) || (cz > maxz && dz > maxz)) continue;
    if (segSeg2(ax, az, bx, bz, cx, cz, dx, dz) < r2) return true;
  }
  return false;
}
// a finger in its plane: from the knuckle (mx, mz), starting along direction angle a0 (0 = -z, growing towards -x),
// each joint turned as far as it goes (up to its limit) before that bone touches the part. Returns the three curls.
const LIM = [[-0.15, 1.45], [0, 1.75], [0, 1.15]], TURN = 2.8;
function curlFinger(segs, mx, mz, a0, L, r, sense = 1, lim = LIM) {
  // A finger closes the way a real one does round a part (owner: "fingers don't stick out", "wraps around the gun
  // better", "fingers aren't straightened"): its last two joints bend together (the end joint about two thirds as
  // far as the middle one) and only then does the end joint finish alone, so it never bends hard at one joint and
  // pokes its tip out. How far the knuckle closes first is chosen, not just "until the first bone touches": a
  // first bone pressed flat against a side leaves no room for the rest to curl, so the knuckle is eased open where
  // that lets the finger wrap round the part with its tip on it.
  const K = 0.68, [l0, l1, l2] = lim;
  const geo = (cs, j) => {
    let px = mx, pz = mz, a = a0;
    for (let i = 0; i < j; i++) { a += sense * cs[i]; px -= Math.sin(a) * L[i]; pz -= Math.cos(a) * L[i]; }
    a += sense * cs[j];
    const len = L[j] + (j === 2 ? r[3] * 0.6 : 0);
    return [px, pz, px - Math.sin(a) * len, pz - Math.cos(a) * len, Math.min(r[j], r[j + 1]) * 0.93];
  };
  const bone = (cs, j) => { const [ax, az, bx, bz, rad] = geo(cs, j); return hits(segs, ax, az, bx, bz, rad); };
  // close `set` (curls from t) from t = 0 up to 1, stopping just before the first touch of any bone in `test`
  const close = (set, test) => {
    const ok = t => !test.some(j => bone(set(t), j));
    if (!ok(0)) return 0;
    let prev = 0;
    for (let t = 0.04; t <= 1 + 1e-6; t += 0.04) {
      if (!ok(t)) { let x0 = prev, x1 = t; for (let k = 0; k < 6; k++) { const m = (x0 + x1) / 2; if (ok(m)) x0 = m; else x1 = m; } return x0; }
      prev = t;
    }
    return 1;
  };
  const c2max = Math.min(l1[1], l2[1] / K);
  const wrapFrom = (c1) => {
    let t = close(u => [c1, l1[0] + (c2max - l1[0]) * u, Math.max(l2[0], (l1[0] + (c2max - l1[0]) * u) * K)], [1, 2]);
    const c2 = l1[0] + (c2max - l1[0]) * t, c3a = Math.max(l2[0], c2 * K);
    // (the end joint alone goes no more than a little past its share: a straight middle and a hooked end looks broken)
    const c3m = Math.min(l2[1], c3a + 0.35);
    t = close(u => [c1, c2, c3a + (c3m - c3a) * u], [2]);
    return [c1, c2, c3a + (c3m - c3a) * t];
  };
  const t1 = close(u => [l0[0] + (l0[1] - l0[0]) * u, l1[0], l2[0]], [0]);
  const top = l0[0] + (l0[1] - l0[0]) * t1;
  if (!segs.length) return wrapFrom(top);
  let best = null, bestS = -Infinity;
  for (let k = 0; k <= 12; k++) {
    const c1 = top - 0.08 * k;
    if (c1 < l0[0] - 1e-6) break;
    const c = wrapFrom(c1);
    const [ax, az, bx, bz, rad] = geo(c, 2);
    const gap = segDist(segs, ax, az, bx, bz, 0.05) - rad;
    // the tip on the part, the last two joints bent (not straight), the knuckle near where it first meets the part,
    // and the finger turned no further round than a real one goes round a handguard (past that its tip comes back
    // round the near side, into the thumb)
    const s = -40 * Math.max(0, gap - 0.003) + 0.9 * Math.min(c[1], 1.5) + 0.6 * Math.min(c[2], 1.0) - 0.35 * (top - c1) - 2.5 * Math.max(0, c[0] + c[1] + c[2] - TURN);
    if (s > bestS) { bestS = s; best = c; }
  }
  return best;
}
const wrapA = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
// the trigger finger: the three curls that put the pad of its last bone on the front of the trigger, with that bone
// lying across the trigger, without going through the frame or guard (searched over the first two joints; the last
// one follows them, as a finger's last two joints do)
function triggerFinger(segs, mx, mz, a0, L, r, trig) {
  const energy = (c1, c2, k3) => {
    const c3 = Math.min(1.2, c2 * k3);
    let a = a0 + c1, px = mx, pz = mz, bad = 0, dx = 0, dz = 0;
    for (let j = 0; j < 3; j++) {
      if (j === 1) a += c2; else if (j === 2) a += c3;
      const len = j === 2 ? L[2] * 0.62 : L[j];
      const qx = px - Math.sin(a) * len, qz = pz - Math.cos(a) * len;
      if (segs && hits(segs, px, pz, qx, qz, Math.min(r[j], r[j + 1]) * 0.85)) bad++;
      if (j < 2) { px = qx; pz = qz; }
      if (j === 1) { dx = px; dz = pz; }
    }
    // the pad: on the palm side of the last bone, about half way along it
    const nx = -Math.cos(a), nz = Math.sin(a);
    const cx = dx - Math.sin(a) * L[2] * 0.55 + nx * r[2] * 0.95, cz = dz - Math.cos(a) * L[2] * 0.55 + nz * r[2] * 0.95;
    return Math.hypot(cx - trig[0], cz - trig[2]) + 0.004 * (1 - nz) + 0.01 * bad + 0.0008 * (c1 + c2);
  };
  let best = [0, 0.5, 0.7], bestE = Infinity;
  for (let c1 = -0.25; c1 <= 1.5; c1 += 0.1) for (let c2 = 0; c2 <= 1.8; c2 += 0.1) for (const k3 of [0.45, 0.7, 0.95]) {
    const e = energy(c1, c2, k3); if (e < bestE) { bestE = e; best = [c1, c2, k3]; }
  }
  const [b1, b2, b3] = best;
  for (let c1 = b1 - 0.1; c1 <= b1 + 0.101; c1 += 0.025) for (let c2 = Math.max(0, b2 - 0.1); c2 <= b2 + 0.101; c2 += 0.025) for (let k3 = b3 - 0.2; k3 <= b3 + 0.201; k3 += 0.1) {
    const e = energy(c1, c2, k3); if (e < bestE) { bestE = e; best = [c1, c2, k3]; }
  }
  return [best[0], best[1], Math.min(1.2, best[1] * best[2]), bestE];
}
// two-bone reach in a plane: from p, bones l1 and l2, to the point t; bends towards growing angles. Returns the two
// absolute direction angles (0 = -z, growing towards -x)
function reach2(px, pz, tx, tz, l1, l2) {
  const dx = tx - px, dz = tz - pz, d = Math.min(l1 + l2 - 1e-5, Math.max(Math.abs(l1 - l2) + 1e-5, Math.hypot(dx, dz)));
  const base = Math.atan2(-dx, -dz);       // angle of the line p → t
  const k = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const a1 = base - k;                     // the first bone opens away, so the joint bends towards growing angles
  const ex = px - Math.sin(a1) * l1, ez = pz - Math.cos(a1) * l1;
  return [a1, Math.atan2(-(tx - ex), -(tz - ez))];
}

// distance from segment ab to the nearest of segs (only looked for up to `far`)
function segDist(segs, ax, az, bx, bz, far = 1) {
  let m = far * far;
  const minx = Math.min(ax, bx) - far, maxx = Math.max(ax, bx) + far, minz = Math.min(az, bz) - far, maxz = Math.max(az, bz) + far;
  for (let i = 0; i < segs.length; i += 4) {
    const cx = segs[i], cz = segs[i + 1], dx = segs[i + 2], dz = segs[i + 3];
    if ((cx < minx && dx < minx) || (cx > maxx && dx > maxx) || (cz < minz && dz < minz) || (cz > maxz && dz > maxz)) continue;
    m = Math.min(m, segSeg2(ax, az, bx, bz, cx, cz, dx, dz));
  }
  return Math.sqrt(m);
}
const rotX = (tris, a) => {
  const c = Math.cos(a), s = Math.sin(a), out = new Float32Array(tris.length);
  for (let i = 0; i < tris.length; i += 3) { const y = tris[i + 1], z = tris[i + 2]; out[i] = tris[i]; out[i + 1] = c * y - s * z; out[i + 2] = s * y + c * z; }
  return out;
};

// role: 'grip' (a pistol grip, index on the trigger if `trig`), 'wrap' (vertical foregrip, a bomb's side…),
// 'under' (palm up under a handguard / pump: fingers up the far side, thumb along the near side), 'cup' (the support
// hand round the shooting hand on a pistol). trig: the trigger's front face in the hand's frame (or null).
// The part is held diagonally across the palm, as a real hand does: the palm is rolled (about its x axis) so the
// top fingers sit further back than the bottom ones; for a pistol grip the roll that lets the trigger finger reach
// the trigger is searched for.
export function fitHold(tris, role, trig) {
  const rolls = role === 'grip' && trig ? [0.12, 0.18, 0.24, 0.3, 0.36, 0.42] : [role === 'wrap' ? 0.18 : role === 'cup' ? 0.12 : 0];
  let best = null;
  for (const th of rolls) {
    const c = Math.cos(-th), s = Math.sin(-th);
    const t = trig ? [trig[0], c * trig[1] - s * trig[2], s * trig[1] + c * trig[2]] : null;
    const r = solveHold(th ? rotX(tris, -th) : tris, role, t, rolls.length === 1);
    if (!r) continue;
    const e = r.err + 0.02 * Math.abs(th - 0.28);
    if (!best || e < best.e) best = { e, r, th };
  }
  const P = new Float32Array(POSE_N);
  if (!best) { P.set(PRESET.rest); return P; }
  if (rolls.length > 1) {
    const c = Math.cos(-best.th), s = Math.sin(-best.th);
    best.r = solveHold(best.th ? rotX(tris, -best.th) : tris, role, [trig[0], c * trig[1] - s * trig[2], s * trig[1] + c * trig[2]], true);
  }
  P.set(best.r.P);
  // back into the hand's frame: the palm's place turned by the roll, and the roll added to its turn
  const th = best.th, c = Math.cos(th), s = Math.sin(th), y = P[1], z = P[2];
  P[1] = c * y - s * z; P[2] = s * y + c * z; P[3] = th;
  return P;
}
// a knob (a charging handle, a bolt knob) held in a closed hand: fitted once, round a ball of about a bolt knob's size
// set between the index and middle fingers, so the index and middle fingers wrap round it with the palm against its end
// and the thumb behind it, and the ring and little fingers curl closed below it (not clenched hard into the palm).
// KNOB_AT: where that knob's centre is in the hand's frame (owner: "the palm of the hand should always be facing the gun
// while racking"; "fingers closed round the knob")
export const KNOB_AT = [0, 0.02, 0];
PRESET.knob = (() => {
  const r = 0.0095, T = [], n = 16, m = 10;
  const p = (i, j) => { const th = Math.PI * i / m, ph = 2 * Math.PI * j / n; return [r * Math.sin(th) * Math.cos(ph), KNOB_AT[1] + r * Math.cos(th), r * Math.sin(th) * Math.sin(ph)]; };
  for (let i = 0; i < m; i++) for (let j = 0; j < n; j++) { const a = p(i, j), b = p(i + 1, j), c = p(i + 1, j + 1), d = p(i, j + 1); T.push(...a, ...b, ...c, ...a, ...c, ...d); }
  const P = fitHold(Float32Array.from(T), 'wrap', null);
  // the two fingers below the knob: a relaxed curl, not a clenched fist
  [[1.2, 1.35, 0.85], [1.25, 1.4, 0.9]].forEach((c, k) => { const o = 6 + (k + 2) * 4; for (let j = 0; j < 3; j++) P[o + 1 + j] = Math.min(P[o + 1 + j], c[j]); });
  // the thumb round the back of the knob, opposite the fingers, its tip turned a little off the index finger
  P.set([0.08, 1.02, 0.15, 0, -1.0, 0, 0, -0.05, 0], 22);
  return P;
})();

function solveHold(tris, role, trig, thumb) {
  const P = new Float32Array(POSE_N);
  // ---- how the palm sits ----
  const yaw = role === 'grip' ? 0.08 : role === 'cup' ? 0.25 : role === 'under' ? 0.12 : 0.2;
  // height: the index finger at the trigger, otherwise the fingers centred on the hold point
  let py = role === 'grip' && trig ? trig[1] - FINGERS[0].at[1] - 0.001 : role === 'under' ? -0.006 : 0;
  // …but on a pistol grip the middle finger goes under the trigger guard, not into it: the hand is lowered until it
  // is clear, and the trigger finger then reaches up to the trigger
  let drop = 0;
  if (role === 'grip' && trig) {
    const M = FINGERS[1];
    for (drop = 0; drop < 0.02; drop += 0.003) {
      const s = []; for (const dy of [-M.r[0] * 0.8, 0, M.r[0] * 0.8]) slice(tris, M.at[1] + py - drop + dy, s);
      let guard = false;
      for (let k = 0; k < s.length && !guard; k += 4) { const x = (s[k] + s[k + 2]) / 2, z = (s[k + 1] + s[k + 3]) / 2; guard = Math.abs(x) < 0.03 && z < trig[2] + 0.004 && z > trig[2] - 0.04; }
      if (!guard) break;
    }
    py -= drop;
  }
  // on a pistol grip only the grip itself counts (not the trigger guard in front of the trigger)
  const keep = role === 'grip' && trig ? (x, z) => z > trig[2] + 0.007 && Math.abs(x) < 0.045 : (x, z) => Math.hypot(x, z) < 0.075;
  const only = (segs) => { const o = []; for (let k = 0; k < segs.length; k += 4) if (keep((segs[k] + segs[k + 2]) / 2, (segs[k + 1] + segs[k + 3]) / 2)) o.push(segs[k], segs[k + 1], segs[k + 2], segs[k + 3]); return o; };
  // the part's outline at each finger's height (three cuts across the finger's width)
  const cuts = FINGERS.map(F => { const s = []; for (const dy of [-0.0055, 0, 0.0055]) slice(tris, F.at[1] + py + dy, s); return only(s); });
  const ex = [Math.cos(yaw), -Math.sin(yaw)], ez = [Math.sin(yaw), Math.cos(yaw)];   // palm x and z axes in the hand's (x, z)
  // the palm against the part: how far the part reaches towards the back of the hand (only the fingers below the
  // trigger finger count for a pistol grip)
  let sx = -Infinity, front = -Infinity;
  const near = [];
  // (on a pistol grip, the grip proper: where the ring and little fingers go — the middle finger's height can still
  // cut the trigger guard)
  const use = role === 'grip' && trig ? (cuts[2].length + cuts[3].length ? [2, 3] : [1, 2, 3]) : [0, 1, 2, 3];
  for (const i of use) {
    const c = cuts[i];
    for (let k = 0; k < c.length; k += 2) { const x = c[k], z = c[k + 1]; near.push(x, z); sx = Math.max(sx, x * ex[0] + z * ex[1]); }
  }
  if (!near.length) return null;
  // how far forward the part goes on the palm's side (for where the knuckles sit)
  for (let k = 0; k < near.length; k += 2) {
    const x = near[k], z = near[k + 1], depth = sx - (x * ex[0] + z * ex[1]);
    if (depth < 0.03) front = Math.max(front, -(x * ez[0] + z * ez[1]));
  }
  const gap = 0.0012;
  // knuckles this far behind the front: on a grip the first finger bones lie along its side and the fingers wrap
  // round its front from the middle joints, as a real hand does; under a handguard they reach up its far side
  // (on a grip or a foregrip the distance is searched: the one where the fingers wrap furthest round the part with
  // their tips still on it)
  const place = (fwd) => { const cz0 = -(front - fwd) - FINGERS[1].at[2]; return [ex[0] * (sx + gap) + ez[0] * cz0, ex[1] * (sx + gap) + ez[1] * cz0]; };
  let fwd = role === 'grip' ? 0.036 : role === 'cup' ? 0.012 : role === 'under' ? 0.006 : 0.024;
  if (role !== 'cup') {
    let bestS = -Infinity;
    // (on a pistol grip whose trigger the finger can't reach from the usual places, or only reaches nearly straight, the
    // hand is also tried further forward, so the trigger finger curls onto the trigger rather than pointing at it)
    let reach = Infinity, bend = 0;
    const opts = role === 'grip' ? [0.022, 0.028, 0.034, 0.04, 0.046] : role === 'under' ? [-0.018, -0.012, -0.006, 0, 0.006] : [0.014, 0.02, 0.026, 0.032];
    if (role === 'grip' && trig) for (const f of [0.022, 0.034, 0.046]) {
      const [qx, qz] = place(f), F = FINGERS[0];
      const t = triggerFinger(null, qx + ex[0] * F.at[0] + ez[0] * F.at[2], qz + ex[1] * F.at[0] + ez[1] * F.at[2], yaw, F.L, F.r, trig);
      reach = Math.min(reach, t[3]); if (t[3] < 0.004) bend = Math.max(bend, t[1] + t[2]);
    }
    if (reach > 0.006 || bend < 0.95) opts.push(0.052, 0.058, 0.064, 0.016, 0.01, 0.004);
    for (const f of opts) {
      const [qx, qz] = place(f);
      let score = 0;
      for (let i = role === 'grip' && trig ? 1 : 0; i < 4; i++) {
        const F = FINGERS[i], mx = qx + ex[0] * F.at[0] + ez[0] * F.at[2], mz = qz + ex[1] * F.at[0] + ez[1] * F.at[2];
        const c = curlFinger(cuts[i], mx, mz, yaw, F.L, F.r);
        // where the tip ends up
        let a = yaw, px = mx, pz = mz;
        for (let j = 0; j < 3; j++) { a += c[j]; px -= Math.sin(a) * F.L[j]; pz -= Math.cos(a) * F.L[j]; }
        const d = cuts[i].length ? segDist(cuts[i], px, pz, px, pz, 0.05) : 0.05;
        // (a finger already in the part where it starts is the worst of all)
        if (c[0] <= LIM[0][0] + 1e-6 && c[1] <= 1e-6) score -= 3;
        score += Math.min(c[1], 1.6) + Math.min(c[2], 1.1) + 0.3 * Math.min(c[0], 0.8) - 60 * Math.max(0, d - F.r[3] - 0.004);
      }
      // …and with a pistol grip, a trigger finger that reaches the trigger with its joints a little bent, as a
      // real one does, rather than poking straight out at it
      if (role === 'grip' && trig) {
        const F = FINGERS[0], mx = qx + ex[0] * F.at[0] + ez[0] * F.at[2], mz = qz + ex[1] * F.at[0] + ez[1] * F.at[2];
        const t = triggerFinger(null, mx, mz, yaw, F.L, F.r, trig);
        score += 0.8 * Math.min(t[1] + t[2], 1.2) - 150 * t[3];
      }
      if (score > bestS + 1e-6) { bestS = score; fwd = f; }
    }
  }
  const [ox, oz] = place(fwd);
  P[0] = ox; P[1] = py; P[2] = oz; P[3] = 0; P[4] = yaw; P[5] = 0;
  const at = (A) => [ox + ex[0] * A[0] + ez[0] * A[2], oz + ex[1] * A[0] + ez[1] * A[2]];
  let err = 0;
  // ---- fingers: each closed round the part; the trigger finger onto the trigger ----
  FINGERS.forEach((F, i) => {
    const o = 6 + i * 4, [mx, mz] = at(F.at);
    if (role === 'grip' && trig && i === 0) {
      const all = []; for (const dy of [-0.004, 0, 0.004]) slice(tris, F.at[1] + py + drop + dy, all);
      const avoid = [];
      for (let k = 0; k < all.length; k += 4) { const x = (all[k] + all[k + 2]) / 2, z = (all[k + 1] + all[k + 3]) / 2; if (Math.hypot(x - trig[0], z - trig[2]) > 0.009 && Math.hypot(x, z) < 0.09) avoid.push(all[k], all[k + 1], all[k + 2], all[k + 3]); }
      const c = triggerFinger(avoid, mx, mz, yaw, F.L, F.r, trig);
      P[o] = 0.02 + Math.atan2(drop, Math.max(0.03, Math.hypot(trig[0] - mx, trig[2] - mz))); P[o + 1] = c[0]; P[o + 2] = c[1]; P[o + 3] = c[2]; err += c[3];
      return;
    }
    const curl = curlFinger(cuts[i], mx, mz, yaw, F.L, F.r);
    P[o] = [0.03, 0, -0.03, -0.07][i]; P[o + 1] = curl[0]; P[o + 2] = curl[1]; P[o + 3] = curl[2];
  });
  // ---- thumb ----
  if (!thumb) return { P, err };
  if (role === 'under') {
    // along the near side of the handguard, pointing forward along it
    P.set([0.55, 1.2, 0.15, 0.25, -0.45, 0.0, 0.05, -0.25, 0], 22);
  } else {
    // round the back of the part and forward along its far side, close to it but not in it (searched)
    const T = THUMB, lift = role === 'grip' ? 0.12 : 0.08, ty = py + T.at[1] - 0.004;
    let cut = []; for (const dy of [-0.005, 0, 0.005]) slice(tris, ty + dy, cut); cut = only(cut);
    const [cx, cz] = at(T.at), L = T.L, r = T.r;
    const thumbE = (a1, a2, a3) => {
      let a = yaw + a1, px = cx, pz = cz, e = 0;
      for (let j = 0; j < 3; j++) {
        if (j === 1) a += a2; else if (j === 2) a += a3;
        const len = j === 2 ? L[2] * 0.8 : L[j];
        const qx = px - Math.sin(a) * len, qz = pz - Math.cos(a) * len;
        const rad = Math.min(r[j], r[j + 1]), d = cut.length ? segDist(cut, px, pz, qx, qz, rad + 0.02) : 1;
        if (d < rad * 0.9) e += 1 + (rad - d) * 50;               // in the part
        else if (j > 0) e += Math.min(0.02, d - rad) * (j === 2 ? 3 : 1.5);   // the last two bones rest on it
        px = qx; pz = qz;
      }
      // the thumb points forward along the part
      const fa = ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      return e + 0.01 * Math.abs(fa) + 0.004 * Math.abs(a3);
    };
    let bestE = Infinity, bt = [1.6, -1.2, -0.2];
    for (let a1 = 0.4; a1 <= 2.9; a1 += 0.14) for (let a2 = -2.2; a2 <= 0.4; a2 += 0.14) for (const a3 of [-0.5, -0.15]) {
      const e = thumbE(a1, a2, a3); if (e < bestE) { bestE = e; bt = [a1, a2, a3]; }
    }
    const [b1, b2, b3] = bt;
    for (let a1 = b1 - 0.12; a1 <= b1 + 0.121; a1 += 0.04) for (let a2 = b2 - 0.12; a2 <= b2 + 0.121; a2 += 0.04) for (let a3 = b3 - 0.2; a3 <= b3 + 0.201; a3 += 0.1) {
      const e = thumbE(a1, a2, a3); if (e < bestE) { bestE = e; bt = [a1, a2, a3]; }
    }
    P[22] = lift; P[23] = bt[0]; P[24] = 0;
    P[25] = 0; P[26] = bt[1]; P[27] = 0;
    P[28] = 0; P[29] = bt[2]; P[30] = 0;
  }
  return { P, err };
}

// the triangles near `centre` of some meshes, in another frame. items: meshes, or [mesh, matrix] pairs where the
// matrix stands in for the mesh's matrixWorld; toFrame: world → the frame. Skinned meshes are taken as posed.
const _m = new THREE.Matrix4(), _a = V(0, 0, 0);
export function trianglesOf(items, toFrame, centre, radius = 0.11) {
  const out = [], starts = [];
  for (const it of items) {
    const o = Array.isArray(it) ? it[0] : it, mw = Array.isArray(it) ? it[1] : o.matrixWorld;
    _m.multiplyMatrices(toFrame, mw);
    const g = o.geometry, p = g.attributes.position, idx = g.index ? g.index.array : null, n = idx ? idx.length : p.count;
    if (!o.isSkinnedMesh) {
      if (g.boundingSphere == null) g.computeBoundingSphere();
      const bs = g.boundingSphere.clone().applyMatrix4(_m);
      if (bs.center.distanceTo(centre) > radius + bs.radius) continue;
    }
    const v = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      _a.fromBufferAttribute(p, i);
      if (o.isSkinnedMesh) o.applyBoneTransform(i, _a);
      _a.applyMatrix4(_m); v[i * 3] = _a.x; v[i * 3 + 1] = _a.y; v[i * 3 + 2] = _a.z;
    }
    starts.push(out.length / 9);
    const r2 = (radius + 0.02) ** 2;
    const far = (k) => { const dx = v[k * 3] - centre.x, dy = v[k * 3 + 1] - centre.y, dz = v[k * 3 + 2] - centre.z; return dx * dx + dy * dy + dz * dz > r2; };
    for (let t = 0; t + 2 < n; t += 3) {
      const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
      if (far(a) && far(b) && far(c)) continue;
      out.push(v[a * 3], v[a * 3 + 1], v[a * 3 + 2], v[b * 3], v[b * 3 + 1], v[b * 3 + 2], v[c * 3], v[c * 3 + 1], v[c * 3 + 2]);
    }
  }
  const res = Float32Array.from(out);
  res.starts = starts;     // where each mesh's triangles begin (clearHold tells inside from outside mesh by mesh)
  return res;
}

// ---------- keeping a fitted hand out of the part ----------
// The fit works on outlines across the fingers (2D). This checks the finished pose in 3D: each bone of the fingers
// and the thumb, as a few balls along it, against the surface of the part (inside a mesh, or closer to it than the
// bone's own radius, counts as in it). A finger or thumb that sinks in (the thumb laid along a handguard, a fingertip
// past a rail) has its joints moved, a little at a time, to the nearest pose that keeps it out.
// tris: as from trianglesOf, in the hand's frame. Changes P in place.
// coordinate descent on the parameters idx of chain c, cutting J(); the thumb also tries starting from a few set
// shapes (one laid deep in a fat handguard has no short way out)
// how far each joint can go and still look like a real hand: a finger spreads ±20°, its knuckle bends from a little
// back to 95°, the middle joint to 110° and the end joint to 80° (none of them backwards); the thumb's joints are
// turned more freely
const JLO = new Float32Array(POSE_N).fill(-1.2), JHI = new Float32Array(POSE_N).fill(2.2);
for (let c = 0; c < 4; c++) { const o = 6 + c * 4; JLO.set([-0.35, -0.3, -0.05, -0.05], o); JHI.set([0.35, 1.65, 1.95, 1.4], o); }
export const jointLimit = (i, v) => Math.max(JLO[i], Math.min(JHI[i], v));
function descend(P, c, idx, step0, J, steps = [0.48, 0.24, 0.12, 0.06, 0.03], rounds = 8, shapes = true) {
  let best = J();
  if (c === 4 && shapes) {
    let from = Float32Array.from(P);
    for (const pr of [PRESET.rest, PRESET.press, PRESET.over, PRESET.mag]) {
      for (const i of idx) P[i] = pr[i];
      const j = J(); if (j < best) { best = j; from = Float32Array.from(P); }
    }
    P.set(from);
  }
  for (const step of steps) {
    for (let it = 0, better = true; better && it < rounds; it++) {
      better = false;
      for (const i of idx) for (const sg of [1, -1]) {
        const was = P[i]; P[i] = c === 5 ? was + sg * step * step0 : jointLimit(i, was + sg * step);
        const j = J();
        if (j < best - 1e-6) { best = j; better = true; } else P[i] = was;
      }
    }
  }
  return best;
}
// a hand closing round something it carries (a magazine): the palm moved off it, then each finger curled in the
// same shape until it just touches (curled no further than its joints allow, never splayed sideways to get out),
// then the thumb as clearHold does it
export function wrapHold(P, tris) {
  const S = surface(tris);
  if (!S) return P;
  const P0 = Float32Array.from(P);
  // each finger curled in its own shape, from a little more than given down to a little less, until it just touches
  // (a finger that misses the part stays near the shape given rather than closing into a hook); then neighbours
  // brought within a fifth of each other's curl, so the fingers read as one hand round the part, and what is still
  // touching is left touching
  const curl = [1, 1, 1, 1];
  for (const c of [5, 0, 1, 2, 3, 4]) {
    // (palm and thumb with a little room: a magazine's corners would otherwise show through between their balls)
    const pen = () => chainPen(P, c, S, c >= 4 ? 0.0015 : 0);
    if (c < 4) {
      const o = 6 + c * 4, b = [P0[o + 1], P0[o + 2], P0[o + 3]];
      P[o] = jointLimit(o, P0[o]);
      let bt = 1, bm = Infinity;
      for (let t = 1.15; t >= 0.6; t -= 0.05) {
        for (let j = 0; j < 3; j++) P[o + 1 + j] = jointLimit(o + 1 + j, b[j] * t);
        const m = pen()[1];
        if (m < 0.0015) { bt = t; bm = 0; break; }
        if (m < bm - 1e-5) { bm = m; bt = t; }
      }
      curl[c] = bt;
      if (c === 3) {
        for (let pass = 0; pass < 2; pass++) for (let f = 0; f < 4; f++) {
          if (f > 0) curl[f] = Math.min(curl[f - 1] + 0.2, Math.max(curl[f - 1] - 0.2, curl[f]));
          if (f < 3) curl[f] = Math.min(curl[f + 1] + 0.2, Math.max(curl[f + 1] - 0.2, curl[f]));
        }
        for (let f = 0; f < 4; f++) for (let j = 0; j < 3; j++) { const q = 6 + f * 4; P[q + 1 + j] = jointLimit(q + 1 + j, P0[q + 1 + j] * curl[f]); }
      }
      continue;
    }
    const idx = c === 4 ? [22, 23, 24, 25, 26, 27, 28, 29, 30] : [0, 1, 2];
    const step0 = c === 5 ? 0.05 : 1;
    if (pen()[1] < 0.0005) continue;
    const J = () => { const [a, m] = pen(); let dev = 0; for (const i of idx) dev += Math.abs(P[i] - P0[i]) / step0; return 1000 * a + 2000 * m + 0.4 * dev + (c === 4 ? 3000 * thumbOnFingers(P) : 0); };
    descend(P, c, idx, step0, J);
  }
  return P;
}
export function clearHold(P, tris) {
  const S = surface(tris);
  if (!S) return P;
  const P0 = Float32Array.from(P);
  // the palm first (moved, not turned; the fingers go with it), then each finger, then the thumb
  for (const c of [5, 0, 1, 2, 3, 4]) {
    const idx = c < 4 ? [6 + c * 4, 7 + c * 4, 8 + c * 4, 9 + c * 4] : c === 4 ? [22, 23, 24, 25, 26, 27, 28, 29, 30] : [0, 1, 2];
    const step0 = c === 5 ? 0.05 : 1;
    const pen = () => chainPen(P, c, S);
    let [sum, max] = pen();
    if (max < 0.0005 && (c !== 4 || thumbOnFingers(P) < 0.002)) continue;
    // (a finger is never curled further round than a real one goes, even to get out of the part: past that it reads
    // as knotted, and a small touch is the better look)
    const over = () => c < 4 ? Math.max(0, P[idx[1]] + P[idx[2]] + P[idx[3]] - TURN) : 0;
    const J = () => { const [a, b] = pen(); let dev = 0; for (const i of idx) dev += Math.abs(P[i] - P0[i]) / step0; return 1000 * a + 2000 * b + 0.4 * dev + 30 * over() + (c === 4 ? 3000 * thumbOnFingers(P) : 0); };
    descend(P, c, idx, step0, J);
  }
  return P;
}
const _q = new THREE.Quaternion(), _e = new THREE.Euler(), _M = new THREE.Matrix4(), _M2 = new THREE.Matrix4(), _p = V(0, 0, 0), _one = V(1, 1, 1);
const local = (out, x, y, z, rx, ry, rz) => out.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _one);
// the balls standing for a finger (c = 0…3), the thumb (4) or the palm and cuff (5), in the hand's frame:
// ball(x, y, z, r) for each
function chainBalls(P, c, ball) {
  const M = local(_M, P[0], P[1], P[2], P[3], P[4], P[5]);
  const at = (x, y, z, r) => { _b.set(x, y, z).applyMatrix4(_M2); ball(_b.x, _b.y, _b.z, r); };
  if (c === 5) {
    // the palm: a slab from the knuckles back to the wrist, and the cuff round the wrist
    _M2.copy(M);
    for (const y of [-0.022, 0, 0.022]) for (const z of [0.014, 0.04, 0.066]) at(0.0125, y, z, 0.0115);
    for (const y of [-0.024, 0, 0.024]) at(0.012, y, -0.004, 0.0105);
    for (const z of [0.076, 0.096]) for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; at(WRIST[0] + 0.023 * Math.cos(a), WRIST[1] + 0.023 * Math.sin(a), z, 0.0105); }
  } else if (c < 4) {
    const F = FINGERS[c], o = 6 + c * 4;
    _M2.copy(M).multiply(local(_M3, F.at[0], F.at[1], F.at[2], P[o], P[o + 1], 0));
    for (let j = 0; j < 3; j++) {
      if (j > 0) _M2.multiply(local(_M3, 0, 0, -F.L[j - 1], 0, P[o + 1 + j], 0));
      const len = F.L[j] - (j === 2 ? F.r[3] * 0.4 : 0);
      for (const f of [0.25, 0.6, 0.95]) at(0, 0, -len * f, 0.95 * (F.r[j] + (F.r[j + 1] - F.r[j]) * f));
    }
  } else {
    const T = THUMB;
    _M2.copy(M).multiply(local(_M3, T.at[0], T.at[1], T.at[2], P[22], P[23], P[24]));
    // the ball of the thumb
    at(-0.002, -0.006, -0.016, 0.0145); for (const dz of [-0.004, -0.028]) at(-0.002, -0.006, dz, 0.011);
    for (let j = 0; j < 3; j++) {
      if (j > 0) _M2.multiply(local(_M3, 0, 0, -T.L[j - 1], P[22 + j * 3], P[23 + j * 3], P[24 + j * 3]));
      const len = T.L[j] - (j === 2 ? T.r[3] * 0.4 : 0);
      for (const f of [0.25, 0.6, 0.95]) at(0, 0, -len * f, 0.93 * (T.r[j] + (T.r[j + 1] - T.r[j]) * f));
    }
  }
}
const _b = V(0, 0, 0), _M3 = new THREE.Matrix4();
// how far a chain (as chainBalls) is in the part: [sum, deepest] over its balls
function chainPen(P, c, S, pad = 0) {
  let sum = 0, max = 0;
  chainBalls(P, c, (x, y, z, r) => { const d = S.pen(x, y, z, r + pad); sum += d; if (d > max) max = d; });
  return [sum, max];
}

// ---------- keeping the hands out of the gun while they move ----------
// Reloads, racks and inspects move the hands round the gun along set paths; this keeps them on its surface rather
// than through it. Each frame: the palm (and cuff) are tested against every visible part of the gun, and the hand is
// moved out by the shortest way if any is in it; then a finger or the thumb still in it is straightened until it
// is clear. keeper(vm, gun, skip) is made once per view model; keepHandOut(K, hand, P) returns how far the hand was
// moved (vm space), and keepArmOut(K, wrist, elbow) moves an elbow so its forearm clears the gun.
const SURF = new WeakMap();
export function keeper(vm, gun, skip) {
  const items = [];
  gun.traverse(o => {
    if (!o.isMesh || o.isSkinnedMesh || skip.has(o)) return;
    let S = SURF.get(o.geometry);
    if (S === undefined) {
      const g = o.geometry, p = g.attributes.position, ix = g.index, n = ix ? ix.count : p.count, t = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { const j = ix ? ix.getX(i) : i; t[i * 3] = p.getX(j); t[i * 3 + 1] = p.getY(j); t[i * 3 + 2] = p.getZ(j); }
      S = surface(t, true); SURF.set(g, S);
    }
    if (!S) return;
    const chain = []; for (let q = o; q && q !== vm; q = q.parent) chain.push(q);
    if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    items.push({ o, S, chain, M: new THREE.Matrix4(), inv: new THREE.Matrix4(), k: 1, on: true, sphere: o.geometry.boundingSphere, c: V(0, 0, 0), R: 0 });
  });
  return { items, n: 0 };
}
// the parts where they are now (vm space)
function refresh(K) {
  for (const it of K.items) {
    it.on = true;
    for (const q of it.chain) if (!q.visible) { it.on = false; break; }
    if (!it.on) continue;
    it.M.identity();
    for (const q of it.chain) { q.updateMatrix(); it.M.premultiply(q.matrix); }
    it.inv.copy(it.M).invert();
    it.k = Math.cbrt(Math.abs(it.inv.determinant()));    // vm lengths to the part's own
    it.c.copy(it.sphere.center).applyMatrix4(it.M); it.R = it.sphere.radius / it.k;
  }
}
let _held = null, _only = null;
const _pv2 = V(0, 0, 0), _pl = [0, 0, 0], _mv = V(0, 0, 0), _best = V(0, 0, 0), _hm = new THREE.Matrix4();
// the shortest move (vm space, into out) that takes a ball at p (vm space), radius r, clear of every part; its length
function ballOut(K, p, r, out) {
  let best = 0; out.set(0, 0, 0);
  for (const it of K.items) {
    if (!it.on || (_held && _held.has(it)) || (_only && !_only.has(it)) || p.distanceToSquared(it.c) > (it.R + r) ** 2) continue;
    _pv2.copy(p).applyMatrix4(it.inv);
    const d = it.S.push(_pv2.x, _pv2.y, _pv2.z, r * it.k, _pl);
    if (d / it.k > best) { best = d / it.k; _mv.set(_pl[0], _pl[1], _pl[2]).transformDirection(it.M).multiplyScalar(best); out.copy(_mv); }
  }
  return best;
}
// a little room kept between a moving hand and the gun (the balls are rounder than the hand they stand for), less as
// the hand nears its fitted hold, which already sits snug against the gun
// how far the thumb is sunk into the fingers (deepest overlap of its outer balls with theirs, beyond a light touch)
const _fb = [];
function thumbOnFingers(P) {
  _fb.length = 0;
  for (let c = 0; c < 4; c++) { let k = 0; chainBalls(P, c, (x, y, z, r) => { if (k++ >= 2) _fb.push(x, y, z, r); }); }
  let worst = 0, k = 0;
  chainBalls(P, 4, (x, y, z, r) => {
    if (k++ < 3) return;
    for (let i = 0; i < _fb.length; i += 4) {
      const d = r + _fb[i + 3] - Math.hypot(x - _fb[i], y - _fb[i + 1], z - _fb[i + 2]) - 0.003;
      if (d > worst) worst = d;
    }
  });
  return worst;
}
const KEEP_PAD = 0.0025, _cutDir = V(0, 0, 0);
let _pad = KEEP_PAD;
// held: a part the hand is carrying (a magazine), which goes where the hand goes: the hand is not moved off it,
// only its fingers are kept out of it
// home: the move (vm space) that would put the hand back on its fitted hold, which is clear of the gun: tried as a way
// out too, when the pushes of the parts it is in cancel out (fingers wrapped round a part from the wrong side)
export function keepHandOut(K, hand, P, frame = true, held = null, home = null, thumbFree = false) {
  _pad = held ? 0 : home ? Math.min(KEEP_PAD, home.length() * 0.25) : KEEP_PAD;
  if (frame) refresh(K);
  const heldItem = held ? new Set(K.items.filter(it => it.chain.includes(held))) : null;
  hand.updateMatrix();
  const total = _best.set(0, 0, 0), mv = V(0, 0, 0), p = V(0, 0, 0);
  // the hand moved out: each try is the push of the ball furthest in, or the sum of all the pushes, taken whole, by
  // half or by half again; one is kept only if it leaves the hand less far in overall
  const sy = Math.abs(hand.scale.y);
  const all = V(0, 0, 0), one = V(0, 0, 0);
  const score = (chains) => {
    let sum = 0, max = 0; all.set(0, 0, 0); one.set(0, 0, 0);
    for (const c of chains) chainBalls(P, c, (x, y, z, r) => {
      p.set(x, y, z).applyMatrix4(hand.matrix);
      const d = ballOut(K, p, (r + _pad) * sy, mv);
      if (d <= 0) return;
      sum += d; all.add(mv); if (d > max) { max = d; one.copy(mv); }
    });
    return [sum + 2 * max, max];
  };
  const moveOut = (chains, tries) => {
    _held = heldItem;
    let [best, max] = score(chains);
    for (let it = 0; it < tries && max > 0.0008; it++) {
      const cand = [one.clone(), all.clone()];
      if (home && home.lengthSq() > 1e-8) cand.push(home.clone().sub(total));
      let got = null;
      for (const v of cand) for (const k of [1, 0.5, 1.5, 0.25]) {
        const st = v.clone().multiplyScalar(k);
        if (st.lengthSq() > 0.0036) st.setLength(0.06);
        hand.position.add(st); hand.updateMatrix();
        const [j, m] = score(chains);
        hand.position.sub(st); hand.updateMatrix();
        if (j < best - 1e-5) { best = j; max = m; got = st; }
      }
      if (!got) break;
      hand.position.add(got); hand.updateMatrix(); total.add(got);
      score(chains);
    }
    _held = null;
    return max;
  };
  // start from last frame's move out, if it still helps
  const lastMove = hand.userData.keepMove || (hand.userData.keepMove = V(0, 0, 0));
  if (lastMove.lengthSq() > 0) {
    _held = heldItem;      // (judged against the gun alone, as the move itself was: the part it carries goes with it)
    const [b0] = score([0, 1, 2, 3, 4, 5]);
    hand.position.add(lastMove); hand.updateMatrix();
    if (score([0, 1, 2, 3, 4, 5])[0] < b0 - 1e-5) total.add(lastMove);
    else { hand.position.sub(lastMove); hand.updateMatrix(); }
    _held = null;
  }
  const palmLeft = moveOut([5], 3);
  // fingers and thumb: bent (or straightened, or spread) the least that takes them out
  const pen = (c) => { let sum = 0, max = 0; chainBalls(P, c, (x, y, z, r) => { p.set(x, y, z).applyMatrix4(hand.matrix); const d = ballOut(K, p, (r + _pad) * sy, mv); sum += d; if (d > max) max = d; }); return [sum, max]; };
  // A finger is kept out by curling it as a whole, the same shape bent a little more or less, never splayed or
  // kinked joint by joint (that is what makes a hand look crumpled); neighbouring fingers stay close to each other's
  // curl, and whatever a finger can't get out of that way is left touching (a little contact reads better than a
  // knotted hand). Last frame's curl is where this frame's starts, so a finger doesn't flick between two answers.
  const memo = hand.userData.keepMemo || (hand.userData.keepMemo = []);
  let changed = false, left = palmLeft;
  const curl = [1, 1, 1, 1], base = [];
  for (let c = 0; c < 4; c++) {
    const o = 6 + c * 4; base[c] = [P[o + 1], P[o + 2], P[o + 3]];
    if (pen(c)[1] < 0.0012) continue;
    const m0 = memo[c], prev = m0 && Math.abs(base[c][0] - m0.b0) < 0.25 ? m0.t : 1;
    let bt = 1, bj = Infinity;
    for (let t = 0.3; t <= 1.4501; t += 0.05) {
      for (let j = 0; j < 3; j++) P[o + 1 + j] = jointLimit(o + 1 + j, base[c][j] * t);
      const [a, m] = pen(c);
      const j = 1000 * a + 2000 * Math.max(0, m - 0.002) + 1.2 * Math.abs(t - 1) + 1.5 * Math.abs(t - prev) + 30 * Math.max(0, (P[o + 1] + P[o + 2] + P[o + 3]) - Math.max(TURN, base[c][0] + base[c][1] + base[c][2]));
      if (j < bj) { bj = j; bt = t; }
    }
    curl[c] = bt;
    for (let j = 0; j < 3; j++) P[o + 1 + j] = base[c][j];
  }
  // (neighbours within about a third of each other's curl, the fingers that weren't in anything following along)
  for (let pass = 0; pass < 2; pass++) for (let c = 0; c < 4; c++) {
    if (c > 0) curl[c] = Math.min(curl[c - 1] + 0.3, Math.max(curl[c - 1] - 0.3, curl[c]));
    if (c < 3) curl[c] = Math.min(curl[c + 1] + 0.3, Math.max(curl[c + 1] - 0.3, curl[c]));
  }
  for (let c = 0; c < 4; c++) {
    const o = 6 + c * 4;
    // (no finger is closed past where a real one goes round a part, so a tight grip never knots up: owner, "make
    // sure that the hands don't crumple, ill allow collisions if it makes it so the hand doesn't crumple")
    const sb = base[c][0] + base[c][1] + base[c][2];
    if (sb > 1e-3 && curl[c] > 1) curl[c] = Math.min(curl[c], Math.max(1, TURN / sb));
    if (Math.abs(curl[c] - 1) > 1e-3) { for (let j = 0; j < 3; j++) P[o + 1 + j] = jointLimit(o + 1 + j, base[c][j] * curl[c]); changed = true; }
    memo[c] = { b0: base[c][0], t: curl[c] };
    left = Math.max(left, pen(c)[1] - 0.006);
  }
  // the thumb: its joints moved no more than about 30 degrees each from the shape it was given, and kept off the
  // fingers as well as out of the gun
  // (thumbFree: a hand closed round a knob leaves its thumb as it is, lying along the side: bent away from a touch it
  // folds into the fingers, and a hand that looks crumpled is worse than a thumb touching the gun (owner))
  if (!thumbFree && pen(4)[1] >= 0.0012) {
    const idx = [22, 23, 24, 25, 26, 27, 28, 29, 30], was = idx.map(i => P[i]), m0 = memo[4];
    const self = () => thumbOnFingers(P);
    const J = () => {
      const [a, m] = pen(4); let dev = 0, far = 0;
      idx.forEach((i, j) => { const d = Math.abs(P[i] - was[j]); dev += d; far = Math.max(far, d); });
      return 1000 * a + 2000 * Math.max(0, m - 0.002) + 0.6 * dev + 3000 * self() + (far > 0.55 ? 50 * (far - 0.55) : 0);
    };
    const warm = m0 && idx.every((i, j) => Math.abs(was[j] - m0.was[j]) < 0.25);
    if (warm) idx.forEach((i, j) => { P[i] = was[j] + m0.d[j]; });
    descend(P, 4, idx, 1, J, warm ? [0.08, 0.04] : [0.2, 0.1, 0.05], warm ? 2 : 4, false);
    idx.forEach((i, j) => { P[i] = Math.max(was[j] - 0.55, Math.min(was[j] + 0.55, P[i])); });
    memo[4] = { was, d: idx.map((i, j) => P[i] - was[j]) };
    left = Math.max(left, pen(4)[1] - 0.006);
    changed = true;
  } else memo[4] = null;
  // the palm still in, or a finger sunk well in: the whole hand out (a finger only touching doesn't move the hand:
  // that made it jump about)
  const soft = hand.userData.keepSoft || (hand.userData.keepSoft = V(0, 0, 0));
  soft.set(0, 0, 0);
  if (palmLeft > 0.0015) moveOut([0, 1, 2, 3, 4, 5], 3);
  else if (left > 0.002) {
    // (a move for the fingers alone is marked soft: it is eased in as well as out, as it comes and goes with them)
    soft.copy(total).negate(); moveOut([0, 1, 2, 3, 4, 5], 3); soft.add(total);
    // (no more than two and a half centimetres: past that the finger is left touching)
    if (soft.lengthSq() > 0.025 * 0.025) { const cut = soft.length() - 0.025; soft.setLength(0.025); hand.position.addScaledVector(_cutDir.copy(soft).normalize(), -cut); hand.updateMatrix(); total.addScaledVector(_cutDir, -cut); }
  }
  lastMove.copy(total).sub(soft);    // (the soft part is found afresh each frame)
  if (changed) hand.userData.rig.apply(P);
  // and the part it carries out of the hand: how far the hand would have to move off it is how far the part moves
  // the other way (returned in heldOff, vm space)
  heldOff.set(0, 0, 0);
  if (heldItem && heldItem.size) {
    // (the part will also have followed the hand's own move: so the hand, as seen from the part, is where it was)
    const keepAt = hand.position.clone(), before = total.clone();
    hand.position.sub(before); hand.updateMatrix();
    _only = heldItem;
    total.set(0, 0, 0);
    // (only the parts of the hand that touch it count: the rest can't change the answer much)
    const touch = [5, 0, 1, 2, 3, 4].filter(c => score([c])[1] > 0);
    let [best, max] = touch.length ? score(touch) : [0, 0];
    for (let it = 0; it < 3 && max > 0.0008; it++) {
      let got = null;
      for (const v of [one.clone(), all.clone()]) for (const k of [1, 0.5, 1.5]) {
        const st = v.clone().multiplyScalar(k); if (st.lengthSq() > 0.0016) st.setLength(0.04);
        hand.position.add(st); hand.updateMatrix();
        const [j, m] = score(touch);
        hand.position.sub(st); hand.updateMatrix();
        if (j < best - 1e-5) { best = j; max = m; got = st; }
      }
      if (!got) break;
      hand.position.add(got); hand.updateMatrix(); total.add(got); score(touch);
    }
    _only = null;
    heldOff.copy(total).negate();
    if (heldOff.lengthSq() > 0.015 * 0.015) heldOff.setLength(0.015);    // (a nudge, never a jump)
    hand.position.copy(keepAt); hand.updateMatrix();
    total.copy(before);
  }
  return total;
}
export const heldOff = V(0, 0, 0);
// how deep the forearm from wrist to elbow is in the gun (the same balls keepArmOut pushes out)
export function armPen(K, wrist, elbow) {
  const p = V(0, 0, 0), mv = V(0, 0, 0);
  let worst = 0;
  const len = wrist.distanceTo(elbow) || 1;
  for (const [y, r] of ARM_BALLS) { p.copy(wrist).lerp(elbow, y / len); worst = Math.max(worst, ballOut(K, p, r, mv)); }
  return worst;
}
// (distance from the wrist, radius) along the forearm, in gun units: skin, the rolled cuff, the sleeve up to the elbow
const ARM_BALLS = [[0.025, 0.027], [0.06, 0.031], [0.1, 0.035], [0.135, 0.054], [0.18, 0.05], [0.225, 0.05], [0.26, 0.052]];
export function keepArmOut(K, wrist, elbow) {
  const p = V(0, 0, 0), mv = V(0, 0, 0);
  for (let it = 0; it < 4; it++) {
    let worst = 0; const step = V(0, 0, 0);
    const len = wrist.distanceTo(elbow) || 1;
    for (const [y, r] of ARM_BALLS) {
      p.copy(wrist).lerp(elbow, y / len);
      const d = ballOut(K, p, r, mv);
      if (d > worst) { worst = d; step.copy(mv).multiplyScalar(Math.min(len / y, 3)); }
    }
    if (worst < 0.0005) break;
    if (step.length() > 0.12) step.setLength(0.12);
    elbow.add(step);
  }
  return elbow;
}

// the part's triangles made quick to test: pen(x, y, z, r) is how far a ball of radius r is in it. tris holds whole
// meshes (inside or out is told by counting the faces a ray crosses, so none may be cut short); each mesh has a
// coarse grid per axis for those rays, and the faces near the hand are kept apart for the distances
function surface(tris, whole = false) {
  const n = tris.length / 9;
  if (!n) return null;
  const starts = [...(tris.starts || [0]), n];
  const bb = new Float32Array(n * 6);
  for (let t = 0; t < n; t++) {
    const k = t * 9;
    for (let a = 0; a < 3; a++) {
      bb[t * 6 + a] = Math.min(tris[k + a], tris[k + 3 + a], tris[k + 6 + a]);
      bb[t * 6 + 3 + a] = Math.max(tris[k + a], tris[k + 3 + a], tris[k + 6 + a]);
    }
  }
  const nearT = [];
  for (let t = 0; t < n; t++) { let d = 0; for (let i = 0; i < 3; i++) { const e = Math.max(bb[t * 6 + i], 0, -bb[t * 6 + 3 + i]); d += e * e; } if (whole || d < 0.16 * 0.16) nearT.push(t); }
  const CS = 0.008, meshes = [];
  for (let m = 0; m + 1 < starts.length; m++) {
    const a = starts[m], b = starts[m + 1]; if (b <= a) continue;
    const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
    for (let t = a; t < b; t++) for (let i = 0; i < 3; i++) { box[i] = Math.min(box[i], bb[t * 6 + i]); box[3 + i] = Math.max(box[3 + i], bb[t * 6 + 3 + i]); }
    const grids = [0, 1, 2].map(ax => {
      const u = (ax + 1) % 3, v = (ax + 2) % 3;
      const nu = Math.min(96, Math.ceil((box[3 + u] - box[u]) / CS) + 1), nv = Math.min(96, Math.ceil((box[3 + v] - box[v]) / CS) + 1);
      const su = nu / Math.max(1e-6, box[3 + u] - box[u]), sv = nv / Math.max(1e-6, box[3 + v] - box[v]);
      const cells = Array.from({ length: nu * nv }, () => []);
      for (let t = a; t < b; t++) {
        const u0 = Math.max(0, Math.min(nu - 1, Math.floor((bb[t * 6 + u] - box[u]) * su))), u1 = Math.max(0, Math.min(nu - 1, Math.floor((bb[t * 6 + 3 + u] - box[u]) * su)));
        const v0 = Math.max(0, Math.min(nv - 1, Math.floor((bb[t * 6 + v] - box[v]) * sv))), v1 = Math.max(0, Math.min(nv - 1, Math.floor((bb[t * 6 + 3 + v] - box[v]) * sv)));
        for (let i = u0; i <= u1; i++) for (let j = v0; j <= v1; j++) cells[i * nv + j].push(t);
      }
      return { u, v, nu, nv, su, sv, cells };
    });
    meshes.push({ a, b, box, grids, near: nearT.filter(t => t >= a && t < b) });
  }
  const q = [0, 0, 0];
  // crossings of a ray from q along +axis through the mesh's faces (odd: inside)
  const cross = (m, ax) => {
    const G = m.grids[ax], u = G.u, v = G.v;
    const i = Math.floor((q[u] - m.box[u]) * G.su), j = Math.floor((q[v] - m.box[v]) * G.sv);
    if (!(i >= 0 && j >= 0 && i < G.nu && j < G.nv)) return 0;    // (written so a NaN point counts as outside)
    let n = 0;
    for (const t of G.cells[i * G.nv + j]) {
      const o = t * 6;
      if (bb[o + 3 + ax] < q[ax] || q[u] < bb[o + u] || q[u] > bb[o + 3 + u] || q[v] < bb[o + v] || q[v] > bb[o + 3 + v]) continue;
      const k = t * 9;
      const au = tris[k + u] - q[u], av = tris[k + v] - q[v], bu = tris[k + 3 + u] - q[u], bv = tris[k + 3 + v] - q[v], cu = tris[k + 6 + u] - q[u], cv = tris[k + 6 + v] - q[v];
      const d1 = au * bv - av * bu, d2 = bu * cv - bv * cu, d3 = cu * av - cv * au;
      if (!((d1 > 0 && d2 > 0 && d3 > 0) || (d1 < 0 && d2 < 0 && d3 < 0))) continue;
      const w = d1 + d2 + d3, x = (d2 * tris[k + ax] + d3 * tris[k + 3 + ax] + d1 * tris[k + 6 + ax]) / w;
      if (x > q[ax]) n++;
    }
    return n & 1;
  };
  const inside = (m) => {
    const b = m.box; for (let i = 0; i < 3; i++) if (q[i] < b[i] || q[i] > b[3 + i]) return false;
    return cross(m, 0) + cross(m, 1) + cross(m, 2) >= 2;
  };
  // nearest face within reach (squared), over the faces listed (its closest point left in cp)
  const cp = [0, 0, 0];
  const near2 = (x, y, z, list, reach2) => {
    let d2 = reach2;
    for (const t of list) {
      const o = t * 6;
      const dx = Math.max(bb[o] - x, 0, x - bb[o + 3]), dy = Math.max(bb[o + 1] - y, 0, y - bb[o + 4]), dz = Math.max(bb[o + 2] - z, 0, z - bb[o + 5]);
      if (dx * dx + dy * dy + dz * dz >= d2) continue;
      const e = triDist2(tris, t * 9, x, y, z);
      if (e < d2) { d2 = e; cp[0] = _cp[0]; cp[1] = _cp[1]; cp[2] = _cp[2]; }
    }
    return d2;
  };
  // the faces near the hand, sorted into 1 cm cells, so a ball only looks at the faces round it
  const NB = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const t of nearT) for (let i = 0; i < 3; i++) { NB[i] = Math.min(NB[i], bb[t * 6 + i]); NB[3 + i] = Math.max(NB[3 + i], bb[t * 6 + 3 + i]); }
  const NC = 0.01, nd = [0, 1, 2].map(i => Math.max(1, Math.min(48, Math.ceil((NB[3 + i] - NB[i]) / NC) + 1)));
  const nci = (v, i) => Math.max(0, Math.min(nd[i] - 1, Math.floor((v - NB[i]) / NC)));
  const ncell = Array.from({ length: nd[0] * nd[1] * nd[2] }, () => []);
  for (const t of nearT) { const o = t * 6; for (let a = nci(bb[o], 0); a <= nci(bb[o + 3], 0); a++) for (let b = nci(bb[o + 1], 1); b <= nci(bb[o + 4], 1); b++) for (let c = nci(bb[o + 2], 2); c <= nci(bb[o + 5], 2); c++) ncell[(a * nd[1] + b) * nd[2] + c].push(t); }
  const nseen = new Int32Array(n), nlist = [];
  let nstamp = 0;
  const nearBy = (x, y, z, reach) => {
    nlist.length = 0; nstamp++;
    if (x < NB[0] - reach || y < NB[1] - reach || z < NB[2] - reach || x > NB[3] + reach || y > NB[4] + reach || z > NB[5] + reach) return nlist;
    for (let i = nci(x - reach, 0); i <= nci(x + reach, 0); i++) for (let j = nci(y - reach, 1); j <= nci(y + reach, 1); j++) for (let k = nci(z - reach, 2); k <= nci(z + reach, 2); k++)
      for (const t of ncell[(i * nd[1] + j) * nd[2] + k]) if (nseen[t] !== nstamp) { nseen[t] = nstamp; nlist.push(t); }
    return nlist;
  };
  const pen = (x, y, z, r) => {
    q[0] = x; q[1] = y; q[2] = z;
    // inside a mesh: the ball's radius plus how deep it is (so the search can tell which way is out)
    for (const m of meshes) if (inside(m)) return r + Math.sqrt(near2(x, y, z, m.near, 0.01));
    const reach2 = (r + 0.001) ** 2, d2 = near2(x, y, z, nearBy(x, y, z, r + 0.001), reach2);
    return d2 < reach2 ? Math.max(0, r - Math.sqrt(d2) - 0.0003) : 0;
  };
  if (!whole) return { pen };
  // (a whole part, for hands on the move: the faces near any point come from a 3D grid)
  const box = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const m of meshes) for (let i = 0; i < 3; i++) { box[i] = Math.min(box[i], m.box[i]); box[3 + i] = Math.max(box[3 + i], m.box[3 + i]); }
  const C = 0.02, dim = [0, 1, 2].map(i => Math.min(64, Math.ceil((box[3 + i] - box[i]) / C) + 1));
  const seen = new Int32Array(n), list = [];
  const ci = (v, i) => Math.max(0, Math.min(dim[i] - 1, Math.floor((v - box[i]) / C)));
  // cells as one flat list: the faces of cell k are idx[off[k] … off[k + 1])
  const nc = dim[0] * dim[1] * dim[2], off = new Int32Array(nc + 1);
  const each = (t, fn) => { const o = t * 6; for (let a = ci(bb[o], 0); a <= ci(bb[o + 3], 0); a++) for (let b = ci(bb[o + 1], 1); b <= ci(bb[o + 4], 1); b++) for (let c = ci(bb[o + 2], 2); c <= ci(bb[o + 5], 2); c++) fn((a * dim[1] + b) * dim[2] + c); };
  for (let t = 0; t < n; t++) each(t, k => off[k + 1]++);
  for (let k = 0; k < nc; k++) off[k + 1] += off[k];
  const idx = new Int32Array(off[nc]), fill = off.slice(0, nc);
  for (let t = 0; t < n; t++) each(t, k => { idx[fill[k]++] = t; });
  let stamp = 0;
  const around = (x, y, z, reach, a = 0, b = n) => {
    list.length = 0; stamp++;
    if (x < box[0] - reach || y < box[1] - reach || z < box[2] - reach || x > box[3] + reach || y > box[4] + reach || z > box[5] + reach) return list;
    for (let i = ci(x - reach, 0); i <= ci(x + reach, 0); i++) for (let j = ci(y - reach, 1); j <= ci(y + reach, 1); j++) for (let k = ci(z - reach, 2); k <= ci(z + reach, 2); k++) {
      const c = (i * dim[1] + j) * dim[2] + k;
      for (let e = off[c], e1 = off[c + 1]; e < e1; e++) { const t = idx[e]; if (seen[t] !== stamp && t >= a && t < b) { seen[t] = stamp; list.push(t); } }
    }
    return list;
  };
  // how far a ball is in the part, and the shortest move (out[0…2]) that takes it clear; 0 if it is clear
  const push = (x, y, z, r, out) => {
    q[0] = x; q[1] = y; q[2] = z;
    let inM = null;
    for (const m of meshes) if (inside(m)) { inM = m; break; }
    if (inM) {
      let d2 = Infinity;
      for (let reach = r + 0.01, k = 0; k < 4 && d2 === Infinity; k++, reach *= 2.5) d2 = near2(x, y, z, around(x, y, z, reach, inM.a, inM.b), Infinity);
      if (d2 === Infinity) return 0;
      const d = Math.sqrt(d2) || 1e-6, f = (d + r) / d;
      out[0] = (cp[0] - x) * f; out[1] = (cp[1] - y) * f; out[2] = (cp[2] - z) * f;
      return d + r;
    }
    const d2 = near2(x, y, z, around(x, y, z, r), r * r);
    if (d2 >= r * r) return 0;
    const d = Math.sqrt(d2) || 1e-6, f = (r - d) / d;
    out[0] = (x - cp[0]) * f; out[1] = (y - cp[1]) * f; out[2] = (z - cp[2]) * f;
    return r - d;
  };
  return { pen, push };
}
// squared distance from (x, y, z) to the triangle at tris[k…k+8] (closest point by regions, as in Ericson)
function triDist2(T, k, x, y, z) {
  const ax = T[k], ay = T[k + 1], az = T[k + 2];
  const abx = T[k + 3] - ax, aby = T[k + 4] - ay, abz = T[k + 5] - az, acx = T[k + 6] - ax, acy = T[k + 7] - ay, acz = T[k + 8] - az;
  const apx = x - ax, apy = y - ay, apz = z - az;
  const d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  let cx, cy, cz;
  const at = (s, t) => { cx = ax + abx * s + acx * t; cy = ay + aby * s + acy * t; cz = az + abz * s + acz * t; };
  if (d1 <= 0 && d2 <= 0) at(0, 0);
  else {
    const bpx = x - T[k + 3], bpy = y - T[k + 4], bpz = z - T[k + 5];
    const d3 = abx * bpx + aby * bpy + abz * bpz, d4 = acx * bpx + acy * bpy + acz * bpz;
    const cpx = x - T[k + 6], cpy = y - T[k + 7], cpz = z - T[k + 8];
    const d5 = abx * cpx + aby * cpy + abz * cpz, d6 = acx * cpx + acy * cpy + acz * cpz;
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) at(1, 0);
    else if (d6 >= 0 && d5 <= d6) at(0, 1);
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) at(d1 / (d1 - d3), 0);
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) at(0, d2 / (d2 - d6));
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); cx = T[k + 3] + (T[k + 6] - T[k + 3]) * w; cy = T[k + 4] + (T[k + 7] - T[k + 4]) * w; cz = T[k + 5] + (T[k + 8] - T[k + 5]) * w; }
    else { const den = 1 / (va + vb + vc); at(vb * den, vc * den); }
  }
  _cp[0] = cx; _cp[1] = cy; _cp[2] = cz;
  return (x - cx) ** 2 + (y - cy) ** 2 + (z - cz) ** 2;
}
const _cp = [0, 0, 0];
// (the balls of a finger, for check_anim.mjs: it checks no hand ends up with its fingers knotted into each other)
export { chainBalls as handBalls };
