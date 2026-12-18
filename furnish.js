// Furniture and room dressing for furnished maps (Flame): sofas, tables and chairs, beds, bookcases, wardrobes,
// sideboards, wine casks and olive-oil jars, shelving, workbenches, café tables, benches, a wall fountain, bikes,
// pictures, mirrors, clocks, wall lamps and hanging lamps, rugs, ceiling beams and washing lines.
// All our own designs, drawn with the map's shared instancers (box / cyl / glow / half). Visual only: the map adds
// the collision for each piece with Builder.furn (world.js), which uses FURN_H there for the height, so the
// drawing always fits inside its collision box.
//
// Deco records (made in maps.js):
//   furn    [kind, x0, z0, x1, z1, y, face, seed]  a piece standing in a rectangle (whole 0.5 m cells) on the
//                                                   floor at height y, its front facing face ('+x' '-x' '+z' '-z')
//   wallart [kind, x, y, z, face, seed]             flat on a wall; (x, z) is on the wall face, face points out of it
//   rug     [x0, z0, x1, z1, y, seed]
//   beams   [x0, z0, x1, z1, y, axis, step]         wooden beams under a ceiling at height y, running along axis
//   pendant [x, y, z]                               a lamp hanging from a ceiling at height y
//   laundry [x0, z0, x1, z1, y, seed]               a washing line high between two walls
import * as THREE from 'three';

const WOOD = ['#6b4a30', '#7a5636', '#5a3c26', '#8a6440', '#4e3424'];
const CLOTH = ['#7a3a32', '#3f5a6e', '#5f6f45', '#a8864a', '#6a4a5e', '#3a4a3e', '#b06a3a'];
const BOOKS = ['#7a2a26', '#2f4a6a', '#3e5a36', '#a8864a', '#5a3a5a', '#2a2a2a', '#c9b48a', '#8a4a2a', '#466a6a'];
const STONE = '#d9d1c3', IRON = '#2c2b29', BRASS = '#b8913e', CERAMIC = '#efe8dc';
const TERRACOTTA = ['#b5653f', '#a85a38', '#c0744a'];

function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const pick = (r, list) => list[Math.floor(r() * list.length)];

// a local frame inside the rectangle: u runs along the front (centred), v goes from the back to the front, y up
function frame(x0, z0, x1, z1, face) {
  const xc = (x0 + x1) / 2, zc = (z0 + z1) / 2, ax = face === '+x' || face === '-x';
  const W = ax ? z1 - z0 : x1 - x0, D = ax ? x1 - x0 : z1 - z0;
  const at = (u, v) => face === '+z' ? [xc + u, z0 + v] : face === '-z' ? [xc - u, z1 - v] : face === '+x' ? [x0 + v, zc - u] : [x1 - v, zc + u];
  return { W, D, ax, at, ry: face === '+z' ? 0 : face === '-z' ? Math.PI : face === '+x' ? Math.PI / 2 : -Math.PI / 2 };
}

