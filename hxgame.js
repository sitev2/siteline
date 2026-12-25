// Hexlands: the game on your screen. The island (hxview.js), the pieces (hxmodels.js) and a bright HUD in #hxm (hx-*
// classes in style.css): the players' chips (points, cards, rangers, road length, the two awards), your hand of resources
// and charters, the bank, what you are asked to do now (place, roll, build, hand back cards, move the Bandit…), the trade
// builder and the offers, quick messages and chat.
// The host (hxhost.js) decides everything: this sends intents ({t:'hxAct', a}) and plays the events it is sent one after
// another on real time (the same timings as hxPace), with the pieces dropping in, the dice tumbling, the resource cards
// flying from their tiles to the hands and the charters flipping over; the state itself never waits for an animation.
// Building: tap Road / Village / Town, the legal spots light up, tap one (on a touch screen tap again, or Build here).
// Camera: drag / one finger turns, right drag / two fingers move, wheel / pinch zoom, Top view and Reset buttons.
import * as THREE from 'three';
import * as R from './hxrules.js';
import { HX_SAYS, HX_REASONS, hxPace } from './hxhost.js';
import { buildWorld, HV } from './hxview.js';
import { makeRoad, makeVillage, makeTown, makeBandit, ghostOf } from './hxmodels.js';
import { makeDie, dieQuat, DIE_SIZE } from './esmodels.js';
import { PostFX } from './post.js';
import { resolveGraphics } from './graphics.js';
import { keptEnv, metalEnv } from './envmap.js';
import { icon } from './icons.js';
import * as sfx from './audio.js';

const { RES, RES_NAMES, RES_COLORS, COST, CARDS, HX } = R;
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const DRAG = 7;
const PITCH_MIN = 0.45, PITCH_MAX = 1.52, DIST_MIN = 5, DIST_MAX = 34;
const RES_ICONS = { t: 'wood', c: 'brick', w: 'sheep', g: 'food', s: 'stone' };
const CARD_ICONS = { ranger: 'shield', monument: 'trophy', roadworks: 'road', windfall: 'gem', market: 'cart' };
const SAY_ICONS = ['star', 'thumb', 'oops', 'swap', 'handshake', 'resign', 'clock', 'heart'];
const PICK_R = { v: 0.62, e: 0.55, h: 1.0 };          // how near a tap must be to a spot (world units)
const zero = () => ({ t: 0, c: 0, w: 0, g: 0, s: 0 });
const count = (b) => RES.reduce((n, r) => n + ((b && b[r]) | 0), 0);

// a tiny tween list on real time
class Tweens {
  constructor() { this.list = []; }
  add(dur, fn, done, delay = 0) { const a = { t: -delay, dur: Math.max(0.001, dur), fn, done }; this.list.push(a); return a; }
  step(dt) {
    for (const a of [...this.list]) {
      a.t += dt;
      if (a.t < 0) continue;
      const k = Math.min(1, a.t / a.dur);
      a.fn(k);
      if (k >= 1) { const i = this.list.indexOf(a); if (i >= 0) this.list.splice(i, 1); if (a.done) a.done(); }
    }
  }
  finish() { while (this.list.length) { const l = [...this.list]; this.list.length = 0; for (const a of l) { a.fn(1); if (a.done) a.done(); } } }
}
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const back = (k) => { const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };

export class HexlandsGame {
  constructor({ transport, myId, roster, practice, settings, quality, onPause, hx }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings; this.onPause = onPause;
    this.hxMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.input = { enabled: true, requestLock() {}, destroy() {} };
    this.st = hx; this.n = hx.n;
    this.B = R.makeBoard(hx.v.big, hx.v.bseed);
    this.fxWait = [];
    this.tAt = performance.now();
    this.touch = !!settings.touch;

    // ---- renderer ----
    const G = this.gfx = quality && typeof quality === 'object' ? quality : resolveGraphics(null, this.touch);
    const usePost = G.bloom || G.look || G.aa === 'fxaa';
    this.nativeAA = G.aa === 'msaa' && !usePost;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.nativeAA, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.basePR(G));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.renderer.shadowMap.enabled = G.shadows !== 'off';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.post = usePost ? new PostFX(this.renderer, { ao: false, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'game-canvas';
    this.canvas.classList.add('hx-canvas');
    document.getElementById('stage').appendChild(this.canvas);
    this.scene = new THREE.Scene();
    keptEnv(this.renderer, {}, (t) => { this.metalEnv = t; });
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 400);
    this.world = buildWorld(this.B, G);
    this.scene.add(this.world.group);
    this.scene.background = this.world.background;
    this.scene.fog = new THREE.Fog(0xcfeaff, 60, 170);
    this.tw = new Tweens();
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -HV.TOP);

