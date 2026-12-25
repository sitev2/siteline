// Estates: the game on your screen. A sunny island with the board (esview.js), the tokens, dice, houses and flags
// (esmodels.js), and a bubbly HUD in #esm (es-* classes in style.css): player chips with their cash, whose turn it is,
// big buttons (Roll, Buy, End turn…), the prompts (buying, jail, debts, auctions, trade offers), My properties, the
// trade builder, a card for any square you tap, Fortune / Council cards, quick messages and chat.
// The host (eshost.js) decides everything: this sends intents ({t:'esAct', a}) and plays the events it is sent, one
// after another on real time (the same timings as esPace); the state itself never waits for an animation.
// Camera: drag / one finger turns, right drag / two fingers move, wheel / pinch zoom, Top view and Reset buttons.
import * as THREE from 'three';
import { BOARD, squareInfo, squareAt, tokenSpot, buildSpot, flagSpot, buildWorld } from './esview.js';
import { makeToken, makeDie, dieQuat, makeHouse, makeHotel, makeFlag, setFlagColor, DIE_SIZE } from './esmodels.js';
import * as R from './estatesrules.js';
import { ES_SAYS, ES_TOKENS, ES_TOKEN_NAMES, ES_REASONS, esPace } from './eshost.js';
import { PostFX } from './post.js';
import { resolveGraphics } from './graphics.js';
import { keptEnv, metalEnv } from './envmap.js';
import { icon } from './icons.js';
import * as sfx from './audio.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const money = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const { SQUARES, GROUPS } = R;
const DRAG = 7;
const PITCH_MIN = 0.35, PITCH_MAX = 1.5, DIST_MIN = 6, DIST_MAX = 30;
const SAY_ICONS = ['star', 'thumb', 'oops', 'dice', 'handshake', 'resign', 'clock', 'heart'];
const WHY = { rent: 'rent', tax: 'tax', jail: 'the jail fee', card: 'a card', gift: 'a card', repair: 'repairs', auction: 'an auction', buy: 'buying' };
export const ES_SETTINGS_DEFAULTS = { skip: false, follow: true, music: true };

// a tiny tween list on real time
class Tweens {
  constructor() { this.list = []; }
  add(dur, fn, done) { const a = { t: 0, dur: Math.max(0.001, dur), fn, done }; this.list.push(a); return a; }
  step(dt) {
    for (const a of [...this.list]) {
      a.t += dt;
      const k = Math.min(1, a.t / a.dur);
      a.fn(k);
      if (k >= 1) { const i = this.list.indexOf(a); if (i >= 0) this.list.splice(i, 1); if (a.done) a.done(); }
    }
  }
  finish() { while (this.list.length) { const l = [...this.list]; this.list.length = 0; for (const a of l) { a.fn(1); if (a.done) a.done(); } } }
}
const ease = (k) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
const back = (k) => { const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };      // overshoots a little

export class EstatesGame {
  constructor({ transport, myId, roster, practice, settings, quality, onPause, es }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings; this.onPause = onPause;
    this.esMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.input = { enabled: true, requestLock() {}, destroy() {} };
    this.ess = { ...ES_SETTINGS_DEFAULTS, ...(settings.ess || {}) };
    this.st = es; this.n = es.n;
    this.fxWait = [];
    this.tAt = performance.now();

    // ---- renderer ----
    const G = this.gfx = quality && typeof quality === 'object' ? quality : resolveGraphics(null, !!settings.touch);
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
    this.canvas.classList.add('es-canvas');
    document.getElementById('stage').appendChild(this.canvas);
    this.scene = new THREE.Scene();
    keptEnv(this.renderer, {}, (t) => { this.metalEnv = t; });          // (reflections for the metal parts only: envmap.js)
    this.camera = new THREE.PerspectiveCamera(40, window.innerWidth / window.innerHeight, 0.1, 400);
    this.world = buildWorld(G);
    this.scene.add(this.world.group);
    this.scene.background = this.world.background;
    this.scene.fog = new THREE.Fog(0xcfeaff, 60, 170);
    this.tw = new Tweens();
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD.TOP);

    // ---- the pieces ----
    this.show = this.fromState();
    this.disp = this.show.cash.slice();        // the chips' cash, counting towards show.cash
    this.toks = this.st.seats.map((s, i) => {
      const obj = makeToken(ES_TOKENS[s.tok % ES_TOKENS.length], s.col);
      obj.scale.setScalar(0.85);
      this.scene.add(obj);
      return { obj, anim: null, tx: 0, tz: 0, tyaw: 0, blink: 2 + Math.random() * 3, out: !!this.show.out[i] };
    });
    this.dice = [makeDie(), makeDie()];
    this.dice.forEach((d, i) => { d.position.set(-0.45 + i * 0.9, BOARD.TOP + DIE_SIZE / 2, 0.55 - i * 0.3); d.quaternion.copy(dieQuat(i ? 3 : 5, 0.4 + i)); this.scene.add(d); });
    this.flags = new Map();       // square → flag
    this.blds = new Map();        // square → { group, n }
    this.layout(true);
    this.syncProps(true);

    // ---- the screen ----
    this.root = document.getElementById('esm');
    this.root.classList.remove('hidden');
    document.body.classList.add('es-mode');
    document.body.classList.toggle('touch', !!settings.touch);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.q = []; this.qT = 0;
    this.panel = null;            // { kind: 'props' | 'trade' | 'deed' | 'player', … }
    this.trade = null;
    this.buildHud();
    this.bindInput();
    this.bindChat();
    this.onResize = () => {
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      this.vw = w; this.vh = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
      this.root.classList.toggle('es-narrow', w < 760 || h < 520);
      this.fit = w / h < 1.25 ? 1.45 : h < 520 ? 1.08 : 1;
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
    this.wasMine = this.myTurn();
    this.renderHud();
    if (this.st.ph === 'wait') this.flash('Estates', this.st.me >= 0 ? `You are the ${ES_TOKEN_NAMES[this.st.seats[this.st.me].tok]}` : 'You are watching');
  }

