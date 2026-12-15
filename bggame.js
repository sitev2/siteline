// Board Games: the game on your screen. A cosy table in a dim room (bgview.js) with one game on it: chess
// (bgchess.js), checkers (bgcheck.js) or Connect 4 (bgc4.js); Battleship and Estates come later. You turn the camera
// round the table (drag / one finger), zoom (wheel / pinch), move it (right drag / two fingers), Top view and Reset
// buttons; a tap (a click, or a finger that hardly moved) picks a piece / square / column. A game controller: right
// stick turns the camera, D-pad moves a cursor, A picks, B lets go.
// Everything is decided by the host (bghost.js): this sends intents ({t:'bgAct', a}) and draws what it is told.
// Its HUD: the #bgm root and its bg-* ids / classes (style.css).
import * as THREE from 'three';
import { buildRoom, Anims, BOARD_TOP } from './bgview.js';
import { ChessView } from './bgchess.js';
import { CheckersView } from './bgcheck.js';
import { C4View } from './bgc4.js';
import { ShipsView } from './bgships.js';
import { BG_SAYS, BG_REASONS } from './bghost.js';
import { PostFX } from './post.js';
import { resolveGraphics } from './graphics.js';
import { skyEnv, metalEnv } from './envmap.js';
import { icon } from './icons.js';
import * as sfx from './audio.js';

const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mmss = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const DRAG = 7;                              // px a finger / the mouse may move and still be a tap
const PITCH_MIN = 0.12, PITCH_MAX = 1.5;     // never under the table, never past straight down
const DIST_MIN = 5, DIST_MAX = 34;

export const BG_NAMES = { chess: 'Chess', check: 'Checkers', c4: 'Connect 4', ships: 'Battleship', estates: 'Estates' };
// each game's seat colours and names on the screen
const SIDES = {
  chess: [['White', '#f2ead6'], ['Black', '#3a332e']],
  check: [['Red', '#d33a2c'], ['Ivory', '#ece2c6']],
  c4: [['Red', '#d8342c'], ['Yellow', '#f2c230']],
  ships: [['Blue fleet', '#4a8fd8'], ['Orange fleet', '#d86a3a']],
};
const VIEWS = { chess: ChessView, check: CheckersView, c4: C4View, ships: ShipsView };
export const BG_SETTINGS_DEFAULTS = { autoQueen: false, showLegal: true, pieces: 'classic', board: 'wood', camSens: 1 };

export class BoardGame {
  constructor({ transport, myId, roster, practice, settings, quality, onPause, bg }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings; this.onPause = onPause;
    this.bgMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.input = { enabled: true, requestLock() {}, destroy() {} };
    this.bgs = { ...BG_SETTINGS_DEFAULTS, ...(settings.bgs || {}) };
    this.st = bg;
    this.game = bg.g;
    this.n = bg.n;
    this.fxWait = [];

    // ---- renderer (as the rest of the game) ----
    const G = this.gfx = quality && typeof quality === 'object' ? quality : resolveGraphics(null, !!settings.touch);
    const usePost = G.bloom || G.look || G.aa === 'fxaa';
    this.nativeAA = G.aa === 'msaa' && !usePost;
    this.renderer = new THREE.WebGLRenderer({ antialias: this.nativeAA, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(this.basePR(G));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);
    this.setShadows(G);
    this.renderer.autoClear = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.post = usePost ? new PostFX(this.renderer, { ao: false, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'game-canvas';
    this.canvas.classList.add('bg-canvas');
    document.getElementById('stage').appendChild(this.canvas);
    this.scene = new THREE.Scene();
    this.metalEnv = skyEnv(this.renderer);          // (reflections for the metal parts only: envmap.js)
    this.scene.background = new THREE.Color(0x140e0a);
    this.scene.fog = new THREE.Fog(0x140e0a, 45, 110);
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 300);

    // ---- the room, the game ----
    this.room = buildRoom(G);
    this.scene.add(this.room.group);
    this.anims = new Anims();
    this.view = new (VIEWS[this.game] || ChessView)(this);
    this.ray = new THREE.Raycaster();
    this.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_TOP);

    // ---- the screen ----
    this.root = document.getElementById('bgm');
    this.root.classList.remove('hidden');
    document.body.classList.add('bg-mode');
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
      this.root.classList.toggle('bg-narrow', w < 760 || h < 500);
      // a narrow screen sees the board from a little further away
      this.fit = w / h < 1.2 ? 1.35 : 1;
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);

    // ---- the camera: what it looks at, how it is turned, how high, how far ----
    this.cam = { ...this.view.camDefault(this.st.me) };
    this.cam.dist *= this.fit;
    this.goal = null;
    this.view.setState(this.st, []);
    this.renderHud();
    this.placeCamera();

    sfx.setRoom('house');
    this.last = performance.now();
    this.t = 0;
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.wasMine = this.myTurn();
    if (this.st.ph === 'wait') this.flash(BG_NAMES[this.game], this.st.me >= 0 ? `You play ${this.sideName(this.st.me)}` : 'You are watching');
  }

