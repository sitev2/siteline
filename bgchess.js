// Board Games: the chess board on the screen (three.js). Our own piece shapes (lathe and extrude, two sets: Classic and
// Modern), the captured pieces on a tray beside the board, the marks (selected, legal moves, last move, check), taps
// (tap a piece, then where it goes; a promotion asks which piece unless "auto-queen" is on) and the animations.
// The host decides everything (bghost.js / chessrules.js): this only draws its state and sends { m: 'e2e4' } intents.
import * as THREE from 'three';
import { makeBoard8, Marks, BOARD_TOP, sqX, sqZ, cellAt, mergeGeo, mat4, lathe } from './bgview.js';
import { movesFrom, sqName } from './chessrules.js';

const BASE = [[0, 0], [0.36, 0], [0.385, 0.035], [0.37, 0.09], [0.31, 0.12], [0.3, 0.155], [0.25, 0.18]];
// the Classic set's outlines (radius, height), bottom to top
const PROFILE = {
  P: [...BASE, [0.17, 0.22], [0.12, 0.42], [0.19, 0.45], [0.2, 0.47], [0.12, 0.5], [0.15, 0.54], [0.175, 0.61], [0.155, 0.69], [0.09, 0.745], [0, 0.76]],
  R: [...BASE, [0.24, 0.22], [0.2, 0.68], [0.27, 0.72], [0.28, 0.75], [0.25, 0.77], [0.25, 0.88], [0.2, 0.88], [0.2, 0.84], [0, 0.84]],
  B: [...BASE, [0.17, 0.22], [0.12, 0.64], [0.2, 0.67], [0.21, 0.69], [0.13, 0.72], [0.16, 0.78], [0.175, 0.87], [0.15, 0.96], [0.1, 1.02], [0.05, 1.05], [0.065, 1.08], [0.05, 1.11], [0, 1.12]],
  Q: [...BASE, [0.2, 0.22], [0.13, 0.76], [0.22, 0.8], [0.23, 0.82], [0.15, 0.86], [0.17, 0.93], [0.23, 1.06], [0.2, 1.08], [0.13, 1.08], [0.1, 1.11], [0.06, 1.15], [0, 1.16]],
  K: [...BASE, [0.21, 0.22], [0.14, 0.84], [0.23, 0.88], [0.24, 0.9], [0.16, 0.94], [0.18, 1.0], [0.22, 1.12], [0.18, 1.15], [0, 1.15]],
  N: [...BASE, [0.24, 0.22], [0.22, 0.3], [0, 0.3]],
};
function knightHead(detail) {
  const s = new THREE.Shape();
  // a horse's head and neck in profile, facing +x (our own outline)
  const pts = [[-0.2, 0.26], [0.18, 0.26], [0.15, 0.48], [0.24, 0.62], [0.33, 0.74], [0.35, 0.82], [0.3, 0.87], [0.17, 0.88], [0.13, 0.98], [0.07, 1.04], [0.03, 0.95], [-0.05, 0.97], [-0.14, 0.92], [-0.22, 0.78], [-0.25, 0.6], [-0.24, 0.42]];
  s.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts.slice(1)) s.lineTo(x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.035, bevelSize: 0.03, bevelSegments: detail ? 3 : 1, curveSegments: 4 });
  g.translate(0, 0, -0.1);
  g.applyMatrix4(mat4(0, 0, 0, 0, Math.PI / 2));     // forward (+x) → −z: the knight faces the other side
  return g;
}
function classicSet(detail) {
  const seg = detail ? 28 : 12, out = {};
  for (const k of 'PRBQK') {
    const parts = [[lathe(PROFILE[k], seg)]];
    if (k === 'R') for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; parts.push([new THREE.BoxGeometry(0.12, 0.1, 0.07), mat4(Math.cos(a) * 0.225, 0.93, Math.sin(a) * 0.225, 0, -a)]); }
    if (k === 'Q') for (let i = 0; i < 9; i++) { const a = i / 9 * Math.PI * 2; parts.push([new THREE.SphereGeometry(0.035, 8, 6), mat4(Math.cos(a) * 0.2, 1.09, Math.sin(a) * 0.2)]); }
    if (k === 'Q') parts.push([new THREE.SphereGeometry(0.06, 12, 8), mat4(0, 1.19, 0)]);
    if (k === 'K') { parts.push([new THREE.BoxGeometry(0.06, 0.26, 0.06), mat4(0, 1.27, 0)]); parts.push([new THREE.BoxGeometry(0.2, 0.06, 0.06), mat4(0, 1.3, 0)]); }
    out[k] = mergeGeo(parts);
  }
  out.N = mergeGeo([[lathe(PROFILE.N, seg)], [knightHead(detail)]]);
  return out;
}
// the Modern set: plain geometric shapes
function modernSet(detail) {
  const seg = detail ? 24 : 10, cyl = (r, h, y, r2 = r) => [new THREE.CylinderGeometry(r2, r, h, seg), mat4(0, y + h / 2, 0)];
  const base = cyl(0.33, 0.12, 0);
  return {
    P: mergeGeo([base, cyl(0.18, 0.34, 0.12, 0.13), [new THREE.SphereGeometry(0.17, seg, seg / 2), mat4(0, 0.6, 0)]]),
    R: mergeGeo([base, cyl(0.25, 0.62, 0.12, 0.23), cyl(0.28, 0.14, 0.74)]),
    N: mergeGeo([base, cyl(0.24, 0.3, 0.12, 0.2), [new THREE.BoxGeometry(0.22, 0.52, 0.34), mat4(0, 0.66, -0.06, -0.45)], [new THREE.BoxGeometry(0.2, 0.18, 0.38), mat4(0, 0.86, -0.18, 0.15)]]),
    B: mergeGeo([base, cyl(0.2, 0.5, 0.12, 0.13), [new THREE.ConeGeometry(0.17, 0.42, seg), mat4(0, 0.83, 0)], [new THREE.SphereGeometry(0.06, 10, 6), mat4(0, 1.07, 0)]]),
    Q: mergeGeo([base, cyl(0.24, 0.68, 0.12, 0.15), [new THREE.OctahedronGeometry(0.22), mat4(0, 0.98, 0, 0, Math.PI / 4)]]),
    K: mergeGeo([base, cyl(0.25, 0.78, 0.12, 0.16), cyl(0.2, 0.1, 0.9), [new THREE.BoxGeometry(0.07, 0.3, 0.07), mat4(0, 1.15, 0)], [new THREE.BoxGeometry(0.24, 0.07, 0.07), mat4(0, 1.18, 0)]]),
  };
}

