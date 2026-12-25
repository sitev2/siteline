// Snow showers on the winter maps (owner's request, v16.2: "add occasional snowing to the winter maps"): Frostline, Summit, Blend
// In's Winter Fair and Deathrun's Frozen Peak. Graphics "Effects quality" Medium and up; Low has none.
//   • when: snowWeather(time) works it out from the clock on the wall, so everybody in a match sees the same shower and no game
//     server has to know about it. Every four or five minutes it snows for one to two minutes, harder or lighter, and stops again
//   • the flakes: Snowfall. One shape drawn thousands of times; the graphics chip works out where each one is (nothing is sent to it
//     while it snows). They fill a box round the camera that moves along with it, small ones near and lumps further off
//   • never under a roof: coverPicture looks at the finished map once from straight above and keeps how high the topmost thing is
//   • at night only what a flashlight or a lamp shines on can be seen
// What else changes in a shower (clouds, softer sun and shadows, haze, fresh snow lying about) is up to each map: opts.shade.
// Only a picture: no collision, nothing on the host. It must never hide anybody: flakes are small, those right in front of your
// eyes are left out, and the haze stays thin (check_snow.mjs has the limits). `?snow` in the address = it snows all the time.
import * as THREE from 'three';
import { whenBack } from './envmap.js';
import { FLASH_GLSL } from './flashshadow.js';

