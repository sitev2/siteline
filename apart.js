// Two boxes that go into each other and end on exactly the same plane fight for every pixel of it: the picture flickers between
// the two as you move (a parapet standing in the edge of its floor, a roof laid over a wall). keepApart(boxes) takes boxes
// { a: [x, y, z], b: [x, y, z] } (lowest and highest corner) and returns a Map: box → { a, b } with those sides moved by `by` metres.
// The smaller box gives way; where three meet, the smallest gives way twice, so that no two of them end level. It draws back,
// except where that would open a crack: at its foot, and where a third box stands against that side, it grows instead.
// For drawing only: what one bumps into stays as it is.
export function keepApart(boxes, by = 0.015) {
  const out = new Map(), E = 0.001, list = boxes.slice().sort((p, q) => p.a[0] - q.a[0]);
  const vol = (o) => (o.b[0] - o.a[0]) * (o.b[1] - o.a[1]) * (o.b[2] - o.a[2]), at = (o) => out.get(o) || o;
  const bigger = new Map(), against = new Map(), put = (m, w, o) => { if (m.has(w)) m.get(w).push(o); else m.set(w, [o]); };
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length && list[j].a[0] < list[i].b[0] + E; j++) {
    const p = list[i], q = list[j];
    let into = 0, touch = 0;      // (on how many of the three axes they overlap, or just meet)
    for (let k = 0; k < 3; k++) { const d = Math.min(p.b[k], q.b[k]) - Math.max(p.a[k], q.a[k]); if (d > E) into++; else if (d > -E) touch++; }
    if (into === 3) { const small = vol(p) < vol(q); put(bigger, small ? p : q, small ? q : p); } else if (into === 2 && touch) { put(against, p, q); put(against, q, p); }
  }
  for (const w of [...bigger.keys()].sort((p, q) => vol(q) - vol(p))) for (let k = 0; k < 3; k++) for (const e of ['a', 'b']) {
    const over = bigger.get(w), level = (v) => over.some(o => Math.abs(at(o)[e][k] - v) < E);
    if (!level(w[e][k])) continue;
    const grow = (k === 1 && e === 'a') || (against.get(w) || []).some(t => Math.abs(t[e === 'a' ? 'b' : 'a'][k] - w[e][k]) < E), step = (e === 'a') === grow ? -by : by;
    const c = out.get(w) || { a: w.a.slice(), b: w.b.slice() };
    for (let n = 0; n < 4 && level(c[e][k]); n++) c[e][k] += step;
    out.set(w, c);
  }
  return out;
}
