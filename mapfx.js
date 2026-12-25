// The detailed look of the 2v2 and deathmatch maps (graphics "Effects quality" Medium and up; Low keeps the plain look).
// It adds no objects and touches no collision: buildMapScene (mapview.js) builds the map as always, then dressFx() goes over it:
//   • light: worked out once for every half metre of the map (how much sky each spot sees and from where, and the colour the sunlit
//     ground and walls throw back), kept in two small 3D pictures the surfaces read: dark corners, soft shade under roofs, warm walls
//   • surfaces: surfaces.js' stones, bricks, planks, metal… laid out in real metres, with depth (and on High real parallax)
//   • wear: dust at the foot of walls, rain streaks under their tops, rust in patches, sand between stones, puddles where it's wet
//   • the sun's shadows on phones: one picture taken when the map loads (High and up keep the live ones)
//   • sky with clouds and a sun, glass that reflects it, haze, softer highlights (sunlit sand and snow don't burn out any more)
//   • snow showers on the winter maps (snowfall.js): weather() below = what the light, the sky, the haze and the crates do meanwhile
import * as THREE from 'three';
import { CELL } from './world.js';
import { whenBack } from './envmap.js';
import { surfacePainter, SURFACES } from './surfaces.js';
import { Snowfall } from './snowfall.js';

// per theme: dust (what gathers in corners and joints, how much), streaks under wall tops, under = what lies between the stones,
// wet = how much of the ground is puddles, clouds = how much of the sky they cover, expo = brightness
const LOOK = {
  desert: { dust: '#dcc292', much: 0.55, streak: 0.16, under: '#c9ab78', clouds: 0.30, haze: '#f3dcb2' },
  beach: { dust: '#ecdcb2', much: 0.55, streak: 0.12, under: '#d9c594', clouds: 0.34, expo: 0.86, haze: '#e6f1f6' },
  industrial: { dust: '#4f4a43', much: 0.42, streak: 0.34, under: '#55504a', wet: 0.42, clouds: 0.72, expo: 1.3, haze: '#cfd4d8' },
  snow: { dust: '#f3f7fb', much: 0.85, streak: 0.10, under: '#dfe6ee', clouds: 0.46, expo: 0.88, haze: '#e6edf4', snow: 1 },
  harbour: { dust: '#4d4a40', much: 0.40, streak: 0.32, under: '#5d574c', wet: 0.46, clouds: 0.55, expo: 1.25, haze: '#d9e2e7' },
  village: { dust: '#c8b48e', much: 0.34, streak: 0.20, under: '#a8946e', clouds: 0.28, haze: '#f1e2c6' },
  tuscan: { dust: '#cdbb98', much: 0.26, streak: 0.16, under: '#ab9873', clouds: 0.30, haze: '#f1e8d6' },
  quarry: { dust: '#d8ccb2', much: 0.52, streak: 0.16, under: '#b9ab8c', clouds: 0.26, haze: '#eee2c9' },
  railyard: { dust: '#5e554a', much: 0.44, streak: 0.30, under: '#5f564c', wet: 0.26, clouds: 0.44, expo: 1.3, haze: '#ecd8bd' },
};
const RUST = '#74421f', STONE = '#a59a86', MORTAR = '#a39a8c', GROUT = '#94826c';

// which surface each material gets: [walls, tops] by its texture kind (theme.mats[…][0]); by name where that isn't enough
const KIND = {
  blocks: ['blocks', 'flags'], brick: ['brick', 'concrete'], plaster: ['plaster', 'plaster'], oldplaster: ['oldplaster', 'flags'],
  concrete: ['panel', 'concrete'], sand: ['sand', 'sand'], cobble: ['cobble', 'cobble'], setts: ['setts', 'setts'], rubble: ['rubble', 'rubble'],
  crate: ['planks', 'planks'], planks: ['planks', 'planks'], cotto: ['cotto', 'cotto'], metal: ['metal', 'metal'], ply: ['ply', 'ply'],
};
const NAMED = { pillar: { metal: ['steel', 'steel'] }, slab: { metal: ['tread', 'tread'] }, stairs: { metal: ['tread', 'tread'], blocks: ['flags', 'flags'] }, machine: { metal: ['steel', 'steel'] }, steps: { blocks: ['flags', 'flags'] } };
// a map material (its name, its [kind, colour]) → [kind for its sides, kind for its tops]
export function fxKinds(name, spec, themeName) {
  const k = (NAMED[name] && NAMED[name][spec[0]]) || KIND[spec[0]] || (SURFACES[spec[0]] ? [spec[0], spec[0]] : ['plain', 'plain']);
  if (themeName === 'snow') { if (spec[0] === 'sand') return ['snow', 'snow']; if (name === 'building') return ['planks', 'snow']; }
  return k;
}
const groundKind = (kind, themeName) => (themeName === 'snow' ? 'snow' : themeName === 'railyard' ? 'gravel' : themeName === 'harbour' ? 'setts' : kind === 'blocks' ? 'flags' : kind);
const underOf = (kind, L) => ({ brick: MORTAR, metal: RUST, steel: RUST, tread: RUST, drum: RUST, plaster: STONE, oldplaster: STONE, rubble: MORTAR, terracotta: GROUT, cotto: GROUT })[kind] || L.under;
// how worn the corners of walls and the edges of their tops are (how far in from the edge, m)
const WORN = { blocks: 0.034, brick: 0.016, plaster: 0.016, oldplaster: 0.026, rubble: 0.045, panel: 0.018, concrete: 0.018, flags: 0.024, planks: 0.007, sand: 0.05, snow: 0.07 };

