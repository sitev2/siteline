// Kingdoms (test account only, for now): the game on your screen. A 3D island seen from above, bright and simple:
// the ground, the sea, trees, rocks and every kingdom's castle. You move the camera round (drag, W A S D, wheel / pinch
// to zoom, Q / E or a two-finger twist to turn), place your castle in the setup phase, and talk (chat + quick messages).
// Everything is decided by the host (kdhost.js); this only draws it and sends orders.
// Its HUD: the #kdm root and its kd-* classes (style.css).
import * as THREE from 'three';
import { loadKdMap, heightAt, castleOk, inMap, KD_SIZE, CASTLE_R, CASTLE_GAP, kdMapName } from './kdmap.js';
import { KD_COLORS, KD_SAYS } from './kdhost.js';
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
    if (s.ph === 'setup') this.drawRings();
    this.renderTop(); this.renderList();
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

  // ---------- input ----------
  bindInput() {
    const cv = this.canvas, P = new Map();
    this.keys = new Set();
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let mode = null, grab = null, start = null, moved = false, pinch = null;
    const beginPinch = () => {
      const [a, b] = [...P.values()];
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), ang: Math.atan2(b.y - a.y, b.x - a.x), dist: this.cam.dist, yaw: this.cam.yaw, grab: this.onPlane(mid.x, mid.y, this.cam.y) };
      mode = 'pinch'; moved = true;
    };
    this.h = {
      down: (e) => {
        if (this.paused) return;
        e.preventDefault();
        const p = pos(e);
        P.set(e.pointerId, { ...p, button: e.button });
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this.goal = null;
        if (P.size === 2) { beginPinch(); return; }
        if (P.size > 2) return;
        start = p; moved = false;
        mode = e.button === 2 ? 'rotate' : 'pan';
        grab = this.onPlane(p.x, p.y, this.cam.y);
      },
      move: (e) => {
        const p = pos(e);
        if (!P.has(e.pointerId)) {
          // the mouse just moving: the castle's preview in the setup
          if (e.pointerType === 'mouse') this.hover = p;
          return;
        }
        const q = P.get(e.pointerId), dx = p.x - q.x, dy = p.y - q.y;
        q.x = p.x; q.y = p.y;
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
        if (mode === 'rotate') { this.cam.yaw -= dx * 0.008; this.cam.dist = clamp(this.cam.dist * (1 + dy * 0.004), ZOOM_MIN, ZOOM_MAX); this.placeCamera(); }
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
        if (!P.size) {
          if (!moved && mode === 'pan' && e.type === 'pointerup') this.tap(pos(e));
          mode = null;
        }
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
        if (e.code === 'Escape') { e.preventDefault(); if (this.saysOpen) this.toggleSays(false); else if (this.onPause) this.onPause(); return; }
        if (this.chatOpen) return;
        if (e.code === 'Enter' || e.code === 'KeyT' || e.code === 'KeyY') { e.preventDefault(); this.openChat(); return; }
        if (e.code === 'Tab') { e.preventDefault(); this.root.classList.add('kd-list-open'); return; }
        if (e.code === 'KeyG') { this.toggleSays(); return; }
        if (this.saysOpen && /^Digit[0-9]$/.test(e.code)) { const n = (Number(e.code.slice(5)) + 9) % 10; this.say(n); return; }
        if (e.code === 'Space' || e.code === 'KeyH') { e.preventDefault(); this.home(); return; }
        if (e.code === 'Equal' || e.code === 'NumpadAdd') { this.cam.dist = clamp(this.cam.dist / 1.2, ZOOM_MIN, ZOOM_MAX); return; }
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') { this.cam.dist = clamp(this.cam.dist * 1.2, ZOOM_MIN, ZOOM_MAX); return; }
        this.keys.add(e.code);
      },
      blur: () => { this.keys.clear(); P.clear(); mode = null; },
    };
    cv.addEventListener('pointerdown', this.h.down); cv.addEventListener('pointermove', this.h.move);
    cv.addEventListener('pointerup', this.h.up); cv.addEventListener('pointercancel', this.h.up);
    cv.addEventListener('pointerleave', this.h.leave); cv.addEventListener('wheel', this.h.wheel, { passive: false }); cv.addEventListener('contextmenu', this.h.ctx);
    window.addEventListener('keydown', this.h.key); window.addEventListener('keyup', this.h.key); window.addEventListener('blur', this.h.blur);
  }
  // a click / tap on the map
  tap(p) {
    if (this.paused) return;
    const g = this.groundAt(p.x, p.y);
    if (!g) return;
    const me = this.me;
    if (this.st.ph === 'setup' && me && !me.out) {
      if (!inMap(g.x, g.z)) return;
      const ok = castleOk(this.map, g.x, g.z, this.st.kings.filter(k => k !== me));
      if (!ok) { this.event({ k: 'bad' }); return; }
      this.transport.send({ t: 'kdMove', x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 });
      sfx.playBuy();
    }
  }

  // ---------- the HUD ----------
  buildHud() {
    const r = this.root;
    r.innerHTML = `
      <div class="kd-top"><div class="kd-phase"></div><div class="kd-sub"></div><button class="kd-ready hidden"></button></div>
      <div class="kd-list"></div>
      <div class="kd-btns">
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
      <div class="kd-labels"></div>`;
    const q = (s) => r.querySelector(s);
    this.el = { phase: q('.kd-phase'), sub: q('.kd-sub'), ready: q('.kd-ready'), list: q('.kd-list'), says: q('.kd-says'), big: q('.kd-big'), hint: q('.kd-hint'), feed: q('.kd-feed'), labels: q('.kd-labels') };
    this.hudClick = (e) => {
      const b = e.target.closest('button');
      if (!b || this.paused) return;
      if (b.dataset.say != null) { this.say(Number(b.dataset.say)); return; }
      if (b.dataset.king != null) { const k = this.king(Number(b.dataset.king)); if (k) this.flyTo(k.x, k.z + 6); return; }
      if (b === this.el.ready) { const me = this.me; if (me) this.transport.send({ t: 'kdReady', on: !me.ready }); sfx.playClick(); return; }
      switch (b.dataset.b) {
        case 'home': this.home(); return;
        case 'says': this.toggleSays(); return;
        case 'chat': this.openChat(); return;
        case 'list': r.classList.toggle('kd-list-open'); return;
        case 'menu': if (this.onPause) this.onPause(); return;
      }
    };
    r.addEventListener('click', this.hudClick);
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
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT <= 0) { this.hudT = 0.25; this.renderTop(); }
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
    this.root.classList.remove('kd-list-open', 'kd-watch', 'kd-narrow');
    document.body.classList.remove('kd-mode');
    this.setGhost(null);
    for (const r of this.rings) { r.geometry.dispose(); r.material.dispose(); }
    for (const c of this.castles.values()) c.model.userData.dispose();
    this.world.dispose();
    if (this.post) this.post.dispose();
    this.renderer.dispose();
    cv.remove();
  }
}
