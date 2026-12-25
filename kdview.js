// Kingdoms: the 3D picture (screens only). Bright, simple low-poly shapes, all made in code: the island's ground (one
// flat-shaded mesh, each triangle its own colour), the sea, the trees and rocks (one InstancedMesh per kind), and the
// castle (one merged mesh per castle + its waving flag). Nothing here decides anything: kdhost.js does.
import * as THREE from 'three';
import { KD_SIZE, KD_CELL, WATER, SAND, GRASS, FOREST, ROCK, heightAt, CASTLE_R } from './kdmap.js';

// ---- merging simple parts into one mesh: parts = [geometry, colour, matrix?] ----
const tmpC = new THREE.Color();
export function mergeParts(parts) {
  let n = 0;
  const geos = parts.map(([g, col, m]) => {
    const ng = g.index ? g.toNonIndexed() : g.clone();
    if (m) ng.applyMatrix4(m);
    n += ng.attributes.position.count;
    return [ng, col];
  });
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const [g, c] of geos) {
    const p = g.attributes.position.array;
    pos.set(p, o * 3);
    tmpC.set(c);
    for (let k = 0; k < g.attributes.position.count; k++) { col[(o + k) * 3] = tmpC.r; col[(o + k) * 3 + 1] = tmpC.g; col[(o + k) * 3 + 2] = tmpC.b; }
    o += g.attributes.position.count;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}
const M = (x = 0, y = 0, z = 0, ry = 0, sx = 1, sy = 1, sz = 1) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(sx, sy, sz));
export const flatMat = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });

