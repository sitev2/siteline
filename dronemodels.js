// FPV drone maps: nicer models (owner's request, v7.0: "update the models for the drone maps"). All drawn only:
// the collision shapes in dronemaps.js are unchanged. Our own designs, built in code.
//   addTrees    — layered pines, clustered leafy crowns, branching dead trees (instanced, a colour each)
//   addDetails  — extra detail read from the map's solids: rings + a ladder round tanks, frames on containers,
//                 caps on walls, cornices / shopfronts / window ledges on tall buildings, bushes on grass
//   carGeometry, trainCars, turbineBlade — the car park's cars, the elevated train, the wind turbines' blades
import * as THREE from 'three';
import { hash2 } from './world.js';

const UP = new THREE.Vector3(0, 1, 0);

// merge plain geometries (position + normal, optional per-vertex colour) into one
function merge(list) {
  list = list.map(g => { if (!g.index) return g; const u = g.toNonIndexed(); u.userData = g.userData; return u; });
  let n = 0;
  for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const g0 of list) {
    const g = g0;
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    const c = g.userData.col || [1, 1, 1], cc = g.attributes.color;
    for (let i = 0; i < g.attributes.position.count; i++) {
      if (cc) { col[(o + i) * 3] = cc.getX(i); col[(o + i) * 3 + 1] = cc.getY(i); col[(o + i) * 3 + 2] = cc.getZ(i); }
      else { col[(o + i) * 3] = c[0]; col[(o + i) * 3 + 1] = c[1]; col[(o + i) * 3 + 2] = c[2]; }
    }
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}
const tint = (g, c) => { g.userData.col = c; return g; };
// shade a geometry from dark (bottom / inside) to light (top / outside): fake self-shadowing for canopies
function shade(g, lo, hi, y0, y1, out = 0) {
  const p = g.attributes.position, c = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = Math.min(1, Math.max(0, (p.getY(i) - y0) / (y1 - y0))), r = Math.hypot(p.getX(i), p.getZ(i));
    const k = Math.min(1, t * 0.75 + (out ? Math.min(1, r / out) * 0.35 : 0.25));
    c[i * 3] = lo + (hi - lo) * k; c[i * 3 + 1] = lo + (hi - lo) * k; c[i * 3 + 2] = lo + (hi - lo) * k;
  }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}
function jitter(g, amt, seed) {
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amt * (hash2(Math.round(x * 13 + seed), Math.round(y * 11 + z * 7 + seed)) - 0.5) * 2;
    p.setXYZ(i, x * k, y, z * k);
  }
  return g;
}

