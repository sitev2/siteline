// How the drone maps are lit and coloured (v15.8, owner's list: soft shadows, volumetric fog, planar reflection, emissive
// bloom, procedural textures…). Graphics "Effects" and "Textures" from Medium up; on Low droneview.js draws the plain look.
// Drawn only: the shapes a drone can hit stay exactly those of dronemaps.js.
//   LOOK      the mood of each map: sky, sun, haze, mist, colours (change these numbers to change a map's mood)
//   Look      one map's light: dress(material) gives any material the same haze, sun shadow, corner shade and tone:
//     - the sun's shadow of the WHOLE map is one big picture, drawn once when the map loads (bake), softened when it is read.
//       So it costs nothing per frame, reaches everywhere, and phones have it too. Only moving things (drones, carts, turbine
//       blades) still draw a live shadow, close by.
//     - "how much sky does this spot see" is worked out from the map's own shapes (skyView): dark under roofs and trees and
//       at the foot of walls.
//     - the haze gets thicker with distance, the mist lies low, and both glow towards the sun.
//   Mirror    the world once more from below: water, polished floors
//   raysPass  sunbeams in the haze (High): walks along each line of sight and asks the shadow picture where it is lit
// The surfaces' pictures are in dronetex.js; trees, grass, rock and water in dronenature.js.
import * as THREE from 'three';
import { surface, noiseTex, frontTex } from './dronetex.js';
import { whenBack } from './envmap.js';

// haze: how fast things fade with distance (per metre); mist: [how thick, its floor (m), how high it reaches (m)];
// glow: how much the haze lights up towards the sun; cover: clouds (0.4 many … 0.65 few), 1 = none; rays: sunbeams;
// amb: the light from the sky; exp: brightness of everything
export const LOOK = {
  bando: { zen: '#4778b2', hor: '#c9d0d0', sunC: '#ffdfb2', sunI: 4.4, dir: [0.62, 0.46, 0.36], hemi: ['#abc0e0', '#6f6350', 1.45], haze: 0.0016, mist: [0.0022, -1, 4.5], mistC: '#d3cdc0', glow: 0.42, cover: 0.57, rays: 0.34 },
  skyline: { zen: '#2c68b8', hor: '#bcd2e4', sunC: '#ffe0b4', sunI: 4.3, dir: [-0.6, 0.5, 0.42], hemi: ['#b6cbe8', '#7d6f5c', 1.5], haze: 0.00115, mist: [0.0018, 0, 22], mistC: '#cfd8df', glow: 0.4, cover: 0.6, rays: 0.3 },
  valley: { zen: '#2f6db8', hor: '#bcd4e2', sunC: '#ffe0b2', sunI: 4.4, dir: [0.74, 0.46, 0.34], hemi: ['#adc9ee', '#5f6843', 1.5], haze: 0.0009, mist: [0.0009, 1, 9], mistC: '#cddce3', glow: 0.42, cover: 0.57, rays: 0.24 },
  meadow: { zen: '#2f74c4', hor: '#bfd9ea', sunC: '#ffe6c0', sunI: 4.2, dir: [-0.5, 0.52, 0.42], hemi: ['#b0cff2', '#657045', 1.5], haze: 0.0013, mist: [0.0017, 0, 5], mistC: '#d3e0e2', glow: 0.42, cover: 0.57, rays: 0.25 },
  hangar: { indoor: true, zen: '#10151d', hor: '#2a323c', sunC: '#eef3fa', sunI: 1.7, dir: [0.22, 1, 0.12], hemi: ['#a9b8cf', '#5a5650', 1.45], haze: 0.0018, mist: [0.002, 0, 6], mistC: '#4a525c', glow: 0, cover: 1, rays: 0, lamps: 1, mirror: { y: 0, k: 0.5 } },
  canyon: { zen: '#3a72b8', hor: '#e3cdb0', sunC: '#ffdcaa', sunI: 4.3, dir: [0.6, 0.52, 0.34], hemi: ['#a8c2ea', '#a4643c', 1.35], haze: 0.0013, mist: [0.0018, 0, 8], mistC: '#e6cba6', glow: 0.42, cover: 0.6, rays: 0.3 },
  laserarena: { zen: '#0c1136', hor: '#4c3a78', sunC: '#ff9a62', sunI: 2, dir: [-0.62, 0.24, 0.55], hemi: ['#7f8ee6', '#43344f', 1.35], haze: 0.0013, mist: [0.0034, 0, 5], mistC: '#463a68', glow: 0.75, cover: 0.55, dusk: true, rays: 0.25, lamps: 1, mirror: { y: 0, k: 0.5 } },
  cartrun: { zen: '#2d6cbc', hor: '#c0d6e4', sunC: '#ffe2b8', sunI: 4.2, dir: [-0.6, 0.48, 0.42], hemi: ['#aecaf0', '#616b43', 1.5], haze: 0.00105, mist: [0.0018, 2, 8], mistC: '#cfdce0', glow: 0.45, cover: 0.57, rays: 0.24 },
};

// what each material key of the maps looks like: [surface (dronetex.js), metres a tile, colour, second colour, relief, gloss]
export const SURF = {
  concrete: ['concrete', 5, '#aaa498', '#5d5848', 1, 0], brick: ['brick', 3, '#94503a', '#b3a797', 1, 0], rust: ['metal', 2.6, '#74432c', '#8c4b26', 1, 0.05],
  steel: ['metal', 4, '#7d848b', '#77604f', 0.8, 0.22], pipe: ['metal', 2.6, '#8d6c49', '#7a4326', 0.9, 0.1], tank: ['metal', 5, '#a3a9aa', '#7f4e2f', 0.7, 0.16],
  sheet: ['corr', 1.6, '#7d7468', '#7a4427', 1, 0.08], parapet: ['concrete', 4, '#b4afa4', '#6a6556', 0.9, 0], stone: ['blocks', 3.4, '#aca18d', '#5c6040', 1, 0],
  cont1: ['corr', 1.5, '#a8432a', '#5f3220', 1, 0.1], cont2: ['corr', 1.5, '#2c6590', '#6a3d26', 1, 0.1], cont3: ['corr', 1.5, '#3c7243', '#6a3d26', 1, 0.1], cont4: ['corr', 1.5, '#c08c28', '#6a3d26', 1, 0.1],
  unit: ['metal', 4, '#b2b5b3', '#9b958a', 0.6, 0.1], crane: ['metal', 4, '#dda820', '#a87a30', 0.7, 0.14], cab: ['metal', 3, '#d9d3c5', '#9c8a70', 0.6, 0.14], train: ['metal', 5, '#c8ccd0', '#9aa0a4', 0.3, 0.3],
  barn: ['planks', 2.6, '#93402f', '#7c3629', 1, 0], plaster: ['plaster', 5, '#e3d6bd', '#a39478', 1, 0], tiles: ['tiles', 1.8, '#a8553c', '#5e5238', 1, 0], tin: ['corr', 1.6, '#8c9196', '#80533a', 0.9, 0.16],
  silo: ['corr', 2.2, '#c6cacd', '#93806a', 0.6, 0.2], white: ['plaster', 9, '#e9ebec', '#bdbcb4', 0.4, 0.1], wood: ['planks', 1.6, '#77604a', '#4d4536', 1, 0], crate: ['planks', 1.2, '#a07d52', '#6d5637', 1, 0], hay: ['turf', 1.4, '#cfae5a', '#e6d08c', 1, 0],
  plane: ['plaster', 12, '#dce1e4', '#b5bcc1', 0.2, 0.3], engine: ['metal', 3, '#6e757c', '#5a5048', 0.4, 0.3], rack: ['metal', 4, '#3b6c9d', '#4a5a70', 0.6, 0.14], grate: ['metal', 1.4, '#5d6166', '#6b4a34', 1, 0.1],
  tent: ['plaster', 4, '#f4f4f2', '#d6d6d0', 0.3, 0], bark: ['bark', 1.2, '#6b523e', '#4a4a34', 1, 0], sidewalk: ['slabs', 3, '#a9a69d', '#6a675c', 1, 0], frame: ['metal', 3, '#3b3e43', '#553a2a', 0.6, 0.12],
  stripe: ['plaster', 8, '#2f6eb8', '#285a94', 0.2, 0.25], window: ['plaster', 6, '#141a20', '#10151a', 0, 0.9], tyre: ['concrete', 2, '#1c1c1d', '#161616', 0.5, 0], ledge: ['concrete', 4, '#c4bfb4', '#7d786c', 0.6, 0],
  roofing: ['asphalt', 9, '#918d85', '#66625b', 0.7, 0], tentTable: ['planks', 1.4, '#d8d2c4', '#a89f8c', 0.6, 0],
  seat: ['plaster', 4, '#3a7ad8', '#2f62ac', 0.2, 0.15], asphalt: ['asphalt', 8, '#626367', '#38393c', 1, 0.05], line: ['asphalt', 5, '#d9d5c8', '#75736c', 0.6, 0], park: ['turf', 2.6, '#5f7a34', '#9a9a52', 1, 0],
};
const FRONTS = { facade1: [0, '#c9bfac'], facade2: [1, '#77858f'], facade3: [2, '#9d6a50'], facade4: [0, '#d8d3c6'], glass: [3, '#46586a'] };

