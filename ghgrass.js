// Green Hills' grass up close: real blades round you (owner: "make it look really good like in the image"), long grass
// lying over in the wind with gusts running across the hills. Our own work, all made here in code.
//
// The blades are worked out on the graphics card. Each ring round you (fine near you, coarser further off) is one small
// patch of blades (a square "tile" of the ground) drawn once for every tile round you that the camera can see; the
// tiles are fixed in the world (each is flipped / turned its own way, so the patch never looks repeated), and only
// the list of tiles changes as you move. The vertex shader stands each blade on the hills (a height picture of the
// land, 2 m apart, the same heights the ground is drawn with), leaves out roads and houses (a picture of how far each
// spot is from a road's or a house's edge), takes the ground's own colour under it, bends it over in the wind, and
// thins the ring out at its edges so the next ring takes over. Graphics: fewer, shorter rings on Medium, fewer still on Low.
import * as THREE from 'three';
import { GH } from './ghmap.js';

const MARGIN = 128;             // the height and mask pictures reach this far past the land's edges (you can see over them)
// the rings: tile size (m), blades a tile, fade in / out (m from you), blade width and height (m)
const RINGS = {
  high: [
    { tile: 2, n: 300, fade: [0, 0, 11, 14], w: 0.035, h: 0.5 },
    { tile: 4, n: 320, fade: [11, 14, 27, 33], w: 0.065, h: 0.54 },
    { tile: 8, n: 300, fade: [27, 33, 50, 60], w: 0.16, h: 0.58 },
  ],
  medium: [
    { tile: 2, n: 200, fade: [0, 0, 10, 13], w: 0.042, h: 0.5 },
    { tile: 4, n: 220, fade: [10, 13, 24, 30], w: 0.08, h: 0.54 },
  ],
  low: [
    { tile: 2, n: 130, fade: [0, 0, 8, 11], w: 0.05, h: 0.48 },
    { tile: 4, n: 150, fade: [8, 11, 18, 22], w: 0.095, h: 0.52 },
  ],
};
// how far out the blades reach (the ground's shader darkens the ground under them: the shade between the blades)
export const grassReach = (quality) => { const r = RINGS[quality] || RINGS.medium; return r[r.length - 1].fade[3]; };

