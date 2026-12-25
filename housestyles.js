// Building types for village maps with `variety` (Flame): each house is drawn as its own kind of building —
// a palazzo, a narrow townhouse, a rough stone farmhouse, a house with an open loggia on top, a brick
// workshop or a tall tower house — with its own ground floor, windows, cornice or eaves, lamps and wall details.
// Visual only (collision is the plain house block). Called from houses.js for each face you can see.
import * as THREE from 'three';
import { CELL } from './world.js';

const col = (hex, l = 0) => { const c = new THREE.Color(hex); if (l) c.offsetHSL(0, 0, l); return c; };
const wood = (hex, l) => { const c = col(hex, l); c.part = 'wood'; return c; };      // drawn as boards in the detailed look (mapfx.js)
const IRON = '#2a2a2a';

const DOORS = ['#5a3a26', '#3f5a3a', '#6b4a30', '#4a3a2e', '#2f4250', '#6a2f2a', '#55462f'];

// the stretches of a face you can see at height y (the wall there is this house's, nothing stands in front)
function runs(C, sd, y0, y1 = y0) {
  const out = [], N = sd.nbTop.length;
  let k = 0;
  const ok = kk => sd.nbTop[kk] < y0 && sd.own[kk].some(sp => sp.house === C.hs.id && sp.y0 <= y0 + 0.01 && sp.y1 >= y1 - 0.01);
  while (k < N) {
    if (!ok(k)) { k++; continue; }
    let e = k;
    while (e < N && ok(e)) e++;
    out.push([k * CELL, e * CELL]);
    k = e;
  }
  return out;
}