const V3 = (a) => new THREE.Vector3(...a).normalize();
const COL = (h) => new THREE.Color(h);

// ---------- the shared shader pieces ----------
const PARS = /* glsl */`
uniform vec3 uSunD, uSunG, uSunL, uHaz, uZen, uMist, uGnd, uCl0, uCl1;
uniform vec4 uFg, uSk;              // haze, mist, its floor, its height · sky's slope, clouds from, their size, how solid
uniform vec4 uTn;                   // brightness, time, -, -
uniform sampler2D uNz;
varying vec3 vDmW;
vec3 dmHaze(vec3 d) { float s = max(dot(d, uSunD), 0.0); return uHaz + uSunG * (pow(s, 4.0) * 0.4 + pow(s, 28.0) * 0.6); }
// the haze between the eye and a spot: its colour and how much of it
vec4 dmFog(vec3 w) {
  vec3 v = w - cameraPosition; float l = length(v); vec3 d = v / max(l, 1e-3);
  float a = pow(l * uFg.x, 1.25), t = clamp(v.y / uFg.w, -30.0, 30.0);
  float b = uFg.y * exp(-clamp((cameraPosition.y - uFg.z) / uFg.w, -1.5, 30.0)) * l * (abs(t) < 1e-3 ? 1.0 : (1.0 - exp(-t)) / t);
  #ifdef DM_HI
  b *= 0.55 + 0.9 * texture2D(uNz, w.xz * 0.0062 + uTn.y * vec2(0.0021, 0.0012)).r;
  #endif
  b = min(b, 1.6);
  float m = b / max(a + b, 1e-4);
  return vec4(mix(dmHaze(d), uMist + uSunG * 0.5 * pow(max(dot(d, uSunD), 0.0), 3.0), m * 0.85), 1.0 - exp(-(a + b)));
}
// brightness, then a soft shoulder: lit things never quite reach white, so only what really shines makes the picture glow
vec3 dmTone(vec3 c) { c *= uTn.x; vec3 x = max(c - 0.5, 0.0); return min(c, vec3(0.5)) + 0.4 * (1.0 - exp(-x / 0.4)); }
float dmHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 dmSkyLow(vec3 d) { float s = max(dot(d, uSunD), 0.0); return mix(dmHaze(d), uZen, 1.0 - exp(-max(d.y, 0.0) * uSk.x)) + uSunL * pow(s, 60.0) * 0.12; }
`;
const CLOUDS = /* glsl */`
// clouds: heaped ones (lumps on lumps). The first two layers are big on the screen, so they are read smoothly (no squares)
vec4 dmSoft(vec2 p) { p = p * 256.0 + 0.5; vec2 i = floor(p), f = p - i; f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); return texture2D(uNz, (i + f - 0.5) / 256.0); }
float dmCl(vec2 p) {
  float a = dmSoft(p * 0.16).r, b = dmSoft(p * 0.47 + 0.31).b;
  #ifdef DM_FEWER
  return a * 0.62 + b * 0.24 + 0.075;      // (in window panes on Medium: soft shapes are enough)
  #else
  return a * 0.62 + b * 0.24 + texture2D(uNz, p * 1.7 + 0.7).b * 0.1 + texture2D(uNz, p * 6.3 + 0.2).b * 0.045;
  #endif
}
vec3 dmSky(vec3 d) {
  vec3 c = dmSkyLow(d);
  if (d.y > 0.015 && uSk.w > 0.0) {
    vec2 p = d.xz / (d.y + 0.17) * uSk.z + uTn.y * vec2(0.0016, 0.0007);
    vec2 so = normalize(uSunD.xz + 1e-4) * 0.09;
    float n = dmCl(p);
    #ifdef DM_HI
    float m = dmCl(p + so);
    #else
    float m = n - 0.5 * (dmSoft(p * 0.47 + 0.31).b - dmSoft((p + so) * 0.47 + 0.31).b);
    #endif
    float k = smoothstep(uSk.y, uSk.y + 0.1, n), s = max(dot(d, uSunD), 0.0);
    // (lit on the side towards the sun, grey underneath where they are thick, a bright rim in front of it)
    float th = smoothstep(uSk.y + 0.04, uSk.y + 0.26, n);
    vec3 cc = mix(uCl0, uCl1, clamp(0.72 + (n - m) * 4.5 - th * 0.45, 0.0, 1.0)) + uSunG * pow(s, 10.0) * (1.4 - k);
    c = mix(c, mix(cc, dmHaze(d), 0.35 * (1.0 - smoothstep(0.02, 0.4, d.y))), k * uSk.w * smoothstep(0.015, 0.2, d.y));
  }
  return c;
}`;
const LIT = /* glsl */`
uniform highp sampler2DShadow uSM; uniform mat4 uSMm; uniform vec4 uSMk;      // texels across, push out, bias, on
uniform sampler2D uVis; uniform vec4 uVr;
#ifdef DM_LAMPS
uniform sampler2D uLm;
#endif
varying vec3 vDmN;
float dmTap(vec2 b, float u, float v, float z) { return texture(uSM, vec3(b + vec2(u, v) / uSMk.x, z)); }
// the sun's shadow, softened over a few texels of the map's shadow picture
float dmSun(vec3 p, vec3 n) {
  if (uSMk.w < 0.5) return 1.0;
  // (pushed out along the surface, more where the sun only grazes it, or walls would shade themselves in stripes)
  vec3 q = (uSMm * vec4(p + n * uSMk.y * (1.0 + 2.6 * (1.0 - clamp(dot(n, uSunD), 0.0, 1.0))), 1.0)).xyz;
  if (q.x < 0.002 || q.y < 0.002 || q.x > 0.998 || q.y > 0.998 || q.z > 1.0) return 1.0;
  float z = q.z - uSMk.z; vec2 uv = q.xy * uSMk.x, b = floor(uv + 0.5), f = uv + 0.5 - b; b = (b - 0.5) / uSMk.x;
  #ifdef DM_HI
  vec3 wu = vec3(4.0 - 3.0 * f.x, 7.0, 1.0 + 3.0 * f.x), wv = vec3(4.0 - 3.0 * f.y, 7.0, 1.0 + 3.0 * f.y);
  vec3 U = vec3((3.0 - 2.0 * f.x) / wu.x - 2.0, (3.0 + f.x) / 7.0, f.x / wu.z + 2.0), V = vec3((3.0 - 2.0 * f.y) / wv.x - 2.0, (3.0 + f.y) / 7.0, f.y / wv.z + 2.0);
  return (wv.x * (wu.x * dmTap(b, U.x, V.x, z) + wu.y * dmTap(b, U.y, V.x, z) + wu.z * dmTap(b, U.z, V.x, z))
    + wv.y * (wu.x * dmTap(b, U.x, V.y, z) + wu.y * dmTap(b, U.y, V.y, z) + wu.z * dmTap(b, U.z, V.y, z))
    + wv.z * (wu.x * dmTap(b, U.x, V.z, z) + wu.y * dmTap(b, U.y, V.z, z) + wu.z * dmTap(b, U.z, V.z, z))) / 144.0;
  #else
  vec2 wu = vec2(3.0 - 2.0 * f.x, 1.0 + 2.0 * f.x), wv = vec2(3.0 - 2.0 * f.y, 1.0 + 2.0 * f.y);
  vec2 U = vec2((2.0 - f.x) / wu.x - 1.0, f.x / wu.y + 1.0), V = vec2((2.0 - f.y) / wv.x - 1.0, f.y / wv.y + 1.0);
  return (wv.x * (wu.x * dmTap(b, U.x, V.x, z) + wu.y * dmTap(b, U.y, V.x, z)) + wv.y * (wu.x * dmTap(b, U.x, V.y, z) + wu.y * dmTap(b, U.y, V.y, z))) / 16.0;
  #endif
}
// how much of the sky a spot sees: close things (walls, a crown overhead), then the wider place (a street, a gorge)
float dmOpen(vec3 p, vec3 n) {
  vec4 a = texture2D(uVis, (p.xz + n.xz * 2.4 - uVr.xy) * uVr.zw), b = texture2D(uVis, (p.xz + n.xz * 8.0 - uVr.xy) * uVr.zw);
  float f = smoothstep(0.0, 1.0, (a.r - p.y - 0.2) / (a.g * 1.15 + 0.7)), g = smoothstep(0.0, 1.0, (b.b - p.y - 1.0) / (b.a * 1.3 + 3.0));
  return (1.0 - 0.62 * f) * (1.0 - 0.38 * g) * (1.0 - 0.3 * max(-n.y, 0.0));
}
mat3 dmTBN(vec3 n, vec2 uv) {
  vec3 q0 = dFdx(vDmW), q1 = dFdy(vDmW); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 a = cross(q1, n), b = cross(n, q0), T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B)), k = d == 0.0 ? 0.0 : inversesqrt(d);
  return mat3(T * k, B * k, n);
}
// a texture laid on from three sides (rock: no side of it is stretched)
void dmTri(sampler2D t, vec3 p, vec3 n, float k, out vec4 a, out vec3 nn) {
  vec3 w = pow(abs(n), vec3(5.0)); w /= w.x + w.y + w.z;
  vec4 X = texture2D(t, p.zy), Y = texture2D(t, p.xz), Z = texture2D(t, p.xy);
  a = X * w.x + Y * w.y + Z * w.z;
  X = X * 2.0 - 1.0; Y = Y * 2.0 - 1.0; Z = Z * 2.0 - 1.0;
  nn = normalize(n + k * (vec3(0.0, X.a, X.b) * w.x + vec3(Y.b, 0.0, Y.a) * w.y + vec3(Z.b, Z.a, 0.0) * w.z));
}
`;
const VPARS = /* glsl */`
varying vec3 vDmW;
#ifdef DM_LIT
varying vec3 vDmN;
#endif
#ifdef DM_UV
varying vec2 vDmUv;
#endif
#ifdef DM_WIND
uniform vec4 uTn;
#endif
`;
const VMAIN = /* glsl */`
{
  vec4 dmP = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
  dmP = instanceMatrix * dmP;
  #endif
  vDmW = (modelMatrix * dmP).xyz;
  #ifdef DM_LIT
  vec3 dmn = objectNormal;
  #ifdef USE_INSTANCING
  mat3 dmi = mat3(instanceMatrix); dmn /= vec3(dot(dmi[0], dmi[0]), dot(dmi[1], dmi[1]), dot(dmi[2], dmi[2])); dmn = dmi * dmn;
  #endif
  vDmN = normalize(mat3(modelMatrix) * dmn);
  #endif
  #ifdef DM_UV
  vDmUv = uv;
  #endif
}`;
// leaves and branches move in the wind: the further out and up, the more
const WIND = /* glsl */`
#ifdef DM_WIND
{
  #ifdef USE_INSTANCING
  vec2 dmo = instanceMatrix[3].xz;
  #else
  vec2 dmo = vec2(0.0);
  #endif
  float dmg = sin(uTn.y * 0.9 + dmo.x * 0.07 + dmo.y * 0.05) * 0.5 + 0.5, dmk = clamp(position.y * 0.8 + 0.4, 0.0, 1.0);
  transformed.x += (sin(uTn.y * 1.7 + dmo.x * 0.4) * 0.012 + dmg * 0.022) * dmk;
  transformed.z += cos(uTn.y * 1.4 + dmo.y * 0.4) * 0.012 * dmk;
  transformed += objectNormal * sin(uTn.y * 4.1 + dot(position, vec3(17.0, 11.0, 13.0)) + dmo.x) * 0.009 * (0.4 + dmg);
}
#endif
`;
// colours and relief, by kind; all in world space, dmNn = which way the surface leans here
const COLOUR = /* glsl */`
vec3 dmN = normalize(vDmN), dmEm = vec3(0.0);
#if defined(DOUBLE_SIDED) && !defined(DM_LEAF)
if (!gl_FrontFacing) dmN = -dmN;
#endif
vec3 dmNn = dmN; float dmGl = uO.w, dmTr = 0.0;
#ifdef DM_DET
{
  vec2 duv = vDmUv * uO.x;
  vec4 t = texture2D(uDet, duv);
  vec4 z = texture2D(uNz, vDmW.xz * 0.027 + vDmW.y * vec2(0.031, 0.017));
  float old = clamp(t.g * (0.35 + 1.3 * smoothstep(0.35, 0.7, z.g)), 0.0, 1.0) * uO.z;
  #ifdef DM_WIDE
  // (roofs, streets: seen from far above the same square would show again and again; the picture once more, four times as big, hides it)
  { vec4 w = texture2D(uDet, duv.yx * 0.23 + 0.37); float fl = smoothstep(0.8, 0.95, abs(dmN.y)); t.r = mix(t.r, 0.5 + (t.r - 0.5) * 0.35 + (w.r - 0.5) * 0.7, fl); old = mix(old, (0.12 + 0.5 * z.g * (0.4 + w.g)) * uO.z, fl); }
  #endif
  #ifndef DM_MAP
  diffuseColor.rgb = mix(diffuseColor.rgb, uC2, old);
  #endif
  diffuseColor.rgb *= t.r * 2.0 * (0.8 + 0.4 * z.r);
  dmGl *= 1.0 - old * 0.8;
  mat3 m = dmTBN(dmN, vDmUv);
  dmNn = normalize(dmN + (m[0] * (t.b * 2.0 - 1.0) + m[1] * (t.a * 2.0 - 1.0)) * uO.y);
}
#endif
#ifdef DM_ROCK
{
  vec4 t; dmTri(uDet, vDmW * uO.x, dmN, uO.y, t, dmNn);
  #ifdef DM_HI
  // (the same once more, finer: something to see right in front of the camera too)
  vec4 t2; vec3 n2; dmTri(uDet, vDmW * uO.x * 4.3 + 0.37, dmN, uO.y * 0.8, t2, n2); dmNn = normalize(dmNn + n2 - dmN); t.r *= 0.55 + 0.9 * t2.r;
  #endif
  vec4 z = texture2D(uNz, vDmW.xz * 0.021 + vDmW.y * vec2(0.03, 0.02));
  diffuseColor.rgb = mix(diffuseColor.rgb, uC2, t.g * 0.6 * z.g + smoothstep(0.55, 0.95, dmN.y) * uO.z);
  diffuseColor.rgb *= t.r * 2.0 * (0.75 + 0.5 * z.r);
}
#endif
#ifdef DM_FRONT
{
  // a house front: the wall from the picture; behind every pane its own little room, seen from where you are (no two the
  // same: colour, blinds, somebody in with the light on), and the sky in the glass on top
  vec4 t = texture2D(uDet, vDmUv * 0.25);
  vec2 c = floor(vDmUv), fw = fwidth(vDmUv); float far = smoothstep(0.12, 0.5, max(fw.x, fw.y)), hb = dmHash(vec2(floor(c.x / 64.0), 7.0));
  vec4 z = texture2D(uNz, vDmW.xz * 0.02 + vDmW.y * vec2(0.013, 0.008));
  vec3 V = normalize(vDmW - cameraPosition), T = normalize(cross(vec3(0.0, 1.0, 0.0), dmN) + vec3(1e-5, 0.0, 0.0));
  float h1 = dmHash(c), h2 = dmHash(c + 37.0), h3 = dmHash(c + 91.0);
  vec3 rd = vec3(dot(V, T), V.y, max(-dot(V, dmN), 1e-3)), ro = vec3(fract(vDmUv) * 3.5, 0.0);
  vec3 bx = vec3(rd.x > 0.0 ? 3.5 - ro.x : -ro.x, rd.y > 0.0 ? 3.5 - ro.y : -ro.y, 4.6) / (rd + vec3(1e-5));
  float tt = min(bx.x, min(bx.y, bx.z)); vec3 hp = ro + rd * tt;
  vec3 rc = mix(vec3(0.42, 0.37, 0.31), vec3(0.3, 0.36, 0.42), h2) * (tt == bx.y ? (rd.y > 0.0 ? 1.15 : 0.45) : tt == bx.z ? 0.9 : 0.72);
  float lit = step(h1, uO.z);
  // (some furniture against the back wall: just darker blocks)
  if (tt == bx.z) rc *= 1.0 - 0.5 * step(hp.y, 0.9 + floor(h3 * 3.0) * 0.45) * step(0.4, fract(hp.x * 0.55 + h1));
  vec3 room = rc * mix(vec3(0.34) * exp(-hp.z * 0.5), vec3(1.9, 1.45, 0.92), lit);
  float bl = step(0.45, h3) * step(0.86 - h2 * 0.5, fract(vDmUv.y));
  room = mix(room, vec3(0.5, 0.48, 0.44) * (0.55 + 0.9 * lit), bl * 0.9);
  room = mix(room, vec3(0.1, 0.12, 0.14) + lit * vec3(0.6, 0.45, 0.28) , far);
  vec3 gn = normalize(dmN + (vec3(h1, h2, h3) - 0.5) * 0.02), R = reflect(V, gn);
  float fr = 0.1 + 0.9 * pow(1.0 - max(dot(-V, dmN), 0.0), 4.0);
  vec3 gl = mix(room * uC2, mix(dmSky(R), uGnd, smoothstep(0.02, -0.25, R.y)), clamp(fr + uO.y, 0.0, 1.0));
  gl += uSunL * pow(max(dot(R, uSunD), 0.0), 260.0) * 3.0 * dmSun(vDmW, dmN);
  diffuseColor.rgb *= t.r * 2.0 * (0.86 + 0.28 * z.r) * mix(0.8, 1.16, hb) * (1.0 - t.g);
  dmEm += gl * t.g * (0.55 + 0.45 * dmOpen(vDmW, dmN));
  mat3 m = mat3(T, vec3(0.0, 1.0, 0.0), dmN);
  dmNn = normalize(dmN + (m[0] * (t.b * 2.0 - 1.0) + m[1] * (t.a * 2.0 - 1.0)) * (1.0 - t.g));
}
#endif
#ifdef DM_LEAF
{
  vec4 t = texture2D(map, vMapUv);
  diffuseColor.a *= t.a;
  diffuseColor.rgb *= t.r * 2.1 * mix(vec3(1.0), uC2, t.g);
  dmTr = uO.z;
}
#endif
#ifdef DM_SPREAD
{ vec4 z = texture2D(uNz, vDmW.xz * 0.027 + vDmW.y * vec2(0.031, 0.017)); diffuseColor.rgb *= 0.86 + 0.28 * z.r; }
#endif
`;
const AFTER = /* glsl */`
{
  float dmA = dmOpen(vDmW, dmN);
  #ifdef DM_LAMPS
  // the lamps' pools of light: full on the floor, less on walls, hardly anything from below
  reflectedLight.indirectDiffuse += diffuseColor.rgb * texture2D(uLm, (vDmW.xz + dmNn.xz * 2.0 - uVr.xy) * uVr.zw).rgb * (0.07 + 0.93 * max(dmNn.y, 0.0) + 0.5 * (1.0 - abs(dmNn.y)));
  #endif
  reflectedLight.indirectDiffuse *= dmA; reflectedLight.indirectSpecular *= dmA;
  vec3 dmV = normalize(vDmW - cameraPosition);
  // light shining through leaves held against the sun
  if (dmTr > 0.0) reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.15, 1.2, 0.45) * uSunL * dmTr * dmS * (0.16 + 0.84 * pow(max(dot(dmV, uSunD), 0.0), 3.0));
  if (dmGl > 0.0) {
    vec3 R = reflect(dmV, dmNn); float f = pow(1.0 - max(dot(-dmV, dmNn), 0.0), 4.0);
    vec3 r = mix(dmSkyLow(R), uGnd, smoothstep(0.1, -0.3, R.y));
    totalEmissiveRadiance += r * (dmGl * 0.5 + f * min(1.0, dmGl * 2.0) * 0.7) * dmA + uSunL * pow(max(dot(R, uSunD), 0.0), 50.0) * dmGl * 2.2 * dmS;
  }
  #ifdef DM_FLOOR
  {
    // a polished floor: the world upside down in it, broken up by its unevenness and dull where it is worn
    vec4 mq = uMm * vec4(vDmW, 1.0); vec2 mu = mq.xy / mq.w + dmNn.xz * uMk.x;
    float dull = texture2D(uNz, vDmW.xz * 0.045).r * 0.6 + texture2D(uNz, vDmW.xz * 0.21).b * 0.4, lod = uMk.y + dull * uMk.z;
    vec3 mr = textureLod(uMir, clamp(mu, 0.001, 0.999), lod).rgb;
    float f = 0.17 + 0.83 * pow(1.0 - max(-dmV.y, 0.0), 4.0);
    totalEmissiveRadiance += mr * f * uMk.w * (1.25 - dull);
  }
  #endif
  totalEmissiveRadiance += dmEm;
}
`;

