// The practice range's spray wall: a marked board a few metres in front of where you start.
// Bullet holes from your spray stay on it (until you reload or switch guns), and beside them a faint
// outline of the gun's ideal pattern (where the bullets go if you don't pull the mouse at all), drawn from
// the same tables the shots use (`patternAt` in weapons.js). Visual only: nobody else sees it, the host
// never hears of it, and it doesn't stop players or bots (bullets that hit it stop there on your screen).
// Settings: `settings.practice.sprayGuide` (Practice menu "Show the gun's ideal pattern on the spray wall").
import * as THREE from 'three';
import { patternAt } from './weapons.js';

const W = 3.2, H = 3.4;          // the board, metres
const BOTTOM = 0.25;             // its lower edge above the ground
const DIST = 8;                  // how far in front of you it stands (less where a wall is closer)
const MAX_HOLES = 240;

function boardTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = Math.round(512 * H / W);
  const g = c.getContext('2d'), px = c.width / W;
  g.fillStyle = '#d9d4c7'; g.fillRect(0, 0, c.width, c.height);
  // a 25 cm grid, every metre stronger
  for (let m = 0; m <= W + 0.001; m += 0.25) {
    g.fillStyle = Math.abs(m % 1) < 0.01 ? 'rgba(60,60,70,.45)' : 'rgba(60,60,70,.18)';
    g.fillRect(Math.round(m * px) - 1, 0, 2, c.height);
  }
  for (let m = 0; m <= H + 0.001; m += 0.25) {
    g.fillStyle = Math.abs(m % 1) < 0.01 ? 'rgba(60,60,70,.45)' : 'rgba(60,60,70,.18)';
    g.fillRect(0, c.height - Math.round(m * px) - 1, c.width, 2);
  }
  // hazard stripes round the edge
  const b = 14;
  g.save();
  g.beginPath(); g.rect(0, 0, c.width, c.height); g.rect(b, b, c.width - 2 * b, c.height - 2 * b); g.clip('evenodd');
  g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#e8b21c';
  for (let x = -c.height; x < c.width + c.height; x += 28) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 14, 0); g.lineTo(x + 14 - c.height, c.height); g.lineTo(x - c.height, c.height); g.fill(); }
  g.restore();
  // the label and the aiming mark (eye height: where the first bullet goes if you aim straight ahead)
  g.fillStyle = '#1b1b1b'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center';
  g.fillText('SPRAY WALL', c.width / 2, b + 30);
  return c;
}

function holeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 4, 32, 32, 30);
  r.addColorStop(0, 'rgba(10,8,6,1)'); r.addColorStop(0.45, 'rgba(20,16,12,1)'); r.addColorStop(0.6, 'rgba(90,70,50,.7)'); r.addColorStop(1, 'rgba(90,70,50,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  return c;
}