// ---- the ground ----
const GROUND = { [SAND]: 0xecd79c, [GRASS]: 0x7cc54f, [FOREST]: 0x5ead45, [ROCK]: 0xa19d93 };
const hash = (i, j) => { let h = Math.imul(i, 73856093) ^ Math.imul(j, 19349663); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const DEEP = new THREE.Color(0x2a6f8e), SHALLOW = new THREE.Color(0x8ad6c6), WET = new THREE.Color(0xe9dcae);
export const SEA_FLOOR = DEEP;
// each grid point's colour (the triangles blend between their corners, so coasts and forest edges are soft)
function pointColour(y, kind, out) {
  if (y < 0) {
    // under the sea: turquoise in the shallows, deep blue-green further out (seen through the water)
    out.copy(SHALLOW).lerp(DEEP, Math.min(1, -y / 4.5));
  } else if (y < 0.32) out.copy(WET);                         // the wet edge of the beach
  else {
    out.set(GROUND[kind] ?? GROUND[GRASS]);
    if (kind === GRASS || kind === FOREST) { const up = Math.min(1, y / 9); out.offsetHSL(-0.02 * up, -0.05 * up, 0.03 * up); }
  }
  return out;
}
function buildGround(map) {
  const N = map.N, H = map.H, K = map.K, cells = N - 1;
  const pc = new Float32Array(N * N * 3), c = new THREE.Color();
  for (let n = 0; n < N * N; n++) { let k = K[n]; if (k === WATER && H[n] >= 0) k = SAND; pointColour(H[n], k, c); pc[n * 3] = c.r; pc[n * 3 + 1] = c.g; pc[n * 3 + 2] = c.b; }
  const pos = new Float32Array(cells * cells * 18), col = new Float32Array(cells * cells * 18);
  let o = 0;
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    // two triangles a cell, split along alternating diagonals (looks less like a grid); each a little lighter or darker
    const tris = (i + j) & 1 ? [[[i, j], [i, j + 1], [i + 1, j]], [[i + 1, j], [i, j + 1], [i + 1, j + 1]]] : [[[i, j], [i, j + 1], [i + 1, j + 1]], [[i, j], [i + 1, j + 1], [i + 1, j]]];
    for (let t = 0; t < 2; t++) {
      const v = 0.95 + hash(i * 2 + t, j) * 0.09;
      for (const [a, b] of tris[t]) {
        const n = b * N + a;
        pos[o] = a * KD_CELL; pos[o + 1] = H[n]; pos[o + 2] = b * KD_CELL;
        col[o] = pc[n * 3] * v; col[o + 1] = pc[n * 3 + 1] * v; col[o + 2] = pc[n * 3 + 2] * v;
        o += 3;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, flatMat());
  mesh.receiveShadow = true;
  return mesh;
}

// ---- trees and rocks ----
function treeGeo(type) {
  if (type === 0) return mergeParts([
    [new THREE.CylinderGeometry(0.16, 0.24, 1.2, 5), 0x7a5232, M(0, 0.6, 0)],
    [new THREE.ConeGeometry(1.25, 2.1, 6), 0x2f8a3e, M(0, 1.9, 0)],
    [new THREE.ConeGeometry(0.9, 1.7, 6), 0x38a048, M(0, 2.9, 0, 0.5)],
  ]);
  return mergeParts([
    [new THREE.CylinderGeometry(0.17, 0.26, 1.5, 5), 0x7f5634, M(0, 0.75, 0)],
    [new THREE.IcosahedronGeometry(1.25, 0), 0x55b545, M(0, 2.2, 0, 0, 1, 0.9, 1)],
    [new THREE.IcosahedronGeometry(0.8, 0), 0x63c24f, M(0.55, 2.8, 0.2)],
  ]);
}
function buildTrees(map, shadows) {
  const out = [];
  for (const type of [0, 1]) {
    const idx = [];
    map.trees.forEach((t, i) => { if (t[3] === type) idx.push(i); });
    const list = idx.map(i => map.trees[i]);
    const mesh = new THREE.InstancedMesh(treeGeo(type), flatMat(), Math.max(1, list.length));
    mesh.count = list.length;
    const mats = [], c = new THREE.Color();
    list.forEach(([x, z, s], k) => {
      const sc = s * 1.45, m = M(x, heightAt(map, x, z) - 0.1, z, hash(k, type + 7) * 6.28, sc, sc * (0.9 + hash(type, k) * 0.25), sc);
      mats.push(m);
      mesh.setMatrixAt(k, m);
      c.setHSL(0, 0, 0.88 + hash(k, 3) * 0.22); mesh.setColorAt(k, c);
    });
    mesh.castShadow = shadows; mesh.receiveShadow = true;
    mesh.userData = { list, mats, idx };
    out.push(mesh);
  }
  return out;
}
function buildRocks(map, shadows) {
  const geo = mergeParts([[new THREE.DodecahedronGeometry(1, 0), 0xa8a39a]]);
  const mesh = new THREE.InstancedMesh(geo, flatMat(), Math.max(1, map.rocks.length));
  mesh.count = map.rocks.length;
  const mats = [];
  const c = new THREE.Color();
  map.rocks.forEach(([x, z, s], k) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(map, x, z) + s * 0.2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(hash(k, 1) * 3, hash(k, 2) * 6, hash(k, 3) * 3)), new THREE.Vector3(s * 1.3, s * 0.9, s * 1.1));
    mesh.setMatrixAt(k, m);
    mats.push(m);
    c.setHSL(0, 0, 0.85 + hash(k, 4) * 0.25); mesh.setColorAt(k, c);
  });
  mesh.castShadow = shadows; mesh.receiveShadow = true;
  mesh.userData = { mats };
  return mesh;
}