// ---------- trees ----------
// unit pine (height 1 from y 0, radius 1): five drooping tiers, each turned a bit, dark inside / light at the tips
function pineGeo() {
  const parts = [];
  for (let k = 0; k < 5; k++) {
    const y0 = 0.12 + k * 0.16, h = 0.34 - k * 0.025, r = 1 - k * 0.17;
    const g = new THREE.ConeGeometry(r, h, 10, 1, false).toNonIndexed();
    g.rotateY(k * 0.7); g.translate(0, y0 + h / 2, 0);
    // the rim droops and is uneven
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), rr = Math.hypot(x, z);
      if (rr > r * 0.9) { const a = Math.atan2(z, x), s = 1 + 0.12 * Math.sin(a * 5 + k * 2); p.setXYZ(i, x * s, y - 0.03 * Math.cos(a * 10), z * s); }
    }
    g.computeVertexNormals();
    parts.push(shade(g, 0.62, 1.12, 0.1, 1, r));
  }
  return merge(parts);
}
// unit crown (radius ~1 about y 0): four or five lumpy blobs together
function crownGeo() {
  const parts = [];
  const blobs = [[0, 0.05, 0, 0.78], [0.42, -0.12, 0.15, 0.6], [-0.38, -0.1, 0.25, 0.58], [0.05, -0.15, -0.42, 0.6], [0.1, 0.42, 0.05, 0.5]];
  blobs.forEach(([x, y, z, r], k) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const s = 0.86 + 0.28 * hash2(Math.round(vx * 9 + k * 5), Math.round(vy * 9 + vz * 6));
      p.setXYZ(i, vx * s, vy * s * 0.92, vz * s);
    }
    g.translate(x, y, z);
    g.computeVertexNormals();
    parts.push(shade(g, 0.6, 1.12, -0.8, 0.9));
  });
  return merge(parts);
}
// unit trunk (height 1, tapered), and a bare tree: trunk + branches (unit height)
function trunkGeo() { const g = new THREE.CylinderGeometry(0.62, 1, 1, 7, 1); g.translate(0, 0.5, 0); return merge([g]); }
function deadGeo() {
  const parts = [];
  const limb = (a, b, r0) => {
    const d = new THREE.Vector3().subVectors(b, a), len = d.length();
    const g = new THREE.CylinderGeometry(r0 * 0.5, r0, len, 5, 1); g.translate(0, len / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize())); g.translate(a.x, a.y, a.z);
    parts.push(g);
  };
  limb(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.02, 1, 0), 0.035);
  for (let k = 0; k < 6; k++) {
    const a = k * 2.1, y = 0.35 + k * 0.1, L = 0.32 - k * 0.03;
    const s = new THREE.Vector3(0, y, 0), e = new THREE.Vector3(Math.cos(a) * L, y + L * 0.7, Math.sin(a) * L);
    limb(s, e, 0.018);
    limb(e, new THREE.Vector3(e.x + Math.cos(a + 0.8) * L * 0.4, e.y + L * 0.35, e.z + Math.sin(a + 0.8) * L * 0.4), 0.009);
  }
  return merge(parts);
}

// trees: [{ x, y, z, h, r, kind: 'pine' | 'leaf' | 'dead', tint }] (the same sizes as their collision shapes)
export function addTrees(group, trees, shadows) {
  if (!trees.length) return;
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const barkMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const pines = trees.filter(t => t.kind === 'pine'), leaves = trees.filter(t => t.kind === 'leaf'), dead = trees.filter(t => t.kind === 'dead');
  const live = trees.filter(t => t.kind !== 'dead');
  const trunks = new THREE.InstancedMesh(trunkGeo(), barkMat, Math.max(1, live.length));
  const pineM = new THREE.InstancedMesh(pineGeo(), mat, Math.max(1, pines.length));
  const crownM = new THREE.InstancedMesh(crownGeo(), mat, Math.max(1, leaves.length));
  const deadM = new THREE.InstancedMesh(deadGeo(), barkMat, Math.max(1, dead.length));
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), v = new THREE.Vector3(), s = new THREE.Vector3();
  live.forEach((t, i) => {
    const th = t.kind === 'pine' ? t.h * 0.3 : t.h * 0.52, tr = Math.max(0.12, t.h * 0.028);
    m4.compose(v.set(t.x, t.y - 0.3, t.z), q.setFromAxisAngle(UP, t.tint * 6), s.set(tr, th + 0.3, tr));
    trunks.setMatrixAt(i, m4); trunks.setColorAt(i, c.setHSL(0.07, 0.35, 0.2 + t.tint * 0.08));
  });
  pines.forEach((t, i) => {
    // (the collision cone: radius 0.8 r from 0.2 h up to h)
    c.setHSL(0.31 + t.tint * 0.06, 0.42 + t.tint * 0.1, 0.2 + t.tint * 0.07);
    m4.compose(v.set(t.x, t.y + t.h * 0.08, t.z), q.setFromAxisAngle(UP, t.tint * 9), s.set(t.r * 0.92, t.h * 0.94, t.r * 0.92));
    pineM.setMatrixAt(i, m4); pineM.setColorAt(i, c);
  });
  leaves.forEach((t, i) => {
    c.setHSL(0.2 + t.tint * 0.1, 0.45 + t.tint * 0.1, 0.27 + t.tint * 0.09);
    m4.compose(v.set(t.x, t.y + t.h * 0.62, t.z), q.setFromAxisAngle(UP, t.tint * 6), s.set(t.r, t.r * 0.9, t.r));
    crownM.setMatrixAt(i, m4); crownM.setColorAt(i, c);
  });
  dead.forEach((t, i) => {
    m4.compose(v.set(t.x, t.y - 0.2, t.z), q.setFromAxisAngle(UP, t.tint * 6), s.set(t.h, t.h, t.h));
    deadM.setMatrixAt(i, m4); deadM.setColorAt(i, c.setHSL(0.08, 0.2, 0.25 + t.tint * 0.1));
  });
  trunks.count = live.length; pineM.count = pines.length; crownM.count = leaves.length; deadM.count = dead.length;
  for (const im of [trunks, pineM, crownM, deadM]) {
    if (!im.count) continue;
    im.castShadow = shadows; im.receiveShadow = shadows;
    im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    group.add(im);
  }
}

