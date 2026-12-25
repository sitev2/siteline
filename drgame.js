// Deathrun: the game on your screen. As a runner you move here (drphys.js), see the traps go off on your own clock
// and die (or finish) here first; the host checks it. As the Killer you walk the walkway and press the trap buttons.
// Dead runners (and friends who joined mid-round) watch the others. Everyone else is drawn from the host's updates,
// a tenth of a second behind, smoothly.
import * as THREE from 'three';
import * as CANNON from './cannon-es.js';
import { Input } from './input.js';
import { keyMap } from './keys.js';
import { loadCourse, BTN_REACH, drMapName } from './drmaps.js';
import { TRAPS, WARN, COOLDOWN, trapT, trapSolids, trapZone, trapKill, trapArea, trapName, trapVerb } from './drtraps.js';
import { Collider, makeRunner, stepRunner, RUN, KILLER } from './drphys.js';
import { buildCourseScene, themeOf, stepSurface } from './drview.js';
import { makeDrModel, animateDr } from './drmodel.js';
import { Ragdolls } from './ragdoll.js';
import { PostFX } from './post.js';
import { resolveGraphics } from './graphics.js';
import { keptEnv, metalEnv } from './envmap.js';
import * as sfx from './audio.js';
import { icon, iconHTML } from './icons.js';