export class ChessView {
  constructor(game) {
    this.g = game;
    const set = game.bgs.pieces === 'modern' ? modernSet : classicSet;
    this.geo = set(game.gfx.modelDetail !== 'low');
    this.mats = {
      w: new THREE.MeshStandardMaterial({ color: 0xefe4ca, roughness: 0.38, metalness: 0.02 }),
      b: new THREE.MeshStandardMaterial({ color: 0x2a2420, roughness: 0.32, metalness: 0.06 }),
    };
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.board = makeBoard8(game.bgs.board);
    this.root.add(this.board);
    this.marks = new Marks(this.root);
    this.pieces = new Map();      // square → mesh
    this.tray = { w: [], b: [] }; // the pieces each side has lost
    this.sel = -1; this.hover = -1; this.cursor = -1;
    this.targets = [];
    this.st = null;
  }
  // the camera: your side of the board facing you
  camDefault(seat) { return { x: 0, y: 0.4, z: 0, yaw: seat === 1 ? Math.PI : 0, pitch: 0.95, dist: 13 }; }
  get v() { return this.st && this.st.v; }
  myTurn() { const s = this.st; return !!s && s.ph === 'play' && !s.result && s.me >= 0 && (s.v.turn === 'w' ? 0 : 1) === s.me; }
  mySide() { return this.st && this.st.me === 1 ? 'b' : 'w'; }
  isMine(c) { return c && c !== '.' && ((c === c.toUpperCase()) === (this.mySide() === 'w')); }

