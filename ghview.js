// Green Hills' look (ghmap.js is the layout): plain smooth hills of long yellow-green grass lying over in the wind
// (real blades round you: ghgrass.js), a bright noon sky with soft heaped-up clouds, a milky summer haze, winding dark
// roads with a dark kerb, white picket fences, stop signs, a pale water tower on a hill, cream-walled red-roofed houses
// with small windows in a grid, and one white door standing alone on the farthest hilltop.
// Everything is made here in code (our own design after the owner's reference pictures; nothing copied).
//
// The ground is drawn in four nested meshes, finer near you: 2 m (a 320 m square round you), 4 m (960 m), 16 m (the
// whole land and 480 m round it) and 64 m (the far hills out to the horizon). Each one moves its middle out of the way
// where a finer one is drawn (uHole: those vertices drop out of sight), and the two near ones follow you. The houses all
// share one plan, so each part of a house is one instanced mesh for every house (near houses get the full detail and
// their insides, far ones a plain box with painted windows).
import * as THREE from 'three';
import { GH, HOUSE } from './ghmap.js';
import { buildGrass, grassReach } from './ghgrass.js';

const SUN = new THREE.Vector3(0.42, 0.85, 0.32).normalize();      // the sun, high at noon (towards it; ~58° up, so the hills have some shape)
const SUN_I = 2.5, HEMI_I = 0.9;                                   // (more sun, less sky light than before: the slopes away from it darker)
export const SUN_NOON = Math.asin(SUN.y);                           // (its height then; at dusk it drops below the hills: setSun)
const PITCH = Math.tan(36 * Math.PI / 180);                         // the roofs' slope
// (owner's picture: a washed-out summer sky, a bright hazy sun, a soft pale haze over the land)
const SKY = { zenith: '#5a8bcb', horizon: '#d9e3ea', haze: '#dbe3e7' };

// ---------- small helpers ----------
const rngOf = (seed) => { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, repeat = true, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const col = (hex) => new THREE.Color(hex);

// a geometry made of quads (each made to face its normal), with colours and uvs
class Geo {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.ix = []; }
  quad(a, b, c, d, n, color, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    // (turn it round if it would face away from n)
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
    if (cx * n[0] + cy * n[1] + cz * n[2] < 0) { [b, d] = [d, b]; uv = [uv[0], uv[3], uv[2], uv[1]]; }
    const k = this.p.length / 3;
    for (const [q, t] of [[a, uv[0]], [b, uv[1]], [c, uv[2]], [d, uv[3]]]) { this.p.push(q[0], q[1], q[2]); this.n.push(n[0], n[1], n[2]); this.c.push(color.r, color.g, color.b); this.uv.push(t[0], t[1]); }
    this.ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  // an axis-aligned box; skip: faces to leave out ('px', 'nx', 'py', 'ny', 'pz', 'nz'); uv in metres (scale s)
  box(x0, y0, z0, x1, y1, z1, color, skip = '', s = 1) {
    const F = [
      ['px', [x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], [z0, y0, z1, y1]],
      ['nx', [x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [-1, 0, 0], [z0, y0, z1, y1]],
      ['py', [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], [x0, z0, x1, z1]],
      ['ny', [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], [x0, y0, z0], [0, -1, 0], [x0, z0, x1, z1]],
      ['pz', [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], [x0, y0, x1, y1]],
      ['nz', [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], [x0, y0, x1, y1]],
    ];
    for (const [k, a, b, c, d, n, r] of F) {
      if (skip.includes(k)) continue;
      this.quad(a, b, c, d, n, color, [[r[0] / s, r[1] / s], [r[2] / s, r[1] / s], [r[2] / s, r[3] / s], [r[0] / s, r[3] / s]]);
    }
  }
  tri(a, b, c, n, color) {
    const k = this.p.length / 3;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    if ((uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0) [b, c] = [c, b];
    for (const q of [a, b, c]) { this.p.push(q[0], q[1], q[2]); this.n.push(n[0], n[1], n[2]); this.c.push(color.r, color.g, color.b); this.uv.push(q[0], q[1]); }
    this.ix.push(k, k + 1, k + 2);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.ix);
    g.computeBoundingSphere();
    return g;
  }
}

// a material that is lit as if indoors: almost none of the sun, less of the sky (the houses' insides keep their gloom
// even with shadows switched off); torches (spot lights) still light it fully
function indoor(mat, key) {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin
      .replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= 0.08;')
      .replace('irradiance += getHemisphereLightIrradiance( hemisphereLights[ i ], geometryNormal );', 'irradiance += vec3(dot(getHemisphereLightIrradiance( hemisphereLights[ i ], vec3(0.0, 1.0, 0.0) ), vec3(0.3, 0.45, 0.25))) * (0.5 + 0.12 * geometryNormal.y);'));
  };
  mat.customProgramCacheKey = () => 'gh-indoor-' + key;
  return mat;
}

