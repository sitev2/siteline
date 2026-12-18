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
  press: pose([0.012, 0, -0.03], [0, 0, 0], [[0.08, 0.12, 0.08, 0.05], [0, 0.1, 0.08, 0.05], [-0.06, 0.12, 0.1, 0.06], [-0.13, 0.16, 0.12, 0.08]], [[0.35, 0.55, 0.15], [0, -0.25, 0], [0, -0.1, 0]]),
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
const LIM = [[-0.15, 1.45], [0, 1.75], [0, 1.15]];
function curlFinger(segs, mx, mz, a0, L, r, sense = 1, lim = LIM) {
  const out = [0, 0, 0];
  let px = mx, pz = mz, a = a0;
  for (let j = 0; j < 3; j++) {
    const len = L[j] + (j === 2 ? r[3] * 0.6 : 0), rad = Math.min(r[j], r[j + 1]) * 0.93;
    const touches = (c) => { const b = a + sense * c; const qx = px - Math.sin(b) * len, qz = pz - Math.cos(b) * len; return hits(segs, px, pz, qx, qz, rad); };
    let lo = lim[j][0], hi = lim[j][1], best = hi;
    if (touches(lo)) best = lo;
    else {
      // first contact going from open to closed, in small steps, then narrowed down
      let prev = lo;
      best = hi;
      for (let c = lo + 0.06; c <= hi + 1e-6; c += 0.06) { if (touches(c)) { best = prev; let x0 = prev, x1 = c; for (let k = 0; k < 6; k++) { const m = (x0 + x1) / 2; if (touches(m)) x1 = m; else x0 = m; } best = x0; break; } prev = c; }
    }
    out[j] = best;
    a += sense * best;
    px -= Math.sin(a) * L[j]; pz -= Math.cos(a) * L[j];
  }
  return out;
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
    return Math.hypot(cx - trig[0], cz - trig[2]) + 0.004 * (1 - nz) + 0.03 * bad + 0.0008 * (c1 + c2);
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
    for (const f of role === 'grip' ? [0.022, 0.028, 0.034, 0.04, 0.046] : role === 'under' ? [-0.018, -0.012, -0.006, 0, 0.006] : [0.014, 0.02, 0.026, 0.032]) {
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
  const out = [];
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
    const r2 = (radius + 0.02) ** 2;
    const far = (k) => { const dx = v[k * 3] - centre.x, dy = v[k * 3 + 1] - centre.y, dz = v[k * 3 + 2] - centre.z; return dx * dx + dy * dy + dz * dz > r2; };
    for (let t = 0; t + 2 < n; t += 3) {
      const a = idx ? idx[t] : t, b = idx ? idx[t + 1] : t + 1, c = idx ? idx[t + 2] : t + 2;
      if (far(a) && far(b) && far(c)) continue;
      out.push(v[a * 3], v[a * 3 + 1], v[a * 3 + 2], v[b * 3], v[b * 3 + 1], v[b * 3 + 2], v[c * 3], v[c * 3 + 1], v[c * 3 + 2]);
    }
  }
  return Float32Array.from(out);
}