  makePiece(letter) {
    const white = letter === letter.toUpperCase();
    const m = new THREE.Mesh(this.geo[letter.toUpperCase()], white ? this.mats.w : this.mats.b);
    m.castShadow = true; m.receiveShadow = true;
    m.rotation.y = white ? 0 : Math.PI;
    m.userData.p = letter;
    this.root.add(m);
    return m;
  }
  setLetter(m, letter) {
    const white = letter === letter.toUpperCase();
    m.geometry = this.geo[letter.toUpperCase()]; m.material = white ? this.mats.w : this.mats.b;
    m.rotation.set(0, white ? 0 : Math.PI, 0);
    m.userData.p = letter;
  }
  at(s) { return new THREE.Vector3(sqX(s), BOARD_TOP, sqZ(s)); }
  // where the side's n-th lost piece lies: white's on seat 0's right, black's on seat 1's right
  trayAt(side, n) {
    const col = Math.floor(n / 8), row = n % 8;
    return side === 'w' ? new THREE.Vector3(5.3 + col * 0.75, 0.02 + 0.22, 3.5 - row * 0.9) : new THREE.Vector3(-5.3 - col * 0.75, 0.02 + 0.22, -3.5 + row * 0.9);
  }
  toTray(m, side, animate) {
    const n = this.tray[side].length;
    this.tray[side].push(m);
    const to = this.trayAt(side, n);
    if (animate) this.g.anims.tumble(m, to);
    else { m.position.copy(to); m.rotation.set(0, m.rotation.y, Math.PI / 2); }
  }

  setState(st, fx = []) {
    const first = !this.st;
    this.g.anims.finish();
    this.st = st;
    const v = st.v, b = v.b;
    const ev = fx.find(e => e.k === 'move');
    if (ev && !first && this.pieces.has(ev.from)) {
      const mover = this.pieces.get(ev.from), white = mover.userData.p === mover.userData.p.toUpperCase();
      this.pieces.delete(ev.from);
      const capSq = ev.ep ? ev.to + (white ? -8 : 8) : ev.to;
      if (ev.cap && this.pieces.has(capSq)) { const c = this.pieces.get(capSq); this.pieces.delete(capSq); this.toTray(c, white ? 'b' : 'w', true); }
      this.pieces.set(ev.to, mover);
      const promo = ev.promo ? (white ? ev.promo.toUpperCase() : ev.promo) : null;
      if (promo) mover.userData.p = promo;
      this.g.anims.arc(mover, this.at(ev.to), 0.36, 0.9, () => { if (promo) this.setLetter(mover, promo); });
      if (ev.castle) {
        const rf = ev.to > ev.from ? ev.from + 3 : ev.from - 4, rt = ev.to > ev.from ? ev.from + 1 : ev.from - 1;
        const rook = this.pieces.get(rf);
        if (rook) { this.pieces.delete(rf); this.pieces.set(rt, rook); this.g.anims.arc(rook, this.at(rt), 0.42, 1.2); }
      }
      this.sel = -1; this.targets = [];
    }
    // whatever is still different (a missed message, a new game): put it right at once
    for (let s = 0; s < 64; s++) {
      const want = b[s], have = this.pieces.get(s);
      if (want === '.') { if (have) { this.root.remove(have); this.pieces.delete(s); } continue; }
      if (!have) { const m = this.makePiece(want); m.position.copy(this.at(s)); this.pieces.set(s, m); }
      else if (have.userData.p !== want) this.setLetter(have, want);
      if (!this.g.anims.list.length) this.pieces.get(s).position.copy(this.at(s));
    }
    for (const side of ['w', 'b']) {
      const want = v.caps[side] || '';
      const list = this.tray[side];
      while (list.length > want.length) this.root.remove(list.pop());
      for (let i = 0; i < list.length; i++) if (list[i].userData.p !== want[i]) this.setLetter(list[i], want[i]);
      while (list.length < want.length) { const m = this.makePiece(want[list.length]); this.toTray(m, side, false); }
    }
    if (this.sel >= 0 && (!this.myTurn() || !this.isMine(b[this.sel]))) { this.sel = -1; this.targets = []; }
    this.drawMarks();
  }
  drawMarks() {
    const v = this.v;
    if (!v) return;
    const out = [];
    if (v.last) for (const s of v.last) out.push({ x: sqX(s), z: sqZ(s), kind: 'last' });
    if (v.check && !(this.st.result && this.st.result.reason !== 'checkmate')) {
      const k = v.b.indexOf(v.turn === 'w' ? 'K' : 'k');
      if (k >= 0) out.push({ x: sqX(k), z: sqZ(k), kind: 'check' });
    }
    if (this.sel >= 0) {
      out.push({ x: sqX(this.sel), z: sqZ(this.sel), kind: 'sel' });
      if (this.g.bgs.showLegal !== false) for (const t of this.targets) out.push({ x: sqX(t.to), z: sqZ(t.to), kind: v.b[t.to] !== '.' || t.ep ? 'cap' : 'move' });
    }
    const h = this.cursor >= 0 ? this.cursor : this.hover;
    if (h >= 0) out.push({ x: sqX(h), z: sqZ(h), kind: 'hover' });
    this.marks.set(out);
  }

