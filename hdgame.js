// Blend In: the game on your screen. The town's crowd (townspeople and hiders alike, all just "figures") is drawn
// from the host's updates a tenth of a second behind, smoothly. As a hider you move here, over the shoulder, as one
// of the crowd: walk, do the jobs on your list or grab gems, use your ability. As the hunter you walk in first person
// with a pistol: three tries a round (shooting a townsperson uses one). Caught hiders (and friends who joined
// mid-round) watch and see who is who. Before the first round everyone picks their two abilities (called powers in the code).
import * as THREE from 'three';
import * as CANNON from './cannon-es.js';
import { Input } from './input.js';
import { keyMap, keyLabel } from './keys.js';
import { HD, HD_MODES, MOVE, A, POSES, EMOTES, EMOTE_NAMES, TASKS, POWERS, HIDE_POWERS, HUNT_POWERS, outfit, rayBoxes, raySmoke, rayPerson, SIT_SHIFT, lowPose, clamp, angDiff } from './hdlogic.js';
import { loadHdMap, hdMapName } from './hdmaps.js';
import { Collider, makeRunner, stepRunner } from './drphys.js';
import { buildHdScene } from './hdview.js';
import { makePerson, makeHunter, animatePerson, overlay, showRagdoll, disposePerson } from './hdmodel.js';
import { makeViewModel, TEAM_COLORS } from './models.js';
import { poseViewModel } from './anim.js';
import { Ragdolls } from './ragdoll.js';
import { PostFX } from './post.js';
import { resolveGraphics } from './graphics.js';
import { keptEnv, metalEnv } from './envmap.js';
import * as sfx from './audio.js';
import { icon, iconHTML } from './icons.js';

const STEP = 1 / 120;          // movement's fixed step
const SEND_EVERY = 0.05;
const DELAY_MIN = 0.08, DELAY_MAX = 0.4, EXTRAP = 0.25;
const DEATH_CAM = 2.6;
const ROOM = { market: 'village', harbour: 'harbour', park: 'village', winter: 'snow', station: 'industrial' };
const EMOTE_ICON = { phone: 'signal', wave: 'wave', stretch: 'up', look: 'search' };
const EMOTE_LEN = { phone: 0, wave: 3, stretch: 4, look: 0 };
const SPEC_BACK = 4.2;
const PISTOL_HOLD = [0.088, -0.088, -0.28, 0.1];
// the hunter's sleeves in first person: the long charcoal coat
TEAM_COLORS.hdhunt = TEAM_COLORS.hdhunt || { ...TEAM_COLORS.def, body: '#2f3136', camo: ['#34363b', '#2c2e33', '#3a3c41', '#26282c'], glove: '#1e1f22', gloveTrim: '#121214' };

const fmtClock = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const wrapA = (a) => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