// ---------- textures ----------
// the grass: the owner's photo for the look (longer grass lying over one way, so it shows as soft streaks combed along u,
// darker clumps, a paler sheen where the blades catch the light, thin blades the same way, a few bright specks: seed heads,
// dew); its colour (GRASS_PAL) from the owner's later picture of sunny hills by a road: a light yellow-green, sage-green in
// places, bright yellow where the sun catches it, darker olive in the clumps. A real colour picture; the ground's vertex colours only make
// it a little lighter or darker across the hills, and far off, where the picture is too fine to see, its average is used.
const GRASS_PAL = { mid: '110,116,56', mid2: '106,120,66', dark: '82,90,40', olive: '74,76,36', light: '152,152,58' };
function grassTex() {
  const S = 512, [c, g] = canvas(S, S), R = rngOf(31), P = GRASS_PAL;
  g.fillStyle = 'rgb(108,117,58)'; g.fillRect(0, 0, S, S);
  // (everything near an edge is drawn again on the other side, so the tiles meet without a seam)
  const wrap = (x, y, r, fn) => {
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) if (x + ox > -r && x + ox < S + r && y + oy > -r && y + oy < S + r) fn(x + ox, y + oy);
  };
  // irregular clumps: a few soft blobs in a row along u, each a little off the last, so the edges wander like the photo's
  const clump = (n, len0, len1, wid0, wid1, tones, a0, a1) => {
    for (let i = 0; i < n; i++) {
      let x = R() * S, y = R() * S;
      const len = len0 + R() * (len1 - len0), wid = wid0 + R() * (wid1 - wid0), t = tones[Math.floor(R() * tones.length)], al = a0 + R() * (a1 - a0);
      const k = 2 + Math.floor(R() * 4);
      for (let j = 0; j < k; j++) {
        const rx = len * (0.35 + R() * 0.35), ry = wid * (0.6 + R() * 0.6), rot = (R() - 0.5) * 0.5;
        wrap(x, y, rx, (px, py) => {
          g.save(); g.translate(px, py); g.rotate(rot); g.scale(1, ry / rx);
          const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
          gr.addColorStop(0, `rgba(${t},${al})`); gr.addColorStop(0.5, `rgba(${t},${al * 0.6})`); gr.addColorStop(1, `rgba(${t},0)`);
          g.fillStyle = gr; g.fillRect(-rx, -rx, rx * 2, rx * 2);
          g.restore();
        });
        x += len * (0.25 + R() * 0.3); y += (R() - 0.5) * wid * 0.9;
      }
    }
  };
  clump(70, 70, 170, 12, 30, [P.dark, P.dark, P.olive], 0.35, 0.65);      // dark clumps: dark green, some dark olive
  clump(60, 60, 150, 10, 26, [P.mid, P.mid2], 0.4, 0.7);                   // the two mid greens, so the ground isn't one flat tone
  clump(70, 50, 130, 8, 20, [P.light], 0.25, 0.5);                         // yellow-green sheen
  clump(240, 18, 50, 4, 10, [P.dark, P.olive, P.light, P.mid], 0.3, 0.55); // small ones
  // thin blades, nearly all lying the same way (faint: the clumps make the look, these only keep it crisp up close)
  const tones = [P.dark, P.olive, P.light, P.mid, P.mid2, P.light];
  for (let i = 0; i < 12000; i++) {
    const x = R() * S, y = R() * S, t = tones[Math.floor(R() * tones.length)], l = 3 + R() * 9, an = (R() - 0.5) * 0.5;
    const dx = Math.cos(an) * l, dy = Math.sin(an) * l;
    g.strokeStyle = `rgba(${t},${0.2 + R() * 0.3})`; g.lineWidth = 0.7 + R() * 0.8;
    wrap(x, y, l, (px, py) => { g.beginPath(); g.moveTo(px, py); g.lineTo(px + dx, py + dy); g.stroke(); });
  }
  // bright specks: seed heads and dew catching the sun
  for (let i = 0; i < 110; i++) {
    const x = R() * S, y = R() * S, r = 0.6 + R() * 0.9, v = 170 + R() * 40;
    g.fillStyle = `rgba(${v - 4},${v},${v - 50},${0.35 + R() * 0.35})`;
    g.beginPath(); g.ellipse(x, y, r * 1.4, r, 0, 0, Math.PI * 2); g.fill();
  }
  const t = tex(c, true, true);
  // its average colour (linear), for far off
  const d = g.getImageData(0, 0, S, S).data, lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
  const L = new Float32Array(256).map((_, i) => lin(i)), avg = [0, 0, 0];
  for (let i = 0; i < d.length; i += 4) { avg[0] += L[d[i]]; avg[1] += L[d[i + 1]]; avg[2] += L[d[i + 2]]; }
  t.userData.avg = new THREE.Vector3(avg[0], avg[1], avg[2]).multiplyScalar(4 / d.length);
  return t;
}
// big soft patches across the fields (sampled tens of metres wide): a little greener here, drier there
function patchTex() {
  const [c, g] = canvas(256, 256), R = rngOf(57);
  g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 90; i++) {
    const x = R() * 256, y = R() * 256, r = 10 + R() * 36, v = R() < 0.5 ? 255 : 0;
    for (const [ox, oy] of [[0, 0], [256, 0], [-256, 0], [0, 256], [0, -256]]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      gr.addColorStop(0, `rgba(${v},${v},${v},${0.12 + R() * 0.12})`); gr.addColorStop(1, `rgba(${v},${v},${v},0)`);
      g.fillStyle = gr; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
  return tex(c, true, false);
}
function asphaltTex() {
  // dark grey asphalt (owner's pictures) with a worn yellow line down the middle and a thin one near each edge
  const [c, g] = canvas(256, 256), R = rngOf(77);
  g.fillStyle = '#3e4043'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 16000; i++) { const v = 46 + R() * 52; g.fillStyle = `rgba(${v},${v},${v + 3},0.55)`; g.fillRect(R() * 256, R() * 256, 1 + R() * 1.5, 1 + R() * 1.5); }
  const line = (x0, w, a) => { for (let y = 0; y < 256; y += 2) { g.fillStyle = `rgba(214,176,52,${a * (0.75 + R() * 0.25)})`; g.fillRect(x0 + (R() - 0.5) * 0.6, y, w, 2); } };
  line(124.5, 7, 0.95); line(9, 2.2, 0.75); line(245, 2.2, 0.75);
  for (let i = 0; i < 2600; i++) { const v = 62 + R() * 50; g.fillStyle = `rgba(${v},${v},${v},0.5)`; g.fillRect(R() * 256, R() * 256, 1, 1); }      // (grit over the paint)
  // the edges a little darker, worn
  const e = g.createLinearGradient(0, 0, 256, 0);
  e.addColorStop(0, 'rgba(60,62,64,0.35)'); e.addColorStop(0.07, 'rgba(60,62,64,0)'); e.addColorStop(0.93, 'rgba(60,62,64,0)'); e.addColorStop(1, 'rgba(60,62,64,0.35)');
  g.fillStyle = e; g.fillRect(0, 0, 256, 256);
  // a few old cracks
  g.strokeStyle = 'rgba(70,72,75,0.22)'; g.lineWidth = 1;
  for (let i = 0; i < 3; i++) { g.beginPath(); let x = 30 + R() * 196, y = R() * 256; g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (R() - 0.5) * 18; y += R() * 14; g.lineTo(x, y); } g.stroke(); }
  return tex(c);
}
function tileTex() {
  // clay roof tiles (white-ish: each house's own red is laid over it)
  const [c, g] = canvas(256, 256), R = rngOf(5);
  g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, 256, 256);
  const rows = 8, cols = 8, rh = 256 / rows, cw = 256 / cols;
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols + 1; k++) {
    const x = k * cw - (r % 2 ? cw / 2 : 0), y = r * rh, v = 200 + R() * 40;
    const gr = g.createLinearGradient(0, y, 0, y + rh);
    gr.addColorStop(0, `rgb(${v - 40},${v - 40},${v - 40})`); gr.addColorStop(0.75, `rgb(${v},${v},${v})`); gr.addColorStop(1, `rgb(${v - 70},${v - 70},${v - 70})`);
    g.fillStyle = gr; g.fillRect(x + 1, y, cw - 2, rh);
  }
  return tex(c);
}
function woodTex() {
  const [c, g] = canvas(256, 256), R = rngOf(9);
  for (let i = 0; i < 8; i++) {
    const v = 150 + R() * 40;
    g.fillStyle = `rgb(${v},${v * 0.72},${v * 0.48})`; g.fillRect(0, i * 32, 256, 32);
    g.fillStyle = 'rgba(60,35,20,0.35)'; g.fillRect(0, i * 32, 256, 1.5);
    g.fillRect(((i * 97) % 200) + 20, i * 32, 1.5, 32);
    for (let k = 0; k < 40; k++) { g.fillStyle = `rgba(90,55,30,${0.08 + R() * 0.1})`; g.fillRect(R() * 256, i * 32 + R() * 32, 20 + R() * 60, 1); }
  }
  return tex(c);
}
function plasterTex() {
  const [c, g] = canvas(128, 128), R = rngOf(13);
  g.fillStyle = '#f0f0f0'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 3000; i++) { const v = 215 + R() * 40; g.fillStyle = `rgba(${v},${v},${v},0.6)`; g.fillRect(R() * 128, R() * 128, 1 + R() * 2, 1 + R() * 2); }
  return tex(c);
}
function picketTex() {
  // a 2 m stretch of fence: pointed white pickets and two rails, the gaps see-through
  const [c, g] = canvas(256, 128);
  g.clearRect(0, 0, 256, 128);
  g.fillStyle = '#f6f6f2';
  const n = 16, w = 256 / n;
  for (let i = 0; i < n; i++) {
    const x = i * w + w * 0.22, pw = w * 0.56;
    g.beginPath(); g.moveTo(x, 128); g.lineTo(x, 14); g.lineTo(x + pw / 2, 4); g.lineTo(x + pw, 14); g.lineTo(x + pw, 128); g.closePath(); g.fill();
    g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(x + pw - 2, 14, 2, 114); g.fillStyle = '#f6f6f2';
  }
  g.fillRect(0, 34, 256, 7); g.fillRect(0, 96, 256, 7);
  g.fillStyle = 'rgba(0,0,0,0.08)'; g.fillRect(0, 40, 256, 1); g.fillRect(0, 102, 256, 1);
  return tex(c);
}
function stopTex() {
  const [c, g] = canvas(256, 256);
  const oct = (r, fill) => { g.beginPath(); for (let i = 0; i < 8; i++) { const a = Math.PI / 8 + i * Math.PI / 4; g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r); } g.closePath(); g.fillStyle = fill; g.fill(); };
  oct(128, '#f4f4f4'); oct(116, '#c4262a');
  g.fillStyle = '#ffffff'; g.font = 'bold 74px Arial, Helvetica, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('STOP', 128, 132);
  return tex(c, false);
}
function doorTex(louvre) {
  const [c, g] = canvas(128, 256);
  g.fillStyle = '#f4f2ea'; g.fillRect(0, 0, 128, 256);
  g.strokeStyle = 'rgba(0,0,0,0.13)'; g.lineWidth = 2;
  if (louvre) {
    // a closet door: two tall panels of slats (the gaps between them are thin dark lines)
    for (const [x0, x1] of [[10, 60], [68, 118]]) {
      g.strokeRect(x0, 12, x1 - x0, 232);
      for (let y = 18; y < 240; y += 7) { g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x0 + 3, y, x1 - x0 - 6, 1.6); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(x0 + 3, y + 2, x1 - x0 - 6, 1); }
    }
  } else {
    // a front door: six raised panels
    for (const [x, y, w, h] of [[14, 14, 44, 62], [70, 14, 44, 62], [14, 90, 44, 74], [70, 90, 44, 74], [14, 178, 44, 64], [70, 178, 44, 64]]) {
      g.strokeRect(x, y, w, h); g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 2, y + 2, w - 4, 2);
    }
  }
  return tex(c, false);
}
// ---------- the ground ----------
// the grass colour at a point (slow patches, the steep sides a touch darker)
// (only a little lighter / yellower here, darker there: the grass picture has the colour)
const GRASS = [new THREE.Color(1, 1, 1), new THREE.Color(1.1, 1.08, 0.9), new THREE.Color(0.84, 0.88, 0.9)];
function grassAt(x, z, slope, out) {
  const n = Math.sin(x * 0.011 + Math.sin(z * 0.007) * 2.1) * 0.5 + Math.sin(z * 0.013 + x * 0.004) * 0.5;
  const m = Math.sin(x * 0.051 + 1.7) * Math.sin(z * 0.043 + 0.3);
  out.copy(GRASS[0]).lerp(n > 0 ? GRASS[1] : GRASS[2], Math.abs(n) * 0.55);
  out.multiplyScalar(1 + m * 0.05 - Math.min(0.14, slope * 0.18));
  return out;
}