export function styledFace(C, sd) {
  const { hs, put, seen, propIn, solid, lowDetail, night } = C;
  const S = hs.style, len = sd.len, h = hs.h, nF = C.nF, fH = C.fH;
  const R = (a, b = 0) => C.hh(sd.x * 1.7 + sd.z * 0.61 + a, b + hs.id * 0.37);
  const trim = C.trim, stoneTrim = C.stoneTrim;
  const accent = col(hs.color, S === 'townhouse' ? 0.16 : -0.1);
  const front = sd === C.front;
  const doorCol = DOORS[(hs.id * 3 + (front ? 0 : 1)) % DOORS.length];
  const shut = hs.shutters ? wood(hs.shutters) : null;

  // a slanted piece in the plane of the face (pediments); ang lifts the +s end
  const putR = (s, y, w, hgt, depth, c, ang, gap = 0) => {
    const [ux, uz] = sd.dir, [nx, nz] = sd.n;
    const x = sd.x + ux * s + nx * (gap + depth / 2), z = sd.z + uz * s + nz * (gap + depth / 2);
    if (ux) C.box.add(x, y, z, w, hgt, depth, c, 0, 0, ang); else C.box.add(x, y, z, depth, hgt, w, c, 0, -ang, 0);
  };
  // a piece leaning out from the face, its outer edge `drop` lower than its inner one (awnings, canopies)
  const putT = (s, yIn, w, out, drop, thick, c) => {
    const [ux, uz] = sd.dir, [nx, nz] = sd.n, L = Math.hypot(out, drop), t = Math.atan2(drop, out);
    const x = sd.x + ux * s + nx * out / 2, z = sd.z + uz * s + nz * out / 2, y = yIn - drop / 2;
    if (ux) C.box.add(x, y, z, w, thick, L, c, 0, t * nz, 0); else C.box.add(x, y, z, L, thick, w, c, 0, 0, -t * nx);
  };
  const archS = (s, y, rx, ry, depth, c, gap = 0, glowing = false) => {
    const [ux, uz] = sd.dir, [nx, nz] = sd.n;
    (glowing ? C.halfGlow : C.half).add(sd.x + ux * s + nx * (gap + depth / 2), y, sd.z + uz * s + nz * (gap + depth / 2), rx, ry, depth, c, nx ? Math.PI / 2 : 0);
  };
  const glassCol = (r, f) => (night && r < 0.35 && f > 0 ? C.litWarm : C.glass);
  const free = (s, w, y0, y1) => s - w / 2 > 0.15 && s + w / 2 < len - 0.15 && seen(sd, s - w / 2, s + w / 2) < Math.max(0.3, y0 - 0.05) && propIn(sd, s - w / 2, s + w / 2) < Math.max(0.05, y0 - 0.05) && solid(sd, s - w / 2, s + w / 2, y0, y1)
    && !sd.cuts.some(c => s + w / 2 > c[0] - 0.2 && s - w / 2 < c[1] + 0.2 && y1 > c[2] - 0.2 && y0 < c[3] + 0.2);

  // ---------- cornice or eaves, string courses between floors, rustication ----------
  for (const [a, b] of runs(C, sd, h - 0.4)) {
    const m = (a + b) / 2, w = b - a + 0.1;
    if (S === 'palazzo') {
      put(sd, m, h - 0.1, w + 0.1, 0.2, 0.34, stoneTrim); put(sd, m, h - 0.28, w, 0.16, 0.22, stoneTrim); put(sd, m, h - 0.46, w, 0.1, 0.1, stoneTrim);
      if (!lowDetail) for (let s = a + 0.15; s < b - 0.1; s += 0.3) put(sd, s, h - 0.36, 0.12, 0.12, 0.16, stoneTrim);
    } else if (S === 'townhouse') {
      put(sd, m, h - 0.1, w, 0.16, 0.18, trim); put(sd, m, h - 0.24, w, 0.08, 0.1, trim);
      put(sd, m, h - 0.55, w - 0.1, 0.5, 0.012, accent);                         // a painted frieze under the eaves
    } else if (S === 'rustic' || S === 'loggia') {
      // wooden rafter ends under deep eaves, a board on them
      const o = S === 'loggia' ? 0.75 : 0.5;
      put(sd, m, h - 0.04, w + 0.2, 0.06, o + 0.05, '#6a4a30');
      for (let s = a + 0.25; s < b - 0.1; s += S === 'loggia' ? 0.7 : 0.55) put(sd, s, h - 0.13, 0.1, 0.13, o, '#5a3e28');
      if (S === 'loggia') put(sd, m, h - 0.22, w, 0.06, 0.05, '#5a3e28');
    } else if (S === 'workshop') {
      put(sd, m, h - 0.1, w, 0.2, 0.12, col(hs.color, -0.12));
      if (!lowDetail) for (let s = a + 0.12; s < b - 0.05; s += 0.24) put(sd, s, h - 0.27, 0.12, 0.12, 0.08, col(hs.color, -0.16));
      put(sd, m, h - 0.4, w, 0.08, 0.06, col(hs.color, -0.12));
    } else if (S === 'tower') {
      put(sd, m, h - 0.12, w + 0.1, 0.24, 0.26, stoneTrim);
      for (let s = a + 0.3; s < b - 0.15; s += 0.6) { put(sd, s, h - 0.42, 0.22, 0.34, 0.2, stoneTrim); put(sd, s, h - 0.62, 0.16, 0.08, 0.12, stoneTrim); }
    } else put(sd, m, h - 0.12, w, 0.22, 0.14, stoneTrim);
  }
  if (S !== 'rustic' && S !== 'plain') {
    for (let f = 1; f < nF; f++) {
      const y = f * fH + 0.02;
      for (const [a, b] of runs(C, sd, y + 0.1)) {
        if (S === 'workshop') put(sd, (a + b) / 2, y, b - a, 0.12, 0.05, col(hs.color, -0.14));
        else put(sd, (a + b) / 2, y, b - a, S === 'palazzo' ? 0.2 : 0.12, S === 'palazzo' ? 0.1 : 0.06, S === 'townhouse' ? trim : stoneTrim);
      }
    }
  }
  if (S === 'palazzo' && !lowDetail) {
    // the ground floor in rusticated bands
    for (let y = 0.6; y < fH - 0.2; y += 0.42) for (const [a, b] of runs(C, sd, y + 0.05)) put(sd, (a + b) / 2, y, b - a, 0.05, 0.03, col(hs.color, -0.1));
  }
  if (S === 'plain') return;

  // ---------- window slots ----------
  const sp = hs.spacing || 2.6;
  const n = len < 1.6 ? 0 : Math.max(1, Math.floor((len - 1.0) / sp) + 1);
  const slots = Array.from({ length: n }, (_, i) => len / 2 + (i - (n - 1) / 2) * sp);
  if (len < 2.2) slots.length = len >= 1.6 ? 1 : 0;

  // ---------- ground floor ----------
  let doorAt = null;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i], r = R(s, 0);
    // one door on the street side, in the slot nearest the middle (a palazzo's big portone, a workshop's carriage door)
    const wantDoor = doorAt === null && (front || (!C.front && i === 0)) && i === Math.floor((slots.length - 1) / 2);
    if (wantDoor) {
      const dw = S === 'palazzo' ? 1.9 : S === 'workshop' ? 2.8 : S === 'rustic' ? 1.2 : 1.15, dh = S === 'palazzo' ? 3.0 : S === 'workshop' ? 2.9 : 2.25;
      if (dh < fH + 0.4 && free(s, dw + 0.4, 0.05, dh + 0.3)) {
        doorAt = s;
        const dc = wood(doorCol);
        if (S === 'palazzo') {
          // a big arched portone in a ring of rusticated stones, studded doors, a fanlight
          const rr = dw / 2, sy = dh - rr;
          put(sd, s, (sy - 0.01) / 2, dw + 0.5, sy - 0.01, 0.05, stoneTrim);      // (a centimetre lower than the doors: their tops lay in one plane)
          for (let k = 0; k < 9; k++) { const t = Math.PI * (k + 0.5) / 9; putR(s + Math.cos(t) * (rr + 0.18), sy + Math.sin(t) * (rr + 0.18), 0.4, 0.3, 0.07, k % 2 ? stoneTrim : col(hs.color, 0.05), t - Math.PI / 2); }
          put(sd, s, sy / 2, dw, sy, 0.08, dc); C.arch(sd, s, sy, rr, 0.08, col('#22262a'));
          if (!lowDetail) {
            for (let b = -2; b <= 2; b++) put(sd, s + b * rr / 3, sy + rr * 0.45, 0.025, rr * 0.8, 0.09, IRON);
            put(sd, s, sy - 0.04, dw, 0.08, 0.1, col(doorCol, -0.08));
            put(sd, s, sy / 2, 0.05, sy, 0.1, col(doorCol, -0.1));
            for (const yy of [0.5, 1.2, 1.9]) for (const e of [-1, 1]) for (let b = 0; b < 3; b++) put(sd, s + e * (0.18 + b * 0.25), yy, 0.05, 0.05, 0.11, '#3a3630');
            for (const e of [-1, 1]) C.cyl.add(...C.at(sd, s + e * 0.2, 0.12), 0.07, 0.02, 0.07, '#8a7a5a', 0, Math.PI / 2, 0);
          }
        } else if (S === 'workshop') {
          // wide plank doors under a shallow brick arch, iron hinges
          put(sd, s, dh / 2, dw + 0.36, dh + 0.1, 0.03, col(hs.color, -0.14));
          archS(s, dh - 0.05, dw / 2 + 0.2, 0.35, 0.05, col(hs.color, -0.14));
          put(sd, s, (dh - 0.1) / 2, dw, dh - 0.1, 0.07, dc);
          if (!lowDetail) {
            for (let b = 1; b < 12; b++) put(sd, s - dw / 2 + b * dw / 12, (dh - 0.1) / 2, 0.025, dh - 0.16, 0.085, col(doorCol, -0.1));
            put(sd, s, (dh - 0.1) / 2, 0.06, dh - 0.1, 0.09, col(doorCol, -0.15));
            for (const yy of [0.5, dh - 0.6]) for (const e of [-1, 1]) put(sd, s + e * dw / 4, yy, dw / 2 - 0.15, 0.07, 0.095, IRON);
            put(sd, s - dw / 4, (dh - 0.1) / 2 - 0.2, 0.7, 0.62, 0.09, col(doorCol, 0.03));          // a wicket door in one leaf
          }
        } else if (S === 'rustic') {
          // a plank door with a heavy wooden lintel and Z bracing
          put(sd, s, 1.13, dw, 2.25, 0.07, dc);
          put(sd, s, 2.35, dw + 0.6, 0.2, 0.14, '#5a3e28');
          for (const e of [-1, 1]) put(sd, s + e * (dw / 2 + 0.12), 1.15, 0.24, 2.3, 0.05, col(hs.color, 0.05));
          if (!lowDetail) {
            for (const yy of [0.35, 1.9]) put(sd, s, yy, dw - 0.1, 0.1, 0.09, col(doorCol, -0.08));
            putR(s, 1.12, Math.hypot(dw - 0.2, 1.5), 0.08, 0.02, col(doorCol, -0.08), Math.atan2(1.5, dw - 0.2), 0.07);
          }
        } else {
          // a panelled door with a fanlight over it (arched on a loggia or tower house)
          const archy = S === 'loggia' || S === 'tower';
          put(sd, s, 1.13, dw + 0.3, 2.3, 0.05, stoneTrim);
          put(sd, s, 1.1, dw, 2.2, 0.08, dc);
          if (archy) { C.arch(sd, s, 2.3, dw / 2 + 0.15, 0.05, stoneTrim); C.arch(sd, s, 2.24, dw / 2 - 0.02, 0.08, glassCol(r, 1), night); }
          else { put(sd, s, 2.62, dw + 0.3, 0.55, 0.05, stoneTrim); put(sd, s, 2.6, dw - 0.06, 0.42, 0.08, glassCol(r, 1), night); put(sd, s, 2.9, dw + 0.5, 0.1, 0.12, stoneTrim); }
          if (!lowDetail) {
            for (const yy of [0.6, 1.6]) for (const e of [-1, 1]) put(sd, s + e * dw / 4, yy, dw / 2 - 0.16, 0.7, 0.1, col(doorCol, 0.04));
            put(sd, s, 1.1, 0.04, 2.2, 0.1, col(doorCol, -0.1));
            put(sd, s + 0.2, 1.05, 0.12, 0.05, 0.12, '#c8b060');
          }
        }
        put(sd, s, 0.04, dw + 0.4, 0.08, 0.3, col('#c9c0b0'));                                  // a stone step
        C.doorLamp(sd, s + (r < 0.5 ? -1 : 1) * (dw / 2 + 0.5), S);
        if (!lowDetail) {
          // a house number by the door, a bell plate on the townhouses
          put(sd, s + (r < 0.5 ? 1 : -1) * (dw / 2 + 0.35), 2.0, 0.2, 0.15, 0.02, '#f2efe6');
          put(sd, s + (r < 0.5 ? 1 : -1) * (dw / 2 + 0.35), 2.0, 0.1, 0.09, 0.03, '#2a4a8a');
          if (S === 'townhouse') put(sd, s + (r < 0.5 ? 1 : -1) * (dw / 2 + 0.3), 1.3, 0.12, 0.3, 0.03, '#b8a888');
        }
        continue;
      }
    }
    if (S === 'workshop') {
      // high, wide windows of small panes
      const ww = Math.min(1.5, sp - 0.6), wh = 0.7, wy = Math.min(2.3, fH - 0.6);
      if (!free(s, ww + 0.2, wy - wh / 2 - 0.1, wy + wh / 2 + 0.25)) continue;
      put(sd, s, wy + wh / 2 + 0.12, ww + 0.3, 0.16, 0.06, col(hs.color, -0.14));
      put(sd, s, wy, ww, wh, 0.06, glassCol(r, 1), night && r < 0.35);
      if (!lowDetail) { for (let b = 1; b < 5; b++) put(sd, s - ww / 2 + b * ww / 5, wy, 0.03, wh, 0.075, '#3a3c3e'); put(sd, s, wy, ww, 0.03, 0.075, '#3a3c3e'); }
      put(sd, s, wy - wh / 2 - 0.05, ww + 0.15, 0.07, 0.12, col('#c9c0b0'));
      continue;
    }
    if (S === 'loggia') {
      // blind arches along the ground floor with small windows set in them
      const aw = Math.min(sp - 0.5, 1.8), ay = Math.min(2.2, fH - 0.9);
      if (!free(s, aw + 0.1, 0.4, ay + aw / 2 + 0.1)) continue;
      put(sd, s, (ay + 0.3) / 2, aw, ay - 0.3, 0.025, col(hs.color, -0.1)); archS(s, ay, aw / 2, aw / 2, 0.025, col(hs.color, -0.1));
      C.arch(sd, s, ay, aw / 2 + 0.12, 0.012, stoneTrim);
      put(sd, s, 1.65, 0.7, 0.85, 0.05, glassCol(r, 1), night && r < 0.3);
      if (!lowDetail) for (let b = -1; b <= 1; b++) put(sd, s + b * 0.17, 1.65, 0.025, 0.85, 0.08, IRON);
      put(sd, s, 1.18, 0.85, 0.06, 0.12, stoneTrim);
      continue;
    }
    // small ground-floor windows: barred, or shuttered
    const gw = S === 'rustic' ? 0.6 : S === 'tower' ? 0.45 : 0.75, gh = S === 'rustic' ? 0.7 : S === 'tower' ? 0.8 : 0.95;
    const gy = Math.min(fH - 0.9, S === 'palazzo' ? 2.05 : 1.75) + (S === 'rustic' ? (R(s, 4) - 0.5) * 0.3 : 0);
    if (r > (S === 'rustic' ? 0.6 : 0.8) || !free(s, gw + 0.4, gy - gh / 2 - 0.12, gy + gh / 2 + 0.2)) continue;
    if (S === 'rustic') {
      put(sd, s, gy + gh / 2 + 0.1, gw + 0.45, 0.16, 0.1, '#5a3e28');
      put(sd, s, gy, gw, gh, 0.05, C.glass);
      if (!lowDetail) for (let b = -1; b <= 1; b++) put(sd, s + b * gw / 4, gy, 0.03, gh, 0.08, IRON);
      put(sd, s, gy - gh / 2 - 0.04, gw + 0.2, 0.08, 0.1, col('#bdb4a4'));
    } else {
      put(sd, s, gy, gw + 0.22, gh + 0.22, 0.05, S === 'townhouse' ? trim : stoneTrim);
      put(sd, s, gy, gw, gh, 0.07, glassCol(r, 1), night && r < 0.3);
      if (!lowDetail) {
        if (S === 'palazzo' || S === 'tower') { for (let b = -1; b <= 1; b++) put(sd, s + b * gw / 4, gy, 0.03, gh, 0.12, IRON); for (const yy of [-gh / 4, gh / 4]) put(sd, s, gy + yy, gw, 0.03, 0.12, IRON); }
        else if (shut) for (const e of [-1, 1]) put(sd, s + e * (gw / 2 + 0.2), gy, 0.38, gh + 0.06, 0.065, shut);      // (they lie over the frame's edge: 1.5 cm in front of it, or it flickers)
      }
      put(sd, s, gy - gh / 2 - 0.12, gw + 0.34, 0.07, 0.14, S === 'townhouse' ? trim : stoneTrim);
    }
  }

  // ---------- upper floors ----------
  let balcony = false, flowers = (hs.id % 3 === 0) ? 2 : 1, laundry = !lowDetail && (S === 'rustic' || S === 'townhouse') && R(9) < 0.6 ? 1 : 0, ac = R(7) < 0.35 && !lowDetail ? 1 : 0;
  for (let f = 1; f < nF; f++) {
    const top = f === nF - 1;
    // a loggia: the whole top floor open behind columns and arches
    if (S === 'loggia' && top && nF >= 2) {
      const yb = f * fH + 0.15, ah = fH - 0.55;
      for (const [a, b] of runs(C, sd, yb + 0.2, yb + ah)) {
        if (b - a < 2) continue;
        const nb = Math.max(1, Math.round((b - a - 0.3) / 1.6)), bw = (b - a - 0.3) / nb;
        put(sd, (a + b) / 2, yb + 0.5, b - a - 0.2, 0.1, 0.18, stoneTrim);            // parapet top
        for (let k = 0; k < nb; k++) {
          const m = a + 0.15 + bw * (k + 0.5), ow = bw - 0.36, sy = yb + ah - ow / 2 - 0.1;
          put(sd, m, (yb + sy) / 2 + 0.05, ow, sy - yb - 0.1, 0.03, col('#2a221c'));
          archS(m, sy, ow / 2, ow / 2, 0.03, col('#2a221c'));
          if (!lowDetail) {
            put(sd, m, yb + 0.25, ow, 0.45, 0.06, col(hs.color, -0.04));              // low wall between the columns
            for (let b2 = 0; b2 < 5; b2++) put(sd, m - ow / 2 + 0.12 + b2 * (ow - 0.24) / 4, yb + 0.25, 0.07, 0.4, 0.08, stoneTrim);
            if ((k + hs.id) % 2 === 0) { put(sd, m, yb + 0.62, 0.3, 0.22, 0.25, '#a5512f', false, 0.02); put(sd, m, yb + 0.85, 0.36, 0.26, 0.28, '#4f7a3a', false, 0.0); }
          }
        }
        for (let k = 0; k <= nb; k++) {
          const m = a + 0.15 + bw * k;
          const [x, , z] = C.at(sd, m, 0.14);
          C.cyl.add(x, (yb + yb + ah - 0.1) / 2, z, 0.12, ah - 0.1, 0.12, stoneTrim);
          put(sd, m, yb + ah - 0.12, 0.32, 0.14, 0.3, stoneTrim);
        }
      }
      continue;
    }
    for (let i = 0; i < slots.length; i++) {
      let s = slots[i];
      const r = R(s, f);
      if (S === 'rustic') { s += (R(s, f + 5) - 0.5) * 0.5; if (r > 0.82) continue; }
      if (S === 'tower' && slots.length > 1 && (i + f) % 2) continue;
      let ww, wh, kind;
      if (S === 'palazzo') { ww = 0.95; wh = top && nF >= 3 ? 0.9 : 1.85; kind = top && nF >= 3 ? 'mezz' : f % 2 ? 'pedi' : 'seg'; }
      else if (S === 'townhouse') { ww = 0.85; wh = 1.75; kind = 'painted'; }
      else if (S === 'rustic') { ww = 0.72; wh = 0.9; kind = 'rustic'; }
      else if (S === 'workshop') { ww = Math.min(1.7, sp - 0.6); wh = 1.0; kind = 'grid'; }
      else if (S === 'tower') { ww = top ? 0.9 : 0.55; wh = top ? 1.4 : 0.9; kind = 'archwin'; }
      else if (S === 'loggia') { ww = 0.85; wh = 1.3; kind = 'archwin'; }
      else { ww = 0.9; wh = 1.25; kind = 'square'; }
      const wy = kind === 'mezz' ? f * fH + fH * 0.5 : f * fH + Math.max(0.3 + wh / 2, fH * 0.55) + (kind === 'pedi' || kind === 'seg' ? 0.05 : 0);
      const extraTop = kind === 'pedi' ? 0.5 : kind === 'seg' ? 0.35 : kind === 'archwin' ? ww / 2 + 0.1 : 0.2;
      if (wy + wh / 2 + extraTop > h - 0.35 || !free(s, ww + 0.5, wy - wh / 2 - 0.15, wy + wh / 2 + extraTop)) continue;
      const lit = night && r < 0.35, g = lit ? C.litWarm : C.glass;
      const shutClosed = shut && r > 0.75;
      if (kind === 'painted') {
        // a broad painted band round the window, louvred shutters, a little iron balcony
        put(sd, s, wy, ww + 0.44, wh + 0.4, 0.012, accent);
        put(sd, s, wy, ww + 0.1, wh + 0.06, 0.04, trim);
        put(sd, s, wy, ww - 0.06, wh - 0.06, 0.06, g, lit);
        put(sd, s, wy, 0.04, wh - 0.06, 0.075, trim);
        if (!lowDetail) {
          put(sd, s, wy - wh / 2 - 0.02, ww + 0.5, 0.07, 0.4, stoneTrim);
          put(sd, s, wy - wh / 2 + 0.52, ww + 0.45, 0.035, 0.035, IRON, false, 0.36);
          for (let b = 0; b <= 6; b++) put(sd, s - (ww + 0.4) / 2 + b * (ww + 0.4) / 6, wy - wh / 2 + 0.27, 0.022, 0.5, 0.022, IRON, false, 0.37);
          for (const e of [-1, 1]) put(sd, s + e * (ww + 0.42) / 2, wy - wh / 2 + 0.27, 0.03, 0.52, 0.38, IRON);
        }
        if (shut) {
          if (shutClosed) { put(sd, s - ww / 4, wy, ww / 2, wh - 0.06, 0.09, shut); put(sd, s + ww / 4, wy, ww / 2, wh - 0.06, 0.09, shut); }
          else for (const e of [-1, 1]) {
            put(sd, s + e * (ww / 2 + 0.24), wy, 0.42, wh, 0.05, shut);
            if (!lowDetail) for (let k = 0; k < 7; k++) put(sd, s + e * (ww / 2 + 0.24), wy - wh / 2 + 0.15 + k * (wh - 0.3) / 6, 0.36, 0.025, 0.065, col(hs.shutters, -0.08));
          }
        }
      } else if (kind === 'pedi' || kind === 'seg' || kind === 'mezz') {
        // stone surround on a sill with little consoles, a triangular or curved pediment over it
        put(sd, s, wy, ww + 0.3, wh + 0.2, 0.06, stoneTrim);
        put(sd, s, wy, ww, wh, 0.08, g, lit);
        put(sd, s, wy, 0.05, wh, 0.095, stoneTrim);
        if (kind !== 'mezz') put(sd, s, wy + wh * 0.2, ww, 0.04, 0.095, stoneTrim);
        put(sd, s, wy - wh / 2 - 0.1, ww + 0.5, 0.09, 0.18, stoneTrim);
        if (!lowDetail && kind !== 'mezz') for (const e of [-1, 1]) put(sd, s + e * (ww / 2 + 0.1), wy - wh / 2 - 0.24, 0.12, 0.2, 0.14, stoneTrim);
        if (kind === 'pedi') {
          const yb = wy + wh / 2 + 0.16, ri = 0.32, half = (ww + 0.6) / 2, ang = Math.atan2(ri, half);
          put(sd, s, yb, ww + 0.6, 0.1, 0.16, stoneTrim);
          putR(s - half / 2, yb + ri / 2 + 0.03, Math.hypot(half, ri) + 0.05, 0.1, 0.16, stoneTrim, ang);
          putR(s + half / 2, yb + ri / 2 + 0.03, Math.hypot(half, ri) + 0.05, 0.1, 0.16, stoneTrim, -ang);
          put(sd, s, yb + 0.1, ww * 0.6, 0.12, 0.05, col(hs.color, -0.04));
        } else if (kind === 'seg') {
          put(sd, s, wy + wh / 2 + 0.16, ww + 0.55, 0.1, 0.16, stoneTrim);
          archS(s, wy + wh / 2 + 0.2, (ww + 0.55) / 2, 0.28, 0.14, stoneTrim);
        }
        if (shut && !lowDetail && kind !== 'mezz') {
          if (shutClosed) for (const e of [-1, 1]) put(sd, s + e * (ww / 4 + 0.01), wy, ww / 2 + 0.02, wh + 0.04, 0.11, shut);      // (a little bigger than the glass, never the same size)
          else for (const e of [-1, 1]) { put(sd, s + e * (ww / 2 + 0.38), wy, 0.46, wh, 0.05, shut); for (let k = 0; k < 8; k++) put(sd, s + e * (ww / 2 + 0.38), wy - wh / 2 + 0.15 + k * (wh - 0.3) / 7, 0.4, 0.025, 0.065, col(hs.shutters, -0.08)); }
        }
        // the main floor's middle window opens onto a stone balcony on the front
        if (front && f === 1 && !balcony && i === Math.floor((slots.length - 1) / 2) && !lowDetail) {
          balcony = true;
          const by = f * fH - 0.05, bw = ww + 1.0;
          put(sd, s, by, bw, 0.16, 0.7, stoneTrim);
          for (const e of [-0.4, 0.4]) put(sd, s + e * bw, by - 0.25, 0.16, 0.34, 0.55, stoneTrim);
          put(sd, s, by + 0.92, bw, 0.08, 0.14, stoneTrim, false, 0.56);
          for (let b = 0; b < 9; b++) { const [x, , z] = C.at(sd, s - bw / 2 + 0.12 + b * (bw - 0.24) / 8, 0.63); C.cyl.add(x, by + 0.5, z, 0.05, 0.76, 0.05, stoneTrim); }
          for (const e of [-1, 1]) put(sd, s + e * (bw / 2 - 0.06), by + 0.5, 0.12, 0.86, 0.64, stoneTrim);
        }
      } else if (kind === 'rustic') {
        put(sd, s, wy + wh / 2 + 0.1, ww + 0.5, 0.16, 0.1, '#5a3e28');
        put(sd, s, wy, ww, wh, 0.05, g, lit);
        put(sd, s, wy - wh / 2 - 0.04, ww + 0.2, 0.08, 0.12, col('#bdb4a4'));
        if (shut) {
          // plank shutters, one leaf often pulled to
          if (shutClosed) put(sd, s, wy, ww + 0.04, wh + 0.04, 0.08, shut);
          else for (const e of [-1, 1]) { put(sd, s + e * (ww / 2 + 0.2), wy, 0.38, wh, 0.05, shut); if (!lowDetail) for (const yy of [-0.25, 0.25]) put(sd, s + e * (ww / 2 + 0.2), wy + yy, 0.36, 0.06, 0.07, col(hs.shutters, -0.1)); }
        }
      } else if (kind === 'grid') {
        put(sd, s, wy + wh / 2 + 0.1, ww + 0.3, 0.16, 0.06, col(hs.color, -0.14));
        put(sd, s, wy, ww, wh, 0.06, g, lit);
        if (!lowDetail) { for (let b = 1; b < 5; b++) put(sd, s - ww / 2 + b * ww / 5, wy, 0.03, wh, 0.075, '#3a3c3e'); for (const yy of [-wh / 6, wh / 6]) put(sd, s, wy + yy, ww, 0.03, 0.075, '#3a3c3e'); }
        put(sd, s, wy - wh / 2 - 0.05, ww + 0.15, 0.07, 0.12, col('#c9c0b0'));
      } else if (kind === 'archwin') {
        // arched windows (paired on the top of a tower house)
        const pair = S === 'tower' && top, ws = pair ? [-0.3, 0.3] : [0], w1 = pair ? 0.45 : ww;
        put(sd, s, wy, (pair ? 1.2 : ww) + 0.24, wh + 0.12, 0.05, stoneTrim);
        C.arch(sd, s, wy + wh / 2, ((pair ? 1.2 : ww) + 0.24) / 2, 0.05, stoneTrim);
        for (const o of ws) { put(sd, s + o, wy, w1, wh, 0.07, pair ? col('#1c1712') : g, lit && !pair); C.arch(sd, s + o, wy + wh / 2, w1 / 2, 0.07, pair ? col('#1c1712') : g, lit && !pair); }
        if (pair) { const [x, , z] = C.at(sd, s, 0.1); C.cyl.add(x, wy, z, 0.06, wh, 0.06, stoneTrim); }
        put(sd, s, wy - wh / 2 - 0.05, (pair ? 1.2 : ww) + 0.36, 0.08, 0.14, stoneTrim);
        if (shut && !pair && !lowDetail) for (const e of [-1, 1]) put(sd, s + e * (ww / 2 + 0.26), wy, 0.4, wh, 0.05, shut);
      } else {
        put(sd, s, wy, ww + 0.16, wh + 0.12, 0.04, trim);
        put(sd, s, wy, ww, wh, 0.06, g, lit);
        put(sd, s, wy, 0.04, wh, 0.075, trim);
        put(sd, s, wy - wh / 2 - 0.06, ww + 0.3, 0.07, 0.14, trim);
        if (shut) {
          if (shutClosed) for (const e of [-1, 1]) put(sd, s + e * (ww / 4 + 0.01), wy, ww / 2 + 0.02, wh + 0.04, 0.09, shut);
          else for (const e of [-1, 1]) { put(sd, s + e * (ww / 2 + 0.22), wy, 0.4, wh, 0.05, shut); if (!lowDetail) for (let k = 0; k < 6; k++) put(sd, s + e * (ww / 2 + 0.22), wy - wh / 2 + 0.15 + k * (wh - 0.3) / 5, 0.34, 0.025, 0.065, col(hs.shutters, -0.08)); }
        }
      }
      if (lowDetail) continue;
      // flowers on a sill, washing on a line, an air-conditioner box
      if (flowers > 0 && kind !== 'mezz' && kind !== 'grid' && r < 0.45) {
        flowers--;
        const yb = wy - wh / 2;
        put(sd, s, yb - 0.02, ww + 0.1, 0.2, 0.22, '#a5512f', false, 0.06);
        put(sd, s, yb + 0.12, ww, 0.14, 0.2, '#4f7a3a', false, 0.07);
        for (let b = 0; b < 4; b++) put(sd, s - ww / 2 + 0.12 + b * (ww - 0.24) / 3, yb + 0.2, 0.11, 0.09, 0.11, ['#d8323a', '#f2c84a', '#ffffff', '#e05a8a', '#9a5ad8'][(b + hs.id) % 5], false, 0.12);
      } else if (laundry > 0 && r > 0.5 && kind !== 'grid') {
        laundry--;
        const yl = wy + wh / 2 - 0.05, lw = Math.min(2.2, sp + 0.4);
        for (const e of [-1, 1]) put(sd, s + e * lw / 2, yl, 0.03, 0.03, 0.4, IRON);
        put(sd, s, yl, lw, 0.012, 0.012, '#dddddd', false, 0.36);
        for (let k = 0; k < 4; k++) put(sd, s - lw / 2 + 0.3 + k * (lw - 0.6) / 3, yl - 0.25, 0.32, 0.45, 0.015, ['#f2f2ee', '#7a9acb', '#d8a0a0', '#e9e0b0', '#8ab08a'][(k + hs.id) % 5], false, 0.36);
      } else if (ac > 0 && r > 0.55 && kind !== 'mezz') {
        ac--;
        put(sd, s + (ww / 2 + 0.75) * (r > 0.8 ? 1 : -1), wy - wh / 2 + 0.25, 0.7, 0.5, 0.26, '#e8e6e0');
        put(sd, s + (ww / 2 + 0.75) * (r > 0.8 ? 1 : -1), wy - wh / 2 + 0.25, 0.4, 0.4, 0.01, '#9a9a96', false, 0.26);
      }
    }
  }

  // ---------- a shrine or a street name on a corner ----------
  if (!lowDetail && front) {
    if ((S === 'rustic' || S === 'townhouse') && R(11) < 0.5 && len >= 4) {
      // a little shrine in an arched niche
      const s = R(12) < 0.5 ? 0.9 : len - 0.9, y = Math.min(fH + 0.3, 3.4);
      if (free(s, 0.7, y - 0.5, y + 0.6)) {
        put(sd, s, y, 0.56, 0.7, 0.04, stoneTrim); C.arch(sd, s, y + 0.35, 0.28, 0.04, stoneTrim);
        put(sd, s, y, 0.42, 0.6, 0.05, '#3a5a8a'); C.arch(sd, s, y + 0.3, 0.21, 0.05, '#3a5a8a');
        put(sd, s, y - 0.05, 0.12, 0.36, 0.08, '#efe8da');
        put(sd, s, y - 0.37, 0.6, 0.06, 0.16, stoneTrim);
        put(sd, s - 0.18, y - 0.28, 0.08, 0.12, 0.1, '#c84a3a'); put(sd, s + 0.18, y - 0.28, 0.08, 0.12, 0.1, '#f2c84a');
      }
    }
  }
  if (!lowDetail && (S === 'palazzo' || S === 'loggia') && len >= 3) {
    // a marble street-name plate near one corner
    const s = R(13) < 0.5 ? 0.75 : len - 0.75;
    if (free(s, 0.7, 2.6, 3.0)) { put(sd, s, 2.8, 0.62, 0.3, 0.02, '#f2efe8'); put(sd, s, 2.8, 0.5, 0.05, 0.025, '#3a3a3a'); }
  }
}

