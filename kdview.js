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
    const list = map.trees.filter(t => t[3] === type);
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
    mesh.userData = { list, mats };
    out.push(mesh);
  }
  return out;
}
function buildRocks(map, shadows) {
  const geo = mergeParts([[new THREE.DodecahedronGeometry(1, 0), 0xa8a39a]]);
  const mesh = new THREE.InstancedMesh(geo, flatMat(), Math.max(1, map.rocks.length));
  mesh.count = map.rocks.length;
  const c = new THREE.Color();
  map.rocks.forEach(([x, z, s], k) => {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, heightAt(map, x, z) + s * 0.2, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(hash(k, 1) * 3, hash(k, 2) * 6, hash(k, 3) * 3)), new THREE.Vector3(s * 1.3, s * 0.9, s * 1.1));
    mesh.setMatrixAt(k, m);
    c.setHSL(0, 0, 0.85 + hash(k, 4) * 0.25); mesh.setColorAt(k, c);
  });
  mesh.castShadow = shadows; mesh.receiveShadow = true;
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
  return {
    group, ground, water, trees, rocks,
    // hide the trees standing where castles are (clear = [{ x, z, r }])
    clearTrees(clear) {
      for (const mesh of trees) {
        const { list, mats } = mesh.userData;
        list.forEach(([x, z], k) => { const hidden = clear.some(c => (c.x - x) * (c.x - x) + (c.z - z) * (c.z - z) < c.r * c.r); mesh.setMatrixAt(k, hidden ? zero : mats[k]); });
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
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