function terrainMaterial(grass, patch, key, under) {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.userData.uHole = { value: new THREE.Vector4(1e9, 1e9, -1e9, -1e9) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uHole = m.userData.uHole;
    sh.uniforms.uUnder = under;
    sh.uniforms.uGrass = { value: grass };
    sh.uniforms.uPatch = { value: patch };
    sh.uniforms.uAvg = { value: grass.userData.avg };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec4 uHole; varying vec3 vGW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        if (transformed.x > uHole.x + 0.05 && transformed.x < uHole.z - 0.05 && transformed.z > uHole.y + 0.05 && transformed.z < uHole.w - 0.05) transformed.y -= 900.0;
        vGW = transformed;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uGrass, uPatch; uniform vec3 uAvg; uniform vec4 uUnder; varying vec3 vGW;\n#define GH_SAT 0.87')
      .replace('#include <color_fragment>', `#include <color_fragment>
        // big soft patches: greener here, drier and more yellow there
        float pa = texture2D(uPatch, vGW.xz / 70.0).r * 0.45 + texture2D(uPatch, vGW.xz / 23.0 + 0.37).r * 0.35 + texture2D(uPatch, vGW.xz / 7.0 + 0.71).r * 0.2 - 0.5;
        diffuseColor.rgb *= vec3(1.0 + pa * 0.4, 1.0 + pa * 0.36, 1.0 - pa * 0.05);
        // the grass itself (it lies over, combed one way: two ways, blended across the fields, so it never looks like
        // stripes): blades and clumps close up, the same seen from further off (a coarser copy) in between
        float wd = smoothstep(0.47, 0.53, texture2D(uPatch, vGW.xz / 61.0 + 0.61).r);
        vec2 pa1 = mat2(0.94, 0.34, -0.34, 0.94) * vGW.xz, pa2 = mat2(0.88, -0.48, 0.48, 0.88) * vGW.xz;
        vec2 gu = pa1 * 0.36, gv = pa2 * 0.36;
        float gk = 1.0 - smoothstep(0.05, 0.3, length(fwidth(gu)));
        float gk2 = 1.0 - smoothstep(0.05, 0.3, length(fwidth(gu * 0.12)));
        vec3 t1 = mix(texture2D(uGrass, gu).rgb, texture2D(uGrass, gv).rgb, wd);
        vec3 t2 = mix(texture2D(uGrass, gu * 0.12 + 0.5).rgb, texture2D(uGrass, gv * 0.12 + 0.5).rgb, wd);
        // (a little less saturated: the sun and the picture shaders make it more vivid on screen than the owner's colours)
        vec3 gcol = mix(uAvg, mix(t2, t1, gk), gk2);
        diffuseColor.rgb *= mix(vec3(dot(gcol, vec3(0.2126, 0.7152, 0.0722))), gcol, GH_SAT);
        // (under the blades near you: the shade between them)
        diffuseColor.rgb *= mix(uUnder.w, 1.0, smoothstep(uUnder.y, uUnder.z, distance(vGW.xz, cameraPosition.xz)));`);
  };
  m.customProgramCacheKey = () => 'gh-ground-' + key;
  return m;
}

// a grid of nx × nz vertices (and a skirt round it, hanging down, so seams never show a gap)
function gridGeometry(nx, nz = nx) {
  const n = nx, g = new THREE.BufferGeometry(), count = nx * nz + 2 * (nx + nz);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
  const ix = [];
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < n - 1; i++) {
    const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
    // (the diagonal alternates, so the slopes look even)
    if ((i + j) % 2) ix.push(a, c, b, b, c, d); else ix.push(a, c, d, a, d, b);
  }
  // the skirt: the edge's own vertices again, 2 m lower
  const edge = [];
  for (let i = 0; i < n; i++) edge.push(i);
  for (let j = 1; j < nz; j++) edge.push(j * n + n - 1);
  for (let i = n - 2; i >= 0; i--) edge.push((nz - 1) * n + i);
  for (let j = nz - 2; j > 0; j--) edge.push(j * n);
  g.userData.edge = edge; g.userData.nx = nx; g.userData.nz = nz;
  for (let k = 0; k < edge.length; k++) {
    const a = edge[k], b = edge[(k + 1) % edge.length], a2 = nx * nz + k, b2 = nx * nz + ((k + 1) % edge.length);
    ix.push(a, b, a2, b, b2, a2, a, a2, b, b, a2, b2);       // (both ways round: it is only ever seen from outside)
  }
  g.setIndex(ix);
  return g;
}