// a name over someone's head (spectators, the end of a round)
function nameSprite(text, color = '#ffffff', bg = 'rgba(10,11,13,0.62)') {
  const c = document.createElement('canvas'), g = c.getContext('2d');
  const font = '600 34px system-ui, sans-serif';
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 36, h = 56;
  c.width = w; c.height = h;
  g.font = font;
  g.fillStyle = bg;
  const r = 14; g.beginPath(); g.moveTo(r, 0); g.lineTo(w - r, 0); g.quadraticCurveTo(w, 0, w, r); g.lineTo(w, h - r); g.quadraticCurveTo(w, h, w - r, h); g.lineTo(r, h); g.quadraticCurveTo(0, h, 0, h - r); g.lineTo(0, r); g.quadraticCurveTo(0, 0, r, 0); g.fill();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 1);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false, fog: false }));
  sp.scale.set(0.42 * w / h, 0.42, 1); sp.renderOrder = 20;
  return sp;
}
function radialTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class HideGame {
  constructor({ transport, myId, roster, map, practice, settings, quality, isHost, onPause, hd }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings;
    this.isHost = isHost; this.onPause = onPause;
    this.hdMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.st = hd || { ph: 'wait', roles: {}, score: [], figs: [], gems: [], smokes: [], ready: [], hc: 0, t: 0, round: 0, rounds: 8, mode: 'task', tries: HD.tries };
    this.stAt = this.now();
    this.hoff = this.now() - (this.st.hc || 0);
    this.me = { role: null, f: 0, list: [], carried: 0, pk: { hide: HIDE_POWERS[0], hunt: HUNT_POWERS[0], ready: 0 }, pw: null, cdUntil: 0, mines: [], stuckUntil: 0, task: null, reveal: null, tries: HD.tries, life: 0 };

    // ---- renderer (as the rest of the game) ----
    const G = this.gfx = quality && typeof quality === 'object' ? quality : resolveGraphics(null, !!settings.touch);
    const usePost = G.ao || G.bloom || G.look || G.aa === 'fxaa';
    this.nativeAA = G.aa === 'msaa' && !usePost;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.nativeAA, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.basePR(G));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = G.shadows !== 'off';
    this.renderer.shadowMap.type = G.shadows === 'high' || G.shadows === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    this.post = usePost ? new PostFX(this.renderer, { ao: !!G.ao, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'game-canvas';
    document.getElementById('stage').appendChild(this.canvas);
    this.scene = new THREE.Scene();
    keptEnv(this.renderer, {}, (t) => { this.envTex = t; if (this.vmScene) this.vmScene.environment = t; });
    this.camera = new THREE.PerspectiveCamera(settings.fov || 75, window.innerWidth / window.innerHeight, 0.05, 700);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);
    // the hunter's pistol, drawn in its own pass (never inside a wall)
    this.vmScene = new THREE.Scene();
    this.vmScene.environment = this.envTex;
    this.vmCamera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight('#ffffff', '#776655', 1.9));
    const vmSun = new THREE.DirectionalLight('#fff6e8', 2.4); vmSun.position.set(1, 2, 1.5);
    const vmFill = new THREE.DirectionalLight('#cfe0ff', 0.9); vmFill.position.set(-2, 0.5, 0.5);
    this.vmScene.add(vmSun, vmFill);
    this.flashTex = radialTex('rgba(255,240,200,1)', 'rgba(255,160,40,0)');
    this.xrayMat = new THREE.MeshBasicMaterial({ color: '#ff5a3a', transparent: true, opacity: 0.6, depthFunc: THREE.GreaterDepth, depthWrite: false, fog: false });

    // ---- the screen ----
    this.root = document.getElementById('hdm');
    this.buildHud();
    this.root.classList.remove('hidden');
    document.body.classList.add('hd-mode');
    document.body.classList.toggle('touch', !!settings.touch);
    // the touch buttons this mode uses: ability (btn-alt), run (btn-inspect), the hand (btn-use), emotes (btn-emote)
    const $ = (id) => document.getElementById(id);
    this.tb = { alt: $('btn-alt'), run: $('btn-inspect'), use: $('btn-use'), emote: $('btn-emote'), fire: $('btn-fire') };
    this.tbWas = {};
    for (const [k, b] of Object.entries(this.tb)) if (b) this.tbWas[k] = { html: b.innerHTML, hidden: b.classList.contains('hidden') };
    if (this.tb.run) this.tb.run.innerHTML = icon('run');
    if (this.tb.use) this.tb.use.classList.add('hidden');
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.input = new Input(this.canvas, document.getElementById('touch'), settings);
    this.input.onPauseRequest = () => { if (!this.chatOpen && this.onPause) this.onPause(); };
    this.input.onLockError = () => this.toastHint('Your browser won\'t lock the mouse here: hold the RIGHT button and move the mouse to look', 6);
    // emotes: 1–4 (a controller's D-pad, the touch emote bar)
    this.onKey = (e) => {
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName) || e.repeat || !this.input.enabled) return;
      const k = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].indexOf(e.code);
      if (k >= 0 && e.type === 'keydown') this.emoteKey(k);
    };
    window.addEventListener('keydown', this.onKey);
    this.bindChat();
    this.onResize = () => {
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      this.viewW = w; this.viewH = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = this.vmCamera.aspect = w / h; this.camera.updateProjectionMatrix(); this.vmCamera.updateProjectionMatrix();
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);

    // ---- state ----
    this.figs = new Map();         // figure number → { model, buf, pos, … }
    this.deadModels = [];          // people lying as ragdolls (freed at the next round)
    this.smokes = [];              // { x, z, y, until } on this screen's clock
    this.gemIds = new Set();
    this.labels = new Map();       // figure / 'hunter' → name sprite
    this.hbuf = [];                // the hunter's updates
    this.hunterModel = null;
    this.snapGap = 0.05; this.snapLate = 0; this.delay = 0.12;
    this.camYaw = 0; this.camPitch = -0.18; this.camDist = 3.1; this.camDistNow = 3.1;
    this.specIdx = 0; this.specYaw = 0; this.specPitch = -0.32;
    this.bodyYaw = 0; this.emote = -1; this.emoteAt = 0; this.pickUntil = 0;
    this.lastShot = -9; this.kick = 0; this.aimUntil = 0;
    this.stepDist = 0; this.bobT = 0;
    this.pickSel = { row: 0, col: 0 }; this.padNavT = 0;
    this.xrayUntil = 0; this.xrayFigs = [];
    this.useMap(this.st.map || map);
    this.applyState(this.st, true);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.transport.send({ t: 'hdReady' });
  }

  now() { return performance.now() / 1000; }
  hostToLocal(hc) { return hc + this.hoff; }
  basePR(G = this.gfx) { return Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))); }
  nameOf(id) { const p = this.roster.find(q => q.id === id); return p ? p.name : (this.st.score || []).some(r => r[0] === id) ? '?' : '?'; }
  get lite() { return this.gfx.modelDetail === 'low' || this.gfx.textures === 'low'; }
  get role() { return (this.st.roles || {})[this.myId] || this.me.role || 'w'; }
  // what I am doing right now: 'menu' (before the first round), 'hide', 'hunt' or 'spec' (caught / watching)
  get part() {
    const ph = this.st.ph;
    if (ph === 'wait' || ph === 'pick' || ph === 'over') return 'menu';
    const r = this.role;
    return r === 'hunt' ? 'hunt' : r === 'hide' ? 'hide' : 'spec';
  }
  onLoaded() { this.loadedAt = performance.now(); }

  // ---------- the map ----------
  useMap(id) {
    if (this.mapId === id && this.view) return;
    this.mapId = id;
    this.map = loadHdMap(id);
    this.col = new Collider(this.map.boxes.map(b => ({ ...b, m: 1 })), []);
    this.clearFigs();
    this.buildView();
    if (this.rags) this.rags.clear();
    this.rags = new Ragdolls(this.scene, { w: 0, h: 0, cellSpans: () => [] });
    this.ragBoxes = new Set();
    sfx.setRoom(ROOM[id] || 'village', 'hd');
    sfx.startAmbience(`hd${id}`, false, { x: this.map.W / 2, z: this.map.D / 2 }, Math.max(this.map.W, this.map.D) / 2);
    this.me.runner = null;
  }
  buildView() {
    const gems = this.view ? [...this.gemIds] : [];
    if (this.view) { this.scene.remove(this.view.group); this.view.dispose(); }
    this.view = buildHdScene(this.map, this.renderer, this.gfx, this.envTex);
    this.scene.add(this.view.group);
    this.scene.fog = this.view.fog;
    this.gemIds = new Set();
    if (gems.length) this.syncGems(this.st.gems || [], true);
    for (const s of this.smokes) if (s.until > this.now()) this.view.addSmoke(s.x, s.z, s.until - this.now());
    this.view.setMines(this.me.mines || []);
  }
  applyGraphics(G) {
    const old = this.gfx || {}, R = this.renderer;
    const changed = (k) => String(old[k]) !== String(G[k]);
    this.gfx = G;
    if (changed('renderScale')) R.setPixelRatio(this.basePR(G));
    if (['ao', 'bloom', 'look', 'aa'].some(changed)) {
      if (this.post) this.post.dispose();
      const usePost = G.ao || G.bloom || G.look || G.aa === 'fxaa' || (G.aa === 'msaa' && !this.nativeAA);
      this.post = usePost ? new PostFX(R, { ao: !!G.ao, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    }
    if (changed('shadows')) { R.shadowMap.enabled = G.shadows !== 'off'; R.shadowMap.type = G.shadows === 'high' || G.shadows === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap; }
    if (['shadows', 'textures', 'viewDistance', 'effects', 'modelDetail'].some(changed)) {
      this.buildView();
      // (the people too: their materials follow the detail)
      if (changed('textures') || changed('modelDetail')) { for (const F of this.figs.values()) this.remodel(F); if (this.hunterModel) { this.scene.remove(this.hunterModel.root); disposePerson(this.hunterModel); this.hunterModel = null; } }
      this.scene.traverse(o => { if (o.material) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.needsUpdate = true; });
    }
  }

  // ---------- the crowd ----------
  addFig(f, seed) {
    const F = { f, seed, model: null, buf: [], pos: new THREE.Vector3(), yaw: 0, anim: 0, arg: 0, spd: 0, placed: false, seen: 0, startleAt: -9, stepD: 0, st: null, xr: null };
    this.remodel(F);
    this.figs.set(f, F);
    return F;
  }
  remodel(F) {
    const keep = F.model ? { p: F.model.root.position.clone(), r: F.model.root.rotation.y, vis: F.model.root.visible } : null;
    if (F.model) { this.scene.remove(F.model.root); disposePerson(F.model); }
    F.model = makePerson(outfit(F.seed, this.map.theme), this.map.theme, this.lite);
    F.model.body.castShadow = this.gfx.shadows !== 'off';
    F.model.root.visible = keep ? keep.vis : false;
    if (keep) { F.model.root.position.copy(keep.p); F.model.root.rotation.y = keep.r; }
    F.xr = null;
    if (this.xrayFigs.includes(F.f) && this.now() < this.xrayUntil) F.xr = overlay(F.model, this.xrayMat);
    this.scene.add(F.model.root);
  }
  dropFig(F) {
    this.scene.remove(F.model.root); disposePerson(F.model);
    this.figs.delete(F.f);
    this.dropLabel(F.f);
  }
  clearFigs() {
    for (const F of [...this.figs.values()]) this.dropFig(F);
    for (const m of this.deadModels) disposePerson(m);
    this.deadModels = [];
    for (const k of [...this.labels.keys()]) this.dropLabel(k);
  }
  // the crowd the host says is out there (new figures, changed outfits, gone ones)
  syncFigs(list) {
    const seen = new Set();
    for (const [f, seed] of list || []) {
      seen.add(f);
      const F = this.figs.get(f);
      if (!F) this.addFig(f, seed);
      else if (F.seed !== seed) { F.seed = seed; this.remodel(F); }
    }
    for (const F of [...this.figs.values()]) if (!seen.has(F.f)) this.dropFig(F);
  }
  // a person shot (caught or innocent): they fall as a ragdoll
  ragFig(F, dx, dz, hard) {
    const m = F.model;
    m.root.updateMatrixWorld(true);
    this.ragAround(m.root.position.x, m.root.position.y, m.root.position.z);
    const id = `fig${F.f}`;
    this.rags.spawn(id, m, { x: dx * 3, y: 1, z: dz * 3 }, { dir: [dx * 0.5, 0.25, dz * 0.5], force: hard ? 55 : 35, part: 'chest' });
    const r = this.rags.list.find(q => q.id === id);
    if (r) showRagdoll(r.group);
    this.scene.remove(m.root);
    if (m.body) { m.body.geometry.dispose(); m.body = null; }
    this.deadModels.push(m);
    this.figs.delete(F.f);
    this.dropLabel(F.f);
    return r;
  }
  ragAround(x, y, z) {
    const R = 6;
    for (const b of this.map.boxes) {
      if (this.ragBoxes.has(b) || b.water || b.y1 <= 0.02 || b.x1 < x - R || b.x0 > x + R || b.z1 < z - R || b.z0 > z + R || b.y0 > y + R) continue;
      this.ragBoxes.add(b);
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: 1, collisionFilterMask: 2 });
      body.addShape(new CANNON.Box(new CANNON.Vec3((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2)));
      body.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      this.rags.world.addBody(body);
    }
  }
  // the task spot a figure doing a job is at (for the sitting shift and what it holds)
  stationAt(x, z, max = 0.35) {
    let best = null, bd = max;
    for (const s of this.map.stations) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  }

  // ---------- labels ----------
  setLabel(key, text, color) {
    const L = this.labels.get(key);
    if (L && L.text === text && L.color === color) return L.sp;
    if (L) this.dropLabel(key);
    const sp = nameSprite(text, color);
    this.scene.add(sp);
    this.labels.set(key, { sp, text, color, used: true });
    return sp;
  }
  dropLabel(key) {
    const L = this.labels.get(key);
    if (!L) return;
    this.scene.remove(L.sp); L.sp.material.map.dispose(); L.sp.material.dispose();
    this.labels.delete(key);
  }

  // ---------- messages from the host ----------
  onMessage(m) {
    switch (m.t) {
      case 'roster': this.roster = m.roster; return;
      case 'hd': return this.applyState(m.s, !!m.fresh);
      case 'hds': return this.onSnap(m);
      case 'hdMe': return this.onMe(m);
      case 'hdGem': return this.onGem(m);
      case 'hdFx': return this.onFx(m);
      case 'hdCatch': return this.onCatch(m);
      case 'hdOops': return this.onOops(m);
      case 'hdOutfit': {
        const F = this.figs.get(m.f);
        if (F) {
          F.seed = m.s; this.remodel(F);
          const p = F.model.root.position;
          this.view.burst(p.x, 1.1, p.z, '#ffffff', 10, { add: false, size: 0.7, speed: 1.6, up: 1, life: 0.7, g: 0, grow: 1.4 });
          sfx.playHide('outfit', { x: p.x, y: 1.2, z: p.z }, 0.8);
        }
        return;
      }
      case 'hdTrap': {
        this.view.mineBurst(m.x, m.z);
        sfx.playHide('trap', { x: m.x, y: 0.4, z: m.z });
        return;
      }
      case 'hdEv': {
        if (m.k === 'trapped') { this.toastHint(`[[mine]] Your trap mine caught someone! +${m.pts}`, 3.5); sfx.playHide('trap'); }
        else if (m.k === 'stuck') { this.big('Stuck in a trap!', m.lost ? `You dropped ${m.lost} gem${m.lost === 1 ? '' : 's'}` : 'Someone laid a mine here', 2.6, '#ffb02a'); this.flash('#ffb02a'); this.emote = -1; }
        else if (m.k === 'hinted') { this.toastHint('[[warn]] The hunter got a hint about where you are: move!', 4); sfx.playHide('hint'); }
        else if (m.k === 'life') { this.feedLine(`The hunter took an extra life (${m.tries} ${m.tries === 1 ? 'try' : 'tries'})`, '#ffcf9a', 'heart'); if (this.part !== 'hunt') sfx.playHide('life', null, 0.6); }
        return;
      }
      case 'hdX': {
        this.xrayUntil = this.now() + (m.time || HD.xray);
        this.xrayFigs = m.f || [];
        for (const fid of this.xrayFigs) { const F = this.figs.get(fid); if (F && !F.xr) F.xr = overlay(F.model, this.xrayMat); }
        sfx.playHide('xray');
        return;
      }
      case 'hdHint': this.view.showHint(m.x, m.z, m.r, m.time); this.hintAt = { x: m.x, z: m.z, until: this.now() + m.time }; sfx.playHide('hint'); this.toastHint('[[target]] A hider is somewhere inside the red ring', 4); return;
      case 'hdTaskGo': return this.taskGo(m);
      case 'hdTaskEnd': this.task = null; this.emote = -1; this.leaveSpot = true; return;
      case 'hdDone': {
        const name = TASKS[m.kind] ? TASKS[m.kind].name : 'Task';
        sfx.playHide(m.bonus ? 'list' : 'task');
        this.toastHint(`[[checks]] ${name}: +${m.pts}${m.bonus ? ` · list done, +${m.bonus} more! New list` : ''}`, 3.5);
        this.popPoints(m.pts + (m.bonus || 0));
        return;
      }
      case 'hdNo': {
        sfx.playDeny();
        if (m.why === 'busy') this.toastHint('Someone is already doing that', 2);
        else if (m.why === 'far') this.toastHint('Get a little closer', 2);
        return;
      }
      case 'hdUsed': {
        const P = POWERS[m.pw];
        if (!P) return;
        sfx.playHide(m.pw);
        if (m.pw === 'outfit') this.toastHint('[[shirt]] New clothes!', 2);
        if (m.pw === 'mine') this.toastHint('[[mine]] Trap mine laid (only you can see it)', 3);
        if (m.pw === 'smoke') this.toastHint('[[smoke]] Smoke screen: shots can\'t get through it', 3);
        if (m.pw === 'life') this.toastHint('[[heart]] One more try this round', 3);
        if (m.pw === 'xray') this.toastHint('[[eye]] Hiders behind walls show up red', 3);
        return;
      }
      case 'chat':
        if (this.settings.showChat !== false) this.chatLine(m.name, m.text);
        sfx.playClick();
        return;
      case 'toast': this.toastHint(m.text, 4); return;
    }
  }
  clockSample(hc) {
    const now = this.now(), v = now - hc, S = this.offS || (this.offS = []);
    S.push([now, v]);
    while (S.length && S[0][0] < now - 3) S.shift();
    let m = Infinity;
    for (const q of S) if (q[1] < m) m = q[1];
    this.hoff = m;
  }
  applyState(s, fresh) {
    const was = this.st;
    this.st = s; this.stAt = this.now();
    if (Number.isFinite(s.hc)) this.clockSample(s.hc);
    if (s.map && s.map !== this.mapId) { this.useMap(s.map); fresh = true; }
    if (fresh) this.newRound();
    this.syncFigs(s.figs);
    this.syncGems(s.gems || [], fresh);
    for (const [x, z, left] of s.smokes || []) if (!this.smokes.some(q => Math.hypot(q.x - x, q.z - z) < 0.3)) { this.smokes.push({ x, z, y: 0, until: this.now() + left }); this.view.addSmoke(x, z, left); }
    const ph = s.ph, wph = was ? was.ph : null;
    if (fresh && ph === 'intro') this.roundIntro();
    if (ph === 'play' && wph === 'intro') {
      sfx.playCue('go');
      if (this.part === 'hunt') { this.big('Find them!', `${s.tries} ${s.tries === 1 ? 'try' : 'tries'}: shooting a townsperson uses one`, 2.6, '#ff9a7a'); this.controlsHint(); }
      else if (this.part === 'hide') { this.big('The hunter is looking', '', 1.6, '#fff'); this.controlsHint(); }
    }
    if (ph === 'end' && wph !== 'end') this.roundOver(s);
    // (out of the abilities screen on a PC: the "Ready?" menu, so the click on Play takes the mouse)
    if (wph === 'pick' && ph !== 'pick' && !this.settings.touch && !document.pointerLockElement && !(this.input && this.input.lockUnavailable) && this.onPause && !this.paused) this.onPause(true);
    if (ph === 'pick' && wph !== 'pick') { this.pickSel = { row: 0, col: Math.max(0, HIDE_POWERS.indexOf(this.me.pk.hide)) }; if (this.input) this.input.releaseForMenu(); }
    this.renderPick();
  }
  newRound() {
    this.clearFigs();
    if (this.rags) this.rags.clear();
    this.view.clearRound();
    this.smokes = []; this.gemIds = new Set();
    this.hbuf = [];
    this.task = null; this.emote = -1; this.pickUntil = 0; this.caughtAt = null; this.myRag = null;
    this.xrayUntil = 0; this.xrayFigs = []; this.hintAt = null;
    this.me.runner = null; this.needPlace = true; this.leaveSpot = false;
    this.specIdx = 0; this.specCam = null;
    this.lastTick = null;
  }
  roundIntro() {
    const s = this.st, mode = HD_MODES[s.mode] ? HD_MODES[s.mode].name : '';
    if (this.part === 'hunt') {
      this.big('You are the hunter', `Eyes shut while they blend in… ${hdMapName(s.map)} · ${mode}`, 5, '#ff8a6a');
      sfx.playHide('ready');
    } else if (this.part === 'hide') {
      this.big('Blend in!', s.mode === 'gem' ? 'Grab gems without being spotted. Walk like the townspeople do' : 'Do the jobs on your list. Walk like the townspeople do', 5, '#9dffb5');
      sfx.playHide('ready');
    } else this.big(`Round ${s.round} of ${s.rounds}`, `${hdMapName(s.map)} · ${this.nameOf(s.hunter)} hunts`, 4, '#fff');
  }
  controlsHint() {
    if (this.settings.touch) return;
    const k = keyMap(this.settings.keys), L = (a) => keyLabel(k[a]);
    if (this.part === 'hunt') this.toastHint(`Click: shoot · ${L('walk')}: run · ${L('alt')}: ${POWERS[this.me.pw || 'xray'].name}`, 7);
    else this.toastHint(`${L('use')}: ${this.st.mode === 'gem' ? 'grab a gem / do a job' : 'do a job'} · ${L('walk')}: run (stands out!) · 1–4: gestures · ${L('alt')}: ${POWERS[this.me.pw || 'smoke'].name}`, 8);
  }
  roundOver(s) {
    const left = (s.hiders || []).filter(id => !(s.caught || []).includes(id));
    const why = s.why === 'all' ? 'Every hider was caught' : s.why === 'left' ? 'The hunter left' : 'Time is up';
    const mine = this.role === 'hunt' ? s.win === 'hunter' : this.role === 'hide';
    const names = left.map(id => this.nameOf(id));
    const sub = s.win === 'hiders' ? `${why} · still hiding: ${names.slice(0, 4).join(', ')}${names.length > 4 ? '…' : ''} (+${HD.points.survive} each)` : why;
    this.big(s.win === 'hiders' ? 'The hiders win the round' : 'The hunter wins the round', sub, 5, mine ? '#9dffb5' : '#ff8a6a');
    sfx.playCue(mine ? 'horn' : 'whistle');
    this.task = null;
  }
  syncGems(list, all) {
    const want = new Set(list.map(g => g[0]));
    if (all) { this.view.setGems(list.map(([id, x, z, gold]) => ({ id, x, z, gold: !!gold }))); this.gemIds = want; this.gemPos = new Map(list.map(g => [g[0], g])); return; }
    if (!this.gemPos) this.gemPos = new Map();
    for (const g of list) if (!this.gemIds.has(g[0])) { this.gemIds.add(g[0]); this.gemPos.set(g[0], g); this.view.gemAdd({ id: g[0], x: g[1], z: g[2], gold: !!g[3] }); }
    for (const id of [...this.gemIds]) if (!want.has(id)) { this.gemIds.delete(id); this.gemPos.delete(id); this.view.gemFade(id); }
  }
  onGem(m) {
    if (!this.gemPos) this.gemPos = new Map();
    if (m.a === 'add') { const g = m.g; if (!this.gemIds.has(g[0])) { this.gemIds.add(g[0]); this.gemPos.set(g[0], g); this.view.gemAdd({ id: g[0], x: g[1], z: g[2], gold: !!g[3] }); sfx.playHide('pick', { x: g[1], y: 0.8, z: g[2] }, 0.35); } }
    else if (m.a === 'take') {
      const g = this.gemPos.get(m.id);
      this.view.gemTake(m.id, g && g[3]);
      this.gemIds.delete(m.id); this.gemPos.delete(m.id);
      if (m.f && m.f === this.me.f) { sfx.playHide(g && g[3] ? 'gold' : 'gem'); this.popPoints(g && g[3] ? HD.points.gold : HD.points.gem, true); }
      else if (g) sfx.playHide(g[3] ? 'gold' : 'gem', { x: g[1], y: 0.8, z: g[2] }, 0.7);
    } else if (m.a === 'fade') { this.view.gemFade(m.id); this.gemIds.delete(m.id); if (this.gemPos) this.gemPos.delete(m.id); }
  }
  onMe(m) {
    const M = this.me, was = M.role, now = this.now();
    M.role = m.role; M.f = m.f; M.list = m.list || []; M.carried = m.carried || 0; M.pk = m.pk || M.pk; M.pw = m.pw; M.cdUntil = now + (m.cd || 0);
    M.mines = m.mines || []; M.stuckUntil = m.stuck ? now + m.stuck : 0; M.reveal = m.reveal; M.tries = m.tries; M.life = m.life;
    this.view.setMines(M.mines);
    if (m.task && !this.task) { const s = this.map.stations[m.task[0]]; if (s) this.task = { i: m.task[0], until: now + m.task[1], total: m.task[2] }; }
    if (!m.task && this.task && this.task.confirmed) this.task = null;
    if (was !== m.role) document.body.classList.toggle('hd-me-hunt', m.role === 'hunt');
    this.renderPick();
  }

  // ---------- updates from the host (20 a second) ----------
  onSnap(m) {
    if (Number.isFinite(m.hc)) this.clockSample(m.hc);
    const now = this.now(), t = this.hostToLocal(m.hc);
    if (this.lastSnapT != null && t - this.lastSnapT > 0.004 && t - this.lastSnapT < 1) this.snapGap = this.snapGap * 0.85 + (t - this.lastSnapT) * 0.15;
    if (this.lastSnapT != null && t < this.lastSnapT) return;
    this.lastSnapT = t;
    const late = Math.max(0, now - t);
    this.snapLate = Math.max(late, this.snapLate);
    const d = m.d || [];
    for (let i = 0; i + 7 < d.length; i += 8) {
      const f = d[i];
      let F = this.figs.get(f);
      if (!F) continue;
      F.buf.push([t, d[i + 1] / 100, d[i + 2] / 100, d[i + 3] / 100, d[i + 4] / 100, d[i + 5], d[i + 6], d[i + 7] / 10]);
      if (F.buf.length > 24) F.buf.shift();
      F.seen = now;
      // my own figure: where the round put me
      if (f === this.me.f && this.needPlace && this.part === 'hide') this.placeMe(d[i + 1] / 100, d[i + 2] / 100, d[i + 3] / 100, d[i + 4] / 100);
    }
    if (m.h) { this.hbuf.push([t, ...m.h]); if (this.hbuf.length > 24) this.hbuf.shift(); this.hSeen = now; }
    else this.hbuf.length = 0;
  }
  // a buffer sampled a little in the past: [x, y, z, yaw, anim, arg, spd] (or the hunter's [x, y, z, yaw, pitch, aim])
  sample(b, at, n) {
    if (!b.length) return null;
    if (at <= b[0][0]) return b[0].slice(1, n + 1);
    const L = b[b.length - 1];
    if (at >= L[0]) return L.slice(1, n + 1);
    let k = 0;
    while (k < b.length - 2 && b[k + 1][0] < at) k++;
    const P = b[k], Q = b[k + 1], f = (at - P[0]) / Math.max(1e-4, Q[0] - P[0]);
    const out = [P[1] + (Q[1] - P[1]) * f, P[2] + (Q[2] - P[2]) * f, P[3] + (Q[3] - P[3]) * f, P[4] + angDiff(Q[4], P[4]) * f];
    for (let j = 5; j <= n; j++) out.push(j >= 5 && n === 7 && j < 7 ? (f < 0.5 ? P[j] : Q[j]) : P[j] + (Q[j] - P[j]) * f);
    return out;
  }

  // ---------- each frame ----------
  loop(nowMs) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    if (this.gfx.fpsCap && nowMs - this.last < 1000 / this.gfx.fpsCap - 1.5) return;
    const dt = Math.max(0, Math.min(0.1, (nowMs - this.last) / 1000));
    this.last = nowMs;
    this.sizeCheck = (this.sizeCheck || 0) - dt;
    if (this.sizeCheck <= 0) { this.sizeCheck = 0.3; if (window.innerWidth !== this.viewW || window.innerHeight !== this.viewH) this.onResize(); }
    const now = this.now();
    this.buttons(dt, now);
    this.move(dt, now);
    this.send(dt);
    this.updateFigs(dt, now);
    this.updateHunter(dt, now);
    this.rags.update(dt);
    this.updateCamera(dt, now);
    this.view.update(dt, now, this.camera);
    if (this.view.snow) this.view.snow.soften(this.post);
    this.envT = (this.envT || 0) - dt;
    if (this.envT <= 0) { this.envT = 1; metalEnv(this.scene, this.envTex); }
    sfx.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, this.camera.rotation.y, this.camera.rotation.x);
    if (this.post) this.post.render(this.scene, this.camera);
    else { this.renderer.setRenderTarget(null); this.renderer.clear(); this.renderer.render(this.scene, this.camera); }
    if (this.part === 'hunt' && this.vm && this.st.ph !== 'intro') { this.poseVM(dt, now); this.renderer.clearDepth(); this.renderer.render(this.vmScene, this.vmCamera); }
    this.hud(dt, now);
  }

  // ---------- buttons and keys ----------
  buttons(dt, now) {
    const I = this.input;
    if (I.consume('escape') || I.consume('menu')) { if (this.chatOpen) this.closeChat(); else if (this.emoteOpen) this.toggleEmotes(false); else if (this.onPause) { if (document.pointerLockElement) { I.menuRelease = true; document.exitPointerLock(); } this.onPause(); } }
    const all = ['jump', 'use', 'click', 'alt', 'reload', 'chatAll', 'chatTeam', 'next', 'prev', 'buy', 'drop', 'map', 'hdEmote', 'inspect'];
    if (this.paused) { for (const a of all) I.consume(a); return; }
    if (I.consume('chatAll') || I.consume('chatTeam')) this.openChat();
    const part = this.part, ph = this.st.ph;
    const wheel = I.lastWheel; I.lastWheel = null;
    if (ph === 'pick') { this.pickPad(dt); return; }
    if (part === 'spec') {
      if (I.consume('click') || I.consume('next') || I.consume('jump')) this.cycleSpec(1);
      if (I.consume('prev')) this.cycleSpec(-1);
    }
    if (part === 'hide') {
      // the mouse wheel zooms (the controller's Y steps out, then back in); the D-pad / touch bar: gestures
      if (wheel === 'prev' && I.consume('prev')) this.camDist = clamp(this.camDist - 0.5, 1.8, 5.5);
      if (I.consume('next')) this.camDist = wheel === 'next' || this.camDist < 5.4 ? clamp(this.camDist + (wheel === 'next' ? 0.5 : 1.2), 1.8, 5.5) : 1.8;
      const pad = { buy: 0, prev: 1, drop: 2, map: 3 };
      for (const [a, k] of Object.entries(pad)) if (I.consume(a)) this.emoteKey(k);
      if (I.consume('hdEmote')) this.toggleEmotes();
      if (I.consume('use')) this.useKey(now);
      I.consume('click');
    }
    if (part === 'hunt' && I.consume('click')) this.shoot(now);
    if ((part === 'hide' || part === 'hunt') && I.consume('alt')) this.powerKey(now);
    for (const a of all) I.consume(a);
  }
  emoteKey(k) {
    if (this.part !== 'hide' || this.paused || this.chatOpen) return;
    if (this.task || this.stuck()) return;
    this.emote = this.emote === k ? -1 : k;
    this.emoteAt = this.now();
    this.toggleEmotes(false);
  }
  stuck() { return this.me.stuckUntil > this.now(); }
  // E: a gem in reach, else a job in reach (else: stop a job)
  useKey(now) {
    if (this.st.ph !== 'play' && this.st.ph !== 'intro') return;
    if (this.task) { this.transport.send({ t: 'hdTaskStop' }); return; }
    if (this.stuck()) return;
    const u = this.useTarget();
    if (!u) { sfx.playDeny(); return; }
    if (u.gem) {
      if (this.st.ph !== 'play') return;
      this.transport.send({ t: 'hdGemTake', id: u.gem[0] });
      this.pickUntil = now + 0.8; this.emote = -1;
      sfx.playHide('pick', null, 0.6);
    } else {
      this.transport.send({ t: 'hdTask', i: u.s.i });
      this.emote = -1;
    }
  }
  // what E would do now: { gem } or { s (a task spot), mine (on my list) } or null
  useTarget() {
    const R = this.me.runner;
    if (!R || this.part !== 'hide') return null;
    const x = R.p[0], z = R.p[2];
    if (this.st.mode === 'gem' && this.gemPos && this.st.ph === 'play') {
      let best = null, bd = HD.gemReach;
      for (const g of this.gemPos.values()) { const d = Math.hypot(g[1] - x, g[2] - z); if (d < bd) { bd = d; best = g; } }
      if (best) return { gem: best };
    }
    const want = new Set((this.me.list || []).filter(q => !q.done).map(q => q.k));
    let best = null, bd = Infinity;
    for (const s of this.map.stations) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d > HD.taskReach) continue;
      if (this.busy(s)) continue;
      const score = d - (want.has(s.kind) ? 0.6 : 0);
      if (score < bd) { bd = score; best = s; }
    }
    return best ? { s: best, mine: want.has(best.kind) } : null;
  }
  busy(s) {
    for (const F of this.figs.values()) if (F.f !== this.me.f && F.anim === A.task && Math.hypot(F.pos.x - s.x, F.pos.z - s.z) < 0.3) return true;
    return false;
  }
  taskGo(m) {
    const s = this.map.stations[m.i], R = this.me.runner;
    if (!s) return;
    this.task = { i: m.i, until: this.now() + m.dur, total: m.dur, confirmed: true, at: this.now() };
    this.emote = -1;
    if (R) { R.p[0] = s.x; R.p[2] = s.z; R.v[0] = R.v[2] = 0; }
    this.bodyYaw = s.yaw;
  }
  powerKey(now) {
    const pw = this.me.pw;
    if (!pw || this.st.ph !== 'play') { if (this.st.ph === 'intro') this.toastHint(`Abilities work ${HD.powerDelay} s into the round`, 2); sfx.playDeny(); return; }
    const left = this.me.cdUntil - now;
    if (left > 0.1) { sfx.playDeny(); this.toastHint(`${POWERS[pw].name}: ready in ${Math.ceil(left)} s`, 1.8); return; }
    if (pw === 'life' && this.me.life) { sfx.playDeny(); this.toastHint('Only one extra life a round', 2); return; }
    if (POWERS[pw].side === 'hide' && this.stuck()) { sfx.playDeny(); return; }
    this.transport.send({ t: 'hdPower' });
    this.me.cdUntil = now + 1;             // (the host's answer sets it)
  }
  toggleEmotes(on = !this.emoteOpen) {
    this.emoteOpen = !!on;
    this.el.emotes.classList.toggle('hidden', !this.emoteOpen);
  }

  // ---------- moving ----------
  placeMe(x, y, z, yaw) {
    this.me.runner = makeRunner(x, y, z, yaw);
    this.me.runner.h = MOVE.walk.H;
    this.bodyYaw = yaw;
    this.camYaw = yaw; this.camPitch = -0.2;
    this.needPlace = false;
    this.camSnap = true;
  }
  move(dt, now) {
    const part = this.part, I = this.input;
    const [lx, ly] = I.takeLook(dt);
    const frozen = this.paused || this.chatOpen || this.st.ph === 'pick';
    if (part === 'spec' || part === 'menu') {
      if (!frozen) { this.specYaw -= lx; this.specPitch = clamp(this.specPitch - ly, -1.2, 0.5); }
      return;
    }
    if (part === 'hunt' && !this.me.runner) {
      const h = this.map.hunter;
      this.me.runner = makeRunner(h.x, 0, h.z, h.yaw); this.me.runner.h = MOVE.hunt.H;
      this.camYaw = h.yaw; this.camPitch = 0; this.camY = null;
    }
    const R = this.me.runner;
    if (!R) return;
    const blind = part === 'hunt' && this.st.ph === 'intro';
    if (!frozen && !blind) {
      this.camYaw = wrapA(this.camYaw - lx);
      this.camPitch = clamp(this.camPitch - ly, part === 'hunt' ? -1.45 : -1.1, part === 'hunt' ? 1.45 : 0.55);
    }
    const stuck = part === 'hide' && this.stuck();
    const onTask = part === 'hide' && !!this.task;
    const picking = part === 'hide' && now < this.pickUntil - 0.2;
    let mx = frozen ? 0 : I.move.x, my = frozen ? 0 : I.move.y;
    // moving off a job stops it
    if (onTask && Math.hypot(mx, my) > 0.45 && now - (this.task.at || 0) > 0.5 && !this.task.stopSent) { this.task.stopSent = true; this.transport.send({ t: 'hdTaskStop' }); }
    if (onTask && !this.task.confirmed && now - (this.task.at || now) > 2) this.task = null;
    const lock = frozen || blind || stuck || onTask || picking;
    const sprint = I.walk || I.runHeld;
    const P = part === 'hunt' ? (sprint ? MOVE.huntRun : MOVE.hunt) : (sprint ? MOVE.sprint : MOVE.walk);
    const jp = I.consume('jump');
    if (Math.hypot(mx, my) > 0.1 && this.emote >= 0 && !lock) this.emote = -1;
    if (jp && this.emote >= 0) this.emote = -1;
    const others = [];
    const px = R.p[0], pz = R.p[2];
    for (const F of this.figs.values()) {
      if (F.f === this.me.f || !F.model.root.visible) continue;
      if (Math.abs(F.pos.x - px) < 2.5 && Math.abs(F.pos.z - pz) < 2.5) others.push([F.pos.x, F.pos.y, F.pos.z]);
    }
    if (part === 'hide' && this.hunterModel && this.hunterModel.root.visible) others.push([this.hpos.x, this.hpos.y, this.hpos.z]);
    const inp = { mx: lock ? 0 : mx, my: lock ? 0 : my, yaw: this.camYaw, pitch: this.camPitch, jump: false, jumpPress: !lock && jp, slidePress: false, lock };
    this.acc = Math.min(0.1, (this.acc || 0) + dt);
    let first = true;
    const ox = R.p[0], oz = R.p[2];
    while (this.acc >= STEP) {
      this.acc -= STEP;
      const ev = stepRunner(R, first ? inp : { ...inp, jumpPress: false }, STEP, { col: this.col, dyn: [], mask: 1, P, others });
      first = false;
      if (ev.land && ev.land > 3) sfx.playLand({ surface: this.view.surface(R.p[0], R.p[2]), hard: Math.min(1, ev.land / 10) });
    }
    if (R.p[1] < -4) { R.p[1] = 0.2; R.v[1] = 0; }
    // the body turns towards where it walks (a hider); the hunter's is the camera
    const vx = R.v[0], vz = R.v[2], sp = Math.hypot(vx, vz);
    if (part === 'hide' && !onTask && !stuck) {
      if (sp > 0.25) { const want = Math.atan2(-vx, -vz), d = angDiff(want, this.bodyYaw); this.bodyYaw = wrapA(this.bodyYaw + Math.sign(d) * Math.min(Math.abs(d), dt * (sp > 3 ? 12 : 8))); }
    } else if (part === 'hunt') this.bodyYaw = this.camYaw;
    if (onTask && this.task) { const s = this.map.stations[this.task.i]; if (s) this.bodyYaw = s.yaw; }
    // footsteps
    if (R.ground && !lock) {
      this.stepDist += Math.hypot(R.p[0] - ox, R.p[2] - oz);
      const len = part === 'hunt' ? (sp > 4 ? 1.35 : 1.0) : (sp > 3 ? 1.3 : 0.72);
      if (this.stepDist > len) { this.stepDist = 0; sfx.playStep({ surface: this.view.surface(R.p[0], R.p[2]) }); }
    }
    // the animation others see
    let anim = A.stand, arg = 0;
    if (stuck) anim = A.stuck;
    else if (onTask && this.task) { anim = A.task; const s = this.map.stations[this.task.i]; arg = s ? POSES.indexOf(TASKS[s.kind].pose) : 0; }
    else if (now < this.pickUntil) anim = A.pick;
    else if (!R.ground) anim = A.air;
    else if (this.emote >= 0) { anim = A.emote; arg = this.emote; const L = EMOTE_LEN[EMOTES[this.emote]]; if (L && now - this.emoteAt > L) this.emote = -1; }
    else if (sp > 0.3) anim = A.walk;
    this.myAnim = anim; this.myArg = arg; this.mySpd = sp;
    // the end of a job: step off the bench / out from the table to open ground
    if (this.leaveSpot && part === 'hide') {
      this.leaveSpot = false;
      const c = this.map.nav.nearest(R.p[0], R.p[2], 3);
      if (c >= 0 && !this.map.nav.open(R.p[0], R.p[2])) { const [cx, cz] = this.map.nav.mid(c); R.p[0] = cx; R.p[2] = cz; }
    }
  }
  send(dt) {
    this.sendT = (this.sendT || 0) + dt;
    if (this.sendT < SEND_EVERY) return;
    this.sendT = 0;
    const part = this.part, R = this.me.runner;
    if (!R || (part !== 'hide' && part !== 'hunt')) return;
    if (part === 'hunt' && this.st.ph === 'intro') return;
    const r2 = (v) => Math.round(v * 100) / 100;
    if (part === 'hunt') this.transport.send({ t: 'hds', s: [r2(R.p[0]), r2(R.p[1]), r2(R.p[2]), r2(this.camYaw), r2(this.camPitch), this.now() < this.aimUntil || this.input.fire ? 1 : 0, 0, r2(this.mySpd || 0)] });
    else this.transport.send({ t: 'hds', s: [r2(R.p[0]), r2(R.p[1]), r2(R.p[2]), r2(this.bodyYaw), r2(this.camPitch), this.myAnim | 0, this.myArg | 0, r2(this.mySpd || 0)] });
  }

  // ---------- the hunter's pistol ----------
  shoot(now) {
    const ph = this.st.ph, tries = Math.min(this.st.tries ?? 3, this.me.tries ?? 3);
    if (ph !== 'play') { sfx.playDeny(); return; }
    if (tries <= 0) { sfx.playDeny(); this.toastHint('Out of tries this round', 2); return; }
    if (now - this.lastShot < HD.shotGap) return;
    this.lastShot = now; this.aimUntil = now + 3; this.kick = 1;
    const cam = this.camera, o = [cam.position.x, cam.position.y, cam.position.z];
    const dv = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion), d = [dv.x, dv.y, dv.z];
    const wall = rayBoxes(this.map.boxes, o, d, 90), smoke = raySmoke(this.smokes, o, d, now), stop = Math.min(wall, smoke);
    let hit = null, ht = Infinity;
    for (const F of this.figs.values()) {
      if (!F.model.root.visible) continue;
      const k = F.st && F.anim === A.task ? SIT_SHIFT[F.st.sit] || 0 : 0;
      const bx = F.pos.x - Math.sin(F.yaw) * k, bz = F.pos.z - Math.cos(F.yaw) * k;
      const t = rayPerson(o, d, bx, F.pos.y, bz, 0.02, lowPose(F.anim, F.arg));
      if (t < ht && t < stop) { ht = t; hit = F; }
    }
    this.transport.send({ t: 'hdShot', o: o.map(v => Math.round(v * 1000) / 1000), d: d.map(v => Math.round(v * 10000) / 10000), f: hit ? hit.f : 0 });
    sfx.playShot('deagle');
    this.muzzleAt = now;
    const t = hit ? ht : Math.min(stop, 90), e = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
    // (the streak starts at the gun, a little right of and below the eye)
    const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw);
    this.view.tracer([o[0] + rx * 0.16 + d[0] * 0.5, o[1] - 0.12 + d[1] * 0.5, o[2] + rz * 0.16 + d[2] * 0.5], e, !!hit);
    if (!hit && t < 89) sfx.playImpact(smoke < wall ? null : this.view.surface(e[0], e[2]) === 'wood' ? 'wood' : 'stone', { x: e[0], y: e[1], z: e[2] });
    this.startle(o, e);
  }
  startle(o, e) {
    const now = this.now();
    for (const F of this.figs.values()) {
      const d = Math.min(Math.hypot(F.pos.x - o[0], F.pos.z - o[2]), Math.hypot(F.pos.x - e[0], F.pos.z - e[2]));
      if (d < 9 && now - F.startleAt > 0.9) F.startleAt = now + 0.04 + Math.random() * 0.18 + d * 0.01;
    }
  }
  poseVM(dt, now) {
    if (!this.vm) return;
    const vm = this.vm, R = this.me.runner;
    const sp = R ? Math.hypot(R.v[0], R.v[2]) : 0, bobK = R && R.ground ? Math.min(1, sp / 5) : 0;
    this.vmBob = (this.vmBob || 0) + dt * (5 + sp * 1.4) * (bobK > 0.05 ? 1 : 0);
    this.kick = Math.max(0, this.kick - dt * 5.5);
    const k = this.kick * this.kick, b = this.vmBob, H = PISTOL_HOLD;
    vm.position.set(H[0] + Math.sin(b) * 0.01 * bobK + Math.sin(now * 1.1) * 0.002, H[1] - Math.abs(Math.cos(b)) * 0.008 * bobK + k * 0.012, H[2] + k * 0.07);
    vm.rotation.set(k * 0.32 + Math.sin(now * 1.3) * 0.003, Math.sin(now * 0.7) * 0.004, Math.sin(b) * 0.02 * bobK);
    poseViewModel(vm, { reload: -1, shell: -1, reloadEmpty: false, empty: false, fireT: now - this.lastShot, hold: H, dt, bolt: -1, pump: -1 });
    this.vmFlash.visible = now - (this.muzzleAt || -9) < 0.05;
    if (this.vmFlash.visible) this.vmFlash.material.rotation = Math.random() * 6;
  }
  makeVM() {
    if (this.vm) return;
    this.vm = makeViewModel('deagle', 'hdhunt');
    this.vm.scale.setScalar(0.85);
    this.vmFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, color: '#ffd9a0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.vmFlash.scale.setScalar(0.42); this.vmFlash.position.set(0, 0, -0.02); this.vmFlash.visible = false;
    this.vm.userData.muzzle.add(this.vmFlash);
    this.vmScene.add(this.vm);
  }

  // ---------- drawing the crowd ----------
  updateFigs(dt, now) {
    if (this.snapLate) this.snapLate = Math.max(0, this.snapLate - dt * 0.1);
    const want = clamp(this.snapLate + this.snapGap * 1.3 + 0.015, DELAY_MIN, DELAY_MAX);
    this.delay += (want - this.delay) * Math.min(1, dt * (want > this.delay ? 4 : 0.8));
    const at = now - this.delay, part = this.part, cam = this.camera.position;
    const mine = part === 'hide' ? this.me.f : 0, R = this.me.runner;
    const reveal = new Map();
    for (const [pid, f] of this.st.ph === 'end' && this.st.reveal ? this.st.reveal : this.me.reveal || []) reveal.set(f, pid);
    const steps = [];
    for (const F of this.figs.values()) {
      const m = F.model;
      let s;
      if (F.f === mine && R) {
        s = [R.p[0], R.p[1], R.p[2], this.bodyYaw, this.myAnim | 0, this.myArg | 0, this.mySpd || 0];
        F.placed = true; F.seen = now;
      } else {
        if (!F.buf.length || now - F.seen > 2.5) { m.root.visible = false; continue; }
        s = this.sample(F.buf, at, 7);
        const L = F.buf[F.buf.length - 1];
        if (at > L[0]) { const e = Math.min(EXTRAP, at - L[0]); if (L[5] === A.walk && F.buf.length > 1) { const P = F.buf[F.buf.length - 2], dt2 = Math.max(0.02, L[0] - P[0]); s[0] += (L[1] - P[1]) / dt2 * e; s[2] += (L[3] - P[3]) / dt2 * e; } }
      }
      const ox = F.pos.x, oz = F.pos.z;
      if (!F.placed || Math.hypot(s[0] - F.pos.x, s[2] - F.pos.z) > 3) { F.pos.set(s[0], s[1], s[2]); F.yaw = s[3]; F.placed = true; }
      else if (F.f === mine) { F.pos.set(s[0], s[1], s[2]); F.yaw = s[3]; }
      else { const k = 1 - Math.exp(-dt * 26); F.pos.x += (s[0] - F.pos.x) * k; F.pos.y += (s[1] - F.pos.y) * k; F.pos.z += (s[2] - F.pos.z) * k; F.yaw = wrapA(F.yaw + angDiff(s[3], F.yaw) * (1 - Math.exp(-dt * 18))); }
      const ps = dt > 0 ? Math.hypot(F.pos.x - ox, F.pos.z - oz) / dt : 0;
      F.anim = s[4] | 0; F.arg = s[5] | 0;
      F.spd += ((F.f === mine ? s[6] : Math.min(6, s[6] > 0.05 ? s[6] : ps)) - F.spd) * Math.min(1, dt * 10);
      // a job: which spot (for sitting, what is in the hands)
      if (F.anim === A.task) { if (!F.st || Math.hypot(F.st.x - F.pos.x, F.st.z - F.pos.z) > 0.4) F.st = this.stationAt(F.pos.x, F.pos.z); }
      else F.st = null;
      m.root.visible = true;
      m.root.position.copy(F.pos);
      m.root.rotation.y = F.yaw + Math.PI;
      const sl = now - F.startleAt;
      animatePerson(m, dt, { anim: F.anim, arg: F.arg, speed: F.spd, air: F.anim === A.air, startle: sl > 0 && sl < 0.7 ? sl / 0.7 : 0, t: now + F.f * 1.37, sit: F.st && F.anim === A.task ? SIT_SHIFT[F.st.sit] || 0 : 0, station: F.st ? F.st.kind : null });
      if (F.xr && now > this.xrayUntil) { m.root.remove(F.xr); F.xr = null; }
      // names over the people who are really hiders (watching, the end of a round)
      if (reveal.has(F.f)) {
        const pid = reveal.get(F.f), me = pid === this.myId;
        const sp = this.setLabel(F.f, this.nameOf(pid), me ? '#ffd36a' : '#9dffb5');
        sp.position.set(F.pos.x, F.pos.y + 2.2 * (m.o ? m.o.tall : 1), F.pos.z);
        sp.visible = this.watchKey !== `f${F.f}`;   // (the one you watch: their name is in the bar below)
        this.labels.get(F.f).used = true;
      }
      // footsteps of the nearest walkers
      if (F.f !== mine && F.anim === A.walk && F.pos.y < 0.2) {
        const d = Math.hypot(F.pos.x - cam.x, F.pos.z - cam.z);
        if (d < 12) steps.push([d, F]);
      }
    }
    for (const [key, L] of this.labels) { if (key === 'hunter') continue; if (!L.used) this.dropLabel(key); else L.used = false; }
    steps.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < steps.length; i++) {
      const F = steps[i][1];
      F.stepD += F.spd * dt;
      if (F.stepD > (F.spd > 3 ? 1.3 : 0.72)) { F.stepD = 0; if (i < 4) sfx.playStep({ pos: { x: F.pos.x, y: F.pos.y, z: F.pos.z }, surface: this.view.surface(F.pos.x, F.pos.z) }); }
    }
  }
  updateHunter(dt, now) {
    const part = this.part, ph = this.st.ph;
    const show = part !== 'hunt' && part !== 'menu' && this.hbuf.length && (ph === 'intro' || ph === 'play' || ph === 'end') && now - (this.hSeen || 0) < 2;
    if (!show) { if (this.hunterModel) this.hunterModel.root.visible = false; this.dropLabel('hunter'); return; }
    if (!this.hunterModel) { this.hunterModel = makeHunter(this.lite); this.hunterModel.body.castShadow = this.gfx.shadows !== 'off'; this.scene.add(this.hunterModel.root); this.hpos = new THREE.Vector3(); this.hyaw = 0; this.hspd = 0; this.hStep = 0; this.hPlaced = false; }
    const m = this.hunterModel, s = this.sample(this.hbuf, now - this.delay, 6);
    const ox = this.hpos.x, oz = this.hpos.z;
    if (!this.hPlaced || Math.hypot(s[0] - ox, s[2] - oz) > 4) { this.hpos.set(s[0], s[1], s[2]); this.hyaw = s[3]; this.hPlaced = true; }
    else { const k = 1 - Math.exp(-dt * 24); this.hpos.x += (s[0] - ox) * k; this.hpos.y += (s[1] - this.hpos.y) * k; this.hpos.z += (s[2] - oz) * k; this.hyaw = wrapA(this.hyaw + angDiff(s[3], this.hyaw) * (1 - Math.exp(-dt * 16))); }
    const ps = dt > 0 ? Math.hypot(this.hpos.x - ox, this.hpos.z - oz) / dt : 0;
    this.hspd += (Math.min(7, ps) - this.hspd) * Math.min(1, dt * 8);
    m.root.visible = true;
    m.root.position.copy(this.hpos);
    m.root.rotation.y = this.hyaw + Math.PI;
    animatePerson(m, dt, { anim: this.hspd > 0.35 ? A.walk : A.stand, speed: this.hspd, aim: !!s[5], look: s[4], t: now });
    // the hunter's footsteps (heavier), and your heart when they come close
    const cam = this.camera.position, d = Math.hypot(this.hpos.x - cam.x, this.hpos.z - cam.z);
    if (this.hspd > 0.5) { this.hStep += this.hspd * dt; if (this.hStep > (this.hspd > 4 ? 1.35 : 0.95)) { this.hStep = 0; if (d < 26) sfx.playStep({ pos: { x: this.hpos.x, y: this.hpos.y, z: this.hpos.z }, surface: this.view.surface(this.hpos.x, this.hpos.z) }); } }
    if (part === 'hide' && ph === 'play' && this.me.runner) {
      const dm = Math.hypot(this.hpos.x - this.me.runner.p[0], this.hpos.z - this.me.runner.p[2]);
      if (dm < 7) { this.heartT = (this.heartT || 0) - dt; if (this.heartT <= 0) { this.heartT = 0.45 + dm * 0.08; sfx.playHeart(Math.min(1, (7 - dm) / 5)); } }
    }
    if (part === 'spec' || ph === 'end') { const sp = this.setLabel('hunter', `${this.nameOf(this.st.hunter)} (hunter)`, '#ff8a6a'); sp.position.set(this.hpos.x, this.hpos.y + 2.3, this.hpos.z); sp.visible = this.watchKey !== 'hunter'; }
    else this.dropLabel('hunter');
  }

  // ---------- the camera ----------
  updateCamera(dt, now) {
    const cam = this.camera, part = this.part, R = this.me.runner;
    let fov = this.settings.fov || 75;
    this.watchKey = null;
    if (part === 'menu') {
      // a slow look round the town (behind the pick screen)
      const W = this.map.W, D = this.map.D, a = now * 0.045, r = Math.max(W, D) * 0.5;
      cam.position.set(W / 2 + Math.sin(a) * r, this.map.indoor ? 9 : 17, D / 2 + Math.cos(a) * r);
      cam.lookAt(W / 2, 1.5, D / 2);
      fov = 60;
    } else if (part === 'hunt' && R) {
      const y = R.p[1] + MOVE.hunt.eye;
      this.camY = this.camY == null ? y : this.camY + (y - this.camY) * Math.min(1, dt * 16);
      const sp = Math.hypot(R.v[0], R.v[2]), bobK = R.ground && sp > 0.6 ? Math.min(1, sp / 5) : 0;
      this.bobT += dt * (5 + sp * 1.4) * (bobK > 0 ? 1 : 0);
      const amp = 0.03 * bobK * clamp((this.settings.headBob ?? 0.5) * 2, 0, 2);
      cam.position.set(R.p[0], this.camY + Math.abs(Math.sin(this.bobT)) * amp - amp * 0.5, R.p[2]);
      const kick = this.kick * this.kick * 0.035;
      cam.rotation.set(this.camPitch + kick, this.camYaw, 0);
      if (!this.vm) this.makeVM();
    } else if (part === 'hide' && R) {
      // over the shoulder, pulled in before walls
      const sit = this.task ? 0 : 0;
      const tx = R.p[0], ty = R.p[1] + 1.5 - sit, tz = R.p[2];
      const fx = -Math.sin(this.camYaw) * Math.cos(this.camPitch), fy = Math.sin(this.camPitch), fz = -Math.cos(this.camYaw) * Math.cos(this.camPitch);
      const rx = Math.cos(this.camYaw), rz = -Math.sin(this.camYaw), side = 0.38;
      const o = [tx + rx * side, ty, tz + rz * side], back = [-fx, -fy, -fz];
      const hit = rayBoxes(this.map.boxes, o, back, this.camDist + 0.3);
      const want = Math.max(0.6, Math.min(this.camDist, hit - 0.25));
      this.camDistNow = this.camSnap ? want : want < this.camDistNow ? want : this.camDistNow + (want - this.camDistNow) * Math.min(1, dt * 4);
      this.camSnap = false;
      cam.position.set(o[0] + back[0] * this.camDistNow, Math.max(0.3, o[1] + back[1] * this.camDistNow), o[2] + back[2] * this.camDistNow);
      cam.rotation.set(this.camPitch, this.camYaw, 0);
      fov = Math.min(fov, 72);
    } else {
      // watching: over the shoulder of a hider or the hunter (your own body first, for a moment)
      if (this.caughtAt && now - this.caughtAt < DEATH_CAM && this.myRag) {
        const c = this.rags.chestOf(this.myRag), k = (now - this.caughtAt) / DEATH_CAM;
        if (c) { cam.position.set(c.x + Math.sin(this.specYaw) * (2.6 + k), c.y + 1.8 + k, c.z + Math.cos(this.specYaw) * (2.6 + k)); cam.lookAt(c.x, c.y, c.z); }
      } else {
        const T = this.specTarget();
        this.watchKey = T ? T.key : null;
        if (T) {
          const p = T.pos, yaw = this.specYaw;
          const tx = p.x, ty = p.y + 1.45, tz = p.z;
          const back = [Math.sin(yaw) * Math.cos(this.specPitch), -Math.sin(this.specPitch), Math.cos(yaw) * Math.cos(this.specPitch)];
          const hit = rayBoxes(this.map.boxes, [tx, ty, tz], back, SPEC_BACK + 0.3);
          const dd = Math.max(0.8, Math.min(SPEC_BACK, hit - 0.25));
          const want = new THREE.Vector3(tx + back[0] * dd, Math.max(0.4, ty + back[1] * dd), tz + back[2] * dd);
          if (!this.specCam || this.specCam.key !== T.key) this.specCam = { key: T.key, p: want.clone() };
          this.specCam.p.lerp(want, Math.min(1, dt * 7));
          cam.position.copy(this.specCam.p);
          cam.lookAt(tx, ty, tz);
        } else {
          const W = this.map.W, D = this.map.D, a = now * 0.05;
          cam.position.set(W / 2 + Math.sin(a) * W * 0.45, 14, D / 2 + Math.cos(a) * D * 0.45); cam.lookAt(W / 2, 1, D / 2);
        }
      }
    }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 6); cam.updateProjectionMatrix(); }
  }
  // who a spectator can watch: the hunter, then the hiders still hiding
  specList() {
    const out = [];
    if (this.hunterModel && this.hunterModel.root.visible) out.push({ key: 'hunter', pos: this.hpos, name: `${this.nameOf(this.st.hunter)} (hunter)` });
    for (const [pid, f] of this.me.reveal || []) { const F = this.figs.get(f); if (F && F.model.root.visible) out.push({ key: `f${f}`, pos: F.pos, name: this.nameOf(pid) }); }
    return out;
  }
  specTarget() {
    const list = this.specList();
    if (!list.length) return null;
    return list[((this.specIdx % list.length) + list.length) % list.length];
  }
  cycleSpec(d) { this.specIdx += d; this.specCam = null; sfx.playClick(); }

  // ---------- shots, catches ----------
  onFx(m) {
    if (m.k === 'smoke') {
      this.smokes.push({ x: m.x, z: m.z, y: 0, until: this.now() + m.time });
      this.view.addSmoke(m.x, m.z, m.time);
      sfx.playHide('smoke', { x: m.x, y: 1, z: m.z });
      return;
    }
    if (m.k === 'shot') {
      if (this.part === 'hunt') return;       // (drawn the moment it was fired)
      this.view.tracer(m.o, m.e, !!m.h);
      sfx.playShot('deagle', { pos: { x: m.o[0], y: m.o[1], z: m.o[2] } });
      if (!m.h) sfx.playImpact(m.sm ? null : 'stone', { x: m.e[0], y: m.e[1], z: m.e[2] });
      this.startle(m.o, m.e);
      this.aimFlash = this.now();
    }
  }
  onCatch(m) {
    const F = this.figs.get(m.f), me = m.id === this.myId;
    const hunterMe = m.by === this.myId;
    if (F) {
      this.ragFig(F, m.dx, m.dz, true);
      this.view.burst(m.x, 1.2, m.z, '#ffd36a', 22, { speed: 3, up: 3, life: 0.9, size: 0.2 });
    }
    sfx.playHide('caught', me || hunterMe ? null : { x: m.x, y: 1, z: m.z });
    this.feedLine(`${this.nameOf(m.by)} caught ${me ? 'you' : m.name}`, me ? '#ff8a6a' : '#ffd36a', 'target');
    if (me) {
      this.caughtAt = this.now(); this.myRag = `fig${m.f}`;
      this.me.runner = null; this.task = null; this.toggleEmotes(false);
      this.specYaw = this.bodyYaw + Math.PI;
      this.big('You were caught!', 'Watch the others until the next round', 3.2, '#ff6a5a');
      this.flash('#ff3a2a');
    } else if (hunterMe) {
      this.big(`Caught ${m.name}!`, `+${m.pts} point${m.pts === 1 ? '' : 's'}`, 2.2, '#9dffb5');
      this.flash('#ffffff');
      this.popPoints(m.pts);
    }
  }
  onOops(m) {
    const F = this.figs.get(m.f);
    if (F) this.ragFig(F, m.dx, m.dz, false);
    sfx.playHide('innocent', this.part === 'hunt' ? null : { x: m.x, y: 1, z: m.z });
    this.feedLine(`A townsperson was shot! The hunter has ${m.tries} ${m.tries === 1 ? 'try' : 'tries'} left`, '#ffb0a0', 'warn');
    if (this.part === 'hunt') {
      this.big('Innocent!', m.tries ? `${m.tries} ${m.tries === 1 ? 'try' : 'tries'} left` : 'No tries left: the hiders get 20 more seconds', 2.4, '#ff6a5a');
      this.flash('#ff3a2a');
    }
  }

  // ---------- the HUD ----------
  buildHud() {
    const r = this.root;
    r.innerHTML = `
      <div class="hd-top"><div class="hd-time">--:--</div><div class="hd-round"></div><div class="hd-role"></div></div>
      <div class="hd-tries"></div>
      <div class="hd-side"><div class="hd-list"></div></div>
      <div class="hd-cross"><i></i><svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="15" /></svg></div>
      <div class="hd-bigwrap"><div class="hd-big"></div><div class="hd-sub"></div></div>
      <div class="hd-pop"></div>
      <div class="hd-hint"></div>
      <div class="hd-feed"></div>
      <div class="hd-chat"></div>
      <div class="hd-power"><span class="hd-pw-ico"></span><span class="hd-pw-txt"><b></b><small></small></span><span class="hd-pw-key"></span><i></i></div>
      <div class="hd-task hidden"><b></b><div class="ui-progress"><i></i></div></div>
      <div class="hd-emotes hidden">${EMOTES.map((e, i) => `<button data-emote="${i}" aria-label="${esc(EMOTE_NAMES[e])}">${icon(EMOTE_ICON[e])}<span>${esc(EMOTE_NAMES[e])}</span></button>`).join('')}</div>
      <div class="hd-board hidden"></div>
      <div class="hd-blind hidden"><div>${icon('eye')}<b>Eyes shut</b><span></span><small>The hiders are blending into the crowd</small></div></div>
      <div class="hd-xray"></div>
      <div class="hd-flash"></div>
      <div class="hd-spec hidden"><button class="hd-spec-prev" aria-label="Watch the one before">${icon('prev')}</button><span></span><button class="hd-spec-next" aria-label="Watch the next one">${icon('next')}</button></div>
      <div class="hd-pick hidden"></div>`;
    const q = (s) => r.querySelector(s);
    this.el = {
      top: q('.hd-top'), time: q('.hd-time'), round: q('.hd-round'), roleLine: q('.hd-role'), tries: q('.hd-tries'), list: q('.hd-list'), side: q('.hd-side'),
      cross: q('.hd-cross'), big: q('.hd-big'), sub: q('.hd-sub'), pop: q('.hd-pop'), hint: q('.hd-hint'), feed: q('.hd-feed'), chat: q('.hd-chat'),
      power: q('.hd-power'), pwIco: q('.hd-pw-ico'), pwName: q('.hd-pw-txt b'), pwSub: q('.hd-pw-txt small'), pwKey: q('.hd-pw-key'), pwBar: q('.hd-power > i'),
      task: q('.hd-task'), taskName: q('.hd-task b'), taskBar: q('.hd-task .ui-progress i'), emotes: q('.hd-emotes'), board: q('.hd-board'),
      blind: q('.hd-blind'), blindN: q('.hd-blind span'), xray: q('.hd-xray'), flash: q('.hd-flash'), spec: q('.hd-spec'), specName: q('.hd-spec span'), pick: q('.hd-pick'),
    };
    this.domHandlers = [
      [q('.hd-spec-prev'), 'click', () => this.cycleSpec(-1)],
      [q('.hd-spec-next'), 'click', () => this.cycleSpec(1)],
      [this.el.emotes, 'click', (e) => { const b = e.target.closest('[data-emote]'); if (b) this.emoteKey(Number(b.dataset.emote)); }],
      [this.el.pick, 'click', (e) => this.pickClick(e)],
    ];
    for (const [el, ev, fn] of this.domHandlers) el.addEventListener(ev, fn);
  }
  big(text, sub, secs, color) { this.bigMsg = { text, sub, until: this.now() + secs, color }; }
  toastHint(text, secs) { this.hintMsg = { text, until: this.now() + secs }; }
  flash(color) { const f = this.el.flash; f.style.background = color; f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
  popPoints(n, gem) {
    const el = this.el.pop;
    el.innerHTML = `${gem ? icon('gem') : ''}+${n}`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
  }
  feedLine(text, color, ico) {
    const el = document.createElement('div');
    el.innerHTML = (ico ? icon(ico) : '') + esc(text);
    el.style.color = color;
    this.el.feed.appendChild(el);
    while (this.el.feed.children.length > 5) this.el.feed.firstChild.remove();
    setTimeout(() => el.remove(), 7000);
  }
  chatLine(name, text) {
    const el = document.createElement('div');
    el.innerHTML = `<b>${esc(name)}</b> ${esc(text)}`;
    this.el.chat.appendChild(el);
    while (this.el.chat.children.length > 6) this.el.chat.firstChild.remove();
    setTimeout(() => el.remove(), 10000);
  }
  timeLeft() { return Math.max(0, (this.st.t || 0) - (this.now() - this.stAt)); }
  hud(dt, now) {
    const s = this.st, E = this.el, part = this.part, ph = s.ph, touch = !!this.settings.touch;
    const left = this.timeLeft();
    // the big line (and the hunter's count while their eyes are shut)
    const big = this.bigMsg && now < this.bigMsg.until ? this.bigMsg : null;
    let bigText = big ? big.text : '', bigSub = big ? big.sub : '', bigCol = big ? big.color : '#fff';
    if (ph === 'wait' && !big) { bigText = 'Getting ready…'; bigSub = 'Waiting for everyone\'s game to load'; }
    const key = bigText + '|' + bigSub + '|' + bigCol;
    if (this.hudBig !== key) { this.hudBig = key; E.big.textContent = bigText; E.big.style.color = bigCol; E.sub.textContent = bigSub; E.big.parentElement.classList.toggle('show', !!bigText); }
    // the hunter's blindfold
    const blind = part === 'hunt' && ph === 'intro';
    E.blind.classList.toggle('hidden', !blind);
    if (blind) { const n = Math.ceil(left); if (E.blindN.textContent !== String(n)) { E.blindN.textContent = String(n); if (n <= 3 && n > 0) sfx.playCue('count'); } }
    E.xray.classList.toggle('on', part === 'hunt' && now < this.xrayUntil);
    // the last seconds tick
    if (ph === 'play') { const c = Math.ceil(left); if (c <= 10 && c > 0 && c !== this.lastTick) { this.lastTick = c; sfx.playHide('tick', null, c <= 3 ? 1 : 0.6); } }
    // pop-in numbers for the crosshair (fills while the next shot is not ready)
    if (part === 'hunt') {
      const k = clamp((now - this.lastShot) / HD.shotGap, 0, 1);
      if (this.crossK !== k) { this.crossK = k; E.cross.style.setProperty('--k', k.toFixed(3)); E.cross.classList.toggle('wait', k < 1); }
    }
    // the job you are doing
    if (this.task && part === 'hide') {
      const sTask = this.map.stations[this.task.i], k = clamp(1 - (this.task.until - now) / (this.task.total || 1), 0, 1);
      E.task.classList.remove('hidden');
      const nm = sTask ? TASKS[sTask.kind].name : '';
      if (E.taskName.textContent !== nm) E.taskName.textContent = nm;
      E.taskBar.style.width = `${(k * 100).toFixed(1)}%`;
    } else E.task.classList.add('hidden');
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    document.body.classList.toggle('hd-hide', part === 'hide');
    document.body.classList.toggle('hd-hunt', part === 'hunt');
    document.body.classList.toggle('hd-watching', part === 'spec');
    document.body.classList.toggle('hd-menu', part === 'menu');
    // the top: time, round, who you are
    E.top.classList.toggle('hidden', ph === 'pick' || ph === 'wait');
    E.time.textContent = ph === 'play' || ph === 'intro' ? fmtClock(left) : ph === 'end' ? '0:00' : '--:--';
    E.time.classList.toggle('low', ph === 'play' && left < 15);
    E.round.textContent = s.round ? `Round ${s.round} of ${s.rounds} · ${hdMapName(this.mapId)} · ${HD_MODES[s.mode] ? HD_MODES[s.mode].short : ''}` : hdMapName(this.mapId);
    const roleText = part === 'hunt' ? `${icon('pistol')} You are the hunter` : part === 'hide' ? `${icon('mask')} You are hiding` : part === 'spec' ? (this.role === 'caught' ? `${icon('eye')} Caught: watching` : `${icon('eye')} Watching`) : '';
    if (this.hudRole !== roleText) { this.hudRole = roleText; E.roleLine.innerHTML = roleText; }
    // the hunter's tries (everyone sees them)
    const tries = Math.max(0, s.tries ?? 3), max = HD.tries + (s.life ? 1 : 0);
    const tt = ph === 'intro' || ph === 'play' || ph === 'end' ? `<span>${part === 'hunt' ? 'Tries' : 'Hunter'}</span>${Array.from({ length: Math.max(max, tries) }, (_, i) => `<b class="${i < tries ? 'on' : ''}">${icon('pistol')}</b>`).join('')}` : '';
    if (this.hudTries !== tt) { this.hudTries = tt; E.tries.innerHTML = tt; }
    // the side: your list (Task mode) or the gems you carry (Gem grab)
    let side = '';
    if (part === 'hide' && (ph === 'intro' || ph === 'play' || ph === 'end')) {
      if (s.mode === 'gem') side = `<div class="hd-head">${icon('gem')} Gems</div><div class="hd-gems"><b>${this.me.carried || 0}</b><span>carried · yours if you are not caught</span></div>`;
      else side = `<div class="hd-head">${icon('checks')} Your jobs</div>${(this.me.list || []).map(q => `<div class="hd-job${q.done ? ' done' : ''}"><i>${q.done ? '✓' : ''}</i>${esc(TASKS[q.k] ? TASKS[q.k].name : q.k)}</div>`).join('')}<small>+${HD.points.task} each · +${HD.points.list} for the list</small>`;
    } else if (part === 'spec' && (ph === 'play' || ph === 'intro')) {
      const left2 = (s.hiders || []).filter(id => !(s.caught || []).includes(id)).length;
      side = `<div class="hd-head">${icon('mask')} Still hiding: ${left2}</div>`;
    }
    if (this.hudSide !== side) { this.hudSide = side; E.list.innerHTML = side; E.side.classList.toggle('hidden', !side); }
    // the power
    const pw = this.me.pw && POWERS[this.me.pw] ? this.me.pw : null;
    const showPw = pw && (part === 'hide' || part === 'hunt') && (ph === 'intro' || ph === 'play');
    E.power.classList.toggle('hidden', !showPw);
    if (showPw) {
      const P = POWERS[pw], cd = Math.max(0, this.me.cdUntil - now), used = pw === 'life' && this.me.life;
      const ready = cd <= 0.05 && ph === 'play' && !used;
      E.power.classList.toggle('ready', ready);
      if (this.hudPw !== pw) { this.hudPw = pw; E.pwIco.innerHTML = icon(P.icon); E.pwName.textContent = P.name; if (this.tb.alt) this.tb.alt.innerHTML = icon(P.icon); }
      const sub = used ? 'Used this round' : ready ? 'Ready' : `${Math.ceil(cd)} s`;
      if (E.pwSub.textContent !== sub) E.pwSub.textContent = sub;
      E.pwBar.style.width = `${ready || used ? 100 : (100 * (1 - cd / HD.cooldown)).toFixed(1)}%`;
      const kl = touch ? '' : keyLabel(keyMap(this.settings.keys).alt);
      if (E.pwKey.textContent !== kl) E.pwKey.textContent = kl;
      if (this.tb.alt) this.tb.alt.classList.toggle('cool', !ready);
    }
    // the hint line
    let hint = '';
    if (this.hintMsg && now < this.hintMsg.until) hint = this.hintMsg.text;
    else if (part === 'hide' && (ph === 'play' || ph === 'intro') && !this.task && !this.stuck()) {
      const u = this.useTarget(), k = touch ? 'Tap [[hand]]' : `${keyLabel(keyMap(this.settings.keys).use)}:`;
      if (u && u.gem) hint = `${k} grab the ${u.gem[3] ? 'gold gem' : 'gem'}`;
      else if (u && u.s) hint = `${k} ${TASKS[u.s.kind].name.toLowerCase()}${u.mine ? ' (on your list)' : ''}`;
    } else if (part === 'hide' && this.task) hint = touch ? 'Move to stop' : 'Move or press E to stop';
    else if (part === 'spec' && ph !== 'end') hint = this.specList().length ? '' : 'Watching';
    if (this.hudHint !== hint) { this.hudHint = hint; E.hint.innerHTML = iconHTML(hint); E.hint.classList.toggle('show', !!hint); }
    // the touch buttons
    const u = part === 'hide' && (ph === 'play' || ph === 'intro') && !this.stuck() ? (this.task ? true : this.useTarget()) : null;
    if (this.tb.use) { this.tb.use.classList.toggle('hidden', !u); this.tb.use.classList.toggle('pick', !!(u && u.gem)); }
    // watching
    const T = part === 'spec' && !(this.caughtAt && now - this.caughtAt < DEATH_CAM) ? this.specTarget() : null;
    E.spec.classList.toggle('hidden', !T);
    if (T && E.specName.textContent !== T.name) E.specName.textContent = T.name;
    if (part !== 'hide' && this.emoteOpen) this.toggleEmotes(false);
    // the scoreboard (held), or between rounds
    const show = this.input.scoreHeld || (ph === 'end' && now - this.stAt > 2.5);
    E.board.classList.toggle('hidden', !show);
    if (show) {
      const rows = (s.score || []).slice().sort((a, b) => b[1] - a[1] || b[2] - a[2]);
      const gem = s.mode === 'gem';
      const html = `<div class="hd-board-head">${ph === 'end' ? `Round ${s.round} of ${s.rounds} done` : 'Points'}</div><table><tr><th></th><th>Player</th><th>Points</th><th>${ph === 'end' ? 'This round' : 'Catches'}</th><th>${gem ? 'Gems' : 'Jobs'}</th><th>Survived</th></tr>${rows.map(([id, pts, catches, tasks, gems, surv, , rp], i) => `<tr class="${id === this.myId ? 'me' : ''}"><td>${i + 1}</td><td>${id === s.hunter ? icon('pistol') : (s.caught || []).includes(id) ? '<span class="dead">✕</span>' : ''}${esc(this.nameOf(id))}</td><td><b>${pts}</b></td><td>${ph === 'end' ? `+${rp || 0}` : catches}</td><td>${gem ? gems : tasks}</td><td>${surv}</td></tr>`).join('')}</table>`;
      if (this.hudBoard !== html) { this.hudBoard = html; E.board.innerHTML = html; }
    }
  }

  // ---------- picking abilities (powers in the code; before the first round) ----------
  renderPick() {
    if (!this.el) return;
    const s = this.st, on = s.ph === 'pick';
    this.el.pick.classList.toggle('hidden', !on);
    if (!on) return;
    const pk = this.me.pk || {}, ready = !!pk.ready, sel = this.pickSel;
    const card = (pw, row, col) => {
      const P = POWERS[pw], chosen = (row === 0 ? pk.hide : pk.hunt) === pw, foc = sel.row === row && sel.col === col;
      return `<button class="hd-card ui-card${chosen ? ' selected' : ''}${foc ? ' focus' : ''}" data-pw="${pw}" ${ready ? 'disabled' : ''}><span class="hd-card-ico">${icon(P.icon)}</span><b>${esc(P.name)}</b><small>${esc(P.desc)}</small></button>`;
    };
    const n = (s.score || []).filter(r => this.roster.some(p => p.id === r[0])).length || this.roster.length;
    const readyN = (s.ready || []).length;
    const html = `<div class="hd-pick-panel">
      <div class="hd-pick-head"><b>Choose your abilities</b><span>${esc(hdMapName(s.map))} · ${esc(HD_MODES[s.mode] ? HD_MODES[s.mode].name : '')} · ${s.rounds} rounds</span></div>
      <p>One for when you hide and one for when you hunt (everyone takes turns hunting). Each comes back ${HD.cooldown} s after you use it.</p>
      <div class="hd-pick-row"><div class="hd-pick-label">${icon('mask')} When you hide</div><div class="hd-cards">${HIDE_POWERS.map((p, i) => card(p, 0, i)).join('')}</div></div>
      <div class="hd-pick-row"><div class="hd-pick-label">${icon('pistol')} When you hunt</div><div class="hd-cards">${HUNT_POWERS.map((p, i) => card(p, 1, i)).join('')}</div></div>
      <div class="hd-pick-foot"><button class="primary hd-ready${sel.row === 2 ? ' focus' : ''}" ${ready ? 'disabled' : ''}>${ready ? 'Ready ✓' : 'Ready'}</button><span class="hd-pick-time"></span></div>
    </div>`;
    // (the cards are only rebuilt when something on them changes: rebuilt under the pointer, a click could be lost)
    if (this.pickHtml !== html) { this.pickHtml = html; this.el.pick.innerHTML = html; }
    const time = `Starts in ${Math.ceil(this.timeLeft())} s · ${readyN} of ${Math.max(n, readyN)} ready`, te = this.el.pick.querySelector('.hd-pick-time');
    if (te && te.textContent !== time) te.textContent = time;
  }
  pickClick(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.classList.contains('hd-ready')) return this.pickReady();
    const pw = b.dataset.pw;
    if (!pw) return;
    this.pickPower(pw);
  }
  pickPower(pw) {
    const pk = { ...this.me.pk };
    if (HIDE_POWERS.includes(pw)) { pk.hide = pw; this.pickSel = { row: 0, col: HIDE_POWERS.indexOf(pw) }; } else if (HUNT_POWERS.includes(pw)) { pk.hunt = pw; this.pickSel = { row: 1, col: HUNT_POWERS.indexOf(pw) }; }
    this.me.pk = pk;
    this.transport.send({ t: 'hdPick', hide: pk.hide, hunt: pk.hunt });
    sfx.playHide('pick', null, 0.5);
    this.renderPick();
  }
  pickReady() {
    const pk = this.me.pk;
    this.me.pk = { ...pk, ready: 1 };
    this.transport.send({ t: 'hdPick', hide: pk.hide, hunt: pk.hunt, ready: 1 });
    sfx.playHide('ready', null, 0.7);
    this.renderPick();
  }
  // a controller (or the keys): left / right through the cards, up / down between the rows, A / Space / E picks
  pickPad(dt) {
    const I = this.input, now = this.now();
    if (this.st.ph !== 'pick') return;
    if (now - this.stAt > 0 && Math.floor(this.timeLeft()) !== this.pickShownT) { this.pickShownT = Math.floor(this.timeLeft()); this.renderPick(); }
    const mx = I.move.x, my = I.move.y;
    let dx = 0, dy = 0;
    if (I.consume('map')) dx = -1; if (I.consume('prev')) dx = 1; if (I.consume('buy')) dy = -1; if (I.consume('drop')) dy = 1;
    if (Math.abs(mx) > 0.6 || Math.abs(my) > 0.6) {
      if (now > this.padNavT) { this.padNavT = now + 0.28; if (Math.abs(mx) > Math.abs(my)) dx = Math.sign(mx); else dy = -Math.sign(my); }
    } else this.padNavT = 0;
    const sel = this.pickSel;
    if (dx || dy) {
      if (dy) sel.row = clamp(sel.row + dy, 0, 2);
      if (dx && sel.row < 2) sel.col = clamp(sel.col + dx, 0, 2);
      sfx.playClick(); this.renderPick();
    }
    if (I.consume('jump') || I.consume('use')) {
      if (this.me.pk.ready) return;
      if (sel.row === 2) this.pickReady();
      else this.pickPower((sel.row === 0 ? HIDE_POWERS : HUNT_POWERS)[sel.col]);
    }
    for (const a of ['click', 'alt', 'next', 'reload', 'hdEmote', 'inspect']) I.consume(a);
  }

  // ---------- chat ----------
  bindChat() {
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    this.chatHandlers = {
      submit: (e) => { e.preventDefault(); const text = input.value.trim(); if (text) this.transport.send({ t: 'chat', text: text.slice(0, 100) }); this.closeChat(); },
      key: (e) => { if (e.key === 'Escape') { e.preventDefault(); this.closeChat(); } e.stopPropagation(); },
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
    this.input.enabled = false;
    if (document.pointerLockElement) { this.input.menuRelease = true; document.exitPointerLock(); }
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.classList.remove('hidden'); input.value = ''; input.placeholder = this.role === 'caught' && this.st.ph === 'play' ? 'Only the others who were caught see this…' : 'Say something…'; input.focus();
    setTimeout(() => input.focus(), 0);
  }
  closeChat() {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    this.input.enabled = true;
    document.getElementById('chat-box').classList.add('hidden');
    document.getElementById('chat-input').blur();
    if (!this.settings.touch && !this.paused && this.st.ph !== 'pick') this.input.requestLock();
  }

  destroy() {
    this.running = false;
    this.closeChat();
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.removeEventListener('submit', this.chatHandlers.submit);
    input.removeEventListener('keydown', this.chatHandlers.key);
    document.getElementById('chat-close').removeEventListener('click', this.chatHandlers.close);
    document.getElementById('chat-mode').classList.remove('hidden');
    for (const [el, ev, fn] of this.domHandlers) el.removeEventListener(ev, fn);
    window.removeEventListener('keydown', this.onKey);
    this.input.destroy();
    sfx.stopAmbience();
    window.removeEventListener('resize', this.onResize);
    for (const [k, b] of Object.entries(this.tb)) if (b && this.tbWas[k]) { b.innerHTML = this.tbWas[k].html; b.classList.toggle('hidden', this.tbWas[k].hidden); b.classList.remove('cool', 'pick'); }
    this.root.classList.add('hidden');
    this.root.innerHTML = '';
    document.body.classList.remove('hd-mode', 'hd-hide', 'hd-hunt', 'hd-watching', 'hd-menu', 'hd-me-hunt');
    if (this.rags) this.rags.clear();
    this.clearFigs();
    if (this.hunterModel) disposePerson(this.hunterModel);
    if (this.view) this.view.dispose();
    if (this.post) this.post.dispose();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.vmScene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    if (this.envTex) this.envTex.dispose();
    this.flashTex.dispose(); this.xrayMat.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
