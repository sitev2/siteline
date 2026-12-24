// Who is who in a replay (owner's request, v15.2: "make it so you can distinguish the player"). Two things, for as long as
// `on` (the button "Names and outlines" in the list of cameras, or N):
// - a thin line round everybody in their team's colour, white and thicker round the one you are watching. Not through walls: it is
//   the body once more, a few pixels bigger, seen from its inside and drawn a little behind itself, so only its edge shows. It
//   hangs on the parts of the body, so a ragdoll keeps it.
// - names over their heads, as big from far away as from close up: the one you are watching has a plate with an arrow ("You" if it
//   is you), the others only their name. The last kill once more shows two: who did it and whom.
// Through somebody's eyes there are only the lines, and the names they saw in the match (game.js).
import * as THREE from './three.module.js';
import { TEAM_COLORS } from './models.js';
import { EYE } from './world.js';
import { icon } from './icons.js';

const LINE = 2, STAR = 3.4;        // how thick (pixels, on a screen 720 high)
const BACK = 0.25;                 // m the line is drawn behind the body: what is closer behind it hides it (the floor at their feet)
const WHITE = '#ffffff';
const KEEP = 'siteline-rp-marks';
const css = (r) => (TEAM_COLORS[r.team] || TEAM_COLORS.ffa).css;

const VERT = `
  uniform float px;
  void main() {
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    float m = clamp(px * -p.z * 2.0 / (projectionMatrix[1][1] * 720.0), 0.003, 0.16);
    p.xyz += normalize(normalMatrix * normal) * m;
    gl_Position = projectionMatrix * p;
    vec4 q = projectionMatrix * vec4(p.xy, p.z - ${BACK.toFixed(2)}, 1.0);
    gl_Position.z = q.z / q.w * gl_Position.w;
  }`;
const FRAG = `
  uniform vec3 tint;
  void main() {
    gl_FragColor = vec4(tint, 1.0);
    #include <colorspace_fragment>
  }`;

