// The drone maps' built things (v15.8), drawn from Medium effects up (Low: the plain ones in droneview.js). Drawn only: what a
// drone can hit is unchanged (dronemaps.js).
//   metreUV     lays a picture on any flat-sided shape in metres, so nothing is stretched
//   frontGeo    a house front in whole windows and whole floors (the shader in dronelook.js draws the rooms behind the glass)
//   cityGround  Skyline's streets, crossings and pavements, and the rest of the city out to the haze
//   polished    floors that mirror what stands on them (hangar, Laser Arena)
//   hangarShell walls, roof and skylights · lampLight: cones of light under lamps · roadMat: Ridgeway's road
import * as THREE from 'three';
import { surface } from './dronetex.js';
import { hash2 } from './world.js';

const flat = (g) => (g.index ? g.toNonIndexed() : g);
// texture coordinates in metres, each triangle by the way it faces: along the wall and up it (floors: x and z)
export function metreUV(g0) {
  const g = flat(g0), p = g.attributes.position, uv = new Float32Array(p.count * 2), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    n.subVectors(b, a).cross(c.clone().sub(a)).normalize();
    // (t: level, along the face; s: up the face)
    const lying = Math.abs(n.y) > 0.96, tx = lying ? 1 : n.z, tz = lying ? 0 : -n.x, l = Math.hypot(tx, tz) || 1, T = [tx / l, tz / l], S = lying ? [0, 0, 1] : [n.y * T[1], n.z * T[0] - n.x * T[1], -n.y * T[0]];
    [a, b, c].forEach((v, j) => { uv[(i + j) * 2] = v.x * T[0] + v.z * T[1]; uv[(i + j) * 2 + 1] = v.x * S[0] + v.y * S[1] + v.z * S[2]; });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
// the four sides of a tall building: u in windows (64 × the building's number + 16 × the side), v in floors from just above
// the shops. Its roof is another surface (roofGeo).
export const BAY = 3.5;
export function frontGeo(s, id) {
  const g = new THREE.BufferGeometry(), hx = s.sx / 2, hz = s.sz / 2, y0 = s.y - s.sy / 2, y1 = s.y + s.sy / 2, pos = [], nor = [], uv = [], first = y0 < 1 && s.sy > 9 ? y0 + 4 : y0;
  [[1, 0, hz, hx], [0, 1, hx, hz], [-1, 0, hz, hx], [0, -1, hx, hz]].forEach(([tx, tz, out, half], k) => {
    // (t = along the side, seen from outside to the right; it faces n)
    const nx = -tz, nz = tx, n = Math.max(1, Math.round(half * 2 / BAY)), P = (q, y) => { const u = q * half; pos.push(nx * out + tx * u, y - s.y, nz * out + tz * u); nor.push(nx, 0, nz); uv.push(id * 64 + k * 16 + (q + 1) / 2 * n, (y - first) / BAY); };
    void nx; for (const [q, y] of [[-1, y0], [1, y0], [1, y1], [-1, y0], [1, y1], [-1, y1]]) P(q, y);
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.rotateY(s.ry || 0); g.translate(s.x, s.y, s.z);
  return g;
}
// a farm building's roof and everything on its walls: overhanging sheets with an edge you can see, gables in the wall's own boards,
// white trim, doors where the ground is level with the floor, windows (d = the map's 'roof' piece; gy(x, z) = the ground)
export function farmHouse(d, gy, add) {
  const barn = d.wall === 'barn', hw = d.sx / 2 - 0.4, hl = d.sz / 2 - 0.4, H = d.h, a = Math.atan2(H, hw), T = 0.16, out = 0.5, L = (hw + out) / Math.cos(a), c = Math.cos(d.ry), s = Math.sin(d.ry);
  const put = (key, g) => add(key, metreUV(g.rotateY(d.ry).translate(d.x, d.y, d.z))), B = (key, x, y, z, sx, sy, sz, rz = 0) => put(key, new THREE.BoxGeometry(sx, sy, sz).rotateZ(rz).translate(x, y, z));
  const trim = barn ? 'white' : 'wood', gz = hl + out;
  for (const q of [-1, 1]) {
    // (its underside runs through the top edge of the wall)
    const mx = q * (hw + out) / 2, my = H - (hw + out) / 2 * Math.tan(a), nx = q * Math.sin(a) * T / 2, ny = Math.cos(a) * T / 2;
    B(d.mat, mx + nx, my + ny, 0, L, T, gz * 2, -q * a);
    B(trim, q * (hw + out + 0.02), -out * Math.tan(a) + 0.04, 0, 0.07, 0.24, gz * 2 + 0.06);
    for (const e of [-1, 1]) B(trim, mx, my - 0.02, e * (gz + 0.02), L, 0.26, 0.07, -q * a);
    // the gable
    const g = new THREE.BufferGeometry(), z = q * hl; g.setAttribute('position', new THREE.Float32BufferAttribute(q > 0 ? [-hw, 0, z, hw, 0, z, 0, H, z] : [hw, 0, z, -hw, 0, z, 0, H, z], 3)); g.computeVertexNormals(); put(d.wall, g);
  }
  B(d.mat, 0, H + T * 0.75, 0, 0.5, 0.12, gz * 2 + 0.04);
  const wallY = d.base - d.y;      // (the top of the stone base, seen from the eaves)
  if (barn) for (const x of [-hw, hw]) for (const z of [-hl, hl]) B(trim, x, wallY / 2 - 0.02, z, 0.3, -wallY - 0.04, 0.3);
  // things on a side: k 0…3 = +z, +x, −z, −x; u = along it, y = its middle, seen from the eaves
  const side = (k) => { const w = k % 2 ? hl : hw, o = k % 2 ? hw : hl, t = k * Math.PI / 2, S = Math.sin(t), C = Math.cos(t); return { w, at: (u, n) => [u * C + (o + n) * S, -u * S + (o + n) * C], on: (key, u, y, n, sx, sy, sz, rz = 0) => put(key, new THREE.BoxGeometry(sx, sy, sz).rotateZ(rz).translate(u, y, o + n).rotateY(t)), ground: (u) => { const [lx, lz] = [u * C + (o + 0.6) * S, -u * S + (o + 0.6) * C]; return gy(d.x + lx * c + lz * s, d.z - lx * s + lz * c) - d.y; } }; };
  const frame = (f, u, y, w, h, b, key) => { for (const q of [-1, 1]) { f.on(key, u + q * w / 2, y, 0.05, b, h + b, 0.1); f.on(key, u, y + q * h / 2, 0.05, w + b, b, 0.1); } };
  const pane = (f, u, y, w, h) => { if (f.ground(u) > y - h / 2 - 0.25) return; f.on('window', u, y, 0.02, w, h, 0.04); frame(f, u, y, w, h, 0.13, trim); f.on(trim, u, y, 0.05, 0.06, h, 0.06); f.on(trim, u, y, 0.05, w, 0.06, 0.06); };
  const F = [0, 1, 2, 3].map(side), floor = (f, u) => Math.max(wallY, f.ground(u) + 0.05), level = (f, u) => f.ground(u) > wallY - 0.75 && floor(f, u) < wallY + 2.2;
  if (barn) {
    for (const k of [0, 2]) {
      const f = F[k], y0 = floor(f, 0), dw = hw * 0.62, dh = Math.min(4.2, -y0 - 0.7);
      if (level(f, 0) && dh > 2.4) {      // the big doors: two leaves with their braces
        for (const q of [-1, 1]) { const u = q * dw / 2; f.on(d.wall, u, y0 + dh / 2, 0.03, dw - 0.05, dh, 0.06); frame(f, u, y0 + dh / 2, dw - 0.2, dh - 0.2, 0.2, trim); const l = Math.hypot(dw - 0.3, dh - 0.3), r = Math.atan2(dh - 0.3, dw - 0.3); for (const e of [-1, 1]) f.on(trim, u, y0 + dh / 2, 0.045, l, 0.17, 0.07, e * r); }
      } else for (const u of [-hw * 0.5, hw * 0.5]) pane(f, u, wallY + 2.2, 1.2, 1.2);
      f.on(d.wall, 0, 1.15, 0.03, 1.7, 1.9, 0.06); frame(f, 0, 1.15, 1.7, 1.9, 0.17, trim); f.on(trim, 0, 1.15, 0.045, 2.3, 0.14, 0.07, 0.84);      // (the hay loft)
    }
    for (const k of [1, 3]) for (let u = -hl + 2.6, n = Math.max(1, Math.round((hl * 2 - 5.2) / 4)), i = 0; i <= n; i++) pane(F[k], u + i * (hl * 2 - 5.2) / n, wallY + 2.6, 1.05, 1.05);
  } else {
    // (the door goes on the side that is most level with the floor)
    const door = [1, 3, 0, 2].filter(k => level(F[k], 0)).sort((p, q) => Math.abs(F[p].ground(0) - wallY) - Math.abs(F[q].ground(0) - wallY))[0];
    F.forEach((f, k) => {
      const n = f.w > 4.4 ? [-0.62, 0.62] : [-0.52, 0.52], two = -wallY > 4.4;
      if (k === door) { const y0 = floor(f, 0); f.on('crate', 0, y0 + 1.05, 0.04, 1.05, 2.1, 0.08); frame(f, 0, y0 + 1.05, 1.1, 2.1, 0.16, trim); f.on('stone', 0, y0 - 0.12, 0.45, 1.7, 0.3, 0.9); }
      for (const q of n) { pane(f, q * f.w, wallY + 1.5, 1, 1.25); if (two) pane(f, q * f.w, wallY + 3.9, 1, 1.15); }
      if (k % 2 === 0) pane(f, 0, H * 0.34, 0.8, 0.9);
    });
  }
}
export function roofGeo(s) { const g = new THREE.PlaneGeometry(s.sx, s.sz); g.rotateX(-Math.PI / 2); g.rotateY(s.ry || 0); g.translate(s.x, s.y + s.sy / 2, s.z); return metreUV(g); }
const slab = (x, y, z, sx, sy, sz) => metreUV(new THREE.BoxGeometry(sx, sy, sz).translate(x, y, z));
const sheet = (x, y, z, sx, sz) => metreUV(new THREE.PlaneGeometry(sx, sz).rotateX(-Math.PI / 2).translate(x, y, z));

// ---------- Skyline's streets ----------
// add(key, geo) = the scene's Merger; returns the far city's group
export function cityGround(group, m, look, add) {
  const [W, D] = m.size, S = m.streets, P = S.blk + S.st, o = (i) => S.st + i * P;
  const g = new THREE.Mesh(sheet(W / 2, 0, D / 2, 3000, 3000), look.mat('asphalt')); g.receiveShadow = true; g.userData.casts = false; group.add(g);
  for (let i = 0; i < S.n; i++) for (let k = 0; k < S.n; k++) add(i === 2 && k === 2 ? 'park' : 'sidewalk', slab(o(i) + S.blk / 2, 0.08, o(k) + S.blk / 2, S.blk, 0.16, S.blk));
  // the park's edge, dashed middles, stop lines and crossings
  { const x = o(2) + S.blk / 2, z = o(2) + S.blk / 2, h = S.blk / 2; for (const s of [-1, 1]) { add('ledge', slab(x, 0.1, z + s * (h - 0.18), S.blk + 0.04, 0.24, 0.4)); add('ledge', slab(x + s * (h - 0.18), 0.1, z, 0.4, 0.24, S.blk - 0.76)); } }
  const line = (x, z, w, d) => add('line', sheet(x, 0.015, z, w, d));
  for (let i = 0; i <= S.n; i++) for (let k = 0; k <= S.n; k++) {
    const cx = i * P + S.st / 2, cz = k * P + S.st / 2, r = S.st / 2;
    for (let a = 0; a < 7; a++) { const q = -r + 2 + a * (S.st - 4) / 6; for (const s of [-1, 1]) { line(cx + q, cz + s * (r + 2.2), 1.1, 3); line(cx + s * (r + 2.2), cz + q, 3, 1.1); } }
    if (k < S.n) for (let a = r + 7; a < P - r - 5; a += 7) line(cx, cz + a, 0.2, 3.4);
    if (i < S.n) for (let a = r + 7; a < P - r - 5; a += 7) line(cx + a, cz, 3.4, 0.2);
  }
  // the rest of the city: blocks of buildings on every side, lower the farther out
  const FAC = ['facade1', 'facade2', 'facade3', 'facade4', 'facade1', 'glass'], N = look.hi ? 6 : 4, parts = new Map(), put = (k, geo) => { if (!parts.has(k)) parts.set(k, []); parts.get(k).push(geo); };
  let id = 200;
  for (let i = -N; i < S.n + N; i++) for (let k = -N; k < S.n + N; k++) {
    if (i >= 0 && k >= 0 && i < S.n && k < S.n) continue;
    const q = (a) => hash2(i * 31 + a * 7 + 900, k * 17 + a * 3 + 700), x0 = o(i) + 2, z0 = o(k) + 2, w = S.blk - 4, out = Math.max(-i, i - S.n + 1, -k, k - S.n + 1), cut = q(1) < 0.45 ? [[0, 0, 1, 0.5], [0, 0.5, 0.5, 1], [0.5, 0.5, 1, 1]] : [[0, 0, 0.5, 1], [0.5, 0, 1, 1]];
    put('sidewalk', slab(o(i) + S.blk / 2, 0.08, o(k) + S.blk / 2, S.blk, 0.16, S.blk));
    cut.forEach(([a, b, c, d], j) => {
      const h = 14 + Math.floor(q(j + 2) ** 2 * 18) * BAY + (q(j + 9) > 0.93 ? 45 : 0) + 4 - Math.min(6, out), s = { x: x0 + (a + c) / 2 * w, z: z0 + (b + d) / 2 * w, y: h / 2, sx: (c - a) * w - 2, sy: h, sz: (d - b) * w - 2 };
      put(FAC[Math.floor(q(j + 5) * 6)], frontGeo(s, id = 200 + (id - 199) % 800)); put('roofing', roofGeo(s));
      if (q(j + 12) > 0.4) put('roofing', slab(s.x + (q(j + 13) - 0.5) * s.sx * 0.5, h + 1.4, s.z + (q(j + 14) - 0.5) * s.sz * 0.5, 5, 2.8, 4));
    });
  }
  for (const [k, list] of parts) { const me = new THREE.Mesh(join(list), look.mat(k)); me.userData.noBake = true; group.add(me); }
}
export function join(list) {
  list = list.map(flat); let n = 0; for (const g of list) n += g.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.computeBoundingSphere();
  return g;
}

// ---------- floors that shine ----------
export function polished(m, look, map) {
  const [W, D] = m.size, arena = m.groundMat === 'arena';
  if (look.hi && look.K.mirror) { const mr = look.addMirror(look.K.mirror.y, { size: look.K.mirror.k, blur: true }); look.U.uMir.value = mr.rt.texture; look.U.uMm.value = mr.matrix; const k = arena ? 1 : 0.95; look.pre.push(() => { look.U.uMk.value.w = mr.on ? k : 0; }); if (arena) look.U.uMk.value.set(0.02, 0.4, 3, k); }
  const mt = new THREE.MeshLambertMaterial(arena ? { map, color: '#d8dce8' } : { color: '#8b8d8c' });
  look.dress(mt, { det: arena ? 'screed' : 'screed', m: arena ? 5 : 7, c2: '#5a5750', relief: arena ? 0.35 : 0.6, gloss: look.hi ? 0 : 0.22, old: arena ? 0.4 : 0.9, floor: look.hi });
  const g = new THREE.Mesh(sheet(W / 2, 0, D / 2, W, D), mt);
  if (arena && map) { map.repeat.set(1 / 10, 1 / 10); }
  g.receiveShadow = true; g.userData.casts = false;
  return g;
}

// ---------- the hangar ----------
export function hangarShell(group, m, look) {
  const { W, D, H } = m.indoor, R = D * 0.9, half = Math.asin(0.5 / 0.9), cy = H + 2 - R * Math.cos(half) + 6, own = (c, o) => look.dress(new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide }), o);
  const wall = own('#8d979e', { det: 'corr', m: 1.7, c2: '#7d756c', relief: 1.1, old: 0.5 }), low = own('#a19f98', { det: 'concrete', m: 4, c2: '#5f5c52', relief: 1, old: 1 }), dark = own('#7a838c', { det: 'corr', m: 2.2, c2: '#5a544c', relief: 1, old: 0.6 });
  const steel = look.mat('steel'), put = (g, mt, casts = false) => { const me = new THREE.Mesh(g, mt); me.userData.casts = casts; me.receiveShadow = true; group.add(me); return me; };
  for (const [x, z, w, ry] of [[W / 2, 0, W, 0], [W / 2, D, W, Math.PI], [0, D / 2, D, Math.PI / 2], [W, D / 2, D, -Math.PI / 2]]) {
    // (the end walls go up into the arch of the roof)
    const h = ry === 0 || ry === Math.PI ? H + 8 : cy + R + 1;
    put(metreUV(new THREE.PlaneGeometry(w, h).rotateY(ry).translate(x, h / 2, z)), wall);
    // a low concrete wall it stands on (just in front of the sheets), and a rail along its top
    const e = 0.06, nx = Math.sin(ry) * e, nz = Math.cos(ry) * e;
    put(metreUV(new THREE.PlaneGeometry(w, 1.5).rotateY(ry).translate(x + nx, 0.75, z + nz)), low);
    put(metreUV(new THREE.BoxGeometry(w, 0.14, 0.12).rotateY(ry).translate(x + nx, 1.55, z + nz)), steel);
  }
  // the roof: dark sheets with two long strips of skylight, held up by steel arches
  const arc = (a0, a1, r, mt) => { const n = Math.max(2, Math.round((a1 - a0) * 24)), list = []; for (let i = 0; i < n; i++) { const p = a0 + (a1 - a0) * i / n, q = a0 + (a1 - a0) * (i + 1) / n, L = r * (q - p); list.push(new THREE.PlaneGeometry(W, L).rotateX(Math.PI / 2 + (p + q) / 2).translate(W / 2, cy + r * Math.cos((p + q) / 2), D / 2 + r * Math.sin((p + q) / 2))); } return put(metreUV(join(list)), mt); };
  arc(-half, half, R, dark);
  const day = look.dress(new THREE.MeshBasicMaterial({ color: '#dcecfb', side: THREE.DoubleSide })), bars = [];
  for (const s of [-1, 1]) for (let x = 6; x < W; x += 12) {
    const a = s * 0.21, w = 0.1, r = R - 0.12;
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(10.2, r * w).rotateX(Math.PI / 2 + a).translate(x + 6 > W ? x : x + 6, cy + r * Math.cos(a), D / 2 + r * Math.sin(a)), day); if (x + 12 <= W) { pane.userData.casts = false; group.add(pane); }
    if (x + 12 <= W) for (const q of [-3, 0, 3]) bars.push(new THREE.BoxGeometry(0.12, 0.1, r * w).rotateX(a).translate(x + 6 + q, cy + (r - 0.05) * Math.cos(a), D / 2 + (r - 0.05) * Math.sin(a)));
  }
  put(metreUV(join(bars)), steel);
  const ribs = []; for (let x = 6; x < W; x += 12) { const g = new THREE.TorusGeometry(R - 0.2, 0.3, 6, 40, 2 * half); g.rotateZ(Math.PI / 2 - half); g.rotateY(Math.PI / 2); g.translate(x, cy, D / 2); ribs.push(g); }
  put(join(ribs), steel);
  for (const z of [D * 0.25, D * 0.5, D * 0.75]) put(metreUV(new THREE.BoxGeometry(W, 0.16, 0.16).translate(W / 2, cy + (R - 0.35) * Math.cos(Math.asin((z - D / 2) / R)), z)), steel);
  // the big doors (shut), painted lines
  const dm = own('#5f6b78', { det: 'corr', m: 2.6, c2: '#54443a', relief: 1.2, old: 0.8 });
  put(metreUV(new THREE.PlaneGeometry(D - 8, H - 4).rotateY(-Math.PI / 2).translate(W - 0.07, (H - 4) / 2, D / 2)), dm);
  for (let i = 0; i <= 4; i++) put(metreUV(new THREE.BoxGeometry(0.16, H - 4, 0.2).translate(W - 0.1, (H - 4) / 2, 4 + i * (D - 8) / 4)), steel);
  const paint = look.dress(new THREE.MeshLambertMaterial({ color: '#d2a62c', polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { det: 'asphalt', m: 4, c2: '#6b6553', relief: 0.3, old: 1.2 });
  for (const [x, z, w, d] of [[W / 2, 8, W - 10, 0.25], [W / 2, D - 8, W - 10, 0.25], [40, D / 2, 0.25, D - 20]]) put(sheet(x, 0.015, z, w, d), paint);
}

// a cone of light hanging under a lamp: soft at its sides, fading on the way down
export function lampLight(group, look, list) {
  if (!list.length) return;
  const g = new THREE.CylinderGeometry(1, 1, 1, 28, 6, true); g.translate(0, -0.5, 0);
  const mt = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { ...look.U },
    vertexShader: `attribute vec3 aCol; attribute vec2 aR; varying vec3 vC; varying vec3 vN; varying vec3 vP; varying float vT;
      void main() { float t = -position.y; vec3 p = position; float r = mix(aR.x, aR.y, t); p.xz *= r; vec4 w = instanceMatrix * vec4(p, 1.0); vT = t; vC = aCol; vP = w.xyz; vN = normalize(mat3(instanceMatrix) * vec3(position.x, 0.0, position.z)); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `varying vec3 vC; varying vec3 vN; varying vec3 vP; varying float vT;
      void main() { vec3 v = vP - cameraPosition; float l = length(v); v /= l; float side = abs(dot(normalize(vN), v)) / max(0.25, sqrt(1.0 - min(0.94, v.y * v.y)));
        float a = pow(clamp(side, 0.0, 1.0), 2.2) * pow(1.0 - vT, 1.7) * smoothstep(0.5, 6.0, l); gl_FragColor = vec4(vC * a, 1.0);
        #include <colorspace_fragment>
      }` });
  const im = new THREE.InstancedMesh(g, mt, list.length), m4 = new THREE.Matrix4(), col = [], rr = [], q = new THREE.Quaternion(), dn = new THREE.Vector3(0, -1, 0), c = new THREE.Color();
  list.forEach((l, i) => { const d = l.to ? new THREE.Vector3(l.to[0] - l.x, l.to[1] - l.y, l.to[2] - l.z).normalize() : dn; q.setFromUnitVectors(dn, d); m4.compose(new THREE.Vector3(l.x, l.y, l.z), q, new THREE.Vector3(1, l.h, 1)); im.setMatrixAt(i, m4); c.set(l.c); col.push(c.r * l.k, c.g * l.k, c.b * l.k); rr.push(l.r0, l.r1); });
  g.setAttribute('aCol', new THREE.InstancedBufferAttribute(new Float32Array(col), 3)); g.setAttribute('aR', new THREE.InstancedBufferAttribute(new Float32Array(rr), 2));
  im.frustumCulled = false; im.renderOrder = 4; im.userData.noBake = true; group.add(im);
}

// ---------- Ridgeway's road ----------
export const roadMat = (look) => look.dress(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), { code: { key: 'road', defs: ['DM_UV'], uniforms: { uDet: { value: surface('asphalt', look.r, look.hi) } }, colour: /* glsl */`
{
  // tar with patches and cracks, paler where the wheels run, painted lines worn away in places, gravel at the edges
  vec4 t = texture2D(uDet, vDmW.xz / 4.6), z = texture2D(uNz, vDmW.xz * 0.031), y = texture2D(uNz, vDmW.xz * 0.17 + 0.3); float u = vDmUv.x, s = vDmUv.y * 12.0, wd = fwidth(u);
  float track = exp(-pow((abs(u - 0.5) - 0.17) * 13.0, 2.0)) ;
  vec3 c = mix(vec3(0.098, 0.1, 0.106), vec3(0.052, 0.053, 0.058), t.g) * t.r * 2.0 * (0.78 + 0.5 * z.r) * (1.0 + 0.28 * track);
  float edge = 1.0 - smoothstep(0.018, 0.018 + wd, abs(abs(u - 0.5) - 0.455)), mid = (1.0 - smoothstep(0.011, 0.011 + wd, abs(u - 0.5))) * step(fract(s / 9.0), 0.45), worn = smoothstep(0.28, 0.5, t.r * 0.55 + y.a * 0.5);
  c = mix(c, vec3(0.66, 0.65, 0.6) * (0.6 + 0.8 * t.r), edge * worn * 0.9); c = mix(c, vec3(0.72, 0.46, 0.06) * (0.6 + 0.8 * t.r), mid * worn * 0.95);
  float dirt = smoothstep(0.43, 0.5, abs(u - 0.5) + (y.r - 0.5) * 0.05); c = mix(c, vec3(0.21, 0.17, 0.115) * (0.5 + t.r), dirt * 0.85);
  diffuseColor.rgb = c; dmNn = normalize(dmN + vec3(t.b * 2.0 - 1.0, 0.0, t.a * 2.0 - 1.0) * 0.8); dmGl = 0.05 * (1.0 - dirt);
}
` } });
