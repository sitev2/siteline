// The surfaces of the 2v2 and deathmatch maps, close up (used by mapfx.js; graphics "Effects quality" Medium and up).
// No image files: each kind of surface is a little piece of shader code that says how high the surface is at every point
// (joints, chips, grain, ripples, rivets…), what colour it has there and how shiny it is. The graphics card draws it once,
// when the map loads, into two pictures that repeat without a seam:
//   a: how much lighter / darker (and warmer / colder) than the wall's own colour (squared, 0 … 2), and in its alpha how much
//      of the material UNDER it shows (mortar between bricks, rust under paint, stone under flaking plaster, sand between setts)
//   b: which way the surface leans there (x, y), how closed in it is (joints, holes), and how shiny it is; kinds with deep relief (deep:)
//      keep how HIGH it is there instead (0 = the bottom of the joints, 1 = the top of the stones): mapfx.js looks and lights into it
// One set serves every colour of that kind, so a map needs about five of them.
import * as THREE from 'three';
import { whenBack } from './envmap.js';

const LIB = /* glsl */`
  precision highp float;
  uniform float uPass, uPx, uSeed;
  varying vec2 vUv;
  vec3 gC; float gM, gG, gA;            // colour, how much of the material under it, gloss, how open (1) or closed in (0)
  float h11(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float H(vec2 c, float k) { return h11(c + vec2(k * 17.13 + uSeed, k * 5.71)); }
  // smooth noise that repeats after f steps, and a few layers of it (all 0 … 1; p runs 0 … 1 across the picture)
  float vn(vec2 q, vec2 f, float k) {
    vec2 i = floor(q), u = q - i; u = u * u * u * (u * (u * 6.0 - 15.0) + 10.0);
    vec2 a = mod(i, f), b = mod(i + 1.0, f);
    return mix(mix(H(a, k), H(vec2(b.x, a.y), k), u.x), mix(H(vec2(a.x, b.y), k), H(b, k), u.x), u.y);
  }
  float fb2(vec2 p, vec2 f, int n, float k) {
    float s = 0.0, a = 0.5, t = 0.0;
    for (int i = 0; i < 6; i++) { if (i >= n) break; s += a * vn(p * f, f, k + float(i)); t += a; a *= 0.5; f *= 2.0; }
    return s / t;
  }
  float fb(vec2 p, float f, int n, float k) { return fb2(p, vec2(f), n, k); }
  // scattered cells: x = distance to the nearest point, y = to the second nearest (in cells), z = the cell's own number
  vec3 cells(vec2 p, vec2 f, float jit, float k) {
    vec2 q = p * f, i = floor(q), u = q - i; vec3 r = vec3(9.0, 9.0, 0.0);
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
      vec2 o = vec2(float(x), float(y)), c = mod(i + o, f);
      float d = length(o + 0.5 + (vec2(H(c, k), H(c, k + 1.0)) - 0.5) * jit - u);
      if (d < r.x) { r.y = r.x; r.x = d; r.z = H(c, k + 2.0); } else if (d < r.y) r.y = d;
    }
    return r;
  }
  // stones laid in rows. S = the picture's size in metres; every row holds n … n + v stones; bond 1 = every other row shifted
  // half a stone (bricks), 0 = any old way; jit = how uneven the joints are; R = rounded corners (m)
  struct Stone { float d; vec2 id; vec2 c; vec2 q; };      // metres to the edge, its number, its size (m), where on it (−1 … 1)
  Stone course(vec2 p, float S, float rows, float n, float v, float bond, float jit, float R) {
    Stone s; float y = p.y * rows, r = floor(y), fy = y - r, rr = mod(r, rows);
    n += floor(H(vec2(rr, 3.0), 41.0) * (v + 0.999));
    float x = p.x * n + (bond > 0.5 ? mod(rr, 2.0) * 0.5 : H(vec2(rr, 7.0), 42.0) * n), i = floor(x);
    #define JT(j) ((j) + (H(vec2(mod(j, n), rr), 43.0) - 0.5) * jit)
    if (x < JT(i)) i -= 1.0; else if (x >= JT(i + 1.0)) i += 1.0;
    float a = JT(i), b = JT(i + 1.0), w = (b - a) * S / n, hg = S / rows, px = (x - a) * S / n, py = fy * hg;
    vec2 q = min(vec2(px, py), vec2(w - px, hg - py));
    s.d = q.x < R && q.y < R ? R - length(R - q) : min(q.x, q.y);
    s.id = vec2(mod(i, n), rr); s.c = vec2(w, hg); s.q = vec2(px / w, py / hg) * 2.0 - 1.0;
    return s;
  }
  // a thin wandering crack: 1 on it
  float crack(vec2 p, float f, float w, float k) {
    vec2 q = p + (vec2(fb(p, 7.0, 4, k), fb(p, 7.0, 4, k + 4.0)) - 0.5) * 0.085;
    vec3 c = cells(q, vec2(f), 0.95, k + 8.0);
    float on = smoothstep(0.52, 0.62, fb(p, 3.0, 2, k + 12.0));
    return (1.0 - smoothstep(0.0, w, c.y - c.x)) * on;
  }
  // small irregular knocks and holes: f = how close together, some = how many of them (0 … 1), k = its own number
  float knocks(vec2 p, float f, float some, float k) {
    vec2 q = p + (vec2(fb(p, f * 1.5, 3, k + 5.0), fb(p, f * 1.5, 3, k + 9.0)) - 0.5) * (1.3 / f);
    vec3 c = cells(q, vec2(f), 0.9, k); float r = 0.10 + 0.24 * fract(c.z * 57.0);
    return step(1.0 - some, c.z) * smoothstep(r, r * 0.55, c.x);
  }
  float ridge(float x) { return 1.0 - abs(2.0 * x - 1.0); }
`;

// boards with grain: along x, 'rows' boards across the picture (S metres), used by planks, crates and floors
const WOOD = /* glsl */`
  float grain(vec2 p, vec2 f, float k) {
    float w = fb2(p, vec2(f.x, f.y * 0.25), 2, k + 20.0);
    float g = fb2(p + vec2(0.0, (w - 0.5) * 0.02), vec2(f.x, f.y), 3, k);
    return g;
  }
`;

