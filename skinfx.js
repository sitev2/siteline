// Gun skin patterns: drawn by a few lines of shader code on the gun's own material (no pictures to load), laid out in the
// gun's own space (metres), so a pattern runs across the whole gun the same way on every part and every gun, the view
// model, a player's hands and the shop's pictures alike. Cheap enough for phones and Low graphics (MeshLambertMaterial
// there): only the gun's own pixels run it, a little value noise at most.
// models.js skinGun() calls paintPattern(material, slotLook) when a slot has `pat`:
//   { pat: kind, a, b, c: '#rrggbb' (the pattern's colours), scale (features per metre, default 25), glow: '#rrggbb'
//     (the accent lines / cells shine in this colour), anim: speed (mythic skins: the glow moves; flames rise) }
// Kinds: camo, digital, stripes, tiger, hex, marble, carbon, wave, damascus, circuit, flame, crystal, splatter, aurora.
import * as THREE from 'three';

export const PATTERNS = ['camo', 'digital', 'stripes', 'tiger', 'hex', 'marble', 'carbon', 'wave', 'damascus', 'circuit', 'flame', 'crystal', 'splatter', 'aurora'];
const time = { value: 0 };                 // shared clock for moving patterns
export const tickSkins = () => { time.value = (performance.now() / 1000) % 1000; };

const COMMON = /* glsl */`
varying vec3 vSkP;
uniform vec3 uSkA, uSkB, uSkC, uSkG;
uniform float uSkS, uSkAnim, uSkT;
float skH(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float skN(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(skH(i), skH(i + vec3(1, 0, 0)), f.x), mix(skH(i + vec3(0, 1, 0)), skH(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(skH(i + vec3(0, 0, 1)), skH(i + vec3(1, 0, 1)), f.x), mix(skH(i + vec3(0, 1, 1)), skH(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float skF(vec3 p) { return skN(p) * 0.6 + skN(p * 2.03 + 7.1) * 0.3 + skN(p * 4.1 + 3.0) * 0.1; }
float skStep(float t, float x) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(t - w, t + w, x); }
`;

