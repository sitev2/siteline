// Kingdoms: the game on your screen. A 3D island seen from above, bright and simple:
// the ground, the sea, trees, rocks, every kingdom's castle and troops. You move the camera round (W A S D, right drag /
// one finger, wheel / pinch to zoom, Q / E or a two-finger twist to turn), look round in the short setup (everyone starts where they are put), select
// troops (click, box, double click, the army button), send them places, train more at your castle, and talk (chat + quick
// messages). Clicking any troop or castle shows its stats.
// Everything is decided by the host (kdhost.js); this only draws it and sends orders.
// Its HUD: the #kdm root and its kd-* classes (style.css).
import * as THREE from 'three';
import { loadKdMap, heightAt, inMap, KD_SIZE, CASTLE_R, kdMapName } from './kdmap.js';
import { KD, KD_COLORS, KD_SAYS, unh8 } from './kdhost.js';
import { KD_UNITS, KD_UNIT_IDS, ST, ST_NAME, WORKING, NavGrid, isShip } from './kdunits.js';
import { KD_BUILD, KD_BUILD_IDS, RES, costOf, costText, canAfford, hpOf, placeProblem, PLACE_WHY, solidRect, rectCells, wallCells, halfSize, RESEARCH, RESEARCH_IDS, TIER_NEEDS } from './kdbuild.js';
import { TroopView, UNIT_SCALE } from './kdmodels.js';
import { buildKdWorld, makeCastle, makeGroundRing, makeBuilding, makeScaffold, makeWallMesh } from './kdview.js';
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
const PLURAL = { worker: 'workers', swordsman: 'swordsmen', spearman: 'spearmen', archer: 'archers', knight: 'knights', crossbowman: 'crossbowmen', ram: 'rams', catapult: 'catapults', trebuchet: 'trebuchets', boat: 'transport boats', warship: 'warships' };
const RES_ICON = { gold: 'coin', wood: 'wood', stone: 'stone', food: 'food' };
const RES_NAME = { gold: 'Gold', wood: 'Wood', stone: 'Stone', food: 'Food' };
// what a tap / click on a resource says
const RES_HELP = {
  gold: 'Gold: earned from almost everything (loads carried home, building, kills); your castle and markets add some every second',
  wood: 'Wood: your workers chop trees by themselves',
  stone: 'Stone: your workers break rocks; a mine next to rocks gives more',
  food: 'Food: from farms and ports. Every troop costs food',
  troops: 'Troops: how many you have / how many fit. Build houses to make room for more',
};
// a cost as little icons and numbers
const resHTML = (cost, n = 1) => RES.filter(r => cost[r]).map(r => `<i class="kd-r">${icon(RES_ICON[r])}${Math.round(cost[r] * n)}</i>`).join('');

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
    // the troops (kdmodels.js), what is selected (my troops' ids), and what is being looked at (an enemy troop or a castle)
    this.troops = new TroopView(this.scene, G.shadows !== 'off');
    this.units = new Map();
    this.sel = new Set();
    this.inspect = null;
    // buildings (stage 3): what the host says stands where, every kingdom's resources, the buildings' training queues,
    // my own copy of the walking grid (to check where a building may go), the walls (one InstancedMesh), the ghost's look
    this.blds = new Map();
    this.resK = [];
    this.bq = new Map();
    this.cnav = new NavGrid(this.map);
    this.navDirty = true;
    this.walls = makeWallMesh();
    this.scene.add(this.walls);
    this.ghostMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, transparent: true, opacity: 0.55, depthWrite: false, color: 0xb8ffb0 });
    // war (stage 4): arrows and stones in flight, smoke / dust / fire puffs, troops falling
    const arrowG = new THREE.BoxGeometry(0.05, 0.05, 0.9), stoneG = new THREE.IcosahedronGeometry(0.28, 0), puffG = new THREE.IcosahedronGeometry(0.6, 0);
    this.fx = {
      arrows: new THREE.InstancedMesh(arrowG, new THREE.MeshBasicMaterial({ color: 0x3a2a1a }), 400),
      stones: new THREE.InstancedMesh(stoneG, new THREE.MeshLambertMaterial({ color: 0x8f8a82, flatShading: true }), 120),
      puffs: new THREE.InstancedMesh(puffG, new THREE.MeshLambertMaterial({ flatShading: true, transparent: true, opacity: 0.75, depthWrite: false }), 500),
    };
    for (const f of Object.values(this.fx)) { f.count = 0; f.frustumCulled = false; this.scene.add(f); }
    this.fx.puffs.setColorAt(0, new THREE.Color(1, 1, 1));
    this.flying = []; this.puffs = []; this.dying = [];
    this.place = null;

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
      this.root.classList.toggle('kd-narrow', w < 760 || h < 500);
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', this.onResize);
    // the first Kingdoms game on this device opens "How to play" by itself
    let seen = true;
    try { seen = !!localStorage.getItem('siteline-kd-help'); } catch {}
    if (!seen) this.helpT = setTimeout(() => { if (this.running !== false) this.toggleHelp(true); }, 1500);

    // ---- the camera: what it looks at (x, z), how it is turned (yaw) and how far away it is ----
    this.cam = { x: KD_SIZE / 2, z: KD_SIZE / 2, y: 1, yaw: 0, dist: 150 };
    this.goal = null;
    this.applyState(this.st, true);
    const me = this.me;
    if (me) { this.cam.x = me.x; this.cam.z = me.z + 8; this.cam.dist = 95; this.cam.yaw = Math.atan2(me.x - KD_SIZE / 2, me.z - KD_SIZE / 2); }
    this.cam.y = Math.max(0, heightAt(this.map, this.cam.x, this.cam.z));
    this.placeCamera();

    sfx.setRoom('beach', 'kd');
    sfx.startAmbience('beach', false, { x: KD_SIZE / 2, z: KD_SIZE / 2 }, KD_SIZE / 2);
    this.last = performance.now();
    this.t = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    if (this.st.ph === 'setup') this.flash(me ? 'Your castle' : 'Get ready', me ? 'This is where your kingdom starts. Look round the map: the match begins soon' : 'The match starts soon');
  }

  now() { return performance.now() / 1000; }
  // the kingdom I rule: my own, or the one I joined after mine fell
  get me() { const K = this.st.kings || []; return K.find(k => !k.out && (k.mates || []).includes(this.myId)) || K.find(k => k.id === this.myId && !k.gone) || null; }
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
    if (s.blds) this.bldMsg(s.blds);
    if (s.trees) for (const i of s.trees) this.world.setTree(i, true);
    if (s.rocks) for (const i of s.rocks) this.world.setRock(i, true);
    for (const k of s.kings || []) if (k.res) this.resK[k.i] = k.res;
    this.bq = new Map((s.bq || []).map(([id, q, qt]) => [id, { q, qt }]));
    this.navDirty = true;
    if (this.buildOpen) this.renderBuildMenu();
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
      case 'kdu':
        this.unitsMsg(m.a, m.m, m.r);
        if (m.b) this.bldMsg(m.b);
        if (m.rb) this.bldGone(m.rb);
        if (m.tr) for (let i = 0; i + 1 < m.tr.length; i += 2) this.world.setTree(m.tr[i], !m.tr[i + 1]);
        if (m.rk) for (let i = 0; i + 1 < m.rk.length; i += 2) this.world.setRock(m.rk[i], !m.rk[i + 1]);
        if (m.res) for (let i = 0; i + 4 < m.res.length; i += 5) this.resK[m.res[i]] = m.res.slice(i + 1, i + 5);
        if (m.res) this.resDirty = true;
        if (m.f) this.shotsMsg(m.f);
        return;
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
      case 'say': {
        const text = KD_SAYS[e.s] || '';
        if (k) this.bubble(k.i, text);
        this.feed(`${k ? this.nameHTML(k) : `<b>${esc(e.name || 'Someone')}</b>`}: ${esc(text)}`, 7);
        sfx.playClick();
        return;
      }
      case 'left': if (k) this.feed(`${this.nameHTML(k)} left. Their castle stays.`, 7); return;
      case 'noway': this.hint('Your troops can\'t get there from where they are'); sfx.playDeny(); return;
      case 'trained': if (k && this.me && k.i === this.me.i) sfx.playClick(); return;
      case 'nowork': this.hint('Nothing your workers can do there'); sfx.playDeny(); return;
      case 'money': this.hint('Not enough resources'); sfx.playDeny(); return;
      case 'nobuild': this.hint(PLACE_WHY[e.why] || 'You can\'t build there'); sfx.playDeny(); return;
      case 'needtech': this.hint(`Research ${RESEARCH[e.id] ? RESEARCH[e.id].name : 'it'} first (the flask button)`); sfx.playDeny(); return;
      case 'noboard': this.hint('Select land troops, then right-click (tap) one of your transport boats'); sfx.playDeny(); return;
      case 'boatfar': if (k && this.me && k.i === this.me.i) { this.hint('That boat can\'t sail to where your troops are'); sfx.playDeny(); } return;
      case 'noreach': if (k && this.me && k.i === this.me.i) { this.hint('Your ship can\'t get within range of that from the water'); sfx.playDeny(); } return;
      case 'full': if (k && this.me && k.i === this.me.i) this.hint('That boat is full (10 troops)'); return;
      case 'noland': if (k && this.me && k.i === this.me.i) this.hint('No dry land by the boat there: send it to a shore'); return;
      case 'landed': if (k && this.me && k.i === this.me.i) { this.feed(`${e.c} troop${e.c > 1 ? 's' : ''} landed`, 5); sfx.playClick(); } return;
      case 'researched': if (k && this.me && k.i === this.me.i) { this.feed(`Researched: ${esc(RESEARCH[e.id] ? RESEARCH[e.id].name : e.id)}`, 6); sfx.playChime(true); } return;
      case 'wrecked': {
        const b = this.blds.get(e.b);
        this.puff(e.x, Math.max(0, heightAt(this.map, e.x, e.z)) + 1, e.z, 14, 0xb3a58e, 2.2);
        sfx.playKd('crumble', { x: e.x, y: 2, z: e.z }, KD_BUILD[e.type] && KD_BUILD[e.type].wall ? 0.4 : 1);
        if (k && this.me && k.i === this.me.i && KD_BUILD[e.type] && !KD_BUILD[e.type].wall) this.feed(`Your ${esc(KD_BUILD[e.type].name.toLowerCase())} was destroyed`, 7);
        void b;
        return;
      }
      case 'ask': this.askPop(e); return;
      case 'asked': this.asked = e.n; this.outHTML = ''; this.hint('Asked: waiting for an answer'); return;
      case 'refused': this.asked = null; this.outHTML = ''; this.hint('They said no'); sfx.playDeny(); return;
      case 'cantask': this.hint('You can\'t ask that kingdom'); sfx.playDeny(); return;
      case 'joined':
        if (e.name) this.feed(`${esc(e.name)} joined ${this.nameHTML(this.king(e.n))}`, 8);
        if (this.me && this.me.i === e.n) { this.flash('Together now', 'You both rule this kingdom'); sfx.playChime(true); this.asked = null; }
        return;
      case 'built': case 'upgraded':
        if (k && this.me && k.i === this.me.i) { const B = KD_BUILD[e.type]; if (B && !B.wall) { this.feed(`${e.k === 'built' ? 'Built' : 'Upgraded'}: ${esc(B.name)}${e.k === 'upgraded' ? ` (tier ${e.tier})` : ''}`, 5); sfx.playChime(true); } }
        return;
      case 'out':
        if (!k) return;
        this.feed(`${this.nameHTML(k)}'s castle has fallen!`, 10);
        if (k.id === this.myId) this.flash('Your castle has fallen', this.st.sandbox ? '' : 'Ask another kingdom to let you join, or watch');
        sfx.playKd('crumble', { x: k.x, y: 5, z: k.z }, 1.4);
        { const c = this.castles.get(k.i); if (c) { for (let q = 0; q < 30; q++) this.puff(k.x + (Math.random() - 0.5) * 20, (c.top || 0) + 2, k.z + (Math.random() - 0.5) * 20, 1, 0xb3a58e, 3); } }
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
      if (k.out && !c.ruined) { c.ruined = true; c.model.position.y = (c.top || 0) - 6; c.model.scale.y = 0.6; }
      c.name.textContent = k.name; c.name.style.color = KD_COLORS[k.col % KD_COLORS.length];
      c.info.textContent = `${k.out ? 'fallen' : k.gone ? 'away' : `castle ${Math.round((k.hp / k.max) * 100)}%`}${this.st.ph === 'setup' && k.ready ? ' · ready' : ''}`;
      c.label.classList.toggle('me', k.id === this.myId);
    }
    if (this.treesDirty) { this.treesDirty = false; this.world.clearTrees(kings.map(k => ({ x: k.x, z: k.z, r: CASTLE_R + 3 }))); }
  }
  clearSetup() { this.renderTop(); }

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
      u.hide = st === ST.aboard;
      this.units.set(id, u);
      this.troops.add(u);
    }
    for (let i = 0; i + 5 < m.length; i += 6) {
      const u = this.units.get(m[i]);
      if (!u) continue;
      u.fx = u.rx; u.fz = u.rz; u.fh = u.rh; u.at = t;
      const hp0 = u.hp;
      u.x = m[i + 1] / 10; u.z = m[i + 2] / 10; u.h = unh8(m[i + 3]); u.st = m[i + 4]; u.hp = m[i + 5];
      u.hide = u.st === ST.aboard;
      if (u.hide && this.sel.has(u.id)) { this.sel.delete(u.id); this.selDirty = true; }
      if (u.hp < hp0 && this.mine(u)) this.alarm(u.x, u.z, 'Your troops are under attack!');
      if (u.st === ST.fight && Math.random() < 0.08 && KD_UNITS[u.type].range < 4) sfx.playKd('clash', { x: u.x, y: u.ry + 1, z: u.z }, 0.4);
    }
    for (let i = 0; i + 1 < r.length; i += 2) {
      const u = this.units.get(r[i]);
      if (!u) continue;
      this.units.delete(u.id);
      // fallen: it topples over where it stood (a ship goes down), lies a while, then sinks away
      if (r[i + 1] === 1) { u.dying = t; u.st = ST.dead; this.dying.push(u); if (this.mine(u)) this.alarm(u.x, u.z, 'Your troops are under attack!'); if (Math.random() < 0.5) sfx.playKd('fall', { x: u.rx, y: u.ry, z: u.rz }, 0.5); }
      else this.troops.remove(u);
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
      // working: the tool arm swings (farming slower); fighting: the weapon arm (siege engines: their arm or log)
      if (WORKING.has(u.st)) u.act = (u.act || 0.01) + dt * (u.st === ST.farm ? 4 : 7);
      else if (u.st === ST.fight) u.act = (u.act || 0.01) + dt * (2 * Math.PI / Math.max(0.6, KD_UNITS[u.type].rate));
      else u.act = 0;
      // ships ride the swell
      if (isShip(u.type)) u.ry = 0.05 + Math.sin(t * 1.3 + u.id) * 0.08;
    }
    // the fallen
    this.dying = this.dying.filter(u => {
      const a = t - u.dying;
      u.fall = Math.min(1, a / 0.5);
      if (isShip(u.type)) u.ry = -Math.min(3.5, a * 1.2);
      else if (a > 6) u.ry = Math.max(0, heightAt(this.map, u.rx, u.rz)) - Math.min(1.2, (a - 6) * 0.9);
      if (a > 7.5) { this.troops.remove(u); return false; }
      return true;
    });
  }
  mine(u) { const me = this.me; return !!(me && u && u.k === me.i); }
  // the resource bar (top left): gold, wood, stone, food, troops / room
  renderRes() {
    this.resDirty = false;
    const me = this.me, el = this.el.res;
    if (!me || this.st.ph === 'setup') { el.classList.add('hidden'); return; }
    const r = this.myRes();
    el.classList.remove('hidden');
    const n = me.n || 0, cap = me.cap || 15;
    const html = RES.map(k => `<button data-res="${k}" class="r-${k}">${icon(RES_ICON[k])}<b>${Math.floor(r[k])}</b><small>${RES_NAME[k]}</small></button>`).join('') + `<button data-res="troops" class="r-troops${n >= cap ? ' full' : ''}">${icon('team')}<b>${n}/${cap}</b><small>Troops</small></button>`;
    if (html !== this.resHTML) { this.resHTML = html; el.innerHTML = html; }
    if (this.buildOpen) { const poor = (t) => !canAfford(r, costOf(t, 1)); for (const b of this.el.build.querySelectorAll('[data-place]')) b.classList.toggle('poor', poor(b.dataset.place)); }
  }
  // the troop drawn nearest to a point on the screen (within a finger's width)
  pickUnit(p) {
    const v = new THREE.Vector3(), lim = this.settings.touch ? 26 : 18;
    let best = null, bd = lim * lim;
    const scr = (x, y, z) => { v.set(x, y, z).project(this.camera); return v.z > 1 ? null : [((v.x + 1) / 2) * this.vw - p.x, ((1 - v.y) / 2) * this.vh - p.y]; };
    for (const u of this.units.values()) {
      if (u.hide) continue;                     // (aboard a boat: you pick the boat)
      let d;
      if (isShip(u.type)) {
        // a ship is long: how far the tap is from the line along its hull, bow to stern, on the screen
        const half = (u.type === 'warship' ? 3.1 : 2.1) * UNIT_SCALE * (this.grow || 1), y = u.ry + 0.7 * UNIT_SCALE * (this.grow || 1);
        const a = scr(u.rx + Math.sin(u.rh) * half, y, u.rz + Math.cos(u.rh) * half), b = scr(u.rx - Math.sin(u.rh) * half, y, u.rz - Math.cos(u.rh) * half);
        if (!a || !b) continue;
        const ex = b[0] - a[0], ey = b[1] - a[1], t = Math.max(0, Math.min(1, -(a[0] * ex + a[1] * ey) / Math.max(1e-6, ex * ex + ey * ey)));
        d = (a[0] + ex * t) ** 2 + (a[1] + ey * t) ** 2;
      } else {
        const s = scr(u.rx, u.ry + 1.0 * UNIT_SCALE * (this.grow || 1), u.rz);
        if (!s) continue;
        d = s[0] * s[0] + s[1] * s[1];
      }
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
      if (!this.mine(u) || u.hide) continue;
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
      if (!this.mine(u) || u.type !== type || u.hide) continue;
      v.set(u.rx, u.ry, u.rz).project(this.camera);
      if (v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1) this.sel.add(u.id);
    }
    this.inspect = null; this.selDirty = true;
  }
  // the whole army (every soldier, no workers)
  selectArmy() {
    this.sel.clear();
    for (const u of this.units.values()) if (this.mine(u) && !u.hide && KD_UNITS[u.type].role !== 'work') this.sel.add(u.id);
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
      if (!inMap(g.x, g.z) || heightAt(this.map, g.x, g.z) < 0.05) { if (![...this.sel].some(id => { const v = this.units.get(id); return v && isShip(v.type); })) { this.hint('Troops can\'t walk on water: build a port and a transport boat'); sfx.playDeny(); return; } }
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
        this.setPadAim(false);
        const p = pos(e);
        P.set(e.pointerId, { ...p });
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this.goal = null;
        if (P.size === 2) { beginPinch(); return; }
        if (P.size > 2) return;
        start = p; moved = false; button = e.button; shift = e.shiftKey;
        const mouse = e.pointerType === 'mouse';
        mode = mouse ? (e.button === 0 ? (this.place ? 'tap' : 'box') : e.button === 2 ? 'pan' : 'rotate') : (this.boxTool ? 'box' : 'pan');
        grab = this.onPlane(p.x, p.y, this.cam.y);
      },
      move: (e) => {
        const p = pos(e);
        if (!P.has(e.pointerId)) { if (e.pointerType === 'mouse') { this.hover = p; if (this.padAim && (Math.abs(e.movementX) + Math.abs(e.movementY)) > 2) this.setPadAim(false); } return; }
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
        else if ((!moved || mode === 'tap') && !cancel) {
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
        this.shiftHeld = e.shiftKey;
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const down = e.type === 'keydown';
        if (!down) { this.keys.delete(e.code); if (e.code === 'Tab') this.root.classList.remove('kd-list-open'); return; }
        if (this.paused) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          // the controller's B: padnav.js sends Escape to the window and the document, so it arrives twice (only the first counts)
          if (!e.isTrusted) { const t = performance.now(); if (t - (this.synEsc || -1e9) < 60) return; this.synEsc = t; }
          // the controller's B on the buttons with no panel open: back to the map
          if (!e.isTrusted && this.padUI && !this.panelOpen()) { this.setPadUI(false); return; }
          if (this.helpOpen) this.toggleHelp(false);
          else if (this.place) this.cancelPlace();
          else if (this.buildOpen) this.toggleBuild(false);
          else if (this.researchOpen) this.toggleResearch(false);
          else if (this.saysOpen) this.toggleSays(false);
          else if (this.sel.size || this.inspect) this.clearSel();
          else if (this.onPause) this.onPause();
          return;
        }
        if (this.chatOpen) return;
        if (e.code === 'Enter' || e.code === 'KeyT' || e.code === 'KeyY') { e.preventDefault(); this.openChat(); return; }
        if (e.code === 'Tab') { e.preventDefault(); this.root.classList.add('kd-list-open'); return; }
        if (e.code === 'KeyG') { this.toggleSays(); return; }
        if (e.code === 'KeyB') { if (this.place) this.cancelPlace(); this.toggleResearch(false); this.toggleBuild(); return; }
        if (e.code === 'KeyU') { this.toggleResearch(); return; }
        if (e.code === 'KeyR' && this.place) { this.rotatePlace(); return; }
        if (this.saysOpen && /^Digit[0-9]$/.test(e.code)) { const n = (Number(e.code.slice(5)) + 9) % 10; this.say(n); return; }
        if (e.code === 'Space' || e.code === 'KeyH') { e.preventDefault(); this.home(); return; }
        if (e.code === 'KeyF') { this.selectArmy(); return; }
        if (e.code === 'KeyA' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); this.sel.clear(); for (const u of this.units.values()) if (this.mine(u) && !u.hide) this.sel.add(u.id); this.selDirty = true; return; }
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
    if (this.st.ph === 'setup') return;               // (everyone starts where they are put: nothing to do yet)
    if (this.place) { this.placeTap(g); return; }
    const u = this.pickUnit(p), t = this.now();
    if (u && this.mine(u) && u.type === 'boat' && this.settings.touch && !add && this.selLand().length && !(this.lastTap && this.lastTap.id === u.id && t - this.lastTap.at < 0.35)) {
      // touch, with land troops selected: a tap on one of my boats sends them aboard (a second tap selects the boat)
      this.lastTap = { id: u.id, type: u.type, at: t };
      if (this.warOrder(u, null, null)) return;
    }
    if (u && this.mine(u)) {
      // a double click / tap on one of mine: all of that type on the screen
      if (this.lastTap && (this.lastTap.id === u.id || this.lastTap.type === u.type) && t - this.lastTap.at < 0.35) { this.selectType(u.type); this.lastTap = null; sfx.playClick(); return; }
      this.lastTap = { id: u.id, type: u.type, at: t };
      if (add) { if (this.sel.has(u.id)) this.sel.delete(u.id); else this.sel.add(u.id); }
      else { this.sel.clear(); this.sel.add(u.id); }
      this.inspect = null; this.selDirty = true;
      sfx.playClick();
      return;
    }
    const mySel = [...this.sel].map(id => this.units.get(id)).filter(v => v && this.mine(v));
    // touch, with my troops selected: tap an enemy to attack it, one of my boats to get on it
    if (u && this.settings.touch && mySel.length) { if (this.warOrder(u, null, g)) return; }
    if (u) { this.inspect = { unit: u.id }; this.selDirty = true; sfx.playClick(); return; }
    if (this.settings.touch && mySel.length && this.warOrder(null, g, g)) return;
    const touchOrder = this.settings.touch && this.selWorkers().length;
    const b = this.pickBuilding(g);
    if (b) {
      // with workers selected (touch): tapping something to build or work at sends them there
      if (touchOrder && this.mine(b) && (b.tier === 0 || b.up || KD_BUILD[b.type].jobs)) { this.workOrder({ b: b.id }, g); return; }
      this.inspect = { b: b.id }; this.selDirty = true; this.sureDown = null; sfx.playClick();
      return;
    }
    const k = this.pickCastle(g);
    if (k) { this.inspect = { castle: k.i }; this.selDirty = true; sfx.playClick(); return; }
    if (touchOrder) {
      const ti = this.pickTree(g); if (ti >= 0) { this.workOrder({ tree: ti }, g); return; }
      const ri = this.pickRock(g); if (ri >= 0) { this.workOrder({ rock: ri }, g); return; }
    }
    // empty ground: on a touch screen it is where the selected troops go; with a mouse it clears the selection
    if (this.settings.touch && this.sel.size) { this.order('move', g); return; }
    if (this.sel.size || this.inspect) this.clearSel();
  }
  // attack an enemy (troop, building, castle); board one of my boats; land a boat's troops: true if it was one of those
  warOrder(u, g, at) {
    const mine = [...this.sel].map(id => this.units.get(id)).filter(v => v && this.mine(v));
    if (!mine.length) return false;
    const ids = mine.map(v => v.id), me = this.me;
    if (u && !this.mine(u)) { this.transport.send({ t: 'kdCmd', k: 'attack', ids, unit: u.id }); this.attackMark(u.rx, u.rz); return true; }
    if (u && this.mine(u) && u.type === 'boat' && mine.some(v => !isShip(v.type))) { this.boardBoat(u); return true; }
    if (!g) return false;
    const b = this.pickBuilding(g);
    if (b && !this.mine(b)) { this.transport.send({ t: 'kdCmd', k: 'attack', ids, b: b.id }); this.attackMark(b.x, b.z); return true; }
    const c = this.pickCastle(g);
    if (c && me && c.i !== me.i && !c.out) { this.transport.send({ t: 'kdCmd', k: 'attack', ids, castle: c.i }); this.attackMark(c.x, c.z); return true; }
    // boats selected and dry land clicked: sail there and put the troops off
    const boats = mine.filter(v => v.type === 'boat');
    if (boats.length && heightAt(this.map, g.x, g.z) > 0.1) {
      this.transport.send({ t: 'kdCmd', k: 'unload', ids: boats.map(v => v.id), x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 });
      // the rest of the selection (troops on land; warships can't land) goes there as usual, without the boats
      const rest = mine.filter(v => v.type !== 'boat');
      if (rest.length) this.transport.send({ t: 'kdCmd', k: 'move', ids: rest.map(v => v.id), x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 });
      this.marker(g.x, g.z); sfx.playClick();
      return true;
    }
    // ships sail on water (and land troops walk)
    if (mine.some(v => isShip(v.type)) && heightAt(this.map, g.x, g.z) < -0.3) { this.transport.send({ t: 'kdCmd', k: 'move', ids, x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 }); this.marker(g.x, g.z); sfx.playClick(); return true; }
    void at;
    return false;
  }
  // my selected troops that walk (not ships)
  selLand() { return [...this.sel].map(id => this.units.get(id)).filter(v => v && this.mine(v) && !v.hide && !isShip(v.type)); }
  // how many troops are on a boat (they sit where it is, hidden)
  cargoOf(b) { let n = 0; for (const v of this.units.values()) if (v.st === ST.aboard && v.k === b.k && Math.hypot(v.x - b.x, v.z - b.z) < 1.5) n++; return n; }
  // the selected land troops get on a boat (boat: one of mine; none: the nearest of mine with room)
  boardBoat(boat = null) {
    const land = this.selLand();
    if (!land.length) return false;
    if (!boat) {
      let cx = 0, cz = 0;
      for (const v of land) { cx += v.x; cz += v.z; }
      cx /= land.length; cz /= land.length;
      let bd = Infinity;
      for (const v of this.units.values()) if (this.mine(v) && v.type === 'boat' && v.st !== ST.dead && this.cargoOf(v) < KD_UNITS.boat.carry) { const d = Math.hypot(v.x - cx, v.z - cz); if (d < bd) { bd = d; boat = v; } }
      if (!boat) { this.hint('You have no transport boat with room: train one at a port'); sfx.playDeny(); return false; }
    }
    this.transport.send({ t: 'kdCmd', k: 'board', ids: land.map(v => v.id), ship: boat.id });
    this.marker(boat.rx, boat.rz); sfx.playClick();
    this.hint(`${land.length > 1 ? 'They walk' : 'It walks'} to the shore and the boat comes to pick ${land.length > 1 ? 'them' : 'it'} up`);
    return true;
  }
  attackMark(x, z) {
    if (this.mark) { this.scene.remove(this.mark.mesh); this.mark.mesh.geometry.dispose(); this.mark.mesh.material.dispose(); }
    const mesh = makeGroundRing(this.map, x, z, 2.4, 0.5, 0xff4a3a, 0.95);
    this.scene.add(mesh);
    this.mark = { mesh, at: this.now() };
    sfx.playClick();
  }
  // right click: send the selected troops there (workers on a building site, farm, mine, tree or rock: to work there;
  // clicking your castle: home). While placing a building it stops placing.
  command(p) {
    if (this.place) { this.cancelPlace(); return; }
    if (this.paused || this.st.ph !== 'play' || !this.sel.size) return;
    const g = this.groundAt(p.x, p.y);
    if (!g) return;
    if (this.warOrder(this.pickUnit(p), g, g)) return;
    if (this.selWorkers().length) {
      const b = this.pickBuilding(g);
      if (b && this.mine(b) && (b.tier === 0 || b.up || KD_BUILD[b.type].jobs)) { this.workOrder({ b: b.id }, g); return; }
      const ti = this.pickTree(g); if (ti >= 0) { this.workOrder({ tree: ti }, g); return; }
      const ri = this.pickRock(g); if (ri >= 0) { this.workOrder({ rock: ri }, g); return; }
    }
    const k = this.pickCastle(g);
    if (k && this.me && k.i === this.me.i) { this.order('home'); return; }
    this.order('move', g);
  }

  // ---------- the HUD ----------
  buildHud() {
    const r = this.root;
    r.innerHTML = `
      <div class="kd-top"><div class="kd-phase"></div><div class="kd-sub"></div><button class="kd-ready hidden"></button></div>
      <div class="kd-side"><div class="kd-res hidden"></div><div class="kd-board"><button class="kd-lhead" data-b="list"></button><div class="kd-list"></div></div></div>
      <div class="kd-btns">${[
        ['build', 'hammer', 'Build', 'B'], ['research', 'flask', 'Research', 'U'], ['army', 'swords', 'Army', 'F'],
        ['boxtool', 'select', 'Box select', ''], ['home', 'fort', 'Castle', 'H'],
      ].map(([b, ic, label, key]) => `<button data-b="${b}"${b === 'boxtool' ? ' class="kd-touchonly"' : ''} title="${label}${key && !this.settings.touch ? ` (${key})` : ''}">${icon(ic)}<span>${label}</span></button>`).join('')}</div>
      <div class="kd-corner">${[
        ['help', 'help', 'How to play'], ['says', 'bell', 'Quick messages (G)'], ['chat', 'chat', 'Chat (Enter)'], ['menu', 'pause', 'Menu (Esc)'],
      ].map(([b, ic, label]) => `<button data-b="${b}" title="${label}" aria-label="${label}">${icon(ic)}</button>`).join('')}</div>
      <div class="kd-help hidden"></div>
      <div class="kd-says hidden">${KD_SAYS.map((s, i) => `<button data-say="${i}"><em>${(i + 1) % 10}</em>${esc(s)}</button>`).join('')}</div>
      <div class="kd-big"></div>
      <div class="kd-hint"></div>
      <div class="kd-feed"></div>
      <div class="kd-labels"></div>
      <div class="kd-sel hidden"></div>
      <div class="kd-build hidden"></div>
      <div class="kd-build kd-research hidden"></div>
      <button class="kd-alert hidden"></button>
      <div class="kd-out hidden"></div>
      <div class="kd-asks hidden"></div>
      <div class="kd-place hidden"></div>
      <div class="kd-boxsel hidden"></div>
      <div class="kd-reticle hidden"></div>`;
    const q = (s) => r.querySelector(s);
    this.el = { phase: q('.kd-phase'), sub: q('.kd-sub'), ready: q('.kd-ready'), list: q('.kd-list'), says: q('.kd-says'), big: q('.kd-big'), hint: q('.kd-hint'), feed: q('.kd-feed'), labels: q('.kd-labels'), sel: q('.kd-sel'), box: q('.kd-boxsel'), res: q('.kd-res'), build: q('.kd-build:not(.kd-research)'), research: q('.kd-research'), place: q('.kd-place'), alert: q('.kd-alert'), out: q('.kd-out'), asks: q('.kd-asks'), lhead: q('.kd-lhead'), help: q('.kd-help'), reticle: q('.kd-reticle') };
    // (panels with buttons are dialogs to the controller's menu highlight, padnav.js: it stays inside the open one)
    for (const el of [this.el.build, this.el.research, this.el.help, this.el.says]) el.setAttribute('role', 'dialog');
    // the kingdoms list can be folded away (remembered on this device; folded at first on small screens)
    let saved = null;
    try { saved = localStorage.getItem('siteline-kd-list'); } catch {}
    this.setListHidden(saved == null ? (window.innerWidth < 760 || window.innerHeight < 500) : saved === '1', false);
    this.hudClick = (e) => {
      const b = e.target.closest('button');
      if (!b || this.paused) return;
      if (b.dataset.say != null) { this.say(Number(b.dataset.say)); return; }
      if (this.el.sel.contains(b) && this.selClick(b)) return;
      if (b.dataset.place) { this.startPlace(b.dataset.place); return; }
      if (b.dataset.research) { this.transport.send({ t: 'kdResearch', id: b.dataset.research }); sfx.playBuy(); return; }
      if (b.dataset.p === 'rclose') { this.toggleResearch(false); return; }
      if (b.dataset.ask != null) { this.transport.send({ t: 'kdAsk', n: Number(b.dataset.ask) }); sfx.playClick(); return; }
      if (b.dataset.answer) { this.transport.send({ t: 'kdAnswer', from: b.dataset.answer, yes: !!b.dataset.yes }); this.asks = (this.asks || []).filter(a => a.from !== b.dataset.answer); this.renderAsks(); sfx.playClick(); return; }
      if (b === this.el.alert) { if (this.alarmPos) this.flyTo(this.alarmPos.x, this.alarmPos.z + 4, Math.min(this.cam.dist, 90)); this.el.alert.classList.add('hidden'); return; }
      if (b.dataset.p === 'close') { this.toggleBuild(false); return; }
      if (b.dataset.p === 'rot') { this.rotatePlace(); return; }
      if (b.dataset.p === 'ok') { this.confirmPlace(); return; }
      if (b.dataset.p === 'no') { this.cancelPlace(); return; }
      if (b.dataset.res) { this.hint(RES_HELP[b.dataset.res] || ''); return; }
      if (b.dataset.p === 'hclose') { this.toggleHelp(false); return; }
      if (b.dataset.king != null) { const k = this.king(Number(b.dataset.king)); if (k) this.flyTo(k.x, k.z + 6); return; }
      if (b === this.el.ready) { const me = this.me; if (me) this.transport.send({ t: 'kdReady', on: !me.ready }); sfx.playClick(); return; }
      switch (b.dataset.b) {
        case 'home': this.home(); return;
        case 'army': this.selectArmy(); return;
        case 'build': if (this.place) this.cancelPlace(); this.toggleResearch(false); this.toggleBuild(); return;
        case 'research': this.toggleResearch(); return;
        case 'boxtool': this.setBoxTool(!this.boxTool); return;
        case 'says': this.toggleSays(); return;
        case 'chat': this.openChat(); return;
        case 'list': this.setListHidden(!this.listHidden); sfx.playClick(); return;
        case 'help': this.toggleHelp(); return;
        case 'menu': if (this.onPause) this.onPause(); return;
      }
    };
    r.addEventListener('click', this.hudClick);
  }
  // ---------- war on the screen (stage 4) ----------
  // arrows, bolts and stones flying (from the host's shots: kind, from x·10, z·10, to x·10, z·10)
  shotsMsg(f = []) {
    const t = this.now();
    for (let i = 0; i + 4 < f.length; i += 5) {
      const kind = f[i], fx = f[i + 1] / 10, fz = f[i + 2] / 10, tx = f[i + 3] / 10, tz = f[i + 4] / 10, d = Math.hypot(tx - fx, tz - fz);
      const fy = Math.max(0, heightAt(this.map, fx, fz)) + (kind === 4 ? 9 : kind >= 2 ? 2 : 1.5), ty = Math.max(0, heightAt(this.map, tx, tz)) + (kind >= 2 ? 0.3 : 1);
      const speed = kind >= 2 ? 22 : 36;
      this.flying.push({ kind, fx, fy, fz, tx, ty, tz, t0: t, dur: Math.max(0.15, d / speed), arc: kind >= 2 ? d * 0.35 : d * 0.12 });
      if (this.flying.length > 600) this.flying.shift();
      if (Math.random() < 0.35) sfx.playKd(kind >= 2 ? 'thud' : 'bow', { x: fx, y: fy, z: fz }, kind >= 2 ? 0.8 : 0.35);
    }
  }
  stepFlying() {
    const t = this.now(), A = this.fx.arrows, S = this.fx.stones, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 0, 1), dir = new THREE.Vector3();
    let na = 0, ns = 0;
    this.flying = this.flying.filter(p => {
      const k = (t - p.t0) / p.dur;
      if (k >= 1) { if (p.kind >= 2) this.puff(p.tx, p.ty, p.tz, 4, 0x9a8f80, 0.9); return false; }
      const x = p.fx + (p.tx - p.fx) * k, z = p.fz + (p.tz - p.fz) * k, y = p.fy + (p.ty - p.fy) * k + 4 * p.arc * k * (1 - k);
      if (p.kind >= 2) { v.set(x, y, z); m.compose(v, q.identity(), new THREE.Vector3(1, 1, 1).multiplyScalar(p.kind === 3 ? 1.6 : 1)); S.setMatrixAt(ns++, m); }
      else {
        // an arrow points along its flight
        const vy = (p.ty - p.fy) + 4 * p.arc * (1 - 2 * k);
        dir.set(p.tx - p.fx, vy, p.tz - p.fz).normalize();
        q.setFromUnitVectors(up, dir);
        v.set(x, y, z); m.compose(v, q, new THREE.Vector3(1, 1, p.kind === 1 ? 0.7 : 1));
        A.setMatrixAt(na++, m);
      }
      return true;
    });
    A.count = na; S.count = ns;
    A.instanceMatrix.needsUpdate = true; S.instanceMatrix.needsUpdate = true;
  }
  // smoke and dust: grey puffs that rise, grow and shrink away (fire: orange ones)
  puff(x, y, z, n = 1, colour = 0x8a8580, size = 1) {
    for (let i = 0; i < n; i++) {
      this.puffs.push({ x: x + (Math.random() - 0.5) * size * 2, y, z: z + (Math.random() - 0.5) * size * 2, vx: (Math.random() - 0.5) * 0.6, vy: 1 + Math.random() * 1.2, vz: (Math.random() - 0.5) * 0.6, t0: this.now(), life: 1.6 + Math.random() * 1.4, s: size * (0.6 + Math.random() * 0.6), c: colour });
      if (this.puffs.length > 500) this.puffs.shift();
    }
  }
  stepPuffs(dt) {
    const t = this.now(), P = this.fx.puffs, m = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
    let n = 0;
    this.puffs = this.puffs.filter(p => {
      const k = (t - p.t0) / p.life;
      if (k >= 1) return false;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const s = p.s * (0.5 + k * 1.6) * (k > 0.7 ? (1 - k) / 0.3 : 1);
      v.set(p.x, p.y, p.z); sc.setScalar(s); m.compose(v, q, sc);
      P.setMatrixAt(n, m); P.setColorAt(n, c.set(p.c));
      n++;
      return true;
    });
    P.count = n;
    P.instanceMatrix.needsUpdate = true;
    if (P.instanceColor) P.instanceColor.needsUpdate = true;
    // damaged buildings and castles smoke (and burn when badly hurt)
    this.smokeT = (this.smokeT || 0) - dt;
    if (this.smokeT > 0) return;
    this.smokeT = 0.3;
    for (const b of this.blds.values()) {
      if (!b.tier || KD_BUILD[b.type].wall) continue;
      const k = b.hp / hpOf(b.type, b.tier);
      if (k < 0.6 && Math.random() < 0.7) this.puff(b.x, (b.g ? b.g.position.y : 0) + 3, b.z, 1, 0x6e6a66, 1.2);
      if (k < 0.3 && Math.random() < 0.8) this.puff(b.x, (b.g ? b.g.position.y : 0) + 2, b.z, 1, Math.random() < 0.5 ? 0xff7a1a : 0xffb02a, 0.7);
    }
    for (const k of this.st.kings || []) {
      const c2 = this.castles.get(k.i);
      if (!c2) continue;
      const h = k.hp / k.max;
      if (k.out) { if (Math.random() < 0.5) this.puff(k.x, (c2.top || 0) + 4, k.z, 1, 0x4a4644, 3); continue; }
      if (h < 0.7) this.puff(k.x + (Math.random() - 0.5) * 10, (c2.top || 0) + 8, k.z + (Math.random() - 0.5) * 10, 1, 0x6e6a66, 2);
      if (h < 0.4) this.puff(k.x + (Math.random() - 0.5) * 10, (c2.top || 0) + 6, k.z + (Math.random() - 0.5) * 10, 1, Math.random() < 0.5 ? 0xff7a1a : 0xffb02a, 1.2);
    }
  }
  // "under attack!": a horn and a button to go there (once every 20 s at most)
  alarm(x, z, what) {
    const t = this.now();
    if (this.alarmAt && t - this.alarmAt < 20) { this.alarmPos = { x, z }; return; }
    this.alarmAt = t; this.alarmPos = { x, z };
    sfx.playKd('horn', null, 0.7);
    this.el.alert.innerHTML = `${icon('warn')} ${esc(what)} <small>${this.settings.touch ? 'tap' : 'click'} to go there</small>`;
    this.el.alert.classList.remove('hidden');
    clearTimeout(this.alertT); this.alertT = setTimeout(() => this.el.alert.classList.add('hidden'), 9000);
  }
  // the research panel (the flask button or U)
  toggleResearch(on = !this.researchOpen) {
    this.researchOpen = on;
    this.el.research.classList.toggle('hidden', !on);
    if (on) { this.toggleBuild(false); this.renderResearch(); sfx.playClick(); }
  }
  renderResearch() {
    const me = this.me;
    if (!me || !this.researchOpen) return;
    const tech = new Set(me.tech || []), rs = me.rs, res = this.myRes();
    const html = `<div class="kd-bh"><b>Research</b><button data-p="rclose" aria-label="Close">✕</button></div><div class="kd-bl">${RESEARCH_IDS.map(id => {
      const R = RESEARCH[id], done = tech.has(id), now = rs && rs[0] === id, locked = R.need && !tech.has(R.need);
      const state = done ? '<em class="done">✓ done</em>' : now ? '<em class="now">researching… <i data-v="rbar"></i></em>' : locked ? `<em>needs ${esc(RESEARCH[R.need].name)}</em>` : `<span>${resHTML(R.cost)} · ${R.time} s</span>`;
      return `<button data-research="${id}" class="${done ? 'done' : ''}${!done && !now && (locked || rs || !canAfford(res, R.cost)) ? ' poor' : ''}"${done || now || locked || rs ? ' disabled' : ''}><b>${esc(R.name)}</b>${state}<small>${esc(R.desc)}</small></button>`;
    }).join('')}</div>`;
    if (html !== this.researchHTML) { this.researchHTML = html; this.el.research.innerHTML = html; }
    const bar = this.el.research.querySelector('[data-v="rbar"]');
    if (bar && rs) { const R = RESEARCH[rs[0]], left = Math.max(0, rs[1] - (this.now() - this.stAt)); bar.style.width = `${Math.round((1 - left / R.time) * 100)}%`; }
  }
  // out of the match: ask a kingdom still standing to let you join it (their player says yes or no)
  renderOut() {
    const own = (this.st.kings || []).find(k => k.id === this.myId), joined = (this.st.kings || []).find(k => !k.out && (k.mates || []).includes(this.myId));
    const show = !!(own && own.out && !joined && this.st.ph === 'play' && !this.st.sandbox);
    this.el.out.classList.toggle('hidden', !show);
    if (!show) return;
    const list = this.st.kings.filter(k => !k.out && !k.gone && !k.bot);
    const html = `<b>Your castle has fallen</b><span>Ask a kingdom still standing to let you join it: you would rule it together.</span><div>${list.map(k => `<button data-ask="${k.i}"${this.asked === k.i ? ' disabled' : ''}><i style="background:${KD_COLORS[k.col % KD_COLORS.length]}"></i>${esc(k.name)}${this.asked === k.i ? ' · asked…' : ''}</button>`).join('') || '<em>Nobody to ask</em>'}</div>`;
    if (html !== this.outHTML) { this.outHTML = html; this.el.out.innerHTML = html; }
  }
  // someone asks to join my kingdom
  askPop(e) {
    this.asks = this.asks || [];
    if (this.asks.some(a => a.from === e.from)) return;
    this.asks.push({ from: e.from, name: e.name, at: this.now() });
    this.renderAsks();
    sfx.playChime(true);
  }
  renderAsks() {
    const list = (this.asks || []).filter(a => this.now() - a.at < 60);
    this.asks = list;
    this.el.asks.innerHTML = list.map(a => `<div><span><b>${esc(a.name)}</b> lost their castle and asks to join your kingdom.</span><button data-answer="${esc(a.from)}" data-yes="1" class="yes">Let them in</button><button data-answer="${esc(a.from)}">No</button></div>`).join('');
    this.el.asks.classList.toggle('hidden', !list.length);
  }
  // what a building can train, with what is still locked (and why)
  trainList(b) {
    const me = this.me, tech = new Set((me && me.tech) || []);
    const list = b ? KD_BUILD[b.type].train || [] : KD.train;
    return list.map(t => {
      const need = KD_UNITS[t].need && !tech.has(KD_UNITS[t].need) ? RESEARCH[KD_UNITS[t].need].name : t === 'knight' && b && b.tier < 2 ? 'a tier 2 barracks' : '';
      return { t, need };
    });
  }

  // ---------- buildings (stage 3) ----------
  // the host's building rows: id, kingdom, type, x·10, z·10, turn, tier (0 = being built), upgrading, progress %, health
  bldMsg(rows = []) {
    let walls = false;
    for (let i = 0; i + 9 < rows.length; i += 10) {
      const [id, k, ti, x, z, rot, tier, up, prog, hp] = rows.slice(i, i + 10), type = KD_BUILD_IDS[ti];
      if (!type) continue;
      let b = this.blds.get(id);
      const fresh = !b;
      if (!b) { b = { id, k, type, x: x / 10, z: z / 10, rot, tier: -1 }; this.blds.set(id, b); this.navDirty = true; }
      const tierChanged = b.tier !== tier, upChanged = b.up !== !!up;
      if ((tier >= 1) !== (b.tier >= 1)) this.navDirty = true;        // (a gate opens for its side once finished)
      if (!fresh && hp < b.hp - 0.5 && tier >= 1 && this.mine(b)) this.alarm(b.x, b.z, 'Your buildings are under attack!');
      Object.assign(b, { tier, up: !!up, prog: prog / 100, hp });
      if (KD_BUILD[type].wall) { walls = true; continue; }
      if (fresh || tierChanged || upChanged) this.drawBuilding(b);
      if (b.part) b.part.scale.y = 0.12 + 0.88 * (b.tier ? 1 : b.prog);
    }
    if (walls) this.wallsDirty = true;
    if (this.inspect && this.inspect.b) this.selDirty = true;
  }
  bldGone(ids = []) {
    for (const id of ids) {
      const b = this.blds.get(id);
      if (!b) continue;
      this.undrawBuilding(b);
      this.blds.delete(id);
      if (KD_BUILD[b.type].wall) this.wallsDirty = true;
      if (this.inspect && this.inspect.b === id) { this.inspect = null; this.selDirty = true; }
    }
    if (ids.length) this.navDirty = true;
  }
  groundTop(type, x, z, rot) {
    const r = solidRect(type, x, z, rot);
    let top = 0;
    for (let a = r.x0; a <= r.x1 + 0.01; a += Math.max(1, (r.x1 - r.x0) / 3)) for (let c = r.z0; c <= r.z1 + 0.01; c += Math.max(1, (r.z1 - r.z0) / 3)) top = Math.max(top, heightAt(this.map, a, c));
    return top;
  }
  drawBuilding(b) {
    this.undrawBuilding(b);
    const k = this.king(b.k), col = KD_COLORS[(k ? k.col : b.k) % KD_COLORS.length];
    const g = new THREE.Group();
    g.position.set(b.x, this.groundTop(b.type, b.x, b.z, b.rot), b.z);
    g.rotation.y = b.rot * Math.PI / 2;
    const part = makeBuilding(b.type, Math.max(1, b.tier + (b.up ? 1 : 0) * 0), col);
    g.add(part);
    b.part = part;
    if (b.tier === 0 || b.up) { const B = KD_BUILD[b.type]; const sc = makeScaffold(b.type, B.w * 0.92, (B.solid ? B.solid[1] : B.d) * 0.92); if (B.solid) sc.position.z = -B.solid[2]; g.add(sc); b.scaf = sc; }
    part.scale.y = 0.12 + 0.88 * (b.tier ? 1 : b.prog);
    this.scene.add(g);
    b.g = g;
  }
  undrawBuilding(b) {
    if (!b.g) return;
    this.scene.remove(b.g);
    b.g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    b.g = null; b.part = null; b.scaf = null;
  }
  // every wall segment as one InstancedMesh (being built: grows up out of the ground)
  drawWalls() {
    this.wallsDirty = false;
    const W = this.walls, m = new THREE.Matrix4(), c = new THREE.Color();
    let n = 0;
    for (const b of this.blds.values()) {
      if (!KD_BUILD[b.type].wall || n >= W.instanceMatrix.count) continue;
      const k = this.king(b.k), sy = (b.tier ? [1, 1.15, 1.3][b.tier - 1] : 0.1 + 0.9 * b.prog);
      m.compose(new THREE.Vector3(b.x, Math.max(0, heightAt(this.map, b.x, b.z)), b.z), new THREE.Quaternion(), new THREE.Vector3(1, sy, 1));
      W.setMatrixAt(n, m);
      c.set(b.tier ? 0xffffff : 0xd8c59a).lerp(new THREE.Color(KD_COLORS[(k ? k.col : 0) % KD_COLORS.length]), 0.12);
      W.setColorAt(n, c);
      n++;
    }
    W.count = n;
    W.instanceMatrix.needsUpdate = true;
    if (W.instanceColor) W.instanceColor.needsUpdate = true;
  }
  // my copy of the walking grid (to check where a building may go before asking the host)
  rebuildNav() {
    this.navDirty = false;
    const N = this.cnav;
    N.block.fill(0); N.gate.fill(-1);
    for (const k of this.st.kings || []) N.mark(k.x, k.z, KD.castleR, 1);
    for (const b of this.blds.values()) {
      const cells = rectCells(solidRect(b.type, b.x, b.z, b.rot));
      if (KD_BUILD[b.type].gate && b.tier >= 1) N.setGate(cells, b.k); else N.markCells(cells, 1);
    }
  }
  myRes() { const me = this.me; const r = me && this.resK[me.i]; return r ? { gold: r[0], wood: r[1], stone: r[2], food: r[3] } : { gold: 0, wood: 0, stone: 0, food: 0 }; }
  // the building drawn under a point on the ground
  pickBuilding(g) {
    if (!g) return null;
    let best = null;
    for (const b of this.blds.values()) {
      const [hx, hz] = halfSize(b.type, b.rot);
      if (Math.abs(g.x - b.x) <= hx + 0.4 && Math.abs(g.z - b.z) <= hz + 0.4) { if (!best || KD_BUILD[best.type].wall) best = b; }
    }
    return best;
  }
  pickNode(g, list, gone, r) {
    if (!g) return -1;
    let bi = -1, bd = r * r;
    list.forEach((t, i) => { if (gone(i)) return; const d = (t[0] - g.x) ** 2 + (t[1] - g.z) ** 2; if (d < bd) { bd = d; bi = i; } });
    return bi;
  }
  pickTree(g) { const me = this.me; return this.pickNode(g, this.map.trees, (i) => this.world.treeGone(i) || (me && (this.st.kings || []).some(k => Math.hypot(k.x - this.map.trees[i][0], k.z - this.map.trees[i][1]) < CASTLE_R + 3)), 2.4); }
  pickRock(g) { return this.pickNode(g, this.map.rocks, (i) => this.world.rockGone(i), 2.8); }
  selWorkers() { return [...this.sel].map(id => this.units.get(id)).filter(u => u && this.mine(u) && KD_UNITS[u.type].role === 'work'); }
  // send the selected workers to work on something (and anyone else selected walks there)
  workOrder(target, g) {
    const workers = this.selWorkers();
    if (!workers.length) return false;
    this.transport.send({ t: 'kdCmd', k: 'work', ids: workers.map(u => u.id), ...target });
    const others = [...this.sel].filter(id => !workers.some(u => u.id === id));
    if (others.length && g) this.transport.send({ t: 'kdCmd', k: 'move', ids: others, x: Math.round(g.x * 10) / 10, z: Math.round(g.z * 10) / 10 });
    if (g) this.marker(g.x, g.z);
    sfx.playClick();
    return true;
  }

  // ---------- placing a building ----------
  startPlace(type) {
    if (this.st.ph !== 'play' || !this.me || this.me.out) return;
    this.cancelPlace();
    const B = KD_BUILD[type];
    if (!canAfford(this.myRes(), costOf(type, 1))) { this.hint(`Not enough for a ${B.name.toLowerCase()}: ${costText(costOf(type, 1))}`); sfx.playDeny(); }
    this.place = { type, rot: this.lastRot || 0, x: null, z: null, a: null, ok: false, why: '' };
    if (this.padUI) { this.setPadUI(false); this.setPadAim(true); }
    this.toggleBuild(false);
    this.clearSel();
    this.root.classList.add('kd-placing');
    this.renderPlace();
    if (this.padAim) { this.hint(B.wall ? 'A where the wall starts, A again where it ends · B stops' : 'Move it with the left stick · A builds · RB turns · B stops'); return; }
    this.hint(B.wall ? (this.settings.touch ? 'Tap where the wall starts, then where it ends' : 'Click where the wall starts, then where it ends') : this.settings.touch ? 'Tap where it should go, then press Build' : 'Click where it should go (R turns it, Esc stops)');
  }
  cancelPlace() {
    if (!this.place) return;
    this.place = null;
    if (this.ghost2) { this.scene.remove(this.ghost2.g); this.ghost2.g.traverse(o => { if (o.geometry && !o.isInstancedMesh) o.geometry.dispose(); }); this.ghost2.rect && (this.scene.remove(this.ghost2.rect), this.ghost2.rect.geometry.dispose()); this.ghost2 = null; }
    this.root.classList.remove('kd-placing');
    this.renderPlace();
  }
  rotatePlace() { if (!this.place) return; this.place.rot = this.lastRot = (this.place.rot + 1) & 3; this.place.key = ''; sfx.playClick(); }
  // the see-through building where it would go, a green / red outline round its ground, and why not (if it can't)
  updatePlace(g) {
    const P = this.place, me = this.me;
    if (!P || !me) return;
    if (g) { P.x = Math.round(g.x * 2) / 2; P.z = Math.round(g.z * 2) / 2; }
    if (P.x == null) return;
    const key = `${P.x},${P.z},${P.rot},${P.a ? P.a.x + ',' + P.a.z : ''},${this.blds.size}`;
    if (key === P.key) return;
    P.key = key;
    if (this.navDirty) this.rebuildNav();
    const B = KD_BUILD[P.type], list = [...this.blds.values()], res = this.myRes();
    if (!this.ghost2 || this.ghost2.type !== P.type || this.ghost2.rot !== P.rot) {
      if (this.ghost2) { this.scene.remove(this.ghost2.g); if (this.ghost2.rect) { this.scene.remove(this.ghost2.rect); this.ghost2.rect.geometry.dispose(); } }
      const g2 = new THREE.Group();
      if (B.wall) { const w = makeWallMesh(40); w.material = this.ghostMat; w.castShadow = false; g2.add(w); g2.userData.w = w; }
      else { const m = makeBuilding(P.type, 1, KD_COLORS[me.col % KD_COLORS.length]); m.material = this.ghostMat; m.castShadow = false; g2.add(m); g2.rotation.y = P.rot * Math.PI / 2; }
      this.scene.add(g2);
      this.ghost2 = { g: g2, type: P.type, rot: P.rot, rect: null };
    }
    let why = '', n = 1;
    if (B.wall) {
      const a = P.a || { x: P.x, z: P.z };
      const cells = wallCells(a.x, a.z, P.x, P.z);
      const W = this.ghost2.g.userData.w, m = new THREE.Matrix4();
      let good = 0;
      cells.forEach((c, i) => {
        const p = this.cnav.centre(c), bad = placeProblem(this.map, this.cnav, this.st.kings, list, me, 'wall', p.x, p.z, 0);
        if (!bad) good++; else if (!why) why = bad;
        m.compose(new THREE.Vector3(p.x, Math.max(0, heightAt(this.map, p.x, p.z)), p.z), new THREE.Quaternion(), new THREE.Vector3(1, bad ? 0.35 : 1, 1));
        W.setMatrixAt(i, m);
      });
      W.count = cells.length; W.instanceMatrix.needsUpdate = true;
      n = good;
      if (good) why = '';
    } else {
      why = placeProblem(this.map, this.cnav, this.st.kings, list, me, P.type, P.x, P.z, P.rot);
      this.ghost2.g.position.set(P.x, this.groundTop(P.type, P.x, P.z, P.rot), P.z);
    }
    if (!why && !canAfford(res, costOf(P.type, 1), n)) why = 'money';
    P.ok = !why; P.why = why; P.n = n;
    this.ghostMat.color.set(P.ok ? 0xb8ffb0 : 0xff9a8a);
    if (this.ghost2.rect) { this.scene.remove(this.ghost2.rect); this.ghost2.rect.geometry.dispose(); }
    if (!B.wall) {
      const [hx, hz] = halfSize(P.type, P.rot);
      this.ghost2.rect = this.groundRect(P.x - hx, P.z - hz, P.x + hx, P.z + hz, P.ok ? 0x6dff7a : 0xff4a3a);
      this.scene.add(this.ghost2.rect);
    }
    this.renderPlace();
  }
  // a rectangle outline lying on the ground
  groundRect(x0, z0, x1, z1, colour) {
    const pts = [];
    const add = (x, z) => pts.push(new THREE.Vector3(x, Math.max(0, heightAt(this.map, x, z)) + 0.3, z));
    for (let x = x0; x < x1; x += 1) add(x, z0);
    for (let z = z0; z < z1; z += 1) add(x1, z);
    for (let x = x1; x > x0; x -= 1) add(x, z1);
    for (let z = z1; z > z0; z -= 1) add(x0, z);
    add(x0, z0);
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.lineMat(colour));
    line.renderOrder = 5;
    return line;
  }
  lineMat(colour) { const key = 'lm' + colour; if (!this[key]) this[key] = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.95, depthTest: false }); return this[key]; }
  // a tap / click while placing: walls take a start and an end; on a touch screen a tap only moves it (Build confirms)
  placeTap(g, confirm = false) {
    const P = this.place;
    if (!P || !g) return;
    const B = KD_BUILD[P.type];
    if (B.wall && !P.a) { P.a = { x: Math.round(g.x * 2) / 2, z: Math.round(g.z * 2) / 2 }; this.updatePlace(g); sfx.playClick(); return; }
    this.updatePlace(g);
    if (this.settings.touch && !confirm) return;
    this.confirmPlace();
  }
  confirmPlace() {
    const P = this.place;
    if (!P || P.x == null) return;
    if (!P.ok) { this.hint(PLACE_WHY[P.why] || 'It can\'t go there'); sfx.playDeny(); return; }
    if (KD_BUILD[P.type].wall) this.transport.send({ t: 'kdBuild', type: 'wall', x: P.a.x, z: P.a.z, x2: P.x, z2: P.z });
    else this.transport.send({ t: 'kdBuild', type: P.type, x: P.x, z: P.z, rot: P.rot });
    sfx.playBuy();
    // walls: the next one starts where this one ended; Shift (PC) keeps building the same thing
    if (KD_BUILD[P.type].wall) { P.a = { x: P.x, z: P.z }; P.key = ''; }
    else if (!this.shiftHeld) this.cancelPlace();
    else P.key = '';
  }
  renderPlace() {
    const el = this.el.place, P = this.place;
    if (!P) { el.classList.add('hidden'); return; }
    const B = KD_BUILD[P.type], n = B.wall ? Math.max(1, P.n || 1) : 1;
    el.classList.remove('hidden');
    const html = `<b>${esc(B.name)}${B.wall && P.n > 1 ? ` × ${P.n}` : ''}</b><span>${resHTML(costOf(P.type, 1), n)}</span>${P.why && P.x != null ? `<em>${esc(PLACE_WHY[P.why] || '')}</em>` : ''}
      <div>${B.wall ? '' : `<button data-p="rot">${icon('reload')} Turn <small class="kbd">${this.padAim ? 'RB' : 'R'}</small></button>`}${this.settings.touch || this.padAim ? `<button data-p="ok" class="ok"${P.ok ? '' : ' disabled'}>${icon('hammer')} Build${this.padAim ? ' <small class="kbd">A</small>' : ''}</button>` : ''}<button data-p="no">✕ <small class="kbd">${this.padAim ? 'B' : 'Esc'}</small></button></div>`;
    if (html !== this.placeHTML) { this.placeHTML = html; el.innerHTML = html; }
  }
  toggleBuild(on = !this.buildOpen) {
    this.buildOpen = on;
    this.el.build.classList.toggle('hidden', !on);
    if (on) { this.renderBuildMenu(); sfx.playClick(); }
  }
  renderBuildMenu() {
    const res = this.myRes();
    this.el.build.innerHTML = `<div class="kd-bh"><b>Build</b><button data-p="close" aria-label="Close">✕</button></div><div class="kd-bl">${KD_BUILD_IDS.map(t => {
      const B = KD_BUILD[t], ok = canAfford(res, costOf(t, 1));
      return `<button data-place="${t}" class="${ok ? '' : 'poor'}"><b>${esc(B.name)}</b><span>${resHTML(costOf(t, 1))}${B.wall ? ' a piece' : ''}</span><small>${esc(B.desc)}</small></button>`;
    }).join('')}</div>`;
  }
  buildingCard(b) {
    const B = KD_BUILD[b.type], k = this.king(b.k), mine = this.me && b.k === this.me.i, max = hpOf(b.type, Math.max(1, b.tier));
    let h = `<div class="kd-ch"><i style="background:${KD_COLORS[(k ? k.col : 0) % KD_COLORS.length]}"></i><b>${esc(B.name)}</b><span>${b.tier ? `tier ${b.tier}` : ''}${mine ? ' · yours' : k ? ` · ${esc(k.name)}'s` : ''}</span></div>
      <div class="kd-stats"><span>Health <b data-v="bhp"></b> / ${max}</span><span data-v="bstate"></span></div>`;
    if (!mine) return h + `<p>${esc(B.desc)}</p>`;
    const t = Math.max(1, b.tier) - 1, lines = [];
    if (b.type === 'house') lines.push(`Room for ${KD_BUILD.house.cap.slice(0, Math.max(1, b.tier)).reduce((a, c) => a + c, 0)} troops`);
    if (B.jobs) lines.push(`Workers <b data-v="bjobs"></b> / ${B.jobs[t]}`);
    if (b.type === 'farm') lines.push(`${B.rate[t]} food a second per worker`);
    if (b.type === 'mine') lines.push(`${B.rate[t]} stone and ${B.gold[t]} gold a second per worker`);
    if (b.type === 'tower') lines.push(`Range ${B.range[t]} m`);
    if (b.type === 'blacksmith') lines.push(`+${B.boost[t]} attack and armour for every troop of yours`);
    if (b.type === 'market') lines.push(`+${B.income[t]} gold a second`);
    if (b.type === 'port') lines.push(`+${B.fish[t]} food a second from fishing`);
    if (lines.length) h += `<div class="kd-vs">${lines.map(l => `<span>${l}</span>`).join('')}</div>`;
    if (B.train && b.tier >= 1) {
      const q = this.bq.get(b.id) || { q: [] };
      h += `<div class="kd-train">${this.trainList(b).map(({ t: u, need }) => `<button data-train="${KD_UNIT_IDS.indexOf(u)}" data-at="${b.id}"${q.q.length >= KD.queue || need ? ' disabled' : ''}><b>${esc(KD_UNITS[u].name)}</b><small>${need ? `needs ${esc(need)}` : resHTML(KD_UNITS[u].cost)}</small></button>`).join('')}</div>`;
      if (q.q.length) h += `<div class="kd-queue">${q.q.map((ti, i) => `<button data-untrain="${i}" data-at="${b.id}">${esc(KD_UNITS[KD_UNIT_IDS[ti]].name)}${i === 0 ? '<i data-v="bar"></i>' : ''}<span>✕</span></button>`).join('')}</div>`;
    }
    if (b.type === 'market' && b.tier >= 1) {
      const rate = B.trade[t], n = KD.trade;
      h += `<div class="kd-trade">${['wood', 'stone', 'food'].map(r => `<span>${icon(r)} ${n}</span><button data-trade="${r}">Sell <small>+${Math.round(n * rate)} ${icon('coin')}</small></button><button data-trade="${r}" data-buy="1">Buy <small>−${Math.round(n * (1.2 - rate))} ${icon('coin')}</small></button>`).join('')}</div>`;
    }
    if (b.type === 'port') h += `<div class="kd-tip">Boats: select troops and ${this.settings.touch ? 'tap' : 'right-click'} your boat to board it; select the boat and ${this.settings.touch ? 'tap' : 'right-click'} a shore to land them.</div>`;
    const acts = [];
    if (b.tier >= 1 && b.tier < 3 && !b.up) {
      const need = TIER_NEEDS[b.tier + 1], me = this.me, ok = !need || (me && (me.tech || []).includes(need));
      acts.push(`<button data-up="${b.id}"${ok ? '' : ' disabled'}>${icon('up')} Upgrade <small>${ok ? resHTML(costOf(b.type, b.tier + 1)) : `needs ${esc(RESEARCH[need].name)}`}</small></button>`);
    }
    acts.push(`<button data-down="${b.id}" class="${this.sureDown === b.id ? 'sure' : ''}">${this.sureDown === b.id ? 'Sure? Pull it down' : b.tier ? 'Pull down' : 'Cancel'}</button>`);
    h += `<div class="kd-acts">${acts.join('')}<button data-a="clear" aria-label="Close">✕</button></div>`;
    if (this.selWorkers().length && (b.tier === 0 || b.up || B.jobs)) h += `<div class="kd-tip">${this.settings.touch ? 'Tap it again' : 'Right-click it'} to send the selected workers here.</div>`;
    return h;
  }

  // ---------- the card at the bottom left: what is selected (stats), or a castle (training) ----------
  renderSel() {
    this.selDirty = false;
    for (const id of [...this.sel]) if (!this.units.has(id)) this.sel.delete(id);
    if (this.inspect && this.inspect.unit && !this.units.has(this.inspect.unit)) this.inspect = null;
    const el = this.el.sel, list = [...this.sel].map(id => this.units.get(id));
    let html = '';
    if (this.inspect && this.inspect.b) { const b = this.blds.get(this.inspect.b); html = b ? this.buildingCard(b) : ''; }
    else if (this.inspect && this.inspect.castle != null) html = this.castleCard(this.king(this.inspect.castle));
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
    this.root.classList.toggle('kd-has-sel', !!html);
    this.updateCard();
  }
  // the buttons under a selection: Stop, Home, ✕ — and with boats about, Board (land troops get on the nearest boat of
  // mine) / Land (boats with troops aboard put them off on the nearest shore): one tap each, for phones
  actsHTML(list = null) {
    list = (list || [...this.sel].map(id => this.units.get(id))).filter(v => v && this.mine(v));
    const land = list.some(v => !isShip(v.type)), boats = list.filter(v => v.type === 'boat');
    const haveBoat = land && [...this.units.values()].some(v => this.mine(v) && v.type === 'boat' && v.st !== ST.dead);
    const loaded = boats.some(b => this.cargoOf(b) > 0);
    const extra = (haveBoat ? `<button data-a="board">${icon('boat')} Board boat</button>` : '') + (loaded ? `<button data-a="land">${icon('boat')} Land troops</button>` : '');
    return `<div class="kd-acts">${extra}<button data-a="stop">Stop <small class="kbd">X</small></button>${list.every(v => isShip(v.type)) ? '' : '<button data-a="home">Home <small class="kbd">V</small></button>'}<button data-a="clear" aria-label="Clear the selection">✕</button></div>`;
  }
  // tips under a boat's / warship's card
  shipTip(u) {
    const tap = this.settings.touch ? 'Tap' : 'Right-click';
    if (u.type === 'boat') return `<div class="kd-tip">${tap} water to sail, a shore to land the troops on board. To get troops on: select them, then ${this.settings.touch ? 'tap' : 'right-click'} this boat (or press Board boat).</div>`;
    return `<div class="kd-tip">${tap} water to sail, an enemy to attack it.</div>`;
  }
  unitCard(u) {
    if (!u) return '';
    const T = KD_UNITS[u.type], k = this.king(u.k), mine = this.mine(u);
    const names = (l) => l.filter(t => KD_UNITS[t]).map(t => PLURAL[t]).join(', ') || 'nobody in particular';
    return `<div class="kd-ch"><i style="background:${KD_COLORS[(k ? k.col : 0) % KD_COLORS.length]}"></i><b>${esc(T.name)}</b><span>${mine ? 'yours' : k ? `${esc(k.name)}'s` : ''}</span></div>
      <div class="kd-stats"><span>Health <b data-v="hp"></b> / ${T.hp}</span><span>Attack <b>${T.atk}${this.bonus(u, false)}</b></span><span>Armour <b>${T.arm}${this.bonus(u, true)}</b></span><span>Range <b>${T.range} m</b></span><span>Speed <b>${T.speed} m/s</b></span><span>Sight <b>${T.sight} m</b></span>${T.carry ? `<span>Aboard <b data-v="cargo"></b> / ${T.carry}</span>` : ''}</div>
      <div class="kd-vs"><span class="good">Strong against ${esc(names(T.strong))}</span><span class="bad">Weak against ${esc(names(T.weak))}</span></div>
      <div class="kd-doing" data-v="doing"></div>
      <p>${esc(T.desc)}</p>${mine && isShip(u.type) ? this.shipTip(u) : ''}${mine ? this.actsHTML([u]) : ''}`;
  }
  // the blacksmith's (and plate armour's, fletching's) extra for a troop, as "+n" (or nothing)
  bonus(u, def) {
    const k = this.king(u.k), T = KD_UNITS[u.type];
    if (!k || T.role === 'siege' || T.role === 'ship') return '';
    let b = k.boost || 0;
    if (def && (k.tech || []).includes('plate') && T.role !== 'work') b += 2;
    if (!def && (k.tech || []).includes('fletching') && T.role === 'ranged') b += 2;
    return b ? ` +${b}` : '';
  }
  castleCard(k) {
    if (!k) return '';
    const mine = this.me && k.i === this.me.i, play = this.st.ph === 'play';
    let h = `<div class="kd-ch"><i style="background:${KD_COLORS[k.col % KD_COLORS.length]}"></i><b>${mine ? 'Your castle' : `${esc(k.name)}'s castle`}</b><span>${k.out ? 'fallen' : ''}</span></div>
      <div class="kd-stats"><span>Health <b data-v="chp"></b></span><span>Troops <b data-v="cn"></b> / ${k.cap || 15}</span><span>Buildings <b>${k.bld || 0}</b></span>${k.boost ? `<span>Blacksmith <b>+${k.boost}</b></span>` : ''}</div>`;
    if (mine && !k.out) {
      h += `<div class="kd-train">${KD.train.map(t => `<button data-train="${KD_UNIT_IDS.indexOf(t)}"${!play || k.q.length >= KD.queue ? ' disabled' : ''}><b>${esc(KD_UNITS[t].name)}</b><small>${resHTML(KD_UNITS[t].cost)} · ${KD_UNITS[t].train} s</small></button>`).join('')}</div>`;
      h += k.q.length ? `<div class="kd-queue">${k.q.map((ti, i) => `<button data-untrain="${i}" title="Take it off the queue">${esc(KD_UNITS[KD_UNIT_IDS[ti]].name)}${i === 0 ? '<i data-v="bar"></i>' : ''}<span>✕</span></button>`).join('')}</div>`
        : `<div class="kd-tip">${play ? 'Train workers here: they come out of the gate. Soldiers are trained at a barracks (build one).' : 'Training starts when the match begins.'}</div>`;
      if (play) h += `<div class="kd-acts"><button data-b="research">${icon('flask')} Research${k.rs ? ` <small>${esc(RESEARCH[k.rs[0]].name)}…</small>` : ''}</button></div>`;
    }
    return h;
  }
  // the numbers on the card that change all the time (written in place, so its buttons stay pressable)
  updateCard() {
    const el = this.el.sel, set = (k, v) => { const e = el.querySelector(`[data-v="${k}"]`); if (e) e.textContent = v; };
    const one = this.inspect && this.inspect.unit ? this.units.get(this.inspect.unit) : this.sel.size === 1 ? this.units.get([...this.sel][0]) : null;
    if (one) {
      set('hp', Math.max(0, Math.round(one.hp))); set('doing', ST_NAME[one.st] || '');
      if (KD_UNITS[one.type].carry) set('cargo', this.cargoOf(one));
    }
    if (this.inspect && this.inspect.b) {
      const b = this.blds.get(this.inspect.b);
      if (b) {
        set('bhp', Math.max(0, Math.round(b.hp)));
        set('bstate', b.tier === 0 ? `Being built: ${Math.round(b.prog * 100)}%` : b.up ? `Upgrading to tier ${b.tier + 1}: ${Math.round(b.prog * 100)}%` : 'Ready');
        set('bjobs', [...this.units.values()].filter(u => this.mine(u) && (u.st === ST.farm || u.st === ST.dig) && Math.hypot(u.x - b.x, u.z - b.z) < 12).length);
        const bar = el.querySelector('[data-v="bar"]'), q = this.bq.get(b.id);
        if (bar && q && q.q.length) { const full = KD_UNITS[KD_UNIT_IDS[q.q[0]]].train * KD_BUILD[b.type].speed[Math.max(1, b.tier) - 1], left = Math.max(0, q.qt - (this.now() - this.stAt)); bar.style.width = `${Math.round((1 - left / full) * 100)}%`; }
      }
    }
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
    const at = b.dataset.at != null ? { b: Number(b.dataset.at) } : {};
    if (b.dataset.train != null) { this.transport.send({ t: 'kdTrain', u: Number(b.dataset.train), ...at }); sfx.playBuy(); return true; }
    if (b.dataset.untrain != null) { this.transport.send({ t: 'kdUntrain', i: Number(b.dataset.untrain), ...at }); sfx.playClick(); return true; }
    if (b.dataset.up) { this.transport.send({ t: 'kdUpgrade', b: Number(b.dataset.up) }); sfx.playBuy(); return true; }
    if (b.dataset.down) {
      const id = Number(b.dataset.down);
      if (this.sureDown !== id) { this.sureDown = id; this.selDirty = true; clearTimeout(this.sureT); this.sureT = setTimeout(() => { this.sureDown = null; this.selDirty = true; }, 3000); return true; }
      this.sureDown = null;
      this.transport.send({ t: 'kdDemolish', b: id }); sfx.playClick(); return true;
    }
    if (b.dataset.trade) { this.transport.send({ t: 'kdTrade', r: b.dataset.trade, buy: !!b.dataset.buy }); sfx.playBuy(); return true; }
    if (b.dataset.a === 'stop' || b.dataset.a === 'home') { this.order(b.dataset.a); return true; }
    if (b.dataset.a === 'clear') { this.clearSel(); return true; }
    if (b.dataset.a === 'board') { this.boardBoat(); return true; }
    if (b.dataset.a === 'land') {
      const ids = [...this.sel].map(id => this.units.get(id)).filter(v => v && this.mine(v) && v.type === 'boat').map(v => v.id);
      if (ids.length) { this.transport.send({ t: 'kdCmd', k: 'unload', ids }); sfx.playClick(); this.hint('The boat sails to the nearest shore and puts them off'); }
      return true;
    }
    return false;
  }

  renderTop() {
    const s = this.st, me = this.me, left = s.t < 0 ? null : s.t - (this.now() - this.stAt);
    if (s.ph === 'setup') {
      this.el.phase.textContent = `Setup ${clock(left)}`;
      this.el.sub.textContent = me ? 'Look round the map: the match starts soon' : 'The match starts soon';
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
    const standing = kings.filter(k => !k.out).length;
    this.el.lhead.innerHTML = `${icon('list')}<span>Kingdoms <small>${standing} of ${kings.length} standing</small></span><em>${this.listHidden ? 'Show' : 'Hide'}</em>`;
    this.el.list.innerHTML = `<div class="kd-lcols"><span>${esc(kdMapName(this.st.map))}</span><span>castle</span><span title="buildings">bld</span></div>` + kings.map(k => `<button class="kd-row${k.id === this.myId ? ' me' : ''}${k.out ? ' out' : ''}${k.gone ? ' gone' : ''}" data-king="${k.i}"><i style="background:${KD_COLORS[k.col % KD_COLORS.length]}"></i><span>${esc(k.name)}${k.bot ? ' (bot)' : ''}</span><small>${k.out ? 'fallen' : `${Math.round((k.hp / k.max) * 100)}%`}</small><em>${k.bld || 0}</em></button>`).join('');
  }
  setListHidden(on, save = true) {
    this.listHidden = on;
    this.root.classList.toggle('kd-list-hide', on);
    if (save) { try { localStorage.setItem('siteline-kd-list', on ? '1' : '0'); } catch {} }
    if (this.st) this.renderList();
  }
  // "How to play": what everything means, in short (opens by itself the first time on this device)
  toggleHelp(on = !this.helpOpen) {
    this.helpOpen = on;
    const el = this.el.help;
    el.classList.toggle('hidden', !on);
    if (!on) return;
    try { localStorage.setItem('siteline-kd-help', '1'); } catch {}
    this.toggleSays(false);
    const t = !!this.settings.touch;
    const row = (k, v) => `<li><b>${k}</b><span>${v}</span></li>`;
    el.innerHTML = `<div class="kd-bh"><b>How to play</b><button data-p="hclose" aria-label="Close">✕</button></div>
      <div class="kd-hcols">
      <section><h4>The goal</h4><p>Keep your castle standing and knock down the others. The last castle standing wins; if time runs out, the strongest kingdom wins.</p>
      <h4>Your resources (top left)</h4><ul>
        ${row(`${icon('coin')} Gold`, 'Earned from almost everything: loads carried home, building, kills. Your castle and markets add a little every second.')}
        ${row(`${icon('wood')} Wood`, 'Workers chop trees by themselves.')}
        ${row(`${icon('stone')} Stone`, 'Workers break rocks; a mine next to rocks gives more.')}
        ${row(`${icon('food')} Food`, 'From farms (and ports). Every troop costs food.')}
        ${row(`${icon('team')} Troops`, 'How many you have / how many fit. Houses make room for more.')}
      </ul></section>
      <section><h4>Getting started</h4><ol>
        <li>Workers gather and build on their own. Train more at your castle (${t ? 'tap' : 'click'} it).</li>
        <li>${icon('hammer')} <b>Build</b> houses and farms, then a barracks to train soldiers.</li>
        <li>${icon('flask')} <b>Research</b> unlocks upgrades, knights, siege engines and ships.</li>
        <li>${icon('swords')} <b>Army</b> selects all your soldiers: ${t ? 'tap' : 'right-click'} an enemy castle to attack it.</li>
      </ol>
      <h4>Controls</h4><ul>${t ? `
        ${row('Tap', 'select a troop, building or castle')}
        ${row('Tap the ground', 'send the selected troops there')}
        ${row(`${icon('select')} Box select`, 'then drag a box round troops')}
        ${row('One finger', 'move the map')}
        ${row('Two fingers', 'zoom and turn')}` : `
        ${row('Left click', 'select (drag a box, double click = all of a kind)')}
        ${row('Right click', 'send / attack / work there')}
        ${row('Left or right drag', 'move or turn the map; wheel zooms')}
        ${row('Keys', 'B build, U research, F army, H castle, X stop, V home, Tab kingdoms, G messages')}`}
      </ul>${this.padSeen ? `<h4>Controller</h4><ul>
        ${row('Left stick', 'move the map (the ring in the middle is where you point)')}
        ${row('Right stick, LT / RT', 'turn, zoom')}
        ${row('A', 'select (twice = all of a kind on screen); place a building')}
        ${row('X', 'send / attack / work at the ring')}
        ${row('Y', 'select your army (setup: Ready)')}
        ${row('B', 'stop placing, close, clear the selection')}
        ${row('LB / RB', 'build menu / research (RB turns a building while placing)')}
        ${row('D-pad', 'the on-screen buttons (A presses, B back to the map)')}
        ${row('L3 / View', 'your castle / the kingdoms list')}
      </ul>` : ''}</section></div>`;
    sfx.playClick();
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
  hint(text) { this.el.hint.textContent = text; this.el.hint.classList.add('show'); clearTimeout(this.hintT); this.hintT = setTimeout(() => this.el.hint.classList.remove('show'), Math.max(3000, String(text).length * 55)); }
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
  // ---------- a game controller (the same conventions as the board games): left stick moves the map, right stick turns
  // and zooms, LT / RT zoom; A acts where the ring in the middle of the screen points like a left click, X like a right click
  // (send / attack / work there), B backs out (stop placing, close, clear), Y your army, LB build, RB research (turns a
  // building while placing), L3 your castle, View the kingdoms list. The D-pad goes to the on-screen buttons: padnav.js moves
  // its highlight round them while buyOpen (A presses, B back to the map); open panels (build, research…) take it too.
  get buyOpen() { return !!(this.padUI || this.panelOpen()); }
  panelOpen() { return !!(this.buildOpen || this.researchOpen || this.helpOpen || this.saysOpen); }
  centre() { return { x: this.canvas.clientWidth / 2, y: this.canvas.clientHeight / 2 }; }
  setPadAim(on) {
    if (this.padAim === on) return;
    this.padAim = on;
    if (this.el && this.el.reticle) this.el.reticle.classList.toggle('hidden', !on);
  }
  setPadUI(on) {
    if (this.padUI === on) return;
    this.padUI = on;
    if (on) this.hint('D-pad moves between the buttons · A presses · B back to the map');
  }
  pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find(x => x && x.connected);
    if (!pad) { this.padPrev = null; return; }
    if (!this.padSeen) { this.padSeen = true; if (this.helpOpen) this.toggleHelp(true); }
    const btn = pad.buttons.map(b => !!(b && b.pressed));
    const prev = this.padPrev || btn;          // (buttons already down when it appears don't count)
    this.padPrev = btn;
    const edge = (i) => btn[i] && !prev[i];
    if (this.paused || this.chatOpen || this.buyOpen) return;
    const ax = (i) => { const v = pad.axes[i] || 0; return Math.abs(v) < 0.18 ? 0 : v; };
    const c = this.cam, lx = ax(0), ly = ax(1), rx = ax(2), ry = ax(3);
    const lt = pad.buttons[6] ? pad.buttons[6].value : 0, rt = pad.buttons[7] ? pad.buttons[7].value : 0;
    if (lx || ly) {
      this.goal = null; this.setPadAim(true);
      const sp = c.dist * 1.1 * dt, f = -ly, s = lx;
      c.x += (-Math.sin(c.yaw) * f + Math.cos(c.yaw) * s) * sp; c.z += (-Math.cos(c.yaw) * f - Math.sin(c.yaw) * s) * sp;
    }
    if (rx) { this.goal = null; c.yaw -= rx * 2.2 * dt; }
    const zoom = ry * 1.2 + (lt > 0.05 ? lt : 0) * 1.2 - (rt > 0.05 ? rt : 0) * 1.2;
    if (zoom) { this.goal = null; c.dist = clamp(c.dist * Math.exp(zoom * dt), ZOOM_MIN, ZOOM_MAX); }
    if (btn.some((b, i) => b && !prev[i])) this.setPadAim(true);
    const mid = this.centre();
    if (edge(0)) { if (this.place) this.placeTap(this.groundAt(mid.x, mid.y), true); else this.tap(mid); }
    if (edge(2)) this.command(mid);
    if (edge(1)) {
      if (this.place) this.cancelPlace();
      else if (this.sel.size || this.inspect) { this.clearSel(); sfx.playClick(); }
    }
    if (edge(3)) {
      if (this.st.ph === 'setup') { const me = this.me; if (me) { this.transport.send({ t: 'kdReady', on: !me.ready }); sfx.playClick(); } }
      else { this.selectArmy(); sfx.playClick(); }
    }
    if (edge(4)) { if (this.place) this.cancelPlace(); this.toggleResearch(false); this.toggleBuild(); }
    if (edge(5)) { if (this.place) this.rotatePlace(); else this.toggleResearch(); }
    if (edge(10)) this.home();
    if (edge(8)) { this.setListHidden(!this.listHidden); sfx.playClick(); }
    if (edge(12) || edge(13) || edge(14) || edge(15)) this.setPadUI(true);
  }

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
    // the screen changed size without telling us (phones, iPads): catch up
    this.sizeCheck = (this.sizeCheck || 0) - dt;
    if (this.sizeCheck <= 0) { this.sizeCheck = 0.3; if (window.innerWidth !== this.vw || window.innerHeight !== this.vh) this.onResize(); }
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
    this.world.update(this.t);
    for (const cs of this.castles.values()) cs.model.userData.update(this.t);
    // buildings: placing one (follows the mouse), walls, trees that were chopped or grew back, the chosen one's outline
    this.pollPad(dt);
    const aim = this.padAim ? this.centre() : this.hover;
    if (this.place && aim && (this.padAim || !this.settings.touch) && !this.paused) this.updatePlace(this.groundAt(aim.x, aim.y));
    else if (this.place) this.updatePlace(null);
    if (this.wallsDirty) this.drawWalls();
    this.world.flushTrees();
    const ib = this.inspect && this.inspect.b ? this.blds.get(this.inspect.b) : null, ibKey = ib ? `${ib.id}` : '';
    if (ibKey !== this.selRectKey) {
      this.selRectKey = ibKey;
      if (this.selRect) { this.scene.remove(this.selRect); this.selRect.geometry.dispose(); this.selRect = null; }
      if (ib) { const [hx, hz] = halfSize(ib.type, ib.rot); this.selRect = this.groundRect(ib.x - hx - 0.3, ib.z - hz - 0.3, ib.x + hx + 0.3, ib.z + hz + 0.3, this.mine(ib) ? 0xffffff : 0xff5a4a); this.scene.add(this.selRect); }
    }
    if (this.resDirty) this.renderRes();
    // the troops: slide, walk, rings under the selected ones; arrows, stones, smoke
    this.stepUnits(dt);
    this.stepFlying();
    this.stepPuffs(dt);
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
    if (this.hudT <= 0) { this.hudT = 0.25; this.renderTop(); this.renderSel(); this.renderRes(); this.renderResearch(); this.renderOut(); if (this.asks && this.asks.length) this.renderAsks(); }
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
    window.removeEventListener('orientationchange', this.onResize);
    if (window.visualViewport) window.visualViewport.removeEventListener('resize', this.onResize);
    this.root.removeEventListener('click', this.hudClick);
    clearTimeout(this.bigT); clearTimeout(this.hintT); clearTimeout(this.helpT);
    sfx.stopAmbience();
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
    this.root.classList.remove('kd-list-open', 'kd-list-hide', 'kd-has-sel', 'kd-watch', 'kd-narrow', 'kd-boxing', 'kd-placing');
    document.body.classList.remove('kd-mode');
    for (const c of this.castles.values()) c.model.userData.dispose();
    if (this.mark) { this.mark.mesh.geometry.dispose(); this.mark.mesh.material.dispose(); }
    this.cancelPlace();
    for (const b of this.blds.values()) this.undrawBuilding(b);
    this.walls.geometry.dispose(); this.walls.dispose(); this.ghostMat.dispose();
    if (this.selRect) this.selRect.geometry.dispose();
    clearTimeout(this.sureT);
    this.troops.dispose();
    for (const f of Object.values(this.fx)) { this.scene.remove(f); f.geometry.dispose(); f.material.dispose(); f.dispose(); }
    clearTimeout(this.alertT);
    this.world.dispose();
    if (this.post) this.post.dispose();
    this.renderer.dispose();
    cv.remove();
  }
}