// ---------- light, worked out once ----------
const lin = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
// directions evenly over the upper half of the sky (towards the light), with how much sky each stands for
function skyDirs(n) {
  const out = [];
  for (let i = 0; i < n; i++) { const y = (i + 0.5) / n, a = i * 2.39996 + 0.31, r = Math.sqrt(1 - y * y); out.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.5 / n]); }
  return out;
}
// S = { sun: [x, y, z] towards it, sunE: [r, g, b] (light it gives a surface facing it), sky: [r, g, b] (a surface facing an open sky) }
export function bakeLight(world, theme, groundCol, S, fine) {
  const nx = world.w, nz = world.h, H = 0.5;
  let top = 3;
  const seen = (s) => s.m[0] !== '_' || s.m === '_stone' || s.m === '_roof';
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) for (const s of world.cellSpans(ix, iz)) if (seen(s) && s.y1 > top) top = s.y1;
  const ny = Math.min(28, Math.ceil(top / H) + 2);
  const PX = nx + 2, PZ = nz + 2, PY = ny + 2, N = PX * PZ * PY, sX = 1, sZ = PX, sY = PX * PZ;
  const at = (x, y, z) => (x + 1) + (z + 1) * sZ + (y + 1) * sY;
  // what fills each half metre: 0 = air, else the colour's number
  const what = new Uint8Array(N), cols = [[0, 0, 0], lin(groundCol)], ids = new Map();
  const colId = (s) => {
    const key = `${s.m}|${s.house == null ? '' : s.house}`;
    if (!ids.has(key)) {
      const c = lin((theme.mats[s.m] || theme.mats.wall)[1]);
      if (s.house != null && world.houses[s.house]) { const h = lin(world.houses[s.house].color || '#ffffff'); for (let k = 0; k < 3; k++) c[k] *= h[k]; }
      if (cols.length > 254) return 2;
      cols.push(c); ids.set(key, cols.length - 1);
    }
    return ids.get(key);
  };
  for (let z = -1; z <= nz; z++) for (let x = -1; x <= nx; x++) what[at(x, -1, z)] = 1;      // the ground
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) for (const s of world.cellSpans(ix, iz)) {
    if (!seen(s)) continue;
    const c = s.prop >= 0 ? 1 : colId(s);
    let any = false;
    for (let j = Math.max(0, Math.floor(s.y0 / H)); j < ny && j * H < s.y1; j++) if (Math.min(s.y1, j * H + H) - Math.max(s.y0, j * H) >= 0.26) { what[at(ix, j, iz)] = c; any = true; }
    if (!any) { const j = Math.floor((s.y0 + s.y1) / 2 / H); if (j >= 0 && j < ny) what[at(ix, j, iz)] = c; }
  }
  // light coming from direction d, carried through the open half metres one layer at a time (soft, as each step blends four)
  const V0 = new Float32Array(N), Vx = new Float32Array(N), Vy = new Float32Array(N), Vz = new Float32Array(N), vis = new Float32Array(N);
  const step = [sX, sY, sZ], size = [nx, ny, nz];
  const sweep = (d, add) => {
    vis.fill(1);
    const ab = d.map(Math.abs), a = ab[0] > ab[1] ? (ab[0] > ab[2] ? 0 : 2) : (ab[1] > ab[2] ? 1 : 2), b = a === 0 ? 1 : 0, c = a === 2 ? 1 : 2;
    const sg = d[a] > 0 ? 1 : -1, ob = d[b] / ab[a], oc = d[c] / ab[a], ib = Math.min(0, Math.floor(ob)), ic = Math.min(0, Math.floor(oc)), fb = ob - ib, fc = oc - ic;
    const sa = step[a], sb = step[b], sc = step[c], o00 = sg * sa + ib * sb + ic * sc, o10 = o00 + sb, o01 = o00 + sc, o11 = o01 + sb;
    const w00 = (1 - fb) * (1 - fc), w10 = fb * (1 - fc), w01 = (1 - fb) * fc, w11 = fb * fc, w = d[3], wx = w * d[0], wy = w * d[1], wz = w * d[2];
    const base = sX + sY + sZ;
    for (let k = 0; k < size[a]; k++) {
      const la = base + (sg > 0 ? size[a] - 1 - k : k) * sa;
      for (let j = 0; j < size[c]; j++) {
        let i = la + j * sc;
        for (let q = 0; q < size[b]; q++, i += sb) {
          if (what[i]) { vis[i] = 0; continue; }
          const v = w00 * vis[i + o00] + w10 * vis[i + o10] + w01 * vis[i + o01] + w11 * vis[i + o11];
          vis[i] = v;
          if (add && v > 0.003) { V0[i] += v * w; Vx[i] += v * wx; Vy[i] += v * wy; Vz[i] += v * wz; }
        }
      }
    }
  };
  for (const d of skyDirs(fine ? 30 : 18)) sweep(d, true);
  sweep([...S.sun, 0], false);
  const sunV = vis;
  // the light thrown back: along 26 straight ways, each open half metre takes what the one before it had, or, at a wall, what that wall shines
  const R = [0, 1, 2].map(() => new Float32Array(N)), B = [0, 1, 2].map(() => new Float32Array(N)), By = new Float32Array(N);
  const [r0, r1, r2] = R, [b0, b1, b2] = B, SE = S.sunE, SK = S.sky;
  for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {      // (dx, dy, dz) = where we look
    if (!dx && !dy && !dz) continue;
    const len = Math.hypot(dx, dy, dz), w = (len < 1.1 ? 0.0476 : len < 1.5 ? 0.0381 : 0.0321), o = dx * sX + dy * sY + dz * sZ, uy = dy / len;
    r0.fill(0); r1.fill(0); r2.fill(0);
    const ys = dy > 0 ? [ny - 1, -1, -1] : [0, ny, 1], zs = dz > 0 ? [nz - 1, -1, -1] : [0, nz, 1], xs = dx > 0 ? [nx - 1, -1, -1] : [0, nx, 1];
    for (let y = ys[0]; y !== ys[1]; y += ys[2]) for (let z = zs[0]; z !== zs[1]; z += zs[2]) for (let x = xs[0], i = at(x, y, z); x !== xs[1]; x += xs[2], i += xs[2]) {
      if (what[i]) continue;
      const q = i + o; let a, b, c;
      if (what[q]) {
        // the side of it we see: the ground or ceiling if there is one straight that way, else the wall
        let n0 = 0, n1 = 0, n2 = 0;
        if (dy && what[i + dy * sY]) n1 = -dy; else if (dx && what[i + dx * sX]) n0 = -dx; else if (dz && what[i + dz * sZ]) n2 = -dz; else { n0 = -dx / len; n1 = -dy / len; n2 = -dz / len; }
        const su = sunV[i] * Math.max(0, n0 * S.sun[0] + n1 * S.sun[1] + n2 * S.sun[2]), sk = Math.max(0, V0[i] + 2 * (Vx[i] * n0 + Vy[i] * n1 + Vz[i] * n2)), al = cols[what[q]];
        a = al[0] * (su * SE[0] + sk * SK[0]); b = al[1] * (su * SE[1] + sk * SK[1]); c = al[2] * (su * SE[2] + sk * SK[2]);
      } else { a = r0[q]; b = r1[q]; c = r2[q]; }
      r0[i] = a; r1[i] = b; r2[i] = c;
      b0[i] += a * w; b1[i] += b * w; b2[i] += c * w; By[i] += (a + b + c) * w * uy;
    }
  }
  // the pictures; inside walls: the darkest open neighbour (so a dark room never glows along its walls)
  const T1 = new Uint8Array(nx * ny * nz * 4), T2 = new Uint8Array(nx * ny * nz * 4), done = new Uint8Array(N), src = new Int32Array(N);
  for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const i = at(x, y, z); src[i] = i; done[i] = what[i] ? 0 : 1; }
  const six = [sX, -sX, sZ, -sZ, sY, -sY];
  for (let pass = 1; pass <= 2; pass++) for (let y = 0; y < ny; y++) for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const i = at(x, y, z); if (done[i]) continue;
    let best = 9, bi = -1;
    for (const o of six) { const q = i + o; if (done[q] && done[q] <= pass && V0[src[q]] + b1[src[q]] < best) { best = V0[src[q]] + b1[src[q]]; bi = src[q]; } }
    if (bi >= 0) { src[i] = bi; done[i] = pass + 1; }
  }
  const to8 = (v) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));
  let k = 0;
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, k += 4) {
    const i = src[at(x, y, z)];
    T1[k] = to8(Vx[i] * 2 + 0.5); T1[k + 1] = to8(Vy[i] * 2 + 0.5); T1[k + 2] = to8(Vz[i] * 2 + 0.5); T1[k + 3] = to8(V0[i] * 2);
    const l = b0[i] + b1[i] + b2[i];
    T2[k] = to8(Math.sqrt(b0[i])); T2[k + 1] = to8(Math.sqrt(b1[i])); T2[k + 2] = to8(Math.sqrt(b2[i])); T2[k + 3] = to8((l > 1e-5 ? By[i] / l : 0) + 0.5);
  }
  const tex = (data) => { const t = new THREE.Data3DTexture(data, nx, ny, nz); t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true; return t; };
  return { a: tex(T1), b: tex(T2), size: [nx * CELL, ny * H, nz * CELL] };
}
// how far each quarter metre of the ground is from the nearest wall, crate or barrel (0 … 2 m): dirt and shade gather there
function groundPicture(world) {
  const nx = world.w * 2, nz = world.h * 2, d = new Float32Array(nx * nz).fill(9);
  for (let iz = 0; iz < world.h; iz++) for (let ix = 0; ix < world.w; ix++) {
    if (world.cellSpans(ix, iz).some(s => s.prop < 0 && s.m !== '_rail' && s.m !== '_pot' && s.m !== '_bucket' && s.y0 < 0.3 && s.y1 > 0.15)) for (let k = 0; k < 4; k++) d[(iz * 2 + (k >> 1)) * nx + ix * 2 + (k & 1)] = -0.125;
  }
  // two sweeps of an ordinary distance count (in metres, 0.25 a step)
  const q = 0.25, r = q * Math.SQRT2;
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { const i = z * nx + x; let v = d[i]; if (x) v = Math.min(v, d[i - 1] + q); if (z) { v = Math.min(v, d[i - nx] + q); if (x) v = Math.min(v, d[i - nx - 1] + r); if (x < nx - 1) v = Math.min(v, d[i - nx + 1] + r); } d[i] = v; }
  for (let z = nz - 1; z >= 0; z--) for (let x = nx - 1; x >= 0; x--) { const i = z * nx + x; let v = d[i]; if (x < nx - 1) v = Math.min(v, d[i + 1] + q); if (z < nz - 1) { v = Math.min(v, d[i + nx] + q); if (x < nx - 1) v = Math.min(v, d[i + nx + 1] + r); if (x) v = Math.min(v, d[i + nx - 1] + r); } d[i] = v; }
  for (const p of world.props) {
    const round = p.type === 'barrel', cx = (p.x0 + p.x1) / 2, cz = (p.z0 + p.z1) / 2;
    if (p.type === 'truck' || p.type === 'cart') continue;
    for (let z = Math.max(0, Math.floor((p.z0 - 1.2) * 4)); z < Math.min(nz, (p.z1 + 1.2) * 4); z++) for (let x = Math.max(0, Math.floor((p.x0 - 1.2) * 4)); x < Math.min(nx, (p.x1 + 1.2) * 4); x++) {
      const px = (x + 0.5) / 4, pz = (z + 0.5) / 4, ax = Math.max(p.x0 - px, px - p.x1), az = Math.max(p.z0 - pz, pz - p.z1);
      const v = round ? Math.hypot(px - cx, pz - cz) - 0.42 : Math.min(Math.max(ax, az), 0) + Math.hypot(Math.max(ax, 0), Math.max(az, 0));
      const i = z * nx + x; if (v < d[i]) d[i] = v;
    }
  }
  const data = new Uint8Array(nx * nz);
  for (let i = 0; i < data.length; i++) data[i] = Math.max(0, Math.min(255, Math.round((d[i] + 0.25) / 2.25 * 255)));
  const t = new THREE.DataTexture(data, nx, nz, THREE.RedFormat, THREE.UnsignedByteType);
  t.minFilter = t.magFilter = THREE.LinearFilter; t.unpackAlignment = 1; t.needsUpdate = true;
  return t;
}