// one shape for a whole part of the body (every mesh in it but the hands, which move by themselves), its corners pushed out evenly: without that the line has gaps at every edge
function hull(seg, hands) {
  const P = [], N = [], v = new THREE.Vector3(), inv = new THREE.Matrix4().copy(seg.matrixWorld).invert(), M = new THREE.Matrix4();
  const each = (o, f) => { if (hands.includes(o)) return; f(o); for (const c of o.children) each(c, f); };
  each(seg, o => {
    if (!o.isMesh || !o.geometry.attributes.position || o.userData.rim) return;
    const a = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : a.count, at = P.length / 3;
    M.multiplyMatrices(inv, o.matrixWorld);
    const turned = M.determinant() < 0;
    for (let i = 0; i < n; i++) {
      const k = turned && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i;      // (a mirrored part: its triangles the right way round)
      v.fromBufferAttribute(a, ix ? ix.getX(k) : k).applyMatrix4(M); P.push(v.x, v.y, v.z);
    }
    // the way out at every corner: of all the sides that meet there
    const sum = new Map(), key = (i) => `${Math.round(P[i * 3] * 2000)},${Math.round(P[i * 3 + 1] * 2000)},${Math.round(P[i * 3 + 2] * 2000)}`, end = P.length / 3;
    for (let i = at; i < end; i += 3) {
      const [ax, ay, az, bx, by, bz, cx, cy, cz] = P.slice(i * 3, i * 3 + 9), ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      for (let j = i; j < i + 3; j++) { const q = key(j), s = sum.get(q) || sum.set(q, [0, 0, 0]).get(q); s[0] += nx; s[1] += ny; s[2] += nz; }
    }
    for (let i = at; i < end; i++) { const s = sum.get(key(i)), l = Math.hypot(...s) || 1; N.push(s[0] / l, s[1] / l, s[2] / l); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}

export class Marks {
  constructor(game, layer) {
    this.g = game; this.layer = layer; this.tags = new Map(); this.shapes = new Map(); this.lines = new Map(); this.v = new THREE.Vector3(); this.dir = new THREE.Vector3();
    try { this.on = localStorage.getItem(KEEP) !== '0'; } catch (e) { this.on = true; }
    layer.replaceChildren();
  }
  toggle() { this.on = !this.on; try { localStorage.setItem(KEEP, this.on ? '1' : '0'); } catch (e) { /* not kept */ } return this.on; }

  // ---- the lines ----
  line(r) {
    let L = this.lines.get(r.id);
    if (!L) {
      const u = { tint: { value: new THREE.Color() }, px: { value: LINE } };
      this.lines.set(r.id, L = { u, mat: new THREE.ShaderMaterial({ uniforms: u, vertexShader: VERT, fragmentShader: FRAG, side: THREE.BackSide, toneMapped: false }) });
    }
    // (a player's model is built anew when the sides swap)
    if (L.model !== r.model) {
      L.model = r.model;
      r.model.root.updateMatrixWorld(true);
      for (const [name, { seg }] of Object.entries(r.model.rag)) {
        const key = `${r.team}|${name}`;
        if (!this.shapes.has(key)) this.shapes.set(key, hull(seg, [r.model.armL.hand, r.model.armR.hand]));
        const m = new THREE.Mesh(this.shapes.get(key), L.mat);
        m.userData.rim = true; m.castShadow = m.receiveShadow = false;
        seg.add(m);
      }
    }
    return L;
  }

  // ---- once a picture, when the camera and everybody are where they will be drawn ----
  update() {
    const g = this.g, C = g.cams, cut = g.track.cuts[g.c], cam = g.camera, eyes = C.eyes, H = C.kind === 'kill' || C.clean ? cut.hold : null, W = g.viewW, V = g.viewH, big = Math.max(1, Math.min(1.5, V / 720));
    cam.updateMatrixWorld();
    const ahead = cam.getWorldDirection(this.dir);
    const seen = new Set();
    for (const r of g.remotes.values()) {
      if (!r.model || !r.model.rag || !r.buf.length) continue;
      const star = r.id === g.watch, L = this.line(r);
      L.mat.visible = this.on;
      L.u.px.value = star ? STAR : LINE; L.u.tint.value.set(star ? WHITE : css(r));
      // ---- the name ----
      const hit = !!H && H.victim === r.id && C.kind === 'kill', fell = hit && !r.alive ? g.ragdolls.chestOf(r.id) : null, down = !!fell && g.p > cut.p0 + H.t - cut.from + H.ms;      // (not before the bullet has arrived)
      if (!this.on || eyes || !(r.alive || fell) || (C.clean && !star && !hit)) continue;
      const v = fell ? this.v.set(fell.x, fell.y + 0.55, fell.z) : this.v.set(r.rp.x, r.rp.y + EYE + 0.36, r.rp.z), d = v.distanceTo(cam.position);
      if (d < (C.kind === 'intro' ? 2.4 : 1.15)) continue;      // (flying into their head)
      const behind = v.clone().sub(cam.position).dot(ahead) < 0.1;
      v.project(cam);
      const x = (v.x + 1) / 2 * W, y = (1 - v.y) / 2 * V;
      if (behind || x < -60 || x > W + 60 || y < -20 || y > V + 40) continue;
      // (never on top of the score in the middle at the top; a plate moves down from it, another name goes)
      const main = star || hit, bar = !C.clean && Math.abs(x - W / 2) < 175 && y < 116;
      if (!main && (bar || y < 22)) continue;
      seen.add(r.id);
      let T = this.tags.get(r.id);
      if (!T) { const e = document.createElement('div'); this.layer.append(e); this.tags.set(r.id, T = { e, key: '' }); }
      const me = r.id === g.rec.myId, hidden = !star && !hit && !C.high && !C.sees(cam.position, { x: r.rp.x, y: r.rp.y + EYE, z: r.rp.z }), key = `${star}|${hit}|${down}|${r.team}|${r.name}|${hidden}`;
      if (T.key !== key) {
        T.key = key;
        T.e.className = `rp-tag${star ? ' star' : hit ? ' hit' : ''}${hidden ? ' far' : ''}`;
        T.e.style.setProperty('--team', css(r));
        T.e.innerHTML = down ? icon('skull') : ''; T.e.append(me ? 'You' : r.name);
      }
      T.e.style.transform = `translate(${x.toFixed(1)}px, ${(main ? Math.max(bar ? 116 : 40, y) : y).toFixed(1)}px) translate(-50%, -100%) scale(${big})`;
      T.e.style.display = '';
    }
    for (const [id, T] of this.tags) if (!seen.has(id)) T.e.style.display = 'none';
  }
  destroy() { this.layer.replaceChildren(); for (const s of this.shapes.values()) s.dispose(); for (const L of this.lines.values()) L.mat.dispose(); }
}