// ---------- when it snows ----------
export const SHOWER = { every: 270, first: 10, late: 50, short: 65, more: 50, in: 14, out: 18, melt: 80 };      // seconds
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (v) => { const k = clamp(v); return k * k * (3 - 2 * k); };
function chance(k, n) {
  let x = Math.imul((k | 0) ^ Math.imul(n, 0x9e3779b1), 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}
// the k-th shower since 1970: { from, to } in seconds, strong 0.55 … 1, wind [x, z] in m/s
export function shower(k) {
  const from = k * SHOWER.every + SHOWER.first + SHOWER.late * chance(k, 1), a = chance(k, 4) * Math.PI * 2, v = 0.35 + 1.25 * chance(k, 5);
  return { from, to: from + SHOWER.short + SHOWER.more * chance(k, 2), strong: 0.55 + 0.45 * chance(k, 3), wind: [Math.cos(a) * v, Math.sin(a) * v] };
}
// ms = Date.now() → fall: how hard it snows (0 … 1), lay: how much fresh snow lies about (0 … 1, it melts slowly afterwards), wind
export function snowWeather(ms) {
  const t = ms / 1000, k = Math.floor(t / SHOWER.every), S = shower(k), before = shower(k - 1);
  const lay = (s) => (t < s.from ? 0 : ease((t - s.from - 6) / 45) * (0.45 + 0.55 * s.strong) * (1 - ease((t - s.to - 12) / SHOWER.melt)));
  const fall = t < s0(S) || t > S.to ? 0 : S.strong * ease((t - S.from) / SHOWER.in) * ease((S.to - t) / SHOWER.out) * (0.9 + 0.1 * Math.sin(t * 0.21 + k));
  return { fall, lay: Math.max(lay(S), lay(before)), wind: t < S.from ? before.wind : S.wind };
}
const s0 = (s) => s.from;
const ALWAYS = typeof location !== 'undefined' && /[?&]snow\b/.test(location.search);
// (tests: window.__snow = 0 … 1 with ?debug)
const forced = () => (typeof window !== 'undefined' && window.__debug && window.__snow != null ? Number(window.__snow) : ALWAYS ? 1 : null);

// ---------- what the snow can reach ----------
// box: { x0, z0, x1, z1, top }. A depth picture of the group from straight above, one dot every 25 cm (or as fine as fits)
function coverPicture(renderer, group, box) {
  const W = box.x1 - box.x0, D = box.z1 - box.z0, w = Math.max(16, Math.min(2048, Math.round(W * 4))), d = Math.max(16, Math.min(2048, Math.round(D * 4)));
  const rt = new THREE.WebGLRenderTarget(w, d, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  rt.depthTexture = new THREE.DepthTexture(w, d, THREE.UnsignedIntType);
  rt.depthTexture.minFilter = rt.depthTexture.magFilter = THREE.NearestFilter;
  const reach = box.top + 12, cam = new THREE.OrthographicCamera(-W / 2, W / 2, D / 2, -D / 2, 0, reach);
  cam.position.set(box.x0 + W / 2, box.top, box.z0 + D / 2); cam.up.set(0, 0, -1); cam.lookAt(cam.position.x, 0, cam.position.z); cam.updateMatrixWorld();
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const thin = (o) => o.isLight || o.isSprite || o.isPoints || o.isLine || (o.isMesh && (o.userData.sky || o.userData.snow || (o.material && (o.material.transparent || o.material.isMeshBasicMaterial || o.material.isShaderMaterial))));
  const draw = () => {
    const sc = new THREE.Scene(), parent = group.parent, hid = [];
    group.traverse(o => { if (o !== group && o.visible && thin(o)) { hid.push(o); o.visible = false; } });
    sc.add(group); sc.overrideMaterial = mat;
    const was = renderer.getRenderTarget(), auto = renderer.autoClear, live = renderer.shadowMap.autoUpdate;
    renderer.autoClear = true; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(rt); renderer.clear(); renderer.render(sc, cam);
    renderer.setRenderTarget(was); renderer.autoClear = auto; renderer.shadowMap.autoUpdate = live;
    if (parent) parent.add(group); else sc.remove(group);
    for (const o of hid) o.visible = true;
  };
  return { tex: rt.depthTexture, rt, draw, uBox: new THREE.Vector4(box.x0, box.z0, 1 / W, 1 / D), uTall: new THREE.Vector2(box.top, reach), dispose() { rt.depthTexture.dispose(); rt.dispose(); mat.dispose(); } };
}

// ---------- the flakes ----------
const LAMPS = 5, BULBS = 6;
const NEAR = [14, 9, 14], FAR = [38, 17, 38];      // m: the box the small ones fill, and the one of the lumps further off
const SHUTTER = 1 / 90, STILL = 1 / 260;            // s: how long a flake smears when you fly past it, and by itself or when you walk
const VERT = /* glsl */`
  attribute vec4 aSeed;
  uniform vec3 uCam, uMove, uWind, uAmb, uSun, uSunDir; uniform vec2 uDrift, uTall, uFloor; uniform vec4 uBox;
  uniform float uFallen, uTime, uPx, uTallest, uAlpha;
  uniform highp sampler2D uTop;
  #ifdef NIGHT
    uniform sampler2D uRing; uniform vec4 uLampP[${LAMPS}], uLampD[${LAMPS}], uBulb[${BULBS}];
    ${FLASH_GLSL}
  #endif
  varying vec2 vUv; varying vec3 vCol; varying float vA; flat varying float vLong; flat varying vec2 vLobe;
  void main() {
    float id = aSeed.w, h1 = fract(id * 17.31), h2 = fract(id * 41.77), h3 = fract(id * 97.13); bool lump = id > 0.5;
    vec3 box = lump ? vec3(${FAR.map(v => v.toFixed(1)).join(', ')}) : vec3(${NEAR.map(v => v.toFixed(1)).join(', ')});
    float speed = 0.72 + 0.56 * h1, a = uTime * (0.6 + 0.9 * h2) + id * 60.0;
    vec3 p = aSeed.xyz * box;
    p.y -= uFallen * speed; p.xz += uDrift * (0.75 + 0.5 * h3) + vec2(sin(a) + 0.4 * sin(a * 2.3 + h1 * 6.0), cos(a * 0.83 + h3 * 6.0)) * (0.10 + 0.16 * h2);
    // the box goes along with the camera; it never reaches far under the ground
    vec3 low = vec3(-0.5 * box.x, max(lump ? uFloor.y : uFloor.x, -0.5 * box.y), -0.5 * box.z), rel = mod(p - uCam - low, box) + low, w = uCam + rel;
    vec2 e = abs(rel.xz) / (0.5 * box.xz);
    float al = (1.0 - smoothstep(0.72, 1.0, max(e.x, e.y))) * (1.0 - smoothstep(0.82, 1.0, (rel.y - low.y) / box.y)) * uAlpha;
    // under a roof, a balcony or a crate: none
    vec2 q = (w.xz - uBox.xy) * uBox.zw;
    if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0) al *= smoothstep(0.0, 0.10, w.y - (uTall.x - texture2D(uTop, vec2(q.x, 1.0 - q.y)).r * uTall.y));
    vec4 v = viewMatrix * vec4(w, 1.0); float z = -v.z, s = lump ? 0.013 + 0.012 * h1 : 0.007 + 0.009 * h1 * h1, px = uPx * s / max(z, 0.01);
    al *= smoothstep(0.35, 0.9, z) * (1.0 - smoothstep(uTallest * 0.55, uTallest, px));      // (never right in front of your eyes)
    float grow = max(1.0, 0.95 / px); s *= grow; al /= grow * sqrt(grow);                    // (far off: as small as a dot can be, and fainter)
    if (al < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    // drawn out along the way it moves across the screen: falling, blown along, and you running or flying through it
    vec3 mv = mat3(viewMatrix) * ((uWind + vec3(0.0, -1.15 * speed, 0.0)) * ${STILL.toFixed(5)} - uMove) * 0.5, A = v.xyz - mv, B = v.xyz + mv;
    vec2 d = A.z < -0.1 && B.z < -0.1 ? (B.xy / -B.z - A.xy / -A.z) * z * 0.5 : vec2(0.0);
    float len = length(d); vec2 ax = len > 1e-5 ? d / len : vec2(0.0, 1.0); len = min(len, 0.12 * z);
    vLong = len / s; vUv = vec2(position.x, position.y * (1.0 + vLong)); vLobe = vec2(cos(a * 1.7), sin(a * 1.7)) * (0.20 + 0.18 * h2);
    v.xy += ax * position.y * (s + len) + vec2(ax.y, -ax.x) * position.x * s;
    gl_Position = projectionMatrix * v;
    vA = al / (1.0 + 0.5 * vLong);
    // light: the sky's, and more of the sun's where you look towards it
    vec3 way = normalize(rel); vCol = uAmb * (0.94 + 0.12 * h3) + uSun * (0.10 + 0.55 * pow(max(dot(way, uSunDir), 0.0), 5.0));
    #ifdef NIGHT
      float lit = 0.0;
      for (int i = 0; i < ${LAMPS}; i++) if (uLampP[i].w > 0.0) {
        vec3 L = w - uLampP[i].xyz; float dl = max(length(L), 0.05), cone = smoothstep(0.932, 0.985, dot(L / dl, uLampD[i].xyz));
        if (cone > 0.0) lit += uLampP[i].w * cone / (1.0 + 0.035 * dl * dl) * flashSeen(uRing, uLampD[i].w, uLampP[i].xyz, vec2(-1000.0, 1000.0), w);
      }
      vec3 warm = vec3(0.0);
      for (int i = 0; i < ${BULBS}; i++) if (uBulb[i].w > 0.0) { float dl = distance(w, uBulb[i].xyz); warm += vec3(1.0, 0.80, 0.50) * uBulb[i].w * (1.0 - smoothstep(1.5, 4.5, dl)) / (1.0 + 1.3 * dl * dl); }
      vCol += vec3(1.0, 0.95, 0.84) * min(lit, 1.0) * 0.85 + warm;
      vA *= 0.35 + 0.65 * clamp(max(vCol.r, vCol.b) * 1.6, 0.0, 1.0);
    #endif
  }`;
const FRAG = /* glsl */`
  varying vec2 vUv; varying vec3 vCol; varying float vA; flat varying float vLong; flat varying vec2 vLobe;
  void main() {
    // a lump of crystals: three soft blobs, turning; a line where it flies past
    vec2 q = vec2(vUv.x, vUv.y - clamp(vUv.y, -vLong, vLong));
    float r = min(length(q) * 1.12, min(length(q - vLobe) * 1.65, length(q + vLobe.yx * vec2(0.9, -0.8)) * 1.75));
    float a = vA * (1.0 - smoothstep(0.0, 1.0, r)) * 1.25;
    if (a < 0.004) discard;
    gl_FragColor = vec4(vCol, a);
    #include <colorspace_fragment>
  }`;

export class Snowfall {
  // group: the finished map (it is looked at from above, then the flakes are added to it); box: see coverPicture; floor: height of the ground
  // opts: many (High), base = how hard it always snows, light = { amb, sun: [r, g, b], sunDir }, night, bulbs [[x, y, z]…], shade(fall, lay, wind)
  constructor(renderer, group, box, { many = false, base = 0, floor = 0, light, night = false, bulbs = [], shade = null } = {}) {
    this.base = base; this.shade = shade; this.floor = floor; this.bulbs = bulbs; this.night = night;
    this.n = many ? 16000 : 7000; this.t = 0; this.fall = 0; this.lay = 0; this.wind = [0, 0]; this.was = null;
    const cover = this.cover = coverPicture(renderer, group, box), u = (value) => ({ value }), V = (n, a) => Array.from({ length: n }, () => new THREE.Vector4(0, 0, 0, a));
    cover.draw();
    this.U = {
      uCam: u(new THREE.Vector3()), uMove: u(new THREE.Vector3()), uWind: u(new THREE.Vector3()), uAmb: u(new THREE.Vector3(...light.amb)), uSun: u(new THREE.Vector3(...light.sun)), uSunDir: u(light.sunDir.clone().normalize()),
      uDrift: u(new THREE.Vector2()), uTall: u(cover.uTall), uFloor: u(new THREE.Vector2()), uBox: u(cover.uBox), uTop: u(cover.tex), uFallen: u(0), uTime: u(0), uPx: u(600), uTallest: u(9), uAlpha: u(1),
    };
    if (night) Object.assign(this.U, { uRing: u(null), uLampP: u(V(LAMPS, 0)), uLampD: u(V(LAMPS, -1)), uBulb: u(V(BULBS, 0)) });
    const geo = this.geo = new THREE.InstancedBufferGeometry(), seed = new Float32Array(this.n * 4);
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3)); geo.setIndex([0, 1, 2, 0, 2, 3]);
    for (let i = 0; i < seed.length; i++) seed[i] = chance(i, 77);
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 4)); geo.instanceCount = 0;
    const mat = this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.U, defines: night ? { NIGHT: 1 } : {}, transparent: true, depthWrite: false, fog: false });
    const mesh = this.mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.renderOrder = 6; mesh.userData.snow = true; mesh.visible = false;
    mesh.onBeforeRender = (r, scene, camera) => this.aim(r, camera);
    group.add(mesh);
    this.gone = false;
    whenBack(renderer, () => { if (!this.gone) cover.draw(); });      // (a phone took the picture away and gave it back empty)
  }

  // where the camera is, and how fast it goes (in real time: in a replay it may fly while the snow hangs still)
  aim(renderer, camera) {
    const U = this.U, e = camera.matrixWorld.elements, now = performance.now(), W = this.was, cam = U.uCam.value.set(e[12], e[13], e[14]), rt = renderer.getRenderTarget();
    const high = rt ? rt.height : renderer.getDrawingBufferSize(size).y;
    if (!W || now - W.at > 4) {
      const dt = W ? (now - W.at) / 1000 : 0;
      const v = W && dt < 0.2 ? U.uMove.value.copy(cam).sub(W.p).divideScalar(dt).length() : 0;
      if (v > 0 && v < 45) U.uMove.value.multiplyScalar(STILL + (SHUTTER - STILL) * clamp((v - 6) / 10)); else U.uMove.value.set(0, 0, 0);      // (faster than anything flies: moved somewhere else)
      this.was = { p: (W ? W.p : new THREE.Vector3()).copy(cam), at: now };
    }
    const f = camera.projectionMatrix.elements[5];
    U.uPx.value = f * 0.5 * high; U.uTallest.value = high * 0.011;
    U.uAlpha.value = 0.92 / (1 + 0.22 * Math.max(0, f / 1.3 - 1));      // (through a scope: fainter)
    U.uFloor.value.set(this.floor - 0.4 - cam.y, this.floor - 0.4 - cam.y);
    if (this.night && this.bulbs.length) {
      const near = this.bulbs.map(b => [Math.hypot(b[0] - cam.x, b[2] - cam.z), b]).sort((a, b) => a[0] - b[0]);
      U.uBulb.value.forEach((v, i) => { const b = near[i]; if (b) v.set(b[1][0], b[1][1], b[1][2], 0.55); else v.w = 0; });
    }
    this.mat.uniformsNeedUpdate = true;
  }

  // the lamps people hold (night): [{ p, d (its direction), k 0 … 1, row }], ring = flashshadow.js' picture of where each one's light gets
  lamps(list, ring) {
    if (!this.night) return;
    this.U.uRing.value = ring;
    this.U.uLampP.value.forEach((v, i) => { const l = list[i]; if (l) { v.set(l.p.x, l.p.y, l.p.z, l.k); this.U.uLampD.value[i].set(l.d.x, l.d.y, l.d.z, l.row); } else v.w = 0; });
  }

  // each picture: dt = seconds of the game's own clock (0 = time stands still, and so does the snow), ms = the time of day
  update(dt, ms) {
    const w = snowWeather(ms), f = forced(), U = this.U, t = this.t += dt;
    const fall = this.fall = Math.max(this.base, f == null ? w.fall : f), lay = this.lay = f == null ? w.lay : f;
    const gust = 1 + 0.45 * Math.sin(t * 0.37) + 0.3 * Math.sin(t * 0.91 + 1.3), to = Math.min(1, dt * 0.4);
    for (const i of [0, 1]) this.wind[i] += (w.wind[i] - this.wind[i]) * (dt && !this.blown ? 1 : to);
    if (dt) this.blown = true;
    U.uWind.value.set(this.wind[0] * gust, 0, this.wind[1] * gust);
    U.uDrift.value.x += U.uWind.value.x * dt; U.uDrift.value.y += U.uWind.value.z * dt;
    U.uFallen.value += 1.15 * dt; U.uTime.value = t;
    this.geo.instanceCount = Math.round(this.n * Math.min(1, fall * (0.35 + 0.65 * fall)));
    this.mesh.visible = this.geo.instanceCount > 0;
    if (this.shade) this.shade(Math.max(0, (fall - this.base) / (1 - this.base)), lay);
  }

  // (the picture's faint colour fringe towards the corners would turn every flake there into a tiny rainbow)
  soften(post) { if (post) post.compMat.uniforms.fringe.value = 1 - 0.85 * Math.min(1, this.fall * 2.5); }

  dispose() { this.gone = true; this.geo.dispose(); this.mat.dispose(); this.cover.dispose(); }
}
const size = new THREE.Vector2();

// What a shower does to a place with a plain painted sky (the Winter Fair, the Frozen Peak): greyer and a little hazier, a softer sun, more
// light from the sky instead. sky: the dome (an unlit material with a picture)
export function plainShade({ fog, sun, hemi, sky, grey = '#c6d0da' }) {
  const G = new THREE.Color(grey), was = { fog: fog.color.clone(), near: fog.near, far: fog.far, sun: sun.intensity, hemi: hemi.intensity }, veil = { value: new THREE.Vector4(G.r, G.g, G.b, 0) };
  sky.material.onBeforeCompile = (sh) => {
    sh.uniforms.uVeil = veil;
    sh.fragmentShader = 'uniform vec4 uVeil;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = mix(diffuseColor.rgb, uVeil.rgb, uVeil.a);');
  };
  return (fall) => {
    fog.color.copy(was.fog).lerp(G, 0.9 * fall); fog.near = was.near * (1 - 0.12 * fall); fog.far = was.far * (1 - 0.12 * fall);
    sun.intensity = was.sun * (1 - 0.5 * fall); hemi.intensity = was.hemi * (1 + 0.28 * fall); veil.value.w = 0.8 * fall;
  };
}