  // ---------- taps ----------
  pickables() { return [...this.pieces.values()]; }
  cellOf(hit) {
    if (!hit) return -1;
    if (hit.object && hit.object.userData.p) { for (const [s, m] of this.pieces) if (m === hit.object) return s; }
    return hit.point ? cellAt(hit.point.x, hit.point.z) : -1;
  }
  hoverAt(hit) { const c = this.cellOf(hit); if (c !== this.hover) { this.hover = c; this.drawMarks(); } }
  tap(hit) { this.tapCell(this.cellOf(hit)); }
  tapCell(s) {
    const v = this.v;
    if (!v || s < 0) { this.sel = -1; this.targets = []; this.drawMarks(); return; }
    if (this.st.me < 0) { this.g.hint('You are watching this game'); return; }
    if (this.st.result || this.st.ph !== 'play') return;
    const t = this.targets.filter(x => x.to === s);
    if (this.sel >= 0 && t.length) {
      const from = this.sel;
      this.sel = -1; this.targets = []; this.drawMarks();
      if (t.length > 1 && !this.g.bgs.autoQueen) {
        this.g.choose('Promote to', [['q', 'Queen', 'queen'], ['r', 'Rook', 'rook'], ['b', 'Bishop', 'bishop'], ['n', 'Knight', 'knight']], (p) => this.send(from, s, p));
      } else this.send(from, s, t.length > 1 ? 'q' : '');
      return;
    }
    if (this.isMine(v.b[s])) {
      if (!this.myTurn()) { this.g.hint('Wait for your turn'); return; }
      this.sel = s === this.sel ? -1 : s;
      this.targets = this.sel >= 0 ? movesFrom(v, s) : [];
      if (this.sel >= 0 && !this.targets.length) this.g.hint('That piece can\'t move');
      this.g.sfx('pick');
    } else { this.sel = -1; this.targets = []; }
    this.drawMarks();
  }
  send(from, to, promo) { this.g.act({ m: sqName(from) + sqName(to) + (promo || '') }); }
  // a game controller: the D-pad moves a cursor over the squares (turned the way you sit), A taps
  padMove(dx, dy) {
    if (this.cursor < 0) this.cursor = this.sel >= 0 ? this.sel : this.st && this.st.me === 1 ? 52 : 12;
    const flip = this.st && this.st.me === 1 ? -1 : 1;
    const f = Math.max(0, Math.min(7, (this.cursor & 7) + dx * flip)), r = Math.max(0, Math.min(7, (this.cursor >> 3) - dy * flip));
    this.cursor = r * 8 + f; this.drawMarks();
  }
  padPress() { if (this.cursor >= 0) this.tapCell(this.cursor); }
  padBack() { this.sel = -1; this.targets = []; this.drawMarks(); }
  moveList() { return this.v ? this.v.moves : null; }
  update(t) { this.marks.pulse(t); }
  dispose() {
    this.marks.dispose();
    this.board.userData.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.g.scene.remove(this.root);
  }
}
