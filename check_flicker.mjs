// Two pieces of a map drawn in exactly the same place flicker: every picture the graphics chip picks another one of the two.
// `node check_flicker.mjs` (~2 s, no graphics) goes over every wall, floor and roof of every 2v2, deathmatch and drone-only
// map as it is drawn (meshSpans in mapview.js) and looks for two faces that lie on top of each other, and for holes: wherever
// something solid ends there has to be a face.
import { register } from 'node:module';
const lib = new URL('./three.module.js', import.meta.url).href;
register('data:text/javascript,' + encodeURIComponent(`export async function resolve(s, c, n) { return s === 'three' ? { url: ${JSON.stringify(lib)}, shortCircuit: true } : n(s, c); }`));
const { World } = await import('./world.js'), { MAPS, resolveMap } = await import('./maps.js'), { meshSpans, THEMES } = await import('./mapview.js');

let bad = 0;
const ok = (c, text) => { if (!c) bad++; console.log(`${c ? ' ok ' : 'FAIL'} ${text}`); };

const cm = (v) => Math.round(v * 100 + 0.001);      // (0.825 comes back from a mesh as 0.82499999)
// every face: which way it looks, how far out it lies, and the rectangle it covers there
function faces(world, theme, fx) {
  const list = [];
  for (const [m, geo] of meshSpans(world, theme, fx)) {
    const p = geo.attributes.position.array, n = geo.attributes.normal.array;
    for (let i = 0; i < p.length; i += 18) {      // (two triangles a face)
      const axis = Math.abs(n[i]) > 0.5 ? 0 : Math.abs(n[i + 1]) > 0.5 ? 1 : 2, [u, v] = [[2, 1], [0, 2], [0, 1]][axis], us = [], vs = [];
      for (let k = 0; k < 18; k += 3) { us.push(p[i + k + u]); vs.push(p[i + k + v]); }
      list.push({ m, side: `${axis}${Math.sign(n[i + axis])}`, at: p[i + axis], u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) });
    }
  }
  return list;
}
function onTop(list) {
  const by = new Map(), found = new Map();
  for (const f of list) {
    const k = `${f.side}|${cm(f.at)}|${cm(f.u0)}`, q = by.get(k);
    if (!q) { by.set(k, [f]); continue; }
    for (const o of q) if (Math.min(f.v1, o.v1) - Math.max(f.v0, o.v0) > 0.004) { const w = [f.m, o.m].sort().join(' and '); found.set(w, (found.get(w) || 0) + 1); }
    q.push(f);
  }
  return found;
}
// every place where a cell is solid and the one beside it, over it or under it isn't: is there a face?
function holes(world, list) {
  const by = new Map(), key = (side, at, u) => `${side}|${cm(at)}|${cm(u)}`;
  for (const f of list) for (let u = f.u0; u < f.u1 - 0.01; u += 0.5) { const k = key(f.side, f.at, u); if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  const has = (side, at, u, v) => (by.get(key(side, at, u)) || []).some(f => f.v0 < v + 0.001 && f.v1 > v - 0.001), H = 0.5;      // (also right on the seam between two of them)
  const at = (ix, iz) => (ix < 0 || iz < 0 || ix >= world.w || iz >= world.h ? null : world.cellSpans(ix, iz).filter(s => s.prop < 0 && s.m[0] !== '_')), full = (list, y) => list.some(s => s.y0 < y && s.y1 > y);
  let n = 0, tried = 0;
  for (let iz = 0; iz < world.h; iz++) for (let ix = 0; ix < world.w; ix++) {
    const own = at(ix, iz), x = ix * H, z = iz * H; if (!own.length) continue;
    for (const y of new Set(own.flatMap(s => [s.y0, s.y1]))) {
      if (y > 0.01 && full(own, y - 0.002) !== full(own, y + 0.002)) { tried++; if (!has(full(own, y - 0.002) ? '11' : '1-1', y, x, z + 0.25)) n++; }
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const next = at(ix + dx, iz + dz); if (!next) continue;
      const ys = [...new Set([...own, ...next].flatMap(s => [s.y0, s.y1]))].sort((a, b) => a - b);
      for (let i = 1; i < ys.length; i++) {
        const y = (ys[i] + ys[i - 1]) / 2; if (ys[i] - ys[i - 1] < 0.01 || !full(own, y) || full(next, y)) continue;
        tried++; if (!(dx ? has(`0${dx}`, x + (dx > 0 ? H : 0), z, y) : has(`2${dz}`, z + (dz > 0 ? H : 0), x, y))) n++;
      }
    }
  }
  return { n, tried };
}

{ const f = { m: 'a', side: '01', at: 1, u0: 0, u1: 0.5, v0: 0, v1: 1 }; ok(onTop([f, { ...f, m: 'b', v0: 0.5, v1: 2 }]).size === 1 && !onTop([f, { ...f, v0: 1, v1: 2 }]).size, 'two faces in the same place are found, two side by side are not'); }
for (const id of Object.keys(MAPS)) {
  if (id === 'backroomsdm') continue;      // (drawn by brview.js)
  for (const size of MAPS[id].mode === 'dm' ? ['small', 'large'] : [undefined]) {
    const world = new World(resolveMap(id, size)), theme = THEMES[world.def.theme];
    for (const fx of [true, false]) {
      const list = faces(world, theme, fx), two = onTop(list), hole = holes(world, list);
      ok(list.length > 500 && !two.size, `${id}${size ? ` (${size})` : ''}, ${fx ? 'detailed' : 'plain'} look: ${two.size ? [...two].map(([w, n]) => `${w} in the same place, ${n} times`).join('; ') : `none of ${list.length} faces lies on another`}`);
      ok(hole.tried > 500 && !hole.n, `   and there are no holes (${hole.n} of ${hole.tried} places)`);
    }
  }
}
console.log(bad ? `${bad} FAILED` : 'nothing flickers: all checks passed');
process.exit(bad ? 1 : 0);
