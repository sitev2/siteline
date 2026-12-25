// Finds flickering walls: two surfaces that lie in exactly the same plane fight for every pixel, and the picture jumps between them as
// you move. Helper of check_page.mjs (`node check_page.mjs flicker1 flicker2 flicker3 flicker4`); `flickerScan` runs in the page.
//  1. every pair of triangles in one plane, facing the same way, that overlap and don't look the same;
//  2. each kind of pair is looked at from a few steps away, from a spot in the open with nothing in between, where a player or a drone
//     can be (not from inside a wall or a roof: from there "everything" flickers and nobody ever sees it);
//  3. drawn three times, the near plane moved a hair each time: what fights for the same depth changes, everything else stays.
// → [{ px (of 640 × 360), at, from, what }]
export async function flickerScan({ enough = 250 } = {}) {
  const T3 = await import('three'), G = window.__app.game, W = 640, H = 360, R = G.renderer, V = () => new T3.Vector3();
  const TOL = 0.0012, AREA = 0.004, MOST = 700000;
  // ---- 1. the triangles, by plane ----
  const all = [], planes = new Map(), v = [V(), V(), V()], e1 = V(), e2 = V(), n = V(), M = new T3.Matrix4(), I4 = new T3.Matrix4();
  G.scene.updateMatrixWorld(true);
  G.scene.traverseVisible(o => {
    const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!o.isMesh || g.isInstancedBufferGeometry || !g.attributes.position) return;
    if (mats.some(m => m.depthTest === false || m.visible === false || m.colorWrite === false || m.blending === T3.AdditiveBlending)) return;
    const p = g.attributes.position, ix = g.index, N = ix ? ix.count : p.count, copies = o.isInstancedMesh ? o.count : 1;
    if (all.length + N / 3 * copies > MOST) return;
    const groups = g.groups.length && Array.isArray(o.material) ? g.groups : [{ start: 0, count: N, materialIndex: 0 }];
    for (let k = 0; k < copies; k++) {
      M.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(k, I4); M.multiply(I4); }
      const flip = M.determinant() < 0;
      for (const q of groups) for (let i = q.start, end = Math.min(N, q.start + q.count); i + 2 < end; i += 3) {
        const m = mats[q.materialIndex] || mats[0], I = [i, i + 1, i + 2].map(j => ix ? ix.getX(j) : j);
        for (let j = 0; j < 3; j++) v[j].fromBufferAttribute(p, I[j]).applyMatrix4(M);
        n.crossVectors(e1.subVectors(v[1], v[0]), e2.subVectors(v[2], v[0])); const A = n.length() / 2;
        if (A < 0.0008) continue;
        n.divideScalar(flip ? -A * 2 : A * 2);
        const t = { id: all.length, o, m, I, w: v.map(q => q.toArray()), n: n.toArray(), d: n.dot(v[0]) }; all.push(t);
        t.lo = [0, 1, 2].map(a => Math.min(t.w[0][a], t.w[1][a], t.w[2][a])); t.hi = [0, 1, 2].map(a => Math.max(t.w[0][a], t.w[1][a], t.w[2][a]));
        const c = t.d / 0.01, f = Math.floor(c), way = t.n.map(q => Math.round(q * 100)).join();
        for (const s of c - f < 0.15 ? [f, f - 1] : c - f > 0.85 ? [f, f + 1] : [f]) { const key = way + ',' + s; if (planes.has(key)) planes.get(key).push(t); else planes.set(key, [t]); }
      }
    }
  });
  // ---- the pairs that overlap ----
  const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const cut = (P, a, b) => P.flatMap((p, i) => { const q = P[(i + 1) % P.length], s = side(a, b, p), t = side(a, b, q), out = s >= 0 ? [p] : []; if (s * t < 0) out.push([0, 1].map(k => p[k] + (q[k] - p[k]) * s / (s - t))); return out; });
  const area = (P) => P.reduce((s, a, i) => { const b = P[(i + 1) % P.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2;
  const looks = (t, p) => {      // (its painted colour and its place in the texture at a point)
    const [a, b, c] = t.f, D = side(a, b, c) || 1e-9, w1 = side(a, p, c) / D, w2 = side(a, b, p) / D, k = [1 - w1 - w2, w1, w2], { color, uv } = t.o.geometry.attributes, r = [];
    const add = (at, get) => r.push(k.reduce((s, q, i) => s + q * at[get](t.I[i]), 0));
    if (color && t.m.vertexColors) for (const g of ['getX', 'getY', 'getZ']) add(color, g);
    if (uv && t.m.map) for (const g of ['getX', 'getY']) add(uv, g);
    return r;
  };
  const kinds = new Map(), done = new Set(), name = (t) => { const p = []; for (let q = t.o; q.parent; q = q.parent) p.unshift(q.name || q.type[0] + q.parent.children.indexOf(q)); return `${p.join('/')} #${t.m.color ? t.m.color.getHexString() : '?'}`; };
  for (const L of planes.values()) {
    if (L.length < 2) continue;
    const N = L[0].n.map(Math.abs), ax = N[0] > N[1] && N[0] > N[2] ? 0 : N[1] > N[2] ? 1 : 2, u = (ax + 1) % 3, w = (ax + 2) % 3;
    for (const t of L) { t.f = t.w.map(q => [q[u], q[w]]); if (area(t.f) < 0) { t.f.reverse(); t.w = t.w.slice().reverse(); t.I = t.I.slice().reverse(); } }
    L.sort((a, b) => a.lo[u] - b.lo[u]);
    for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length && L[j].lo[u] < L[i].hi[u] - 1e-3; j++) {
      const a = L[i], b = L[j];
      if (b.lo[w] >= a.hi[w] - 1e-3 || b.hi[w] <= a.lo[w] + 1e-3 || Math.abs(a.d - b.d) > TOL) continue;
      if (a.m.polygonOffset !== b.m.polygonOffset || (a.m.polygonOffset && a.m.polygonOffsetFactor !== b.m.polygonOffsetFactor)) continue;
      if (a.n[0] * b.n[0] + a.n[1] * b.n[1] + a.n[2] * b.n[2] < 0.9999) continue;
      const key = Math.min(a.id, b.id) + ':' + Math.max(a.id, b.id); if (done.has(key)) continue; done.add(key);
      let P = a.f; for (let q = 0; q < 3 && P.length; q++) P = cut(P, b.f[q], b.f[(q + 1) % 3]);
      const A = P.length < 3 ? 0 : area(P); if (A < AREA) continue;
      const c = [0, 1].map(k => P.reduce((s, q) => s + q[k], 0) / P.length);
      if (a.m === b.m) { const x = looks(a, c), y = looks(b, c); if (!x.some((q, k) => Math.abs(q - y[k]) > 0.02)) continue; }
      const X = []; X[u] = c[0]; X[w] = c[1]; X[ax] = (a.d - a.n[u] * c[0] - a.n[w] * c[1]) / a.n[ax];
      const what = [name(a), name(b)].sort().join(' and '), k = what + a.n.map(q => q.toFixed(1)), F = kinds.get(k) || { what, area: 0, at: [] };
      F.area += A; F.at.push([A, X, a.n]); kinds.set(k, F);
    }
  }
  // ---- 2. where can one look from? ----
  const hit = (t, from, d) => {      // (how far along d the triangle is met, or 0)
    const dn = d[0] * t.n[0] + d[1] * t.n[1] + d[2] * t.n[2]; if (Math.abs(dn) < 1e-6) return 0;
    const s = (t.d - from[0] * t.n[0] - from[1] * t.n[1] - from[2] * t.n[2]) / dn; if (s < 0.001) return 0;
    const p = from.map((q, k) => q + d[k] * s); let sign = 0;
    for (let i = 0; i < 3; i++) {
      const a = t.w[i], b = t.w[(i + 1) % 3], e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], f = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
      const q = (e[1] * f[2] - e[2] * f[1]) * t.n[0] + (e[2] * f[0] - e[0] * f[2]) * t.n[1] + (e[0] * f[1] - e[1] * f[0]) * t.n[2];
      if (Math.abs(q) > 1e-9) { if (!sign) sign = Math.sign(q); else if (Math.sign(q) !== sign) return 0; }
    }
    return s;
  };
  const inBox = (t, a, b) => { for (let k = 0; k < 3; k++) if (t.lo[k] > b[k] || t.hi[k] < a[k]) return false; return true; };
  const ways = []; for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) if (x || y || z) { const l = Math.hypot(x, y, z); ways.push([(x + 0.013) / l, (y + 0.017) / l, (z - 0.011) / l]); }
  const clear = (c, X, N) => {
    const L = Math.hypot(X[0] - c[0], X[1] - c[1], X[2] - c[2]), d = X.map((q, k) => (q - c[k]) / L), a = X.map((q, k) => Math.min(q, c[k]) - 0.02), b = X.map((q, k) => Math.max(q, c[k]) + 0.02);
    for (const t of all) {
      if (!inBox(t, a, b)) continue;
      const back = t.n[0] * N[0] + t.n[1] * N[1] + t.n[2] * N[2] < -0.99 && t.m.side !== T3.DoubleSide;      // (a wall pressed against it covers it too)
      if (t.m.transparent && !back) continue;
      const s = hit(t, c, d); if (s && s < L + (back ? 0.012 : -0.02)) return false;
    }
    return true;
  };
  const inside = (c) => {      // (in something closed: most ways one sees the backs of its walls)
    const near = all.filter(t => !t.m.transparent && inBox(t, c.map(q => q - 14), c.map(q => q + 14))); let backs = 0;
    for (const d of ways) { let best = 14, back = false; for (const t of near) { const s = hit(t, c, d); if (s && s < best) { best = s; back = d[0] * t.n[0] + d[1] * t.n[1] + d[2] * t.n[2] > 0; } } if (back) backs++; }
    return backs >= 7;
  };
  const w = G.world, col = G.col, found = [];
  const open = ([x, y, z]) => {
    if (w && w.cellSpans) return x > 0 && z > 0 && x < w.width && z < w.depth && !w.cellSpans(Math.floor(x / 0.5), Math.floor(z / 0.5)).some(s => s.y0 < y && s.y1 > y && s.m !== '_ceiling');
    if (G.md) return x > 0 && z > 0 && x < G.md.size[0] && z < G.md.size[1] && G.md.col.free(x, y, z, 0.05, 0);
    if (G.map && G.map.W) return x > 0 && z > 0 && x < G.map.W && z < G.map.D && y > 0.2 && y < 9;                  // (Blend In)
    if (G.course && col) { const L = []; col.query(x, z, x, z, L); return z > -9 && z < 4.2 && !L.some(b => b.mat !== null && b.x0 < x && b.x1 > x && b.y0 < y && b.y1 > y && b.z0 < z && b.z1 > z); }      // (Deathrun)
    return y > 0;
  };
  // ---- 3. looked at ----
  const rt = new T3.WebGLRenderTarget(W, H, { colorSpace: T3.SRGBColorSpace }), buf = [0, 1, 2].map(() => new Uint8Array(W * H * 4)), live = R.shadowMap.autoUpdate;
  const changes = (c, X) => {
    const cam = new T3.PerspectiveCamera(40, W / H, 0.05, 500), near = G.camera.near;
    cam.position.fromArray(c); cam.lookAt(...X); cam.updateMatrixWorld();
    [1, 1.0137, 1.0291].forEach((k, i) => { cam.near = near * k; cam.updateProjectionMatrix(); R.setRenderTarget(rt); R.clear(); R.render(G.scene, cam); R.readRenderTargetPixels(rt, 0, 0, W, H, buf[i]); });
    let px = 0; const [a, b, d] = buf, off = (i, q) => Math.abs(a[i] - q[i]) + Math.abs(a[i + 1] - q[i + 1]) + Math.abs(a[i + 2] - q[i + 2]);
    for (let i = 0; i < a.length; i += 4) if (off(i, b) > 30 || off(i, d) > 30) px++;
    return px;
  };
  R.shadowMap.autoUpdate = false;
  for (const F of [...kinds.values()].sort((a, b) => b.area - a.area).slice(0, 60)) {
    look: for (const [, X, N] of F.at.sort((a, b) => b[0] - a[0]).slice(0, 5)) for (const [far, beside] of [[2.2, 0.7], [1.2, -0.5], [0.5, 0.15], [4, 1.5]]) {
      const up = Math.abs(N[1]) > 0.9, L = Math.hypot(N[0], N[2]) || 1, s = up ? [1, 0, 0] : [N[2] / L, 0, -N[0] / L], c = X.map((q, k) => q + N[k] * far + s[k] * beside);
      if (Math.abs(N[1]) < 0.5) c[1] += 0.3;
      if (!open(c) || all.some(t => inBox(t, c.map(q => q - 0.1), c.map(q => q + 0.1))) || !clear(c, X, N) || inside(c)) continue;
      const px = changes(c, X);
      if (px >= enough) { found.push({ px, at: X.map(q => +q.toFixed(2)), from: c.map(q => +q.toFixed(2)), what: F.what }); break look; }
    }
  }
  R.setRenderTarget(null); R.shadowMap.autoUpdate = live; rt.dispose();
  return { triangles: all.length, pairs: kinds.size, found };
}