// ---------- detail on the map's own shapes ----------
const flushBox = (x, y, z, sx, sy, sz, ry) => { const g = new THREE.BoxGeometry(sx, sy, sz); g.rotateY(ry || 0); g.translate(x, y, z); return g; };
// a point in a box's own frame (u along its x, w along its z) → world
const inBox = (s, u, w) => { const c = Math.cos(s.ry || 0), n = Math.sin(s.ry || 0); return [s.x + u * c + w * n, s.z - u * n + w * c]; };

// details: { key → [geometry] } to merge per material (`add(key, geo)` = the scene's Merger), plus instanced bushes
// (own: the new look has its own bushes, dronenature.js, and draws the lines between floors itself)
export function addDetails(group, m, add, shadows, hi, own = false) {
  const isWall = (s) => s.t === 'box' && (s.mat === 'brick' || s.mat === 'concrete' || s.mat === 'stone' || s.mat === 'parapet') && !s.novis && s.sy > 1.2 && Math.min(s.sx, s.sz) < 1.4 && Math.max(s.sx, s.sz) > 2;
  for (const s of m.solids) {
    if (s.novis) continue;
    // tanks and silos: bands every 2.4 m and a caged ladder up one side
    if (s.t === 'cyl' && (s.mat === 'tank' || s.mat === 'silo' || s.mat === 'rust') && s.r >= 1.4 && s.y1 - s.y0 > 3) {
      for (let y = s.y0 + 1.2; y < s.y1 - 0.3; y += 2.4) { const g = new THREE.TorusGeometry(s.r + 0.03, 0.05, 4, Math.max(16, Math.round(s.r * 8))); g.rotateX(Math.PI / 2); g.translate(s.x, y, s.z); add('steel', g); }
      if (hi) {
        const a = hash2(Math.round(s.x), Math.round(s.z)) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), r = s.r + 0.22;
        for (const o of [-0.25, 0.25]) add('steel', flushBox(s.x + ca * r - sa * o, (s.y0 + s.y1) / 2, s.z + sa * r + ca * o, 0.05, s.y1 - s.y0, 0.05, 0));
        for (let y = s.y0 + 0.3; y < s.y1; y += 0.35) add('steel', flushBox(s.x + ca * r, y, s.z + sa * r, 0.04, 0.04, 0.5, -a));
      }
    }
    // shipping containers: dark corner posts, top / bottom rails, ribs and locking bars on the doors
    else if (s.t === 'box' && /^cont/.test(s.mat)) {
      const hx = s.sx / 2, hz = s.sz / 2, y0 = s.y - s.sy / 2, long = s.sx >= s.sz;
      for (const [u, w] of [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]]) { const [x, z] = inBox(s, u * 0.985, w * 0.985); add('frame', flushBox(x, s.y, z, 0.16, s.sy + 0.02, 0.16, s.ry)); }
      for (const y of [y0 + 0.065, y0 + s.sy - 0.065]) for (const k of [-1, 1]) {      // (rails along the edges only: a whole lid lay exactly in the roof and flickered)
        const [ax, az] = inBox(s, 0, k * (hz - 0.065)), [bx, bz] = inBox(s, k * (hx - 0.065), 0);
        add('frame', flushBox(ax, y, az, s.sx + 0.03, 0.16, 0.16, s.ry)); add('frame', flushBox(bx, y, bz, 0.16, 0.16, s.sz + 0.03, s.ry));
      }
      if (hi) {
        // the door end: four locking bars
        const L = long ? hx : hz;
        for (let k = 0; k < 4; k++) {
          const off = -0.85 + k * 0.56, [x, z] = long ? inBox(s, L + 0.03, off * (s.sz / 2.44)) : inBox(s, off * (s.sx / 2.44), L + 0.03);
          add('frame', flushBox(x, s.y, z, 0.05, s.sy - 0.3, 0.05, s.ry));
        }
      }
    }
    // the hangar's cargo plane: cockpit glass, a row of windows and a stripe down each side, landing gear, engine intakes
    else if (s.t === 'cap' && s.mat === 'plane' && Math.abs(s.b[0] - s.a[0]) > 10) {
      const [x0, y, z] = s.a, x1 = s.b[0], r = s.r;
      const at = (dy) => Math.sqrt(r * r - dy * dy);      // (the round body's side at that height)
      for (const sd of [-1, 1]) {
        add('stripe', flushBox((x0 + x1) / 2, y - 0.35, z + sd * (at(0.51) - 0.04), x1 - x0 - 0.03, 0.32, 0.1, 0));
        for (let x = x0 + 3; x < x1 - 3; x += 1.6) add('window', flushBox(x, y + 0.55, z + sd * (at(0.83) - 0.1), 0.45, 0.55, 0.22, 0));
        add('window', flushBox(x1 + 1.2, y + 1.05, z + sd * 1.05, 1.4, 0.5, 0.4, 0));
      }
      add('window', flushBox(x1 + 1.7, y + 1.15, z, 0.9, 0.5, 1.4, 0));
      for (const [gx, gz] of [[x1 - 2, 0], [(x0 + x1) / 2 + 2, -1.8], [(x0 + x1) / 2 + 2, 1.8]]) {
        add('frame', flushBox(gx, (y - r) / 2 + 0.2, z + gz, 0.2, Math.max(0.2, y - r - 0.2), 0.2, 0));
        const w = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 14); w.rotateX(Math.PI / 2); w.translate(gx, 0.5, z + gz); add('tyre', w);
      }
    } else if (s.t === 'cap' && s.mat === 'engine') {
      const front = s.a[0] > s.b[0] ? s.a : s.b, g = new THREE.TorusGeometry(s.r * 0.95, 0.12, 6, 20);
      g.rotateY(Math.PI / 2); g.translate(front[0] + s.r * 0.6, front[1], front[2]); add('frame', g);
    }
    // free-standing walls: a coping stone on top
    else if (isWall(s)) {
      const top = s.y + s.sy / 2;
      add('parapet', flushBox(s.x, top + 0.06, s.z, s.sx + 0.12, 0.12, s.sz + 0.12, s.ry));
    }
    // tall buildings: a cornice at the roof, a band between the shop floor and the rest, dark shopfronts
    else if (s.t === 'box' && /^facade|^glass/.test(s.mat) && s.sy > 9) {
      const top = s.y + s.sy / 2, y0 = s.y - s.sy / 2;
      add('parapet', flushBox(s.x, top - 0.25, s.z, s.sx + 0.3, 0.5, s.sz + 0.3, s.ry));
      add('parapet', flushBox(s.x, y0 + 4.1, s.z, s.sx + 0.18, 0.3, s.sz + 0.18, s.ry));
      if (y0 < 0.5) add('shop', flushBox(s.x, y0 + 1.95, s.z, s.sx + 0.06, 3.9, s.sz + 0.06, s.ry));
      if (hi && !own) for (let y = y0 + 7.5; y < top - 2; y += 3.5) add('ledge', flushBox(s.x, y, s.z, s.sx + 0.08, 0.08, s.sz + 0.08, s.ry));
    }
  }
  // bushes and grass clumps on open grass (low, under a drone's usual height; never on pads, roads or water)
  if (m.ground && m.groundMat !== 'desert' && m.groundMat !== 'yard' && hi !== false && !own) addBushes(group, m, shadows, hi);
}

