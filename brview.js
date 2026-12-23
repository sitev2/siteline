// The Backrooms 3D scene: mono-yellow wallpaper, damp carpet, acoustic ceiling tiles and buzzing
// fluorescent panels, all drawn in code. The lighting is "baked" when the maze loads: every corner
// of the floor, walls and ceiling works out how much light it gets from each panel near it, with
// real shadows from walls and pillars (soft edges: each panel is sampled at three points), light
// bounced back off the yellow carpet, and darker corners. At runtime it costs almost nothing.
import * as THREE from 'three';
import { FLASH_GLSL } from './flashshadow.js';
import { CELL, hash2 } from './world.js';
import { BR, rng, wallFace, brSection, inPitHall } from './brmap.js';

const at = i => BR.border + i * BR.cell;

// ---------- textures (canvas) ----------
function canvas(w, h = w) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, renderer, repeat = true) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 1;
  return t;
}
function noise(ctx, w, h, n, cols, alpha, R, size = 2) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha * (0.4 + R() * 0.6);
    ctx.fillStyle = cols[Math.floor(R() * cols.length)];
    const s = size * (0.5 + R());
    ctx.fillRect(R() * w, R() * h, s, s);
  }
  ctx.globalAlpha = 1;
}
function blotches(ctx, w, h, n, col, alpha, R, rMin, rMax) {
  for (let i = 0; i < n; i++) {
    const x = R() * w, y = R() * h, r = rMin + R() * (rMax - rMin);
    for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
      const g = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
      g.addColorStop(0, col); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.globalAlpha = alpha * (0.5 + R() * 0.5);
      ctx.fillStyle = g;
      ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
    }
  }
  ctx.globalAlpha = 1;
}

// a big black arrow sprayed on a wall (pointing right): soft overspray edges, speckles, drips
function arrowTexture(renderer) {
  // just lines, big but skinny (owner's request): a long thin shaft and an open head, sprayed by hand, a little wobbly
  const [c, g] = canvas(512, 256);
  const R = rng(4242);
  const tip = [490, 128];
  const strokes = [[[22, 132], [250, 121], tip], [[370, 34], [428, 84], tip], [[370, 222], [428, 174], tip]];   // from, bend, to
  const at = ([a, m, b], t) => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * m[0] + t * t * b[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * m[1] + t * t * b[1]];
  const path = () => { g.beginPath(); for (const [a, m, b] of strokes) { g.moveTo(a[0], a[1]); g.quadraticCurveTo(m[0], m[1], b[0], b[1]); } };
  g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = g.fillStyle = '#000';
  // overspray: the same lines wider and fainter, then the line itself
  for (const [w, a] of [[22, 0.05], [15, 0.1], [11, 0.18]]) { g.globalAlpha = a; g.lineWidth = w; path(); g.stroke(); }
  g.globalAlpha = 0.95; g.lineWidth = 8; path(); g.stroke();          // (about 5 cm wide on the wall)
  // speckles along the lines
  for (let i = 0; i < 360; i++) {
    const [px, py] = at(strokes[Math.floor(R() * 3)], R()), r = 5 + R() * 11, ang = R() * Math.PI * 2;
    g.globalAlpha = 0.2 + R() * 0.45;
    g.fillRect(px + Math.cos(ang) * r, py + Math.sin(ang) * r, 1 + R() * 1.5, 1 + R() * 1.5);
  }
  // drips running down from the lines
  g.globalAlpha = 0.85;
  for (let i = 0; i < 9; i++) {
    const k = i < 5 ? 0 : 1 + (i % 2), [px, py] = at(strokes[k], 0.08 + R() * 0.84), top = py + 3, len = Math.min(8 + R() * 40, 250 - top);
    g.lineWidth = 1.5 + R() * 1.5; g.beginPath(); g.moveTo(px, top); g.lineTo(px + (R() - 0.5) * 2, top + len); g.stroke();
    g.beginPath(); g.arc(px, top + len, g.lineWidth * 0.8, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = 1;
  return tex(c, renderer, false);
}

// mono-yellow wallpaper: columns of pale chevrons, thin darker stripes, grime (1 tile = 1 m)
function wallpaperTexture(renderer) {
  const S = 512, [c, ctx] = canvas(S), R = rng(11);
  ctx.fillStyle = '#bfb257';
  ctx.fillRect(0, 0, S, S);
  const cols = 4, cw = S / cols;
  for (let k = 0; k < cols; k++) {
    const x0 = k * cw + cw / 2;
    // a slightly lighter band down each column
    const g = ctx.createLinearGradient(x0 - cw / 2, 0, x0 + cw / 2, 0);
    g.addColorStop(0, 'rgba(255,250,200,0)'); g.addColorStop(0.5, 'rgba(255,250,200,0.10)'); g.addColorStop(1, 'rgba(255,250,200,0)');
    ctx.fillStyle = g; ctx.fillRect(x0 - cw / 2, 0, cw, S);
    // stacked chevrons pointing up
    for (let y = -64; y < S + 64; y += 64) {
      for (const [w, lw, a, col] of [[42, 10, 0.55, '#d7cc7c'], [42, 3, 0.5, '#a39749'], [26, 6, 0.45, '#d9cf86']]) {
        ctx.globalAlpha = a; ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = 'miter';
        ctx.beginPath(); ctx.moveTo(x0 - w, y + 26); ctx.lineTo(x0, y); ctx.lineTo(x0 + w, y + 26); ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
    // thin stripes between the columns
    ctx.fillStyle = '#9f9443'; ctx.fillRect(k * cw - 1.5, 0, 3, S);
    ctx.fillStyle = 'rgba(230,222,150,0.35)'; ctx.fillRect(k * cw + 3, 0, 2, S);
  }
  noise(ctx, S, S, 9000, ['#8f8540', '#d8cd85', '#a99d4c'], 0.25, R, 1.6);
  blotches(ctx, S, S, 6, 'rgba(110,95,40,1)', 0.08, R, 40, 120);
  // faint vertical damp streaks
  for (let i = 0; i < 10; i++) {
    const x = R() * S, w = 2 + R() * 6;
    const g = ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, 'rgba(120,105,45,0)'); g.addColorStop(0.5, 'rgba(120,105,45,0.10)'); g.addColorStop(1, 'rgba(120,105,45,0)');
    ctx.fillStyle = g; ctx.fillRect(x, 0, w, S);
  }
  return tex(c, renderer);
}

// damp mustard carpet (1 tile = 2 m)
function carpetTexture(renderer) {
  const S = 512, [c, ctx] = canvas(S), R = rng(23);
  ctx.fillStyle = '#9c8641';
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, S, 60000, ['#7f6b31', '#b29b52', '#8d7838', '#a8914a', '#6f5d2a'], 0.55, R, 1.4);
  // tufted fibres
  ctx.lineWidth = 1;
  for (let i = 0; i < 9000; i++) {
    const x = R() * S, y = R() * S, a = R() * Math.PI * 2, l = 1.5 + R() * 2.5;
    ctx.globalAlpha = 0.18; ctx.strokeStyle = R() < 0.5 ? '#c4ad62' : '#6a5826';
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); ctx.stroke();
  }
  ctx.globalAlpha = 1;
  blotches(ctx, S, S, 7, 'rgba(70,55,20,1)', 0.16, R, 30, 110);     // damp patches
  blotches(ctx, S, S, 5, 'rgba(200,180,110,1)', 0.06, R, 40, 120);
  return tex(c, renderer);
}

// acoustic ceiling tiles in a T-bar grid (1 tile of the texture = 1.2 m = 2 × 2 tiles)
function ceilingTexture(renderer) {
  const S = 512, [c, ctx] = canvas(S), R = rng(37);
  ctx.fillStyle = '#d6d0ad';
  ctx.fillRect(0, 0, S, S);
  noise(ctx, S, S, 14000, ['#b9b28f', '#e4dfc2', '#a9a282'], 0.35, R, 1.5);
  for (let i = 0; i < 2600; i++) { ctx.globalAlpha = 0.35; ctx.fillStyle = '#8f896c'; ctx.fillRect(R() * S, R() * S, 1.6, 1.6); }   // pinholes
  ctx.globalAlpha = 1;
  blotches(ctx, S, S, 3, 'rgba(160,135,60,1)', 0.12, R, 25, 70);     // water stains
  // T-bar grid
  for (const p of [0, S / 2]) {
    ctx.fillStyle = '#a7a083'; ctx.fillRect(p - 4, 0, 8, S); ctx.fillRect(0, p - 4, S, 8);
    ctx.fillStyle = '#e8e4cc'; ctx.fillRect(p - 1, 0, 2, S); ctx.fillRect(0, p - 1, S, 2);
  }
  return tex(c, renderer);
}

// fluorescent panel: metal frame and a prismatic diffuser
function panelTexture(renderer) {
  const [c, ctx] = canvas(256, 128);
  ctx.fillStyle = '#fffaf0'; ctx.fillRect(0, 0, 256, 128);
  ctx.globalAlpha = 0.12; ctx.strokeStyle = '#c9c0a0';
  for (let x = 0; x < 256; x += 6) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 128); ctx.stroke(); }
  for (let y = 0; y < 128; y += 6) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = '#b8b39d'; ctx.lineWidth = 10; ctx.strokeRect(5, 5, 246, 118);
  return tex(c, renderer, false);
}