export class SprayWall {
  // world: the World (to find room in front of you); x, y, z: your feet; yaw: the way you face
  constructor(scene, world, x, y, z, yaw) {
    this.scene = scene;
    this.group = new THREE.Group();
    // stand it where you can see all of it: the way you face first, else turned towards more room; as far as DIST
    const eye = y + 1.6;
    const clear = (a, d) => {
      const dx = -Math.sin(a), dz = -Math.cos(a), rx = -dz, rz = dx;
      for (const s of [-0.5, 0, 0.5]) for (const h of [0.6, 1.6, 2.8]) {
        const px = x + dx * d + rx * s * W, pz = z + dz * d + rz * s * W, py = y + BOTTOM + h;
        const ex = px - x, ey = py - eye, ez = pz - z, len = Math.hypot(ex, ey, ez);
        const tr = world.trace(x, eye, z, ex / len, ey / len, ez / len, len + 0.5);
        if (tr.solid && tr.t < len + 0.3) return false;
      }
      return true;
    };
    let best = null;
    search: for (const d of [DIST, 7, 6, 5, 4]) {
      for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, Math.PI / 2, -Math.PI / 2, 2.2, -2.2, Math.PI]) {
        if (clear(yaw + turn, d)) { best = { d, dx: -Math.sin(yaw + turn), dz: -Math.cos(yaw + turn) }; break search; }
      }
    }
    if (!best) best = { d: 4, dx: -Math.sin(yaw), dz: -Math.cos(yaw) };
    const d = best.d;
    const cx = x + best.dx * d, cz = z + best.dz * d;
    const gy = world.groundAt ? world.groundAt(cx, cz, 0.3, y + 0.5) : y;
    this.c = new THREE.Vector3(cx, (Number.isFinite(gy) ? gy : y) + BOTTOM + H / 2, cz);
    this.n = new THREE.Vector3(-best.dx, 0, -best.dz);                    // faces you
    this.r = new THREE.Vector3(this.n.z, 0, -this.n.x);                   // its right, seen from in front
    // the board, a frame and two legs
    const tex = new THREE.CanvasTexture(boardTexture());
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshLambertMaterial({ map: tex }));
    const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, H + 0.1, 0.08), new THREE.MeshLambertMaterial({ color: 0x3a3a3e }));
    back.position.z = -0.045;
    const legMat = new THREE.MeshLambertMaterial({ color: 0x2a2a2a });
    for (const s of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.1, BOTTOM + 0.3, 0.6), legMat);
      leg.position.set(s * (W / 2 - 0.25), -H / 2 - BOTTOM / 2 + 0.15, -0.2);
      this.group.add(leg);
    }
    this.group.add(back, board);
    this.group.position.copy(this.c);
    this.group.rotation.y = Math.atan2(this.n.x, this.n.z);
    // holes: one instanced quad
    const hm = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(holeTexture()), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.holes = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.07), hm, MAX_HOLES);
    this.holes.count = 0;
    this.holes.frustumCulled = false;
    this.group.add(this.holes);
    this.nHoles = 0;
    // the ideal pattern: dots joined by a line
    this.guideMat = new THREE.LineBasicMaterial({ color: 0x1f6fd0, transparent: true, opacity: 0.55, depthWrite: false });
    this.dotMat = new THREE.MeshBasicMaterial({ color: 0x1f6fd0, transparent: true, opacity: 0.45, depthWrite: false });
    this.guide = new THREE.Group();
    this.group.add(this.guide);
    this.guideOn = true;
    scene.add(this.group);
    this.spray = null;      // { o, yaw, pitch, w } of the current spray's first bullet
  }

  // distance along the ray (origin o, direction dir) to the board's face, or Infinity
  hit(ox, oy, oz, dx, dy, dz) {
    const n = this.n, den = dx * n.x + dy * n.y + dz * n.z;
    if (den > -1e-4) return Infinity;
    const t = ((this.c.x - ox) * n.x + (this.c.y - oy) * n.y + (this.c.z - oz) * n.z) / den;
    if (t <= 0) return Infinity;
    const lx = ox + dx * t - this.c.x, ly = oy + dy * t - this.c.y, lz = oz + dz * t - this.c.z;
    const u = lx * this.r.x + lz * this.r.z;
    return Math.abs(u) <= W / 2 && Math.abs(ly) <= H / 2 ? t : Infinity;
  }

  // board coordinates (u right, v up from its middle) of a world point
  local(x, y, z) { return [(x - this.c.x) * this.r.x + (z - this.c.z) * this.r.z, y - this.c.y]; }

  addHole(x, y, z) {
    const [u, v] = this.local(x, y, z);
    const i = this.nHoles % MAX_HOLES;
    const m = new THREE.Matrix4().makeRotationZ(Math.random() * 6.28).setPosition(u, v, 0.004);
    this.holes.setMatrixAt(i, m);
    this.nHoles++;
    this.holes.count = Math.min(MAX_HOLES, this.nHoles);
    this.holes.instanceMatrix.needsUpdate = true;
  }

  // a bullet was fired (before the recoil moved on). newSpray: the gun's spray had fully reset.
  shot(w, ox, oy, oz, yaw, pitch, newSpray) {
    if (this.pending) this.clear();
    if (!w.auto || !w.recoilPattern) return;
    if (newSpray || !this.spray || this.spray.w !== w) { this.spray = { o: [ox, oy, oz], yaw, pitch, w }; this.drawGuide(); }
  }

  // the ideal pattern from the spray's first bullet, moved to one side of it so the two can be compared
  drawGuide() {
    for (const c of [...this.guide.children]) { this.guide.remove(c); c.geometry.dispose(); }
    const s = this.spray;
    if (!s) return;
    const pts = [];
    const w = s.w, n = w.recoilPattern.length;
    for (let i = 0; i < n; i++) {
      const [ry, rp] = patternAt(w, i);
      const p = s.pitch + rp, y = s.yaw - ry;
      const dx = -Math.sin(y) * Math.cos(p), dy = Math.sin(p), dz = -Math.cos(y) * Math.cos(p);
      const t = this.hitPlane(s.o[0], s.o[1], s.o[2], dx, dy, dz);
      if (!Number.isFinite(t)) return;
      pts.push(this.local(s.o[0] + dx * t, s.o[1] + dy * t, s.o[2] + dz * t));
    }
    // beside the holes: to the right of them, or to the left where the right would run off the board
    const minU = Math.min(...pts.map(p => p[0])), maxU = Math.max(...pts.map(p => p[0]));
    const gap = (maxU - minU) + 0.35;
    const shift = pts[0][0] + gap + (maxU - pts[0][0]) <= W / 2 - 0.1 ? gap : -gap;
    const verts = pts.map(([u, v]) => new THREE.Vector3(Math.max(-W / 2, Math.min(W / 2, u + shift)), Math.min(H / 2, v), 0.003));
    this.guide.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(verts), this.guideMat));
    const dot = new THREE.CircleGeometry(0.022, 10);
    const dots = new THREE.InstancedMesh(dot, this.dotMat, verts.length);
    verts.forEach((v, i) => dots.setMatrixAt(i, new THREE.Matrix4().makeScale(i === 0 ? 1.8 : 1, i === 0 ? 1.8 : 1, 1).setPosition(v.x, v.y, 0.0035)));
    this.guide.add(dots);
    this.guide.visible = this.guideOn;
  }

  // the board's plane without the edges (the guide may start off the board's middle)
  hitPlane(ox, oy, oz, dx, dy, dz) {
    const n = this.n, den = dx * n.x + dy * n.y + dz * n.z;
    if (den > -1e-4) return Infinity;
    return ((this.c.x - ox) * n.x + (this.c.y - oy) * n.y + (this.c.z - oz) * n.z) / den;
  }

  setGuide(on) { this.guideOn = !!on; this.guide.visible = this.guideOn; }

  // reloading or switching guns wipes the board. later: at your next shot (a reload because the magazine ran
  // out leaves the spray up so you can look at it first)
  clear(later = false) {
    if (later) { this.pending = true; return; }
    this.pending = false;
    this.nHoles = 0; this.holes.count = 0;
    this.spray = null;
    this.drawGuide();
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
}