function addBushes(group, m, shadows, hi) {
  const gr = m.ground, W = m.size[0], D = m.size[1];
  const H = (x, z) => { const i = Math.min(gr.nx - 2, Math.max(0, Math.floor(x / gr.res))), k = Math.min(gr.nz - 2, Math.max(0, Math.floor(z / gr.res))); return gr.h[k * gr.nx + i]; };
  const g = new THREE.IcosahedronGeometry(1, 0);
  jitter(g, 0.25, 3); g.scale(1, 0.6, 1); g.translate(0, 0.25, 0); g.computeVertexNormals();
  const geo = merge([shade(g, 0.65, 1.1, -0.3, 0.8)]);
  const n = hi ? 1600 : 600, pts = [];
  const near = (x, z, list, r) => list.some(p => Math.hypot(p.x - x, p.z - z) < r);
  const pads = m.spawns, gates = m.gates.map(gt => ({ x: gt.c[0], z: gt.c[2] }));
  for (let i = 0; i < n * 3 && pts.length < n; i++) {
    const x = hash2(i, 71) * W, z = hash2(i, 113) * D, y = H(x, z);
    const sl = Math.abs(H(x + gr.res, z) - y) + Math.abs(H(x, z + gr.res) - y);
    if (sl > gr.res * 0.6 || y > 60) continue;
    if (m.riverX && Math.abs(x - m.riverX(z)) < 16) continue;
    if ((m.waters || []).some(w => x > w.x0 - 2 && x < w.x1 + 2 && z > w.z0 - 2 && z < w.z1 + 2)) continue;
    if (near(x, z, pads, 6) || near(x, z, gates, 7)) continue;
    if (m.deco.some(d => d.kind === 'field' && x > d.x0 && x < d.x1 && z > d.z0 && z < d.z1)) continue;
    if (m.solids.some(s => s.t === 'box' && !s.novis && Math.abs(s.x - x) < s.sx / 2 + Math.max(s.sx, s.sz) * 0.5 + 1 && Math.abs(s.z - z) < s.sz / 2 + Math.max(s.sx, s.sz) * 0.5 + 1)) continue;
    pts.push({ x, y, z, k: hash2(i, 9) });
  }
  if (!pts.length) return;
  const im = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), pts.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), v = new THREE.Vector3(), s = new THREE.Vector3();
  pts.forEach((p, i) => {
    const r = 0.22 + p.k * 0.38;
    m4.compose(v.set(p.x, p.y - 0.08, p.z), q.setFromAxisAngle(UP, p.k * 17), s.set(r, r * (0.8 + p.k * 0.5), r * (0.8 + hash2(i, 3) * 0.4)));
    im.setMatrixAt(i, m4); im.setColorAt(i, c.setHSL(0.22 + p.k * 0.06, 0.5, 0.15 + hash2(i, 5) * 0.06));
  });
  im.castShadow = false; im.receiveShadow = shadows;
  im.instanceMatrix.needsUpdate = true; im.instanceColor.needsUpdate = true;
  group.add(im);
}