// ---------- the scene ----------
export function buildGreenHillsScene(world, renderer, gfx = {}) {
  const T0 = performance.now();
  const plan = world.def.gh, { W, D } = plan;
  const group = new THREE.Group();
  const shadows = !!gfx.shadows && gfx.shadows !== 'off';
  const aniso = { low: 1, medium: 4, high: renderer.capabilities.getMaxAnisotropy() }[gfx.textures || 'medium'] || 4;
  const inside = (x, z) => x >= 0 && x <= W && z >= 0 && z <= D;
  const Hf = (x, z) => (inside(x, z) ? plan.heightAt(x, z) : plan.outsideAt(x, z));
  const disposers = [];
  const grass = grassTex(), patch = patchTex();

  // --- light: the noon sun and the sky's light (the shadows follow you) ---
  const hemi = new THREE.HemisphereLight('#dfe8f0', '#8c9070', HEMI_I);
  const sun = new THREE.DirectionalLight('#fff2dc', SUN_I);
  group.add(hemi, sun, sun.target);
  if (shadows) {
    sun.castShadow = true;
    const map = { low: 1024, medium: 2048, high: 2048, ultra: 4096 }[gfx.shadows] || 2048;
    sun.shadow.mapSize.set(map, map);
    if (gfx.shadows === 'ultra' || gfx.shadows === 'high') sun.shadow.radius = 3;
    Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 1, far: 420 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.04;
  }

  // --- the sky: deep blue overhead, pale and hazy low down, the sun's glow, soft heaped-up clouds drifting over ---
  // (owner's picture: puffy white clouds with greyer undersides all over the sky; made here from layered noise on a cloud
  // layer seen in perspective, so they are big overhead and small and crowded towards the horizon)
  const skyT = { value: 0 };
  const sky = new THREE.Mesh(new THREE.SphereGeometry(500, 40, 20), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    defines: { OCT: gfx.effects === 'high' ? 5 : 4 },
    uniforms: { uSun: { value: SUN.clone() }, uZen: { value: col(SKY.zenith) }, uHor: { value: col(SKY.horizon) }, uHaze: { value: col(SKY.haze) }, uDay: { value: 1 }, uWarm: { value: 0 }, uTime: skyT },
    vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 uSun, uZen, uHor, uHaze; uniform float uDay, uWarm, uTime; varying vec3 vDir;
      float h12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h12(i), h12(i + vec2(1.0, 0.0)), f.x), mix(h12(i + vec2(0.0, 1.0)), h12(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < OCT; i++) { s += a * vn(p); p = p * 2.07 + vec2(17.13, 9.71); a *= 0.5; } return s; }
      void main() {
        vec3 d = normalize(vDir);
        float e = max(d.y, 0.0);
        vec3 c = mix(uHor, uZen, pow(e, 0.6));
        c = mix(c, uHaze, smoothstep(0.08, -0.02, d.y));
        float s = max(dot(d, uSun), 0.0);
        c += vec3(1.0, 0.97, 0.9) * (pow(s, 1800.0) * 6.0 + pow(s, 90.0) * 0.45 + pow(s, 6.0) * 0.2);
        if (d.y > 0.0) {
          // the cloud layer: shapes, then their lumpy edges; a second look a little towards the sun shades them
          vec2 cp = d.xz / (d.y + 0.2) * 1.5 + vec2(uTime * 0.006, uTime * 0.002);
          float big = fbm(cp * 0.95), bil = 1.0 - abs(fbm(cp * 3.8 + 3.1) * 2.0 - 1.0);   // (billows: lumpy, heaped edges)
          float v = big + (bil - 0.6) * 0.16;
          float den = smoothstep(0.575, 0.645, v);
          float thick = smoothstep(0.6, 0.82, v);
          vec2 sd = normalize(uSun.xz + 1e-4) * 0.1;
          float lit = smoothstep(0.56, 0.8, fbm((cp + sd) * 0.75));
          vec3 cc = mix(vec3(1.0, 0.995, 0.985), vec3(0.74, 0.78, 0.85), thick * 0.7);
          cc = mix(cc, vec3(1.04, 1.03, 1.0), (1.0 - lit) * 0.4 * den);           // the side towards the sun lit brighter
          cc += vec3(1.0, 0.95, 0.85) * pow(s, 14.0) * 0.5 * den;                 // a bright rim near the sun
          float fade = smoothstep(0.0, 0.16, d.y);
          cc = mix(uHaze, cc, smoothstep(0.0, 0.35, d.y) * 0.7 + 0.3);               // (far ones fade into the haze)
          c = mix(c, cc, den * fade * 0.95);
        }
        // (the sun dropping: a short red glow low down on its side of the sky, then nothing)
        float low = pow(1.0 - clamp(d.y + 0.05, 0.0, 1.0), 4.0), side = 0.35 + 0.65 * pow(max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0), 2.0);
        gl_FragColor = vec4(c * uDay + vec3(1.0, 0.38, 0.14) * uWarm * low * side * 0.9, 1.0);
        #include <colorspace_fragment>
      }`,
  }));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  sky.userData.sky = true;
  group.add(sky);

  // --- the ground: four nested grids, finer near you ---
  const tmpC = new THREE.Color();
  const fill = (geo, x0, z0, sp, h) => {
    const n = geo.userData.nx, nz = geo.userData.nz;
    const P = geo.attributes.position.array, N = geo.attributes.normal.array, C = geo.attributes.color.array, e = Math.max(2, sp / 2);
    for (let j = 0; j < nz; j++) for (let i = 0; i < n; i++) {
      const x = x0 + i * sp, z = z0 + j * sp, k = (j * n + i) * 3, y = h(x, z);
      const gx = (h(x + e, z) - h(x - e, z)) / (2 * e), gz = (h(x, z + e) - h(x, z - e)) / (2 * e), L = Math.hypot(gx, 1, gz);
      P[k] = x; P[k + 1] = y; P[k + 2] = z;
      N[k] = -gx / L; N[k + 1] = 1 / L; N[k + 2] = -gz / L;
      grassAt(x, z, Math.hypot(gx, gz), tmpC);
      C[k] = tmpC.r; C[k + 1] = tmpC.g; C[k + 2] = tmpC.b;
    }
    const edge = geo.userData.edge;
    for (let q = 0; q < edge.length; q++) {
      const a = edge[q] * 3, b = (n * nz + q) * 3;
      for (let t = 0; t < 3; t++) { P[b + t] = P[a + t]; N[b + t] = N[a + t]; C[b + t] = C[a + t]; }
      P[b + 1] -= Math.max(2, sp * 0.6);
    }
    geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = geo.attributes.color.needsUpdate = true;
    geo.computeBoundingSphere();
  };
  // [spacing, vertices a side, snap, the area it covers when it doesn't follow you]
  const E = { x0: -960, z0: -960, x1: 3968, z1: 1984 };     // the land and the hills round it (16 m grid)
  // (Low graphics — phones: smaller and coarser near grids, about a third of the triangles)
  const low = gfx.modelDetail === 'low';
  const levels = [
    low ? { sp: 2, n: 97, snap: 32 } : { sp: 2, n: 161, snap: 32 },
    low ? { sp: 8, n: 121, snap: 96 } : { sp: 4, n: 241, snap: 96 },
    { sp: 16, fixed: E },
    { sp: 64, fixed: { x0: -4800, z0: -4800, x1: 7808, z1: 5824 } },
  ];
  const gq = { low: 'low', medium: 'medium', high: 'high' }[gfx.effects || 'medium'] || 'medium', reach = grassReach(gq);
  const under = { value: new THREE.Vector4(0, 6, Math.min(30, reach * 0.9), 0.66) };
  for (const L of levels) {
    L.mat = terrainMaterial(grass, patch, L.sp, under);
    if (L.fixed) {
      L.geo = gridGeometry(Math.round((L.fixed.x1 - L.fixed.x0) / L.sp) + 1, Math.round((L.fixed.z1 - L.fixed.z0) / L.sp) + 1);
      // (the far hills: inside the land's grid nothing of them is seen, so it needn't be worked out there)
      fill(L.geo, L.fixed.x0, L.fixed.z0, L.sp, L.sp > 20 ? (x, z) => (x > E.x0 && x < E.x1 && z > E.z0 && z < E.z1 ? 0 : plan.outsideAt(x, z)) : Hf);
    } else L.geo = gridGeometry(L.n);
    L.mesh = new THREE.Mesh(L.geo, L.mat);
    L.mesh.receiveShadow = shadows;
    L.mesh.frustumCulled = !!L.fixed;
    group.add(L.mesh);
    L.at = null;
  }
  // the land's grid hides the far hills' middle; the near ones are moved to the camera in update()
  levels[3].mat.userData.uHole.value.set(E.x0, E.z0, E.x1, E.z1);
  const follow = (cam, force) => {
    for (let k = 0; k < 2; k++) {
      const L = levels[k], half = (L.n - 1) * L.sp / 2;
      const cx = Math.round(cam.x / L.snap) * L.snap, cz = Math.round(cam.z / L.snap) * L.snap;
      if (!force && L.at && L.at.x === cx && L.at.z === cz) continue;
      L.at = { x: cx, z: cz };
      fill(L.geo, cx - half, cz - half, L.sp, Hf);
      // the next coarser grid stops where this one starts
      levels[k + 1].mat.userData.uHole.value.set(cx - half, cz - half, cx + half, cz + half);
    }
  };

  // --- the grass up close: real blades round you (ghgrass.js) ---
  const blades = buildGrass(plan, gq, grass, patch, shadows);
  group.add(blades.group);
  disposers.push(() => blades.dispose());

  // --- the roads: grey ribbons laid on the ground ---
  {
    const g = new Geo(), hw = GH.roadW / 2, white = col('#ffffff');
    for (const road of plan.roads) {
      const pts = road.pts;
      // (a side road starts at the main road's edge)
      const first = road.main ? 0 : Math.min(pts.length - 2, 2);
      for (let i = first + 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
        const pa = i - 2 >= first ? pts[i - 2] : a, pb = i + 1 < pts.length ? pts[i + 1] : b;
        const n1 = [(a[1] - pa[1]) || dz, -((a[0] - pa[0]) || dx)], n2 = [(pb[1] - b[1]) || dz, -((pb[0] - b[0]) || dx)];
        const l1 = Math.hypot(n1[0], n1[1]) || 1, l2 = Math.hypot(n2[0], n2[1]) || 1;
        const ta = [(n1[0] / l1 + dz / d) / 2, (n1[1] / l1 - dx / d) / 2], tb = [(n2[0] / l2 + dz / d) / 2, (n2[1] / l2 - dx / d) / 2];
        const la = Math.hypot(ta[0], ta[1]) || 1, lb = Math.hypot(tb[0], tb[1]) || 1;
        const P = (p, t, l, s) => { const x = p[0] + t[0] / l * hw * s, z = p[1] + t[1] / l * hw * s; return [x, Hf(x, z) + 0.04, z]; };
        const va = road.len[i - 1] / 6, vb = road.len[i] / 6;
        g.quad(P(a, ta, la, -1), P(a, ta, la, 1), P(b, tb, lb, 1), P(b, tb, lb, -1), [0, 1, 0], white, [[0, va], [1, va], [1, vb], [0, vb]]);
      }
    }
    const geo = g.build();
    // (smooth normals from the ground)
    const P = geo.attributes.position.array, N = geo.attributes.normal.array;
    for (let k = 0; k < P.length; k += 3) {
      const x = P[k], z = P[k + 2], gx = (Hf(x + 2, z) - Hf(x - 2, z)) / 4, gz = (Hf(x, z + 2) - Hf(x, z - 2)) / 4, L = Math.hypot(gx, 1, gz);
      N[k] = -gx / L; N[k + 1] = 1 / L; N[k + 2] = -gz / L;
    }
    const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: asphaltTex(), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }));
    m.receiveShadow = shadows;
    group.add(m);
    // a low dark kerb along both edges (none where a side road comes in; visual only: 20 cm, you step over it)
    const k = new Geo(), kc = col('#4a4d51'), kt = col('#6f7276');
    const starts = plan.roads.filter(r => !r.main).map(r => r.pts[0]);
    for (const road of plan.roads) {
      const pts = road.pts;
      for (const side of [-1, 1]) {
        let prev = null;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], d = Math.hypot(dx, dz) || 1;
          const nx = dz / d * side, nz = -dx / d * side, p = pts[i];
          const skip = road.main ? starts.some(s => Math.hypot(s[0] - p[0], s[1] - p[1]) < 9) : road.len[i] < 8;
          if (skip) { prev = null; continue; }
          const at = (o, up) => { const x = p[0] + nx * o, z = p[1] + nz * o; return [x, Hf(x, z) + up, z]; };
          const cur = { i0: at(hw - 0.02, 0.03), i1: at(hw + 0.02, 0.19), t1: at(hw + 0.2, 0.21), o1: at(hw + 0.27, 0.15), o0: at(hw + 0.3, -0.06), n: [nx, 0, nz] };
          if (prev) {
            k.quad(prev.i0, cur.i0, cur.i1, prev.i1, [-nx, 0.4, -nz], kc);
            k.quad(prev.i1, cur.i1, cur.t1, prev.t1, [0, 1, 0], kt);
            k.quad(prev.t1, cur.t1, cur.o1, prev.o1, [nx * 0.6, 0.8, nz * 0.6], kt);
            k.quad(prev.o1, cur.o1, cur.o0, prev.o0, [nx, 0.2, nz], kc);
          }
          prev = cur;
        }
      }
    }
    const km = new THREE.Mesh(k.build(), new THREE.MeshLambertMaterial({ vertexColors: true, map: plasterTex() }));
    km.castShadow = shadows; km.receiveShadow = shadows;
    group.add(km);
  }

  // --- white picket fences: see-through panels between posts every 2 m ---
  {
    const g = new Geo(), white = col('#ffffff'), posts = [];
    for (const f of plan.fences) {
      // points every 2 m or less along it
      const pts = [];
      for (let i = 1; i < f.pts.length; i++) {
        const a = f.pts[i - 1], b = f.pts[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2));
        for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]);
      }
      let u = 0;
      for (let i = 0; i < pts.length; i++) {
        const [x, z] = pts[i], y = Hf(x, z);
        posts.push([x, y, z]);
        if (!i) continue;
        const [px, pz] = pts[i - 1], py = Hf(px, pz), L = Math.hypot(x - px, z - pz);
        const nx = (z - pz) / (L || 1), nz = -(x - px) / (L || 1);
        g.quad([px, py - 0.06, pz], [x, y - 0.06, z], [x, y + 1.0, z], [px, py + 1.0, pz], [nx, 0, nz], white, [[u, 0], [u + L / 2, 0], [u + L / 2, 1], [u, 1]]);
        u += L / 2;
      }
    }
    const pm = new THREE.MeshLambertMaterial({ map: picketTex(), alphaTest: 0.5, side: THREE.DoubleSide });
    const panels = new THREE.Mesh(g.build(), pm);
    panels.castShadow = shadows; panels.receiveShadow = shadows;
    group.add(panels);
    const post = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.16, 0.09), new THREE.MeshLambertMaterial({ color: '#f4f4f0' }), Math.max(1, posts.length));
    const M = new THREE.Matrix4();
    posts.forEach(([x, y, z], i) => post.setMatrixAt(i, M.makeTranslation(x, y + 0.5, z)));
    post.count = posts.length;
    post.castShadow = shadows; post.receiveShadow = shadows;
    group.add(post);
  }

  // --- stop signs ---
  {
    const face = new THREE.MeshLambertMaterial({ map: stopTex() }), metal = new THREE.MeshLambertMaterial({ color: '#9aa0a4' });
    const plate = new THREE.CircleGeometry(0.38, 8); plate.rotateZ(Math.PI / 8);
    const back = plate.clone(); back.rotateY(Math.PI); back.translate(0, 0, -0.012);
    const pole = new THREE.CylinderGeometry(0.035, 0.035, 2.5, 8);
    for (const s of plan.signs) {
      const gr = new THREE.Group();
      gr.position.set(s.x, s.y, s.z); gr.rotation.y = s.yaw;
      const p = new THREE.Mesh(pole, metal); p.position.y = 1.15;
      const f = new THREE.Mesh(plate, face); f.position.set(0, 2.1, 0.045);
      const b = new THREE.Mesh(back, metal); b.position.set(0, 2.1, 0.045);
      for (const m of [p, f, b]) { m.castShadow = shadows; gr.add(m); }
      group.add(gr);
    }
  }

  // --- the water tower: a pale tank on four legs, on its hill ---
  {
    const T = plan.tower, gr = new THREE.Group(), paint = new THREE.MeshLambertMaterial({ color: '#cfd8dc' }), dark = new THREE.MeshLambertMaterial({ color: '#8f9aa0' });
    gr.position.set(T.x, T.y, T.z);
    const add = (geo, mat, x, y, z, rx = 0, rz = 0, ry = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = shadows; m.receiveShadow = shadows; gr.add(m); return m; };
    const TOP = 14.5, lean = 0.5;
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const bx = sx * 2.75, bz = sz * 2.75, tx = sx * (2.75 - lean), tz = sz * (2.75 - lean);
      const len = Math.hypot(TOP, bx - tx, bz - tz);
      const leg = add(new THREE.CylinderGeometry(0.16, 0.2, len, 10), paint, (bx + tx) / 2, TOP / 2, (bz + tz) / 2);
      leg.rotation.z = -Math.atan2(bx - tx, TOP) * (1); leg.rotation.x = Math.atan2(bz - tz, TOP);
      add(new THREE.BoxGeometry(0.7, 0.3, 0.7), dark, bx, 0.1, bz);        // its foot
    }
    // braces between the legs, two rings of them
    for (const y of [4.5, 9.5]) {
      const r = 2.75 - lean * y / TOP;
      for (const [ax, az, bx, bz] of [[-r, -r, r, -r], [r, -r, r, r], [r, r, -r, r], [-r, r, -r, -r]]) {
        const L = Math.hypot(bx - ax, bz - az), m = add(new THREE.CylinderGeometry(0.06, 0.06, L, 6), dark, (ax + bx) / 2, y, (az + bz) / 2);
        m.rotation.z = Math.PI / 2; m.rotation.y = -Math.atan2(bz - az, bx - ax);
      }
    }
    add(new THREE.CylinderGeometry(0.45, 0.45, TOP, 12), dark, -0.25, TOP / 2, -0.25);      // the pipe up the middle
    add(new THREE.CylinderGeometry(3.6, 3.6, 4.6, 32), paint, 0, TOP + 2.6, 0);
    add(new THREE.SphereGeometry(3.6, 32, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), paint, 0, TOP + 0.3, 0).scale.y = 0.35;
    add(new THREE.ConeGeometry(3.8, 1.8, 32), paint, 0, TOP + 5.8, 0);
    add(new THREE.CylinderGeometry(0.25, 0.25, 0.6, 10), dark, 0, TOP + 6.9, 0);
    add(new THREE.TorusGeometry(4.1, 0.05, 6, 48), dark, 0, TOP + 0.9, 0, Math.PI / 2);      // the walkway's rail
    add(new THREE.CylinderGeometry(4.15, 4.15, 0.08, 40), dark, 0, TOP + 0.35, 0);           // the walkway
    add(new THREE.BoxGeometry(0.5, TOP + 0.4, 0.06), dark, 2.4, (TOP + 0.4) / 2, 2.1);       // a ladder up one side
    group.add(gr);
  }

  // --- the houses (one plan for all, drawn instanced) ---
  const houses = buildHouses(plan, group, shadows, disposers);

  // --- the way out: a white door standing alone on the farthest hilltop ---
  const exitDoor = (() => {
    const Dr = plan.door, gr = new THREE.Group(), trim = new THREE.MeshLambertMaterial({ color: '#f4f2ea' });
    gr.position.set(Dr.X + 0.25, Dr.y, Dr.Z);
    const add = (w, h, d, x, y, z, mat = trim) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.castShadow = shadows; m.receiveShadow = shadows; gr.add(m); return m; };
    add(0.16, 2.32, 0.12, 0, 1.16, -0.56); add(0.16, 2.32, 0.12, 0, 1.16, 0.56); add(0.18, 0.14, 1.24, 0, 2.27, 0);
    add(0.3, 0.06, 1.3, 0, 0.03, 0, new THREE.MeshLambertMaterial({ color: '#b9b4a6' }));      // a stone sill
    // the light beyond it (only from the front, only while it is open)
    const light = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 2.2), new THREE.MeshBasicMaterial({ color: '#ffffff', fog: false }));
    light.rotation.y = -Math.PI / 2; light.position.set(0.2, 1.1, 0);
    gr.add(light);
    const leafGeo = new THREE.BoxGeometry(1.0, 2.15, 0.05); leafGeo.translate(0.5, 1.075, 0);
    const leaf = new THREE.Mesh(leafGeo, new THREE.MeshLambertMaterial({ map: doorTex(false) }));
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), new THREE.MeshLambertMaterial({ color: '#c9a64a' }));
    knob.position.set(0.88, 1.0, -0.05); leaf.add(knob);
    const knob2 = knob.clone(); knob2.position.z = 0.05; leaf.add(knob2);
    const hinge = new THREE.Group(); hinge.position.set(0.17, 0, -0.5); hinge.add(leaf);
    leaf.rotation.y = -Math.PI / 2;        // shut: the leaf runs from the north post to the south one
    leaf.castShadow = shadows;
    gr.add(hinge);
    group.add(gr);
    return { hinge, light, k: 0, target: 0 };
  })();

  // --- the doors that open and shut: the houses' (instanced) and the way out ---
  const doorView = world.doors.map((d, i) => ({ i, d, k: d.open ? 1 : 0, target: d.open ? 1 : 0, gone: false }));
  for (const v of doorView) houses.doorMoved(v);
  const setDoor = (i, open, swing, instant) => {
    const v = doorView[i];
    if (!v) return;
    v.target = open ? 1 : 0;
    if (instant) v.k = v.target;
    houses.doorMoved(v, true);
    if (v.d.role === 'exit') { exitDoor.target = v.target; if (instant) exitDoor.k = v.target; }
  };

  // --- the haze (owner's picture: a bright milky summer haze; houses a couple of hundred metres off already pale) ---
  // Plain exponential haze (1 - e^(-d/620): a quarter at 180 m, half at 430 m, nine tenths at 1.4 km) instead of three.js'
  // squared one, which is clear up close and then shuts like a wall. Every material here gets it (hazeAll, at the end).
  const fog = new THREE.FogExp2(SKY.haze, 1 / 620);

  // day and night (ghplay.js drives it): elev = the sun's height (radians; below 0 it has gone), k = how much daylight
  // is left (1 noon … 0 pitch black), warm = the red of the sun going down or coming up
  const sunDir = SUN.clone(), az = new THREE.Vector2(SUN.x, SUN.z).normalize(), hazeCol = col(SKY.haze), warmCol = col('#ff9a5a'), noonCol = col('#fff2dc');
  const setSun = (elev, k, warm) => {
    const ce = Math.cos(elev);
    sunDir.set(az.x * ce, Math.sin(elev), az.y * ce);
    sky.material.uniforms.uSun.value.copy(sunDir);
    sky.material.uniforms.uDay.value = k;
    sky.material.uniforms.uWarm.value = warm;
    sun.intensity = SUN_I * k * Math.max(0, Math.min(1, Math.sin(elev) * 1.4));
    sun.color.copy(noonCol).lerp(warmCol, Math.min(1, warm * 1.4));
    hemi.intensity = HEMI_I * k;
    fog.color.copy(hazeCol).multiplyScalar(k).lerp(warmCol, warm * 0.25 * (1 - k * 0.5));
  };
  let last = null;
  group.userData = {
    setSun,
    setDoor,
    kickDoor() {},
    // (hidden in a closet: its door's leaf isn't drawn on your own screen, so you can see out through the gap)
    hideDoorLeaf(i, on) { const v = doorView[i]; if (v) { v.gone = !!on; houses.doorMoved(v); } },
    houses: houses.list,
    update(dt, dread, cam, camera) {
      if (!cam) return;
      follow(cam, false);
      blades.update(dt, camera);
      skyT.value = (skyT.value + dt) % 20000;
      // the sun's shadows round you (snapped to its texels so they don't shimmer)
      if (shadows) {
        const s = 96 / sun.shadow.mapSize.x, tx = Math.round(cam.x / s) * s, tz = Math.round(cam.z / s) * s, ty = Math.round(cam.y / s) * s;
        sun.target.position.set(tx, ty, tz);
        sun.position.set(tx + sunDir.x * 200, ty + sunDir.y * 200, tz + sunDir.z * 200);
      } else { sun.target.position.set(cam.x, 0, cam.z); sun.position.set(cam.x + sunDir.x * 200, sunDir.y * 200, cam.z + sunDir.z * 200); }
      // the houses near you in full, the rest plain
      if (!last || Math.hypot(cam.x - last.x, cam.z - last.z) > 6) { last = { x: cam.x, z: cam.z }; houses.lod(cam); }
      // doors swinging
      for (const v of doorView) {
        if (v.k === v.target) continue;
        v.k = v.target > v.k ? Math.min(v.target, v.k + dt / 0.45) : Math.max(v.target, v.k - dt / 0.45);
        houses.doorMoved(v, false);
      }
      if (exitDoor.k !== exitDoor.target) exitDoor.k = exitDoor.target > exitDoor.k ? Math.min(1, exitDoor.k + dt / 0.9) : Math.max(0, exitDoor.k - dt / 0.6);
      const e = exitDoor.k * exitDoor.k * (3 - 2 * exitDoor.k);
      exitDoor.hinge.rotation.y = e * 1.75;       // (it swings away from you, into the light)
      exitDoor.light.visible = exitDoor.k > 0.01;
    },
    dispose() { for (const f of disposers) f(); },
  };
  follow({ x: plan.spawns[0].x, z: plan.spawns[0].z }, true);
  houses.lod({ x: plan.spawns[0].x, z: plan.spawns[0].z });
  group.traverse(o => { const m = o.material; if (m && m.map && m.map.anisotropy !== aniso) { m.map.anisotropy = aniso; m.map.needsUpdate = true; } });
  hazeAll(group);
  group.userData.buildMs = Math.round(performance.now() - T0);
  return { group, theme: { name: 'greenhills' }, fog, sky: null, sun, far: 4200 };
}

// the haze for every material of the scene (not the sky, not the eyes: they have their own): see the fog above
const HAZE = `#ifdef USE_FOG
  float fogFactor = 1.0 - exp( - fogDensity * vFogDepth );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
