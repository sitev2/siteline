// Board Games: Connect 4 on the screen (three.js). A standing blue frame (two plates with 42 round holes, feet),
// red and yellow discs that drop into a column and bounce, a see-through ghost disc over the column you point at,
// and the four winning discs glowing. Tap / click a column (anywhere over it); a controller moves the ghost with the
// D-pad and drops with A. The host decides everything (bghost.js / c4rules.js): this sends { c } intents.
import * as THREE from 'three';
import { Anims } from './bgview.js';
import { COLS, ROWS, dropRow } from './c4rules.js';

const STEP = 1.1, R = 0.46, BASE_Y = 1.0;     // column / row spacing, disc radius, the bottom row's centre
const colX = (c) => (c - 3) * STEP;
const rowY = (r) => BASE_Y + r * STEP;
const TOP_Y = rowY(ROWS - 1) + STEP * 1.1;

export class C4View {
  constructor(game) {
    this.g = game;
    const detail = game.gfx.modelDetail !== 'low', seg = detail ? 32 : 16;
    this.root = new THREE.Group();
    game.scene.add(this.root);
    // the frame: a plate with holes (extruded), front and back, with a rounded top edge and two feet
    const w = COLS * STEP + 0.5, h = ROWS * STEP + 0.4;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2, 0); shape.lineTo(w / 2, 0); shape.lineTo(w / 2, h); shape.lineTo(-w / 2, h); shape.lineTo(-w / 2, 0);
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const p = new THREE.Path(); p.absarc(colX(c), rowY(r) - BASE_Y + 0.65, R + 0.03, 0, Math.PI * 2, true); shape.holes.push(p); }
    this.frameGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: detail ? 20 : 10 });
    this.frameMat = new THREE.MeshStandardMaterial({ color: 0x2a5bd0, roughness: 0.4, metalness: 0.05 });
    for (const z of [0.26, -0.4]) { const m = new THREE.Mesh(this.frameGeo, this.frameMat); m.position.set(0, BASE_Y - 0.65, z); m.castShadow = true; m.receiveShadow = true; this.root.add(m); }
    // the sides and the bottom rail
    this.sideGeo = new THREE.BoxGeometry(0.2, h + 0.2, 0.8);
    for (const x of [-w / 2 - 0.05, w / 2 + 0.05]) { const m = new THREE.Mesh(this.sideGeo, this.frameMat); m.position.set(x, BASE_Y - 0.65 + h / 2, -0.06); m.castShadow = true; this.root.add(m); }
    this.footGeo = new THREE.BoxGeometry(0.35, 0.22, 3.2);
    for (const x of [-w / 2 - 0.05, w / 2 + 0.05]) { const m = new THREE.Mesh(this.footGeo, this.frameMat); m.position.set(x, 0.11, -0.06); m.castShadow = true; this.root.add(m); }
    this.railGeo = new THREE.BoxGeometry(w, 0.12, 0.52);
    const rail = new THREE.Mesh(this.railGeo, this.frameMat); rail.position.set(0, BASE_Y - 0.6, -0.06); this.root.add(rail);
    // the discs: a thick coin with a raised rim on both faces
    const prof = [[0, -0.17], [R - 0.06, -0.17], [R - 0.04, -0.19], [R, -0.15], [R, 0.15], [R - 0.04, 0.19], [R - 0.06, 0.17], [0, 0.17]];
    this.discGeo = new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), seg);
    this.discGeo.rotateX(Math.PI / 2);
    this.mats = [
      new THREE.MeshStandardMaterial({ color: 0xd8342c, roughness: 0.35 }),
      new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.35 }),
    ];
    this.ghostMats = this.mats.map(m => new THREE.MeshBasicMaterial({ color: m.color, transparent: true, opacity: 0.4, depthWrite: false }));
    this.ghost = new THREE.Mesh(this.discGeo, this.ghostMats[0]);
    this.ghost.visible = false;
    this.root.add(this.ghost);
    // an invisible plate over the frame and the air above it: what taps hit
    this.pick = new THREE.Mesh(new THREE.PlaneGeometry(w + 1, h + 4), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    this.pick.position.set(0, BASE_Y - 0.65 + (h + 4) / 2, 0.45);
    this.root.add(this.pick);
    this.discs = new Map();     // cell → mesh
    this.hover = -1; this.cursor = -1;
    this.st = null;
    this.glow = [];
  }
  // both players look at the frame from the front
  camDefault() { return { x: 0, y: 4.1, z: 0, yaw: 0, pitch: 0.22, dist: 15.5 }; }
  get v() { return this.st && this.st.v; }
  myTurn() { const s = this.st; return !!s && s.ph === 'play' && !s.result && s.me >= 0 && s.v.turn === s.me; }
  makeDisc(d) { const m = new THREE.Mesh(this.discGeo, this.mats[d === 'a' ? 0 : 1]); m.castShadow = true; m.receiveShadow = true; m.userData.d = d; this.root.add(m); return m; }
  setState(st, fx = []) {
    const first = !this.st;
    this.g.anims.finish();
    this.st = st;
    const v = st.v;
    const ev = fx.find(e => e.k === 'drop');
    for (let cell = 0; cell < COLS * ROWS; cell++) {
      const want = v.b[cell], have = this.discs.get(cell);
      if (want === '.') { if (have) { this.root.remove(have); this.discs.delete(cell); } continue; }
      if (have && have.userData.d === want) continue;
      if (have) this.root.remove(have);
      const m = this.makeDisc(want), r = Math.floor(cell / COLS), c = cell % COLS;
      m.position.set(colX(c), rowY(r), 0);
      this.discs.set(cell, m);
      if (!first && ev && ev.cell === cell) { m.position.y = TOP_Y; this.g.anims.drop(m, TOP_Y, rowY(r), 0.25 + 0.06 * (ROWS - r), () => this.g.sfx('drop')); }
    }
    // the winning four glow
    for (const m of this.glow) m.material = this.mats[m.userData.d === 'a' ? 0 : 1];
    this.glow = [];
    if (v.win) for (const cell of v.win) { const m = this.discs.get(cell); if (m) { m.material = this.mats[m.userData.d === 'a' ? 0 : 1].clone(); m.material.emissive = new THREE.Color(0xfff2a0); this.glow.push(m); } }
    this.drawGhost();
  }
  drawGhost() {
    const c = this.cursor >= 0 ? this.cursor : this.hover;
    const ok = c >= 0 && this.myTurn() && dropRow(this.v.b, c) >= 0;
    this.ghost.visible = ok;
    if (ok) { this.ghost.material = this.ghostMats[this.st.me]; this.ghost.position.set(colX(c), TOP_Y, 0); }
  }
  pickables() { return [this.pick]; }
  colOf(hit) {
    if (!hit || !hit.point) return -1;
    const c = Math.round(hit.point.x / STEP + 3);
    return c >= 0 && c < COLS && Math.abs(hit.point.x - colX(c)) < STEP * 0.6 ? c : -1;
  }
  hoverAt(hit) { const c = hit && hit.object === this.pick ? this.colOf(hit) : -1; if (c !== this.hover) { this.hover = c; this.drawGhost(); } }
  tap(hit) { this.tapCol(hit && hit.object === this.pick ? this.colOf(hit) : -1); }
  tapCol(c) {
    if (c < 0 || !this.v) return;
    if (this.st.me < 0) { this.g.hint('You are watching this game'); return; }
    if (this.st.result || this.st.ph !== 'play') return;
    if (!this.myTurn()) { this.g.hint('Wait for your turn'); return; }
    if (dropRow(this.v.b, c) < 0) { this.g.hint('That column is full'); return; }
    this.ghost.visible = false;
    this.g.act({ c });
  }
  padMove(dx) { if (this.cursor < 0) this.cursor = 3; this.cursor = Math.max(0, Math.min(COLS - 1, this.cursor + dx)); this.drawGhost(); }
  padPress() { if (this.cursor >= 0) this.tapCol(this.cursor); }
  padBack() { this.cursor = -1; this.drawGhost(); }
  moveList() { return null; }
  update(t) {
    for (const m of this.glow) m.material.emissiveIntensity = 0.25 + 0.25 * (0.5 + 0.5 * Math.sin(t * 5));
    if (this.ghost.visible) this.ghost.position.y = TOP_Y + Math.sin(t * 3) * 0.06;
  }
  dispose() {
    for (const m of this.glow) m.material.dispose();
    for (const g of [this.frameGeo, this.sideGeo, this.footGeo, this.railGeo, this.discGeo, this.pick.geometry]) g.dispose();
    for (const m of [...this.mats, ...this.ghostMats, this.frameMat, this.pick.material]) m.dispose();
    this.g.scene.remove(this.root);
  }
}
void Anims;