// ---------- a car (the car park): 1.8 × 1.3 × 4.2 m like its old box; body colour from the instance, dark glass / tyres ----------
export function carGeometry() {
  const parts = [];
  const body = new THREE.BoxGeometry(1.8, 0.62, 4.2); body.translate(0, -0.25, 0); parts.push(body);
  // the cabin, narrower and sloped front and back
  const cab = new THREE.BoxGeometry(1.6, 0.5, 2.3);
  const p = cab.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.78 - 0.1);
  cab.computeVertexNormals(); cab.translate(0, 0.31, -0.15); parts.push(cab);
  const glass = new THREE.BoxGeometry(1.64, 0.32, 2.0);
  const gp = glass.attributes.position;
  for (let i = 0; i < gp.count; i++) if (gp.getY(i) > 0) gp.setZ(i, gp.getZ(i) * 0.78 - 0.1);
  glass.computeVertexNormals(); glass.translate(0, 0.33, -0.15); parts.push(tint(glass, [0.12, 0.15, 0.18]));
  for (const [x, z] of [[-0.86, 1.3], [0.86, 1.3], [-0.86, -1.35], [0.86, -1.35]]) {
    const w = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12); w.rotateZ(Math.PI / 2); w.translate(x, -0.33, z); parts.push(tint(w, [0.08, 0.08, 0.08]));
  }
  for (const x of [-0.6, 0.6]) {
    const l = new THREE.BoxGeometry(0.34, 0.14, 0.04); l.translate(x, -0.18, 2.11); parts.push(tint(l, [3, 2.9, 2.4]));
    const t = new THREE.BoxGeometry(0.34, 0.12, 0.04); t.translate(x, -0.16, -2.11); parts.push(tint(t, [1.6, 0.15, 0.12]));
  }
  return merge(parts);
}