#endif`;
export function hazeAll(group) {
  const done = new Set();
  group.traverse(o => {
    for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
      if (done.has(m) || m.isShaderMaterial || m.fog === false) continue;
      done.add(m);
      const prev = m.onBeforeCompile, own = Object.prototype.hasOwnProperty.call(m, 'customProgramCacheKey');
      const prevKey = own ? m.customProgramCacheKey : null, key0 = own ? '' : prev.toString();
      m.onBeforeCompile = function (sh, r) { prev.call(this, sh, r); sh.fragmentShader = sh.fragmentShader.replace('#include <fog_fragment>', HAZE); };
      m.customProgramCacheKey = () => 'ghhaze|' + (prevKey ? prevKey() : key0);
    }
  });
}

// ---------- the houses ----------
// One plan for every house, built once in its own frame (x = u along the front, y up from the ground floor, z = −w:
// the front is at z 0, the back at z −8), then drawn at every house with an instance matrix (its corner, its facing).
// Two roof shapes (the ridge along the front, or front to back), so they don't all look the same.
function buildHouses(plan, group, shadows, disposers) {
  const F = GH.storey, TOP = GH.wallTop, HWd = HOUSE.w, HDp = HOUSE.d;
  const WIN = HOUSE.win, white = col('#ffffff'), cream = col('#ffffff'), inner = col('#f1eee6'), ceil = col('#f7f6f2'), shade = col('#d9d4c8');
  const P = (u, y, w) => [u, y, -w];
  // the holes in each outside face: [face, along0, along1, y0, y1]
  const holes = { front: [], back: [], left: [], right: [] };
  for (const face of Object.keys(holes)) HOUSE.windows[face].forEach((list, fl) => { for (const c of list) holes[face].push([c - WIN.w / 2, c + WIN.w / 2, fl * F + WIN.sill, fl * F + WIN.sill + WIN.h]); });
  holes.front.push([HOUSE.door.u0, HOUSE.door.u1, 0, 2.2, 'door']);
  // a face of the wall with its holes cut out (strips between them); faces: front (w 0, along u), back (w 8), left (u 0, along w), right (u 10)
  const faceQuad = (g, face, a0, a1, y0, y1, depth, color, uvS = 1) => {
    // depth: how far in from the outside (0 = the outside face)
    const n = { front: [0, 0, 1], back: [0, 0, -1], left: [-1, 0, 0], right: [1, 0, 0] }[face];
    const nn = depth > 0 ? n.map(v => -v) : n;
    const at = (a, y) => face === 'front' ? P(a, y, depth) : face === 'back' ? P(a, y, HDp - depth) : face === 'left' ? P(depth, y, a) : P(HWd - depth, y, a);
    g.quad(at(a0, y0), at(a1, y0), at(a1, y1), at(a0, y1), nn, color, [[a0 / uvS, y0 / uvS], [a1 / uvS, y0 / uvS], [a1 / uvS, y1 / uvS], [a0 / uvS, y1 / uvS]]);
  };
  const wallWithHoles = (g, face, a0, a1, y0, y1, depth, color, uvS) => {
    const hs = holes[face].filter(h => h[3] > y0 && h[2] < y1 && h[1] > a0 && h[0] < a1);
    const ys = [...new Set([y0, y1, ...hs.flatMap(h => [Math.max(y0, h[2]), Math.min(y1, h[3])])])].sort((a, b) => a - b);
    for (let k = 0; k < ys.length - 1; k++) {
      const ya = ys[k], yb = ys[k + 1], cut = hs.filter(h => h[2] < yb - 1e-6 && h[3] > ya + 1e-6).sort((a, b) => a[0] - b[0]);
      let a = a0;
      for (const h of cut) { if (h[0] > a) faceQuad(g, face, a, h[0], ya, yb, depth, color, uvS); a = Math.max(a, h[1]); }
      if (a < a1) faceQuad(g, face, a, a1, ya, yb, depth, color, uvS);
    }
  };
  const span = { front: [0, HWd], back: [0, HWd], left: [0, HDp], right: [0, HDp] };

  // ---- outside: walls (cream), gables ----
  const ext = ['u', 'w'].map(ridge => {
    const g = new Geo();
    for (const face of Object.keys(holes)) wallWithHoles(g, face, span[face][0], span[face][1], 0.06, TOP, 0, cream, 1.2);
    // the window and door reveals (the wall's thickness round each hole)
    for (const face of Object.keys(holes)) for (const [a0, a1, y0, y1] of holes[face]) {
      const at = (a, y, d) => face === 'front' ? P(a, y, d) : face === 'back' ? P(a, y, HDp - d) : face === 'left' ? P(d, y, a) : P(HWd - d, y, a);
      const along = face === 'front' || face === 'back' ? [1, 0, 0] : [0, 0, -1];
      g.quad(at(a0, y0, 0), at(a0, y0, 0.5), at(a0, y1, 0.5), at(a0, y1, 0), along, shade);
      g.quad(at(a1, y0, 0), at(a1, y0, 0.5), at(a1, y1, 0.5), at(a1, y1, 0), along.map(v => -v), shade);
      g.quad(at(a0, y1, 0), at(a1, y1, 0), at(a1, y1, 0.5), at(a0, y1, 0.5), [0, -1, 0], shade);
      if (y0 > 0.1) g.quad(at(a0, y0, 0), at(a1, y0, 0), at(a1, y0, 0.5), at(a0, y0, 0.5), [0, 1, 0], shade);
    }
    // the gable ends under the roof
    if (ridge === 'u') {
      const rise = HDp / 2 * PITCH;
      g.tri(P(0, TOP, 0), P(0, TOP, HDp), P(0, TOP + rise, HDp / 2), [-1, 0, 0], cream);
      g.tri(P(HWd, TOP, 0), P(HWd, TOP, HDp), P(HWd, TOP + rise, HDp / 2), [1, 0, 0], cream);
    } else {
      const rise = HWd / 2 * PITCH;
      g.tri(P(0, TOP, 0), P(HWd, TOP, 0), P(HWd / 2, TOP + rise, 0), [0, 0, 1], cream);
      g.tri(P(0, TOP, HDp), P(HWd, TOP, HDp), P(HWd / 2, TOP + rise, HDp), [0, 0, -1], cream);
    }
    return g.build();
  });

  // ---- the roofs: two sloping slabs with an overhang, tiles on top ----
  const roof = ['u', 'w'].map(ridge => {
    const g = new Geo(), O = 0.45, T = 0.16, under = col('#5a4a44'), edge = col('#c8c4ba');
    const along = ridge === 'u' ? [-0.4, HWd + 0.4] : [-0.4, HDp + 0.4];       // the ridge's length
    const half = (ridge === 'u' ? HDp : HWd) / 2, rise = half * PITCH;
    // a point on the roof: s along the ridge, c across it (0 = ridge, ±(half + O) = the eaves), dy up
    const at = (s, c, dy) => { const y = TOP + rise - Math.abs(c) * PITCH + dy; return ridge === 'u' ? P(s, y, half + c) : P(half + c, y, s); };
    for (const sd of [-1, 1]) {
      const cE = sd * (half + O), nrm = ridge === 'u' ? [0, 1, -sd * PITCH] : [sd * PITCH, 1, 0], L = Math.hypot(...nrm), n = nrm.map(v => v / L);
      const slope = (half + O) * Math.hypot(1, PITCH);
      g.quad(at(along[0], 0, T), at(along[1], 0, T), at(along[1], cE, T), at(along[0], cE, T), n, white, [[0, 0], [(along[1] - along[0]) / 1.4, 0], [(along[1] - along[0]) / 1.4, slope / 1.4], [0, slope / 1.4]]);
      g.quad(at(along[0], 0, 0), at(along[1], 0, 0), at(along[1], cE, 0), at(along[0], cE, 0), n.map(v => -v), under);
      // the eave's edge and the two gable edges
      const dn = ridge === 'u' ? [0, 0, -sd] : [sd, 0, 0];
      g.quad(at(along[0], cE, 0), at(along[1], cE, 0), at(along[1], cE, T), at(along[0], cE, T), dn, edge);
      for (const s of along) g.quad(at(s, 0, 0), at(s, cE, 0), at(s, cE, T), at(s, 0, T), ridge === 'u' ? [Math.sign(s - HWd / 2), 0, 0] : [0, 0, -Math.sign(s - HDp / 2)], edge);
    }
    // the ridge cap
    const r0 = at(along[0], 0, T), r1 = at(along[1], 0, T);
    if (ridge === 'u') g.box(r0[0], r0[1] - 0.05, r0[2] - 0.12, r1[0], r0[1] + 0.12, r0[2] + 0.12, col('#d0d0d0'));
    else g.box(r0[0] - 0.12, r0[1] - 0.05, Math.min(r0[2], r1[2]), r0[0] + 0.12, r0[1] + 0.12, Math.max(r0[2], r1[2]), col('#d0d0d0'));
    return g.build();
  });

  // ---- white trim: window frames, cross bars and sills, the door's frame, corner boards, the band under the eaves ----
  const trim = (() => {
    const g = new Geo();
    for (const face of Object.keys(holes)) for (const [a0, a1, y0, y1, kind] of holes[face]) {
      const B = (pa0, pa1, py0, py1, d0, d1) => {
        const pts = [];
        for (const [a, y, d] of [[pa0, py0, d0], [pa1, py1, d1]]) pts.push(face === 'front' ? P(a, y, d) : face === 'back' ? P(a, y, HDp - d) : face === 'left' ? P(d, y, a) : P(HWd - d, y, a));
        g.box(Math.min(pts[0][0], pts[1][0]), Math.min(pts[0][1], pts[1][1]), Math.min(pts[0][2], pts[1][2]), Math.max(pts[0][0], pts[1][0]), Math.max(pts[0][1], pts[1][1]), Math.max(pts[0][2], pts[1][2]), white);
      };
      const f = 0.08, q = 0.006;      // (q: a hair into the opening: level with its sides the two flickered)
      B(a0 - f, a0 + q, y0 - (kind ? 0 : f), y1 + f, -0.04, 0.02); B(a1 - q, a1 + f, y0 - (kind ? 0 : f), y1 + f, -0.04, 0.02); B(a0 + q, a1 - q, y1 - q, y1 + f, -0.04, 0.02);
      if (kind === 'door') continue;
      B(a0 - 0.1, a1 + 0.1, y0 - 0.07, y0 + q, -0.07, 0.12);      // the sill
      const am = (a0 + a1) / 2, ym = (y0 + y1) / 2;
      B(am - 0.02, am + 0.02, y0, y1, 0.08, 0.12); B(a0, a1, ym - 0.02, ym + 0.02, 0.08, 0.12);      // the cross bars
    }
    // corner boards and the band under the eaves
    for (const [cu, cw] of [[0, 0], [HWd, 0], [0, HDp], [HWd, HDp]]) {
      const su = cu ? 1 : -1, sw = cw ? 1 : -1;
      const bx = (u0, u1, w0, w1) => g.box(Math.min(u0, u1), 0.06, -Math.max(w0, w1), Math.max(u0, u1), TOP - 0.2, -Math.min(w0, w1), white);
      bx(cu - su * 0.16, cu + su * 0.04, cw, cw + sw * 0.04);       // (on the front or back)
      bx(cu, cu + su * 0.04, cw - sw * 0.16, cw + sw * 0.04);       // (on the side)
    }
    g.box(-0.04, TOP - 0.22, -0.04, HWd + 0.04, TOP, 0.04, white);
    g.box(-0.04, TOP - 0.22, -HDp - 0.04, HWd + 0.04, TOP, -HDp + 0.04, white);
    g.box(-0.04, TOP - 0.22, -HDp, 0.04, TOP, 0, white);
    g.box(HWd - 0.04, TOP - 0.22, -HDp, HWd + 0.04, TOP, 0, white);
    // a little roof over the front door, and its step
    g.box(HOUSE.door.u0 - 0.35, 2.45, -0.0, HOUSE.door.u1 + 0.35, 2.55, 0.7, white);
    return g.build();
  })();
  const plinth = (() => {
    const g = new Geo(), c = col('#b3aea3');
    g.box(-0.04, -1.1, -HDp - 0.04, HWd + 0.04, 0.06, 0.04, c, 'py');
    g.box(HOUSE.door.u0 - 0.3, -0.9, 0, HOUSE.door.u1 + 0.3, -0.12, 0.7, c);      // the front step
    return g.build();
  })();
  // the glass: one pane in every window
  const glass = (() => {
    const g = new Geo(), c = col('#ffffff');
    for (const face of Object.keys(holes)) for (const [a0, a1, y0, y1, kind] of holes[face]) if (!kind) faceQuad(g, face, a0, a1, y0, y1, 0.1, c);
    return g.build();
  })();

  // ---- inside: walls, ceilings (plain, pale), floors and stairs (wood) ----
  const inWalls = (() => {
    const g = new Geo();
    for (let fl = 0; fl < 2; fl++) {
      const y0 = fl * F, y1 = fl ? TOP - 0.4 : F - GH.slab;
      for (const face of Object.keys(holes)) {
        const [a0, a1] = face === 'front' || face === 'back' ? [0.5, HWd - 0.5] : [0.5, HDp - 0.5];
        wallWithHoles(g, face, a0, a1, y0, y1, 0.5, inner);
      }
      for (const r of HOUSE.walls[fl]) g.box(r.u0, y0, -r.w1, r.u1, y1, -r.w0, inner);
      // ceilings (downstairs with the stair hole)
      const cy = y1, H0 = HOUSE.hole;
      const cq = (u0, u1, w0, w1) => g.quad(P(u0, cy, w0), P(u1, cy, w0), P(u1, cy, w1), P(u0, cy, w1), [0, -1, 0], ceil);
      if (fl) cq(0.5, HWd - 0.5, 0.5, HDp - 0.5);
      else { cq(0.5, H0.u0, 0.5, HDp - 0.5); cq(H0.u1, HWd - 0.5, 0.5, HDp - 0.5); cq(H0.u0, H0.u1, 0.5, H0.w0); cq(H0.u0, H0.u1, H0.w1, HDp - 0.5); }
      // over the doorways and the closet door: the wall above them
      const lin = fl ? [[3, 3.5, 5.5, 6.5], [6.5, 7, 1, 2], [5.5, 6.5, 6, 6.5]] : [[3, 3.5, 5.5, 6.5], [6.5, 7, 2, 3], [5.5, 6.5, 6, 6.5]];
      for (const [u0, u1, w0, w1] of lin) g.box(u0, y0 + 2.2, -w1, u1, y1, -w0, inner);
    }
    // the stair hole's edges, and the railing round it
    // the stairs' open side, painted like the walls
    const S = HOUSE.stairs;
    for (let k = 0; k < S.steps; k++) {
      const w0 = S.w0 + (S.w1 - S.w0) * k / S.steps, w1 = S.w0 + (S.w1 - S.w0) * (k + 1) / S.steps, y = F * (k + 1) / S.steps - 0.04;
      g.quad(P(S.u1, 0, w0), P(S.u1, 0, w1), P(S.u1, y, w1), P(S.u1, y, w0), [1, 0, 0], inner);
    }
    const H0 = HOUSE.hole, rc = col('#f6f5f0'), ya = F - GH.slab, yb = F;
    g.quad(P(H0.u0, ya, H0.w0), P(H0.u1, ya, H0.w0), P(H0.u1, yb, H0.w0), P(H0.u0, yb, H0.w0), [0, 0, -1], inner);
    g.quad(P(H0.u0, ya, H0.w1), P(H0.u1, ya, H0.w1), P(H0.u1, yb, H0.w1), P(H0.u0, yb, H0.w1), [0, 0, 1], inner);
    g.quad(P(H0.u0, ya, H0.w0), P(H0.u0, ya, H0.w1), P(H0.u0, yb, H0.w1), P(H0.u0, yb, H0.w0), [1, 0, 0], inner);
    g.quad(P(H0.u1, ya, H0.w0), P(H0.u1, ya, H0.w1), P(H0.u1, yb, H0.w1), P(H0.u1, yb, H0.w0), [-1, 0, 0], inner);
    for (const r of HOUSE.rails) {
      const along = r.u1 - r.u0 > r.w1 - r.w0;
      g.box(r.u0 + 0.2, F + 0.92, -r.w1 + (along ? 0.2 : 0), r.u1 - 0.2, F + 1.0, -r.w0 - (along ? 0.2 : 0), rc);
      const n = Math.max(2, Math.round((along ? r.u1 - r.u0 : r.w1 - r.w0) / 0.12));
      for (let k = 0; k <= n; k++) {
        const t = k / n, u = along ? r.u0 + 0.05 + (r.u1 - r.u0 - 0.1) * t : (r.u0 + r.u1) / 2, w = along ? (r.w0 + r.w1) / 2 : r.w0 + 0.05 + (r.w1 - r.w0 - 0.1) * t;
        g.box(u - 0.02, F, -w - 0.02, u + 0.02, F + 0.92, -w + 0.02, rc);
      }
    }
    return g.build();
  })();
  const wood = (() => {
    const g = new Geo(), c = col('#ffffff');
    // the ground floor and the upper floor (with its stair hole)
    const floor = (y, u0, u1, w0, w1) => g.quad(P(u0, y, w0), P(u1, y, w0), P(u1, y, w1), P(u0, y, w1), [0, 1, 0], c, [[u0 / 1.6, w0 / 1.6], [u1 / 1.6, w0 / 1.6], [u1 / 1.6, w1 / 1.6], [u0 / 1.6, w1 / 1.6]]);
    floor(0.005, 0.5, HWd - 0.5, 0.5, HDp - 0.5);
    const H0 = HOUSE.hole;
    floor(F + 0.005, 0.5, H0.u0, 0.5, HDp - 0.5); floor(F + 0.005, H0.u1, HWd - 0.5, 0.5, HDp - 0.5);
    floor(F + 0.005, H0.u0, H0.u1, 0.5, H0.w0); floor(F + 0.005, H0.u0, H0.u1, H0.w1, HDp - 0.5);
    // the stairs: a tread and a riser per step, the side of the flight closed in
    const S = HOUSE.stairs, n = S.steps;
    for (let k = 0; k < n; k++) {
      const w0 = S.w0 + (S.w1 - S.w0) * k / n, w1 = S.w0 + (S.w1 - S.w0) * (k + 1) / n, y = F * (k + 1) / n;
      // (the last one lies under the landing's boards, only its edge shows; the risers stand 4 mm in front of what is behind them)
      g.box(S.u0, y - 0.04, -w1, S.u1, y + (k === n - 1 ? 0.002 : 0.005), -w0 + 0.03, c, 'ny', 0.8);
      g.quad(P(S.u0, y - F / n, w0 - 0.004), P(S.u1, y - F / n, w0 - 0.004), P(S.u1, y, w0 - 0.004), P(S.u0, y, w0 - 0.004), [0, 0, 1], c);
    }
    return g.build();
  })();

  // ---- far away: a plain box with painted windows ----
  const far = ['u', 'w'].map(ridge => {
    const g = new Geo(), dark = col('#4a5560'), frame = col('#f8f8f8');
    for (const face of Object.keys(holes)) {
      faceQuad(g, face, span[face][0], span[face][1], 0.06, TOP, 0, cream);
      for (const [a0, a1, y0, y1, kind] of holes[face]) { faceQuad(g, face, a0 - 0.08, a1 + 0.08, y0 - 0.08, y1 + 0.08, -0.012, frame); faceQuad(g, face, a0, a1, y0, y1, -0.02, kind ? col('#e8e6de') : dark); }
    }
    if (ridge === 'u') { const rise = HDp / 2 * PITCH; g.tri(P(0, TOP, 0), P(0, TOP, HDp), P(0, TOP + rise, HDp / 2), [-1, 0, 0], cream); g.tri(P(HWd, TOP, 0), P(HWd, TOP, HDp), P(HWd, TOP + rise, HDp / 2), [1, 0, 0], cream); }
    else { const rise = HWd / 2 * PITCH; g.tri(P(0, TOP, 0), P(HWd, TOP, 0), P(HWd / 2, TOP + rise, 0), [0, 0, 1], cream); g.tri(P(0, TOP, HDp), P(HWd, TOP, HDp), P(HWd / 2, TOP + rise, HDp), [0, 0, -1], cream); }
    return g.build();
  });

  // ---- materials and the instanced meshes ----
  const plaster = plasterTex(), tiles = tileTex(), woodMap = woodTex();
  const M = {
    ext: new THREE.MeshLambertMaterial({ vertexColors: true, map: plaster }),
    roof: new THREE.MeshLambertMaterial({ vertexColors: true, map: tiles }),
    trim: new THREE.MeshLambertMaterial({ vertexColors: true, color: '#f7f6f1' }),
    plinth: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glass: new THREE.MeshStandardMaterial({ color: '#7d93a3', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.42, side: THREE.DoubleSide, depthWrite: false }),
    walls: indoor(new THREE.MeshLambertMaterial({ vertexColors: true }), 'walls'),
    wood: indoor(new THREE.MeshLambertMaterial({ vertexColors: true, map: woodMap, color: '#c99b6a' }), 'wood'),
    far: new THREE.MeshLambertMaterial({ vertexColors: true }),
  };
  const list = plan.houses;
  const N = Math.max(1, list.length);
  const mk = (geo, mat, cast = true) => {
    const m = new THREE.InstancedMesh(geo, mat, N);
    m.count = 0; m.frustumCulled = false;
    m.castShadow = shadows && cast; m.receiveShadow = shadows;
    group.add(m);
    disposers.push(() => geo.dispose());
    return m;
  };
  const I = {
    ext: [mk(ext[0], M.ext), mk(ext[1], M.ext)],
    trim: mk(trim, M.trim),
    glass: mk(glass, M.glass, false),
    walls: mk(inWalls, M.walls),
    wood: mk(wood, M.wood),
    far: [mk(far[0], M.far, false), mk(far[1], M.far, false)],
    roof: [mk(roof[0], M.roof), mk(roof[1], M.roof)],
    plinth: mk(plinth, M.plinth),
  };
  // each house's matrix (its corner, its facing) and its colours
  const mat4 = new THREE.Matrix4();
  for (const h of list) {
    h.ridge = (h.id * 7 + 3) % 5 < 3 ? 0 : 1;        // (which roof: 3 in 5 have the ridge along the front)
    h.matrix = new THREE.Matrix4().set(h.ud[0], 0, -h.wd[0], h.ox, 0, 1, 0, h.b, h.ud[1], 0, -h.wd[1], h.oz, 0, 0, 0, 1);
    h.wallCol = col(h.wall); h.roofCol = col(h.roof);
    h.cx = (h.x0 + h.x1) / 2; h.cz = (h.z0 + h.z1) / 2;
  }
  const put = (m, i, h, c) => { m.setMatrixAt(i, h.matrix); if (c) m.setColorAt(i, c); };
  // every house: its roof and plinth; near ones (nearest first, within 240 m, at most 16) in full, the rest plain
  const n = { roof: [0, 0] };
  list.forEach((h) => { const k = n.roof[h.ridge]++; put(I.roof[h.ridge], k, h, h.roofCol); put(I.plinth, h.id, h, null); });
  I.roof[0].count = n.roof[0]; I.roof[1].count = n.roof[1]; I.plinth.count = list.length;
  for (const m of [...I.roof, I.plinth]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  const lod = (cam) => {
    const byDist = list.map(h => ({ h, d: Math.hypot(h.cx - cam.x, h.cz - cam.z) })).sort((a, b) => a.d - b.d);
    const near = byDist.filter((e, i) => e.d < 240 && i < 16).map(e => e.h), nearSet = new Set(near);
    const c = { ext: [0, 0], far: [0, 0], all: 0 };
    for (const h of near) {
      put(I.ext[h.ridge], c.ext[h.ridge]++, h, h.wallCol);
      put(I.trim, c.all, h, null); put(I.glass, c.all, h, null); put(I.walls, c.all, h, null); put(I.wood, c.all, h, null);
      c.all++;
    }
    for (const h of list) if (!nearSet.has(h)) put(I.far[h.ridge], c.far[h.ridge]++, h, h.wallCol);
    I.ext[0].count = c.ext[0]; I.ext[1].count = c.ext[1]; I.far[0].count = c.far[0]; I.far[1].count = c.far[1];
    for (const m of [I.trim, I.glass, I.walls, I.wood]) m.count = c.all;
    for (const m of [...I.ext, ...I.far, I.trim, I.glass, I.walls, I.wood]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  };

  // ---- the doors: the front doors (white, panelled) and the closets' (slatted), every house's, instanced ----
  const frontGeo = new THREE.BoxGeometry(0.98, 2.14, 0.05); frontGeo.translate(-0.49, 1.07, 0);
  const closetGeo = new THREE.BoxGeometry(0.98, 2.14, 0.04); closetGeo.translate(-0.49, 1.07, 0);
  const frontM = new THREE.InstancedMesh(frontGeo, new THREE.MeshLambertMaterial({ map: doorTex(false) }), N);
  const closetM = new THREE.InstancedMesh(closetGeo, indoor(new THREE.MeshLambertMaterial({ map: doorTex(true) }), 'closet'), N * 2);
  for (const m of [frontM, closetM]) { m.frustumCulled = false; m.castShadow = shadows; m.receiveShadow = shadows; m.count = 0; group.add(m); }
  const knobs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshLambertMaterial({ color: '#c9a64a' }), N * 3);
  knobs.frustumCulled = false; knobs.count = 0; group.add(knobs);
  const byId = new Map(list.map(h => [h.id, h]));
  const slots = { front: 0, closet: 0 };
  const dm = new THREE.Matrix4(), dq = new THREE.Quaternion(), dp = new THREE.Vector3(), ds = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), kp = new THREE.Vector3();
  // where a door's hinge is and which way it opens (in the house's frame): front doors open in, closet doors out
  const doorMoved = (v) => {
    const d = v.d;
    if (d.role !== 'front' && d.role !== 'closet') return;
    const h = byId.get(d.house);
    if (!h) return;
    if (v.slot == null) { v.slot = slots[d.role]++; v.knob = knobs.count++; }
    const front = d.role === 'front';
    // hinge: the front door's on its right post (u 5.5) at the inside edge; the closet's on its right post (u 6.5) on the hall side
    const hu = front ? HOUSE.door.u1 : HOUSE.closetDoor.u1, hw = front ? 0.45 : HOUSE.closetDoor.w0 + 0.03;
    const hx = h.ox + hu * h.ud[0] + hw * h.wd[0], hz = h.oz + hu * h.ud[1] + hw * h.wd[1];
    const e = v.k * v.k * (3 - 2 * v.k), a = e * 1.6 * (front ? 1 : -1);
    // shut the leaf runs back along −u from the hinge; it turns towards +w (in) or −w (out)
    const dx = h.ud[0] * Math.cos(a) - h.wd[0] * Math.sin(a), dz = h.ud[1] * Math.cos(a) - h.wd[1] * Math.sin(a);
    dq.setFromRotationMatrix(dm.makeBasis(new THREE.Vector3(dx, 0, dz), up, new THREE.Vector3(-dz, 0, dx)));
    dp.set(hx, d.y, hz);
    const m = front ? frontM : closetM;
    m.setMatrixAt(v.slot, v.gone ? dm.makeScale(0, 0, 0) : dm.compose(dp, dq, ds));
    m.count = Math.max(m.count, v.slot + 1);
    m.instanceMatrix.needsUpdate = true;
    kp.set(-0.88, 1.0, front ? -0.05 : 0.04).applyQuaternion(dq).add(dp);
    knobs.setMatrixAt(v.knob, dm.makeTranslation(kp.x, kp.y, kp.z));
    knobs.instanceMatrix.needsUpdate = true;
  };
  disposers.push(() => { frontGeo.dispose(); closetGeo.dispose(); });
  return { list, lod, doorMoved };
}