const PARS = /* glsl */`
uniform sampler2D uHeight, uMask, uGround, uPatchT;
uniform vec4 uField;          // x0, z0, spacing (m), -
uniform vec2 uFieldN;         // texels across, down
uniform vec4 uFade;           // fade in from … to, fade out from … to (m)
uniform float uTime, uTileSz, uW, uH, uBase;
attribute vec4 aBlade;        // spot in the tile (0…1, 0…1), a random number, its twist
attribute vec4 aShape;        // across (-1…1), up (0…1), its own height and colour randoms
attribute vec2 aTile;         // the tile's corner in the world (per tile)
float ghH(vec2 p) {
  vec2 f = clamp((p - uField.xy) / uField.z, vec2(0.0), uFieldN - 1.001);
  ivec2 i = ivec2(floor(f)); vec2 t = f - vec2(i);
  float a = texelFetch(uHeight, i, 0).r, b = texelFetch(uHeight, i + ivec2(1, 0), 0).r;
  float c = texelFetch(uHeight, i + ivec2(0, 1), 0).r, d = texelFetch(uHeight, i + ivec2(1, 1), 0).r;
  return mix(mix(a, b, t.x), mix(c, d, t.x), t.y);
}
float ghHash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

const MAIN = /* glsl */`
  // where in the world: the tile's own flip / turn, so the one patch never looks repeated
  vec2 q = aBlade.xy;
  float hv = ghHash(aTile * 0.37 + 11.0);
  int fv = int(hv * 8.0);
  if ((fv & 1) == 1) q.x = 1.0 - q.x;
  if ((fv & 2) == 2) q.y = 1.0 - q.y;
  if ((fv & 4) == 4) q = q.yx;
  vec2 root = aTile + q * uTileSz;
  float rr = fract(aBlade.z + hv * 7.31);
  // the ring thins out at its edges (blades shrink into the ground), none on roads, kerbs or in houses
  float dist = distance(root, cameraPosition.xz);
  float keep = smoothstep(uFade.x, uFade.y + 0.001, dist) * (1.0 - smoothstep(uFade.z, uFade.w, dist));
  if (uFade.y <= 0.0) keep = 1.0 - smoothstep(uFade.z, uFade.w, dist);
  vec4 nm = texture(uMask, ((root - uField.xy) / uField.z + 0.5) / uFieldN);   // the ground's slope (rg) and the mask (b)
  float edge = nm.b * 4.0 - 1.0;
  float s = smoothstep(rr * 0.88, rr * 0.88 + 0.12, keep) * smoothstep(0.35, 0.85, edge);
  // the ground there
  float gy = ghH(root);
  vec2 gs = (nm.rg * 2.0 - 1.0) * 2.0;
  vec3 gN = normalize(vec3(-gs.x, 1.0, -gs.y));
  // which way the grass lies (the same two ways the ground's streaks run, blended the same), and the wind's gusts
  float wd = smoothstep(0.47, 0.53, textureLod(uPatchT, root / 61.0 + 0.61, 0.0).r);
  vec2 L = normalize(mix(vec2(0.94, -0.34), vec2(0.88, 0.48), wd));
  float gust = smoothstep(0.42, 0.62, textureLod(uPatchT, root * 0.011 - vec2(0.9, 0.3) * uTime * 0.016, 0.0).r);
  float lean = min(1.45, 0.55 + aShape.z * 0.5 + gust * 0.45 + sin(uTime * 2.7 + aBlade.z * 60.0 + dot(root, L) * 0.5) * (0.06 + gust * 0.08));
  // the blade: an arc bending over along L, narrowing to its tip, turned a little off square to it
  float t = aShape.y, H = uH * mix(0.6, 1.2, aShape.z) * s;
  float la = max(lean, 0.001);
  vec2 arc = vec2(1.0 - cos(la * t), sin(la * t)) / la * H;
  float tw = (aBlade.w - 0.5) * 1.5;
  vec2 S = vec2(-L.y, L.x) * cos(tw) + L * sin(tw);
  // (never thinner than a couple of pixels: thinner ones only flicker as specks far off)
  float w = max(uW, dist * 0.0042) * pow(1.0 - t, 0.5) * mix(0.75, 1.25, aShape.w) * (0.35 + 0.65 * s) * 0.5;
  vec3 gP = vec3(root.x + L.x * arc.x + S.x * aShape.x * w, gy - 0.06 + arc.y, root.y + L.y * arc.x + S.y * aShape.x * w);
  vec3 gNorm = normalize(gN + vec3(L.x, 0.0, L.y) * 0.25 * t);
  // its colour: the ground's own colour under it (the coarse grass picture both ways, the big patches, the slow tint
  // across the hills, a little less saturated: what the ground's shader does), then darker at the root, sunlit at the tip
  vec2 pa1 = mat2(0.94, 0.34, -0.34, 0.94) * root, pa2 = mat2(0.88, -0.48, 0.48, 0.88) * root;
  vec3 gc = mix(textureLod(uGround, pa1 * 0.0432 + 0.5, 2.0).rgb, textureLod(uGround, pa2 * 0.0432 + 0.5, 2.0).rgb, wd);
  float pa = textureLod(uPatchT, root / 70.0, 0.0).r * 0.56 + textureLod(uPatchT, root / 23.0 + 0.37, 0.0).r * 0.44 - 0.5;
  gc *= vec3(1.0 + pa * 0.4, 1.0 + pa * 0.36, 1.0 - pa * 0.05);
  float n1 = sin(root.x * 0.011 + sin(root.y * 0.007) * 2.1) * 0.5 + sin(root.y * 0.013 + root.x * 0.004) * 0.5;
  float m1 = sin(root.x * 0.051 + 1.7) * sin(root.y * 0.043 + 0.3);
  gc *= mix(vec3(1.0), n1 > 0.0 ? vec3(1.1, 1.08, 0.9) : vec3(0.84, 0.88, 0.9), abs(n1) * 0.55) * (1.0 + m1 * 0.05);
  gc = mix(vec3(dot(gc, vec3(0.2126, 0.7152, 0.0722))), gc, 0.87);
  vec3 bc = gc * mix(0.9, 1.2, aShape.w) * (uBase > 0.95 ? 0.94 : 1.0);
  if (fract(aBlade.z * 13.7) < 0.16) bc = mix(bc, vec3(0.31, 0.31, 0.042), 0.55);       // some caught pale yellow
  bc *= mix(uBase, 1.12, pow(t, 0.7));
  bc *= mix(vec3(1.0), vec3(1.2, 1.17, 0.9), t * t);
  bc = mix(bc, gc * 1.03, smoothstep(12.0, 45.0, dist) * 0.8);      // (further off they melt into the ground's colour)
  vColor = vec4(bc, 1.0);
