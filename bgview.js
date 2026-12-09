// Board Games: the shared 3D scene (three.js, screens only). A cosy table in a dim room under one warm hanging lamp,
// the 8 x 8 board (chess, checkers), the marks that light up squares (selected, legal moves, last move, check, the
// hovered square), a few shared materials, and a small animation helper (arcs, tumbles, drops).
// Units: one board square = 1. The table top is at y = 0; boards sit on it. Seat 0 sits at +z, seat 1 at −z.
// Everything is made in code (canvas textures, lathe / extrude shapes); nothing is loaded.
import * as THREE from 'three';

export const BOARD_TOP = 0.32;            // the 8 x 8 board's playing surface
const TABLE = { w: 26, d: 20 };

// ---------- textures ----------
function canvasTex(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat !== 1) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  return t;
}
// a seeded random (the same grain every time)
const rnd = (s) => () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
export function woodTex(base = [112, 70, 40], size = 512, seed = 7) {
  return canvasTex(size, size, (g, w, h) => {
    const r = rnd(seed);
    g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, w, h);
    // long grain lines with slow waves, darker rings, a few knots
    for (let i = 0; i < 140; i++) {
      const y0 = r() * h, k = 0.6 + r() * 0.8, dark = r() < 0.5;
      g.strokeStyle = dark ? `rgba(40,20,8,${0.06 + r() * 0.12})` : `rgba(255,220,170,${0.03 + r() * 0.06})`;
      g.lineWidth = 0.6 + r() * 2.2;
      g.beginPath();
      for (let x = 0; x <= w; x += 8) { const y = y0 + Math.sin(x / w * Math.PI * 2 * k + i) * 6 + Math.sin(x / 37 + i) * 1.5; if (x) g.lineTo(x, y); else g.moveTo(x, y); }
      g.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const x = r() * w, y = r() * h;
      for (let k = 7; k > 0; k--) { g.strokeStyle = `rgba(50,25,10,${0.08})`; g.lineWidth = 1.5; g.beginPath(); g.ellipse(x, y, k * 5, k * 1.8, 0, 0, Math.PI * 2); g.stroke(); }
    }
  });
}
export function feltTex(col = [34, 86, 58]) {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = `rgb(${col})`; g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data, r = rnd(3);
    for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 18; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    g.putImageData(img, 0, 0);
  }, 6);
}

// board colours (Settings → Board games): light squares, dark squares, the frame
export const BOARD_COLORS = {
  wood: { light: [214, 178, 128], dark: [112, 66, 36], frame: [70, 40, 22], text: 'rgba(240,220,190,.85)' },
  green: { light: [236, 236, 210], dark: [96, 134, 86], frame: [46, 58, 40], text: 'rgba(230,240,220,.85)' },
  blue: { light: [222, 228, 236], dark: [84, 112, 150], frame: [38, 46, 64], text: 'rgba(225,232,245,.85)' },
};
// the board's top: 8 x 8 squares with a border carrying a–h / 1–8 (flipped so each side reads its own)
function boardTex(colors, labels = true) {
  const S = 1024, B = 64, q = (S - 2 * B) / 8;
  return canvasTex(S, S, (g) => {
    g.fillStyle = `rgb(${colors.frame})`; g.fillRect(0, 0, S, S);
    const r = rnd(11);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const dark = ((x + y) & 1) === 1;
      const c = dark ? colors.dark : colors.light;
      g.fillStyle = `rgb(${c})`; g.fillRect(B + x * q, B + y * q, q, q);
      // faint wood grain on every square
      for (let k = 0; k < 9; k++) { g.strokeStyle = `rgba(0,0,0,${0.025 + r() * 0.03})`; g.lineWidth = 1 + r() * 2; const yy = B + y * q + r() * q; g.beginPath(); g.moveTo(B + x * q, yy); g.bezierCurveTo(B + x * q + q / 3, yy + (r() - 0.5) * 8, B + x * q + 2 * q / 3, yy + (r() - 0.5) * 8, B + (x + 1) * q, yy); g.stroke(); }
    }
    g.strokeStyle = 'rgba(0,0,0,.45)'; g.lineWidth = 4; g.strokeRect(B - 2, B - 2, S - 2 * B + 4, S - 2 * B + 4);
    if (!labels) return;
    g.fillStyle = colors.text; g.font = 'bold 30px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < 8; i++) {
      // texture row 0 = the far edge (rank 8); seat 0 reads the near labels the right way up
      g.fillText('abcdefgh'[i], B + (i + 0.5) * q, S - B / 2);
      g.fillText(String(8 - i), B / 2, B + (i + 0.5) * q);
      g.save(); g.translate(B + (i + 0.5) * q, B / 2); g.rotate(Math.PI); g.fillText('abcdefgh'[i], 0, 0); g.restore();
      g.save(); g.translate(S - B / 2, B + (i + 0.5) * q); g.rotate(Math.PI); g.fillText(String(8 - i), 0, 0); g.restore();
    }
  });
}
// square ↔ world: file f → x, rank r → z (rank 0 nearest seat 0, at +z)
export const sqX = (s) => (s & 7) - 3.5;
export const sqZ = (s) => 3.5 - (s >> 3);
export function cellAt(x, z) {
  const f = Math.floor(x + 4), r = Math.floor(4 - z);
  return f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1;
}
export function makeBoard8(style = 'wood') {
  const colors = BOARD_COLORS[style] || BOARD_COLORS.wood;
  const g = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(9, 0.3, 9), [
    new THREE.MeshStandardMaterial({ map: woodTex(colors.frame.map(v => v + 10), 256, 5), roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ map: woodTex(colors.frame.map(v => v + 10), 256, 6), roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ map: boardTex(colors), roughness: 0.42, metalness: 0.02 }),
    new THREE.MeshStandardMaterial({ color: 0x1c140e, roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ map: woodTex(colors.frame.map(v => v + 10), 256, 8), roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ map: woodTex(colors.frame.map(v => v + 10), 256, 9), roughness: 0.6 }),
  ]);
  top.position.y = BOARD_TOP - 0.15;
  top.receiveShadow = true; top.castShadow = true;
  g.add(top);
  g.userData.dispose = () => { top.geometry.dispose(); for (const m of top.material) { if (m.map) m.map.dispose(); m.dispose(); } };
  return g;
}

