// Player, weapon and bomb models, all built in code.
// Characters use rounded shapes, camouflage fabric and team gear; guns are built from
// side profiles (extruded 2D outlines) with separate moving parts (magazine, slide,
// bolt, pump) and "anchor" points that tell the hands where to hold them.
import * as THREE from 'three';
import { paintPattern, tickSkins } from './skinfx.js';
import { labelTexture } from './textures.js';
import { makeGlove, gunGlove, makeCuff, rigGlove, bendFingers } from './gloves.js';
import { poseHeld } from './anim.js';

export const TEAM_COLORS = {
  atk: {
    body: '#8a7352', vest: '#5e4a30', accent: '#e39a3b', css: '#f0a040',
    camo: ['#9a8360', '#7a6444', '#b3a078', '#5c4b34'], pants: '#7a684a', boots: '#3a2c20', glove: '#6a5940', gloveTrim: '#3b3126', gear: '#5a4630', scarf: '#a85a34',
  },
  def: {
    body: '#2f3f5c', vest: '#3a4048', accent: '#5f9be8', css: '#5aa0ff',
    camo: ['#34465f', '#26334a', '#4a5e7c', '#1d2839'], pants: '#2c3646', boots: '#1a1c20', glove: '#2c2f36', gloveTrim: '#17181c', gear: '#2f343c', scarf: '#3b4a5e',
  },
  ffa: {
    body: '#5d6b3c', vest: '#2f3526', accent: '#c9d65a', css: '#d6e05a',
    camo: ['#5f6b40', '#48522f', '#7a8652', '#353c23'], pants: '#4d5733', boots: '#2a2a20', glove: '#55553f', gloveTrim: '#2c2c22', gear: '#3a4028', scarf: '#6b5a3a',
  },
};
const SKINS = ['#e3b48f', '#c99068', '#a8734c', '#86593a', '#f0c9a4', '#b98159'];

// ---------- detail level (graphics "model detail") ----------
let DETAIL = 'high';
export function setModelDetail(d) { DETAIL = d === 'low' ? 'low' : 'high'; }
const HI = () => DETAIL !== 'low';
export const modelDetailHigh = HI;

// ---------- materials ----------
const matCache = new Map();
function mat(color, { metal = 0, rough = 0.85, map = null, emissive = null, tag = '', bump = null, bumpScale = 1 } = {}) {
  if (bump && !HI()) bump = null;                                   // fine surface texture: High detail only
  const key = `${color}|${metal}|${rough}|${map ? map.uuid : ''}|${emissive}|${tag}|${bump ? bump().uuid + bumpScale : ''}|${DETAIL}`;
  if (!matCache.has(key)) {
    const opts = { color, map, emissive: emissive || '#000000' };
    const m = HI() ? new THREE.MeshStandardMaterial({ ...opts, metalness: metal, roughness: rough, ...(bump ? { bumpMap: bump(), bumpScale } : {}) })
      : new THREE.MeshLambertMaterial(opts);
    if (tag) m.userData.finish = tag;
    matCache.set(key, m);
  }
  return matCache.get(key);
}
// gun finishes: every gun part is one of these. Each material remembers its finish's name
// (material.userData.finish), so after the fixed parts are merged a gun is one mesh per finish,
// and gunMesh() gives every mesh a skin slot (body, furniture, mag…; see GUN_SKIN_SLOTS) for skinGun().
const fin = (name, color, o = {}) => () => mat(color, { ...o, tag: name });
const G = {
  steel: fin('steel', '#3a3e44', { metal: 0.65, rough: 0.38 }),
  blued: fin('blued', '#22252b', { metal: 0.55, rough: 0.42 }),
  dark: fin('dark', '#1b1c20', { metal: 0.3, rough: 0.55 }),
  poly: fin('poly', '#26282c', { metal: 0.05, rough: 0.8 }),
  polyLight: fin('polyLight', '#3a3d42', { metal: 0.05, rough: 0.78 }),
  wood: fin('wood', '#93582e', { rough: 0.55 }),
  woodDark: fin('woodDark', '#64381a', { rough: 0.6 }),
  tan: fin('tan', '#a48c66', { rough: 0.75 }),
  olive: fin('olive', '#5a6544', { rough: 0.72 }),
  green: fin('green', '#46613c', { rough: 0.6 }),
  chrome: fin('chrome', '#c9cdd2', { metal: 0.9, rough: 0.2 }),
  grey: fin('grey', '#5c6067', { metal: 0.45, rough: 0.45 }),
  glass: fin('glass', '#2b5a86', { metal: 0.4, rough: 0.05, emissive: '#0b2034' }),
  brass: fin('brass', '#c29a42', { metal: 0.85, rough: 0.3 }),
  copper: fin('copper', '#b8743a', { metal: 0.7, rough: 0.35 }),
  red: fin('red', '#b03a2c', { rough: 0.5 }),
  rubber: fin('rubber', '#141416', { rough: 0.95 }),
  optic: fin('optic', '#1b1c20', { metal: 0.3, rough: 0.55 }),    // (looks like 'dark': its own name so a skin can paint the scope)
  barrel: fin('barrel', '#22252b', { metal: 0.55, rough: 0.42 }), // (looks like 'blued': for barrels on guns whose body is blued)
  grip: fin('grip', '#202125', { metal: 0.02, rough: 0.93, bump: () => stippleTex(), bumpScale: 1.6 }),   // stippled grip panels
  dot: fin('dot', '#e8e6df', { rough: 0.6, emissive: '#3a3a36' }),  // white sight dots (never painted, like scope glass)
  // brushed stainless (Desert Eagle): mid grey with fine lengthwise brush lines; the slide and barrel a shade darker than the frame
  stainless: fin('stainless', '#93989e', { metal: 0.72, rough: 0.4, bump: () => brushTex(), bumpScale: 0.35 }),
  stainlessDk: fin('stainlessDk', '#7d8288', { metal: 0.72, rough: 0.42, bump: () => brushTex(), bumpScale: 0.35 }),
};

// seeded camouflage pattern (tiles seamlessly)
const texCache = new Map();
function camoTex(colors, repeat = 3) {
  const key = colors.join() + '|' + repeat;
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = colors[0];
  g.fillRect(0, 0, 128, 128);
  let seed = colors.join('').length * 7919;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let layer = 1; layer < colors.length; layer++) {
    g.fillStyle = colors[layer];
    for (let i = 0; i < 9; i++) {
      const x = rnd() * 128, y = rnd() * 128, rx = 8 + rnd() * 18, ry = 5 + rnd() * 12, a = rnd() * Math.PI;
      for (const ox of [-128, 0, 128]) for (const oy of [-128, 0, 128]) {
        g.beginPath(); g.ellipse(x + ox, y + oy, rx, ry, a, 0, Math.PI * 2); g.fill();
      }
    }
  }
  // fine weave
  g.globalAlpha = 0.08;
  for (let y = 0; y < 128; y += 2) { g.fillStyle = y % 4 ? '#000' : '#fff'; g.fillRect(0, y, 128, 1); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}
// stippled grip texture: a bump map of small round dimples (tiles seamlessly; side profiles take it in metres, so it
// repeats every 12 mm along the grip)
// fine brush lines: rows of slightly different height, straight along the gun (High only, as a bump map)
function brushTex() {
  if (texCache.has('brush')) return texCache.get('brush');
  const w = 4, n = 128, d = new Uint8Array(w * n * 4);
  let seed = 51749, v = 0.5;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let y = 0; y < n; y++) {
    v = 0.55 * v + 0.45 * rnd();                                    // neighbouring lines a little alike, like real brushing
    const c = Math.round(255 * (0.35 + 0.65 * v));
    for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = c; d[i + 3] = 255; }
  }
  const t = new THREE.DataTexture(d, w, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 0.05, 1 / 0.04);                                // a line about every 0.3 mm
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  texCache.set('brush', t);
  return t;
}
function stippleTex() {
  if (texCache.has('stipple')) return texCache.get('stipple');
  const n = 64, h = new Float32Array(n * n).fill(1);
  let seed = 90127;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  for (let k = 0; k < 150; k++) {
    const cx = rnd() * n, cy = rnd() * n, r = 1.8 + rnd() * 1.3;
    for (let y = Math.floor(cy - r) - 1; y <= cy + r + 1; y++) for (let x = Math.floor(cx - r) - 1; x <= cx + r + 1; x++) {
      const d2 = ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2) / (r * r);
      if (d2 >= 1) continue;
      const i = ((y + n) % n) * n + ((x + n) % n);
      h[i] = Math.min(h[i], d2);                                      // round-bottomed dimple
    }
  }
  const d = new Uint8Array(n * n * 4);
  for (let i = 0; i < n * n; i++) { const v = Math.round(255 * Math.sqrt(h[i])); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 0.012, 1 / 0.012);
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  texCache.set('stipple', t);
  return t;
}
const fabric = (c, which = 'camo', rep = 3) => mat('#ffffff', { rough: 0.95, map: camoTex(which === 'camo' ? c.camo : [c.pants, c.camo[1], c.pants, c.camo[3]], rep) });

// ---------- geometry helpers (cached) ----------
const geoCache = new Map();
const cached = (key, make) => { key += '|' + DETAIL; if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };
const f4 = v => (+v).toFixed(4);

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
// box with rounded edges
function rbox(w, h, d, r = 0.008) {
  r = Math.max(0.0006, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
  return cached(`rb|${f4(w)}|${f4(h)}|${f4(d)}|${f4(r)}`, () => {
    if (!HI()) return new THREE.BoxGeometry(w, h, d);
    const g = new THREE.ExtrudeGeometry(roundedRect(w, h, r), { depth: Math.max(1e-4, d - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelOffset: -r, bevelSegments: 2, curveSegments: 3 });
    g.translate(0, 0, -(d - 2 * r) / 2);
    return g;
  });
}
// plain sharp box (12 triangles): for small bits where rounded edges would never show
const sbox = (w, h, d) => cached(`bx|${f4(w)}|${f4(h)}|${f4(d)}`, () => new THREE.BoxGeometry(w, h, d));
// flat slab h tall with a rounded-rectangle outline seen from above (w across, d along the gun): ribs round a grip
const slab = (w, d, r, h) => cached(`sl|${f4(w)}|${f4(d)}|${f4(r)}|${f4(h)}`, () => {
  r = Math.max(0.0005, Math.min(r, w / 2 - 1e-4, d / 2 - 1e-4));
  const g = new THREE.ExtrudeGeometry(roundedRect(w, d, r), { depth: h, bevelEnabled: false, curveSegments: HI() ? 3 : 1 });
  g.translate(0, 0, -h / 2); g.rotateX(Math.PI / 2);
  return g;
});
// The inside walls of a hole (a trigger guard's) came out inside out, so you looked straight through them, when both the outline
// and the hole run clockwise: turn those walls round. (three.js puts the walls after the flat sides: the outline's first, then
// each hole's, `layers` rings of two triangles a point)
function rightWayOut(g, pts, holes, layers) {
  const clock = q => THREE.ShapeUtils.isClockWise(q.map(([x, y]) => ({ x, y })));
  if (!clock(pts)) return;
  const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv, per = layers * 6, walls = g.groups[1];
  if (!walls || walls.count !== per * (pts.length + holes.reduce((t, h) => t + h.length, 0))) return;
  let at = walls.start + per * pts.length;
  for (const h of holes) {
    if (clock(h)) for (let i = at; i < at + per * h.length; i += 3) {
      for (const a of [p, n, u]) for (let k = 0; k < a.itemSize; k++) { const j = a.itemSize * (i + 1) + k, l = a.itemSize * (i + 2) + k, v = a.array[j]; a.array[j] = a.array[l]; a.array[l] = v; }
      for (let k = i * 3; k < i * 3 + 9; k++) n.array[k] = -n.array[k];
    }
    at += per * h.length;
  }
}
// side profile: points [z, y] (z = forward/back, front is -z), extruded `t` wide (x), rounded edges
function profile(key, pts, t, b = 0.0025, holes = null) {
  return cached(`pf|${key}|${f4(t)}`, () => {
    const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
    if (holes) for (const h of holes) s.holes.push(new THREE.Path(h.map(([z, y]) => new THREE.Vector2(z, y))));
    const bev = HI() && b > 0;
    const g = new THREE.ExtrudeGeometry(s, bev
      ? { depth: Math.max(1e-4, t - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: 2, curveSegments: 6 }
      : { depth: t, bevelEnabled: false, curveSegments: 4 });
    if (holes) rightWayOut(g, pts, holes, bev ? 5 : 1);
    g.translate(0, 0, bev ? -(t - 2 * b) / 2 : -t / 2);
    g.rotateY(-Math.PI / 2);   // shape x → world z, extrusion → world x
    g.userData.part = key;     // (findTrigger looks for the trigger by name)
    return g;
  });
}
// side profile with straight (crisp) edges whose width changes with height: points [z, y], the width runs from wA at
// height yA to wB at yB (in a straight line, so each side stays flat), e.g. a pistol slide's sloped top flats
function tprism(key, pts, yA, wA, yB, wB) {
  return cached(`tp|${key}|${f4(yA)}|${f4(wA)}|${f4(yB)}|${f4(wB)}`, () => {
    const hw = y => (yA === yB ? wA : wA + (wB - wA) * (y - yA) / (yB - yA)) / 2;
    const c = pts.map(([z, y]) => new THREE.Vector2(z, y));
    if (THREE.ShapeUtils.isClockWise(c)) c.reverse();
    const pos = [], uv = [], A = new THREE.Vector3(), Bv = new THREE.Vector3(), N = new THREE.Vector3();
    const tri = (p, q, r, want) => {
      A.subVectors(q, p); Bv.subVectors(r, p); N.crossVectors(A, Bv);
      for (const v of N.dot(want) >= 0 ? [p, q, r] : [p, r, q]) { pos.push(v.x, v.y, v.z); uv.push(v.z, v.y); }
    };
    const at = (i, s) => new THREE.Vector3(s * hw(c[i].y), c[i].y, c[i].x);
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(c, [])) for (const s of [1, -1]) tri(at(a, s), at(b, s), at(d, s), V(s, 0, 0));
    for (let i = 0; i < c.length; i++) {
      const j = (i + 1) % c.length, dz = c[j].x - c[i].x, dy = c[j].y - c[i].y, out = V(0, -dz, dy);   // outward (CCW outline)
      const p = at(i, 1), q = at(j, 1), r = at(j, -1), s = at(i, -1);
      tri(p, q, r, out); tri(p, r, s, out);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeVertexNormals();
    return g;
  });
}
// a cross-section in x/y pushed along z (len), centred on z = 0
function prismZ(key, pts, len) {
  return cached(`pz|${key}|${f4(len)}`, () => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y))), { depth: len, bevelEnabled: false });
    g.translate(0, 0, -len / 2);
    return g;
  });
}
// a thin tube along z (radius r, wall t, from z0 to z1, round the axis at x 0, y 0) with real round holes cut through it
// (a barrel shroud): holes = [{ phi (angle round the tube: 0 right side, PI/2 top), z (centre), a (half length along z),
// b (half width round the tube, metres) }]. The tube is cut into nCol strips round it and each strip into tiles, one hole
// a tile; every tile edge carries the same points as its neighbours' (no cracks). Outside, inside (seen through the
// holes) and the hole walls, with smooth normals; the ends are open (the parts next to it close them).
function perfTube(key, r, t, z0, z1, holes, nCol = 8) {
  return cached(`pt|${key}|${f4(r)}|${f4(t)}|${f4(z0)}|${f4(z1)}`, () => {
    const aSeg = 2, hSeg = HI() ? 10 : 6, dphi = Math.PI * 2 / nCol, w = dphi * r;
    const colOf = phi => ((Math.round(phi / dphi) % nCol) + nCol) % nCol;
    const cols = Array.from({ length: nCol }, () => []);
    for (const h of holes) cols[colOf(h.phi)].push(h);
    const cutsOf = k => { const hs = cols[k].sort((p, q) => p.z - q.z), c = [z0]; for (let i = 1; i < hs.length; i++) c.push((hs[i - 1].z + hs[i].z) / 2); c.push(z1); return c; };
    const colCuts = cols.map((_, k) => cutsOf(k));
    const all = [...new Set(colCuts.flat().map(f4))].map(Number).sort((p, q) => p - q);   // every cut, on every strip edge
    const pos = [], nor = [], uv = [];
    const put = (k, s, z, rr, nx, ny, nz) => {
      const ph = k * dphi + s / r, c = Math.cos(ph), sn = Math.sin(ph);
      pos.push(rr * c, rr * sn, z); nor.push(nx ?? c, ny ?? sn, nz ?? 0); uv.push(z, ph * r);
    };
    const tri = (k, A, Bp, C, out) => {   // A, B, C = [s, z]; out: outside (normal out) or inside (normal in)
      // in the (s, z) plane a counter-clockwise triangle faces out (s round the tube, z along it, x = s × z points out)
      const cw = (Bp[0] - A[0]) * (C[1] - A[1]) - (Bp[1] - A[1]) * (C[0] - A[0]) < 0;
      const v = (cw === out) ? [A, C, Bp] : [A, Bp, C];
      const rr = out ? r : r - t, sg = out ? 1 : -1;
      for (const [s, z] of v) { const ph = k * dphi + s / r; put(k, s, z, rr, sg * Math.cos(ph), sg * Math.sin(ph), 0); }
    };
    for (let k = 0; k < nCol; k++) {
      const cuts = colCuts[k], hs = cols[k];
      for (let i = 0; i < cuts.length - 1; i++) {
        const ca = cuts[i], cb = cuts[i + 1];
        const mid = all.filter(z => z > ca + 1e-6 && z < cb - 1e-6);
        const h = hs.find(q => q.z > ca && q.z < cb);
        const across = n => Array.from({ length: aSeg + 1 }, (_, j) => -w / 2 + w * j / aSeg);
        if (!h) {   // plain tile: a grid
          const zs = [ca, ...mid, cb], ss = across();
          for (let a = 0; a < zs.length - 1; a++) for (let j = 0; j < aSeg; j++) {
            const p = [ss[j], zs[a]], q = [ss[j + 1], zs[a]], s2 = [ss[j + 1], zs[a + 1]], o = [ss[j], zs[a + 1]];
            for (const out of [true, false]) { tri(k, p, q, s2, out); tri(k, p, s2, o, out); }
          }
          continue;
        }
        // the tile's outline (counter-clockwise in s, z) with the hole cut out of it
        const ss = across(), ring = [];
        for (const s of ss) ring.push([s, ca]);
        for (const z of mid) ring.push([w / 2, z]);
        for (const s of [...ss].reverse()) ring.push([s, cb]);
        for (const z of [...mid].reverse()) ring.push([-w / 2, z]);
        const hc = (h.phi - k * dphi + Math.PI * 4) % (Math.PI * 2), hsC = (hc > Math.PI ? hc - Math.PI * 2 : hc) * r;
        const hole = Array.from({ length: hSeg }, (_, j) => { const an = Math.PI * 2 * j / hSeg; return [hsC + h.b * Math.cos(an), h.z + h.a * Math.sin(an)]; });
        const v2 = a => a.map(([s, z]) => new THREE.Vector2(s, z));
        const flat = [...ring, ...hole];
        for (const [a, b2, c] of THREE.ShapeUtils.triangulateShape(v2(ring), [v2(hole)])) for (const out of [true, false]) tri(k, flat[a], flat[b2], flat[c], out);
        if (!HI()) continue;
        // the hole's wall: from the outside edge to the inside one, facing the hole's middle
        for (let j = 0; j < hSeg; j++) {
          const A = hole[j], Bq = hole[(j + 1) % hSeg];
          const wall = (P1, rr) => { const ph = k * dphi + P1[0] / r; return [rr * Math.cos(ph), rr * Math.sin(ph), P1[1]]; };
          const nrm = P1 => { const ph = k * dphi + P1[0] / r, ds = hsC - P1[0], dz = h.z - P1[1], l = Math.hypot(ds / h.b, dz / h.a) || 1;
            return [(-Math.sin(ph) * ds / h.b) / l, (Math.cos(ph) * ds / h.b) / l, (dz / h.a) / l]; };
          const quad = [[A, r], [Bq, r], [Bq, r - t], [A, r], [Bq, r - t], [A, r - t]];
          // order so the face looks into the hole
          const [p0, p1, p2] = quad.slice(0, 3).map(([P1, rr]) => wall(P1, rr)), n0 = nrm(A);
          const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], e2 = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
          const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
          const flip = cr[0] * n0[0] + cr[1] * n0[1] + cr[2] * n0[2] < 0;
          for (let tIdx = 0; tIdx < 2; tIdx++) {
            let tr = quad.slice(tIdx * 3, tIdx * 3 + 3);
            if (flip) tr = [tr[0], tr[2], tr[1]];
            for (const [P1, rr] of tr) { const p = wall(P1, rr), n = nrm(P1); pos.push(...p); nor.push(...n); uv.push(P1[1], P1[0]); }
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    return g;
  });
}
// cylinder along z (rear radius, front radius)
function cylZ(rRear, rFront, len, seg = 14) {
  return cached(`cz|${f4(rRear)}|${f4(rFront)}|${f4(len)}|${seg}`, () => {
    const g = new THREE.CylinderGeometry(rRear, rFront, len, HI() ? seg : Math.min(seg, 8));
    g.rotateX(Math.PI / 2);
    return g;
  });
}
const cylX = (r, len, seg = 12) => cached(`cx|${f4(r)}|${f4(len)}|${seg}`, () => new THREE.CylinderGeometry(r, r, len, HI() ? seg : Math.min(seg, 8)).rotateZ(Math.PI / 2));   // round pin across the gun
const cylY = (r1, r2, len, seg = 12) => cached(`cy|${f4(r1)}|${f4(r2)}|${f4(len)}|${seg}`, () => new THREE.CylinderGeometry(r1, r2, len, HI() ? seg : Math.min(seg, 8)));
const bx = (w, h, d) => cached(`bx|${f4(w)}|${f4(h)}|${f4(d)}`, () => new THREE.BoxGeometry(w, h, d));   // plain box (small ribs, rail teeth)
const capsule = (r, len, seg = 10) => cached(`cap|${f4(r)}|${f4(len)}`, () => new THREE.CapsuleGeometry(r, len, HI() ? 4 : 2, HI() ? seg : 6));
const sphere = (r, a0 = 0, a1 = Math.PI) => cached(`sp|${f4(r)}|${f4(a0)}|${f4(a1)}`, () => new THREE.SphereGeometry(r, HI() ? 18 : 10, HI() ? 12 : 7, 0, Math.PI * 2, a0, a1 - a0));

// Merge a group's direct mesh children that share a material into one mesh each
// (looks identical, far fewer draw calls). Child groups (moving parts) are left alone.
function mergeStatic(group) {
  const byMat = new Map();
  for (const ch of [...group.children]) {
    if (!ch.isMesh || ch.userData.keep) continue;
    if (!byMat.has(ch.material)) byMat.set(ch.material, []);
    byMat.get(ch.material).push(ch);
  }
  for (const [m, list] of byMat) {
    if (list.length < 2) continue;
    const pos = [], nor = [], uv = [];
    for (const mesh of list) {
      mesh.updateMatrix();
      const geo = (mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone()).applyMatrix4(mesh.matrix);
      pos.push(geo.attributes.position.array); nor.push(geo.attributes.normal.array);
      uv.push(geo.attributes.uv ? geo.attributes.uv.array : new Float32Array(geo.attributes.position.count * 2));
      geo.dispose();
      group.remove(mesh);
    }
    const cat = (arrs) => { const n = arrs.reduce((a, b) => a + b.length, 0), out = new Float32Array(n); let o = 0; for (const a of arrs) { out.set(a, o); o += a.length; } return out; };
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(cat(pos), 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(cat(nor), 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(cat(uv), 2));
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, m);
    mesh.castShadow = true;
    group.add(mesh);
  }
}

function P(parent, geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const mesh = new THREE.Mesh(geo, typeof m === 'function' ? m() : m);
  mesh.position.set(x, y, z);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
// detail-only part (skipped on low model detail)
const D = (...a) => (HI() ? P(...a) : null);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// shared gun bits
function sightsIron(g, zf, zr, base, h = 0.014, m = G.dark) {
  D(g, rbox(0.006, h + 0.002, 0.008, 0.002), m, 0, base + h / 2, zf);
  D(g, rbox(0.006, h * 0.86 + 0.002, 0.008, 0.002), m, -0.008, base + h * 0.43, zr);
  D(g, rbox(0.006, h * 0.86 + 0.002, 0.008, 0.002), m, 0.008, base + h * 0.43, zr);
  D(g, rbox(0.024, 0.005, 0.01, 0.002), m, 0, base + 0.0015, zr);                    // rear sight base
}
function picatinny(g, len, z, y, w = 0.024) {
  P(g, rbox(w, 0.008, len, 0.002), G.dark, 0, y + 0.004, z);
  if (HI()) for (let i = 0; i < Math.floor(len / 0.012); i++) P(g, rbox(w + 0.006, 0.005, 0.006, 0.0015), G.dark, 0, y + 0.0085, z - len / 2 + 0.006 + i * 0.012);
}
function trigger(g, z, y) {
  D(g, rbox(0.005, 0.02, 0.006, 0.002), G.steel, 0, y, z, -0.25);
  g.userData.trig = V(0, y - 0.002, z - 0.0035);     // where the finger rests (kept on low detail, which has no trigger)
}
// where the finger rests on a gun's trigger: the front of the blade, a little below its middle, in the gun's own space.
// The trigger is found by its part name: every trigger profile's key has "trig" in it (keep it so on new guns)
function findTrigger(g) {
  let best = null;
  for (const o of g.children) {
    const key = o.isMesh && o.geometry.userData.part;
    if (best || !key || !/trig/i.test(key) || /blade/i.test(key)) continue;
    o.updateMatrix();
    const p = o.geometry.attributes.position, pts = [];
    for (let i = 0; i < p.count; i++) pts.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(o.matrix));
    const y0 = Math.min(...pts.map(q => q.y)), h = Math.max(...pts.map(q => q.y)) - y0, y = y0 + 0.45 * h;
    // (the front edge of the outline at that height)
    let z = Infinity;
    for (let i = 0; i < pts.length; i += 3) for (let k = 0; k < 3; k++) {
      const a = pts[i + k], b = pts[i + (k + 1) % 3];
      if ((a.y - y) * (b.y - y) <= 0 && a.y !== b.y) z = Math.min(z, a.z + (b.z - a.z) * (y - a.y) / (b.y - a.y));
    }
    if (z < Infinity) best = V(0, y, z);
  }
  return best;
}
function serrations(g, z0, z1, y, h, w, n = 6) {
  if (!HI()) return;
  for (let i = 0; i < n; i++) {
    const z = z0 + (z1 - z0) * (i / (n - 1));
    P(g, rbox(w + 0.002, h, 0.0025, 0.0008), G.dark, 0, y, z);
  }
}
// screw-on silencer (a group, so the whole thing hides when it's taken off)
function silencer(g, r, len, y, z) {
  const s = new THREE.Group();
  g.add(s);
  P(s, cylZ(r, r, len, 20), G.dark, 0, y, z);
  if (HI()) for (const dz of [-len / 2 + 0.01, len / 2 - 0.01]) P(s, cylZ(r * 1.04, r * 1.04, 0.008, 20), G.blued, 0, y, z + dz);
  D(s, cylZ(r * 0.35, r * 0.35, 0.004, 10), G.rubber, 0, y, z - len / 2 - 0.001);
  return s;
}
// charging handle / cocking knob as its own group: the left hand pulls it back u.stroke when racking
function chargingHandle(g, u, x, y, z, stroke, build) {
  const h = new THREE.Group(); h.position.set(x, y, z); g.add(h);
  build(h);
  u.handle = h; u.stroke = stroke;
  u.charge = V(x, y, z);
  return h;
}
// the top cartridge sitting in a magazine (seen when the magazine is out)
function topRound(m, len, r, z = 0, y = -0.003) {
  P(m, cylZ(r, r * 0.92, len * 0.62, 10), G.brass, 0, y, z + len * 0.12);
  P(m, cylZ(r * 0.9, r * 0.35, len * 0.38, 10), G.copper, 0, y, z - len * 0.38);
}
// a magazine as its own group (pivot = top of the magazine, where it meets the gun)
function magGroup(parent, x, y, z, tilt) {
  const m = new THREE.Group();
  m.position.set(x, y, z);
  m.rotation.x = tilt;
  parent.add(m);
  return m;
}
// scope with rings and lenses
function scope(g, y, z0, len, r, objR, eyeR, base, mount = G.dark) {
  P(g, cylZ(r, r, len), G.optic, 0, y, z0);
  P(g, cylZ(r, objR, 0.06), G.optic, 0, y, z0 - len / 2 - 0.03);
  P(g, cylZ(eyeR, r, 0.05), G.optic, 0, y, z0 + len / 2 + 0.025);
  D(g, cylZ(objR - 0.003, objR - 0.003, 0.004), G.glass, 0, y, z0 - len / 2 - 0.061);
  D(g, cylZ(eyeR - 0.004, eyeR - 0.004, 0.004), G.glass, 0, y, z0 + len / 2 + 0.051);
  D(g, cylY(0.009, 0.009, 0.02), G.optic, 0, y + r + 0.006, z0);          // elevation turret
  D(g, cylZ(0.009, 0.009, 0.02), G.optic, r + 0.006, y, z0, 0, Math.PI / 2, 0);
  for (const dz of [-len * 0.3, len * 0.3]) {
    const mh = y - r - base + 0.006;
    P(g, rbox(0.018, mh, 0.016, 0.003), mount, 0, base - 0.003 + mh / 2, z0 + dz);       // ring mount down to the receiver
    D(g, new THREE.TorusGeometry(r + 0.003, 0.004, 6, 16), mount, 0, y, z0 + dz);
  }
}

// ---------- guns (front = -z; the right hand grips around the origin) ----------
// Every gun returns a group with userData:
//   grip / gripTilt: where the right hand holds (and the grip angle)
//   fore / foreKind: where the left hand holds ('cup' pistol support, 'under' handguard, 'vgrip', 'pump')
//   mag (group), slide (group), bolt (group), pump (group): moving parts for the animations; sling (group): a strap that hangs down
//   charge: where the left hand pulls the charging handle / racks the slide
//   muzzle: Object3D at the end of the barrel; silencer: mesh (or null); kind: weapon family
function gunMesh(weapon) {
  const g = new THREE.Group();
  const u = g.userData = { kind: 'rifle', grip: V(0, -0.06, 0.02), gripTilt: 0.25, fore: V(0, -0.04, -0.25), foreKind: 'under', charge: V(0, 0.05, 0.02), muzzleAt: V(0, 0.02, -0.6), silencer: null };
  const B = BUILD[weapon];
  if (B) B(g, u); else P(g, rbox(0.05, 0.08, 0.5), G.steel, 0, 0, -0.1);
  if (u.rot) g.rotation.set(u.rot.x, u.rot.y, u.rot.z);     // how a melee weapon sits in the fist
  if (!u.trig && u.kind !== 'melee') u.trig = findTrigger(g);
  // merge the fixed parts (moving parts — magazine, slide, bolt, pump, silencer — are groups)
  if (u.mag) {
    const bb = new THREE.Box3(), tmp = new THREE.Box3();
    const inner = u.mag.clone(); inner.position.set(0, 0, 0); inner.rotation.set(0, 0, 0); inner.updateMatrixWorld(true);      // (in its own space)
    inner.traverse(o => { if (o.isMesh) { o.geometry.computeBoundingBox(); tmp.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld); bb.union(tmp); } });
    u.magGrab = V((bb.min.x + bb.max.x) / 2, bb.min.y, (bb.min.z + bb.max.z) / 2);
    u.magPivot = magSpot(inner, bb.max.y - 0.012, true);
    u.magSpot = magSpot(inner, bb.min.y + (bb.min.y + u.mag.position.y < u.grip.y - 0.05 && Math.abs(u.mag.position.z - u.grip.z) > 0.05 && u.kind !== 'sniper' ? 0.052 : 0.012));
  }
  mergeStatic(g);
  for (const k of ['mag', 'slide', 'bolt', 'pump', 'silencer', 'handle', 'hammer']) if (u[k] && u[k].isGroup) mergeStatic(u[k]);
  if (u.slingSegs) for (const sg of u.slingSegs) mergeStatic(sg);
  tagSlots(g, weapon, u);
  const mz = new THREE.Object3D();
  mz.position.copy(u.muzzleAt);
  g.add(mz);
  u.muzzle = mz;
  return g;
}

// where a hand holds a magazine: its middle (front to back) at height y, in its own space (front: its front edge there, which it rocks in on)
function magSpot(mag, y, front) {
  let lo = 1, hi = -1; const a = [0, 1, 2].map(() => new THREE.Vector3());
  mag.traverse(o => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position, I = o.geometry.index, n = I ? I.count : p.count;
    for (let i = 0; i < n; i += 3) {
      a.forEach((v, k) => v.fromBufferAttribute(p, I ? I.getX(i + k) : i + k).applyMatrix4(o.matrixWorld));
      for (let k = 0; k < 3; k++) { const p0 = a[k], p1 = a[(k + 1) % 3]; if ((p0.y < y) !== (p1.y < y)) { const z = p0.z + (p1.z - p0.z) * (y - p0.y) / (p1.y - p0.y); lo = Math.min(lo, z); hi = Math.max(hi, z); } }
    }
  });
  return V(0, y, lo < hi ? (front ? lo : (lo + hi) / 2) : 0);
}
// ---------- a hanging sling (MAC-10) ----------
// The strap is a short chain of segment groups (u.slingSegs, lengths u.slingLen) hanging from a ring. slingStep swings
// it like a rope of a few points in world space (verlet: it keeps its speed, falls, and is pulled back to length), then
// turns each segment to match, so it lags behind when the gun moves or turns, flicks on a shot and settles hanging
// down. holder keeps the state between frames (one per gun). ringW: the ring in the world; qGw: the gun's world turn.
const SLING_G = 7, SLING_DRAG = 7;       // gravity (a little soft) and drag (heavy, so it settles in about a second)
const SLING_MAX = Math.cos(28 * Math.PI / 180), SLING_BEND = Math.cos(14 * Math.PI / 180);   // how far it may swing from straight down, and bend at each joint
const _slD = new THREE.Vector3(), _slK = new THREE.Vector3(), _slQ = new THREE.Quaternion(), _slQ2 = new THREE.Quaternion(), _slQ3 = new THREE.Quaternion(), _slQi = new THREE.Quaternion();
const _slDown = new THREE.Vector3(0, -1, 0), _slV = new THREE.Vector3(), _slPrev = new THREE.Vector3(), _slH = new THREE.Vector3();
const _slW = new THREE.Matrix4(), _slP = new THREE.Vector3(), _slR = new THREE.Quaternion(), _slS = new THREE.Vector3();
export function slingStep(u, holder, ringW, qGw, kick, dt) {
  const segs = u.slingSegs, len = u.slingLen, n = segs.length;
  dt = Math.min(0.05, Math.max(0.001, dt));
  let S = holder.sling;
  if (!S || S.n !== n || S.p[0].distanceTo(ringW) > 0.6) {             // first frame, or a jump (respawn, teleport): hang straight
    S = holder.sling = { n, p: [], q: [] };
    let y = 0;
    for (let i = 0; i <= n; i++) { if (i) y += len[i - 1]; S.p.push(ringW.clone().setY(ringW.y - y)); S.q.push(S.p[i].clone()); }
  }
  _slQi.copy(qGw).invert();
  const drag = Math.exp(-dt * SLING_DRAG), g = SLING_G * dt * dt;
  _slV.subVectors(ringW, S.p[0]);                                         // how far the ring moved since last frame
  S.p[0].copy(ringW); S.q[0].copy(ringW);
  for (let i = 1; i <= n; i++) {
    const p = S.p[i], q = S.q[i];
    _slD.subVectors(p, q).sub(_slV).multiplyScalar(drag).add(_slV);       // its speed, damped relative to the ring (so a steady walk doesn't blow it back)
    if (kick) _slD.add(_slK.set((Math.random() - 0.5) * 0.5, 0.3, -1).multiplyScalar(0.0015 * i / n).applyQuaternion(qGw));   // a shot gives it a small flick forwards
    q.copy(p); p.add(_slD); p.y -= g;
  }
  // back to length; a calm swing (never more than SLING_MAX from straight down, a gentle bend at each joint); kept out of
  // the gun (never up into the receiver, not far back under it); then the segments turned to match
  _slPrev.set(0, -1, 0);
  for (let i = 0; i < n; i++) {
    _slD.subVectors(S.p[i + 1], S.p[i]);
    if (_slD.lengthSq() < 1e-12) _slD.set(0, -1, 0);
    _slD.normalize();
    if (-_slD.y < SLING_MAX) {                                            // swung too far: back to the limit
      _slH.set(_slD.x, 0, _slD.z).normalize().multiplyScalar(Math.sqrt(1 - SLING_MAX * SLING_MAX));
      _slD.set(_slH.x, -SLING_MAX, _slH.z);
    }
    const c = _slD.dot(_slPrev);
    if (i && c < SLING_BEND) {                                           // bent too sharply at the joint: straighten it
      _slH.copy(_slD).addScaledVector(_slPrev, -c).normalize();
      _slD.copy(_slPrev).multiplyScalar(SLING_BEND).addScaledVector(_slH, Math.sqrt(1 - SLING_BEND * SLING_BEND));
    }
    _slPrev.copy(_slD);
    _slD.applyQuaternion(_slQi);
    if (_slD.y > -0.35) _slD.y = -0.35;
    if (_slD.z > 0.3) _slD.z = 0.3;
    _slD.normalize();
    _slQ.setFromUnitVectors(_slDown, _slD);                               // this segment's turn in gun space
    segs[i].quaternion.copy(i ? _slQ2.copy(_slQ3).invert().multiply(_slQ) : _slQ);
    _slQ3.copy(_slQ);
    S.p[i + 1].copy(S.p[i]).add(_slD.applyQuaternion(qGw).multiplyScalar(len[i]));
  }
}

// ---------- skin slots ----------
// Every gun mesh gets mesh.userData.slot (what part of the gun it is, for skins) and .finish (its paint).
// A skin paints slots, so the same skin fits every gun: body = receiver / frame / slide, furniture = stock,
// grip and handguard, mag, metal = barrel and steel bits, detail = small dark parts (sights, rails,
// trigger…), optic = the scope, suppressor, rubber = butt pads. 'glass' and 'ammo' are never painted.
export const GUN_SKIN_SLOTS = ['body', 'furniture', 'mag', 'metal', 'detail', 'optic', 'suppressor', 'rubber'];
const FINISH_SLOT = {
  poly: 'furniture', polyLight: 'furniture', wood: 'furniture', woodDark: 'furniture', tan: 'furniture', olive: 'furniture', green: 'furniture',
  steel: 'metal', blued: 'metal', grey: 'metal', chrome: 'metal', stainless: 'metal', stainlessDk: 'metal', dark: 'detail', red: 'detail', rubber: 'rubber', optic: 'optic',
  glass: 'glass', brass: 'ammo', copper: 'ammo', barrel: 'metal', grip: 'furniture', dot: 'glass',
};
// per gun: the finishes that are its main body colour, and any other finish that isn't in its usual slot
const B = 'body';
const GUN_FINISH = {
  glock: { poly: B }, usp: { poly: B, grey: B }, deagle: { blued: B, chrome: B, stainless: B, stainlessDk: B }, tec9: { blued: B, poly: B }, mac10: { blued: B }, mp9: { poly: B },
  mag7: { grey: B }, xm1014: { dark: B }, galil: { steel: B }, ak47: { steel: B }, m4a4: { dark: B }, m4a1s: { dark: B },
  ssg08: { blued: B, grey: 'furniture' }, awp: { blued: B }, spoon: { chrome: B },
};
function tagSlots(g, weapon, u) {
  const own = GUN_FINISH[weapon] || {};
  const tag = (root, group) => root.traverse(o => {
    if (!o.isMesh) return;
    const f = o.material && o.material.userData.finish;
    if (!f) return;
    let slot = own[f] || FINISH_SLOT[f] || 'detail';
    if (group && slot !== 'glass' && slot !== 'ammo') slot = group;
    o.userData.slot = slot; o.userData.finish = f;
  });
  tag(g, null);
  if (u.mag) tag(u.mag, 'mag');
  if (u.silencer) tag(u.silencer, 'suppressor');
}
// Paint a gun (the one in a view model, a player's hands or on the floor): skin = { slot: '#rrggbb' |
// { color, map, metal, rough, emissive, pat… (skinfx.js) } }; slots it leaves out keep the gun's own look. skinGun(gun, null)
// puts the original look back. Each painted mesh gets its own material (the gun materials are shared).
// A map is a texture laid along the part's own UVs (side profiles: metres along the gun and up).
export function skinGun(gun, skin) {
  if (!gun) return;
  gun.traverse(o => {
    if (!o.isMesh || !o.userData.slot) return;
    const ud = o.userData;
    if (!ud.baseMat) ud.baseMat = o.material;
    if (ud.skinMat) { ud.skinMat.dispose(); ud.skinMat = null; }
    const s = skin && skin[ud.slot];
    if (!s || ud.slot === 'glass' || ud.slot === 'ammo') { o.material = ud.baseMat; return; }
    const d = typeof s === 'string' ? { color: s } : s;
    const m = ud.baseMat.clone();
    if (d.color) m.color.set(d.color);
    if (d.map) { m.map = d.map; if (!d.color) m.color.set('#ffffff'); }
    if (d.metal != null && 'metalness' in m) m.metalness = d.metal;
    if (d.rough != null && 'roughness' in m) m.roughness = d.rough;
    if (d.emissive) m.emissive.set(d.emissive);
    if (d.pat) { paintPattern(m, d); if (d.anim) o.onBeforeRender = tickSkins; }
    o.material = ud.skinMat = m;
  });
}

function pistolFrame(g, key, { len = 0.155, gripH = 0.12, color = G.poly, w = 0.03 } = {}) {
  const L = len;
  const pts = [[0.03, 0.012], [-L, 0.012], [-L, -0.004], [-0.08, -0.004], [-0.083, -0.02], [-0.076, -0.042], [-0.04, -0.044], [-0.031, -0.03],
    [-0.013, -0.01 - gripH], [0.0, -0.016 - gripH], [0.042, -0.012 - gripH], [0.04, -0.06], [0.046, -0.02], [0.05, -0.004]];
  const hole = [[-0.07, -0.008], [-0.074, -0.024], [-0.066, -0.036], [-0.043, -0.036], [-0.037, -0.01]];
  P(g, profile('pframe' + key, pts, w, 0.003, [hole]), color);
  trigger(g, -0.053, -0.018);
  D(g, rbox(0.022, 0.006, 0.06, 0.002), G.dark, 0, -0.007, -L + 0.04);          // accessory rail
  if (HI()) for (let i = 0; i < 4; i++) P(g, rbox(w + 0.003, 0.008, 0.012, 0.003), G.dark, 0, -0.045 - i * 0.02, 0.01 + i * 0.004);   // grip texture bands
}
function pistolSlide(g, u, key, { len = 0.165, h = 0.038, w = 0.026, color = G.poly, rear = 0.032 } = {}) {
  const s = new THREE.Group();
  g.add(s);
  const L = len;
  P(s, profile('pslide' + key, [[rear, 0.012], [rear, 0.012 + h - 0.004], [rear - 0.006, 0.012 + h], [-L + 0.008, 0.012 + h], [-L, 0.012 + h - 0.008], [-L, 0.016], [-L + 0.006, 0.012]], w, 0.003), color);
  serrations(s, rear - 0.026, rear - 0.006, 0.012 + h / 2, h * 0.7, w);
  P(s, cylZ(0.0058, 0.0058, 0.004, 10), G.blued, 0, 0.012 + h * 0.5, -L - 0.001);
  D(s, rbox(0.004, 0.013, 0.032, 0.0015), G.steel, w / 2, 0.012 + h * 0.62, -0.03);    // ejection port
  sightsIron(s, -L + 0.012, rear - 0.01, 0.012 + h);
  u.slide = s;
  u.muzzleAt = V(0, 0.012 + h * 0.5, -L - 0.004);
  u.charge = V(0, 0.012 + h, rear - 0.012);
  return s;
}
function hammer(g, u, z, color = G.blued, big = 1) {
  P(g, rbox(0.012, 0.014, 0.016, 0.003), color, 0, 0.007, z + 0.004);                // seat in the frame
  const hm = new THREE.Group(); hm.position.set(0, 0.012, z + 0.004); g.add(hm);
  P(hm, profile('hammer' + big, [[-0.004, -0.003], [0.006, -0.003], [0.009, 0.02 * big], [0.015, 0.03 * big], [0.008, 0.034 * big], [0.0, 0.026 * big], [-0.004, 0.006]], 0.008, 0.0015), color);
  u.hammer = hm;
}
function pistolMag(g, u, gripH, color = G.dark) {
  const m = magGroup(g, 0, -0.022, 0.016, -0.23);
  P(m, rbox(0.022, gripH - 0.01, 0.03, 0.003), G.blued, 0, -(gripH - 0.01) / 2, 0);
  P(m, rbox(0.031, 0.012, 0.046, 0.004), color, 0, -gripH + 0.002, 0.002);
  topRound(m, 0.026, 0.0045, 0.0, -0.002);
  u.mag = m;
}
function pistolCommon(u, gripH) {
  u.kind = 'pistol';
  u.grip = V(0, -0.07, 0.009);
  u.gripTilt = 0.23;
  u.fore = V(-0.012, -0.082, 0.004);
  u.foreKind = 'cup';
  u.gripH = gripH;
}

const BUILD = {
  glock(g, u) {
    // Glock-18, traced from the owner's side photo of the plain pistol (Dec 2026; the shape only, no markings or logos):
    // every outline is in the photo's pixels (left side of the gun, muzzle to the left) and turned into model units by
    // X() / Yp() (1 px = 0.41 mm, real size; slide rear at z 0.032, the slide / frame seam at y 0.012). The slide with its
    // bevelled top edges, rear grip grooves, the round selector switch on the left at the back (the automatic one's own
    // part), front sight and the notched rear sight with white dots, the ejection port and extractor on the right; the
    // fixed barrel showing at the muzzle and through the port; the frame with its dust cover rail and cross slot, the
    // takedown lever, pins and slide stop; the squared trigger guard with its curved trigger and safety blade; the grip
    // with finger grooves, the textured side panels, ridged front and back straps and the magazine release; and the
    // magazine with its extended floor plate. Skin slots: poly = body (slide, frame, grip), grip = furniture (textured
    // panels), blued / steel = metal, dark = detail, magazine group = mag. Small bits are detail-only (D), so Low stays light.
    const S = 0.00041;
    const X = x => 0.032 + (x - 467) * S, Yp = y => 0.012 + (70 - y) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const mid = (x0, x1) => (X(x0) + X(x1)) / 2;
    const by = Yp(43), sw = 0.0254, sx = sw / 2;                                      // bore height, slide width
    // ---- slide (moves): straight sides, the top edges bevelled into a narrower flat top ----
    const s = new THREE.Group(); g.add(s);
    P(s, tprism('g18SlideLo', pp([[21, 70], [467, 70], [467, 26], [19, 26], [17, 30], [16, 34], [16, 55], [18, 61], [20, 67]]), 0, sw, 0, sw), G.poly);
    P(s, tprism('g18SlideTop', pp([[19, 26], [467, 26], [467, 21.5], [465, 19], [22, 19], [19.5, 22]]), Yp(26), sw, Yp(19), 0.0186), G.poly);
    // rear grip grooves: eight a side
    if (HI()) for (const sd of [-1, 1]) for (let i = 0; i < 8; i++) P(s, sbox(0.0008, L(44), L(1.8)), G.dark, sd * (sx + 0.0001), Yp(47), X(364 + i * 4.8));
    // selector switch (left side, at the back): a round base with a lever pointing up and forward
    P(s, cylX(L(8.5), 0.0016, 14), G.dark, -sx - 0.0008, Yp(46), X(425));
    P(s, sbox(0.0012, L(25), L(4.2)), G.dark, -sx - 0.0016, Yp(36), X(418), 0.52, 0, 0);
    D(s, cylX(L(3), 0.002, 8), G.steel, -sx - 0.001, Yp(46), X(425));
    // ejection port (right side and top) with the barrel hood inside, extractor behind it
    P(s, sbox(0.0008, L(26), L(70)), G.dark, sx + 0.0001, Yp(33), X(337));
    P(s, sbox(0.0009, L(20), L(64)), G.steel, sx + 0.0003, Yp(31), X(337));
    P(s, sbox(0.0095, 0.0008, L(70)), G.dark, 0.0035, Yp(19) + 0.0003, X(337));
    P(s, sbox(0.0085, 0.0008, L(64)), G.steel, 0.0036, Yp(19) + 0.0005, X(337));
    D(s, sbox(0.0009, L(6), L(26)), G.steel, sx + 0.0003, Yp(36), X(389));
    // front sight (white dot facing you), rear sight: two blocks round the notch with a dot each side, the base under it
    P(s, profile('g18FS', pp([[34, 19.5], [34, 14], [36.5, 11], [45.5, 11], [48, 14], [48, 19.5]]), 0.0034, 0.0006), G.dark);
    for (const sd of [-1, 1]) P(s, profile('g18RS', pp([[424, 19.5], [426, 12.5], [429.5, 8.5], [441.5, 8.5], [444.5, 12.5], [446, 19.5]]), 0.0029, 0.0006), G.dark).position.x = sd * 0.0029;
    P(s, sbox(0.0032, L(5), L(20)), G.dark, 0, Yp(17), X(435));
    D(s, cylZ(L(1.9), L(1.9), 0.0006, 8), G.dot, 0, Yp(13.5), X(48) + 0.0002);
    for (const sd of [-1, 1]) D(s, cylZ(L(1.9), L(1.9), 0.0006, 8), G.dot, sd * 0.0029, Yp(13), X(446) - 0.0004);
    D(s, cylZ(L(5), L(5), 0.0006, 10), G.dark, 0, Yp(61), X(16.5) - 0.0002);          // recoil spring guide in the slide's nose
    u.slide = s;
    u.charge = V(0, Yp(19), X(467) - 0.012);
    // ---- barrel (fixed): the tube inside the slide, its crown and bore at the front ----
    P(g, cylZ(L(16.5), L(16.5), X(300) - X(16), 14), G.blued, 0, by, mid(16, 300));
    P(g, cylZ(L(16.5), L(16.5), L(2), 14), G.blued, 0, by, X(15.4));
    D(g, cylZ(L(10.5), L(10.5), 0.0006, 12), G.dark, 0, by, X(14.5));
    // ---- frame: dust cover, the body over the trigger guard, the beavertail ----
    P(g, profile('g18Frame', pp([[22, 70], [467, 70], [469, 74], [470, 80], [468, 87], [463, 91], [451, 93], [444, 97], [439, 102], [435, 108], [432, 116],
      [431, 128], [300, 128], [298, 116], [276, 113.5], [212, 113.5], [190, 112], [100, 110], [40, 107.5], [32, 105.5], [27.5, 102], [24.5, 97], [22.5, 90], [22, 80]]), 0.0262, 0.0018), G.poly);
    // the rail on the dust cover: a raised strip with a groove along each side, its rounded rear end, the cross slot underneath
    if (HI()) for (const sd of [-1, 1]) {
      P(g, sbox(0.0006, L(2.4), L(134)), G.dark, sd * 0.01305, Yp(88), X(91));
      P(g, sbox(0.0006, L(2), L(134)), G.dark, sd * 0.01305, Yp(95), X(91));
      P(g, sbox(0.0006, L(24), L(2)), G.dark, sd * 0.01305, Yp(91), X(158.5));
    }
    P(g, sbox(0.0236, L(4), L(7)), G.dark, 0, Yp(107), X(80));
    // takedown lever (both sides): a slot with the steel lever in it; two pins; slide stop on the left with its thumb tab
    for (const sd of [-1, 1]) {
      D(g, sbox(0.0008, L(30), L(9)), G.dark, sd * 0.0132, Yp(91), X(230));
      P(g, sbox(0.0016, L(18), L(5)), G.steel, sd * 0.0134, Yp(92), X(230.5));
    }
    if (HI()) for (const [x, y] of [[276, 80], [271, 100], [421, 103]]) P(g, cylX(L(3.6), 0.027, 10), G.dark, 0, Yp(y), X(x));
    P(g, profile('g18Stop', pp([[318, 84], [320, 80], [334, 80], [335, 74.5], [354, 74.5], [357, 79], [356, 87], [322, 88]]), 0.0024, 0.0005), G.dark).position.x = -0.0135;
    if (HI()) for (let i = 0; i < 4; i++) P(g, sbox(0.0008, L(5), L(1)), G.poly, -0.0148, Yp(77.5), X(339 + i * 4));
    // trigger guard (thinner than the frame), trigger with its safety blade
    P(g, profile('g18Guard', pp([[212, 106], [194, 108], [191, 118], [192, 130], [192, 160], [190, 168], [188, 174], [190, 178.5], [196, 181], [214, 181.5], [285, 181.5],
      [296, 178.5], [302, 173], [304, 166], [302, 150], [300, 128], [298, 106], [275, 106]]), 0.0146, 0.0012,
      [pp([[208, 116], [262, 116], [272, 117.5], [276, 122], [279, 133], [298, 133], [299, 150], [298, 162], [294, 168], [286, 171], [276, 170], [268, 167.5], [218, 167.5], [211, 165], [207.5, 158], [207, 122]])]), G.poly);
    if (HI()) for (let i = 0; i < 5; i++) P(g, sbox(0.0148, L(1.2), L(2.5)), G.dark, 0, Yp(136 + i * 6), X(190.6));   // ridges on the front of the guard
    P(g, profile('g18Trig', pp([[283, 116], [296, 116], [298, 130], [297, 140], [294, 150], [289, 158], [284, 164], [279, 168.5], [275.5, 168], [274.5, 163], [276.5, 154], [279, 144], [280, 132]]), 0.0062, 0.0012), G.dark);
    D(g, profile('g18TrigBlade', pp([[285, 128], [289, 128], [289, 150], [283, 160], [280, 160], [284, 148]]), 0.0072, 0), G.steel);
    // grip: the front strap with its finger grooves, the back strap down to the heel
    P(g, profile('g18Grip', pp([[300, 116], [432, 116], [431, 124], [433, 136], [436, 148], [439, 160], [444, 172], [448, 184], [452, 192], [456, 200], [460, 208], [465, 216],
      [470, 224], [475, 232], [479, 240], [483, 248], [486, 256], [489, 264], [492, 272], [494, 280], [495, 288], [496, 296], [495, 302], [492, 307], [487, 312], [479, 317.5],
      [378, 318], [371, 312], [366, 306], [363, 301], [361.5, 296], [362, 290], [361, 284], [359, 278], [357, 272], [355, 266], [351, 260], [345, 256], [341.5, 252], [342.5, 246],
      [343, 240], [341.5, 232], [338, 225], [333, 220], [328, 215], [327, 210], [328, 204], [328, 198], [326, 192], [321, 184], [317, 177], [311, 173], [305, 170.5], [301, 167], [300, 160]]),
      0.0302, 0.004), G.poly);
    // textured side panels (both sides at once)
    P(g, profile('g18GripTex', pp([[347, 154], [405, 152], [409, 159], [452, 283], [449, 289], [393, 289], [388, 284], [346, 160]]), 0.0316, HI() ? 0.0006 : 0), G.grip);
    // ridges on the front strap between the finger grooves, grooves down the back strap
    if (HI()) {
      for (const [x0, y0] of [[324, 188], [337, 228], [348, 263], [356, 290]]) for (let i = 0; i < 3; i++) P(g, sbox(0.0296, L(1.6), L(12)), G.dark, 0, Yp(y0 + i * 3.6), X(x0 + 6 + i * 1.3));
      for (let i = 0; i < 14; i++) {
        const k = i / 13, yb = 166 + k * 120, xb = 441 + (yb - 160) / 120 * (489 - 441) - 0.8;
        P(g, sbox(0.024, L(1.5), L(4)), G.dark, 0, Yp(yb), X(xb), -0.38, 0, 0);
      }
    }
    // magazine release (left side, behind the trigger guard): a ridged button
    P(g, rbox(0.003, L(19), L(15), 0.0008), G.dark, -0.0145, Yp(159), X(329));
    if (HI()) for (let i = 0; i < 5; i++) P(g, sbox(0.0008, L(1.2), L(13)), G.poly, -0.0162, Yp(151.5 + i * 3.6), X(329));
    // ---- magazine: body along the grip, extended floor plate (drawn in the photo, turned into the magazine's own frame so
    // it slides out along its length) ----
    const t = Math.atan2(60, 200), pz = X(365), py = Yp(118), ct = Math.cos(t), st = Math.sin(t);
    const rel = a => a.map(([x, y]) => { const dz = X(x) - pz, dy = Yp(y) - py; return [dy * st + dz * ct, dy * ct - dz * st]; });
    const m = magGroup(g, 0, py, pz, -t);
    P(m, profile('g18Mag', rel([[322, 118], [408, 118], [470, 319], [383, 319]]), 0.0215, 0.002), G.dark);
    P(m, profile('g18MagBase', rel([[376, 318], [472, 318], [473, 347], [466, 352], [454, 356], [442, 360], [430, 364], [418, 368], [392, 368], [386, 364], [383.5, 350], [380, 330]]), 0.0312, 0.0025), G.dark);
    const [sz, sy] = rel([[426, 324]])[0];
    D(m, sbox(0.0318, L(1.4), L(88)), G.poly, 0, sy, sz, t);                          // the step at the top of the floor plate (level, like the plate)
    const [tz, ty] = rel([[362, 118]])[0];
    topRound(m, 0.026, 0.0045, tz, ty - 0.002);
    u.mag = m;
    pistolCommon(u, L(200));
    u.grip = V(0, Yp(205), X(392)); u.gripTilt = 0.27;
    u.fore = V(-0.012, Yp(205) - 0.012, X(392) - 0.005);
    u.muzzleAt = V(0, by, X(13));
  },
  usp(g, u) {
    // USP-S, traced from the owner's side photo (Dec 2026; the shape only, no markings): every outline is in the photo's
    // pixels (left side of the gun, muzzle to the left) and turned into model units by X() / Yp(). Slide with its sloped
    // top flats, the ejection port and the barrel hood showing through it, rear cocking serrations, the square front sight
    // and the wide rear sight with its notch (three white dots for the sight picture); the frame with the dust cover and
    // its rail grooves, the big squared trigger guard, the curved trigger, slide stop and decocking lever on the left, the
    // magazine release paddles behind the guard, the hammer (hidden by the slide until it cocks), the grip with its
    // stippled side panels (smooth where the logo plate is) and the arch at the bottom, the magazine with its floor plate,
    // and the long two-part silencer with the ring between its sections and its knurled mount. Skin slots: grey / poly =
    // body (slide, frame), grip = furniture (stippled panels), blued / steel = metal, dark = detail, silencer group =
    // suppressor, magazine group = mag. Small bits are detail-only (D), so Low stays light.
    const S = 0.0009, by = 0.0315;                                                    // model units per photo pixel; bore height
    const X = x => 0.009 + (x - 484.5) * S, Yp = y => by - (y - 107.5) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const mid = (x0, x1) => (X(x0) + X(x1)) / 2;
    // ---- slide (moves): the lower part straight-sided, the top band narrowing to a flat top, the port cut in the top ----
    const s = new THREE.Group(); g.add(s);
    P(s, tprism('uspSlideLo', pp([[279.5, 103.5], [523, 103.5], [524.8, 104.4], [525.5, 106], [525.5, 117.5], [279.5, 117.5]]), 0, 0.026, 0, 0.026), G.grey);
    P(s, tprism('uspSlideBot', pp([[279.5, 117.5], [525.5, 117.5], [525.5, 127], [524.5, 128.5], [282, 128.5], [280.2, 127.4], [279.5, 125.5]]), Yp(117.5), 0.026, Yp(128.5), 0.0246), G.grey);
    P(s, tprism('uspSlideTop', pp([[279.5, 103.5], [279.5, 92.5], [280.3, 90.8], [282, 90], [372, 90], [372, 94.5], [413, 94.5], [413, 90], [515, 90], [520.5, 103.5]]), Yp(103.5), 0.026, Yp(90), 0.016), G.grey);
    // ejection port on the right side (the opening, with the barrel hood inside it)
    D(s, sbox(0.0008, L(8.5), L(39)), G.dark, 0.0131, Yp(108), X(392.5));
    D(s, sbox(0.0008, L(5.5), L(35)), G.steel, 0.01335, Yp(106.8), X(393));
    // rear cocking serrations: nine slanted grooves a side
    if (HI()) for (const sd of [-1, 1]) for (let i = 0; i < 9; i++) P(s, sbox(0.0012, L(23.6), L(2.1)), G.dark, sd * 0.01305, Yp(116), X(470 + i * 6.35), -0.255, 0, 0);
    // front sight (white dot facing you), rear sight: two blocks round the notch, a dot each side of it
    P(s, profile('uspFS', pp([[284, 90.5], [284, 85], [285.4, 83.3], [297.8, 83.3], [299, 84.6], [299, 90.5]]), 0.0045, 0.0008), G.dark);
    for (const sd of [-1, 1]) P(s, profile('uspRS', pp([[486.5, 90.5], [486.5, 86.8], [487.6, 85.8], [497.4, 85.8], [498.4, 86.8], [500, 90.5]]), 0.0088, 0.0008), G.dark).position.x = sd * 0.00615;
    P(s, sbox(0.0035, L(2.2), L(11)), G.dark, 0, Yp(89.4), X(493));                  // under the notch
    D(s, cylZ(0.00085, 0.00085, 0.0006, 8), G.dot, 0, Yp(86.3), X(299) + 0.0002);
    for (const sd of [-1, 1]) D(s, cylZ(0.00085, 0.00085, 0.0006, 8), G.dot, sd * 0.0062, Yp(87.4), X(500) - 0.0013);
    D(s, cylZ(0.0035, 0.0035, 0.0008, 12), G.dark, 0, Yp(121), X(279.5) - 0.0003);     // recoil spring guide in the slide's nose
    D(s, sbox(0.0005, L(15), L(134)), G.grey, -0.01325, Yp(108.8), mid(281, 415));    // the raised flat on the left of the slide
    u.slide = s;
    u.charge = V(0, Yp(90), X(525.5) - 0.012);
    // ---- barrel (fixed): the tube under the slide and the hood that shows through the port ----
    P(g, cylZ(0.0064, 0.0064, X(372) - X(276), 14), G.blued, 0, by, mid(276, 372));
    P(g, sbox(0.0165, L(13.5), L(40)), G.steel, 0, Yp(97.4), X(392.5));
    // ---- frame: dust cover, the body over the trigger guard, the beavertail ----
    P(g, profile('uspFrame', pp([[279.5, 128.3], [526, 128.3], [527, 135], [528.5, 142], [530.5, 147], [529, 149.6], [524, 150.6], [515, 155], [509.5, 161],
      [505, 163.5], [447, 163.5], [441, 154], [436.5, 148.6], [430, 147.3], [368, 147.3], [358.5, 145.5], [349, 144.3], [283.5, 144.3], [280.8, 143], [279.5, 140.8]]), 0.029, 0.0022), G.poly);
    // the rail slot along both sides of the dust cover (shadowed top edge, thin lower edge), and the slanted edge
    // where the frame steps out behind it
    if (HI()) for (const sd of [-1, 1]) {
      P(g, sbox(0.0006, L(1.6), L(82)), G.dark, sd * 0.01455, Yp(134.6), X(333.5));
      P(g, sbox(0.0006, L(0.9), L(82)), G.dark, sd * 0.01455, Yp(140.2), X(333.5));
      P(g, sbox(0.0006, L(6.6), L(1.6)), G.dark, sd * 0.01455, Yp(137.4), X(374.6));
      P(g, sbox(0.0006, L(13.5), L(0.9)), G.dark, sd * 0.01455, Yp(137.5), X(385), -0.43, 0, 0);
    }
    // trigger guard (thinner than the frame), trigger
    P(g, profile('uspGuard', pp([[352, 144.5], [354.5, 146.3], [357.3, 150.5], [363, 162], [369, 175], [372.2, 181.5], [376, 185], [382, 186.4], [393, 186.6], [420, 185.6],
      [431, 183.3], [438, 184], [444, 183], [449, 178], [452, 160], [450, 143], [372, 141.5], [356, 141.5]]), 0.0125, 0.0009,
      [pp([[365, 150.6], [366.8, 147.6], [431, 147.4], [437, 150.4], [440.3, 156], [441, 162], [438.6, 170], [433.2, 176.6], [424, 181], [410, 182], [380, 182.2], [376.3, 181.2], [374.6, 178.6]])]), G.poly);
    P(g, profile('uspTrig', pp([[402.5, 146.5], [410.5, 146.5], [413, 153], [414.3, 161], [413.8, 168], [411.5, 174], [407, 178.5], [400, 181.2], [394.6, 181],
      [393.8, 179.2], [399, 177.3], [404.4, 173.8], [407.7, 168], [408.4, 160], [407, 153], [403.4, 149]]), 0.0058, 0.0012), G.steel);
    // grip: front strap, back strap down to the heel, the arch over the magazine's floor plate
    P(g, profile('uspGrip', pp([[446, 149], [507, 149], [508.5, 160], [508, 166], [510, 172], [512.8, 180], [516, 190], [519, 200], [522, 210], [524.5, 220], [526.4, 230],
      [527.6, 240], [528.4, 250], [528.6, 258], [528.2, 263.5], [527, 266.5], [524, 267], [516.8, 267], [516.2, 258.6], [504.6, 258.6], [503, 255.2], [500.2, 252.2],
      [496.4, 250.6], [492.5, 250.2], [488.6, 250.6], [484.8, 252.2], [482, 255.2], [480.4, 258.6], [459.6, 258.6], [458, 252], [456.6, 245], [454.7, 233], [451.9, 215],
      [448.9, 200], [446.4, 190], [444.4, 183], [442.8, 176], [441.6, 168], [441.6, 160], [443.4, 153]]), 0.0315, 0.0045), G.poly);
    // stippled grip panels (both sides at once), smooth where the logo plate is
    P(g, HI() ? profile('uspGripTex', pp([[452, 152], [502.5, 152], [505.5, 158], [505.8, 170], [507.6, 180], [510.3, 190], [513.3, 200], [516.3, 210], [518.8, 220], [520.8, 230],
      [522.1, 240], [522.6, 248], [522.4, 254], [506.2, 254], [503.8, 251.4], [500.2, 248.6], [496.2, 247.2], [492.5, 246.9], [488.8, 247.2], [484.8, 248.6], [481.2, 251.4],
      [478.8, 254], [469.6, 254], [468.2, 246], [467.4, 240.6], [508.6, 240.6], [510.8, 239.2], [511.4, 235.6], [510.4, 232], [508.2, 230.5], [466, 230.5], [464.6, 224],
      [462.6, 214], [460.6, 204], [458.2, 193], [455.7, 182], [453.6, 170], [452.4, 160]]), 0.0331, 0.001)
      : profile('uspGripTexLo', pp([[452, 152], [502.5, 152], [505.8, 170], [513.3, 200], [520.8, 230], [522.4, 254], [506.2, 254], [496.2, 247.2], [488.8, 247.2],
        [478.8, 254], [469.6, 254], [464.6, 224], [458.2, 193], [452.4, 160]]), 0.0331, 0), G.grip);
    // controls: slide stop (left) with its pivot and the pin end on the right, decocking lever (left), the pin behind it,
    // magazine release paddles behind the trigger guard (both sides)
    P(g, profile('uspStop', pp([[394.5, 135], [396.5, 131.3], [400, 130.3], [466, 129.8], [466.3, 140.6], [462, 141.6], [440, 142.6], [414, 143.3], [404, 143.5], [398, 142.2], [395, 139.5]]), 0.0024, 0.0006), G.dark).position.x = -0.0154;
    D(g, cylZ(L(4.2), L(4.2), 0.0024, 12), G.dark, -0.0165, Yp(137), X(404), 0, Math.PI / 2, 0);
    D(g, sbox(0.0006, L(9.5), L(1)), G.blued, -0.01675, Yp(136.4), X(431.8));            // the step in the lever
    D(g, cylZ(L(2.4), L(2.4), 0.0012, 10), G.blued, 0.0148, Yp(137), X(404), 0, Math.PI / 2, 0);
    P(g, profile('uspDecock', pp([[481.5, 137.6], [482.8, 134.6], [486, 133.7], [509, 133.7], [513.5, 135], [515, 137.6], [513, 140.6], [509, 141.8], [486, 141.8], [482.8, 140.6]]), 0.0026, 0.0007), G.dark).position.x = -0.0156;
    if (HI()) for (const sd of [-1, 1]) P(g, cylZ(L(1.6), L(1.6), 0.001, 8), G.steel, sd < 0 ? -0.0171 : 0.0147, Yp(136.2), X(512.8), 0, Math.PI / 2, 0);   // its pin
    P(g, profile('uspMagRel', pp([[422, 183.8], [427, 180.6], [434, 176.5], [440, 173.5], [444.5, 175], [445.5, 180], [444, 184.2], [432, 185.4], [424, 185.3]]), 0.0165, 0.0012), G.dark);
    // hammer: sits down inside the back of the slide; cocks back out of it when the slide moves
    const hm = new THREE.Group(); hm.position.set(0, Yp(132.5), X(517)); g.add(hm);
    P(hm, profile('uspHammer', [[-0.0045, -0.003], [0.0045, -0.004], [0.0068, 0.004], [0.0075, 0.0125], [0.0055, 0.0158], [0.0012, 0.016], [-0.002, 0.012], [-0.0045, 0.004]], 0.0085, 0.0012), G.blued);
    if (HI()) for (let i = 0; i < 3; i++) P(hm, sbox(0.0089, 0.0006, 0.0016), G.dark, 0, 0.0145 - i * 0.0022, 0.0062 - i * 0.0003);
    u.hammer = hm;
    // ---- magazine: body leaning with the grip, floor plate with its front lip (drawn in the photo, turned into the
    // magazine's own frame so it slides out along its length) ----
    const t = 0.15, pz = X(465), py = Yp(150), ct = Math.cos(t), st = Math.sin(t);
    const rel = a => a.map(([x, y]) => { const dz = X(x) - pz, dy = Yp(y) - py; return [dy * st + dz * ct, dy * ct - dz * st]; });
    const m = magGroup(g, 0, py, pz, -t);
    P(m, profile('uspMag', rel([[447, 147], [487, 147], [506, 259], [461.5, 259]]), 0.0215, 0.002), G.blued);
    P(m, profile('uspMagBase', rel([[455.6, 260.2], [457, 257.6], [460.5, 257.2], [462.5, 258.6], [516.4, 258.6], [516.9, 266.8], [461, 266.8], [457.3, 265.6], [455.4, 263]]), 0.0298, 0.0024), G.dark);
    const [tz, ty] = rel([[466, 147]])[0];
    topRound(m, 0.026, 0.0045, tz, ty - 0.002);
    u.mag = m;
    // ---- silencer: one turned outline, front section, the shallow joint, the middle section, the ring, the rear
    // section and the knurled mount that screws onto the barrel ----
    const sil = new THREE.Group(); g.add(sil);
    const r = L(17.6);
    const can = [[0.0042, 40.2], [0.0044, 38], [0.0104, 38], [0.0131, 38.4], [0.0146, 39.3], [0.0154, 40.6], [r, 42.6], [r, 144.6], [0.0148, 146.6], [0.0148, 148.6], [r, 150.6],
      [r, 225.4], [0.017, 227.8], [0.0172, 230], [0.0166, 230.8], [0.0166, 231.8], [0.0172, 232.6], [0.017, 234.2], [r, 236], [r, 265.2], [0.015, 267.2], [0.0138, 268.5],
      [0.0108, 268.6], [0.0108, 279.2], [0.0066, 279.4]];
    P(sil, cached('uspCan', () => {
      const pts = HI() ? can : [[0.0001, 38], [0.0104, 38], [0.0146, 39.3], [r, 42.6], [r, 265.2], [0.0138, 268.5], [0.0108, 268.6], [0.0108, 279.2], [0.0066, 279.4]];
      const lg = new THREE.LatheGeometry(pts.map(([rr, x]) => new THREE.Vector2(rr, X(x))), HI() ? 28 : 8);
      lg.rotateX(Math.PI / 2);
      return lg;
    }), G.dark, 0, by, 0);
    D(sil, cylZ(0.0046, 0.0046, 0.0006, 12), G.rubber, 0, by, X(40.4));                // the bore, dark
    if (HI()) for (let i = 0; i < 6; i++) P(sil, cylZ(0.0113, 0.0113, L(0.7), 16), G.dark, 0, by, X(270.4 + i * 1.55));   // knurling on the mount
    u.silencer = sil;
    pistolCommon(u, L(106));
    u.grip = V(0, Yp(201), X(484.5)); u.gripTilt = 0.2;
    u.fore = V(-0.012, Yp(201) - 0.012, X(484.5) - 0.005);
    u.muzzleAt = V(0, by, X(37.5));                                                    // end of the silencer
  },
  deagle(g, u) {
    // traced from a side-on photo of the real pistol (pointing left): 1 px = 0.54 mm, slide rear at z 0.04, frame top at y 0.012
    const S = 0.00054, X = x => 0.04 - (507 - x) * S, Yp = y => 0.012 + (138 - y) * S, L = px => px * S;
    const pp = pts => pts.map(([x, y]) => [X(x), Yp(y)]), zc = (a, b) => (X(a) + X(b)) / 2;
    const C = G.stainlessDk, F = G.stainless;                    // brushed stainless: slide and barrel a shade darker than the frame
    // ---- fixed barrel: polygonal top with a rail milled in it, a ported muzzle and a rail underneath ----
    // the long middle of the barrel is narrower than the slide under it, so the slide's top shows as a ledge along each side
    // heights along the top: muzzle block 62, rail teeth 66 over a deck at 70, rear barrel block 61, slide 59
    const yt = Yp(62), yd = Yp(70), ym = Yp(86), hb = 0.0148, hn = 0.0106, hmz = 0.0162, ht = 0.0066;
    const xsec = (yb, w, top = yt) => [[-w, yb], [w, yb], [w, ym], [ht, top], [-ht, top], [-w, ym]];
    P(g, prismZ('deBarrel', xsec(Yp(101), hn, yd), X(266) - X(90)), C, 0, 0, zc(90, 266));
    // rear of the barrel: a raised block on top and the round barrel showing on the sides, ending in a rounded nose
    P(g, prismZ('deBarrelRt', [[-hn, Yp(76)], [hn, Yp(76)], [hn, Yp(66)], [ht + 0.001, Yp(61)], [-ht - 0.001, Yp(61)], [-hn, Yp(66)]], X(336) - X(268)), C, 0, 0, zc(268, 336));
    P(g, prismZ('deBarrelRr', [[-ht, yd], [ht, yd], [ht + 0.001, Yp(61)], [-ht - 0.001, Yp(61)]], X(272) - X(262)), C, 0, 0, zc(262, 272));   // ramp up from the rail
    const bar = P(g, cylZ(1, 1, X(336) - X(268), 14), C, 0, Yp(87), zc(268, 336)); bar.scale.set(hb, L(14), 1);
    if (HI()) P(g, cached('deNose', () => new THREE.SphereGeometry(1, 12, 8)), C, 0, Yp(87), X(268)).scale.set(hb, L(14), L(9));
    P(g, prismZ('deBarrelRb', xsec(Yp(101), hb, Yp(86)).slice(0, 3).concat([[-hb, Yp(86)]]), X(336) - X(272)), C, 0, 0, zc(272, 336));
    // muzzle block: sloped top with the ports, upright front that chamfers back to a flat bottom
    P(g, prismZ('deMuzzle', [[-hmz, ym], [hmz, ym], [ht, yt], [-ht, yt]], X(90) - X(30)), C, 0, 0, zc(30, 90));
    P(g, profile('deMuzzleLo', pp([[30, 86.5], [30, 100], [36, 118], [44, 139], [48, 142], [90, 142], [90, 86.5]]), 2 * hmz, 0.0015), C);
    P(g, cylZ(0.0058, 0.0058, 0.002, 12), G.dark, 0, Yp(84), X(29.6));               // bore
    if (HI()) {
      const ang = Math.atan2(hmz - ht, yt - ym), mx = (hmz + ht) / 2 - 0.0003, my = (yt + ym) / 2, sl = Math.hypot(hmz - ht, yt - ym) * 0.72;
      for (const x of [37, 47, 57, 67]) for (const k of [-1, 1]) P(g, sbox(0.0012, sl, L(6)), G.dark, k * mx, my, X(x), 0, 0, k * ang);   // muzzle ports in the sloped sides
      for (let i = 0; i < 8; i++) P(g, sbox(2 * ht, L(5), L(12)), C, 0, (Yp(66) + yd) / 2, X(87 + 21 * i));   // rail teeth along the top
      P(g, sbox(2 * ht - 0.002, 0.0006, X(262) - X(76)), G.dark, 0, yd + 0.0003, zc(76, 262));               // dark deck between the teeth
      for (const k of [-1, 1]) P(g, sbox(0.0016, 0.0016, X(272) - X(92)), G.dark, k * hn, Yp(100.2), zc(92, 272));   // shadow line where the barrel meets the ledge
    }
    if (!HI()) P(g, sbox(2 * ht, L(4), X(244) - X(80)), C, 0, (Yp(66) + yd) / 2, zc(80, 244));   // Low: rail teeth as one strip
    P(g, profile('deFsight', pp([[41, 62.5], [42, 56], [46, 51.5], [50, 51], [62, 60], [63, 62.5]]), 0.006, 0.0008), G.dark);   // front sight
    // rail under the barrel
    P(g, rbox(0.022, L(HI() ? 12 : 19), X(268) - X(66), 0.0012), G.dark, 0, Yp(HI() ? 145 : 148.5), zc(66, 268));
    if (HI()) for (let i = 0; i < 10; i++) P(g, sbox(0.025, L(7), L(9)), G.dark, 0, Yp(154), X(73 + 20.5 * i));
    // ---- slide: the long lower part under the barrel and the tall back end with its serrations, rear sight and safety ----
    const s = new THREE.Group(); g.add(s);
    P(s, profile('deSlide', pp([[90, 100], [90, 136], [93, 139], [505, 139], [507, 134], [503, 118], [500, 101], [495, 83], [487, 73], [474, 64], [466, 62], [338, 58], [336, 60], [336, 100]]), 0.032, 0.002), C);
    if (HI()) for (let i = 0; i < 10; i++) P(s, sbox(0.0338, L(50), L(4)), G.dark, 0, Yp(109), X(354 + 10.6 * i), -0.27, 0, 0);   // slanted serrations
    P(s, profile('deRsight', pp([[436, 62.5], [449, 51], [453, 48.5], [465, 48.5], [466, 53], [465, 63]]), 0.02, 0.0008), G.dark);   // rear sight
    D(s, sbox(0.0204, L(5), L(5)), C, 0, Yp(50.5), X(459));                   // its notch
    P(s, profile('deSafety', pp([[420, 86], [425, 79], [455, 76], [467, 78], [475, 84], [476, 94], [470, 100], [460, 101], [440, 96], [422, 92]]), 0.0372, 0.001), G.dark);   // ambidextrous safety
    D(s, cylZ(L(6), L(6), 0.0392, 12), G.steel, 0, Yp(88), X(465), 0, Math.PI / 2, 0);
    u.slide = s;
    // ---- frame: dust cover, beavertail and the grip straps; a slim trigger guard; slide stop, pins, mag release ----
    P(g, profile('deFrame', pp([[268, 139], [268, 150], [272, 157], [300, 158], [366, 158], [376, 172], [379, 195], [377, 214], [377, 245], [383, 318], [385, 331],
      [516, 331], [520, 322], [518, 296], [507, 254], [488, 200], [494, 185], [499, 170], [505, 161], [513, 156], [525, 153], [540, 152], [554, 152], [558, 149], [553, 146], [538, 143], [520, 140], [508, 139]]), 0.03, 0.002), F);
    // trigger guard: rounded front, flat bottom that sweeps back into the front of the grip; the opening runs back behind the trigger
    P(g, profile('deGuard', pp([[278, 150], [282, 165], [285, 182], [286, 206], [289, 213], [296, 216], [350, 216], [364, 218], [374, 223], [379, 230], [379, 150]]), 0.016, 0.0015,
      [pp([[294, 156], [293, 166], [294, 204], [298, 209], [350, 209], [358, 207], [364, 198], [372, 186], [374, 174], [369, 162], [362, 157]])]), F);
    // trigger: a wide black blade that curves forward to a point
    P(g, profile('deTrigger', pp([[351, 150], [363, 150], [364, 170], [361, 186], [355, 197], [345, 204], [342, 203], [347, 195], [350, 182], [350, 168]]), 0.007, 0.0008), G.dark);
    D(g, profile('deGuardIn', pp([[362, 156], [369, 162], [374, 174], [372, 186], [364, 198], [359, 204], [362, 190], [365, 174]]), 0.012, 0), G.dark);   // shadowed inside of the guard behind the trigger
    D(g, rbox(0.004, L(8), L(78), 0.001), G.dark, -0.0162, Yp(154), X(396));          // slide stop lever (left side)
    D(g, rbox(0.004, L(14), L(14), 0.0015), G.dark, -0.0165, Yp(150), X(430));        // its thumb pad
    if (HI()) for (const y of [148, 162]) P(g, cylZ(L(4.5), L(4.5), 0.0312, 8), G.steel, 0, Yp(y), X(291), 0, Math.PI / 2, 0);   // pins
    D(g, cylZ(L(6.5), L(6.5), 0.008, 10), G.steel, -0.012, Yp(202), X(371.5), 0, Math.PI / 2, 0);   // magazine release
    // ---- black rubber grip panels with a medallion and a screw ----
    P(g, profile('deGripP', pp([[384, 160], [462, 160], [478, 200], [500, 255], [511, 312], [507, 323], [403, 323], [397, 300], [389, 240], [384, 190]]), 0.036, 0.003), G.poly);
    D(g, cylZ(L(13), L(13), 0.0372, 16), G.poly, 0, Yp(245), X(440), 0, Math.PI / 2, 0);
    D(g, cylZ(L(4), L(4), 0.0376, 8), G.steel, 0, Yp(302), X(497), 0, Math.PI / 2, 0);
    // ---- hammer (a group so it cocks with the slide) ----
    const hy = Yp(130), hz = X(505);
    const hm = new THREE.Group(); hm.position.set(0, hy, hz); g.add(hm);
    P(hm, profile('deHammer', [[492, 80], [504, 77], [516, 76], [521, 79], [519, 86], [511, 94], [506, 103], [504, 114], [505, 131], [498, 137], [496, 120], [494, 100]].map(([x, y]) => [X(x) - hz, Yp(y) - hy]), 0.01, 0.0012), G.steel);
    u.hammer = hm;
    // ---- magazine: along the grip, a wide flat base pad ----
    const t = -Math.atan2(40, 175), m = magGroup(g, 0, Yp(160), X(419), t);
    const loc = (x, y) => { const dz = X(x) - X(419), dy = Yp(y) - Yp(160); return [dy * Math.cos(t) + dz * Math.sin(t), -dy * Math.sin(t) + dz * Math.cos(t)]; };
    const [by, bz] = loc(459, 329), [py, pz] = loc(435, 337);
    P(m, rbox(0.02, -by, 0.028, 0.002), G.blued, 0, by / 2, bz / 2);
    P(m, rbox(0.03, L(12), L(104), 0.0025), G.dark, 0, py, pz, -t, 0, 0);
    topRound(m, 0.032, 0.0056, 0, -0.003);
    u.mag = m;
    pistolCommon(u, 0.1);
    u.grip = V(0, -0.05, 0.01);
    u.gripTilt = 0.22;
    u.fore = V(-0.012, -0.062, 0.006);
    u.charge = V(0, Yp(61), X(470));
    u.muzzleAt = V(0, Yp(84), X(27));
  },
  tec9(g, u) {
    // Tec-9, traced from the owner's side photo of the real pistol (Dec 2026; the shape only, no markings), with his
    // two game renders for the top and the far side: every outline is in the photo's pixels (left side of the gun,
    // muzzle to the left) and turned into model units by X() / Yp() (true size: about 32 cm long). The round barrel
    // shroud with its rows of holes cut right through it (big holes on the sides, top and bottom, small ones between
    // them), the front cap, the threaded muzzle and the front sight loop; the round upper receiver behind it with the
    // barrel nut rings, the cocking knob on top (racked back along its slot by the left hand), the flat strip with the
    // rear sight, the round hole and slot on the left, the ejection port on the right; the polymer lower: the flat-sided
    // frame round the bottom of the receiver, the magazine well with its lip, the magazine catch paddle, the thin
    // trigger guard bar, the curved trigger, the pins, screws and the slide plate, the tall back end, and the raked
    // pistol grip with its chequered panels, the round screw plate and the flared base; the long straight magazine with
    // the channel down its sides and its floor plate. Skin slots: blued = body (shroud, receiver) and poly = body
    // (frame, grip), grip = furniture (chequered panels), barrel / steel = metal (barrel, knob, trigger, pins), dark =
    // detail (sights, small controls), rubber = the holes and the bore (never painted), magazine group = mag. Small bits
    // are detail-only (D), so Low stays light. The bore stays where it was (y 0.025) and the grip where the hand held it.
    const S = 0.00066;                                                                  // model units per photo pixel
    const X = x => 0.035 + (x - 412) * S, Yp = y => 0.025 - (y - 52.5) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const mid = (x0, x1) => (X(x0) + X(x1)) / 2;
    const by = Yp(52.5), R = L(28.5), WL = 0.036;                                       // bore height, tube radius, frame width
    // something on the tube's surface at angle ph (0 = right side, PI/2 = top), its thin side facing out
    const onTube = (geo, m, ph, x, rr = R) => P(g, geo, m, rr * Math.cos(ph), by + rr * Math.sin(ph), X(x), 0, 0, ph);
    // ---- barrel shroud: holes cut through it; big round holes on the sides, top and bottom, smaller ones between ----
    const holes = [];
    [44.5, 72, 99.5, 127].forEach(x => { for (let q = 0; q < 4; q++) holes.push({ phi: q * Math.PI / 2, z: X(x), a: L(8.5), b: L(8.5) }); });
    [58, 86, 113.5, 141].forEach(x => { for (let q = 0; q < 4; q++) holes.push({ phi: Math.PI / 4 + q * Math.PI / 2, z: X(x), a: L(6.8), b: L(6.6) }); });
    if (HI()) P(g, perfTube('tec9shroud', R, 0.0011, X(31), X(160), holes), G.blued, 0, by, 0);
    else {
      P(g, cylZ(R, R, X(160) - X(31), 16), G.blued, 0, by, mid(31, 160));
      for (const x of [44.5, 72, 99.5, 127]) for (const ph of [0, Math.PI / 2, Math.PI]) onTube(sbox(0.001, L(16), L(16)), G.rubber, ph, x, R + 0.0002);
    }
    // front cap (closes the shroud round the barrel), barrel inside, the collar and the threaded muzzle
    P(g, cached('tec9cap', () => {
      const lg = new THREE.LatheGeometry([[L(11.2), X(24.5)], [L(25.5), X(24.5)], [R, X(26.5)], [R, X(31.2)], [R - 0.0011, X(31.2)]].map(([rr, z]) => new THREE.Vector2(rr, -z)), HI() ? 28 : 8);
      lg.rotateX(-Math.PI / 2);
      return lg;
    }), G.blued, 0, by, 0);
    P(g, cylZ(L(10.8), L(10.8), X(170) - X(3.5), 14), G.barrel, 0, by, mid(3.5, 170));
    P(g, cylZ(L(12.6), L(12.6), L(6), 16), G.barrel, 0, by, mid(19, 25));                      // collar
    const band = (rr, len, seg) => cached(`tec9band|${f4(rr)}|${f4(len)}|${seg}`, () => new THREE.CylinderGeometry(rr, rr, len, HI() ? seg : 8, 1, true).rotateX(Math.PI / 2));   // a ring with no ends
    if (HI()) for (let i = 0; i < 5; i++) P(g, band(L(11.1), L(1.1), 14), G.dark, 0, by, X(6 + i * 2.7));   // thread grooves
    P(g, cylZ(L(5.5), L(5.5), 0.0006, 12), G.rubber, 0, by, X(3.5) - 0.0002);                 // the bore
    // front sight: a loop standing on the shroud near its front
    P(g, profile('tec9FS', pp([[33.5, 26], [35, 15], [38, 10.5], [42, 8.5], [47, 9], [50.5, 12], [53.5, 20], [55, 26]]), 0.0034, 0,
      [pp([[38, 25], [39.2, 16], [42, 12.8], [46, 13.2], [48.4, 16], [50.6, 25]])]), G.dark);
    // ---- upper receiver: the same round tube, closed at the back by the frame ----
    P(g, cylZ(R, R, X(458) - X(159.5), 28), G.blued, 0, by, mid(159.5, 458));
    if (HI()) for (const x of [163, 171, 178, 186]) P(g, band(R + 0.0003, L(1.3), 24), G.dark, 0, by, X(x));   // barrel nut rings
    // cocking slot along the top (the knob runs back along it) and the flat strip with the rear sight
    P(g, sbox(0.0046, 0.0022, X(323) - X(250)), G.rubber, 0, by + R - 0.0004, mid(250, 323));
    P(g, profile('tec9Strip', pp([[319, 24.5], [323, 19], [457, 19], [462, 24.5]]), 0.0105, 0.0008), G.blued).position.y -= 0.0008;
    P(g, profile('tec9RS', pp([[434.5, 20], [436.8, 14], [438.5, 10.5], [441.5, 9.2], [444.3, 10.2], [443.4, 13.2], [442.4, 20]]), 0.0032, 0), G.dark);
    // round hole and the raised bar on the left, the ejection port on the right
    D(g, cylY(L(7.2), L(7.2), 0.0012, 14), G.rubber, R * Math.cos(2.43), by + R * Math.sin(2.43), X(348), 0, 0, 2.43 - Math.PI / 2);
    D(g, rbox(0.0017, L(5), L(82), 0.0007), G.blued, R * Math.cos(2.29), by + R * Math.sin(2.29), X(413), 0, 0, 2.29);   // the raised bar along the left
    D(g, sbox(0.0012, L(11), L(44)), G.rubber, R * Math.cos(0.42), by + R * Math.sin(0.42), X(296), 0, 0, 0.42);
    // ---- polymer lower: frame round the bottom of the tube, magazine well with its lip, the tall back end ----
    P(g, profile('tec9Frame', pp([[161, 50], [161, 95], [163.5, 99.5], [168, 102], [199, 127], [200, 129.5], [200, 163], [196, 165], [196, 172], [199, 174.5],
      [283, 174.5], [285, 172], [285, 167], [281, 164], [281, 108.5], [284, 105], [340, 104], [344, 106], [350, 112], [437, 106], [448, 101], [470, 99],
      [475, 96], [479.5, 88], [481, 79], [481, 51], [478, 41], [468, 34], [462, 27.5], [457, 25], [449, 30.5], [432, 42], [412, 52.5], [161, 50]]), WL, 0.0015), G.poly);
    P(g, rbox(WL + 0.0026, L(8.6), L(88), 0.0016), G.poly, 0, Yp(169.6), mid(197, 284));      // the lip round the bottom of the well
    // trigger guard: a thin bar from the magazine catch back to the grip
    P(g, profile('tec9Guard', pp([[279, 148.5], [355, 148.5], [360.5, 149.8], [364, 156.8], [279, 157]]), 0.0066, 0.0013), G.poly);
    P(g, profile('tec9Trig', pp([[320, 104], [326, 104], [327.5, 112], [327, 121], [324, 128], [318, 134], [309, 138.5], [300, 141.5], [296.5, 140.5], [298, 138],
      [307, 134], [314, 129.5], [319, 122], [320.5, 113]]), 0.0052, 0.0012), G.steel);
    // magazine catch paddle under the lip
    P(g, profile('tec9Catch', pp([[268, 168], [284, 168], [282, 179], [279.5, 186], [274.5, 188.5], [270.8, 185], [269.5, 176]]), 0.0098, 0.0014), G.dark);
    // ---- grip: raked, chequered panels, the round screw plate, the flared base ----
    P(g, profile('tec9Grip', pp([[346, 98], [347, 104], [350, 125], [353, 137], [357, 144], [362, 151], [365, 160], [372, 182], [381, 205], [390, 230], [396, 250],
      [397.5, 256], [401, 259.5], [452, 257.2], [478, 253.4], [483, 249.5], [484, 245], [480, 235], [472, 215], [462, 190], [452, 170], [442, 152], [434, 140],
      [430, 128], [432, 115], [437, 107], [442, 103], [442, 98]]), 0.031, 0.0035), G.poly);
    D(g, profile('tec9Base', pp([[395.6, 248], [484.6, 243.6], [484.6, 249.5], [479, 254.2], [452, 258.2], [401, 260.4], [397, 257]]), 0.0334, 0.0016), G.poly);
    P(g, profile('tec9Panel', pp([[389, 160], [442, 159], [449, 172], [454, 190], [459, 212], [465, 241.5], [402.5, 246.5], [401.5, 225], [399, 200], [394, 178]]), 0.0323, HI() ? 0.0008 : 0), G.grip);
    D(g, cylZ(L(11.5), L(11.5), 0.0318, 18), G.dark, 0, Yp(130), X(395), 0, Math.PI / 2, 0);
    D(g, cylZ(L(4), L(4), 0.0324, 10), G.steel, 0, Yp(130), X(395), 0, Math.PI / 2, 0);
    // ---- small parts on the frame: the screw boss at the front, pins, the slide plate, the seam line ----
    if (HI()) {
      P(g, rbox(WL + 0.0014, L(19), L(16.5), 0.0012), G.poly, 0, Yp(90), X(182));
      for (const [x, y, r] of [[181.5, 88, 3.6], [276, 82, 3], [326, 88.5, 3.4], [271, 120, 3.2]]) P(g, cylZ(L(r), L(r), WL + (x < 190 ? 0.0026 : 0.0012), 10), G.steel, 0, Yp(y), X(x), 0, Math.PI / 2, 0);
      P(g, sbox(WL + 0.0016, L(7.5), L(23)), G.dark, 0, Yp(88.2), X(301.5));
      P(g, sbox(WL + 0.0018, L(1.6), L(17)), G.steel, 0, Yp(88.2), X(301.5));
      for (const sd of [-1, 1]) P(g, sbox(0.0005, L(1.1), X(445) - X(166)), G.dark, sd * (WL / 2 + 0.0001), Yp(63.5), mid(166, 445));
    }
    // ---- cocking knob: a mushroom on a stem, on top of the tube; the left hand pulls it back along the slot ----
    chargingHandle(g, u, 0, Yp(24), X(242), L(72), h => {
      // one turned outline: the stem down into the tube, the flared skirt, the knurled side and the domed top
      P(h, cached('tec9knob', () => new THREE.LatheGeometry([[0, 6], [5.2, 6.6], [8.2, 9], [9.2, 12], [9.2, 17.6], [7, 19], [6.6, 32]]
        .map(([rr, y]) => new THREE.Vector2(L(rr), Yp(y) - Yp(24))).reverse(), HI() ? 16 : 8)), G.steel);
      D(h, band(L(9.35), L(1.2), 16), G.dark, 0, Yp(14.5) - Yp(24), 0, Math.PI / 2);
    });
    // ---- magazine: long and straight, a rib down the front, a channel down each side, the floor plate ----
    const m = magGroup(g, 0, Yp(166), X(234), 0);
    const mz = x => X(x) - X(234), my = y => Yp(y) - Yp(166);
    P(m, rbox(0.0236, L(248), L(52), 0.0022), G.blued, 0, my(274), mz(234));
    D(m, sbox(0.0146, L(226), L(4)), G.blued, 0, my(285), mz(208.5));
    if (HI()) for (const sd of [-1, 1]) {
      for (const x of [226, 243]) P(m, sbox(0.0006, L(188), L(1.3)), G.dark, sd * 0.0119, my(286), mz(x));
      for (const y of [192, 380]) P(m, sbox(0.0006, L(1.3), L(17)), G.dark, sd * 0.0119, my(y), mz(234.5));
    }
    P(m, rbox(0.0272, L(7.5), L(57), 0.0022), G.dark, 0, my(395.5), mz(234));
    topRound(m, 0.026, 0.0045, 0, my(151) - 0.002);
    u.mag = m;
    u.kind = 'pistol';
    u.grip = V(0, Yp(180), X(412)); u.gripTilt = 0.32;
    u.fore = V(0, Yp(208), X(234)); u.foreKind = 'vgrip';
    u.muzzleAt = V(0, by, X(2.5));
    u.gripH = L(159);
  },
  mac10(g, u) {
    // MAC-10, drawn from the owner's four reference pictures (Dec 2026; the shape only, no skins, logos or markings): every
    // outline is traced in the plain side picture's pixels (left side, muzzle to the left) and turned into model units by
    // X() / Yp(), like the other remodelled guns; the other pictures settled the details. The boxy receiver: its upper half
    // a little narrower than the lower, the two long raised ribs down the upper half, the raised rear plate with its sloped
    // front edge and the small rear sight; the front sight between its two holed ears, the ribbed cocking knob on top in
    // its slot, the round barrel nut and the selector paddle on the left side; the threaded barrel stub and its nut; the
    // wire trigger guard and the curved trigger; the grip (the magazine shows through a window in its side) with the long
    // box magazine through it; the folded wire stock (two rods over the top, bent down behind the receiver to the hinged
    // butt plate) and the sling: a bracket under the front, a ring, a buckle and the strap hanging down (the left hand
    // holds it). Skin slots as before: blued = body (receiver, rear plate, rear sight), dark = detail (grip, sights, small
    // dark parts), steel = metal (barrel, knob, guard, trigger, stock), poly = mag, olive = furniture (the strap). Small
    // bits are detail-only (D), so Low stays light. The bore stays where it was (y 0.02), the grip where it was (z -0.008).
    u.kind = 'smg';
    const S = 0.00062, by = 0.02;                                                    // model units per photo pixel; bore height
    const X = x => (x - 283) * S, Yp = y => by - (y - 72.5) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const mid = (x0, x1) => (X(x0) + X(x1)) / 2;
    const side = (fn) => { for (const sx of [-1, 1]) fn(sx); };
    const knobX = (parent, m, x, y, z, r, len, seg = 12) => P(parent, cylZ(r, r, len, seg), m, x, y, z, 0, Math.PI / 2, 0);   // round part sticking out sideways
    const tube = (m, x0, x1, y, r, seg = 18) => P(g, cylZ(r, r, Math.abs(X(x1) - X(x0)), seg), m, 0, Yp(y), mid(x0, x1));
    const WU = 0.041, WL = 0.044;                                                    // receiver width: upper half, lower half
    // ---- receiver ----
    P(g, profile('m10rcvU', pp([[66, 30], [67.5, 28], [396, 28], [396, 77], [66, 77]]), WU, 0.0035), G.blued);
    P(g, profile('m10rcvL', pp([[66, 76], [397, 76], [397, 117], [394, 121.5], [387, 125.5], [354, 126], [352, 129.5], [346, 130.5], [341, 129], [339, 126], [72, 126], [67.5, 123.5], [66, 119]]), WL, 0.004), G.blued);
    // the raised rear plate (sloped front edge) over the back of the upper half, and the small rear sight on it
    P(g, profile('m10rear', pp([[304, 77], [353, 26], [356, 24.5], [393, 24.5], [397, 28], [397, 77]]), WL - 0.001, 0.0035), G.blued);
    P(g, profile('m10rsight', pp([[377, 26], [381, 17], [383, 15.5], [387, 15.5], [389, 17], [391, 26]]), 0.012, 0.0015), G.blued);
    D(g, cylX(L(2), 0.0122, 10), G.rubber, 0, Yp(20), X(385));                     // its peep hole
    // the two long raised ribs down the upper half, rounded ends
    if (HI()) side(sx => {
      for (const [y, x0, x1, h] of [[48, 99, 304, 11.5], [64.5, 99, 306, 10.5]]) {
        P(g, rbox(0.004, L(h), X(x1) - X(x0), L(h) / 2 - 0.0002), G.blued, sx * (WU / 2), Yp(y), mid(x0, x1));
      }
    });
    else side(sx => P(g, sbox(0.003, L(28), X(306) - X(99)), G.blued, sx * (WU / 2), Yp(56), mid(99, 306)));
    // the cocking slot on top and the ribbed cocking knob in it (racked by the left hand on a reload)
    D(g, sbox(0.0065, 0.0008, X(262) - X(150)), G.rubber, 0, Yp(28) + 0.0002, mid(150, 262));
    chargingHandle(g, u, 0, Yp(28), X(215.5), 0.05, h => {
      P(h, cylY(L(5), L(5), L(4), 12), G.steel, 0, L(2), 0);                        // stem
      P(h, cylY(L(11.8), L(11.8), L(12), HI() ? 24 : 10), G.steel, 0, L(9), 0);  // knob
      D(h, cylY(L(10.6), L(10.6), 0.0008, 20), G.blued, 0, L(15.2), 0);              // its top face
      if (HI()) for (let i = 0; i < 18; i++) {                                     // grip ribs round it
        const a = i * Math.PI * 2 / 18;
        P(h, sbox(0.0013, L(10), 0.0011), G.steel, Math.cos(a) * L(11.9), L(9), Math.sin(a) * L(11.9), 0, -a, 0);
      }
    });
    u.charge.y += 0.012;
    // front sight: the post between two ears, each with a round hole
    const ear = pp([[68, 29], [69, 19], [72, 13], [77, 10], [84, 10.5], [89, 14], [93, 20], [96.5, 29]]);
    const earHole = pp(Array.from({ length: 10 }, (_, i) => [79.5 + 3.6 * Math.cos(-i * Math.PI / 5), 18.5 + 3.6 * Math.sin(-i * Math.PI / 5)]));
    side(sx => P(g, profile('m10ear', ear, 0.0032, 0.0008, HI() ? [earHole] : null), G.dark, sx * 0.0112, 0, 0));
    D(g, rbox(0.0035, L(14), L(5), 0.001), G.dark, 0, Yp(22), X(82));
    D(g, rbox(0.026, L(3), L(28), 0.001), G.dark, 0, Yp(28.5), mid(68, 96.5));     // the ears' base
    // left side: the round barrel nut at the front, the selector paddle, pins
    D(g, cylZ(L(11), L(11), 0.004, 20), G.dark, -WL / 2 - 0.0006, Yp(99), X(79), 0, Math.PI / 2, 0);
    D(g, cylZ(L(7.5), L(7.5), 0.0042, 16), G.rubber, -WL / 2 - 0.0008, Yp(99), X(79), 0, Math.PI / 2, 0);
    D(g, cylZ(L(3.2), L(3.2), 0.0046, 10), G.steel, -WL / 2 - 0.0008, Yp(99), X(79), 0, Math.PI / 2, 0);
    P(g, profile('m10sel', pp([[116, 92], [118, 88.5], [122, 87.5], [136, 87.5], [140, 85.5], [146, 84.8], [152, 86.5], [155, 91], [155, 97], [152, 101.5], [146, 103.2], [140, 102.5], [136, 100.5], [122, 100.5], [118, 99.5], [116, 96]]), 0.004, 0.0012), G.steel, -WL / 2 - 0.0016, 0, 0);
    if (HI()) side(sx => {
      for (const [x, y, r] of [[80, 53, 3], [206, 95, 4.5], [360, 89, 3.4]]) knobX(g, G.dark, sx * (WL / 2 - 0.0006), Yp(y), X(x), L(r), 0.0024, 10);
    });
    // ---- barrel stub: the threaded part with its rings, the plain tube in front, the open bore ----
    tube(G.steel, 2, 44, 72.5, L(12.6), 18);
    tube(G.steel, 43, 66, 72.5, L(13.6), 18);
    if (HI()) for (const x of [45.5, 50, 54.5, 59]) tube(G.steel, x - 1.5, x + 1.5, 72.5, L(15.6), 18);
    else tube(G.steel, 44, 60.5, 72.5, L(15), 10);
    tube(G.steel, 61, 66.5, 72.5, L(14.6), 18);
    P(g, cylZ(L(6), L(6), 0.0016, 12), G.rubber, 0, by, X(2) + 0.0006);             // bore
    // ---- trigger guard (a bent bar), the curved trigger ----
    P(g, profile('m10guard', pp([[153, 123], [153.5, 148], [157, 157], [164, 163.5], [173, 167], [215, 167], [222, 164.5], [226.5, 158], [228.5, 150], [228.5, 123],
      [224, 123], [223.5, 150], [221.5, 156], [218, 160.5], [214, 162], [174, 162], [166, 159.5], [161, 154.5], [158.5, 147], [158, 123]]), 0.0065, 0.0016), G.steel);
    P(g, profile('m10trig', pp([[197, 123], [212.5, 123], [210, 132], [206, 141], [202, 149], [198.5, 156.5], [196, 156], [197.5, 147], [198.5, 135]]), 0.0055, 0.0012), G.steel);
    // ---- grip: the front part round the magazine (with a window that shows it), the shaped back ----
    P(g, profile('m10grip', pp([[228, 125], [320, 125], [316, 127], [309, 129.5], [305, 133], [302, 138], [299.5, 145], [298, 153], [298.5, 160], [300.5, 167], [303, 174],
      [305.5, 181], [308, 188], [310.5, 195], [312.5, 203], [314, 212], [314.6, 222], [314.6, 250], [312.5, 253.5], [231, 253.5], [228, 251]]), 0.036, 0.004,
      [pp([[256, 203], [280, 203], [280, 248], [256, 248]])]), G.dark);
    D(g, sbox(0.0368, L(128), 0.0009), G.rubber, 0, Yp(189), X(291));             // the seam between the front and the back
    // ---- magazine: long box down through the grip, a floor plate at the bottom ----
    const m = magGroup(g, 0, Yp(124), X(259), 0);
    P(m, rbox(0.025, L(282), L(55), 0.003), G.poly, 0, -L(141), 0);
    P(m, rbox(0.0265, L(5), L(56.5), 0.0018), G.poly, 0, -L(282.5), 0);              // floor plate
    D(m, rbox(0.0262, L(45), L(24), 0.0015), G.poly, 0, -L(101.5), L(9));            // the raised panel the grip window shows
    topRound(m, L(46), 0.0055, 0, -0.003);
    u.mag = m;
    // ---- folded wire stock: two rods over the top, bent down behind the receiver to the hinged butt plate ----
    const rodPts = !HI() ? [[288, 27], [392, 7], [418, 10], [423, 23], [423, 97]] : [[288, 27], [300, 20.5], [330, 16.5], [360, 13], [392, 7], [405, 6], [414.5, 8.5], [420.5, 14], [423, 23], [423, 97]];
    const rodR = L(3.6);
    side(sx => {
      for (let i = 0; i < rodPts.length - 1; i++) {
        const [x0, y0] = rodPts[i], [x1, y1] = rodPts[i + 1], dz = X(x1) - X(x0), dy = Yp(y1) - Yp(y0), len = Math.hypot(dz, dy);
        P(g, cylZ(rodR, rodR, len + rodR * 0.9, 10), G.steel, sx * 0.0145, (Yp(y0) + Yp(y1)) / 2, (X(x0) + X(x1)) / 2, Math.atan2(dy, -dz), 0, 0);
      }
    });
    D(g, rbox(0.033, L(6), L(9), 0.0015), G.steel, 0, Yp(27.5), X(289));           // the rods' front clip
    // butt plate hanging behind the receiver on its hinge, a pivot screw each side
    const butt = pp([[397, 97], [428, 95.5], [431, 104], [434, 124], [437.5, 137], [437, 145], [433, 152], [425, 156.5], [393, 157.5], [390.5, 152], [391, 126], [396, 121]]);
    if (HI()) {
      side(sx => P(g, profile('m10buttS', butt, 0.0045, 0.0012), G.steel, sx * 0.0168, 0, 0));
      P(g, profile('m10buttB', pp([[421, 97], [428, 95.5], [431, 104], [434, 124], [437.5, 137], [437, 145], [433, 152], [425, 156.5], [419, 157], [425, 145], [424, 124]]), 0.03, 0.0015), G.steel);
      P(g, profile('m10buttT', pp([[396, 121], [397, 97], [424, 96.5], [423, 104], [402, 106], [401, 121]]), 0.03, 0.0015), G.steel);
    } else P(g, profile('m10butt', butt, 0.038, 0), G.steel);
    D(g, cylX(L(5), 0.0405, 14), G.steel, 0, Yp(140.5), X(424.5));
    D(g, cylX(L(4.5), 0.0395, 12), G.steel, 0, Yp(103), X(421));                 // hinge pin
    // ---- sling: bracket under the front of the receiver and a ring (fixed), then the strap as a short chain of
    // segments hanging from the ring (each its own group, so anim.js can swing them: they lag, sway and settle).
    // Segment 1: a swivel link and bar, the strap looped round the bar, the buckle and the top of the doubled strap;
    // the next segments carry the rest of the strap, the last one its folded end. High: 3 segments, Low: 2. ----
    P(g, profile('m10slb', pp([[66, 109], [61, 112], [57.5, 117], [57, 127], [58.5, 136], [60, 146.5], [67, 147], [68.5, 135], [68.5, 124]]), 0.012, 0.0015,
      HI() ? [pp([[61.5, 136], [65, 136], [64.8, 143.5], [62, 143.5]])] : null), G.steel);
    P(g, new THREE.TorusGeometry(L(5.5), L(1.5), HI() ? 6 : 4, HI() ? 14 : 8), G.steel, 0, Yp(150.5), X(66), 0, Math.PI / 2, 0);
    const SW = 0.021;                                                                // strap width (across the gun)
    const cuts = HI() ? [150.5, 203, 256, 308] : [150.5, 229, 308];                 // where the segments meet (photo y)
    const segs = [];
    let parent = g;
    for (let i = 0; i < cuts.length - 1; i++) {
      const sg = new THREE.Group();
      if (i === 0) sg.position.set(0, Yp(150.5), X(66)); else sg.position.set(0, -L(cuts[i] - cuts[i - 1]), 0);
      parent.add(sg); segs.push(sg); parent = sg;
    }
    const at = (i, geo, m, x, y, rx = 0, ry = 0, rz = 0) => P(segs[i], geo, m, 0, -L(y - cuts[i]), X(x) - X(66), rx, ry, rz);
    const strap = (i, y0, y1) => {                                                   // the doubled strap, a little long so joints stay closed
      for (const x of [67, 70]) at(i, rbox(SW, L(y1 - y0) + 0.002, L(2.6), 0.0008), G.olive, x, (y0 + y1) / 2);
    };
    // the swivel: a link down from the ring and a bar across it that the strap wraps round
    at(0, rbox(0.0035, L(9), L(3), 0.001), G.steel, 66, 157.5);
    at(0, cylX(L(2), SW + 0.004, 10), G.steel, 66.5, 163);
    D(segs[0], cylX(L(2.8), 0.0028, 10), G.steel, SW / 2 + 0.0026, -L(163 - 150.5), X(66.5) - X(66), 0, 0, 0);   // bar end caps
    D(segs[0], cylX(L(2.8), 0.0028, 10), G.steel, -SW / 2 - 0.0026, -L(163 - 150.5), X(66.5) - X(66), 0, 0, 0);
    if (HI()) at(0, new THREE.TorusGeometry(L(4.6), L(1.6), 5, 12, Math.PI), G.olive, 68.5, 163, 0, Math.PI / 2, 0);   // the strap round the bar
    else at(0, rbox(SW, L(9), L(9), 0.0015), G.olive, 68.5, 164);
    // the buckle: a flat frame with a centre bar, the strap going through it
    if (HI()) {
      for (const [x, y, w, h, d] of [[68.5, 172.5, SW + 0.004, L(2), L(9)], [68.5, 185.5, SW + 0.004, L(2), L(9)], [68.5, 179, SW + 0.004, L(1.6), L(9)]]) at(0, rbox(w, h, d, 0.0006), G.steel, x, y);
      for (const sx of [-1, 1]) P(segs[0], rbox(L(2), L(15), L(9), 0.0006), G.steel, sx * (SW / 2 + 0.0012), -L(179 - 150.5), X(68.5) - X(66));
      at(0, rbox(SW - 0.002, L(2.2), L(3.2), 0.0005), G.dark, 68.5, 194);         // a stitched keeper below it
    } else at(0, rbox(SW + 0.004, L(15), L(8), 0.001), G.steel, 68.5, 179);
    strap(0, 167, cuts[1]);
    for (let i = 1; i < segs.length; i++) strap(i, cuts[i], cuts[i + 1] - (i === segs.length - 1 ? 3 : 0));
    const last = segs.length - 1;
    at(last, new THREE.TorusGeometry(L(1.6), L(1.3), 4, HI() ? 8 : 4, Math.PI), G.olive, 68.5, 305, 0, Math.PI / 2, Math.PI);   // the fold at the bottom
    if (HI()) for (const y of [cuts[last] + 14, 292]) at(last, rbox(SW - 0.003, L(1.2), L(6.4), 0.0003), G.dark, 68.5, y);   // stitching
    u.sling = segs[0]; u.slingSegs = segs;
    u.slingLen = segs.map((s, i) => L(cuts[i + 1] - cuts[i]));
    // ---- where the hands go ----
    u.grip = V(0, Yp(197), X(268)); u.gripTilt = 0.05;
    u.fore = V(-0.012, Yp(197) - 0.012, X(268) - 0.005); u.foreKind = 'cup';   // the left hand cups the right (like a pistol), the strap swings free in front
    u.muzzleAt = V(0, by, X(2) - 0.002);
  },
  mp9(g, u) {
    // MP9, drawn from the owner's two MP9 reference pictures (Dec 2026; the shape only, no markings): every outline is
    // traced in the side picture's pixels and turned into model units by X() / Yp() (true size: about 52 cm with the
    // stock out), like the other remodelled guns. Boxy polymer receiver with the long grooves down its front half, the
    // low top rail with a small front sight and the rear sight ears, the T-shaped charging handle at the back (racked by
    // the left hand), the round muzzle cap, the thin lever under it, the angled front grip with its ribs, the slanted
    // trigger guard, the pistol grip (ribbed front and back strips) with the long straight magazine inside it, and the
    // folding stock: two thin arms from the hinge block back to the L-shaped skeleton butt with its pocket and ribbed
    // back. Skin slots: poly = body (receiver, hinge block), polyLight = furniture (both grips, the butt), dark = detail
    // (rail, sights, guard, lever, small controls), blued / steel = metal (muzzle cap, stock arms, trigger), rubber = the
    // butt's ribs, the magazine group = mag. Small bits are detail-only (D), so Low stays light. The bore stays where it
    // was (y 0.018) and the right hand's grip point at z 0, so the gun sits on screen as before.
    const S = 0.00154;                                                                 // model units per photo pixel
    const X = x => (x - 177) * S, Yp = y => 0.018 - (y - 217.5) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const by = Yp(217.5), W = 0.042;                                                   // bore height, receiver width
    const side = (fn) => { for (const sx of [-1, 1]) fn(sx); };
    const knob = (parent, m, x, y, z, r, len, seg = 12) => P(parent, cylZ(r, r, len, seg), m, x, y, z, 0, Math.PI / 2, 0);
    // a band across a slanted part: from its front edge f(y) to its back edge b(y), h pixels tall (both edges as lines)
    const lineAt = (a, c, y) => a[0] + (c[0] - a[0]) * (y - a[1]) / (c[1] - a[1]);
    // a rib round a grip at height y (h pixels tall), from inF pixels behind its front edge to inB in front of its back edge
    const rib = (f0, f1, b0, b1, y, h, t, r, m, inF = -0.5, inB = -0.5) => {
      const zf = X(lineAt(f0, f1, y + h / 2) + inF), zb = X(lineAt(b0, b1, y + h / 2) - inB);
      return P(g, slab(t, zb - zf, r, L(h)), m, 0, Yp(y + h / 2), (zf + zb) / 2);
    };
    // receiver: square front under the muzzle cap, flat top, square back, the bottom running over the grips
    P(g, profile('mp9brcv', pp([[79, 208], [80.5, 204], [82, 201], [84, 199.5], [234, 199.5], [235.5, 201.5], [235.5, 233.5], [233, 236.5], [157, 236.5], [126, 236.5],
      [121, 240.5], [107, 240.5], [104, 237.5], [80, 237], [76.5, 234.5], [76.5, 228.5], [79, 226]]), W, 0.004), G.poly);
    if (HI()) {
      // long grooves down the front half of both sides, the seam above the lower edge
      for (let i = 0; i < 8; i++) P(g, sbox(W + 0.0016, L(1.3), L(62)), G.poly, 0, Yp(205.5 + i * 2.85), X(114));
      P(g, sbox(W + 0.001, L(0.9), L(152)), G.dark, 0, Yp(231.5), X(158));
      side(sx => {
        P(g, rbox(0.003, L(12), L(4), 0.001), G.dark, (W / 2 + 0.0002) * sx, Yp(222), X(121.5));                // bolt catch slot
        P(g, rbox(0.005, L(13), L(17), 0.0015), G.poly, (W / 2 + 0.0012) * sx, Yp(218), X(151.5));               // safety block
        knob(g, G.dark, (W / 2 + 0.0035) * sx, Yp(218), X(149), L(3.2), 0.002, 12);                              // its button
        knob(g, G.dark, (W / 2 + 0.0004) * sx, Yp(226.5), X(102), L(2.6), 0.0016, 10);                           // front grip pin
        knob(g, G.dark, (W / 2 + 0.0004) * sx, Yp(228), X(205), L(2.6), 0.0016, 10);                             // rear pin
      });
      P(g, rbox(0.002, L(9), L(26), 0.001), G.dark, 0.0212, Yp(209), X(172));                                     // ejection port (right)
    }
    // top rail: low base and its cross teeth, the small front sight at its front
    P(g, rbox(0.021, L(2.4), X(206) - X(91), 0.001), G.dark, 0, Yp(198.6), (X(91) + X(206)) / 2);
    if (HI()) for (let i = 0; i < 18; i++) P(g, sbox(0.023, L(2.6), L(3.4)), G.dark, 0, Yp(197.2), X(97.5 + i * 6.05));
    else P(g, sbox(0.022, L(2.4), X(205) - X(96)), G.dark, 0, Yp(196.8), (X(96) + X(205)) / 2);
    P(g, profile('mp9bfs', pp([[83, 200], [86, 196.5], [89, 195], [92, 196.5], [94, 200]]), 0.016, 0.001), G.dark);
    // rear sight: the two ears and the aperture between them
    for (const sx of HI() ? [-1, 1] : [0]) P(g, profile('mp9brs', pp([[205, 200], [208, 195], [211.5, 191], [213.5, 191.5], [215, 196], [216, 200]]), HI() ? 0.0045 : 0.02, 0.0008), G.dark, 0.0085 * sx, 0, 0);
    D(g, cylZ(L(2.4), L(2.4), 0.012, 10), G.dark, 0, Yp(195), X(212), 0, Math.PI / 2, 0);
    // charging handle at the back: the wings either side of the rear sight, its stem in the top (moves back when racking)
    chargingHandle(g, u, 0, Yp(201.5), X(227), 0.035, h => {
      P(h, rbox(W + (HI() ? 0.002 : 0.01), L(9), L(19), 0.002), G.dark, 0, 0, 0);
      D(h, rbox(0.012, L(5), L(10), 0.0015), G.dark, 0, L(3.5), L(2));
      if (HI()) side(sx => {
        knob(h, G.dark, (W / 2 + 0.0035) * sx, 0, L(3), L(4.2), 0.007, 14);                                       // round knob
        knob(h, G.dark, (W / 2 + 0.007) * sx, 0, L(3), L(3.2), 0.0012, 14);                                       // its rim
      });
    });
    // muzzle cap: ribbed front, a collar, the neck into the receiver, the open bore
    P(g, cylZ(L(7.2), L(7.2), X(76) - X(53), 18), G.blued, 0, by, (X(53) + X(76)) / 2);
    D(g, cylZ(L(8.3), L(8.3), L(3), 18), G.blued, 0, by, X(64.5));
    if (HI()) {
      for (const x of [55.5, 58.5, 61.5]) P(g, cylZ(L(7.6), L(7.6), L(1.2), 18), G.blued, 0, by, X(x));
      P(g, cylZ(L(4.3), L(4.3), 0.0016, 12), G.rubber, 0, by, X(53) - 0.0007);
      P(g, cylZ(L(5.8), L(5.8), X(80) - X(75), 14), G.blued, 0, by, (X(75) + X(80)) / 2);
    }
    // thin lever under the muzzle, slanting down and forward
    P(g, profile('mp9blever', pp([[74, 226], [77.5, 227], [70, 247.5], [66.5, 246.5]]), 0.006, 0.0012), G.dark);
    // front grip: a neck under the receiver, angled forward at the bottom, ribbed round its top half, a flared end
    const F0 = [86.3, 244], F1 = [79.8, 293], B0 = [106, 240], B1 = [101.5, 296];
    P(g, profile('mp9bvg', pp(HI() ? [[87.5, 236], [105, 236], [106, 240], [104.5, 262], [102.5, 285], [102.3, 295], [100, 297.5], [83.5, 296.5], [79.5, 293.5],
      [80, 285], [83.2, 262], [86.3, 244]] : [[87.5, 236], [105, 236], [102.3, 296], [100, 297.5], [83.5, 296.5], [79.5, 293.5]]), 0.03, 0.007), G.polyLight);
    if (HI()) {
      for (let i = 0; i < 9; i++) rib(F0, F1, B0, B1, 248 + i * 3.1, 1.5, 0.0316, 0.0078, G.polyLight, -0.25, -0.25);
      rib(F0, F1, B0, B1, 288.5, 5.5, 0.0326, 0.008, G.polyLight, -0.7, -0.7);                                    // flared end
    }
    // trigger guard: the wide slanted front, the thin loop under the trigger, up into the front of the grip
    P(g, profile('mp9bguard', pp([[113, 236], [116, 240], [120, 241.5], [125, 247], [130, 252.6], [133, 253.9], [151.5, 253.9], [154.5, 252], [156.8, 247], [157, 233]]), 0.01, 0.0015,
      [pp([[127, 234], [126.3, 240], [128, 246], [131, 250], [152, 250], [154, 247.5], [154.3, 234]])]), G.dark);
    P(g, profile('mp9btrig', pp([[140, 234], [145.5, 234], [146.2, 240], [145.6, 246], [143.6, 248.6], [141.5, 246.6], [142.4, 241], [141, 237]]), 0.006, 0.0012), G.steel);
    // pistol grip: straight back, the front swelling under the guard; ribs across its front and back strips
    const G0 = [158.8, 256], G1 = [164, 297], H0 = [193.5, 260], H1 = [197, 296];
    P(g, profile('mp9bgrip', pp(HI() ? [[153, 235.5], [190, 235.5], [191.5, 250], [193.5, 260], [195, 270], [196, 280], [196.6, 290], [197, 296], [195.5, 298.2], [166, 298.2],
      [164, 297], [163.8, 286], [163, 275], [160.8, 265], [158.8, 256], [157, 248], [155.5, 240]] : [[153, 235.5], [190, 235.5], [197, 296], [195.5, 298.2], [166, 298.2], [164, 297], [160.8, 265], [155.5, 240]]), 0.032, 0.006), G.polyLight);
    if (HI()) for (let i = 0; i < 8; i++) {
      const y = 265 + i * 3.6;
      rib(G0, G1, H0, H1, y, 1.7, 0.0336, 0.0072, G.polyLight, -0.25, lineAt(H0, H1, y) - lineAt(G0, G1, y) - 8);
      rib(G0, G1, H0, H1, y, 1.7, 0.0336, 0.0072, G.polyLight, lineAt(H0, H1, y) - lineAt(G0, G1, y) - 8, -0.25);
    }
    // stock hinge on the back of the receiver
    P(g, profile('mp9bhinge', pp([[234, 216], [248.5, 216], [250.5, 218.5], [250.5, 231], [246, 234], [241, 236.2], [234, 236.4]]), 0.038, 0.003), G.poly);
    if (HI()) knob(g, G.dark, 0, Yp(225), X(243), L(3), 0.0395, 12);                                           // hinge pin
    // folding stock: two thin flat arms, the L-shaped butt (top block, then the slanted plate with its pocket), ribbed back
    for (const y of [222.6, 227.6]) P(g, rbox(0.0085, L(5), X(347) - X(248), 0.0012), G.blued, 0, Yp(y), (X(248) + X(347)) / 2);
    D(g, sbox(0.0089, L(0.7), X(342) - X(252)), G.rubber, 0, Yp(225.1), (X(252) + X(342)) / 2);
    const butt = [[341, 220], [343, 219.5], [388, 219.5], [391, 220.8], [392.5, 224], [392.5, 290], [391.3, 292.3], [389, 293.6], [384, 293.6], [382, 292],
      [380.2, 282], [378.5, 270], [377, 260], [375.8, 250], [374.8, 244], [372.5, 239.5], [369.5, 236], [366, 233], [362, 231.3], [345, 230.6], [341, 229]];
    const pocket = [[381.5, 246], [389.6, 241.5], [389.8, 284], [387.5, 288], [385.2, 286], [383.6, 266]];
    P(g, profile('mp9bbutt', pp(butt), HI() ? 0.02 : 0.026, 0.003), G.polyLight);
    if (HI()) P(g, profile('mp9bbuttrim', pp(butt), 0.026, 0.003, [pp(pocket)]), G.polyLight);
    if (HI()) for (let i = 0; i < 9; i++) P(g, sbox(0.021, L(1.7), L(1.6)), G.rubber, 0, Yp(254 + i * 4.3), X(392.6));
    // magazine: straight, a pivot at the top of the grip; its floor plate and witness marks
    const m = magGroup(g, 0, Yp(240), X(177.5), 0);
    const mq = a => a.map(([x, y]) => [X(x) - X(177.5), Yp(y) - Yp(240)]);
    P(m, profile('mp9bmag', mq([[165.2, 240], [189, 240], [189, 347], [165.2, 347]]), 0.0225, 0.002), G.dark);
    P(m, profile('mp9bmagfp', mq([[164.4, 346], [189.6, 346], [189.6, 350.5], [187.5, 351.5], [166, 351.5], [164.4, 350]]), 0.026, 0.0015), G.dark);
    if (HI()) {
      for (const y of [304, 312, 320, 328, 336]) P(m, sbox(0.0232, L(1.2), L(5)), G.dark, 0, Yp(y) - Yp(240), X(174.5) - X(177.5));
      P(m, sbox(0.0232, L(38), L(1)), G.dark, 0, Yp(321) - Yp(240), X(172) - X(177.5));
    }
    topRound(m, 0.03, 0.0042, 0.0, -0.003);
    u.mag = m;
    u.kind = 'smg';
    u.grip = V(0, Yp(266), X(177)); u.gripTilt = 0.12;
    u.fore = V(0, Yp(262), X(93)); u.foreKind = 'vgrip';
    u.charge.z += 0.004;
    u.muzzleAt = V(0, by, X(52));
  },
  // MAG-7: traced from a side view of the real compact shotgun (gun pointing left, 1 px = 1 mm). Long squared receiver with
  // slots down its sides, a short barrel in a slotted shroud, a pump forend with a hooked rear grip under the front, the
  // magazine going up through the pistol grip, a loop trigger guard, and the folded stock's top plate and wire butt at the back.
  mag7(g, u) {
    u.kind = 'shotgun';
    const S = 0.001, X = x => 0.012 + (x - 442) * S, Y = y => 0.03 - (y - 97) * S, L = px => px * S;
    const pp = pts => pts.map(([x, y]) => [X(x), Y(y)]);
    const zc = (a, b) => (X(a) + X(b)) / 2, by = Y(97);
    const R = G.grey, W = 0.044;                                      // dark gunmetal receiver
    const slot = (x0, x1, y, h, n = 3) => {                           // a rounded slot outline (for a cut-out)
      const r = h / 2, out = [];
      for (let i = 0; i <= n; i++) { const a = Math.PI / 2 + (i / n) * Math.PI; out.push([x0 + r + Math.cos(a) * r, y - Math.sin(a) * r]); }
      for (let i = 0; i <= n; i++) { const a = -Math.PI / 2 + (i / n) * Math.PI; out.push([x1 - r + Math.cos(a) * r, y - Math.sin(a) * r]); }
      return pp(out);
    };
    // side slots, cut right through the receiver wall: [x0, x1, y, height]; the first one is open to the far side
    const slots = [[156, 204, 84.5, 6], [146, 218, 95, 5], [243, 287, 84.5, 4.5], [312, 356, 84.5, 4.5], [380, 440, 84.5, 4.5],
      [380, 457, 99, 4], [490, 542, 94, 4.5], [505, 542, 105, 4.5]];
    // receiver: squared body, flat on top, the back end cut off at an angle underneath
    P(g, profile('m7Rcv2', pp([[122, 72], [128, 70], [556, 70], [561, 72], [563, 76], [560, 124], [556, 129], [470, 150], [460, 150], [395, 150],
      [340, 150], [262, 148], [253, 104], [122, 104]]), W, 0.0015, HI() ? slots.map(s => slot(...s)) : null), R);
    // inside the receiver behind the slots, so they read as real cut-outs with depth (the front slot stays open)
    D(g, sbox(W - 0.009, Y(78) - Y(110), X(548) - X(212)), G.dark, 0, (Y(78) + Y(110)) / 2, zc(212, 548));
    D(g, sbox(W - 0.009, L(8), X(222) - X(142)), G.dark, 0, Y(95), zc(142, 222));
    // front sight: an angled block with a sloped back, its blade in a notch on top
    P(g, profile('m7FSight', pp([[125, 72], [128, 64], [132, 61], [149, 61], [153, 63], [163, 71], [171, 72]]), 0.024, 0.0015), R);
    D(g, sbox(0.004, L(4), L(9)), G.dark, 0, Y(60), X(140));
    // cocking pin and its round head at the front of the receiver
    for (const k of [-1, 1]) D(g, cylX(L(5), 0.003, 14), G.chrome, k * (W / 2 + 0.0012), Y(92), X(138));
    // rear sight: a long low ramp rising to a flat-topped fin, with a window through it
    P(g, profile('m7RSight', pp([[450, 72], [478, 66], [503, 57], [511, 52], [554, 52], [556, 54], [556, 72]]), 0.016, 0.0012,
      HI() ? [pp([[506, 66], [513, 59.5], [546, 59.5], [546, 66]])] : null), R);
    D(g, sbox(0.017, L(2), L(5)), G.dark, 0, Y(52), X(540));                                  // notch
    // sling loop: a small wire ring on a swivel at the very back, leaning back at the top
    D(g, rbox(0.012, L(10), L(5), 0.0015), G.blued, 0, Y(106), X(563));
    {
      const pts = []; for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; pts.push(new THREE.Vector3(0, Math.sin(a) * L(18), Math.cos(a) * L(5.5))); }
      const ring = cached('m7ring', () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), HI() ? 32 : 12, L(1.8), HI() ? 6 : 4, true));
      P(g, ring, G.chrome, 0, Y(108), X(569), 0.3, 0, 0);
    }
    if (HI()) {
      for (const [x, y] of [[336, 131], [406, 127], [436, 131], [300, 108]]) for (const k of [-1, 1]) P(g, cylX(L(3.2), 0.002), G.blued, k * (W / 2 + 0.0008), Y(y), X(x));   // pins and screws
      P(g, cylX(L(6), 0.003), G.dark, -(W / 2 + 0.0012), Y(114), X(430));                     // safety on the left
      P(g, rbox(0.002, L(4), L(10), 0.0006), G.dark, -(W / 2 + 0.0022), Y(110), X(436));
    }
    // barrel: muzzle, a ringed section, then the slotted shroud going into the receiver
    P(g, cylZ(L(10.5), L(10.5), X(42) - X(12), 16), G.blued, 0, by, zc(12, 42));
    D(g, cylZ(L(6), L(6), 0.001, 12), G.rubber, 0, by, X(11.6));                            // the bore
    P(g, cylZ(L(10), L(10), X(64) - X(42), 16), G.blued, 0, by, zc(42, 64));
    if (HI()) for (let i = 0; i < 3; i++) P(g, cylZ(L(11), L(11), L(1.5), 16), G.dark, 0, by, X(47 + i * 6));
    P(g, cylZ(L(14.5), L(14.5), X(124) - X(62), 16), G.steel, 0, by, zc(62, 124));
    if (HI()) for (let i = 0; i < 8; i++) {                                                  // shroud slots all round
      const a = (i / 8) * Math.PI * 2, r = L(14.7);
      P(g, sbox(0.002, 0.002, X(116) - X(72)), G.dark, Math.cos(a) * r, by + Math.sin(a) * r, zc(72, 116), 0, 0, a);
    }
    // pump forend under the barrel: a deep block, straight along the bottom, then curving down into the hook at its back
    const pz = X(190), pr = pts => pts.map(([x, y]) => [X(x) - pz, Y(y)]);
    const pump = new THREE.Group(); pump.position.set(0, 0, pz); g.add(pump);
    P(pump, profile('m7Pump2', pr([[124, 104], [124, 141], [168, 141], [184, 142], [196, 145], [206, 150], [214, 156], [220, 163], [226, 170],
      [232, 173], [253, 174], [259, 171], [260, 128], [257, 108], [254, 104]]), 0.05, 0.003), G.poly);
    if (HI()) for (const k of [-1, 1]) {
      P(pump, rbox(0.0012, L(1.6), L(88), 0.0004), G.polyLight, k * 0.0251, Y(122), zc(142, 224) - pz, 0.11, 0, 0);   // the facet along each side
      P(pump, rbox(0.002, L(13), L(12), 0.001), R, k * 0.0251, Y(127), X(133) - pz);                                        // small plate at the front
    }
    u.pump = pump; u.stroke = 0.055;
    // trigger guard: a rounded loop, and the thin curved trigger inside it
    const oval = (cx, cy, rx, ry, n = 14) => { const o = []; for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; o.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); } return pp(o); };
    P(g, profile('m7Guard2', pp([[326, 146], [327, 166], [330, 175], [337, 181], [347, 184], [362, 184], [372, 180], [378, 173], [380, 160], [380, 146]]), 0.016, 0.0012,
      [oval(354, 164.5, 20.5, 12.5)]), G.poly);
    P(g, profile('m7Trig2', pp([[360.5, 147], [364.5, 153], [367, 159], [367, 165], [364.5, 171], [359.5, 175.5], [352.5, 178], [347.5, 178.5], [348.5, 176.5],
      [354.5, 173.5], [358.5, 169], [361, 163], [361, 157], [358.5, 147]]), 0.005, 0.0006), G.chrome);
    // pistol grip: the magazine housing, raked back and closed at the bottom
    P(g, profile('m7Grip2', pp([[376, 148], [452, 148], [454, 168], [482, 224], [484, 247], [404, 247], [402, 240], [400, 234], [379, 181], [376, 170]]), 0.04, 0.003), G.poly);
    // magazine: its ribbed side plate shows in the grip, and the bottom stands out under it with a thin base plate
    const tilt = -0.36, m = magGroup(g, 0, Y(240), X(446), tilt);
    const mi = new THREE.Group(); mi.rotation.x = -tilt; m.add(mi);                         // inside: the same units as the rest of the gun
    mi.position.copy(new THREE.Vector3(0, -Y(240), -X(446)).applyEuler(new THREE.Euler(-tilt, 0, 0)));
    P(mi, profile('m7Mag', pp([[404, 165], [448, 165], [484, 246], [487, 263], [484, 266], [425, 266], [415, 250], [412, 240]]), 0.034, 0.003), G.polyLight);
    P(mi, profile('m7MagBase', pp([[422, 264], [487, 264], [489, 266.5], [487, 269.5], [426, 269.5]]), 0.037, 0.001), R);
    P(mi, profile('m7MagSide', pp([[424, 217], [455, 217], [466, 247], [435, 247]]), 0.0425, 0.0008), R);
    if (HI()) for (const k of [-1, 1]) {
      for (let i = 0; i < 5; i++) { const yy = 222 + i * 5, xs = 424 + (yy - 217) * 0.37; P(mi, sbox(0.0008, L(1.2), L(26)), G.poly, k * 0.0216, Y(yy), zc(xs + 3, xs + 29)); }
      P(mi, sbox(0.0016, L(18), L(3)), G.polyLight, k * 0.0175, Y(257), X(465), -0.3, 0, 0);                          // rib down the side of the bottom
    }
    u.mag = m;
    u.grip = V(0, Y(200), X(428)); u.gripTilt = 0.35;
    u.fore = V(0, Y(160), X(240)); u.foreKind = 'pump';
    u.charge = u.fore.clone();
    u.muzzleAt = V(0, by, X(10));
  },
  xm1014(g, u) {
    // XM1014, drawn from the owner's six reference pictures (Dec 2026; the shape only, no skins, logos or markings): every
    // outline is traced in the plain grey side render's pixels (right side, muzzle to the right) and turned into model units
    // by X() / Yp(), like the other remodelled guns; the other pictures settled the details. Slim receiver with its upper
    // and lower halves, the top rail and the hooded ghost-ring rear sight, the ejection port on the right with the bolt and
    // its round charging handle, the loading port underneath, the trigger guard with the curved trigger and the cross-bolt
    // safety; the thin barrel with the front sight on its clamp and the open bore; the tube magazine under it with two
    // bands joining it to the barrel and its long end cap with the sling mount; the round ribbed forend and the sling loop
    // in front of it; the pistol grip (stippled panels, a floor plate) and the skeleton stock: one long spine from the
    // grip down to the butt, a clamp collar on it, the cheek rest on its riser, the end plate and the rubber butt pad.
    // Skin slots as before: dark = body (receiver, guard, rail, sights, tube, bands, cap), poly = furniture (forend, grip,
    // stock), grip = furniture (stippled panels), blued / steel = metal (barrel, bolt, handle, trigger, small parts),
    // rubber = butt pad (also the dark openings: bore, ports). Small bits are detail-only (D), so Low stays light. The bore
    // stays where it was (y 0.032) and the right hand's grip point at z 0.03, so the gun sits on screen as before.
    const S = 0.0016, by = 0.032;                                                    // model units per photo pixel; bore height
    const X = x => 0.03 - (x - 170) * S, Yp = y => by - (y - 133) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const mid = (x0, x1) => (X(x0) + X(x1)) / 2;
    const side = (fn) => { for (const sx of [-1, 1]) fn(sx); };
    const knob = (parent, m, x, y, z, r, len, seg = 12) => P(parent, cylZ(r, r, len, seg), m, x, y, z, 0, Math.PI / 2, 0);
    const tube = (m, x0, x1, y, r, seg = 18) => P(g, cylZ(r, r, Math.abs(X(x1) - X(x0)), seg), m, 0, Yp(y), mid(x0, x1));
    const W = 0.036;                                                                 // receiver width
    // ---- receiver: the upper half a little wider than the lower, so the seam between them shows ----
    P(g, profile('xm2rcvU', pp([[204.5, 134], [206.5, 130.6], [210, 128], [214, 126.8], [318, 126], [320.5, 127], [320.5, 139.5], [203, 139.5]]), W, 0.004), G.dark);
    P(g, profile('xm2rcvL', pp([[203, 139], [320.5, 139], [320.5, 155], [318, 155.7], [210, 155.7], [204, 152.5]]), W - 0.003, 0.003), G.dark);
    P(g, profile('xm2collar', pp([[318, 127.5], [324, 128.5], [324, 136], [318, 137]]), 0.024, 0.002), G.dark);   // the barrel's collar
    // top rail: low base, square teeth
    const r0 = 245, r1 = 318;
    P(g, rbox(0.019, L(5.6), X(r0) - X(r1), 0.0015), G.dark, 0, Yp(123.6), mid(r0, r1));
    if (HI()) {
      const n = Math.floor((X(r0) - X(r1)) / 0.0126);
      for (let i = 0; i < n; i++) P(g, sbox(0.021, L(2.2), 0.0063), G.dark, 0, Yp(120.9), X(r1) + 0.0063 + i * 0.0126 + ((X(r0) - X(r1)) - n * 0.0126) / 2);
    } else P(g, sbox(0.021, L(2.2), X(r0) - X(r1)), G.dark, 0, Yp(120.9), mid(r0, r1));
    // ghost-ring rear sight: base, two hooded ears, the aperture between them
    P(g, rbox(0.023, L(5.5), L(25), 0.0015), G.dark, 0, Yp(123.5), mid(221, 246));
    const ear = pp([[221.5, 121.5], [222, 118.3], [224, 115.6], [227.5, 114.6], [231, 115.4], [233.5, 117.8], [235, 121.5]]);
    if (HI()) side(sx => P(g, profile('xm2ear', ear, 0.0034, 0.0009), G.dark, sx * 0.0078, 0, 0));
    else P(g, profile('xm2ear', ear, 0.019, 0.001), G.dark);
    D(g, cylZ(L(2.6), L(2.6), L(5), 12), G.dark, 0, Yp(118.6), X(228.5));
    D(g, new THREE.TorusGeometry(L(1.6), 0.0007, 5, 12), G.steel, 0, Yp(118.6), X(228.5) + L(2.55));
    D(g, cylZ(L(1.4), L(1.4), L(5.2), 10), G.rubber, 0, Yp(118.6), X(228.5));            // the peep hole
    // ejection port on the right: the dark opening with the bolt showing in its lower half, the round charging handle
    D(g, sbox(0.0008, L(4.6), L(40)), G.rubber, W / 2 + 0.0002, Yp(129), mid(263, 303));
    D(g, sbox(0.0008, L(3.8), L(40)), G.steel, W / 2 + 0.0002, Yp(133.2), mid(263, 303));
    chargingHandle(g, u, W / 2, Yp(131.2), X(297), 0.05, h => {
      knob(h, G.steel, 0.003, 0, 0, L(2), 0.008, 10);                                // stem
      knob(h, G.steel, 0.0085, 0, 0, L(3.3), 0.006, HI() ? 16 : 8);                   // round knob
      D(h, cylZ(L(2.2), L(2.2), 0.001, 12), G.blued, 0.0117, 0, 0, 0, Math.PI / 2, 0);   // its dished face
    });
    u.charge.x += 0.012;
    // under the receiver: the loading port (opening and the shell lifter in it), in front of the trigger guard
    D(g, sbox(0.019, 0.0008, L(46)), G.rubber, 0, Yp(156.8), mid(258, 304));
    D(g, sbox(0.013, 0.0008, L(30)), G.steel, 0, Yp(157), mid(262, 292));
    // trigger guard with its opening, the curved trigger, the cross-bolt safety behind it
    P(g, profile('xm2guard', pp([[205.5, 154], [251.5, 154], [249.5, 157.2], [245, 160.6], [239, 164.2], [234, 166.8], [216, 167.2], [209.5, 164.5], [206.5, 160]]), 0.012, 0.0022,
      [pp([[216.5, 156.4], [229, 156.4], [232.8, 158.6], [232, 161.2], [229, 163.4], [218.5, 163.6], [215.6, 160.6]])]), G.dark);
    P(g, profile('xm2trig', pp([[222.4, 155.5], [225, 155.5], [224.3, 159.5], [222, 163.2], [219.8, 163.6], [219.4, 162.6], [221.6, 159.2]]), 0.0045, 0.001), G.steel);
    D(g, cylZ(L(2.3), L(2.3), W + 0.003, 12), G.steel, 0, Yp(150.5), X(209.5), 0, Math.PI / 2, 0);
    if (HI()) {
      // trigger group pins, the bolt release button in front of the guard, the shell stop behind the loading port
      side(sx => {
        for (const [x, y] of [[214, 147], [304, 147]]) knob(g, G.steel, sx * (W / 2 - 0.0012), Yp(y), X(x), L(1.7), 0.003, 10);
      });
      P(g, rbox(0.0026, L(4.5), L(9), 0.0008), G.steel, W / 2 - 0.0002, Yp(150.5), X(258));
      P(g, rbox(0.0024, L(3), L(6), 0.0007), G.steel, -(W / 2 - 0.0005), Yp(151.5), X(256));
    }
    // ---- barrel: thin, from the receiver to the crowned muzzle with the open bore ----
    tube(G.blued, 320, 568, 133, L(5.1), 16);
    D(g, cylZ(L(5.1), L(5.4), L(2.6), 16), G.blued, 0, by, X(569.2));                   // muzzle crown
    P(g, cylZ(L(3.2), L(3.2), 0.0016, 12), G.rubber, 0, by, X(570.5) - 0.0004);           // bore
    // front sight on its clamp
    P(g, profile('xm2fsb', pp([[520, 128.5], [520, 126.5], [522, 124.8], [540, 124.8], [542, 126.5], [542, 129.5]]), 0.0135, 0.0018), G.dark);
    P(g, profile('xm2fs', pp([[524.5, 125.5], [526, 121], [528.5, 119], [532.5, 119], [535, 121], [536.5, 125.5]]), 0.0042, 0.0012), G.dark);
    D(g, cylZ(L(1), L(1), 0.0012, 8), G.dot, 0, Yp(120.6), X(530.5) + 0.0021);          // a sight dot facing you
    // ---- tube magazine under the barrel, its long end cap (grooved) and the sling mount under the cap ----
    tube(G.dark, 318, 517, 147.2, L(7.2));
    tube(G.dark, 516, 559.5, 147.2, L(7.6), 20);
    P(g, cylZ(L(7.6), L(5), L(7.5), 20), G.dark, 0, Yp(147.2), mid(559, 566.5));
    if (HI()) for (const x of [520.5, 525, 529.5]) tube(G.dark, x - 0.8, x + 0.8, 147.2, L(8.05), 20);
    P(g, profile('xm2sling', pp([[516.5, 152], [553.5, 152], [553.5, 155.5], [551.5, 158.6], [518.5, 158.6], [516.5, 156]]), 0.011, 0.002,
      HI() ? [pp([[526, 155.3], [545, 155.3], [545, 157.1], [526, 157.1]])] : null), G.dark);
    // two bands joining the barrel and the tube: one in front of the forend, one at the end cap
    for (const [x0, x1] of [[462, 478], [542.5, 554]]) {
      tube(G.dark, x0, x1, 133, L(6.1), 16);
      P(g, rbox(0.011, L(10), X(x0) - X(x1), 0.002), G.dark, 0, Yp(140), mid(x0, x1));
      if (x0 < 500) tube(G.dark, x0, x1, 147.2, L(7.9));
    }
    // ---- forend: round under the barrel, ribbed down its sides, a sloped nose ----
    P(g, profile('xm2fore', pp([[320.5, 136.5], [397, 136.2], [401.5, 137.8], [404, 142], [404, 152], [401, 155.2], [394, 155.6], [324, 155.6], [320.5, 154]]), 0.034, 0.0085), G.poly);
    if (HI()) for (let x = 331; x <= 391; x += 4.3) P(g, rbox(0.0352, L(8.5), L(1.8), 0.0007), G.poly, 0, Yp(147.4), X(x));
    // sling loop on a ring round the tube, just in front of the forend
    D(g, cylZ(L(7.9), L(7.9), L(4), 18), G.dark, 0, Yp(147.2), X(410));
    D(g, new THREE.TorusGeometry(0.0062, 0.0011, 6, 14), G.steel, 0, Yp(160.5), X(410), 0, Math.PI / 2, 0);
    // ---- pistol grip: the block behind the receiver that slopes down into the stock, the grip, its floor plate ----
    P(g, profile('xm2grip', pp([[209, 130], [209, 152.5], [201, 155], [195.5, 158.2], [191.6, 162.5], [188.6, 167], [186.6, 172], [184.8, 177], [182.6, 181.4], [180.8, 185],
      [179.8, 188.5], [180.4, 192], [184.6, 193.8], [184.8, 200.4], [182.4, 202.6], [152.6, 202.6], [151.8, 199], [152.2, 193], [153.6, 189.4],
      [155.6, 184.6], [157.2, 180], [158.2, 176], [157.4, 173], [155.2, 170.6], [153.6, 168], [154.6, 165], [156.8, 162.6], [160, 159.6],
      [157.6, 156], [157.6, 152.6], [159, 148.4], [162, 145.6], [168, 144.6], [173, 144.2], [178, 142.6], [182, 139.8], [187, 136], [192, 133.8], [199, 133], [204.5, 131.2]]), 0.031, 0.005), G.poly);
    D(g, profile('xm2gripP', pp([[159.6, 170.6], [186.8, 170.6], [184.6, 176.6], [182, 181.6], [179.8, 186], [178.8, 190.6], [155.2, 190.6], [157, 185], [158.8, 180], [159.8, 175.5]]), 0.0318, 0.0012), G.grip);
    P(g, rbox(0.033, L(4.2), L(32.5), 0.0015), G.poly, 0, Yp(200.6), mid(152.5, 185));
    // ---- skeleton stock: the long spine down to the butt, a clamp collar, the cheek rest on its riser ----
    P(g, profile('xm2spine', pp([[178, 142.6], [150, 155], [134, 162.2], [118, 169.4], [102, 176], [90, 180.4], [74, 186.2], [62, 190.4], [55.5, 190.8],
      [55.5, 212.5], [58.5, 208.5], [62.5, 203.5], [68, 199.6], [78, 195.4], [94, 188.6], [110, 181.8], [126, 174.6], [142, 167.4], [156, 161], [170, 154.8]]), 0.017, 0.0055), G.poly);
    P(g, profile('xm2collar2', pp([[116, 167.6], [129, 162], [129.6, 173.9], [116.6, 179.6]]), 0.0205, 0.0028), G.blued);
    D(g, cylZ(L(2), L(2), 0.024, 10), G.steel, 0, Yp(171), X(122.8), 0, Math.PI / 2, 0);   // the collar's lock pin
    P(g, profile('xm2cheek', pp([[54.5, 146.3], [85, 144], [112, 142], [133, 140.2], [141, 139.6], [144.6, 140.6], [144.2, 144.6], [140.5, 146.6], [138.5, 148], [136.5, 150], [130.5, 152], [126.5, 154], [123.5, 156], [120.5, 158],
      [115.5, 160], [109.8, 162.4], [110.6, 170], [108.4, 172.6], [92, 173.6], [80, 173.9], [69, 172.6], [63, 170.6], [57.4, 167], [54.5, 160]]), 0.03, 0.0055), G.poly);
    P(g, profile('xm2riser', pp([[100.5, 164.5], [109.6, 162], [111.2, 166.5], [111.6, 176.2], [100.5, 180.8]]), 0.019, 0.0025), G.blued);
    D(g, cylZ(L(2.4), L(2.4), 0.023, 10), G.steel, 0, Yp(169.5), X(106.5), 0, Math.PI / 2, 0);   // its hinge pin
    // the stock's end plate and the rubber butt pad
    P(g, profile('xm2plate', pp([[45.5, 149.4], [56.5, 147.6], [57.2, 212.8], [53, 216.6], [45.5, 216.8]]), 0.037, 0.004), G.poly);
    P(g, profile('xm2pad', pp([[22.4, 157], [24, 152.4], [28, 150.4], [47, 149.6], [47, 216.8], [29, 218.2], [24.6, 216.6], [22.8, 211.5]]), 0.042, 0.006), G.rubber);
    if (HI()) for (let y = 158; y <= 210; y += 6.5) P(g, rbox(0.036, L(1.6), L(2.2), 0.0006), G.rubber, 0, Yp(y), X(22.6));   // grooves across its back
    // ---- where the hands go ----
    u.grip = V(0, Yp(178), X(171)); u.gripTilt = 0.2;
    u.fore = V(0, Yp(155.5), X(362)); u.foreKind = 'under';
    u.port = V(0, Yp(156.5), X(283));
    u.muzzleAt = V(0, by, X(569));
    // ---- the whole gun drawn at the photo's scale came out small next to the other rifles (about 0.88 long against the
    // AK-47's 1.08, while the real XM1014 is the longer gun), so everything is scaled up by SIZE about the bore line above
    // the right hand's grip: the bore stays at its height and the grip hand stays where it was, the gun grows around them.
    const SIZE = 1.4, pv = V(0, by, X(171));
    for (const ch of g.children) { ch.position.sub(pv).multiplyScalar(SIZE).add(pv); ch.scale.multiplyScalar(SIZE); }
    for (const k of ['grip', 'fore', 'port', 'muzzleAt', 'charge']) u[k].sub(pv).multiplyScalar(SIZE).add(pv);
    u.stroke *= SIZE;
  },
  galil(g, u) {
    // Galil ACE, drawn from the owner's side-view photos (Dec 2026): the outlines below are traced in the first photo's
    // pixels and turned into model units by X() / Yp(), so the proportions follow the real rifle. Milled receiver with
    // its rounded top cover, the raised lower panel and the charging handle knob on the LEFT side (racked by the left
    // hand), two short top rails with the aperture rear sight, round ribbed polymer handguard with a sling cup, the gas
    // tube into the A-frame front sight, barrel collar with its lug, birdcage flash hider, curved ribbed magazine,
    // ergonomic pistol grip, buffer tube and the collapsible stock with its lever, sling slot and butt pad.
    // Skin slots as before: steel = body (receiver, knob, trigger), blued = metal (barrel, gas tube, flash hider),
    // poly = furniture (handguard, grip, stock), dark = detail (sights, rails, guard, tube, lever, pins), rubber = butt
    // pad, the magazine group = mag. Small bits are detail-only (D), so Low stays light. The grip anchor is where it was.
    const S = 0.0014;                                                                // model units per photo pixel
    const X = x => 0.065 + (x - 560) * S, Yp = y => -0.07 - (y - 254) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const by = Yp(184.5);                                                            // bore height
    const side = (fn) => { for (const sx of [-1, 1]) fn(sx); };
    const ears = (fn) => (HI() ? side(sx => fn(sx, 0.004)) : fn(0, 0));   // a pair of thin ears; one solid block on Low
    const ppl = a => pp(HI() ? a : a.filter((_, i) => i === 0 || i === a.length - 1 || i % 2 === 0));  // fewer outline points on Low
    const knob = (parent, m, x, y, z, r, len, seg = 12) => P(parent, cylZ(r, r, len, seg), m, x, y, z, 0, Math.PI / 2, 0);
    // receiver: flat milled sides, the drop round the magazine well, a sloped back end down to the buffer tube
    P(g, profile('gl5rcv', pp([[372, 166], [568, 166], [574, 170], [590, 184], [590, 214], [530, 218], [488, 218], [487, 240], [458, 240],
      [451, 222], [404, 216], [381, 214], [372, 207]]), 0.05, 0.003), G.steel);
    // top cover: rounded, a little narrower, with the seam line under it
    P(g, profile('gl5cover', pp([[373, 167], [373, 160], [377, 157], [556, 157], [566, 161], [574, 168]]), 0.046, 0.006), G.steel);
    D(g, sbox(0.0506, L(1.6), L(196)), G.dark, 0, Yp(166.5), X(472));
    // raised lower panel, its slanted front edge running down from behind the handguard
    D(g, profile('gl5panel', pp([[381, 190], [392, 187], [440, 205], [553, 205], [556, 217], [530, 218], [488, 218], [487, 238],
      [460, 238], [452, 221], [404, 215], [381, 213]]), 0.054, 0.0015), G.steel);
    if (HI()) {
      // milled recesses, pins and the fire selector above the grip (both sides); the knob's slot on the left; ejection port on the right
      side(sx => {
        for (const x of [460, 522]) knob(g, G.dark, 0.0262 * sx, Yp(192), X(x), L(6.2), 0.0016, 14);
        for (const [x, y, r] of [[512, 210, 3.4], [480, 203, 2.6], [394, 200, 2.6]]) knob(g, G.dark, 0.0275 * sx, Yp(y), X(x), L(r), 0.003, 8);
        knob(g, G.dark, 0.0285 * sx, Yp(226), X(545), L(5.6), 0.006, 12);
        P(g, sbox(0.004, L(3), L(14)), G.dark, 0.031 * sx, Yp(226), X(539), 0.5, 0, 0);
      });
      P(g, sbox(0.002, L(3), L(112)), G.dark, -0.0255, Yp(177), X(486));
      P(g, sbox(0.002, L(11), L(58)), G.dark, 0.0255, Yp(173), X(498));
    }
    // charging handle on the left, at the front of its slot (moves back when racking)
    chargingHandle(g, u, -0.026, Yp(177), X(425), 0.085, h => {
      P(h, rbox(0.004, L(4), 0.07, 0.0015), G.steel, 0.0005, 0, 0.032);             // carrier strip in the slot
      knob(h, G.steel, -0.004, 0, 0, L(4), 0.01, HI() ? 10 : 5);                      // stem
      knob(h, G.steel, -0.012, 0, 0, L(8), 0.012, HI() ? 16 : 6);                     // round knob
      D(h, cylZ(L(4.4), L(4.4), 0.002, 12), G.dark, -0.0182, 0, 0, 0, Math.PI / 2, 0); // its hollow face
    });
    // two short top rails, the aperture rear sight on the back one
    railPic(g, X(284), X(372), Yp(156));
    railPic(g, X(436), X(532), Yp(156));
    P(g, rbox(0.026, L(8), L(24), 0.002), G.dark, 0, Yp(150), X(543));
    ears((sx, t) => P(g, profile('gl5rsear', pp([[532, 146], [535, 133], [540, 127], [552, 127], [555, 134], [556, 146]]), t || 0.023, 0.001), G.dark, 0.0095 * sx, 0, 0));
    D(g, cylZ(L(4.6), L(4.6), 0.016, 12), G.dark, 0, Yp(136), X(546), 0, Math.PI / 2, 0);          // aperture drum
    D(g, new THREE.TorusGeometry(L(2.2), 0.0009, 5, 10), G.dark, 0, Yp(136), X(546) + 0.0062);     // peep
    D(g, cylZ(L(3.5), L(3.5), 0.006, 10), G.dark, 0.0145, Yp(141), X(546), 0, Math.PI / 2, 0);    // windage knob
    // handguard: round, ribbed, a flat top under the rail, a lip at the front and a deep-grooved collar at the back
    const hy = Yp(185), hr = L(21), hsx = 0.92;
    P(g, cylZ(hr, hr, X(352) - X(242), 20), G.poly, 0, hy, (X(242) + X(352)) / 2).scale.x = hsx;
    if (HI()) P(g, cylZ(hr * 1.1, hr * 1.1, L(6), 20), G.poly, 0, hy - L(2.5), X(244)).scale.x = hsx;
    P(g, cylZ(hr, hr, X(372) - X(352), 20), G.poly, 0, hy - L(2), (X(352) + X(372)) / 2).scale.x = hsx;
    P(g, profile('gl5hgtop', pp([[240, 165], [240, 158], [243, 156], [372, 156], [372, 166]]), 0.044, 0.005), G.poly);
    if (HI()) {
      for (const x of [252, 265, 278, 291, 304, 317, 330, 343]) P(g, cylZ(hr * 1.06, hr * 1.06, L(9), 20), G.poly, 0, hy, X(x)).scale.x = hsx;
      for (const x of [356, 364]) P(g, cylZ(hr * 1.07, hr * 1.07, L(4), 20), G.poly, 0, hy - L(2), X(x)).scale.x = hsx;
      side(sx => {
        P(g, new THREE.TorusGeometry(L(6.5), 0.0012, 6, 16), G.dark, (hr * hsx + 0.0004) * sx, Yp(181), X(266), 0, Math.PI / 2, 0);   // sling cup
        knob(g, G.dark, (hr * hsx - 0.001) * sx, Yp(181), X(266), L(5.5), 0.003, 14);
        P(g, rbox(0.003, L(14), L(20), 0.0012), G.poly, (hr * hsx - 0.0005) * sx, Yp(184), X(330));                                 // grip panel
      });
    }
    // bare barrel, collar with its lug, flash hider (birdcage slots and rings)
    P(g, cylZ(L(4.3), L(4.3), X(372) - X(99), 14), G.blued, 0, by, (X(99) + X(372)) / 2);
    D(g, cylZ(L(5.6), L(5.6), X(205) - X(150), 14), G.blued, 0, by, (X(150) + X(205)) / 2);
    D(g, cylZ(L(6), L(6), L(2.4), 14), G.blued, 0, by, X(152));
    D(g, cylZ(L(6), L(6), L(2.4), 14), G.blued, 0, by, X(203));
    P(g, profile('gl5lug', pp([[188, 188], [199, 188], [199, 197], [196, 201], [189, 201]]), 0.012, 0.0015), G.dark);
    D(g, new THREE.TorusGeometry(0.0055, 0.0014, 6, 12), G.dark, -0.009, Yp(197), X(193), 0, Math.PI / 2, 0);
    P(g, cylZ(L(7), L(7), L(20), 14), G.blued, 0, by, X(90));
    D(g, cylZ(L(5.6), L(5.6), L(18), 14), G.blued, 0, by, X(109));
    if (HI()) {
      for (const x of [102, 108, 114]) P(g, cylZ(L(7.3), L(7.3), L(3), 14), G.blued, 0, by, X(x));
      for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2; P(g, sbox(0.003, 0.003, L(13)), G.dark, Math.cos(a) * L(7.1), by + Math.sin(a) * L(7.1), X(87), 0, 0, a); }
      D(g, cylZ(L(4.6), L(4.6), 0.002, 12), G.dark, 0, by, X(80) - 0.0008);
    }
    // gas tube from the front sight back into the handguard, with its vents
    P(g, cylZ(L(6.4), L(6.4), X(242) - X(186), 14), G.blued, 0, Yp(162.5), (X(186) + X(242)) / 2);
    if (HI()) for (const x of [204, 211, 218]) P(g, cylZ(0.0014, 0.0014, 0.004, 6), G.dark, 0, Yp(157), X(x), Math.PI / 2, 0, 0);
    // A-frame front sight: the block on the gas tube, its two side ears, the post between them, the brace down to the barrel
    P(g, profile('gl5fsb', pp([[165, 170], [167, 158], [198, 155], [199, 170]]), 0.02, 0.003), G.dark);
    ears((sx, t) => P(g, profile('gl5fsear', pp([[167, 160], [170, 140], [173, 133], [186, 133], [198, 156], [198, 160]]), t || 0.021, 0.001,
      t ? [pp([[177, 139], [184, 139], [190, 154], [177, 154]])] : null), G.dark, 0.0085 * sx, 0, 0));
    D(g, rbox(0.004, L(14), 0.004, 0.0012), G.dark, 0, Yp(146), X(181));
    P(g, profile('gl5brace', pp([[154, 181], [159, 181], [172, 168], [167, 165]]), 0.012, 0.002), G.dark);
    P(g, rbox(0.016, L(13), L(26), 0.002), G.dark, 0, Yp(175), X(184));
    // trigger guard, the trigger, the magazine release paddle in front of it
    P(g, profile('gl5guard', pp([[486, 215], [486, 241], [489, 243], [527, 243], [531, 238], [532, 215], [528, 215], [528, 236], [525, 239],
      [490, 239], [490, 215]]), 0.014, 0.0012), G.dark);
    P(g, profile('gl5trig', pp([[504, 217], [509, 217], [511, 224], [510, 233], [507, 234], [507, 226], [504, 221]]), 0.006, 0.0012), G.steel);
    P(g, rbox(0.012, L(17), L(5), 0.0015), G.dark, 0, Yp(248), X(478), -0.22, 0, 0);
    // ergonomic pistol grip: palm swell at the back, slight finger shelf, textured side panels
    P(g, profile('gl5grip', ppl([[533, 210], [566, 210], [566, 236], [572, 245], [580, 257], [587, 271], [591, 284], [592, 292], [588, 297],
      [574, 301], [559, 305], [554, 302], [551, 290], [547, 277], [543, 265], [539, 253], [536, 243], [533, 231]]), 0.032, 0.006), G.poly);
    if (HI()) side(sx => {
      P(g, rbox(0.003, L(30), L(20), 0.0012), G.poly, 0.0165 * sx, Yp(266), X(565), -0.28, 0, 0);
      P(g, rbox(0.003, L(16), L(16), 0.0012), G.poly, 0.0165 * sx, Yp(289), X(575), -0.28, 0, 0);
    });
    // buffer tube with its end plate and castle nut
    P(g, cylZ(L(11), L(11), X(700) - X(588), 16), G.dark, 0, Yp(194), (X(588) + X(700)) / 2);
    D(g, cylZ(L(12.5), L(12.5), L(4), 16), G.dark, 0, Yp(194), X(592));
    D(g, rbox(0.044, L(30), 0.003, 0.001), G.dark, 0, Yp(198), X(589.5));
    // collapsible stock: wide upper box round the tube, thinner web down to the toe, the butt pad, lever, sling slot and cup
    P(g, profile('gl5stock', pp([[618, 183], [621, 181], [758, 181], [758, 207], [620, 207]]), 0.046, 0.007), G.poly);
    P(g, profile('gl5web', ppl([[622, 205], [758, 205], [761, 232], [756, 266], [753, 278], [746, 276], [736, 261], [716, 257], [700, 246], [688, 241], [668, 239], [652, 228], [640, 222], [624, 213]]), 0.03, 0.004,
      [pp([[734, 210], [749, 210], [749, 216], [734, 216]])]), G.poly);
    P(g, profile('gl5pad', pp([[757, 179], [766, 180], [770, 186], [770, 197], [766, 232], [760, 268], [756, 280], [751, 278], [755, 266], [759, 232], [758, 181]]),
      0.046, 0.004), G.rubber);
    P(g, profile('gl5lever', pp([[652, 226], [698, 227], [705, 232], [726, 264], [723, 273], [716, 272], [698, 243], [656, 236]]), 0.034, 0.003), G.dark);
    if (HI()) {
      side(sx => {
        knob(g, G.dark, 0.018 * sx, Yp(233), X(699), L(5.5), 0.003, 12);                                     // lever pivot
        P(g, new THREE.TorusGeometry(L(7), 0.0013, 6, 16), G.dark, 0.015 * sx, Yp(240), X(741), 0, Math.PI / 2, 0);   // QD cup
        for (const x of [636, 660, 726]) P(g, sbox(0.003, L(3), L(16)), G.dark, 0.0232 * sx, Yp(203), X(x));    // grooves
      });
      for (let i = 0; i < 6; i++) P(g, sbox(0.04, 0.002, 0.003), G.rubber, 0, Yp(190 + i * 13), X(769.5 - i * 1.6));  // pad ribs
    }
    galilMag(g, u, X, Yp);
    u.kind = 'rifle';
    u.grip = V(0, Yp(254), X(560)); u.gripTilt = 0.28;
    u.fore = V(0, Yp(206) - 0.006, X(300)); u.foreKind = 'under';
    u.charge.x -= 0.014;                                                              // the knob is on the left: grab it from that side
    u.muzzleAt = V(0, by, X(80));
  },
  ak47(g, u) {
    // AK, drawn from the owner's side-view AKM photo (Dec 2026): every outline below is traced in that photo's pixels and
    // turned into model units by X() / Yp(), so the proportions follow the real rifle. Stamped steel receiver with rivets
    // and the magazine-well dimple, ribbed dust cover, long selector lever, rear sight block and leaf, wooden handguards
    // (the upper one round on the gas tube), the bare gas tube into the slanted gas block, cleaning rod, tall front sight
    // with its two ears, slant muzzle brake, swept-back bakelite grip, long straight wooden stock with a steel butt plate,
    // and the ribbed curved magazine. Finishes keep the skin slots as before: steel = body (receiver, charging handle,
    // trigger), blued = metal (barrel, dust cover, sights, gas parts, guard, butt plate), wood / woodDark = furniture, the
    // magazine group = mag. Small bits are detail-only (D), so Low stays light. The grip stays where it always was, so the
    // hands and the reload are unchanged.
    const S = 0.00096, by = 0.018;                                                    // model units per photo pixel; bore height
    const X = x => 0.065 + (388 - x) * S, Yp = y => by - (y - 80) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    // receiver: flat sides, a shallow drop round the magazine well
    P(g, profile('ak4rcv', pp([[345, 57], [345, 116], [352, 122], [530, 122], [535, 127], [606, 127], [611, 122], [656, 122], [665, 113], [665, 57]]), 0.05, 0.003), G.steel);
    // dust cover: rounded top, stiffening ribs, the recoil spring button at the back
    P(g, profile('ak4cover', pp([[347, 58], [347, 43], [355, 36], [628, 36], [640, 45], [640, 58]]), 0.048, 0.008), G.blued);
    if (HI()) for (const x of [372, 392, 412]) P(g, rbox(0.0504, L(16), L(6), 0.0025), G.blued, 0, Yp(43), X(x));
    D(g, rbox(0.014, 0.01, 0.008, 0.003), G.blued, 0, Yp(42), X(347) - 0.002);
    // stamped detail on the receiver sides: the AKM magazine-well dimple, rivets, trigger-group pins, the ejection port
    if (HI()) {
      for (const sx of [-1, 1]) P(g, rbox(0.003, L(11), L(36), 0.001), G.steel, 0.0255 * sx, Yp(105), X(572));
      const rivet = (x, y, r = 0.0032) => P(g, cylZ(r, r, 0.054, 8), G.steel, 0, Yp(y), X(x), 0, Math.PI / 2, 0);
      for (const [x, y] of [[620, 88], [634, 100], [620, 110]]) rivet(x, y);                                   // front trunnion
      for (const [x, y] of [[357, 85], [372, 85], [365, 108]]) rivet(x, y);                                    // rear trunnion
      for (const x of [432, 470]) rivet(x, 104, 0.0042);                                                        // trigger / hammer pins
      P(g, rbox(0.002, L(14), L(120), 0.0008), G.blued, 0.0258, Yp(66), X(500));                                 // ejection port
    }
    // selector lever (right side): long flat lever over the port, pivot and finger tab at the back
    P(g, rbox(0.004, 0.012, L(128), 0.002), G.blued, 0.0275, Yp(88), X(482), -0.12, 0, 0);
    D(g, rbox(0.005, 0.022, 0.012, 0.002), G.blued, 0.0285, Yp(100), X(424), -0.25, 0, 0);
    D(g, cylZ(0.0065, 0.0065, 0.004, 10), G.blued, 0.0285, Yp(94), X(420), 0, Math.PI / 2, 0);
    // charging handle on the bolt carrier, at the front of the port (moves when racking)
    chargingHandle(g, u, 0.026, Yp(66), X(566), 0.09, h => {
      P(h, rbox(0.004, 0.012, 0.09, 0.0015), G.steel, 0.0, 0, 0.03);                  // carrier strip in the slot
      P(h, rbox(0.014, 0.008, 0.014, 0.003), G.steel, 0.007, 0.001, 0);               // stem
      P(h, cylZ(0.0075, 0.0075, 0.012, 10), G.steel, 0.016, 0.003, 0, 0, Math.PI / 2, 0);   // knob
    });
    // rear sight block on the front trunnion, the sight leaf with its slider and notch
    P(g, profile('ak4rsb', pp([[632, 60], [632, 32], [644, 26], [700, 27], [718, 40], [722, 60]]), 0.034, 0.004), G.blued);
    D(g, rbox(0.014, 0.004, L(54), 0.0015), G.blued, 0, Yp(22), X(668), 0.05, 0, 0);  // leaf
    D(g, rbox(0.022, 0.008, 0.01, 0.002), G.blued, 0, Yp(21), X(660));                // range slider
    D(g, rbox(0.018, 0.009, 0.004, 0.0015), G.blued, 0, Yp(17), X(694));              // notch
    // barrel, slant muzzle brake
    P(g, cylZ(0.0092, 0.0092, X(665) - X(1120)), G.blued, 0, by, (X(665) + X(1120)) / 2);
    P(g, cylZ(0.0102, 0.0096, X(1118) - X(1157), 12), G.blued, 0, by, (X(1118) + X(1157)) / 2);
    D(g, cylZ(0.0106, 0.0106, 0.004, 12), G.blued, 0, by, X(1120));
    D(g, rbox(0.011, 0.004, L(20), 0.0015), G.blued, 0, by + 0.0098, X(1150));        // the brake's slanted lip
    // lower handguard with its palm swells, the steel retainer bands at each end
    P(g, profile('ak4hgl', pp([[665, 62], [665, 118], [675, 124], [838, 124], [853, 117], [862, 104], [862, 65], [852, 61]]), 0.058, 0.01), G.wood);
    P(g, profile('ak4swell', pp([[690, 84], [690, 119], [700, 126], [822, 126], [833, 119], [833, 84]]), 0.066, 0.012), G.wood);
    P(g, rbox(0.058, L(66), L(14), 0.005), G.blued, 0, Yp(70), X(865));
    D(g, rbox(0.06, L(62), L(8), 0.003), G.blued, 0, Yp(92), X(668));
    // upper handguard round on the gas tube; the bare gas tube with its vents; the slanted gas block with its sling loop
    P(g, profile('ak4hgu', pp([[725, 64], [725, 38], [736, 29], [850, 29], [862, 37], [862, 64]]), 0.04, 0.012), G.wood);
    P(g, cylZ(0.0082, 0.0082, X(860) - X(945)), G.blued, 0, Yp(48), (X(860) + X(945)) / 2);
    if (HI()) for (const x of [878, 890]) P(g, cylZ(0.0089, 0.0089, 0.004, 10), G.blued, 0, Yp(48), X(x));
    P(g, profile('ak4gas', pp([[932, 38], [932, 97], [982, 97], [993, 88], [993, 72], [962, 38]]), 0.028, 0.004), G.blued);
    D(g, new THREE.TorusGeometry(0.008, 0.0018, 6, 12), G.blued, -0.015, Yp(98), X(972), 0, Math.PI / 2, 0);
    // cleaning rod under the barrel, from the front sight back into the handguard
    D(g, cylZ(0.0032, 0.0032, X(866) - X(1090), 8), G.blued, 0, Yp(96), (X(866) + X(1090)) / 2);
    D(g, cylZ(0.0055, 0.0055, 0.008, 10), G.blued, 0, Yp(96), X(1095));
    // tall front sight base with the bayonet lug, the post between its two protective ears
    P(g, profile('ak4fsb', pp([[1083, 102], [1083, 62], [1092, 43], [1114, 43], [1122, 60], [1122, 106], [1104, 106]]), 0.026, 0.004), G.blued);
    P(g, rbox(0.006, L(30), 0.006, 0.002), G.blued, 0, Yp(31), X(1103));
    for (const sx of [-1, 1]) P(g, rbox(0.004, L(34), L(18), 0.0015), G.blued, 0.011 * sx, Yp(30), X(1103), 0, 0, 0.1 * sx);
    D(g, rbox(0.012, 0.012, L(22), 0.003), G.blued, 0, Yp(112), X(1108));
    // trigger guard with the magazine release paddle at its front, the trigger
    P(g, profile('ak4guard', pp([[440, 121], [440, 150], [450, 162], [512, 162], [523, 152], [523, 121]]), 0.03, 0.002,
      [pp([[447, 126], [447, 148], [454, 155], [505, 155], [514, 147], [514, 126]])]), G.blued);
    trigger(g, X(462), Yp(130));
    // bakelite pistol grip, swept back, ribbed, the grip screw at the bottom
    P(g, profile('ak4grip', pp([[440, 120], [427, 168], [412, 208], [399, 240], [373, 248], [347, 243], [344, 229], [353, 182], [362, 120]]), 0.032, 0.007), G.woodDark);
    if (HI()) for (let i = 0; i < 6; i++) { const y = 140 + i * 17; P(g, rbox(0.034, 0.003, L(52), 0.001), G.woodDark, 0, Yp(y), X(398 - (y - 125) * 0.25), -0.25, 0, 0); }
    D(g, cylY(0.006, 0.006, 0.004, 10), G.blued, 0, Yp(246), X(372), -0.25, 0, 0);
    // long wooden stock with a straight comb: slim wrist, tall butt, steel butt plate with its trap door, rear sling loop
    P(g, profile('ak4stock', pp([[346, 74], [300, 79], [258, 72], [50, 70], [50, 186], [62, 188], [346, 127]]), 0.043, 0.009), G.wood);
    P(g, profile('ak4plate', pp([[50, 68], [40, 71], [40, 187], [50, 192], [60, 190], [50, 185]]), 0.047, 0.003), G.blued);
    D(g, rbox(0.024, L(70), 0.002, 0.001), G.blued, 0, Yp(128), X(40) + 0.001);
    D(g, new THREE.TorusGeometry(0.008, 0.0018, 6, 12), G.blued, -0.022, Yp(188), X(108), 0, Math.PI / 2, 0);
    D(g, rbox(0.02, 0.004, L(40), 0.0015), G.blued, 0, Yp(74), X(330), 0.06, 0, 0);  // receiver tang over the stock
    akMag(g, u, X(600));
    u.grip = V(0, -0.07, 0.065); u.gripTilt = 0.3;
    u.fore = V(0, -0.03, X(760)); u.foreKind = 'under';
    u.charge.x += 0.014;
    u.muzzleAt = V(0, by, X(1157));
  },
  m4a4(g, u) {
    // M4A4, drawn from the owner's two M4A4 reference pictures (Dec 2026; the shape only, no skin or markings): every
    // outline is traced in the side picture's pixels and turned into model units by X() / Yp(), like the AK-47. Flat-top
    // upper with a full-length rail and a small detachable rear sight, quad-rail handguard (bare rails top and bottom,
    // ribbed covers on the sides) with the ribbed barrel nut behind it, the A-frame front sight with its bayonet lug and
    // sling swivel, birdcage flash hider, the tall lower with its flared magazine well, trigger guard, A2 pistol grip with
    // its finger swell, buffer tube, a collapsible stock with its slot, latch and rubber butt pad, and the slightly curved
    // 30-round magazine with its ribs. Skin slots as before: dark = body (receivers, handguard, rails, sights, buffer
    // tube), blued / steel = metal (barrel, pins, small controls, trigger), poly = furniture (grip, stock), rubber = the
    // butt pad, the magazine group = mag. Small bits are detail-only (D, and the rail teeth / ribs need High), so Low
    // stays light. The grip anchor sits in the middle of the new grip, so the right hand holds it where the picture has it.
    const S = 0.00093, by = 0.02;                                                       // model units per photo pixel; bore height
    const X = x => 0.06 + (x - 726) * S, Yp = y => by - (y - 436) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const mid = (x0, x1) => (X(x0) + X(x1)) / 2;
    // upper receiver and its full-length rail
    P(g, profile('m44upper', pp([[497, 406], [746, 406], [750, 411], [750, 452], [744, 457], [506, 457], [497, 449]]), 0.046, 0.004), G.dark);
    m4Rail(g, X(498), X(745), by, Yp(406) - by);
    // right side: ejection port cover, brass deflector, forward assist
    D(g, rbox(0.003, L(24), L(96), 0.001), G.blued, 0.0235, Yp(432), X(652));
    D(g, rbox(0.008, L(20), L(16), 0.003), G.dark, 0.0245, Yp(424), X(712));
    D(g, cylZ(0.0072, 0.0072, L(32), 10), G.dark, 0.0255, Yp(428), X(733), 0, 0.3, 0);
    D(g, cylZ(0.0082, 0.0082, 0.006, 10), G.dark, 0.0305, Yp(428), X(750), 0, 0.3, 0);
    // charging handle (moves when racking): T-handle behind the rail, the shaft under it
    chargingHandle(g, u, 0, Yp(402), X(749), 0.05, h => {
      P(h, rbox(0.04, 0.007, 0.012, 0.0025), G.dark, 0, 0, 0.006);
      P(h, rbox(0.012, 0.006, 0.05, 0.002), G.dark, 0, -0.001, -0.02);
      D(h, rbox(0.008, 0.004, 0.01, 0.0015), G.dark, -0.017, 0.003, 0.004);            // latch
    });
    // detachable rear sight on the rail: clamp base, windage knob, the upright with its aperture
    P(g, rbox(0.026, L(8), L(52), 0.002), G.dark, 0, Yp(395), X(678));
    P(g, profile('m44rs', pp([[682, 392], [682, 362], [686, 354], [696, 352], [701, 358], [702, 392]]), 0.012, 0.002,
      [pp([[688, 362], [688, 371], [696, 371], [696, 362]])]), G.dark);
    D(g, cylZ(0.0055, 0.0055, 0.03, 10), G.dark, 0, Yp(386), X(692), 0, Math.PI / 2, 0);
    // barrel nut (the ribbed ring between the receiver and the handguard)
    P(g, cylZ(0.031, 0.031, L(36), 18), G.dark, 0, by, mid(462, 498));
    if (HI()) for (const x of [466, 480, 494]) P(g, cylZ(0.0326, 0.0326, L(4), 18), G.dark, 0, by, X(x));
    // quad-rail handguard: square body, bare rails top and bottom, ribbed rail covers on both sides, a front cap
    const hl = X(462) - X(212), hz = mid(212, 462);
    P(g, rbox(0.05, 0.05, hl, 0.006), G.dark, 0, by, hz);
    m4Rail(g, X(214), X(460), by, 0.024);
    m4Rail(g, X(214), X(460), by, 0.024, Math.PI);
    for (const sd of [-1, 1]) {
      P(g, rbox(0.006, 0.042, hl - 0.012, 0.003), G.dark, sd * 0.0275, by, hz);
      if (HI()) for (let i = 0; i < 14; i++) P(g, bx(0.003, 0.038, 0.0065), G.dark, sd * 0.031, by, X(224) + i * (X(450) - X(224)) / 13);
    }
    D(g, rbox(0.058, 0.058, L(5), 0.006), G.dark, 0, by, X(213));
    // barrel, the shoulder in front of the sight, birdcage flash hider
    P(g, cylZ(0.0088, 0.0088, X(470) - X(98), 14), G.blued, 0, by, mid(98, 470));
    D(g, cylZ(0.0102, 0.0102, L(9), 14), G.blued, 0, by, X(105));
    P(g, cylZ(0.0106, 0.0112, L(46), 14), G.dark, 0, by, mid(53, 99));
    if (HI()) for (const x of [55, 97]) P(g, cylZ(0.0116, 0.0116, L(4), 14), G.dark, 0, by, X(x));
    if (HI()) for (let i = 0; i < 4; i++) P(g, bx(0.0008, 0.004, L(26)), G.rubber, 0, by, mid(62, 88), 0, 0, i * Math.PI / 2).translateY(0.0108);
    // A-frame front sight: the frame (with its window), two ears round the post, the base round the barrel,
    // bayonet lug and sling swivel underneath
    P(g, profile('m44fs', pp([[152, 427], [152, 372], [186, 372], [208, 404], [211, 427]]), 0.012, 0.002,
      [pp([[162, 379], [180, 379], [200, 409], [162, 409]])]), G.dark);
    for (const sd of [-1, 1]) P(g, profile('m44ear', pp([[152, 373], [152, 365], [158, 356], [178, 356], [186, 363], [186, 373]]), 0.003, 0.001), G.dark).position.x = sd * 0.0065;
    P(g, rbox(0.004, L(16), 0.004, 0.001), G.dark, 0, Yp(367), X(169));
    P(g, rbox(0.026, L(26), L(58), 0.004), G.dark, 0, Yp(437), X(181));
    D(g, rbox(0.01, L(10), L(12), 0.002), G.dark, 0, Yp(453), X(161));
    D(g, rbox(0.008, L(8), L(12), 0.002), G.blued, 0, Yp(452), X(178));
    D(g, new THREE.TorusGeometry(0.0085, 0.0016, 6, 12), G.blued, 0, Yp(463), X(178), 0, Math.PI / 2, 0);
    // lower receiver: magazine well, the rear tower the buffer tube screws into, the flared well mouth
    P(g, profile('m44lower', pp([[500, 457], [741, 457], [744, 421], [757, 419], [759, 468], [755, 522], [676, 522], [676, 512], [601, 512], [601, 553], [500, 541]]), 0.042, 0.004), G.dark);
    D(g, profile('m44well', pp([[499, 528], [602, 537], [602, 554], [499, 542]]), 0.046, 0.002), G.dark);
    // trigger guard, trigger
    P(g, profile('m44guard', pp([[601, 506], [601, 555], [607, 561], [672, 561], [680, 555], [680, 506]]), 0.014, 0.002,
      [pp([[607, 513], [607, 551], [612, 555], [669, 555], [674, 551], [674, 513]])]), G.dark);
    P(g, profile('m44trig', pp([[644, 511], [651, 511], [656, 528], [653, 545], [648, 547], [650, 530]]), 0.005, 0.0015), G.steel);
    // pins and controls: pivot and takedown pins, trigger and hammer pins; selector lever and bolt catch on the left,
    // magazine release on the right
    if (HI()) {
      const pin = (x, y, r = 0.0032) => P(g, cylZ(r, r, 0.046, 8), G.blued, 0, Yp(y), X(x), 0, Math.PI / 2, 0);
      for (const [x, y] of [[508, 464], [743, 468], [641, 497], [667, 497]]) pin(x, y);
      P(g, rbox(0.004, L(9), L(30), 0.0015), G.blued, -0.0225, Yp(479), X(714), 0.5, 0, 0);
      P(g, cylZ(0.006, 0.006, 0.004, 10), G.blued, -0.0225, Yp(479), X(706), 0, Math.PI / 2, 0);
      P(g, rbox(0.004, L(30), L(12), 0.0015), G.blued, -0.0225, Yp(478), X(612));
      P(g, cylZ(0.0055, 0.0055, 0.006, 10), G.blued, 0.0225, Yp(487), X(608), 0, Math.PI / 2, 0);
    }
    // A2 pistol grip with the finger swell
    P(g, profile('m44grip', pp([[676, 520], [679, 550], [684, 572], [692, 585], [697, 594], [704, 600], [712, 607], [723, 630], [733, 653], [728, 664],
      [735, 668], [803, 649], [797, 638], [770, 580], [752, 535], [746, 520]]), 0.031, 0.006), G.poly);
    // buffer tube with its castle nut
    P(g, cylZ(0.0165, 0.0165, X(865) - X(757), 16), G.dark, 0, Yp(437), mid(757, 865));
    D(g, cylZ(0.0195, 0.0195, L(9), 16), G.dark, 0, Yp(437), X(765));
    // collapsible stock: body with its slot and the hole in the web, cheek grooves, the latch underneath, rubber butt pad
    const ring = (cx, cy, r, n = 8) => Array.from({ length: n }, (_, i) => [cx + r * Math.cos(i / n * Math.PI * 2), cy + r * Math.sin(i / n * Math.PI * 2)]);
    P(g, profile('m44stock', pp([[857, 417], [1102, 417], [1102, 608], [1094, 605], [962, 507], [893, 507], [861, 428]]), 0.046, 0.003,
      [pp([[1007, 492], [1087, 492], [1087, 508], [1007, 508]]), pp(ring(1059, 545, 11))]), G.poly);
    if (HI()) for (const sd of [-1, 1]) for (const y of [461, 469, 477]) for (const x of [906, 948, 990, 1032, 1074]) P(g, bx(0.0015, L(4), L(36)), G.rubber, sd * 0.023, Yp(y), X(x));
    D(g, rbox(0.012, L(14), L(16), 0.003), G.dark, 0, Yp(514), X(931));
    P(g, profile('m44pad', pp([[1100, 419], [1117, 417], [1126, 424], [1129, 600], [1121, 610], [1100, 608]]), 0.05, 0.005), G.rubber);
    m4Mag(g, u, S, X(551), Yp(547));
    u.grip = V(0, Yp(574), X(726)); u.gripTilt = 0.42;
    u.fore = V(0, -0.025, X(337)); u.foreKind = 'under';
    u.charge = V(0, Yp(401), X(756));
    u.boltCatch = V(-0.026, Yp(478), X(612));
    u.muzzleAt = V(0, by, X(53));
  },
  m4a1s(g, u) {
    // M4A1-S, drawn from the owner's two side-on pictures (Dec 2026): every outline below is traced in the first picture's
    // pixels (the rifle points left there, so x grows towards the stock) and turned into model units by X() / Yp(), so the
    // shape and proportions follow the real rifle. Carry-handle upper with the rear sight in its back, ribbed round
    // handguard between the delta ring and the front cap, the A-frame front sight with its two ears and post, a thin stepped
    // barrel, the long perforated suppressor, the lower with its flared magazine well, trigger guard, bolt catch, selector and
    // pins, the A2 grip with its finger nub, the buffer tube and the collapsible stock with its release lever and sling loop.
    // Only shapes are taken from the pictures, no artwork or lettering: the finishes stay plain for our own skins. Skin slots:
    // dark = body (upper, carry handle, lower, buffer tube), blued / steel / grey = metal (barrel, sights, delta ring, nut,
    // pins), poly = furniture (handguard, grip, stock), rubber = butt pad, the magazine group = mag, the suppressor group =
    // suppressor. Small bits are detail-only (D), so Low stays light. The grip stays where it always was (hands unchanged).
    const S = 0.00103, by = 0.02;                                                     // model units per picture pixel; bore height
    const X = x => 0.04 + (x - 811) * S, Yp = y => by - (y - 115.5) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const zc = (a, b) => (X(a) + X(b)) / 2;                                           // centre between two picture x's
    // ---- suppressor: a group, painted as its own skin slot ----
    const sup = new THREE.Group(); g.add(sup);
    const sr = L(19);
    P(sup, cylZ(sr, sr, X(255) - X(53), 20), G.dark, 0, by, zc(53, 255));
    P(sup, cylZ(sr * 0.93, sr * 0.97, L(4), 20), G.dark, 0, by, X(51));               // rounded front edge
    P(sup, cylZ(sr * 1.06, sr * 1.06, X(263) - X(254), 20), G.steel, 0, by, zc(254, 263));   // collar at the back
    D(sup, cylZ(L(5), L(5), 0.003, 10), G.rubber, 0, by, X(49));                       // bore
    D(sup, rbox(0.008, L(7), X(271) - X(252), 0.0015), G.steel, 0, by - sr - 0.001, zc(252, 271));   // locking tab
    if (HI()) {                                                                        // three staggered rows of vent holes, both sides
      const hole = cylY(0.0033, 0.0033, 0.003, 6);
      for (const [deg, x0] of [[3, 70], [26, 78.5], [55, 70]]) {
        const th = deg * Math.PI / 180;
        for (let x = x0; x < 248; x += 17) for (const sx of [-1, 1]) {
          const phi = sx > 0 ? -th : Math.PI + th, nx = Math.cos(phi), ny = Math.sin(phi);
          P(sup, hole, G.rubber, nx * (sr - 0.0006), by + ny * (sr - 0.0006), X(x), 0, 0, phi - Math.PI / 2);
        }
      }
    }
    u.silencer = sup;
    // ---- barrel: stepped (the thin cut in the middle), under the front sight into the handguard ----
    if (HI()) {
      P(g, cylZ(L(9.5), L(9.5), X(310) - X(262)), G.steel, 0, by, zc(262, 310));
      P(g, cylZ(L(8), L(8), X(353) - X(310)), G.steel, 0, by, zc(310, 353));
      P(g, cylZ(L(9.5), L(9.5), X(458) - X(353)), G.steel, 0, by, zc(353, 458));
    } else P(g, cylZ(L(9), L(9), X(458) - X(262)), G.steel, 0, by, zc(262, 458));
    D(g, cylZ(L(10.5), L(9.5), L(4), 12), G.steel, 0, by, X(355));                   // the step's shoulder
    // ---- front sight: solid base round the barrel, two thin ears with the post between them, bayonet lug, sling swivel ----
    P(g, profile('m4sfsb', pp([[398, 128], [398, 104], [401, 92], [448, 92], [452, 102], [452, 128]]), 0.026, 0.003), G.blued);
    if (HI()) for (const sx of [-1, 1]) P(g, profile('m4sear', pp([[400, 94], [400, 55], [404, 46], [415, 46], [418, 52], [450, 96]]), 0.004, 0.0012,
      [pp([[406, 63], [406, 90], [433, 90]])]), G.blued, 0.0105 * sx);
    else P(g, profile('m4sfront', pp([[400, 94], [400, 55], [404, 46], [415, 46], [418, 52], [450, 96]]), 0.024, 0), G.blued);
    P(g, rbox(0.005, L(18), 0.005, 0.0015), G.blued, 0, Yp(57), X(409));              // post
    D(g, cylZ(0.0045, 0.0045, 0.003, 10), G.blued, 0, Yp(48), X(409));              // post tip
    D(g, rbox(0.012, L(12), L(16), 0.002), G.blued, 0, Yp(133), X(404));              // bayonet lug
    // ---- round ribbed handguard between its front cap and the delta ring ----
    const hr = L(28.5), hy = Yp(117);
    D(g, cylZ(L(25), L(25), X(459) - X(449), 16), G.steel, 0, hy, zc(449, 459));      // front cap
    P(g, cylZ(hr, hr, X(623) - X(458), 16), G.poly, 0, hy, zc(458, 623));
    if (HI()) {
      for (let x = 466; x < 618; x += 13.4) P(g, cylZ(hr + 0.0012, hr + 0.0012, L(7), 16), G.poly, 0, hy, X(x + 3.5));   // the rings round it
      P(g, rbox(0.004, 0.004, X(620) - X(462), 0.0015), G.poly, 0, hy + hr + 0.001, zc(462, 620));                       // the seam on top
    }
    P(g, cylZ(L(33), L(33), X(636) - X(622), 16), G.blued, 0, hy, zc(622, 636));     // delta ring
    D(g, cylZ(L(30), L(30), L(3), 16), G.blued, 0, hy, X(631));
    // ---- upper receiver with the carry handle on top (the rear sight in its back), charging handle, port, forward assist ----
    P(g, profile('m4supper', pp([[634, 98], [634, 135], [838, 135], [841, 128], [841, 101], [836, 97]]), 0.046, 0.004), G.dark);
    P(g, profile('m4shbase', pp([[634, 103], [634, 87], [643, 86], [652, 92], [781, 92], [787, 84], [821, 84], [828, 93], [828, 103]]), 0.036, 0.002), G.dark);   // the handle's wide base, seated in the receiver
    P(g, profile('m4shandle', pp([[634, 103], [634, 68], [638, 61], [645, 57], [786, 43], [794, 45], [819, 81], [828, 93], [828, 103]]), 0.024, 0.004,
      [pp([[643, 70], [646, 66], [652, 64], [778, 61], [783, 64], [783, 88], [779, 92], [650, 92], [644, 88]])]), G.dark);
    D(g, rbox(0.004, L(8), L(26), 0.0012), G.blued, 0, Yp(70), X(800), 0.32, 0, 0);   // rear sight aperture plate
    D(g, cylZ(L(5), L(5), 0.032, 12), G.blued, 0, Yp(57), X(791), 0, Math.PI / 2, 0); // windage drum
    D(g, cylZ(L(4.5), L(4.5), 0.03, 10), G.blued, 0, Yp(86), X(812), 0, Math.PI / 2, 0); // elevation drum
    if (HI()) {
      P(g, rbox(0.003, L(16), L(78), 0.001), G.dark, 0.0245, Yp(112), X(770));        // ejection port cover (right side)
      P(g, rbox(0.006, L(8), L(10), 0.0015), G.dark, 0.0255, Yp(103), X(820));         // brass deflector
      P(g, rbox(0.002, L(4), X(838) - X(640), 0.0008), G.dark, 0.0232, Yp(126), zc(640, 838));   // the step along each side
      P(g, rbox(0.002, L(4), X(838) - X(640), 0.0008), G.dark, -0.0232, Yp(126), zc(640, 838));
    }
    D(g, cylZ(L(7), L(7), 0.012, 10), G.dark, 0.026, Yp(108), X(828));               // forward assist
    chargingHandle(g, u, 0, Yp(97), X(838), 0.05, h => {
      P(h, rbox(0.034, 0.009, 0.014, 0.003), G.dark, 0, 0.002, 0.01);                  // T-handle
      P(h, rbox(0.012, 0.007, 0.06, 0.002), G.dark, 0, 0.002, -0.02);
    });
    // ---- lower receiver: pivot lug, flared magazine well, trigger guard, bolt catch, selector, pins ----
    P(g, profile('m4slower', pp([[634, 133], [634, 150], [646, 154], [646, 192], [650, 197], [717, 209], [721, 201], [721, 172],
      [780, 172], [826, 170], [836, 152], [841, 133]]), 0.044, 0.004), G.dark);
    P(g, profile('m4sguard', pp([[721, 170], [721, 203], [726, 208], [779, 207], [783, 200], [783, 170]]), 0.03, 0.002,
      [pp([[727, 175], [727, 199], [730, 202], [774, 202], [777, 199], [777, 175]])]), G.dark);
    trigger(g, X(760), Yp(181));
    P(g, rbox(0.006, L(18), L(10), 0.002), G.dark, -0.024, Yp(150), X(727));           // bolt catch (left side)
    u.boltCatch = V(-0.028, Yp(150), X(727));
    D(g, cylZ(L(6), L(6), 0.004, 10), G.blued, 0.0235, Yp(160), X(705), 0, Math.PI / 2, 0);   // magazine release (right side)
    D(g, rbox(0.004, L(6), L(26), 0.0015), G.blued, -0.0235, Yp(152), X(800), 0.3, 0, 0);    // selector lever (left side)
    D(g, cylZ(L(6), L(6), 0.0048, 10), G.blued, -0.0225, Yp(152), X(791), 0, Math.PI / 2, 0);
    if (HI()) for (const [x, y] of [[641, 141], [832, 143], [748, 158], [770, 158]]) P(g, cylZ(L(3.5), L(3.5), 0.047, 8), G.steel, 0, Yp(y), X(x), 0, Math.PI / 2, 0);   // pins
    // ---- A2 pistol grip with its finger nub, a ribbed back strap ----
    P(g, profile('m4sgrip', pp([[779, 165], [783, 200], [788, 222], [784, 229], [791, 237], [800, 254], [809, 271], [818, 287], [866, 277],
      [857, 250], [843, 214], [833, 190], [827, 165]]), 0.03, 0.006), G.poly);
    D(g, rbox(0.0316, L(62), L(24), 0.003), G.poly, 0, Yp(234), X(823), -0.38, 0, 0);   // the chequered side panels
    // ---- buffer tube with its end plate and castle nut, the collapsible stock ----
    D(g, cylZ(L(20), L(20), X(866) - X(840), 14), G.blued, 0, Yp(119), zc(840, 866));
    D(g, cylZ(L(21.5), L(21.5), L(6), 14), G.blued, 0, Yp(119), X(862));
    P(g, cylZ(L(17), L(17), X(1000) - X(HI() ? 864 : 840)), G.dark, 0, Yp(119.5), zc(HI() ? 864 : 840, 1000));
    P(g, cylZ(L(21.5), L(21.5), X(1118) - X(958), 16), G.poly, 0, Yp(121), zc(958, 1118));
    P(g, profile('m4sstock', pp([[958, 124], [958, 146], [988, 148], [992, 163], [1068, 190], [1118, 206], [1124, 200], [1124, 121], [1100, 108]]), 0.038, 0.005), G.poly);
    P(g, profile('m4spad', pp([[1116, 96], [1126, 100], [1128, 204], [1122, 210], [1116, 207]]), 0.042, 0.004), G.rubber);
    D(g, profile('m4slever', pp([[990, 150], [1027, 152], [1030, 160], [996, 165]]), 0.03, 0.002), G.poly);   // release lever
    D(g, cylY(L(3), L(3), L(10), 8), G.steel, 0, Yp(173), X(1020));
    D(g, profile('m4ssling', pp([[1072, 101], [1076, 92], [1121, 92], [1125, 101], [1119, 101], [1116, 96], [1080, 96], [1078, 101]]), 0.006, 0.0012), G.blued);
    straightMagM4(g, u, X, Yp);
    u.grip = V(0, -0.07, 0.04); u.gripTilt = 0.32;
    u.fore = V(0, -0.025, X(525)); u.foreKind = 'under';
    u.muzzleAt = V(0, by, X(49));                                                     // end of the suppressor
  },
  ssg08(g, u) {
    // SSG 08, drawn from the owner's four SSG 08 reference pictures (Dec 2026; the shape only, no markings, carbon weave or
    // wear): every outline is traced in the clean side picture's pixels and turned into model units by X() / Yp() (about
    // 1.13 m long), like the other remodelled guns. The grey chassis: a slim forend the barrel floats over (its two side
    // plates with the four slots cut right through, the short rail plates with their row of bolts), the deep middle with the
    // flush magazine and the trigger guard, the thin wrist sloping down to the folding hinge, then the skeleton stock (frame
    // with two windows and the diagonal strut, the brace underneath, the cheek rest on its post, the butt block, the thick
    // butt pad in three rings and the monopod under it), and the pistol grip with finger grooves. The round action, the bolt
    // shroud at the back and the bolt (handle and knob on the right), the fluted barrel with its thread collar and three-port
    // muzzle brake, the bipod folded forward under the barrel, and the scope: objective bell, tube, saddle with the elevation
    // turret and side knobs, the knurled power ring and the eyepiece, in two rings on a one-piece base. Skin slots as before:
    // grey / polyLight / poly = furniture (chassis, plates, stock, grip), blued = body (action, bolt shroud), barrel / steel =
    // metal (barrel, bolt, trigger, monopod post, inner bipod legs), dark = detail (rail, rings, brake, hinge, bipod, screws),
    // optic = the scope, rubber = butt pad and feet, the magazine group = mag. Small bits are detail-only (D), so Low stays
    // light. The bore stays where it was (y 0.038) and the trigger about where it was, so the gun sits on screen as before.
    u.kind = 'sniper';
    const S = 0.00105;                                                                 // model units per photo pixel
    const X = x => (x - 752) * S, Yp = y => 0.038 - (y - 332.5) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const by = Yp(332.5), W = 0.05;                                                    // bore height, chassis width
    const side = (fn) => { for (const sx of [-1, 1]) fn(sx); };
    const knob = (parent, m, x, y, z, r, len, seg = 12) => P(parent, cylZ(r, r, len, seg), m, x, y, z, 0, Math.PI / 2, 0);
    const tube = (m, x0, x1, r0, r1 = r0, y = by, seg = 16, parent = g) => P(parent, cylZ(L(r1), L(r0), X(x1) - X(x0), seg), m, 0, y, (X(x0) + X(x1)) / 2);
    // a round part turned about a line along the gun: points [radius px, x px] from front to back
    const turned = (key, pts, seg = 24) => cached(`ssgla|${key}`, () => {
      const geo = new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(L(r), X(x))), HI() ? seg : 10);
      geo.rotateX(Math.PI / 2);
      return geo;
    });
    const slot = (x0, x1, y0, y1) => { const r = (y1 - y0) / 2, cy = (y0 + y1) / 2, a = [];   // a rounded slot (a hole), points along its outline
      for (let i = 0; i <= 4; i++) { const t = -Math.PI / 2 + Math.PI * i / 4; a.push([x1 - r + r * Math.cos(t), cy + r * Math.sin(t)]); }
      for (let i = 0; i <= 4; i++) { const t = Math.PI / 2 + Math.PI * i / 4; a.push([x0 + r + r * Math.cos(t), cy + r * Math.sin(t)]); }
      return pp(a); };
    const SLOTS = [[353, 382], [400, 428], [443, 470], [489, 517]];
    // ---- chassis: forend, the deep middle (magazine well, trigger guard), the wrist down to the hinge ----
    P(g, profile('ssgchassis', pp([[322, 343], [552, 343], [742, 344], [776, 346], [800, 352], [850, 362], [893, 370], [893, 392], [850, 396], [807, 397],
      [807, 422], [802, 426], [742, 426], [738, 429], [656, 429], [656, 421], [614, 421], [614, 429], [600, 429], [594, 426], [588, 420], [565, 400], [545, 383],
      [540, 381], [328, 381], [322, 377], [320, 370], [320, 348]]), W, 0.004,
    [pp([[743, 400], [792, 400], [796, 404], [796, 417], [792, 421], [747, 421], [743, 417]]), ...(HI() ? SLOTS.map(([a, b]) => slot(a, b, 368, 374.5)) : [])]), G.grey);
    // the side plates low on the forend (the slots go through them too) and the short rail plates above them
    side(sx => {
      P(g, profile('ssgplate', pp([[330, 368], [335, 364.5], [530, 364.5], [547, 381.5], [328, 381.5]]), 0.003, 0.001, HI() ? SLOTS.map(([a, b]) => slot(a, b, 368, 374.5)) : null),
        G.polyLight, (W / 2 + 0.0012) * sx, 0, 0);
      D(g, profile('ssgrailpl', pp([[410, 352], [416, 345], [527, 345], [533, 352], [527, 360], [416, 360]]), 0.003, 0.001), G.polyLight, (W / 2 + 0.0012) * sx, 0, 0);
      if (HI()) {
        for (let i = 0; i < 9; i++) P(g, sbox(0.0018, L(4), L(4)), G.dark, (W / 2 + 0.0032) * sx, Yp(348.5), X(421 + i * 13.4));   // bolt heads along the rail plate
        for (const x of [342, 392, 436, 482, 524]) P(g, sbox(0.0016, L(3.5), L(3.5)), G.dark, (W / 2 + 0.0032) * sx, Yp(377.5), X(x));   // screws along the plate
        for (const [x, y] of [[620, 360], [700, 360], [760, 356]]) knob(g, G.dark, (W / 2 + 0.0004) * sx, Yp(y), X(x), L(3), 0.0016, 8);
      }
    });
    // pistol grip (finger grooves down the front) and the trigger
    P(g, profile('ssggrip', pp([[805, 397], [851, 397], [858, 418], [865, 438], [877, 451], [889, 461], [893, 467], [891, 473], [874, 484], [851, 494], [845, 493], [839, 484],
      [831, 474], [826, 465], [828, 456], [822, 450], [818, 442], [820, 434], [815, 428], [811, 420], [812, 412], [808, 405]]), 0.032, 0.006), G.poly);
    P(g, profile('ssgtrig', pp([[778, 399], [783, 399], [784, 405], [782, 412], [778, 418], [774, 417], [778, 411], [779, 405]]), 0.006, 0.0012), G.steel);
    // ---- stock: the folding hinge, the skeleton frame (windows, diagonal strut) over its inner panel, the brace underneath ----
    P(g, rbox(0.046, L(47), L(25), 0.004), G.dark, 0, Yp(388.5), X(905.5));
    D(g, cylY(L(4), L(4), L(5), 10), G.dark, 0, Yp(365), X(900));
    if (HI()) knob(g, G.dark, -0.0236, Yp(389), X(905.5), L(7), 0.003, 12);
    P(g, profile('ssgframe', pp([[918, 372], [1020, 372], [1020, 410], [924, 410], [918, 404]]), 0.04, 0.003,
      [pp([[923, 377], [957, 377], [976, 403], [923, 403]]), pp([[966, 377], [1016, 377], [1016, 403], [985, 403]])]), G.polyLight);
    P(g, profile('ssgframein', pp([[920, 375], [1019, 375], [1019, 406], [920, 406]]), 0.026, 0.001), G.grey);
    {
      const [x0, y0, x1, y1] = [918, 411, 1022, 446];
      const dz = X(x1) - X(x0), dy = Yp(y1) - Yp(y0), len = Math.hypot(dz, dy), a = Math.atan2(dy, dz);
      P(g, rbox(0.012, L(4.5), len, 0.0015), G.polyLight, 0, (Yp(y0) + Yp(y1)) / 2, (X(x0) + X(x1)) / 2, -a, 0, 0);
    }
    // cheek rest on its post, the butt block, the butt pad in three rings, the monopod under the butt
    P(g, profile('ssgcheek', pp([[887, 333], [890, 327], [897, 325], [1005, 325], [1011, 328], [1013, 334], [1013, 348], [1009, 353], [895, 353], [889, 350]]), 0.044, 0.006), G.polyLight);
    P(g, sbox(0.022, L(20), L(23)), G.dark, 0, Yp(362.5), X(971.5));
    P(g, profile('ssgbutt', pp([[1020, 352], [1070, 352], [1070, 455], [1032, 455], [1020, 446]]), 0.05, 0.004), G.grey);
    P(g, profile('ssgbcore', pp([[1066, 350], [1100, 350], [1100, 454], [1066, 454]]), 0.044, 0.002), G.dark);
    for (const [x0, x1] of [[1066, 1079], [1081, 1094]]) P(g, profile(`ssgring${x0}`, pp([[x0, 349], [x1, 347], [x1, 457], [x0, 456]]), 0.054, 0.004), G.polyLight);
    P(g, profile('ssgpad', pp([[1096, 346], [1116, 345], [1123, 350], [1126, 362], [1126, 440], [1123, 452], [1116, 458], [1096, 457]]), 0.056, 0.008), G.rubber);
    P(g, cylY(L(3.6), L(3.6), L(40), 10), G.steel, 0, Yp(475), X(1048.5));
    D(g, cylY(L(6), L(6), L(6), 12), G.dark, 0, Yp(458), X(1048.5));
    P(g, cylY(L(11.5), L(11.5), L(12), 16), G.rubber, 0, Yp(500), X(1048.5));
    // ---- action: the round receiver, its front ring, the bolt shroud's slot; scope base on top ----
    tube(G.blued, 552, 742, 10.6, 10.6, Yp(331), 18);
    if (HI()) {
      tube(G.blued, 549, 553, 9.5, 10.6, Yp(331), 18);
      P(g, sbox(0.002, L(12), L(58)), G.dark, 0.0105, Yp(327), X(672));         // ejection port (right)
      P(g, sbox(0.003, L(5), L(12)), G.dark, -0.0102, Yp(334), X(722));          // bolt release (left)
    }
    P(g, profile('ssgbase', pp([[559, 320], [566, 313], [706, 313], [712, 320]]), 0.02, 0.0015), G.dark);
    if (HI()) for (let i = 0; i < 11; i++) P(g, sbox(0.022, L(2.5), L(4)), G.dark, 0, Yp(313), X(574 + i * 12.4));
    // ---- barrel (fluted down the middle), the thread collar and the three-port muzzle brake ----
    tube(G.barrel, 130, 175, 7.6, 7.8);
    {
      const R = L(7.9), d = L(1.3), n = HI() ? 6 : 0, pts = [];
      if (n) for (let i = 0; i < n; i++) {                                            // six flutes round the barrel
        const a0 = (i / n) * Math.PI * 2;
        for (const [da, rr] of [[0, R], [0.55, R], [0.62, R - d], [0.43 * Math.PI * 2 / n + 0.42, R - d], [Math.PI * 2 / n - 0.08, R]]) pts.push([rr * Math.cos(a0 + da), rr * Math.sin(a0 + da)]);
      }
      if (n) P(g, prismZ('ssgflute', pts, X(505) - X(175)), G.barrel, 0, by, (X(175) + X(505)) / 2);
      else tube(G.barrel, 175, 505, 7.9);
    }
    tube(G.barrel, 505, 552, 7.9, 8.6);
    tube(G.dark, 99, 130, 10.5, 10.5, by, 18);
    if (HI()) tube(G.dark, 96, 99.5, 9, 10.5, by, 18);
    tube(G.dark, 54, 96, 11, 11, by, 18);
    if (HI()) {
      tube(G.dark, 52, 54.5, 9, 11, by, 18);
      for (const x of [57, 69, 80]) P(g, sbox(L(23), L(8), L(6)), G.rubber, 0, by, X(x + 3));   // ports through the brake
      P(g, cylZ(L(5), L(5), 0.0016, 12), G.rubber, 0, by, X(52) - 0.0007);
    }
    // ---- scope: objective bell, tube, power ring and eyepiece in one turned piece; saddle, turrets and knobs; two rings on the base ----
    const sy = Yp(284.5);
    if (!HI()) P(g, turned('scopeLo', [[20, 494], [23.5, 494], [23.5, 552], [15, 590], [15, 726], [18.5, 726], [18.5, 800], [16, 800]]), G.optic, 0, sy, 0);
    else P(g, turned('scope', [[20, 494], [23.5, 494], [23.5, 500], [23, 502], [23, 552], [20.5, 565], [18.3, 575], [16, 585], [15, 592], [15, 726], [18.5, 727], [18.5, 741],
      [18, 742], [18, 795], [18.5, 797], [18.5, 800], [16, 800]]), G.optic, 0, sy, 0);
    P(g, cylZ(L(20.5), L(20.5), 0.003, 24), G.glass, 0, sy, X(495));
    P(g, cylZ(L(16), L(16), 0.003, 20), G.glass, 0, sy, X(799));
    P(g, rbox(0.03, L(38), L(34), 0.006), G.optic, 0, sy, X(647));                      // turret saddle
    P(g, cylY(L(14.5), L(14.5), L(11), 20), G.optic, 0, Yp(254), X(647));              // elevation turret
    D(g, cylY(L(11), L(11), L(4), 16), G.optic, 0, Yp(261), X(647));
    knob(g, G.optic, -0.0175, sy, X(647), L(14.5), 0.008, 20);                           // side knob (left)
    D(g, cylZ(L(10), L(10), 0.008, 16), G.optic, 0.017, sy, X(647), 0, Math.PI / 2, 0);   // windage knob (right)
    if (HI()) knob(g, G.optic, -0.0145, sy, X(710.5), L(13), 0.007, 18);                 // the round knob behind the rear ring (left)
    if (HI()) {
      for (const y of [251.5, 256.5]) P(g, cylY(L(15.3), L(15.3), L(1.6), 20), G.optic, 0, Yp(y), X(647));
      for (const x of [730, 734, 738]) P(g, cylZ(L(19.3), L(19.3), L(1.6), 20), G.optic, 0, sy, X(x));
      P(g, cylZ(L(23.6), L(23.6), L(3), 24), G.optic, 0, sy, X(497));
    }
    for (const [x0, x1] of [[597, 614], [679, 696]]) {
      const zc = (X(x0) + X(x1)) / 2, len = X(x1) - X(x0);
      P(g, cylZ(L(17), L(17), len, 18), G.dark, 0, sy, zc);                              // the ring round the tube
      P(g, sbox(0.02, Yp(296) - Yp(314), len), G.dark, 0, (Yp(296) + Yp(314)) / 2, zc);   // its upright down to the base
      if (HI()) side(sx => knob(g, G.dark, 0.0102 * sx, Yp(305), zc, L(2.5), 0.0016, 8));
    }
    // ---- bolt: body inside the action, the shroud at the back, the handle and knob on the right (slides back when worked) ----
    const bolt = new THREE.Group(); bolt.position.set(0, by, X(742)); g.add(bolt);
    const bq = a => a.map(([x, y]) => [X(x) - X(742), Yp(y) - by]);
    D(bolt, cylZ(0.0085, 0.0085, 0.12, 14), G.steel, 0, Yp(331) - by, -0.06);
    P(bolt, profile('ssgshroud', bq([[742, 345], [742, 321], [752, 322], [762, 326], [770, 332], [775, 339], [776, 345]]), 0.022, 0.004), G.blued);
    const hx = 0.036, hy = -0.016, hz = -0.006;
    const hl = Math.hypot(hx - 0.008, hy);
    P(bolt, cylY(0.0032, 0.004, hl, 10), G.steel, (0.008 + hx) / 2, hy / 2, hz, 0, 0, Math.atan2(-(hx - 0.008), hy));
    if (HI()) P(bolt, sphere(0.0085), G.dark, hx, hy, hz);
    else P(bolt, cylZ(0.0085, 0.0085, 0.014, 8), G.dark, hx, hy, hz);
    u.bolt = bolt; u.stroke = 0.08;
    // ---- magazine: flush in the chassis, only its floorplate shows (pivot = top of the magazine) ----
    const m = magGroup(g, 0, Yp(352), X(635), 0);
    const mq = a => a.map(([x, y]) => [X(x) - X(635), Yp(y) - Yp(352)]);
    P(m, profile('ssgmag', mq([[616, 352], [654, 352], [654, 421], [616, 421]]), 0.032, 0.003), G.dark);
    P(m, profile('ssgmagfp', mq([[614.5, 420], [655.5, 420], [655.5, 427], [653, 429.5], [617, 429.5], [614.5, 427]]), 0.04, 0.0015), G.dark);
    topRound(m, 0.06, 0.0052, 0.004, 0.0042);
    u.mag = m;
    // ---- bipod folded forward under the barrel: the pivot block on the forend's nose, the knuckle, two legs (sleeve, inner leg, rubber foot) ----
    P(g, rbox(0.03, L(24), L(26), 0.004), G.dark, 0, Yp(367), X(302));
    P(g, rbox(0.036, L(23), L(40), 0.005), G.dark, 0, Yp(394), X(290));
    D(g, cylX(L(10), 0.04, 14), G.dark, 0, Yp(394), X(296));
    // the legs lie forward from the knuckle, splayed a little apart (each turned 0.14 rad outward)
    const ly = Yp(395.5), kz = X(282);
    for (const sx of HI() ? [-1, 1] : [0]) {
      const ry = -sx * 0.14, dx = -Math.sin(ry), dz = -Math.cos(ry);                       // the leg's forward direction
      const leg = (geo, m, x0, x1, order) => {                                            // a part along the leg from x0 to x1 px (photo x)
        const t = (kz - (X(x0) + X(x1)) / 2), mesh = P(g, geo, m, 0.0105 * sx + dx * t, ly, kz + dz * t, 0, ry, 0);
        if (order) { mesh.rotation.order = 'YXZ'; mesh.rotation.x = Math.PI / 2; }
        return mesh;
      };
      leg(cylZ(L(4.8), L(4.8), X(282) - X(252), 10), G.dark, 252, 282);
      leg(cylZ(L(3.6), L(3.6), X(252) - X(177), 10), G.steel, 177, 252);
      if (HI()) leg(cylZ(L(5), L(5), L(4), 10), G.dark, 248, 252);
      if (HI()) leg(capsule(L(5.5), X(177) - X(160), 10), G.rubber, 160, 177, true);
      else leg(cylZ(L(5.5), L(5.5), X(177) - X(157), 8), G.rubber, 157, 177);
    }
    u.grip = V(0, Yp(422), X(826)); u.gripTilt = 0.35;
    u.fore = V(0, Yp(386), X(500)); u.foreKind = 'under';
    u.charge = V(hx, by + hy, X(742) + hz);
    u.muzzleAt = V(0, by, X(52));
  },
  awp(g, u) {
    // AWP, drawn from the owner's four AWP reference pictures (Dec 2026; the shape only, no markings or wear): every outline
    // is traced in the large clean side picture's pixels and turned into model units by X() / Yp() (about 1.17 m long), like
    // the other remodelled guns. The olive thumbhole chassis: a long forend with a channel the barrel floats in (side walls,
    // the long groove down each side, the sling loop at its nose), the bedding under the action, the magazine well, the trigger
    // guard and pistol grip round the thumbhole, the straight top running back to the squared butt with its raised cheek rest,
    // the lower rear block and the thick rubber butt pad. The round action under its long rail, the bolt shroud at the back
    // and the bolt (handle and knob on the right, worked by the right hand), the slanted box magazine, the thin barrel with its
    // collar and slotted muzzle brake, the folded bipod under the forend (legs, locking sleeves, rubber feet, its spring up to
    // the forend), and the long scope: objective bell, tube, saddle with the elevation turret on top and the big side knob,
    // power ring and eyepiece, on two rings. Skin slots: olive / green = furniture (chassis, grip, cheek rest frame), blued =
    // body (action, bolt shroud), barrel / steel = metal (barrel, bolt, trigger, spring, inner bipod legs), dark = detail
    // (rail, rings, brake, bipod, screws), optic = the scope, rubber = cheek pad, butt pad and feet, the magazine group = mag.
    // Small bits are detail-only (D), so Low stays light. The bore stays where it was (y 0.048) and the trigger about where it
    // was, so the gun sits on screen as before.
    u.kind = 'sniper';
    const S = 0.00068;                                                                 // model units per photo pixel
    const X = x => (x - 1200) * S, Yp = y => 0.048 - (y - 489) * S, L = px => px * S;
    const pp = a => a.map(([x, y]) => [X(x), Yp(y)]);
    const by = Yp(489), W = 0.056;                                                     // bore height, chassis width
    const side = (fn) => { for (const sx of [-1, 1]) fn(sx); };
    const knob = (parent, m, x, y, z, r, len, seg = 12) => P(parent, cylZ(r, r, len, seg), m, x, y, z, 0, Math.PI / 2, 0);
    const tube = (m, x0, x1, r0, r1 = r0, y = by, seg = 18, parent = g) => P(parent, cylZ(L(r1), L(r0), X(x1) - X(x0), seg), m, 0, y, (X(x0) + X(x1)) / 2);
    // a round part turned about the bore line: points [radius px, x px] from front to back
    const turned = (key, pts, seg = 24) => cached(`awpla|${key}`, () => {
      const geo = new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(L(r), X(x))), HI() ? seg : 10);
      geo.rotateX(Math.PI / 2);
      return geo;
    });
    // ---- chassis: forend (its floor; the side walls make the barrel channel), bedding, magazine well, the bar over the thumbhole, butt ----
    P(g, profile('awpstock', pp([[657, 512], [659, 507], [664, 505], [975, 505], [977, 493], [1238, 493], [1240, 511], [1293, 511], [1297, 507], [1452, 503], [1693, 503],
      [1693, 670], [1625, 670], [1617, 660], [1611, 642], [1606, 626], [1598, 620], [1513, 620], [1470, 606], [1445, 596], [1439, 592], [1439, 575], [1430, 558], [1410, 550],
      [1380, 549], [1356, 553], [1300, 557], [1203, 557], [1203, 591], [1180, 591], [1180, 580], [1068, 580], [1060, 578], [1030, 575], [1000, 566], [965, 553], [950, 551],
      [668, 551], [660, 548], [657, 542]]), W, 0.006), G.olive);
    side(sx => P(g, profile('awpwall', pp([[657, 503], [659, 496], [664, 493], [977, 493], [977, 508], [657, 508]]), 0.0125, 0.003), G.olive, (W / 2 - 0.00625) * sx, 0, 0));
    // pistol grip and trigger guard round the thumbhole (narrower than the chassis, so the hole has its step)
    P(g, profile('awpgrip', pp([[1290, 552], [1300, 552], [1350, 553], [1351, 565], [1351, 585], [1359, 605], [1381, 620], [1404, 623], [1430, 612], [1439, 592], [1470, 604],
      [1513, 618], [1507, 632], [1484, 650], [1450, 664], [1413, 671], [1384, 678], [1360, 687], [1322, 687], [1317, 683], [1313, 650], [1306, 616], [1300, 602], [1290, 606]]), 0.038, 0.007), G.olive);
    P(g, profile('awpguard', pp([[1203, 552], [1300, 552], [1300, 602], [1296, 612], [1288, 617], [1222, 617], [1210, 612], [1204, 602], [1203, 591]]), 0.032, 0.0022,
    [pp([[1207, 559], [1212, 556], [1288, 556], [1293, 561], [1293, 597], [1287, 605.5], [1215, 605.5], [1207, 600]])]), G.olive);
    P(g, profile('awptrig', pp([[1252, 557], [1258, 557], [1259, 575], [1256, 592], [1250, 601], [1246, 599], [1251, 588], [1253, 572]]), 0.006, 0.0012), G.steel);
    if (HI()) {
      side(sx => {
        // the long groove down each side of the forend, the screws along the chassis
        P(g, sbox(0.0016, L(14), X(958) - X(668)), G.olive, (W / 2 + 0.0002) * sx, Yp(510.5), (X(668) + X(958)) / 2);
        P(g, sbox(0.0012, L(1.6), X(956) - X(670)), G.green, (W / 2 + 0.0008) * sx, Yp(504.5), (X(670) + X(956)) / 2);
        for (const [x, y] of [[717, 532], [867, 532], [1025, 546], [1192, 541], [1361, 527], [1520, 527], [1588, 527], [1609, 527], [1665, 605]]) knob(g, G.dark, (W / 2 + 0.0004) * sx, Yp(y), X(x), L(5), 0.0016, 10);
        knob(g, G.dark, (0.019 + 0.0004) * sx, Yp(654), X(1349), L(5), 0.0016, 10);
      });
      P(g, rbox(W + 0.0012, L(44), L(36), 0.002), G.dark, 0, Yp(529), X(1672));           // the butt's adjuster window
      P(g, sbox(W + 0.002, L(4), L(10)), G.steel, 0, Yp(522), X(1683));
      P(g, sbox(0.03, L(4), L(30)), G.dark, 0, Yp(517), X(680));                  // sling loop in the forend's nose
    }
    // cheek rest on top of the butt (two slots in its sides), the spacer and the thick rubber butt pad
    P(g, profile('awpcheek', pp([[1452, 503], [1453, 492], [1459, 483], [1470, 478], [1683, 478], [1691, 483], [1695, 492], [1695, 503]]), 0.046, 0.005), G.rubber);
    if (HI()) for (const x of [1496, 1634]) P(g, sbox(0.0475, L(5), L(30)), G.dark, 0, Yp(491), X(x));
    P(g, sbox(0.05, L(178), L(4)), G.dark, 0, Yp(589), X(1695));
    P(g, profile('awppad', pp([[1696, 487], [1772, 489], [1779, 494], [1783, 505], [1783, 665], [1780, 683], [1696, 683]]), 0.052, 0.007), G.rubber);
    // ---- action under its long rail, the recoil lug ring where the barrel meets it ----
    P(g, profile('awprcv', pp([[977, 508], [977, 474], [981, 470], [1236, 470], [1240, 474], [1240, 508]]), 0.034, 0.007), G.blued);
    if (HI()) tube(G.blued, 968, 978, 16, 16, by, 18);
    P(g, rbox(0.02, L(9), X(1240) - X(951), 0.0015), G.dark, 0, Yp(461.5), (X(951) + X(1240)) / 2);
    if (HI()) {
      for (let i = 0; i < 35; i++) P(g, sbox(0.0225, L(3), L(4)), G.dark, 0, Yp(458), X(956 + i * 8.1));
      P(g, sbox(0.002, L(12), L(72)), G.dark, 0.0171, Yp(480), X(1160));         // ejection port (right)
      P(g, sbox(0.003, L(6), L(14)), G.dark, -0.0172, Yp(490), X(1185));          // bolt release (left)
    }
    // ---- barrel (thin, a little thicker at the action), its collar and the slotted muzzle brake ----
    tube(G.barrel, 133, 977, 12.5, 14, by, 18);
    tube(G.dark, 100, 133, 17, 17, by, 20);
    tube(G.dark, HI() ? 77 : 56, 100, 12.5, 12.5, by, 18);
    if (HI()) {
      tube(G.dark, 68, 77, 9.5, 9.5, by, 16);
      tube(G.dark, 58, 68, 11, 11, by, 18);
      tube(G.dark, 55.5, 58, 9.5, 11, by, 18);
      tube(G.dark, 98, 101, 15, 17, by, 20); tube(G.dark, 132, 135, 17, 14, by, 20);
      for (const x of [81, 89]) P(g, sbox(L(27), L(5), L(4)), G.rubber, 0, by, X(x));     // ports through the brake
      knob(g, G.dark, 0, by - L(17), X(116), L(3.5), 0.004, 10).rotation.set(Math.PI / 2, 0, 0);
      P(g, cylZ(L(6), L(6), 0.0016, 12), G.rubber, 0, by, X(55.5) - 0.0007);
    }
    // ---- scope: objective bell, tube, power ring and eyepiece in one turned piece; saddle and turrets; two rings on the rail ----
    const sy = Yp(410);
    if (!HI()) P(g, turned('scopeLo', [[33, 889], [39.5, 889], [39.5, 956], [21, 1028], [21, 1236], [27.5, 1238], [27.5, 1352], [23, 1352]]), G.optic, 0, sy, 0);
    else P(g, turned('scope', [[33, 889], [39.5, 889], [39.5, 904], [38.5, 906], [38.5, 956], [32, 980], [25, 1008], [21, 1028], [21, 1236], [27.5, 1238], [27.5, 1280],
      [26.5, 1282], [26.5, 1338], [27.5, 1340], [27.5, 1352], [23, 1352]]), G.optic, 0, sy, 0);
    P(g, cylZ(L(33), L(33), 0.003, 24), G.glass, 0, sy, X(892));
    P(g, cylZ(L(23), L(23), 0.003, 20), G.glass, 0, sy, X(1349));
    P(g, rbox(0.034, L(50), L(48), 0.006), G.optic, 0, sy, X(1122));                     // turret saddle
    P(g, cylY(L(19), L(19), L(36), 20), G.optic, 0, Yp(364), X(1119));                  // elevation turret
    D(g, cylY(L(15), L(15), L(5), 16), G.optic, 0, Yp(384), X(1119));
    knob(g, G.optic, -0.0225, sy, X(1122), L(26), 0.011, 24);                            // big side knob (left)
    D(g, cylZ(L(16), L(16), 0.01, 16), G.optic, 0.0215, sy, X(1122), 0, Math.PI / 2, 0);   // windage knob (right)
    if (HI()) {
      for (const y of [352, 362, 372]) P(g, cylY(L(20.5), L(20.5), L(3), 20), G.optic, 0, Yp(y), X(1119));
      knob(g, G.optic, -0.0285, sy, X(1122), L(20), 0.0016, 20);
      for (const x of [1247, 1256, 1265, 1274]) P(g, cylZ(L(28.6), L(28.6), L(3.5), 20), G.optic, 0, sy, X(x));
      P(g, cylZ(L(40.5), L(40.5), L(5), 24), G.optic, 0, sy, X(894));
    }
    for (const [x0, x1] of [[1054, 1082], [1164, 1195]]) {
      const zc = (X(x0) + X(x1)) / 2, len = X(x1) - X(x0);
      P(g, cylZ(L(25), L(25), len, 20), G.dark, 0, sy, zc);                              // the ring round the tube
      P(g, rbox(0.022, Yp(432) - Yp(457), len, 0.003), G.dark, 0, (Yp(432) + Yp(457)) / 2, zc);   // its base down to the rail
      if (HI()) side(sx => {
        for (const y of [396, 424]) knob(g, G.dark, (L(25) + 0.0006) * sx, Yp(y), zc, L(4), 0.002, 8);
        knob(g, G.dark, 0.0116 * sx, Yp(449), zc, L(5), 0.002, 10);                      // cross bolt
      });
    }
    // ---- bolt: body inside the action, the shroud at the back, the handle and knob on the right (slides back when worked) ----
    const bolt = new THREE.Group(); bolt.position.set(0, by, X(1222)); g.add(bolt);
    const bq = a => a.map(([x, y]) => [X(x) - X(1222), Yp(y) - by]);
    P(bolt, cylZ(0.0085, 0.0085, 0.14, 14), G.steel, 0, 0, -0.07);
    P(bolt, profile('awpshroud', bq([[1240, 511], [1240, 474], [1244, 469], [1288, 469], [1293, 474], [1293, 511]]), 0.032, 0.005), G.blued);
    D(bolt, rbox(0.0326, L(20), L(32), 0.002), G.dark, 0, Yp(489) - by, X(1268) - X(1222));
    const hx = 0.042, hy = -0.012, hz = 0.003;
    const hl = Math.hypot(hx - 0.01, hy);
    P(bolt, cylY(0.0034, 0.0042, hl, 10), G.steel, (0.01 + hx) / 2, hy / 2, hz, 0, 0, Math.atan2(-(hx - 0.01), hy));
    if (HI()) P(bolt, sphere(0.0095), G.dark, hx, hy, hz);
    else P(bolt, cylZ(0.0095, 0.0095, 0.016, 8), G.dark, hx, hy, hz);
    u.bolt = bolt; u.stroke = 0.085;
    // ---- magazine: slanted box in front of the guard (pivot = top of the magazine) ----
    const m = magGroup(g, 0, Yp(578), X(1124), 0);
    const mq = a => a.map(([x, y]) => [X(x) - X(1124), Yp(y) - Yp(578)]);
    P(m, profile('awpmag', mq([[1068, 578], [1180, 578], [1180, 630], [1176, 636], [1072, 618], [1068, 613]]), 0.03, 0.003), G.dark);
    if (HI()) {
      P(m, profile('awpmagfp', mq([[1066, 608], [1070, 608], [1072, 618], [1176, 636], [1182, 630], [1182, 637], [1177, 641], [1071, 622], [1066, 618]]), 0.033, 0.0015), G.dark);
      for (const x of [1095, 1120, 1145]) P(m, sbox(0.0312, L(30), L(1.5)), G.dark, 0, Yp(600) - Yp(578), X(x) - X(1124));
    }
    topRound(m, 0.075, 0.0058, 0.004, 0.0045);
    u.mag = m;
    // ---- bipod folded under the forend: mount and hinge, two legs (sleeve, lock collar, inner leg, rubber foot), the spring ----
    const ly = Yp(570);
    P(g, rbox(0.03, L(12), L(55), 0.003), G.dark, 0, Yp(557), X(717));
    P(g, rbox(0.034, L(22), L(26), 0.004), G.dark, 0, Yp(570), X(703));
    side(sx => {
      const lx = 0.0115 * sx;
      P(g, cylZ(L(7), L(7), X(700) - X(560), 12), G.dark, lx, ly, (X(560) + X(700)) / 2);
      P(g, cylZ(L(5), L(5), X(562) - X(450), 10), G.steel, lx, ly, (X(450) + X(562)) / 2);
      if (HI()) P(g, capsule(L(10), X(450) - X(425), 10), G.rubber, lx, ly, (X(425) + X(450)) / 2).rotation.set(Math.PI / 2, 0, 0);
      else P(g, cylZ(L(10), L(10), X(450) - X(425), 8), G.rubber, lx, ly, (X(425) + X(450)) / 2);
      D(g, cylZ(L(9), L(9), X(578) - X(560), 12), G.dark, lx, ly, (X(560) + X(578)) / 2);
      D(g, sbox(0.008, L(8), L(20)), G.dark, lx, ly + L(9), X(598));
    });
    {
      const [x0, y0, x1, y1] = [625, 577, 776, 548];
      const dz = X(x1) - X(x0), dy = Yp(y1) - Yp(y0), len = Math.hypot(dz, dy), a = Math.atan2(dy, dz);
      const sx = -0.019, cz = (X(x0) + X(x1)) / 2, cy = (Yp(y0) + Yp(y1)) / 2;
      P(g, cylY(L(3.2), L(3.2), len, 8), G.steel, sx, cy, cz, Math.PI / 2 - a, 0, 0);
      if (HI()) for (let i = 0; i < 14; i++) {
        const t = (i + 0.5) / 14;
        P(g, cylY(L(5), L(5), L(2.4), 8), G.steel, sx, Yp(y0) + dy * t, X(x0) + dz * t, Math.PI / 2 - a, 0, 0);
      }
    }
    u.grip = V(0, Yp(640), X(1318)); u.gripTilt = 0.25;
    u.fore = V(0, Yp(560), X(820)); u.foreKind = 'under';
    u.charge = V(hx, by + hy, X(1222) + hz);
    u.muzzleAt = V(0, by, X(55));
  },
  // The secret spoon: a big polished serving spoon held in the fist like a knife.
  // Built standing up (handle along y, the hollow of the bowl facing +z) and tipped forward by u.rot.
  spoon(g, u) {
    const steel = G.chrome;
    // handle: a flat bar that is widest at the end and narrows to the neck
    const handle = cached('spoonHandle', () => {
      const s = new THREE.Shape();
      const half = [[-0.078, 0.012], [-0.03, 0.011], [0.04, 0.0078], [0.088, 0.005], [0.112, 0.006]];
      s.moveTo(0, -0.09);
      s.quadraticCurveTo(0.012, -0.09, half[0][1], half[0][0]);
      for (const [y, w] of half.slice(1)) s.lineTo(w, y);
      for (const [y, w] of half.slice().reverse()) s.lineTo(-w, y);
      s.quadraticCurveTo(-0.012, -0.09, 0, -0.09);
      const geo = new THREE.ExtrudeGeometry(s, HI()
        ? { depth: 0.0022, bevelEnabled: true, bevelThickness: 0.0009, bevelSize: 0.0009, bevelOffset: -0.0009, bevelSegments: 2, curveSegments: 8 }
        : { depth: 0.004, bevelEnabled: false, curveSegments: 4 });
      geo.translate(0, 0, HI() ? -0.0011 : -0.002);
      return geo;
    });
    P(g, handle, steel);
    // bowl: a thin shell (outside and inside), oval, hollow side towards +z
    const bowl = cached('spoonBowl', () => {
      const R = 0.031, d = 0.015, R2 = R - 0.0017, d2 = d - 0.0015, n = HI() ? 7 : 4, pts = [];
      for (let i = 0; i <= n; i++) { const a = i / n * Math.PI / 2; pts.push(new THREE.Vector2(R * Math.sin(a) + (i ? 0 : 1e-5), -d * Math.cos(a))); }
      pts.push(new THREE.Vector2(R - 0.0004, 0.0007), new THREE.Vector2(R2, 0.0007));
      for (let i = n; i >= 0; i--) { const a = i / n * Math.PI / 2; pts.push(new THREE.Vector2(R2 * Math.sin(a) + (i ? 0 : 1e-5), -d2 * Math.cos(a))); }
      const geo = new THREE.LatheGeometry(pts, HI() ? 22 : 10);
      geo.rotateX(Math.PI / 2);
      geo.scale(1, 1.42, 1);
      return geo;
    });
    P(g, bowl, steel, 0, 0.15, 0.0005);
    D(g, rbox(0.013, 0.004, 0.0034, 0.0012), G.grey, 0, -0.066, 0);                  // maker's stamp on the handle
    u.kind = 'melee';
    u.grip = V(0, -0.028, -0.004); u.gripTilt = 0;
    u.fore = null; u.foreKind = 'cup';
    u.muzzleAt = V(0, 0.15, 0);
    u.rot = V(-0.95, 0.25, 0.3);
  },
};

// AR-style upper/lower receivers, buffer tube, stock and grip
function arBody(g, u, key) {
  P(g, profile(key + 'lower', [[0.07, -0.012], [0.07, 0.022], [-0.12, 0.022], [-0.14, 0.005], [-0.145, -0.02], [-0.11, -0.03], [-0.045, -0.03], [-0.02, -0.012]], 0.046, 0.004), G.dark);
  P(g, profile(key + 'upper', [[0.075, 0.02], [0.075, 0.05], [-0.2, 0.05], [-0.205, 0.02]], 0.05, 0.005), G.dark);
  picatinny(g, 0.13, -0.04, 0.05, 0.022);
  D(g, rbox(0.006, 0.02, 0.06, 0.002), G.blued, 0.026, 0.035, -0.04);             // ejection port cover
  D(g, rbox(0.012, 0.016, 0.02, 0.004), G.dark, 0.026, 0.044, 0.0);               // forward assist
  chargingHandle(g, u, 0, 0.044, 0.068, 0.05, h => {
    P(h, rbox(0.036, 0.01, 0.014, 0.003), G.dark, 0, 0.004, 0.012);                   // T-handle
    P(h, rbox(0.012, 0.008, 0.06, 0.002), G.dark, 0, 0.004, -0.018);
  });
  P(g, profile(key + 'guard', [[0.0, -0.012], [-0.045, -0.03], [-0.04, -0.045], [0.02, -0.045], [0.03, -0.012]], 0.028, 0.002,
    [[[-0.004, -0.016], [-0.034, -0.03], [-0.03, -0.038], [0.014, -0.038], [0.02, -0.016]]]), G.dark);
  trigger(g, 0.0, -0.026);
  rifleGrip(g, key, G.poly);
  P(g, cylZ(0.016, 0.016, 0.17), G.dark, 0, 0.02, 0.16);                           // buffer tube
  P(g, profile(key + 'stock', [[0.15, 0.045], [0.3, 0.045], [0.31, -0.07], [0.27, -0.075], [0.2, -0.015], [0.15, -0.01]], 0.044, 0.006), G.poly);
  P(g, rbox(0.048, 0.125, 0.02, 0.006), G.rubber, 0, -0.012, 0.31);
  u.grip = V(0, -0.07, 0.04); u.gripTilt = 0.32;
  u.foreKind = 'under';
  u.charge = V(0, 0.05, 0.08);
  P(g, rbox(0.006, 0.014, 0.02, 0.002), G.dark, -0.025, 0.006, -0.03);             // bolt release (left side)
  u.boltCatch = V(-0.03, 0.006, -0.03);
}
function rifleGrip(g, key, m) {
  P(g, profile(key + 'pgrip', [[0.07, -0.012], [0.03, -0.012], [0.045, -0.13], [0.085, -0.13], [0.095, -0.02]], 0.032, 0.006), m);
}
// AK magazine: steeply curved, ribbed lengthways on both sides, a locking lug at the top front, a floor plate square
// to the curve (pivot = top of the magazine, where it meets the gun)
function akMag(g, u, zFront) {
  const N = 10, H = 0.173, curve = 0.227, D0 = 0.064, w = 0.038;
  const k1 = 0.04, k2 = 0.41;     // straight near the top, bending more towards the bottom, like the real one
  // centre line of the magazine (z, y) and its depth front-to-back; offsets are taken square to the curve
  const cz = t => D0 / 2 - t * curve * k1 - t * t * curve * k2, cy = t => -t * H;
  const at = (t, off) => {      // off: -1 = front edge … +1 = back edge
    const dz = -(curve * k1 + 2 * t * curve * k2), dy = -H, l = Math.hypot(dz, dy);
    const half = (D0 + Math.max(0, t) * 0.01) / 2;
    return [cz(t) + (-dy / l) * half * off, cy(t) + (dz / l) * half * off];
  };
  const band = (a, b, t0, t1) => {
    const pts = [];
    for (let i = 0; i <= N; i++) pts.push(at(t0 + (t1 - t0) * i / N, a));
    for (let i = N; i >= 0; i--) pts.push(at(t0 + (t1 - t0) * i / N, b));
    return pts;
  };
  const grp = magGroup(g, 0, -0.012, zFront + 0.037, 0);
  P(grp, profile('ak4mag', band(-1, 1, -0.08, 1), w, 0.004), G.steel).position.z = -0.037;
  if (HI()) for (const [a, b] of [[-0.62, -0.42], [-0.1, 0.1], [0.42, 0.62]]) P(grp, profile(`ak4rib${a}`, band(a, b, 0.1, 0.86), w + 0.004, 0.0012), G.grey).position.z = -0.037;
  P(grp, rbox(w, 0.012, 0.012, 0.003), G.blued, 0, -0.008, -0.037 + at(0.04, -1)[0] - 0.004);   // locking lug at the top front
  const [pz, py] = [cz(1), cy(1)], dz = -(curve * k1 + 2 * curve * k2);
  P(grp, rbox(w + 0.008, 0.01, D0 + 0.024, 0.004), G.blued, 0, py - 0.004, pz - 0.037, Math.atan2(-dz, H), 0, 0);   // floor plate
  topRound(grp, 0.05, 0.0058, 0.0, -0.002);
  u.mag = grp;
}
// STANAG magazine for the M4A1-S, traced from the same picture as the gun (X / Yp from its builder): a slight forward
// curve, three ribs down each side, a wider floor plate square to its slanted bottom. Pivot = the top, inside the well.
function straightMagM4(g, u, X, Yp) {
  const gx = 684, gy = 168, z0 = X(gx), y0 = Yp(gy);
  const q = a => a.map(([x, y]) => [X(x) - z0, Yp(y) - y0]);
  const grp = magGroup(g, 0, y0, z0, 0);
  const out = [[652, 168], [652, 200], [648, 222], [643, 245], [638, 268], [634, 287], [700, 302], [704, 280], [709, 255], [713, 232], [716, 208], [716, 168]];
  P(grp, profile('m4smag', q(out), 0.026, 0.003), G.grey);
  if (HI()) for (const [a, b] of [[0.2, 0.3], [0.45, 0.55], [0.7, 0.8]]) {                  // ribs, a share of the way front to back
    const lerp = (t, p, r) => [p[0] + (r[0] - p[0]) * t, p[1] + (r[1] - p[1]) * t];
    const F = [[652, 212], [648, 222], [643, 245], [638, 268], [636, 280]], R = [[716, 214], [713, 232], [709, 255], [704, 280], [702, 288]];
    const pts = [...F.map((p, i) => lerp(a, p, R[i])), ...F.map((p, i) => lerp(b, p, R[i])).reverse()];
    P(grp, profile(`m4srib${a}`, q(pts), 0.0285, 0.0008), G.grey);
  }
  const [bz, byy] = [(X(633) + X(701)) / 2 - z0, (Yp(288) + Yp(303)) / 2 - y0];
  P(grp, rbox(0.031, 0.009, X(703) - X(630), 0.003), G.dark, 0, byy - 0.002, bz, Math.atan2(15, 67), 0, 0);   // floor plate
  topRound(grp, 0.05, 0.0045, 0.0, 0.004);
  u.mag = grp;
}
// picatinny rail segment from z0 to z1 (front to back), base at y: dovetail body and its cross teeth
function railPic(g, z0, z1, y) {
  const len = z1 - z0, zc = (z0 + z1) / 2;
  if (!HI()) { P(g, rbox(0.024, 0.014, len, 0.002), G.dark, 0, y + 0.007, zc); return; }
  const body = cached(`rail|${f4(len)}`, () => {
    const s = new THREE.Shape([[-0.011, 0], [0.011, 0], [0.011, 0.0035], [0.0085, 0.0055], [0.0115, 0.0085], [0.0115, 0.0102], [-0.0115, 0.0102],
      [-0.0115, 0.0085], [-0.0085, 0.0055], [-0.011, 0.0035]].map(([a, b]) => new THREE.Vector2(a, b)));
    const geo = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false });
    geo.translate(0, 0, -len / 2);
    return geo;
  });
  P(g, body, G.dark, 0, y, zc);
  const n = Math.floor(len / 0.0126);
  for (let i = 0; i < n; i++) P(g, sbox(0.023, 0.0048, 0.0063), G.dark, 0, y + 0.0126, z0 + (len - (n - 1) * 0.0126) / 2 + i * 0.0126);
}
// Galil magazine: gently curved, ribbed lengthways, a floor plate square to the curve; traced from the same photo
// (X / Yp from the galil builder). Pivot = top middle of the magazine, where it meets the gun.
function galilMag(g, u, X, Yp) {
  const front = [[405, 212], [403, 230], [400, 251], [396, 270], [391, 290], [386, 305], [381, 318], [376, 328], [371, 340]];
  const back = [[461, 212], [459, 230], [456, 248], [452, 266], [447, 286], [441, 305], [434, 323], [426, 340], [416, 361]];
  const z0 = (X(405) + X(461)) / 2, y0 = Yp(214);
  const fz = front.map(([x, y]) => [X(x) - z0, Yp(y) - y0]), bz = back.map(([x, y]) => [X(x) - z0, Yp(y) - y0]);
  const N = fz.length - 1;
  const at = (t, off) => {      // t: 0 top … 1 bottom (along the edges), off: 0 front … 1 back (may go past)
    const k = Math.max(0, Math.min(N - 1e-6, t * N)), i = Math.floor(k), f = k - i;
    const lerp2 = (a, b, s) => [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s];
    return lerp2(lerp2(fz[i], fz[i + 1], f), lerp2(bz[i], bz[i + 1], f), off);
  };
  const band = (a, b, t0, t1, n = 10) => {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(at(t0 + (t1 - t0) * i / n, a));
    for (let i = n; i >= 0; i--) pts.push(at(t0 + (t1 - t0) * i / n, b));
    return pts;
  };
  const w = 0.03;
  const grp = magGroup(g, 0, y0, z0, 0);
  P(grp, profile('gl5mag', band(0, 1, 0, 0.955, HI() ? 10 : 5), w, 0.0035), G.polyLight);
  P(grp, profile('gl5magplate', band(-0.04, 1.03, 0.94, 1, 2), w + 0.006, 0.003), G.dark);
  if (HI()) for (const [a, b] of [[0.2, 0.3], [0.44, 0.54], [0.68, 0.78]]) P(grp, profile(`gl5magrib${a}`, band(a, b, 0.14, 0.9), w + 0.004, 0.0012), G.polyLight);
  topRound(grp, 0.045, 0.0048, 0.0, -0.002);
  u.mag = grp;
}
function straightMag(g, u, key, h) {
  const grp = magGroup(g, 0, -0.025, -0.075, -0.1);
  const pts = [[0.03, 0], [-0.03, 0], [-0.034, -h], [0.03, -h - 0.004]];
  P(grp, profile(key + 'smag', pts, 0.028, 0.003), G.grey);
  P(grp, rbox(0.034, 0.012, 0.07, 0.004), G.dark, 0, -h - 0.004, 0.0);
  topRound(grp, 0.05, 0.005, 0.0, -0.002);
  u.mag = grp;
}

// M4A4 rail: a base strip and its cross teeth, running from z0 to z1 at d0 from the bore (by); rz turns it round
// the bore (0 = on top, PI = underneath). The teeth need High detail.
function m4Rail(g, z0, z1, by, d0, rz = 0, w = 0.022) {
  const len = z1 - z0, s = Math.sin(rz), c = Math.cos(rz);
  const at = d => [-s * d, by + c * d];
  let [x, y] = at(d0 + 0.0025);
  P(g, rbox(w, 0.005, len, 0.0015), G.dark, x, y, (z0 + z1) / 2, 0, 0, rz);
  if (!HI()) return;
  const step = 0.0105, n = Math.floor((len - 0.004) / step), z = z0 + (len - (n - 1) * step) / 2;
  [x, y] = at(d0 + 0.0065);
  for (let i = 0; i < n; i++) P(g, bx(w + 0.004, 0.004, 0.0055), G.dark, x, y, z + i * step, 0, 0, rz);
}
// M4A4 magazine, traced in the same picture (pixels, scale S): slightly curved, three ribs down each side, the floor
// plate square to its slanted bottom. Pivot = the middle of the magazine well's mouth (zp, yp); the top reaches up
// into the well, so the whole magazine shows when it comes out.
function m4Mag(g, u, S, zp, yp) {
  const ox = 551, oy = 547, rel = a => a.map(([x, y]) => [(x - ox) * S, -(y - oy) * S]);
  const grp = magGroup(g, 0, yp, zp, 0);
  P(grp, profile('m44mag', rel([[503, 515], [503, 547], [499, 575], [493, 605], [487, 640], [481, 672], [484, 677], [567, 698], [571, 694],
    [577, 670], [586, 635], [593, 600], [597, 570], [598, 547], [598, 515]]), 0.026, 0.003), G.grey);
  if (HI()) for (const f of [0.27, 0.5, 0.73]) {
    const tx = 503 + f * 95, bx0 = 484 + f * 83, byy = 677 + f * 21 - 8;
    P(grp, profile('m44rib' + f, rel([[tx - 3, 551], [tx + 3, 551], [bx0 + 3, byy], [bx0 - 3, byy]]), 0.029, 0.001), G.grey);
  }
  const [fz, fy] = rel([[525.5, 690]])[0];
  P(grp, rbox(0.031, 9 * S, 88 * S, 0.003), G.dark, 0, fy, fz, Math.atan2(21, 83), 0, 0);   // floor plate
  topRound(grp, 0.05, 0.005, 0.0, (oy - 515) * S - 0.004);
  u.mag = grp;
}

// ---------- hands and arms ----------
// The gloves themselves are sculpted in gloves.js. A hand's own space is built around the grip it holds, which runs along
// its y axis: the fingers wrap round the front (-z), the back of the hand faces +x for the right hand, -x for the left.
// gunGlove is the glove shaped to hold that gun: the fingers close on its grip or handguard, the first one is on its trigger.
const gloveOn = (weapon, right, opts) => gunGlove({ weapon, side: right ? 1 : -1, hi: HI(), ...opts });
// tapered forearm from the wrist (y = 0) to the elbow (y = 1): drawn at unit length and
// stretched to the real length each frame, so its outline is a lathe profile
const lathe = (key, pts, seg = 14) => cached(`la|${key}`, () => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), HI() ? seg : 7));
function makeForearm(c, skin) {
  const a = new THREE.Group();
  P(a, lathe('farm', [[0, -0.01], [0.022, -0.01], [0.025, 0.04], [0.031, 0.14], [0.036, 0.25], [0.038, 0.34], [0, 0.34]]), mat(skin, { rough: 0.65 }));
  P(a, lathe('sleeve', [[0.034, 0.258], [0.044, 0.26], [0.054, 0.29], [0.056, 0.36], [0.052, 0.42], [0.054, 1.05], [0, 1.05]]), fabric(c, 'camo', 1.5));  // rolled-up sleeve
  a.traverse(o => { o.castShadow = false; });
  return a;
}

// where a gun's moving parts are when nothing is going on (anim.js puts them back there)
const restOf = u => ({ mag: u.mag && { p: u.mag.position.clone(), r: u.mag.rotation.clone() }, slide: u.slide && u.slide.position.clone(), pump: u.pump && u.pump.position.clone(), bolt: u.bolt && { p: u.bolt.position.clone(), r: u.bolt.rotation.clone() }, handle: u.handle && u.handle.position.clone() });
// First-person view model: the gun plus both hands and forearms. The hands are posed by
// poseViewModel() in anim.js (holding, reloading, racking, bolt and pump actions).
export function makeViewModel(weapon, team) {
  const c = TEAM_COLORS[team] || TEAM_COLORS.atk;
  const skin = SKINS[(team || '').length % SKINS.length];
  const g = new THREE.Group();
  const gun = weapon === 'c4' ? bombInHand() : gunMesh(weapon);
  g.add(gun);
  // one jointed glove a hand: anim.js moves its fingers (its holds come from glovefits.js)
  const handR = rigGlove({ side: 1, colors: c, hi: HI() }), handL = rigGlove({ side: -1, colors: c, hi: HI() });
  const armR = makeForearm(c, skin), armL = makeForearm(c, skin);
  g.add(handR, handL, armR, armL);
  // the cuffs follow the forearms (aimForearm in anim.js), so the wrists can bend
  for (const [arm, sd] of [[armR, 1], [armL, -1]]) { arm.userData.cuff = makeCuff({ colors: c, hi: HI() }); arm.userData.cuff.scale.x *= sd; g.add(arm.userData.cuff); }
  gun.traverse(o => { o.castShadow = false; });
  const u = gun.userData;
  if (u.kind === 'melee') handL.visible = armL.visible = armL.userData.cuff.visible = false;      // held in one hand
  g.userData = {
    weapon, gun, handR, handL, armR, armL, muzzle: u.muzzle, silencer: u.silencer || null, parts: u,
    elbowR: V(0.22, -0.28, 0.3), elbowL: V(-0.3, -0.5, -0.05),
    rest: restOf(u),
  };
  return g;
}

// ---------- characters ----------
function segment(parent, name, rag, half, offsetY, build) {
  const seg = new THREE.Group();
  seg.position.y = offsetY;
  build(seg);
  mergeStatic(seg);
  parent.add(seg);
  rag[name] = { seg, half };
  return seg;
}
const hashName = s => { let h = 0; for (const ch of String(s || '')) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h); };

// hazmat suit rubber: yellow with creases and scuffs (one shared material)
let hazmat = null;
export function hazmatMat() {
  if (hazmat && hazmat.userData.detail === DETAIL) return hazmat;
  const S = 128, cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  g.fillStyle = '#d8b41c'; g.fillRect(0, 0, S, S);
  let seed = 17;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    const x = r() * S, y = r() * S, l = 12 + r() * 30, a = (r() - 0.5) * 0.9 + Math.PI / 2;
    g.strokeStyle = r() < 0.5 ? 'rgba(120,90,10,0.28)' : 'rgba(255,240,150,0.22)'; g.lineWidth = 1 + r() * 2;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + 4, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(90,70,20,${r() * 0.15})`; g.fillRect(r() * S, r() * S, 2, 2); }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  hazmat = HI() ? new THREE.MeshStandardMaterial({ map: t, roughness: 0.42, metalness: 0.05 }) : new THREE.MeshLambertMaterial({ map: t });
  hazmat.userData.detail = DETAIL;
  return hazmat;
}

// the name printed on the back of a suit: black capitals on a white patch
function nameTexture(name) {
  const cv = document.createElement('canvas');
  cv.width = 384; cv.height = 140;
  const g = cv.getContext('2d');
  g.fillStyle = '#efeee6'; g.fillRect(0, 0, 384, 140);
  g.strokeStyle = '#1a1a1a'; g.lineWidth = 6; g.strokeRect(5, 5, 374, 130);
  const text = String(name || '').toUpperCase().slice(0, 16);
  g.fillStyle = '#141414'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = 84;
  do { g.font = `bold ${size}px Impact, "Arial Black", sans-serif`; size -= 4; } while (g.measureText(text).width > 350 && size > 24);
  g.fillText(text, 192, 74);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// look: null = team uniform; 'hazmat' = the Backrooms: a yellow hazmat suit with a respirator hood and the
// player's name printed on the back (instead of a name tag over the head)
// wrap-around glasses that sit on the face: two lenses angled round the eyes, a bridge, and arms back
// along the sides of the head to the ears (detail only; nothing sticks out past the head)
function glasses(g, lens, frame) {
  if (!HI()) return;
  for (const sx of [-1, 1]) {
    P(g, rbox(0.05, 0.028, 0.008, 0.006), lens, 0.039 * sx, 0.022, -0.111 + 0.002, 0, -0.2 * sx, 0);
    P(g, rbox(0.006, 0.008, 0.108, 0.0025), frame, 0.08 * sx, 0.027, -0.052, 0, 0.28 * sx, 0);       // arm from the lens back to the ear
  }
  P(g, rbox(0.018, 0.007, 0.007, 0.0025), frame, 0, 0.031, -0.117);                                  // bridge
}
export function makePlayerModel(team, name, showName, look = null) {
  const hz = look === 'hazmat';
  const c0 = TEAM_COLORS[team] || TEAM_COLORS.atk;
  const c = hz ? { ...c0, glove: '#151515', gloveTrim: '#0b0b0b', boots: '#151515' } : c0;
  const root = new THREE.Group();
  const skinCol = SKINS[hashName(name) % SKINS.length];
  const suit = hz ? hazmatMat() : null;
  const skin = hz ? suit : mat(skinCol, { rough: 0.65 });
  const shirt = hz ? suit : fabric(c, 'camo', 3), shirtCap = hz ? suit : fabric(c, 'camo', 1.4);
  const pants = hz ? suit : fabric(c, 'pants', 3), pantsCap = hz ? suit : fabric(c, 'pants', 1.4);
  const vest = mat(c.vest, { rough: 0.85 }), gear = mat(c.gear, { rough: 0.85 });
  const dark = mat('#1d1e21', { rough: 0.7 }), boots = mat(c.boots, { rough: hz ? 0.5 : 0.8 }), sole = mat('#121212', { rough: 0.95 });
  const glove = mat(c.glove, { rough: hz ? 0.45 : 0.9 });
  const tape = mat('#111111', { rough: 0.5 });
  const rag = {};

  const hips = new THREE.Group();
  hips.position.y = 0.92;
  root.add(hips);
  segment(hips, 'pelvis', rag, [0.17, 0.1, 0.12], 0, g => {
    if (hz) {
      // the suit is baggy: wide hips that the legs grow out of, a fold round the waist
      P(g, rbox(0.4, 0.2, 0.26, 0.09), suit, 0, -0.01, 0);
      P(g, rbox(0.36, 0.05, 0.27, 0.02), suit, 0, 0.07, 0);
      return;
    }
    P(g, rbox(0.32, 0.18, 0.22, 0.06), pants);
    P(g, rbox(0.34, 0.045, 0.24, 0.015), dark, 0, 0.075, 0);                        // belt
    D(g, rbox(0.05, 0.035, 0.012, 0.004), mat('#8a8a8a', { metal: 0.7, rough: 0.4 }), 0, 0.075, -0.125);   // buckle
    D(g, rbox(0.06, 0.08, 0.05, 0.012), gear, -0.17, 0.03, 0.03);                   // hip pouch
  });

  const thighs = [], shins = [], feet = [];
  for (const [side, sx] of [['L', -0.1], ['R', 0.1]]) {
    const thigh = new THREE.Group();
    thigh.position.set(sx, -0.04, 0);
    hips.add(thigh);
    segment(thigh, 'thigh' + side, rag, [0.09, 0.21, 0.1], -0.21, g => {
      if (hz) {
        // one smooth leg: a round hip joint, the thigh running on past the knee so the joint never opens up
        P(g, sphere(0.104), suit, 0, 0.2, 0);
        P(g, capsule(0.1, 0.3), suit, 0, -0.01, 0);
        return;
      }
      P(g, capsule(0.088, 0.25), pantsCap, 0, 0.0, 0);
      D(g, rbox(0.04, 0.12, 0.1, 0.02), pants, 0.085 * Math.sign(sx), -0.03, 0.0);   // cargo pocket
      if (side === 'R' && HI()) {
        P(g, rbox(0.05, 0.16, 0.1, 0.02), dark, 0.1, 0.03, 0.0);                     // drop-leg holster
        P(g, rbox(0.045, 0.06, 0.08, 0.015), mat('#2a2b2f', { rough: 0.6 }), 0.1, 0.12, 0.0);
      }
    });
    const shin = new THREE.Group();
    shin.position.y = -0.42;
    thigh.add(shin);
    segment(shin, 'shin' + side, rag, [0.085, 0.23, 0.11], -0.22, g => {
      if (hz) {
        P(g, sphere(0.094), suit, 0, 0.22, 0);                                       // the knee
        P(g, capsule(0.088, 0.25), suit, 0, 0.035, 0);
        P(g, cylY(0.072, 0.074, 0.05), tape, 0, -0.06, 0);                           // tape where the suit meets the boot
      } else {
        P(g, capsule(0.072, 0.2), pantsCap, 0, 0.05, 0);
        P(g, rbox(0.11, 0.13, 0.05, 0.02), gear, 0, 0.18, -0.06);                    // knee pad
      }
      // boot from its side outline, with a darker sole
      P(g, profile('boot', [[0.055, -0.08], [0.06, -0.225], [-0.16, -0.225], [-0.185, -0.205], [-0.18, -0.17], [-0.12, -0.15], [-0.05, -0.12], [-0.04, -0.06], [-0.035, 0.0], [0.05, 0.0]], 0.12, 0.018), boots, 0, 0, 0);
      P(g, profile('sole', [[0.062, -0.215], [0.064, -0.24], [-0.17, -0.24], [-0.192, -0.22], [-0.18, -0.205], [0.06, -0.205]], 0.13, 0.01), sole, 0, 0, 0);
      if (!hz) D(g, rbox(0.125, 0.012, 0.06, 0.004), dark, 0, -0.1, -0.03);         // laces band
      feet.push(g);
    });
    thighs.push(thigh); shins.push(shin);
  }

  const spine = new THREE.Group();
  spine.position.y = 0.08;
  hips.add(spine);
  segment(spine, 'chest', rag, [0.25, 0.25, 0.15], 0.26, g => {
    // torso tapering from shoulders to waist
    P(g, profile('torso', [[0.105, -0.29], [0.13, -0.05], [0.12, 0.2], [0.09, 0.26], [-0.09, 0.26], [-0.12, 0.2], [-0.13, -0.05], [-0.105, -0.29]], 0.36, 0.05), shirt, 0, 0, 0);
    P(g, sphere(0.068), shirtCap, 0.2, 0.19, 0).scale.set(1, 0.9, 1.1);            // shoulders
    P(g, sphere(0.068), shirtCap, -0.2, 0.19, 0).scale.set(1, 0.9, 1.1);
    if (hz) {
      // baggy suit: a looser shell, a zip flap down the front, the name printed on a patch across the back
      P(g, profile('torso2', [[0.115, -0.3], [0.145, -0.05], [0.135, 0.2], [0.1, 0.27], [-0.1, 0.27], [-0.135, 0.2], [-0.145, -0.05], [-0.115, -0.3]], 0.4, 0.06), suit, 0, 0, 0);
      // (the shell's front and back are about 0.14 m from its middle)
      P(g, rbox(0.04, 0.36, 0.02, 0.008), suit, 0.02, 0.01, -0.141);                  // zip flap
      D(g, rbox(0.006, 0.33, 0.006, 0.002), mat('#6e5c10', { rough: 0.6 }), 0.0, 0.01, -0.152);    // the zip
      const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.1), new THREE.MeshStandardMaterial({ map: nameTexture(name), roughness: 0.7 }));
      patch.position.set(0, 0.11, 0.143);        // on the flat of the back (the model faces -z)
      g.add(patch);
      P(g, cylY(0.07, 0.075, 0.1), suit, 0, 0.3, 0);                                  // the hood's neck
      return;
    }
    // plate carrier
    P(g, rbox(0.38, 0.36, 0.06, 0.03), vest, 0, 0.02, -0.13);
    P(g, rbox(0.38, 0.36, 0.05, 0.03), vest, 0, 0.02, 0.125);
    P(g, rbox(0.06, 0.36, 0.2, 0.02), vest, 0.19, -0.02, 0);
    P(g, rbox(0.06, 0.36, 0.2, 0.02), vest, -0.19, -0.02, 0);
    P(g, rbox(0.07, 0.06, 0.28, 0.02), vest, 0.13, 0.22, 0);                         // shoulder straps
    P(g, rbox(0.07, 0.06, 0.28, 0.02), vest, -0.13, 0.22, 0);
    if (HI()) {
      for (const x of [-0.11, 0, 0.11]) {
        P(g, rbox(0.085, 0.11, 0.045, 0.012), gear, x, -0.06, -0.175);             // magazine pouches
        P(g, rbox(0.088, 0.03, 0.05, 0.008), gear, x, 0.0, -0.177);
      }
      P(g, rbox(0.09, 0.04, 0.02, 0.008), mat(team === 'def' ? '#8fa3c0' : '#3a3226', { rough: 0.8 }), 0.08, 0.13, -0.163);   // patch
      for (let i = 0; i < 3; i++) P(g, rbox(0.36, 0.008, 0.062, 0.002), dark, 0, 0.08 - i * 0.05, 0.127);   // MOLLE webbing on the back
      if (team === 'def') {
        P(g, rbox(0.08, 0.16, 0.06, 0.012), dark, 0.11, 0.06, 0.18);                 // radio
        P(g, cylY(0.004, 0.004, 0.3), dark, 0.14, 0.26, 0.19);                       // antenna
        P(g, rbox(0.05, 0.06, 0.04, 0.01), gear, -0.11, 0.0, 0.17);
      } else {
        P(g, rbox(0.3, 0.32, 0.12, 0.04), mat('#5a4630', { rough: 0.9 }), 0, 0.0, 0.21);   // backpack
        P(g, rbox(0.26, 0.1, 0.05, 0.02), mat('#4a3826', { rough: 0.9 }), 0, -0.07, 0.28);
        P(g, rbox(0.27, 0.025, 0.13, 0.008), dark, 0, 0.1, 0.21);
      }
    }
    P(g, cylY(0.058, 0.064, 0.1), skin, 0, 0.3, 0);                                  // neck
  });

  const neck = new THREE.Group();
  neck.position.y = 0.52;
  spine.add(neck);
  segment(neck, 'head', rag, [0.14, 0.15, 0.14], 0.1, g => {
    if (hz) {
      // the hood, a dark full-face visor and a respirator with two filters
      P(g, sphere(0.13), suit, 0, 0.01, 0.005).scale.set(1, 1.1, 1.08);
      const visor = mat('#16232a', { metal: 0.5, rough: 0.08 });
      // a curved band of glass across the front of the hood (the model faces -z)
      P(g, new THREE.SphereGeometry(0.133, 20, 10, Math.PI * 1.5 - 1.0, 2.0, 0.95, 1.05), visor, 0, 0.012, 0.004).scale.set(1, 1.1, 1.08);
      P(g, new THREE.TorusGeometry(0.075, 0.012, 6, 18), tape, 0, 0.01, -0.118, 0, 0, 0).scale.set(1.15, 1.05, 1);   // visor rim
      P(g, rbox(0.08, 0.065, 0.06, 0.02), tape, 0, -0.075, -0.115);                   // respirator
      for (const sx of [-1, 1]) {
        P(g, cylY(0.03, 0.03, 0.04), mat('#2a2a2a', { rough: 0.5 }), 0.06 * sx, -0.08, -0.12, Math.PI / 2, 0, 0.5 * sx);   // filters
        D(g, cylY(0.024, 0.024, 0.008), mat('#c9a21a', { rough: 0.5 }), 0.068 * sx, -0.08, -0.142, Math.PI / 2, 0, 0.5 * sx);
      }
      return;
    }
    P(g, sphere(0.105), skin, 0, 0.0, 0).scale.set(1, 1.12, 1.08);                   // skull
    P(g, rbox(0.15, 0.08, 0.13, 0.035), skin, 0, -0.075, -0.018);                    // jaw
    P(g, rbox(0.026, 0.045, 0.035, 0.01), skin, 0, -0.012, -0.112);                  // nose
    for (const sx of [-1, 1]) {
      P(g, sphere(0.03), skin, 0.102 * sx, -0.01, 0.005).scale.set(0.45, 1, 0.8);    // ears
      D(g, rbox(0.026, 0.012, 0.008, 0.003), mat('#f2f0ea', { rough: 0.4 }), 0.038 * sx, 0.022, -0.1);   // eyes
      D(g, rbox(0.012, 0.012, 0.006, 0.003), mat('#2a1d14', { rough: 0.4 }), 0.038 * sx, 0.022, -0.104);
      D(g, rbox(0.034, 0.008, 0.01, 0.003), mat('#3a2a1e', { rough: 0.9 }), 0.038 * sx, 0.042, -0.1);    // brows
    }
    if (team === 'def') {
      // ballistic helmet with rails, NVG mount and headset; tinted glasses
      const helm = mat(c.gear, { rough: 0.6 });
      // (its rim sits just above the brows, so the eyes and glasses show under it)
      P(g, sphere(0.128, 0, Math.PI * 0.46), helm, 0, 0.034, 0.008).scale.set(1, 0.92, 1.06);
      P(g, new THREE.TorusGeometry(0.125, 0.008, 6, 22), helm, 0, 0.05, 0.008, Math.PI / 2, 0, 0);
      D(g, rbox(0.03, 0.03, 0.12, 0.006), dark, 0.116, 0.066, 0.004);                // side rails
      D(g, rbox(0.03, 0.03, 0.12, 0.006), dark, -0.116, 0.066, 0.004);
      D(g, rbox(0.05, 0.035, 0.03, 0.008), dark, 0, 0.09, -0.125);                    // NVG mount
      for (const sx of [-1, 1]) D(g, cylY(0.038, 0.038, 0.03), dark, 0.11 * sx, -0.015, 0.0, 0, 0, Math.PI / 2);   // ear cups
      glasses(g, mat('#101418', { metal: 0.3, rough: 0.15 }), dark);                    // tinted glasses
    } else if (team === 'atk') {
      // shemagh wrapped over the lower face and a soft cap
      const wrap = mat(c.scarf, { rough: 0.95, map: camoTex([c.scarf, '#8a4a2a', '#c27a4c', '#6e3a20'], 2) });
      P(g, sphere(0.116, Math.PI * 0.5, Math.PI), wrap, 0, 0.0, -0.004).scale.set(1, 1.15, 1.1);
      P(g, rbox(0.17, 0.1, 0.14, 0.04), wrap, 0, -0.085, -0.02);
      P(g, sphere(0.114, 0, Math.PI * 0.45), mat(c.gear, { rough: 0.9 }), 0, 0.03, 0.004).scale.set(1, 0.85, 1.05);
      P(g, rbox(0.15, 0.012, 0.08, 0.006), mat(c.gear, { rough: 0.9 }), 0, 0.045, -0.12, -0.15, 0, 0);   // peak
      glasses(g, mat('#151515', { metal: 0.3, rough: 0.2 }), mat('#1c1c1c', { rough: 0.5 }));   // sunglasses
    } else {
      P(g, sphere(0.114, 0, Math.PI * 0.5), mat(c.gear, { rough: 0.95 }), 0, 0.025, 0.004).scale.set(1, 0.95, 1.05);   // beanie
      for (const sx of [-1, 1]) D(g, rbox(0.04, 0.011, 0.006, 0.003), mat('#2c3320', { rough: 0.9 }), 0.047 * sx, -0.002, -0.1, 0, -0.42 * sx, 0);   // face paint on the cheeks
    }
  });

  // arms: two-bone arms whose hands are placed on the gun each frame (inverse kinematics)
  const arms = new THREE.Group();
  arms.position.set(0, 0.44, 0);
  spine.add(arms);
  const L1 = 0.31, L2 = 0.3;
  const limb = (side, sx) => {
    const sh = new THREE.Group();
    sh.position.set(sx, 0, 0);
    arms.add(sh);
    segment(sh, 'uarm' + side, rag, [0.06, L1 / 2, 0.06], -L1 / 2, g => {
      P(g, capsule(hz ? 0.066 : 0.058, L1 - 0.06), shirtCap);
      if (!hz) D(g, rbox(0.06, 0.06, 0.08, 0.02), gear, 0.04 * Math.sign(sx), 0.05, 0);   // shoulder pocket / flag patch
    });
    const el = new THREE.Group();
    el.position.y = -L1;
    sh.add(el);
    const fseg = segment(el, 'farm' + side, rag, [0.055, L2 / 2, 0.055], -L2 / 2, g => {
      P(g, capsule(hz ? 0.058 : 0.05, L2 - 0.08), shirtCap, 0, 0.02, 0);
      if (!hz) D(g, rbox(0.075, 0.07, 0.08, 0.02), gear, 0, 0.13, -0.02);             // elbow pad
      if (hz) P(g, cylY(0.036, 0.042, 0.06), tape, 0, -L2 / 2 + 0.02, 0);              // (a suit's gloves are taped on at the wrist)
    });
    if (!hz) { const cuff = makeCuff({ colors: c, hi: HI(), k: 1.22 }); cuff.position.y = -L2 / 2; cuff.rotation.y = Math.sign(sx) * Math.PI / 2; cuff.traverse(o => { o.castShadow = true; }); fseg.add(cuff); }
    // the hand: a glove on the gun (setModelWeapon) and one for when it is free (wearGlove)
    const hand = new THREE.Group();
    hand.userData = { wrist: V(0.037 * Math.sign(sx), -0.041, 0.066), look: { colors: c, rubber: hz ? '#151515' : null, size: 'far' }, side: Math.sign(sx), gun: null, free: {} };
    fseg.add(hand);
    return { sh, el, sx, seg: fseg, hand };
  };
  const armR = limb('R', 0.215), armL = limb('L', -0.215);
  const gunHolder = new THREE.Group();
  gunHolder.position.set(0.1, -0.1, -0.3);
  arms.add(gunHolder);

  let label = null;
  if (showName) {
    label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTexture(name, c.css), depthTest: false, transparent: true }));
    label.scale.set(1.6, 0.4, 1);
    label.position.y = 2.15;
    label.renderOrder = 10;
    root.add(label);
  }
  const model = {
    root, hips, spine, neck, thighs, shins, feet, arms, armL, armR, gunHolder, label, rag, team, L1, L2,
    weapon: null, phase: 0, air: 0, t: Math.random() * 10, kick: 0, land: 0, legYaw: 0, lean: 0, wasAir: false, useW: 0,
  };
  setModelWeapon(model, team === 'def' ? 'usp' : 'glock');
  return model;
}

// put a glove on a player model's hand: `pose` null = the one holding their gun, else one of gloves.js' free poses
// ('relax' by their side, 'flat' swimming or working on the bomb, 'hook' round a ladder's rail or something they carry), or
// 'rig' = the one whose fingers move, while they reload
function wearGlove(hand, pose) {
  const h = hand.userData;
  let g = pose ? h.free[pose] : h.gun;
  if (!g && pose) { g = h.free[pose] = pose === 'rig' ? rigGlove({ side: h.side, colors: h.look.colors, hi: HI(), size: 'far' }) : makeGlove({ pose, side: h.side, hi: HI(), ...h.look }); hand.add(g); }
  if (!g || h.on === g) return;
  if (!g.userData.lit) { g.userData.lit = true; g.traverse(o => { o.castShadow = true; }); }
  if (h.on) h.on.visible = false;
  g.visible = true; h.on = g;
  h.wrist.copy(g.userData.wrist);
}
// how each kind of gun is held: gun position (in front of the chest) and how far the upper
// body turns sideways into a shooting stance (long guns: left shoulder forward)
const HOLD = {
  pistol: V(0.0, -0.1, -0.44), smg: V(0.1, -0.11, -0.36), shotgun: V(0.12, -0.1, -0.36), rifle: V(0.12, -0.1, -0.36), sniper: V(0.12, -0.11, -0.34), bomb: V(0, -0.22, -0.32),
  melee: V(0.2, -0.2, -0.36),
};
const BLADE = { pistol: 0, smg: -0.45, shotgun: -0.6, rifle: -0.6, sniper: -0.6, bomb: 0, melee: 0 };
const YAXIS = new THREE.Vector3(0, 1, 0);
export function setModelWeapon(model, weapon) {
  if (model.weapon === weapon) return;
  model.weapon = weapon;
  model.held = null; model.rlBusy = false;
  model.skinId = null;
  model.gunHolder.clear();
  for (const arm of [model.armR, model.armL]) if (arm.hand) { const h = arm.hand.userData; if (h.gun) { arm.hand.remove(h.gun); if (h.on === h.gun) h.on = null; h.gun = null; } }
  // empty hands (the Backrooms): nothing to hold, both arms hang free
  if (weapon === 'none') { model.gunData = { kind: 'melee' }; model.gunHolder.position.copy(HOLD.melee); return; }
  const gun = weapon === 'c4' ? bombInHand() : gunMesh(weapon);
  for (const right of [true, false]) {
    const arm = right ? model.armR : model.armL;
    if (!arm.hand || (!right && gun.userData.kind === 'melee')) continue;
    const g = arm.hand.userData.gun = gloveOn(weapon, right, arm.hand.userData.look);
    g.visible = false; arm.hand.add(g);
  }
  model.gunHolder.add(gun);
  model.gunData = gun.userData;
  model.gunHolder.position.copy(HOLD[gun.userData.kind] || HOLD.rifle);
}

// a gun skin on the gun in a player model's hands (id = the skin's id, so it is only repainted when it changes;
// look = skins.js SKINS[id].look, null = the gun's own look). setModelWeapon clears it, so call this after it.
export function setModelSkin(model, id, look) {
  id = id || null;
  if (model.skinId === id) return;
  model.skinId = id;
  skinGun(model.gunHolder, id ? look : null);
}

// one gun on its own (the shop's and inventory's pictures), silencer on
export function makeGunModel(weapon) {
  const gun = gunMesh(weapon);
  if (gun.userData.silencer) gun.userData.silencer.visible = true;
  return gun;
}

// two-bone IK: point the upper arm and forearm so the hand reaches `target` (arms space)
const _d = new THREE.Vector3(), _e = new THREE.Vector3(), _f = new THREE.Vector3(), _p = new THREE.Vector3(), _q = new THREE.Quaternion();
const DOWN = new THREE.Vector3(0, -1, 0);
function solveArm(arm, target, L1, L2, pole) {
  const s = arm.sh.position;
  _d.subVectors(target, s);
  const dist = Math.max(0.08, Math.min(L1 + L2 - 0.002, _d.length()));
  _d.normalize();
  const cosA = (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist);
  const a = Math.acos(Math.max(-1, Math.min(1, cosA)));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d)).normalize();
  _e.copy(s).addScaledVector(_d, L1 * Math.cos(a)).addScaledVector(_p, L1 * Math.sin(a));   // elbow
  _f.subVectors(_e, s).normalize();
  arm.sh.quaternion.setFromUnitVectors(DOWN, _f);
  _f.copy(s).addScaledVector(_d, dist).sub(_e).normalize();
  _q.copy(arm.sh.quaternion).invert();
  _f.applyQuaternion(_q);
  arm.el.quaternion.setFromUnitVectors(DOWN, _f);
}
const POLE_R = new THREE.Vector3(0.8, -1, 0.35), POLE_L = new THREE.Vector3(-0.8, -1, 0.15);
const _t = new THREE.Vector3();

// ---------- reloading ----------
// Everyone else reloads with the same clips as your own hands (vmclips.js, played by poseHeld in anim.js), on the gun in front of
// their chest. TUCK: how much nearer they bring each kind of gun meanwhile. VEST: where the left hand finds its magazines
const TUCK = { pistol: V(0.03, -0.02, 0.10), smg: V(-0.01, -0.03, 0.03), shotgun: V(0, -0.03, 0.02), rifle: V(0.04, -0.03, -0.03), sniper: V(0, -0.02, 0.02) };
const VEST = { at: V(-0.13, -0.40, -0.25), q: new THREE.Quaternion() };
{ const f = V(0.30, 0.20, -0.93).normalize(), n = V(0.92, 0.10, 0.32); n.addScaledVector(f, -n.dot(f)).normalize(); VEST.q.setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 0, 0).crossVectors(f, n), f, n)); }
const _rf = new THREE.Matrix4(), _rq = new THREE.Quaternion(), _rv = new THREE.Vector3(), _rw = new THREE.Vector3(), _pouch = { c: new THREE.Vector3(), q: new THREE.Quaternion() }, _held = { dt: 0, name: null, k: 0, pouch: _pouch, reach: null };
const _knuck = V(0, 0.058, 0.014);      // (from the wrist to the middle of the palm: PALM in anim.js)
let _rm = null;
// a hand too far out for its arm: how far it has to come back (out). The left one slides back along the gun first (axis: its barrel,
// pointing back), so it stays on the handguard; what is still missing is pulled straight in. v: from the shoulder to the wrist
function shorten(out, v, R, axis) {
  out.set(0, 0, 0); if (v.length() <= R) return false;
  if (axis) {
    const t = -v.dot(axis);
    if (t > 0) { const in2 = R * R - v.lengthSq() + t * t; out.copy(axis).multiplyScalar(in2 > 0 ? t - Math.sqrt(in2) : t); }
  }
  const d = _t.copy(v).add(out).length(); if (d > R) out.addScaledVector(_t, R / d - 1);
  return true;
}
const _back = new THREE.Vector3(), _ax = new THREE.Vector3();
function reachIn(h, side, turn) {      // (h: in the gun's resting space; turn: how the gun is turned in it)
  const arm = side > 0 ? _rm.armR : _rm.armL;
  _rw.copy(h.c).sub(_rv.copy(_knuck).applyQuaternion(h.q)).applyMatrix4(_rm.gunHolder.matrix).sub(arm.sh.position);
  if (shorten(_back, _rw, _rm.L1 + _rm.L2 - 0.006, side < 0 ? _ax.set(0, 0, 1).applyQuaternion(turn).applyQuaternion(_rm.gunHolder.quaternion) : null)) h.c.add(_back.applyQuaternion(_rq));
}
// An elbow stays out of the body and the vest on it (a bit under half a metre wide and deep): the arm is turned outwards until it is
// clear, no further. Returns the way the elbow should point
const WIDE = 0.235, DEEP = 0.225;
function elbowOut(model, side, arm, target, pole, dt) {
  const s = arm.sh.position, L1 = model.L1, L2 = model.L2, key = side > 0 ? 'elR' : 'elL';
  _d.subVectors(target, s); const dist = Math.max(0.08, Math.min(L1 + L2 - 0.002, _d.length())); _d.normalize();
  const c = Math.max(-1, Math.min(1, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))), sn = Math.sqrt(1 - c * c);
  _rv.copy(pole).normalize();
  const to = b => _p.copy(_rv).multiplyScalar(1 - b).add(_f.set(side * b, -0.25 * b, 0));
  const clear = b => { to(b); _p.addScaledVector(_d, -_p.dot(_d)).normalize(); return Math.max(side * (s.x + L1 * (_d.x * c + _p.x * sn)) - WIDE, -(s.z + L1 * (_d.z * c + _p.z * sn)) - DEEP); };
  let b = 0;
  if (clear(0) < 0) { let lo = 0, hi = 1; for (let i = 0; i < 6; i++) { b = (lo + hi) / 2; if (clear(b) < 0) lo = b; else hi = b; } b = hi; }
  const was = model[key] || 0; model[key] = was + (b - was) * Math.min(1, dt * (b > was ? 45 : 12));
  return pole.copy(to(model[key]));
}
// rl: { name: which clip, k: 0-1 } or null. Returns both hands in the gun's resting space, or null when there is nothing to play
function reloadHands(model, gun, rl, dt) {
  if (!gun || (!rl && !model.rlBusy)) return null;
  const u = gun.userData;
  if (!u.grip || u.kind === 'melee' || u.kind === 'bomb') return null;
  if (!model.held || model.held.gun !== gun) model.held = { weapon: model.weapon, gun, parts: u, rest: restOf(u), anim: null };
  _rm = model; _rq.copy(model.gunHolder.quaternion).invert();
  _pouch.c.copy(VEST.at).applyMatrix4(_rf.copy(model.gunHolder.matrix).invert()); _pouch.q.multiplyQuaternions(_rq, VEST.q);
  _held.dt = dt; _held.reach = reachIn;
  if (!model.held.anim) { _held.name = null; poseHeld(model.held, _held); }      // (where the hands come from: holding it)
  _held.name = rl ? rl.name : null; _held.k = rl ? rl.k : 0;
  const H = model.rlHands = poseHeld(model.held, _held);
  model.rlBusy = H.busy || !!rl || model.rlW > 0;
  return H;
}

// state: { speed, fwd, side (m/s in the body's frame), pitch, air, use (planting / defusing), reload ({ name, k }: reloadHands) }
export function animateModel(model, dt, state) {
  model.t += dt;
  const speed = state.speed || 0;
  const use = !!state.use;
  // airborne / landing
  model.air += ((state.air ? 1 : 0) - model.air) * Math.min(1, dt * 10);
  if (model.wasAir && !state.air) model.land = 1;
  model.wasAir = !!state.air;
  model.land = Math.max(0, model.land - dt * 4);
  model.kick = Math.max(0, model.kick - dt * 9);
  // legs face the way you move (strafing / walking backwards), the upper body keeps aiming
  const fwd = state.fwd != null ? state.fwd : speed, side = state.side || 0;
  let ang = Math.atan2(side, fwd), dir = 1;
  if (Math.abs(ang) > 1.95) { ang -= Math.sign(ang) * Math.PI; dir = -1; }
  const moving = Math.min(1, speed / 1.2);
  const wantYaw = Math.max(-1.1, Math.min(1.1, ang)) * moving;
  model.legYaw += (wantYaw - model.legYaw) * Math.min(1, dt * 8);
  const walk = speed < 3.2;
  model.phase += dt * speed * (walk ? 2.6 : 1.85) * dir;
  const run = Math.min(1, speed / 5.5) * (1 - model.air);
  const amp = (walk ? 0.38 : 0.62) * Math.min(1, speed / 2) * (1 - model.air);
  const ph = model.phase;
  const breathe = Math.sin(model.t * 1.6) * (1 - moving);

  // hips: height, bob and sway
  let hipY = 0.92 - model.land * 0.07 - model.air * 0.04;
  hipY += (Math.abs(Math.sin(ph)) - 0.6) * 0.03 * Math.min(1, speed / 2) * (1 - model.air);
  model.hips.position.y = hipY;
  const gd = model.gunData || {};
  const kind = gd.kind || 'rifle';
  model.blade = (model.blade || 0) + ((use ? 0 : BLADE[kind] || 0) - (model.blade || 0)) * Math.min(1, dt * 8);
  model.hips.rotation.set(0, -model.legYaw, Math.sin(ph) * 0.035 * run);
  model.spine.rotation.y = model.legYaw + model.blade;

  for (let i = 0; i < 2; i++) {
    const s = Math.sin(ph + (i ? Math.PI : 0));
    const c = Math.cos(ph + (i ? Math.PI : 0));
    // forward swing lifts the knee; idle stance keeps the left foot a little ahead
    const stance = (1 - moving) * (i === 0 ? -0.12 : 0.1);
    const tuck = model.air * (i ? 0.45 : 0.85);
    model.thighs[i].rotation.set(s * amp + stance + tuck - model.land * 0.25, 0, 0);
    const knee = 0.12 * moving + Math.max(0, c) * (walk ? 0.55 : 1.1) * Math.min(1, speed / 2) * (1 - model.air) + model.land * 0.5;
    model.shins[i].rotation.set(-knee - tuck * 1.25, 0, 0);
  }
  // kneeling to plant or defuse: right knee on the ground, left foot forward (blends in and out)
  model.useW += ((use ? 1 : 0) - model.useW) * Math.min(1, dt * 7);
  const kw = smooth01(model.useW);
  if (kw > 0.001) {
    const mix = (a, b) => a + (b - a) * kw;
    model.hips.position.y = mix(model.hips.position.y, 0.53);
    model.hips.rotation.set(mix(model.hips.rotation.x, 0), mix(model.hips.rotation.y, 0), mix(model.hips.rotation.z, 0));
    model.spine.rotation.y = mix(model.spine.rotation.y, 0);
    const T = model.thighs, S = model.shins;
    T[1].rotation.x = mix(T[1].rotation.x, 0.25); S[1].rotation.x = mix(S[1].rotation.x, -1.65);
    T[0].rotation.x = mix(T[0].rotation.x, 1.4); S[0].rotation.x = mix(S[0].rotation.x, -1.4);
  }
  // sitting (Green Hills' golf carts; state.sit = the seat's height over the feet): thighs level, shins down, upright
  model.sitW = (model.sitW || 0) + ((state.sit ? 1 : 0) - (model.sitW || 0)) * Math.min(1, dt * 10);
  const stw = smooth01(model.sitW);
  if (stw > 0.001) {
    const mix = (a, b) => a + (b - a) * stw;
    model.hips.position.y = mix(model.hips.position.y, (state.sit || 0.6) + 0.08);
    model.hips.rotation.set(mix(model.hips.rotation.x, 0), mix(model.hips.rotation.y, 0), mix(model.hips.rotation.z, 0));
    model.spine.rotation.y = mix(model.spine.rotation.y, 0);
    for (let i = 0; i < 2; i++) { model.thighs[i].rotation.x = mix(model.thighs[i].rotation.x, 1.5); model.shins[i].rotation.x = mix(model.shins[i].rotation.x, -1.45); }
  }
  // the Poolrooms: swimming (breaststroke, head up: the body nearly flat just under the surface, a frog kick)
  // and climbing a ladder (hands on the rails, feet stepping up) blend in over the rest
  model.swimW = (model.swimW || 0) + ((state.swim ? 1 : 0) - (model.swimW || 0)) * Math.min(1, dt * 5);
  model.climbW = (model.climbW || 0) + ((state.climb != null ? 1 : 0) - (model.climbW || 0)) * Math.min(1, dt * 8);
  const sw = smooth01(model.swimW), cw = smooth01(model.climbW);
  // one stroke: 0 – 0.35 pull (hands sweep out and back), 0.35 – 0.55 hands together under the chin (knees drawn
  // up), 0.55 – 1 hands shoot forward and the legs kick, then a glide
  model.swimPh = ((model.swimPh || 0) + dt * (0.55 + 0.45 * Math.min(1, speed / 1.8))) % 1;
  const sp = model.swimPh, bend = sp < 0.35 ? sp / 0.35 * 0.4 : sp < 0.55 ? 0.4 + (sp - 0.35) / 0.2 * 0.6 : Math.max(0, 1 - (sp - 0.55) / 0.12);
  if (sw > 0.001) {
    const mix = (a, b) => a + (b - a) * sw;
    model.hips.position.y = mix(model.hips.position.y, 1.1 + Math.sin(sp * Math.PI * 2) * 0.025);
    model.hips.rotation.set(mix(model.hips.rotation.x, -1.25 + bend * 0.12), mix(model.hips.rotation.y, 0), mix(model.hips.rotation.z, 0));
    for (let i = 0; i < 2; i++) {
      model.thighs[i].rotation.x = mix(model.thighs[i].rotation.x, 0.15 + bend * 0.55);
      model.thighs[i].rotation.z = (i ? -1 : 1) * bend * 0.35 * sw;
      model.shins[i].rotation.x = mix(model.shins[i].rotation.x, -0.15 - bend * 1.45);
    }
  } else for (let i = 0; i < 2; i++) model.thighs[i].rotation.z = 0;
  // the ladder: the feet step up one rung after the other with the height climbed
  const climbPh = (state.climb || 0) / 0.27 * Math.PI;
  if (cw > 0.001) {
    const mix = (a, b) => a + (b - a) * cw;
    model.hips.rotation.set(mix(model.hips.rotation.x, 0), mix(model.hips.rotation.y, 0), mix(model.hips.rotation.z, 0));
    for (let i = 0; i < 2; i++) {
      const up = Math.max(0, Math.sin(climbPh + (i ? Math.PI : 0)));
      model.thighs[i].rotation.x = mix(model.thighs[i].rotation.x, 0.25 + up * 0.75);
      model.shins[i].rotation.x = mix(model.shins[i].rotation.x, -0.3 - up * 1.1);
    }
  }
  // upper body: lean into a run, breathing
  const lean = (-0.18 * run - 0.35 * kw + breathe * 0.012) * (1 - sw);
  model.spine.rotation.x = lean;
  model.spine.rotation.z = -Math.sin(ph) * 0.03 * run;
  // aim pitch and gun hold
  const aim = model.weapon === 'none' ? 0 : (state.pitch || 0) * (1 - kw) - 0.35 * kw;
  model.armsPitch = model.armsPitch == null ? aim : model.armsPitch + (aim - model.armsPitch) * Math.min(1, dt * 12);
  model.arms.rotation.x = (model.armsPitch - lean + model.kick * 0.12) * (1 - sw) + sw * (1.25 - bend * 0.12);      // (swimming: arms kept level)
  model.arms.position.y = 0.44 + Math.sin(ph * 2) * 0.01 * run - model.air * 0.01;
  model.neck.rotation.x = ((state.pitch || 0) * 0.6 - lean) * (1 - sw) + sw * 1.15;      // (swimming: head up, looking ahead)
  model.neck.rotation.y = -model.blade * 0.85 - model.legYaw * 0.3;
  // hands on the gun (or working on the bomb); the gun turns back to point straight ahead
  const hold = model.gunHolder.position;
  hold.copy(HOLD[kind] || HOLD.rifle);
  hold.z += model.kick * 0.04;
  // swinging the spoon: a sweep across the body, or a jab straight out
  let swingX = 0;
  if (model.swingT != null) {
    model.swingT += dt / (model.swingStab ? 0.42 : 0.34);
    if (model.swingT >= 1 || kind !== 'melee') model.swingT = null;
    else {
      const s = Math.sin(Math.PI * model.swingT);      // out and back
      if (model.swingStab) { hold.z -= 0.3 * s; hold.y += 0.1 * s; hold.x -= 0.08 * s; swingX = -0.5 * s; }
      else { hold.x -= 0.5 * s; hold.z -= 0.14 * s; hold.y += 0.06 * s; swingX = -0.45 * s; }
    }
  }
  // reloading: the gun comes in closer, the head glances down at it
  const rl = state.reload && kw < 0.01 && sw < 0.01 && cw < 0.01 ? state.reload : null;
  model.rlW = (model.rlW || 0) + ((rl ? 1 : 0) - (model.rlW || 0)) * Math.min(1, dt * 7);
  if (model.rlW < 0.002) model.rlW = 0;
  if (model.rlW && TUCK[kind]) hold.addScaledVector(TUCK[kind], model.rlW);
  model.neck.rotation.x -= 0.2 * model.rlW;
  hold.applyAxisAngle(YAXIS, -model.blade);
  model.gunHolder.rotation.y = -model.blade;
  model.gunHolder.rotation.x = swingX;
  model.gunHolder.visible = kw < 0.5;
  model.gunHolder.updateMatrix();
  const gun = model.gunHolder.children[0];
  const H = reloadHands(model, gun, rl, dt);
  if (gun) { gun.updateMatrix(); _gm.multiplyMatrices(model.gunHolder.matrix, gun.matrix); } else _gm.copy(model.gunHolder.matrix);
  _gq.setFromRotationMatrix(_gm);
  // a hanging sling (MAC-10) swings in the world as the player moves, turns and fires
  if (gun && gd.slingSegs && model.gunHolder.visible) {
    model.gunHolder.updateWorldMatrix(true, false);
    _slW.multiplyMatrices(model.gunHolder.matrixWorld, gun.matrix).decompose(_slP, _slR, _slS);
    _slP.copy(gd.slingSegs[0].position).applyMatrix4(_slW);
    const kick = model.kick > (model.slKick || 0) + 0.3;
    model.slKick = model.kick;
    slingStep(gd, model, _slP, _slR, kick, dt);
  }
  const work = Math.sin(model.t * 7) * 0.025;
  for (const right of [true, false]) {
    const arm = right ? model.armR : model.armL;
    if (!arm.hand) continue;
    const pt = right ? gd.grip : gd.fore;
    if (H) wearGlove(arm.hand, 'rig'); else wearGlove(arm.hand, cw > 0.5 ? 'hook' : sw > 0.5 || kw > 0.5 ? 'flat' : pt ? null : right && arm.hand.userData.carry ? 'hook' : 'relax');
    // where the hand holds the gun, and how it is turned (arms space)
    if (H) {
      const h = right ? H.R : H.L;
      _hp.copy(h.wrist).applyMatrix4(model.gunHolder.matrix); _hq.multiplyQuaternions(model.gunHolder.quaternion, h.q);
      bendFingers(arm.hand.userData.on, h.a);
    } else if (pt) {
      _hp.copy(pt);
      if (!right && (gd.foreKind === 'under' || gd.foreKind === 'pump')) { _hp.y += 0.026; if (gd.foreKind === 'under') _hp.z -= 0.03; }      // (as holdSpace in anim.js)
      _hp.applyMatrix4(_gm);
      _hq.copy(_gq).multiply(right ? _qa.setFromEuler(_eu.set(-(gd.gripTilt || 0), 0, 0)) : leftHoldQuat(gd, _qa));
    } else if (model.weapon === 'none') {      // empty hands swing at your sides
      _hp.set(right ? 0.25 : -0.25, -0.705 + Math.sin(model.phase + (right ? 0 : Math.PI)) * 0.03, -0.05 - Math.sin(model.phase + (right ? Math.PI : 0)) * 0.12 * Math.min(1, (state.speed || 0) / 3)); _hq.copy(right ? Q_HANG_R : Q_HANG_L);
    }
    else { _hp.set(right ? 0.1 : -0.24, -0.46, -0.16); _hq.copy(right ? Q_HANG_R : Q_HANG_L); }      // a free hand (the spoon is held in one)
    // working on the bomb: palms down, hands busy
    if (kw > 0.001) {
      _t.set(right ? 0.1 : -0.1, -0.55 + (right ? work : -work), -0.4);
      _hp.lerp(_t, kw);
      _hq.slerp(right ? Q_USE_R : Q_USE_L, kw);
    }
    // swimming: the breaststroke (arms space is kept level, -z ahead); climbing: hands on the rails, one above the other
    if (sw > 0.001) {
      const sd = right ? 1 : -1;
      if (sp < 0.35) { const t = smooth01(sp / 0.35); _t.set(sd * (0.08 + 0.34 * t), -0.22 - 0.1 * t, -0.56 + 0.3 * t); }
      else if (sp < 0.55) { const t = smooth01((sp - 0.35) / 0.2); _t.set(sd * (0.42 - 0.32 * t), -0.32 + 0.1 * t, -0.26 + 0.12 * t); }
      else { const t = smooth01(Math.min(1, (sp - 0.55) / 0.2)); _t.set(sd * (0.1 - 0.02 * t), -0.22, -0.14 - 0.42 * t); }
      _hp.lerp(_t, sw);
      _hq.slerp(right ? Q_USE_R : Q_USE_L, sw);
    }
    if (cw > 0.001) {
      const h = Math.sin(climbPh + (right ? Math.PI : 0)) * 0.13;
      _t.set(right ? 0.24 : -0.24, 0.12 + h, -0.3);
      _hp.lerp(_t, cw);
      _hq.slerp(_qa.identity(), cw);      // (a fist round an upright rail)
    }
    // aim the arm at the wrist, then seat the hand on the end of the forearm
    _w.copy(arm.hand.userData.wrist).applyQuaternion(_hq).add(_hp);
    // (a long gun's handguard can be further out than the arm: the hand slides back along it, as far as it has to)
    if (!H && pt && !right && shorten(_back, _rw.subVectors(_w, arm.sh.position), model.L1 + model.L2 - 0.006, _ax.set(0, 0, 1).applyQuaternion(_gq))) { _w.add(_back); _hp.add(_back); }
    _rw.copy(_w);
    settleArm(model, right ? 'R' : 'L', _w, dt, !!H);
    _hp.add(_w).sub(_rw);      // (the hand glides along with its arm)
    // (a hand reaching round a gun takes its elbow with it, so the wrist doesn't have to fold)
    const pole = right ? POLE_R : POLE_L;
    if (H) _pl.copy(pole).normalize().addScaledVector(_t.set(0, -1, 0).applyQuaternion(_hq), 0.9 * model.rlW); else _pl.copy(pole);
    if (H || (pt && kw < 0.5 && sw < 0.5 && cw < 0.5)) elbowOut(model, right ? 1 : -1, arm, _w, _pl, dt);
    solveArm(arm, _w, model.L1, model.L2, _pl);
    arm.sh.updateMatrix(); arm.el.updateMatrix(); arm.seg.updateMatrix();
    _sm.multiplyMatrices(arm.sh.matrix, arm.el.matrix).multiply(arm.seg.matrix);
    // if the gun is a little out of reach, the hand stays on the arm rather than floating
    _end.set(0, -model.L2 / 2, 0).applyMatrix4(_sm);
    _hp.add(_end.sub(_w));
    _hm.compose(_hp, _hq, _one);
    _sm.invert().multiply(_hm).decompose(arm.hand.position, arm.hand.quaternion, _sc);
  }
}
const smooth01 = t => t * t * (3 - 2 * t);
const _gm = new THREE.Matrix4(), _sm = new THREE.Matrix4(), _hm = new THREE.Matrix4(), _gq = new THREE.Quaternion(), _hq = new THREE.Quaternion(), _qa = new THREE.Quaternion();
const _hp = new THREE.Vector3(), _w = new THREE.Vector3(), _end = new THREE.Vector3(), _sc = new THREE.Vector3(), _one = new THREE.Vector3(1, 1, 1), _eu = new THREE.Euler();
// hand orientations for the left hand (see anim.js for the first-person versions)
const PALM_UP = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 1, 0), V(0, 0, -1), V(-1, 0, 0)));
const Q_UNDER = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 0.3).multiply(PALM_UP), Q_PUMP = new THREE.Quaternion().setFromAxisAngle(V(0, 0, 1), 0.2).multiply(PALM_UP);
const Q_USE_R = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, 1, 0), V(-1, 0, 0), V(0, 0, 1)));
const Q_USE_L = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(V(0, -1, 0), V(1, 0, 0), V(0, 0, 1)));
// a hand hanging by your side: fingers down, the palm towards your leg
const Q_HANG_R = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.72, 0, -0.35, 'XYZ')), Q_HANG_L = new THREE.Quaternion().setFromEuler(new THREE.Euler(-1.72, 0, 0.35, 'XYZ'));
function leftHoldQuat(gd, out) {
  if (gd.foreKind === 'under' || gd.foreKind === 'pump') return out.copy(gd.foreKind === 'pump' ? Q_PUMP : Q_UNDER);
  return out.setFromEuler(_eu.set(-(gd.gripTilt || 0), 0, gd.foreKind === 'cup' ? 0.35 : 0));
}
// sudden jumps in where a hand should go glide over a fraction of a second instead of snapping
// (still: a hand that knows its own way, reloading)
function settleArm(model, side, target, dt, still) {
  const k = 'set' + side;
  let s = model[k];
  if (!s) s = model[k] = { prev: target.clone(), off: new THREE.Vector3(), vel: new THREE.Vector3() };
  _hp2.subVectors(target, s.prev);
  if (!still && _hp2.length() > 3 * dt + 0.01) s.off.sub(_hp2);
  s.prev.copy(target);
  const w = 14;
  s.vel.addScaledVector(s.off, -w * w * dt).multiplyScalar(Math.max(0, 1 - 2 * w * dt));
  s.off.addScaledVector(s.vel, dt);
  target.add(s.off);
}
const _hp2 = new THREE.Vector3(), _pl = new THREE.Vector3();

// someone fired: kick the arms back a little
export function modelRecoil(model, strength = 1) { model.kick = Math.min(1.4, model.kick + strength); }
// someone swung the spoon (stab = the slow jab)
export function modelSwing(model, stab) { model.swingT = 0; model.swingStab = !!stab; }

// ---------- the bomb ----------
function bombInHand() {
  const g = new THREE.Group();
  buildBomb(g, 0.55);
  g.position.set(0, -0.03, -0.06);
  g.userData = { kind: 'bomb', grip: V(0.065, -0.03, 0.0), gripTilt: 0, fore: V(-0.065, -0.03, -0.02), foreKind: 'cup', muzzleAt: V(0, 0, -0.1) };
  const mz = new THREE.Object3D(); mz.position.copy(g.userData.muzzleAt); g.add(mz); g.userData.muzzle = mz;
  return g;
}
// explosive charge: wrapped blocks, timer with a screen and keypad, wires
function buildBomb(g, s = 1) {
  const wrap = mat('#5b4a3a', { rough: 0.9 }), tape = mat('#2a2a2a', { rough: 0.6 }), body = mat('#3b3f44', { metal: 0.3, rough: 0.5 });
  for (let i = 0; i < 4; i++) P(g, rbox(0.09 * s, 0.11 * s, 0.26 * s, 0.012 * s), wrap, (-0.135 + i * 0.09) * s, 0.055 * s, 0);
  for (const z of [-0.08, 0.08]) P(g, rbox(0.38 * s, 0.115 * s, 0.03 * s, 0.006 * s), tape, 0, 0.056 * s, z * s);
  P(g, rbox(0.17 * s, 0.035 * s, 0.13 * s, 0.008 * s), body, 0.06 * s, 0.125 * s, 0);
  P(g, rbox(0.08 * s, 0.006 * s, 0.035 * s, 0.002 * s), mat('#1a3a20', { emissive: '#2bd65a', rough: 0.4 }), 0.06 * s, 0.1435 * s, -0.035 * s);   // timer screen
  if (HI()) for (let i = 0; i < 9; i++) P(g, rbox(0.016 * s, 0.006 * s, 0.014 * s, 0.002 * s), mat('#cfcfcf', { rough: 0.5 }), (0.035 + (i % 3) * 0.022) * s, 0.1435 * s, (0.005 + Math.floor(i / 3) * 0.02) * s);
  // wires: loops from the side of the timer down into the blocks
  for (const [col, z, r] of [['#c0392b', -0.035, 0.03], ['#2e86c1', 0.0, 0.04], ['#f1c40f', 0.035, 0.05]]) {
    D(g, new THREE.TorusGeometry(r * s, 0.004 * s, 5, 12, Math.PI), mat(col, { rough: 0.6 }), (-0.024 - r) * s, 0.112 * s, z * s);
  }
  return g;
}
export function makeBombModel() {
  const g = new THREE.Group();
  buildBomb(g, 1);
  const light = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff2a1a' }));
  light.position.set(0.12, 0.155, -0.04);
  g.add(light);
  g.userData.light = light;
  return g;
}

// A gun or defuse kit lying on the floor
export function makeDropModel(kind, weapon) {
  const g = new THREE.Group();
  if (kind === 'kit') {
    P(g, rbox(0.3, 0.08, 0.2, 0.02), mat('#2f4f86', { rough: 0.7 }), 0, 0.04, 0);
    P(g, rbox(0.12, 0.03, 0.06, 0.008), mat('#c9b27a', { rough: 0.6 }), 0, 0.095, 0);
    P(g, rbox(0.06, 0.02, 0.14, 0.006), mat('#111', { rough: 0.6 }), 0.09, 0.09, 0);
  } else {
    const gun = gunMesh(weapon);
    if (gun.userData.silencer) gun.userData.silencer.visible = true;
    gun.rotation.z = Math.PI / 2;    // lying on its side
    gun.position.y = 0.04;
    g.add(gun);
  }
  g.traverse(o => { o.castShadow = false; });
  return g;
}

// ---------- the Backrooms creatures (our own designs) ----------
// makeMonsterModel() = It: the tall stiff machine further down (makeTallModel). It faces -z like the players.
// a soft round glow (eyes in the dark)
let glowTex = null;
function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(220,230,255,0.55)'); gr.addColorStop(1, 'rgba(160,180,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

export function makeMonsterModel() { return makeTallModel(); }
export function animateMonster(m, dt, o = {}) { return animateTall(m, dt, o); }

// ---------- It: the tall stiff machine (the main Backrooms entity; owner's design brief, our own look) ----------
// About 2.8 m of old black metal, nearly scraping the 2.9 m ceiling: flat bars, rams, rivets, an open rib cage round
// a motor drum, loose cables, arms that hang to its knees with four long flat fingers. A face of two plates that no
// longer line up, a deep socket in each with a pin-point of light far inside (pale; red once it has spotted you),
// and a hinged jaw of flat slats. Like an animatronic left running for decades.
let wearTex = null;
function wearTexture() {
  if (wearTex) return wearTex;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#8a8a8a'; g.fillRect(0, 0, 256, 256);
  let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 900; i++) {            // pitting and flaking
    const v = 90 + Math.floor(rnd() * 110);
    g.fillStyle = `rgba(${v},${v},${v},${0.12 + rnd() * 0.25})`;
    const r = 1 + rnd() * 7;
    g.beginPath(); g.ellipse(rnd() * 256, rnd() * 256, r, r * (0.4 + rnd()), rnd() * 3, 0, 7); g.fill();
  }
  for (let i = 0; i < 70; i++) {             // scratches down to brighter metal
    g.strokeStyle = `rgba(235,235,235,${0.15 + rnd() * 0.35})`; g.lineWidth = 0.5 + rnd();
    const x = rnd() * 256, y = rnd() * 256, a = rnd() * 6.3, l = 6 + rnd() * 40;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke();
  }
  for (let i = 0; i < 26; i++) {             // runs of old oil
    g.fillStyle = `rgba(20,20,20,${0.2 + rnd() * 0.3})`;
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 3, 20 + rnd() * 70);
  }
  wearTex = new THREE.CanvasTexture(c); wearTex.wrapS = wearTex.wrapT = THREE.RepeatWrapping; wearTex.repeat.set(2, 2);
  return wearTex;
}

function makeTallModel() {
  const wear = wearTexture();
  const iron = new THREE.MeshStandardMaterial({ color: '#0b0b0d', map: wear, bumpMap: wear, bumpScale: 0.004, roughness: 0.6, metalness: 0.5 });
  const plate = new THREE.MeshStandardMaterial({ color: '#070709', map: wear, bumpMap: wear, bumpScale: 0.006, roughness: 0.78, metalness: 0.4 });
  const worn = new THREE.MeshStandardMaterial({ color: '#131316', roughness: 0.32, metalness: 0.85 });     // rods rubbed bare, still dark
  const rubber = new THREE.MeshStandardMaterial({ color: '#050506', roughness: 0.95, metalness: 0 });
  const voidM = new THREE.MeshBasicMaterial({ color: '#000000' });
  const eyeM = new THREE.MeshBasicMaterial({ color: '#ffffff' });

  const add = (p, geo, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); p.add(o); return o; };
  const box = (p, w, h, d, m, x, y, z) => add(p, new THREE.BoxGeometry(w, h, d), m, x, y, z);
  const hang = (p, w, len, d, m, x = 0, y = 0, z = 0) => { const g = new THREE.BoxGeometry(w, len, d); g.translate(0, -len / 2, 0); return add(p, g, m, x, y, z); };
  const cyl = (p, r, len, m, x, y, z, axis = 'y', seg = 12, r2 = r) => {
    const o = add(p, new THREE.CylinderGeometry(r2, r, len, seg), m, x, y, z);
    if (axis === 'x') o.rotation.z = Math.PI / 2; else if (axis === 'z') o.rotation.x = Math.PI / 2;
    return o;
  };
  const rivet = (p, x, y, z) => add(p, new THREE.SphereGeometry(0.007, 6, 4), worn, x, y, z);
  const tube = (p, pts, r = 0.011) => add(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(q => new THREE.Vector3(...q))), 14, r, 5), rubber);
  const grp = (p, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); p.add(g); return g; };

  const root = new THREE.Group();
  const hips = grp(root, 0, 1.64, 0);
  box(hips, 0.36, 0.11, 0.15, plate, 0, 0.02, 0);
  cyl(hips, 0.034, 0.5, worn, 0, 0, 0, 'x');                    // the axle the legs hang on
  box(hips, 0.1, 0.16, 0.06, iron, 0, -0.04, 0.07);
  for (const x of [-0.15, -0.05, 0.05, 0.15]) rivet(hips, x, 0.05, -0.076);

  // legs: two flat bars and a ram for a thigh, a box tube and a guard for a shin, a slab for a foot
  const TH = 0.82, SH = 0.78;
  const legs = [];
  for (const sx of [-0.17, 0.17]) {
    const thigh = grp(hips, sx, 0, 0);
    cyl(thigh, 0.07, 0.085, iron, 0, 0, 0, 'x', 14);
    cyl(thigh, 0.018, 0.1, worn, 0, 0, 0, 'x', 6);
    for (const dx of [-0.036, 0.036]) hang(thigh, 0.012, TH, 0.055, iron, dx, 0, 0);
    cyl(thigh, 0.026, 0.42, plate, 0, -0.27, 0.0);               // ram body
    cyl(thigh, 0.012, 0.36, worn, 0, -0.62, 0.0);                // ram rod
    box(thigh, 0.084, 0.03, 0.06, plate, 0, -0.48, 0);
    const shin = grp(thigh, 0, -TH, 0);
    cyl(shin, 0.06, 0.1, iron, 0, 0, 0, 'x', 14);
    box(shin, 0.085, 0.11, 0.015, plate, 0, 0.0, -0.062);        // knee plate
    hang(shin, 0.05, SH, 0.05, iron);
    box(shin, 0.078, 0.44, 0.012, plate, 0, -0.36, -0.036);      // shin guard
    for (const y of [-0.17, -0.55]) for (const x of [-0.028, 0.028]) rivet(shin, x, y, -0.043);
    cyl(shin, 0.009, 0.6, worn, 0.0, -0.4, 0.045);               // strut behind
    const foot = grp(shin, 0, -SH, 0);
    cyl(foot, 0.04, 0.09, iron, 0, 0, 0, 'x', 10);
    box(foot, 0.115, 0.04, 0.31, plate, 0, -0.02, -0.07);
    box(foot, 0.09, 0.035, 0.1, iron, 0, 0.012, -0.16);
    legs.push({ thigh, shin, foot });
  }

  // spine: a stack of square blocks on one rod, dead straight
  const spine = grp(hips, 0, 0.06, 0);
  const verts = [];
  let parent = spine;
  for (let i = 0; i < 6; i++) {
    const v = grp(parent, 0, i ? 0.14 : 0, 0);
    if (i % 2) cyl(v, 0.05, 0.06, iron, 0, 0.04, 0, 'y', 8); else box(v, 0.085, 0.07, 0.085, plate, 0, 0.04, 0);
    cyl(v, 0.017, 0.15, worn, 0, 0.09, 0, 'y', 6);
    verts.push(v); parent = v;
  }
  tube(spine, [[0.05, 0, 0.06], [0.085, 0.3, 0.1], [0.05, 0.62, 0.09], [0.09, 0.84, 0.1]], 0.012);
  tube(spine, [[-0.04, 0, 0.06], [-0.1, 0.36, 0.09], [-0.05, 0.7, 0.11], [-0.1, 0.84, 0.1]], 0.009);

  // chest: an open cage of flat ribs round a motor drum, a heavy beam for shoulders
  const chest = grp(parent, 0, 0.16, 0);
  box(chest, 0.34, 0.44, 0.02, plate, 0, -0.12, 0.11);          // back plate
  for (const [x, y] of [[-0.14, 0.06], [0.14, 0.06], [-0.14, -0.3], [0.14, -0.3], [0, -0.12]]) rivet(chest, x, y, 0.123);
  for (let k = 0; k < 5; k++) {
    const r = add(chest, new THREE.TorusGeometry(0.17 - k * 0.012, 0.011, 4, 16, Math.PI), k === 3 ? plate : iron, 0, 0.04 - k * 0.085, 0.09);
    r.rotation.set(Math.PI / 2, 0, Math.PI); r.scale.set(1.15, 1.15, 1.6);
    if (k === 3) { r.rotation.y = 0.14; r.position.x = 0.012; }   // one rib knocked out of line
  }
  box(chest, 0.035, 0.42, 0.016, iron, 0, -0.12, -0.118);        // breastbone bar
  cyl(chest, 0.075, 0.17, plate, 0, -0.1, 0.0, 'x', 14);         // motor drum
  cyl(chest, 0.05, 0.03, worn, 0.1, -0.1, 0.0, 'x', 10);
  for (let k = 0; k < 8; k++) { const t = box(chest, 0.02, 0.034, 0.022, iron, -0.1, -0.1 + Math.cos(k * 0.785) * 0.07, Math.sin(k * 0.785) * 0.07); t.rotation.x = -k * 0.785; }
  cyl(chest, 0.062, 0.02, iron, -0.1, -0.1, 0, 'x', 12);
  box(chest, 0.78, 0.07, 0.09, plate, 0, 0.08, 0);               // shoulder beam
  for (const x of [-0.3, -0.18, 0.18, 0.3]) rivet(chest, x, 0.08, -0.047);
  tube(chest, [[-0.12, 0.04, -0.06], [-0.07, -0.2, -0.16], [0.03, -0.27, -0.15], [0.11, -0.05, -0.06]], 0.008);

  // neck: a ram with two guide rods
  const neck = grp(chest, 0, 0.1, 0);
  cyl(neck, 0.034, 0.11, plate, 0, 0.055, 0);
  cyl(neck, 0.018, 0.22, worn, 0, 0.11, 0);
  for (const x of [-0.05, 0.05]) cyl(neck, 0.007, 0.2, worn, x, 0.1, 0.01, 'y', 5);
  tube(neck, [[0.03, -0.02, 0.07], [0.07, 0.1, 0.1], [0.03, 0.2, 0.08]], 0.01);

  // head: a tall narrow case; two face plates out of line, a socket in each, a hinged jaw full of flat slats
  const head = grp(neck, 0, 0.2, 0);
  head.rotation.order = 'YXZ';
  const skull = cyl(head, 0.094, 0.3, plate, 0, 0.17, 0, 'y', 8, 0.078);
  skull.scale.set(0.88, 1, 1.1); skull.rotation.y = Math.PI / 8;
  box(head, 0.13, 0.014, 0.15, iron, 0, 0.326, 0);
  cyl(head, 0.012, 0.02, worn, 0, 0.34, 0, 'y', 6);
  cyl(head, 0.02, 0.2, worn, 0, 0.2, 0.02, 'x', 8);              // bolt through the temples
  box(head, 0.085, 0.11, 0.05, iron, 0, 0.14, 0.105);            // gearbox on the back of the skull
  tube(head, [[0.03, 0.1, 0.12], [0.05, 0.02, 0.13], [0.03, -0.03, 0.09]], 0.009);
  tube(head, [[-0.03, 0.12, 0.12], [-0.06, 0.03, 0.12], [-0.03, -0.03, 0.09]], 0.007);
  for (const [sx, dy, rz] of [[-1, 0, 0], [1, -0.016, -0.045]]) {
    const f = grp(head, sx * 0.041, 0.185 + dy, -0.103);
    f.rotation.set(0, -sx * 0.2, rz);
    box(f, 0.078, 0.23, 0.012, iron, 0, 0, 0);
    for (const [x, y] of [[-0.028, 0.1], [0.028, 0.1], [-0.028, -0.1], [0.028, -0.1]]) rivet(f, x, y, -0.008);
    const r = sx < 0 ? 0.027 : 0.019, ey = sx < 0 ? 0.045 : 0.052;
    cyl(f, r, 0.03, voidM, 0, ey, -0.002, 'z', 14);              // the socket
    const rim = add(f, new THREE.TorusGeometry(r + 0.004, 0.005, 5, 16), worn, 0, ey, -0.008);
    if (sx > 0) rim.scale.set(1, 1, 1.6);
    box(f, 0.05, 0.004, 0.004, voidM, 0, -0.03, -0.007);         // vent slots under the eye
    box(f, 0.05, 0.004, 0.004, voidM, 0, -0.045, -0.007);
  }
  const brow = box(head, 0.18, 0.024, 0.03, plate, 0, 0.305, -0.1); brow.rotation.z = 0.035;
  for (let k = 0; k < 8; k++) box(head, 0.011, 0.034, 0.006, worn, -0.056 + k * 0.016, 0.062, -0.106);   // upper slats
  const halos = [];
  const haloMat = new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  for (const [x, y, r] of [[-0.039, 0.23, 0.0065], [0.043, 0.221, 0.0055]]) {
    add(head, new THREE.SphereGeometry(r, 8, 6), eyeM, x, y, -0.122);
    const h = new THREE.Sprite(haloMat); h.position.set(x, y, -0.132); head.add(h); halos.push(h);
  }
  const jaw = grp(head, 0, 0.042, 0.0);
  for (const x of [-0.088, 0.088]) { box(jaw, 0.012, 0.03, 0.13, iron, x, -0.03, -0.05); cyl(jaw, 0.022, 0.014, worn, x, 0, 0, 'x', 10); }
  box(jaw, 0.188, 0.055, 0.014, iron, 0, -0.045, -0.112);
  box(jaw, 0.16, 0.012, 0.1, plate, 0, -0.066, -0.06);
  for (let k = 0; k < 8; k++) box(jaw, 0.011, 0.03, 0.006, worn, -0.056 + k * 0.016, -0.012, -0.106);    // lower slats
  box(jaw, 0.17, 0.05, 0.004, voidM, 0, -0.03, -0.098);          // the dark behind the slats

  // arms: hang to the knees. Two bars, a ram along the forearm, four long flat fingers.
  const UA = 0.8, FA = 0.84;
  const arms = [];
  for (const sx of [-0.41, 0.41]) {
    const side = Math.sign(sx);
    const sh = grp(chest, sx, 0.08, 0);
    cyl(sh, 0.078, 0.1, iron, 0, 0, 0, 'x', 14);
    cyl(sh, 0.02, 0.13, worn, 0, 0, 0, 'x', 6);
    for (const dx of [-0.03, 0.03]) hang(sh, 0.011, UA, 0.048, iron, dx, 0, 0);
    box(sh, 0.07, 0.028, 0.05, plate, 0, -0.3, 0); box(sh, 0.07, 0.028, 0.05, plate, 0, -0.58, 0);
    tube(sh, [[0.02 * side, -0.02, 0.04], [0.05 * side, -0.4, 0.06], [0.015 * side, -0.78, 0.04]], 0.009);
    const el = grp(sh, 0, -UA, 0);
    cyl(el, 0.052, 0.085, iron, 0, 0, 0, 'x', 12);
    hang(el, 0.042, FA, 0.042, iron);
    cyl(el, 0.02, 0.36, plate, 0.0, -0.24, 0.042);
    cyl(el, 0.009, 0.34, worn, 0.0, -0.56, 0.042);
    box(el, 0.066, 0.34, 0.011, plate, 0, -0.42, -0.03);
    for (const y of [-0.28, -0.56]) for (const x of [-0.022, 0.022]) rivet(el, x, y, -0.037);
    const hand = grp(el, 0, -FA, 0);
    cyl(hand, 0.03, 0.07, worn, 0, 0, 0, 'x', 8);
    box(hand, 0.082, 0.085, 0.022, plate, 0, -0.055, 0);
    const claws = [];
    for (let k = 0; k < 4; k++) {
      const f = grp(hand, -0.031 + k * 0.0207, -0.098, 0); f.rotation.z = (k - 1.5) * 0.05;
      const k1 = grp(f); cyl(k1, 0.009, 0.019, worn, 0, 0, 0, 'x', 6); hang(k1, 0.015, 0.16, 0.008, iron);
      const k2 = grp(k1, 0, -0.16, 0); cyl(k2, 0.008, 0.018, worn, 0, 0, 0, 'x', 6); hang(k2, 0.013, 0.15 - (k === 3 ? 0.03 : 0), 0.007, iron);
      claws.push({ k1, k2 });
    }
    arms.push({ sh, el, hand, claws, side });
  }
  // every joint's fixed parts become one mesh per material (a few hundred parts would be too many for a phone)
  const groups = []; root.traverse(o => { if (o.isGroup) groups.push(o); });
  for (const g of groups) mergeStatic(g);
  root.traverse(o => { if (o.isMesh) o.castShadow = true; });
  root.scale.setScalar(0.88);            // about 2.8 m: its head nearly scrapes the 2.9 m ceiling
  const m = { root, hips, legs, spine, verts, chest, neck, head, jaw, arms, TH, SH, tall: true, monster: true, label: null,
    s: {}, tg: null, t: 0, clock: 0, key: 0, jolt: 0, idleT: 1.5, nt: 0, mode: '', scan: 0, scanDir: 1, glowExt: 0.15, chase: 0, stepHit: false };
  // game.js: how much its eyes show where it stands (dark / in a flashlight = more). animateTall adds its own
  // (burning once it has seen you) and the colour.
  m.setGlow = (k) => { m.glowExt = k; };
  m.eyes = (k, red) => {
    const v = 0.3 + 0.7 * k;
    eyeM.color.setRGB(v, v * 0.93 * (1 - red * 0.95), v * 0.86 * (1 - red * 0.97));
    haloMat.color.setRGB(1, 1 - red * 0.9, 1 - red * 0.93);
    haloMat.opacity = Math.min(1, k * 0.8);
    for (const h of halos) h.scale.setScalar(0.02 + (0.045 + 0.03 * red) * k);
  };
  m.eyes(0.15, 0);
  return m;
}

// How the tall one moves. Nothing eases: every joint is a motor that turns at one fixed speed to its next position
// and stops dead, and positions only change on a tick of its step clock, so it moves in sudden jumps with
// stillness between.
// o.mode (from the host, in its weapon field 'm:<mode>:<n>[:<body id>]'): idle, listen, walk, stalk, search, run,
//   notice (it has just seen you: body frozen, head snapped onto you, a 1 s stare), peek (o.side ±1), kick, freeze
//   (game.js passes dt 0), and catching someone with its right arm: seize (o.side 1 = by the leg, bent right down) ->
//   hoist -> slam / slamWall (o.side 0…3 = the key frame: swung up, halfway, the hit, the settle) -> drag / hang.
// o.lookYaw: where its target is, as an angle from straight ahead (the host sends it in the pitch field).
const TALL_WALK_KEYS = 3;          // positions a walking step (owner asked for 3; 2 = the first version)
function animateTall(m, dt, o = {}) {
  const mode = o.mode === 'grab' ? 'seize' : o.mode || 'walk', speed = o.speed || 0, n = Number(o.side) || 0;
  m.t += dt;
  if (mode !== m.mode) { m.mode = mode; m.nt = 0; m.idleT = 0.6; }
  m.nt += dt;
  const sv = (key, target, rate) => {
    let c = m.s[key]; if (c === undefined) c = target;
    const d = target - c, st = rate * dt;
    c += Math.abs(d) <= st ? d : Math.sign(d) * st;
    m.s[key] = c; return c;
  };
  if (!m.tg) m.tg = { th: [0, 0], shn: [0, 0], arm: [0, 0], el: [0, 0], k1: 0.1, k2: 0.25, lean: 0, tilt: 0, yaw: 0, pitch: 0, roll: 0, jaw: 0.05, glow: 0.15, twist: 0, armZ: 0, grip: 0 };
  const g = m.tg;
  const run = mode === 'run', frozen = mode === 'notice' || mode === 'freeze';
  const catching = mode === 'seize' || mode === 'hoist' || mode === 'slam' || mode === 'slamWall' || mode === 'drag' || mode === 'hang';
  const gait = mode === 'walk' || mode === 'search' || mode === 'stalk' || mode === 'drag' || run;
  const moving = gait && speed > 0.35;
  const per = run ? 2 : TALL_WALK_KEYS;
  const A = run ? 0.57 : mode === 'search' ? 0.44 : mode === 'stalk' ? 0.36 : 0.4;

  if (moving) {
    // the step clock keeps time with how fast it is really going, so its feet don't slide
    m.clock += dt * per * Math.min(speed, 6.5) / (2.46 * Math.sin(A));
    const k = Math.floor(m.clock);
    if (k !== m.key) { m.key = k; m.jolt = 1; if (((k % per) + per) % per === 0) m.stepHit = true; }
  }
  m.jolt *= Math.exp(-dt * 15);

  if (!frozen) {
    if (moving) {
      const nn = per * 2, k = ((m.key % nn) + nn) % nn, lead = k < per ? 0 : 1, back = 1 - lead, ph = k % per;
      if (ph === 0) {                 // a foot comes down in front
        g.th[lead] = A; g.shn[lead] = -0.03;
        g.th[back] = -A * 0.85; g.shn[back] = run ? -0.5 : -0.16;
        g.tilt = (lead ? -1 : 1) * (run ? 0.045 : 0.03);
      } else if (per === 3 && ph === 1) {      // the back foot peels up off the floor behind it
        g.th[lead] = A * 0.5; g.shn[lead] = 0; g.th[back] = -0.1; g.shn[back] = -0.8;
      } else {                        // the back leg is pulled up and through
        g.th[lead] = 0.02; g.shn[lead] = 0;
        g.th[back] = run ? 0.98 : A; g.shn[back] = run ? -1.5 : -0.95;
      }
      // chasing: both arms out in front, elbows a bit bent and not quite the same
      g.arm[0] = g.arm[1] = run ? 1.58 : mode === 'stalk' ? 0.55 : 0; g.el[0] = run ? 0.52 : mode === 'stalk' ? 0.3 : 0; g.el[1] = run ? 0.38 : mode === 'stalk' ? 0.2 : 0;
      if (!run && mode !== 'stalk') { g.arm[lead] = -0.05; g.arm[back] = 0.05; }
    } else {
      g.th[0] = g.th[1] = 0; g.shn[0] = g.shn[1] = 0; g.tilt = 0;
      g.arm[0] = g.arm[1] = 0; g.el[0] = g.el[1] = 0;
    }
    g.lean = run ? -0.3 : mode === 'stalk' ? -0.14 : 0;
    g.k1 = run ? -0.3 : mode === 'stalk' ? -0.2 : 0.1;
    g.k2 = run ? 0.6 : mode === 'stalk' ? 0.5 : 0.25;
    g.twist = 0; g.armZ = 0; g.grip = 0;
    if (mode === 'kick') {
      // kicking a door in: one leg drawn up, driven straight out, set down; every 0.75 s (the host's rhythm)
      const c = (m.t % 0.75) / 0.75;
      g.th[1] = c < 0.4 ? 0.95 : c < 0.62 ? 1.2 : 0.1; g.shn[1] = c < 0.4 ? -1.55 : c < 0.62 ? -0.05 : -0.1;
      g.lean = c >= 0.4 && c < 0.62 ? 0.14 : 0.04;
    }
    // catching someone: its right arm does the work
    if (catching) {
      g.grip = mode === 'seize' ? 0 : 1;
      if (mode === 'seize') {
        const low = n === 1;                 // by the leg: it has to fold right down to reach
        g.lean = low ? -0.95 : -0.3; g.arm[1] = low ? 0.35 : 1.2; g.el[1] = 0.15; g.arm[0] = -0.2;
        if (low) { g.th[0] = g.th[1] = 0.5; g.shn[0] = g.shn[1] = -1.0; }
      } else if (mode === 'hoist') { g.lean = 0.06; g.arm[1] = 1.5; g.el[1] = 0.32; g.arm[0] = 0; }      // held up at arm's length, looked at
      else if (mode === 'slam') {
        // four positions a slam: swung up high, halfway down, the hit, the settle.   lean  arm   elbow thigh shin
        const K = [[0.12, 1.55, 0.2, 0, 0], [-0.35, 1.0, 0.1, 0.15, -0.3], [-0.8, 0.25, 0.1, 0.45, -0.9], [-0.68, 0.42, 0.22, 0.32, -0.65]][n] || [0, 1.5, 0.3, 0, 0];
        g.lean = K[0]; g.arm[1] = K[1]; g.el[1] = K[2]; g.th[0] = g.th[1] = K[3]; g.shn[0] = g.shn[1] = K[4]; g.arm[0] = n ? -0.25 : 0.1;
      } else if (mode === 'slamWall') {
        // turned away from the wall, halfway round, the hit, the settle.            twist arm   elbow out  lean
        const K = [[0.75, 1.45, 0.3, 0, 0], [-0.15, 1.5, 0.15, 0.1, -0.05], [-1.05, 1.5, 0.05, 0.2, -0.1], [-0.9, 1.4, 0.22, 0.15, -0.05]][n] || [0, 1.5, 0.3, 0, 0];
        g.twist = K[0]; g.arm[1] = K[1]; g.el[1] = K[2]; g.armZ = K[3]; g.lean = K[4];
      } else if (mode === 'hang') { g.lean = 0.05; g.arm[1] = 1.95; g.el[1] = 0.25; g.arm[0] = 0.9; g.el[0] = 0.5; }   // lifting the body up against the wall
      else { g.lean = -0.08; g.arm[1] = -0.55; g.el[1] = 0; }                                              // drag: the arm hangs back, its hand shut on you
    }
  }

  // head, jaw, eyes
  const lookYaw = Math.max(-2.9, Math.min(2.9, o.lookYaw || 0));
  let headRate = 9, red = 0;
  if (mode === 'notice' || run) {
    // the snap: straight onto you, as fast as the motor goes; then it holds perfectly still
    g.yaw = lookYaw; g.pitch = -0.26; headRate = 42; red = 1; g.glow = 1;
    if (mode === 'notice') { g.roll = m.nt > 0.5 ? 0.3 : 0; g.jaw = m.nt > 0.8 ? 0.5 : 0.05; }   // one click of the head to the side, then the jaw drops
    else { g.roll = 0.3; g.jaw = 0.5; }
  } else if (catching) {
    headRate = 30; g.glow = mode === 'drag' ? 0.15 : 1; red = mode === 'drag' ? 0 : 1;
    g.jaw = mode === 'seize' || mode === 'slam' || mode === 'slamWall' ? 0.85 : mode === 'drag' ? 0.05 : 0.35;
    if (mode === 'drag') { g.yaw = 0; g.pitch = 0; g.roll = 0; }
    else if (mode === 'hoist' || mode === 'hang' || ((mode === 'slam' || mode === 'slamWall') && !n)) { g.yaw = -0.4; g.pitch = 0.05; g.roll = m.nt > 0.3 ? 0.3 : 0; }   // it turns its head to look at what it's holding
    else { g.yaw = mode === 'slamWall' ? -0.5 : -0.2; g.pitch = mode === 'slamWall' ? -0.1 : -0.55; g.roll = 0; }
  } else if (mode === 'search') {
    m.idleT -= dt;
    if (m.idleT <= 0) { m.idleT = 0.55; m.scan += m.scanDir; if (Math.abs(m.scan) >= 2) m.scanDir = -m.scanDir; }
    g.yaw = m.scan * 0.5; g.pitch = -0.12; g.roll = 0; g.jaw = 0.05; g.glow = 0.3;
  } else if (mode === 'freeze') {
    g.glow = 0.6;
  } else {
    g.glow = mode === 'stalk' || mode === 'peek' ? 0.5 : 0.15; g.jaw = mode === 'kick' ? 0.4 : 0.05; g.pitch = mode === 'stalk' ? -0.2 : 0;
    if (mode === 'walk' || mode === 'stalk' || mode === 'kick') { g.yaw = 0; g.roll = 0; }
    else if (mode === 'peek') { g.yaw = 0; g.roll = 0; }
    else {
      // standing: nothing moves at all (it doesn't breathe), then one part clicks to a new position.
      // listening: its head is cocked hard over, and clicks round to another angle more often
      m.idleT -= dt;
      if (mode === 'listen' && !g.roll) g.roll = Math.random() < 0.5 ? -0.42 : 0.42;
      if (m.idleT <= 0) {
        m.idleT = mode === 'listen' ? 0.7 + Math.random() * 0.9 : 1.6 + Math.random() * 2.8;
        const r = Math.random();
        if (r < 0.55) g.yaw = (Math.floor(Math.random() * 5) - 2) * 0.38;
        else if (r < 0.8) g.roll = mode === 'listen' ? -g.roll : (Math.floor(Math.random() * 3) - 1) * 0.26;
        else { m.flickT = 0.16; m.flickI = Math.floor(Math.random() * 8); }
      }
    }
  }
  m.flickT = Math.max(0, (m.flickT || 0) - dt);

  // drive the motors
  const legRate = run ? 17 : mode === 'kick' ? 16 : catching && mode !== 'drag' ? 12 : 7.5 + speed;
  // taller than the doors (2.2 m): it folds at the knees and tips forward to get through
  const dk = sv('duck', (o.duck || 0) > 0.3 ? 1 : 0, 5);
  const pk = sv('peek', mode === 'peek' ? (n < 0 ? -1 : 1) : 0, 3.2);        // leaning out round a corner
  const th = [sv('th0', g.th[0], legRate) + 0.75 * dk, sv('th1', g.th[1], legRate) + 0.75 * dk];
  const sn = [sv('sn0', g.shn[0], legRate * 1.8) - 1.35 * dk, sv('sn1', g.shn[1], legRate * 1.8) - 1.35 * dk];
  let reach = 0;
  m.legs.forEach((L, i) => {
    L.thigh.rotation.x = th[i]; L.shin.rotation.x = sn[i]; L.foot.rotation.x = -(th[i] + sn[i]);
    L.thigh.rotation.z = -pk * 0.18;
    reach = Math.max(reach, m.TH * Math.cos(th[i]) + m.SH * Math.cos(th[i] + sn[i]));
  });
  m.hips.position.y = reach + 0.04;                                  // the lower foot is always on the floor
  m.hips.rotation.z = sv('tilt', g.tilt, 1.2) + pk * 0.42;
  const lean = sv('lean', g.lean, mode === 'slam' || mode === 'seize' ? 11 : 3.5) - 0.32 * dk;
  m.spine.rotation.x = lean;
  m.spine.rotation.y = sv('twist', g.twist, mode === 'slamWall' ? (n ? 18 : 6) : 4);
  const grip = sv('grip', g.grip, 25), armZ = sv('armZ', g.armZ, 10);
  m.chest.rotation.x = m.jolt * 0.035 * (moving ? 1 : 0);            // every step shudders up through it
  m.arms.forEach((a, i) => {
    a.sh.rotation.x = sv('arm' + i, g.arm[i], mode === 'slam' || mode === 'slamWall' ? 18 : mode === 'seize' || mode === 'hoist' || run ? 14 : 5) - lean * (run ? 0 : 0.6);
    a.sh.rotation.z = a.side * (0.045 + (i === 1 ? armZ : 0)) + pk * 0.2;
    a.el.rotation.x = sv('el' + i, g.el[i], 8) + m.jolt * 0.03 * (moving ? 1 : 0);
    const gr = i === 1 ? grip : 0;
    const k1 = sv('k1', g.k1, 9) * (1 - gr) + 0.35 * gr, k2 = sv('k2', g.k2, 9) * (1 - gr) + 1.3 * gr;
    a.claws.forEach((f, k) => {
      const fl = m.flickT > 0 && m.flickI === i * 4 + k ? 0.85 : 0;
      f.k1.rotation.x = k1 + fl + (k - 1.5) * 0.03; f.k2.rotation.x = k2 + fl * 0.6;
    });
  });
  m.head.rotation.y = sv('yaw', g.yaw, headRate);
  m.head.rotation.x = sv('pitch', g.pitch, headRate) - lean - m.jolt * 0.05 * (moving ? 1 : 0);
  m.head.rotation.z = sv('roll', g.roll, 7) - pk * 0.6;
  m.jaw.rotation.x = -sv('jaw', g.jaw, 6) - (run ? Math.max(0, m.jolt - 0.5) * 0.25 : 0);     // the jaw rattles when it runs
  const rd = sv('red', red, 14);
  m.eyes(Math.max(sv('glow', g.glow, 8) * (rd > 0.5 || g.glow > 0.2 ? 1 : 0), m.glowExt), rd);
  m.chase = run ? 1 : 0;
}

// The arm that comes down out of a hole in the ceiling (or round a corner): the tall one's kind of arm, only
// longer: black worn metal, two flat bars for an upper arm, a box tube and a ram for a forearm, three long flat
// fingers. Its root is the shoulder; it hangs along -y. (brfx.js bends upper / lower and opens the claws.)
export function makeSnatchArm() {
  const wear = wearTexture();
  const black = new THREE.MeshStandardMaterial({ color: '#0b0b0d', map: wear, bumpMap: wear, bumpScale: 0.004, roughness: 0.6, metalness: 0.5 });
  const joint = new THREE.MeshStandardMaterial({ color: '#131316', roughness: 0.32, metalness: 0.85 });
  const bar = (w, len, d) => { const g = new THREE.BoxGeometry(w, len, d); g.translate(0, -len / 2, 0); return g; };
  const hinge = (r, w) => { const o = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12), joint); o.rotation.z = Math.PI / 2; return o; };
  const at = (o, x, y, z) => { o.position.set(x, y, z); return o; };
  const root = new THREE.Group();
  const upper = new THREE.Group(); root.add(upper);
  upper.add(hinge(0.06, 0.1));
  for (const dx of [-0.03, 0.03]) upper.add(at(new THREE.Mesh(bar(0.011, 1.0, 0.048), black), dx, 0, 0));
  for (const y of [-0.35, -0.7]) upper.add(at(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.028, 0.05), black), 0, y, 0));
  const lower = new THREE.Group(); lower.position.y = -1.0; upper.add(lower);
  lower.add(hinge(0.048, 0.085));
  lower.add(new THREE.Mesh(bar(0.04, 0.95, 0.04), black));
  lower.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.019, 0.019, 0.4, 8), black), 0, -0.26, 0.04));
  lower.add(at(new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.38, 6), joint), 0, -0.62, 0.04));
  const hand = new THREE.Group(); hand.position.y = -0.95; lower.add(hand);
  hand.add(hinge(0.028, 0.07));
  const claws = [];
  for (const a of [-0.6, 0, 0.6]) {
    const f = new THREE.Group(); f.rotation.y = a; hand.add(f);
    f.add(new THREE.Mesh(bar(0.015, 0.27, 0.008), black));
    claws.push(f);
  }
  root.traverse(o => { o.frustumCulled = false; });
  return { root, upper, lower, hand, claws };
}
