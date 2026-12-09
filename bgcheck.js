// Board Games: the checkers board on the screen (three.js). Red and ivory pieces (turned discs with grooves; a king
// is two stacked with a gold band), taken pieces tumble to a tray beside the board. Tap a piece, then where it goes;
// during a multi-jump the jumping piece stays selected and only its next jumps are offered.
// The host decides everything (bghost.js / checkrules.js): this sends { f, t } intents, one jump at a time.
import * as THREE from 'three';
import { makeBoard8, Marks, BOARD_TOP, sqX, sqZ, cellAt, mergeGeo, mat4, lathe } from './bgview.js';
import { legalSteps } from './checkrules.js';

const MAN = [[0, 0], [0.4, 0], [0.42, 0.02], [0.42, 0.08], [0.39, 0.1], [0.41, 0.12], [0.41, 0.17], [0.38, 0.19], [0.3, 0.19], [0.28, 0.175], [0.2, 0.19], [0, 0.19]];
export class CheckersView {
  constructor(game) {
    this.g = game;
    const seg = game.gfx.modelDetail !== 'low' ? 32 : 14;
    const man = lathe(MAN, seg);
    this.geo = {
      man,
      king: mergeGeo([[lathe(MAN, seg)], [lathe(MAN, seg), mat4(0, 0.19, 0)]]),
      band: new THREE.TorusGeometry(0.4, 0.03, 6, seg),
    };
    this.mats = {
      r: new THREE.MeshStandardMaterial({ color: 0xb8231f, roughness: 0.35 }),
      w: new THREE.MeshStandardMaterial({ color: 0xece2c6, roughness: 0.4 }),
      gold: new THREE.MeshStandardMaterial({ color: 0xd8a83c, roughness: 0.3, metalness: 0.8 }),
    };
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.board = makeBoard8(game.bgs.board);
    this.root.add(this.board);
    this.marks = new Marks(this.root);
    this.pieces = new Map();
    this.tray = [[], []];
    this.sel = -1; this.hover = -1; this.cursor = -1; this.targets = [];
    this.st = null;
  }
  camDefault(seat) { return { x: 0, y: 0.3, z: 0, yaw: seat === 1 ? Math.PI : 0, pitch: 0.95, dist: 12.5 }; }
  get v() { return this.st && this.st.v; }
  myTurn() { const s = this.st; return !!s && s.ph === 'play' && !s.result && s.me >= 0 && s.v.turn === s.me; }
  isMine(c) { const me = this.st ? this.st.me : -1; return me === 0 ? c === 'r' || c === 'R' : me === 1 ? c === 'w' || c === 'W' : false; }
  makePiece(c) {
    const m = new THREE.Mesh(c === 'R' || c === 'W' ? this.geo.king : this.geo.man, c === 'r' || c === 'R' ? this.mats.r : this.mats.w);
    m.castShadow = true; m.receiveShadow = true;
    m.userData.p = c;
    if (c === 'R' || c === 'W') { const band = new THREE.Mesh(this.geo.band, this.mats.gold); band.rotation.x = Math.PI / 2; band.position.y = 0.19; m.add(band); }
    this.root.add(m);
    return m;
  }
  at(s) { return new THREE.Vector3(sqX(s), BOARD_TOP, sqZ(s)); }
  // the pieces each side has lost: red's on seat 0's right, white's on seat 1's right, in stacks of four
  trayAt(owner, n) {
    const stack = Math.floor(n / 4), k = n % 4;
    return owner === 0 ? new THREE.Vector3(5.4 + (stack % 2) * 0.95, 0.02 + k * 0.19, 3 - Math.floor(stack / 2) * 0.95) : new THREE.Vector3(-5.4 - (stack % 2) * 0.95, 0.02 + k * 0.19, -3 + Math.floor(stack / 2) * 0.95);
  }
  remove(m) { this.root.remove(m); }
  setState(st, fx = []) {
    const first = !this.st;
    this.g.anims.finish();
    this.st = st;
    const v = st.v, b = v.b;
    for (const ev of fx.filter(e => e.k === 'move')) {
      if (first || !this.pieces.has(ev.from)) continue;
      const m = this.pieces.get(ev.from);
      this.pieces.delete(ev.from);
      if (ev.over >= 0 && this.pieces.has(ev.over)) {
        const c = this.pieces.get(ev.over), owner = c.userData.p.toLowerCase() === 'r' ? 0 : 1;
        this.pieces.delete(ev.over);
        const to = this.trayAt(owner, this.tray[owner].length);
        this.tray[owner].push(c);
        this.g.anims.add(0.6, (k) => { c.position.lerpVectors(c.userData.from || (c.userData.from = c.position.clone()), to, k); c.position.y += Math.sin(Math.PI * k) * 1.6; c.rotation.x = k * Math.PI * 2; }, () => { c.rotation.x = 0; c.position.copy(to); delete c.userData.from; });
      }
      this.pieces.set(ev.to, m);
      this.g.anims.arc(m, this.at(ev.to), ev.over >= 0 ? 0.34 : 0.3, ev.over >= 0 ? 1.1 : 0.6);
    }
    for (let s = 0; s < 64; s++) {
      const want = b[s], have = this.pieces.get(s);
      if (want === '.') { if (have) { this.remove(have); this.pieces.delete(s); } continue; }
      if (have && have.userData.p !== want) { this.remove(have); this.pieces.delete(s); }
      if (!this.pieces.has(s)) { const m = this.makePiece(want); m.position.copy(this.at(s)); this.pieces.set(s, m); }
    }
    for (const owner of [0, 1]) {
      const want = v.caps[owner] || 0, list = this.tray[owner];
      while (list.length > want) this.remove(list.pop());
      while (list.length < want) { const m = this.makePiece(owner === 0 ? 'r' : 'w'); m.position.copy(this.trayAt(owner, list.length)); list.push(m); }
    }
    // a multi-jump: the same piece stays selected with only its next jumps
    if (this.myTurn() && v.jumping >= 0) { this.sel = v.jumping; this.targets = legalSteps(v); }
    else if (this.sel >= 0 && (!this.myTurn() || !this.isMine(b[this.sel]))) { this.sel = -1; this.targets = []; }
    else if (this.sel >= 0) this.targets = legalSteps(v).filter(x => x.f === this.sel);
    this.drawMarks();
  }
  drawMarks() {
    const v = this.v;
    if (!v) return;
    const out = [];
    if (v.last) for (const s of v.last) out.push({ x: sqX(s), z: sqZ(s), kind: 'last' });
    if (this.sel >= 0) {
      out.push({ x: sqX(this.sel), z: sqZ(this.sel), kind: 'sel' });
      if (this.g.bgs.showLegal !== false) for (const t of this.targets) out.push({ x: sqX(t.t), z: sqZ(t.t), kind: t.over >= 0 ? 'cap' : 'move' });
    }
    // must jump: the pieces that can are marked
    if (this.myTurn() && this.sel < 0 && this.g.bgs.showLegal !== false) {
      const steps = legalSteps(v);
      if (steps.some(x => x.over >= 0)) for (const f of new Set(steps.map(x => x.f))) out.push({ x: sqX(f), z: sqZ(f), kind: 'cap' });
    }
    const h = this.cursor >= 0 ? this.cursor : this.hover;
    if (h >= 0) out.push({ x: sqX(h), z: sqZ(h), kind: 'hover' });
    this.marks.set(out);
  }
  pickables() { return [...this.pieces.values()]; }
  cellOf(hit) {
    if (!hit) return -1;
    if (hit.object) for (const [s, m] of this.pieces) if (m === hit.object || m === hit.object.parent) return s;
    return hit.point ? cellAt(hit.point.x, hit.point.z) : -1;
  }
  hoverAt(hit) { const c = this.cellOf(hit); if (c !== this.hover) { this.hover = c; this.drawMarks(); } }
  tap(hit) { this.tapCell(this.cellOf(hit)); }
  tapCell(s) {
    const v = this.v;
    if (!v || s < 0) { if (v && v.jumping < 0) { this.sel = -1; this.targets = []; } this.drawMarks(); return; }
    if (this.st.me < 0) { this.g.hint('You are watching this game'); return; }
    if (this.st.result || this.st.ph !== 'play') return;
    const t = this.targets.find(x => x.t === s);
    if (this.sel >= 0 && t) { this.g.act({ f: this.sel, t: s }); this.targets = []; this.drawMarks(); return; }
    if (v.jumping >= 0 && this.myTurn()) { this.g.hint('Keep jumping with the same piece'); return; }
    if (this.isMine(v.b[s])) {
      if (!this.myTurn()) { this.g.hint('Wait for your turn'); return; }
      const all = legalSteps(v);
      this.sel = s === this.sel ? -1 : s;
      this.targets = this.sel >= 0 ? all.filter(x => x.f === s) : [];
      if (this.sel >= 0 && !this.targets.length) this.g.hint(all.some(x => x.over >= 0) ? 'You must jump: the glowing pieces can' : 'That piece can\'t move');
      this.g.sfx('pick');
    } else { this.sel = -1; this.targets = []; }
    this.drawMarks();
  }
  padMove(dx, dy) {
    if (this.cursor < 0) this.cursor = this.sel >= 0 ? this.sel : this.st && this.st.me === 1 ? 45 : 18;
    const flip = this.st && this.st.me === 1 ? -1 : 1;
    const f = Math.max(0, Math.min(7, (this.cursor & 7) + dx * flip)), r = Math.max(0, Math.min(7, (this.cursor >> 3) - dy * flip));
    this.cursor = r * 8 + f; this.drawMarks();
  }
  padPress() { if (this.cursor >= 0) this.tapCell(this.cursor); }
  padBack() { if (this.v && this.v.jumping < 0) { this.sel = -1; this.targets = []; this.drawMarks(); } }
  moveList() { return this.v ? this.v.moves : null; }
  update(t) { this.marks.pulse(t); }
  dispose() {
    this.marks.dispose(); this.board.userData.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
    this.g.scene.remove(this.root);
  }
}