// ---------- the shader pieces put into three.js' own Lambert material ----------
const SKY_GLSL = /* glsl */`
  uniform vec3 uSkyTop, uSkyHor, uSunDir, uSunCol; uniform float uClouds, uTime; uniform sampler2D uNz;
  float fxCloud(vec2 q, float cover) {
    float n = texture2D(uNz, q + uTime * 0.00045).r * 0.62 + texture2D(uNz, q * 2.7 + vec2(0.31, 0.17) + uTime * 0.0007).g * 0.26 + texture2D(uNz, q * 7.3 - uTime * 0.0009).b * 0.12;
    return smoothstep(0.655 - cover * 0.30, 0.80 - cover * 0.22, n);
  }
`;
const PARS = /* glsl */`
  ${SKY_GLSL}
  uniform sampler2D uSa, uSb, uGr; uniform highp sampler3D uVa, uVb;
  uniform vec4 uWater; uniform float uWaterY;
  #ifdef FX_WATER
    uniform sampler2D uRefl; uniform mat4 uReflMat; uniform float uReflOn;
  #endif
  uniform vec3 uVs, uGrS, uUnder, uDust, uSkyE, uMin, uHaze; uniform vec4 uWear; uniform vec3 uTile; uniform float uBounce, uGloss, uBump, uExpo, uWorn; uniform vec4 uDeep;
  #ifdef FX_EDGE
    varying vec4 vEdge;
  #endif
  #ifdef FX_UV
    varying vec2 vFxUv;
  #endif
  #ifdef FX_FRESH
    uniform float uFresh; uniform highp sampler2D uTop; uniform vec4 uTopBox; uniform vec2 uTopTall;      // (uTop: how high the topmost thing is, everywhere)
  #endif
  #ifdef FX_SUN
    uniform highp sampler2DShadow uSunMap; uniform mat4 uSunMat; uniform float uSunTexel;
  #endif
  float fxGloss, fxCav, fxVis, fxWet, fxSelf, fxSunK; vec3 fxAmb, fxNw, fxPw, fxSpec, fxShift;
  #ifdef FX_DEEP
    float fxHigh(vec2 q, float l) { return textureLod(uSb, q, l).a; }
  #endif
  float fxSunShade() {
    #ifdef FX_SUN
      vec3 p = (uSunMat * vec4(fxPw + fxShift + fxNw * 0.07, 1.0)).xyz * 0.5 + 0.5; p.z -= 0.0011;
      if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
      float t = uSunTexel * 0.9;
      return 0.25 * (texture(uSunMap, p + vec3(-t, -t * 0.4, 0.0)) + texture(uSunMap, p + vec3(t * 0.4, -t, 0.0)) + texture(uSunMap, p + vec3(t, t * 0.4, 0.0)) + texture(uSunMap, p + vec3(-t * 0.4, t, 0.0)));
    #else
      return 1.0;
    #endif
  }
  // the usual light from a lamp or the sun, and a highlight where the surface is shiny
  void RE_Direct_Fx( const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in LambertMaterial material, inout ReflectedLight reflectedLight ) {
    float nl = dot( geometryNormal, directLight.direction );
    #ifdef FX_SNOW
      float nw = max((nl + 0.22) / 1.22, 0.0); vec3 li = mix(vec3(nw), vec3(max(nl, 0.0)), vec3(0.45, 0.72, 1.0));      // light goes a little way into snow and comes out bluish round the shadow's edge
      reflectedLight.directDiffuse += mix(li, vec3(max(nl, 0.0)), 0.35) * directLight.color * BRDF_Lambert( material.diffuseColor ) * mix(1.0, fxCav, 0.45);
    #else
      reflectedLight.directDiffuse += max(nl, 0.0) * directLight.color * BRDF_Lambert( material.diffuseColor ) * mix(1.0, fxCav, 0.45);
    #endif
    if (nl > 0.0) {
      vec3 h = normalize( directLight.direction + geometryViewDir ); float e = exp2(3.0 + 6.5 * fxGloss);
      reflectedLight.directSpecular += directLight.color * (pow( max( dot( geometryNormal, h ), 0.0 ), e ) * (e + 8.0) * 0.012 * fxGloss * fxGloss * smoothstep(0.0, 0.1, nl));
    }
  }
  #undef RE_Direct
  #define RE_Direct RE_Direct_Fx
  // what a shiny surface sees: the sky and its clouds, darker below the roofs round about
  vec3 fxMirror(vec3 r) {
    float up = max(r.y, 0.0); vec3 c = mix(uSkyHor, uSkyTop, pow(up, 0.6));
    c = mix(c, uSkyHor * 1.08, fxCloud(r.xz / (up + 0.22) * 0.06 + fxPw.xz * 0.0006, uClouds) * smoothstep(0.03, 0.2, up) * 0.8);
    float a = atan(r.z, r.x), line = 0.08 + 0.34 * abs(texture2D(uNz, vec2(floor(a * 9.0) * 0.137, 0.13)).b - 0.4);
    vec3 far = uSkyHor * vec3(0.36, 0.33, 0.31) * (0.55 + 0.9 * smoothstep(-0.25, 0.25, r.y)) * (0.8 + 0.4 * texture2D(uNz, vec2(a * 1.7, r.y * 2.2)).g);
    return mix(far, c, smoothstep(line - 0.012, line + 0.02, r.y));
  }
`;
const SURF = /* glsl */`
  fxPw = cameraPosition - (vec4(vViewPosition, 0.0) * viewMatrix).xyz;
  fxNw = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
  float fxLean = 0.0, fxDist = length(vViewPosition); fxGloss = 0.10 * uGloss; fxCav = 1.0; fxWet = 0.0; fxSelf = 1.0; fxSunK = -1.0; fxShift = vec3(0.0); vec3 fxGeoN = fxNw;
  vec3 fxA = abs(fxNw); vec2 fxU; vec3 fxT, fxB; bool fxFlat = fxA.y > 0.72;
  if (fxFlat) { fxU = fxPw.xz; fxT = vec3(1.0, 0.0, 0.0); fxB = vec3(0.0, 0.0, 1.0); }
  else if (fxA.x > fxA.z) { fxU = fxPw.zy; fxT = vec3(0.0, 0.0, 1.0); fxB = vec3(0.0, 1.0, 0.0); }
  else { fxU = fxPw.xy; fxT = vec3(1.0, 0.0, 0.0); fxB = vec3(0.0, 1.0, 0.0); }
  // along the wall, the way its corners are counted (from its left end to its right end, seen from outside)
  vec3 fxSide = vec3(fxGeoN.z, 0.0, -fxGeoN.x);
  vec4 fxN1 = texture2D(uNz, fxU / 17.0), fxN2 = texture2D(uNz, fxU / 4.7 + 0.37);
  #ifdef FX_KIND
    #ifdef FX_UV
      vec2 fxQ = vFxUv * uTile.xy, fxScale = vec2(1.0);
      { vec3 px = dFdx(fxPw), py = dFdy(fxPw); vec2 ux = dFdx(vFxUv), uy = dFdy(vFxUv); float dt = ux.x * uy.y - ux.y * uy.x;
        if (abs(dt) > 1e-12) { fxT = (px * uy.y - py * ux.y) / dt; fxB = (py * ux.x - px * uy.x) / dt; fxScale = 1.0 / max(vec2(length(fxT), length(fxB)), 1e-3); fxT *= fxScale.x; fxB *= fxScale.y; } }
    #else
      vec2 fxQ = fxU * uTile.xy;
      #ifdef FX_TURN
        if (!fxFlat) { fxQ = fxQ.yx; vec3 t = fxT; fxT = fxB; fxB = t; }      // boards standing up
      #endif
    #endif
    #ifdef FX_DEEP
      // real depth: follow the line of sight down between the stones until it meets one (uDeep.x = how deep the joints are, .y = as far away as this)
      if (fxDist < uDeep.y) {
        vec2 sc = uTile.xy; float fade = smoothstep(uDeep.y, uDeep.y * 0.6, fxDist), deep = uDeep.x * fade;
        #ifdef FX_UV
          sc *= fxScale;
        #endif
        #ifdef FX_TURN
          if (!fxFlat) sc = sc.yx;
        #endif
        vec2 gx = dFdx(fxQ), gy = dFdy(fxQ); float lod = max(log2(max(length(gx), length(gy)) * float(textureSize(uSb, 0).x)) - 0.6, 0.6);      // (a little soft, or the stones' edges fray right in front of your nose)
        vec3 vd = normalize(cameraPosition - fxPw); float vn = max(dot(vd, fxNw), 0.20); vec2 side = -vec2(dot(vd, fxT), dot(vd, fxB)) / vn * deep, dir = side * sc;
        float n = ceil(mix(float(FX_STEPS), float(FX_STEPS) * 0.4, vn) * (0.4 + 0.6 * fade)), st = 1.0 / n, lay = 0.0, gap = 1.0 - fxHigh(fxQ, lod), was = gap; bool hit = gap < 0.004;
        if (!hit) for (float i = 1.0; i <= float(FX_STEPS); i++) {
          lay = i * st; gap = 1.0 - fxHigh(fxQ + dir * lay, lod) - lay;
          if (gap <= 0.0 || lay >= 1.0) break;
          was = gap;
        }
        if (!hit) { lay = clamp(lay - st * clamp(-gap / max(was - gap, 1e-4), 0.0, 1.0), 0.0, 1.0); }
        vec2 q = fxQ + dir * lay;
        #if FX_STEPS > 10
          { float g2 = 1.0 - fxHigh(q, lod) - lay; lay = clamp(lay + g2 * 0.5, 0.0, 1.0); q = fxQ + dir * lay; }
        #endif
        // and from there up towards the sun: does the next stone stand in its way?
        float ln = dot(uSunDir, fxNw); vec2 ls = vec2(dot(uSunDir, fxT), dot(uSunDir, fxB)) / max(ln, 0.16) * deep;
        // where the light that falls on this spot came through the wall's face: big shadows bend over the stones too
        fxShift = fxT * (side.x * lay + ls.x * lay) + fxB * (side.y * lay + ls.y * lay);
        #ifdef FX_SUN
          fxSunK = ln > 0.0 ? fxSunShade() : 0.0;
        #else
          fxSunK = 1.0;
        #endif
        if (ln > 0.0 && lay > 0.03 && fxSunK > 0.02) {
          float sh = 0.0, low = 1.0 - lay;
          for (float i = 0.0; i < float(FX_RAYS); i++) { float u = (i + 0.7) / float(FX_RAYS); u *= u * 0.45 + 0.55; sh = max(sh, (fxHigh(q + ls * sc * u * lay, lod) - low - u * lay) * (1.25 - u)); }
          fxSelf = 1.0 - smoothstep(0.02, 0.16, sh) * 0.92 * fade;
        }
        fxQ = q;
      }
    #endif
    vec4 fxS = texture2D(uSa, fxQ), fxR = texture2D(uSb, fxQ);
    float fxM = fxS.a;
    #ifdef FX_RUST
      fxM *= smoothstep(0.44, 0.60, fxN1.y * 0.7 + fxN2.x * 0.3 + uTile.z);
    #endif
    vec3 fxMul = fxS.rgb * fxS.rgb * 2.0;
    #ifdef FX_LOOSE
      // sand and dust between the stones: more of it in some places, and along the walls
      fxM = clamp(fxM + smoothstep(0.52, 0.72, fxN1.x) * 0.35 * fxM, 0.0, 1.0);
    #endif
    diffuseColor.rgb = mix(diffuseColor.rgb * fxMul, uUnder * (0.80 + 0.40 * fxS.g), fxM);
    fxCav = fxR.b;
    #ifdef FX_HIGH
      fxCav *= mix(0.72, 1.0, smoothstep(0.0, 0.55, fxR.a));
      fxGloss = mix(uDeep.z, uDeep.w, smoothstep(0.35, 0.95, fxR.a)) * (1.0 - 0.8 * fxM) * uGloss;
    #else
      fxGloss = fxR.a * uGloss;
    #endif
    vec2 fxBump = (fxR.xy * 2.0 - 1.0) * uBump;
    fxNw = normalize(fxT * fxBump.x + fxB * fxBump.y + fxNw * sqrt(max(0.05, 1.0 - dot(fxBump, fxBump))));
    fxLean = dot(fxNw - fxGeoN, normalize(vec3(uSunDir.x * 0.55, 0.85, uSunDir.z * 0.55)));
  #endif
  #if defined(FX_EDGE) && defined(FX_WORN)
    // corners and top edges are knocked round: the light catches them, and here and there a piece is gone
    if (!fxFlat && fxDist < 30.0 && min(min(vEdge.z, vEdge.w), vEdge.y - fxPw.y) < uWorn * 3.6) {
      float bite = texture2D(uNz, fxPw.xy * 0.9 + fxPw.z * 0.77).w, bite2 = texture2D(uNz, fxPw.zy * 0.31 + fxPw.x * 0.23).z, r = uWorn * (0.35 + 1.1 * bite + 2.2 * smoothstep(0.56, 0.72, bite2));
      float el = 1.0 - clamp(vEdge.z / r, 0.0, 1.0), er = 1.0 - clamp(vEdge.w / r, 0.0, 1.0), up = 1.0 - clamp((vEdge.y - fxPw.y) / r, 0.0, 1.0), k = max(max(el, er), up);
      if (k > 0.0) { fxNw = normalize(fxNw + fxSide * ((er * er - el * el) * 0.9) + vec3(0.0, up * up * 0.9, 0.0)); diffuseColor.rgb *= 1.0 + 0.10 * k; fxCav = mix(fxCav, 1.0, k * 0.4); fxSelf = mix(fxSelf, 1.0, k * 0.5); }
    }
  #endif
  // no two places the same: big soft differences in tone
  diffuseColor.rgb *= (0.86 + 0.28 * fxN1.x) * (0.93 + 0.14 * fxN2.y) * mix(vec3(1.025, 1.0, 0.97), vec3(0.98, 1.0, 1.03), fxN1.z);
  // light: the sky this spot sees, and what comes back from sunlit walls and ground
  #ifndef FX_FAR
    vec3 fxVq = (fxPw + fxGeoN * 0.27) * uVs; vec4 fxVa = texture(uVa, fxVq), fxVb = texture(uVb, fxVq);
    vec3 fxV1 = (fxVa.rgb - 0.5) * 0.5; float fxV0 = fxVa.a * 0.5; fxVis = clamp(fxV0 * 2.0, 0.0, 1.0);
    float fxSky = max(fxV0 + 2.0 * dot(fxV1, fxNw), 0.0);
    fxAmb = uSkyE * fxSky * (1.0 + 0.18 * dot(fxNw.xz, uSunDir.xz)) + fxVb.rgb * fxVb.rgb * uBounce * max(1.0 + 2.0 * (fxVb.a - 0.5) * fxNw.y, 0.0) + uMin;
  #else
    fxVis = 1.0; fxAmb = uSkyE * (0.62 + 0.38 * fxNw.y) + uMin;
  #endif
  // in the shade too the light comes from above: the tops of stones catch it, their undersides don't
  fxAmb *= clamp(1.0 + 0.62 * fxLean, 0.35, 1.45);
  #ifndef FX_BARE
    // dirt: along the foot of walls, on the ground beside them, streaks where the rain runs down
    float fxDirt = 0.0, fxTouch = 1.0;
    #ifdef FX_EDGE
      if (!fxFlat) {
        float foot = fxPw.y - vEdge.x, drop = vEdge.y - fxPw.y;
        if (foot >= 0.0 && foot < 3.0) { fxDirt = smoothstep(0.95, 0.0, foot + (fxN2.x - 0.5) * 1.1 + (fxN2.w - 0.5) * 0.35) * 0.85; fxTouch = 1.0 - 0.42 * exp(-foot * 7.0); }
        if (drop >= 0.0 && drop < 6.0) {
          float run = texture2D(uNz, vec2((fxU.x + 3.0) * 0.21, fxPw.y * 0.012)).w * 0.6 + texture2D(uNz, vec2(fxU.x * 0.53, fxPw.y * 0.02 + 0.4)).z * 0.4;
          diffuseColor.rgb *= 1.0 - uWear.y * smoothstep(0.46, 0.68, run) * exp(-drop * 0.55) * 1.7 - uWear.y * 0.55 * exp(-drop * 5.0);
        }
      }
    #endif
    if (fxFlat && fxPw.y < 0.065 && fxNw.y > 0.0) {
      float dw = texture2D(uGr, fxPw.xz * uGrS.xy).r * 2.25 - 0.25;
      fxDirt = smoothstep(0.80, 0.0, dw + (fxN2.x - 0.5) * 1.1 + (fxN2.w - 0.5) * 0.3); fxTouch = 1.0 - 0.46 * exp(-max(dw, 0.0) * 6.5);
      #ifdef FX_WET
        // puddles in the low places: a dark damp rim, then a sheet of water that shows the sky
        float dip = texture2D(uNz, fxPw.xz / 21.0 + 0.61).x * 0.55 + fxN2.y * 0.18 + fxN1.z * 0.27 - (1.0 - fxCav) * 0.04, th = 0.600 - 0.16 * uWear.z, wetk = smoothstep(0.15, 0.5, fxVis) * smoothstep(0.1, 0.5, dw);
        float damp = smoothstep(th - 0.085, th - 0.01, dip) * wetk; fxWet = smoothstep(th - 0.006, th + 0.012, dip) * wetk;
        diffuseColor.rgb *= 1.0 - 0.44 * damp - 0.24 * fxWet; fxGloss = mix(fxGloss, 0.62, damp * 0.8); fxDirt *= 1.0 - damp;
        vec2 rp = (texture2D(uNz, fxPw.xz * 0.21 + uTime * 0.011).xy + texture2D(uNz, fxPw.zx * 0.27 - uTime * 0.013).yx - 1.0) * 0.045;
        fxNw = normalize(mix(fxNw, vec3(rp.x, 1.0, rp.y), fxWet)); fxCav = mix(fxCav, 1.0, fxWet);
      #endif
    }
    // the wet line on a canal's walls
    if (uWaterY > 0.0 && fxPw.x > uWater.x && fxPw.z > uWater.y && fxPw.x < uWater.z && fxPw.z < uWater.w) {
      float wl = 1.0 - smoothstep(uWaterY + 0.02, uWaterY + 0.16 + 0.22 * fxN2.x, fxPw.y);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.50, 0.55, 0.46), wl); fxGloss = mix(fxGloss, 0.6, wl); fxDirt *= 1.0 - wl;
      if (fxFlat && fxPw.y < uWaterY) { vec2 cq = fxPw.xz * 0.115; float ca = texture2D(uNz, cq + uTime * 0.011).y - texture2D(uNz, cq.yx * 1.13 - uTime * 0.009).x; fxAmb *= 1.0 + 1.5 * exp(-ca * ca * 900.0); }
    }
    #ifdef FX_SNOW
      fxDirt = 0.0;
    #endif
    fxDirt *= uWear.x * (0.72 + 0.5 * fxN2.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, uDust * (0.86 + 0.28 * fxN2.y), clamp(fxDirt * mix(1.0, 0.82 + 0.5 * (1.0 - fxCav), 0.7), 0.0, 0.92)); fxGloss *= 1.0 - 0.7 * min(fxDirt, 1.0);
    fxAmb *= fxTouch;
  #endif
  #ifdef FX_FRESH
    // it has been snowing: a thin white layer on whatever lies open to the sky, first in patches, and in patches it goes again
    if (uFresh > 0.001 && fxGeoN.y > 0.5) {
      vec2 tq = (fxPw.xz + (fxN2.wx - 0.5) * 0.35 - uTopBox.xy) * uTopBox.zw; float over = uTopTall.x - texture2D(uTop, vec2(tq.x, 1.0 - tq.y)).r * uTopTall.y - fxPw.y;
      float th = mix(0.80, 0.16, uFresh), lie = smoothstep(th, th + 0.13, fxN2.x * 0.45 + fxN1.y * 0.25 + texture2D(uNz, fxU * 0.83).z * 0.30) * smoothstep(0.55, 0.82, fxGeoN.y) * (1.0 - smoothstep(0.12, 0.35, over));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.84, 0.90) * (0.93 + 0.14 * fxN2.z), lie * 0.94);
      fxNw = normalize(mix(fxNw, fxGeoN, lie * 0.8)); fxCav = mix(fxCav, 1.0, lie * 0.8); fxGloss = mix(fxGloss, 0.12, lie);
    }
  #endif
  fxAmb *= fxCav;
  #ifdef FX_WATER
    { vec2 wq = fxPw.xz * 0.19; vec4 w1 = texture2D(uNz, wq + vec2(uTime * 0.013, uTime * 0.006)), w2 = texture2D(uNz, wq.yx * 1.7 - vec2(uTime * 0.017, uTime * 0.009)), w3 = texture2D(uNz, wq * 4.3 + vec2(-uTime * 0.03, uTime * 0.026));
      vec2 rp = (w1.xy - 0.5) * 0.16 + (w2.zy - 0.5) * 0.12 + (w3.zw - 0.5) * 0.07; fxNw = normalize(vec3(rp.x, 1.0, rp.y)); }
    fxGloss = 0.97; diffuseColor.rgb *= 0.55;
  #endif
  #ifdef FX_GLASS
    // every pane hangs a little differently, so one shows the sky and the next the house across the street
    { vec2 pane = floor(fxU / vec2(0.75, 1.8)); float h1 = fract(sin(dot(pane, vec2(12.9898, 78.233))) * 43758.5453), h2 = fract(h1 * 91.7);
      fxNw = normalize(fxNw + vec3(fxN2.x - 0.5, fxN2.y - 0.5, fxN2.z - 0.5) * 0.06 + (fxT * (h2 - 0.5) * 0.10 + vec3(0.0, 0.03 + h1 * 0.17, 0.0))); }
    fxGloss = 0.95; diffuseColor.rgb *= 0.55;
  #endif
  normal = normalize((viewMatrix * vec4(fxNw, 0.0)).xyz);
`;
const DONE = /* glsl */`
  reflectedLight.indirectDiffuse = diffuseColor.rgb * fxAmb;
  vec3 fxVd = normalize(cameraPosition - fxPw);
  {
    float nv = max(dot(fxVd, fxNw), 0.0), f = 0.03 + 0.97 * pow(1.0 - nv, 5.0);
    #if defined(FX_WATER)
      vec3 rr = reflect(-fxVd, fxNw), mir = fxMirror(vec3(rr.x, abs(rr.y), rr.z));
      if (uReflOn > 0.5) { vec4 rq = uReflMat * vec4(fxPw, 1.0); vec2 r2 = rq.xy / rq.w + fxNw.xz * vec2(0.35, 0.55); mir = texture2D(uRefl, clamp(r2, 0.002, 0.998)).rgb; }
      float fr = 0.05 + 0.95 * pow(1.0 - nv, 4.0); fxSpec = mir * fr; diffuseColor.a = clamp(0.52 + 0.55 * fr, 0.0, 0.97);
    #elif defined(FX_GLASS)
      vec3 rr = reflect(-fxVd, fxNw); fxSpec = fxMirror(rr) * (0.20 + 0.80 * f) * (0.30 + 0.70 * fxVis);
    #else
      float g = fxGloss * fxGloss; fxSpec = vec3(0.0);
      if (fxWet > 0.01) fxSpec = fxMirror(reflect(-fxVd, fxNw)) * (0.05 + 0.90 * pow(1.0 - nv, 3.2)) * fxWet * (0.35 + 0.65 * fxVis);
      fxSpec += mix(uSkyHor, uSkyTop, 0.4) * min(f, 0.5) * g * (1.0 - fxWet) * fxVis * fxCav * 0.9;
    #endif
  }
`;
// highlights roll off softly instead of cutting to white (everything under 0.62 stays exactly as it is)
const TONE = /* glsl */`
  outgoingLight = (outgoingLight + reflectedLight.directSpecular) * uExpo + fxSpec;
  outgoingLight = mix(outgoingLight, 0.62 + 0.40 * (1.0 - exp(-(outgoingLight - 0.62) / 0.40)), step(0.62, outgoingLight));
`;
const LIGHTS = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight ); directLight.color *= fxSelf * (fxSunK < 0.0 ? fxSunShade() : fxSunK);')
  .replace('vDirectionalShadowCoord[ i ] )', '( vDirectionalShadowCoord[ i ] + directionalShadowMatrix[ i ] * vec4( fxShift, 0.0 ) ) )');