// each kind: sets vec3 col (the paint) and float g (0–1: where the accent / glow is)
const KIND = {
  camo: `float n = skF(sp * 0.55); col = mix(mix(uSkA, uSkB, skStep(0.45, n)), uSkC, skStep(0.6, n)); g = skStep(0.6, n);`,
  digital: `vec3 q = floor(sp * 1.4) / 1.4; float n = skF(q * 0.55); col = mix(mix(uSkA, uSkB, step(0.44, n)), uSkC, step(0.6, n)); g = step(0.6, n);`,
  stripes: `float s = fract((sp.z + sp.y * 0.8) * 0.18); col = mix(uSkA, uSkB, skStep(0.5, s)); float e = min(abs(s - 0.5), min(s, 1.0 - s)); g = 1.0 - skStep(0.04, e); col = mix(col, uSkC, g);`,
  tiger: `float s = sin((sp.z + sp.y * 0.3 + skF(sp * 0.35) * 5.0) * 1.3); col = mix(uSkA, uSkB, skStep(0.35, s)); g = skStep(0.8, s); col = mix(col, uSkC, g * 0.8);`,
  hex: `vec2 p = sp.zy * 0.35; vec2 r = vec2(1.0, 1.732), h = r * 0.5; vec2 a = mod(p, r) - h, b = mod(p - h, r) - h;
    vec2 gv = dot(a, a) < dot(b, b) ? a : b; vec2 id = p - gv; vec2 q = abs(gv); float hd = max(dot(q, vec2(0.5, 0.866)), q.x);
    col = skH(vec3(id, 1.0)) > 0.78 ? uSkC : uSkA; g = skStep(0.43, hd); col = mix(col, uSkB, g);`,
  marble: `float v = abs(sin((sp.z + sp.y) * 0.5 + skF(sp * 0.35) * 8.0)); float vein = pow(1.0 - v, 6.0);
    col = mix(uSkA, uSkC, skF(sp * 0.12 + 4.0) * 0.6); g = clamp(vein * 1.6, 0.0, 1.0); col = mix(col, uSkB, g);`,
  carbon: `vec2 p = sp.zy * 0.9; vec2 c = floor(p), f = fract(p); float s = mod(c.x + c.y, 2.0) > 0.5 ? f.x : f.y;
    float sh = 0.55 + 0.45 * sin(s * 3.1416); col = mix(uSkA, uSkB, sh); g = skStep(0.97, sh); col = mix(col, uSkC, g * 0.5);`,
  wave: `float t = 0.5 + 0.5 * sin((vSkP.y * 1.6 - vSkP.z) * uSkS * 0.16 + skF(sp * 0.15) * 1.5);
    col = t < 0.5 ? mix(uSkA, uSkC, t * 2.0) : mix(uSkC, uSkB, t * 2.0 - 1.0); g = smoothstep(0.85, 1.0, t);`,
  damascus: `float s = fract((sp.y + skF(sp * 0.18) * 3.0 + sin(sp.z * 0.35) * 0.9) * 0.55);
    float l = smoothstep(0.42, 0.5, s) - smoothstep(0.88, 0.98, s); col = mix(uSkA, uSkB, l); g = 1.0 - skStep(0.06, abs(s - 0.5)); col = mix(col, uSkC, g * 0.7);`,
  circuit: `vec2 p = sp.zy * 0.45; vec2 c = floor(p), f = fract(p); float r = skH(vec3(c, 2.0));
    float d = r < 0.5 ? abs(f.y - 0.5) : abs(f.x - 0.5); if (r > 0.85) d = min(abs(f.y - 0.5), abs(f.x - 0.5));
    float node = abs(length(f - 0.5) - 0.13); g = max(1.0 - skStep(0.05, d), 1.0 - skStep(0.035, node));
    col = mix(mix(uSkA, uSkC, skH(vec3(c, 5.0)) * 0.35), uSkB, g);`,
  flame: `float n = skF(vec3(sp.z * 0.3, sp.y * 0.45 - uSkT * uSkAnim * 1.6, sp.x * 0.3)); float m = n - (0.42 + vSkP.y * 3.2);
    col = mix(uSkA, uSkB, skStep(0.0, m)); col = mix(col, uSkC, skStep(0.16, m)); g = smoothstep(0.0, 0.2, m);`,
  crystal: `vec2 p = sp.zy * 0.3; vec2 c = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0; float idv = 0.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 o = vec2(float(i), float(j)); vec2 pt = o + vec2(skH(vec3(c + o, 3.0)), skH(vec3(c + o, 9.0)));
      float d = length(pt - f); if (d < d1) { d2 = d1; d1 = d; idv = skH(vec3(c + o, 7.0)); } else if (d < d2) d2 = d; }
    col = mix(uSkA, uSkC, idv * 0.8); g = 1.0 - skStep(0.06, d2 - d1); col = mix(col, uSkB, g);`,
  splatter: `float n = skF(sp * 0.7); float k = skN(sp * 3.5 + 11.0); col = uSkA; col = mix(col, uSkB, skStep(0.66, n)); g = skStep(0.86, k) * (1.0 - skStep(0.66, n)); col = mix(col, uSkC, g);`,
  aurora: `float v = skF(vec3(sp.z * 0.12 + uSkT * uSkAnim * 0.25, sp.y * 0.5, sp.x * 0.2)); float band = sin(v * 9.0 + sp.z * 0.08);
    col = mix(uSkA, uSkB, smoothstep(0.2, 1.0, band)); col = mix(col, uSkC, smoothstep(0.6, 1.0, -band) * 0.8); g = smoothstep(0.5, 1.0, band); float st = skStep(0.93, skN(sp * 4.0 + 2.0)); col = mix(col, vec3(1.0), st * 0.7); g = max(g, st);`,
};

const c3 = (hex, dflt) => new THREE.Color(hex || dflt);
// Give a (cloned, per-mesh) material a pattern. d = the slot's look (see the top of this file).
export function paintPattern(m, d) {
  const kind = KIND[d.pat] ? d.pat : 'camo';
  const u = {
    uSkA: { value: c3(d.a, '#808080') }, uSkB: { value: c3(d.b, '#404040') }, uSkC: { value: c3(d.c || d.b, '#202020') },
    uSkG: { value: c3(d.glow, '#000000') }, uSkS: { value: d.scale || 25 }, uSkAnim: { value: d.anim || 0 }, uSkT: time,
  };
  m.color.set('#ffffff');
  m.map = null;
  const glow = !!d.glow;
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSkP = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 sp = vSkP * uSkS; vec3 col = uSkA; float g = 0.0;
        { ${KIND[kind]} }
        diffuseColor.rgb = col;`)
      .replace('#include <emissivemap_fragment>', glow ? `#include <emissivemap_fragment>
        float pulse = uSkAnim > 0.0 && ${kind === 'flame' ? 'false' : 'true'} ? 0.45 + 0.55 * (0.5 + 0.5 * sin(vSkP.z * 18.0 - uSkT * uSkAnim * 3.0)) : 1.0;
        totalEmissiveRadiance += uSkG * g * pulse;` : '#include <emissivemap_fragment>');
  };
  m.customProgramCacheKey = () => 'skin:' + kind + (glow ? ':g' : '');
  m.needsUpdate = true;
  return m;
}