// size = metres across one repeat · code: surf(p) returns the height in metres
// deep = [lowest, highest (metres, from surf), how shiny down there, how shiny on top]: after changing a surf()
// measure the first two again (paint h into a float picture and take 0.5 % … 95 % of it)
const KINDS = {
  // big dressed stones, worn and pitted
  blocks: { size: 3, deep: [-0.0010, 0.0410, 0.08, 0.20], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 9.0, 4, 1.0), fb(p, 9.0, 4, 6.0)) - 0.5;
      Stone s = course(p + w * 0.014, 3.0, 6.0, 2.0, 2.0, 0.0, 0.5, 0.035);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 13.0, 4, 11.0), fine = fb(p, 70.0, 3, 16.0);
      float d = s.d + (rough - 0.5) * 0.026;
      float face = smoothstep(0.003, 0.016, d) * 0.72 + smoothstep(0.010, 0.050, d) * 0.28, joint = 1.0 - smoothstep(0.004, 0.014, d);
      float pit = knocks(p, 26.0, 0.16, 22.0) * step(0.25, t2);
      float hewn = smoothstep(0.30, 0.70, t2) * (ridge(fb(p + vec2(t, t2) * 0.37, 7.0, 4, 27.0)) - 0.75);      // some faces are left as they broke: ridges and hollows
      float tool = (t > 0.55 ? ridge(fract((p.x + p.y * (t2 - 0.5)) * 66.0 + rough * 2.0)) : 0.5);      // the mason's tool marks on some of them
      float h = face * (0.026 + 0.010 * t) + (rough - 0.5) * 0.020 * face + (fine - 0.5) * 0.004 + (tool - 0.5) * 0.0026 * face - pit * 0.008 + hewn * 0.030 * face;
      h += dot(s.q, vec2(t - 0.5, t2 - 0.5)) * 0.012 * face;
      float lip = smoothstep(0.012, 0.03, d) * (1.0 - smoothstep(0.03, 0.075, d));
      gC = vec3(0.86 + 0.26 * t) * mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 1.0, 1.06), t2);
      gC *= (0.84 + 0.32 * rough) * (0.93 + 0.14 * fine) * (1.0 + 0.10 * lip) * (1.0 - 0.13 * pit);
      gC = mix(gC, vec3(0.70, 0.67, 0.62) * (0.8 + 0.4 * fine), joint);
      gA = mix(0.44, 1.0, smoothstep(0.0, 0.03, d)) * (1.0 - 0.28 * pit); gG = 0.10 + 0.10 * t2 * face; gM = 0.0;
      return h;
    }` },
  brick: { size: 3, deep: [-0.0020, 0.0215, 0.08, 0.20], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 24.0, 3, 1.0), fb(p, 24.0, 3, 6.0)) - 0.5;
      Stone s = course(p + w * 0.005, 3.0, 32.0, 11.0, 0.0, 1.0, 0.08, 0.012);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 40.0, 4, 11.0), big = fb(p, 4.0, 3, 15.0);
      float d = s.d + (rough - 0.5) * 0.009;
      float face = smoothstep(0.002, 0.010, d), joint = 1.0 - smoothstep(0.003, 0.0065, d);
      float spall = smoothstep(0.90, 0.97, t2) * smoothstep(0.42, 0.6, rough);                         // some have lost their face
      float h = face * 0.017 + (rough - 0.5) * 0.005 + (t - 0.5) * 0.009 * face - spall * 0.010 + dot(s.q, vec2(t2 - 0.5, t - 0.5)) * 0.005 * face;
      gC = vec3(0.74 + 0.44 * t);
      gC *= mix(vec3(1.14, 0.92, 0.84), vec3(0.88, 1.03, 1.10), t2);
      if (t2 < 0.07) gC *= 0.55;                                                                      // burnt ones
      if (t > 0.94) gC = gC * 0.8 + vec3(0.36, 0.34, 0.28);                                             // pale ones
      gC *= 0.82 + 0.36 * rough; gC *= 1.0 + spall * 0.25;
      gC = mix(gC, vec3(1.24, 1.22, 1.18) * (0.9 + 0.2 * rough), joint * 0.0);
      gM = joint * (0.86 + 0.14 * rough);
      float salt = smoothstep(0.62, 0.78, big) * (0.35 + 0.65 * rough); gM = max(gM, salt * 0.26);       // salt that has bloomed out of the wall
      gA = mix(0.42, 1.0, smoothstep(0.0, 0.011, d)); gG = 0.10 + 0.12 * t * face;
      return h;
    }` },
  // smooth render: trowel marks, a few hair cracks, small knocks
  plaster: { size: 3, code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), trowel = fb2(p + vec2(big * 0.12, 0.0), vec2(5.0, 16.0), 3, 7.0), fine = fb(p, 110.0, 2, 13.0), mid = fb(p, 26.0, 3, 17.0);
      float cr = crack(p, 3.0, 0.009, 31.0) * 0.6, knock = knocks(p, 7.0, 0.035, 44.0);
      float h = (trowel - 0.5) * 0.011 + (mid - 0.5) * 0.003 + (fine - 0.5) * 0.0016 - cr * 0.006 - knock * 0.010;
      gC = vec3(0.90 + 0.20 * big) * mix(vec3(1.03, 1.0, 0.95), vec3(0.97, 1.0, 1.04), trowel);
      gC *= (0.95 + 0.10 * mid) * (0.965 + 0.07 * fine) * (1.0 - 0.42 * cr);
      gM = knock * 0.5; gA = 1.0 - 0.4 * cr - 0.2 * knock; gG = 0.10 + 0.08 * trowel;
      return h;
    }` },
  // old lime plaster coming away in sheets: the rough stone it was laid on shows underneath
  oldplaster: { size: 3, deep: [-0.0260, 0.0040, 0.07, 0.14], code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), trowel = fb2(p, vec2(6.0, 14.0), 3, 7.0), fine = fb(p, 100.0, 2, 13.0), mid = fb(p, 22.0, 4, 17.0);
      float lost = fb(p, 4.0, 3, 61.0) * 0.72 + mid * 0.28, edge = 0.665;
      float gone = smoothstep(edge, edge + 0.006, lost), near = smoothstep(edge - 0.05, edge, lost) * (1.0 - gone);
      float cr = crack(p, 3.0, 0.010, 31.0) * 0.7 * (1.0 - gone);
      vec2 w = vec2(mid, fb(p, 22.0, 3, 23.0)) - 0.5;
      Stone s = course(p + w * 0.02, 3.0, 20.0, 9.0, 3.0, 0.0, 0.6, 0.03);
      float t = H(s.id, 51.0), st = smoothstep(0.0, 0.03, s.d);
      float h = mix((trowel - 0.5) * 0.012 + (mid - 0.5) * 0.004 + (fine - 0.5) * 0.002 - cr * 0.003 + near * 0.004, -0.032 + st * (0.014 + 0.008 * t) + (mid - 0.5) * 0.010, gone);
      gC = vec3(0.86 + 0.28 * big) * mix(vec3(1.05, 1.0, 0.92), vec3(0.96, 1.0, 1.05), trowel) * (0.92 + 0.16 * mid) * (0.965 + 0.07 * fine);
      gC *= (1.0 - 0.4 * cr) * (1.0 + 0.12 * near);
      vec3 stone = vec3(0.72 + 0.4 * t) * (0.8 + 0.4 * mid) * mix(0.55, 1.0, st);
      gC = mix(gC, stone, gone); gM = gone; gA = mix(1.0 - 0.3 * cr, mix(0.45, 0.95, st), gone); gG = 0.08 + 0.08 * trowel * (1.0 - gone);
      return h;
    }` },
  // cast concrete floor: big slabs with a joint, stains, hair cracks, little air holes
  concrete: { size: 4, code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), mid = fb(p, 17.0, 4, 9.0), fine = fb(p, 150.0, 2, 14.0);
      vec2 e = min(p, 1.0 - p) * 4.0; float d = min(e.x, e.y) + (mid - 0.5) * 0.012;
      float joint = 1.0 - smoothstep(0.006, 0.012, d), lip = smoothstep(0.008, 0.03, d);
      float cr = crack(p, 3.0, 0.009, 31.0);
      vec3 c = cells(p, vec2(60.0), 0.9, 71.0); float hole = (1.0 - smoothstep(0.06, 0.16, c.x)) * step(0.8, c.z);
      float worn = smoothstep(0.55, 0.75, fb(p, 6.0, 3, 80.0));                                       // the skin has worn off: the stones in it show
      vec3 ag = cells(p, vec2(120.0), 0.9, 90.0);
      float h = lip * 0.007 - joint * 0.018 + (mid - 0.5) * 0.0055 + (fine - 0.5) * 0.0016 - cr * 0.008 - hole * 0.005 + worn * (ag.y - ag.x - 0.3) * 0.004;
      gC = vec3(0.82 + 0.36 * big) * (0.90 + 0.20 * mid) * (0.95 + 0.10 * fine) * mix(vec3(1.02, 1.0, 0.96), vec3(0.97, 1.0, 1.03), mid);
      gC *= mix(1.0, 0.84 + 0.36 * ag.z, worn * 0.7); gC *= (1.0 - 0.45 * cr) * (1.0 - 0.45 * hole) * (1.0 - 0.6 * joint);
      gM = 0.0; gA = (1.0 - 0.5 * joint) * (1.0 - 0.35 * cr); gG = 0.16 + 0.16 * (1.0 - worn) * big;
      return h;
    }` },
  // concrete walls: shuttering panels, tie holes, rain-washed
  panel: { size: 3, deep: [-0.0160, 0.0050, 0.10, 0.22], code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), mid = fb(p, 15.0, 4, 9.0), fine = fb(p, 120.0, 2, 14.0), wash = fb2(p, vec2(26.0, 2.0), 3, 18.0);
      vec2 g = p * vec2(2.0, 2.0), id = floor(g), f = fract(g); vec2 e = min(f, 1.0 - f) * 1.5; float d = min(e.x, e.y);
      float joint = 1.0 - smoothstep(0.004, 0.012, d), t = H(id, 51.0);
      vec2 q = abs(f - 0.5) * 1.5 - vec2(0.47, 0.47); float tie = length(q), hole = 1.0 - smoothstep(0.018, 0.024, tie), rim = smoothstep(0.022, 0.03, tie) * (1.0 - smoothstep(0.03, 0.05, tie));
      vec3 c = cells(p, vec2(44.0), 0.9, 71.0); float pore = (1.0 - smoothstep(0.05, 0.17, c.x)) * step(0.72, c.z);
      float cr = crack(p, 3.0, 0.009, 31.0);
      float h = -joint * 0.014 + (t - 0.5) * 0.009 + (mid - 0.5) * 0.006 + (fine - 0.5) * 0.0016 - pore * 0.006 - hole * 0.026 - cr * 0.007;
      gC = vec3(0.88 + 0.18 * big + 0.10 * (t - 0.5)) * (0.90 + 0.20 * mid) * (0.955 + 0.09 * fine) * (0.86 + 0.28 * wash);
      gC *= mix(vec3(1.03, 1.0, 0.95), vec3(0.97, 1.0, 1.03), wash);
      gC *= (1.0 - 0.42 * joint) * (1.0 - 0.35 * pore) * (1.0 - 0.7 * hole) * (1.0 + 0.10 * rim) * (1.0 - 0.4 * cr);
      gM = 0.0; gA = (1.0 - 0.4 * joint) * (1.0 - 0.6 * hole) * (1.0 - 0.3 * pore); gG = 0.12 + 0.14 * wash;
      return h;
    }` },
  // dry sand: wind ripples, fine grit, a pebble here and there
  sand: { size: 4, code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), mid = fb(p, 12.0, 4, 9.0), fine = fb(p, 170.0, 2, 14.0);
      float warp = fb(p, 5.0, 3, 20.0) * 1.6 + mid * 0.35, r = fract(p.x * 9.0 + p.y * 24.0 + warp * 2.2), rip = r < 0.68 ? r / 0.68 : (1.0 - r) / 0.32;
      rip = rip * rip * (3.0 - 2.0 * rip); float where = smoothstep(0.40, 0.62, fb(p, 4.0, 2, 33.0));
      vec3 c = cells(p + (vec2(mid, fb(p, 40.0, 2, 24.0)) - 0.5) * 0.020, vec2(46.0), 0.95, 71.0); float sz = 0.08 + 0.26 * fract(c.z * 97.0) * fract(c.z * 31.0), on = step(0.93, c.z), peb = on * (1.0 - smoothstep(sz * 0.8, sz, c.x));
      float h = (mid - 0.5) * 0.020 + rip * where * 0.0110 + (fine - 0.5) * 0.0030 + peb * 0.011 * sqrt(max(0.0, 1.0 - c.x * c.x / (sz * sz)));
      gC = vec3(0.90 + 0.20 * big) * (0.93 + 0.14 * mid) * (0.86 + 0.28 * fine) * (0.955 + 0.09 * rip * where + 0.045 * (1.0 - where));
      gC = mix(gC, vec3(0.74 + 0.34 * fract(c.z * 131.0)) * vec3(1.0, 0.98, 0.95), peb);
      float shade = on * smoothstep(sz * 1.5, sz, c.x) * (1.0 - peb);
      gM = 0.0; gA = 1.0 - 0.25 * shade; gC *= 1.0 - 0.10 * shade; gG = 0.05 + 0.10 * peb;
      return h;
    }` },
  // railway ballast and grit: broken stones of every size, trodden in
  gravel: { size: 3, deep: [-0.0020, 0.0260, 0.07, 0.18], code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), mid = fb(p, 14.0, 4, 9.0), fine = fb(p, 160.0, 2, 14.0);
      vec3 a = cells(p, vec2(52.0), 0.95, 71.0), b = cells(p + 0.37, vec2(94.0), 0.95, 81.0);
      float open = smoothstep(0.36, 0.60, fb(p, 5.0, 3, 33.0));                                            // here the stones lie loose, there the grit has filled them in
      float da = smoothstep(0.02, 0.34, a.y - a.x), db = smoothstep(0.02, 0.34, b.y - b.x), big1 = step(0.42, a.z);
      float sa = da * big1, hh = max(sa * (0.55 + 0.45 * fract(a.z * 13.0)), db * 0.42);
      float h = mix(0.35, 1.0, open) * hh * 0.034 + (mid - 0.5) * 0.014 + (fine - 0.5) * 0.004;
      float tone = sa > db * 0.42 ? fract(a.z * 31.0) : fract(b.z * 31.0);
      vec3 st = vec3(0.62 + 0.72 * tone) * mix(vec3(1.10, 1.0, 0.88), vec3(0.92, 1.0, 1.08), fract(tone * 9.0));
      vec3 grit = vec3(0.88 + 0.2 * mid) * (0.8 + 0.4 * fine);
      gC = mix(grit, st * (0.9 + 0.2 * fine), mix(0.3, 0.92, open) * smoothstep(0.1, 0.4, hh)) * (0.9 + 0.2 * big);
      gA = mix(0.8, 0.45 + 0.55 * smoothstep(0.0, 0.4, hh), open); gC *= mix(1.0, 0.62 + 0.38 * smoothstep(0.0, 0.35, hh), open); gM = 0.0; gG = 0.08 + 0.12 * hh;
      return h;
    }` },
  // snow: wind crust, soft hollows, trodden patches, glitter
  snow: { size: 4, code: `
    float surf(vec2 p) {
      float big = fb(p, 3.0, 4, 1.0), mid = fb(p, 10.0, 4, 9.0), fine = fb(p, 130.0, 3, 14.0);
      float cr = fb2(p + vec2(big * 0.2, mid * 0.05), vec2(7.0, 20.0), 4, 24.0), crust = smoothstep(0.46, 0.54, cr);
      vec3 c = cells(p + (vec2(mid, big) - 0.5) * 0.06, vec2(11.0, 9.0), 0.9, 71.0); float tread = smoothstep(0.52, 0.70, fb(p, 3.0, 3, 33.0)), hol = smoothstep(0.50, 0.12, c.x) * tread * step(0.45, c.z);
      float h = (mid - 0.5) * 0.034 + (big - 0.5) * 0.05 + crust * 0.0110 + (fine - 0.5) * 0.0050 - hol * 0.026;
      gC = vec3(0.955 + 0.07 * big) * (0.965 + 0.07 * crust) * (0.955 + 0.09 * fine);
      gC *= mix(vec3(1.0), vec3(0.90, 0.95, 1.02), hol * 0.45 + (1.0 - crust) * 0.22);
      gM = 0.0; gA = 1.0 - 0.16 * hol; gG = 0.10 + 0.55 * step(0.965, H(floor(p * 700.0), 91.0));
      return h;
    }` },
  // rounded cobbles in loose rows, sand between them
  cobble: { size: 2.4, deep: [0.0010, 0.0420, 0.08, 0.34], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 12.0, 3, 1.0), fb(p, 12.0, 3, 6.0)) - 0.5;
      Stone s = course(p + w * 0.028, 2.4, 18.0, 15.0, 3.0, 0.0, 0.42, 0.055);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 40.0, 3, 11.0), fine = fb(p, 130.0, 2, 14.0), big = fb(p, 3.0, 3, 15.0);
      float d = s.d + (rough - 0.5) * 0.014 - 0.004, up = clamp(d / 0.055, 0.0, 1.0), dome = sqrt(1.0 - (1.0 - up) * (1.0 - up));
      float sand = 0.30 + 0.30 * big, cover = 1.0 - smoothstep(sand - 0.10, sand + 0.10, dome);
      float h = max(dome * (0.032 + 0.014 * t), 0.007 + (fine - 0.5) * 0.004) + (rough - 0.5) * 0.007 * up + dot(s.q, vec2(t - 0.5, t2 - 0.5)) * 0.011;
      gC = vec3(0.74 + 0.44 * t) * mix(vec3(1.08, 1.0, 0.90), vec3(0.93, 1.0, 1.07), t2) * (0.84 + 0.32 * rough);
      gC *= 0.92 + 0.14 * dome;
      gM = cover; gA = mix(0.48, 1.0, smoothstep(0.0, 0.7, dome)); gG = 0.10 + 0.34 * smoothstep(0.75, 1.0, dome) * (0.4 + 0.6 * t2);
      return h;
    }` },
  // worn stone setts: squarer than cobbles, smoothed by feet
  setts: { size: 2.6, deep: [0.0000, 0.0370, 0.08, 0.26], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 13.0, 3, 1.0), fb(p, 13.0, 3, 6.0)) - 0.5;
      Stone s = course(p + w * 0.020, 2.6, 16.0, 10.0, 3.0, 0.0, 0.46, 0.035);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 34.0, 4, 11.0), fine = fb(p, 130.0, 2, 14.0), big = fb(p, 3.0, 3, 15.0);
      float d = s.d + (rough - 0.5) * 0.016 - 0.003, up = clamp(d / 0.036, 0.0, 1.0), dome = sqrt(1.0 - (1.0 - up) * (1.0 - up));
      float cover = 1.0 - smoothstep(0.16 + 0.34 * big, 0.36 + 0.34 * big, dome);
      float h = max(dome * (0.026 + 0.011 * t), 0.006 + (fine - 0.5) * 0.003) + (rough - 0.5) * 0.009 * up + dot(s.q, vec2(t - 0.5, t2 - 0.5)) * 0.012;
      gC = vec3(0.78 + 0.38 * t) * mix(vec3(1.08, 1.0, 0.89), vec3(0.93, 1.0, 1.08), t2) * (0.82 + 0.36 * rough) * (0.95 + 0.1 * fine);
      gM = cover; gA = mix(0.5, 1.0, smoothstep(0.0, 0.7, dome)); gG = 0.10 + 0.26 * smoothstep(0.8, 1.0, dome) * t2;
      return h;
    }` },
  // rough field stone in uneven courses, lots of mortar
  rubble: { size: 3, deep: [0.0090, 0.0590, 0.07, 0.16], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 9.0, 4, 1.0), fb(p, 9.0, 4, 6.0)) - 0.5;
      Stone s = course(p + w * 0.060, 3.0, 13.0, 7.0, 4.0, 0.0, 0.7, 0.07);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 24.0, 4, 11.0), fine = fb(p, 110.0, 2, 14.0);
      float d = s.d + (rough - 0.5) * 0.045 - 0.006, up = clamp(d / 0.06, 0.0, 1.0), dome = sqrt(1.0 - (1.0 - up) * (1.0 - up));
      float hewn = (ridge(fb(p + vec2(t, t2) * 0.37, 9.0, 4, 27.0)) - 0.75) * up;      // broken faces
      float h = max(dome * (0.036 + 0.022 * t), 0.010 + (fine - 0.5) * 0.004) + (rough - 0.5) * 0.018 * up + hewn * 0.034;
      gM = 1.0 - smoothstep(0.24, 0.44, dome);
      gC = vec3(0.72 + 0.48 * t) * mix(vec3(1.09, 1.0, 0.88), vec3(0.93, 1.0, 1.08), t2) * (0.80 + 0.40 * rough);
      gC = mix(gC, vec3(0.9 + 0.2 * rough) * (0.93 + 0.14 * fine), gM); gA = mix(0.6, 1.0, smoothstep(0.1, 0.7, dome)); gG = 0.08 + 0.08 * t2;
      return h;
    }` },
  // big square-cut paving slabs
  flags: { size: 4, deep: [-0.0010, 0.0230, 0.10, 0.28], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 11.0, 4, 1.0), fb(p, 11.0, 4, 6.0)) - 0.5;
      Stone s = course(p + w * 0.008, 4.0, 6.0, 3.0, 2.0, 0.0, 0.5, 0.03);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 16.0, 4, 11.0), fine = fb(p, 130.0, 2, 16.0), cr = crack(p, 3.0, 0.010, 31.0) * step(0.6, t);
      float d = s.d + (rough - 0.5) * 0.016, face = smoothstep(0.003, 0.022, d), joint = 1.0 - smoothstep(0.004, 0.011, d);
      float h = face * 0.017 + (rough - 0.5) * 0.012 * face + (fine - 0.5) * 0.002 - cr * 0.009 + dot(s.q, vec2(t - 0.5, t2 - 0.5)) * 0.013 * face;
      gC = vec3(0.84 + 0.28 * t) * mix(vec3(1.05, 1.0, 0.93), vec3(0.95, 1.0, 1.05), t2) * (0.84 + 0.32 * rough) * (0.95 + 0.1 * fine) * (1.0 - 0.4 * cr);
      gM = joint * 0.9; gA = mix(0.5, 1.0, smoothstep(0.0, 0.022, d)) * (1.0 - 0.3 * cr); gG = 0.12 + 0.24 * face * t2;
      return h;
    }` },
  // terracotta brick laid as paving, worn smooth
  terracotta: { size: 2.4, deep: [-0.0030, 0.0190, 0.10, 0.26], code: `
    float surf(vec2 p) {
      vec2 w = vec2(fb(p, 20.0, 3, 1.0), fb(p, 20.0, 3, 6.0)) - 0.5;
      Stone s = course(p + w * 0.007, 2.4, 20.0, 9.0, 0.0, 1.0, 0.07, 0.016);
      float t = H(s.id, 51.0), t2 = H(s.id, 52.0), rough = fb(p, 34.0, 4, 11.0), fine = fb(p, 120.0, 2, 14.0), big = fb(p, 3.0, 3, 15.0);
      float d = s.d + (rough - 0.5) * 0.012, up = smoothstep(0.002, 0.016, d), joint = 1.0 - smoothstep(0.003, 0.009, d);
      float chip = smoothstep(0.86, 0.94, t2) * smoothstep(0.52, 0.62, rough);
      float h = up * 0.015 + (rough - 0.5) * 0.006 * up + (t - 0.5) * 0.007 * up + dot(s.q, vec2(t - 0.5, t2 - 0.5)) * 0.006 - chip * 0.008;
      gC = vec3(0.78 + 0.40 * t) * mix(vec3(1.10, 0.95, 0.86), vec3(0.90, 1.02, 1.10), t2) * (0.84 + 0.32 * rough) * (0.95 + 0.1 * fine) * (1.0 + 0.2 * chip);
      gM = max(joint, smoothstep(0.58, 0.8, big) * 0.30 * (0.4 + 0.6 * rough)); gA = mix(0.55, 1.0, up); gG = 0.12 + 0.22 * up * t2;
      return h;
    }` },
  // square terracotta floor tiles indoors
  cotto: { size: 3, code: `
    float surf(vec2 p) {
      vec2 g = p * 10.0, id = mod(floor(g), 10.0), f = fract(g), e = min(f, 1.0 - f) * 0.3;
      float t = H(id, 51.0), t2 = H(id, 52.0), rough = fb(p, 30.0, 4, 11.0), fine = fb(p, 120.0, 2, 14.0);
      float d = min(e.x, e.y) + (rough - 0.5) * 0.006, up = smoothstep(0.003, 0.014, d), joint = 1.0 - smoothstep(0.003, 0.007, d);
      float h = up * 0.008 + (rough - 0.5) * 0.004 * up + dot(f - 0.5, vec2(t - 0.5, t2 - 0.5)) * 0.006;
      gC = vec3(0.80 + 0.36 * t) * mix(vec3(1.09, 0.96, 0.88), vec3(0.92, 1.02, 1.08), t2) * (0.82 + 0.36 * rough) * (0.95 + 0.1 * fine);
      gM = joint; gA = mix(0.6, 1.0, up); gG = 0.20 + 0.30 * up * t2;
      return h;
    }` },
  // boards side by side: floors, decks, stairs, wooden roofs
  planks: { size: 3, wood: true, deep: [-0.0130, 0.0140, 0.08, 0.20], code: `
    float surf(vec2 p) {
      float r = floor(p.y * 16.0), rr = mod(r, 16.0), f = fract(p.y * 16.0), off = H(vec2(rr, 1.0), 40.0);
      float x = p.x + off, nb = 1.0 + step(0.5, H(vec2(rr, 2.0), 40.0)), b = floor(x * nb), fx = fract(x * nb); vec2 id = vec2(mod(b, nb), rr);
      float t = H(id, 51.0), t2 = H(id, 52.0);
      float gr = grain(p + vec2(0.0, 0.0), vec2(4.0, 220.0), 60.0 + floor(t * 5.0) * 7.0), broad = fb2(p, vec2(3.0, 48.0), 3, 12.0), rough = fb(p, 60.0, 3, 11.0);
      float e = min(f, 1.0 - f) * 0.1875, eb = min(fx, 1.0 - fx) * 3.0 / nb, d = min(e, eb) + (rough - 0.5) * 0.003;
      float up = smoothstep(0.001, 0.012, d), gap = 1.0 - smoothstep(0.0015, 0.004, d);
      vec2 n = vec2(eb - 0.05, abs(f - 0.5) * 0.1875 - 0.055); float nail = 1.0 - smoothstep(0.005, 0.008, length(n));
      vec3 c = cells(p, vec2(5.0, 16.0), 0.7, 71.0); float kn = step(0.80, c.z) * (1.0 - smoothstep(0.06, 0.20, c.x));
      float h = up * 0.010 + (gr - 0.5) * 0.0050 + (t - 0.5) * 0.007 * up + (f - 0.5) * (t2 - 0.5) * 0.012 - gap * 0.016 - nail * 0.003 - kn * 0.002;
      gC = vec3(0.76 + 0.42 * t) * mix(vec3(1.07, 1.0, 0.90), vec3(0.95, 1.0, 1.05), t2) * (0.70 + 0.60 * gr) * (0.88 + 0.24 * broad);
      gC *= (1.0 - 0.62 * gap) * (1.0 - 0.55 * nail) * (1.0 - 0.42 * kn);
      gM = 0.0; gA = mix(0.4, 1.0, smoothstep(0.0, 0.010, d)); gG = 0.10 + 0.14 * t2;
      return h;
    }` },
  // one side of a wooden crate: boards, a nailed frame and a brace across (the picture is one whole side)
  crate: { size: 1.4, box: true, wood: true, deep: [-0.0100, 0.0345, 0.10, 0.20], code: `
    float surf(vec2 p) {
      vec2 q = p; float F = 0.095, rough = fb(p, 40.0, 3, 11.0);
      float r = floor(p.y * 6.0), f = fract(p.y * 6.0), t = H(vec2(r, 1.0), 51.0), gr = grain(p, vec2(4.0, 90.0), 60.0 + r * 3.0);
      float d = min(f, 1.0 - f) / 6.0 * 1.4, h = smoothstep(0.001, 0.012, d) * 0.007 + (t - 0.5) * 0.006 - (1.0 - smoothstep(0.0015, 0.005, d)) * 0.012; float gap = 1.0 - smoothstep(0.0015, 0.006, d), part = 0.0, dark = 0.0;
      vec2 u = p - 0.5; float a = dot(u, vec2(0.7071, -0.7071)), al = dot(u, vec2(0.7071, 0.7071)), w = F * 0.55 - abs(a);      // the brace
      if (w > -0.02) { float on = smoothstep(0.0, 0.003, w); if (w > 0.0) { gr = grain(vec2(al, a) + 0.5, vec2(4.0, 90.0), 88.0); t = H(vec2(9.0), 51.0); gap = 0.0; part = 1.0; h = 0.018 + smoothstep(0.0, 0.006, w * 1.4) * 0.008; } else dark = smoothstep(-0.02, 0.0, w); }
      vec2 e = min(p, 1.0 - p); float k = min(e.x, e.y);      // the frame: uprights, and rails between them
      if (k < F + 0.02) {
        if (k < F) { bool up = e.x < F; gr = up ? grain(p.yx, vec2(4.0, 90.0), 70.0 + step(0.5, p.x) * 9.0) : grain(p, vec2(4.0, 90.0), 95.0 + step(0.5, p.y) * 9.0); t = H(vec2(up ? 3.0 : 5.0, step(0.5, up ? p.x : p.y)), 51.0); gap = 0.0; dark = 0.0; part = 1.0;
          float s = min(F - k, 0.02), out1 = min(k, 0.02); h = 0.024 + smoothstep(0.0, 0.006, s * 1.4) * 0.010 * smoothstep(0.0, 0.010, out1 * 1.4 + 0.003); if (!up) { float j = e.x - F; h -= (1.0 - smoothstep(0.0, 0.004, j)) * 0.004; gap = (1.0 - smoothstep(0.0, 0.0035, j)) * 0.8; } }
        else dark = max(dark, 1.0 - (k - F) / 0.02);
      }
      vec2 nl = abs(e - vec2(F * 0.5)); float n1 = min(length(e - vec2(F * 0.30, F * 0.70)), length(e - vec2(F * 0.70, F * 0.30))), nail = 1.0 - smoothstep(0.007, 0.010, n1);
      h += (gr - 0.5) * 0.0046 + (rough - 0.5) * 0.002 - nail * 0.004;
      float knock = smoothstep(0.70, 0.80, fb(p, 9.0, 3, 33.0)) * part;
      gC = vec3(0.80 + 0.34 * t) * (part > 0.5 ? vec3(0.80, 0.77, 0.73) : vec3(1.10, 1.07, 1.0)) * (0.68 + 0.64 * gr) * (0.92 + 0.16 * rough);
      gC *= (1.0 - 0.62 * gap) * (1.0 - 0.6 * nail) * (1.0 - 0.34 * dark) * (1.0 + 0.22 * knock);
      gM = 0.0; gA = (1.0 - 0.45 * gap) * (1.0 - 0.45 * dark); gG = 0.12 + 0.10 * t;
      return h;
    }` },
  // plywood (Flame's wine crates: their print is painted on by the old picture; here the sheet, its rim and its screws)
  ply: { size: 1.4, box: true, wood: true, deep: [-0.0010, 0.0180, 0.14, 0.24], code: `
    float surf(vec2 p) {
      float gr = grain(p, vec2(5.0, 70.0), 60.0), rough = fb(p, 40.0, 3, 11.0); vec2 e = min(p, 1.0 - p); float k = min(e.x, e.y), F = 0.047;
      float in1 = smoothstep(F, F + 0.004, k), rim = 1.0 - in1, d = abs(k - F);
      float n = min(length(e - vec2(F * 0.5)), min(length(vec2(abs(p.x - 0.5), e.y - F * 0.5)), length(vec2(abs(p.y - 0.5), e.x - F * 0.5)))), screw = 1.0 - smoothstep(0.008, 0.011, n);
      float h = rim * 0.018 + (gr - 0.5) * 0.0022 + (rough - 0.5) * 0.0012 - screw * 0.003, sh = smoothstep(0.025, 0.0, k - F) * in1;
      gC = vec3(0.86 + 0.28 * gr) * (0.95 + 0.10 * rough) * (1.0 - 0.22 * sh) * (1.0 - 0.3 * screw); gM = 0.0; gA = 1.0 - 0.3 * sh; gG = 0.14 + 0.10 * gr;
      return h;
    }` },
  // corrugated sheet: containers, wagons, machine halls, roofs. Chipped paint, rust from the seams and bolts
  metal: { size: 3, deep: [-0.0010, 0.0345, 0.40, 0.46], code: `
    float surf(vec2 p) {
      float x = fract(p.x * 16.0), tri = 1.0 - abs(2.0 * x - 1.0), wave = smoothstep(0.22, 0.60, tri);
      float seam = abs(fract(p.y * 2.0 + 0.5) - 0.5) * 1.5, rough = fb(p, 24.0, 4, 11.0), fine = fb(p, 120.0, 2, 14.0), big = fb(p, 3.0, 3, 1.0);
      float lap = 1.0 - smoothstep(0.004, 0.012, seam);
      vec2 b = vec2((x - 0.5) * 0.1875, seam - 0.05); float bolt = (1.0 - smoothstep(0.010, 0.014, length(b))) * step(0.5, mod(floor(p.x * 16.0), 2.0));
      float run = fb2(p, vec2(64.0, 3.0), 3, 18.0), below = 1.0 - fract(p.y * 2.0);
      float rust = smoothstep(0.60, 0.74, rough * 0.58 + big * 0.38 + 0.10 * (1.0 - smoothstep(0.0, 0.16, seam)) + 0.08 * bolt);
      float drip = smoothstep(0.58, 0.80, run) * smoothstep(0.55, 0.0, below) * 0.55;
      float scr = smoothstep(0.86, 0.90, fb2(p, vec2(8.0, 90.0), 2, 28.0)) * smoothstep(0.5, 0.6, fb(p, 5.0, 2, 29.0));
      float h = wave * 0.034 + lap * 0.004 + bolt * 0.006 - rust * 0.0012 + (rough - 0.5) * (0.0015 + 0.004 * rust) + (fine - 0.5) * 0.0010;
      gC = vec3(0.90 + 0.20 * big) * (0.93 + 0.14 * rough) * (0.86 + 0.18 * wave) * (1.0 + 0.35 * scr * (1.0 - rust)) * (1.0 - 0.3 * lap * 0.6);
      gC = mix(gC, vec3(0.55 + 0.9 * rough) * mix(vec3(1.1, 0.95, 0.85), vec3(0.75, 0.68, 0.66), fine), max(rust, drip) * 1.0);
      gM = max(rust, drip); gA = mix(0.62, 1.0, wave) * (1.0 - 0.3 * lap); gG = mix(0.46, 0.08, max(rust, drip));
      return h;
    }` },
  // painted steel plate: pillars, girders, doors
  steel: { size: 2, code: `
    float surf(vec2 p) {
      float rough = fb(p, 20.0, 4, 11.0), fine = fb(p, 120.0, 2, 14.0), big = fb(p, 3.0, 3, 1.0), run = fb2(p, vec2(48.0, 3.0), 3, 18.0);
      vec2 g = fract(p * 2.0), e = min(g, 1.0 - g); float d = min(e.x, e.y), seam = 1.0 - smoothstep(0.004, 0.012, d);
      vec2 rv = vec2(fract(p.x * 16.0) - 0.5, (abs(e.y - 0.045)) * 8.0); float riv = (1.0 - smoothstep(0.13, 0.17, length(rv))) + (1.0 - smoothstep(0.13, 0.17, length(vec2(fract(p.y * 16.0) - 0.5, abs(e.x - 0.045) * 8.0))));
      riv = min(riv, 1.0);
      float rust = smoothstep(0.62, 0.72, rough * 0.6 + big * 0.36 + seam * 0.16 + riv * 0.08), drip = smoothstep(0.62, 0.82, run) * 0.4;
      float h = riv * 0.006 - seam * 0.004 - rust * 0.0014 + (rough - 0.5) * (0.0016 + 0.004 * rust) + (fine - 0.5) * 0.0010;
      gC = vec3(0.90 + 0.20 * big) * (0.90 + 0.20 * rough) * (1.0 - 0.4 * seam); gM = max(rust, drip);
      gC = mix(gC, vec3(0.55 + 0.9 * rough) * mix(vec3(1.1, 0.95, 0.85), vec3(0.75, 0.68, 0.66), fine), gM); gA = 1.0 - 0.4 * seam; gG = mix(0.44, 0.08, gM);
      return h;
    }` },
  // steel floor plate with raised treads: walkways, stairs
  tread: { size: 2, code: `
    float surf(vec2 p) {
      float rough = fb(p, 20.0, 4, 11.0), fine = fb(p, 120.0, 2, 14.0), big = fb(p, 3.0, 3, 1.0);
      vec2 g = p * 32.0, i = floor(g), f = fract(g) - 0.5; float o = mod(i.x + i.y, 2.0) < 0.5 ? 1.0 : -1.0; vec2 q = vec2(f.x + o * f.y, f.y - o * f.x) * 0.7071;
      float bar = 1.0 - smoothstep(0.07, 0.13, length(vec2(max(abs(q.x) - 0.26, 0.0), q.y)));
      vec2 e = fract(p * 2.0); e = min(e, 1.0 - e); float seam = 1.0 - smoothstep(0.004, 0.010, min(e.x, e.y)), worn = smoothstep(0.42, 0.66, fb(p, 4.0, 3, 33.0));
      float rust = smoothstep(0.58, 0.72, rough * 0.6 + big * 0.36 + seam * 0.12) * (1.0 - 0.7 * bar);
      float h = bar * 0.0035 - seam * 0.004 + (rough - 0.5) * 0.002 + (fine - 0.5) * 0.0008;
      gC = vec3(0.86 + 0.2 * big) * (0.88 + 0.24 * rough) * (1.0 + 0.30 * bar * worn) * (1.0 - 0.45 * seam);
      gM = rust * 0.8; gC = mix(gC, vec3(0.6 + 0.8 * rough), gM); gA = (1.0 - 0.4 * seam) * mix(0.86, 1.0, bar); gG = mix(0.34 + 0.24 * bar * worn, 0.08, rust);
      return h;
    }` },
  // an oil drum: the picture goes once round it. Dents, chipped paint, rust at the rims
  drum: { size: 1, box: true, code: `
    float surf(vec2 p) {
      float rough = fb(p, 14.0, 4, 11.0), fine = fb(p, 60.0, 2, 14.0), dent = fb(p, 4.0, 2, 1.0), run = fb2(p, vec2(30.0, 2.0), 3, 18.0), e = min(p.y, 1.0 - p.y);
      float rust = smoothstep(0.56, 0.68, rough * 0.72 + 0.34 * (1.0 - smoothstep(0.0, 0.14, e)) + 0.16 * (1.0 - smoothstep(0.0, 0.05, min(abs(p.y - 0.3), abs(p.y - 0.7)))) + 0.05);
      float drip = smoothstep(0.62, 0.8, run) * 0.5, scr = smoothstep(0.76, 0.82, fb2(p, vec2(6.0, 40.0), 3, 28.0));
      float h = (dent - 0.5) * 0.012 - rust * 0.0012 + (rough - 0.5) * (0.001 + 0.004 * rust);
      gC = vec3(0.88 + 0.24 * dent) * (0.92 + 0.16 * rough) * (1.0 + 0.25 * scr); gM = max(rust, drip); gC = mix(gC, vec3(0.55 + 0.9 * rough) * (0.8 + 0.4 * fine), gM);
      gA = 1.0; gG = mix(0.5, 0.08, gM);
      return h;
    }` },
  // clay roof tiles: rows of half-round tiles lying over each other (laid out by the roof itself: 4 rows, 8 tiles across)
  rooftile: { size: 1.6, box: true, deep: [0.0200, 0.0750, 0.08, 0.12], code: `
    float surf(vec2 p) {
      float y = p.y * 4.0, r = floor(y), rr = mod(r, 4.0), f = 1.0 - fract(y), x = p.x * 8.0, i = floor(x), u = fract(x) * 2.0 - 1.0; vec2 id = vec2(mod(i, 8.0), rr);
      float t = H(id, 51.0), t2 = H(id, 52.0), rough = fb(p, 20.0, 4, 11.0), fine = fb(p, 90.0, 2, 14.0), wob = (t - 0.5) * 0.10;
      float lap = f + wob, round1 = sqrt(max(0.0, 1.0 - u * u * 0.92));
      float end = smoothstep(0.0, 0.05, lap);
      float h = round1 * 0.050 + (1.0 - lap) * 0.030 * end + (rough - 0.5) * 0.006 + (t2 - 0.5) * 0.008;
      float under = 1.0 - smoothstep(0.0, 0.16, lap);
      gC = vec3(0.74 + 0.46 * t) * mix(vec3(1.10, 0.97, 0.88), vec3(0.90, 1.02, 1.10), t2) * (0.80 + 0.40 * rough) * (0.94 + 0.12 * fine);
      float lich = smoothstep(0.62, 0.72, fb(p, 9.0, 4, 66.0)); gC = mix(gC, vec3(1.0, 1.02, 0.9) * (0.7 + 0.5 * rough), lich * 0.35);
      gA = mix(0.42, 1.0, smoothstep(0.15, 0.75, round1)) * (1.0 - 0.45 * under); gC *= mix(0.7, 1.0, smoothstep(0.1, 0.7, round1)) * (1.0 - 0.35 * under); gM = 0.0; gG = 0.10;
      return h;
    }` },
  // everything else (frames, sills, doors, pipes, cars…): paint or cut stone with the least unevenness
  plain: { size: 2, code: `
    float surf(vec2 p) {
      float big = fb(p, 4.0, 3, 1.0), mid = fb(p, 22.0, 4, 9.0), fine = fb(p, 110.0, 2, 14.0), chip = knocks(p, 14.0, 0.10, 33.0);
      float h = (mid - 0.5) * 0.0055 + (fine - 0.5) * 0.0018 - chip * 0.002;
      gC = vec3(0.90 + 0.20 * big) * (0.90 + 0.20 * mid) * (0.95 + 0.10 * fine) * (1.0 - 0.10 * chip); gM = 0.0; gA = 1.0 - 0.15 * chip; gG = 0.16 + 0.10 * big;
      return h;
    }` },
};
export const SURFACES = Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, { size: v.size, box: !!v.box, deep: v.deep || null }]));

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const MAIN = (size, deep) => /* glsl */`
  void main() {
    vec2 p = vUv; float h = surf(p);
    if (uPass < 0.5) { gl_FragColor = vec4(sqrt(clamp(gC, 0.0, 2.0) * 0.5), clamp(gM, 0.0, 1.0)); return; }
    float a = gA, g = gG, e = 1.0 / uPx;
    float hx = surf(p + vec2(e, 0.0)), hy = surf(p + vec2(0.0, e));
    vec3 n = normalize(vec3((h - hx) / (e * ${size.toFixed(2)}), (h - hy) / (e * ${size.toFixed(2)}), 1.0));
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, a, ${deep ? `clamp((h - (${deep[0].toFixed(4)})) * ${(1 / (deep[1] - deep[0])).toFixed(3)}, 0.0, 1.0)` : 'g'});
  }`;
