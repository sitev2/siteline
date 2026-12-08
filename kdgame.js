// Kingdoms (test account only, for now): the game on your screen. A 3D island seen from above, bright and simple:
// the ground, the sea, trees, rocks, every kingdom's castle and troops. You move the camera round (W A S D, right drag /
// one finger, wheel / pinch to zoom, Q / E or a two-finger twist to turn), place your castle in the setup phase, select
// troops (click, box, double click, the army button), send them places, train more at your castle, and talk (chat + quick
// messages). Clicking any troop or castle shows its stats.
// Everything is decided by the host (kdhost.js); this only draws it and sends orders.
// Its HUD: the #kdm root and its kd-* classes (style.css).
import * as THREE from 'three';
import { loadKdMap, heightAt, castleOk, inMap, KD_SIZE, CASTLE_R, CASTLE_GAP, kdMapName } from './kdmap.js';
import { KD, KD_COLORS, KD_SAYS, unh8 } from './kdhost.js';
import { KD_UNITS, KD_UNIT_IDS, ST_NAME } from './kdunits.js';
import { TroopView, UNIT_SCALE } from './kdmodels.js';
import { buildKdWorld, makeCastle, makeGroundRing } from './kdview.js';
import { PostFX } from './post.js';
import { resolveGraphics } from './graphics.js';
import { icon } from './icons.js';
import * as sfx from './audio.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const clock = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
// the camera: how far it may zoom (metres from what it looks at)
const ZOOM_MIN = 22, ZOOM_MAX = 260;
const DRAG = 7;          // px a press may move and still count as a tap
const PLURAL = { worker: 'workers', swordsman: 'swordsmen', spearman: 'spearmen', archer: 'archers', knight: 'knights' };

export class KingdomsGame {
  constructor({ transport, myId, roster, practice, settings, quality, onPause, kd }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings; this.onPause = onPause;
    this.kdMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.input = { enabled: true, requestLock() {}, destroy() {} };
    this.st = kd || { ph: 'setup', t: 30, c: 0, map: 'crown', kings: [] };
    this.map = loadKdMap(this.st.map);
    this.stAt = this.now();

    // ---- renderer (as the rest of the game) ----
    const G = this.gfx = quality && typeof quality === 'object' ? quality : resolveGraphics(null, !!settings.touch);
    const usePost = G.ao || G.bloom || G.look || G.aa === 'fxaa';
    this.nativeAA = G.aa === 'msaa' && !usePost;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.nativeAA, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.basePR(G));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.setShadows(G);
    this.renderer.autoClear = false;
    this.post = usePost ? new PostFX(this.renderer, { ao: false, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'game-canvas';
    this.canvas.classList.add('kd-canvas');
    document.getElementById('stage').appendChild(this.canvas);
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x92d2f2);
    this.scene.fog = new THREE.Fog(0x9fd8f2, 200, 900);
    this.camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.5, 4000);

    // ---- light: a warm sun with soft shadows, a bright sky ----
    this.scene.add(new THREE.HemisphereLight(0xe6f6ff, 0x6c8f4c, 1.25));
    this.sun = new THREE.DirectionalLight(0xfff0d8, 2.1);
    this.sun.castShadow = this.renderer.shadowMap.enabled;
    this.sun.shadow.bias = -0.0006; this.sun.shadow.normalBias = 0.4;
    this.scene.add(this.sun, this.sun.target);
    this.fitShadow(G);

    // ---- the world ----
    this.world = buildKdWorld(this.map, G);
    this.scene.add(this.world.group);
    this.castles = new Map();       // kingdom index → { model, label, ring }
    this.rings = [];                // setup: where other castles keep you away
    this.ghost = null;
    // the troops (kdmodels.js), what is selected (my troops' ids), and what is being looked at (an enemy troop or a castle)
    this.troops = new TroopView(this.scene, G.shadows !== 'off');
    this.units = new Map();
    this.sel = new Set();
    this.inspect = null;

    // ---- the screen ----
    this.root = document.getElementById('kdm');
    this.root.classList.remove('hidden');
    document.body.classList.add('kd-mode');
    document.body.classList.toggle('touch', !!settings.touch);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.buildHud();
    this.bindInput();
    this.bindChat();
    this.onResize = () => {
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      this.vw = w; this.vh = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      this.root.classList.toggle('kd-narrow', w < 760);
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);

    // ---- the camera: what it looks at (x, z), how it is turned (yaw) and how far away it is ----
    this.cam = { x: KD_SIZE / 2, z: KD_SIZE / 2, y: 1, yaw: 0, dist: 150 };
    this.goal = null;
    this.applyState(this.st, true);
    const me = this.me;
    if (me) { this.cam.x = me.x; this.cam.z = me.z + 8; this.cam.dist = 95; this.cam.yaw = Math.atan2(me.x - KD_SIZE / 2, me.z - KD_SIZE / 2); }
    this.cam.y = Math.max(0, heightAt(this.map, this.cam.x, this.cam.z));
    this.placeCamera();