// the whole world: ground, sea, sea floor beyond the map, trees, rocks
export function buildKdWorld(map, G = {}) {
  const shadows = G.shadows !== 'off';
  const group = new THREE.Group();
  const ground = buildGround(map);
  group.add(ground);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshLambertMaterial({ color: DEEP.clone() }));
  floor.rotation.x = -Math.PI / 2; floor.position.set(KD_SIZE / 2, -6.05, KD_SIZE / 2);
  group.add(floor);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000, 1, 1), new THREE.MeshPhongMaterial({ color: 0x3aa6dc, transparent: true, opacity: 0.74, shininess: 160, specular: 0x4f7f9c, depthWrite: false }));
  water.rotation.x = -Math.PI / 2; water.position.set(KD_SIZE / 2, 0, KD_SIZE / 2);
  water.renderOrder = 2;
  water.receiveShadow = true;
  group.add(water);
  const trees = buildTrees(map, shadows);
  for (const t of trees) group.add(t);
  const rocks = buildRocks(map, shadows);
  group.add(rocks);
  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  let clearing = [];
  const gone = new Set(), rockGone = new Set();
  const paint = () => {
    for (const mesh of trees) {
      const { list, mats, idx } = mesh.userData;
      list.forEach(([x, z], k) => { const hidden = gone.has(idx[k]) || clearing.some(c => (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z) < c.r * c.r); mesh.setMatrixAt(k, hidden ? zero : mats[k]); });
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
  return {
    group, ground, water, trees, rocks,
    // hide the trees standing where castles are (clear = [{ x, z, r }])
    clearTrees(clear) { clearing = clear; paint(); },
    // trees chopped down (or grown back), rocks dug away (index into map.trees / map.rocks)
    setTree(i, isGone) { if (isGone) gone.add(i); else gone.delete(i); this.treesDirty = true; },
    setRock(i, isGone) { if (isGone) rockGone.add(i); else rockGone.delete(i); rocks.setMatrixAt(i, isGone ? zero : rocks.userData.mats[i]); rocks.instanceMatrix.needsUpdate = true; },
    treeGone: (i) => gone.has(i), rockGone: (i) => rockGone.has(i),
    flushTrees() { if (this.treesDirty) { this.treesDirty = false; paint(); } },
    update(t) {
      // the sea glints a little as it moves
      water.material.opacity = 0.72 + Math.sin(t * 0.7) * 0.02;
    },
    dispose() { group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); },
  };
}