function patch(mat, defs, uni) {
  mat.defines = { ...(mat.defines || {}), ...defs };
  mat.userData.fxUni = uni;
  if (!mat.transparent) mat.shadowSide = THREE.DoubleSide;      // (three.js takes only the far side of things for shadows: a thin line of sun shone through at the foot of every crate and in the corners)
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni);
    if (defs.FX_EDGE || defs.FX_UV) {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
        ${defs.FX_EDGE ? 'attribute vec4 aEdge; varying vec4 vEdge;' : ''}
        ${defs.FX_UV ? 'varying vec2 vFxUv;' : ''}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
        ${defs.FX_EDGE ? 'vEdge = aEdge;' : ''}
        ${defs.FX_UV ? 'vFxUv = uv;' : ''}`);
    }
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0\n  uniform mat4 directionalShadowMatrix[ NUM_DIR_LIGHT_SHADOWS ];\n#endif')
      .replace('#include <lights_lambert_pars_fragment>', '#include <lights_lambert_pars_fragment>\n' + PARS)
      .replace('#include <normal_fragment_maps>', SURF)
      .replace('#include <lights_fragment_begin>', LIGHTS)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', DONE)
      .replace('#include <opaque_fragment>', TONE + '#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => 'mapfx';      // (the defines are part of three.js' own key)
  mat.needsUpdate = true;
}

// ---------- the canal ----------
// a stone bed (light dances on it) and a sheet of moving water; on High it mirrors what stands round it: its own small picture, only drawn
// while the water is in view
export function fxWater(world, theme, group, gfx, night) {
  if (!world.water || !world.water.length) return;
  const bed = new THREE.MeshLambertMaterial({ color: '#75806a' }), top = new THREE.MeshLambertMaterial({ color: night ? '#10282a' : (theme.water || '#2e6b6c'), transparent: true });
  bed.userData.fx = { kind: 'cobble' }; top.userData.fx = { water: true };
  const refl = { uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflOn: { value: 0 } };
  top.userData.refl = refl;
  const tops = [];
  for (const w of world.water) {
    const W = w.x1 - w.x0, D = w.z1 - w.z0;
    const b = new THREE.Mesh(new THREE.PlaneGeometry(W, D), bed), s = new THREE.Mesh(b.geometry, top);
    b.rotation.x = s.rotation.x = -Math.PI / 2; b.position.set(w.x0 + W / 2, 0.008, w.z0 + D / 2); s.position.set(w.x0 + W / 2, w.y, w.z0 + D / 2);
    b.receiveShadow = true; s.receiveShadow = true; s.renderOrder = 2; tops.push(s); group.add(b, s);
  }
  if (gfx.effects === 'medium' || !gfx.effects) return;
  const y0 = world.water[0].y, cam = new THREE.PerspectiveCamera(), size = new THREE.Vector2(), look = new THREE.Vector3(), rot = new THREE.Matrix4();
  const under = new THREE.Plane(), cut = new THREE.Vector4(), qv = new THREE.Vector4(); let rt = null, busy = false, last = -1;
  const mirror = (rend, scene, camera) => {
    if (busy || !scene.isScene || camera.position.y < y0 + 0.02 || rend.info.render.frame === last) return;
    // (from further off the simple mirror every wet thing has will do)
    const c = camera.position; if (world.water.every(w => Math.hypot(Math.max(w.x0 - c.x, 0, c.x - w.x1), Math.max(w.z0 - c.z, 0, c.z - w.z1)) > 24)) { refl.uReflOn.value = 0; return; }
    busy = true;
    rend.getDrawingBufferSize(size);
    const w = Math.max(64, Math.round(size.x * 0.5)), h = Math.max(64, Math.round(size.y * 0.5));
    if (!rt || rt.width !== w || rt.height !== h) { if (rt) rt.dispose(); rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType }); refl.uRefl.value = rt.texture; }
    // the camera's twin under the water
    rot.extractRotation(camera.matrixWorld);
    cam.position.set(camera.position.x, 2 * y0 - camera.position.y, camera.position.z);
    look.set(0, 0, -1).applyMatrix4(rot).add(camera.position); look.y = 2 * y0 - look.y;
    cam.up.set(0, 1, 0).applyMatrix4(rot); cam.up.y = -cam.up.y; cam.lookAt(look);
    cam.projectionMatrix.copy(camera.projectionMatrix); cam.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    cam.updateMatrixWorld(true); cam.matrixWorldInverse.copy(cam.matrixWorld).invert();
    refl.uReflMat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
    // what lies under the water is cut away by tilting the picture's near side onto the water (a clipping plane would need every shader a second time)
    under.normal.set(0, 1, 0); under.constant = -(y0 - 0.02); under.applyMatrix4(cam.matrixWorldInverse);
    const P = cam.projectionMatrix.elements; cut.set(under.normal.x, under.normal.y, under.normal.z, under.constant);
    qv.set((Math.sign(cut.x) + P[8]) / P[0], (Math.sign(cut.y) + P[9]) / P[5], -1, (1 + P[10]) / P[14]); cut.multiplyScalar(2 / cut.dot(qv));
    P[2] = cut.x; P[6] = cut.y; P[10] = cut.z + 1; P[14] = cut.w;
    const was = rend.getRenderTarget(), sh = rend.shadowMap.autoUpdate, auto = rend.autoClear, vis = tops.map(t => t.visible);
    for (const t of tops) t.visible = false;
    rend.shadowMap.autoUpdate = false; rend.autoClear = true;
    rend.setRenderTarget(rt); rend.clear(); rend.render(scene, cam);
    rend.shadowMap.autoUpdate = sh; rend.autoClear = auto; rend.setRenderTarget(was);
    tops.forEach((t, i) => { t.visible = vis[i]; });
    refl.uReflOn.value = 1; last = rend.info.render.frame; busy = false;
  };
  for (const t of tops) t.onBeforeRender = mirror;
  const before = group.userData.dispose;
  group.userData.dispose = () => { if (rt) rt.dispose(); if (before) before(); };
}

// ---------- the sky ----------
function fxSky(U) {
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, fog: false, depthWrite: false, uniforms: { uSkyTop: U.uSkyTop, uSkyHor: U.uSkyHor, uSunDir: U.uSunDir, uSunCol: U.uSunCol, uClouds: U.uClouds, uTime: U.uTime, uNz: U.uNz, uHaze: U.uHaze },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w * 0.99999; }',      // (always the furthest thing)
    fragmentShader: /* glsl */`
      varying vec3 vD; uniform vec3 uHaze; ${SKY_GLSL}
      void main() {
        vec3 d = normalize(vD); float up = max(d.y, 0.0), s = max(dot(d, uSunDir), 0.0);
        vec3 c = mix(uSkyHor, uSkyTop, pow(up, 0.6)) ;
        c += uSunCol * (pow(s, 6.0) * 0.05 + pow(s, 60.0) * 0.16 + pow(s, 900.0) * 0.9);
        if (d.y > 0.0) {
          vec2 q = d.xz / (up + 0.16) * 0.085; float cover = uClouds, k = fxCloud(q, cover);
          float thick = fxCloud(q + uSunDir.xz * 0.016, cover);                       // looking a little towards the sun: more cloud there = this side is in its shade
          vec3 lit = mix(vec3(1.0), uSunCol, 0.25) * (0.97 + 0.25 * pow(s, 8.0)), shade = mix(uSkyHor, uSkyTop, 0.45) * 0.94;
          vec3 cl = mix(lit, shade, clamp(thick * 0.85 - (1.0 - k) * 0.25, 0.0, 0.8));
          c = mix(c, cl, k * smoothstep(0.02, 0.22, up) * 0.92);
        }
        c = mix(c, uHaze, exp(-up * 11.0) * 0.55);
        c = mix(c, 0.62 + 0.40 * (1.0 - exp(-(c - 0.62) / 0.40)), step(0.62, c));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(500, 32, 16), mat);
  m.renderOrder = -10; m.frustumCulled = false;
  m.onBeforeRender = () => { U.uTime.value = performance.now() / 1000; };
  return m;
}