const DRESSED = new WeakMap();      // material → the Look it has
export class Look {
  constructor(md, renderer, G) {
    const m = md.map, K = this.K = LOOK[m.id] || LOOK.meadow;
    this.m = m; this.r = renderer; this.G = G;
    this.hi = G.effects === 'high' && G.textures === 'high';
    this.sm = [];                 // render targets to throw away with the map
    this.extra = [];              // what runs once a frame (grass, spray…), and just before the picture is drawn (mirrors)
    this.pre = [];
    this.lod = []; this.blades = []; this.waters = [];
    const see = Math.pow(200 / (G.viewDistance || 200), 0.45);
    const haz = COL(K.hor), sunC = COL(K.sunC);
    this.sunDir = V3(K.dir);
    const mist = K.mist;
    this.U = {
      uSunD: { value: this.sunDir }, uSunG: { value: sunC.clone().multiplyScalar(K.glow) }, uSunL: { value: sunC.clone().multiplyScalar(K.indoor ? 0.4 : K.sunI / Math.PI) },
      uHaz: { value: haz }, uZen: { value: COL(K.zen) }, uMist: { value: COL(K.mistC) }, uGnd: { value: COL(K.hemi[1]).multiplyScalar(K.indoor ? 0.4 : 0.55) },
      uCl0: { value: K.dusk ? COL('#231c48') : haz.clone().lerp(COL('#7c8ca4'), 0.55) }, uCl1: { value: K.dusk ? COL('#8a4a78') : sunC.clone().lerp(COL('#ffffff'), 0.55) },
      uFg: { value: new THREE.Vector4(K.haze * see, mist[0], mist[1], mist[2]) }, uSk: { value: new THREE.Vector4(K.dusk ? 3.4 : 4.6, K.cover, K.dusk ? 0.55 : 0.75, K.cover < 1 ? 0.92 : 0) },
      uTn: { value: new THREE.Vector4(K.exp || 1, 0, 0, 0) }, uNz: { value: noiseTex(renderer) },
      uSM: { value: null }, uSMm: { value: new THREE.Matrix4() }, uSMk: { value: new THREE.Vector4(1, 0, 0, 0) },
      uVis: { value: null }, uVr: { value: new THREE.Vector4(0, 0, 1, 1) },
      uLm: { value: null }, uMir: { value: null }, uMm: { value: new THREE.Matrix4() }, uMk: { value: new THREE.Vector4(0.03, 0.6, 3.2, 1) },
    };
    this.skyView();
    if (K.lamps) this.lampMap();
    this.mats = new Map();
  }