// ---------- the room ----------
export function buildRoom(G) {
  const group = new THREE.Group();
  const owned = [];
  const keep = (o) => { owned.push(o); return o; };
  const shadows = G.shadows !== 'off';
  // the table: thick wooden top, a felt mat in the middle, four turned legs
  const woodM = keep(new THREE.MeshStandardMaterial({ map: keep(woodTex([96, 58, 32], 512, 21)), roughness: 0.55 }));
  woodM.map.repeat.set(1.4, 1); woodM.map.wrapS = woodM.map.wrapT = THREE.RepeatWrapping;
  const top = new THREE.Mesh(keep(new THREE.BoxGeometry(TABLE.w, 0.8, TABLE.d)), woodM);
  top.position.y = -0.4; top.receiveShadow = shadows;
  group.add(top);
  const rim = new THREE.Mesh(keep(new THREE.BoxGeometry(TABLE.w + 0.5, 0.3, TABLE.d + 0.5)), woodM);
  rim.position.y = -0.75; group.add(rim);
  const felt = new THREE.Mesh(keep(new THREE.PlaneGeometry(TABLE.w - 3, TABLE.d - 3)), keep(new THREE.MeshStandardMaterial({ map: keep(feltTex()), roughness: 1 })));
  felt.rotation.x = -Math.PI / 2; felt.position.y = 0.005; felt.receiveShadow = shadows;
  group.add(felt);
  const legG = keep(new THREE.LatheGeometry([[0.5, 0], [0.7, 0.4], [0.5, 1.2], [0.45, 6], [0.75, 7.5], [0.5, 9], [0.6, 11.6], [0.8, 12]].map(([x, y]) => new THREE.Vector2(x, y)), 14));
  for (const [x, z] of [[-11.5, -8.5], [11.5, -8.5], [-11.5, 8.5], [11.5, 8.5]]) { const l = new THREE.Mesh(legG, woodM); l.position.set(x, -12.8, z); group.add(l); }
  // the floor: dark boards, and a rug under the table
  const floorM = keep(new THREE.MeshStandardMaterial({ map: keep(woodTex([58, 36, 22], 512, 33)), roughness: 0.8 }));
  floorM.map.wrapS = floorM.map.wrapT = THREE.RepeatWrapping; floorM.map.repeat.set(6, 6);
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(140, 140)), floorM);
  floor.rotation.x = -Math.PI / 2; floor.position.y = -12.8; floor.receiveShadow = shadows;
  group.add(floor);
  const rug = new THREE.Mesh(keep(new THREE.CircleGeometry(22, 48)), keep(new THREE.MeshStandardMaterial({ color: 0x5a2422, roughness: 1 })));
  rug.rotation.x = -Math.PI / 2; rug.position.y = -12.78; rug.receiveShadow = shadows;
  group.add(rug);
  // the walls: far off and dark, wood panelling below, a warm plaster above
  const wallM = keep(new THREE.MeshStandardMaterial({ color: 0x3a2c24, roughness: 0.95, side: THREE.BackSide }));
  const walls = new THREE.Mesh(keep(new THREE.CylinderGeometry(60, 60, 60, 24, 1, true)), wallM);
  walls.position.y = 17; group.add(walls);
  const panel = new THREE.Mesh(keep(new THREE.CylinderGeometry(59.5, 59.5, 12, 24, 1, true)), keep(new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.7, side: THREE.BackSide })));
  panel.position.y = -6.8; group.add(panel);
  // the lamp: a cord, a metal shade, a glowing bulb
  const shadeM = keep(new THREE.MeshStandardMaterial({ color: 0x2c3a32, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }));
  const shade = new THREE.Mesh(keep(new THREE.LatheGeometry([[0.25, 3.4], [0.9, 3.1], [2.2, 1.6], [3.6, 0.2], [3.7, 0]].map(([x, y]) => new THREE.Vector2(x, y)), 32)), shadeM);
  shade.position.y = 16; group.add(shade);
  const bulb = new THREE.Mesh(keep(new THREE.SphereGeometry(0.55, 16, 12)), keep(new THREE.MeshBasicMaterial({ color: 0xfff1d0 })));
  bulb.position.y = 16.4; group.add(bulb);
  const cord = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.05, 0.05, 30, 6)), keep(new THREE.MeshBasicMaterial({ color: 0x111111 })));
  cord.position.y = 34; group.add(cord);
  // light: the lamp's warm pool on the table, a faint fill so nothing is pitch black
  const lamp = new THREE.SpotLight(0xffd9a8, 2.1, 0, 0.8, 0.75, 0);
  lamp.position.set(0, 16, 0); lamp.target.position.set(0, 0, 0);
  lamp.castShadow = shadows;
  if (shadows) {
    const size = G.shadows === 'ultra' ? 2048 : G.shadows === 'high' ? 2048 : 1024;
    lamp.shadow.mapSize.set(size, size); lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.02;
    lamp.shadow.camera.near = 6; lamp.shadow.camera.far = 30;
    lamp.shadow.radius = 4;
  }
  group.add(lamp, lamp.target);
  group.add(new THREE.HemisphereLight(0xffe4c4, 0x3a2818, 0.8));
  // a soft warm light from the players' sides, so the faces of standing things (the Connect 4 frame) are not black
  for (const z of [1, -1]) { const d = new THREE.DirectionalLight(0xffe2c0, 0.45); d.position.set(4, 7, 14 * z); group.add(d); }
  const fill = new THREE.PointLight(0xffb070, 40, 60, 2);
  fill.position.set(-20, 6, 18); group.add(fill);
  return { group, lamp, dispose() { for (const o of owned) o.dispose(); } };
}