// paintings: small landscapes, still lifes and abstracts painted on canvases (our own, drawn in code)
const pics = [];
function paintingTexture(k) {
  if (pics[k]) return pics[k];
  const c = document.createElement('canvas');
  c.width = 128; c.height = 96;
  const g = c.getContext('2d'), r = rng(k + 11);
  const v = k % 4;
  if (v === 0) {
    // hills at dusk with a row of cypresses
    const sky = g.createLinearGradient(0, 0, 0, 60); sky.addColorStop(0, '#e9b87a'); sky.addColorStop(1, '#f3dcb0');
    g.fillStyle = sky; g.fillRect(0, 0, 128, 96);
    for (const [y, cl] of [[52, '#9aa064'], [62, '#7d8a4e'], [74, '#6a7a40']]) {
      g.fillStyle = cl; g.beginPath(); g.moveTo(0, 96);
      for (let x = 0; x <= 128; x += 8) g.lineTo(x, y + Math.sin(x / 19 + y) * 6 + r() * 3);
      g.lineTo(128, 96); g.fill();
    }
    g.fillStyle = '#2f4028';
    for (let i = 0; i < 5; i++) { const x = 70 + i * 9, h = 22 + r() * 8; g.beginPath(); g.ellipse(x, 66 - h / 2, 3, h / 2, 0, 0, 7); g.fill(); }
  } else if (v === 1) {
    // a bowl of lemons on a table
    g.fillStyle = '#3c4a5a'; g.fillRect(0, 0, 128, 96);
    g.fillStyle = '#8a5a3a'; g.fillRect(0, 62, 128, 34);
    g.fillStyle = '#e8e2d4'; g.beginPath(); g.ellipse(64, 64, 34, 12, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#e8c43a';
    for (const [x, y] of [[50, 56], [64, 52], [78, 57], [58, 60], [72, 61]]) { g.beginPath(); g.ellipse(x, y, 8, 6, r(), 0, 7); g.fill(); }
    g.fillStyle = '#5a7a3a'; g.beginPath(); g.ellipse(86, 50, 7, 3, -0.5, 0, 7); g.fill();
  } else if (v === 2) {
    // the sea with a boat
    g.fillStyle = '#bcd4e0'; g.fillRect(0, 0, 128, 50);
    g.fillStyle = '#3f6f8a'; g.fillRect(0, 50, 128, 46);
    g.fillStyle = '#5f8aa0'; for (let i = 0; i < 14; i++) g.fillRect(r() * 128, 54 + r() * 40, 10 + r() * 16, 1.5);
    g.fillStyle = '#7a3a2a'; g.beginPath(); g.moveTo(52, 58); g.lineTo(80, 58); g.lineTo(74, 64); g.lineTo(56, 64); g.fill();
    g.fillStyle = '#f1ead8'; g.beginPath(); g.moveTo(66, 56); g.lineTo(66, 30); g.lineTo(82, 56); g.fill();
    g.fillStyle = '#9aa7ac'; g.beginPath(); g.moveTo(0, 50); g.lineTo(30, 40); g.lineTo(48, 50); g.fill();
  } else {
    // blocks of colour
    g.fillStyle = '#efe6d4'; g.fillRect(0, 0, 128, 96);
    for (let i = 0; i < 6; i++) { g.fillStyle = pick(r, ['#b5452f', '#2f5a7a', '#e2b33c', '#3a3a3a', '#7a8a5a', '#c97a5a']); g.fillRect(r() * 96, r() * 70, 20 + r() * 40, 14 + r() * 30); }
  }
  // brush marks over everything
  for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '255,255,255' : '0,0,0'},${r() * 0.06})`; g.fillRect(r() * 128, r() * 96, 3, 1); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  pics[k] = t;
  return t;
}

let tyre = null;
const tyreGeo = () => tyre || (tyre = new THREE.TorusGeometry(0.31, 0.025, 4, 16));

export function furnishDeco(d, I, group, { night = false, shadows = false, lowDetail = false } = {}) {
  const { box, cyl, glow, half } = I;
  const a = d.args, lamps = [];
  if (d.type === 'furn') {
    const [kind, x0, z0, x1, z1, y = 0, face = '+z', seed = 1] = a;
    const r = rng(seed * 31 + kind.length * 7 + Math.floor(x0 * 3 + z0 * 5));
    // shrink a little inside the collision box
    const F = frame(x0 + 0.03, z0 + 0.03, x1 - 0.03, z1 - 0.03, face);
    const { W, D, at, ax } = F;
    // a box in the local frame: u centre, v of its back, yb its bottom, w along the front, d deep, h tall
    const B = (u, v, yb, w, dd, h, c, rot = 0) => { const [x, z] = at(u, v + dd / 2); box.add(x, y + yb + h / 2, z, ax ? dd : w, h, ax ? w : dd, c, rot); };
    const G = (u, v, yb, w, dd, h, c) => { const [x, z] = at(u, v + dd / 2); glow.add(x, y + yb + h / 2, z, ax ? dd : w, h, ax ? w : dd, c); };
    const Cy = (u, v, yb, rad, h, c) => { const [x, z] = at(u, v); cyl.add(x, y + yb + h / 2, z, rad, h, rad, c); };
    // a cylinder lying along the front (u) or front-to-back (v)
    const Lie = (u, v, yc, rad, len, c, alongU = true) => {
      const [x, z] = at(u, v), alongX = alongU !== ax;
      cyl.add(x, y + yc, z, rad, len, rad, c, 0, alongX ? 0 : Math.PI / 2, alongX ? Math.PI / 2 : 0);
    };
    const legs = (w, dd, h, c, v0 = 0, t = 0.05) => {
      for (const su of [-1, 1]) for (const sv of [0, 1]) B(su * (w / 2 - t / 2 - 0.02), v0 + 0.02 + sv * (dd - t - 0.04), 0, t, t, h, c);
    };
    const wood = pick(r, WOOD), cloth = pick(r, CLOTH);
    const books = (u, v, yb, w, dd, h) => {
      // a shelf of books; on Low just one block
      if (lowDetail) { B(u, v, yb, w - 0.04, dd, h * 0.8, pick(r, BOOKS)); return; }
      let s = -w / 2 + 0.02;
      while (s < w / 2 - 0.06) {
        const bw = 0.03 + r() * 0.04, bh = h * (0.65 + r() * 0.3);
        if (r() < 0.08) { s += 0.08; continue; }
        B(u + s + bw / 2, v + r() * 0.03, yb, bw, dd - 0.04, bh, pick(r, BOOKS));
        s += bw + 0.004;
      }
    };
    const clutter = (u, v, yb) => {
      if (lowDetail) return;
      const k = Math.floor(r() * 5);
      if (k === 0) { Cy(u, v, yb, 0.07, 0.22, pick(r, ['#2f5a3a', '#7a2a26', '#e9e2d4'])); Cy(u, v, yb + 0.22, 0.02, 0.08, '#e9e2d4'); }   // vase
      else if (k === 1) { Cy(u, v, yb, 0.13, 0.04, CERAMIC); for (let i = 0; i < 4; i++) Cy(u - 0.06 + r() * 0.12, v - 0.06 + r() * 0.12, yb + 0.04, 0.035, 0.06, pick(r, ['#e8c43a', '#d8742a', '#8aa03a'])); }   // fruit bowl
      else if (k === 2) { Cy(u, v, yb, 0.06, 0.03, BRASS); Cy(u, v, yb + 0.03, 0.012, 0.3, BRASS); Cy(u, v, yb + 0.3, 0.1, 0.14, '#efe3c8'); }   // lamp
      else if (k === 3) { Cy(u, v, yb, 0.035, 0.26, '#3a5a2a'); Cy(u, v, yb + 0.26, 0.013, 0.06, '#3a5a2a'); Cy(u + 0.1, v, yb, 0.03, 0.08, '#efe8dc'); }   // bottle and glass
      else B(u, v - 0.1, yb, 0.22, 0.16, 0.05, pick(r, BOOKS));   // a book lying flat
    };
    if (kind === 'sofa' || kind === 'armchair') {
      const arm = 0.16, seatH = 0.42;
      B(0, 0.1, 0.06, W - 0.04, D - 0.12, seatH - 0.06, cloth);             // base
      B(0, 0, 0.06, W, 0.22, 0.8, cloth);                                    // back
      for (const su of [-1, 1]) B(su * (W / 2 - arm / 2), 0, 0.06, arm, D, 0.62, cloth);
      const n = kind === 'sofa' ? Math.max(2, Math.round((W - 2 * arm) / 0.65)) : 1, cw = (W - 2 * arm) / n;
      for (let i = 0; i < n; i++) {
        const u = -W / 2 + arm + cw * (i + 0.5);
        B(u, 0.22, seatH, cw - 0.03, D - 0.24, 0.1, new THREE.Color(cloth).offsetHSL(0, 0, 0.04));       // seat cushion
        B(u, 0.2, seatH + 0.1, cw - 0.06, 0.12, 0.34, new THREE.Color(cloth).offsetHSL(0, 0, 0.06));     // back cushion
      }
      for (const su of [-1, 1]) for (const sv of [0.06, D - 0.1]) B(su * (W / 2 - 0.08), sv, 0, 0.05, 0.05, 0.06, '#2a1e16');
      if (!lowDetail && kind === 'sofa') B(-W / 2 + arm + 0.25, 0.26, seatH + 0.1, 0.32, 0.12, 0.3, pick(r, CLOTH));   // a loose cushion
    } else if (kind === 'table' || kind === 'dining' || kind === 'coffee') {
      // dining: the table in the middle, chairs along its long sides; coffee: a low table
      const low = kind === 'coffee', h = low ? 0.4 : 0.76;
      const tw = kind === 'dining' ? Math.max(0.8, W - 0.2) : W, td = kind === 'dining' ? Math.max(0.6, D - 1.0) : D, tv = (D - td) / 2;
      B(0, tv, h - 0.04, tw, td, 0.04, wood);
      B(0, tv + 0.04, h - 0.12, tw - 0.12, td - 0.08, 0.08, new THREE.Color(wood).offsetHSL(0, 0, -0.04));
      legs(tw - 0.06, td, h - 0.04, wood, tv);
      if (kind === 'dining') {
        const n = Math.max(1, Math.floor(tw / 0.6));
        for (let i = 0; i < n; i++) {
          const u = -tw / 2 + tw / n * (i + 0.5);
          for (const side of [0, 1]) {
            const cv = side ? tv + td + 0.02 : tv - 0.42;
            B(u, cv, 0.43, 0.4, 0.4, 0.04, wood);
            for (const su of [-1, 1]) for (const sv of [0, 1]) B(u + su * 0.17, cv + 0.02 + sv * 0.34, 0, 0.035, 0.035, 0.43, wood);
            B(u, side ? cv + 0.36 : cv, 0.47, 0.4, 0.04, 0.42, wood);    // back
            if (!lowDetail) B(u, side ? cv + 0.36 : cv, 0.6, 0.36, 0.045, 0.06, new THREE.Color(wood).offsetHSL(0, 0, 0.05));
          }
        }
        if (!lowDetail) {
          B(0, tv + 0.1, h, tw - 0.2, td - 0.2, 0.004, '#efe8da');           // a cloth
          clutter(0, tv + td / 2, h);
          for (let i = 0; i < n; i++) { const u = -tw / 2 + tw / n * (i + 0.5); Cy(u, tv + 0.22, h, 0.1, 0.015, CERAMIC); Cy(u, tv + td - 0.22, h, 0.1, 0.015, CERAMIC); }
        }
      } else if (!lowDetail) { clutter(-tw * 0.2, tv + td / 2, h); if (tw > 1) clutter(tw * 0.25, tv + td / 2, h); }
    } else if (kind === 'cafe') {
      // a round café table with two folding chairs either side (outside the bar)
      const h = 0.74;
      Cy(0, D / 2, h - 0.03, Math.min(W, D) / 2 - 0.42, 0.03, '#e9e4da');
      Cy(0, D / 2, 0, 0.025, h - 0.03, IRON); Cy(0, D / 2, 0, 0.2, 0.03, IRON);
      for (const su of [-1, 1]) {
        const u = su * (W / 2 - 0.22);
        B(u, D / 2 - 0.2, 0.44, 0.4, 0.4, 0.03, '#3f6a4a', 0);
        for (const sv of [-1, 1]) B(u, D / 2 - 0.2 + (sv > 0 ? 0.37 : 0), 0, 0.03, 0.03, 0.44, IRON);
        B(u + su * 0.19, D / 2 - 0.2, 0.47, 0.03, 0.4, 0.42, '#3f6a4a');
      }
      if (!lowDetail) { Cy(0.08, D / 2, h, 0.035, 0.09, '#e9e2d4'); Cy(-0.1, D / 2 + 0.06, h, 0.045, 0.05, CERAMIC); }
    } else if (kind === 'bed') {
      B(0, 0, 0, W, 0.08, 1.0, wood);                                          // headboard
      B(0, 0.08, 0.15, W - 0.04, D - 0.12, 0.2, wood);                          // frame
      B(0, D - 0.06, 0, W, 0.06, 0.55, wood);                                   // footboard
      legs(W, D, 0.15, wood);
      B(0, 0.1, 0.35, W - 0.1, D - 0.18, 0.18, '#efe8dc');                      // mattress
      B(0, 0.5, 0.52, W - 0.06, D - 0.62, 0.04, cloth);                         // blanket
      for (const su of [-1, 1]) B(su * W / 4, 0.14, 0.53, W / 2 - 0.12, 0.34, 0.1, '#f4efe6');
    } else if (kind === 'bookcase' || kind === 'wardrobe' || kind === 'dresser' || kind === 'sideboard') {
      const h = kind === 'bookcase' ? 2.0 : kind === 'wardrobe' ? 2.0 : kind === 'dresser' ? 1.0 : 0.88, t = 0.04;
      B(0, 0, 0, W, 0.02, h, new THREE.Color(wood).offsetHSL(0, 0, -0.06));     // back
      for (const su of [-1, 1]) B(su * (W / 2 - t / 2), 0, 0, t, D, h, wood);
      B(0, 0, h - t, W, D, t, wood); B(0, 0, 0, W, D, 0.08, new THREE.Color(wood).offsetHSL(0, 0, -0.05));
      if (kind === 'bookcase') {
        const n = 5, sh = (h - 0.12) / n;
        for (let i = 0; i < n; i++) {
          const yb = 0.08 + i * sh;
          if (i) B(0, 0, yb - 0.02, W - 2 * t, D, 0.02, wood);
          if (i === 2 && !lowDetail && r() < 0.6) { books(-W * 0.2, 0.02, yb, W * 0.5, D - 0.04, sh - 0.04); clutter(W * 0.25, D / 2, yb); }
          else books(0, 0.02, yb, W - 2 * t - 0.02, D - 0.04, sh - 0.04);
        }
      } else {
        // closed front: doors (wardrobe), drawers (dresser) or two doors over a row of drawers (sideboard)
        const fr = new THREE.Color(wood).offsetHSL(0, 0, 0.04);
        if (kind === 'wardrobe') {
          for (const su of [-1, 1]) {
            B(su * W / 4, D - 0.02, 0.1, W / 2 - 0.06, 0.03, h - 0.16, fr);
            B(su * W / 4, D + 0.005, 0.3, W / 2 - 0.22, 0.01, h - 0.6, new THREE.Color(wood).offsetHSL(0, 0, -0.03));
            B(su * 0.06, D + 0.01, h * 0.5, 0.025, 0.03, 0.18, BRASS);
          }
          if (!lowDetail) { B(0, 0.1, h, W - 0.3, D - 0.2, 0.3, '#a8865a'); }    // a case on top
        } else {
          const rows = kind === 'dresser' ? 4 : 1, top = kind === 'sideboard' ? 0.3 : 0;
          for (let i = 0; i < rows; i++) {
            const yb = 0.1 + i * (h - 0.16 - top) / rows, rh = (h - 0.16 - top) / rows - 0.03;
            const nd = kind === 'sideboard' ? 2 : 1;
            for (let k = 0; k < nd; k++) {
              const u = -W / 2 + W / nd * (k + 0.5);
              B(u, D - 0.02, yb, W / nd - 0.08, 0.03, rh, fr);
              B(u, D + 0.01, yb + rh * 0.55, 0.1, 0.03, 0.025, BRASS);
            }
          }
          if (kind === 'sideboard') for (const su of [-1, 1]) B(su * W / 4, D - 0.02, h - 0.36, W / 2 - 0.08, 0.03, 0.26, fr);
          if (!lowDetail) { clutter(-W * 0.3, D / 2, h); clutter(W * 0.25, D / 2, h); }
        }
      }
    } else if (kind === 'casks') {
      // wine casks lying on wooden cradles along a wall, two high where there's room
      const n = Math.max(1, Math.floor(W / 0.95)), rad = Math.min(0.42, D / 2 - 0.05), len = Math.min(D - 0.1, 0.95);
      for (const tier of D >= 0.9 && W >= 1.9 ? [0, 1] : [0]) {
        const m = tier ? n - 1 : n;
        for (let i = 0; i < m; i++) {
          const u = -W / 2 + W / n * (i + 0.5 + tier * 0.5), yc = 0.14 + rad + tier * (rad * 1.75);
          Lie(u, D / 2, yc, rad, len, pick(r, ['#8a5a36', '#7a4e2e', '#94623c']), false);
          for (const sv of [-0.34, 0.34]) Lie(u, D / 2 + sv * len, yc, rad + 0.012, 0.05, '#3a3632', false);
          if (!lowDetail) { const [x, z] = at(u, D / 2 + len / 2); cyl.add(x, y + yc, z, rad * 0.75, 0.01, rad * 0.75, '#6a4426', 0, ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0); }
          if (!tier) for (const sv of [0.15, D - 0.27]) B(u, sv, 0, rad * 1.7, 0.12, 0.22, '#5a3e28');
        }
      }
    } else if (kind === 'jars') {
      // big terracotta oil jars in a row
      const n = Math.max(1, Math.floor(W / 0.7));
      for (let i = 0; i < n; i++) {
        const u = -W / 2 + W / n * (i + 0.5), c = pick(r, TERRACOTTA), hj = 0.8 + r() * 0.25;
        Cy(u, D / 2, 0, 0.2, 0.08, c);
        Cy(u, D / 2, 0.08, 0.3, hj * 0.6, c);
        Cy(u, D / 2, 0.08 + hj * 0.6, 0.22, hj * 0.25, c);
        Cy(u, D / 2, 0.08 + hj * 0.85, 0.15, 0.08, new THREE.Color(c).offsetHSL(0, 0, -0.06));
      }
    } else if (kind === 'rack') {
      // open wooden shelving with crates, jars, bottles and tins
      const h = 1.9, n = 4, sh = (h - 0.1) / n;
      for (const su of [-1, 1]) for (const sv of [0, 1]) B(su * (W / 2 - 0.03), sv * (D - 0.05), 0, 0.05, 0.05, h, '#6a5038');
      for (let i = 0; i <= n; i++) B(0, 0, 0.1 + i * sh - 0.03, W, D, 0.03, '#7a5c40');
      for (let i = 0; i < n; i++) {
        const yb = 0.1 + i * sh;
        let s = -W / 2 + 0.08;
        while (s < W / 2 - 0.2) {
          const k = r(), ww = k < 0.35 ? 0.4 : k < 0.7 ? 0.12 : 0.3;
          if (s + ww > W / 2 - 0.05) break;
          if (k < 0.35) B(s + ww / 2, 0.04, yb, ww, D - 0.1, Math.min(sh - 0.06, 0.28), pick(r, ['#c9b48a', '#b89a6a', '#9a7a52']));
          else if (k < 0.7) { if (!lowDetail) for (let j = 0; j < 3; j++) Cy(s + 0.06, 0.12 + j * (D - 0.2) / 2, yb, 0.04, 0.26, pick(r, ['#2f4a2a', '#5a2a22', '#2a2a2a'])); }
          else if (!lowDetail) for (let j = 0; j < 2; j++) Cy(s + 0.15, 0.14 + j * (D - 0.24), yb, 0.11, 0.24, pick(r, ['#e8ddc8', ...TERRACOTTA]));
          s += ww + 0.05;
        }
      }
    } else if (kind === 'crates') {
      // stacked wooden fruit crates
      const n = Math.max(1, Math.floor(W / 0.55));
      for (let i = 0; i < n; i++) {
        const u = -W / 2 + W / n * (i + 0.5), st = 1 + Math.floor(r() * 3);
        for (let k = 0; k < st && k < 3; k++) {
          const cw = W / n - 0.05, yb = k * 0.3;
          B(u, (D - 0.5) / 2, yb, cw, Math.min(0.5, D - 0.04), 0.28, k % 2 ? '#c2a170' : '#b08e5c', (r() - 0.5) * 0.08);
          if (!lowDetail && k === st - 1) for (let j = 0; j < 4; j++) Cy(u - cw / 3 + r() * cw * 0.66, D / 2 - 0.12 + r() * 0.24, yb + 0.22, 0.045, 0.08, pick(r, ['#e8c43a', '#d8742a', '#8aa03a', '#a83a2a']));
        }
      }
    } else if (kind === 'desk' || kind === 'workbench') {
      const h = kind === 'desk' ? 0.76 : 0.92, top = kind === 'desk' ? wood : '#8a6a46';
      B(0, 0, h - 0.05, W, D, 0.05, top);
      legs(W, D, h - 0.05, kind === 'desk' ? wood : '#5a4430', 0, 0.07);
      if (kind === 'desk') { B(W / 2 - 0.25, 0.05, 0.2, 0.42, D - 0.1, h - 0.3, wood); if (!lowDetail) { clutter(-W / 3, D / 2, h); B(0.05, D / 2 - 0.15, h, 0.32, 0.24, 0.01, '#f2ede2'); } }
      else {
        B(0, 0.05, 0.15, W - 0.1, D - 0.1, 0.03, '#6a5038');                    // low shelf
        if (!lowDetail) {
          B(-W / 2 + 0.2, D - 0.2, h, 0.12, 0.16, 0.12, '#4a5056');               // vice
          B(0.1, D / 2 - 0.15, h, 0.5, 0.05, 0.02, '#8a8f94', 0.3);              // a saw
          Cy(W / 3, D / 2, h, 0.12, 0.18, '#6a6f72');                             // a tin of nails
          for (let j = 0; j < 3; j++) B(-W / 3 + j * 0.3, D / 2, 0.18, 0.26, 0.3, 0.2, pick(r, ['#b89a6a', '#7a8a6a', '#8a5a3a']));
        }
      }
    } else if (kind === 'bench') {
      // a stone bench (outside) or a wooden one (seed odd)
      const stone = seed % 2 === 0, c = stone ? STONE : wood;
      B(0, 0.04, 0.38, W, D - 0.08, 0.08, c);
      for (const su of [-1, 1]) B(su * (W / 2 - 0.15), 0.1, 0, 0.18, D - 0.2, 0.38, stone ? '#cfc7b8' : wood);
      if (!stone) B(0, 0, 0.46, W, 0.05, 0.4, c);
    } else if (kind === 'plant') {
      // a tall pot with a leafy plant
      const c = pick(r, TERRACOTTA), rad = Math.min(W, D) / 2 - 0.06;
      Cy(0, D / 2, 0, rad * 0.8, 0.45, c); Cy(0, D / 2, 0.45, rad, 0.06, c);
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(rad * 1.15, 0), new THREE.MeshLambertMaterial({ color: pick(r, ['#557f3a', '#4a7034', '#62884a']), flatShading: true }));
      const [x, z] = at(0, D / 2);
      m.position.set(x, y + 0.85, z); m.scale.set(1, 1.2, 1); m.castShadow = shadows;
      group.add(m);
    } else if (kind === 'fountain') {
      // a stone wall fountain: a basin, a carved back panel, a spout (water drawn as a pale strip)
      B(0, 0, 0, W, D, 0.62, STONE);
      B(0, 0.06, 0.62, W - 0.12, D - 0.12, 0.02, '#4f7a86');
      B(0, D - 0.06, 0.62, W, 0.06, 0.1, '#e1dacd');
      B(0, 0, 0.62, W * 0.7, 0.08, 1.1, '#e1dacd');
      { const [hx, hz] = at(0, 0.04); half.add(hx, y + 1.72, hz, W * 0.35, W * 0.25, 0.08, '#e1dacd', ax ? Math.PI / 2 : 0); }
      B(0, 0.08, 1.22, 0.06, 0.18, 0.06, BRASS);
      if (!lowDetail) G(0, 0.22, 0.64, 0.03, 0.02, 0.58, '#cfe4ea');
    } else if (kind === 'bike') {
      // a bicycle leaning on a wall (two wheels, frame, saddle, bars)
      const len = Math.min(W, 1.7), c = pick(r, ['#2f5a7a', '#7a2a26', '#2a2a2a', '#3f6a4a']);
      for (const su of [-1, 1]) {
        // a tyre (a ring), a hub and spokes
        const [x, z] = at(su * len * 0.32, D / 2);
        const t = new THREE.Mesh(tyreGeo(), new THREE.MeshLambertMaterial({ color: '#1e1e1e' }));
        t.position.set(x, y + 0.34, z); t.rotation.y = ax ? Math.PI / 2 : 0; t.castShadow = shadows;
        group.add(t);
        cyl.add(x, y + 0.34, z, 0.04, 0.06, 0.04, '#9a9a9a', 0, ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0);
        if (!lowDetail) for (let k = 0; k < 4; k++) {
          const ang = k * Math.PI / 4;
          if (ax) box.add(x, y + 0.34, z, 0.006, 0.006, 0.6, '#b8b8b8', 0, ang, 0);
          else box.add(x, y + 0.34, z, 0.6, 0.006, 0.006, '#b8b8b8', 0, 0, ang);
        }
      }
      B(0, D / 2 - 0.02, 0.5, len * 0.5, 0.04, 0.04, c);
      B(-len * 0.05, D / 2 - 0.02, 0.34, 0.04, 0.04, 0.45, c);
      B(len * 0.22, D / 2 - 0.02, 0.34, 0.04, 0.04, 0.6, c);
      B(-len * 0.05, D / 2 - 0.06, 0.8, 0.2, 0.12, 0.05, '#2a2a2a');
      B(len * 0.22, D / 2 - 0.2, 0.92, 0.04, 0.44, 0.04, '#3a3a3a');
      if (!lowDetail) B(len * 0.3, D / 2 - 0.12, 0.72, 0.3, 0.24, 0.2, '#8a6a3a');      // a basket on the front
    } else if (kind === 'fireplace') {
      // a stone hearth against a wall with a mantel shelf and logs
      B(0, 0, 0, W, D, 0.12, STONE);
      for (const su of [-1, 1]) B(su * (W / 2 - 0.12), 0, 0.12, 0.24, D - 0.1, 0.9, '#e1dacd');
      B(0, 0, 1.02, W, D, 0.14, '#e1dacd');
      B(0, 0, 0.12, W - 0.48, 0.05, 0.9, '#2a2420');
      if (!lowDetail) { for (let j = 0; j < 3; j++) Lie(-0.15 + j * 0.15, D / 2 - 0.05, 0.2 + (j === 1 ? 0.08 : 0), 0.05, 0.4, '#5a3c26', false); clutter(-W / 3, D / 2, 1.16); clutter(W / 3, D / 2, 1.16); }
    } else if (kind === 'counter') {
      // a bar counter with a marble top, a brass foot rail, a coffee machine and bottles behind
      const h = 1.05;
      B(0, 0, 0, W, D, h - 0.04, wood);
      B(0, -0.03, h - 0.04, W + 0.04, D + 0.06, 0.04, '#e9e4da');
      B(0, D + 0.02, 0.15, W - 0.1, 0.03, 0.03, BRASS);
      if (!lowDetail) { B(W / 4, D / 2 - 0.2, h, 0.45, 0.35, 0.42, '#b9bdc0'); B(W / 4, D / 2 - 0.2, h + 0.42, 0.4, 0.3, 0.03, '#3a3a3a'); for (let j = 0; j < 5; j++) Cy(-W / 3 + j * 0.1, D / 2, h, 0.035, 0.28, pick(r, ['#2f4a2a', '#5a2a22', '#c9a23a'])); }
    } else if (kind === 'sacks') {
      // grain sacks heaped on a pallet
      B(0, 0, 0, W, D, 0.12, '#9a7a52');
      const n = Math.max(1, Math.floor(W / 0.6));
      for (let i = 0; i < n; i++) for (let k = 0; k < (r() < 0.5 ? 2 : 1); k++) B(-W / 2 + W / n * (i + 0.5), 0.05 + r() * 0.05, 0.12 + k * 0.3, W / n - 0.06, D - 0.15, 0.32, pick(r, ['#d8c8a2', '#cbb994', '#e0d2b0']), (r() - 0.5) * 0.3);
    }
  } else if (d.type === 'wallart') {
    // [kind, x, y, z, face, seed]: flat things on a wall
    if (lowDetail) return lamps;
    const [kind, x, y, z, face, seed = 1] = a, r = rng(seed * 13 + kind.length);
    const n = face === '+x' ? [1, 0] : face === '-x' ? [-1, 0] : face === '+z' ? [0, 1] : [0, -1];
    const ry = Math.atan2(n[0], n[1]), ax = n[0] !== 0;
    const flat = (out, w, h, dy, c, along = 0) => box.add(x + n[0] * out + (ax ? 0 : along), y + dy, z + n[1] * out + (ax ? along : 0), ax ? 0.03 : w, h, ax ? w : 0.03, c);
    if (kind === 'painting') {
      const w = 0.7 + r() * 0.5, h = w * 0.75;
      flat(0.02, w + 0.1, h + 0.1, 0, pick(r, ['#6a4a2a', '#b8913e', '#2a2420', '#8a6a3a']));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: paintingTexture(seed) }));
      m.position.set(x + n[0] * 0.04, y, z + n[1] * 0.04); m.rotation.y = ry;
      group.add(m);
    } else if (kind === 'mirror') {
      flat(0.02, 0.6, 0.9, 0, '#b8913e');
      glow.add(x + n[0] * 0.035, y, z + n[1] * 0.035, ax ? 0.01 : 0.5, 0.8, ax ? 0.5 : 0.01, '#9fb0b4');
    } else if (kind === 'clock') {
      const [ox, oz] = [x + n[0] * 0.04, z + n[1] * 0.04];
      cyl.add(ox, y, oz, 0.2, 0.05, 0.2, '#3a2a1e', 0, ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0);
      cyl.add(ox + n[0] * 0.03, y, oz + n[1] * 0.03, 0.17, 0.01, 0.17, '#f2ecdc', 0, ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0);
      box.add(ox + n[0] * 0.04, y + 0.05, oz + n[1] * 0.04, ax ? 0.01 : 0.015, 0.11, ax ? 0.015 : 0.01, '#1e1e1e');
      box.add(ox + n[0] * 0.04 + (ax ? 0 : 0.05), y, oz + n[1] * 0.04 + (ax ? 0.05 : 0), ax ? 0.01 : 0.1, 0.012, ax ? 0.1 : 0.01, '#1e1e1e');
    } else if (kind === 'sconce') {
      flat(0.02, 0.1, 0.16, 0, BRASS);
      box.add(x + n[0] * 0.09, y + 0.02, z + n[1] * 0.09, 0.03, 0.03, 0.03, BRASS);
      glow.add(x + n[0] * 0.13, y + 0.12, z + n[1] * 0.13, 0.14, 0.16, 0.14, night ? '#ffe2a8' : '#f2e6cc');
      if (night) lamps.push([x + n[0] * 0.3, y + 0.1, z + n[1] * 0.3]);
    } else if (kind === 'shelf') {
      flat(0.12, 1.0, 0.03, 0, '#7a5636');
      for (const su of [-0.4, 0.4]) flat(0.08, 0.03, 0.14, -0.08, '#5a3c26', su);
      for (let i = 0; i < 4; i++) { const s = -0.38 + i * 0.25, c = pick(r, [CERAMIC, ...TERRACOTTA, '#2f5a7a']); cyl.add(x + n[0] * 0.13 + (ax ? 0 : s), y + 0.1 + r() * 0.04, z + n[1] * 0.13 + (ax ? s : 0), 0.06, 0.16 + r() * 0.08, 0.06, c); }
    } else if (kind === 'plates') {
      for (let i = 0; i < 3; i++) {
        const s = (i - 1) * 0.36, dy = i === 1 ? 0.2 : 0;
        cyl.add(x + n[0] * 0.02 + (ax ? 0 : s), y + dy, z + n[1] * 0.02 + (ax ? s : 0), 0.15, 0.02, 0.15, CERAMIC, 0, ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0);
        cyl.add(x + n[0] * 0.032 + (ax ? 0 : s), y + dy, z + n[1] * 0.032 + (ax ? s : 0), 0.1, 0.005, 0.1, pick(r, ['#2f5a8a', '#c9a23a', '#3e7a5a', '#a83a2a']), 0, ax ? 0 : Math.PI / 2, ax ? Math.PI / 2 : 0);
      }
    } else if (kind === 'tools') {
      // a board of hand tools over a workbench
      flat(0.015, 1.4, 0.7, 0, '#a88a62');
      for (let i = 0; i < 6; i++) {
        const s = -0.55 + i * 0.22, len = 0.25 + r() * 0.25;
        box.add(x + n[0] * 0.05 + (ax ? 0 : s), y - 0.05, z + n[1] * 0.05 + (ax ? s : 0), ax ? 0.03 : 0.035, len, ax ? 0.035 : 0.03, pick(r, ['#6a6f72', '#5a3c26', '#8a8f94', '#a83a2a']));
      }
    } else if (kind === 'hooks') {
      // a row of coat hooks with a coat and a hat
      flat(0.015, 0.9, 0.08, 0, '#6b4a30');
      for (let i = 0; i < 4; i++) { const s = -0.33 + i * 0.22; box.add(x + n[0] * 0.06 + (ax ? 0 : s), y - 0.03, z + n[1] * 0.06 + (ax ? s : 0), 0.03, 0.03, 0.03, BRASS); }
      flat(0.09, 0.4, 0.9, -0.5, pick(r, CLOTH), -0.2);
      cyl.add(x + n[0] * 0.14 + (ax ? 0 : 0.14), y + 0.02, z + n[1] * 0.14 + (ax ? 0.14 : 0), 0.14, 0.12, 0.14, '#3a3028');
    }
  } else if (d.type === 'rug') {
    const [x0, z0, x1, z1, y, seed = 1] = a, r = rng(seed * 17);
    const c = pick(r, CLOTH), c2 = pick(r, ['#e8dcc0', '#d8b46a', '#2a2a2a', '#efe6d4']);
    box.add((x0 + x1) / 2, y + 0.006, (z0 + z1) / 2, x1 - x0, 0.012, z1 - z0, c2);
    box.add((x0 + x1) / 2, y + 0.008, (z0 + z1) / 2, x1 - x0 - 0.2, 0.012, z1 - z0 - 0.2, c);
    if (!lowDetail) box.add((x0 + x1) / 2, y + 0.01, (z0 + z1) / 2, (x1 - x0) * 0.45, 0.012, (z1 - z0) * 0.45, c2);
  } else if (d.type === 'beams') {
    // [x0, z0, x1, z1, y (ceiling), axis 'x' | 'z' (which way they run), step]
    const [x0, z0, x1, z1, y, axis = 'x', step = 0.9] = a;
    const len = axis === 'x' ? x1 - x0 : z1 - z0, span = axis === 'x' ? z1 - z0 : x1 - x0;
    for (let s = step / 2; s < span; s += step) {
      if (axis === 'x') box.add((x0 + x1) / 2, y - 0.1, z0 + s, len, 0.2, 0.16, '#5a3e28');
      else box.add(x0 + s, y - 0.1, (z0 + z1) / 2, 0.16, 0.2, len, '#5a3e28');
    }
  } else if (d.type === 'pendant') {
    const [x, y, z] = a;
    box.add(x, y - 0.15, z, 0.015, 0.3, 0.015, '#2a2a2a');
    cyl.add(x, y - 0.32, z, 0.08, 0.06, 0.08, '#2f4a3a');
    cyl.add(x, y - 0.4, z, 0.24, 0.1, 0.24, '#2f4a3a');
    glow.add(x, y - 0.46, z, 0.12, 0.03, 0.12, night ? '#ffe2a8' : '#f4ead2');
    if (night) lamps.push([x, y - 0.6, z]);
  } else if (d.type === 'laundry') {
    // a washing line strung between two walls high over a street, with clothes pegged on it
    const [x0, z0, x1, z1, y, seed = 1] = a, r = rng(seed * 23 + 5);
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz), ry = Math.atan2(-dz, dx);
    box.add((x0 + x1) / 2, y, (z0 + z1) / 2, len, 0.012, 0.012, '#d8d2c6', ry);
    if (!lowDetail) {
      let s = 0.4 + r() * 0.4;
      while (s < len - 0.5) {
        const w = 0.3 + r() * 0.5, h = 0.3 + r() * 0.5, t = (s + w / 2) / len;
        box.add(x0 + dx * t, y - h / 2 - 0.02, z0 + dz * t, w, h, 0.015, pick(r, ['#f2efe8', '#e8d8b0', '#b8463a', '#4a6a8a', '#e2c0c8', '#9ab0a0', '#f2efe8']), ry);
        s += w + 0.15 + r() * 0.6;
      }
    }
  }
  return lamps;
}