  basePR(G = this.gfx) { return Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))); }
  setShadows(G) {
    const R = this.renderer;
    R.shadowMap.enabled = G.shadows !== 'off';
    R.shadowMap.type = G.shadows === 'high' || G.shadows === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  }
  onLoaded() { this.transport.send({ t: 'bgReady' }); }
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
    if (changed('shadows') || changed('modelDetail')) this.rebuild();
  }
  // the room and the pieces again (graphics or the board-game settings changed)
  rebuild() {
    this.anims.finish();
    this.scene.remove(this.room.group); this.room.dispose();
    this.setShadows(this.gfx);
    this.room = buildRoom(this.gfx);
    this.scene.add(this.room.group);
    const old = this.view;
    old.dispose();
    this.view = new (VIEWS[this.game] || ChessView)(this);
    if (old.local && this.view.local) this.view.local = old.local;   // Battleship: the fleet being set up stays
    this.vbHtml = null;
    this.view.setState(this.st, []);
    this.scene.traverse(o => { if (o.material) for (const m of [].concat(o.material)) m.needsUpdate = true; });
  }
  // Settings → Board games changed while playing
  applyBgSettings(bgs) {
    const was = this.bgs;
    this.bgs = { ...BG_SETTINGS_DEFAULTS, ...(bgs || {}) };
    if (was.pieces !== this.bgs.pieces || was.board !== this.bgs.board) this.rebuild();
    else this.view.drawMarks && this.view.drawMarks();
  }

  // ---------- who is who ----------
  sideName(seat) { const s = SIDES[this.game]; return s && s[seat] ? s[seat][0] : `Player ${seat + 1}`; }
  sideCol(seat) { const s = SIDES[this.game]; return s && s[seat] ? s[seat][1] : '#ffffff'; }
  seatName(seat) { const s = this.st.seats[seat]; return s ? s.name : '?'; }
  turnSeat() { const v = this.st.v; if (!v || this.st.ph !== 'play' || this.st.result) return -1; if (this.view && this.view.turnSeat) return this.view.turnSeat(v); return this.game === 'chess' ? (v.turn === 'w' ? 0 : 1) : v.turn; }
  myTurn() { return this.st.me >= 0 && this.turnSeat() === this.st.me; }

  // ---------- messages from the host ----------
  onMessage(m) {
    switch (m.t) {
      case 'bg': {
        if (m.n < this.n) return;
        const gap = m.n > this.n + 1 && !this.fxWait.some(e => e.n === m.n - 1);
        const fx = this.fxWait.filter(e => e.n === m.n);
        this.fxWait = this.fxWait.filter(e => e.n > m.n);
        this.applyState(m.s, gap ? [] : fx);
        return;
      }
      case 'bgfx': this.fxWait.push(m); if (this.fxWait.length > 40) this.fxWait.shift(); return;
      case 'bgt': {
        if (m.c) this.st.clock = m.c;
        this.st.run = m.run; this.st.left = m.left; this.st.dseat = m.dseat;
        this.clockAt = performance.now();
        return;
      }
      case 'bgEv': this.event(m); return;
      case 'bgNo':
        this.hint(m.text || 'Not allowed');
        sfx.playBg('click', 0.6);
        // the screen may be out of step: ask for the state again
        if (m.n && m.n !== this.n) this.transport.send({ t: 'bgSync' });
        return;
      case 'chat': if (this.settings.showChat !== false) this.feed(`<b>${esc(m.name)}:</b> ${esc(m.text)}`, 9); return;
      case 'roster': this.roster = m.roster || this.roster; return;
    }
  }
  applyState(s, fx) {
    const was = this.st;
    this.st = s; this.n = s.n;
    this.clockAt = performance.now();
    for (const e of fx) this.effect(e);
    this.view.setState(s, fx);
    // the first move of a new turn: a chime when it is yours
    const mine = this.myTurn();
    if (mine && !this.wasMine && s.ph === 'play') { sfx.playBg('turn'); this.hint('Your turn'); }
    this.wasMine = mine;
    if (was.ph !== 'play' && s.ph === 'play' && was.ph === 'wait') this.flash('Go!', s.me >= 0 ? `You play ${this.sideName(s.me)}` : 'You are watching');
    if (s.result && !was.result) this.showResult(s.result);
    if (s.offer >= 0 && s.offer !== s.me && s.me >= 0 && was.offer !== s.offer) this.showOffer(true);
    if (s.offer < 0) this.showOffer(false);
    this.renderHud();
  }
  // sounds for what happened
  effect(e) {
    switch (e.k) {
      case 'move':
        if (this.game === 'chess') sfx.playBg(e.castle ? 'castle' : e.cap ? 'capture' : 'click');
        else sfx.playBg(e.cap ? 'capture' : 'click');
        if (e.check) setTimeout(() => sfx.playBg('check'), 220);
        return;
      case 'offer': if (e.seat !== this.st.me) this.feed(`${esc(this.seatName(e.seat))} offers a draw`, 6); else this.feed('You offered a draw', 5); return;
      case 'declined': this.feed(`${e.seat === this.st.me ? 'You' : esc(this.seatName(e.seat))} declined the draw`, 6); return;
      case 'resign': this.feed(`${esc(this.seatName(e.seat))} resigned`, 8); return;
      case 'flag': this.feed(`${esc(this.seatName(e.seat))} ran out of time`, 8); return;
      // Battleship
      case 'ready': if (e.seat !== this.st.me) this.feed(`${esc(this.seatName(e.seat))}'s fleet is ready`, 6); return;
      case 'unready': if (e.seat !== this.st.me) this.feed(`${esc(this.seatName(e.seat))} is moving their ships`, 6); return;
      case 'battle': this.flash('Battle!', `${this.seatName(0)} fires first`); return;
      case 'shot': {
        const me = this.st.me, mine = e.by === me, theirs = me >= 0 && e.by !== me;
        // the result shows once the shell lands
        setTimeout(() => {
          if (!this.running) return;
          if (mine) this.hint(e.sunk >= 0 ? `You sank their ${e.name}!` : e.hit ? 'Hit!' : 'Miss');
          else if (theirs && e.hit) this.hint(e.sunk >= 0 ? `They sank your ${e.name}` : 'They hit one of your ships');
          if (e.sunk >= 0) this.feed(mine ? `You sank their ${esc(e.name)}` : theirs ? `${esc(this.seatName(e.by))} sank your ${esc(e.name)}` : `${esc(this.seatName(e.by))} sank ${esc(this.seatName(1 - e.by))}'s ${esc(e.name)}`, 7);
        }, 700);
        return;
      }
    }
  }
  event(e) {
    switch (e.k) {
      case 'go': return;
      case 'say': {
        const text = BG_SAYS[e.i] || '';
        this.feed(`<b>${esc(e.name || 'Someone')}:</b> ${esc(text)}`, 7);
        sfx.playClick();
        return;
      }
      case 'left': this.feed(`${esc(e.name)} left. ${e.wait ? `They have ${e.wait} s to come back.` : ''}`, 8); return;
      case 'back': this.feed(`${esc(e.name)} is back`, 6); return;
      case 'took': this.feed(`${esc(e.name)} took a seat`, 6); return;
      case 'timeout': this.feed(`Time up: a move was made for ${esc(this.seatName(e.seat))}`, 6); return;
    }
  }
  showResult(r) {
    const why = BG_REASONS[r.reason] || r.reason;
    if (r.winner < 0) { this.flash('Draw', why); sfx.playBg('lose', 0.5); return; }
    const me = this.st.me;
    const who = this.seatName(r.winner);
    if (me === r.winner) { this.flash('You win!', why); sfx.playBg('win'); }
    else if (me >= 0) { this.flash('You lose', why); sfx.playBg('lose'); }
    else { this.flash(`${who} wins`, why); sfx.playBg('win', 0.6); }
  }

  // ---------- intents ----------
  act(a) { if (this.paused) return; this.transport.send({ t: 'bgAct', a }); }
  sfx(kind) { sfx.playBg(kind, 0.7); }
  resign() { if (this.st.me >= 0 && this.st.ph === 'play' && !this.st.result) this.transport.send({ t: 'bgResign' }); }
  canResign() { return this.st.me >= 0 && this.st.ph === 'play' && !this.st.result; }

  // ---------- the HUD ----------
  buildHud() {
    const btn = (act, ic, label, cls = '') => `<button class="bg-btn ${cls}" data-act="${act}" title="${esc(label)}">${icon(ic)}<span>${esc(label)}</span></button>`;
    const drawOk = this.game === 'chess' || this.game === 'check';
    this.root.innerHTML = `
      <div class="bg-top">
        <div class="bg-player" data-seat="1"></div>
        <div class="bg-turn"></div>
        <div class="bg-player" data-seat="0"></div>
      </div>
      <div class="bg-corner">
        ${btn('says', 'bell', 'Quick messages')}${btn('chat', 'chat', 'Chat')}${btn('menu', 'pause', 'Menu')}
      </div>
      <div class="bg-says hidden">${BG_SAYS.map((t, i) => `<button data-say="${i}">${esc(t)}</button>`).join('')}</div>
      <div class="bg-btns">
        <span class="bg-vbtns"></span>
        ${btn('top', 'topview', 'Top view')}${btn('reset', 'recenter', 'Reset')}
        ${drawOk ? btn('moves', 'moves', 'Moves') : ''}
        ${drawOk ? btn('draw', 'handshake', 'Offer draw', 'bg-seat-only') : ''}
        ${btn('resign', 'resign', 'Resign', 'bg-seat-only')}
      </div>
      <div class="bg-moves hidden"><div class="bg-moves-h">Moves</div><ol></ol></div>
      <div class="bg-offer hidden"><div>Your opponent offers a draw</div><button data-draw="yes">Accept</button><button data-draw="no">Decline</button></div>
      <div class="bg-choose hidden"></div>
      <div class="bg-feed"></div>
      <div class="bg-hint"></div>
      <div class="bg-big"></div>`;
    const q = (s) => this.root.querySelector(s);
    this.el = {
      top: q('.bg-top'), turn: q('.bg-turn'), p: [q('.bg-player[data-seat="0"]'), q('.bg-player[data-seat="1"]')],
      says: q('.bg-says'), moves: q('.bg-moves'), list: q('.bg-moves ol'), offer: q('.bg-offer'), choose: q('.bg-choose'),
      feed: q('.bg-feed'), hint: q('.bg-hint'), big: q('.bg-big'), vbtns: q('.bg-vbtns'), resign: q('[data-act="resign"]'), draw: q('[data-act="draw"]'),
    };
    this.hudClick = (e) => {
      const b = e.target.closest('button');
      if (!b || this.paused) return;
      e.stopPropagation();
      if (b.dataset.say != null) { this.say(Number(b.dataset.say)); return; }
      if (b.dataset.draw) { this.transport.send({ t: 'bgDraw', k: b.dataset.draw }); this.showOffer(false); sfx.playClick(); return; }
      if (b.dataset.pick != null) { const cb = this.chooseCb; this.closeChoose(); if (cb) cb(b.dataset.pick); return; }
      switch (b.dataset.act) {
        case 'says': this.toggleSays(); return;
        case 'chat': this.openChat(); return;
        case 'menu': if (this.onPause) this.onPause(); return;
        case 'top': this.topView(); sfx.playClick(); return;
        case 'reset': this.resetView(); sfx.playClick(); return;
        case 'moves': this.el.moves.classList.toggle('hidden'); this.renderMoves(); sfx.playClick(); return;
        case 'draw': if (this.canResign()) { this.transport.send({ t: 'bgDraw', k: 'offer' }); sfx.playClick(); } return;
        case 'resign': this.askResign(); return;
        case 'choose-x': this.closeChoose(); return;
        default: if (this.view.hudAct) this.view.hudAct(b.dataset.act);
      }
    };
    this.root.addEventListener('click', this.hudClick);
    // nothing on the HUD lets a pointer through to the board underneath
    this.stopHud = (e) => e.stopPropagation();
  }
  askResign() {
    if (!this.canResign()) return;
    const b = this.el.resign;
    if (b.classList.contains('sure')) { clearTimeout(this.sureT); b.classList.remove('sure'); b.querySelector('span').textContent = 'Resign'; this.resign(); return; }
    b.classList.add('sure'); b.querySelector('span').textContent = 'Sure?';
    sfx.playClick();
    clearTimeout(this.sureT);
    this.sureT = setTimeout(() => { b.classList.remove('sure'); b.querySelector('span').textContent = 'Resign'; }, 4000);
  }
  showOffer(on) { this.el.offer.classList.toggle('hidden', !on); if (on) sfx.playBg('card', 0.6); }
  // a small chooser (the pawn's promotion): options [[value, label, icon]]
  choose(title, options, cb) {
    this.chooseCb = cb;
    this.el.choose.innerHTML = `<div class="bg-choose-h">${esc(title)}</div>${options.map(([v, label, ic]) => `<button data-pick="${esc(v)}">${ic ? icon(ic) : ''}<span>${esc(label)}</span></button>`).join('')}<button class="bg-x" data-act="choose-x">Cancel</button>`;
    this.el.choose.classList.remove('hidden');
  }
  closeChoose() { this.chooseCb = null; this.el.choose.classList.add('hidden'); }
  toggleSays(on = this.el.says.classList.contains('hidden')) { this.el.says.classList.toggle('hidden', !on); }
  say(i) { if (!BG_SAYS[i]) return; this.transport.send({ t: 'bgSay', i }); this.toggleSays(false); }
  renderMoves() {
    if (this.el.moves.classList.contains('hidden')) return;
    const list = this.view.moveList() || [];
    let html = '';
    for (let i = 0; i < list.length; i += 2) html += `<li><span>${esc(list[i])}</span><span>${esc(list[i + 1] || '')}</span></li>`;
    this.el.list.innerHTML = html;
    this.el.list.scrollTop = this.el.list.scrollHeight;
  }
  renderHud() {
    const s = this.st;
    this.root.classList.toggle('bg-watch', s.me < 0);
    this.root.classList.toggle('bg-over', !!s.result || s.ph !== 'play');
    // the bottom chip is me (or seat 0 when watching), the top one the other side
    const low = s.me === 1 ? 1 : 0, ts = this.turnSeat();
    for (const [el, seat] of [[this.el.p[0], low], [this.el.p[1], 1 - low]]) {
      const seatInfo = s.seats[seat];
      if (!seatInfo) { el.innerHTML = ''; continue; }
      el.classList.toggle('on', ts === seat);
      el.classList.toggle('gone', !!seatInfo.gone);
      el.innerHTML = `<i class="bg-dot" style="background:${this.sideCol(seat)}"></i><b>${esc(seatInfo.name)}</b>${seatInfo.bot ? '<small>bot</small>' : ''}${seat === s.me ? '<small>you</small>' : ''}<span class="bg-clock"></span>${this.view.chipExtra ? this.view.chipExtra(seat) : ''}`;
    }
    let turn;
    const vt = this.view.turnText ? this.view.turnText() : null;
    if (s.ph === 'wait') turn = 'Getting ready…';
    else if (vt) turn = esc(vt);
    else if (s.result) turn = s.result.winner < 0 ? 'Draw' : `${esc(this.seatName(s.result.winner))} wins`;
    else if (ts === s.me) turn = this.game === 'check' && s.v.jumping >= 0 ? 'Keep jumping' : 'Your turn';
    else turn = `${esc(this.seatName(ts))}'s turn`;
    this.el.turn.innerHTML = `<b>${turn}</b>${s.result ? `<small>${esc(BG_REASONS[s.result.reason] || s.result.reason)}</small>` : ''}`;
    if (this.el.draw) this.el.draw.disabled = s.offer >= 0;
    this.renderClocks();
    this.renderMoves();
    this.renderViewBtns();
  }
  // the game's own buttons (Battleship: Rotate, Randomise, Ready, Their sea…): [act, icon, label, disabled]
  renderViewBtns() {
    if (!this.el || !this.el.vbtns) return;
    const list = this.view.buttons ? this.view.buttons() : [];
    const html = list.map(([act, ic, label, off]) => `<button class="bg-btn bg-vbtn" data-act="${act}" title="${esc(label)}"${off ? ' disabled' : ''}>${icon(ic)}<span>${esc(label)}</span></button>`).join('');
    if (html !== this.vbHtml) { this.vbHtml = html; this.el.vbtns.innerHTML = html; }
  }
  renderClocks() {
    const s = this.st;
    const since = this.clockAt ? performance.now() - this.clockAt : 0;
    const low = s.me === 1 ? 1 : 0;
    for (const [el, seat] of [[this.el.p[0], low], [this.el.p[1], 1 - low]]) {
      const c = el.querySelector('.bg-clock');
      if (!c) continue;
      let text = '';
      if (s.clock) { const left = s.clock[seat] - (s.run === seat ? since : 0); text = mmss(left); c.classList.toggle('low', left < 30000); }
      else if (s.left >= 0 && s.dseat === seat) { const left = s.left - since; text = mmss(left); c.classList.toggle('low', left < 6000); }
      c.textContent = text;
    }
  }
  feed(html, secs = 8) {
    const line = document.createElement('div');
    line.className = 'bg-line'; line.innerHTML = html;
    this.el.feed.appendChild(line);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => line.classList.add('fade'), secs * 1000);
    setTimeout(() => line.remove(), secs * 1000 + 700);
  }
  hint(text) { this.el.hint.textContent = text; this.el.hint.classList.add('show'); clearTimeout(this.hintT); this.hintT = setTimeout(() => this.el.hint.classList.remove('show'), Math.max(2200, String(text).length * 55)); }
  flash(big, sub = '') { this.el.big.innerHTML = `<b>${esc(big)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`; this.el.big.classList.add('show'); clearTimeout(this.bigT); this.bigT = setTimeout(() => this.el.big.classList.remove('show'), 3500); }

  // ---------- the camera ----------
  placeCamera() {
    const c = this.cam;
    c.pitch = clamp(c.pitch, PITCH_MIN, PITCH_MAX);
    c.dist = clamp(c.dist, DIST_MIN, DIST_MAX);
    c.x = clamp(c.x, -12, 12); c.z = clamp(c.z, -9, 9); c.y = clamp(c.y, 0, 6);
    const h = Math.cos(c.pitch) * c.dist;
    this.camera.position.set(c.x + Math.sin(c.yaw) * h, c.y + Math.sin(c.pitch) * c.dist, c.z + Math.cos(c.yaw) * h);
    // never under the table top
    if (this.camera.position.y < 0.6) this.camera.position.y = 0.6;
    this.camera.lookAt(c.x, c.y, c.z);
  }
  resetView() { const d = this.view.camDefault(this.st.me); d.dist *= this.fit; this.goal = d; }
  topView() { const d = this.view.camDefault(this.st.me); this.goal = { ...d, pitch: PITCH_MAX, dist: d.dist * this.fit * 1.05, y: this.game === 'c4' ? d.y : d.y }; if (this.game === 'c4') this.goal.pitch = 0.9; }

  // ---------- pointer, wheel, keys ----------
  hitAt(x, y) {
    const v = new THREE.Vector2((x / this.vw) * 2 - 1, -(y / this.vh) * 2 + 1);
    this.ray.setFromCamera(v, this.camera);
    const objs = this.view.pickables();
    const hits = this.ray.intersectObjects(objs, false);
    if (hits.length) return hits[0];
    const p = new THREE.Vector3();
    return this.ray.ray.intersectPlane(this.plane, p) ? { point: p } : null;
  }
  bindInput() {
    const cv = this.canvas, P = new Map();
    this.keys = new Set();
    const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    let mode = null, start = null, moved = false, pinch = null, button = 0;
    const sens = () => clamp(Number(this.bgs.camSens) || 1, 0.3, 3);
    const pan = (dx, dy) => {
      const c = this.cam, k = c.dist * 0.0018;
      c.x += (-Math.cos(c.yaw) * dx - Math.sin(c.yaw) * dy * 1.2) * k;
      c.z += (Math.sin(c.yaw) * dx - Math.cos(c.yaw) * dy * 1.2) * k;
    };
    this.h = {
      down: (e) => {
        if (this.paused) return;
        e.preventDefault();
        const p = pos(e);
        P.set(e.pointerId, { ...p });
        try { cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
        this.goal = null;
        if (P.size === 2) {
          const [a, b] = [...P.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), dist: this.cam.dist, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ang: Math.atan2(b.y - a.y, b.x - a.x), yaw: this.cam.yaw };
          mode = 'pinch'; moved = true;
          return;
        }
        if (P.size > 2) return;
        start = p; moved = false; button = e.button;
        mode = e.pointerType === 'mouse' && (e.button === 2 || e.shiftKey) ? 'pan' : e.pointerType === 'mouse' && e.button === 1 ? 'pan' : 'orbit';
      },
      move: (e) => {
        const p = pos(e);
        if (!P.has(e.pointerId)) {
          if (e.pointerType === 'mouse' && !this.paused) { this.mouse = p; this.view.hoverAt(this.hitAt(p.x, p.y)); }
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
        if (!moved && Math.hypot(p.x - start.x, p.y - start.y) > DRAG) moved = true;
        if (!moved) return;
        if (mode === 'orbit') { this.cam.yaw -= dx * 0.0065 * sens(); this.cam.pitch += dy * 0.005 * sens(); }
        else if (mode === 'pan') pan(dx, dy);
        this.placeCamera();
      },
      up: (e) => {
        if (!P.has(e.pointerId)) return;
        P.delete(e.pointerId);
        if (mode === 'pinch') { if (P.size === 1) { const [r] = [...P.values()]; start = r; mode = 'orbit'; moved = true; } else if (!P.size) mode = null; return; }
        if (P.size) return;
        const p = pos(e);
        if (!moved && e.type === 'pointerup' && (button === 0 || e.pointerType !== 'mouse')) this.tap(p);
        mode = null;
      },
      leave: () => { if (this.view.hoverAt) this.view.hoverAt(null); },
      wheel: (e) => {
        e.preventDefault();
        if (this.paused) return;
        this.goal = null;
        this.cam.dist = clamp(this.cam.dist * Math.exp(clamp(e.deltaY, -200, 200) * 0.0015), DIST_MIN, DIST_MAX);
        this.placeCamera();
      },
      ctx: (e) => e.preventDefault(),
      key: (e) => {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const down = e.type === 'keydown';
        if (!down) { this.keys.delete(e.code); return; }
        if (this.paused) return;
        if (e.code === 'Escape') {
          e.preventDefault();
          if (!this.el.choose.classList.contains('hidden')) this.closeChoose();
          else if (!this.el.says.classList.contains('hidden')) this.toggleSays(false);
          else if (this.view.sel >= 0) this.view.padBack();
          else if (this.onPause) this.onPause();
          return;
        }
        if (this.chatOpen) return;
        if (e.code === 'Enter' || e.code === 'KeyT' || e.code === 'KeyY') { e.preventDefault(); this.openChat(); return; }
        if (e.code === 'KeyG') { this.toggleSays(); return; }
        if (!this.el.says.classList.contains('hidden') && /^Digit[1-8]$/.test(e.code)) { this.say(Number(e.code.slice(5)) - 1); return; }
        if (e.code === 'KeyV') { this.topView(); return; }
        if (e.code === 'KeyH' || e.code === 'Home') { this.resetView(); return; }
        if (e.code === 'KeyM' && this.view.moveList()) { this.el.moves.classList.toggle('hidden'); this.renderMoves(); return; }
        if (e.code === 'KeyR' && this.view.rotate) { this.view.rotate(); return; }
        if (e.code === 'Equal' || e.code === 'NumpadAdd') { this.cam.dist = clamp(this.cam.dist / 1.15, DIST_MIN, DIST_MAX); return; }
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') { this.cam.dist = clamp(this.cam.dist * 1.15, DIST_MIN, DIST_MAX); return; }
        this.keys.add(e.code);
      },
      blur: () => { this.keys.clear(); P.clear(); mode = null; },
    };
    cv.addEventListener('pointerdown', this.h.down); cv.addEventListener('pointermove', this.h.move);
    cv.addEventListener('pointerup', this.h.up); cv.addEventListener('pointercancel', this.h.up);
    cv.addEventListener('pointerleave', this.h.leave); cv.addEventListener('wheel', this.h.wheel, { passive: false }); cv.addEventListener('contextmenu', this.h.ctx);
    window.addEventListener('keydown', this.h.key); window.addEventListener('keyup', this.h.key); window.addEventListener('blur', this.h.blur);
  }
  tap(p) {
    if (this.paused) return;
    this.toggleSays(false);
    this.view.tap(this.hitAt(p.x, p.y));
  }

  // ---------- a game controller: right stick turns, left stick / D-pad moves the cursor, A picks, B lets go ----------
  pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = [...pads].find(x => x && x.connected);
    if (!pad) return;
    const ax = (i) => { const v = pad.axes[i] || 0; return Math.abs(v) < 0.18 ? 0 : v; };
    const rx = ax(2), ry = ax(3);
    if (rx || ry) { this.goal = null; this.cam.yaw -= rx * 2.2 * dt; this.cam.pitch -= ry * 1.6 * dt; }
    const lt = pad.buttons[6] ? pad.buttons[6].value : 0, rt = pad.buttons[7] ? pad.buttons[7].value : 0;
    if (lt || rt) this.cam.dist = clamp(this.cam.dist * Math.exp((lt - rt) * dt * 1.2), DIST_MIN, DIST_MAX);
    const prev = this.padPrev || [];
    const pressed = (i) => !!(pad.buttons[i] && pad.buttons[i].pressed);
    const edge = (i) => pressed(i) && !prev[i];
    // the left stick repeats like the D-pad
    const lx = ax(0), ly = ax(1);
    let sx = 0, sy = 0;
    if (Math.abs(lx) > 0.6 || Math.abs(ly) > 0.6) {
      this.stickT = (this.stickT || 0) - dt;
      if (this.stickT <= 0) { this.stickT = 0.22; if (Math.abs(lx) > Math.abs(ly)) sx = Math.sign(lx); else sy = -Math.sign(ly); }
    } else this.stickT = 0;
    if (!this.paused && !this.chatOpen) {
      if (edge(12) || sy > 0) this.view.padMove(0, 1);
      if (edge(13) || sy < 0) this.view.padMove(0, -1);
      if (edge(14) || sx < 0) this.view.padMove(-1, 0);
      if (edge(15) || sx > 0) this.view.padMove(1, 0);
      if (edge(0)) this.view.padPress();
      if (edge(1)) this.view.padBack();
      if (edge(3)) this.topView();
      if (edge(2)) this.resetView();
      if (edge(5) && this.view.rotate) this.view.rotate();
      if (edge(8) && this.view.padAlt) this.view.padAlt();
    }
    this.padPrev = pad.buttons.map(b => b.pressed);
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
    // keys: arrows / W A S D turn and tilt the camera
    if (this.keys.size && !this.paused && !this.chatOpen) {
      const k = this.keys, sp = 1.6 * dt * clamp(Number(this.bgs.camSens) || 1, 0.3, 3);
      if (k.has('KeyA') || k.has('ArrowLeft') || k.has('KeyQ')) { c.yaw += sp; this.goal = null; }
      if (k.has('KeyD') || k.has('ArrowRight') || k.has('KeyE')) { c.yaw -= sp; this.goal = null; }
      if (k.has('KeyW') || k.has('ArrowUp')) { c.pitch += sp * 0.7; this.goal = null; }
      if (k.has('KeyS') || k.has('ArrowDown')) { c.pitch -= sp * 0.7; this.goal = null; }
    }
    this.pollPad(dt);
    if (this.goal) {
      const g = this.goal, a = 1 - Math.exp(-dt * 7);
      // turn the short way round
      let dy = g.yaw - c.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      c.yaw += dy * a;
      for (const k of ['x', 'y', 'z', 'pitch', 'dist']) c[k] += (g[k] - c[k]) * a;
      if (Math.abs(dy) < 0.002 && Math.abs(g.dist - c.dist) < 0.02 && Math.abs(g.pitch - c.pitch) < 0.002) this.goal = null;
    }
    this.placeCamera();
    this.anims.step(dt);
    this.view.update(this.t, dt);
    this.envT = (this.envT || 0) - dt;
    if (this.envT <= 0) { this.envT = 1; metalEnv(this.scene, this.metalEnv); }
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT <= 0) { this.hudT = 0.2; this.renderClocks(); }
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
    clearTimeout(this.bigT); clearTimeout(this.hintT); clearTimeout(this.sureT);
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
    this.root.classList.remove('bg-watch', 'bg-over', 'bg-narrow');
    document.body.classList.remove('bg-mode');
    this.anims.finish();
    this.view.dispose();
    this.scene.remove(this.room.group); this.room.dispose();
    if (this.post) this.post.dispose();
    if (this.metalEnv) this.metalEnv.dispose();
    this.renderer.dispose();
    cv.remove();
  }
}