  // a map material by its key
  mat(key) {
    if (!this.mats.has(key)) {
      let mt;
      if (FRONTS[key]) {
        const [style, col] = FRONTS[key];
        mt = this.dress(new THREE.MeshLambertMaterial({ color: col }), { front: style });
      } else if (key === 'rock' || key === 'redrock') mt = this.dress(new THREE.MeshLambertMaterial({ color: key === 'rock' ? '#8d877c' : '#b26a44' }), { rock: 5.5, c2: key === 'rock' ? '#5d6340' : '#d8a06c', moss: key === 'rock' ? 0.5 : 0.45 });
      else { const s = SURF[key] || SURF.concrete; mt = this.dress(new THREE.MeshLambertMaterial({ color: s[2] }), { det: s[0], m: s[1], c2: s[3], relief: s[4], gloss: s[5], old: 1, wide: s[0] === 'asphalt' || s[0] === 'concrete' }); }
      if (key === 'line') Object.assign(mt, { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });      // (paint on a road: from far away it is as deep as the road itself, and flickered)
      this.mats.set(key, mt);
    }
    return this.mats.get(key);
  }

  // gives a material this map's light. o: { det: a surface of dronetex.js, m: metres a tile, c2, relief, gloss, old },
  // wide: seen from high up, no repeats,
  // { front: style }, { rock: metres }, { leaf: see-through (0…1), c2 }, { floor: true } (a mirror), { map: true } (keep its own
  // picture, add only the relief); nothing = just the light. Unlit materials (neon, sprites, lines) only get the haze.
  dress(mt, o = {}) {
    if (DRESSED.get(mt) === this || mt.isShaderMaterial) return mt;
    DRESSED.set(mt, this);
    const lit = !!(mt.isMeshLambertMaterial || mt.isMeshPhongMaterial || mt.isMeshStandardMaterial), D = [], own = {};
    const add = mt.blending === THREE.AdditiveBlending, U = this.U;
    if (this.hi) D.push('DM_HI');
    if (lit) {
      D.push('DM_LIT');
      if (this.K.lamps) D.push('DM_LAMPS');
      own.uO = { value: new THREE.Vector4(1, 1, 0, o.gloss || 0) };
      own.uC2 = { value: COL(o.c2 || '#ffffff') };
      own.uDet = { value: null };
      if (o.det) { D.push('DM_DET', 'DM_UV'); if (mt.map) D.push('DM_MAP'); if (o.wide) D.push('DM_WIDE'); own.uDet.value = surface(o.det, this.r, this.hi); own.uO.value.set(1 / (o.m || 3), (o.relief ?? 1) * 0.85, o.old ?? 1, o.gloss || 0); }
      else if (o.rock) { D.push('DM_ROCK'); own.uDet.value = surface('rock', this.r, this.hi); own.uO.value.set(1 / o.rock, 1.15, o.moss || 0, 0); }
      else if (o.front != null) { D.push('DM_FRONT', 'DM_UV'); if (!this.hi) D.push('DM_FEWER'); own.uDet.value = frontTex(o.front, this.r, this.hi); own.uO.value.set(1, o.front === 3 ? 0.32 : 0.12, this.K.dusk ? 0.42 : 0.08, 0); own.uC2.value = COL(o.front === 3 ? '#8fb4c8' : '#c4ccd0'); }
      else if (o.leaf != null) { D.push('DM_LEAF', 'DM_WIND'); own.uO.value.set(1, 1, o.leaf, 0); }
      else if (!o.code) D.push('DM_SPREAD');
      if (o.floor) D.push('DM_FLOOR');
    }
    if (o.code) D.push(...(o.code.defs || []));
    if (o.code && o.code.uniforms) Object.assign(own, o.code.uniforms);
    mt.fog = false;
    const defs = D.map(d => `#define ${d}\n`).join('');
    mt.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U, own);
      let v = s.vertexShader.replace('#include <common>', `#include <common>\n${defs}${VPARS}${o.code && o.code.vpars || ''}`);
      if (v.includes('#include <project_vertex>')) v = v.replace('#include <project_vertex>', `${WIND}${o.code && o.code.vmain || ''}\n#include <project_vertex>\n${VMAIN}`);
      else v = v.replace('gl_Position = projectionMatrix * mvPosition;', 'gl_Position = projectionMatrix * mvPosition; vDmW = modelMatrix[3].xyz;');
      s.vertexShader = v;
      let f = s.fragmentShader.replace('#include <common>', `#include <common>\n${defs}${PARS}${lit ? `uniform vec4 uO; uniform vec3 uC2; uniform sampler2D uDet;\n#ifdef DM_UV\nvarying vec2 vDmUv;\n#endif\n#ifdef DM_FLOOR\nuniform sampler2D uMir; uniform mat4 uMm; uniform vec4 uMk;\n#endif\n${LIT}${o.front != null ? CLOUDS : ''}` : ''}${o.code && o.code.pars || ''}`);
      if (lit) {
        f = f.replace('#include <map_fragment>', `${o.leaf != null ? '' : '#include <map_fragment>'}\n${COLOUR}${o.code && o.code.colour || ''}`)
          .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize((viewMatrix * vec4(dmNn, 0.0)).xyz);\nfloat dmS = dmSun(vDmW' + (o.leaf != null ? ' + uSunD * 0.7' : '') + ', dmN);')
          .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= dmS;'))
          .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${AFTER}${o.code && o.code.after || ''}`);
      }
      f = f.replace('#include <fog_fragment>', '').replace('#include <tonemapping_fragment>', add ? '{ vec4 dmf = dmFog(vDmW); gl_FragColor.rgb *= 1.0 - dmf.a; }'
        : `{ vec4 dmf = dmFog(vDmW); gl_FragColor.rgb = ${lit ? 'dmTone(mix(gl_FragColor.rgb, dmf.rgb, dmf.a))' : 'mix(gl_FragColor.rgb, dmTone(dmf.rgb), dmf.a)'}; }`);
      s.fragmentShader = f;
    };
    const key = `dm|${D.join(',')}|${add ? 1 : 0}|${lit ? 1 : 0}|${o.code ? o.code.key : ''}`;
    mt.customProgramCacheKey = () => key;
    mt.needsUpdate = true;
    return mt;
  }
  // …and everything in a thing (a drone, a cart). Look.off puts the plain light back (graphics changed to Low in a game)
  dressAll(root) {
    root.traverse(o => { for (const mt of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (mt.depthTest !== false) this.dress(mt); });
  }

  static off(root) {
    root.traverse(o => { for (const mt of Array.isArray(o.material) ? o.material : o.material ? [o.material] : []) if (DRESSED.has(mt)) { DRESSED.delete(mt); delete mt.onBeforeCompile; delete mt.customProgramCacheKey; mt.fog = true; mt.needsUpdate = true; } });
  }

  sky() {
    const mt = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...this.U }, defines: this.hi ? { DM_HI: 1 } : {},
      vertexShader: 'varying vec3 vDmW; void main(){ vDmW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `${PARS}${CLOUDS}
        void main() {
          vec3 d = normalize(vDmW); float s = max(dot(d, uSunD), 0.0), ab = smoothstep(-0.02, 0.03, d.y);
          vec3 c = dmTone(dmSky(normalize(vec3(d.x, max(d.y, 0.0), d.z))));
          ${this.K.indoor ? '' : `float k = ${this.K.dusk ? '0.99935' : '0.99965'}; c = mix(c, vec3(1.0, 0.97, 0.88), smoothstep(k, k + 0.00016, s) * ab); c += uSunL * pow(s, 700.0) * 0.35 * ab;`}
          ${this.K.dusk ? 'if (d.y > 0.12) { vec2 g = floor(d.xz / (d.y + 0.35) * 170.0); float h = dmHash(g); c += vec3(0.75, 0.8, 1.0) * step(0.9972, h) * smoothstep(0.25, 0.7, d.y) * (0.35 + 0.5 * fract(h * 911.0)); }' : ''}
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const s = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 20), mt);
    s.renderOrder = -10; s.frustumCulled = false;
    return s;
  }