// ---------- marks on cells ----------
// kinds: sel (selected piece), move (a legal empty square: a soft ring), cap (a legal capture: corner glow),
// last (the last move's two squares), check (the king in check), hover
const MARK_COL = { sel: 0xffd75e, move: 0x9cf07a, cap: 0xff8a5a, last: 0xf2e6a0, check: 0xff3030, hover: 0xffffff, win: 0xfff07a };
export class Marks {
  constructor(parent) {
    this.parent = parent;
    this.geos = {
      sq: new THREE.PlaneGeometry(0.96, 0.96),
      ring: new THREE.RingGeometry(0.17, 0.27, 32),
      frame: new THREE.RingGeometry(0.4, 0.49, 4, 1, Math.PI / 4),
    };
    this.mats = {};
    for (const [k, c] of Object.entries(MARK_COL)) this.mats[k] = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: k === 'last' ? 0.32 : k === 'hover' ? 0.16 : k === 'check' ? 0.55 : 0.6, depthWrite: false, blending: k === 'last' ? THREE.NormalBlending : THREE.AdditiveBlending });
    this.pool = [];
    this.used = 0;
  }
  // list: [{ x, z, y, kind }]
  set(list) {
    let i = 0;
    for (const m of list) {
      let mesh = this.pool[i];
      if (!mesh) { mesh = new THREE.Mesh(this.geos.sq, this.mats.sel); mesh.rotation.x = -Math.PI / 2; mesh.renderOrder = 2; this.parent.add(mesh); this.pool.push(mesh); }
      mesh.geometry = m.kind === 'move' ? this.geos.ring : m.kind === 'cap' ? this.geos.frame : this.geos.sq;
      mesh.material = this.mats[m.kind] || this.mats.sel;
      mesh.position.set(m.x, (m.y ?? BOARD_TOP) + 0.006 + (m.kind === 'hover' ? 0.002 : 0), m.z);
      mesh.scale.setScalar(m.s || 1);
      mesh.visible = true;
      i++;
    }
    for (let k = i; k < this.pool.length; k++) this.pool[k].visible = false;
  }
  pulse(t) { this.mats.check.opacity = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(t * 6)); this.mats.move.opacity = 0.45 + 0.15 * Math.sin(t * 3); }
  dispose() { for (const m of this.pool) this.parent.remove(m); for (const g of Object.values(this.geos)) g.dispose(); for (const m of Object.values(this.mats)) m.dispose(); }
}