// ---- the castle ----
const STONE = 0xdcd4c4, STONE2 = 0xb8ae9e, DARK = 0x3a2c22, WOOD = 0x8a5a33, YARD = 0xcbb88d;
export function makeCastle(colour) {
  const roof = new THREE.Color(colour).getHex(), parts = [];
  const box = (w, h, d, c, x, y, z, ry = 0) => parts.push([new THREE.BoxGeometry(w, h, d), c, M(x, y, z, ry)]);
  const cyl = (r, h, c, x, y, z, seg = 8, r2 = r) => parts.push([new THREE.CylinderGeometry(r2, r, h, seg), c, M(x, y, z)]);
  const cone = (r, h, c, x, y, z, seg = 8, ry = 0) => parts.push([new THREE.ConeGeometry(r, h, seg), c, M(x, y, z, ry)]);
  const merlons = (x0, z0, x1, z1, y) => {
    const len = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.floor(len / 1.8)), ry = Math.atan2(x1 - x0, z1 - z0);
    for (let k = 0; k <= n; k++) { const t = n ? k / n : 0.5; box(0.8, 1, 0.8, STONE, x0 + (x1 - x0) * t, y + 0.5, z0 + (z1 - z0) * t, ry); }
  };
  const W = 9, WH = 5;
  box(24, 7, 24, STONE2, 0, -2.5, 0);                         // the plinth (covers a sloping site)
  box(18, 0.4, 18, YARD, 0, 1.2, 0);                          // the yard
  // curtain walls (the front one, +z, has the gate)
  box(1.6, WH, 2 * W, STONE, -W, 1 + WH / 2, 0); box(1.6, WH, 2 * W, STONE, W, 1 + WH / 2, 0);
  box(2 * W, WH, 1.6, STONE, 0, 1 + WH / 2, -W);
  box(W - 2.6, WH, 1.6, STONE, -(W + 2.6) / 2, 1 + WH / 2, W); box(W - 2.6, WH, 1.6, STONE, (W + 2.6) / 2, 1 + WH / 2, W);
  merlons(-W, -W, -W, W, 1 + WH); merlons(W, -W, W, W, 1 + WH); merlons(-W, -W, W, -W, 1 + WH);
  merlons(-W, W, -3.4, W, 1 + WH); merlons(3.4, W, W, W, 1 + WH);
  // corner towers with coloured roofs
  for (const [x, z] of [[-W, -W], [W, -W], [-W, W], [W, W]]) {
    cyl(2.3, 8.5, STONE, x, 1 + 4.25, z, 8);
    cyl(2.7, 0.9, STONE2, x, 9.9, z, 8);
    cone(3.0, 3.6, roof, x, 12.15, z, 8);
    box(0.35, 0.9, 0.2, DARK, x + (x > 0 ? -0.2 : 0.2), 7, z + (z > 0 ? 2.2 : -2.2));
  }
  // the gatehouse
  for (const x of [-2.9, 2.9]) { cyl(1.6, 8, STONE, x, 5, W + 0.4, 8); cone(2, 2.6, roof, x, 10.3, W + 0.4, 8); }
  box(4.2, 2.2, 2, STONE, 0, 6.4, W + 0.4);
  box(3.4, 4.2, 0.4, DARK, 0, 3.2, W + 1.25);                 // the gate
  box(3.6, 0.3, 0.5, WOOD, 0, 5.3, W + 1.3);
  // the keep: a tall hall with a coloured hip roof, a round tower on its corner
  box(9, 10, 8, STONE, 0, 6, -2.5);
  box(9.6, 0.5, 8.6, STONE2, 0, 11.2, -2.5);
  cone(7.2, 5.4, roof, 0, 14.2, -2.5, 4, Math.PI / 4);
  cyl(1.7, 16, STONE, 4.2, 9, 1.3, 8);
  cone(2.2, 3.4, roof, 4.2, 18.7, 1.3, 8);
  for (const x of [-2.6, 0, 2.6]) { box(0.8, 1.4, 0.2, DARK, x, 8, 1.55); box(0.8, 1.4, 0.2, DARK, x, 4.6, 1.55); }
  box(2, 3, 0.3, DARK, -2.6, 2.6, 1.6);                       // the keep's door
  // banners on the keep and the gate
  for (const x of [-1.3, 1.3]) box(1.1, 3.2, 0.12, roof, x, 6.3, 1.62);
  box(1.3, 2.4, 0.12, roof, 0, 6.6, W + 1.45);
  // a few crates and a cart in the yard, a well
  box(1, 1, 1, WOOD, -6, 1.9, 6); box(0.9, 0.9, 0.9, WOOD, -5, 1.85, 6.4);
  cyl(1, 1, STONE2, 6, 1.9, -6, 8); cyl(0.7, 0.3, 0x3c88c4, 6, 2.3, -6, 8);
  const mesh = new THREE.Mesh(mergeParts(parts), flatMat());
  mesh.castShadow = true; mesh.receiveShadow = true;
  const group = new THREE.Group();
  group.add(mesh);
  // the flag on the keep's tower (waves: update(t))
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 4, 5), new THREE.MeshLambertMaterial({ color: 0x6b4a2e }));
  pole.position.set(4.2, 22.3, 1.3);
  group.add(pole);
  const fg = new THREE.PlaneGeometry(2.8, 1.7, 7, 2);
  fg.translate(1.4, 0, 0);
  const flag = new THREE.Mesh(fg, new THREE.MeshLambertMaterial({ color: roof, side: THREE.DoubleSide }));
  flag.position.set(4.25, 23.3, 1.3);
  group.add(flag);
  const base = fg.attributes.position.array.slice();
  group.userData = {
    mesh, flag,
    update(t) {
      const p = fg.attributes.position.array;
      for (let k = 0; k < p.length; k += 3) { const x = base[k]; p[k + 2] = Math.sin(x * 1.6 - t * 5) * 0.22 * (x / 2.8); }
      fg.attributes.position.needsUpdate = true;
    },
    dispose() { group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); },
  };
  return group;
}