  // ---------- how much sky each spot sees ----------
  // a picture of the map from above: for every square metre how high the things around it stand on average, and how unevenly
  // (close by and further out). The shaders compare a spot's own height with it.
  skyView() {
    const m = this.m, [W, D] = m.size, PAD = 12, cs = Math.max(W, D) > 500 ? 2 : 1, nx = Math.ceil((W + PAD * 2) / cs), nz = Math.ceil((D + PAD * 2) / cs);
    const H = new Float32Array(nx * nz), g = m.ground;
    const at = (i, k) => k * nx + i;
    if (g) for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) {
      const fx = Math.min(g.nx - 1.001, Math.max(0, ((i + 0.5) * cs - PAD) / g.res)), fz = Math.min(g.nz - 1.001, Math.max(0, ((k + 0.5) * cs - PAD) / g.res)), a = Math.floor(fx), b = Math.floor(fz), u = fx - a, v = fz - b, o = b * g.nx + a;
      H[at(i, k)] = (g.h[o] * (1 - u) + g.h[o + 1] * u) * (1 - v) + (g.h[o + g.nx] * (1 - u) + g.h[o + g.nx + 1] * u) * v;
    }
    this.top = 10;
    const put = (x0, z0, x1, z1, fn) => {
      for (let k = Math.max(0, Math.floor((z0 + PAD) / cs)); k <= Math.min(nz - 1, Math.floor((z1 + PAD) / cs)); k++) for (let i = Math.max(0, Math.floor((x0 + PAD) / cs)); i <= Math.min(nx - 1, Math.floor((x1 + PAD) / cs)); i++) {
        const h = fn((i + 0.5) * cs - PAD, (k + 0.5) * cs - PAD); if (h > H[at(i, k)]) H[at(i, k)] = h;
      }
    };
    for (const s of m.solids) {
      if (s.novis || s.mat === 'gate') continue;
      if (s.t === 'box') {
        if (Math.min(s.sx, s.sz) < 0.35) continue;
        const c = Math.cos(s.ry || 0), n = Math.sin(s.ry || 0), r = Math.hypot(s.sx, s.sz) / 2, top = s.y + s.sy / 2, e = cs * 0.35;
        put(s.x - r, s.z - r, s.x + r, s.z + r, (x, z) => { const dx = x - s.x, dz = z - s.z; return Math.abs(dx * c - dz * n) < s.sx / 2 + e && Math.abs(dx * n + dz * c) < s.sz / 2 + e ? top : -99; });
        this.top = Math.max(this.top, top);
      } else if (s.t === 'cap') { this.top = Math.max(this.top, s.a[1], s.b[1]); if (s.r > 0.8) { const x0 = Math.min(s.a[0], s.b[0]) - s.r, x1 = Math.max(s.a[0], s.b[0]) + s.r, z0 = Math.min(s.a[2], s.b[2]) - s.r, z1 = Math.max(s.a[2], s.b[2]) + s.r; if (Math.abs(x1 - x0 - 2 * s.r) < 1 || Math.abs(z1 - z0 - 2 * s.r) < 1) put(x0, z0, x1, z1, () => Math.max(s.a[1], s.b[1])); } }
      else if (s.r > 0.5) { const top = s.t === 'sph' ? s.y + s.r * 0.7 : s.y1; put(s.x - s.r, s.z - s.r, s.x + s.r, s.z + s.r, (x, z) => Math.hypot(x - s.x, z - s.z) < s.r ? top : -99); this.top = Math.max(this.top, top); }
    }
    for (const d of m.deco) if (d.kind === 'sheet') put(d.x0, d.z0, d.x1, d.z1, () => Math.min(d.y0, d.y1)); else if (d.kind === 'roof') { const r = Math.min(d.sx, d.sz) / 2; put(d.x - r, d.z - r, d.x + r, d.z + r, () => d.y + d.h * 0.5); }
    for (const t of m.trees) { if (t.kind === 'dead') continue; const r = t.r * (t.kind === 'pine' ? 0.55 : 0.8); put(t.x - r, t.z - r, t.x + r, t.z + r, (x, z) => Math.hypot(x - t.x, z - t.z) < r ? t.y + t.h * 0.75 : -99); this.top = Math.max(this.top, t.y + t.h); }
    let lo = 0; for (let i = 0; i < H.length; i++) { if (H[i] > this.top) this.top = H[i]; if (H[i] < lo) lo = H[i]; }
    this.low = lo;
    // blurred twice (near: ~3 m, wide: ~11 m), the heights and their squares
    const blur = (src, r) => {
      let a = src, b = new Float32Array(src.length);
      for (let pass = 0; pass < 2; pass++) for (const [n, m2, st, li] of [[nz, nx, 1, nx], [nx, nz, nx, 1]]) {
        for (let q = 0; q < n; q++) {
          let sum = 0; const o = q * li, w = 2 * r + 1;
          for (let i = -r; i <= r; i++) sum += a[o + Math.min(m2 - 1, Math.max(0, i)) * st];
          for (let i = 0; i < m2; i++) { b[o + i * st] = sum / w; sum += a[o + Math.min(m2 - 1, i + r + 1) * st] - a[o + Math.max(0, i - r) * st]; }
        }
        const t = a === src ? new Float32Array(src.length) : a; a = b; b = t;
      }
      return a;
    };
    const Q = H.map(v => v * v), out = new Uint16Array(H.length * 4), hf = THREE.DataUtils.toHalfFloat;
    [Math.max(1, Math.round(2 / cs)), Math.round(7 / cs)].forEach((r, j) => {
      const a = blur(H, r), b = blur(Q, r);
      for (let i = 0; i < H.length; i++) { out[i * 4 + j * 2] = hf(a[i]); out[i * 4 + j * 2 + 1] = hf(Math.sqrt(Math.max(0, b[i] - a[i] * a[i]))); }
    });
    const t = new THREE.DataTexture(out, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.vis = t;
    this.U.uVis.value = t; this.U.uVr.value.set(-PAD, -PAD, 1 / (nx * cs), 1 / (nz * cs));
  }