// ---------- the elevated train: two cars with windows, doors, a rounded roof and bogies ----------
export function trainCars(x, y, z) {
  const parts = [];
  for (let k = 0; k < 2; k++) {
    const cx = x - 10 + k * 20.5;
    const b = new THREE.BoxGeometry(20, 2.6, 3); b.translate(cx, y + 1.5, z); parts.push(tint(b, [0.86, 0.88, 0.9]));
    const roof = new THREE.CylinderGeometry(1.5, 1.5, 20, 12, 1, false, 0, Math.PI); roof.rotateZ(Math.PI / 2); roof.scale(1, 0.32, 1);      // (it used to be turned once more and lay on one side of the train)
    roof.translate(cx, y + 2.8, z); parts.push(tint(roof, [0.7, 0.72, 0.75]));
    const stripe = new THREE.BoxGeometry(20.02, 0.22, 3.02); stripe.translate(cx, y + 0.5, z); parts.push(tint(stripe, [0.15, 0.45, 0.85]));
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const isDoor = i === 1 || i === 5;
        const w = new THREE.BoxGeometry(isDoor ? 1.3 : 1.9, isDoor ? 2.0 : 0.95, 0.04);
        w.translate(cx - 8.5 + i * 2.85, y + (isDoor ? 1.25 : 1.9), z + side * 1.51); parts.push(tint(w, isDoor ? [0.5, 0.52, 0.55] : [0.12, 0.16, 0.2]));
      }
    }
    for (const o of [-7, 7]) { const bg = new THREE.BoxGeometry(2.6, 0.5, 2.4); bg.translate(cx + o, y + 0.05, z); parts.push(tint(bg, [0.18, 0.18, 0.2])); }
  }
  return merge(parts);
}

// ---------- a wind turbine's blade: tapered, twisted a little, along +x from the hub ----------
export function turbineBlade(len) {
  const g = new THREE.BoxGeometry(len, 1, 0.3, 8, 1, 1);
  g.translate(len / 2, 0, 0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / len, chord = t < 0.12 ? 0.9 + t * 6 : 1.75 * (1 - t) + 0.35 * t;
    const y = p.getY(i) * chord, zz = p.getZ(i) * (1 - t * 0.6), tw = t * 0.35;
    p.setXYZ(i, p.getX(i), y * Math.cos(tw) - zz * Math.sin(tw) + (t < 0.12 ? 0 : 0.25 * t), y * Math.sin(tw) + zz * Math.cos(tw));
  }
  g.computeVertexNormals();
  return g;
}