// a flat ring lying on the ground round (x, z): radius r, w wide
export function makeGroundRing(map, x, z, r, w, colour, opacity = 0.5) {
  const seg = Math.max(24, Math.round(r * 1.4)), pos = [], idx = [];
  for (let k = 0; k <= seg; k++) {
    const a = (k / seg) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
    for (const rr of [r - w, r]) { const px = x + ca * rr, pz = z + sa * rr; pos.push(px, Math.max(0, heightAt(map, px, pz)) + 0.35, pz); }
    if (k < seg) { const b = k * 2; idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: colour, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
  mesh.renderOrder = 3;
  return mesh;
}
export { CASTLE_R };

// ---- buildings (stage 3): one merged mesh each, low-poly, roofs and flags in the kingdom's colour. tier 1–3 adds to it
// (a chimney, a second floor, battlements, banners); tier 0 = being built: makeScaffold() shows its frame ----
const PLASTER = 0xf1e6cc, TIMBER = 0x6e4a2c, THATCH = 0xd9b45a, PLANK = 0xa77a4a, SLATE = 0x59616b, DIRT = 0x9b7a4f, CROP = 0xc9c24e, CROP2 = 0x93b845;
export function makeBuilding(type, tier, colour) {
  const roof = new THREE.Color(colour).getHex(), parts = [];
  const box = (w, h, d, c, x, y, z, ry = 0) => parts.push([new THREE.BoxGeometry(w, h, d), c, M(x, y, z, ry)]);
  const cyl = (r, h, c, x, y, z, seg = 8, r2 = r) => parts.push([new THREE.CylinderGeometry(r2, r, h, seg), c, M(x, y, z)]);
  const cone = (r, h, c, x, y, z, seg = 8, ry = 0) => parts.push([new THREE.ConeGeometry(r, h, seg), c, M(x, y, z, ry)]);
  // a gable roof (ridge along x) over a w × d box whose top is at y
  const gable = (w, d, y, h, c, x = 0, z = 0) => {
    const g = new THREE.BufferGeometry(), hw = w / 2 + 0.3, hd = d / 2 + 0.3;
    // (every face looks outwards: they were the wrong way round, and from above you saw straight through the near side of each roof)
    const A = [-hw, 0, -hd], B = [hw, 0, -hd], C = [hw, 0, hd], D = [-hw, 0, hd], E = [-hw, h, 0], F = [hw, h, 0];
    const v = [A, F, B, A, E, F, D, F, E, D, C, F, A, D, E, B, F, C, A, B, C, A, C, D].flat();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    parts.push([g, c, M(x, y, z)]);
  };
  const flag = (x, y, z, h = 3) => { cyl(0.06, h, TIMBER, x, y + h / 2, z, 5); box(0.05, 0.7, 1.1, roof, x, y + h - 0.4, z + 0.55); };
  const t = Math.max(1, tier);
  box(1, 0.6, 1, DIRT, 0, -0.3, 0);                                  // (a speck: every mesh needs something at its middle)
  switch (type) {
    case 'house': {
      const h = t === 3 ? 5 : 3.2;
      box(5.2, 1.2, 5.2, STONE2, 0, -0.3, 0);
      box(4.6, h, 4.4, PLASTER, 0, 0.3 + h / 2, 0);
      for (const x of [-2.3, 2.3]) box(0.25, h, 0.25, TIMBER, x, 0.3 + h / 2, 2.2);
      box(4.7, 0.22, 0.25, TIMBER, 0, 0.3 + h * 0.55, 2.22);
      box(1.1, 1.9, 0.15, TIMBER, 0, 1.25, 2.25);                       // door
      for (const x of [-1.5, 1.5]) box(0.8, 0.8, 0.12, 0x3a5d80, x, 0.3 + h * 0.72, 2.25);
      gable(4.6, 4.4, 0.3 + h, 2.3, t >= 2 ? roof : THATCH);
      if (t >= 2) box(0.7, 2.2, 0.7, STONE2, 1.4, 0.3 + h + 1.1, -0.8);    // chimney
      if (t >= 3) flag(-2.4, 0.3 + h, 2.4, 2.4);
      break;
    }
    case 'farm': {
      // fields (the front) and a barn at the back (the solid part: 5 × 5, 3.5 m back)
      for (let r = 0; r < 5; r++) box(10.6, 0.3, 1.1, r % 2 ? CROP : CROP2, 0, 0.05, -1.4 + r * 1.55);
      for (let r = 0; r < 5; r++) box(10.6, 0.05, 0.4, DIRT, 0, 0.2, -0.65 + r * 1.55);
      for (const x of [-5.8, 5.8]) for (let z = -5.5; z <= 5.6; z += 1.85) box(0.15, 0.9, 0.15, TIMBER, x, 0.45, z);
      for (const x of [-5.8, 5.8]) box(0.08, 0.1, 11.2, TIMBER, x, 0.7, 0);
      box(4.6, 3.2, 4.4, 0xb8573c, 0, 1.6, -3.5);                        // barn
      box(1.8, 2.2, 0.15, 0xf4ead2, 0, 1.1, -1.28);
      gable(4.6, 4.4, 3.2, 2.2, roof, 0, -3.5);
      if (t >= 2) { cyl(1, 4.2, 0xd8d0c0, 3.4, 2.1, -4.6, 10); cone(1.15, 1.2, roof, 3.4, 4.8, -4.6, 10); }   // silo
      if (t >= 3) { cyl(0.6, 1.4, 0xe8c85a, -3.8, 0.7, -2.6, 8); cyl(0.6, 1.4, 0xe8c85a, -4.4, 0.7, -4, 8); }  // hay bales
      break;
    }
    case 'mine': {
      box(7, 4.5, 6.4, 0x8d8a84, 0, 2.2, -0.6);                          // the rock it is dug into
      box(5.6, 2.4, 4.8, 0x9e9b95, 0.6, 5.2, -1.2, 0.3);
      box(2.6, 3, 0.8, 0x1d1713, 0, 1.5, 2.65);                          // the dark entrance
      for (const x of [-1.45, 1.45]) box(0.35, 3.3, 0.35, PLANK, x, 1.65, 2.9);
      box(3.4, 0.35, 0.4, PLANK, 0, 3.3, 2.9);
      box(0.22, 0.1, 5, 0x6b6b6b, -0.4, 0.05, 4.2); box(0.22, 0.1, 5, 0x6b6b6b, 0.4, 0.05, 4.2);   // rails
      box(1.3, 0.8, 1.6, PLANK, 0, 0.6, 5.2);                            // cart
      box(1.1, 0.4, 1.3, 0xd4af37, 0, 1.1, 5.2);                         // with gold ore
      flag(2.4, 4.5, 2.2);
      if (t >= 2) { box(1.6, 2.6, 1.6, TIMBER, -2.6, 1.3, 2.5); gable(1.6, 1.6, 2.6, 1, roof, -2.6, 2.5); }
      if (t >= 3) { box(0.5, 4, 0.5, PLANK, 2.6, 2, 3.2); box(2.5, 0.3, 0.3, PLANK, 1.6, 4, 3.2); }   // a hoist
      break;
    }
    case 'barracks': {
      box(10.6, 1, 7.6, STONE2, 0, 0, 0);
      box(10, 3.6, 7, t >= 3 ? STONE : PLASTER, 0, 2.3, 0);
      for (const x of [-4.9, -1.6, 1.6, 4.9]) box(0.3, 3.6, 0.3, TIMBER, x, 2.3, 3.5);
      box(2, 2.6, 0.2, TIMBER, 0, 1.8, 3.52);
      gable(10, 7, 4.1, 2.8, roof);
      for (const x of [-3.2, 3.2]) box(1.2, 1.6, 0.12, roof, x, 2.7, 3.55);   // banners
      // training dummies and a weapon rack out front
      for (const x of [-3.5, 3.5]) { cyl(0.1, 1.6, TIMBER, x, 0.8, 5.4, 5); box(0.9, 0.12, 0.12, TIMBER, x, 1.3, 5.4); cyl(0.25, 0.3, 0xd8c79a, x, 1.75, 5.4, 6); }
      box(1.6, 1.2, 0.3, TIMBER, 0, 0.6, 5.2);
      if (t >= 2) flag(4.8, 6.2, -3.2, 3);
      break;
    }
    case 'tower': {
      const h = [10, 12.5, 15][t - 1];
      cyl(2.2, h, STONE, 0, h / 2, 0, 8, 1.8);
      cyl(2.5, 0.8, STONE2, 0, h + 0.4, 0, 8);
      for (let a = 0; a < 8; a++) box(0.7, 0.9, 0.5, STONE, Math.cos(a * Math.PI / 4) * 2.2, h + 1.25, Math.sin(a * Math.PI / 4) * 2.2, -a * Math.PI / 4);
      if (t >= 2) cone(2.8, 2.6, roof, 0, h + 2.8, 0, 8);
      box(0.9, 1.8, 0.2, TIMBER, 0, 0.9, 2.05);
      for (const y of [h * 0.45, h * 0.75]) box(0.35, 0.9, 0.2, 0x2a2018, 0, y, 2.1 - (y / h) * 0.35);
      flag(0, h + (t >= 2 ? 4 : 1.6), 0, 2.2);
      break;
    }
    case 'wall': break;                    // walls are drawn as one InstancedMesh (WallView)
    case 'gate': {
      const h = 4.6 + (t - 1) * 0.6;
      for (const x of [-2.5, 2.5]) { box(1.6, h + 1.2, 2.4, STONE, x, (h + 1.2) / 2, 0); cone(1.3, 1.6, roof, x, h + 2, 0, 4, Math.PI / 4); }
      box(3.4, 1.2, 2.2, STONE, 0, h - 0.4, 0);
      box(3.3, h - 1.2, 0.25, TIMBER, 0, (h - 1.2) / 2, 0.5);
      box(3.3, h - 1.2, 0.25, TIMBER, 0, (h - 1.2) / 2, -0.5);
      for (const y of [1, 2.4]) box(3.4, 0.18, 0.3, 0x4a4a4a, 0, y, 0.62);
      box(1, 1.4, 0.1, roof, 0, h - 0.4, 1.12);
      break;
    }
    case 'blacksmith': {
      box(7.4, 0.8, 6.4, STONE2, 0, 0, 0);
      box(4.6, 3.2, 6, STONE, -1.4, 2, 0);
      gable(6, 4.6, 3.6, 2.2, roof, -1.4, 0);
      parts[parts.length - 1][2] = M(-1.4, 3.6, 0, Math.PI / 2);
      for (const z of [-2.8, 2.8]) box(0.3, 2.6, 0.3, TIMBER, 2.8, 1.7, z);   // the open forge shed
      box(3.4, 0.25, 6.2, PLANK, 1.6, 3.1, 0);
      box(1.6, 1.2, 1.6, 0x5a4a42, 2.1, 1, -1.5);                       // forge
      box(1.1, 0.3, 1.1, 0xff7a1a, 2.1, 1.65, -1.5);                     // its fire
      box(0.9, 0.6, 0.45, 0x3c3f44, 2.1, 0.9, 1.4);                      // anvil
      box(0.9, 4.4, 0.9, STONE2, -3.4, 4, -2.4);                        // chimney
      if (t >= 2) for (const z of [-0.8, 0, 0.8]) box(0.08, 1.2, 0.5, 0xb9c0c8, 3.55, 1.6, z);   // swords on the rack
      if (t >= 3) flag(-3.4, 6.2, -2.4, 2);
      break;
    }
    case 'market': {
      box(8.6, 0.25, 8.6, 0xd8cdb4, 0, 0.1, 0);
      const stall = (x, z, ry) => {
        for (const [a, b] of [[-1.2, -0.8], [1.2, -0.8], [-1.2, 0.8], [1.2, 0.8]]) box(0.12, 2.2, 0.12, TIMBER, x + a * Math.cos(ry) + b * Math.sin(ry), 1.1, z - a * Math.sin(ry) + b * Math.cos(ry));
        box(2.6, 0.9, 1.6, PLANK, x, 0.45, z, ry);
        for (let s = 0; s < 4; s++) box(0.65, 0.12, 1.9, s % 2 ? 0xffffff : roof, x + (-0.98 + s * 0.65) * Math.cos(ry), 2.3, z - (-0.98 + s * 0.65) * Math.sin(ry), ry);
        box(0.5, 0.35, 0.5, [0xd9483b, 0xe6b33a, 0x6fb24a][Math.abs(Math.round(x + z)) % 3], x, 1.05, z, ry);
      };
      stall(-2.4, -2.4, 0); stall(2.4, -2.4, 0); stall(-2.4, 2.4, Math.PI); if (t >= 2) stall(2.4, 2.4, Math.PI);
      cyl(0.9, 0.9, STONE2, 0, 0.45, 0, 10); cyl(0.6, 0.2, 0x3c88c4, 0, 0.95, 0, 10);    // a fountain in the middle
      if (t >= 3) flag(0, 0.9, 0, 3.5);
      break;
    }
    case 'port': {
      // the land end (the back, 10 × 5, 2.5 m back) has a shed; the pier runs out over the water at the front
      box(4.4, 2.8, 4, PLANK, -2.4, 1.4, -2.6);
      gable(4.4, 4, 2.8, 1.8, roof, -2.4, -2.6);
      box(3, 0.3, 9.6, PLANK, 2.2, 0.35, 0.2);                            // pier
      for (const z of [-2, 0.6, 3.2]) for (const x of [0.8, 3.6]) cyl(0.16, 2.6, TIMBER, x, -0.9, z, 6);
      box(0.4, 0.6, 0.4, PLANK, 3.4, 0.8, 4.4); box(0.5, 0.5, 0.5, PLANK, 1, 0.75, -1);
      if (t >= 2) { box(0.3, 5, 0.3, TIMBER, -0.6, 2.5, -0.6); box(3.4, 0.25, 0.25, TIMBER, 1, 4.8, -0.6); }   // crane
      if (t >= 3) flag(3.6, 0.5, 4.6, 3.2);
      break;
    }
    case 'workshop': {
      box(10.4, 0.6, 9.4, STONE2, 0, -0.1, 0);
      for (const x of [-4.9, 4.9]) for (const z of [-4.35, 0, 4.35]) box(0.4, 4.4, 0.4, TIMBER, x, 2.2, z);
      box(10.4, 0.3, 9.2, PLANK, 0, 4.4, 0);
      gable(10, 9, 4.5, 2.8, roof);
      box(10, 3.6, 0.3, PLANK, 0, 1.8, -4.5);
      // a catapult being made inside
      box(2, 0.4, 3.2, PLANK, 0, 0.6, 0.6); for (const x of [-0.8, 0.8]) for (const z of [-0.6, 1.8]) cyl(0.45, 0.2, TIMBER, x * 1.4, 0.5, z, 8);
      box(0.25, 2.6, 0.25, TIMBER, 0, 1.6, 0.2, 0); box(0.3, 0.3, 2.6, PLANK, 0, 2.2, 1);
      if (t >= 2) for (const x of [-3.5, 3.5]) box(0.8, 0.8, 2.4, PLANK, x, 0.5, 2.5);
      if (t >= 3) flag(4.8, 7, -4.2, 3);
      break;
    }
  }
  const mesh = new THREE.Mesh(mergeParts(parts), flatMat());
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
// a building being built: its frame of poles and planks, as tall as it has got
export function makeScaffold(type, w, d) {
  const parts = [], h = type === 'tower' ? 8 : type === 'wall' ? 2 : 3.4;
  for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) parts.push([new THREE.CylinderGeometry(0.1, 0.1, h, 5), PLANK, M(x, h / 2, z)]);
  for (const y of [h * 0.5, h]) {
    parts.push([new THREE.BoxGeometry(w, 0.14, 0.14), PLANK, M(0, y, -d / 2)]); parts.push([new THREE.BoxGeometry(w, 0.14, 0.14), PLANK, M(0, y, d / 2)]);
    parts.push([new THREE.BoxGeometry(0.14, 0.14, d), PLANK, M(-w / 2, y, 0)]); parts.push([new THREE.BoxGeometry(0.14, 0.14, d), PLANK, M(w / 2, y, 0)]);
  }
  parts.push([new THREE.BoxGeometry(w * 0.9, 0.2, d * 0.9), 0xb89a6a, M(0, 0.1, 0)]);
  parts.push([new THREE.BoxGeometry(1, 0.5, 0.7), STONE2, M(w / 2 - 0.8, 0.25, d / 2 + 0.8)]);
  parts.push([new THREE.BoxGeometry(1.4, 0.3, 0.5), PLANK, M(-w / 2 + 0.9, 0.15, d / 2 + 0.8)]);
  const mesh = new THREE.Mesh(mergeParts(parts), flatMat());
  mesh.castShadow = true;
  return mesh;
}
// every wall segment on the map, as one InstancedMesh (each segment 2 × 2 m, merlons on top; taller with tiers)
export function makeWallMesh(cap = 2400) {
  const parts = [[new THREE.BoxGeometry(2.02, 3.4, 1.6), STONE, M(0, 1.7, 0)], [new THREE.BoxGeometry(2.1, 0.35, 1.8), STONE2, M(0, 3.45, 0)]];
  for (const x of [-0.6, 0.6]) parts.push([new THREE.BoxGeometry(0.6, 0.7, 1.7), STONE, M(x, 3.95, 0)]);
  parts.push([new THREE.BoxGeometry(2.2, 1.6, 2.2), STONE2, M(0, -0.6, 0)]);
  const mesh = new THREE.InstancedMesh(mergeParts(parts), flatMat(), cap);
  mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.setColorAt(0, new THREE.Color(1, 1, 1));
  return mesh;
}