// ---------- the sun's shadows, once (phones: live ones are off there) ----------
function sunPicture(renderer, group, sunDir, W, D, U, size) {
  const rt = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  rt.depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedShortType);
  rt.depthTexture.compareFunction = THREE.LessEqualCompare;
  rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.LinearFilter;
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 200), c = new THREE.Vector3(W / 2, 4, D / 2);
  cam.position.copy(c).addScaledVector(sunDir, 90); cam.lookAt(c); cam.updateMatrixWorld();
  // just as big as the map needs
  const v = new THREE.Vector3(), lo = new THREE.Vector3(1e9, 1e9, 1e9), hi = new THREE.Vector3(-1e9, -1e9, -1e9);
  for (const x of [0, W]) for (const y of [0, 13]) for (const z of [0, D]) { v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse); lo.min(v); hi.max(v); }
  Object.assign(cam, { left: lo.x, right: hi.x, bottom: lo.y, top: hi.y, near: Math.max(0.5, -hi.z - 6), far: -lo.z + 2 }); cam.updateProjectionMatrix();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const draw = () => {
    const sc = new THREE.Scene(), parent = group.parent, hid = [];
    group.traverse(o => { if (o !== group && o.visible && (o.isLight || o.isSprite || o.isPoints || o.isLine || (o.isMesh && (o.userData.sky || o.userData.fxFar || (o.material && (o.material.transparent || o.material.isMeshBasicMaterial)))))) { hid.push(o); o.visible = false; } });
    sc.add(group); sc.overrideMaterial = mat;
    const was = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = true; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam); renderer.setRenderTarget(was); renderer.autoClear = auto;
    if (parent) parent.add(group); else sc.remove(group);
    for (const o of hid) o.visible = true;
  };
  U.uSunMap.value = rt.depthTexture; U.uSunMat.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); U.uSunTexel.value = 1 / size;
  return { draw, dispose() { rt.depthTexture.dispose(); rt.dispose(); mat.dispose(); } };
}