  // the light of the map's lamps on the floor under them, one spot a square metre
  lampMap() {
    const m = this.m, { x: ox, y: oz, z: iw, w: ih } = this.U.uVr.value, nx = this.vis.image.width, nz = this.vis.image.height, cs = 1 / (iw * nx), hf = THREE.DataUtils.toHalfFloat, L = [], F = new Float32Array(nx * nz * 3);
    for (const d of m.deco) if (d.kind === 'hlamp') L.push([d.x, d.z, d.y, COL('#ffe2ae'), 0.42, 5]); else if (d.kind === 'clamp') L.push([d.x, d.z, d.y, COL('#ffeedd'), 0.85, 3]); else if (d.kind === 'flood') L.push([d.tx, d.tz, 26, COL('#bccbff'), 1.1, 5]);
    for (const [x, z, h, c, k, p] of L) for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) {
      const e = k * (h * h / (h * h + (ox + (a + 0.5) * cs - x) ** 2 + (oz + (b + 0.5) * cs - z) ** 2)) ** (p / 2 + 0.5); if (e < 0.004) continue;
      const o = (b * nx + a) * 3; F[o] += c.r * e; F[o + 1] += c.g * e; F[o + 2] += c.b * e;
    }
    // (a room under a ceiling keeps its own light: nothing from the floodlights outside)
    if (m.room) for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) { const x = ox + (a + 0.5) * cs; if (x < 101) continue; const o = (b * nx + a) * 3; let r = 0, g = 0, bl = 0; for (const [lx, lz, h, c, k, p] of L) { if (lx < 101) continue; const e = k * (h * h / (h * h + (x - lx) ** 2 + (oz + (b + 0.5) * cs - lz) ** 2)) ** (p / 2 + 0.5); r += c.r * e; g += c.g * e; bl += c.b * e; } F[o] = r; F[o + 1] = g; F[o + 2] = bl; }
    void ih;
    const out = new Uint16Array(nx * nz * 4); for (let i = 0; i < nx * nz; i++) { for (let q = 0; q < 3; q++) out[i * 4 + q] = hf(F[i * 3 + q] * 3); out[i * 4 + 3] = hf(1); }
    const t = new THREE.DataTexture(out, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.lm = t; this.U.uLm.value = t;
  }

  // ---------- the sun's shadow of the whole map ----------
  bake(group, sun) {
    const [W, D] = this.m.size, R = this.r, S = Math.min(this.hi ? 4096 : 2048, R.capabilities.maxTextureSize);
    const lo = this.low - 3, hi = Math.min(this.top + 2, 190), dir = this.sunDir;
    const L = new THREE.DirectionalLight(); L.castShadow = true;
    const mid = new THREE.Vector3(W / 2, (lo + hi) / 2, D / 2);
    // the smallest box, seen from the sun, with the whole map in it
    const cam = L.shadow.camera, q = new THREE.Matrix4().lookAt(dir, new THREE.Vector3(), new THREE.Vector3(0, 1, 0)).invert(), b = new THREE.Box3(), v = new THREE.Vector3();
    for (const x of [-6, W + 6]) for (const y of [lo, hi]) for (const z of [-6, D + 6]) b.expandByPoint(v.set(x, y, z).sub(mid).applyMatrix4(q));
    const e = Math.max(b.max.x, -b.min.x, b.max.y, -b.min.y), far = b.max.z - b.min.z + 20;
    Object.assign(cam, { left: -e, right: e, top: e, bottom: -e, near: 1, far });
    L.position.copy(mid).addScaledVector(dir, b.max.z + 10); L.target.position.copy(mid);
    L.shadow.mapSize.set(S, S);
    const rt = new THREE.WebGLRenderTarget(S, S, { format: THREE.RedFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false });
    const dt = rt.depthTexture = new THREE.DepthTexture(S, S, THREE.UnsignedShortType);
    dt.format = THREE.DepthFormat; dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter;
    L.shadow.map = rt; cam.updateProjectionMatrix();
    this.sm.push(rt);
    const blind = new THREE.WebGLRenderTarget(4, 4), eye = new THREE.PerspectiveCamera(1, 1, 0.1, 0.2);
    eye.position.set(0, -9000, 0); eye.updateMatrixWorld();
    const draw = () => {
      if (this.dead) return;
      // the map alone in a scene of its own, everything in it casting; the camera sees nothing: only the shadow is drawn
      const stage = new THREE.Scene(), home = group.parent, was = [], hid = [], live = sun.castShadow, on = R.shadowMap.enabled, auto = R.shadowMap.autoUpdate, tgt = R.getRenderTarget();
      group.traverse(o => {
        if (!o.isMesh) return;
        if (o.userData.moves || o.userData.noBake || o.material.transparent || o.frustumCulled === false) { hid.push([o, o.visible]); o.visible = false; } else { was.push([o, o.castShadow]); o.castShadow = o.userData.casts !== false; }
      });
      sun.castShadow = false;
      stage.add(group, L, L.target);
      R.shadowMap.enabled = true; R.shadowMap.autoUpdate = true;
      R.setRenderTarget(blind);
      R.render(stage, eye);
      R.setRenderTarget(tgt);
      R.shadowMap.enabled = on; R.shadowMap.autoUpdate = auto;
      stage.remove(group); if (home) home.add(group);
      for (const [o, c] of was) o.castShadow = c;
      for (const [o, c] of hid) o.visible = c;
      sun.castShadow = live;
    };
    draw();
    whenBack(R, draw);
    // (from the light's own box to 0 … 1)
    this.U.uSMm.value.copy(L.shadow.matrix);
    this.U.uSM.value = dt;
    const texel = 2 * e / S;
    this.U.uSMk.value.set(S, Math.max(0.05, texel * 1.4), (0.05 + texel * 0.8) / far, 1);
    this.range = far;
  }

  update(dt, t, cam) {
    this.U.uTn.value.y = t;
    if (cam) for (const p of this.lod) { const near = Math.hypot(p.x - cam.position.x, p.z - cam.position.z) < p.r + 130; p.fine.visible = near; p.plain.visible = !near; }
    for (const f of this.extra) f(dt, t, cam);
  }
  // (before the picture is drawn: mirrors)
  preRender(renderer, scene, cam) { for (const f of this.pre) f(renderer, scene, cam); }
  addMirror(y, opts) { const mr = new Mirror(this, y, opts); this.pre.push((r, s, c) => mr.render(r, s, c)); return mr; }
  dispose() {
    this.dead = true;
    for (const t of this.sm) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); }
    this.vis.dispose(); if (this.lm) this.lm.dispose();
  }

  // ---------- sunbeams ----------
  // for post.js: a small picture of the light caught by the haze between you and what you see
  get rays() {
    if (!this.hi || !this.K.rays) return null;
    const U = this.U;
    return {
      frag: `${PARS}
        uniform highp sampler2DShadow uSM; uniform mat4 uSMm; uniform vec4 uSMk; uniform highp sampler2D tDepth; uniform mat4 uInv; uniform float uRay; varying vec2 vUv;
        void main() {
          float z = texture2D(tDepth, vUv).x;
          vec4 p = uInv * vec4(vec3(vUv, z) * 2.0 - 1.0, 1.0); vec3 v = p.xyz / p.w - cameraPosition; float l = length(v); v /= l;
          float L = min(l, 170.0), j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))), sum = 0.0;
          const int N = 18;
          for (int i = 0; i < N; i++) {
            float a = (float(i) + j) / float(N), s = L * a * a; vec3 w = cameraPosition + v * s;     // (more looks close by)
            vec3 q = (uSMm * vec4(w, 1.0)).xyz;
            float on = q.x < 0.0 || q.y < 0.0 || q.x > 1.0 || q.y > 1.0 || q.z > 1.0 ? 1.0 : texture(uSM, vec3(q.xy, q.z - uSMk.z));
            float den = 0.35 + 1.4 * exp(-max(w.y - uFg.z, 0.0) / (uFg.w * 2.2));
            sum += on * den * L * 2.0 * a / float(N) * exp(-s * 0.012);
          }
          float c = max(dot(v, uSunD), 0.0), ph = 0.003 + 0.18 * pow(c, 5.0) + 1.1 * pow(c, 16.0);
          gl_FragColor = vec4(mix(uSunL, vec3(uSunL.g), 0.45) * (1.0 - exp(-sum * 0.02 * uRay)) * ph * 0.34, 1.0);
        }`,
      uniforms: { ...U, uRay: { value: this.K.rays }, uInv: { value: new THREE.Matrix4() }, tDepth: { value: null } },
      set(u, cam) { u.uInv.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse); u.cam = cam; },
    };
  }
}

