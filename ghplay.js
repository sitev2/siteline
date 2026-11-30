// Green Hills on each screen (ghhost.js runs the clock and the things that come at night): the sky and the light
// through the day and the night, the low rumble from the sky before dark, and them — tall black shapes you hardly see,
// with red eyes you always do (they drop out of the sky with their eyes streaking down). Our own design.
import * as THREE from 'three';
import * as sfx from './audio.js';
import { GH_CLOCK, ghPhaseLen } from './ghhost.js';
import { SUN_NOON } from './ghview.js';

const MAX = 64;                  // the most there ever are
const TRAIL = 3;                 // points trailing above the eyes while they fall
const smooth = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };

// one tall thin figure, merged (stood at the origin facing −z)
function figureGeometry() {
  const parts = [];
  const add = (g, x, y, z, rx = 0, rz = 0) => { g.rotateX(rx); g.rotateZ(rz); g.translate(x, y, z); parts.push(g.index ? g.toNonIndexed() : g); };
  add(new THREE.CapsuleGeometry(0.2, 0.78, 3, 8), 0, 1.36, 0);                                 // the body
  add(new THREE.SphereGeometry(0.15, 10, 8), 0, 2.02, -0.03);                                // the head
  add(new THREE.CapsuleGeometry(0.055, 0.95, 2, 6), -0.29, 1.2, -0.05, 0.12, 0.08);           // long arms
  add(new THREE.CapsuleGeometry(0.055, 0.95, 2, 6), 0.29, 1.2, -0.05, 0.12, -0.08);
  add(new THREE.CapsuleGeometry(0.07, 0.86, 2, 6), -0.11, 0.5, 0);                            // legs
  add(new THREE.CapsuleGeometry(0.07, 0.86, 2, 6), 0.11, 0.5, 0);
  let n = 0;
  for (const p of parts) n += p.attributes.position.count;
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) { pos.set(p.attributes.position.array, o * 3); nor.set(p.attributes.normal.array, o * 3); o += p.attributes.position.count; p.dispose(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return g;
}

export class GhClient {
  constructor(game, st) {
    this.g = game;
    this.level = game.world.def.gh.level;
    this.ph = (st && st.ph) || 'day'; this.t = (st && st.t) || 0; this.n = (st && st.n) || 0;
    this.snaps = [];                           // [{ at, m }] the host's updates (10 a second at night)
    this.prev = [];                            // each one's last state and where it was (for landings, steps)
    this.stepAt = new Map();
    // the bodies (black, only seen in a torch beam) and the eyes (red, seen from anywhere, through the dark)
    this.body = new THREE.InstancedMesh(figureGeometry(), new THREE.MeshLambertMaterial({ color: '#060606' }), MAX);
    this.body.frustumCulled = false; this.body.count = 0;
    const n = MAX * (2 + TRAIL);
    this.eyePos = new Float32Array(n * 3); this.eyeA = new Float32Array(n);
    const eg = new THREE.BufferGeometry();
    eg.setAttribute('position', new THREE.BufferAttribute(this.eyePos, 3));
    eg.setAttribute('aA', new THREE.BufferAttribute(this.eyeA, 1));
    this.eyes = new THREE.Points(eg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
      uniforms: { uScale: { value: 400 } },
      vertexShader: `attribute float aA; uniform float uScale; varying float vA;
        void main() { vA = aA; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = aA <= 0.0 ? 0.0 : max(4.5, 0.34 * uScale / -mv.z); }`,
      fragmentShader: `varying float vA;
        void main() { vec2 q = gl_PointCoord - 0.5; float r = length(q) * 2.0; if (r > 1.0) discard;
          float core = smoothstep(0.3, 0.0, r), halo = pow(1.0 - r, 2.6);
          gl_FragColor = vec4(vec3(1.0, 0.07, 0.03) * halo * 1.2 + vec3(1.0, 0.55, 0.45) * core, 1.0) * vA; }`,
    }));
    this.eyes.frustumCulled = false;
    game.scene.add(this.body, this.eyes);
    if (st && st.m) this.onMons(st.m);
    this.wind = !this.darkPh();
    if (!this.wind) sfx.stopAmbience();          // (joined in the dark: no wind)
    this.apply(0);
  }

  darkPh(ph = this.ph) { return ph === 'dusk' || ph === 'night' || ph === 'vanish'; }

  // a new phase of the day (the host says when)
  onTime(m) {
    const was = this.ph;
    this.ph = m.ph; this.t = 0; this.n = m.n;
    const G = this.g;
    if (m.ph === 'warn') sfx.playBR('skyRumble', null, 0, 1.3);      // (the only warning there is)
    if (m.ph === 'dusk') { sfx.stopAmbience(); this.wind = false; }    // (the wind dies as the sun drops)
    if (m.ph === 'dawn') { this.snaps = []; this.body.count = 0; this.eyeA.fill(0); this.eyes.geometry.attributes.aA.needsUpdate = true; }
    if (m.ph === 'day' && was !== 'day' && !this.wind) { this.wind = true; sfx.startAmbience('greenhills', false, { x: G.world.width / 2, z: G.world.depth / 2 }, Math.max(G.world.width, G.world.depth) * 0.6); }
  }
  onMons(m) { this.snaps.push({ at: performance.now(), m }); if (this.snaps.length > 6) this.snaps.shift(); }

  // the sun's height and how light it is, through the day and the night
  light() {
    const f = this.t / Math.max(0.01, ghPhaseLen(this.ph, this.level)), low = -0.3;
    if (this.ph === 'dusk') { const e = SUN_NOON - (SUN_NOON - low) * f * f; return { elev: e, k: Math.pow(1 - smooth(f * 1.05), 1.3), warm: Math.sin(Math.PI * Math.min(1, f * 1.1)) }; }
    if (this.ph === 'dawn') { const e = low + (SUN_NOON - low) * (1 - (1 - f) * (1 - f)); return { elev: e, k: smooth(f * 1.1 - 0.05), warm: Math.sin(Math.PI * f) * 0.8 }; }
    if (this.darkPh()) return { elev: low, k: 0, warm: 0 };
    return { elev: SUN_NOON, k: 1, warm: 0 };
  }

  apply() {
    const L = this.light(), ud = this.g.builtMap.group.userData;
    if (ud.setSun) ud.setSun(L.elev, L.k, L.warm);
    // (the sky's reflections on glass, suits… go with the daylight)
    this.g.scene.environmentIntensity = 0.6 * L.k;
    this.k = L.k;
    // (the closet door's slats let a little daylight through; none at night)
    if (this.closetEl === undefined) this.closetEl = document.getElementById('gh-closet');
    if (this.closetEl) this.closetEl.style.setProperty('--slat', (0.035 * L.k).toFixed(4));
  }

  update(dt) {
    this.t += dt;
    this.apply();
    this.drawThem(dt);
  }

  // them: where the host last said, 0.12 s behind (so there are two updates to go between), eyes and bodies
  drawThem(dt) {
    const S = this.snaps;
    if (!S.length || !this.darkPh() && this.ph !== 'dawn') { if (this.body.count) { this.body.count = 0; this.eyeA.fill(0); this.eyes.geometry.attributes.aA.needsUpdate = true; } return; }
    const at = performance.now() - 120;
    let a = S[0], b = S[S.length - 1];
    for (let i = S.length - 1; i >= 0; i--) if (S[i].at <= at) { a = S[i]; b = S[i + 1] || S[i]; break; }
    const k = b.at > a.at ? Math.max(0, Math.min(1, (at - a.at) / (b.at - a.at))) : 1;
    const A = a.m, B = b.m, n = Math.min(MAX, Math.floor(B.length / 5));
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), SC = new THREE.Vector3(1, 1, 1), E = new THREE.Euler();
    const cam = this.g.camera.position, me = this.g.me, now = performance.now() / 1000;
    let shown = 0;
    const steps = [];
    for (let i = 0; i < n; i++) {
      const j = i * 5, st = B[j + 4];
      const ax = (A[j] ?? B[j]) / 10, ay = (A[j + 1] ?? B[j + 1]) / 10, az = (A[j + 2] ?? B[j + 2]) / 10;
      const x = ax + (B[j] / 10 - ax) * k, y = ay + (B[j + 1] / 10 - ay) * k, z = az + (B[j + 2] / 10 - az) * k;
      let yaw = (A[j + 3] ?? B[j + 3]) / 100, dy = B[j + 3] / 100 - yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); yaw += dy * k;
      const pv = this.prev[i] || (this.prev[i] = { st, x, z, d: 0 });
      // (landed: a heavy blow into the turf, for those near enough)
      if (pv.st === 1 && st === 2 && Math.hypot(x - cam.x, z - cam.z) < 90) sfx.playBR('ghLand', { x, y, z }, this.g.occlusion(x, y + 1, z), 1.2);
      const moved = Math.hypot(x - pv.x, z - pv.z);
      pv.d += moved; pv.st = st; pv.x = x; pv.z = z;
      const base = i * (2 + TRAIL);
      if (st === 0 || st === 3) { for (let q = 0; q < 2 + TRAIL; q++) this.eyeA[base + q] = 0; continue; }
      // the body: leaning into the run, bobbing a little
      const speed = dt > 0 ? moved / dt : 0, lean = Math.min(0.35, speed * 0.04);
      E.set(-lean, yaw, 0, 'YXZ'); Q.setFromEuler(E);
      P.set(x, y + (st === 2 ? Math.abs(Math.sin(now * 9 + i)) * 0.04 * Math.min(1, speed / 3) : 0), z);
      this.body.setMatrixAt(shown++, M.compose(P, Q, SC));
      // the eyes: two red points just in front of its face
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw), rx = Math.cos(yaw), rz = -Math.sin(yaw), hy = y + 2.03 - lean * 0.25;
      for (const [q, s] of [[0, -1], [1, 1]]) {
        const o = (base + q) * 3;
        this.eyePos[o] = x + fx * (0.13 + lean * 0.3) + rx * 0.065 * s; this.eyePos[o + 1] = hy; this.eyePos[o + 2] = z + fz * (0.13 + lean * 0.3) + rz * 0.065 * s;
        this.eyeA[base + q] = this.ph === 'vanish' ? 0.7 : 1;
      }
      // falling: a short streak of red above them
      for (let q = 0; q < TRAIL; q++) {
        const o = (base + 2 + q) * 3;
        this.eyePos[o] = x; this.eyePos[o + 1] = hy + (q + 1) * 0.9; this.eyePos[o + 2] = z;
        this.eyeA[base + 2 + q] = st === 1 ? 0.55 - q * 0.15 : 0;
      }
      // footsteps of the ones close by (fast, heavy)
      if (st === 2 && pv.d > 1.7) { pv.d = 0; const dd = Math.hypot(x - cam.x, z - cam.z); if (dd < 30) steps.push({ dd, x, y, z }); }
    }
    this.body.count = shown;
    this.body.instanceMatrix.needsUpdate = true;
    this.eyes.geometry.attributes.position.needsUpdate = true;
    this.eyes.geometry.attributes.aA.needsUpdate = true;
    this.eyes.material.uniforms.uScale.value = (this.g.viewH || window.innerHeight) / (2 * Math.tan(this.g.camera.fov * Math.PI / 360));
    steps.sort((p, q) => p.dd - q.dd);
    for (const s of steps.slice(0, 3)) sfx.playMonsterStep({ x: s.x, y: s.y, z: s.z }, this.g.occlusion(s.x, s.y + 1, s.z), true);
    // how close the nearest one is: the heartbeat and the screen's unease (brfx updateDread reads monsterDist)
    let near = Infinity;
    for (let i = 0; i < n; i++) { const st = B[i * 5 + 4]; if (st === 2) near = Math.min(near, Math.hypot(B[i * 5] / 10 - me.pos.x, B[i * 5 + 2] / 10 - me.pos.z)); }
    this.near = near;
    // your heart: faster and louder the closer one is
    if (me.alive && near < 22 && now >= (this.heartAt || 0)) { const kk = 1 - near / 22; sfx.playHeart(kk); this.heartAt = now + 1.05 - 0.68 * kk; }
  }

  destroy() {
    this.g.scene.remove(this.body, this.eyes);
    this.body.geometry.dispose(); this.eyes.geometry.dispose();
    this.g.scene.environmentIntensity = 0.6;
  }
}