    sfx.setRoom('beach');
    sfx.startAmbience('beach', false, { x: KD_SIZE / 2, z: KD_SIZE / 2 }, KD_SIZE / 2);
    this.last = performance.now();
    this.t = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    if (this.st.ph === 'setup') this.flash(me ? 'Place your castle' : 'Setup', me ? (this.settings.touch ? 'Tap a spot on the island to move it there, or keep this one' : 'Click a spot on the island to move it there, or keep this one') : 'The match starts soon');
  }

  now() { return performance.now() / 1000; }
  get me() { return (this.st.kings || []).find(k => k.id === this.myId && !k.gone) || null; }
  basePR(G = this.gfx) { return Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))); }
  setShadows(G) {
    const R = this.renderer;
    R.shadowMap.enabled = G.shadows !== 'off';
    R.shadowMap.type = G.shadows === 'high' || G.shadows === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  }
  fitShadow(G) {
    const size = G.shadows === 'ultra' ? 4096 : G.shadows === 'high' || G.shadows === 'medium' ? 2048 : 1024;
    this.sun.castShadow = G.shadows !== 'off';
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.sun.shadow.mapSize.set(size, size);
  }
  onLoaded() {}
  applyGraphics(G) {
    const old = this.gfx || {}, R = this.renderer;
    const changed = (k) => String(old[k]) !== String(G[k]);
    this.gfx = G;
    if (changed('renderScale')) R.setPixelRatio(this.basePR(G));
    if (['bloom', 'look', 'aa'].some(changed)) {
      if (this.post) this.post.dispose();
      const usePost = G.bloom || G.look || G.aa === 'fxaa' || (G.aa === 'msaa' && !this.nativeAA);
      this.post = usePost ? new PostFX(R, { ao: false, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    }
    if (changed('shadows')) {
      this.setShadows(G); this.fitShadow(G);
      this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; });
    }
  }

  // ---------- messages from the host ----------
  applyState(s, first = false) {
    const was = this.st;
    this.st = s;
    this.stAt = this.now();
    if (!first && was.ph !== s.ph && s.ph === 'play') this.clearSetup();
    this.syncCastles();
    if (s.units) this.unitsMsg(s.units);
    if (s.ph === 'setup') this.drawRings();
    this.renderTop(); this.renderList();
    this.selDirty = true;
  }
  onMessage(m) {
    switch (m.t) {
      case 'kd': this.applyState(m.s); return;
      case 'kdt': {
        // the clock (once a second)
        if (m.ph && m.ph !== this.st.ph) { this.st.ph = m.ph; if (m.ph === 'play') this.clearSetup(); }
        this.st.t = m.pt; this.st.c = m.c; this.stAt = this.now();
        return;
      }
      case 'kdu': this.unitsMsg(m.a, m.m, m.r); return;
      case 'kdEv': this.event(m); return;
      case 'chat': if (this.settings.showChat !== false) this.feed(`<b>${esc(m.name)}:</b> ${esc(m.text)}`, 9); return;
      case 'roster': this.roster = m.roster || this.roster; return;
    }
  }
  king(i) { return (this.st.kings || [])[i] || null; }
  nameHTML(k) { return k ? `<span style="color:${KD_COLORS[k.col % KD_COLORS.length]}">${esc(k.name)}</span>` : 'Someone'; }
  event(e) {
    const k = e.n >= 0 ? this.king(e.n) : null;
    switch (e.k) {
      case 'go':
        this.flash(this.st.sandbox ? 'Build freely' : 'The match begins!', this.st.sandbox ? 'No clock, nobody to beat: try things out' : 'Last castle standing wins');
        sfx.playChime(true);
        return;
      case 'bad':
        this.hint('Your castle can\'t go there: it needs dry, flat ground, away from the other castles');
        sfx.playDeny();
        return;
      case 'say': {
        const text = KD_SAYS[e.s] || '';
        if (k) this.bubble(k.i, text);
        this.feed(`${k ? this.nameHTML(k) : `<b>${esc(e.name || 'Someone')}</b>`}: ${esc(text)}`, 7);
        sfx.playClick();
        return;
      }
      case 'left': if (k) this.feed(`${this.nameHTML(k)} left. Their castle stays.`, 7); return;
      case 'noway': this.hint('Your troops can\'t get there from where they are'); sfx.playDeny(); return;
      case 'trained': if (k && this.me && k.i === this.me.i) sfx.playChime(true); return;
      case 'out':
        if (!k) return;
        this.feed(`${this.nameHTML(k)}'s castle has fallen!`, 10);
        if (k.id === this.myId) this.flash('Your castle has fallen', 'You can watch the rest of the match');
        sfx.playChime(false);
        return;
    }
  }

  // ---------- castles ----------
  syncCastles() {
    const kings = this.st.kings || [];
    for (const k of kings) {
      let c = this.castles.get(k.i);
      if (!c) {
        const model = makeCastle(KD_COLORS[k.col % KD_COLORS.length]);
        this.scene.add(model);
        const label = document.createElement('div');
        label.className = 'kd-label';
        label.innerHTML = '<div class="kd-bubble hidden"></div><b></b><small></small>';
        this.el.labels.appendChild(label);
        c = { model, label, bubble: label.firstChild, name: label.querySelector('b'), info: label.querySelector('small'), x: null, z: null, bubbleAt: 0 };
        this.castles.set(k.i, c);
      }
      if (c.x !== k.x || c.z !== k.z) {
        c.x = k.x; c.z = k.z;
        // the castle stands on the highest ground under it (its plinth covers the rest)
        let top = 0;
        for (let dz = -CASTLE_R; dz <= CASTLE_R; dz += 2.5) for (let dx = -CASTLE_R; dx <= CASTLE_R; dx += 2.5) top = Math.max(top, heightAt(this.map, k.x + dx, k.z + dz));
        c.model.position.set(k.x, top, k.z);
        // facing the island's middle
        c.model.rotation.y = Math.atan2(KD_SIZE / 2 - k.x, KD_SIZE / 2 - k.z);
        c.top = top;
        this.treesDirty = true;
      }
      c.model.userData.flag.visible = !k.out;
      c.name.textContent = k.name; c.name.style.color = KD_COLORS[k.col % KD_COLORS.length];
      c.info.textContent = `${k.out ? 'fallen' : k.gone ? 'away' : `castle ${Math.round((k.hp / k.max) * 100)}%`}${this.st.ph === 'setup' && k.ready ? ' · ready' : ''}`;
      c.label.classList.toggle('me', k.id === this.myId);
    }
    if (this.treesDirty) { this.treesDirty = false; this.world.clearTrees(kings.map(k => ({ x: k.x, z: k.z, r: CASTLE_R + 3 }))); }
  }
  // setup: rings round the other castles (yours can't go inside them)
  drawRings() {
    for (const r of this.rings) { this.scene.remove(r); r.geometry.dispose(); r.material.dispose(); }
    this.rings = [];
    const me = this.me;
    if (!me) return;
    for (const k of this.st.kings) {
      if (k === me) continue;
      const r = makeGroundRing(this.map, k.x, k.z, CASTLE_GAP, 1.2, 0xff5a4a, 0.35);
      this.rings.push(r); this.scene.add(r);
    }
  }
  clearSetup() {
    for (const r of this.rings) { this.scene.remove(r); r.geometry.dispose(); r.material.dispose(); }
    this.rings = [];
    this.setGhost(null);
    this.renderTop();
  }
  // setup: a see-through castle where yours would go (the mouse), green = fits, red = doesn't
  setGhost(p) {
    const drop = (r) => { if (r) { this.scene.remove(r); r.geometry.dispose(); r.material.dispose(); } };
    if (!p) { if (this.ghost) { this.scene.remove(this.ghost.group); drop(this.ghost.ring); this.ghost.group.userData.dispose(); this.ghost = null; } return; }
    const me = this.me;
    if (!me) return;
    if (!this.ghost) {
      const group = makeCastle(KD_COLORS[me.col % KD_COLORS.length]);
      group.userData.mesh.material.dispose();
      group.userData.mesh.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.45, depthWrite: false });
      group.userData.flag.visible = false;
      group.traverse(o => { o.castShadow = false; });
      this.scene.add(group);
      this.ghost = { group, ring: null, x: null, z: null };
    }
    const g = this.ghost, x = Math.round(p.x * 10) / 10, z = Math.round(p.z * 10) / 10;
    if (g.x === x && g.z === z) return;
    g.x = x; g.z = z;
    const ok = castleOk(this.map, x, z, this.st.kings.filter(k => k !== me));
    g.group.position.set(x, Math.max(0, heightAt(this.map, x, z)), z);
    g.group.rotation.y = Math.atan2(KD_SIZE / 2 - x, KD_SIZE / 2 - z);
    drop(g.ring);
    g.ring = makeGroundRing(this.map, x, z, CASTLE_R + 1, 1, ok ? 0x6dff7a : 0xff4a3a, 0.7);
    this.scene.add(g.ring);
    g.ok = ok;
  }

  // ---------- the camera ----------
  pitch() { return 0.82 + ((this.cam.dist - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN)) * 0.42; }
  placeCamera() {
    const c = this.cam, p = this.pitch();
    c.x = clamp(c.x, 0, KD_SIZE); c.z = clamp(c.z, 0, KD_SIZE);
    c.dist = clamp(c.dist, ZOOM_MIN, ZOOM_MAX);
    const h = Math.cos(p) * c.dist;
    this.camera.position.set(c.x + Math.sin(c.yaw) * h, c.y + Math.sin(p) * c.dist, c.z + Math.cos(c.yaw) * h);
    this.camera.lookAt(c.x, c.y, c.z);
    this.camera.updateMatrixWorld();
  }
  // where a point on the screen lands on the flat plane at height y
  onPlane(sx, sy, y) {
    const v = new THREE.Vector3((sx / this.vw) * 2 - 1, -(sy / this.vh) * 2 + 1, 0.5).unproject(this.camera);
    const o = this.camera.position, d = v.sub(o).normalize();
    if (d.y > -0.02) return null;
    const t = (y - o.y) / d.y;
    return { x: o.x + d.x * t, z: o.z + d.z * t };
  }
  // where a point on the screen lands on the ground (or the sea)
  groundAt(sx, sy) {
    let y = 0, p = null;
    for (let k = 0; k < 5; k++) {
      p = this.onPlane(sx, sy, y);
      if (!p) return null;
      y = Math.max(0, heightAt(this.map, p.x, p.z));
    }
    return p;
  }
  flyTo(x, z, dist = null) { this.goal = { x, z, dist }; }
  home() { const me = this.me || this.king(0); if (me) this.flyTo(me.x, me.z + 6, Math.min(this.cam.dist, 110)); }

  // ---------- troops ----------
  // the host's troop updates: a = new ones, m = moved / changed ones, r = gone ones (see KingdomHost.sendUnits)
  unitsMsg(a = [], m = [], r = []) {
    const t = this.now();
    for (let i = 0; i + 7 < a.length; i += 8) {
      const [id, k, ti, x, z, h, st, hp] = a.slice(i, i + 8), type = KD_UNIT_IDS[ti], king = this.king(k);
      if (!type || this.units.has(id)) continue;
      const u = { id, k, type, x: x / 10, z: z / 10, h: unh8(h), st, hp, col: KD_COLORS[(king ? king.col : k) % KD_COLORS.length], walk: Math.random() * 6, amp: 0, act: 0 };
      u.fx = u.rx = u.x; u.fz = u.rz = u.z; u.fh = u.rh = u.h; u.at = t; u.ry = Math.max(0, heightAt(this.map, u.x, u.z));
      this.units.set(id, u);
      this.troops.add(u);
    }
    for (let i = 0; i + 5 < m.length; i += 6) {
      const u = this.units.get(m[i]);
      if (!u) continue;
      u.fx = u.rx; u.fz = u.rz; u.fh = u.rh; u.at = t;
      u.x = m[i + 1] / 10; u.z = m[i + 2] / 10; u.h = unh8(m[i + 3]); u.st = m[i + 4]; u.hp = m[i + 5];
    }
    for (let i = 0; i + 1 < r.length; i += 2) {
      const u = this.units.get(r[i]);
      if (!u) continue;
      this.troops.remove(u);
      this.units.delete(u.id);
      this.sel.delete(u.id);
      if (this.inspect && this.inspect.unit === u.id) this.inspect = null;
    }
    if (this.sel.size || this.inspect) this.selDirty = true;
  }
  // every frame: each troop slides from where it was drawn towards its newest spot over one update's time (KD.unitSync)
  stepUnits(dt) {
    const t = this.now(), D = KD.unitSync * 1.05;
    for (const u of this.units.values()) {
      const k = Math.min(1, (t - u.at) / D), px = u.rx, pz = u.rz;
      u.rx = u.fx + (u.x - u.fx) * k; u.rz = u.fz + (u.z - u.fz) * k;
      let dh = (u.h - u.fh) % (Math.PI * 2);
      if (dh > Math.PI) dh -= Math.PI * 2; if (dh < -Math.PI) dh += Math.PI * 2;
      u.rh = u.fh + dh * Math.min(1, k * 1.6);
      u.ry = Math.max(0, heightAt(this.map, u.rx, u.rz));
      const sp = dt > 0 ? Math.hypot(u.rx - px, u.rz - pz) / dt : 0;
      u.amp += (Math.min(1, sp / 2.2) - u.amp) * Math.min(1, dt * 8);
      u.walk += sp * 2.6 * dt;
    }
  }
  mine(u) { const me = this.me; return !!(me && u && u.k === me.i); }
  // the troop drawn nearest to a point on the screen (within a finger's width)
  pickUnit(p) {
    const v = new THREE.Vector3(), lim = this.settings.touch ? 26 : 18;
    let best = null, bd = lim * lim;
    for (const u of this.units.values()) {
      v.set(u.rx, u.ry + 1.0 * UNIT_SCALE * (this.grow || 1), u.rz).project(this.camera);
      if (v.z > 1) continue;
      const sx = ((v.x + 1) / 2) * this.vw - p.x, sy = ((1 - v.y) / 2) * this.vh - p.y, d = sx * sx + sy * sy;
      if (d < bd) { bd = d; best = u; }
    }
    return best;
  }
  pickCastle(g) {
    if (!g) return null;
    for (const k of this.st.kings || []) if (Math.hypot(k.x - g.x, k.z - g.z) < CASTLE_R + 2) return k;
    return null;
  }
  // my troops inside a box on the screen
  boxSelect(a, b, add) {
    const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x), y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y), v = new THREE.Vector3();
    if (!add) this.sel.clear();
    for (const u of this.units.values()) {
      if (!this.mine(u)) continue;
      v.set(u.rx, u.ry + 0.9 * UNIT_SCALE, u.rz).project(this.camera);
      const sx = ((v.x + 1) / 2) * this.vw, sy = ((1 - v.y) / 2) * this.vh;
      if (v.z < 1 && sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) this.sel.add(u.id);
    }
    this.inspect = null;
    this.selDirty = true;
    if (this.sel.size) sfx.playClick();
  }
  // all my troops of one type that are on the screen (a double click / tap on one of them)
  selectType(type) {
    const v = new THREE.Vector3();
    this.sel.clear();
    for (const u of this.units.values()) {
      if (!this.mine(u) || u.type !== type) continue;
      v.set(u.rx, u.ry, u.rz).project(this.camera);
      if (v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1) this.sel.add(u.id);
    }
    this.inspect = null; this.selDirty = true;
  }
  // the whole army (every soldier, no workers)
  selectArmy() {
    this.sel.clear();
    for (const u of this.units.values()) if (this.mine(u) && KD_UNITS[u.type].role !== 'work') this.sel.add(u.id);
    this.inspect = null; this.selDirty = true;
    if (!this.sel.size) this.hint('You have no soldiers yet: train some at your castle');
    else sfx.playClick();
  }
  clearSel() { this.sel.clear(); this.inspect = null; this.selDirty = true; }
  // orders for the selected troops
  order(k, g = null) {
    const ids = [...this.sel].filter(id => this.mine(this.units.get(id)));
    if (!ids.length) return;
    if (k === 'move') {
      if (!g) return;
      if (!inMap(g.x, g.z) || heightAt(this.map, g.x, g.z) < 0.05) { this.hint('Troops can\'t walk on water: ships come later'); sfx.playDeny(); return; }
      this.transport.send({ t: 'kdCmd', k, ids, x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 });
      this.marker(g.x, g.z);
    } else this.transport.send({ t: 'kdCmd', k, ids });
    sfx.playClick();
  }
  // a ring on the ground where troops were sent
  marker(x, z) {
    if (this.mark) { this.scene.remove(this.mark.mesh); this.mark.mesh.geometry.dispose(); this.mark.mesh.material.dispose(); }
    const mesh = makeGroundRing(this.map, x, z, 1.8, 0.45, 0x9cff8a, 0.9);
    this.scene.add(mesh);
    this.mark = { mesh, at: this.now() };
  }

  // ---------- input ----------
  // PC: left click = select (Shift adds), left drag = a box round your troops, double click = every one of that type on the
  // screen, right click = send the selected troops there, right drag = move the map, middle drag (or Q / E) = turn.
  // Touch: one finger moves the map, a tap selects (or sends the selected troops where you tap), two fingers zoom and
  // turn; the box button turns the next drag into a selection box.
  bindInput() {
    const cv = this.canvas, P = new Map();
    this.keys = new Set();
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let mode = null, grab = null, start = null, moved = false, pinch = null, button = 0, shift = false;
    const beginPinch = () => {
      const [a, b] = [...P.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), dist: this.cam.dist, yaw: this.cam.yaw, grab: this.onPlane(mid.x, mid.y, this.cam.y) };
      mode = 'pinch'; moved = true; this.drawBox(null);
    };
    this.h = {
      down: (e) => {
        if (this.paused) return;
        e.preventDefault();
        const p = pos(e);
        P.set(e.pointerId, { ...p });
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this.goal = null;
        if (P.size === 2) { beginPinch(); return; }
        if (P.size > 2) return;
        start = p; moved = false; button = e.button; shift = e.shiftKey;
        const mouse = e.pointerType === 'mouse';
        mode = mouse ? (e.button === 0 ? 'box' : e.button === 2 ? 'pan' : 'rotate') : (this.boxTool ? 'box' : 'pan');
        grab = this.onPlane(p.x, p.y, this.cam.y);
      },
      move: (e) => {
        const p = pos(e);
        if (!P.has(e.pointerId)) { if (e.pointerType === 'mouse') this.hover = p; return; }
        const q = P.get(e.pointerId), dx = p.x - q.x, dy = p.y - q.y;
        q.x = p.x; q.y = p.y;
        if (e.pointerType === 'mouse') this.hover = p;
        if (mode === 'pinch' && P.size >= 2) {
          const [a, b] = [...P.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
          this.cam.dist = clamp(pinch.dist * (pinch.d / Math.max(10, d)), ZOOM_MIN, ZOOM_MAX);
          this.cam.yaw = pinch.yaw - (ang - pinch.ang);
          this.placeCamera();
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, now = this.onPlane(mid.x, mid.y, this.cam.y);
          if (pinch.grab && now) { this.cam.x += pinch.grab.x - now.x; this.cam.z += pinch.grab.z - now.z; this.placeCamera(); }
          return;
        }
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) > DRAG) moved = true;
        if (!moved) return;
        if (mode === 'box') {
          // in the setup there is nothing to select: a drag moves the map instead
          if (this.st.ph !== 'play') { mode = 'pan'; return; }
          this.drawBox(start, p);
        } else if (mode === 'rotate') { this.cam.yaw -= dx * 0.008; this.cam.dist = clamp(this.cam.dist * (1 + dy * 0.004), ZOOM_MIN, ZOOM_MAX); this.placeCamera(); }
        else if (mode === 'pan' && grab) {
          const now = this.onPlane(p.x, p.y, this.cam.y);
          if (now) { this.cam.x += grab.x - now.x; this.cam.z += grab.z - now.z; this.placeCamera(); }
        }
      },
      up: (e) => {
        const q = P.get(e.pointerId);
        if (!q) return;
        P.delete(e.pointerId);
        if (mode === 'pinch') { if (P.size === 1) { const [r] = [...P.values()]; start = r; mode = 'pan'; grab = this.onPlane(r.x, r.y, this.cam.y); moved = true; } else if (!P.size) mode = null; return; }
        if (P.size) return;
        const p = pos(e), cancel = e.type !== 'pointerup';
        if (mode === 'box' && moved) { this.drawBox(null); if (!cancel) this.boxSelect(start, p, shift); if (this.boxTool) this.setBoxTool(false); }
        else if (!moved && !cancel) {
          if (e.pointerType === 'mouse' && button === 2) this.command(p);
          else if (button === 0 || e.pointerType !== 'mouse') this.tap(p, shift);
        }
        mode = null;
      },
      leave: () => { this.hover = null; },
      wheel: (e) => {
        e.preventDefault();
        if (this.paused) return;
        this.goal = null;
        const p = pos(e), before = this.onPlane(p.x, p.y, this.cam.y);
        this.cam.dist = clamp(this.cam.dist * Math.exp(clamp(e.deltaY, -200, 200) * 0.0016), ZOOM_MIN, ZOOM_MAX);
        this.placeCamera();
        const after = this.onPlane(p.x, p.y, this.cam.y);
        if (before && after) { this.cam.x += before.x - after.x; this.cam.z += before.z - after.z; this.placeCamera(); }
      },
      ctx: (e) => e.preventDefault(),
      key: (e) => {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const down = e.type === 'keydown';
        if (!down) { this.keys.delete(e.code); if (e.code === 'Tab') this.root.classList.remove('kd-list-open'); return; }
        if (this.paused) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          if (this.saysOpen) this.toggleSays(false);
          else if (this.sel.size || this.inspect) this.clearSel();
          else if (this.onPause) this.onPause();
          return;
        }
        if (this.chatOpen) return;
        if (e.code === 'Enter' || e.code === 'KeyT' || e.code === 'KeyY') { e.preventDefault(); this.openChat(); return; }
        if (e.code === 'Tab') { e.preventDefault(); this.root.classList.add('kd-list-open'); return; }
        if (e.code === 'KeyG') { this.toggleSays(); return; }
        if (this.saysOpen && /^Digit[0-9]$/.test(e.code)) { const n = (Number(e.code.slice(5)) + 9) % 10; this.say(n); return; }
        if (e.code === 'Space' || e.code === 'KeyH') { e.preventDefault(); this.home(); return; }
        if (e.code === 'KeyF') { this.selectArmy(); return; }
        if (e.code === 'KeyA' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.sel.clear(); for (const u of this.units.values()) if (this.mine(u)) this.sel.add(u.id); this.selDirty = true; return; }
        if (e.code === 'KeyX') { this.order('stop'); return; }
        if (e.code === 'KeyV') { this.order('home'); return; }
        if (e.code === 'KeyC') { const me = this.me; if (me) { this.inspect = { castle: me.i }; this.selDirty = true; this.flyTo(me.x, me.z + 6, Math.max(70, this.cam.dist)); } return; }
        if (e.code === 'Equal' || e.code === 'NumpadAdd') { this.cam.dist = clamp(this.cam.dist / 1.2, ZOOM_MIN, ZOOM_MAX); return; }
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') { this.cam.dist = clamp(this.cam.dist * 1.2, ZOOM_MIN, ZOOM_MAX); return; }
        this.keys.add(e.code);
      },
      blur: () => { this.keys.clear(); P.clear(); mode = null; this.drawBox(null); },
    };
    cv.addEventListener('pointerdown', this.h.down); cv.addEventListener('pointermove', this.h.move);
    cv.addEventListener('pointerup', this.h.up); cv.addEventListener('pointercancel', this.h.up);
    cv.addEventListener('pointerleave', this.h.leave); cv.addEventListener('wheel', this.h.wheel, { passive: false }); cv.addEventListener('contextmenu', this.h.ctx);
    window.addEventListener('keydown', this.h.key); window.addEventListener('keyup', this.h.key); window.addEventListener('blur', this.h.blur);
  }
  // the selection box drawn on the screen (null = hide it)
  drawBox(a, b) {
    const el = this.el.box;
    if (!a) { el.classList.add('hidden'); return; }
    el.classList.remove('hidden');
    el.style.left = `${Math.min(a.x, b.x)}px`; el.style.top = `${Math.min(a.y, b.y)}px`;
    el.style.width = `${Math.abs(a.x - b.x)}px`; el.style.height = `${Math.abs(a.y - b.y)}px`;
  }
  setBoxTool(on) { this.boxTool = on; this.root.classList.toggle('kd-boxing', on); if (on) this.hint('Drag a box round your troops'); }
  // a click / tap on the map
  tap(p, add = false) {
    if (this.paused) return;
    const g = this.groundAt(p.x, p.y), me = this.me;
    if (this.st.ph === 'setup') {
      if (!g || !me || me.out || !inMap(g.x, g.z)) return;
      const ok = castleOk(this.map, g.x, g.z, this.st.kings.filter(k => k !== me));
      if (!ok) { this.event({ k: 'bad' }); return; }
      this.transport.send({ t: 'kdMove', x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 });
      sfx.playBuy();
      return;
    }
    const u = this.pickUnit(p), t = this.now();
    if (u && this.mine(u)) {
      // a double click / tap on one of mine: all of that type on the screen
      if (this.lastTap && this.lastTap.id === u.id && t - this.lastTap.at < 0.35) { this.selectType(u.type); this.lastTap = null; sfx.playClick(); return; }
      this.lastTap = { id: u.id, at: t };
      if (add) { if (this.sel.has(u.id)) this.sel.delete(u.id); else this.sel.add(u.id); }
      else { this.sel.clear(); this.sel.add(u.id); }
      this.inspect = null; this.selDirty = true;
      sfx.playClick();
      return;
    }
    if (u) { this.inspect = { unit: u.id }; this.selDirty = true; sfx.playClick(); return; }
    const k = this.pickCastle(g);
    if (k) { this.inspect = { castle: k.i }; this.selDirty = true; sfx.playClick(); return; }
    // empty ground: on a touch screen it is where the selected troops go; with a mouse it clears the selection
    if (this.settings.touch && this.sel.size) { this.order('move', g); return; }
    if (this.sel.size || this.inspect) this.clearSel();
  }
  // right click: send the selected troops there (clicking one of your castles: home)
  command(p) {
    if (this.paused || this.st.ph !== 'play' || !this.sel.size) return;
    const g = this.groundAt(p.x, p.y);
    if (!g) return;
    const k = this.pickCastle(g);
    if (k && this.me && k.i === this.me.i) { this.order('home'); return; }
    this.order('move', g);
  }

  // ---------- the HUD ----------
  buildHud() {
    const r = this.root;
    r.innerHTML = `
      <div class="kd-top"><div class="kd-phase"></div><div class="kd-sub"></div><button class="kd-ready hidden"></button></div>
      <div class="kd-list"></div>
      <div class="kd-btns">
        <button data-b="army" aria-label="Select your army (F)">${icon('swords')}</button>
        <button data-b="boxtool" class="kd-touchonly" aria-label="Select with a box">${icon('select')}</button>
        <button data-b="home" aria-label="Back to your castle">${icon('fort')}</button>
        <button data-b="says" aria-label="Quick messages">${icon('bell')}</button>
        <button data-b="chat" aria-label="Chat">${icon('chat')}</button>
        <button data-b="list" class="kd-listbtn" aria-label="Kingdoms">${icon('list')}</button>
        <button data-b="menu" aria-label="Menu">${icon('pause')}</button>
      </div>
      <div class="kd-says hidden">${KD_SAYS.map((s, i) => `<button data-say="${i}"><em>${(i + 1) % 10}</em>${esc(s)}</button>`).join('')}</div>
      <div class="kd-big"></div>
      <div class="kd-hint"></div>
      <div class="kd-feed"></div>
      <div class="kd-labels"></div>
      <div class="kd-sel hidden"></div>
      <div class="kd-boxsel hidden"></div>`;
    const q = (s) => r.querySelector(s);
    this.el = { phase: q('.kd-phase'), sub: q('.kd-sub'), ready: q('.kd-ready'), list: q('.kd-list'), says: q('.kd-says'), big: q('.kd-big'), hint: q('.kd-hint'), feed: q('.kd-feed'), labels: q('.kd-labels'), sel: q('.kd-sel'), box: q('.kd-boxsel') };
    this.hudClick = (e) => {
      const b = e.target.closest('button');
      if (!b || this.paused) return;
      if (b.dataset.say != null) { this.say(Number(b.dataset.say)); return; }
      if (this.el.sel.contains(b) && this.selClick(b)) return;
      if (b.dataset.king != null) { const k = this.king(Number(b.dataset.king)); if (k) this.flyTo(k.x, k.z + 6); return; }
      if (b === this.el.ready) { const me = this.me; if (me) this.transport.send({ t: 'kdReady', on: !me.ready }); sfx.playClick(); return; }
      switch (b.dataset.b) {
        case 'home': this.home(); return;
        case 'army': this.selectArmy(); return;
        case 'boxtool': this.setBoxTool(!this.boxTool); return;
        case 'says': this.toggleSays(); return;
        case 'chat': this.openChat(); return;
        case 'list': r.classList.toggle('kd-list-open'); return;
        case 'menu': if (this.onPause) this.onPause(); return;
      }
    };
    r.addEventListener('click', this.hudClick);
  }
  // ---------- the card at the bottom left: what is selected (stats), or a castle (training) ----------
  renderSel() {
    this.selDirty = false;
    for (const id of [...this.sel]) if (!this.units.has(id)) this.sel.delete(id);
    if (this.inspect && this.inspect.unit && !this.units.has(this.inspect.unit)) this.inspect = null;
    const el = this.el.sel, list = [...this.sel].map(id => this.units.get(id));
    let html = '';
    if (this.inspect && this.inspect.castle != null) html = this.castleCard(this.king(this.inspect.castle));
    else if (this.inspect && this.inspect.unit) html = this.unitCard(this.units.get(this.inspect.unit));
    else if (list.length === 1) html = this.unitCard(list[0]);
    else if (list.length > 1) {
      const by = {};
      for (const u of list) by[u.type] = (by[u.type] || 0) + 1;
      html = `<div class="kd-ch"><b>${list.length} troops selected</b></div>
        <div class="kd-chips">${KD_UNIT_IDS.filter(t => by[t]).map(t => `<button data-only="${t}">${by[t]} ${esc(by[t] > 1 ? PLURAL[t] : KD_UNITS[t].name.toLowerCase())}</button>`).join('')}</div>
        <div class="kd-tip">${this.settings.touch ? 'Tap the ground to send them there' : 'Right-click the ground to send them there'}</div>
        ${this.actsHTML()}`;
    }
    if (html !== this.selHTML) { this.selHTML = html; el.innerHTML = html; }
    el.classList.toggle('hidden', !html);
    this.updateCard();
  }
  actsHTML() { return `<div class="kd-acts"><button data-a="stop">Stop <small class="kbd">X</small></button><button data-a="home">Home <small class="kbd">V</small></button><button data-a="clear" aria-label="Clear the selection">✕</button></div>`; }
  unitCard(u) {
    if (!u) return '';
    const T = KD_UNITS[u.type], k = this.king(u.k), mine = this.mine(u);
    const names = (l) => l.filter(t => KD_UNITS[t]).map(t => PLURAL[t]).join(', ') || 'nobody in particular';
    return `<div class="kd-ch"><i style="background:${KD_COLORS[(k ? k.col : 0) % KD_COLORS.length]}"></i><b>${esc(T.name)}</b><span>${mine ? 'yours' : k ? `${esc(k.name)}'s` : ''}</span></div>
      <div class="kd-stats"><span>Health <b data-v="hp"></b> / ${T.hp}</span><span>Attack <b>${T.atk}</b></span><span>Armour <b>${T.arm}</b></span><span>Range <b>${T.range} m</b></span><span>Speed <b>${T.speed} m/s</b></span><span>Sight <b>${T.sight} m</b></span></div>
      <div class="kd-vs"><span class="good">Strong against ${esc(names(T.strong))}</span><span class="bad">Weak against ${esc(names(T.weak))}</span></div>
      <div class="kd-doing" data-v="doing"></div>
      <p>${esc(T.desc)}</p>${mine ? this.actsHTML() : ''}`;
  }
  castleCard(k) {
    if (!k) return '';
    const mine = this.me && k.i === this.me.i, play = this.st.ph === 'play';
    let h = `<div class="kd-ch"><i style="background:${KD_COLORS[k.col % KD_COLORS.length]}"></i><b>${mine ? 'Your castle' : `${esc(k.name)}'s castle`}</b><span>${k.out ? 'fallen' : ''}</span></div>
      <div class="kd-stats"><span>Health <b data-v="chp"></b></span><span>Troops <b data-v="cn"></b> / ${this.st.cap || 80}</span><span>Buildings <b>${k.bld || 0}</b></span></div>`;
    if (mine && !k.out) {
      h += `<div class="kd-train">${KD.train.map(t => `<button data-train="${KD_UNIT_IDS.indexOf(t)}"${!play || k.q.length >= KD.queue ? ' disabled' : ''}><b>${esc(KD_UNITS[t].name)}</b><small>${KD_UNITS[t].train} s</small></button>`).join('')}</div>`;
      h += k.q.length ? `<div class="kd-queue">${k.q.map((ti, i) => `<button data-untrain="${i}" title="Take it off the queue">${esc(KD_UNITS[KD_UNIT_IDS[ti]].name)}${i === 0 ? '<i data-v="bar"></i>' : ''}<span>✕</span></button>`).join('')}</div>`
        : `<div class="kd-tip">${play ? 'Train troops: they come out of the gate.' : 'Training starts when the match begins.'}</div>`;
    }
    return h;
  }
  // the numbers on the card that change all the time (written in place, so its buttons stay pressable)
  updateCard() {
    const el = this.el.sel, set = (k, v) => { const e = el.querySelector(`[data-v="${k}"]`); if (e) e.textContent = v; };
    const one = this.inspect && this.inspect.unit ? this.units.get(this.inspect.unit) : this.sel.size === 1 ? this.units.get([...this.sel][0]) : null;
    if (one) { set('hp', Math.max(0, Math.round(one.hp))); set('doing', ST_NAME[one.st] || ''); }
    if (this.inspect && this.inspect.castle != null) {
      const k = this.king(this.inspect.castle);
      if (k) {
        set('chp', `${Math.round((k.hp / k.max) * 100)}%`); set('cn', k.n || 0);
        const bar = el.querySelector('[data-v="bar"]');
        if (bar && k.q.length) {
          const full = KD_UNITS[KD_UNIT_IDS[k.q[0]]].train, left = Math.max(0, k.qt - (this.st.ph === 'play' && (k.n || 0) < (this.st.cap || 80) ? this.now() - this.stAt : 0));
          bar.style.width = `${Math.round((1 - left / full) * 100)}%`;
        }
      }
    }
  }
  selClick(b) {
    if (b.dataset.only) { for (const id of [...this.sel]) { const u = this.units.get(id); if (!u || u.type !== b.dataset.only) this.sel.delete(id); } this.selDirty = true; return true; }
    if (b.dataset.train != null) { this.transport.send({ t: 'kdTrain', u: Number(b.dataset.train) }); sfx.playBuy(); return true; }
    if (b.dataset.untrain != null) { this.transport.send({ t: 'kdUntrain', i: Number(b.dataset.untrain) }); sfx.playClick(); return true; }
    if (b.dataset.a === 'stop' || b.dataset.a === 'home') { this.order(b.dataset.a); return true; }
    if (b.dataset.a === 'clear') { this.clearSel(); return true; }
    return false;
  }

  renderTop() {
    const s = this.st, me = this.me, left = s.t < 0 ? null : s.t - (this.now() - this.stAt);
    if (s.ph === 'setup') {
      this.el.phase.textContent = `Setup ${clock(left)}`;
      this.el.sub.textContent = me ? (this.settings.touch ? 'Tap the island to move your castle' : 'Click the island to move your castle') : 'The match starts soon';
    } else if (s.ph === 'play') {
      this.el.phase.textContent = left == null ? kdMapName(s.map) : clock(left);
      this.el.sub.textContent = s.sandbox ? 'Practice: build freely' : me ? (me.out ? 'Your castle has fallen: watching' : 'Last castle standing wins') : 'Watching';
    } else { this.el.phase.textContent = 'Match over'; this.el.sub.textContent = ''; }
    const showReady = s.ph === 'setup' && !!me;
    this.el.ready.classList.toggle('hidden', !showReady);
    if (showReady) { this.el.ready.textContent = me.ready ? 'Ready ✓' : 'Ready'; this.el.ready.classList.toggle('on', !!me.ready); }
    this.root.classList.toggle('kd-watch', !me);
  }
  renderList() {
    const kings = [...(this.st.kings || [])].sort((a, b) => (a.out - b.out) || (b.hp / b.max - a.hp / a.max) || (a.i - b.i));
    this.el.list.innerHTML = `<div class="kd-lhead">${esc(kdMapName(this.st.map))}</div>` + kings.map(k => `<button class="kd-row${k.id === this.myId ? ' me' : ''}${k.out ? ' out' : ''}${k.gone ? ' gone' : ''}" data-king="${k.i}"><i style="background:${KD_COLORS[k.col % KD_COLORS.length]}"></i><span>${esc(k.name)}</span><small>${k.out ? 'fallen' : `${Math.round((k.hp / k.max) * 100)}%`}</small><em>${k.bld || 0}</em></button>`).join('');
  }
  toggleSays(on = !this.saysOpen) { this.saysOpen = on; this.el.says.classList.toggle('hidden', !on); if (on) sfx.playClick(); }
  say(i) { if (!KD_SAYS[i]) return; this.transport.send({ t: 'kdSay', i }); this.toggleSays(false); }
  feed(html, secs = 8) {
    const line = document.createElement('div');
    line.className = 'kd-line'; line.innerHTML = html;
    this.el.feed.appendChild(line);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => line.classList.add('fade'), secs * 1000);
    setTimeout(() => line.remove(), secs * 1000 + 700);
  }
  hint(text) { this.el.hint.textContent = text; this.el.hint.classList.add('show'); clearTimeout(this.hintT); this.hintT = setTimeout(() => this.el.hint.classList.remove('show'), 3000); }
  flash(big, sub = '') { this.el.big.innerHTML = `<b>${esc(big)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`; this.el.big.classList.add('show'); clearTimeout(this.bigT); this.bigT = setTimeout(() => this.el.big.classList.remove('show'), 4000); }
  bubble(i, text) {
    const c = this.castles.get(i);
    if (!c) return;
    c.bubble.textContent = text;
    c.bubble.classList.remove('hidden');
    c.bubbleAt = this.now();
  }
  // the castles' name labels follow them on the screen
  placeLabels() {
    const v = new THREE.Vector3();
    for (const [i, c] of this.castles) {
      v.set(c.model.position.x, (c.top || 0) + 26, c.model.position.z).project(this.camera);
      const on = v.z < 1 && v.x > -1.2 && v.x < 1.2 && v.y > -1.2 && v.y < 1.2;
      c.label.style.display = on ? '' : 'none';
      if (on) c.label.style.transform = `translate(${((v.x + 1) / 2) * this.vw}px, ${((1 - v.y) / 2) * this.vh}px) translate(-50%, -100%)`;
      if (c.bubbleAt && this.now() - c.bubbleAt > 4) { c.bubbleAt = 0; c.bubble.classList.add('hidden'); }
      void i;
    }
  }

  // ---------- chat (the shared #chat-box) ----------
  bindChat() {
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    this.chatHandlers = {
      submit: (e) => { e.preventDefault(); const text = input.value.trim(); if (text) this.transport.send({ t: 'chat', text: text.slice(0, 100) }); this.closeChat(); },
      key: (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.closeChat(); } },
      close: () => this.closeChat(),
    };
    box.addEventListener('submit', this.chatHandlers.submit);
    input.addEventListener('keydown', this.chatHandlers.key);
    document.getElementById('chat-close').addEventListener('click', this.chatHandlers.close);
    document.getElementById('chat-mode').classList.add('hidden');
  }
  openChat() {
    if (this.chatOpen) return;
    this.chatOpen = true;
    this.keys.clear();
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.classList.remove('hidden'); input.value = ''; input.placeholder = 'Say something…'; input.focus();
    setTimeout(() => input.focus(), 0);
  }
  closeChat() {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    document.getElementById('chat-box').classList.add('hidden');
    document.getElementById('chat-input').blur();
  }

  // ---------- every frame ----------
  loop(ts) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, Math.max(0, (ts - this.last) / 1000));
    this.last = ts; this.t += dt;
    const c = this.cam;
    if (this.keys.size && !this.paused && !this.chatOpen) {
      const k = this.keys, sp = c.dist * 1.1 * dt;
      let f = 0, s = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) s -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) s += 1;
      if (f || s) { this.goal = null; c.x += (-Math.sin(c.yaw) * f + Math.cos(c.yaw) * s) * sp; c.z += (-Math.cos(c.yaw) * f - Math.sin(c.yaw) * s) * sp; }
      if (k.has('KeyQ')) c.yaw += 1.6 * dt;
      if (k.has('KeyE')) c.yaw -= 1.6 * dt;
    }
    if (this.goal) {
      const g = this.goal, a = 1 - Math.exp(-dt * 6);
      c.x += (g.x - c.x) * a; c.z += (g.z - c.z) * a;
      if (g.dist) c.dist += (g.dist - c.dist) * a;
      if (Math.hypot(g.x - c.x, g.z - c.z) < 0.3 && (!g.dist || Math.abs(g.dist - c.dist) < 0.5)) this.goal = null;
    }
    // the camera rides gently over the ground
    c.y += (Math.max(0, heightAt(this.map, c.x, c.z)) - c.y) * (1 - Math.exp(-dt * 4));
    this.placeCamera();
    // the sun's shadows cover what you see
    const span = clamp(c.dist * 1.1, 70, 260), sh = this.sun.shadow.camera;
    this.sun.position.set(c.x + 70, 140, c.z + 50); this.sun.target.position.set(c.x, 0, c.z);
    if (sh.right !== span) { sh.left = -span; sh.right = span; sh.top = span; sh.bottom = -span; sh.near = 10; sh.far = 420; sh.updateProjectionMatrix(); }
    this.scene.fog.near = c.dist * 2.2; this.scene.fog.far = c.dist * 6 + 300;
    // the setup's castle preview under the mouse
    if (this.st.ph === 'setup' && this.me && this.hover && !this.paused) { const g = this.groundAt(this.hover.x, this.hover.y); this.setGhost(g && inMap(g.x, g.z) ? g : null); }
    else if (this.ghost) this.setGhost(null);
    this.world.update(this.t);
    for (const cs of this.castles.values()) cs.model.userData.update(this.t);
    // the troops: slide, walk, rings under the selected ones
    this.stepUnits(dt);
    const rings = [];
    for (const id of this.sel) { const u = this.units.get(id); if (u) rings.push([u, '#ffffff']); }
    if (this.inspect && this.inspect.unit) { const u = this.units.get(this.inspect.unit); if (u) rings.push([u, this.mine(u) ? '#ffffff' : '#ff5a4a']); }
    this.grow = clamp(c.dist / 55, 1, 2.2);
    this.troops.update(rings, this.grow);
    if (this.mark) {
      const a = (this.now() - this.mark.at) / 0.9;
      if (a >= 1) { this.scene.remove(this.mark.mesh); this.mark.mesh.geometry.dispose(); this.mark.mesh.material.dispose(); this.mark = null; }
      else { this.mark.mesh.material.opacity = 0.9 * (1 - a); }
    }
    this.hudT = (this.hudT || 0) - dt;
    if (this.selDirty) this.renderSel();
    if (this.hudT <= 0) { this.hudT = 0.25; this.renderTop(); this.renderSel(); }
    this.placeLabels();
    sfx.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, c.yaw, 0);
    if (this.post) this.post.render(this.scene, this.camera);
    else { this.renderer.setRenderTarget(null); this.renderer.clear(); this.renderer.render(this.scene, this.camera); }
  }

  destroy() {
    this.running = false;
    this.closeChat();
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.removeEventListener('submit', this.chatHandlers.submit);
    input.removeEventListener('keydown', this.chatHandlers.key);
    document.getElementById('chat-close').removeEventListener('click', this.chatHandlers.close);
    document.getElementById('chat-mode').classList.remove('hidden');
    const cv = this.canvas;
    cv.removeEventListener('pointerdown', this.h.down); cv.removeEventListener('pointermove', this.h.move);
    cv.removeEventListener('pointerup', this.h.up); cv.removeEventListener('pointercancel', this.h.up);
    cv.removeEventListener('pointerleave', this.h.leave); cv.removeEventListener('wheel', this.h.wheel); cv.removeEventListener('contextmenu', this.h.ctx);
    window.removeEventListener('keydown', this.h.key); window.removeEventListener('keyup', this.h.key); window.removeEventListener('blur', this.h.blur);
    window.removeEventListener('resize', this.onResize);
    this.root.removeEventListener('click', this.hudClick);
    clearTimeout(this.bigT); clearTimeout(this.hintT);
    sfx.stopAmbience();
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
    this.root.classList.remove('kd-list-open', 'kd-watch', 'kd-narrow', 'kd-boxing');
    document.body.classList.remove('kd-mode');
    this.setGhost(null);
    for (const r of this.rings) { r.geometry.dispose(); r.material.dispose(); }
    for (const c of this.castles.values()) c.model.userData.dispose();
    if (this.mark) { this.mark.mesh.geometry.dispose(); this.mark.mesh.material.dispose(); }
    this.troops.dispose();
    this.world.dispose();
    if (this.post) this.post.dispose();
    this.renderer.dispose();
    cv.remove();
  }
}