// ---------- a mirror lying flat at height y ----------
// the world seen from under it. opts: { size: part of the screen's, only: a layer (only what is on it), blur (smaller copies for dull floors), near: from how far it is worth it, box: [x0, z0, x1, z1] }
const plane = new THREE.Plane(), clip = new THREE.Vector4(), qv = new THREE.Vector4(), fr = new THREE.Frustum(), pm = new THREE.Matrix4();
export class Mirror {
  constructor(look, y, opts = {}) {
    this.look = look; this.y = y; this.o = opts; this.hide = [];
    this.cam = new THREE.PerspectiveCamera();
    this.rt = new THREE.WebGLRenderTarget(16, 16, { colorSpace: THREE.SRGBColorSpace, generateMipmaps: !!opts.blur, minFilter: opts.blur ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter });
    look.sm.push(this.rt);
    this.matrix = new THREE.Matrix4();
    if (opts.box) { const [x0, z0, x1, z1] = opts.box; this.box = new THREE.Box3(new THREE.Vector3(x0, y - 0.1, z0), new THREE.Vector3(x1, y + 0.1, z1)); }
    if (opts.only != null) this.cam.layers.set(opts.only);
  }
  render(R, scene, cam) {
    const c = this.cam, y = this.y, o = this.o;
    this.on = cam.position.y > y + 0.02 && (!this.box || (this.box.distanceToPoint(cam.position) < (o.near || 1e9) && fr.setFromProjectionMatrix(pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)).intersectsBox(this.box)));
    if (!this.on) return;
    const s = R.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(16, Math.round(s.x * (o.size || 0.5))), h = Math.max(16, Math.round(s.y * (o.size || 0.5)));
    if (this.rt.width !== w || this.rt.height !== h) this.rt.setSize(w, h);
    // the same eye below the surface, looking up
    c.position.set(cam.position.x, 2 * y - cam.position.y, cam.position.z);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    f.y *= -1; u.y *= -1;
    c.up.copy(u); c.lookAt(f.add(c.position));
    c.near = cam.near; c.far = cam.far; c.updateMatrixWorld(); c.projectionMatrix.copy(cam.projectionMatrix);
    this.matrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    // (nothing under the surface may show: the camera's near side is laid along it)
    plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, y, 0)).applyMatrix4(c.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const p = c.projectionMatrix, E = p.elements;
    qv.set((Math.sign(clip.x) + E[8]) / E[0], (Math.sign(clip.y) + E[9]) / E[5], -1, (1 + E[10]) / E[14]);
    clip.multiplyScalar(2 / clip.dot(qv));
    E[2] = clip.x; E[6] = clip.y; E[10] = clip.z + 1; E[14] = clip.w;
    c.projectionMatrixInverse.copy(p).invert();
    const L = this.look, off = [...this.hide, ...L.blades, ...L.lod.map(p => p.fine)], was = off.map(m => m.visible), sky = L.skyMesh, sp = sky && sky.position.clone(), auto = R.shadowMap.autoUpdate, tgt = R.getRenderTarget();
    // (in the mirror: no blades of grass, and the plainer ground)
    for (const m of off) m.visible = false;
    for (const p of L.lod) p.plain.visible = true;
    if (sky) sky.position.copy(c.position);
    R.shadowMap.autoUpdate = false;
    R.setRenderTarget(this.rt); R.clear(); R.render(scene, c);
    R.setRenderTarget(tgt); R.shadowMap.autoUpdate = auto;
    off.forEach((m, i) => { m.visible = was[i]; });
    for (const p of L.lod) p.plain.visible = !p.fine.visible;
    if (sky) sky.position.copy(sp);
  }
}
export const GLSL = { PARS, CLOUDS, LIT };