const STEP = 1 / 120;          // movement's fixed step
const SEND_EVERY = 0.04;
// the others are drawn a little in the past, between two of their updates. How far back adapts to how often their updates
// really come and how late they arrive (a busy host, a slow network), so they never run out and freeze (that looked like
// 5 fps): from 0.06 to 0.4 s
const DELAY_MIN = 0.06, DELAY_MAX = 0.4, EXTRAP = 0.25;
const DEATH_CAM = 2.4;         // s looking at your own body before watching the others
const LEARN_BEST = 'siteline-dr-best-';
const SOUND = { pit: 'clank', spikes: 'spikes', wallspikes: 'spikes', press: 'press', walls: 'grind', spinbar: 'spin', boulder: 'roll', fire: 'fire', lasers: 'laser', conveyor: 'belt', fans: 'fans', flippers: 'flip', bridge: 'crack', pad: 'boing', saws: 'saw', electric: 'zap', tele: 'warp', flood: 'flood', turntable: 'turn' };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmt = (s) => { if (!(s >= 0)) return '--:--'; const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`; };
const clock = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const ord = (n) => (n === 1 ? '1st' : n === 2 ? '2nd' : n === 3 ? '3rd' : `${n}th`);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export class DeathrunGame {
  constructor({ transport, myId, roster, map, practice, settings, quality, isHost, onPause, dr, showSpeed }) {
    this.showSpeed = !!showSpeed;      // the speed readout (test account only)
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings;
    this.isHost = isHost; this.onPause = onPause;
    this.drMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.st = dr || { ph: 'wait', roles: {}, alive: [], dead: [], fin: [], score: [], times: [], press: [], hc: 0, t: 0 };
    this.stAt = this.now();
    this.hoff = this.now() - (this.st.hc || 0);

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
    keptEnv(this.renderer, {}, (t) => { this.metalEnv = t; });          // (reflections for the metal parts only: envmap.js)
    this.camera = new THREE.PerspectiveCamera(settings.fov || 75, window.innerWidth / window.innerHeight, 0.05, 400);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    // ---- the screen ----
    this.root = document.getElementById('drun');
    this.root.classList.remove('hidden');
    document.body.classList.add('dr-mode');
    document.body.classList.toggle('touch', !!settings.touch);
    const $ = (id) => document.getElementById(id);
    this.el = { top: $('dr-top'), time: $('dr-time'), round: $('dr-round'), alive: $('dr-alive'), killer: $('dr-killer'), big: $('dr-big'), sub: $('dr-sub'), hint: $('dr-hint'), feed: $('dr-feed'), chat: $('dr-chat'), board: $('dr-board'), flash: $('dr-flash'), spec: $('dr-spec'), specName: $('dr-spec-name'), trigger: $('btn-trigger'), slide: $('btn-slide'), speed: $('dr-speed') };
    this.el.speed.classList.toggle('hidden', !this.showSpeed);
    this.el.feed.innerHTML = ''; this.el.chat.innerHTML = '';
    $('dr-spec-prev').innerHTML = icon('prev'); $('dr-spec-next').innerHTML = icon('next');
    this.specHandlers = [[$('dr-spec-prev'), () => this.cycleSpec(-1)], [$('dr-spec-next'), () => this.cycleSpec(1)]];
    for (const [b, f] of this.specHandlers) b.addEventListener('click', f);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.input = new Input(this.canvas, document.getElementById('touch'), settings);
    this.input.onPauseRequest = () => { if (!this.chatOpen && this.onPause) this.onPause(); };
    this.input.onLockError = () => this.toastHint('Your browser won\'t lock the mouse here: hold the RIGHT button and move the mouse to look', 6);
    // jump held down (keyboard): holding it hops again as you land
    this.keyJump = false;
    this.onKey = (e) => {
      if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.code === keyMap(this.settings.keys).jump) this.keyJump = e.type === 'keydown';
    };
    window.addEventListener('keydown', this.onKey); window.addEventListener('keyup', this.onKey);
    this.bindChat();
    this.onResize = () => {
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      this.viewW = w; this.viewH = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);

    // ---- state ----
    this.remotes = new Map();
    this.fx = [];
    this.feedT = 0;
    this.specIdx = 0;
    this.bobT = 0; this.stepDist = 0;
    this.camY = null;
    this.useMap(map);
    this.applyState(this.st, true);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.transport.send({ t: 'drReady' });
  }

  now() { return performance.now() / 1000; }
  hostToLocal(hc) { return hc + this.hoff; }
  basePR(G = this.gfx) { return Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))); }
  nameOf(id) { const p = this.roster.find(q => q.id === id); return p ? p.name : '?'; }
  get role() { return (this.st.roles || {})[this.myId]; }
  isAlive(id) { return (this.st.alive || []).includes(id); }
  finished(id) { return (this.st.fin || []).some(f => f[0] === id); }
  onLoaded() { this.loadedAt = performance.now(); }

  // ---------- the course ----------
  useMap(id) {
    if (this.mapId === id && this.view) return;
    this.mapId = id;
    this.course = loadCourse(id);
    this.col = new Collider(this.course.boxes.filter(b => b.m & 1), this.course.ladders);
    this.kcol = new Collider(this.course.boxes.filter(b => b.m & 2), []);
    this.times = this.course.traps.map(() => null);
    this.pressAt = this.course.traps.map(() => -99);
    this.lastT = this.course.traps.map(() => -9);
    this.buildView();
    // the ragdolls lie on the course's boxes (added round where someone dies)
    if (this.rags) this.rags.clear();
    this.rags = new Ragdolls(this.scene, { w: 0, h: 0, cellSpans: () => [] });
    this.ragBoxes = new Set();
    const th = themeOf(this.course);
    sfx.setRoom(th.room, 'dr');
    sfx.startAmbience(th.amb, false, { x: this.course.L / 2, z: 0 }, this.course.L / 2);
    sfx.startRunMusic(this.course.theme);
    this.surfCache = new Map();
  }
  buildView() {
    if (this.view) { this.scene.remove(this.view.group); this.view.dispose(); }
    this.view = buildCourseScene(this.course, this.renderer, this.gfx);
    this.scene.add(this.view.group);
    this.scene.fog = this.view.fog;
    this.camera.far = this.view.far + 520; this.camera.updateProjectionMatrix();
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
    if (['shadows', 'textures', 'viewDistance', 'effects'].some(changed)) { this.buildView(); this.scene.traverse(o => { if (o.material) o.material.needsUpdate = true; }); }
  }
  // put me where the round starts me
  toStart() {
    this.topSpeed = 0;
    const c = this.course, role = this.role;
    const s = role === 'k' ? c.killer : c.spawns[((this.st.spots || {})[this.myId] ?? 0) % c.spawns.length];
    this.me = makeRunner(s.x, s.y, s.z, s.yaw);
    this.me.h = RUN.H;
    this.camY = null;
    this.prevP = [...this.me.p];
    this.died = false; this.dieAt = null; this.finSent = false; this.learnT0 = null; this.learnDone = null;
  }

  // ---------- messages from the host ----------
  onMessage(m) {
    switch (m.t) {
      case 'roster': this.roster = m.roster; for (const [id, r] of this.remotes) if (!this.roster.some(p => p.id === id)) this.dropRemote(id, r); return;
      case 'dr': return this.applyState(m.s, !!m.fresh);
      case 'drs': return this.onSnap(m);
      case 'drTrap': {
        const tr = this.course.traps[m.i];
        if (!tr) return;
        if (Number.isFinite(m.hc)) this.clockSample(m.hc);
        this.times[m.i] = this.hostToLocal(m.at);
        this.pressAt[m.i] = this.times[m.i] - WARN;
        return;
      }
      case 'drKill': return this.onKill(m);
      case 'drFin': return this.onFin(m);
      case 'drFx':
        if (m.k === 'tele') this.feedLine(`${this.nameOf(m.id)} was sent back by ${trapName(this.course.traps[m.i] || { type: 'tele' })}`, '#c9a0ff');
        return;
      case 'drSec':
        if (this.role === 'k') { sfx.playRun('ping'); this.toastHint(`[[run]] Runners reached ${m.name}`, 3); }
        return;
      case 'chat':
        if (this.settings.showChat !== false) this.chatLine(m.name, m.text);
        sfx.playClick();
        return;
      case 'toast': this.toastHint(m.text, 4); return;
    }
  }
  // The host's clock → this screen's clock: the smallest (arrival − host time) seen over the last 3 s (= the offset plus
  // the quickest trip). Only recent ones count, so a host that hitched (its clock stalled while a course loaded, a busy
  // tab) is caught up with in seconds: an all-time minimum stuck too early made the others freeze and jump, and could
  // make a trap appear already going off, with no warning click.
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
    if (fresh || !this.me) {
      // a new round: everyone back to the start, the traps reset
      this.times = this.course.traps.map(() => null);
      this.pressAt = this.course.traps.map(() => -99);
      for (const [i, at] of s.times || []) { this.times[i] = this.hostToLocal(at); }
      for (const [i, at] of s.press || []) { this.pressAt[i] = this.hostToLocal(at); }
      this.toStart();
      if (this.rags) this.rags.clear();
      for (const r of this.remotes.values()) { r.dead = false; r.buf.length = 0; r.placed = false; }
      if (fresh && s.ph === 'count') this.roundIntro();
    }
    // the round is over
    if (s.ph === 'end' && was && was.ph !== 'end' && s.win) {
      const why = { time: 'Time is up', afk: 'The Killer was away too long', left: 'The Killer left', dead: 'Every runner was caught', finished: '' }[s.why] || '';
      const mine = this.role === 'k' ? s.win === 'killer' : s.win === 'runners';
      this.big(s.win === 'runners' ? 'Runners win the round' : 'The Killer wins the round', why, 4, mine ? '#9dffb5' : '#ff8a6a');
      sfx.playCue(mine ? 'horn' : 'whistle');
    }
    if (s.ph === 'run' && was && was.ph === 'count') { sfx.playCue('go'); sfx.playRun('gate', this.gatePos()); this.big('GO!', '', 0.9, '#fff'); }
    if (s.ph === 'learn' && (!was || was.ph !== 'learn' || fresh)) this.big('Learn the course', 'No Killer, no traps. Your time starts at the gate. R: start again', 5, '#fff');
  }
  gatePos() { const g = this.course.gate; return g ? { x: g.x0, y: g.y0 + 2, z: 0 } : null; }
  roundIntro() {
    const s = this.st, k = this.role === 'k';
    this.big(k ? 'You are the Killer' : `Round ${s.round} of ${s.rounds}`, k ? 'Walk the walkway. Press E at a button to fire its trap. Stop the runners reaching the finish' : `${drMapName(s.map)} · the Killer is ${this.nameOf(s.killer)}`, 4.5, k ? '#ff7a6a' : '#fff');
    if (k) this.toastHint('Buttons light up when a runner is near their trap', 6);
  }
  onSnap(m) {
    if (Number.isFinite(m.hc)) this.clockSample(m.hc);
    const now = this.now();
    for (const e of m.d) {
      const id = e[0];
      if (id === this.myId) continue;
      let r = this.remotes.get(id);
      if (!r) r = this.addRemote(id);
      let t = this.hostToLocal(m.hc);
      const ts = e[7];
      if (Number.isFinite(ts) && ts >= 0) {
        if (ts === r.lastTs) continue;
        if (r.lastTs != null && ts < r.lastTs && r.lastTs - ts < 5000) continue;
        if (r.lastTs != null && ts < r.lastTs) { r.off = null; r.offS = []; r.buf.length = 0; }
        r.lastTs = ts;
        // (their own clock → this screen's: the quickest trip over the last 3 s, as for the host's clock)
        const trip = now - ts / 1000, S = r.offS || (r.offS = []);
        S.push([now, trip]);
        while (S.length && S[0][0] < now - 3) S.shift();
        let mn = Infinity;
        for (const q of S) if (q[1] < mn) mn = q[1];
        r.off = mn;
        t = ts / 1000 + r.off;
      }
      // how far apart their updates are, and how late they get here (the late one decays slowly)
      const prev = r.buf[r.buf.length - 1];
      if (prev && t - prev[0] > 0.004 && t - prev[0] < 1) r.gap = r.gap ? r.gap * 0.85 + (t - prev[0]) * 0.15 : t - prev[0];
      const late = Math.max(0, now - t);
      r.late = r.late == null ? late : Math.max(late, r.late);
      if (prev && t < prev[0]) continue;
      r.buf.push([t, e[1], e[2], e[3], e[4], e[5], e[6], e[8] || 0, e[9] || 0]);
      if (r.buf.length > 30) r.buf.shift();
      r.seen = now;
    }
  }
  addRemote(id) {
    const r = { id, model: null, kind: null, buf: [], seen: 0, dead: false, pos: new THREE.Vector3(), yaw: 0, pitch: 0, fl: 0, speed: 0, stepD: 0 };
    this.remotes.set(id, r);
    return r;
  }
  dropRemote(id, r) { if (r.model) this.scene.remove(r.model.root); this.remotes.delete(id); }
  remoteModel(r) {
    const kind = (this.st.roles || {})[r.id] === 'k' ? 'killer' : 'runner';
    if (r.model && r.kind === kind) return r.model;
    if (r.model) this.scene.remove(r.model.root);
    r.model = makeDrModel(kind, this.nameOf(r.id)); r.kind = kind;
    r.model.root.traverse(o => { if (o.isMesh) o.castShadow = this.gfx.shadows !== 'off'; });
    this.scene.add(r.model.root);
    return r.model;
  }
  onKill(m) {
    const tr = this.course.traps[m.i];
    const what = tr ? (m.pit && m.i >= 0 && tr.type !== 'pit' ? `${trapVerb(tr)} ${trapName(tr)}` : `${trapVerb(tr)} ${trapName(tr)}`) : 'fell into the pit';
    const me = m.id === this.myId;
    this.feedLine(`${me ? 'You' : this.nameOf(m.id)} ${me ? what.replace(/^was /, 'were ') : what}`, me ? '#ff8a6a' : '#ffd0c0', true);
    if (me) { if (!this.died) this.die({ i: m.i, pit: !!m.pit }, true); return; }
    const r = this.remotes.get(m.id);
    if (r && r.model && r.model.root.visible) {
      r.model.root.position.set(m.x, m.y, m.z);
      this.ragAround(m.x, m.y, m.z);
      this.rags.spawn(m.id, r.model, { x: m.v[0], y: m.v[1], z: m.v[2] }, { dir: [m.v[0] * 0.05, 0.3, m.v[2] * 0.05], force: 30, part: 'chest' });
      r.model.root.visible = false;
    }
    if (r) r.dead = true;
    sfx.playRun('death', { x: m.x, y: m.y + 1, z: m.z }, 0.9);
  }
  onFin(m) {
    const me = m.id === this.myId;
    this.feedLine(`${me ? 'You' : this.nameOf(m.id)} finished ${ord(m.place)} (${fmt(m.time)})`, '#ffd36a');
    if (me) this.big(`You finished ${ord(m.place)}!`, `${fmt(m.time)}${m.place <= 3 ? ` · +${[3, 2, 1][m.place - 1]} point${m.place === 3 ? '' : 's'}` : ''}`, 3.5, '#ffd36a');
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
    this.buttons(dt);
    this.move(dt, now);
    this.send(dt);
    this.updateRemotes(dt, now);
    this.updateTraps(dt, now);
    this.rags.update(dt);
    this.updateCamera(dt, now);
    this.view.setGate(!(this.st.ph === 'wait' || this.st.ph === 'count'), dt);
    this.view.update(dt, now, this.camera);
    if (this.view.snow) this.view.snow.soften(this.post);
    this.updateFx(dt);
    this.envT = (this.envT || 0) - dt;
    if (this.envT <= 0) { this.envT = 1; metalEnv(this.scene, this.metalEnv); }
    sfx.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, this.camera.rotation.y, this.camera.rotation.x);
    if (this.post) this.post.render(this.scene, this.camera);
    else { this.renderer.setRenderTarget(null); this.renderer.clear(); this.renderer.render(this.scene, this.camera); }
    this.hud(dt, now);
  }

  // ---------- buttons and keys ----------
  buttons(dt) {
    const I = this.input;
    if (I.consume('escape') || I.consume('menu')) { if (this.chatOpen) this.closeChat(); else if (this.onPause) { if (document.pointerLockElement) { I.menuRelease = true; document.exitPointerLock(); } this.onPause(); } }
    if (this.paused) { for (const a of ['jump', 'slide', 'use', 'click', 'reload', 'chatAll', 'next', 'prev']) I.consume(a); return; }
    if (I.consume('chatAll') || I.consume('chatTeam')) this.openChat();
    const role = this.role, dead = this.died || role === 'w' || (role === 'r' && !this.isAlive(this.myId) && this.st.ph !== 'learn');
    if (dead) {
      if (I.consume('click') || I.consume('next') || I.consume('jump')) this.cycleSpec(1);
      if (I.consume('prev')) this.cycleSpec(-1);
    }
    if (role === 'k') {
      const b = this.nearButton();
      if ((I.consume('use') || I.consume('click')) && b >= 0) this.fire(b);
    }
    if (this.st.ph === 'learn' && I.consume('reload')) { this.toStart(); this.toastHint('Back to the start', 1.5); }
  }
  fire(i) {
    const now = this.now();
    if (now - this.pressAt[i] < COOLDOWN || this.st.ph !== 'run') { sfx.playDeny(); return; }
    this.pressAt[i] = now;        // (the host's answer sets it exactly)
    this.transport.send({ t: 'drFire', i });
    sfx.playRun('button');
  }
  // the button I am standing at (the Killer), or −1
  nearButton() {
    const p = this.me.p;
    let best = -1, bd = BTN_REACH;
    this.course.traps.forEach((tr, i) => { const d = Math.hypot(tr.btn.x - p[0], tr.btn.z - p[2]); if (d < bd) { bd = d; best = i; } });
    return best;
  }

  // ---------- moving ----------
  move(dt, now) {
    const role = this.role, ph = this.st.ph, me = this.me, I = this.input;
    const [lx, ly] = I.takeLook(dt);
    const frozen = this.paused || this.chatOpen;
    if (!frozen) { me.yaw -= lx; me.pitch = clamp(me.pitch - ly, -1.45, 1.45); }
    while (me.yaw > Math.PI) me.yaw -= 2 * Math.PI;
    while (me.yaw < -Math.PI) me.yaw += 2 * Math.PI;
    const active = role === 'k' || (role === 'r' && !this.died && (this.isAlive(this.myId) || ph === 'learn' || ph === 'wait' || ph === 'count'));
    if (!active) { I.consume('jump'); I.consume('slide'); return; }
    const killer = role === 'k';
    const lock = frozen || (!killer && (ph === 'wait' || ph === 'count'));
    const jp = I.consume('jump'), s1 = I.consume('slide'), s2 = !killer && I.consume('use'), s3 = !killer && ph !== 'learn' && I.consume('reload');
    const sp = s1 || s2 || s3;
    const inp = { mx: frozen ? 0 : I.move.x, my: frozen ? 0 : I.move.y, yaw: me.yaw, pitch: me.pitch, jump: !frozen && (this.keyJump || I.jumpHeld), jumpPress: !frozen && jp, slidePress: !frozen && sp, lock };
    this.acc = Math.min(0.1, (this.acc || 0) + dt);
    const course = this.course, live = ph === 'run' && !killer && this.isAlive(this.myId) && !this.finished(this.myId);
    const others = [];
    if (!killer) for (const r of this.remotes.values()) if (!r.dead && r.kind === 'runner' && this.isAlive(r.id) && !this.finished(r.id) && r.buf.length) others.push([r.pos.x, r.pos.y, r.pos.z]);
    const dyn = [];
    let first = true;
    while (this.acc >= STEP) {
      this.acc -= STEP;
      const t = now - this.acc;
      const env = killer ? { col: this.kcol, dyn: [], mask: 2, P: KILLER } : { col: this.col, dyn: trapSolids(course, this.times, t, ph === 'wait' || ph === 'count', dyn), mask: 1, P: RUN, zone: (r) => trapZone(course, this.times, t, r), others };
      this.prevP = [...me.p];
      const ev = stepRunner(me, first ? inp : { ...inp, jumpPress: false, slidePress: false }, STEP, env);
      first = false;
      this.events(ev);
      if (killer) continue;
      // the Return Gate
      const z = env.zone ? env.zone(me) : null;
      if (z && z.tele && (live || ph === 'learn')) {
        const b = z.tele;
        me.p = [b.x, b.y, b.z]; me.v = [0, 0, 0]; me.yaw = b.yaw; me.slide = 0; me.h = RUN.H; this.camY = null;
        sfx.playRun('warp'); this.flash('#c9a0ff');
        const i = course.traps.findIndex(tr => tr.type === 'tele');
        this.transport.send({ t: 'drTele', i });
        this.big('Sent back to the start!', '', 1.6, '#c9a0ff');
      }
      if (live && !this.died) {
        const k = trapKill(course, this.times, t, me);
        if (k) { this.die(k); break; }
      }
      // the finish line
      const f = course.finish;
      if (f && me.p[0] > f.x && Math.abs(me.p[1] - f.y) < 3) {
        if (live && !this.finSent) { this.finSent = true; this.transport.send({ t: 'drFin' }); sfx.playRun('finish'); this.flash('#ffffff'); }
        if (ph === 'learn' && this.learnT0 != null && this.learnDone == null) this.learnFinish(now);
      }
      if (ph === 'learn' && this.learnT0 == null && course.gate && me.p[0] > course.gate.x1 + 0.2) this.learnT0 = now;
      if (ph === 'learn' && me.fall) this.toStart();
    }
  }
  events(ev) {
    if (ev.jump) this.stepDist = 0;
    if (ev.land && ev.land > 3) sfx.playLand({ surface: this.surface(this.me.p), hard: Math.min(1, ev.land / 14) });
    if (ev.slide) sfx.playRun('slide', null, 0.7);
    if (ev.climb) sfx.playStep({ surface: this.surface(this.me.p) });
    if (ev.launch) sfx.playRun('boing', null, 0.8);
    // footsteps by the distance run
    const me = this.me;
    if (me.ground && me.slide <= 0) {
      this.stepDist += Math.hypot(me.p[0] - this.prevP[0], me.p[2] - this.prevP[2]);
      if (this.stepDist > 2.3) { this.stepDist = 0; sfx.playStep({ surface: this.surface(me.p) }); }
    }
  }
  // what the floor under a spot is made of (for footsteps)
  surface(p) {
    const key = `${Math.floor(p[0])},${Math.floor(p[1] * 2)},${Math.floor(p[2])}`;
    if (this.surfCache.has(key)) return this.surfCache.get(key);
    let s = this.course.theme === 'ice' ? 'snow' : 'hard';
    const list = (this.role === 'k' ? this.kcol : this.col).query(p[0] - 0.2, p[2] - 0.2, p[0] + 0.2, p[2] + 0.2, []);
    for (const b of list) if (b.mat && Math.abs(b.y1 - p[1]) < 0.1) { s = stepSurface(this.course, b.mat); break; }
    if (this.surfCache.size > 4000) this.surfCache.clear();
    this.surfCache.set(key, s);
    return s;
  }
  die(k, fromHost = false) {
    if (this.died) return;
    this.died = true; this.dieAt = this.now();
    const me = this.me, tr = this.course.traps[k.i];
    if (!fromHost) this.transport.send({ t: 'drDie', i: k.i, pit: k.pit ? 1 : 0, v: me.v.map(v => Math.round(v * 100) / 100) });
    sfx.playRun('death');
    this.big(tr ? `You ${trapVerb(tr).replace(/^was /, 'were ')} ${trapName(tr)}` : 'You fell into the pit', 'You can watch the others now', 3.2, '#ff6a5a');
    // my body
    const m = makeDrModel('runner', this.nameOf(this.myId));
    m.root.position.set(me.p[0], me.p[1], me.p[2]); m.root.rotation.y = me.yaw + Math.PI;
    animateDr(m, 0.1, { speed: Math.hypot(me.v[0], me.v[2]), vy: me.v[1], ground: me.ground, slide: me.slide > 0 });
    this.scene.add(m.root);
    this.ragAround(me.p[0], me.p[1], me.p[2]);
    this.rags.spawn(this.myId, m, { x: me.v[0], y: me.v[1], z: me.v[2] }, { dir: [0, 0.3, 0], force: 20, part: 'chest' });
    this.scene.remove(m.root);
    this.deathAt = [me.p[0], me.p[1] + 1, me.p[2]];
  }
  // the ragdolls collide with the course's boxes round a spot (each box added once)
  ragAround(x, y, z) {
    const R = 7;
    for (const b of this.course.boxes) {
      if (!b.mat || this.ragBoxes.has(b) || b.x1 < x - R || b.x0 > x + R || b.z1 < z - R || b.z0 > z + R || b.y0 > y + R || b.y1 < y - 12) continue;
      this.ragBoxes.add(b);
      const body = new CANNON.Body({ mass: 0, type: CANNON.Body.STATIC, collisionFilterGroup: 1, collisionFilterMask: 2 });
      body.addShape(new CANNON.Box(new CANNON.Vec3((b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2, (b.z1 - b.z0) / 2)));
      body.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      this.rags.world.addBody(body);
    }
  }
  learnFinish(now) {
    const t = now - this.learnT0;
    this.learnDone = t;
    const key = LEARN_BEST + this.mapId;
    let best = null;
    try { best = Number(localStorage.getItem(key)) || null; } catch (e) { /* storage blocked */ }
    const isBest = best == null || t < best;
    if (isBest) { try { localStorage.setItem(key, String(t)); } catch (e) { /* storage blocked */ } }
    sfx.playRun('finish'); this.flash('#ffffff');
    this.big(isBest ? 'New best time!' : 'Finished', `${fmt(t)}${best != null && !isBest ? ` · best ${fmt(best)}` : ''} · R: run it again`, 5, '#ffd36a');
  }
  send(dt) {
    this.sendT = (this.sendT || 0) + dt;
    if (this.sendT < SEND_EVERY) return;
    this.sendT = 0;
    const role = this.role;
    if (!role || role === 'w' || this.died) return;
    const me = this.me, r2 = (v) => Math.round(v * 100) / 100;
    const fl = (me.ground ? 1 : 0) | (me.slide > 0 ? 2 : 0) | (me.ladder ? 4 : 0) | (me.climb ? 8 : 0);
    this.transport.send({ t: 'dst', s: [r2(me.p[0]), r2(me.p[1]), r2(me.p[2]), r2(me.yaw), r2(me.pitch), r2(me.v[0]), r2(me.v[1]), r2(me.v[2]), fl, Math.round(performance.now())] });
  }

  // ---------- the others ----------
  updateRemotes(dt, now) {
    for (const [id, r] of this.remotes) {
      const role = (this.st.roles || {})[id];
      if (!role || role === 'w' || now - r.seen > 3 || !this.roster.some(p => p.id === id)) { if (r.model) r.model.root.visible = false; continue; }
      const m = this.remoteModel(r);
      if (r.dead || (role === 'r' && (this.st.dead || []).includes(id))) { m.root.visible = false; continue; }
      const b = r.buf;
      if (!b.length) { m.root.visible = false; continue; }
      // how far in the past to draw them: enough that the next update is (nearly) always already here
      if (r.late != null) r.late = Math.max(0, r.late - dt * 0.1);
      const want = Math.max(DELAY_MIN, Math.min(DELAY_MAX, (r.late || 0) + (r.gap || 0.05) * 1.3 + 0.015));
      r.delay = r.delay == null ? want : r.delay + (want - r.delay) * Math.min(1, dt * (want > r.delay ? 4 : 0.8));
      const at = now - r.delay;
      let s;
      if (at <= b[0][0]) s = [b[0][0], b[0][1], b[0][2], b[0][3], b[0][4], b[0][5], b[0][6], b[0][7], b[0][8]];
      else if (at >= b[b.length - 1][0]) {
        // (the next one is late: carry on along their last move for a moment)
        const L = b[b.length - 1], e = Math.min(EXTRAP, at - L[0]);
        s = [L[0], L[1] + L[7] * e, L[2], L[3] + L[8] * e, L[4], L[5], L[6], L[7], L[8]];
      } else {
        let k = 0;
        while (k < b.length - 2 && b[k + 1][0] < at) k++;
        const A = b[k], B = b[k + 1], f = (at - A[0]) / Math.max(1e-4, B[0] - A[0]);
        let dy = B[4] - A[4]; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
        s = [at, A[1] + (B[1] - A[1]) * f, A[2] + (B[2] - A[2]) * f, A[3] + (B[3] - A[3]) * f, A[4] + dy * f, A[5] + (B[5] - A[5]) * f, f < 0.5 ? A[6] : B[6], A[7] + (B[7] - A[7]) * f, A[8] + (B[8] - A[8]) * f];
      }
      // drawn smoothly towards that (a small leftover jump is eased out; a teleport — the start, the Return Gate — is not)
      const ox = r.pos.x, oz = r.pos.z;
      if (!r.placed || Math.hypot(s[1] - r.pos.x, s[2] - r.pos.y, s[3] - r.pos.z) > 3) { r.pos.set(s[1], s[2], s[3]); r.placed = true; r.yaw = s[4]; }
      else { const k = 1 - Math.exp(-dt * 28); r.pos.x += (s[1] - r.pos.x) * k; r.pos.y += (s[2] - r.pos.y) * k; r.pos.z += (s[3] - r.pos.z) * k; }
      let dyw = s[4] - r.yaw; while (dyw > Math.PI) dyw -= 2 * Math.PI; while (dyw < -Math.PI) dyw += 2 * Math.PI;
      r.yaw += dyw * (1 - Math.exp(-dt * 20));
      // (their legs follow their real speed, not the frame-to-frame steps)
      const vs = Math.hypot(s[7] || 0, s[8] || 0), ps = dt > 0 ? Math.hypot(r.pos.x - ox, r.pos.z - oz) / dt : 0;
      r.speed += (Math.min(14, vs > 0.05 ? vs : ps) - r.speed) * Math.min(1, dt * 10);
      r.fl = s[6] | 0;
      m.root.visible = true;
      m.root.position.copy(r.pos);
      m.root.rotation.y = r.yaw + Math.PI;
      animateDr(m, dt, { speed: r.speed, vy: 0, ground: !!(r.fl & 1), slide: !!(r.fl & 2), ladder: !!(r.fl & 4), climb: !!(r.fl & 8), look: s[5] });
      m.label.visible = Math.hypot(r.pos.x - this.camera.position.x, r.pos.z - this.camera.position.z) < 45;
      // their footsteps
      if ((r.fl & 1) && !(r.fl & 2) && r.speed > 2) {
        r.stepD += r.speed * dt;
        if (r.stepD > 2.4) { r.stepD = 0; if (r.pos.distanceTo(this.camera.position) < 30) sfx.playStep({ pos: { x: r.pos.x, y: r.pos.y, z: r.pos.z }, surface: r.kind === 'killer' ? 'metal' : this.surface([r.pos.x, r.pos.y, r.pos.z]) }); }
      }
    }
  }

  // ---------- the traps ----------
  updateTraps(dt, now) {
    const c = this.course, role = this.role;
    c.traps.forEach((tr, i) => {
      const t = trapT(c, this.times, i, now);
      const w = t < 0 && t > -WARN - 0.05 ? 1 : 0;
      this.view.traps[i].update(t >= 0 ? t : -1, w, dt, now);
      // sounds: the warning clicks, then the trap itself
      const prev = this.lastT[i];
      const a = trapArea(tr), pos = { x: (a.x0 + a.x1) / 2, y: tr.y + 1.5, z: (a.z0 + a.z1) / 2 };
      if (t > -WARN - 0.05 && t < 0 && (prev < -WARN - 0.05 || prev > 0 || prev === -1)) sfx.playRun('click', pos, 1.2);
      if (t >= 0) {
        const cross = (x) => prev < x && t >= x;
        const kind = SOUND[tr.type];
        if (kind && cross(0)) sfx.playRun(kind, pos, 1.3);
        if (tr.type === 'fire' && cross(1.1)) sfx.playRun('fire', pos, 1.3);
        if (tr.type === 'press' && cross(0.5)) { /* (the slam is in its sound) */ }
        if (tr.type === 'blade') { const T = TRAPS.blade; for (let k = 0; k < tr.blades.length; k++) for (let n = 0; n < 6; n++) if (cross(k * 0.35 + T.P * (n / 2 + 0.25))) sfx.playRun('whoosh', { x: tr.blades[k], y: tr.y + 1.5, z: 0 }, 0.9); }
        if (tr.type === 'doors') tr.doors.forEach((x, k) => { if (cross(k * 0.25 + 0.1)) sfx.playRun('slam', { x, y: tr.y + 1.5, z: 0 }, 1.2); });
        if (tr.type === 'pistons') tr.xs.forEach((x, k) => { if (cross(k * 0.22)) sfx.playRun('piston', { x, y: tr.y + 1, z: tr.z0 }, 1); });
        if (tr.type === 'darts') for (const [tw] of TRAPS.darts.waves) if (cross(tw)) sfx.playRun('dart', pos, 1);
        if (tr.type === 'crates') tr.drops.forEach((d, k) => { if (cross(k * 0.15 + 0.95)) sfx.playRun(tr.style === 'icicle' ? 'shatter' : 'crash', { x: d.x, y: tr.y, z: d.z }, 1); });
      }
      this.lastT[i] = t;
      // the Killer's buttons: grey while recharging, lit up when a runner is near the trap
      if (role === 'k') {
        const since = now - this.pressAt[i];
        let state = since < COOLDOWN ? 0 : 1;
        if (state === 1) for (const r of this.remotes.values()) {
          if (r.dead || r.kind !== 'runner' || !this.isAlive(r.id) || this.finished(r.id)) continue;
          if (r.pos.x > a.x0 - 8 && r.pos.x < a.x1 + 1 && r.pos.z > a.z0 - 2.5 && r.pos.z < a.z1 + 2.5) { state = 2; break; }
        }
        this.view.buttons[i].set(state, Math.min(1, since / COOLDOWN), now);
      } else this.view.buttons[i].set(now - this.pressAt[i] < COOLDOWN ? 0 : 1, 1, now);
    });
  }

  // ---------- the camera ----------
  updateCamera(dt, now) {
    const cam = this.camera, me = this.me, role = this.role;
    const watching = role === 'w' || (role === 'r' && this.st.ph !== 'learn' && (this.died || !this.isAlive(this.myId)) && !(this.st.ph === 'count' || this.st.ph === 'wait'));
    let fov = this.settings.fov || 75;
    if (watching) {
      // a moment looking at your own body, then over the shoulder of someone still running
      if (this.died && this.deathAt && now - this.dieAt < DEATH_CAM) {
        const c = this.rags.chestOf(this.myId), p = c ? [c.x, c.y, c.z] : this.deathAt;
        const k = (now - this.dieAt) / DEATH_CAM;
        cam.position.set(p[0] - Math.sin(me.yaw) * (2.5 + k), p[1] + 2 + k, p[2] - Math.cos(me.yaw) * (2.5 + k));
        cam.lookAt(p[0], p[1], p[2]);
        this.el.spec.classList.add('hidden');
      } else {
        const list = this.specList();
        const target = list.length ? list[((this.specIdx % list.length) + list.length) % list.length] : null;
        this.specTarget = target ? target.id : null;
        if (target) {
          const p = target.pos, yaw = target.model ? target.model.root.rotation.y - Math.PI : 0;
          const back = target.kind === 'killer' ? 2.6 : 3.4;
          const want = new THREE.Vector3(p.x + Math.sin(yaw) * back, p.y + 2.1, p.z + Math.cos(yaw) * back);
          if (!this.specCam || this.specCam.id !== target.id) this.specCam = { id: target.id, p: want.clone() };
          this.specCam.p.lerp(want, Math.min(1, dt * 6));
          cam.position.copy(this.specCam.p);
          cam.lookAt(p.x, p.y + 1.3, p.z);
        } else {
          const c = this.course;
          cam.position.set(c.spawns[0].x + 6, 6, 9); cam.lookAt(c.spawns[0].x + 20, 1, 0);
        }
        this.el.spec.classList.toggle('hidden', !target);
        if (target) this.el.specName.textContent = `${this.nameOf(target.id)}${target.kind === 'killer' ? ' (the Killer)' : ''}`;
      }
    } else {
      this.el.spec.classList.add('hidden');
      const eye = me.h - 0.18;
      const y = me.p[1] + eye;
      this.camY = this.camY == null ? y : this.camY + (y - this.camY) * Math.min(1, dt * (Math.abs(y - this.camY) > 1.2 ? 30 : 14));
      if (Math.abs(this.camY - y) > 2.5) this.camY = y;
      // a small head bob while running (Settings → General "Head bobbing" scales it)
      const sp = Math.hypot(me.v[0], me.v[2]);
      const bobK = me.ground && me.slide <= 0 && sp > 1 ? Math.min(1, sp / 9) : 0;
      this.bobT += dt * (6 + sp * 0.9) * (bobK > 0 ? 1 : 0);
      const amp = 0.035 * bobK * clamp((this.settings.headBob ?? 0.5) * 2, 0, 2);
      cam.position.set(me.p[0], this.camY + Math.abs(Math.sin(this.bobT)) * amp - amp * 0.5, me.p[2]);
      cam.rotation.set(me.pitch, me.yaw, me.slide > 0 ? 0.06 : 0);
      if (role === 'r') fov += clamp((sp - RUN.speed) * 1.4, 0, 8);
    }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 6); cam.updateProjectionMatrix(); }
  }
  specList() {
    const out = [];
    for (const r of this.remotes.values()) {
      if (!r.model || !r.model.root.visible) continue;
      const role = (this.st.roles || {})[r.id];
      if (role === 'k' || (role === 'r' && this.isAlive(r.id) && !this.finished(r.id))) out.push(r);
    }
    out.sort((a, b) => (a.kind === 'killer') - (b.kind === 'killer') || b.pos.x - a.pos.x);
    return out;
  }
  cycleSpec(d) { this.specIdx += d; this.specCam = null; sfx.playClick(); }

  // ---------- the HUD ----------
  big(text, sub, secs, color) { this.bigMsg = { text, sub, until: this.now() + secs, color }; }
  toastHint(text, secs) { this.hintMsg = { text, until: this.now() + secs }; }
  flash(color) { const f = this.el.flash; f.style.background = color; f.classList.remove('on'); void f.offsetWidth; f.classList.add('on'); }
  feedLine(text, color, kill) {
    const el = document.createElement('div');
    el.innerHTML = (kill ? icon('skull') : '') + esc(text);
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
  hud(dt, now) {
    const s = this.st, role = this.role, E = this.el;
    this.hudT = (this.hudT || 0) - dt;
    const big = this.bigMsg && now < this.bigMsg.until ? this.bigMsg : null;
    // the countdown
    let bigText = big ? big.text : '', bigSub = big ? big.sub : '', bigCol = big ? big.color : '#fff';
    const left = Math.max(0, (s.t || 0) - (now - this.stAt));
    if (s.ph === 'count' && left < 3.5 && left > 0.05 && !big) { bigText = String(Math.ceil(left)); bigSub = role === 'k' ? 'Get to your first button' : 'Get ready…'; bigCol = '#fff'; }
    if (s.ph === 'count') { const c = Math.ceil(left); if (c !== this.lastCount && c <= 3 && c > 0) { this.lastCount = c; sfx.playCue('count'); } }
    if (this.hudBig !== bigText + bigSub) {
      this.hudBig = bigText + bigSub;
      E.big.textContent = bigText; E.big.style.color = bigCol; E.sub.textContent = bigSub;
      E.big.classList.toggle('show', !!bigText);
    }
    // the speed readout (test account only): how fast you move across the ground, and up/down
    if (this.showSpeed && this.me) {
      const v = this.me.v, h = Math.hypot(v[0], v[2]), txt = `${h.toFixed(1)} m/s`;
      if (this.hudSpeed !== txt) {
        this.hudSpeed = txt;
        E.speed.firstChild.textContent = txt;
        E.speed.lastChild.textContent = `up ${v[1].toFixed(1)} · top ${(this.topSpeed = Math.max(this.topSpeed || 0, h)).toFixed(1)}`;
        E.speed.classList.toggle('fast', h > RUN.speed + 0.3);
      } else this.topSpeed = Math.max(this.topSpeed || 0, h);
    }
    if (this.hudT > 0) return;
    this.hudT = 0.1;
    // the top: time, round, runners left, the Killer
    const learn = s.ph === 'learn';
    let time;
    if (learn) time = this.learnDone != null ? fmt(this.learnDone) : this.learnT0 != null ? fmt(now - this.learnT0) : '0:00.0';
    else time = s.ph === 'run' ? clock(left) : s.ph === 'count' ? clock(150) : s.ph === 'end' ? '0:00' : '--:--';
    E.time.textContent = time;
    E.time.classList.toggle('low', s.ph === 'run' && left < 20);
    let best = null;
    if (learn) { try { best = Number(localStorage.getItem(LEARN_BEST + this.mapId)) || null; } catch (e) { /* blocked */ } }
    E.round.textContent = learn ? `${drMapName(this.mapId)} · best ${best ? fmt(best) : '—'}` : `Round ${s.round || 1} of ${s.rounds || '?'} · ${drMapName(this.mapId)}`;
    const running = (s.alive || []).filter(id => !(s.fin || []).some(f => f[0] === id)).length;
    E.alive.innerHTML = learn ? '' : `${icon('run')} ${running}`;
    E.killer.innerHTML = learn || !s.killer ? '' : role === 'k' ? `${icon('skull')} You are the Killer` : `${icon('skull')} ${esc(this.nameOf(s.killer))}`;
    // the hint line at the bottom
    let hint = '';
    if (this.hintMsg && now < this.hintMsg.until) hint = this.hintMsg.text;
    else if (role === 'k') {
      const b = this.nearButton();
      if (b >= 0) {
        const tr = this.course.traps[b], wait = COOLDOWN - (now - this.pressAt[b]), name = trapName(tr);
        hint = s.ph !== 'run' ? `${name}: works once the round starts` : wait > 0 ? `${name}: ready in ${wait.toFixed(1)} s` : this.settings.touch ? `Tap the trigger: ${name}` : `E: fire ${name}`;
      } else if (s.ph === 'run' || s.ph === 'count') hint = 'Walk to a button on the railing to fire its trap';
    } else if (role === 'r' && s.ph === 'count') hint = 'The gate opens at GO';
    else if (learn) hint = this.settings.touch ? '' : 'R: back to the start';
    if (this.hudHint !== hint) { this.hudHint = hint; E.hint.innerHTML = iconHTML(hint); E.hint.classList.toggle('show', !!hint); }
    // phone buttons: the trigger (the Killer at a button), the slide (runners)
    const nb = role === 'k' ? this.nearButton() : -1;
    E.trigger.classList.toggle('hidden', !(role === 'k' && nb >= 0 && s.ph === 'run'));
    E.slide.classList.toggle('hidden', role !== 'r');
    document.body.classList.toggle('dr-learn', learn);
    // the scoreboard
    const show = this.input.scoreHeld;
    E.board.classList.toggle('hidden', !show);
    if (show) {
      const rows = (s.score || []).slice().sort((a, b) => b[1] - a[1] || b[2] - a[2]);
      E.board.innerHTML = `<table><tr><th></th><th>Player</th><th>Points</th><th>Kills</th><th>Finishes</th></tr>${rows.map(([id, pts, kills, fins]) => `<tr class="${id === this.myId ? 'me' : ''}"><td>${(s.roles || {})[id] === 'k' ? icon('skull') : (s.dead || []).includes(id) ? '<span class="dead">✕</span>' : (s.fin || []).some(f => f[0] === id) ? icon('flag') : ''}</td><td>${esc(this.nameOf(id))}</td><td>${pts}</td><td>${kills}</td><td>${fins}</td></tr>`).join('')}</table>`;
    }
  }
  updateFx(dt) { void dt; }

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
    this.input.enabled = false; this.keyJump = false;
    if (document.pointerLockElement) { this.input.menuRelease = true; document.exitPointerLock(); }
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.classList.remove('hidden'); input.value = ''; input.placeholder = 'Say something…'; input.focus();
    setTimeout(() => input.focus(), 0);
  }
  closeChat() {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    this.input.enabled = true;
    document.getElementById('chat-box').classList.add('hidden');
    document.getElementById('chat-input').blur();
    if (!this.settings.touch && !this.paused) this.input.requestLock();
  }

  destroy() {
    this.running = false;
    this.el.speed.classList.add('hidden');
    this.closeChat();
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.removeEventListener('submit', this.chatHandlers.submit);
    input.removeEventListener('keydown', this.chatHandlers.key);
    document.getElementById('chat-close').removeEventListener('click', this.chatHandlers.close);
    document.getElementById('chat-mode').classList.remove('hidden');
    for (const [b, f] of this.specHandlers) b.removeEventListener('click', f);
    window.removeEventListener('keydown', this.onKey); window.removeEventListener('keyup', this.onKey);
    this.input.destroy();
    sfx.stopAmbience(); sfx.stopRunMusic();
    window.removeEventListener('resize', this.onResize);
    this.root.classList.add('hidden');
    document.body.classList.remove('dr-mode', 'dr-learn');
    this.el.trigger.classList.add('hidden');
    this.el.slide.classList.add('hidden');            // else it stayed on screen in the next game (e.g. the Backrooms)
    if (this.rags) this.rags.clear();
    if (this.post) this.post.dispose();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    if (this.metalEnv) this.metalEnv.dispose();
    this.renderer.dispose();
    this.canvas.remove();
  }
}