// The shapes first, the colours after: a pass that only lays down how far away everything is, so the detailed surfaces are only worked out where
// you see them, not also behind the wall in front of them (a third less work a picture).
function depthFirst(group, seen) {
  const mats = new Map(), list = [];
  group.traverse(o => { if (o.isMesh && !Array.isArray(o.material) && seen.has(o.material) && !o.material.transparent && !o.material.alphaTest && !o.userData.fxFar) list.push(o); });
  for (const o of list) {
    const side = o.material.side;
    if (!mats.has(side)) mats.set(side, new THREE.MeshBasicMaterial({ side, colorWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));      // (a hair further back, so the surface itself always wins)
    let m;
    if (o.isInstancedMesh) { m = new THREE.InstancedMesh(o.geometry, mats.get(side), 0); m.count = o.count; m.instanceMatrix = o.instanceMatrix; } else m = new THREE.Mesh(o.geometry, mats.get(side));
    m.renderOrder = -20; m.frustumCulled = o.frustumCulled; m.matrixAutoUpdate = false; m.userData.depthOnly = true; o.add(m);
  }
}

// ---------- a snow shower ----------
// Clouds draw over the sun: its light and with it the shadows get softer, the sky's light makes up for it (nothing in the shade gets
// darker, nobody is harder to see there), it turns greyer and a little hazier, and fresh snow settles on crates, steps and roofs.
export function weather(U, sun, hemi, night, group) {
  const was = { sun: sun.intensity, hemi: hemi.intensity, skyE: U.uSkyE.value.clone(), top: U.uSkyTop.value.clone(), hor: U.uSkyHor.value.clone(), haze: U.uHaze.value.clone(), clouds: U.uClouds.value, bounce: U.uBounce.value };
  const grey = ['#8d9cad', '#c3ccd6', '#c9d2db'].map(c => new THREE.Color(c)), stars = [];
  if (night) group.traverse(o => { if (o.isPoints && o.userData.sky) stars.push([o.material, o.material.opacity]); });
  return function (fall, lay) {
    U.uFresh.value = lay;
    for (const [m, o] of stars) m.opacity = o * (1 - fall);
    if (night) return;
    sun.intensity = was.sun * (1 - 0.52 * fall); hemi.intensity = was.hemi * (1 + 0.22 * fall);
    U.uSkyE.value.copy(was.skyE).multiplyScalar(1 + 0.20 * fall); U.uBounce.value = was.bounce * (1 - 0.30 * fall);
    U.uClouds.value = was.clouds + (1.35 - was.clouds) * fall;
    U.uSkyTop.value.copy(was.top).lerp(grey[0], fall * 0.85); U.uSkyHor.value.copy(was.hor).lerp(grey[1], fall * 0.85); U.uHaze.value.copy(was.haze).lerp(grey[2], fall * 0.9);
    const f = this.fog;
    if (!f) return;
    if (!was.fog) was.fog = { c: f.color.clone(), near: f.near, far: f.far };
    f.color.copy(was.fog.c).lerp(grey[2], fall * 0.9); f.near = was.fog.near * (1 - 0.12 * fall); f.far = was.fog.far * (1 - 0.12 * fall);
  };
}

// ---------- everything put together ----------
export const wantsFx = (gfx) => !!gfx && !!gfx.effects && gfx.effects !== 'low';
// group: the finished map; parts = { sun, hemi, floor, night } from buildMapScene. Returns the new sky (null at night).
export function dressFx(world, theme, group, renderer, gfx, { sun, hemi, floor, night }) {
  const name = world.def.theme, L = LOOK[name] || LOOK.desert, hi = gfx.effects !== 'medium';
  const aniso = Math.min({ low: 1, medium: 4, high: 8 }[gfx.textures || 'medium'] || 4, renderer.capabilities.getMaxAnisotropy());
  const paint = surfacePainter(renderer, hi && gfx.textures !== 'low' ? 1024 : 512, aniso);
  const W = world.width, D = world.depth, sunDir = sun.position.clone().sub(sun.target.position).normalize();
  const C = (c) => new THREE.Color(c), v3 = (c, k = 1) => new THREE.Vector3(c.r * k, c.g * k, c.b * k);
  const hs = C(theme.hemiSky), sc = C(theme.sun);
  // how bright: a surface facing the sun straight gets sunE; one that sees the whole sky gets skyE
  const sunE = v3(sun.color, sun.intensity / Math.PI), skyE = night ? new THREE.Vector3(0.030, 0.043, 0.080) : v3(hs, 0.84).lerp(new THREE.Vector3(0.84, 0.84, 0.84), 0.35);
  const vol = bakeLight(world, theme, theme.floor[1], { sun: sunDir.toArray(), sunE: sunE.toArray(), sky: skyE.toArray() }, hi);
  const gr = groundPicture(world);
  const u = (value) => ({ value });
  const U = {
    uSkyTop: u(C(night ? '#02040a' : theme.skyTop)), uSkyHor: u(C(night ? '#141c2c' : theme.skyHorizon)), uSunDir: u(sunDir), uSunCol: u(sc), uClouds: u(night ? 0 : L.clouds), uTime: u(0), uNz: u(paint.noise()), uHaze: u(C(night ? '#141c2c' : L.haze)),
    uGr: u(gr), uVa: u(vol.a), uVb: u(vol.b), uVs: u(new THREE.Vector3(1 / vol.size[0], 1 / vol.size[1], 1 / vol.size[2])), uGrS: u(new THREE.Vector3(1 / W, 1 / D, 0)),
    uDust: u(C(L.dust)), uSkyE: u(skyE), uMin: u(night ? new THREE.Vector3(0.006, 0.008, 0.014) : new THREE.Vector3(0.150, 0.150, 0.153)), uBounce: u(1.5), uExpo: u(night ? 1 : L.expo || 1.12),
    uWear: u(new THREE.Vector4(L.much, L.streak, L.wet || 0, 0)), uWater: u(new THREE.Vector4()), uWaterY: u(0), uSunMap: u(null), uSunMat: u(new THREE.Matrix4()), uSunTexel: u(1 / 2048), uFresh: u(0), uTop: u(null), uTopBox: u(new THREE.Vector4()), uTopTall: u(new THREE.Vector2()),
  };
  if (world.water && world.water.length) {
    const w = world.water; U.uWaterY.value = w[0].y;
    U.uWater.value.set(Math.min(...w.map(q => q.x0)) - 0.3, Math.min(...w.map(q => q.z0)) - 0.3, Math.max(...w.map(q => q.x1)) + 0.3, Math.max(...w.map(q => q.z1)) + 0.3);
  }
  const still = (!gfx.shadows || gfx.shadows === 'off') && !night;
  const seen = new Set();
  const dress = (mat, o) => {
    if (seen.has(mat) || !mat.isMeshLambertMaterial) return;
    seen.add(mat);
    const F = mat.userData.fx || {}, info = (mat.map && mat.map.userData) || {};
    const defs = {}, uni = { ...U, uUnder: u(C(L.under)), uTile: u(new THREE.Vector3(1, 1, 0)), uGloss: u(F.gloss || 1), uDeep: u(new THREE.Vector4()), uWorn: u(0), uBump: u(1), uSa: u(null), uSb: u(null) };
    if (still && !F.far) defs.FX_SUN = 1;
    if (F.far) defs.FX_FAR = 1;
    let kind = F.kind || (info.kind ? fxKinds('', [info.kind], name)[0] : mat.map ? null : 'plain');
    if (o === floor) kind = groundKind(info.kind, name);
    if (F.glass) { kind = null; defs.FX_GLASS = 1; }
    if (F.water) { kind = null; defs.FX_WATER = 1; Object.assign(uni, mat.userData.refl); }
    if (F.far || F.glass || mat.transparent || (mat.map && !info.kind)) defs.FX_BARE = 1;
    if (F.far || mat.transparent) kind = null;
    if (kind) {
      const s = paint.get(kind);
      defs.FX_KIND = 1; uni.uSa.value = s.a; uni.uSb.value = s.b; uni.uUnder.value = C(underOf(kind, L));
      if (s.box) { defs.FX_UV = 1; uni.uTile.value.set(1, 1, 0); if (kind === 'rooftile') uni.uTile.value.set(1, 1, 0); } else uni.uTile.value.set(1 / s.size, 1 / s.size, 0);
      if (kind === 'metal' || kind === 'steel' || kind === 'tread' || kind === 'drum') { defs.FX_RUST = 1; uni.uTile.value.z = name === 'snow' || name === 'beach' ? -0.05 : 0.02; }
      if (kind === 'cobble' || kind === 'setts' || kind === 'flags') defs.FX_LOOSE = 1;
      if (kind === 'snow') defs.FX_SNOW = 1;
      if (F.turn) defs.FX_TURN = 1;
      if (s.deep) {      // (seen as far as it can be told: a joint is a pixel or two wide by then)
        defs.FX_HIGH = 1; uni.uDeep.value.set(s.deep[1] - s.deep[0], hi ? 14 : 7.5, s.deep[2], s.deep[3]);
        if (!F.flat) { defs.FX_DEEP = 1; defs.FX_STEPS = hi ? 18 : 8; defs.FX_RAYS = hi ? 6 : 3; }
      }
      if (WORN[kind] && o.geometry && o.geometry.attributes.aEdge) { defs.FX_WORN = 1; uni.uWorn.value = WORN[kind]; }
      if (L.wet && o === floor && !night) defs.FX_WET = 1;
      // the drawn picture goes; its colour stays (plywood keeps its print)
      if (mat.map && !F.keep) { if (info.base) mat.color.multiply(C(info.base)); mat.map = null; }
    }
    if (o.geometry && o.geometry.attributes.aEdge) defs.FX_EDGE = 1;
    // (fresh snow needs one more picture; a chip allows 16, and at night 8 flashlights' shadows leave 8: 7 for the surface and this one, so what still has a picture of its own then goes without)
    if (L.snow && !defs.FX_SNOW && !defs.FX_BARE && !defs.FX_GLASS && !defs.FX_WATER && !(night && (mat.map || mat.emissiveMap || mat.envMap))) defs.FX_FRESH = 1;
    patch(mat, defs, uni);
  };
  group.traverse(o => { if (o.material && !o.userData.sky) for (const m of Array.isArray(o.material) ? o.material : [o.material]) dress(m, o); });
  let shade = null;
  depthFirst(group, seen);
  if (still) {
    const size = 2048;
    shade = sunPicture(renderer, group, sunDir, W, D, U, size);
    shade.draw();
  }
  let gone = false;
  whenBack(renderer, () => { if (!gone && shade) shade.draw(); });
  let snow = null;
  if (L.snow) {
    snow = group.userData.snow = new Snowfall(renderer, group, { x0: 0, z0: 0, x1: W, z1: D, top: 40 }, {
      many: hi, night, bulbs: group.userData.lamps || [], shade: weather(U, sun, hemi, night, group),
      light: night ? { amb: [0.055, 0.068, 0.098], sun: [0, 0, 0], sunDir } : { amb: [0.80, 0.83, 0.88], sun: [0.30, 0.28, 0.25], sunDir },
    });
    U.uTop.value = snow.cover.tex; U.uTopBox.value = snow.cover.uBox; U.uTopTall.value = snow.cover.uTall;
  }
  const before = group.userData.dispose;
  group.userData.dispose = () => { gone = true; vol.a.dispose(); vol.b.dispose(); gr.dispose(); if (shade) shade.dispose(); if (snow) snow.dispose(); if (before) before(); };
  if (night) return null;
  return fxSky(U);
}