// soft all-round noise for the big, uneven things (dirt, stains, puddles): four different layers in one picture
const NOISE = `void main() { vec2 p = vUv; gl_FragColor = vec4(fb(p, 4.0, 6, 1.0), fb(p, 5.0, 5, 21.0), fb(p, 9.0, 5, 41.0), fb(p, 16.0, 4, 61.0)); }`;

// One painter per renderer: get(kind) → { a, b, size, box, deep }, noise() → texture. Everything is painted once and painted again
// if the phone took the picture away (whenBack); dispose() when the renderer goes.
const painters = new WeakMap();
export function surfacePainter(renderer, px, aniso) {
  let P = painters.get(renderer);
  if (P && P.px === px) { P.sharp(aniso); return P; }
  if (P) P.dispose();
  const made = new Map(), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
  quad.frustumCulled = false; scene.add(quad);
  let gone = false;
  const target = (n) => {
    const t = new THREE.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: aniso });
    return t;
  };
  const paint = (code, list) => {        // list = [target, pass]…
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: code, uniforms: { uPass: { value: 0 }, uPx: { value: px }, uSeed: { value: 3.7 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending });
    quad.material = mat;
    const was = renderer.getRenderTarget(), auto = renderer.autoClear;
    renderer.autoClear = false;
    for (const [t, pass] of list) { mat.uniforms.uPass.value = pass; mat.uniforms.uPx.value = t.width; renderer.setRenderTarget(t); renderer.render(scene, cam); }
    renderer.setRenderTarget(was); renderer.autoClear = auto;
    mat.dispose();
  };
  const draw = (k) => { const m = made.get(k); if (k === '*') paint(LIB + NOISE, [[m.t[0], 0]]); else paint(LIB + (KINDS[k].wood ? WOOD : '') + KINDS[k].code + MAIN(KINDS[k].size, KINDS[k].deep), [[m.t[0], 0], [m.t[1], 1]]); };
  const get = (k) => {
    if (!made.has(k)) {
      const t = k === '*' ? [target(256)] : [target(px), target(px)];
      made.set(k, { t, a: t[0].texture, b: t[1] && t[1].texture, size: KINDS[k] ? KINDS[k].size : 1, box: !!(KINDS[k] && KINDS[k].box), deep: (KINDS[k] && KINDS[k].deep) || null });
      draw(k);
    }
    return made.get(k);
  };
  P = {
    px, get, noise: () => get('*').a,
    sharp(a) { for (const m of made.values()) for (const t of m.t) if (t.texture.anisotropy !== a) { t.texture.anisotropy = a; } aniso = a; },
    dispose() { gone = true; for (const m of made.values()) for (const t of m.t) t.dispose(); made.clear(); quad.geometry.dispose(); painters.delete(renderer); },
  };
  whenBack(renderer, () => { if (!gone) for (const k of made.keys()) draw(k); });
  painters.set(renderer, P);
  return P;
}
export const surfaceKind = (k) => (k in KINDS ? k : 'plain');