    // ---- the pieces ----
    this.show = this.fromState();
    this.vObj = new Map(); this.eObj = new Map();
    this.bandit = makeBandit();
    this.scene.add(this.bandit);
    this.placeBandit(this.show.bandit, true);
    this.syncPieces(true);
    this.tray = new THREE.Group();
    const trayM = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.85, 0.12, 32), new THREE.MeshStandardMaterial({ color: 0xc99a5b, roughness: 0.7 }));
    trayM.castShadow = true; trayM.receiveShadow = true;
    const felt = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.82, 0.02, 32), new THREE.MeshStandardMaterial({ color: 0x2f8f6a, roughness: 0.95 }));
    felt.position.y = 0.065; felt.receiveShadow = true;
    this.tray.add(trayM, felt);
    this.tray.position.set(0, HV.TOP + 0.62, 0.15);
    this.tray.visible = false;
    this.scene.add(this.tray);
    this.dice = [makeDie(), makeDie()];
    for (const d of this.dice) { d.scale.setScalar(1.25); d.visible = false; this.scene.add(d); }
    this.markers = new THREE.Group(); this.scene.add(this.markers);
    this.ghost = null;
    this.pick = null;                 // { kind: 'v' | 'e' | 'h', list, act(i), what } while choosing a spot
    this.sel = -1;                    // (touch) the spot tapped once, waiting for a second tap / Build here

    // ---- the screen ----
    this.root = document.getElementById('hxm');
    this.root.classList.remove('hidden');
    document.body.classList.add('hx-mode');
    document.body.classList.toggle('touch', this.touch);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.q = []; this.qT = 0;
    this.pend = { res: zero(), n: [], dev: [] };      // cards on their way (not counted on the screen until they land)
    this.panel = null;                                // { kind: 'trade' | 'costs' | 'windfall' | 'market' | 'discard' }
    this.buildHud();
    this.bindInput();
    this.bindChat();
    this.onResize = () => {
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      this.vw = w; this.vh = h;
      this.renderer.setSize(w, h, false);
      const narrow = w < 760 || h < 520, short = h < 520 && w > h * 1.3, tall = w / h < 1.0;
      this.root.classList.toggle('hx-narrow', narrow);
      this.root.classList.toggle('hx-short', short);
      // the island sits in the space the hand and the buttons leave free: lift the picture a little and step back
      const lift = short ? -0.05 : tall ? 0.04 : narrow ? 0.05 : 0.095;     // (on a phone on its side the turn banner takes the top: lower it a little)
      this.camera.aspect = w / h;
      this.camera.setViewOffset(w, h, 0, Math.round(h * lift), w, h);
      this.camera.updateProjectionMatrix();
      this.fit = short ? 1.26 : (tall ? 1.55 : w / h < 1.3 ? 1.25 : 1) * (1 + lift * 1.8);
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);
    this.cam = this.camDefault();
    this.goal = null; this.touchedAt = -99;
    this.placeCamera();

    sfx.setRoom('sunny', 'es');
    sfx.startAmbience('beach', false, { x: 0, z: 0 }, 30);
    this.last = performance.now();
    this.t = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.renderHud();
    if (this.st.ph === 'wait') this.flash('Hexlands', this.st.me >= 0 ? `You are ${this.colorName(this.st.me)}` : 'You are watching');
  }

  basePR(G = this.gfx) { return Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))); }
  onLoaded() { this.transport.send({ t: 'hxReady' }); }
  applyGraphics(G) {
    const old = this.gfx || {}, R2 = this.renderer;
    const changed = (k) => String(old[k]) !== String(G[k]);
    this.gfx = G;
    if (changed('renderScale')) R2.setPixelRatio(this.basePR(G));
    if (['bloom', 'look', 'aa'].some(changed)) {
      if (this.post) this.post.dispose();
      const usePost = G.bloom || G.look || G.aa === 'fxaa' || (G.aa === 'msaa' && !this.nativeAA);
      this.post = usePost ? new PostFX(R2, { ao: false, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    }
    if (changed('shadows') || changed('effects') || changed('textures')) {
      R2.shadowMap.enabled = G.shadows !== 'off';
      this.scene.remove(this.world.group); this.world.dispose();
      this.world = buildWorld(this.B, G);
      this.scene.add(this.world.group);
      this.placeBandit(this.show.bandit, true);
      this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    }
  }

  // ---------- who is who ----------
  get v() { return this.st.v; }
  get me() { return this.st.me; }
  seatName(i) { const s = this.st.seats[i]; return s ? s.name : '?'; }
  who(i) { return i === this.me ? 'You' : this.seatName(i); }
  whom(i) { return i === this.me ? 'you' : this.seatName(i); }
  seatCol(i) { const s = this.st.seats[i]; return s ? s.col : '#888'; }
  colorName(i) { return ['Red', 'Blue', 'Yellow', 'Green', 'Purple', 'Orange'][i] || ''; }
  playing() { const v = this.v; return this.me >= 0 && this.st.ph === 'play' && !v.result && v.p[this.me] && !v.p[this.me].out; }
  cur() { return this.st.ph === 'play' ? R.current(this.v) : []; }
  myStep() { return this.playing() && this.cur().includes(this.me); }
  myTurn() { const v = this.v; return this.playing() && v.phase === 'play' && v.turn === this.me && (v.step === 'roll' || v.step === 'main'); }
  busy() { return this.q.length > 0 || this.qT > 0.05; }
  hand() { const v = this.v; return this.me >= 0 && v.p[this.me] && v.p[this.me].res ? v.p[this.me].res : zero(); }
  fromState() { const v = this.v; return { vo: v.vo.slice(), vb: v.vb.slice(), er: v.er.slice(), bandit: v.bandit }; }
  asked(o) {
    const v = this.v;
    if (o.from !== v.turn) return [v.turn];
    return o.to >= 0 ? [o.to] : v.p.map((x, i) => i).filter(i => i !== o.from && !v.p[i].out);
  }

  // ---------- messages from the host ----------
  onMessage(m) {
    switch (m.t) {
      case 'hx': {
        if (m.n < this.n) return;
        const gap = m.n > this.n + 1 && !this.fxWait.some(e => e.n === m.n - 1);
        const fx = this.fxWait.filter(e => e.n === m.n).flatMap(e => e.ev);
        this.fxWait = this.fxWait.filter(e => e.n > m.n);
        this.applyState(m.s, gap ? null : fx);
        return;
      }
      case 'hxfx': this.fxWait.push(m); if (this.fxWait.length > 60) this.fxWait.shift(); return;
      case 'hxt': Object.assign(this.st, { tt: m.tt, ts: m.ts, ol: m.ol }); this.tAt = performance.now(); return;
      case 'hxEv': this.event(m); return;
      case 'hxNo':
        this.hint(m.text || 'Not allowed');
        sfx.playEs('no', 0.7);
        if (m.n && m.n !== this.n) this.transport.send({ t: 'hxSync' });
        return;
      case 'chat': if (this.settings.showChat !== false) this.feed(`<b>${esc(m.name)}:</b> ${esc(m.text)}`, 9); return;
      case 'roster': this.roster = m.roster || this.roster; return;
    }
  }
  applyState(s, fx) {
    const was = this.st;
    this.st = s; this.n = s.n; this.tAt = performance.now();
    if (fx === null) { this.q.length = 0; this.qT = 0; this.tw.finish(); this.clearPend(); this.reconcile(); }
    else if (fx.length) this.enqueue(fx);
    else if (!this.busy()) this.reconcile();
    if (was.ph === 'wait' && s.ph === 'play') {
      this.flash('Go!', s.me >= 0 ? 'Place your villages and roads, then roll' : 'You are watching');
      sfx.playEs('start');
    }
    // a pick that no longer fits (the step moved on, the spot was taken)
    this.checkPick();
    if (this.panel && !this.panelOk(this.panel)) this.closePanel();
    this.renderHud();
  }

  // ---------- the events, one after another ----------
  // cards an event brings to someone (held back on the screen until they fly in)
  incoming(e) {
    const out = [];
    const add = (seat, r, n) => { if (seat >= 0 && n > 0) out.push({ seat, r, n }); };
    switch (e.k) {
      case 'prod': for (const g of e.gains) add(g.seat, g.r, g.n); break;
      case 'steal': if (!e.none) add(e.to, e.r || '?', 1); break;
      case 'trade': for (const r of RES) { add(e.b, r, e.give[r] | 0); add(e.a, r, e.get[r] | 0); } break;
      case 'bank': for (const r of RES) add(e.seat, r, e.get[r] | 0); break;
      case 'play':
        if (e.card === 'windfall' && e.got) for (const r of RES) add(e.seat, r, e.got[r] | 0);
        if (e.card === 'market') add(e.seat, e.r, e.total | 0);
        break;
      case 'charter': add(e.seat, 'dev', 1); break;
    }
    return out;
  }
  hold(list, k) {
    const P = this.pend;
    for (const x of list) {
      if (x.r === 'dev') P.dev[x.seat] = (P.dev[x.seat] || 0) + k * x.n;
      else {
        P.n[x.seat] = (P.n[x.seat] || 0) + k * x.n;
        if (x.seat === this.me && x.r !== '?') P.res[x.r] += k * x.n;
      }
    }
  }
  clearPend() { this.pend = { res: zero(), n: [], dev: [] }; }
  enqueue(list) {
    for (const e of list) { e._in = this.incoming(e); this.hold(e._in, 1); this.q.push(e); }
    if (this.q.length > 60) this.flushQueue();
  }
  flushQueue() {
    for (const e of this.q.splice(0)) this.play(e, true);
    this.qT = 0;
    this.tw.finish();
    this.clearPend();
    this.reconcile();
  }
  stepQueue(dt) {
    if (this.q.length > 40) { this.flushQueue(); this.wasBusy = true; return; }
    if (!this.q.length && this.qT <= 0) {
      this.qT = 0;
      if (this.wasBusy) { this.wasBusy = false; this.reconcile(); this.checkPick(); this.renderHud(); }
      return;
    }
    const speed = this.q.length > 14 ? 3 : this.q.length > 6 ? 1.6 : 1;
    this.qT -= dt * speed;
    let ran = false;
    while (this.qT <= 0 && this.q.length) {
      const e = this.q.shift();
      this.play(e, false);
      this.qT += hxPace([e]);
      ran = true;
    }
    if (ran) { this.wasBusy = true; this.renderHud(); }
  }
  // everything on the screen in line with the real state
  reconcile() {
    this.show = this.fromState();
    this.syncPieces(false);
    this.placeBandit(this.show.bandit, false);
    if (!this.busy() && !this.tw.list.some(a => a.fly)) this.clearPend();
  }
  play(e, fast) {
    const S = this.show, me = this.me;
    const land = () => this.hold(e._in || [], -1);
    switch (e.k) {
      case 'place': {
        if (e.what === 'road') { S.er[e.e] = e.seat; this.setEdge(e.e, fast); }
        else { S.vo[e.v] = e.seat; S.vb[e.v] = e.what === 'town' ? 2 : 1; this.setVert(e.v, fast); }
        if (!fast) {
          const p = e.what === 'road' ? this.edgePos(e.e) : this.vertPos(e.v);
          this.focusAt(p.x, p.z);
          if (e.what !== 'road' || e.seat !== me) this.feed(`${esc(this.who(e.seat))} built ${e.what === 'road' ? (e.free ? 'a free road' : 'a road') : e.what === 'town' ? 'a <b>town</b>' : 'a village'}`, 5);
        }
        return;
      }
      case 'prod': {
        if (fast) { land(); return; }
        if (e.setup) {
          // the second village: one card from each tile round it
          e.gains.forEach((g, k) => this.flyRes(this.hexScreen(g.h), g.seat, g.r, g.n, k * 0.12, () => this.hold([{ seat: g.seat, r: g.r, n: g.n }], -1)));
          return;
        }
        const hexes = [...new Set(e.gains.map(g => g.h))];
        hexes.forEach(h => this.pulseHex(h));
        let k = 0;
        for (const g of e.gains) { this.flyRes(this.hexScreen(g.h), g.seat, g.r, g.n, 0.18 + k * 0.07, () => this.hold([{ seat: g.seat, r: g.r, n: g.n }], -1)); k++; }
        const mine = e.gains.filter(g => g.seat === me);
        if (mine.length) {
          const got = zero(); for (const g of mine) got[g.r] += g.n;
          this.feed(`You got ${this.bundleText(got)}`, 5);
        }
        for (const r of e.short) this.feed(`The bank ran out of ${RES_NAMES[r]}: nobody got any`, 7);
        if (!e.gains.length && !e.short.length) this.feed(`Nothing on ${e.sum} this time`, 4);
        return;
      }
      case 'roll': {
        if (!fast) {
          this.rollDice(e.dice);
          this.feed(`${esc(this.who(e.seat))} rolled <b>${e.sum}</b>`, 5);
          setTimeout(() => { if (this.running) this.sumBadge(e.sum); }, 900);
          if (e.sum !== 7) setTimeout(() => { if (this.running) this.bounceNumber(e.sum); }, 950);
        }
        return;
      }
      case 'seven':
        if (!fast) {
          sfx.playEs('trombone', 0.6);
          this.stamp('Bandit!', '#3a3550');
          const owe = e.owe.map(o => `${esc(this.who(o.seat))} ${o.seat === me ? 'hand' : 'hands'} back ${o.n}`).join(', ');
          if (owe) this.feed(`A 7! ${owe}`, 8);
          this.banditWake();
        }
        return;
      case 'discard':
        if (!fast) { this.flyOut(e.seat, e.give); this.feed(`${esc(this.who(e.seat))} handed back ${count(e.give)} card${count(e.give) > 1 ? 's' : ''}`, 5); }
        return;
      case 'banditNow': if (!fast && e.seat === me) this.hint('Move the Bandit: tap a tile'); return;
      case 'bandit':
        S.bandit = e.to;
        this.placeBandit(e.to, fast, e.from);
        if (!fast) this.feed(`${esc(this.who(e.seat))} moved the Bandit`, 5);
        return;
      case 'steal': {
        if (fast) { land(); return; }
        if (e.none) { this.feed(`${esc(this.who(e.from))} had no cards to take`, 5); return; }
        sfx.playEs('poof', 0.45);
        const from = this.seatScreen(e.from, e.r);
        this.flyCard(from, e.to, e.r || null, 0, land, 0.8);
        if (e.to === me) this.feed(`You took ${e.r ? `<b>${RES_NAMES[e.r]}</b>` : 'a card'} from ${esc(this.seatName(e.from))}`, 6);
        else if (e.from === me) this.feed(`${esc(this.seatName(e.to))} took your ${e.r ? `<b>${RES_NAMES[e.r]}</b>` : 'card'}`, 6);
        else this.feed(`${esc(this.seatName(e.to))} took a card from ${esc(this.seatName(e.from))}`, 5);
        return;
      }
      case 'play': {
        if (fast) { land(); return; }
        this.showCard(e.card, e.seat, true);
        if (e.card === 'windfall' && e.got) { let k = 0; for (const r of RES) for (let i = 0; i < (e.got[r] | 0); i++) this.flyCard(this.bankScreen(r), e.seat, r, 0.5 + 0.1 * k++, () => this.hold([{ seat: e.seat, r, n: 1 }], -1)); }
        if (e.card === 'market') {
          let k = 0;
          for (const t of e.took) for (let i = 0; i < Math.min(t.n, 4); i++) this.flyCard(this.seatScreen(t.seat), e.seat, e.r, 0.5 + 0.08 * k++, null);
          this.tw.add(0.5 + 0.08 * k + 0.7, () => {}, land);
          this.feed(`${esc(this.who(e.seat))} called for ${RES_NAMES[e.r]} and got ${e.total}`, 7);
        } else if (e.card !== 'windfall') land();
        return;
      }
      case 'charter': {
        if (fast) { land(); return; }
        sfx.playEs('card', 0.8);
        this.flyCharter(e.seat, e.card, land);
        if (e.seat !== me) this.feed(`${esc(this.seatName(e.seat))} bought a charter`, 5);
        return;
      }
      case 'trade': {
        if (fast) { land(); return; }
        sfx.playEs('coins', 0.8);
        let k = 0;
        for (const r of RES) {
          for (let i = 0; i < (e.give[r] | 0); i++) this.flyCard(this.seatScreen(e.a, r), e.b, r, 0.08 * k++, () => this.hold([{ seat: e.b, r, n: 1 }], -1));
          for (let i = 0; i < (e.get[r] | 0); i++) this.flyCard(this.seatScreen(e.b, r), e.a, r, 0.08 * k++, () => this.hold([{ seat: e.a, r, n: 1 }], -1));
        }
        this.feed(`<b>${esc(this.who(e.a))}</b> traded ${this.bundleText(e.give)} with <b>${esc(this.whom(e.b))}</b> for ${this.bundleText(e.get)}`, 7);
        return;
      }
      case 'bank': {
        if (fast) { land(); return; }
        sfx.playEs('coin', 0.8);
        this.flyOut(e.seat, e.give);
        let k = 0;
        for (const r of RES) for (let i = 0; i < (e.get[r] | 0); i++) this.flyCard(this.bankScreen(r), e.seat, r, 0.35 + 0.08 * k++, () => this.hold([{ seat: e.seat, r, n: 1 }], -1));
        this.feed(`${esc(this.who(e.seat))} traded ${this.bundleText(e.give)} with the bank for ${this.bundleText(e.get)}`, 6);
        return;
      }
      case 'offer':
        if (!fast && e.from !== me) {
          const to = e.from !== this.v.turn ? this.v.turn : e.to;
          if (to === me || to < 0) { sfx.playEs('card', 0.6); this.hint(`${this.seatName(e.from)} offers a trade`); }
        }
        return;
      case 'answer':
        if (!fast && e.seat !== me) { const o = this.v.offers.find(x => x.id === e.id); if (o && o.from === me) this.hint(`${this.seatName(e.seat)} says ${e.yes ? 'yes' : 'no'}`); }
        return;
      case 'award': {
        if (fast) return;
        const name = e.what === 'road' ? 'Great Road' : 'Ranger Corps';
        if (e.seat >= 0) { sfx.playEs('tada', 0.8); this.stamp(`${name}!`, this.seatCol(e.seat)); this.feed(`${esc(this.who(e.seat))} ${e.seat === me ? 'take' : 'takes'} the <b>${name}</b> (+2 points)`, 8); this.chipBump(e.seat); }
        else if (e.from >= 0) this.feed(`Nobody holds the ${name} now`, 6);
        return;
      }
      case 'turn':
        if (!fast) {
          this.clearPick();
          if (e.seat === me) { sfx.playEs('turn'); this.hint(e.first ? 'Your turn: roll the dice!' : 'Your turn!'); }
        }
        return;
      case 'build': if (!fast && e.seat === me) { sfx.playEs('turn', 0.6); this.hint('Builders\' round: build or buy a charter, or tap Done'); } return;
      case 'out':
        if (!fast) { sfx.playEs('poof'); this.feed(`${esc(this.seatName(e.seat))}'s pieces came off the island`, 7); }
        // (their pieces come off when the state is lined up)
        return;
      case 'cancel': case 'pass': case 'roadsDone': case 'over': return;
    }
  }
  event(e) {
    switch (e.k) {
      case 'go': return;
      case 'say': this.feed(`<b>${esc(e.name || 'Someone')}:</b> ${icon(SAY_ICONS[e.i] || 'chat')} ${esc(HX_SAYS[e.i] || '')}`, 7); sfx.playClick(); this.chipSay(e.seat, e.i); return;
      case 'left': this.feed(`${esc(e.name)} left. They have ${e.wait} s to come back.`, 8); return;
      case 'back': this.feed(`${esc(e.name)} is back`, 6); return;
      case 'took': this.feed(`${esc(e.name)} took a seat`, 6); return;
      case 'timeout': this.feed(`Time up: the game played a step for ${(e.seats || []).map(i => esc(this.seatName(i))).join(', ')}`, 6); return;
      case 'expired': if (e.from === this.me || e.to === this.me || e.to < 0) this.feed('A trade offer ran out of time', 6); return;
      case 'gone': this.feed(`${esc(e.name)} did not come back`, 7); return;
      case 'quit': this.feed(`${esc(e.name)} gave up`, 7); return;
    }
  }

  // ---------- the pieces ----------
  vertPos(v) { const V = this.B.verts[v]; return { x: V.x, z: V.y }; }
  edgePos(e) {
    const E = this.B.edges[e], a = this.B.verts[E.a], b = this.B.verts[E.b];
    return { x: (a.x + b.x) / 2, z: (a.y + b.y) / 2, yaw: -Math.atan2(b.y - a.y, b.x - a.x) };
  }
  hexPos(h) { const H = this.B.hexes[h]; return { x: H.x, z: H.y }; }
  // the piece on a corner as `show` says (made, swapped, or removed), with its drop / grow animation
  setVert(v, fast) {
    const o = this.show.vo[v], b = this.show.vb[v], have = this.vObj.get(v);
    if (have && have.userData.o === o && have.userData.b === b) return;
    const old = have;
    if (o < 0 || !b) { if (old) { this.vObj.delete(v); this.removeObj(old, fast); } return; }
    const obj = b === 2 ? makeTown(this.seatCol(o)) : makeVillage(this.seatCol(o));
    const p = this.vertPos(v);
    obj.position.set(p.x, HV.TOP, p.z);
    obj.rotation.y = ((v * 2654435761) % 1000) / 1000 * 0.6 - 0.3;
    obj.userData.o = o; obj.userData.b = b;
    this.scene.add(obj); this.vObj.set(v, obj);
    if (old) {
      // a village becoming a town: the village sinks, the town grows up out of it
      if (fast) this.removeObj(old, true);
      else { this.tw.add(0.3, (k) => old.scale.set(1 + k * 0.3, Math.max(0.01, 1 - k), 1 + k * 0.3), () => this.removeObj(old, true)); }
    }
    if (!fast) {
      if (b === 2) this.growIn(obj, 0.2);
      else this.dropIn(obj);
    }
  }
  setEdge(e, fast) {
    const o = this.show.er[e], have = this.eObj.get(e);
    if (have && have.userData.o === o) return;
    if (have) { this.eObj.delete(e); this.removeObj(have, fast); }
    if (o < 0) return;
    const obj = makeRoad(this.seatCol(o)), p = this.edgePos(e);
    obj.position.set(p.x, HV.TOP, p.z); obj.rotation.y = p.yaw;
    obj.userData.o = o;
    this.scene.add(obj); this.eObj.set(e, obj);
    if (!fast) this.slideIn(obj);
  }
  syncPieces(instant) {
    const S = this.show;
    for (let v = 0; v < S.vo.length; v++) this.setVert(v, instant);
    for (let e = 0; e < S.er.length; e++) this.setEdge(e, instant);
  }
  removeObj(obj, fast) {
    if (fast) { this.scene.remove(obj); return; }
    const s0 = obj.scale.x;
    this.tw.add(0.35, (k) => { obj.scale.setScalar(Math.max(0.001, s0 * (1 - k))); obj.position.y = HV.TOP + k * 0.3; }, () => this.scene.remove(obj));
  }
  // a building drops from the sky, squashes as it lands, kicks up a puff of dust
  dropIn(obj) {
    const y0 = obj.position.y, h = 1.05;
    obj.position.y = y0 + h; obj.scale.setScalar(0.7);
    sfx.playEs('hop', 0.5);
    this.tw.add(0.36, (k) => { obj.position.y = y0 + h * (1 - k * k); obj.scale.setScalar(0.7 + 0.3 * k); }, () => {
      obj.position.y = y0;
      sfx.playEs('pop', 0.9);
      this.dust(obj.position.x, obj.position.z, 1);
      this.tw.add(0.32, (k) => { const s = 1 - Math.sin(Math.PI * k) * 0.28 * (1 - k * 0.5); obj.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s)); }, () => obj.scale.setScalar(1));
    });
  }
  // a town grows up with a bounce and a shower of sparkles
  growIn(obj, delay = 0) {
    obj.scale.setScalar(0.001);
    this.tw.add(0.55, (k) => obj.scale.set(Math.max(0.001, back(k)), Math.max(0.001, back(k)), Math.max(0.001, back(k))), () => obj.scale.setScalar(1), delay);
    setTimeout(() => { if (!this.running) return; sfx.playEs('tada', 0.55); this.sparkle(obj.position.x, obj.position.z, '#ffd24a'); this.dust(obj.position.x, obj.position.z, 1.2); }, delay * 1000 + 120);
  }
  // a road rolls out from its middle along its length
  slideIn(obj) {
    obj.scale.set(0.001, 1, 1);
    obj.position.y = HV.TOP + 0.25;
    sfx.playEs('tick', 0.9);
    this.tw.add(0.4, (k) => { obj.scale.set(Math.max(0.001, back(k)), 1, 1); obj.position.y = HV.TOP + 0.25 * (1 - k); }, () => {
      obj.scale.setScalar(1); obj.position.y = HV.TOP;
      sfx.playEs('pop', 0.55);
      this.dust(obj.position.x, obj.position.z, 0.7);
    });
  }
  dust(x, z, size = 1) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.12, 0.2, 28), new THREE.MeshBasicMaterial({ color: 0xfff4dc, transparent: true, opacity: 0.8, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.set(x, HV.TOP + 0.02, z);
    this.scene.add(ring);
    const puffs = [], mat = new THREE.MeshBasicMaterial({ color: 0xf6e7c8, transparent: true, opacity: 0.85, depthWrite: false });
    for (let i = 0; i < 7; i++) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), mat);
      const a = i / 7 * Math.PI * 2 + Math.random() * 0.5;
      p.userData = { dx: Math.cos(a), dz: Math.sin(a) };
      p.position.set(x, HV.TOP + 0.05, z);
      this.scene.add(p); puffs.push(p);
    }
    this.tw.add(0.6, (k) => {
      ring.scale.setScalar(1 + k * 3.2 * size); ring.material.opacity = 0.8 * (1 - k);
      mat.opacity = 0.85 * (1 - k);
      for (const p of puffs) { p.position.x = x + p.userData.dx * k * 0.45 * size; p.position.z = z + p.userData.dz * k * 0.45 * size; p.position.y = HV.TOP + 0.05 + Math.sin(Math.PI * k) * 0.12; p.scale.setScalar(1 + k * 1.4); }
    }, () => { this.scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); for (const p of puffs) { this.scene.remove(p); p.geometry.dispose(); } mat.dispose(); });
  }
  sparkle(x, z, col) {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), transparent: true, opacity: 1, depthWrite: false });
    const bits = [];
    for (let i = 0; i < 12; i++) {
      const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.035, 0), mat);
      const a = i / 12 * Math.PI * 2;
      b.userData = { dx: Math.cos(a) * (0.5 + Math.random() * 0.4), dz: Math.sin(a) * (0.5 + Math.random() * 0.4), up: 0.9 + Math.random() * 0.6 };
      b.position.set(x, HV.TOP + 0.3, z);
      this.scene.add(b); bits.push(b);
    }
    this.tw.add(0.9, (k) => {
      mat.opacity = 1 - k;
      for (const b of bits) { b.position.set(x + b.userData.dx * k, HV.TOP + 0.3 + b.userData.up * Math.sin(Math.PI * k * 0.8), z + b.userData.dz * k); b.rotation.y += 0.2; }
    }, () => { for (const b of bits) { this.scene.remove(b); b.geometry.dispose(); } mat.dispose(); });
  }
  // the Bandit stands just behind the tile's number (so you can still read it); the tile goes dim under it
  banditSpot(h) { const p = this.hexPos(h); return { x: p.x + 0.05, z: p.z - 0.42 }; }
  placeBandit(h, fast, from = -1) {
    const tiles = this.world.tiles;
    for (const t of tiles) {
      const base = new THREE.Color(R.TERRAIN[this.B.hexes[t.userData.hex].t].col);
      t.userData.mat.color.copy(t.userData.hex === h ? base.multiplyScalar(0.55) : base);
    }
    const b = this.bandit, p = this.banditSpot(h);
    if (b.userData.at === h && !fast) return;
    b.userData.at = h;
    if (fast || from < 0 || b.userData.hopping) { b.position.set(p.x, HV.TOP, p.z); return; }
    // a big hop across the island
    const p0 = b.position.clone(), d = Math.hypot(p.x - p0.x, p.z - p0.z);
    b.userData.hopping = true;
    sfx.playEs('hop', 0.8);
    this.tw.add(0.7, (k) => {
      const kk = ease(k);
      b.position.set(p0.x + (p.x - p0.x) * kk, HV.TOP + Math.sin(Math.PI * k) * (0.8 + d * 0.15), p0.z + (p.z - p0.z) * kk);
      b.userData.body.rotation.y = k * Math.PI * 2;
    }, () => {
      b.userData.hopping = false;
      b.position.set(p.x, HV.TOP, p.z); b.userData.body.rotation.y = 0;
      sfx.playEs('boing', 0.6);
      this.dust(p.x, p.z, 0.8);
      const body = b.userData.body;
      this.tw.add(0.3, (k) => { const s = 1 - Math.sin(Math.PI * k) * 0.25; body.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s)); }, () => body.scale.setScalar(1));
    });
  }
  banditWake() {
    const body = this.bandit.userData.body;
    this.tw.add(0.6, (k) => { body.position.y = Math.sin(Math.PI * k) * 0.25; body.rotation.z = Math.sin(k * Math.PI * 4) * 0.2 * (1 - k); }, () => { body.position.y = 0; body.rotation.z = 0; });
  }
  // a tile lifts a little and glows in its resource's colour (it pays out)
  pulseHex(h) {
    const t = this.world.tiles[h];
    if (!t) return;
    const m = t.userData.mat, col = new THREE.Color(RES_COLORS[R.TERRAIN[this.B.hexes[h].t].r] || '#ffffff');
    m.emissive = col;
    this.tw.add(0.7, (k) => { m.emissiveIntensity = Math.sin(Math.PI * k) * 0.55; t.position.y = t.userData.y0 + Math.sin(Math.PI * k) * 0.08; }, () => { m.emissiveIntensity = 0; t.position.y = t.userData.y0; });
  }
  bounceNumber(sum) {
    this.B.hexes.forEach((H, h) => {
      if (H.num !== sum) return;
      const d = this.world.discs.get(h);
      if (!d) return;
      this.tw.add(0.5, (k) => { d.scale.setScalar(1 + Math.sin(Math.PI * k) * 0.35); d.position.y = HV.TOP + Math.sin(Math.PI * k) * 0.12; }, () => { d.scale.setScalar(1); d.position.y = HV.TOP; });
    });
  }
  // the dice: a wooden tray pops up over the island, the dice tumble onto it, then it all tucks away again
  rollDice(d) {
    const tray = this.tray, top = tray.position.y + 0.075 + DIE_SIZE * 1.25 / 2;
    clearTimeout(this.trayT);
    tray.visible = true;
    if (!this.trayUp) { tray.scale.setScalar(0.001); this.tw.add(0.3, (k) => tray.scale.setScalar(Math.max(0.001, back(k)))); }
    this.trayUp = true;
    const c = tray.position;
    const ends = [new THREE.Vector3(c.x - 0.3 + (Math.random() - 0.5) * 0.15, top, c.z + 0.1 + (Math.random() - 0.5) * 0.15), new THREE.Vector3(c.x + 0.3 + (Math.random() - 0.5) * 0.15, top, c.z - 0.12 + (Math.random() - 0.5) * 0.15)];
    const from = this.camera.position.clone().lerp(c, 0.55);
    this.dice.forEach((die, i) => {
      die.visible = true;
      const end = ends[i], q1 = dieQuat(d[i], Math.random() * Math.PI * 2);
      const start = from.clone().add(new THREE.Vector3((i - 0.5) * 0.6, 0.4, 0));
      const spin = new THREE.Vector3(Math.random() * 14 - 7, Math.random() * 10 - 5, Math.random() * 14 - 7);
      const q0 = die.quaternion.clone(), tmp = new THREE.Quaternion(), eu = new THREE.Euler();
      die.scale.setScalar(1.25);
      this.tw.add(0.95, (k) => {
        const kk = 1 - Math.pow(1 - k, 2);
        die.position.lerpVectors(start, end, kk);
        const b = Math.abs(Math.cos(k * Math.PI * 2.6)) * Math.pow(1 - k, 1.6) * 0.9;
        die.position.y = end.y + b + (1 - kk) * (start.y - end.y) * 0.3;
        eu.set(spin.x * (1 - k) * (1 - k), spin.y * (1 - k), spin.z * (1 - k) * (1 - k));
        tmp.setFromEuler(eu);
        die.quaternion.copy(q0).multiply(tmp);
        if (k > 0.62) die.quaternion.slerp(q1, (k - 0.62) / 0.38);
      }, () => { die.position.copy(end); die.quaternion.copy(q1); }, i * 0.05);
    });
    sfx.playEs('dice');
    this.trayT = setTimeout(() => this.hideTray(), 2300);
  }
  hideTray() {
    if (!this.running || !this.trayUp) return;
    this.trayUp = false;
    const parts = [this.tray, ...this.dice], s0 = parts.map(p => p.scale.x);
    this.tw.add(0.3, (k) => parts.forEach((p, i) => p.scale.setScalar(Math.max(0.001, s0[i] * (1 - ease(k))))), () => parts.forEach((p, i) => { p.visible = false; p.scale.setScalar(i ? 1.25 : 1); }));
  }

  // ---------- cards flying about (on the HUD layer) ----------
  toScreen(x, y, z) {
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.vw, y: (-p.y * 0.5 + 0.5) * this.vh };
  }
  hexScreen(h) { const p = this.hexPos(h); return this.toScreen(p.x, HV.TOP + 0.15, p.z); }
  elCenter(el) { if (!el) return null; const r = el.getBoundingClientRect(); return r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; }
  // where a seat's cards are: your own hand's slot, or their chip
  seatScreen(seat, r = null) {
    if (seat === this.me) {
      const el = r && r !== '?' ? this.root.querySelector(`.hx-card[data-r="${r}"]`) : this.root.querySelector('.hx-hand');
      const p = this.elCenter(el);
      if (p) return p;
    }
    return this.elCenter(this.root.querySelector(`.hx-chip[data-seat="${seat}"]`)) || { x: this.vw / 2, y: 40 };
  }
  bankScreen(r) { return this.elCenter(this.root.querySelector(r ? `.hx-bank [data-b="${r}"]` : '.hx-bank')) || { x: this.vw - 60, y: 90 }; }
  // one resource card (or a hidden one) flying from a point to a seat, in an arc, landing with a bump
  flyCard(from, seat, r, delay, done, dur = 0.62) {
    const el = document.createElement('div');
    el.className = `hx-fly${r && r !== '?' ? '' : ' back'}`;
    if (r && r !== '?') { el.style.setProperty('--c', RES_COLORS[r]); el.innerHTML = icon(RES_ICONS[r]); } else el.innerHTML = icon('hexes');
    el.style.opacity = '0';
    this.el.fx.appendChild(el);
    const tw = this.tw.add(dur, (k) => {
      const to = this.seatScreen(seat, r);
      const kk = ease(k), lift = Math.sin(Math.PI * k) * 70;
      const x = from.x + (to.x - from.x) * kk, y = from.y + (to.y - from.y) * kk - lift;
      const s = 0.7 + Math.sin(Math.PI * k) * 0.55 - (k > 0.85 ? (k - 0.85) * 2 : 0);
      el.style.opacity = String(Math.min(1, k * 6));
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${s}) rotate(${(1 - k) * -25}deg)`;
    }, () => {
      el.remove();
      this.slotBump(seat, r);
      if (done) done();
      this.renderHand(); this.renderChips();
    }, delay);
    tw.fly = true;
    this.coinT = 0;
  }
  flyRes(from, seat, r, n, delay, done) {
    for (let i = 0; i < n; i++) this.flyCard(from, seat, r, delay + i * 0.09, i === n - 1 ? () => { sfx.playEs('coin', 0.45); if (done) done(); } : null);
  }
  // cards going back to the bank (spent, handed back after a 7, traded in)
  flyOut(seat, bundle) {
    let k = 0;
    for (const r of RES) for (let i = 0; i < Math.min(5, (bundle[r] | 0)); i++) {
      const from = this.seatScreen(seat, r), to = this.bankScreen(r);
      const el = document.createElement('div');
      el.className = 'hx-fly'; el.style.setProperty('--c', RES_COLORS[r]); el.innerHTML = icon(RES_ICONS[r]); el.style.opacity = '0';
      this.el.fx.appendChild(el);
      this.tw.add(0.5, (q) => {
        const kk = ease(q), x = from.x + (to.x - from.x) * kk, y = from.y + (to.y - from.y) * kk - Math.sin(Math.PI * q) * 40;
        el.style.opacity = String(Math.min(1, q * 6) * (1 - Math.max(0, q - 0.8) * 4));
        el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${0.85 - q * 0.3})`;
      }, () => el.remove(), 0.06 * k++);
    }
  }
  // a charter: its back flies from the deck to the buyer; yours turns over to show what it is
  flyCharter(seat, card, done) {
    const from = this.elCenter(this.root.querySelector('.hx-deck')) || { x: this.vw - 60, y: 120 };
    const el = document.createElement('div');
    el.className = 'hx-fly charter';
    el.innerHTML = `<i class="b">${icon('scroll')}</i>`;
    this.el.fx.appendChild(el);
    const mine = seat === this.me && card;
    const tw = this.tw.add(0.75, (k) => {
      const to = mine ? { x: this.vw / 2, y: this.vh * 0.45 } : this.seatScreen(seat);
      const kk = ease(k), x = from.x + (to.x - from.x) * kk, y = from.y + (to.y - from.y) * kk - Math.sin(Math.PI * k) * 60;
      el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${mine ? 0.8 + k * 0.7 : 0.8}) rotate(${(1 - k) * 30}deg)`;
    }, () => {
      el.remove();
      if (mine) this.showCard(card, seat, false);
      else this.chipBump(seat);
      if (done) done();
      this.renderHand(); this.renderChips();
    });
    tw.fly = true;
  }
  slotBump(seat, r) {
    const el = seat === this.me ? this.root.querySelector(r && r !== '?' ? `.hx-card[data-r="${r}"]` : '.hx-hand') : this.root.querySelector(`.hx-chip[data-seat="${seat}"]`);
    if (!el) return;
    el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
  }
  chipBump(seat) { this.slotBump(seat === this.me ? -99 : seat, null); const c = this.root.querySelector(`.hx-chip[data-seat="${seat}"]`); if (c) { c.classList.remove('bump'); void c.offsetWidth; c.classList.add('bump'); } }

  // ---------- choosing a spot on the island ----------
  // kind: 'v' (a corner), 'e' (a side), 'h' (a tile); what: the piece to preview ('village' | 'town' | 'road' | 'bandit')
  setPick(kind, list, what, send) {
    this.clearPick(true);
    if (!list.length) return;
    this.pick = { kind, list, what, send, key: `${kind}:${what}:${list.join(',')}` };
    this.sel = -1;
    const col = this.seatCol(this.me);
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(col), transparent: true, opacity: 0.7, depthWrite: false });
    const glow = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false });
    this.markMats = [mat, glow];
    if (kind === 'v') {
      const ring = new THREE.TorusGeometry(0.13, 0.028, 8, 24), dot = new THREE.CircleGeometry(0.1, 20);
      for (const v of list) {
        const p = this.vertPos(v), g = new THREE.Group();
        const r1 = new THREE.Mesh(ring, mat); r1.rotation.x = -Math.PI / 2;
        const d1 = new THREE.Mesh(dot, glow); d1.rotation.x = -Math.PI / 2; d1.position.y = 0.005;
        g.add(r1, d1); g.position.set(p.x, HV.TOP + 0.03, p.z); g.userData.i = v;
        this.markers.add(g);
      }
    } else if (kind === 'e') {
      const bar = new THREE.BoxGeometry(0.58, 0.035, 0.09);
      for (const e of list) {
        const p = this.edgePos(e), m = new THREE.Mesh(bar, mat);
        m.position.set(p.x, HV.TOP + 0.03, p.z); m.rotation.y = p.yaw; m.userData.i = e;
        this.markers.add(m);
      }
    } else {
      const ring = new THREE.TorusGeometry(0.62, 0.04, 8, 6);
      for (const h of list) {
        const p = this.hexPos(h), m = new THREE.Mesh(ring, mat);
        m.rotation.x = -Math.PI / 2; m.rotation.z = Math.PI / 6;
        m.position.set(p.x, HV.TOP + 0.06, p.z); m.userData.i = h;
        this.markers.add(m);
      }
    }
    this.markGeo = [...new Set(this.markers.children.flatMap(c => (c.isMesh ? [c.geometry] : c.children.map(k => k.geometry))))];
  }
  clearPick(keepPanel = false) {
    this.pick = null; this.sel = -1;
    for (const c of [...this.markers.children]) this.markers.remove(c);
    for (const g of this.markGeo || []) g.dispose();
    for (const m of this.markMats || []) m.dispose();
    this.markGeo = []; this.markMats = [];
    this.setGhost(-1);
    if (!keepPanel) this.renderPrompt();
  }
  // the pick the state asks for right now (setup, the Bandit, free roads), or the one you chose (build buttons)
  autoPick() {
    const v = this.v, me = this.me;
    if (!this.myStep() || this.busy()) return null;
    if (v.phase === 'setup') {
      const S = v.setup;
      if (S.need === 'village') return { kind: 'v', what: 'village', list: R.legalVillages(v, me, true), send: (i) => this.act({ k: 'place', v: i }) };
      return { kind: 'e', what: 'road', list: R.legalRoads(v, me, S.last), send: (i) => this.act({ k: 'road', e: i }) };
    }
    if (v.step === 'bandit' && v.turn === me) return { kind: 'h', what: 'bandit', list: this.B.hexes.map((h, i) => i).filter(i => i !== v.bandit), send: (i) => this.act({ k: 'bandit', h: i }) };
    if (v.step === 'roads' && v.turn === me) return { kind: 'e', what: 'road', list: R.legalRoads(v, me), send: (i) => this.act({ k: 'build', what: 'road', e: i }) };
    return null;
  }
  buildPick(what) {
    const v = this.v, me = this.me;
    if (what === 'road') return { kind: 'e', what, list: R.legalRoads(v, me), send: (i) => this.act({ k: 'build', what: 'road', e: i }) };
    if (what === 'village') return { kind: 'v', what, list: R.legalVillages(v, me), send: (i) => this.act({ k: 'build', what: 'village', v: i }) };
    return { kind: 'v', what: 'town', list: R.legalTowns(v, me), send: (i) => this.act({ k: 'build', what: 'town', v: i }) };
  }
  // keep the pick in line with the state: the automatic ones come and go by themselves; a build pick stays while it can
  checkPick() {
    const auto = this.autoPick();
    if (auto) {
      const key = `${auto.kind}:${auto.what}:${auto.list.join(',')}`;
      if (!this.pick || this.pick.key !== key) this.setPick(auto.kind, auto.list, auto.what, auto.send);
      return;
    }
    if (!this.pick) return;
    if (this.pick.manual && this.canBuildNow()) {
      const P = this.buildPick(this.pick.what);
      if (P.list.length && this.afford(this.pick.what)) {
        const key = `${P.kind}:${P.what}:${P.list.join(',')}`;
        if (key !== this.pick.key) { this.setPick(P.kind, P.list, P.what, P.send); this.pick.manual = true; }
        return;
      }
    }
    this.clearPick();
  }
  canBuildNow() {
    const v = this.v;
    if (!this.playing() || v.phase !== 'play') return false;
    if (v.step === 'build') return this.cur()[0] === this.me;
    return v.turn === this.me && v.step === 'main';
  }
  afford(what) { return R.hasRes(this.hand(), COST[what]); }
  toggleBuild(what) {
    if (this.pick && this.pick.manual && this.pick.what === what) { this.clearPick(); sfx.playClick(); return; }
    if (!this.canBuildNow() || this.busy()) return;
    if (!this.afford(what)) { this.hint(`A ${R.BUILD_NAMES[what].toLowerCase()} costs ${this.costText(COST[what])}`); sfx.playEs('no', 0.6); return; }
    const P = this.buildPick(what);
    if (!P.list.length) { this.hint(what === 'town' ? 'You have no village to turn into a town' : what === 'road' ? 'There is nowhere you can build a road' : 'There is no free corner on your roads (two sides from any building)'); sfx.playEs('no', 0.6); return; }
    this.closePanel();
    this.setPick(P.kind, P.list, P.what, P.send);
    this.pick.manual = true;
    sfx.playClick();
    this.hint(this.touch ? 'Tap a glowing spot, then tap it again to build' : 'Click a glowing spot to build');
    this.renderPrompt();
  }
  // the nearest spot of the pick to a point on the island (or -1)
  nearest(p) {
    const P = this.pick;
    if (!P || !p) return -1;
    let best = -1, bd = PICK_R[P.kind];
    for (const i of P.list) {
      const q = P.kind === 'v' ? this.vertPos(i) : P.kind === 'e' ? this.edgePos(i) : this.hexPos(i);
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }
  setGhost(i) {
    if (this.ghost) { this.scene.remove(this.ghost); this.ghost.userData.ghostMat.dispose(); this.ghost = null; }
    this.ghostAt = i;
    const P = this.pick;
    if (!P || i < 0) return;
    const col = this.seatCol(this.me);
    const base = P.what === 'road' ? makeRoad(col) : P.what === 'town' ? makeTown(col) : P.what === 'bandit' ? makeBandit() : makeVillage(col);
    const g = ghostOf(base, P.what === 'bandit' ? '#3a3550' : col);
    const p = P.kind === 'v' ? this.vertPos(i) : P.kind === 'e' ? this.edgePos(i) : this.banditSpot(i);
    g.position.set(p.x, HV.TOP + 0.04, p.z);
    if (P.kind === 'e') g.rotation.y = p.yaw;
    this.scene.add(g);
    this.ghost = g;
  }
  commit(i) {
    const P = this.pick;
    if (!P || !P.list.includes(i) || this.busy()) return;
    const send = P.send;
    this.clearPick();
    send(i);
  }
  tapPick(p) {
    const i = this.nearest(p);
    if (i < 0) return false;
    if (!this.touch || i === this.sel) { this.commit(i); return true; }
    this.sel = i; this.setGhost(i); sfx.playEs('tick', 0.7);
    this.renderPrompt();
    return true;
  }

  // ---------- the camera ----------
  camDefault() { const s = this.world.span, big = this.B.big; return { x: 0, y: HV.TOP, z: s * (big ? 0.14 : 0.1), yaw: 0, pitch: big ? 1.06 : 1.0, dist: s * 2.7 * this.fit * (big ? 1.1 : 1) }; }
  placeCamera() {
    const c = this.cam, s = this.world.span;
    c.pitch = clamp(c.pitch, PITCH_MIN, PITCH_MAX);
    c.dist = clamp(c.dist, DIST_MIN, DIST_MAX);
    c.x = clamp(c.x, -s, s); c.z = clamp(c.z, -s, s);
    const h = Math.cos(c.pitch) * c.dist;
    this.camera.position.set(c.x + Math.sin(c.yaw) * h, c.y + Math.sin(c.pitch) * c.dist, c.z + Math.cos(c.yaw) * h);
    this.camera.lookAt(c.x, c.y, c.z);
  }
  resetView() { this.goal = this.camDefault(); this.touchedAt = -99; this.drift = null; }
  topView() { this.goal = { ...this.camDefault(), pitch: PITCH_MAX, z: 0, dist: this.world.span * 2.45 * this.fit }; }
  // a gentle drift towards where something happens (unless you moved the camera yourself lately)
  focusAt(x, z) {
    if (this.t - this.touchedAt < 8 || this.goal) return;
    this.drift = { x: x * 0.1, z: this.world.span * (this.B.big ? 0.14 : 0.1) + z * 0.1 };
  }

  // ---------- intents ----------
  act(a) { if (this.paused) return; this.transport.send({ t: 'hxAct', a }); sfx.playClick(); }
  say(i) { if (!HX_SAYS[i]) return; this.transport.send({ t: 'hxSay', i }); this.toggleSays(false); }
  quit() { if (this.playing()) this.transport.send({ t: 'hxQuit' }); }
  canResign() { return this.playing(); }

  // ---------- the HUD ----------
  buildHud() {
    const btn = (act, ic, label) => `<button class="hx-cbtn" data-act="${act}" title="${esc(label)}">${icon(ic)}<span>${esc(label)}</span></button>`;
    this.root.innerHTML = `
      <div class="hx-chips"></div>
      <div class="hx-top"><b class="hx-turn"></b><small class="hx-time"></small></div>
      <div class="hx-corner">${btn('says', 'bell', 'Quick messages')}${btn('chat', 'chat', 'Chat')}${btn('costs', 'help', 'Building costs')}${btn('top', 'topview', 'Top view')}${btn('reset', 'recenter', 'Reset view')}${btn('menu', 'pause', 'Menu')}</div>
      <div class="hx-bank"></div>
      <div class="hx-says hidden">${HX_SAYS.map((t, i) => `<button data-say="${i}">${icon(SAY_ICONS[i])}<span>${esc(t)}</span></button>`).join('')}</div>
      <div class="hx-offers"></div>
      <div class="hx-bottom"><div class="hx-prompt"></div><div class="hx-hand"></div><div class="hx-actions"></div></div>
      <div class="hx-panel hidden"></div>
      <div class="hx-show hidden"></div>
      <div class="hx-sum"></div>
      <div class="hx-feed"></div>
      <div class="hx-hint"></div>
      <div class="hx-stamp"></div>
      <div class="hx-big"></div>
      <div class="hx-fx"></div>`;
    const q = (s) => this.root.querySelector(s);
    this.el = {
      chips: q('.hx-chips'), turn: q('.hx-turn'), time: q('.hx-time'), bank: q('.hx-bank'), says: q('.hx-says'), offers: q('.hx-offers'),
      prompt: q('.hx-prompt'), hand: q('.hx-hand'), actions: q('.hx-actions'), panel: q('.hx-panel'), show: q('.hx-show'), sum: q('.hx-sum'),
      feed: q('.hx-feed'), hint: q('.hx-hint'), stamp: q('.hx-stamp'), big: q('.hx-big'), fx: q('.hx-fx'),
    };
    this.hudClick = (e) => {
      const b = e.target.closest('button');
      if (!b || this.paused || b.disabled) return;
      e.stopPropagation();
      const d = b.dataset;
      if (d.say != null) { this.say(Number(d.say)); return; }
      this.hudAct(d.act, d);
    };
    this.root.addEventListener('click', this.hudClick);
    // a button being pressed is never swapped for a new one under the finger: the HUD waits until the press is over
    this.hudHold = (e) => { if (e.target.closest('.hx-bottom, .hx-offers, .hx-panel')) this.held = performance.now(); };
    this.hudFree = () => { if (!this.held) return; setTimeout(() => { this.held = 0; this.renderHud(); }, 0); };
    this.root.addEventListener('pointerdown', this.hudHold);
    window.addEventListener('pointerup', this.hudFree);
    window.addEventListener('pointercancel', this.hudFree);
  }
  hudAct(act, d = {}) {
    const v = this.v;
    const num = (k) => Number(d[k]);
    switch (act) {
      case 'says': this.toggleSays(); return;
      case 'chat': this.openChat(); return;
      case 'menu': if (this.onPause) this.onPause(); return;
      case 'top': this.topView(); sfx.playClick(); return;
      case 'reset': this.resetView(); sfx.playClick(); return;
      case 'costs': this.openPanel(this.panel && this.panel.kind === 'costs' ? null : { kind: 'costs' }); sfx.playClick(); return;
      case 'roll': this.act({ k: 'roll' }); return;
      case 'end': this.clearPick(); this.act({ k: 'end' }); return;
      case 'pass': this.clearPick(); this.act({ k: 'pass' }); return;
      case 'skip': this.clearPick(); this.act({ k: 'skip' }); return;
      case 'build': this.toggleBuild(d.what); return;
      case 'here': if (this.sel >= 0) this.commit(this.sel); return;
      case 'unpick': this.clearPick(); sfx.playClick(); return;
      case 'charter': this.act({ k: 'charter' }); return;
      case 'steal': this.act({ k: 'steal', from: num('seat') }); return;
      case 'card': this.playCard(d.card); return;
      case 'trade': this.openTrade(); return;
      case 'close': this.closePanel(); sfx.playClick(); return;
      // offers
      case 'accept': this.act({ k: 'accept', id: num('id') }); return;
      case 'reject': this.act({ k: 'reject', id: num('id') }); return;
      case 'cancel': this.act({ k: 'cancel', id: num('id') }); return;
      case 'confirm': this.act({ k: 'confirm', id: num('id'), with: num('with') }); return;
      // the panels' steppers
      case 'step': {
        const P = this.panel; if (!P) return;
        const side = P[d.side], r = d.r, max = this.stepMax(P, d.side, r);
        side[r] = clamp((side[r] | 0) + num('n'), 0, max);
        if (P.kind === 'trade' && d.side === 'give' && side[r]) P.get[r] = 0;
        if (P.kind === 'trade' && d.side === 'get' && side[r]) P.give[r] = 0;
        sfx.playEs('tick', 0.6);
        this.renderPanel(true);
        return;
      }
      case 'tto': this.panel.to = num('to'); sfx.playEs('tick', 0.6); this.renderPanel(true); return;
      case 'bgive': this.panel.bg = d.r; if (this.panel.bt === d.r) this.panel.bt = null; sfx.playEs('tick', 0.6); this.renderPanel(true); return;
      case 'bget': this.panel.bt = d.r; if (this.panel.bg === d.r) this.panel.bg = null; sfx.playEs('tick', 0.6); this.renderPanel(true); return;
      case 'send': {
        const P = this.panel; if (!P) return;
        if (P.kind === 'trade') { this.act({ k: 'offer', to: P.to, give: { ...P.give }, get: { ...P.get } }); P.give = zero(); P.get = zero(); this.closePanel(); }
        else if (P.kind === 'bank') { if (P.bg && P.bt) { this.act({ k: 'bank', give: P.bg, get: P.bt }); } }
        else if (P.kind === 'discard') this.act({ k: 'discard', give: { ...P.give } });
        else if (P.kind === 'windfall') { const rs = RES.flatMap(r => Array(P.give[r] | 0).fill(r)); if (rs.length === 2) { this.act({ k: 'play', card: 'windfall', r: rs[0], r2: rs[1] }); this.closePanel(); } }
        else if (P.kind === 'market') { if (d.r) { this.act({ k: 'play', card: 'market', r: d.r }); this.closePanel(); } }
        return;
      }
      case 'tab': this.openPanel({ ...this.newTrade(), kind: d.tab }); sfx.playClick(); return;
    }
  }
  stepMax(P, side, r) {
    const h = this.hand(), v = this.v;
    if (P.kind === 'discard') return h[r] | 0;
    if (P.kind === 'windfall') return Math.min(2 - (count(P.give) - (P.give[r] | 0)), v.bank[r] | 0);
    if (side === 'give') return h[r] | 0;
    return 19;
  }
  playCard(k) {
    const v = this.v, me = this.me;
    if (!this.playing()) return;
    if (k === 'monument') { this.hint('A Monument is a secret point: it counts by itself'); return; }
    if (!R.canPlay(v, me, k)) {
      this.hint(v.played ? 'One charter a turn' : v.turn !== me ? 'Charters are played on your own turn' : (v.p[me].dev || []).every(d => d.k !== k || d.at === v.turns) ? 'Not on the turn you bought it' : 'Not now');
      sfx.playEs('no', 0.6);
      return;
    }
    if (k === 'windfall') { this.openPanel({ kind: 'windfall', give: zero() }); return; }
    if (k === 'market') { this.openPanel({ kind: 'market' }); return; }
    this.act({ k: 'play', card: k });
  }
  newTrade() { return { kind: 'trade', give: zero(), get: zero(), to: this.v.turn === this.me ? -1 : this.v.turn, bg: null, bt: null }; }
  openTrade() {
    if (!this.playing() || this.v.phase !== 'play' || this.v.step !== 'main') { this.hint('Trading is after the dice, on someone\'s turn'); return; }
    if (this.panel && (this.panel.kind === 'trade' || this.panel.kind === 'bank')) { this.closePanel(); return; }
    this.clearPick();
    this.openPanel(this.newTrade());
    sfx.playClick();
  }
  panelOk(P) {
    const v = this.v, me = this.me;
    if (P.kind === 'costs') return true;
    if (!this.playing()) return false;
    if (P.kind === 'trade') return v.phase === 'play' && v.step === 'main';
    if (P.kind === 'bank') return v.phase === 'play' && v.step === 'main' && v.turn === me;
    if (P.kind === 'discard') return v.step === 'discard' && (v.owe[me] | 0) > 0;
    if (P.kind === 'windfall' || P.kind === 'market') return R.canPlay(v, me, P.kind);
    return false;
  }
  openPanel(p) { this.panel = p; this.renderPanel(true); }
  closePanel() { this.panel = null; this.el.panel.classList.add('hidden'); this.el.panel.innerHTML = ''; this.panelHtml = ''; }
  toggleSays(on = this.el.says.classList.contains('hidden')) { this.el.says.classList.toggle('hidden', !on); }

  renderHud() {
    if (!this.el) return;
    // a discard you owe opens its picker by itself
    const v = this.v;
    if (this.playing() && v.step === 'discard' && (v.owe[this.me] | 0) > 0 && !this.busy() && (!this.panel || this.panel.kind !== 'discard')) this.openPanel({ kind: 'discard', give: zero() });
    this.renderChips();
    this.renderTop();
    this.renderBank();
    this.renderHand();
    this.renderPrompt();
    this.renderOffers();
    this.renderPanel();
  }
  // ---- the players ----
  renderChips() {
    const v = this.v, s = this.st, cur = this.cur();
    const html = s.seats.map((seat, i) => {
      const p = v.p[i];
      const on = s.ph === 'play' && !v.result && cur.includes(i);
      const n = Math.max(0, p.nres - (this.pend.n[i] || 0)), nd = Math.max(0, p.ndev - (this.pend.dev[i] || 0));
      const pts = p.vpAll != null ? p.vpAll : p.vp;
      const tags = `${seat.bot ? '<small>bot</small>' : ''}${i === s.me ? '<small>you</small>' : ''}${seat.gone ? icon('warn') : ''}`;
      const awards = `${v.road === i ? `<em class="aw" title="Great Road">${icon('road')}</em>` : ''}${v.army === i ? `<em class="aw" title="Ranger Corps">${icon('shield')}</em>` : ''}`;
      return `<div class="hx-chip${on ? ' on' : ''}${p.out ? ' out' : ''}${seat.gone ? ' gone' : ''}${n > HX.hand ? ' heavy' : ''}" data-seat="${i}" style="--c:${seat.col}">
        <span class="nm"><b>${esc(seat.name)}</b>${tags}</span><span class="pts">${icon('star')}${p.out ? 'Out' : pts}</span>
        <span class="st"><i title="Resource cards">${icon('list')}${n}</i><i title="Charters">${icon('scroll')}${nd}</i><i title="Rangers played">${icon('shield')}${p.kn}</i><i title="Longest road">${icon('road')}${v.rlen[i] | 0}</i>${awards}</span></div>`;
    }).join('');
    if (html !== this.chipsHtml) { this.chipsHtml = html; this.el.chips.innerHTML = html; }
  }
  renderTop() {
    const v = this.v, s = this.st;
    let t;
    if (s.ph === 'wait') t = 'Getting ready…';
    else if (v.result) t = v.result.winner === s.me ? 'You win!' : `${esc(this.seatName(v.result.winner))} wins!`;
    else if (v.phase === 'setup') { const c = this.cur()[0]; t = c === s.me ? 'Your turn to settle' : `${esc(this.seatName(c))} is settling`; }
    else if (v.step === 'build') { const c = this.cur()[0]; t = c === s.me ? 'Your builders\' round' : `${esc(this.seatName(c))}'s builders' round`; }
    else if (v.step === 'discard') t = 'A 7: handing back cards';
    else t = v.turn === s.me ? 'Your turn' : `${esc(this.seatName(v.turn))}'s turn`;
    if (s.ph === 'play' && !v.result) t = `<i class="dot" style="--c:${this.seatCol(v.phase === 'setup' || v.step === 'build' ? this.cur()[0] : v.turn)}"></i>${t}`;
    if (t !== this.topHtml) { this.topHtml = t; this.el.turn.innerHTML = t; }
    this.renderTimes();
  }
  renderTimes() {
    const s = this.st, since = performance.now() - this.tAt, bits = [];
    if (s.tt >= 0 && s.ts && s.ts.length) {
      const left = Math.max(0, Math.ceil((s.tt - since) / 1000));
      bits.push(`${icon('clock')} ${s.ts.includes(s.me) ? 'You have' : `${esc(s.ts.map(i => this.seatName(i)).join(', '))} ${s.ts.length > 1 ? 'have' : 'has'}`} ${left} s`);
    }
    const html = bits.join(' · ');
    if (html !== this.timeHtml) { this.timeHtml = html; this.el.time.innerHTML = html; }
    for (const el of this.root.querySelectorAll('[data-oleft]')) {
      const o = (s.ol || []).find(x => x[0] === Number(el.dataset.oleft));
      el.textContent = o ? `${Math.max(0, Math.ceil((o[1] - since) / 1000))} s` : '';
    }
  }
  renderBank() {
    const v = this.v;
    const html = `${RES.map(r => `<i data-b="${r}" style="--c:${RES_COLORS[r]}" class="${v.bank[r] <= 3 ? 'low' : ''}" title="${RES_NAMES[r]} in the bank">${icon(RES_ICONS[r])}<b>${v.bank[r]}</b></i>`).join('')}<i class="hx-deck" title="Charters left">${icon('scroll')}<b>${v.deckN}</b></i>`;
    if (html !== this.bankHtml) { this.bankHtml = html; this.el.bank.innerHTML = html; }
  }
  // ---- your hand: the five resources and your charters ----
  renderHand() {
    const v = this.v, me = this.me;
    if (me < 0 || !v.p[me] || v.p[me].out) { if (this.handHtml !== '') { this.handHtml = ''; this.el.hand.innerHTML = ''; } return; }
    const h = this.hand(), P = this.pend.res;
    const res = RES.map(r => {
      const n = Math.max(0, (h[r] | 0) - (P[r] | 0));
      return `<div class="hx-card${n ? '' : ' none'}" data-r="${r}" style="--c:${RES_COLORS[r]}">${icon(RES_ICONS[r])}<b>${n}</b><small>${RES_NAMES[r]}</small></div>`;
    }).join('');
    // charters: one button per kind (with a count), new ones (bought this turn) can't be played yet
    const dev = (v.p[me].dev || []).slice(0, Math.max(0, (v.p[me].dev || []).length - (this.pend.dev[me] || 0)));
    const kinds = R.CARD_KINDS.filter(k => dev.some(d => d.k === k));
    const cards = kinds.map(k => {
      const n = dev.filter(d => d.k === k).length, ok = k !== 'monument' && R.canPlay(v, me, k) && !this.busy();
      return `<button class="hx-dev${ok ? ' ok' : ''}${k === 'monument' ? ' mon' : ''}" data-act="card" data-card="${k}" title="${esc(CARDS[k].text)}">${icon(CARD_ICONS[k])}<b>${esc(CARDS[k].name)}</b>${n > 1 ? `<em>${n}</em>` : ''}</button>`;
    }).join('');
    const html = `<div class="hx-res">${res}</div>${cards ? `<div class="hx-devs">${cards}</div>` : ''}`;
    if (html !== this.handHtml) { this.handHtml = html; this.el.hand.innerHTML = html; }
  }
  costText(c) { return RES.filter(r => c[r]).map(r => `${c[r]} ${RES_NAMES[r]}`).join(', '); }
  costHtml(c) { return `<span class="hx-cost">${RES.filter(r => c[r]).map(r => `<i style="--c:${RES_COLORS[r]}">${icon(RES_ICONS[r])}${c[r] > 1 ? `<b>${c[r]}</b>` : ''}</i>`).join('')}</span>`; }
  bundleText(b) { return RES.filter(r => b[r]).map(r => `${b[r]} ${RES_NAMES[r]}`).join(' + ') || 'nothing'; }
  bundleHtml(b) { return `<span class="hx-bun">${RES.filter(r => b[r]).map(r => `<i style="--c:${RES_COLORS[r]}">${icon(RES_ICONS[r])}<b>${b[r]}</b></i>`).join('')}</span>`; }
  // ---- what you are asked to do now, and the big buttons ----
  renderPrompt() {
    if (this.held && performance.now() - this.held < 1500) return;
    const v = this.v, s = this.st, me = this.me, busy = this.busy();
    let prompt = '', acts = '';
    const big = (act, ic, label, cls = '', dis = false, extra = '') => `<button class="hx-btn ${cls}" data-act="${act}"${extra}${dis ? ' disabled' : ''}>${icon(ic)}<span>${label}</span></button>`;
    const P = this.pick, cur = this.cur();
    const tapWord = this.touch ? 'Tap' : 'Click';
    if (s.ph === 'play' && !v.result && !busy) {
      const mine = this.myStep();
      if (v.phase === 'setup') {
        const c = cur[0], S = v.setup, second = S.i >= v.n;
        if (mine) prompt = S.need === 'village'
          ? `<b>Place your ${second ? 'second' : 'first'} village</b><small>${tapWord} a glowing corner. ${second ? 'It brings one card from each tile around it.' : 'Pick a corner with good numbers next to it (more dots, more often).'}</small>`
          : `<b>Now a road next to it</b><small>${tapWord} one of the glowing sides.</small>`;
        else prompt = `<small>${esc(this.seatName(c))} is placing a ${S.need}…</small>`;
      } else if (v.step === 'discard') {
        if (mine) prompt = `<b>A 7! Hand back ${v.owe[me]} cards</b><small>You hold more than ${HX.hand}: pick which to give back.</small>`;
        else prompt = `<small>Waiting for ${cur.map(i => esc(this.seatName(i))).join(', ')} to hand back cards…</small>`;
      } else if (v.step === 'bandit') {
        prompt = v.turn === me ? `<b>Move the Bandit</b><small>${tapWord} a tile: it stops paying out, and you may take a card from someone next to it.</small>` : `<small>${esc(this.seatName(v.turn))} is moving the Bandit…</small>`;
      } else if (v.step === 'steal') {
        if (v.turn === me) {
          prompt = '<b>Take a card from…</b>';
          acts = v.victims.map(i => big('steal', 'hand', `${esc(this.seatName(i))} <small>${v.p[i].nres} cards</small>`, 'pick', false, ` data-seat="${i}" style="--c:${this.seatCol(i)}"`)).join('');
        } else prompt = `<small>${esc(this.seatName(v.turn))} is taking a card…</small>`;
      } else if (v.step === 'roads') {
        if (v.turn === me) { prompt = `<b>Roadworks: ${v.free} free road${v.free > 1 ? 's' : ''}</b><small>${tapWord} where to build.</small>`; acts = big('skip', 'next', 'Skip the rest'); }
        else prompt = `<small>${esc(this.seatName(v.turn))} is building free roads…</small>`;
      } else if (v.step === 'build') {
        if (mine) { prompt = '<b>Builders\' round</b><small>You may build or buy a charter (no trading, no cards played).</small>'; acts = this.buildBtns(big) + big('pass', 'next', 'Done', 'go'); }
        else prompt = `<small>${esc(this.seatName(cur[0]))} may build…</small>`;
      } else if (v.turn === me && v.step === 'roll') {
        prompt = '<b>Your turn</b><small>Roll the dice (or play a charter first).</small>';
        acts = big('roll', 'dice', 'Roll', 'go big');
      } else if (v.turn === me && v.step === 'main') {
        acts = this.buildBtns(big) + big('trade', 'swap', 'Trade') + big('end', 'next', 'End turn', 'go');
      } else if (v.step === 'main' && this.playing()) {
        prompt = `<small>${esc(this.seatName(v.turn))} is building and trading</small>`;
        acts = big('trade', 'swap', `Offer ${esc(this.seatName(v.turn))} a trade`);
      } else prompt = `<small>${esc(this.seatName(v.turn))} is rolling…</small>`;
      // choosing a spot
      if (P && P.manual) {
        prompt = `<b>Build a ${P.what}</b><small>${this.costHtml(COST[P.what])} ${tapWord} a glowing spot.</small>`;
        acts = (this.touch && this.sel >= 0 ? big('here', 'hammer', 'Build here', 'go') : '') + big('unpick', 'prev', 'Cancel');
      } else if (P && this.touch && this.sel >= 0) acts = big('here', P.what === 'bandit' ? 'bandit' : 'hammer', P.what === 'bandit' ? 'Move here' : 'Place here', 'go') + acts;
    } else if (s.ph === 'wait') prompt = '<small>The island is rising…</small>';
    if (this.me < 0 && s.ph === 'play' && !v.result) prompt = `<small>You are watching. ${prompt.replace(/<\/?[^>]+>/g, ' ')}</small>`;
    const html = `${prompt ? `<div class="hx-ask">${prompt}</div>` : ''}`;
    if (html !== this.promptHtml) { this.promptHtml = html; this.el.prompt.innerHTML = html; }
    if (acts !== this.actsHtml) { this.actsHtml = acts; this.el.actions.innerHTML = acts; }
  }
  buildBtns(big) {
    const v = this.v, me = this.me, p = v.p[me], P = this.pick;
    const one = (what, ic, left) => {
      const ok = this.afford(what) && left > 0, on = P && P.manual && P.what === what;
      return big('build', ic, `${R.BUILD_NAMES[what]}${this.costHtml(COST[what])}`, `bld${on ? ' on' : ''}`, !ok, ` data-what="${what}" title="${left} left"`);
    };
    return '<div class="hx-builds">' + one('road', 'road', p.roads) + one('village', 'house', p.vill) + one('town', 'city', p.towns)
      + big('charter', 'scroll', `Charter${this.costHtml(COST.charter)}`, 'bld', !this.afford('charter') || !v.deckN) + '</div>';
  }
  // ---- trade offers you are part of ----
  renderOffers() {
    if (this.held && performance.now() - this.held < 1500) return;
    const v = this.v, me = this.me;
    let html = '';
    if (this.playing() && !this.busy()) for (const o of v.offers) {
      const mineO = o.from === me, ask = this.asked(o), forMe = !mineO && ask.includes(me);
      if (!mineO && !forMe) continue;
      const left = `<small class="left" data-oleft="${o.id}"></small>`;
      if (mineO) {
        const yes = o.yes.map(i => `<button class="hx-mini go" data-act="confirm" data-id="${o.id}" data-with="${i}">${icon('handshake')}<span>Trade with ${esc(this.seatName(i))}</span></button>`).join('');
        const no = o.no.length ? `<small>${o.no.map(i => esc(this.seatName(i))).join(', ')} said no</small>` : '';
        const to = o.from !== v.turn ? esc(this.seatName(v.turn)) : o.to >= 0 ? esc(this.seatName(o.to)) : 'everyone';
        html += `<div class="hx-offer mine"><b>Your offer to ${to}</b>${left}<div class="tr">${this.bundleHtml(o.give)}${icon('swap')}${this.bundleHtml(o.get)}</div>
          ${o.from === v.turn ? (yes || '<small>Waiting for answers…</small>') : '<small>Waiting for their answer…</small>'}${no}
          <div class="row"><button class="hx-mini" data-act="cancel" data-id="${o.id}">${icon('prev')}<span>Take it back</span></button></div></div>`;
      } else {
        const can = R.hasRes(this.hand(), o.get), said = o.yes.includes(me);
        html += `<div class="hx-offer" style="--c:${this.seatCol(o.from)}"><b>${esc(this.seatName(o.from))} offers</b>${left}
          <div class="tr"><span class="lab">You get</span>${this.bundleHtml(o.give)}<span class="lab">for</span>${this.bundleHtml(o.get)}</div>
          ${said ? '<small>You said yes: waiting for them to pick</small>' : ''}
          <div class="row">${said ? '' : `<button class="hx-mini go" data-act="accept" data-id="${o.id}"${can ? '' : ' disabled'}>${icon('handshake')}<span>${can ? 'Accept' : 'Not enough cards'}</span></button>`}<button class="hx-mini bad" data-act="reject" data-id="${o.id}">${icon('prev')}<span>No thanks</span></button></div></div>`;
      }
    }
    if (html !== this.offersHtml) { this.offersHtml = html; this.el.offers.innerHTML = html; this.renderTimes(); }
  }
  // ---- the panels: trade builder and bank, handing back cards, Windfall and Market Corner, the costs ----
  renderPanel(force = false) {
    const P = this.panel, el = this.el.panel;
    if (!P) { if (!el.classList.contains('hidden')) this.closePanel(); return; }
    if (!force && this.held && performance.now() - this.held < 1500) return;
    const v = this.v, me = this.me, h = this.hand();
    const stepper = (side, r, val, max) => `<div class="hx-step" style="--c:${RES_COLORS[r]}"><button data-act="step" data-side="${side}" data-r="${r}" data-n="-1"${val <= 0 ? ' disabled' : ''}>−</button><i>${icon(RES_ICONS[r])}<b>${val}</b></i><button data-act="step" data-side="${side}" data-r="${r}" data-n="1"${val >= max ? ' disabled' : ''}>+</button></div>`;
    const close = `<button class="hx-x" data-act="close" title="Close">${icon('prev')}</button>`;
    let html = '';
    if (P.kind === 'costs') {
      const row = (ic, name, c, note) => `<div class="hx-crow">${icon(ic)}<b>${name}</b>${this.costHtml(c)}<small>${note}</small></div>`;
      html = `<div class="hx-ph"><b>Building costs</b>${close}</div>
        ${row('road', 'Road', COST.road, 'Joins your buildings. 5 or more in a row can win the Great Road (2 points).')}
        ${row('house', 'Village', COST.village, '1 point. Two sides away from any other building, on your road.')}
        ${row('city', 'Town', COST.town, '2 points: replaces one of your villages and earns double.')}
        ${row('scroll', 'Charter', COST.charter, 'A random card: Ranger, Monument, Roadworks, Windfall or Market Corner.')}
        <p class="hx-note">First to ${HX.win} points on their own turn wins. A 7 wakes the Bandit: anyone holding more than ${HX.hand} cards hands back half. 3 Rangers played can win the Ranger Corps (2 points).${v.big ? ' On the big island, everyone else gets a builders\' round after each turn.' : ''}</p>`;
    } else if (P.kind === 'trade' || P.kind === 'bank') {
      const myTurn = v.turn === me;
      const tabs = myTurn ? `<div class="hx-tabs"><button class="${P.kind === 'trade' ? 'on' : ''}" data-act="tab" data-tab="trade">${icon('team')}<span>Players</span></button><button class="${P.kind === 'bank' ? 'on' : ''}" data-act="tab" data-tab="bank">${icon('bank')}<span>Bank and harbours</span></button></div>` : '';
      if (P.kind === 'trade') {
        const others = v.p.map((x, i) => i).filter(i => i !== me && !v.p[i].out);
        const to = myTurn ? `<div class="hx-to"><span>To</span><button class="${P.to < 0 ? 'on' : ''}" data-act="tto" data-to="-1">Everyone</button>${others.map(i => `<button class="${P.to === i ? 'on' : ''}" data-act="tto" data-to="${i}" style="--c:${this.seatCol(i)}">${esc(this.seatName(i))}</button>`).join('')}</div>`
          : `<p class="hx-note">On ${esc(this.seatName(v.turn))}'s turn you can only trade with ${esc(this.seatName(v.turn))}.</p>`;
        const err = R.offerProblem(v, me, myTurn ? P.to : v.turn, P.give, P.get);
        html = `<div class="hx-ph"><b>Trade</b>${close}</div>${tabs}${to}
          <div class="hx-side"><span>You give</span>${RES.map(r => stepper('give', r, P.give[r], h[r] | 0)).join('')}</div>
          <div class="hx-side"><span>You get</span>${RES.map(r => stepper('get', r, P.get[r], 19)).join('')}</div>
          <button class="hx-btn go wide" data-act="send"${err ? ' disabled' : ''}>${icon('handshake')}<span>${err && (count(P.give) || count(P.get)) ? esc(err) : 'Make the offer'}</span></button>`;
      } else {
        const give = RES.map(r => { const k = R.rate(v, me, r), ok = (h[r] | 0) >= k; return `<button class="hx-bres${P.bg === r ? ' on' : ''}" data-act="bgive" data-r="${r}" style="--c:${RES_COLORS[r]}"${ok ? '' : ' disabled'}>${icon(RES_ICONS[r])}<b>${k}:1</b><small>${RES_NAMES[r]}</small></button>`; }).join('');
        const get = RES.map(r => `<button class="hx-bres${P.bt === r ? ' on' : ''}" data-act="bget" data-r="${r}" style="--c:${RES_COLORS[r]}"${v.bank[r] > 0 ? '' : ' disabled'}>${icon(RES_ICONS[r])}<small>${RES_NAMES[r]}</small></button>`).join('');
        const k = P.bg ? R.rate(v, me, P.bg) : 0, ok = P.bg && P.bt && (h[P.bg] | 0) >= k && v.bank[P.bt] > 0;
        html = `<div class="hx-ph"><b>Trade</b>${close}</div>${tabs}
          <p class="hx-note">The bank takes 4 of one resource for 1 of another. A 3:1 harbour or a 2:1 harbour of that resource does better (build a village on its corners).</p>
          <div class="hx-side"><span>Give</span><div class="hx-bgrid">${give}</div></div>
          <div class="hx-side"><span>Get</span><div class="hx-bgrid">${get}</div></div>
          <button class="hx-btn go wide" data-act="send"${ok ? '' : ' disabled'}>${icon('bank')}<span>${ok ? `Give ${k} ${RES_NAMES[P.bg]} for 1 ${RES_NAMES[P.bt]}` : 'Pick what to give and what to get'}</span></button>`;
      }
    } else if (P.kind === 'discard') {
      const need = v.owe[me] | 0, n = count(P.give);
      html = `<div class="hx-ph"><b>Hand back ${need} card${need > 1 ? 's' : ''}</b></div>
        <div class="hx-side">${RES.map(r => stepper('give', r, P.give[r], h[r] | 0)).join('')}</div>
        <button class="hx-btn go wide" data-act="send"${n === need ? '' : ' disabled'}>${icon('next')}<span>${n === need ? 'Hand them back' : `${need - n > 0 ? `Pick ${need - n} more` : `${n - need} too many`}`}</span></button>`;
    } else if (P.kind === 'windfall') {
      const n = count(P.give);
      html = `<div class="hx-ph"><b>Windfall: take any 2</b>${close}</div>
        <div class="hx-side">${RES.map(r => stepper('give', r, P.give[r], Math.min(2, v.bank[r]))).join('')}</div>
        <button class="hx-btn go wide" data-act="send"${n === 2 ? '' : ' disabled'}>${icon('gem')}<span>${n === 2 ? `Take ${this.bundleText(P.give)}` : `Pick ${2 - n} more`}</span></button>`;
    } else if (P.kind === 'market') {
      html = `<div class="hx-ph"><b>Market Corner: name a resource</b>${close}</div><p class="hx-note">Every other player hands you all of theirs.</p>
        <div class="hx-bgrid">${RES.map(r => `<button class="hx-bres" data-act="send" data-r="${r}" style="--c:${RES_COLORS[r]}">${icon(RES_ICONS[r])}<small>${RES_NAMES[r]}</small></button>`).join('')}</div>`;
    }
    if (html !== this.panelHtml || force) {
      this.panelHtml = html;
      el.className = `hx-panel ${P.kind}`;
      el.innerHTML = html;
    }
  }

  // ---------- little shows ----------
  // a charter, big in the middle: turned over (yours) or played (anyone's)
  showCard(k, seat, played) {
    const c = CARDS[k];
    if (!c) return;
    sfx.playEs(played ? 'tada' : 'card', played ? 0.6 : 0.8);
    const el = this.el.show;
    el.className = `hx-show ${k}`;
    el.style.setProperty('--c', this.seatCol(seat));
    el.innerHTML = `<div class="hx-cin"><div class="hx-cback">${icon('scroll')}<b>Charter</b></div><div class="hx-cface">${icon(CARD_ICONS[k])}<b>${esc(c.name)}</b><p>${esc(c.text)}</p><span>${played ? `${esc(this.who(seat))} played it` : 'You got it'}</span></div></div>`;
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.cardT);
    this.cardT = setTimeout(() => el.classList.add('hidden'), played ? 2300 : 2000);
  }
  sumBadge(sum) {
    const el = this.el.sum;
    el.textContent = String(sum);
    el.classList.toggle('seven', sum === 7);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }
  chipSay(seat, i) {
    const chip = this.el.chips.querySelector(`.hx-chip[data-seat="${seat}"]`);
    if (!chip || seat < 0) return;
    const f = document.createElement('span');
    f.className = 'hx-bubble'; f.innerHTML = `${icon(SAY_ICONS[i] || 'chat')} ${esc(HX_SAYS[i] || '')}`;
    chip.appendChild(f);
    setTimeout(() => f.remove(), 2600);
  }
  stamp(text, col) {
    const el = this.el.stamp;
    el.textContent = text; el.style.setProperty('--c', col);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }
  feed(html, secs = 8) {
    const line = document.createElement('div');
    line.className = 'hx-line'; line.innerHTML = html;
    this.el.feed.appendChild(line);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => line.classList.add('fade'), secs * 1000);
    setTimeout(() => line.remove(), secs * 1000 + 700);
  }
  hint(text) { this.el.hint.textContent = text; this.el.hint.classList.add('show'); clearTimeout(this.hintT); this.hintT = setTimeout(() => this.el.hint.classList.remove('show'), Math.max(2200, String(text).length * 55)); }
  flash(big, sub = '') { this.el.big.innerHTML = `<b>${esc(big)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`; this.el.big.classList.add('show'); clearTimeout(this.bigT); this.bigT = setTimeout(() => this.el.big.classList.remove('show'), 3200); }
  showResult() {
    const r = this.v.result;
    if (!r || this.shownResult) return;
    this.shownResult = true;
    this.clearPick(); this.closePanel();
    const why = HX_REASONS[r.reason] || '';
    if (r.winner === this.me) { this.flash('You win!', why); sfx.playEs('win'); }
    else { this.flash(`${this.seatName(r.winner)} wins!`, why); sfx.playEs(this.me >= 0 ? 'trombone' : 'win', 0.7); }
    // the winner's buildings all hop for joy
    for (const obj of this.vObj.values()) if (obj.userData.o === r.winner) { const y0 = obj.position.y, d = Math.random() * 0.4; this.tw.add(0.5, (k) => { obj.position.y = y0 + Math.sin(Math.PI * k) * 0.35; }, () => { obj.position.y = y0; }, d); }
  }

  // ---------- pointer, wheel, keys ----------
  hitAt(x, y) {
    const v2 = new THREE.Vector2((x / this.vw) * 2 - 1, -(y / this.vh) * 2 + 1);
    this.ray.setFromCamera(v2, this.camera);
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, p) ? p : null;
  }
  bindInput() {
    const cv = this.canvas, P = new Map();
    this.keys = new Set();
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let mode = null, start = null, moved = false, pinch = null, button = 0;
    const pan = (dx, dy) => {
      const c = this.cam, k = c.dist * 0.0016;
      c.x += (-Math.cos(c.yaw) * dx - Math.sin(c.yaw) * dy * 1.2) * k;
      c.z += (Math.sin(c.yaw) * dx - Math.cos(c.yaw) * dy * 1.2) * k;
    };
    const touched = () => { this.goal = null; this.drift = null; this.touchedAt = this.t; };
    this.h = {
      down: (e) => {
        if (this.paused) return;
        e.preventDefault();
        const p = pos(e);
        P.set(e.pointerId, { ...p });
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        if (P.size === 2) {
          const [a, b] = [...P.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: this.cam.dist, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
          mode = 'pinch'; moved = true; touched();
          return;
        }
        if (P.size > 2) return;
        start = p; moved = false; button = e.button;
        mode = e.pointerType === 'mouse' && (e.button === 2 || e.button === 1 || e.shiftKey) ? 'pan' : 'orbit';
      },
      move: (e) => {
        const p = pos(e);
        if (!P.has(e.pointerId)) {
          // a mouse moving over the island while choosing a spot: the piece shows where it would go
          if (e.pointerType === 'mouse' && this.pick && !this.paused) { const i = this.nearest(this.hitAt(p.x, p.y)); if (i !== this.ghostAt) this.setGhost(i); cv.style.cursor = i >= 0 ? 'pointer' : ''; }
          return;
        }
        const q = P.get(e.pointerId), dx = p.x - q.x, dy = p.y - q.y;
        q.x = p.x; q.y = p.y;
        if (mode === 'pinch' && P.size >= 2) {
          const [a, b] = [...P.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y), mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          this.cam.dist = clamp(pinch.dist * (pinch.d / Math.max(10, d)), DIST_MIN, DIST_MAX);
          pan(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
          pinch.mid = mid;
          this.placeCamera();
          return;
        }
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) > DRAG) { moved = true; touched(); }
        if (!moved) return;
        if (mode === 'orbit') { this.cam.yaw -= dx * 0.0065; this.cam.pitch += dy * 0.005; }
        else if (mode === 'pan') pan(dx, dy);
        this.placeCamera();
      },
      up: (e) => {
        if (!P.has(e.pointerId)) return;
        P.delete(e.pointerId);
        if (mode === 'pinch') { if (P.size === 1) { const [r] = [...P.values()]; start = r; mode = 'orbit'; moved = true; } else if (!P.size) mode = null; return; }
        if (P.size) return;
        if (!moved && e.type === 'pointerup' && (button === 0 || e.pointerType !== 'mouse')) this.tap(pos(e), e.pointerType === 'mouse');
        mode = null;
      },
      wheel: (e) => {
        e.preventDefault();
        if (this.paused) return;
        touched();
        this.cam.dist = clamp(this.cam.dist * Math.exp(clamp(e.deltaY, -200, 200) * 0.0015), DIST_MIN, DIST_MAX);
        this.placeCamera();
      },
      ctx: (e) => e.preventDefault(),
      key: (e) => {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const down = e.type === 'keydown';
        if (!down) { this.keys.delete(e.code); return; }
        if (this.paused || this.chatOpen) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          if (!this.el.says.classList.contains('hidden')) this.toggleSays(false);
          else if (this.pick && this.pick.manual) this.clearPick();
          else if (this.panel && this.panel.kind !== 'discard') this.closePanel();
          else if (this.onPause) this.onPause();
          return;
        }
        if (e.code === 'Enter' || e.code === 'KeyY') { e.preventDefault(); this.openChat(); return; }
        if (e.code === 'KeyG') { this.toggleSays(); return; }
        if (!this.el.says.classList.contains('hidden') && /^Digit[1-8]$/.test(e.code)) { this.say(Number(e.code.slice(5)) - 1); return; }
        if (e.code === 'Space') { e.preventDefault(); this.mainKey(); return; }
        if (e.code === 'Digit1' || e.code === 'KeyR') { this.toggleBuild('road'); return; }
        if (e.code === 'Digit2') { this.toggleBuild('village'); return; }
        if (e.code === 'Digit3') { this.toggleBuild('town'); return; }
        if (e.code === 'Digit4' || e.code === 'KeyC') { if (this.canBuildNow() && this.afford('charter') && !this.busy()) this.act({ k: 'charter' }); return; }
        if (e.code === 'KeyT') { this.openTrade(); return; }
        if (e.code === 'KeyV') { this.topView(); return; }
        if (e.code === 'KeyH' || e.code === 'Home') { this.resetView(); return; }
        if (e.code === 'Equal' || e.code === 'NumpadAdd') { this.cam.dist = clamp(this.cam.dist / 1.15, DIST_MIN, DIST_MAX); touched(); return; }
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') { this.cam.dist = clamp(this.cam.dist * 1.15, DIST_MIN, DIST_MAX); touched(); return; }
        this.keys.add(e.code);
      },
      blur: () => { this.keys.clear(); P.clear(); mode = null; },
    };
    cv.addEventListener('pointerdown', this.h.down); cv.addEventListener('pointermove', this.h.move);
    cv.addEventListener('pointerup', this.h.up); cv.addEventListener('pointercancel', this.h.up);
    cv.addEventListener('wheel', this.h.wheel, { passive: false }); cv.addEventListener('contextmenu', this.h.ctx);
    window.addEventListener('keydown', this.h.key); window.addEventListener('keyup', this.h.key); window.addEventListener('blur', this.h.blur);
  }
  // Space: the obvious next step (roll, end the turn, finish the builders' round)
  mainKey() {
    const v = this.v, me = this.me;
    if (!this.playing() || this.busy()) return;
    if (v.step === 'build' && this.cur()[0] === me) { this.clearPick(); this.act({ k: 'pass' }); return; }
    if (v.phase !== 'play' || v.turn !== me) return;
    if (v.step === 'roll') this.act({ k: 'roll' });
    else if (v.step === 'main') { this.clearPick(); this.act({ k: 'end' }); }
  }
  tap(p, mouse) {
    if (this.paused) return;
    this.toggleSays(false);
    const hit = this.hitAt(p.x, p.y);
    if (this.pick && !this.busy()) {
      // (a mouse click builds at once; a finger taps twice, or taps Build here)
      if (mouse) { const i = this.nearest(hit); if (i >= 0) { this.commit(i); return; } }
      else if (this.tapPick(hit)) return;
    }
    if (this.panel && this.panel.kind === 'costs') this.closePanel();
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
    const real = Math.min(2, Math.max(0, (ts - this.last) / 1000)) * (this.timeScale || 1), dt = Math.min(0.1, real);   // timeScale: slow motion for testing
    this.last = ts; this.t += dt;
    const c = this.cam;
    if (this.keys.size && !this.paused && !this.chatOpen) {
      const k = this.keys, sp = 1.6 * dt;
      if (k.has('KeyA') || k.has('ArrowLeft') || k.has('KeyQ')) { c.yaw += sp; this.goal = null; this.touchedAt = this.t; }
      if (k.has('KeyD') || k.has('ArrowRight') || k.has('KeyE')) { c.yaw -= sp; this.goal = null; this.touchedAt = this.t; }
      if (k.has('KeyW') || k.has('ArrowUp')) { c.pitch += sp * 0.7; this.goal = null; this.touchedAt = this.t; }
      if (k.has('KeyS') || k.has('ArrowDown')) { c.pitch -= sp * 0.7; this.goal = null; this.touchedAt = this.t; }
    }
    if (this.goal) {
      const g = this.goal, a = 1 - Math.exp(-dt * 6);
      let dy = g.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      c.yaw += dy * a;
      for (const k of ['x', 'y', 'z', 'pitch', 'dist']) c[k] += (g[k] - c[k]) * a;
      if (Math.abs(dy) < 0.002 && Math.abs(g.dist - c.dist) < 0.02 && Math.abs(g.pitch - c.pitch) < 0.002 && Math.abs(g.x - c.x) < 0.01) this.goal = null;
    } else if (this.drift) {
      const a = 1 - Math.exp(-dt * 1.2);
      c.x += (this.drift.x - c.x) * a; c.z += (this.drift.z - c.z) * a;
    }
    this.placeCamera();
    this.stepQueue(real);
    this.tw.step(real);
    // the pick's markers breathe; the Bandit sways and blinks
    if (this.markMats && this.markMats.length) { const k = 0.5 + 0.5 * Math.sin(this.t * 5); this.markMats[0].opacity = 0.45 + 0.4 * k; this.markers.position.y = 0.02 * k; }
    if (this.ghost) this.ghost.userData.ghostMat.opacity = 0.45 + 0.15 * Math.sin(this.t * 6);
    const b = this.bandit.userData;
    if (!b.hopping) b.body.rotation.z = Math.sin(this.t * 1.7) * 0.04;
    b.blink = (b.blink ?? 3) - dt;
    if (b.blink < 0) { const k = Math.min(1, -b.blink / 0.14); for (const e of b.eyes) e.scale.y = 1 - Math.sin(Math.PI * k) * 0.9; if (k >= 1) b.blink = 2 + Math.random() * 4; }
    for (const obj of this.vObj.values()) if (obj.userData.flag) obj.userData.flag.rotation.x = Math.sin(this.t * 3 + obj.position.x) * 0.25;
    this.world.update(this.t, dt);
    this.envT = (this.envT || 0) - dt;
    if (this.envT <= 0) { this.envT = 1; metalEnv(this.scene, this.metalEnv); }
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT <= 0) { this.hudT = 0.25; this.renderTimes(); if (this.v.result && !this.busy()) this.showResult(); }
    sfx.setListener(this.camera.position.x, this.camera.position.y, this.camera.position.z, c.yaw, 0);
    if (this.post) this.post.render(this.scene, this.camera);
    else { this.renderer.setRenderTarget(null); this.renderer.clear(); this.renderer.render(this.scene, this.camera); }
  }

  destroy() {
    this.running = false;
    sfx.stopAmbience();
    this.closeChat();
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.removeEventListener('submit', this.chatHandlers.submit);
    input.removeEventListener('keydown', this.chatHandlers.key);
    document.getElementById('chat-close').removeEventListener('click', this.chatHandlers.close);
    document.getElementById('chat-mode').classList.remove('hidden');
    const cv = this.canvas;
    cv.removeEventListener('pointerdown', this.h.down); cv.removeEventListener('pointermove', this.h.move);
    cv.removeEventListener('pointerup', this.h.up); cv.removeEventListener('pointercancel', this.h.up);
    cv.removeEventListener('wheel', this.h.wheel); cv.removeEventListener('contextmenu', this.h.ctx);
    window.removeEventListener('keydown', this.h.key); window.removeEventListener('keyup', this.h.key); window.removeEventListener('blur', this.h.blur);
    window.removeEventListener('resize', this.onResize);
    this.root.removeEventListener('click', this.hudClick);
    this.root.removeEventListener('pointerdown', this.hudHold); window.removeEventListener('pointerup', this.hudFree); window.removeEventListener('pointercancel', this.hudFree);
    clearTimeout(this.bigT); clearTimeout(this.hintT); clearTimeout(this.cardT); clearTimeout(this.trayT);
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
    this.root.classList.remove('hx-narrow');
    document.body.classList.remove('hx-mode');
    this.tw.finish();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.world.dispose();
    if (this.post) this.post.dispose();
    if (this.metalEnv) this.metalEnv.dispose();
    this.renderer.dispose();
    cv.remove();
  }
}