// a lamp by a door, of a kind that suits the building
export function doorLamp(C, sd, ls, S) {
  const { put, lowDetail, night } = C;
  if (lowDetail || C.lamps.length >= 22 || ls < 0.3 || ls > sd.len - 0.3) return;
  const lc = night ? '#ffe3a0' : '#efe2bc';
  const [ux, uz] = sd.dir, [nx, nz] = sd.n;
  let out = 0.4, y = 2.65;
  if (S === 'townhouse') {
    // a gooseneck arm with an enamel shade
    put(sd, ls, 3.1, 0.035, 0.035, 0.5, IRON);
    put(sd, ls, 2.98, 0.035, 0.24, 0.035, IRON, false, 0.48);
    C.half.add(sd.x + ux * ls + nx * 0.5, 2.82, sd.z + uz * ls + nz * 0.5, 0.17, 0.12, 0.34, '#2f4a3a', nx ? Math.PI / 2 : 0, 0, Math.PI);
    put(sd, ls, 2.82, 0.1, 0.06, 0.1, lc, true, 0.45); out = 0.5; y = 2.75;
  } else if (S === 'rustic' || S === 'workshop') {
    // a bulb in a wire cage on a short bracket
    put(sd, ls, 2.6, 0.14, 0.2, 0.06, '#3a3a3a');
    put(sd, ls, 2.55, 0.12, 0.16, 0.12, lc, true, 0.06);
    for (const yy of [2.47, 2.55, 2.63]) put(sd, ls, yy, 0.15, 0.015, 0.15, IRON, false, 0.045);
    out = 0.15; y = 2.55;
  } else {
    // an iron lantern on a bracket
    put(sd, ls, 3.02, 0.04, 0.04, 0.46, IRON);
    put(sd, ls, 2.95, 0.03, 0.12, 0.03, IRON, false, 0.39);
    put(sd, ls, 2.86, 0.27, 0.06, 0.27, IRON, false, 0.27);
    put(sd, ls, 2.69, 0.18, 0.28, 0.18, lc, true, 0.315);
    put(sd, ls, 2.53, 0.21, 0.05, 0.21, IRON, false, 0.3);
  }
  C.lamps.push([sd.x + ux * ls + nx * out, y, sd.z + uz * ls + nz * out]);
}