  basePR(G = this.gfx) { return Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))); }
  onLoaded() { this.transport.send({ t: 'esReady' }); }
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
      this.world = buildWorld(G);
      this.scene.add(this.world.group);
      this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
    }
  }
  applyEsSettings(ess) { this.ess = { ...ES_SETTINGS_DEFAULTS, ...(ess || {}) }; }

  // ---------- who is who ----------
  get v() { return this.st.v; }
  seatName(i) { const s = this.st.seats[i]; return s ? s.name : '?'; }
  who(i) { return i === this.st.me ? 'You' : this.seatName(i); }
  seatCol(i) { const s = this.st.seats[i]; return s ? s.col : '#888'; }
  myTurn() { const v = this.v; return this.st.me >= 0 && this.st.ph === 'play' && !v.result && !v.auction && !v.debts.length && v.turn === this.st.me; }
  playing() { const v = this.v; return this.st.me >= 0 && this.st.ph === 'play' && !v.result && v.p[this.st.me] && !v.p[this.st.me].out; }
  busy() { return this.q.length > 0 || this.qT > 0.05; }
  fromState() {
    const v = this.v;
    return {
      pos: v.p.map(p => p.pos), jail: v.p.map(p => p.jail), out: v.p.map(p => p.out), cash: v.p.map(p => p.cash),
      own: v.own.slice(), bld: v.bld.slice(), mort: v.mort.slice(),
    };
  }

  // ---------- messages from the host ----------
  onMessage(m) {
    switch (m.t) {
      case 'es': {
        if (m.n < this.n) return;
        const gap = m.n > this.n + 1 && !this.fxWait.some(e => e.n === m.n - 1);
        const fx = this.fxWait.filter(e => e.n === m.n).flatMap(e => e.ev);
        this.fxWait = this.fxWait.filter(e => e.n > m.n);
        this.applyState(m.s, gap ? null : fx);
        return;
      }
      case 'esfx': this.fxWait.push(m); if (this.fxWait.length > 60) this.fxWait.shift(); return;
      case 'est': Object.assign(this.st, { tl: m.tl, tt: m.tt, ts: m.ts, al: m.al, ol: m.ol }); this.tAt = performance.now(); return;
      case 'esEv': this.event(m); return;
      case 'esNo':
        this.hint(m.text || 'Not allowed');
        sfx.playEs('no', 0.7);
        if (m.n && m.n !== this.n) this.transport.send({ t: 'esSync' });
        return;
      case 'chat': if (this.settings.showChat !== false) this.feed(`<b>${esc(m.name)}:</b> ${esc(m.text)}`, 9); return;
      case 'roster': this.roster = m.roster || this.roster; return;
    }
  }
  applyState(s, fx) {
    const was = this.st;
    this.st = s; this.n = s.n; this.tAt = performance.now();
    if (fx === null) { this.q.length = 0; this.qT = 0; this.tw.finish(); this.reconcile(); }
    else if (fx.length) this.enqueue(fx);
    else if (!this.busy()) this.reconcile();
    if (was.ph === 'wait' && s.ph === 'play') {
      this.flash('Go!', s.me >= 0 ? `${this.v.turn === s.me ? 'You go' : `${this.seatName(this.v.turn)} goes`} first` : 'You are watching');
      sfx.playEs('start');
    }
    if (this.trade && (!this.playing() || this.v.offers.some(o => o.from === s.me))) { if (this.panel && this.panel.kind === 'trade') this.closePanel(); this.trade = null; }
    this.renderHud();
  }

  // ---------- the events, one after another ----------
  enqueue(list) {
    for (const e of list) this.q.push(e);
    // far behind (a hidden tab, a burst of bot moves): play the rest at once
    if (this.q.length > 60) this.flushQueue();
  }
  flushQueue() {
    for (const e of this.q.splice(0)) this.play(e, true);
    this.qT = 0;
    this.tw.finish();
    this.reconcile();
  }
  stepQueue(dt) {
    // skipping animations, or far behind (a slow device, a tab that was hidden): jump to the end
    if (this.ess.skip || this.q.length > 40) { if (this.q.length) { this.flushQueue(); this.wasBusy = true; } return; }
    if (!this.q.length && this.qT <= 0) {
      this.qT = 0;
      // the last one has finished: line everything up with the real state, show the buttons again
      if (this.wasBusy) { this.wasBusy = false; this.reconcile(); this.renderHud(); }
      return;
    }
    const speed = this.q.length > 14 ? 3 : this.q.length > 6 ? 1.6 : 1;
    this.qT -= dt * speed;
    let ran = false;
    while (this.qT <= 0 && this.q.length) {
      const e = this.q.shift();
      this.play(e, false);
      this.qT += esPace([e]);
      ran = true;
    }
    if (ran) { this.wasBusy = true; this.renderHud(); }
  }
  // bring everything on the screen in line with the real state (after the queue, or when it was skipped)
  reconcile() {
    const real = this.fromState();
    this.show = real;
    this.layout();
    this.syncProps(false);
    for (let i = 0; i < this.toks.length; i++) {
      const t = this.toks[i];
      if (real.out[i] && !t.out) this.poof(i, true);
      t.out = real.out[i];
      t.obj.visible = !t.out;
    }
  }
  play(e, fast) {
    const S = this.show;
    switch (e.k) {
      case 'roll': this.rollDice(e.d, e.seat, fast); if (!fast && !e.util && e.d[0] === e.d[1] && !e.jail) setTimeout(() => this.running && this.hint(`${this.who(e.seat)} rolled doubles!`), 900); return;
      case 'move': this.moveToken(e, fast); return;
      case 'start': if (!fast) { sfx.playEs('start'); this.floatOn(e.seat, '+$200', 'up'); } return;
      case 'pay': {
        if (e.from >= 0) S.cash[e.from] -= e.amount;
        if (e.to >= 0) S.cash[e.to] += e.amount;
        if (fast) return;
        if (e.why === 'start') return;
        if (e.from >= 0) this.floatOn(e.from, `-${money(e.amount)}`, 'down');
        if (e.to >= 0) this.floatOn(e.to, `+${money(e.amount)}`, 'up');
        if (e.why === 'tax' || e.why === 'repair') sfx.playEs('trombone', 0.7);
        else if (e.why === 'rent' || e.why === 'gift' || e.why === 'card' || e.why === 'pot' || e.why === 'trade' || e.why === 'bankrupt') sfx.playEs('coins');
        else if (e.why === 'mortgage' || e.why === 'sell') sfx.playEs('coin');
        if (e.why === 'rent' && e.to >= 0) this.feed(`${esc(this.who(e.from))} paid ${esc(this.who(e.to) === 'You' ? 'you' : this.seatName(e.to))} ${money(e.amount)} rent`, 6);
        else if (e.why === 'tax') this.feed(`${esc(this.who(e.from))} paid ${money(e.amount)} tax`, 6);
        else if (e.why === 'pot') this.feed(`${esc(this.who(e.to))} found ${money(e.amount)} in Picnic Park!`, 7);
        return;
      }
      case 'buy': case 'sold':
        S.own[e.sq] = e.seat;
        this.syncProps(fast, e.sq);
        if (!fast) { sfx.playEs(e.k === 'sold' ? 'sold' : 'pop'); this.feed(`${esc(this.who(e.seat))} bought <b>${esc(SQUARES[e.sq].name)}</b>${e.k === 'sold' ? ` at auction for ${money(e.amount)}` : ''}`, 7); }
        if (e.k === 'sold' && !fast) this.stamp('Sold!', this.seatCol(e.seat));
        return;
      case 'unsold': if (!fast) this.feed(`Nobody bid on ${esc(SQUARES[e.sq].name)}`, 6); return;
      case 'auction': if (!fast) { sfx.playEs('gavel'); this.feed(`Auction: <b>${esc(SQUARES[e.sq].name)}</b>`, 6); } return;
      case 'bid': if (!fast) { sfx.playEs('gavel', 0.6); this.gavelBounce(); } return;
      case 'apass': return;
      case 'build': case 'sell':
        S.bld[e.sq] = e.n;
        this.syncProps(fast, e.sq);
        if (!fast) sfx.playEs(e.k === 'build' ? (e.n === 5 ? 'tada' : 'pop') : 'coin', e.k === 'build' && e.n < 5 ? 0.8 : 1);
        return;
      case 'mortgage': case 'unmortgage':
        S.mort[e.sq] = e.k === 'mortgage';
        this.syncProps(fast, e.sq);
        if (!fast) this.feed(`${esc(this.who(e.seat))} ${e.k === 'mortgage' ? 'mortgaged' : 'paid off'} ${esc(SQUARES[e.sq].name)}`, 6);
        return;
      case 'card': if (!fast) this.showCard(e); return;
      case 'jail':
        S.jail[e.seat] = true;
        this.layout();
        if (!fast) { sfx.playEs('trombone'); this.feed(`${esc(this.who(e.seat))} ${e.seat === this.st.me ? 'go' : 'goes'} to Jail${e.why === 'doubles' ? ' (three doubles in a row)' : ''}`, 7); }
        return;
      case 'free':
        S.jail[e.seat] = false;
        this.layout();
        if (!fast) { sfx.playEs('free'); this.feed(`${esc(this.who(e.seat))} ${e.how === 'pay' ? 'paid $50 and left' : e.how === 'card' ? 'used a Get out of Jail card' : e.how === 'doubles' ? 'rolled doubles and got out of' : 'had to pay $50 and leave'} Jail`, 6); }
        return;
      case 'stay': if (!fast) this.feed(`${esc(this.who(e.seat))} ${e.seat === this.st.me ? 'stay' : 'stays'} in Jail (try ${e.tries} of 3)`, 5); return;
      case 'debt': if (!fast) this.feed(`${esc(this.who(e.seat))} ${e.seat === this.st.me ? 'owe' : 'owes'} ${money(e.amount)} and must raise the money`, 8); return;
      case 'bankrupt':
        S.out[e.seat] = true;
        if (!fast) { this.poof(e.seat); this.feed(`<b>${esc(this.who(e.seat))}</b> ${e.seat === this.st.me ? 'are' : 'is'} bankrupt!`, 9); }
        return;
      case 'gone':
        S.out[e.seat] = true;
        if (!fast) { this.poof(e.seat); this.feed(`${esc(this.seatName(e.seat))}'s properties went back to the bank`, 8); }
        return;
      case 'offer': if (!fast && e.to === this.st.me) { sfx.playEs('card'); this.hint(`${this.seatName(e.from)} offers you a trade`); } return;
      case 'trade':
        for (const q of e.give.props) S.own[q] = e.to;
        for (const q of e.get.props) S.own[q] = e.from;
        this.syncProps(fast);
        if (!fast) { sfx.playEs('tada', 0.7); this.feed(`<b>${esc(this.who(e.from))}</b> and <b>${esc(this.who(e.to) === 'You' ? 'you' : this.seatName(e.to))}</b> made a trade`, 7); }
        return;
      case 'reject': if (!fast && e.from === this.st.me) this.hint(`${this.seatName(e.to)} said no to your offer`); return;
      case 'turn':
        if (!fast) { this.focusSeat(e.seat); if (e.seat === this.st.me) { sfx.playEs('turn'); this.hint('Your turn!'); } }
        return;
      case 'pot': return;
      case 'over': return;
    }
  }
  event(e) {
    switch (e.k) {
      case 'go': return;
      case 'say': this.feed(`<b>${esc(e.name || 'Someone')}:</b> ${icon(SAY_ICONS[e.i] || 'chat')} ${esc(ES_SAYS[e.i] || '')}`, 7); sfx.playClick(); this.chipSay(e.seat, e.i); return;
      case 'left': this.feed(`${esc(e.name)} left. They have ${e.wait} s to come back.`, 8); return;
      case 'back': this.feed(`${esc(e.name)} is back`, 6); return;
      case 'took': this.feed(`${esc(e.name)} took a seat`, 6); return;
      case 'timeout': this.feed(`Time up: the game played a step for ${esc(this.seatName(e.seat))}`, 6); return;
      case 'expired': if (e.from === this.st.me || e.to === this.st.me) this.feed('A trade offer ran out of time', 6); return;
      case 'gone': this.feed(`${esc(e.name)} did not come back`, 7); return;
      case 'quit': this.feed(`${esc(e.name)} gave up`, 7); return;
    }
  }

  // ---------- the pieces ----------
  // where every token should stand (the hopping ones are left alone)
  layout(instant = false) {
    const S = this.show, groups = new Map();
    this.toks.forEach((t, i) => {
      if (S.out[i] || t.anim) return;
      const key = S.pos[i] === 10 && S.jail[i] ? 'J' : S.pos[i];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(i);
    });
    for (const [key, list] of groups) list.forEach((i, n) => {
      const p = key === 'J' ? tokenSpot(10, n, list.length, true) : tokenSpot(key, n, list.length);
      const t = this.toks[i];
      t.tx = p.x; t.tz = p.z; t.tyaw = p.yaw;
      if (instant) { t.obj.position.set(p.x, BOARD.TOP, p.z); t.obj.rotation.y = p.yaw; }
    });
  }
  // flags and buildings as `show` says (one square, or all)
  syncProps(instant, only = -1) {
    const S = this.show;
    for (let q = 0; q < 40; q++) {
      if (only >= 0 && q !== only) continue;
      if (!R.isProp(q)) continue;
      const o = S.own[q];
      let f = this.flags.get(q);
      if (o >= 0) {
        if (!f) {
          f = makeFlag(this.seatCol(o));
          const p = flagSpot(q);
          f.position.set(p.x, BOARD.TOP, p.z); f.rotation.y = p.yaw;
          this.scene.add(f); this.flags.set(q, f);
          f.userData.owner = o;
          if (!instant) this.popIn(f, 0.45);
        }
        if (f.userData.owner !== o || f.userData.mort !== S.mort[q]) {
          f.userData.owner = o; f.userData.mort = S.mort[q];
          setFlagColor(f, S.mort[q] ? '#c9c2b8' : this.seatCol(o));
          f.userData.cloth.position.y = S.mort[q] ? 0.17 : 0.33;
          if (!instant) this.popIn(f, 0.3);
        }
      } else if (f) { this.scene.remove(f); this.flags.delete(q); }
      // buildings
      const want = SQUARES[q].type === 'street' ? S.bld[q] : 0, have = this.blds.get(q);
      if ((have ? have.n : 0) === want) continue;
      if (have) this.scene.remove(have.group);
      if (!want) { this.blds.delete(q); continue; }
      const g = new THREE.Group();
      if (want === 5) { const h = makeHotel(); const p = buildSpot(q, -1); h.position.set(p.x, BOARD.TOP, p.z); h.rotation.y = p.yaw; g.add(h); }
      else for (let k = 0; k < want; k++) { const h = makeHouse(); const p = buildSpot(q, k); h.position.set(p.x, BOARD.TOP, p.z); h.rotation.y = p.yaw; g.add(h); }
      this.scene.add(g);
      this.blds.set(q, { group: g, n: want });
      if (!instant) {
        const grow = want > (have ? have.n : 0);
        const kids = g.children;
        if (want === 5) this.popIn(kids[0], 0.55);
        else if (grow) this.popIn(kids[kids.length - 1], 0.4);
      }
    }
  }
  popIn(obj, dur) {
    const s0 = obj.scale.x || 1;
    obj.scale.setScalar(0.001);
    this.tw.add(dur, (k) => obj.scale.setScalar(Math.max(0.001, back(k) * s0)));
  }
  // dice thrown from the roller's token into the middle, tumbling, landing on d
  rollDice(d, seat, fast) {
    const t = this.toks[seat];
    const from = t ? t.obj.position.clone() : new THREE.Vector3(0, BOARD.TOP, 4);
    const ends = [new THREE.Vector3(-0.42 + (Math.random() - 0.5) * 0.3, 0, 0.35 + (Math.random() - 0.5) * 0.3), new THREE.Vector3(0.42 + (Math.random() - 0.5) * 0.3, 0, -0.2 + (Math.random() - 0.5) * 0.3)];
    this.dice.forEach((die, i) => {
      const end = ends[i];
      end.y = BOARD.TOP + DIE_SIZE / 2;
      const q1 = dieQuat(d[i], Math.random() * Math.PI * 2);
      if (fast) { die.position.copy(end); die.quaternion.copy(q1); return; }
      const start = from.clone().add(new THREE.Vector3(0, 1.2 + i * 0.2, 0)).lerp(new THREE.Vector3(0, 2, 0), 0.25);
      const spin = new THREE.Vector3(Math.random() * 14 - 7, Math.random() * 10 - 5, Math.random() * 14 - 7);
      const q0 = die.quaternion.clone(), tmp = new THREE.Quaternion(), e = new THREE.Euler();
      this.tw.add(0.95, (k) => {
        const kk = 1 - Math.pow(1 - k, 2);
        die.position.lerpVectors(start, end, kk);
        // bounces that get smaller
        const b = Math.abs(Math.cos(k * Math.PI * 2.6)) * Math.pow(1 - k, 1.6) * 1.4;
        die.position.y = end.y + b * (1 - k * 0.2) + (1 - kk) * (start.y - end.y) * 0.4;
        // tumble, settling onto the number for the last third
        e.set(spin.x * (1 - k) * (1 - k), spin.y * (1 - k), spin.z * (1 - k) * (1 - k));
        tmp.setFromEuler(e);
        die.quaternion.copy(q0).multiply(tmp);
        if (k > 0.62) die.quaternion.slerp(q1, (k - 0.62) / 0.38);
        // squash on the bounces
        const sq = 1 - 0.12 * Math.max(0, 1 - b * 6) * (1 - k);
        die.scale.set(1 / Math.sqrt(sq), sq, 1 / Math.sqrt(sq));
      }, () => { die.position.copy(end); die.quaternion.copy(q1); die.scale.setScalar(1); });
    });
    if (!fast) sfx.playEs('dice');
  }
  // a token hops square by square (forwards or back), or flies straight to Jail
  moveToken(e, fast) {
    const S = this.show, t = this.toks[e.seat];
    if (!t) return;
    if (t.anim) { t.anim.stop = true; t.anim = null; }
    if (fast || t.out) { S.pos[e.seat] = e.to; this.layout(); return; }
    this.focusSeat(e.seat, e.to);
    if (e.via === 'jail') {
      const p0 = t.obj.position.clone(), p = tokenSpot(10, 0, 1, true), p1 = new THREE.Vector3(p.x, BOARD.TOP, p.z);
      const anim = t.anim = {};
      this.tw.add(0.85, (k) => {
        if (anim.stop) return;
        t.obj.position.lerpVectors(p0, p1, ease(k));
        t.obj.position.y = BOARD.TOP + Math.sin(Math.PI * k) * 2.2;
        t.obj.rotation.y = p.yaw + k * Math.PI * 4;
      }, () => { if (anim.stop) return; t.anim = null; S.pos[e.seat] = e.to; t.obj.rotation.y = p.yaw; this.layout(); this.wobble(t); });
      return;
    }
    const dir = e.steps < 0 ? -1 : 1, n = Math.abs(e.steps), hop = e.via === 'back' ? 0.2 : 0.16;
    const anim = t.anim = {};
    let step = 0;
    const next = () => {
      if (anim.stop || !this.running) return;
      if (step >= n) { t.anim = null; S.pos[e.seat] = e.to; this.layout(); this.land(t); return; }
      const a = (e.from + dir * step + 400) % 40, b = (e.from + dir * (step + 1) + 400) % 40;
      step++;
      const pa = step === 1 ? { x: t.obj.position.x, z: t.obj.position.z } : tokenSpot(a, 0, 1), pb = tokenSpot(b, 0, 1);
      const ya = t.obj.rotation.y, yb = pb.yaw;
      let dy = yb - ya; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.tw.add(hop, (k) => {
        if (anim.stop) return;
        t.obj.position.x = pa.x + (pb.x - pa.x) * k;
        t.obj.position.z = pa.z + (pb.z - pa.z) * k;
        t.obj.position.y = BOARD.TOP + Math.sin(Math.PI * k) * 0.42;
        t.obj.rotation.y = ya + dy * Math.min(1, k * 2);
        // stretch going up, squash coming down
        const s = 1 + 0.18 * Math.sin(Math.PI * k) - (k > 0.85 ? 0.22 * (k - 0.85) / 0.15 : 0);
        t.obj.userData.body.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s));
      }, () => { t.obj.userData.body.scale.setScalar(1); if (b === 0 && dir > 0) this.dance(t); else if (step % 2 === 0 || step === n) sfx.playEs('hop', 0.5); next(); });
    };
    next();
  }
  land(t) {
    sfx.playEs('boing', 0.55);
    const body = t.obj.userData.body;
    this.tw.add(0.35, (k) => { const s = 1 - Math.sin(Math.PI * k) * 0.25 * (1 - k); body.scale.set(1 / Math.sqrt(s), s, 1 / Math.sqrt(s)); }, () => body.scale.setScalar(1));
  }
  wobble(t) {
    const body = t.obj.userData.body;
    this.tw.add(0.8, (k) => { body.rotation.z = Math.sin(k * Math.PI * 6) * 0.25 * (1 - k); }, () => { body.rotation.z = 0; });
  }
  // passing Start: a little spin
  dance(t) {
    sfx.playEs('hop', 0.7);
    const body = t.obj.userData.body;
    this.tw.add(0.3, (k) => { body.rotation.y = k * Math.PI * 2; }, () => { body.rotation.y = 0; });
  }
  // gone out: a comic puff
  poof(seat) {
    const t = this.toks[seat];
    if (!t || t.poofed) return;
    t.poofed = true;
    sfx.playEs('poof');
    const s0 = t.obj.scale.x;
    this.tw.add(0.5, (k) => { t.obj.scale.setScalar(s0 * (1 + 0.4 * Math.sin(Math.PI * k * 0.5)) * (1 - k)); t.obj.position.y = BOARD.TOP + k * 0.6; }, () => { t.obj.visible = false; t.obj.scale.setScalar(s0); });
  }

  // ---------- the camera ----------
  camDefault() { return { x: 0, y: BOARD.TOP, z: 0.6, yaw: 0, pitch: 0.95, dist: 15.5 * this.fit }; }
  placeCamera() {
    const c = this.cam;
    c.pitch = clamp(c.pitch, PITCH_MIN, PITCH_MAX);
    c.dist = clamp(c.dist, DIST_MIN, DIST_MAX);
    c.x = clamp(c.x, -7, 7); c.z = clamp(c.z, -7, 7);
    const h = Math.cos(c.pitch) * c.dist;
    this.camera.position.set(c.x + Math.sin(c.yaw) * h, c.y + Math.sin(c.pitch) * c.dist, c.z + Math.cos(c.yaw) * h);
    this.camera.lookAt(c.x, c.y, c.z);
  }
  resetView() { this.goal = this.camDefault(); this.touchedAt = -99; }
  topView() { this.goal = { ...this.camDefault(), pitch: PITCH_MAX, z: 0, dist: 15.5 * this.fit * 1.08 }; }
  // a gentle drift towards the token that is moving (unless you moved the camera yourself lately)
  focusSeat(seat, sq = null) {
    if (!this.ess.follow || this.t - this.touchedAt < 8 || this.goal) return;
    const t = this.toks[seat];
    if (!t) return;
    const p = sq !== null ? squareInfo(sq) : { x: t.obj.position.x, z: t.obj.position.z };
    this.drift = { x: p.x * 0.3, z: 0.6 + p.z * 0.3 };
  }

  // ---------- intents ----------
  act(a) { if (this.paused) return; this.transport.send({ t: 'esAct', a }); sfx.playClick(); }
  say(i) { if (!ES_SAYS[i]) return; this.transport.send({ t: 'esSay', i }); this.toggleSays(false); }
  quit() { if (this.playing()) this.transport.send({ t: 'esQuit' }); }
  canResign() { return this.playing(); }

  // ---------- the HUD ----------
  buildHud() {
    const btn = (act, ic, label, cls = '') => `<button class="es-cbtn ${cls}" data-act="${act}" title="${esc(label)}">${icon(ic)}<span>${esc(label)}</span></button>`;
    this.root.innerHTML = `
      <div class="es-chips"></div>
      <div class="es-top"><b class="es-turn"></b><small class="es-time"></small></div>
      <div class="es-corner">${btn('says', 'bell', 'Quick messages')}${btn('chat', 'chat', 'Chat')}${btn('top', 'topview', 'Top view')}${btn('reset', 'recenter', 'Reset view')}${btn('menu', 'pause', 'Menu')}</div>
      <div class="es-says hidden">${ES_SAYS.map((t, i) => `<button data-say="${i}">${icon(SAY_ICONS[i])}<span>${esc(t)}</span></button>`).join('')}</div>
      <div class="es-bottom"><div class="es-prompt"></div><div class="es-actions"></div></div>
      <div class="es-panel hidden"></div>
      <div class="es-card hidden"></div>
      <div class="es-feed"></div>
      <div class="es-hint"></div>
      <div class="es-stamp"></div>
      <div class="es-big"></div>`;
    const q = (s) => this.root.querySelector(s);
    this.el = {
      chips: q('.es-chips'), turn: q('.es-turn'), time: q('.es-time'), says: q('.es-says'), prompt: q('.es-prompt'), actions: q('.es-actions'),
      panel: q('.es-panel'), card: q('.es-card'), feed: q('.es-feed'), hint: q('.es-hint'), big: q('.es-big'), stamp: q('.es-stamp'),
    };
    this.hudClick = (e) => {
      const b = e.target.closest('button, .es-chip');
      if (!b || this.paused) return;
      e.stopPropagation();
      const d = b.dataset;
      if (d.say != null) { this.say(Number(d.say)); return; }
      if (d.seat != null && b.classList.contains('es-chip')) { this.openPanel({ kind: 'player', seat: Number(d.seat) }); return; }
      this.hudAct(d.act, d);
    };
    this.root.addEventListener('click', this.hudClick);
    this.hudInput = (e) => {
      const el = e.target;
      if (!this.trade) return;
      if (el.dataset.cash) { this.trade[el.dataset.cash].cash = clamp(Math.floor(Number(el.value) || 0), 0, 1e6); this.renderPanel(true); }
    };
    this.root.addEventListener('input', this.hudInput);
    this.root.addEventListener('change', this.hudInput);
    // a button being pressed is never swapped for a new one under the finger (a bot's bid re-draws the auction panel): the
    // prompt waits until the press is over (its click comes first)
    this.hudHold = (e) => { if (e.target.closest('.es-prompt, .es-actions')) { this.held = performance.now(); } };
    this.hudFree = () => { if (!this.held) return; setTimeout(() => { this.held = 0; this.renderPrompt(); }, 0); };
    this.root.addEventListener('pointerdown', this.hudHold);
    window.addEventListener('pointerup', this.hudFree);
    window.addEventListener('pointercancel', this.hudFree);
  }
  hudAct(act, d = {}) {
    const v = this.v, me = this.st.me, sq = d.sq != null ? Number(d.sq) : -1;
    switch (act) {
      case 'says': this.toggleSays(); return;
      case 'chat': this.openChat(); return;
      case 'menu': if (this.onPause) this.onPause(); return;
      case 'top': this.topView(); sfx.playClick(); return;
      case 'reset': this.resetView(); sfx.playClick(); return;
      case 'roll': this.act({ k: 'roll' }); return;
      case 'end': this.act({ k: 'end' }); return;
      case 'buy': this.act({ k: 'buy' }); return;
      case 'decline': this.act({ k: 'decline' }); return;
      case 'jailpay': this.act({ k: 'jailpay' }); return;
      case 'jailcard': this.act({ k: 'jailcard' }); return;
      case 'pay': this.act({ k: 'pay' }); return;
      case 'bankrupt': if (this.sure(d, 'bankrupt')) this.act({ k: 'bankrupt' }); return;
      case 'build': this.act({ k: 'build', sq }); return;
      case 'sell': this.act({ k: 'sell', sq }); return;
      case 'mortgage': this.act({ k: 'mortgage', sq }); return;
      case 'unmortgage': this.act({ k: 'unmortgage', sq }); return;
      case 'bid': {
        const A = v.auction; if (!A) return;
        let amount = Number(d.amount);
        if (d.plus) amount = A.bid + Number(d.plus);
        if (d.custom) { const inp = this.root.querySelector('.es-bidin'); amount = Math.floor(Number(inp && inp.value) || 0); }
        this.act({ k: 'bid', amount });
        return;
      }
      case 'pass': this.act({ k: 'pass' }); return;
      case 'accept': this.act({ k: 'accept', id: Number(d.id) }); return;
      case 'reject': this.act({ k: 'reject', id: Number(d.id) }); return;
      case 'cancel': this.act({ k: 'cancel', id: Number(d.id) }); return;
      case 'props': this.openPanel(this.panel && this.panel.kind === 'props' ? null : { kind: 'props' }); return;
      case 'trade': this.startTrade(); return;
      case 'close': this.closePanel(); return;
      case 'deed': this.openPanel({ kind: 'deed', sq }); return;
      // the trade builder
      case 'tto': this.trade = this.newTrade(Number(d.to)); this.renderPanel(true); sfx.playClick(); return;
      case 'tprop': { const side = this.trade[d.side]; side.props.has(sq) ? side.props.delete(sq) : side.props.add(sq); this.renderPanel(true); sfx.playEs('tick'); return; }
      case 'tcash': { const side = this.trade[d.side], p = v.p[d.side === 'give' ? me : this.trade.to]; side.cash = clamp(side.cash + Number(d.n), 0, p.cash); this.renderPanel(true); sfx.playEs('tick'); return; }
      case 'tcard': { const side = this.trade[d.side], p = v.p[d.side === 'give' ? me : this.trade.to]; side.cards = (side.cards + 1) % (p.gf + p.gc + 1); this.renderPanel(true); sfx.playEs('tick'); return; }
      case 'tsend': {
        const T = this.trade; if (!T) return;
        this.act({ k: 'offer', to: T.to, give: this.side(T.give), get: this.side(T.get) });
        this.closePanel(); this.trade = null;
        return;
      }
    }
  }
  sure(d, key) {
    const b = this.root.querySelector(`[data-act="${key}"]`);
    if (!b) return false;
    if (b.classList.contains('sure')) { b.classList.remove('sure'); return true; }
    b.classList.add('sure'); b.querySelector('span').textContent = 'Sure? Tap again';
    clearTimeout(this.sureT);
    this.sureT = setTimeout(() => { if (b.isConnected) { b.classList.remove('sure'); b.querySelector('span').textContent = 'Go bankrupt'; } }, 4000);
    return false;
  }
  toggleSays(on = this.el.says.classList.contains('hidden')) { this.el.says.classList.toggle('hidden', !on); }

  renderHud() {
    if (!this.el) return;
    this.renderChips();
    this.renderTop();
    this.renderPrompt();
    this.renderPanel();
  }
  renderChips() {
    const v = this.v, s = this.st, cur = R.current(v);
    const html = s.seats.map((seat, i) => {
      const p = v.p[i];
      const on = s.ph === 'play' && !v.result && (cur.includes(i) || (!cur.length && v.turn === i));
      const tags = `${seat.bot ? '<small>bot</small>' : ''}${i === s.me ? '<small>you</small>' : ''}`;
      const marks = `${p.jail ? icon('lock') : ''}${p.gf + p.gc ? `${icon('key')}${p.gf + p.gc > 1 ? p.gf + p.gc : ''}` : ''}${seat.gone ? icon('warn') : ''}`;
      return `<div class="es-chip${on ? ' on' : ''}${p.out ? ' out' : ''}${seat.gone ? ' gone' : ''}" data-seat="${i}" style="--c:${seat.col}">
        <i class="es-tok">${icon(ES_TOKENS[seat.tok])}</i><b>${esc(seat.name)}</b>${tags}<span class="es-cash" data-cash="${i}">${p.out ? 'Out' : money(this.disp[i])}</span><span class="es-marks">${marks}</span></div>`;
    }).join('');
    if (html !== this.chipsHtml) { this.chipsHtml = html; this.el.chips.innerHTML = html; }
  }
  // the chips' cash counts smoothly towards the shown amounts
  stepCash(dt) {
    for (let i = 0; i < this.disp.length; i++) {
      const want = this.show.cash[i], d = want - this.disp[i];
      if (!d) continue;
      const step = Math.max(40, Math.abs(d) * 5) * dt;
      this.disp[i] = Math.abs(d) <= step ? want : this.disp[i] + Math.sign(d) * step;
      const el = this.el.chips.querySelector(`[data-cash="${i}"]`);
      if (el && !this.v.p[i].out) el.textContent = money(this.disp[i]);
    }
  }
  renderTop() {
    const v = this.v, s = this.st;
    let t;
    if (s.ph === 'wait') t = 'Getting ready…';
    else if (v.result) t = v.result.winner === s.me ? 'You win!' : `${esc(this.seatName(v.result.winner))} wins!`;
    else if (v.auction) t = `Auction: ${esc(SQUARES[v.auction.sq].name)}`;
    else if (v.debts.length) t = v.debts[0].seat === s.me ? 'You owe money' : `${esc(this.seatName(v.debts[0].seat))} is raising money`;
    else t = v.turn === s.me ? 'Your turn' : `${esc(this.seatName(v.turn))}'s turn`;
    this.el.turn.innerHTML = t;
    this.renderTimes();
  }
  renderTimes() {
    const s = this.st, since = performance.now() - this.tAt, bits = [];
    if (s.tl >= 0) bits.push(`${icon('clock')} ${mmss(s.tl - since)} left`);
    if (s.tt >= 0 && s.ts >= 0) bits.push(`${s.ts === s.me ? 'You have' : `${esc(this.seatName(s.ts))} has`} ${Math.max(0, Math.ceil((s.tt - since) / 1000))} s`);
    const html = bits.join(' · ');
    if (html !== this.timeHtml) { this.timeHtml = html; this.el.time.innerHTML = html; }
    // the auction's bar, offers' time left
    const bar = this.root.querySelector('.es-abar i');
    if (bar && s.al >= 0) bar.style.width = `${clamp((s.al - since) / 12000, 0, 1) * 100}%`;
    for (const el of this.root.querySelectorAll('[data-oleft]')) {
      const o = (s.ol || []).find(x => x[0] === Number(el.dataset.oleft));
      el.textContent = o ? `${Math.max(0, Math.ceil((o[1] - since) / 1000))} s` : '';
    }
  }
  // the prompt (what you are asked now) and the big buttons
  renderPrompt() {
    if (this.held && performance.now() - this.held < 1500) return;
    const v = this.v, s = this.st, me = s.me;
    const busy = this.busy(), playing = this.playing();
    let prompt = '', acts = '', kept = '';
    const big = (act, ic, label, cls = '', dis = false, extra = '') => `<button class="es-btn ${cls}" data-act="${act}"${extra}${dis ? ' disabled' : ''}>${icon(ic)}<span>${label}</span></button>`;
    if (s.ph === 'play' && !v.result) {
      const p = playing ? v.p[me] : null;
      const offerIn = playing && !v.auction ? v.offers.find(o => o.to === me) : null;
      const offerOut = playing ? v.offers.find(o => o.from === me) : null;
      // (an auction, a debt or an offer waits for the events before it, but once on screen it stays while bids etc. play)
      const keep = (k) => { if (busy && this.kept !== k) return false; kept = k; return true; };
      if (v.auction && keep('a' + v.auction.sq)) prompt = this.auctionHtml();
      else if (playing && v.debts.length && v.debts[0].seat === me && keep('d' + v.debts[0].amount + ':' + v.debts[0].to)) {
        const d = v.debts[0], short = d.amount - p.cash;
        prompt = `<div class="es-ask debt"><b>You owe ${money(d.amount)}</b><small>${d.to >= 0 ? `to ${esc(this.seatName(d.to))}` : 'to the bank'} for ${esc(WHY[d.why] || d.why)}. ${short > 0 ? `You need ${money(short)} more: sell houses or mortgage properties.` : 'You have the cash.'}</small>
          <div class="es-row">${big('pay', 'coin', `Pay ${money(d.amount)}`, 'go', short > 0)}${big('props', 'deed', 'Raise money')}${big('bankrupt', 'warn', 'Go bankrupt', 'bad')}</div></div>`;
      } else if (offerIn && keep('o' + offerIn.id)) prompt = this.offerHtml(offerIn);
      else if (this.myTurn() && !busy) {
        if (v.step === 'buy') {
          const q = v.buy, price = SQUARES[q].price;
          prompt = `<div class="es-ask buy">${this.deedHtml(q, true)}<div class="es-row">${big('buy', 'house', `Buy ${money(price)}`, 'go', p.cash < price)}${big('decline', 'gavel', 'Auction it')}</div>${p.cash < price ? '<small>Not enough cash: mortgage something first, or let it go to auction.</small>' : ''}</div>`;
        } else if (v.step === 'roll' && p.jail) {
          prompt = `<div class="es-ask jail"><b>You are in Jail</b><small>Roll doubles to get out (try ${p.jt + 1} of 3), pay $50, or use a card.</small><div class="es-row">${big('roll', 'dice', 'Roll for doubles', 'go')}${big('jailpay', 'coin', 'Pay $50', '', p.cash < 50)}${p.gf + p.gc ? big('jailcard', 'key', 'Use card') : ''}</div></div>`;
        } else if (v.step === 'roll') acts += big('roll', 'dice', 'Roll', 'go main');
        else if (v.step === 'end') acts += big('end', 'next', 'End turn', 'go main');
      }
      if (offerOut && !prompt) prompt = `<div class="es-ask small">Offer sent to ${esc(this.seatName(offerOut.to))} <span class="es-oleft" data-oleft="${offerOut.id}"></span>${big('cancel', 'resign', 'Take it back', 'small', false, ` data-id="${offerOut.id}"`)}</div>`;
      if (playing) acts += big('props', 'deed', 'My properties', 'side') + big('trade', 'swap', 'Trade', 'side', !!v.auction || !!offerOut || v.debts.some(d => d.seat === me));
      else if (me < 0) acts += '<span class="es-watch">You are watching</span>';
    }
    this.kept = kept;
    if (prompt !== this.promptHtml) {
      // (keep a bid being typed)
      const inp = this.root.querySelector('.es-bidin'), typed = inp && document.activeElement === inp ? inp.value : null;
      this.promptHtml = prompt; this.el.prompt.innerHTML = prompt;
      if (typed !== null) { const n = this.root.querySelector('.es-bidin'); if (n) { n.value = typed; n.focus(); } }
    }
    if (acts !== this.actsHtml) { this.actsHtml = acts; this.el.actions.innerHTML = acts; }
    this.renderTimes();
  }
  auctionHtml() {
    const v = this.v, A = v.auction, me = this.st.me, Q = SQUARES[A.sq];
    const can = this.playing() && !A.out[me], top = A.high === me;
    const cash = can ? v.p[me].cash : 0;
    const plus = (n) => `<button class="es-btn small" data-act="bid" data-plus="${n}"${A.bid + n > cash ? ' disabled' : ''}>+$${n}</button>`;
    const left = R.active(v).filter(i => !A.out[i]).map(i => esc(this.seatName(i))).join(', ');
    return `<div class="es-ask auction">${this.deedHtml(A.sq, true)}
      <div class="es-auc"><b>${icon('gavel')} Auction</b><div class="es-topbid">${A.high >= 0 ? `${money(A.bid)} <small>by ${esc(this.who(A.high))}</small>` : `<small>No bids yet (worth ${money(Q.price)})</small>`}</div>
      <div class="es-abar"><i></i></div><small>Still bidding: ${left}</small>
      ${can ? (top ? '<div class="es-row"><small>You have the top bid</small></div>' : `<div class="es-row">${plus(10)}${plus(50)}${plus(100)}</div>
      <div class="es-row"><input class="es-bidin" type="number" inputmode="numeric" min="${A.bid + 1}" max="${cash}" placeholder="${A.bid + 10}"><button class="es-btn small go" data-act="bid" data-custom="1">Bid</button><button class="es-btn small" data-act="pass">Pass</button></div>`) : this.st.me >= 0 ? '<small>You passed</small>' : ''}
      </div></div>`;
  }
  offerHtml(o) {
    const list = (x, owner) => {
      const bits = x.props.map(q => this.propChip(q)).concat(x.cash ? [`<span class="es-pc cash">${money(x.cash)}</span>`] : [], x.cards ? [`<span class="es-pc cash">${icon('key')} ${x.cards} Jail card${x.cards > 1 ? 's' : ''}</span>`] : []);
      return bits.length ? bits.join('') : '<small>nothing</small>';
    };
    return `<div class="es-ask offer"><b>${icon('swap')} ${esc(this.seatName(o.from))} offers you a trade</b> <span class="es-oleft" data-oleft="${o.id}"></span>
      <div class="es-cols"><div><small>You get</small>${list(o.give)}</div><div><small>You give</small>${list(o.get)}</div></div>
      <div class="es-row"><button class="es-btn go" data-act="accept" data-id="${o.id}">${icon('handshake')}<span>Accept</span></button><button class="es-btn" data-act="reject" data-id="${o.id}">${icon('resign')}<span>No thanks</span></button></div></div>`;
  }
  propChip(q, extra = '') {
    const Q = SQUARES[q], col = Q.type === 'street' ? GROUPS[Q.g].col : Q.type === 'station' ? '#5a66e8' : '#2fb4ff';
    return `<span class="es-pc" style="--g:${col}" ${extra}>${esc(Q.name)}${this.v.mort[q] ? ' <em>mortgaged</em>' : ''}</span>`;
  }
  // a square's card: its colour, price, rents, who owns it
  deedHtml(q, compact = false) {
    const Q = SQUARES[q], v = this.v;
    const own = v.own[q], b = v.bld[q];
    const head = Q.type === 'street' ? GROUPS[Q.g].col : Q.type === 'station' ? '#5a66e8' : Q.type === 'utility' ? '#2fb4ff' : Q.type === 'fortune' ? '#ff7ac0' : Q.type === 'council' ? '#ff9a2e' : '#ffc22e';
    let rows = '';
    if (Q.type === 'street') {
      const r = Q.rent;
      rows = `<li><span>Rent</span><b>${money(r[0])}</b></li><li><span>With the whole ${esc(GROUPS[Q.g].name)} group</span><b>${money(r[0] * 2)}</b></li>
        ${[1, 2, 3, 4].map(n => `<li class="${b === n ? 'now' : ''}"><span>With ${n} house${n > 1 ? 's' : ''}</span><b>${money(r[n])}</b></li>`).join('')}
        <li class="${b === 5 ? 'now' : ''}"><span>With a hotel</span><b>${money(r[5])}</b></li>
        ${compact ? '' : `<li class="sub"><span>Houses cost</span><b>${money(GROUPS[Q.g].house)} each</b></li><li class="sub"><span>A hotel costs</span><b>4 houses + ${money(GROUPS[Q.g].house)}</b></li>`}`;
    } else if (Q.type === 'station') rows = R.STATION_RENT.map((r, n) => `<li><span>${n ? `${n + 1} stations owned` : 'Rent'}</span><b>${money(r)}</b></li>`).join('');
    else if (Q.type === 'utility') rows = '<li><span>One utility owned</span><b>4 × the dice</b></li><li><span>Both owned</span><b>10 × the dice</b></li>';
    else rows = `<li class="txt">${esc({ start: 'Collect $200 every time you pass or land here.', jail: 'In Jail: roll doubles, pay $50 or use a card to get out. Otherwise you are just visiting.', park: v.opts && v.opts.park ? `A free rest. House rule on: taxes and fines pile up here (${money(v.pot)} now) and whoever lands here takes them.` : 'A free rest in the park.', gojail: 'Go straight to Jail. Do not pass Start, do not collect $200.', tax: `Pay $${Q.tax} to the bank.`, fortune: 'Take a Fortune card.', council: 'Take a Council card.' }[Q.type] || '')}</li>`;
    if (R.isProp(q) && !compact) rows += `<li class="sub"><span>Mortgage value</span><b>${money(R.mortgageOf(q))}</b></li>`;
    const owner = R.isProp(q) ? (own >= 0 ? `<div class="es-owner" style="--c:${this.seatCol(own)}">Owned by <b>${esc(this.who(own))}</b>${v.mort[q] ? ' · mortgaged' : ''}${b ? ` · ${b === 5 ? 'a hotel' : `${b} house${b > 1 ? 's' : ''}`}` : ''}</div>` : `<div class="es-owner">For sale: ${money(Q.price)}</div>`) : '';
    return `<div class="es-deed${compact ? ' compact' : ''}"><div class="es-dhead" style="--g:${head}"><b>${esc(Q.name)}</b>${R.isProp(q) ? `<small>${money(Q.price)}</small>` : ''}</div><ul>${rows}</ul>${owner}</div>`;
  }

  // ---------- panels: My properties, a player, a square, the trade builder ----------
  openPanel(p) {
    this.panel = p;
    this.panelHtml = null;
    if (!p) { this.closePanel(); return; }
    this.el.panel.classList.remove('hidden');
    this.el.panel.classList.remove('pop'); void this.el.panel.offsetWidth; this.el.panel.classList.add('pop');
    this.renderPanel(true);
    sfx.playEs('card', 0.6);
  }
  closePanel() { this.panel = null; this.panelHtml = null; this.el.panel.classList.add('hidden'); if (this.trade && !this.trade.sent) this.trade = null; }
  renderPanel(force = false) {
    const p = this.panel;
    if (!p) return;
    const v = this.v, me = this.st.me;
    let html = '';
    const x = '<button class="es-x" data-act="close" title="Close">✕</button>';
    if (p.kind === 'deed') {
      const mine = this.playing() && v.own[p.sq] === me;
      html = `${x}${this.deedHtml(p.sq)}${mine ? `<div class="es-row">${this.manageBtns(p.sq)}</div>` : ''}`;
    } else if (p.kind === 'props' || p.kind === 'player') {
      const seat = p.kind === 'props' ? me : p.seat;
      if (seat < 0 || !v.p[seat]) { this.closePanel(); return; }
      const P = v.p[seat], mine = seat === me && this.playing();
      const owned = R.PROPS.filter(q => v.own[q] === seat);
      const groups = [...GROUPS.map((G, g) => ({ name: G.name, col: G.col, sq: G.sq.filter(q => v.own[q] === seat), full: R.ownsGroup(v, seat, g) })),
        { name: 'Stations', col: '#5a66e8', sq: R.STATIONS.filter(q => v.own[q] === seat) }, { name: 'Utilities', col: '#2fb4ff', sq: R.UTILITIES.filter(q => v.own[q] === seat) }].filter(G => G.sq.length);
      html = `${x}<h3 style="--c:${this.seatCol(seat)}"><i class="es-tok">${icon(ES_TOKENS[this.st.seats[seat].tok])}</i>${mine ? 'My properties' : esc(this.seatName(seat))}</h3>
        <div class="es-sum"><span>${icon('coin')} ${money(P.cash)} cash</span><span>${icon('bank')} worth ${money(R.worth(v, seat))}</span>${P.gf + P.gc ? `<span>${icon('key')} ${P.gf + P.gc} Get out of Jail card${P.gf + P.gc > 1 ? 's' : ''}</span>` : ''}${P.jail ? `<span>${icon('lock')} in Jail</span>` : ''}</div>
        ${owned.length ? groups.map(G => `<div class="es-grp" style="--g:${G.col}"><div class="es-grph"><i></i>${esc(G.name)}${G.full ? ' <small>whole group</small>' : ''}</div>
          ${G.sq.map(q => `<div class="es-prow${v.mort[q] ? ' mort' : ''}"><button class="es-pname" data-act="deed" data-sq="${q}">${esc(SQUARES[q].name)}</button><span class="es-hs">${this.houseDots(q)}</span>${mine ? `<span class="es-pbtns">${this.manageBtns(q, true)}</span>` : `<span class="es-rent">${v.mort[q] ? 'mortgaged' : `rent ${money(R.rentOf(v, q))}${SQUARES[q].type === 'utility' ? ' (with 7)' : ''}`}</span>`}</div>`).join('')}</div>`).join('') : '<p class="es-none">No properties yet.</p>'}
        ${mine ? `<p class="es-tip">Build evenly across a whole colour group. Houses sell back for half. Mortgages pay half the price; paying one off costs 10 % more. The bank has ${v.bank.houses} houses and ${v.bank.hotels} hotels left.</p>` : ''}`;
    } else if (p.kind === 'trade') html = this.tradeHtml();
    if (!force && html === this.panelHtml) return;
    this.panelHtml = html;
    this.el.panel.innerHTML = html;
    this.el.panel.dataset.kind = p.kind;
  }
  houseDots(q) {
    const b = this.v.bld[q];
    if (SQUARES[q].type !== 'street') return '';
    if (b === 5) return `<i class="es-hotel">${icon('city')}</i>`;
    return [0, 1, 2, 3].map(k => `<i class="es-hdot${k < b ? ' on' : ''}"></i>`).join('');
  }
  // build / sell / mortgage buttons for one of my properties (with the reason when one can't be pressed)
  manageBtns(q, small = false) {
    const v = this.v, me = this.st.me, Q = SQUARES[q];
    const busy = !!v.auction;
    const out = [];
    const b = (act, ic, label, why) => `<button class="es-btn ${small ? 'tiny' : 'small'}" data-act="${act}" data-sq="${q}" title="${esc(why || label)}"${why || busy ? ' disabled' : ''}>${icon(ic)}<span>${label}</span></button>`;
    if (Q.type === 'street') {
      const indebt = v.debts.some(d => d.seat === me);
      out.push(b('build', 'house', `${v.bld[q] === 4 ? 'Hotel' : 'House'} ${money(GROUPS[Q.g].house)}`, indebt ? 'Pay what you owe first' : R.buildProblem(v, me, q)));
      if (v.bld[q]) out.push(b('sell', 'coin', `Sell +${money(GROUPS[Q.g].house / 2)}`, R.sellProblem(v, me, q)));
    }
    if (v.mort[q]) out.push(b('unmortgage', 'unlock', `Pay off ${money(R.unmortgageCost(q))}`, v.p[me].cash < R.unmortgageCost(q) ? 'Not enough cash' : null));
    else out.push(b('mortgage', 'lock', `Mortgage +${money(R.mortgageOf(q))}`, R.mortgageProblem(v, me, q)));
    return out.join('');
  }
  // the trade builder: pick a player, then what each side gives
  startTrade() {
    const v = this.v, me = this.st.me;
    if (!this.playing() || v.auction) return;
    const others = R.active(v).filter(i => i !== me);
    if (!others.length) return;
    this.trade = others.length === 1 ? this.newTrade(others[0]) : { to: -1 };
    this.openPanel({ kind: 'trade' });
  }
  newTrade(to) { return { to, give: { cash: 0, props: new Set(), cards: 0 }, get: { cash: 0, props: new Set(), cards: 0 } }; }
  side(x) { return { cash: x.cash | 0, props: [...x.props], cards: x.cards | 0 }; }
  tradeHtml() {
    const v = this.v, me = this.st.me, T = this.trade;
    const x = '<button class="es-x" data-act="close" title="Close">✕</button>';
    if (!T) return x;
    const others = R.active(v).filter(i => i !== me);
    const pick = `<div class="es-row es-tpick">${others.map(i => `<button class="es-btn small${T.to === i ? ' sel' : ''}" data-act="tto" data-to="${i}" style="--c:${this.seatCol(i)}"><i class="es-dot"></i><span>${esc(this.seatName(i))}</span></button>`).join('')}</div>`;
    if (T.to < 0) return `${x}<h3>${icon('swap')} Trade with…</h3>${pick}`;
    const col = (key, seat, title) => {
      const P = v.p[seat], S = T[key];
      const props = R.PROPS.filter(q => v.own[q] === seat);
      return `<div class="es-tcol"><b>${title}</b>
        <div class="es-tprops">${props.length ? props.map(q => R.tradeable(v, q) ? `<button class="es-pc${S.props.has(q) ? ' sel' : ''}" style="--g:${SQUARES[q].type === 'street' ? GROUPS[SQUARES[q].g].col : SQUARES[q].type === 'station' ? '#5a66e8' : '#2fb4ff'}" data-act="tprop" data-side="${key}" data-sq="${q}">${esc(SQUARES[q].name)}${v.mort[q] ? ' <em>mortgaged</em>' : ''}</button>` : `<span class="es-pc off" title="Sell the buildings in this group first">${esc(SQUARES[q].name)}</span>`).join('') : '<small>No properties</small>'}</div>
        <div class="es-tcash"><span>${icon('coin')}</span><button class="es-btn tiny" data-act="tcash" data-side="${key}" data-n="-50">-50</button><input type="number" inputmode="numeric" min="0" max="${P.cash}" value="${S.cash}" data-cash="${key}"><button class="es-btn tiny" data-act="tcash" data-side="${key}" data-n="50">+50</button><small>of ${money(P.cash)}</small></div>
        ${P.gf + P.gc ? `<button class="es-btn tiny${S.cards ? ' sel' : ''}" data-act="tcard" data-side="${key}">${icon('key')}<span>${S.cards} of ${P.gf + P.gc} Jail card${P.gf + P.gc > 1 ? 's' : ''}</span></button>` : ''}</div>`;
    };
    const why = R.offerProblem(v, me, T.to, this.side(T.give), this.side(T.get));
    return `${x}<h3>${icon('swap')} Trade with ${esc(this.seatName(T.to))}</h3>${others.length > 1 ? pick : ''}
      <div class="es-cols">${col('give', me, 'You give')}${col('get', T.to, `${esc(this.seatName(T.to))} gives`)}</div>
      <div class="es-row">${why ? `<small class="es-why">${esc(why)}</small>` : ''}<button class="es-btn go" data-act="tsend"${why ? ' disabled' : ''}>${icon('handshake')}<span>Send offer</span></button></div>`;
  }

  // ---------- little shows ----------
  showCard(e) {
    sfx.playEs('card');
    const el = this.el.card;
    el.className = `es-card ${e.deck === 'f' ? 'fortune' : 'council'}`;
    el.innerHTML = `<div class="es-cin"><div class="es-cback">${icon(e.deck === 'f' ? 'star' : 'bank')}<b>${R.DECK_NAMES[e.deck]}</b></div><div class="es-cface"><small>${R.DECK_NAMES[e.deck]}</small><p>${esc(e.text)}</p><span>${esc(this.who(e.seat))}</span></div></div>`;
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.cardT);
    this.cardT = setTimeout(() => el.classList.add('hidden'), 2300);
  }
  floatOn(seat, text, dir) {
    const chip = this.el.chips.querySelector(`.es-chip[data-seat="${seat}"]`);
    if (!chip) return;
    const f = document.createElement('span');
    f.className = `es-float ${dir}`; f.textContent = text;
    chip.appendChild(f);
    setTimeout(() => f.remove(), 1500);
  }
  chipSay(seat, i) {
    const chip = this.el.chips.querySelector(`.es-chip[data-seat="${seat}"]`);
    if (!chip || seat < 0) return;
    const f = document.createElement('span');
    f.className = 'es-bubble'; f.innerHTML = `${icon(SAY_ICONS[i] || 'chat')} ${esc(ES_SAYS[i] || '')}`;
    chip.appendChild(f);
    setTimeout(() => f.remove(), 2600);
  }
  stamp(text, col) {
    const el = this.el.stamp;
    el.textContent = text; el.style.setProperty('--c', col);
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  }
  gavelBounce() { const g = this.root.querySelector('.es-auc b'); if (g) { g.classList.remove('bump'); void g.offsetWidth; g.classList.add('bump'); } }
  feed(html, secs = 8) {
    const line = document.createElement('div');
    line.className = 'es-line'; line.innerHTML = html;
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
    const why = ES_REASONS[r.reason] || '';
    if (r.winner === this.st.me) { this.flash('You win!', why); sfx.playEs('win'); }
    else { this.flash(`${this.seatName(r.winner)} wins!`, why); sfx.playEs(this.st.me >= 0 ? 'trombone' : 'win', 0.7); }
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
        if (!P.has(e.pointerId)) return;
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
        if (!moved && e.type === 'pointerup' && (button === 0 || e.pointerType !== 'mouse')) this.tap(pos(e));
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
          else if (this.panel) this.closePanel();
          else if (this.onPause) this.onPause();
          return;
        }
        if (e.code === 'Enter' || e.code === 'KeyY') { e.preventDefault(); this.openChat(); return; }
        if (e.code === 'KeyG') { this.toggleSays(); return; }
        if (!this.el.says.classList.contains('hidden') && /^Digit[1-8]$/.test(e.code)) { this.say(Number(e.code.slice(5)) - 1); return; }
        if (e.code === 'Space') { e.preventDefault(); this.mainKey(); return; }
        if (e.code === 'KeyB') { if (this.myTurn() && this.v.step === 'buy' && !this.busy()) this.act({ k: 'buy' }); return; }
        if (e.code === 'KeyN') { if (this.myTurn() && this.v.step === 'buy' && !this.busy()) this.act({ k: 'decline' }); return; }
        if (e.code === 'KeyP') { this.hudAct('props'); return; }
        if (e.code === 'KeyT') { this.startTrade(); return; }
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
  // Space: the obvious next step (roll, end the turn, pay a debt you can pay)
  mainKey() {
    const v = this.v, me = this.st.me;
    if (!this.playing() || this.busy()) return;
    if (v.debts.length && v.debts[0].seat === me && v.p[me].cash >= v.debts[0].amount) { this.act({ k: 'pay' }); return; }
    if (!this.myTurn()) return;
    if (v.step === 'roll') this.act({ k: 'roll' });
    else if (v.step === 'end') this.act({ k: 'end' });
  }
  tap(p) {
    if (this.paused) return;
    this.toggleSays(false);
    const hit = this.hitAt(p.x, p.y);
    const q = hit ? squareAt(hit.x, hit.z) : -1;
    if (q >= 0) this.openPanel({ kind: 'deed', sq: q });
    else if (this.panel) this.closePanel();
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
    // (dt: smoothing, at most 0.1 s a frame; real: the events and their animations follow real time even on a slow device)
    const real = Math.min(2, Math.max(0, (ts - this.last) / 1000)), dt = Math.min(0.1, real);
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
      const a = 1 - Math.exp(-dt * 1.6);
      c.x += (this.drift.x - c.x) * a; c.z += (this.drift.z - c.z) * a;
    }
    this.placeCamera();
    this.stepQueue(real);
    this.tw.step(real);
    // tokens glide to their spots, blink, breathe
    for (const t of this.toks) {
      if (!t.obj.visible) continue;
      if (!t.anim) {
        const a = 1 - Math.exp(-dt * 10);
        t.obj.position.x += (t.tx - t.obj.position.x) * a;
        t.obj.position.z += (t.tz - t.obj.position.z) * a;
        t.obj.position.y += (BOARD.TOP - t.obj.position.y) * a;
        let dy = t.tyaw - t.obj.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        t.obj.rotation.y += dy * a;
      }
      t.blink -= dt;
      const eyes = t.obj.userData.eyes;
      if (t.blink < 0) { const k = Math.min(1, -t.blink / 0.14); for (const e of eyes) e.scale.y = 1 - Math.sin(Math.PI * k) * 0.9; if (k >= 1) t.blink = 2 + Math.random() * 4; }
    }
    this.world.update(this.t, dt);
    this.envT = (this.envT || 0) - dt;
    if (this.envT <= 0) { this.envT = 1; metalEnv(this.scene, this.metalEnv); }
    this.stepCash(dt);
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
    this.root.removeEventListener('input', this.hudInput); this.root.removeEventListener('change', this.hudInput);
    this.root.removeEventListener('pointerdown', this.hudHold); window.removeEventListener('pointerup', this.hudFree); window.removeEventListener('pointercancel', this.hudFree);
    clearTimeout(this.bigT); clearTimeout(this.hintT); clearTimeout(this.sureT); clearTimeout(this.cardT);
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
    this.root.classList.remove('es-narrow');
    document.body.classList.remove('es-mode');
    this.tw.finish();
    this.scene.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.world.dispose();
    if (this.post) this.post.dispose();
    if (this.metalEnv) this.metalEnv.dispose();
    this.renderer.dispose();
    cv.remove();
  }
}