// ---------- animations (all cosmetic: the game's state never waits for them) ----------
export class Anims {
  constructor() { this.list = []; }
  // fn(k 0…1) each frame for `dur` seconds, then done()
  add(dur, fn, done) { const a = { t: 0, dur: Math.max(0.01, dur), fn, done }; this.list.push(a); return a; }
  // a piece slides along a low arc
  arc(obj, to, dur = 0.38, h = 0.9, done) {
    const from = obj.position.clone();
    const dist = from.distanceTo(to);
    return this.add(dur, (k) => {
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      obj.position.lerpVectors(from, to, e);
      obj.position.y += Math.sin(Math.PI * k) * Math.min(h, 0.25 + dist * 0.12);
    }, done);
  }
  // a captured piece tumbles off to its tray
  tumble(obj, to, dur = 0.7, done) {
    const from = obj.position.clone(), r0 = obj.rotation.clone(), spin = (Math.random() < 0.5 ? -1 : 1) * (2 + Math.random() * 2);
    return this.add(dur, (k) => {
      obj.position.lerpVectors(from, to, k);
      obj.position.y = from.y + Math.sin(Math.PI * k) * 2.2 + (to.y - from.y) * k;
      obj.rotation.set(r0.x + spin * k * Math.PI * (1 - k * 0.5), r0.y + k * 2, r0.z + (k > 0.85 ? Math.PI / 2 * ((k - 0.85) / 0.15) : 0));
    }, () => { obj.rotation.set(0, obj.rotation.y, Math.PI / 2); obj.position.copy(to); if (done) done(); });
  }
  // a disc falls and bounces (Connect 4)
  drop(obj, fromY, toY, dur, done) {
    return this.add(dur, (k) => {
      // fall in the first 70 %, then two small bounces
      let y;
      if (k < 0.7) { const u = k / 0.7; y = fromY + (toY - fromY) * u * u; }
      else { const u = (k - 0.7) / 0.3; y = toY + Math.abs(Math.sin(u * Math.PI * 2)) * (1 - u) * 0.35; }
      obj.position.y = y;
    }, done);
  }
  step(dt) {
    for (const a of [...this.list]) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      a.fn(k);
      if (k >= 1) { this.list.splice(this.list.indexOf(a), 1); if (a.done) a.done(); }
    }
  }
  // the screen fell behind (a slow frame, a hidden tab): finish everything now
  finish() { for (const a of [...this.list]) { a.fn(1); if (a.done) a.done(); } this.list.length = 0; }
}

// a soft shadow blob under small pieces when real shadows are off
export function blobTexture() {
  return canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 2, 32, 32, 30); r.addColorStop(0, 'rgba(0,0,0,.55)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); });
}
export { canvasTex };

// merge geometries (each [geometry, matrix?]) into one, keeping smooth normals (lathe shapes stay round)
export function mergeGeo(parts) {
  const list = parts.map(([g, m]) => { const n = g.index ? g.toNonIndexed() : g.clone(); if (m) n.applyMatrix4(m); if (!n.attributes.normal) n.computeVertexNormals(); return n; });
  let count = 0;
  for (const g of list) count += g.attributes.position.count;
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3);
  let o = 0;
  for (const g of list) { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; g.dispose(); }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}
export const mat4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1, sy = s, sz = s) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(s, sy, sz));
export const lathe = (pts, seg = 28) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(Math.max(0.0001, x), y)), seg);
