// Board Games: Battleship on the screen (three.js). Two sea trays on the table, one in front of each player (seat 1's
// turned round to face its owner), our own five ship models, a dock of ships beside your tray while you set up, white
// and red pegs, and the shells: they arc in, splash on a miss, burst with smoke on a hit; sunk ships tilt and settle.
// Setting up: tap a ship in the dock (or a placed one to pick it back up), then tap a square of your sea; Rotate / R
// turns it, Randomise fills the sea, Ready sends it. Firing: tap a square of their sea. The host decides everything
// (bghost.js / shiprules.js): this sends { fleet } / { unready: 1 } / { c } intents.
import * as THREE from 'three';
import { Marks, BOARD_TOP, canvasTex, mergeGeo, mat4 } from './bgview.js';
import { SHIPS, N, cellsOf, fleetProblem, randomFleet } from './shiprules.js';

const S = 0.62;                       // one square, in metres of table
const Z0 = [3.95, -3.95];             // the middle of each seat's sea
const SEA_Y = BOARD_TOP - 0.2;        // the water's surface (the trays are low)
const MARGIN = 0.8;                   // label border round the grid, in squares
const sg = (seat) => (seat === 1 ? -1 : 1);
const DOCK_X = 5.95;
const HULL = [0x5f7896, 0x8a6a58], TOP = 0xc9cdd2, WRECK = 0x2b2622;

// a square's middle on the table
function cellPos(seat, x, y) { const k = sg(seat); return { x: k * (x - 4.5) * S, z: Z0[seat] + k * (y - 4.5) * S }; }
function cellAtWorld(seat, p) {
  const k = sg(seat), lx = k * p.x, lz = k * (p.z - Z0[seat]);
  const x = Math.floor(lx / S + 5), y = Math.floor(lz / S + 5);
  return x >= 0 && y >= 0 && x < N && y < N ? y * N + x : -1;
}
// a ship's middle and turn on the table
function shipPose(seat, f, len) {
  const [x, y, d] = f;
  const a = cellPos(seat, x, y), b = cellPos(seat, d ? x : x + len - 1, d ? y + len - 1 : y);
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, ry: (d ? -Math.PI / 2 : 0) + (seat === 1 ? Math.PI : 0) };
}

// ---------- the ships: a pointed hull (extruded) and a grey top: bridge, funnels, turrets, masts (our own designs) ----------
function hullGeo(len, detail) {
  const L = len * S * 0.9, W = S * 0.6, s = new THREE.Shape();
  s.moveTo(-L / 2, -W * 0.38);
  s.quadraticCurveTo(-L / 2 - 0.04, 0, -L / 2, W * 0.38);
  s.lineTo(L * 0.18, W / 2);
  s.quadraticCurveTo(L * 0.42, W * 0.42, L / 2, 0);
  s.quadraticCurveTo(L * 0.42, -W * 0.42, L * 0.18, -W / 2);
  s.lineTo(-L / 2, -W * 0.38);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.17, bevelEnabled: detail, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1, curveSegments: detail ? 10 : 5 });
  g.rotateX(-Math.PI / 2);
  return g;
}
const turret = (x, dir, detail, out) => {
  out.push([new THREE.CylinderGeometry(0.09, 0.1, 0.07, detail ? 14 : 8), mat4(x, 0.24, 0)]);
  if (detail) for (const z of [-0.03, 0.03]) out.push([new THREE.BoxGeometry(0.2, 0.025, 0.025), mat4(x + dir * 0.12, 0.25, z)]);
  else out.push([new THREE.BoxGeometry(0.2, 0.03, 0.05), mat4(x + dir * 0.12, 0.25, 0)]);
};
function topGeo(i, detail) {
  const len = SHIPS[i][1], L = len * S * 0.9, out = [], box = (w, h, d, x, y, z = 0) => out.push([new THREE.BoxGeometry(w, h, d), mat4(x, y + h / 2, z)]);
  const cyl = (r, h, x, y, r2 = r) => out.push([new THREE.CylinderGeometry(r2, r, h, detail ? 12 : 6), mat4(x, y + h / 2, 0)]);
  const mast = (x, h) => { cyl(0.015, h, x, 0.2); if (detail) box(0.02, 0.02, 0.2, x, 0.2 + h * 0.8); };
  switch (i) {
    case 0:   // Flagship: two turrets forward, a stepped bridge tower, two funnels, a turret aft, a mast
      turret(L * 0.33, 1, detail, out); turret(L * 0.2, 1, detail, out); turret(-L * 0.34, -1, detail, out);
      box(0.42, 0.12, 0.3, L * 0.04, 0.17); box(0.26, 0.12, 0.22, L * 0.06, 0.29); box(0.14, 0.08, 0.14, L * 0.07, 0.41);
      cyl(0.06, 0.2, -L * 0.08, 0.17, 0.07); cyl(0.06, 0.18, -L * 0.17, 0.17, 0.07); mast(L * 0.07, 0.42);
      break;
    case 1:   // Frigate: a turret forward, a long deckhouse, a funnel, a launcher aft, a mast
      turret(L * 0.3, 1, detail, out);
      box(0.55, 0.12, 0.28, L * 0.02, 0.17); box(0.2, 0.1, 0.22, L * 0.12, 0.29); cyl(0.055, 0.17, -L * 0.1, 0.17, 0.065);
      box(0.2, 0.1, 0.18, -L * 0.33, 0.17); mast(L * 0.12, 0.36);
      break;
    case 2:   // Corvette: a turret forward, a tall bridge with a radar mast
      turret(L * 0.28, 1, detail, out); box(0.36, 0.14, 0.26, -L * 0.02, 0.17); box(0.18, 0.1, 0.2, L * 0.02, 0.31); mast(L * 0.02, 0.38);
      if (detail) box(0.16, 0.06, 0.03, L * 0.02, 0.5);
      break;
    case 3:   // Gunboat: guns fore and aft, a low cabin
      turret(L * 0.3, 1, detail, out); turret(-L * 0.3, -1, detail, out); box(0.32, 0.11, 0.26, 0, 0.17); cyl(0.04, 0.12, -L * 0.07, 0.17);
      break;
    default:  // Patrol boat: a cabin with a windscreen and a small gun
      box(0.3, 0.12, 0.24, -L * 0.08, 0.17); if (detail) box(0.04, 0.08, 0.22, L * 0.08, 0.17); turret(L * 0.27, 1, detail, out);
  }
  return mergeGeo(out);
}