// a plain painted wooden door: two recessed panels, a brass handle
// the heavy team door: a riveted steel slab with a worn hand-plate; the switch door: yellow and black hazard stripes
function steelTexture(renderer) {
  const [c, ctx] = canvas(128, 256), R = rng(77);
  ctx.fillStyle = '#9aa0a6'; ctx.fillRect(0, 0, 128, 256);
  noise(ctx, 128, 256, 2200, ['#8b9197', '#a9afb5', '#7d8389'], 0.35, R, 1.2);
  ctx.strokeStyle = 'rgba(40,44,48,0.55)'; ctx.lineWidth = 3;
  for (const y of [8, 84, 168, 248]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(128, y); ctx.stroke(); }
  ctx.fillStyle = 'rgba(40,44,48,0.7)';
  for (const y of [14, 78, 90, 162, 174, 242]) for (let x = 10; x < 128; x += 18) { ctx.beginPath(); ctx.arc(x, y, 2.2, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = 'rgba(150,120,80,0.35)'; ctx.fillRect(40, 110, 48, 30);          // worn where hands push
  return tex(c, renderer, false);
}
function stripeTexture(renderer) {
  const [c, ctx] = canvas(128, 256), R = rng(78);
  ctx.fillStyle = '#d9b31f'; ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = '#1b1a17';
  for (let k = -256; k < 256; k += 44) { ctx.beginPath(); ctx.moveTo(k, 256); ctx.lineTo(k + 22, 256); ctx.lineTo(k + 22 + 256, 0); ctx.lineTo(k + 256, 0); ctx.fill(); }
  noise(ctx, 128, 256, 1600, ['rgba(60,50,30,0.5)', 'rgba(255,240,180,0.3)'], 0.3, R, 1.4);
  return tex(c, renderer, false);
}

function doorTexture(renderer) {
  const [c, ctx] = canvas(128, 256), R = rng(51);
  ctx.fillStyle = '#9a8460'; ctx.fillRect(0, 0, 128, 256);
  noise(ctx, 128, 256, 2500, ['#8a7452', '#ab9570', '#7d6848'], 0.3, R, 1.4);
  for (const [y, h] of [[20, 96], [136, 100]]) {
    ctx.fillStyle = 'rgba(60,45,25,0.35)'; ctx.fillRect(18, y, 92, h);
    ctx.fillStyle = 'rgba(200,180,140,0.25)'; ctx.fillRect(22, y + 4, 84, h - 8);
    ctx.strokeStyle = 'rgba(50,38,20,0.5)'; ctx.lineWidth = 2; ctx.strokeRect(22, y + 4, 84, h - 8);
  }
  ctx.fillStyle = '#c9a85a'; ctx.beginPath(); ctx.arc(110, 132, 6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#6b5528'; ctx.beginPath(); ctx.arc(111, 133, 2, 0, Math.PI * 2); ctx.fill();
  return tex(c, renderer, false);
}

// the bricked-up doorway behind a door to nowhere
function bricksTexture(renderer) {
  const [c, ctx] = canvas(128, 256), R = rng(77);
  ctx.fillStyle = '#5e574a'; ctx.fillRect(0, 0, 128, 256);
  for (let row = 0; row * 16 < 256; row++) {
    const off = (row % 2) * 16;
    for (let col = -1; col * 32 < 128; col++) {
      const v = 120 + Math.floor(R() * 30);
      ctx.fillStyle = `rgb(${v},${v - 8},${v - 22})`;
      ctx.fillRect(col * 32 + off + 2, row * 16 + 2, 28, 12);
    }
  }
  noise(ctx, 128, 256, 1500, ['#3e3a30', '#8a8270'], 0.3, R, 1.4);
  return tex(c, renderer, false);
}

// a wall power outlet: off-white plate, two slots, one screw
function outletTexture(renderer) {
  const [c, ctx] = canvas(64, 104);
  ctx.fillStyle = '#e9e4d2'; ctx.fillRect(0, 0, 64, 104);
  ctx.strokeStyle = '#b9b29a'; ctx.lineWidth = 3; ctx.strokeRect(2, 2, 60, 100);
  for (const y of [22, 66]) {
    ctx.fillStyle = '#d8d2bc'; ctx.beginPath(); ctx.ellipse(32, y + 8, 17, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2a2722'; ctx.fillRect(23, y, 4, 13); ctx.fillRect(37, y, 4, 13);
  }
  ctx.fillStyle = '#a49d86'; ctx.beginPath(); ctx.arc(32, 52, 3, 0, Math.PI * 2); ctx.fill();
  return tex(c, renderer, false);
}

// the EXIT sign (our own: green panel, white letters, a running figure and an arrow)
function exitTexture(renderer) {
  const [c, ctx] = canvas(256, 96);
  ctx.fillStyle = '#0b3d1a'; ctx.fillRect(0, 0, 256, 96);
  ctx.fillStyle = '#7dffa0'; ctx.font = 'bold 54px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('EXIT', 150, 50);
  ctx.strokeStyle = '#7dffa0'; ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.arc(46, 22, 7, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(44, 32); ctx.lineTo(38, 56); ctx.lineTo(24, 76); ctx.moveTo(38, 56); ctx.lineTo(54, 74); ctx.moveTo(42, 40); ctx.lineTo(28, 46); ctx.moveTo(42, 40); ctx.lineTo(60, 44); ctx.stroke();
  ctx.strokeRect(4, 4, 248, 88);
  return tex(c, renderer, false);
}

// ---------- flashlights on baked surfaces ----------
// The walls, floor and ceiling are unlit (their light is baked into them), so the usual three.js lights don't
// touch them. Instead their shader adds up to four flashlight cones itself; game code fills these uniforms.
// uDark: the lights die around the monster — (x, z, radius, strength 0..1); brfx.js moves it every frame
// uFlashRow / uFlashRing / uFlashYR: each light's shadow ring (flashshadow.js: no light behind a wall; -1 = none, for
// your own lamp: it only lights what you can see anyway) and the heights it may light (its own floor in the garage)
const NO_RING = new THREE.DataTexture(new Uint8Array([255, 255, 0, 255]), 1, 1, THREE.RGBAFormat);
NO_RING.needsUpdate = true;
export const FLASH = {
  uFlashPos: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
  uFlashDir: { value: [0, 1, 2, 3].map(() => new THREE.Vector3(0, -1, 0)) },
  uFlashOn: { value: [0, 0, 0, 0] },
  uFlashRow: { value: [-1, -1, -1, -1] },
  uFlashYR: { value: [0, 1, 2, 3].map(() => new THREE.Vector2(-1000, 1000)) },
  uFlashRing: { value: NO_RING },
  uDark: { value: new THREE.Vector4(0, 0, 1, 0) },
};
const DARK_FN = `uniform vec4 uDark;
float darkAt(vec3 P) { return 1.0 - uDark.w * (1.0 - smoothstep(uDark.z * 0.4, uDark.z, length(P.xz - uDark.xy))); }
// in the dark the walls keep their own colour (just darker): very dim light is mostly warm bounce light,
// which would otherwise turn the yellow wallpaper and the carpet into muddy dark-red streaks
vec3 keepHue(vec3 c, vec3 albedo) {
  const vec3 W = vec3(0.299, 0.587, 0.114);
  float l = dot(c, W), la = max(dot(albedo, W), 0.0001);
  return mix(c, albedo * (l / la), 1.0 - smoothstep(0.02, 0.14, l));
}`;
const WORLD_POS = 'vec4 fwp = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nfwp = instanceMatrix * fwp;\n#endif\n';
// the ceiling panels (and anything else lit by nothing but itself) go dark around the monster too
export function addDark(material) {
  material.onBeforeCompile = (sh) => {
    sh.uniforms.uDark = FLASH.uDark;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDarkPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WORLD_POS + 'vDarkPos = (modelMatrix * fwp).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vDarkPos;\n' + DARK_FN)
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', 'vec3 outgoingLight = reflectedLight.indirectDiffuse * darkAt(vDarkPos);');
  };
  material.customProgramCacheKey = () => 'dark';
  return material;
}
export function addFlash(material) {
  material.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, FLASH);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFlashPos; varying vec3 vFlashN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WORLD_POS + 'vFlashPos = (modelMatrix * fwp).xyz; vFlashN = mat3(modelMatrix) * normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vFlashPos; varying vec3 vFlashN;
${DARK_FN}
uniform vec3 uFlashPos[4]; uniform vec3 uFlashDir[4]; uniform float uFlashOn[4];
uniform float uFlashRow[4]; uniform vec2 uFlashYR[4]; uniform sampler2D uFlashRing;
${FLASH_GLSL}
vec3 flashLight(vec3 P, vec3 N) {
  vec3 s = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (uFlashOn[i] < 0.01) continue;
    vec3 L = P - uFlashPos[i]; float d = length(L); L /= max(d, 0.001);
    float c = dot(L, uFlashDir[i]);
    // a bright beam reaching well down a corridor, with a soft dim spill round its edge
    // a small beam (owner's request) whose edge melts into the dark instead of ending in a hard ring
    float core = smoothstep(0.86, 0.995, c);
    float cone = core * core * 1.15 + 0.07 * smoothstep(0.7, 0.95, c);
    float lam = abs(dot(N, L)) * 0.85 + 0.15;
    if (cone < 0.001) continue;
    // (none behind a wall, or through the deck to the other floor: flashshadow.js)
    s += uFlashOn[i] * cone * lam * 1.84 / (1.0 + d * d * 0.022) * flashSeen(uFlashRing, uFlashRow[i], uFlashPos[i], uFlashYR[i], P);      // (20 % dimmer: owner's request)
  }
  return s * vec3(1.0, 0.95, 0.82);
}`)
      .replace('#include <map_fragment>', '#include <map_fragment>\nvec3 flashAlbedo = diffuseColor.rgb;')
      .replace('vec3 outgoingLight = reflectedLight.indirectDiffuse;', 'vec3 outgoingLight = keepHue(reflectedLight.indirectDiffuse * darkAt(vFlashPos), flashAlbedo) + flashAlbedo * flashLight(vFlashPos, length(vFlashN) > 0.001 ? normalize(vFlashN) : vec3(0.0, 1.0, 0.0));');
  };
  material.customProgramCacheKey = () => 'flash';
  return material;
}

// ---------- which cells can be seen from a spot ----------
// Walls go floor to ceiling, so what can be seen is a flat question: from (x, z), in cells, light runs out through the open
// cells and stops at solid ones. Worked out exactly: going out column by column in each of the four directions, only the
// slopes still open are followed, and each solid cell shuts the slopes it covers. A cell is marked as soon as any line of
// sight touches it, so nothing you could see is ever left out. Marks cells with `mark` in seen and lists them in out; false =
// the spot is in a wall.
export function seeCells(solid, W, D, x, z, seen, mark, out = []) {
  out.length = 0;
  if (x < 0 || z < 0 || x >= W || z >= D || solid[Math.floor(z) * W + Math.floor(x)]) return false;
  for (let dir = 0; dir < 4; dir++) {
    const alongX = dir < 2, fwd = dir % 2 === 0;
    const u = alongX ? x : z, v = alongX ? z : x, U = alongX ? W : D, V = alongX ? D : W, du = alongX ? 1 : W, dv = alongX ? W : 1;
    let open = [-1, 1];                                      // pairs of slopes: from, to
    for (let i = Math.floor(u); open.length && i >= 0 && i < U; i += fwd ? 1 : -1) {
      const a = Math.max(0, fwd ? i - u : u - i - 1), b = fwd ? i + 1 - u : u - i;      // the column's near and far side
      const next = [];
      for (let k = 0; k < open.length; k += 2) {
        const s0 = open[k], s1 = open[k + 1];
        let from = s0;
        const j0 = Math.max(0, Math.floor(v + Math.min(s0 * a, s0 * b))), j1 = Math.min(V - 1, Math.floor(v + Math.max(s1 * a, s1 * b)));
        for (let j = j0; j <= j1; j++) {
          const lo = j - v, hi = lo + 1, L = lo >= 0 ? lo / b : lo / a, R = hi >= 0 ? hi / a : hi / b;      // the slopes that touch this cell
          if (R < s0 || L > s1) continue;
          const c = i * du + j * dv;
          if (!solid[c]) { if (seen[c] !== mark) { seen[c] = mark; out.push(c); } continue; }
          if (L > from) next.push(from, L);
          if (R > from) from = R;
        }
        if (s1 > from) next.push(from, s1);
      }
      open = next;
    }
  }
  return true;
}

// ---------- baked lighting ----------
// Each section of Level 0 looks different, so you always know where you are: its own light (owner: the walls and the
// floor stay the same colour everywhere). The panels' colour, what they light, and the haze. A is the old look.
const LOOKS = [
  { light: [1.0, 0.95, 0.82], fog: [0x9a, 0x8f, 0x55] },     // A: warm white (as before)
  { light: [0.88, 1.0, 0.86], fog: [0x8a, 0x93, 0x5c] },     // B: greenish white
  { light: [0.8, 0.9, 1.0], fog: [0x80, 0x88, 0x84] },       // C: cold blue-white
  { light: [1.0, 0.82, 0.6], fog: [0x9c, 0x7c, 0x50] },      // D: amber
];
const LIGHT = LOOKS[0].light;            // warm fluorescent
const BOUNCE = [1.0, 0.9, 0.55];          // light bounced off yellow carpet and walls

// the team doors' paint (they're the same doors, just coloured): red (the red key), steel (two push), yellow (two switches)
// ('red' is the door the key opens: an ordinary door now, the owner asked for normal colours; it gets a brass lock plate)
const LOCK_TINT = { red: new THREE.Color(0.82, 0.74, 0.66), heavy: new THREE.Color(1, 1, 1), twin: new THREE.Color(1, 1, 1) };

// ---------- the look: per-pixel shading (graphics "Effects" Medium and up; owner: "make it look like it has shaders") ----------
// The baked light above is worked out at the corners of a 0.5 m grid, so on its own it is soft and flat. On top of it,
// worked out for every pixel:
//   dark corners: the floor, walls and ceiling darken where they meet (ambient occlusion from the cell grid: every
//     full-height wall/pillar cell within 0.5 m, the floor and the ceiling; a surface is never darkened by itself);
//   the wallpaper's pattern stands out a little, as if embossed (lit from above);
//   a tight bright halo on the ceiling tiles round every lit panel;
//   a filmic shoulder (bright light rolls off to white instead of clipping into flat yellow) + a faint fluorescent grade.
// Low keeps the old, cheaper look.
export const LOOK_GLSL = /* glsl */`
uniform sampler2D uOcc; uniform vec2 uOccSize; uniform vec4 uLevels; uniform vec2 uEmboss;
uniform sampler2D uPanels; uniform vec4 uRooms;
// uOcc: one byte a 0.5 m cell, 255 = solid from knee to head height; a second floor's rows follow the first's
// uLevels: (the upper floor's height, or far up when there is none; floor to ceiling; rows a floor; -)
int brFloor;
float brSolid(ivec2 c) {
  if (c.x < 0 || c.y < 0 || c.x >= int(uOccSize.x) || c.y >= int(uLevels.z)) return 1.0;
  return texelFetch(uOcc, ivec2(c.x, c.y + brFloor * int(uLevels.z)), 0).r;
}
// how much a surface at distance d from another one is shaded by it (none from behind it)
float brOccK(float d, float R, float k) { if (d < 0.0) return 0.0; float f = 1.0 - smoothstep(0.0, R, d); return k * f * f; }
// How much of the view round a point the walls take, close by (2D: walls go floor to ceiling). Each solid cell within
// 0.5 m adds the angle it covers seen from here, weighted by how near it is; on a wall only what is in front of it counts.
// The angles of neighbouring cells join up exactly, so the shade is smooth all along a wall and round its ends.
float brAO(vec3 P, vec3 N) {
  const float PI_ = 3.14159265, R = 0.5;
  vec3 Q = P + N * 0.02;
  vec2 q = Q.xz;
  ivec2 c0 = ivec2(floor(q / 0.5));
  brFloor = Q.y > uLevels.x - 0.21 ? 1 : 0;
  float base = brFloor == 1 ? uLevels.x : 0.0;
  float side = 1.0 - abs(N.y);                         // 1 on a wall, 0 on the floor / ceiling
  float th = side > 0.5 ? atan(N.z, N.x) : 0.0;
  float occ = 0.0;
  for (int dz = -1; dz <= 1; dz++) for (int dx = -1; dx <= 1; dx++) {
    ivec2 c = c0 + ivec2(dx, dz);
    if (brSolid(c) < 0.5) continue;
    vec2 b0 = vec2(c) * 0.5, b1 = b0 + 0.5;
    float d = length(clamp(q, b0, b1) - q);
    if (d >= R) continue;
    vec2 cd = b0 + 0.25 - q;
    float lo = 9.0, hi = -9.0;
    vec2 k[4]; k[0] = b0 - q; k[1] = vec2(b1.x, b0.y) - q; k[2] = vec2(b0.x, b1.y) - q; k[3] = b1 - q;
    for (int i = 0; i < 4; i++) { float a = atan(cd.x * k[i].y - cd.y * k[i].x, dot(cd, k[i])); lo = min(lo, a); hi = max(hi, a); }
    float span = hi - lo;
    if (side > 0.5) {
      float rel = mod(atan(cd.y, cd.x) - th + PI_, 2.0 * PI_) - PI_;
      span = max(0.0, min(hi + rel, PI_ * 0.5) - max(lo + rel, -PI_ * 0.5));
    }
    float f = 1.0 - d / R;
    occ += span * f * f;
  }
  float a = 1.0 - 0.36 * min(occ / PI_, 1.5);
  a *= 1.0 - side * brOccK(Q.y - base, 0.45, 0.42);                 // the floor, at a wall's foot
  a *= 1.0 - side * brOccK(base + uLevels.y - Q.y, 0.4, 0.3);       // the ceiling, at a wall's top
  return a;
}
// the halo round a lit ceiling panel (1.2 x 0.6 m, in the middle of its room)
vec3 brGlow(vec3 P) {
  vec2 r = (P.xz - uRooms.x) / uRooms.y;
  ivec2 ri = ivec2(floor(r));
  if (ri.x < 0 || ri.y < 0 || ri.x >= int(uRooms.z) || ri.y >= int(uRooms.w)) return vec3(0.0);
  vec3 pc = texelFetch(uPanels, ri, 0).rgb;
  vec2 c = uRooms.x + (vec2(ri) + 0.5) * uRooms.y;
  float d = length(max(abs(P.xz - c) - vec2(0.6, 0.3), 0.0));
  return pc * (0.75 * exp(-d * 9.0) + 0.22 * exp(-d * 2.6));
}
`;
export const TONE_GLSL = /* glsl */`
vec3 brTone(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  const float T = 0.5;
  float l2 = l < T ? l : T + (1.0 - T) * (1.0 - exp(-(l - T) / (1.0 - T)));
  c *= l2 / max(l, 1e-5);
  c = mix(c, vec3(l2), smoothstep(0.62, 1.0, l2) * 0.4);               // glare washes towards white
  c *= mix(0.84, 1.0, smoothstep(0.0, 0.09, l2));                       // deeper shadows
  c *= mix(vec3(0.95, 1.0, 0.97), vec3(1.0), smoothstep(0.03, 0.3, l2));// a faint fluorescent green in the shade
  return c;
}
`;
// kind: 'tone' (anything: just the tone curve), 'surf' (dark corners), 'ceil' (+ the panels' halo), 'wall' (+ embossed paper)
// (garview.js uses it too: the garage's two floors)
export function addLook(material, kind, U) {
  const inner = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (sh, r) => {
    inner.call(material, sh, r);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + TONE_GLSL)
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = brTone(gl_FragColor.rgb);');
    if (kind === 'tone') return;
    Object.assign(sh.uniforms, U);
    let baked = 'reflectedLight.indirectDiffuse * brAO(vFlashPos, normalize(vFlashN))';
    if (kind === 'wall') baked = `(${baked} * clamp(1.0 + uEmboss.y * (1.0 - abs(normalize(vFlashN).y)) * (dot(texture2D(map, vMapUv + vec2(0.0, uEmboss.x)).rgb, vec3(0.3, 0.59, 0.11)) - dot(texture2D(map, vMapUv - vec2(0.0, uEmboss.x)).rgb, vec3(0.3, 0.59, 0.11))), 0.75, 1.25))`;
    if (kind === 'ceil') baked = `(${baked} + flashAlbedo * brGlow(vFlashPos))`;
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + LOOK_GLSL)
      .replace('reflectedLight.indirectDiffuse * darkAt(vFlashPos)', baked + ' * darkAt(vFlashPos)');
  };
  material.customProgramCacheKey = () => key + '|brlook-' + kind;
  return material;
}

// the look's uniforms: solids = one Uint8Array (1 = solid) a floor, Wc x Dc cells each; upper = the upper floor's height
// (none: far up); clear = floor to ceiling; emboss = (uv offset, strength) for 'wall'; panels / rooms: Level 0's halo
export function lookUniforms({ solids, Wc, Dc, upper = 1e4, clear, emboss = [0.005, 2.0], panels = null, rooms = null }) {
  const occ = new Uint8Array(Wc * Dc * solids.length);
  solids.forEach((a, f) => { for (let i = 0; i < Wc * Dc; i++) occ[f * Wc * Dc + i] = a[i] ? 255 : 0; });
  const occTex = new THREE.DataTexture(occ, Wc, Dc * solids.length, THREE.RedFormat, THREE.UnsignedByteType);
  occTex.unpackAlignment = 1;                 // (one byte a cell: rows aren't a multiple of 4 long)
  occTex.needsUpdate = true;
  return {
    uOcc: { value: occTex }, uOccSize: { value: new THREE.Vector2(Wc, Dc * solids.length) },
    uLevels: { value: new THREE.Vector4(upper, clear, Dc, 0) }, uEmboss: { value: new THREE.Vector2(emboss[0], emboss[1]) },
    uPanels: { value: panels || NO_RING }, uRooms: { value: rooms || new THREE.Vector4(0, 1, 0, 0) },
  };
}

export function buildBackroomsScene(world, renderer, gfx = {}) {
  const plan = world.def.br, H = BR.ceiling, Wc = world.w, Dc = world.h;
  FLASH.uFlashOn.value.fill(0);              // (no flashlight left on from an earlier game: brfx.js fills them in the Backrooms)
  // which section's look a point has (0 A … 3 D)
  const lookAt = (x, z) => { const s = brSection(plan, x, z); return LOOKS[s === 4 ? 3 : Math.max(0, s)]; };
  const group = new THREE.Group();
  const soft = gfx.effects !== 'low';
  const fancy = gfx.effects !== 'low';              // the per-pixel look (addLook)               // three samples per panel (soft shadow edges) or one
  // full-height solid cells (walls, pillars, the outer edge)
  const solid = new Uint8Array(Wc * Dc);
  const kind = new Uint8Array(Wc * Dc);           // 1 wallpaper / edge, 2 pillar
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) {
    const sp = world.cellSpans(ix, iz).find(s => s.m[0] !== '_' && s.y0 < 1 && s.y1 > 1.5);
    if (sp) { solid[iz * Wc + ix] = 1; kind[iz * Wc + ix] = sp.m === 'pillar' ? 2 : 1; }
  }
  const isSolid = (ix, iz) => ix < 0 || iz < 0 || ix >= Wc || iz >= Dc || solid[iz * Wc + ix] === 1;
  const isPit = (ix, iz) => world.pitCell(ix, iz);

  // panels: one in the middle of every room, lengthwise along x; a few dead, a few flickering
  const R = rng(plan.seed * 13 + 5);
  const lights = [];
  for (let z = 0; z < plan.D; z++) for (let x = 0; x < plan.W; x++) {
    const cx = at(x) + BR.cell / 2, cz = at(z) + BR.cell / 2;
    if (isSolid(Math.floor(cx / CELL), Math.floor(cz / CELL))) continue;
    const r = R();
    // dark areas: every light off (owner's request: no stuttering ones in there either)
    const dark = (plan.darkZones || []).some(d => x >= d.x && x < d.x + d.w && z >= d.z && z < d.z + d.d);
    const state = dark ? 'dead' : r < 0.06 ? 'dead' : r < 0.12 ? 'flicker' : 'on';
    lights.push({ x: cx, z: cz, y: H - 0.02, ax: 'x', I: state === 'dead' ? 0 : state === 'flicker' ? 0.7 : 1, col: lookAt(cx, cz).light, state, seed: R() });
  }
  // the exit glows green-white
  const door = world.exit;
  if (door) lights.push({ x: door.x + door.nx * 0.5, z: door.z + door.nz * 0.5, y: 1.4, omni: true, I: 1.3, col: [0.7, 1.0, 0.78], state: 'on' });
  // spatial lookup: the lights round each 4 m square (listed the first time one is asked for)
  const RANGE = 10, NB = Math.ceil(RANGE / 4), BW = Math.floor((Wc * CELL) / 4) + 3;
  const bucket = new Map(), around = new Map();
  const bk = (bx, bz) => (bz + 1) * BW + bx + 1;
  lights.forEach((L, i) => { if (L.I > 0) { const k = bk(Math.floor(L.x / 4), Math.floor(L.z / 4)); if (!bucket.has(k)) bucket.set(k, []); bucket.get(k).push(i); } });
  const near = (x, z) => {
    const bx = Math.floor(x / 4), bz = Math.floor(z / 4), key = bk(bx, bz);
    let out = around.get(key);
    if (out) return out;
    out = [];
    for (let dz = -NB; dz <= NB; dz++) for (let dx = -NB; dx <= NB; dx++) {
      if (bx + dx < 0 || bx + dx >= BW - 1) continue;
      const l = bucket.get(bk(bx + dx, bz + dz)); if (l) out.push(...l);
    }
    around.set(key, out);
    return out;
  };
  // 2D line of sight through the cell grid (walls go floor to ceiling, so 2D is exact)
  const vis = (ax, az, bx, bz) => {
    let ix = Math.floor(ax / CELL), iz = Math.floor(az / CELL);
    const tx = Math.floor(bx / CELL), tz = Math.floor(bz / CELL);
    const dx = bx - ax, dz = bz - az;
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = Math.abs(dx) > 1e-9 ? Math.abs(CELL / dx) : Infinity, tdz = Math.abs(dz) > 1e-9 ? Math.abs(CELL / dz) : Infinity;
    let tmx = Math.abs(dx) > 1e-9 ? (dx > 0 ? (ix + 1) * CELL - ax : ax - ix * CELL) / Math.abs(dx) : Infinity;
    let tmz = Math.abs(dz) > 1e-9 ? (dz > 0 ? (iz + 1) * CELL - az : az - iz * CELL) / Math.abs(dz) : Infinity;
    for (let g = 0; g < 200; g++) {
      if (ix === tx && iz === tz) return true;
      let enter;
      if (tmx < tmz) { enter = tmx; ix += sx; tmx += tdx; } else { enter = tmz; iz += sz; tmz += tdz; }
      if (enter > 1) return true;
      if (ix < 0 || iz < 0 || ix >= Wc || iz >= Dc || solid[iz * Wc + ix] === 1) return false;
    }
    return true;
  };
  const OFF = soft ? [-0.45, 0, 0.45] : [0];
  // Direct light on a surface with normal n at (px, pz), at each of the n heights in ys: sum = [r, g, b] a height. (Whether a
  // light reaches a spot depends only on where it stands, not on how high: worked out once for the whole column.)
  const NO = [0], ys = new Float64Array(16), sum = new Float64Array(48), part = new Float64Array(16);
  const direct = (px, pz, nx, ny, nz, n) => {
    sum.fill(0, 0, n * 3);
    for (const i of near(px, pz)) {
      const L = lights[i], omni = !!L.omni, offs = omni ? NO : OFF;
      let any = false;
      for (const o of offs) {
        const lx = L.x + (L.ax === 'x' ? o : 0), lz = L.z + (L.ax === 'z' ? o : 0);
        const dx = lx - px, dz = lz - pz;
        if (dx * dx + dz * dz > RANGE * RANGE + 0.001) continue;
        let clear = -1;                                       // -1 not looked yet, 0 a wall in between, 1 clear
        for (let k = 0; k < n; k++) {
          const dy = L.y - ys[k];
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > RANGE * RANGE) continue;
          const d = Math.sqrt(d2) || 1e-3;
          const cr = (nx * dx + ny * dy + nz * dz) / d;
          if (cr <= 0) continue;
          const ce = omni ? 1 : dy / d;
          if (ce <= 0) continue;
          if (clear < 0) clear = vis(px, pz, lx, lz) ? 1 : 0;
          if (!clear) break;
          if (!any) { any = true; part.fill(0, 0, n); }
          part[k] += cr * (omni ? 1 : 0.35 + 0.65 * ce) / (1 + d2 * 0.16);
        }
      }
      if (!any) continue;
      for (let k = 0; k < n; k++) {
        const acc = part[k] * (L.I / offs.length);
        sum[k * 3] += acc * L.col[0]; sum[k * 3 + 1] += acc * L.col[1]; sum[k * 3 + 2] += acc * L.col[2];
      }
    }
  };

  // floor light at every grid corner (sampled just off the corner, into the open)
  const FW = Wc + 1, FD = Dc + 1;
  const floorL = new Float32Array(FW * FD * 3), floorAO = new Float32Array(FW * FD);
  for (let iz = 0; iz < FD; iz++) for (let ix = 0; ix < FW; ix++) {
    let ox = 0, oz = 0, n = 0, blockedN = 0;
    for (const [cx, cz] of [[ix - 1, iz - 1], [ix, iz - 1], [ix - 1, iz], [ix, iz]]) {
      if (isSolid(cx, cz)) { blockedN++; continue; }
      ox += (cx + 0.5) * CELL; oz += (cz + 0.5) * CELL; n++;
    }
    const k = (iz * FW + ix);
    if (!n) continue;
    const x = ix * CELL, z = iz * CELL;
    const px = x + (ox / n - x) * 0.3, pz = z + (oz / n - z) * 0.3;
    ys[0] = 0;
    direct(px, pz, 0, 1, 0, 1);
    floorL[k * 3] = sum[0]; floorL[k * 3 + 1] = sum[1]; floorL[k * 3 + 2] = sum[2];
    // corners and wall feet are darker
    let wallsNear = 0;
    for (let dz = -2; dz <= 1; dz++) for (let dx = -2; dx <= 1; dx++) if (isSolid(ix + dx, iz + dz)) wallsNear++;
    floorAO[k] = Math.max(0.55, 1 - blockedN * 0.12 - wallsNear * 0.02);
  }
  // light bounced around: a wide blur of the floor light
  const blur = (src, rad) => {
    const tmpA = new Float32Array(src.length), out = new Float32Array(src.length);
    for (let iz = 0; iz < FD; iz++) for (let ix = 0; ix < FW; ix++) for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let d = -rad; d <= rad; d++) { const x = ix + d; if (x < 0 || x >= FW) continue; s += src[(iz * FW + x) * 3 + c]; n++; }
      tmpA[(iz * FW + ix) * 3 + c] = s / n;
    }
    for (let iz = 0; iz < FD; iz++) for (let ix = 0; ix < FW; ix++) for (let c = 0; c < 3; c++) {
      let s = 0, n = 0;
      for (let d = -rad; d <= rad; d++) { const z = iz + d; if (z < 0 || z >= FD) continue; s += tmpA[(z * FW + ix) * 3 + c]; n++; }
      out[(iz * FW + ix) * 3 + c] = s / n;
    }
    return out;
  };
  const bounce = blur(floorL, 5);
  // the same, coloured by what it bounced off (the yellow carpet and walls)
  const tinted = new Float32Array(floorL.length);
  for (let k = 0; k < FW * FD; k++) for (let c = 0; c < 3; c++) tinted[k * 3 + c] = floorL[k * 3 + c] * BOUNCE[c];
  const bounceT = blur(tinted, 5);
  const bounceAt = (x, z, c) => {
    const ix = Math.max(0, Math.min(FW - 1, Math.round(x / CELL))), iz = Math.max(0, Math.min(FD - 1, Math.round(z / CELL)));
    return bounceT[(iz * FW + ix) * 3 + c];
  };
  // per-area tint so it isn't the same everywhere (low frequency grime)
  const grime = (x, z) => 0.9 + 0.12 * hash2(Math.floor(x / 3) + 101, Math.floor(z / 3) + 57) + 0.04 * hash2(Math.floor(x) + 7, Math.floor(z) + 3);
  const EXPO = 1.05, AMB = 0.035;
  // a dark area's own lights are dead, and even the light that spills in from next door fades out. The fade runs
  // from 2 m before its edge to 4 m inside, in steps the eye sees as even (the light drops by the same factor
  // every few cm, not by the same amount), so there is no line where the dark begins (owner: "blend more")
  const zones = (plan.darkZones || []).map(d => ({ x0: at(d.x) + 0.5, z0: at(d.z) + 0.5, x1: at(d.x + d.w), z1: at(d.z + d.d) }));
  const DARK_MIN = 0.02, FADE_OUT = 2, FADE_IN = 4;             // (nearly pitch black: bring a flashlight)
  const darkK = (x, z) => {
    let k = 1;
    for (const d of zones) {
      const ox = Math.max(d.x0 - x, 0, x - d.x1), oz = Math.max(d.z0 - z, 0, z - d.z1);
      const inside = ox || oz ? -Math.hypot(ox, oz) : Math.min(x - d.x0, d.x1 - x, z - d.z0, d.z1 - z);
      if (inside <= -FADE_OUT) continue;
      const f = Math.min(1, (inside + FADE_OUT) / (FADE_OUT + FADE_IN));
      k = Math.min(k, Math.pow(DARK_MIN, f * f * (3 - 2 * f)));
    }
    return k;
  };
  let fx_ = 0, fz_ = 0;                  // where finish() is being worked out (set before each call)
  const finish = (r, g, b, ao, gr) => {
    const dk = darkK(fx_, fz_), k = ao * gr * EXPO * dk;
    return [Math.min(1.6, (r + AMB) * k), Math.min(1.6, (g + AMB) * k), Math.min(1.6, (b + AMB * 0.8) * k)];
  };

  // On easy: a faint worn trail in the carpet along the way through, as if many feet had walked it (plan.guide: room
  // after room, task by task; none across the pit hall or the small pit rooms: find your own way over the holes)
  const wearD = new Float32Array(FW * FD).fill(9);
  if (plan.guide) {
    const mid = (r) => [at(r[0]) + 2.25, at(r[1]) + 2.25];
    const holey = (r) => inPitHall(plan, r[0], r[1]) || plan.pitRooms.some(p => r[0] >= p.x && r[0] < p.x + p.w && r[1] >= p.z && r[1] < p.z + p.d);
    for (let i = 0; i + 1 < plan.guide.length; i++) {
      const a = plan.guide[i], b = plan.guide[i + 1];
      if (holey(a) || holey(b)) continue;
      const [ax, az] = mid(a), [bx, bz] = mid(b), dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      for (let iz = Math.floor((Math.min(az, bz) - 1) / CELL); iz <= Math.ceil((Math.max(az, bz) + 1) / CELL); iz++) {
        for (let ix = Math.floor((Math.min(ax, bx) - 1) / CELL); ix <= Math.ceil((Math.max(ax, bx) + 1) / CELL); ix++) {
          if (ix < 0 || iz < 0 || ix >= FW || iz >= FD) continue;
          const x = ix * CELL, z = iz * CELL, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
          const d = Math.hypot(x - ax - dx * t, z - az - dz * t), k = iz * FW + ix;
          if (d < wearD[k]) wearD[k] = d;
        }
      }
    }
  }
  const wear = (x, z) => {
    const d = wearD[Math.round(z / CELL) * FW + Math.round(x / CELL)];
    if (d >= 0.7) return 1;
    const f = Math.min(1, (0.7 - d) / 0.45);
    return 1 - 0.2 * f * f * (3 - 2 * f) * (0.75 + 0.5 * hash2(Math.round(x / CELL) + 3, Math.round(z / CELL) + 11));
  };

  // ---------- only what you can see is drawn ----------
  // The floor, ceiling, walls and skirting are cut into squares of PIECE x PIECE rooms; every bit belongs to the open cell it
  // is in or faces. update() asks which cells can be seen from where the camera is and shows only their squares (and doors).
  const PIECE = 1, PC = PIECE * BR.cell / CELL, B0 = BR.border / CELL;
  const PW = Math.ceil((Wc - B0) / PC) + 1, PD = Math.ceil((Dc - B0) / PC) + 1;
  const pieceOf = (ix, iz) => Math.floor((iz - B0) / PC + 1) * PW + Math.floor((ix - B0) / PC + 1);
  const pieces = new Map();                // piece → the group with its bits
  const rooms = new THREE.Group();         // (all of them; they never move, so three.js needn't go through a thousand of them every frame)
  rooms.updateMatrixWorld = () => {};
  group.add(rooms);
  const byPiece = () => { const m = new Map(); return { m, of: (p) => { let a = m.get(p); if (!a) m.set(p, a = []); return a; } }; };
  // one shape for the whole place (one set of points on the graphics chip), drawn a piece at a time: idx = byPiece() lists
  const cutUp = (attrs, idx, material) => {
    let n = 0;
    for (const a of idx.m.values()) n += a.length;
    const points = attrs.position.count, all = points < 65535 ? new Uint16Array(n) : new Uint32Array(n), index = new THREE.BufferAttribute(all, 1);
    const P = attrs.position.array, lo = new THREE.Vector3(), hi = new THREE.Vector3();
    let at0 = 0;
    for (const [p, a] of idx.m) {
      const g = new THREE.BufferGeometry();
      for (const k in attrs) g.setAttribute(k, attrs[k]);
      g.setIndex(index); g.setDrawRange(at0, a.length);
      lo.setScalar(Infinity); hi.setScalar(-Infinity);
      for (let i = 0; i < a.length; i++) {
        const v = a[i] * 3; all[at0 + i] = a[i];
        for (let c = 0; c < 3; c++) { const q = P[v + c], k = 'xyz'[c]; if (q < lo[k]) lo[k] = q; if (q > hi[k]) hi[k] = q; }
      }
      at0 += a.length;
      g.boundingBox = new THREE.Box3(lo.clone(), hi.clone());
      g.boundingSphere = g.boundingBox.getBoundingSphere(new THREE.Sphere());
      const m = new THREE.Mesh(g, material);
      m.matrixAutoUpdate = false;
      let box = pieces.get(p);
      if (!box) { pieces.set(p, box = new THREE.Group()); rooms.add(box); }
      box.add(m);
    }
  };
  const floats = (a, n) => new THREE.Float32BufferAttribute(a, n);
  const flat = (n, x, y, z) => { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = x; a[i * 3 + 1] = y; a[i * 3 + 2] = z; } return a; };

  // ---------- floor (carpet) and ceiling ----------
  const fPos = [], fUV = [], fCol = [], cPos = [], cUV = [], cCol = [];
  for (let iz = 0; iz < FD; iz++) for (let ix = 0; ix < FW; ix++) {
    const x = ix * CELL, z = iz * CELL, k = iz * FW + ix;
    const gr = grime(x, z);
    fx_ = x; fz_ = z;
    const fr = floorL[k * 3] + bounceT[k * 3] * 0.35, fg = floorL[k * 3 + 1] + bounceT[k * 3 + 1] * 0.35, fb = floorL[k * 3 + 2] + bounceT[k * 3 + 2] * 0.35;
    const worn = wear(x, z);
    fPos.push(x, 0, z); fUV.push(x / 2, z / 2); fCol.push(...finish(fr * worn, fg * worn, fb * worn, floorAO[k], gr));
    // the ceiling only gets bounced light (panels shine down), plus a glow right around each lit panel
    let glow = 0;
    for (const i of near(x, z)) {
      const L = lights[i];
      if (L.omni || L.I <= 0) continue;
      const dd = Math.hypot(Math.max(0, Math.abs(x - L.x) - 0.6), Math.max(0, Math.abs(z - L.z) - 0.3));
      if (dd < 1.4 && vis(x + 0.01, z + 0.01, L.x, L.z)) glow += (1 - dd / 1.4) ** 2 * 0.55 * L.I;
    }
    const lc = lookAt(x, z).light, gk = [lc[0] / LIGHT[0], lc[1] / LIGHT[1], lc[2] / LIGHT[2]];
    const cr = bounceT[k * 3] * 0.62 + glow * gk[0], cg = bounceT[k * 3 + 1] * 0.62 + glow * 0.97 * gk[1], cb = bounceT[k * 3 + 2] * 0.62 + glow * 0.88 * gk[2];
    cPos.push(x, H, z); cUV.push(x / 1.2, z / 1.2); cCol.push(...finish(cr, cg, cb, 0.55 + floorAO[k] * 0.45, gr));
  }
  const fIdx = byPiece(), cIdx = byPiece();
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) {
    if (isSolid(ix, iz)) continue;
    const a = iz * FW + ix, b = a + 1, c = a + FW, d = c + 1, p = pieceOf(ix, iz);
    cIdx.of(p).push(a, b, d, a, d, c);
    if (!isPit(ix, iz)) fIdx.of(p).push(a, c, d, a, d, b);
  }
  const mesh = (pos, uv, col, idx, material) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    if (idx) g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, material);
    group.add(m);
    return m;
  };
  const baked = (map) => addFlash(new THREE.MeshBasicMaterial({ map, vertexColors: true }));
  const surfMats = [];                     // (their materials: update() keeps them at their brightness)
  const floorMat = baked(carpetTexture(renderer));
  cutUp({ position: floats(fPos, 3), uv: floats(fUV, 2), color: floats(fCol, 3), normal: floats(flat(FW * FD, 0, 1, 0), 3) }, fIdx, floorMat);
  const ceilMat = baked(ceilingTexture(renderer));
  cutUp({ position: floats(cPos, 3), uv: floats(cUV, 2), color: floats(cCol, 3), normal: floats(flat(FW * FD, 0, -1, 0), 3) }, cIdx, ceilMat);
  surfMats.push(floorMat, ceilMat);

  // ---------- walls, pillars, the wall above doorways, skirting boards and outlets ----------
  // bottom of the wall in each cell: 0 for a wall, the doorway height for the wall above a doorway, none for open floor
  const bottom = new Float32Array(Wc * Dc).fill(Infinity);
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) {
    const i = iz * Wc + ix;
    if (solid[i]) bottom[i] = 0;
    else { const lin = world.cellSpans(ix, iz).find(sp => sp.m === 'wallpaper' && sp.y0 > 1.5 && sp.y0 < H - 0.1); if (lin) bottom[i] = lin.y0; }
  }
  const bot = (ix, iz) => (ix < 0 || iz < 0 || ix >= Wc || iz >= Dc ? 0 : bottom[iz * Wc + ix]);
  const BASE_ROWS = [0, 0.11, 0.35, 0.8, 1.4, 2.0, 2.45, 2.72, H];
  const wPos = [], wUV = [], wCol = [], wNor = [], wIdx = byPiece(), bPos = [], bCol = [], bNor = [], bIdx = byPiece();
  const outlets = [];                     // [x, y, z, nx, nz, colour]
  const RO = rng(plan.seed * 17 + 9);
  const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  // the light on a wall at (px, pz), at each height in rows: out = [r, g, b] a row
  const wallColumn = (px, pz, nx, nz, rows, corner, gr, out) => {
    const n = rows.length;
    for (let k = 0; k < n; k++) ys[k] = Math.max(0.05, Math.min(H - 0.05, rows[k]));
    direct(px, pz, nx, 0, nz, n);
    const dk = darkK(px, pz), b0 = bounceAt(px, pz, 0), b1 = bounceAt(px, pz, 1), b2 = bounceAt(px, pz, 2);
    for (let k = 0; k < n; k++) {
      const y = rows[k], bk2 = 0.3 * (1 - y / H * 0.4), up = 0.12 * (y / H);
      const ao = corner * (y < 0.3 ? 0.72 + y : 1) * (y > H - 0.3 ? 0.8 + (H - y) * 0.6 : 1);
      const m = Math.min(1, ao) * gr * EXPO * dk;
      out[k * 3] = Math.min(1.6, (sum[k * 3] + b0 * (bk2 + up) + AMB) * m);
      out[k * 3 + 1] = Math.min(1.6, (sum[k * 3 + 1] + b1 * (bk2 + up) + AMB) * m);
      out[k * 3 + 2] = Math.min(1.6, (sum[k * 3 + 2] + b2 * (bk2 + up) + AMB * 0.8) * m);
    }
    return out;
  };
  const endA = new Float64Array(48), endB = new Float64Array(48);
  // a skirting board's flat piece: four corners, each with its colour, facing n
  const board = (list, A, B, C, Dv, ca, cb, cc, cd, nx, ny, nz) => {
    const v = bPos.length / 3;
    bPos.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2], Dv[0], Dv[1], Dv[2]);
    bCol.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2], cc[0], cc[1], cc[2], cd[0], cd[1], cd[2]);
    for (let i = 0; i < 4; i++) bNor.push(nx, ny, nz);
    list.push(v, v + 1, v + 2, v, v + 2, v + 3);
  };
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) {
    const bc = bottom[iz * Wc + ix];
    if (bc === Infinity) continue;
    const x0 = ix * CELL, z0 = iz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    // the underside of the wall above a doorway
    if (bc > 0) {
      const k = Math.min(FD - 1, iz) * FW + Math.min(FW - 1, ix);
      fx_ = x0; fz_ = z0;
      const c = finish(bounce[k * 3] * 0.5, bounce[k * 3 + 1] * 0.48, bounce[k * 3 + 2] * 0.4, 0.8, 1);
      const v = wPos.length / 3;
      wPos.push(x0, bc, z0, x1, bc, z0, x1, bc, z1, x0, bc, z1); wUV.push(x0, z0, x1, z0, x1, z1, x0, z1);
      for (let i = 0; i < 4; i++) { wCol.push(c[0], c[1], c[2]); wNor.push(0, -1, 0); }
      wIdx.of(pieceOf(ix, iz)).push(v, v + 1, v + 2, v, v + 2, v + 3);
    }
    for (const [nx, nz] of SIDES) {
      const ox = ix + nx, oz = iz + nz;
      const bn = bot(ox, oz);
      if (bn <= bc) continue;                         // the neighbour covers this face
      const top = Math.min(H, bn);
      // the face between this cell and its neighbour, as two ends a → b (seen from the neighbour's side, left to right)
      const ends = nx === 1 ? [[x1, z1], [x1, z0]] : nx === -1 ? [[x0, z0], [x0, z1]] : nz === 1 ? [[x0, z1], [x1, z1]] : [[x1, z0], [x0, z0]];
      const rows = [bc, ...BASE_ROWS.filter(y => y > bc + 0.01 && y < top - 0.01), top];
      const gr0 = grime(ends[0][0], ends[0][1]), gr1 = grime(ends[1][0], ends[1][1]);
      for (let e = 0; e < 2; e++) {
        // light along this end of the face, bottom to top; the sample point sits just off the wall
        const ex = ends[e][0], ez = ends[e][1];
        const px = ex + nx * 0.06 - (nx ? 0 : Math.sign(ex - (x0 + x1) / 2) * 0.04), pz = ez + nz * 0.06 - (nz ? 0 : Math.sign(ez - (z0 + z1) / 2) * 0.04);
        // an inside corner next to this end darkens it
        const sx = nz !== 0 ? Math.sign(ex - (x0 + x1) / 2) : 0, sz = nx !== 0 ? Math.sign(ez - (z0 + z1) / 2) : 0;
        const corner = bot(ox + sx, oz + sz) === 0 ? 0.78 : 1;
        wallColumn(px, pz, nx, nz, rows, corner, e ? gr1 : gr0, e ? endB : endA);
      }
      const ua = nx ? ends[0][1] : ends[0][0], ub = nx ? ends[1][1] : ends[1][0];
      const flip = nx === -1 || nz === 1 ? 1 : -1;      // keep the paper running the same way on every wall
      // two points a row (left, right), shared by the strips above and below it
      const piece = pieceOf(ox, oz), wl = wIdx.of(piece), v0 = wPos.length / 3;
      for (let r = 0; r < rows.length; r++) {
        const y = rows[r], c = r * 3, v = v0 + r * 2;
        wPos.push(ends[0][0], y, ends[0][1], ends[1][0], y, ends[1][1]);
        wUV.push(ua * flip, y, ub * flip, y);
        wCol.push(endA[c], endA[c + 1], endA[c + 2], endB[c], endB[c + 1], endB[c + 2]);
        wNor.push(nx, 0, nz, nx, 0, nz);
        if (r) wl.push(v - 2, v - 1, v + 1, v - 2, v + 1, v);
      }
      if (bc > 0) continue;
      // skirting board along the foot of the wall. At the outside corner of a wall end or pillar the board on the
      // face pointing along x runs on past the corner and gets an end, so the two boards meet with no gap.
      const o = 0.02, hgt = 0.1;
      const ca = [endA[3], endA[4], endA[5]], cb = [endB[3], endB[4], endB[5]], bl = bIdx.of(piece);
      const A = [...ends[0]], B = [...ends[1]];
      const tx = Math.sign(B[0] - A[0]), tz = Math.sign(B[1] - A[1]);
      const caps = [];
      if (nx !== 0) {
        if (bot(ix - tx, iz - tz) !== 0) { A[0] -= tx * o; A[1] -= tz * o; caps.push([A, -tx, -tz]); }
        if (bot(ix + tx, iz + tz) !== 0) { B[0] += tx * o; B[1] += tz * o; caps.push([B, tx, tz]); }
      }
      const Af = [A[0] + nx * o, A[1] + nz * o], Bf = [B[0] + nx * o, B[1] + nz * o];
      board(bl, [Af[0], 0, Af[1]], [Bf[0], 0, Bf[1]], [Bf[0], hgt, Bf[1]], [Af[0], hgt, Af[1]], ca, cb, cb, ca, nx, 0, nz);
      const ta = ca.map(v => v * 0.95), tb = cb.map(v => v * 0.95);
      board(bl, [Af[0], hgt, Af[1]], [Bf[0], hgt, Bf[1]], [B[0], hgt, B[1]], [A[0], hgt, A[1]], ta, tb, tb, ta, 0, 1, 0);
      for (const [E, ex, ez] of caps) {
        const F = [E[0] + nx * o, E[1] + nz * o], c = E === A ? ca : cb;
        board(bl, [E[0], 0, E[1]], [F[0], 0, F[1]], [F[0], hgt, F[1]], [E[0], hgt, E[1]], c, c, c, c, ex, 0, ez);
      }
      // now and then a power outlet just above the skirting (not on pillars, not next to a hole)
      if (kind[iz * Wc + ix] === 1 && bn === Infinity && !isPit(ox, oz) && RO() < 0.012) {
        const cx = (ends[0][0] + ends[1][0]) / 2, cz = (ends[0][1] + ends[1][1]) / 2;
        if (!outlets.some(q => Math.hypot(q[0] - cx, q[2] - cz) < 6)) outlets.push([cx + nx * 0.004, 0.32, cz + nz * 0.004, nx, nz, [endA[6], endA[7], endA[8]]]);
      }
    }
  }
  const wallTex = wallpaperTexture(renderer);
  let skirtMat = null;
  const wallMat = baked(wallTex);
  cutUp({ position: floats(wPos, 3), uv: floats(wUV, 2), color: floats(wCol, 3), normal: floats(wNor, 3) }, wIdx, wallMat);
  wallMat.userData.base = 0.95;            // the wallpaper a touch darker (owner's request)
  surfMats.push(wallMat);
  if (bPos.length) {
    skirtMat = addFlash(new THREE.MeshBasicMaterial({ color: '#b9ae84', vertexColors: true, side: THREE.DoubleSide }));
    cutUp({ position: floats(bPos, 3), color: floats(bCol, 3), normal: floats(bNor, 3) }, bIdx, skirtMat);
    surfMats.push(skirtMat);
  }

  // ---------- doors ----------
  // light at a spot on a wall (for things fixed to walls: they use the same baked light)
  const spotLight = (x, y, z, nx, nz) => { const c = wallColumn(x + nx * 0.06, z + nz * 0.06, nx, nz, [y], 1, 1, endA); return new THREE.Color(c[0], c[1], c[2]); };
  const frameM = addFlash(new THREE.MeshBasicMaterial({ color: '#cfc6a2' }));
  const doorTex = doorTexture(renderer);
  const steelTex = steelTexture(renderer), stripeTex = stripeTexture(renderer);
  let into = group;                        // (what box() and the leaves are put in: each door's own group)
  const box = (w, h, d, m, x, y, z, ry = 0, tint = null) => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), tint ? addFlash(m.clone()) : m);
    if (tint) o.material.color.multiply(tint);
    o.position.set(x, y, z); o.rotation.y = ry; into.add(o); return o;
  };
  // Every door (world.doors) swings on a hinge: doorways have double doors, doors to nowhere a single one.
  // A leaf's local x runs from its hinge to its free edge; its angle turns it about the hinge.
  const leaves = [];                       // per door: [{ pivot, shut, open: [angle when swung to + side, to - side], now, to }]
  const dirAngle = (dx, dz) => Math.atan2(-dz, dx);       // the y rotation that points local +x along (dx, dz)
  const brickTex = bricksTexture(renderer);
  const doorGroups = [];
  world.doors.forEach((d, i) => {
    const list = [];
    into = doorGroups[i] = new THREE.Group();
    group.add(into);
    if (d.kind === 'way') {
      const v = d.v, g0 = v ? d.z0 : d.x0, g1 = v ? d.z1 : d.x1, wl = v ? d.cx : d.cz, mid = (g0 + g1) / 2;
      const DH = BR.door, depth = CELL + 0.06;
      const tint = spotLight(v ? wl + 0.3 : mid, 1.2, v ? mid : wl + 0.3, v ? 1 : 0, v ? 0 : 1);
      const at3 = (u, y, w) => (v ? [w, y, u] : [u, y, w]);
      // a painted frame round the gap: it covers the cut edges of the wall (sticking 5 cm into the gap, so the
      // wall's own faces never show through it) and stands 3 cm proud of both wall faces
      const IN = 0.05;
      for (const [u, s] of [[g0, 1], [g1, -1]]) { const p = at3(u + s * (IN - 0.04), DH / 2, wl); box(v ? depth : 0.08, DH, v ? 0.08 : depth, frameM, p[0], p[1], p[2], 0, tint); }
      { const p = at3(mid, DH - IN + 0.04, wl); box(v ? depth : g1 - g0 + 0.16, 0.08, v ? g1 - g0 + 0.16 : depth, frameM, p[0], p[1], p[2], 0, tint); }
      // double doors, hinged just inside the frame on both sides of the gap: opened, a leaf lies along the
      // frame (never through it)
      const gapH = DH - IN, inset = IN + 0.028, dw = (g1 - g0) / 2 - inset - 0.012, lh = gapH - 0.03;
      for (const [hinge, toward] of [[g0 + inset, 1], [g1 - inset, -1]]) {
        const pivot = new THREE.Group();
        const p = at3(hinge, 0, wl);
        pivot.position.set(p[0], 0, p[2]);
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(dw, lh, 0.045), addFlash(new THREE.MeshBasicMaterial({ map: d.lock === 'heavy' ? steelTex : d.lock === 'twin' ? stripeTex : doorTex })));
        leaf.material.color.copy(tint);
        if (d.lock) leaf.material.color.multiply(LOCK_TINT[d.lock]);      // the team doors: red / heavy steel / striped yellow
        leaf.position.set(dw / 2, 0.012 + lh / 2, 0);
        pivot.add(leaf);
        if (d.lock === 'red') {
          // a brass lock plate with a keyhole, on both faces, by the edge where the leaves meet
          const brass = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.78, 0.6, 0.24).multiply(tint) })), hole = new THREE.MeshBasicMaterial({ color: 0x050505 });
          for (const sgn of [-1, 1]) {
            const pl = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.2, 0.012), brass); pl.position.set(dw - 0.08, 1.05, sgn * 0.028); pivot.add(pl);
            const kh = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.05, 0.004), hole); kh.position.set(dw - 0.08, 1.03, sgn * 0.036); pivot.add(kh);
          }
        }
        into.add(pivot);
        const shut = v ? dirAngle(0, toward) : dirAngle(toward, 0);
        // open: turned a quarter, so the free edge points into one room or the other
        const nx = v ? 1 : 0, nz = v ? 0 : 1;
        pivot.rotation.order = 'YXZ';          // (so it can also tip over about its bottom edge: kicked, knocked down)
        list.push({ pivot, shut, open: [dirAngle(nx, nz), dirAngle(-nx, -nz)], v });
      }
    } else {
      const nx = d.nx, nz = d.nz, px = d.cx, pz = d.cz;
      const tint = spotLight(px, 1.1, pz, nx, nz);
      const ry = Math.atan2(nx, nz);
      // the bricked-up hole you find behind it, then the frame and the door itself
      const back = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 2.04), addFlash(new THREE.MeshBasicMaterial({ map: brickTex })));
      back.material.color.copy(tint).multiplyScalar(0.8);
      back.position.set(px + nx * 0.004, 1.02, pz + nz * 0.004); back.rotation.y = ry; into.add(back);
      for (const s of [-1, 1]) box(0.07, 2.12, 0.06, frameM, px + nx * 0.03 + (d.v ? 0 : s * 0.5), 1.06, pz + nz * 0.03 + (d.v ? s * 0.5 : 0), ry, tint);
      box(1.07, 0.07, 0.06, frameM, px + nx * 0.03, 2.12, pz + nz * 0.03, ry, tint);
      // hinge on the left edge (seen from the room), the door lying flat over the bricks when shut
      const tx = d.v ? 0 : 1, tz = d.v ? 1 : 0;              // along the wall
      const sgn = d.v ? -nx : nz;                              // which way along the wall is "left" from the room
      const hx = px + nx * 0.025 - tx * 0.46 * sgn, hz = pz + nz * 0.025 - tz * 0.46 * sgn;
      const pivot = new THREE.Group();
      pivot.position.set(hx, 0, hz);
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.92, 2.05, 0.04), addFlash(new THREE.MeshBasicMaterial({ map: doorTex })));
      leaf.material.color.copy(tint);
      leaf.position.set(0.46, 1.025, 0);
      pivot.add(leaf);
      into.add(pivot);
      const shut = dirAngle(tx * sgn, tz * sgn);
      // swings 100° out into the room: try both ways, keep the one whose free edge ends up in front of the wall
      const out = [shut + 1.75, shut - 1.75].find(a => Math.cos(a) * nx + -Math.sin(a) * nz > 0);
      list.push({ pivot, shut, open: [out, null] });
    }
    for (const L of list) { L.now = L.to = d.open ? L.open[0] : L.shut; L.pivot.rotation.y = L.now; }
    leaves[i] = list;
  });
  into = group;
  // open / shut a door (swing: +1 opens towards +x / +z, −1 the other way); instant: no animation (joining a game)
  const turnTo = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d; };
  // which way a leaf tips (+1/-1 about its bottom edge) to fall towards the side `swing` points at
  const tipSign = (L, swing) => {
    const fx = L.v ? (swing >= 0 ? 1 : -1) : 0, fz = L.v ? 0 : (swing >= 0 ? 1 : -1);
    return Math.sign(Math.sin(L.now) * fx + Math.cos(L.now) * fz) || 1;
  };
  // broken: kicked in by the monster, both leaves torn off their hinges and flat on the floor (for good)
  group.userData.setDoor = (i, open, swing = 1, instant = false, broken = false) => {
    for (const L of leaves[i] || []) {
      if (broken) {
        if (L.broken) continue;
        L.broken = true;
        L.now = L.to = L.shut + (Math.random() - 0.5) * 0.25;
        L.pivot.rotation.y = L.now;
        L.pivot.position.y = 0.025;
        L.tip = tipSign(L, swing);
        L.fall = instant ? 1 : 0;
        L.pivot.rotation.x = L.tip * (Math.PI / 2 - 0.03) * L.fall;
        continue;
      }
      if (L.broken) continue;
      const target = !open ? L.shut : (L.open[1] == null || swing >= 0 ? L.open[0] : L.open[1]);
      L.to = turnTo(L.now, target);
      if (instant) { L.now = L.to; L.pivot.rotation.y = L.now; }
    }
  };
  // a kick: the shut leaves jump in their frame
  group.userData.kickDoor = (i, swing = 1) => {
    for (const L of leaves[i] || []) if (!L.broken) { L.jolt = 1; L.joltSign = tipSign(L, swing); }
  };
  const animateDoors = (dt) => {
    for (const list of leaves) for (const L of list || []) {
      if (L.broken) {
        // falling flat, faster and faster
        if (L.fall < 1) { L.fall = Math.min(1, L.fall + dt / 0.4); L.pivot.rotation.x = L.tip * (Math.PI / 2 - 0.03) * L.fall * L.fall; }
        continue;
      }
      if (L.jolt > 0) { L.jolt = Math.max(0, L.jolt - dt * 5); L.pivot.rotation.x = L.joltSign * 0.08 * Math.sin(L.jolt * Math.PI); }
      if (L.now === L.to) continue;
      const step = dt * 5.5, d = L.to - L.now;
      L.now = Math.abs(d) <= step ? L.to : L.now + Math.sign(d) * step;
      L.pivot.rotation.y = L.now;
    }
  };

  // ---------- power outlets ----------
  if (outlets.length) {
    const geo = new THREE.PlaneGeometry(0.09, 0.145);
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: outletTexture(renderer) }), outlets.length);
    const q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
    outlets.forEach(([x, y, z, nx, nz, c], i) => {
      e.set(0, Math.atan2(nx, nz), 0); q.setFromEuler(e);
      inst.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, one));
      inst.setColorAt(i, new THREE.Color(Math.min(1.2, c[0] * 1.1), Math.min(1.2, c[1] * 1.1), Math.min(1.2, c[2] * 1.1)));
    });
    group.add(inst);
  }

  // ---------- pitfalls: a dark shaft going down ----------
  const pPos = [], pCol = [];
  let pitMesh = null, arrowMesh = null;
  const DEEP = 9;
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) {
    if (!isPit(ix, iz)) continue;
    for (const [nx, nz] of SIDES) {
      if (isPit(ix + nx, iz + nz)) continue;
      const x0 = ix * CELL, z0 = iz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
      // the shaft wall on the far side of this edge, facing into the hole
      const ends = nx === 1 ? [[x1, z0], [x1, z1]] : nx === -1 ? [[x0, z1], [x0, z0]] : nz === 1 ? [[x1, z1], [x0, z1]] : [[x0, z0], [x1, z0]];
      const k = (Math.round(ends[0][1] / CELL)) * FW + Math.round(ends[0][0] / CELL);
      const top = Math.min(0.5, (floorL[k * 3] + 0.05) * 0.45) * darkK(ends[0][0], ends[0][1]);
      // the cut edge of the floor (carpet and concrete), then rough sides fading quickly into black
      const rows = [0, -0.04, -0.16, -0.6, -1.5, -DEEP];
      const lit = y => y > -0.04 ? top * 1.1 : y > -0.16 ? top * 0.75 : top * 0.4 * Math.exp((y + 0.16) * 2.6);
      for (let r = 0; r < rows.length - 1; r++) {
        const ya = rows[r], yb = rows[r + 1], ca = lit(ya), cb = lit(yb);
        const A = [ends[0][0], ya, ends[0][1]], B = [ends[1][0], ya, ends[1][1]], C = [ends[1][0], yb, ends[1][1]], Dv = [ends[0][0], yb, ends[0][1]];
        for (const [p, c] of [[A, ca], [C, cb], [B, ca], [A, ca], [Dv, cb], [C, cb]]) { pPos.push(...p); pCol.push(c, c * 0.92, c * 0.7); }
      }
    }
    // the bottom: nothing but black
    const x0 = ix * CELL, z0 = iz * CELL, x1 = x0 + CELL, z1 = z0 + CELL;
    for (const p of [[x0, -DEEP, z0], [x0, -DEEP, z1], [x1, -DEEP, z1], [x0, -DEEP, z0], [x1, -DEEP, z1], [x1, -DEEP, z0]]) { pPos.push(...p); pCol.push(0, 0, 0); }
  }
  if (pPos.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pPos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(pCol, 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: '#7a6a45', vertexColors: true, side: THREE.DoubleSide, fog: false }));
    surfMats.push(m.material); group.add(m);
    pitMesh = m;
  }

  // ---------- the fluorescent panels ----------
  const pTex = panelTexture(renderer);
  const panelGeo = new THREE.PlaneGeometry(1.2, 0.6);
  panelGeo.rotateX(Math.PI / 2);          // facing down
  const states = ['on', 'flicker', 'dead'];
  const panelMats = {
    on: addDark(new THREE.MeshBasicMaterial({ map: pTex, color: new THREE.Color(1.6, 1.55, 1.38) })),
    flicker: addDark(new THREE.MeshBasicMaterial({ map: pTex, color: new THREE.Color(1.4, 1.36, 1.2) })),
    // a panel that is OFF: a grey diffuser that only shows as much as the light that falls on it (so in a dark area
    // it is as dark as the ceiling round it, not a pale glowing rectangle: owner's request) and in a flashlight beam
    dead: addFlash(new THREE.MeshBasicMaterial({ map: pTex, color: new THREE.Color(0.5, 0.49, 0.45) })),
  };
  const m4 = new THREE.Matrix4();
  for (const st of states) {
    const list = lights.filter(L => !L.omni && L.state === st);
    if (!list.length) continue;
    const inst = new THREE.InstancedMesh(panelGeo, panelMats[st], list.length);
    list.forEach((L, i) => { m4.makeTranslation(L.x, H - 0.006, L.z); inst.setMatrixAt(i, m4); });
    if (st !== 'dead') {
      // each section's own light colour
      const col = new THREE.Color();
      list.forEach((L, i) => inst.setColorAt(i, col.setRGB(L.col[0] / LIGHT[0], L.col[1] / LIGHT[1], L.col[2] / LIGHT[2])));
      inst.instanceColor.needsUpdate = true;
    }
    if (st === 'dead') {
      // each one tinted by the baked light where it hangs (the same sum as lightAt, further down)
      const col = new THREE.Color();
      list.forEach((L, i) => {
        const ix = Math.max(0, Math.min(FW - 1, Math.round(L.x / CELL))), iz = Math.max(0, Math.min(FD - 1, Math.round(L.z / CELL))), k = iz * FW + ix;
        const a = Math.min(1, (floorL[k * 3] + bounce[k * 3] * 0.35 + AMB) * EXPO * 0.8) * darkK(L.x, L.z);
        inst.setColorAt(i, col.setRGB(a, a * 0.97, a * 0.9));
      });
      inst.instanceColor.needsUpdate = true;
    }
    group.add(inst);
  }

  // ---------- the team shortcuts: the red key on its high shelf, and the two switches ----------
  if (plan.key) {
    const f = wallFace(plan.key.x, plan.key.z, plan.key.wx, plan.key.wz), ry = Math.atan2(f.nx, f.nz);
    const tint = spotLight(f.x, 2.4, f.z, f.nx, f.nz);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.04, 0.22), addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.42, 0.3, 0.18).multiply(tint) })));
    shelf.position.set(f.x + f.nx * 0.11, 2.42, f.z + f.nz * 0.11); shelf.rotation.y = ry; group.add(shelf);
    for (const s of [-0.18, 0.18]) {        // two little brackets under it
      const br = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.16), shelf.material);
      br.position.set(f.x + f.nx * 0.09 + f.nz * s, 2.35, f.z + f.nz * 0.09 - f.nx * s); br.rotation.y = ry; group.add(br);
    }
    // the key: a big brass key hanging from a nail just above the shelf (you can see it from the floor, not reach it;
    // it was red: the owner asked for a normal colour)
    const key = new THREE.Group(), keyM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 0.72, 0.26) });
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 6, 16), keyM); key.add(bow);
    const bit = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.14, 0.018), keyM); bit.position.y = -0.11; key.add(bit);
    for (const [y, w] of [[-0.15, 0.04], [-0.17, 0.03]]) { const t = new THREE.Mesh(new THREE.BoxGeometry(w, 0.014, 0.018), keyM); t.position.set(w / 2, y, 0); key.add(t); }
    key.position.set(f.x + f.nx * 0.05, 2.7, f.z + f.nz * 0.05); key.rotation.y = ry; key.rotation.z = 0.12;
    group.add(key);
    group.userData.setKey = (on) => { key.visible = on; };
  }
  if ((plan.switches || []).length) {
    const lamps = [];
    plan.switches.forEach((s) => {
      const f = wallFace(s.x, s.z, s.wx, s.wz), ry = Math.atan2(f.nx, f.nz), tint = spotLight(f.x, 1.3, f.z, f.nx, f.nz);
      const boxM = addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.85, 0.72, 0.2).multiply(tint) }));
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.38, 0.06), boxM);
      plate.position.set(f.x + f.nx * 0.03, 1.3, f.z + f.nz * 0.03); plate.rotation.y = ry; group.add(plate);
      const lever = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.16, 0.05), addFlash(new THREE.MeshBasicMaterial({ color: new THREE.Color(0.15, 0.15, 0.17) })));
      lever.position.set(f.x + f.nx * 0.08, 1.28, f.z + f.nz * 0.08); lever.rotation.y = ry; lever.rotation.x = 0.35; group.add(lever);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.45, 0.08, 0.06) }));
      lamp.position.set(f.x + f.nx * 0.065, 1.44, f.z + f.nz * 0.065); group.add(lamp);
      lamps.push({ lamp, lever, until: 0 });
    });
    // pressed: its lamp goes green for 2 s and the lever drops (both at once opens the yellow door)
    group.userData.setSwitch = (i, now) => { const l = lamps[i]; if (l) l.until = now + 2; };
    group.userData.switchTick = (now) => {
      for (const l of lamps) { const on = now < l.until; l.lamp.material.color.setRGB(on ? 0.25 : 0.45, on ? 1.6 : 0.08, on ? 0.35 : 0.06); l.lever.rotation.x = on ? -0.35 : 0.35; }
    };
  }

  // ---------- the exit door ----------
  if (door) {
    const dg = new THREE.Group();
    dg.position.set(door.x, 0, door.z);
    dg.rotation.y = Math.atan2(door.nx, door.nz);      // local +z points into the maze
    const frameM = new THREE.MeshStandardMaterial({ color: '#4a3b26', roughness: 0.7 });
    const add = (geo, m, x, y, z) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); dg.add(o); return o; };
    add(new THREE.BoxGeometry(0.12, 2.25, 0.16), frameM, -0.66, 1.125, 0.05);
    add(new THREE.BoxGeometry(0.12, 2.25, 0.16), frameM, 0.66, 1.125, 0.05);
    add(new THREE.BoxGeometry(1.44, 0.12, 0.16), frameM, 0, 2.25, 0.05);
    // a bright white nothing beyond the open door
    add(new THREE.PlaneGeometry(1.2, 2.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.3, 2.15) }), 0, 1.1, 0.002);
    // the door itself, swung open into the maze
    const leaf = add(new THREE.BoxGeometry(1.15, 2.15, 0.05), new THREE.MeshStandardMaterial({ color: '#8a7350', roughness: 0.6 }), 0, 1.08, 0);
    leaf.geometry.translate(0.575, 0, 0);
    leaf.position.set(-0.6, 1.08, 0.04);
    leaf.rotation.y = -1.9;
    add(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshStandardMaterial({ color: '#c9b37a', metalness: 0.8, roughness: 0.3 }), 0, 0, 0).visible = false;
    const sign = add(new THREE.PlaneGeometry(0.62, 0.23), new THREE.MeshBasicMaterial({ map: exitTexture(renderer), color: new THREE.Color(1.5, 1.5, 1.5) }), 0, 2.55, 0.02);
    void sign;
    group.add(dg);
  }

  // ---------- big black arrows sprayed on the walls, pointing the rough compass direction of the exit ----------
  if ((plan.arrows || []).length) {
    const aPos = [], aUV = [];
    for (const a of plan.arrows) {
      // the face of the wall on side (wx, wz) of room (x, z), and its normal (into the room)
      const nx = -a.wx, nz = -a.wz;
      let fx = at(a.x) + 2.25, fz = at(a.z) + 2.25;
      if (a.wx < 0) fx = a.x === 0 ? at(0) : at(a.x) + 0.5;
      if (a.wx > 0) fx = at(a.x + 1);
      if (a.wz < 0) fz = a.z === 0 ? at(0) : at(a.z) + 0.5;
      if (a.wz > 0) fz = at(a.z + 1);
      const cx = fx + nx * 0.012, cz = fz + nz * 0.012, cy = 1.5;
      // across the wall, turned so the tip points the way to go; a little crooked, like it was done by hand
      let ux = nz, uz = -nx;
      if (ux * a.dx + uz * a.dz < 0) { ux = -ux; uz = -uz; }
      const hw = 1.62 * a.s, hh = 0.81 * a.s, ct = Math.cos(a.tilt), st = Math.sin(a.tilt);      // about 3.3 m long: twice as big (owner), as long as a wall
      const U = [ux * ct, st, uz * ct], V = [-ux * st, ct, -uz * st];
      const P = (su, sv) => [cx + U[0] * hw * su + V[0] * hh * sv, cy + U[1] * hw * su + V[1] * hh * sv, cz + U[2] * hw * su + V[2] * hh * sv];
      for (const [su, sv] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { aPos.push(...P(su, sv)); aUV.push((su + 1) / 2, (sv + 1) / 2); }
    }
    const ag = new THREE.BufferGeometry();
    ag.setAttribute('position', new THREE.Float32BufferAttribute(aPos, 3));
    ag.setAttribute('uv', new THREE.Float32BufferAttribute(aUV, 2));
    const am = new THREE.MeshBasicMaterial({ map: arrowTexture(renderer), color: '#0d0b07', transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
    const arrows = new THREE.Mesh(ag, am);
    arrows.renderOrder = 1;
    group.add(arrows);
    arrowMesh = arrows;
  }

  // ---------- holes in the ceiling: a missing tile, or one pushed aside (something up there) ----------
  const voidM = new THREE.MeshBasicMaterial({ color: '#000000', fog: false, side: THREE.DoubleSide });
  for (const h of plan.holes || []) {
    const S = h.size;
    // (owner: it must look like a tile that has just shifted, nothing obvious.) The ceiling itself has no hole, so all of
    // this hangs a few mm below it: a thin dark gap on one side, and the tile, slid that far over its neighbour.
    const r = Math.abs((Math.sin(h.x * 12.9898 + h.z * 78.233) * 43758.5453) % 1);
    const dir = h.dir == null ? Math.floor(r * 4) : h.dir, ux = [1, 0, -1, 0][dir], uz = [0, 1, 0, -1][dir];
    const slide = S * (0.14 + r * 0.1);                  // 8–14 cm of gap on a 0.6 m tile
    // the gap where the tile used to be
    const gw = ux ? slide : S - 0.01, gd = uz ? slide : S - 0.01;
    const gap = new THREE.Mesh(new THREE.PlaneGeometry(gw, gd), voidM);
    gap.rotation.x = Math.PI / 2;
    gap.position.set(h.x - ux * (S - slide) / 2, H - 0.004, h.z - uz * (S - slide) / 2);
    group.add(gap);
    // the tile: the ceiling's own material and baked light (a shade darker: it sits a little out of line), its texture
    // moving with it, and a thin edge showing over the gap
    const cx = Math.min(FW - 1, Math.max(0, Math.round(h.x / CELL))), cz = Math.min(FD - 1, Math.max(0, Math.round(h.z / CELL)));
    const ck = (cz * FW + cx) * 3, shade = 0.9;
    const tc = [cCol[ck] * shade, cCol[ck + 1] * shade, cCol[ck + 2] * shade];
    const tpos = [], tuv = [], tcol = [], half = (S - 0.02) / 2, ox = ux * slide, oz = uz * slide;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = h.x + sx * half, z = h.z + sz * half;
      tpos.push(x + ox, H - 0.012, z + oz); tuv.push(x / 1.2, z / 1.2); tcol.push(...tc);
    }
    const tile = mesh(tpos, tuv, tcol, [0, 1, 2, 0, 2, 3], ceilMat);     // (wound like the ceiling: seen from below)
    group.add(tile);
    const edgeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(tc[0] * 0.5, tc[1] * 0.5, tc[2] * 0.5), side: THREE.DoubleSide });
    // the tile's edge facing the gap (where it slid from): a 12 mm sliver of its thickness
    const edge = new THREE.Mesh(new THREE.PlaneGeometry(S - 0.02, 0.012), edgeM);
    edge.position.set(h.x + ox - ux * half, H - 0.006, h.z + oz - uz * half);
    if (ux) edge.rotation.y = Math.PI / 2;
    group.add(edge);
  }

  // how much light falls on a spot (0 dark … ~1.3 under a panel): for dimming the people and the monster in dark areas
  group.userData.lightAt = (x, z) => {
    const ix = Math.max(0, Math.min(FW - 1, Math.round(x / CELL))), iz = Math.max(0, Math.min(FD - 1, Math.round(z / CELL)));
    const k = iz * FW + ix;
    return (floorL[k * 3] + bounce[k * 3] * 0.35 + AMB) * EXPO * darkK(x, z);
  };

  // lights for players and the monster (the walls are baked and don't need them)
  const hemi = new THREE.HemisphereLight('#fff1c4', '#6b5a2a', 1.6);
  group.add(hemi);
  const top = new THREE.DirectionalLight('#fff4d8', 0.9);
  top.position.set(0.3, 1, 0.2);
  group.add(top);
  group.userData.dimPeople = (k) => { hemi.intensity = 1.6 * k; top.intensity = 0.9 * k; };

  // ---------- sparks from flickering panels ----------
  const SPARKS = 160;
  const sGeo = new THREE.BufferGeometry();
  const sPos = new Float32Array(SPARKS * 3), sVel = new Float32Array(SPARKS * 3), sLife = new Float32Array(SPARKS);
  sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  // round, hot sparks (a soft dot drawn on a tiny canvas)
  const [dotC, dotX] = canvas(32);
  const dg = dotX.createRadialGradient(16, 16, 0, 16, 16, 16);
  dg.addColorStop(0, 'rgba(255,255,255,1)'); dg.addColorStop(0.35, 'rgba(255,220,140,0.9)'); dg.addColorStop(1, 'rgba(255,140,40,0)');
  dotX.fillStyle = dg; dotX.fillRect(0, 0, 32, 32);
  const sparks = new THREE.Points(sGeo, new THREE.PointsMaterial({ map: new THREE.CanvasTexture(dotC), color: new THREE.Color(2.4, 1.9, 1.1), size: 0.045, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
  sparks.frustumCulled = false;
  group.add(sparks);
  let sNext = 0;
  const emit = (x, y, z, n) => {
    for (let i = 0; i < n; i++) {
      const j = sNext++ % SPARKS;
      sPos[j * 3] = x + (Math.random() - 0.5) * 1.0; sPos[j * 3 + 1] = y; sPos[j * 3 + 2] = z + (Math.random() - 0.5) * 0.5;
      sVel[j * 3] = (Math.random() - 0.5) * 2.2; sVel[j * 3 + 1] = -Math.random() * 1.2; sVel[j * 3 + 2] = (Math.random() - 0.5) * 2.2;
      sLife[j] = 0.5 + Math.random() * 0.7;
    }
  };
  const flickLights = lights.filter(L => L.state === 'flicker');
  group.userData.onSpark = null;           // game code: play the zap sound
  let burst = null;                        // a hallucinated burst: every light near (x, z) goes mad for a moment
  group.userData.flickerBurst = (x, z, secs = 1.4) => { burst = { x, z, until: t + secs }; };

  // ---------- show only what can be seen (seeCells) ----------
  // things that stand somewhere (doors, the key and its shelf, levers, the exit, shifted ceiling tiles): each with the cells it covers
  const things = [], whole = new Set([rooms, ...doorGroups]);
  const cells = (x0, z0, x1, z1) => [Math.max(0, Math.floor(x0 / CELL)), Math.max(0, Math.floor(z0 / CELL)), Math.min(Wc - 1, Math.floor(x1 / CELL)), Math.min(Dc - 1, Math.floor(z1 / CELL))];
  group.updateMatrixWorld(true);
  world.doors.forEach((d, i) => {
    // (a leaf swings out up to 0.8 m; kicked in, it lies 2.2 m into the room)
    const x0 = d.v ? d.cx : d.x0, x1 = d.v ? d.cx : d.x1, z0 = d.v ? d.z0 : d.cz, z1 = d.v ? d.z1 : d.cz, r = (m) => cells(x0 - m, z0 - m, x1 + m, z1 + m);
    things.push({ g: doorGroups[i], at: r(d.kind === 'way' ? 0.85 : 1.3), down: r(2.5), door: i });
  });
  for (const o of [...group.children]) {
    if (whole.has(o) || !o.isMesh && !o.isGroup || o.isInstancedMesh || o === pitMesh || o === arrowMesh) continue;
    const b = new THREE.Box3().setFromObject(o), g = new THREE.Group();
    g.add(o); group.add(g);
    things.push({ g, at: cells(b.min.x - 0.1, b.min.z - 0.1, b.max.x + 0.1, b.max.z + 0.1) });
  }
  const seen = new Int32Array(Wc * Dc), list = [], pieceAt = new Int32Array(Wc * Dc), pieceSeen = new Int32Array(PW * PD);
  for (let iz = 0; iz < Dc; iz++) for (let ix = 0; ix < Wc; ix++) pieceAt[iz * Wc + ix] = pieceOf(ix, iz);
  let mark = 0, all = true, lx = NaN, lz = NaN, wrecks = 0;      // wrecks: doors kicked in so far (they lie further into the room)
  let first = 2;                           // (the first pictures, behind the loading screen, show everything: all is ready before you walk)
  const anySeen = (r) => { for (let z = r[1]; z <= r[3]; z++) for (let x = r[0]; x <= r[2]; x++) if (seen[z * Wc + x] === mark) return true; return false; };
  const showAll = group.userData.showAll = () => { for (const p of pieces.values()) p.visible = true; for (const t of things) t.g.visible = true; all = true; lx = NaN; };
  const look = (cam) => {
    if (first > 0) { first--; return; }
    // (in the ceiling, dragged up through a hole, or in a wall: no telling, so everything)
    if (cam.y > H - 0.01) { if (!all) showAll(); return; }
    let down = 0;
    for (const l of leaves) if (l && l[0] && l[0].broken) down++;
    if (cam.x === lx && cam.z === lz && down === wrecks) return;
    if (!seeCells(solid, Wc, Dc, cam.x / CELL, cam.z / CELL, seen, ++mark, list)) { if (!all) showAll(); return; }
    lx = cam.x; lz = cam.z; wrecks = down; all = false;
    for (const c of list) pieceSeen[pieceAt[c]] = mark;
    for (const [p, box] of pieces) box.visible = pieceSeen[p] === mark;
    for (const t of things) t.g.visible = anySeen(t.door != null && leaves[t.door].some(L => L.broken) ? t.down : t.at);
  };
  // can anything within r metres of (x, z) be seen from the camera's last spot? (for the people and the monster)
  group.userData.sees = (x, z, r) => all || anySeen(cells(x - r, z - r, x + r, z + r));

  // ---------- runtime: flickering panels, and the whole place dimming when "it" is near ----------
  const flick = panelMats.flicker, flickBase = flick.color.clone();
  let t = 0;
  let wasOn = 1;
  group.userData.update = (dt, dread = 0, cam = null) => {
    t += dt;
    animateDoors(dt);
    if (cam) look(cam);
    // a fluorescent tube that won't stay on: mostly on, with stutters and short blackouts
    const s = Math.sin(t * 13.1) + Math.sin(t * 31.7) * 0.6 + Math.sin(t * 2.3) * 1.4;
    let on = s > -1.2 ? 1 : 0.08;
    if (burst && t < burst.until) on = Math.random() < 0.5 ? 1 : 0.05;
    flick.color.copy(flickBase).multiplyScalar(on * (0.85 + 0.15 * Math.sin(t * 90)));
    // as a tube stutters back on it throws sparks (and buzzes), for the ones near you
    if (on > 0.5 && wasOn < 0.5 && cam) {
      for (const L of flickLights) {
        const d = Math.hypot(L.x - cam.x, L.z - cam.z);
        if (d > 22 || Math.random() < 0.35) continue;
        emit(L.x, H - 0.05, L.z, 6 + Math.floor(Math.random() * 8));
        if (group.userData.onSpark && d < 16) group.userData.onSpark(L.x, H - 0.1, L.z);
      }
    }
    if (burst && t < burst.until && cam && Math.random() < dt * 6) { emit(burst.x, H - 0.05, burst.z, 8); if (group.userData.onSpark) group.userData.onSpark(burst.x, H - 0.1, burst.z); }
    wasOn = on;
    // sparks fall, bounce off the floor and die out
    for (let j = 0; j < SPARKS; j++) {
      if (sLife[j] <= 0) { sPos[j * 3 + 1] = -100; continue; }
      sLife[j] -= dt;
      sVel[j * 3 + 1] -= 9 * dt;
      sPos[j * 3] += sVel[j * 3] * dt; sPos[j * 3 + 1] += sVel[j * 3 + 1] * dt; sPos[j * 3 + 2] += sVel[j * 3 + 2] * dt;
      if (sPos[j * 3 + 1] < 0.01) { sPos[j * 3 + 1] = 0.01; sVel[j * 3 + 1] *= -0.3; sVel[j * 3] *= 0.5; sVel[j * 3 + 2] *= 0.5; }
    }
    sGeo.attributes.position.needsUpdate = true;
    // (the lights used to dip and flicker when the monster was close; the owner asked for no darkness round it)
    const k = 1;
    for (const m of surfMats) m.color.setScalar(k * (m.userData.base || 1));
    panelMats.on.color.setRGB(1.6 * k, 1.55 * k, 1.38 * k);
  };

  // ---------- the look (see addLook): Medium graphics and up ----------
  if (fancy) {
    const pan = new Uint8Array(plan.W * plan.D * 4);
    for (const L of lights) {
      if (L.omni || L.state !== 'on') continue;             // (flickering ones would glow while they are off)
      const rx = Math.floor((L.x - BR.border) / BR.cell), rz = Math.floor((L.z - BR.border) / BR.cell);
      if (rx < 0 || rz < 0 || rx >= plan.W || rz >= plan.D) continue;
      const k = (rz * plan.W + rx) * 4;
      pan[k] = Math.round(L.col[0] * 255); pan[k + 1] = Math.round(L.col[1] * 255); pan[k + 2] = Math.round(L.col[2] * 255); pan[k + 3] = 255;
    }
    const panTex = new THREE.DataTexture(pan, plan.W, plan.D, THREE.RGBAFormat, THREE.UnsignedByteType);
    panTex.needsUpdate = true;
    const U = lookUniforms({ solids: [solid], Wc, Dc, clear: H, panels: panTex, rooms: new THREE.Vector4(BR.border, BR.cell, plan.W, plan.D) });
    const occTex = U.uOcc.value;
    addLook(floorMat, 'surf', U); addLook(ceilMat, 'ceil', U); addLook(wallMat, 'wall', U);
    if (skirtMat) addLook(skirtMat, 'tone', U);
    // everything else in the place gets the same tone curve, so it sits in the same light (not the lit panels)
    const done = new Set([floorMat, ceilMat, wallMat, skirtMat, panelMats.on, panelMats.flicker]);
    group.traverse(o => {
      for (const m of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) {
        if (done.has(m) || !(m.isMeshBasicMaterial || m.isMeshStandardMaterial || m.isMeshLambertMaterial)) continue;
        done.add(m); addLook(m, 'tone', U);
      }
    });
    const prev = group.userData.dispose;
    group.userData.dispose = () => { occTex.dispose(); panTex.dispose(); if (prev) prev(); };
  }

  // the haze takes the colour of the section you are in (brfx.js blends it and dims it in the dark)
  const fogCols = LOOKS.map(l => new THREE.Color(l.fog[0] / 255, l.fog[1] / 255, l.fog[2] / 255));
  group.userData.fogAt = (x, z) => fogCols[LOOKS.indexOf(lookAt(x, z))];
  const far = Math.min(gfx.viewDistance || 140, 60);
  // (the deathmatch map: a lighter haze, so people can be seen across a hall)
  const fog = plan.dm ? new THREE.Fog('#9a8f55', 9, Math.max(40, far)) : new THREE.Fog('#9a8f55', 5, Math.max(30, far * 0.72));
  return { group, theme: { name: 'backrooms' }, fog, sky: null, sun: null, far };
}