`;

// the blades of one tile: 5 points each (two pairs up the blade and the tip)
function patchGeometry(n, seed, maxTiles) {
  let st = seed >>> 0;
  const R = () => { st = (st + 0x6D2B79F5) | 0; let t = Math.imul(st ^ (st >>> 15), 1 | st); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const V = n * 5, blade = new Float32Array(V * 4), shape = new Float32Array(V * 4), idx = [];
  const pts = [[-1, 0], [1, 0], [-1, 0.45], [1, 0.45], [0, 1]];
  for (let b = 0; b < n; b++) {
    // (a jittered grid, so they spread evenly)
    const g = Math.ceil(Math.sqrt(n)), gx = b % g, gz = Math.floor(b / g);
    const x = (gx + R()) / g, z = ((gz + R()) / Math.ceil(n / g)), r = R(), twist = R(), hr = R(), cr = R();
    for (let k = 0; k < 5; k++) {
      const v = b * 5 + k;
      blade.set([x, z, r, twist], v * 4);
      shape.set([pts[k][0], pts[k][1], hr, cr], v * 4);
    }
    const o = b * 5;
    idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2, o + 2, o + 3, o + 4);
  }
  const geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(V * 3), 3));
  // (the shader works out the real normal; without this attribute three.js would light each blade as a flat face)
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(V * 3), 3));
  geo.setAttribute('aBlade', new THREE.Float32BufferAttribute(blade, 4));
  geo.setAttribute('aShape', new THREE.Float32BufferAttribute(shape, 4));
  geo.setIndex(idx);
  const tiles = new THREE.InstancedBufferAttribute(new Float32Array(maxTiles * 2), 2);
  tiles.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aTile', tiles);
  geo.instanceCount = 0;
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  return geo;
}

// the height picture (2 m apart, the land and MARGIN round it: the heights the ground is drawn with) and the mask
// (how far each spot is from a road's or a house's edge: -1 … 3 m as 0 … 1, so it can be blended smoothly; with the
// ground's slope in the same picture)
function fieldTextures(plan) {
  const { W, D } = plan, sp = 2, x0 = -MARGIN, z0 = -MARGIN;
  const nx = Math.round((W + 2 * MARGIN) / sp) + 1, nz = Math.round((D + 2 * MARGIN) / sp) + 1;
  const H = new Float32Array(nx * nz), M = new Uint8Array(nx * nz).fill(255);
  const pnx = plan.nx, step = plan.step;
  for (let j = 0; j < nz; j++) {
    const z = z0 + j * sp;
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * sp;
      H[j * nx + i] = x >= 0 && x <= W && z >= 0 && z <= D && step === sp ? plan.H[Math.round(z / sp) * pnx + Math.round(x / sp)] : (x >= 0 && x <= W && z >= 0 && z <= D ? plan.heightAt(x, z) : plan.outsideAt(x, z));
    }
  }
  const put = (i, j, d) => {
    if (i < 0 || j < 0 || i >= nx || j >= nz) return;
    const v = Math.max(0, Math.min(255, Math.round((d + 1) / 4 * 255))), k = j * nx + i;
    if (v < M[k]) M[k] = v;
  };
  // the roads (the asphalt and its kerb)
  const hw = GH.roadW / 2;
  for (const road of plan.roads) {
    const P = road.pts;
    for (let s = 1; s < P.length; s++) {
      const a = P[s - 1], b = P[s], ex = b[0] - a[0], ez = b[1] - a[1], ll = ex * ex + ez * ez || 1, pad = hw + 3.5;
      const i0 = Math.floor((Math.min(a[0], b[0]) - pad - x0) / sp), i1 = Math.ceil((Math.max(a[0], b[0]) + pad - x0) / sp);
      const j0 = Math.floor((Math.min(a[1], b[1]) - pad - z0) / sp), j1 = Math.ceil((Math.max(a[1], b[1]) + pad - z0) / sp);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = x0 + i * sp, z = z0 + j * sp, t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / ll));
        put(i, j, Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) - hw);
      }
    }
  }
  // the houses (the grass stops at their walls)
  for (const h of plan.houses) {
    const i0 = Math.floor((h.x0 - 4 - x0) / sp), i1 = Math.ceil((h.x1 + 4 - x0) / sp), j0 = Math.floor((h.z0 - 4 - z0) / sp), j1 = Math.ceil((h.z1 + 4 - z0) / sp);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = x0 + i * sp, z = z0 + j * sp;
      const dx = Math.max(h.x0 - x, x - h.x1), dz = Math.max(h.z0 - z, z - h.z1);
      put(i, j, dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz));
    }
  }
  const ht = new THREE.DataTexture(H, nx, nz, THREE.RedFormat, THREE.FloatType);
  ht.minFilter = ht.magFilter = THREE.NearestFilter; ht.generateMipmaps = false; ht.needsUpdate = true;
  // (one picture for the mask and the ground's slope, -2 … 2 in x and z, so a blade needs one look for both)
  const NM = new Uint8Array(nx * nz * 4);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const k = j * nx + i, l = j * nx + Math.max(0, i - 1), r = j * nx + Math.min(nx - 1, i + 1), d = Math.max(0, j - 1) * nx + i, u = Math.min(nz - 1, j + 1) * nx + i;
    const sx = (H[r] - H[l]) / (sp * (Math.min(nx - 1, i + 1) - Math.max(0, i - 1))), sz = (H[u] - H[d]) / (sp * (Math.min(nz - 1, j + 1) - Math.max(0, j - 1)));
    NM[k * 4] = Math.round(Math.max(0, Math.min(1, sx / 4 + 0.5)) * 255);
    NM[k * 4 + 1] = Math.round(Math.max(0, Math.min(1, sz / 4 + 0.5)) * 255);
    NM[k * 4 + 2] = M[k]; NM[k * 4 + 3] = 255;
  }
  const mt = new THREE.DataTexture(NM, nx, nz, THREE.RGBAFormat, THREE.UnsignedByteType);
  mt.minFilter = mt.magFilter = THREE.LinearFilter; mt.generateMipmaps = false; mt.needsUpdate = true;
  // (the same heights for the camera's tile test, without working them out again)
  const hAt = (x, z) => {
    const fx = Math.max(0, Math.min(nx - 1.001, (x - x0) / sp)), fz = Math.max(0, Math.min(nz - 1.001, (z - z0) / sp));
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * nx + i;
    return (H[k] * (1 - tx) + H[k + 1] * tx) * (1 - tz) + (H[k + nx] * (1 - tx) + H[k + nx + 1] * tx) * tz;
  };
  return { ht, mt, hAt, field: new THREE.Vector4(x0, z0, sp, 0), n: new THREE.Vector2(nx, nz) };
}

// quality: 'high' | 'medium' | 'low'; ground = the grass picture (sRGB), patch = the big patches' picture
export function buildGrass(plan, quality, ground, patch, shadows) {
  const rings = RINGS[quality] || RINGS.medium;
  const F = fieldTextures(plan);
  const group = new THREE.Group();
  const time = { value: 0 };
  const list = rings.map((ring, li) => {
    // the tiles round you this ring may need (relative to your tile)
    const T = ring.tile, reach = ring.fade[3] + T * 0.75, inner = ring.fade[0] - T * 0.75, offs = [];
    const span = Math.ceil(reach / T) + 1;
    for (let dz = -span; dz <= span; dz++) for (let dx = -span; dx <= span; dx++) {
      const cx = (dx + 0.5) * T, cz = (dz + 0.5) * T, near = Math.hypot(Math.max(0, Math.abs(cx) - T), Math.max(0, Math.abs(cz) - T));
      const far = Math.hypot(Math.abs(cx) + T, Math.abs(cz) + T);
      if (near <= reach && far >= inner) offs.push(dx, dz);
    }
    const geo = patchGeometry(ring.n, 9001 + li * 77, offs.length / 2);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, {
        uHeight: { value: F.ht }, uMask: { value: F.mt }, uGround: { value: ground }, uPatchT: { value: patch },
        uField: { value: F.field }, uFieldN: { value: F.n }, uFade: { value: new THREE.Vector4(...ring.fade) },
        uTime: time, uTileSz: { value: T }, uW: { value: ring.w }, uH: { value: ring.h }, uBase: { value: [0.8, 0.9, 0.97][li] },
      });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\n' + PARS)
        .replace('#include <color_vertex>', MAIN)
        .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = gNorm;')
        .replace('#include <begin_vertex>', 'vec3 transformed = gP;');
      // (lit like the hillside under it from both sides: no turning the normal round for the back of a blade)
      sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_begin>', THREE.ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;', ''));
    };
    mat.customProgramCacheKey = () => 'gh-grass-' + li;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = shadows;
    group.add(mesh);
    return { ring, offs, geo, mesh };
  });

  const frustum = new THREE.Frustum(), pv = new THREE.Matrix4(), box = new THREE.Box3();
  return {
    group,
    count: () => list.reduce((s, L) => s + L.geo.instanceCount * L.ring.n, 0),
    // every frame: the wind's clock, and the tiles round you that the camera can see
    update(dt, cam) {
      time.value = (time.value + dt) % 3600;
      if (!cam) return;
      cam.updateMatrixWorld();
      pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      frustum.setFromProjectionMatrix(pv);
      const px = cam.position.x, pz = cam.position.z;
      for (const L of list) {
        const T = L.ring.tile, tx = Math.floor(px / T), tz = Math.floor(pz / T), arr = L.geo.attributes.aTile.array;
        let n = 0;
        for (let k = 0; k < L.offs.length; k += 2) {
          const x = (tx + L.offs[k]) * T, z = (tz + L.offs[k + 1]) * T;
          if (x + T < -MARGIN || z + T < -MARGIN || x > plan.W + MARGIN || z > plan.D + MARGIN) continue;
          const y = F.hAt(x + T / 2, z + T / 2);
          box.min.set(x - 0.6, y - T * 0.7 - 1.5, z - 0.6); box.max.set(x + T + 0.6, y + T * 0.7 + 1.5, z + T + 0.6);
          if (!frustum.intersectsBox(box)) continue;
          arr[n * 2] = x; arr[n * 2 + 1] = z; n++;
        }
        L.geo.instanceCount = n;
        L.geo.attributes.aTile.needsUpdate = true;
      }
    },
    dispose() { F.ht.dispose(); F.mt.dispose(); for (const L of list) { L.geo.dispose(); L.mesh.material.dispose(); } },
  };
}