// the sea's picture: water, the grid lines, A–J down the side and 1–10 along the top
function seaTexture(mine) {
  const px = 64, size = Math.round((N + MARGIN * 2) * px);
  return canvasTex(size, size, (g) => {
    g.fillStyle = mine ? '#1d4a6e' : '#183a58'; g.fillRect(0, 0, size, size);
    const o = MARGIN * px;
    // the water: soft lighter swirls
    for (let k = 0; k < 120; k++) {
      const x = o + Math.random() * N * px, y = o + Math.random() * N * px, r = 10 + Math.random() * 40;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, mine ? 'rgba(90,160,210,.16)' : 'rgba(80,140,200,.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    // the border (labels)
    g.fillStyle = '#d9d2c2';
    g.fillRect(0, 0, size, o); g.fillRect(0, size - o, size, o); g.fillRect(0, 0, o, size); g.fillRect(size - o, 0, o, size);
    g.strokeStyle = 'rgba(220,240,255,.45)'; g.lineWidth = 2;
    for (let i = 0; i <= N; i++) { g.beginPath(); g.moveTo(o + i * px, o); g.lineTo(o + i * px, o + N * px); g.stroke(); g.beginPath(); g.moveTo(o, o + i * px); g.lineTo(o + N * px, o + i * px); g.stroke(); }
    g.fillStyle = '#3a3128'; g.font = `bold ${Math.round(px * 0.46)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < N; i++) {
      g.fillText(String(i + 1), o + (i + 0.5) * px, o / 2);
      g.fillText('ABCDEFGHIJ'[i], o / 2, o + (i + 0.5) * px);
    }
  });
}

export class ShipsView {
  constructor(game) {
    this.g = game;
    const detail = this.detail = game.gfx.modelDetail !== 'low';
    this.root = new THREE.Group();
    game.scene.add(this.root);
    this.owned = [];
    const own = (x) => { this.owned.push(x); return x; };
    // the two trays: a rim, the sea, an invisible plate for taps
    this.seaPick = [];
    const full = (N + MARGIN * 2) * S;
    const rimMat = own(new THREE.MeshStandardMaterial({ color: 0x4b5560, roughness: 0.55, metalness: 0.2 }));
    const baseGeo = own(new THREE.BoxGeometry(full + 0.3, 0.14, full + 0.3)), rimX = own(new THREE.BoxGeometry(full + 0.3, 0.1, 0.15)), rimZ = own(new THREE.BoxGeometry(0.15, 0.1, full + 0.3));
    const seaGeo = own(new THREE.PlaneGeometry(full, full));
    seaGeo.rotateX(-Math.PI / 2);
    this.pickMat = own(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    for (const seat of [0, 1]) {
      const t = new THREE.Group();
      t.position.set(0, 0, Z0[seat]); t.rotation.y = seat === 1 ? Math.PI : 0;
      const base = new THREE.Mesh(baseGeo, rimMat); base.position.y = SEA_Y - 0.07; base.receiveShadow = true; base.castShadow = true; t.add(base);
      for (const s of [-1, 1]) {
        const a = new THREE.Mesh(rimX, rimMat); a.position.set(0, SEA_Y + 0.05, s * (full / 2 + 0.075)); a.castShadow = true; t.add(a);
        const b = new THREE.Mesh(rimZ, rimMat); b.position.set(s * (full / 2 + 0.075), SEA_Y + 0.05, 0); b.castShadow = true; t.add(b);
      }
      const tex = own(seaTexture(seat === game.st.me || game.st.me < 0 && seat === 0));
      const sea = new THREE.Mesh(seaGeo, own(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.35, metalness: 0.05 })));
      sea.position.y = SEA_Y + 0.001; sea.receiveShadow = true; t.add(sea);
      const pick = new THREE.Mesh(seaGeo, this.pickMat); pick.position.y = SEA_Y + 0.02; pick.userData.sea = seat; t.add(pick);
      this.seaPick.push(pick);
      this.root.add(t);
    }
    // the dock beside my tray while I set up
    this.dockMat = own(new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 }));
    this.dockGeo = own(new THREE.BoxGeometry(3.3, 0.1, 5.2));
    this.dock = new THREE.Mesh(this.dockGeo, this.dockMat); this.dock.receiveShadow = true; this.dock.castShadow = true;
    this.root.add(this.dock);
    // ship shapes (one hull and one top per ship), materials
    this.hullGeos = SHIPS.map(([, len]) => own(hullGeo(len, detail)));
    this.topGeos = SHIPS.map((_, i) => own(topGeo(i, detail)));
    this.hullMats = HULL.map(c => own(new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, metalness: 0.25 })));
    this.topMat = own(new THREE.MeshStandardMaterial({ color: TOP, roughness: 0.55, metalness: 0.2 }));
    this.wreckMat = own(new THREE.MeshStandardMaterial({ color: WRECK, roughness: 0.9 }));
    this.ghostOk = own(new THREE.MeshBasicMaterial({ color: 0x8cf07a, transparent: true, opacity: 0.45, depthWrite: false }));
    this.ghostBad = own(new THREE.MeshBasicMaterial({ color: 0xff6a5a, transparent: true, opacity: 0.45, depthWrite: false }));
    // pegs: white misses, red hits, one InstancedMesh each per sea
    const pegGeo = own(mergeGeo([[new THREE.CylinderGeometry(0.05, 0.05, 0.36, detail ? 10 : 6), mat4(0, 0.18, 0)], [new THREE.SphereGeometry(0.075, detail ? 12 : 6, detail ? 8 : 4), mat4(0, 0.38, 0)]]));
    const pegMats = [own(new THREE.MeshStandardMaterial({ color: 0xf2efe8, roughness: 0.4 })), own(new THREE.MeshStandardMaterial({ color: 0xe0302a, roughness: 0.35, emissive: 0x400000 }))];
    this.pegs = [0, 1].map(() => pegMats.map(m => { const im = new THREE.InstancedMesh(pegGeo, m, N * N); im.count = 0; im.castShadow = true; im.frustumCulled = false; this.root.add(im); return im; }));
    // effects
    this.fxGeo = { ball: own(new THREE.SphereGeometry(1, 12, 8)), ring: own(new THREE.RingGeometry(0.7, 1, 28)) };
    this.fxGeo.ring.rotateX(-Math.PI / 2);
    this.shellMat = own(new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4, metalness: 0.6 }));
    this.live = [];          // effect meshes with their own material: [mesh, until]
    this.marks = new Marks(this.root);
    // what is drawn
    this.ships = [[], []];   // seat → ship index → Group
    this.dockShips = [];
    this.ghost = null; this.ghostFor = -1;
    this.st = null;
    this.local = SHIPS.map(() => null);     // my fleet while I set it up: [x, y, d] | null
    this.sel = -1; this.dir = 0;
    this.hoverCell = -1; this.hoverSea = -1;
    this.cur = -1;           // the controller's square on the sea in play
    this.focus = Math.max(0, game.st.me);
    this.manual = false;
    this.hidePeg = null;     // the newest shot's peg waits for the shell
    this.lastTurn = null;
  }

  // ---------- who sees what ----------
  get v() { return this.st && this.st.v; }
  me() { return this.st ? this.st.me : -1; }
  placing() { const v = this.v, me = this.me(); return !!v && me >= 0 && v.ph === 'place' && !v.result && !v.ready[me] && this.st.ph === 'play'; }
  firing() { const v = this.v, me = this.me(); return !!v && me >= 0 && v.ph === 'fire' && !v.result && v.turn === me && this.st.ph === 'play'; }
  turnSeat(v) { return v.ph === 'place' ? -1 : v.turn; }
  // which sea the camera looks at by itself: mine while setting up, then the one being fired at
  autoFocus() {
    const v = this.v, me = Math.max(0, this.me());
    if (!v || v.ph === 'place') return me;
    if (v.result) return 1 - v.result.winner;
    return 1 - v.turn;
  }
  camDefault(me) {
    const seat = Math.max(0, me), f = this.focus, c = cellPos(f, 4.5, 4.5);
    const place = this.v && this.v.ph === 'place' && f === seat;
    return { x: place ? sg(seat) * 1.9 : 0, y: SEA_Y, z: c.z, yaw: seat === 1 ? Math.PI : 0, pitch: 1.0, dist: place ? 13 : 11.5 };
  }
  look(f, manual = false) {
    this.focus = f; this.manual = manual;
    const d = this.camDefault(this.me()); d.dist *= this.g.fit || 1;
    this.g.goal = d;
  }

  // ---------- the HUD's extra lines and buttons ----------
  turnText() {
    const v = this.v, me = this.me();
    if (!v || v.ph !== 'place' || v.result || this.st.ph !== 'play') return null;
    if (me < 0) return 'The fleets are getting ready';
    if (!v.ready[me]) return 'Place your fleet';
    return `Waiting for ${this.g.seatName(1 - me)}`;
  }
  // five little bars under each player's name: a ship each, crossed out once sunk
  chipExtra(seat) {
    const v = this.v;
    if (!v || v.ph === 'place') return '';
    return `<span class="bg-fleet">${SHIPS.map(([name, len], i) => `<i class="${v.sunk[seat][i] ? 'sunk' : ''}" style="width:${len * 5 + 2}px" title="${name}"></i>`).join('')}</span>`;
  }
  buttons() {
    const v = this.v;
    if (!v || this.st.ph !== 'play' || v.result) return [];
    if (this.placing()) {
      const done = this.local.every(Boolean);
      return [['v:rotate', 'reload', 'Rotate'], ['v:random', 'dice', 'Randomise'], ['v:ready', 'flag', 'Ready', !done]];
    }
    if (v.ph === 'place') return this.me() >= 0 ? [['v:unready', 'anchor', 'Change fleet']] : [];
    return [['v:swap', 'swap', this.focus === Math.max(0, this.me()) ? 'Their sea' : 'Your sea']];
  }
  hudAct(a) {
    switch (a) {
      case 'v:rotate': this.rotate(); return;
      case 'v:random': this.randomise(); return;
      case 'v:ready': this.ready(); return;
      case 'v:unready': this.g.act({ unready: 1 }); this.g.sfx('pick'); return;
      case 'v:swap': this.look(1 - this.focus, true); this.g.sfx('pick'); this.g.renderViewBtns(); return;
    }
  }
  rotate() {
    if (!this.placing()) return;
    this.dir = 1 - this.dir;
    this.g.sfx('pick');
    this.drawGhost();
  }
  randomise() {
    if (!this.placing()) return;
    this.local = randomFleet();
    this.sel = -1;
    this.g.sfx('drop');
    this.drawShips(); this.drawGhost(); this.g.renderViewBtns();
  }
  ready() {
    if (!this.placing()) return;
    const why = fleetProblem(this.local);
    if (why) { this.g.hint(why); return; }
    this.sel = -1;
    this.g.act({ fleet: this.local.map(f => f.slice()) });
    this.g.sfx('click');
  }

  // ---------- the host's state ----------
  setState(st, fx = []) {
    const first = !this.st;
    this.g.anims.finish();
    const was = this.v;
    this.st = st;
    const v = st.v, me = st.me;
    // my fleet came back from the host (ready, or a late join): that is the fleet now
    if (me >= 0 && v.fleets[me]) this.local = v.fleets[me].map(f => f.slice());
    if (!this.placing()) this.sel = -1;
    // the camera follows the turn unless the player swapped it themselves this turn
    const key = `${v.ph}:${v.turn}:${!!v.result}`;
    if (key !== this.lastTurn) {
      const f = this.autoFocus();
      if (!first && (f !== this.focus || was && was.ph !== v.ph)) this.look(f);
      else if (first) this.focus = f;
      this.manual = false;
      this.lastTurn = key;
    }
    const shot = !first && fx.find(e => e.k === 'shot');
    if (shot) this.fire(shot);
    for (const e of fx) if (e.k === 'battle' && !first) this.g.sfx('turn');
    this.drawShips(shot);
    this.drawPegs();
    this.drawGhost();
    this.drawMarks();
  }
  // the ships on both seas (and in my dock)
  drawShips(shot) {
    const v = this.v, me = this.me();
    for (const seat of [0, 1]) {
      const list = seat === me && v.ph === 'place' && !v.ready[me] ? this.local : (v.fleets[seat] || []);
      for (let i = 0; i < SHIPS.length; i++) {
        const f = list[i] && (i !== this.sel || seat !== me) ? list[i] : null;
        let m = this.ships[seat][i];
        if (!f) { if (m) m.visible = false; continue; }
        if (!m) { m = this.makeShip(i, seat); this.ships[seat][i] = m; this.root.add(m); }
        m.visible = true;
        const p = shipPose(seat, f, SHIPS[i][1]);
        m.position.x = p.x; m.position.z = p.z; m.rotation.y = p.ry;
        const sunk = !!v.sunk[seat][i];
        if (sunk !== m.userData.sunk) {
          m.userData.sunk = sunk;
          m.userData.goal = sunk ? 1 : 0;
          // a ship just sunk by this shot settles once the shell lands; any other jumps there
          m.userData.wait = sunk && shot && shot.sunk === i && 1 - shot.by === seat ? 0.75 : 0;
          if (!m.userData.wait) this.pose(m, m.userData.goal);
          for (const c of m.children) c.material = sunk ? this.wreckMat : c.userData.mat;
        }
        if (!sunk && m.userData.k) this.pose(m, 0);
      }
    }
    // the dock: the ships I have not put down yet
    const dockOn = this.placing();
    this.dock.visible = dockOn;
    if (dockOn) {
      const k = sg(me);
      this.dock.position.set(k * DOCK_X, SEA_Y - 0.03, Z0[me]);
    }
    for (let i = 0; i < SHIPS.length; i++) {
      const want = dockOn && !this.local[i];
      let m = this.dockShips[i];
      if (!want) { if (m) m.visible = false; continue; }
      if (!m) { m = this.makeShip(i, me); m.userData.dock = i; for (const c of m.children) c.userData.dock = i; this.dockShips[i] = m; this.root.add(m); }
      const k = sg(me);
      m.visible = true;
      m.position.set(k * DOCK_X, SEA_Y + 0.02, Z0[me] + k * (i - 2) * 1.0);
      m.rotation.y = me === 1 ? Math.PI : 0;
      m.scale.setScalar(i === this.sel ? 1.08 : 1);
      for (const c of m.children) c.material = i === this.sel ? this.ghostOk : c.userData.mat;
    }
  }
  makeShip(i, seat) {
    const grp = new THREE.Group();
    const hull = new THREE.Mesh(this.hullGeos[i], this.hullMats[seat]), top = new THREE.Mesh(this.topGeos[i], this.topMat);
    hull.userData.mat = this.hullMats[seat]; top.userData.mat = this.topMat;
    for (const m of [hull, top]) { m.castShadow = true; m.receiveShadow = true; m.userData.ship = i; m.userData.seat = seat; grp.add(m); }
    grp.position.y = SEA_Y;
    grp.userData = { ship: i, seat, k: 0, goal: 0, wait: 0, sunk: false };
    return grp;
  }
  // 0 afloat … 1 sunk: lower in the water, listing, bow down
  pose(m, k) { m.userData.k = k; m.position.y = SEA_Y - 0.1 * k; m.rotation.x = 0.22 * k; m.rotation.z = -0.08 * k; }

  drawPegs() {
    const v = this.v, M = new THREE.Matrix4();
    for (const seat of [0, 1]) {
      // the shots on `seat`'s sea were fired by the other seat
      const n = [0, 0];
      for (const t of v.shots[1 - seat]) {
        if (this.hidePeg && this.hidePeg.seat === seat && this.hidePeg.c === t.c) continue;
        const im = this.pegs[seat][t.hit ? 1 : 0], p = cellPos(seat, t.c % N, Math.floor(t.c / N));
        M.makeTranslation(p.x, SEA_Y + (t.hit ? 0.05 : 0), p.z);
        im.setMatrixAt(n[t.hit ? 1 : 0]++, M);
      }
      for (let k = 0; k < 2; k++) { this.pegs[seat][k].count = n[k]; this.pegs[seat][k].instanceMatrix.needsUpdate = true; }
    }
  }
  drawMarks() {
    const v = this.v, list = [];
    if (!v) { this.marks.set(list); return; }
    const at = (seat, c, kind) => { const p = cellPos(seat, c % N, Math.floor(c / N)); list.push({ x: p.x, z: p.z, y: SEA_Y, kind, s: S }); };
    if (v.last && v.ph === 'fire') at(1 - v.last.by, v.last.c, 'last');
    if (this.firing()) {
      const other = 1 - this.me();
      if (this.hoverSea === other && this.hoverCell >= 0 && !this.shotAt(this.hoverCell)) at(other, this.hoverCell, 'hover');
      if (this.cur >= 0) at(other, this.cur, 'sel');
    } else if (this.placing() && this.cur >= 0 && this.sel < 0) at(this.me(), this.cur, 'sel');
    this.marks.set(list);
  }
  shotAt(c) { return this.v.shots[this.me()].some(t => t.c === c); }

  // ---------- setting up ----------
  // where the chosen ship would go with its middle on square c (pulled inside the sea)
  spotFor(c, i = this.sel, d = this.dir) {
    const len = SHIPS[i][1], half = Math.floor((len - 1) / 2);
    let x = c % N, y = Math.floor(c / N);
    if (d) y = Math.max(0, Math.min(N - len, y - half)); else x = Math.max(0, Math.min(N - len, x - half));
    return [x, y, d];
  }
  fits(f, i) {
    const mine = new Set(cellsOf(f[0], f[1], f[2], SHIPS[i][1]));
    for (let j = 0; j < SHIPS.length; j++) if (j !== i && this.local[j]) for (const c of cellsOf(this.local[j][0], this.local[j][1], this.local[j][2], SHIPS[j][1])) if (mine.has(c)) return false;
    return true;
  }
  drawGhost() {
    const me = this.me();
    const c = this.cur >= 0 ? this.cur : this.hoverSea === me ? this.hoverCell : -1;
    const show = this.placing() && this.sel >= 0 && c >= 0;
    if (this.ghost && (!show || this.ghostFor !== this.sel)) { this.root.remove(this.ghost); this.ghost = null; }
    if (!show) { this.drawMarks(); return; }
    if (!this.ghost) {
      this.ghost = new THREE.Group();
      for (const g of [this.hullGeos[this.sel], this.topGeos[this.sel]]) this.ghost.add(new THREE.Mesh(g, this.ghostOk));
      this.ghostFor = this.sel;
      this.root.add(this.ghost);
    }
    const f = this.spotFor(c), p = shipPose(me, f, SHIPS[this.sel][1]), ok = this.fits(f, this.sel);
    this.ghost.position.set(p.x, SEA_Y + 0.04, p.z); this.ghost.rotation.y = p.ry;
    for (const m of this.ghost.children) m.material = ok ? this.ghostOk : this.ghostBad;
    this.drawMarks();
  }
  select(i) {
    this.sel = i;
    if (i >= 0 && this.local[i]) { this.dir = this.local[i][2]; this.local[i] = null; }
    this.g.sfx('pick');
    this.drawShips(); this.drawGhost(); this.g.renderViewBtns();
  }
  putDown(c) {
    const f = this.spotFor(c);
    if (!this.fits(f, this.sel)) { this.g.hint('Ships can\'t overlap'); this.g.sfx('click'); return; }
    this.local[this.sel] = f;
    this.sel = -1;
    this.g.sfx('drop');
    this.drawShips(); this.drawGhost(); this.g.renderViewBtns();
    if (this.local.every(Boolean)) this.g.hint('All ships down: press Ready');
  }
  // my ship on square c of my sea (index or -1)
  localAt(c) {
    for (let i = 0; i < SHIPS.length; i++) { const f = this.local[i]; if (f && cellsOf(f[0], f[1], f[2], SHIPS[i][1]).includes(c)) return i; }
    return -1;
  }

  // ---------- taps ----------
  pickables() {
    const out = [...this.seaPick];
    if (this.placing()) {
      for (const m of this.dockShips) if (m && m.visible) out.push(...m.children);
      for (const m of this.ships[this.me()]) if (m && m.visible) out.push(...m.children);
    }
    return out;
  }
  hitInfo(hit) {
    if (!hit || !hit.object) return null;
    const u = hit.object.userData;
    if (u.dock != null) return { dock: u.dock };
    if (u.ship != null) return { seat: u.seat, ship: u.ship, cell: cellAtWorld(u.seat, hit.point) };
    if (u.sea != null) return { seat: u.sea, cell: cellAtWorld(u.sea, hit.point) };
    return null;
  }
  hoverAt(hit) {
    const h = this.hitInfo(hit);
    const seat = h && h.seat != null ? h.seat : -1, cell = h && h.cell != null ? h.cell : -1;
    if (seat === this.hoverSea && cell === this.hoverCell) return;
    this.hoverSea = seat; this.hoverCell = cell; this.cur = -1;
    this.drawGhost();
  }
  tap(hit) {
    const h = this.hitInfo(hit), me = this.me();
    if (!h || !this.v) return;
    if (me < 0) { this.g.hint('You are watching this game'); return; }
    if (this.st.ph !== 'play' || this.v.result) return;
    if (this.v.ph === 'place') {
      if (!this.placing()) { this.g.hint('Waiting for the other fleet'); return; }
      if (h.dock != null) { this.select(h.dock === this.sel ? -1 : h.dock); return; }
      if (h.seat !== me || h.cell < 0) { if (this.sel >= 0) this.g.hint('Put it on your own sea'); return; }
      if (this.sel >= 0) { this.putDown(h.cell); return; }
      const i = h.ship != null ? h.ship : this.localAt(h.cell);
      if (i >= 0) this.select(i);
      else this.g.hint('Tap a ship in the dock first');
      return;
    }
    this.shoot(h.seat, h.cell);
  }
  shoot(seat, c) {
    const me = this.me();
    if (seat === me) { this.look(1 - me, true); this.g.renderViewBtns(); this.g.hint('Fire at their sea'); return; }
    if (c < 0) return;
    if (!this.firing()) { this.g.hint('Wait for your turn'); return; }
    if (this.shotAt(c)) { this.g.hint('You already fired there'); return; }
    this.g.act({ c });
  }

  // ---------- a controller: the D-pad moves a square on the sea in play, A acts, B lets go, RB turns the ship ----------
  padSea() { const me = this.me(); return this.v && this.v.ph === 'place' ? me : 1 - Math.max(0, me); }
  padMove(dx, dy) {
    const seat = this.padSea();
    if (seat < 0) return;
    if (this.cur < 0) this.cur = 44;
    // screen-right / screen-up from where I sit
    const k = this.me() === 1 ? -1 : 1, p = cellPos(seat, this.cur % N, Math.floor(this.cur / N));
    const c = cellAtWorld(seat, { x: p.x + k * dx * S, z: p.z - k * dy * S });
    if (c >= 0) this.cur = c;
    this.hoverCell = -1;
    this.drawGhost();
  }
  padPress() {
    if (this.cur < 0) { this.padMove(0, 0); return; }
    if (this.placing()) {
      if (this.sel >= 0) { this.putDown(this.cur); return; }
      const i = this.localAt(this.cur);
      this.select(i >= 0 ? i : this.local.findIndex(x => !x));
      return;
    }
    this.shoot(this.padSea(), this.cur);
  }
  padBack() { if (this.sel >= 0) { this.sel = -1; this.drawShips(); this.drawGhost(); this.g.renderViewBtns(); } else { this.cur = -1; this.drawGhost(); } }
  padAlt() { if (this.placing()) this.ready(); }
  moveList() { return null; }

  // ---------- a shot: the shell arcs over from the firing side, then a splash or a burst ----------
  fire(e) {
    const seat = 1 - e.by, c = e.c, p = cellPos(seat, c % N, Math.floor(c / N));
    const from = new THREE.Vector3(0, SEA_Y + 0.6, Z0[e.by]), to = new THREE.Vector3(p.x, SEA_Y + 0.05, p.z);
    this.hidePeg = { seat, c };
    const shell = new THREE.Mesh(this.fxGeo.ball, this.shellMat);
    shell.scale.setScalar(0.07); shell.castShadow = true;
    this.root.add(shell);
    this.g.sfx('fire');
    this.g.anims.add(0.65, (k) => {
      shell.position.lerpVectors(from, to, k);
      shell.position.y += Math.sin(Math.PI * k) * 3.2;
    }, () => {
      this.root.remove(shell);
      this.hidePeg = null;
      this.drawPegs();
      if (e.hit) { this.burst(to); this.g.sfx(e.sunk >= 0 ? 'sink' : 'hit'); } else { this.splash(to); this.g.sfx('splash'); }
    });
  }
  // an effect mesh with its own material, faded by update()
  puff(color, add, pos, r0, r1, rise, life, opacity) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending });
    const m = new THREE.Mesh(this.fxGeo.ball, mat);
    m.position.copy(pos); m.scale.setScalar(r0);
    m.userData.fx = { t: 0, life, r0, r1, rise, o: opacity, y: pos.y };
    this.root.add(m);
    this.live.push(m);
    return m;
  }
  splash(at) {
    for (let k = 0; k < 7; k++) {
      const a = k / 7 * Math.PI * 2, p = at.clone(); p.x += Math.cos(a) * 0.08; p.z += Math.sin(a) * 0.08;
      const m = this.puff(0xe8f4ff, false, p, 0.05, 0.03, 0.9 + Math.random() * 0.5, 0.7, 0.9);
      m.userData.fx.arc = true;
    }
    const ring = new THREE.Mesh(this.fxGeo.ring, new THREE.MeshBasicMaterial({ color: 0xdff2ff, transparent: true, opacity: 0.7, depthWrite: false }));
    ring.position.copy(at); ring.position.y = SEA_Y + 0.01; ring.scale.setScalar(0.1);
    ring.userData.fx = { t: 0, life: 0.9, r0: 0.1, r1: 0.45, rise: 0, o: 0.7, y: ring.position.y };
    this.root.add(ring); this.live.push(ring);
  }
  burst(at) {
    this.puff(0xffb040, true, at, 0.08, 0.55, 0.1, 0.45, 1);
    this.puff(0xff5a20, true, at, 0.05, 0.35, 0.2, 0.6, 0.8);
    for (let k = 0; k < 6; k++) {
      const p = at.clone(); p.x += (Math.random() - 0.5) * 0.2; p.z += (Math.random() - 0.5) * 0.2;
      const m = this.puff(0x3a3633, false, p, 0.06, 0.28 + Math.random() * 0.15, 1.2 + Math.random() * 0.8, 1.6 + Math.random() * 0.6, 0.55);
      m.userData.fx.t = -k * 0.08;
    }
  }

  update(t, dt = 0.016) {
    this.marks.pulse(t);
    // sunk ships settle
    for (const seat of [0, 1]) for (const m of this.ships[seat]) {
      if (!m || !m.visible) continue;
      const u = m.userData;
      if (u.wait > 0) { u.wait -= dt; continue; }
      if (Math.abs(u.goal - u.k) > 0.001) this.pose(m, u.k + (u.goal - u.k) * Math.min(1, dt * 1.6));
      // afloat ships rock a little
      else if (!u.sunk) { m.position.y = SEA_Y + Math.sin(t * 1.3 + u.ship * 1.7 + seat) * 0.008; m.rotation.z = Math.sin(t * 0.9 + u.ship) * 0.012; }
    }
    if (this.ghost) this.ghost.position.y = SEA_Y + 0.05 + Math.sin(t * 3) * 0.02;
    // the effects fade out
    for (let i = this.live.length - 1; i >= 0; i--) {
      const m = this.live[i], f = m.userData.fx;
      f.t += dt;
      if (f.t < 0) { m.visible = false; continue; }
      m.visible = true;
      const k = Math.min(1, f.t / f.life);
      m.scale.setScalar(f.r0 + (f.r1 - f.r0) * k);
      m.position.y = f.arc ? f.y + Math.sin(Math.PI * k) * f.rise * 0.5 : f.y + f.rise * k;
      m.material.opacity = f.o * (1 - k);
      if (k >= 1) { this.root.remove(m); m.material.dispose(); this.live.splice(i, 1); }
    }
  }
  dispose() {
    for (const m of this.live) m.material.dispose();
    this.marks.dispose();
    for (const x of this.owned) x.dispose();
    this.g.scene.remove(this.root);
  }
}
