// Replays and highlights on the screen (owner's request, v15.1). The tape (replay.js) is played through the game's own spectating
// view, so everything looks and sounds as it did in the match.
// - ReplayGame: a Game with nobody at the controls. Its messages come off the tape at the replay's own clock (now / pace), so it
//   can pause, run slower or faster and jump anywhere (seek).
// - Replay: the buttons over it (#replay in index.html): highlights or the whole match, play, skip, speed, whose eyes, camera.
// Only one 3D picture at a time: main.js ends the finished game before it opens this, and closes this before a new match starts.
import { Game, INTERP_DELAY } from './game.js';
import { Hud, TEAM_NAMES } from './hud.js';
import { EYE } from './world.js';
import { TEAM_COLORS } from './models.js';
import { WEAPONS, itemDef } from './weapons.js';
import { mySkin, otherSkin, skinTicket } from './skins.js';
import { icon } from './icons.js';
import * as sfx from './audio.js';
import { SLOW, reelTrack, fullTrack, marksOf } from './replay.js';
import { Cameras, CAMS } from './replaycam.js';
import { Marks } from './replaymarks.js';

const NOBODY = '@replay';      // (the seat the replay's camera sits in: no player has this id)
const LEAD = 50;               // ms: a snapshot shows where people were up to 50 ms before it was sent, a shot is told at once
const BODY = 2200;             // ms the camera stays with somebody who fell before it moves on
const FADE = 170;              // ms of fading to black at each end of a cut
export const SPEEDS = [0.25, 0.5, 1, 2, 4];
const $ = (id) => document.getElementById(id);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// the controls the game asks for, with nobody at them
const noInput = () => ({ held: new Set(), scoreHeld: false, fire: false, enabled: true, takeLook: () => [0, 0], consume: () => false, updateMove() {}, requestLock() {}, releaseForMenu() {}, destroy() {} });

export class ReplayGame extends Game {
  constructor({ rec, settings, quality, onFrame, onEnd }) {
    super({ transport: { send() {} }, myId: NOBODY, roster: rec.roster, map: rec.map, variant: rec.variant, mode: rec.mode, doors: rec.doors, night: rec.night, practice: false, settings, quality, isHost: false, onPause() {} });
    this.rec = rec; this.onFrame = onFrame; this.onEnd = onEnd;
    this.vt = 1e7; this.adv = 0;
    this.playing = true; this.over = false; this.speed = 1;
    this.cams = new Cameras(this);
    this.marks = new Marks(this, $('rp-tags'));      // (who is who: lines round everybody, names over their heads)
    this.pick = null; this.watch = rec.myId; this.chapter = -1;
    this.tmp = {};
    this.me.alive = false; this.me.deathTime = -1e9; this.me.team = rec.dm ? 'ffa' : 'atk';
    this.ragdolls.between = true;
    const H = Hud.prototype, hud = this.hud;
    hud.death = hud.hint = () => {};
    hud.setDeathmatch = (mine, best, name, limit) => { const w = this.remotes.get(this.watch); H.setDeathmatch.call(hud, w ? w.kills : 0, best, name, limit, w ? w.name.slice(0, 10) : ''); };
    hud.scoreboard = (on, list, score, team, dm) => H.scoreboard.call(hud, on, list.filter(p => p.id !== NOBODY).map(p => ({ ...p, me: p.id === rec.myId, ping: null })), score, null, dm);
    this.hushHud();
  }

  // ---- what the Game asks (some of it while it is still being built: this.rec isn't there yet) ----
  makeInput() { return noInput(); }
  now() { return this.vt || 1e7; }
  skyTime() { return this.rec ? (this.rec.wall || 0) + (this.t || 0) : 0; }      // (it snows when it snowed in the match)
  isMate(r) { return !r.dummy; }             // (a name over everyone's head, everyone on the radar; updateRemotes hides the names again)
  spectatable() { return [...this.remotes.values()].filter(r => r.alive && !r.dummy); }
  cycleSpectate() { /* direct() decides */ }
  sendState() { if (!(this.askT > performance.now())) { this.askT = performance.now() + 5000; this.askSkins(); } }
  updateXray() {}
  canBuy() { return false; }
  skinOf(who, weapon) {
    if (!who || !weapon || who === this.me) return null;
    const g = who.gs && WEAPONS[weapon] && who.gs[WEAPONS[weapon].slot];
    if (g && g[0] === weapon) return this.ticketSkin(g[1], weapon);
    return who.bot ? null : who.sk && who.sk === skinTicket() ? mySkin(weapon) : otherSkin(who.sk, weapon);
  }
  hudTarget() { const r = this.remotes.get(this.watch); return r && r.alive ? r : null; }

  hushHud() { this.hud.centerTimer = 0; $('hitmarker').classList.remove('show'); $('center').classList.add('hidden'); $('killfeed').replaceChildren(); }

  // ---- the clock ----
  // slower just before and after the last kill of a highlight
  rate() {
    const c = this.track.cuts[this.c], d = c && c.slow != null ? this.t - c.slow : null;
    if (this.track.holding(c, this.p)) return this.speed;
    return this.speed * (d != null && this.speed <= 1 && d > -SLOW.before && d < SLOW.after ? Math.min(1, SLOW.rate / Math.max(SLOW.rate, this.speed)) : 1);
  }
  pace(dt) {
    this.real = dt;
    // how far along the timeline, and how much of the tape that is (nothing while time stands still for the camera)
    this.next = null; this.adv = 0;
    if (this.track && this.playing && !this.over) {
      const T = this.track, c = T.cuts[this.c];
      this.next = this.p + dt * this.rate() * 1000;
      if (this.cams.mode !== 'auto' && T.holding(c, this.next)) this.next = c.p0 + c.hold.t - c.from + c.hold.ms;
      this.adv = Math.max(0, T.timeIn(c, this.next) - this.t) / 1000;
      this.vt += this.adv * 1000;
    }
    if (!this.adv && (window.innerWidth !== this.viewW || window.innerHeight !== this.viewH)) this.onResize();      // (the loop's own check stands still too)
    return Math.min(0.05, this.adv);
  }

  setTrack(track, reel) { this.track = track; this.reel = reel; this.chapter = -1; this.pick = null; this.playing = true; this.seek(0); }

  updateLocal() {
    if (!this.track) return;
    if (this.want) { const w = this.want; this.want = null; this.seek(w.p, w.quick); }
    else if (this.next != null) {
      const cuts = this.track.cuts, c = cuts[this.c], p = this.next;
      let n = this.c + 1;
      while (n < cuts.length && cuts[n].again && this.cams.mode !== 'auto') n++;      // (the last kill once more is the director's)
      if (p < c.p0 + c.len) { this.p = p; this.feed(this.track.timeIn(c, p)); }
      else if (n < cuts.length) this.seek(cuts[n].p0);
      else { this.feed(c.to); this.p = this.track.length; this.over = true; if (this.onEnd) this.onEnd(); }
    }
    this.direct();
    this.cams.choose(this.real || 0, this.fresh);
  }

  // everything on the tape up to time t, in order
  feed(t) {
    const { T, events } = this.rec;
    for (;;) {
      const ts = this.i + 1 < T.length ? T[this.i + 1] : Infinity, te = this.e < events.length ? events[this.e].t : Infinity;
      if (Math.min(ts, te) > t) break;
      if (ts <= te) this.onSnap(this.rec.msg(++this.i)); else this.event(events[this.e++].m);
    }
    this.t = t;
    this.timeLeftAt = this.now() - (t - T[Math.max(0, this.i)]);
  }

  // (deathmatch: the one who fell in an instant replay stays there, though they are back in the game after a second)
  onSnap(m) {
    const c = this.track && this.track.cuts[this.c], R = this.ragdolls;
    if (c && c.again) R.remove = () => {};
    super.onSnap(m);
    delete R.remove;
  }

  // one thing that happened. The words on the screen are for somebody watching, not for a player
  event(m) {
    const hud = this.hud;
    switch (m.t) {
      case 'phase': return;
      case 'round': this.onRound(m); this.hushHud(); if (!this.reel) hud.center(`Round ${m.round}`, '', '#fff', 2); return;
      case 'planted': this.onMessage(m); hud.center('Bomb planted', `Site ${m.site}`, '#ff6b4a', 3); return;
      case 'roundEnd': {
        const why = { elim: 'Enemy team eliminated', time: 'Time ran out', bomb: 'The bomb exploded', defuse: 'The bomb was defused' };
        // (not over a highlight: the words would lie right on the last kill)
        if (!this.reel) hud.center(`${TEAM_NAMES[m.winner]} win the round`, why[m.reason] || '', TEAM_COLORS[m.winner].css, 3.5);
        this.score = [m.score.atk, m.score.def];
        sfx.playChime(true);
        return;
      }
      case 'halftime': this.score = [m.score.atk, m.score.def]; hud.center('Switching sides', '', '#fff', 3); return;
      // (only my own screen was told about my hits: the marks show when you watch yourself)
      case 'hit':
        if (this.watch !== this.rec.myId || !this.eyes()) return;
        hud.hitmarker(m.head, m.kill);
        if (m.kill && !m.mate) sfx.playKill(m.head, m.helm); else sfx.playHit(m.head, m.helm);
        return;
      case 'kill':
        if (m.killer === this.watch && m.killer !== m.victim && m.killer !== this.rec.myId && this.eyes()) { hud.hitmarker(m.head, true); sfx.playKill(m.head); }
        return this.onKill(m);
      default: return this.onMessage(m);
    }
  }

  // ---- jumping to another place ----
  // (quick: while the timeline is being dragged, without the bodies on the ground)
  seek(p, quick = false) {
    const { rec, track } = this, ev = rec.events, now = this.now();
    this.p = Math.max(0, Math.min(track.length - 1, p));
    this.c = track.cutAt(this.p);
    const t = this.t = track.time(this.p), i = this.i = Math.max(0, rec.at(t)), ch = track.cuts[this.c].chapter;
    if (ch !== this.chapter) { this.chapter = ch; if (this.reel) this.pick = null; }
    this.over = false;
    // away with what was in the air and on the ground
    this.ragdolls.clear(); this.clearBlast(); this.onDrops({ list: [] }); this.hushHud();
    this.bombThrow = null; this.shake = 0; this.fireball.visible = false; this.blastLight.intensity = 0; this.muzzleTimer = 0.001;
    for (const c of this.casings) { c.life = 0; c.mesh.visible = false; }
    this.updateEffects(20);
    // what holds at that time: who plays, which doors are open, what lies about, the last snapshot
    let roster = rec, drops = null, e = 0, start = 0;
    const doors = (rec.doors || []).map((o, k) => ({ i: k, open: !!o, broken: o === 2 }));
    for (; e < ev.length && ev[e].t <= t; e++) {
      const m = ev[e].m;
      if (m.t === 'roster') roster = m; else if (m.t === 'drops') drops = m; else if (m.t === 'round') start = e; else if (m.t === 'door') doors[m.i] = m;
    }
    this.e = e;
    if (roster !== this.rosterNow) { this.rosterNow = roster; this.setRoster(roster.roster); }
    for (const d of doors) {
      const D = d && this.world.doors[d.i];
      if (!D || (D.open === !!d.open && !!D.broken === !!d.broken && !d.broken)) continue;
      this.world.setDoor(d.i, !!d.open); D.broken = !!d.broken;
      if (this.setDoorView) this.setDoorView(d.i, !!d.open, d.swing || 1, true, !!d.broken);
    }
    for (const r of this.remotes.values()) { r.buf.length = 0; r.alive = false; }
    this.onSnap(rec.msg(i));
    this.round = rec.head(i, 2);
    if (drops) this.onDrops({ list: drops.list });
    for (const r of this.remotes.values()) {
      Object.assign(r, { sprayIdx: 0, lastShotAt: null, swingAt: null, rlAt: null, rackAt: null, rlW: null, vmW: r.w, drawUntil: 0, stepTimer: 0.2, fallFrom: null, deadT: now - 1e6 });
      Object.assign(r.vel, { x: 0, y: 0, z: 0 });
      const q = rec.pose(r.id, t, this.tmp);
      if (q) Object.assign(r.rp, q);
    }
    // the ones who fell this round (deathmatch: just now) lie where they fell
    if (!quick) {
      const fell = [];
      for (let k = rec.dm ? Math.max(0, e - 400) : start; k < e; k++) {
        const m = ev[k].m, r = m.t === 'kill' && this.remotes.get(m.victim);
        if (r && !r.alive && (!rec.dm || t - ev[k].t < 1500)) fell.push(ev[k]);
      }
      fell.forEach(({ t: at, m }, k) => {
        const r = this.remotes.get(m.victim), q = rec.pose(m.victim, at, this.tmp);
        if (!q || !r.model) return;
        Object.assign(r.rp, q); r.buf.push({ t: now, ...q }); r.speed = 0;
        r.deadT = now - (t - at);
        this.spawnRagdoll(m.victim, m);
        for (let s = Math.min(2.6, ((k + 1 < fell.length ? fell[k + 1].t : t) - at) / 1000); s > 0; s -= 1 / 30) this.ragdolls.update(1 / 30);
      });
    }
    this.timeLeftAt = now - (t - rec.T[i]);
    this.vmRec = null; this.vmPrevYaw = this.vmPrevPitch = null; this.vmKick = 0;
    this.watch = this.base();
    this.fresh = true;
    this.direct();
  }

  // ---- who is watched ----
  base() { const c = this.track.chapters[this.chapter]; return this.pick || (this.reel && c ? c.who : this.rec.myId); }
  // In the whole match: you (or whoever was picked). When they fall the camera stays with them a moment, then goes on with a
  // teammate, or whoever is left; it comes back as soon as they are alive again
  direct() {
    const get = (id) => this.remotes.get(id), base = this.base(), b = get(base);
    if (b && b.alive) this.watch = base;
    else {
      const w = get(this.watch);
      if (!w || (!w.alive && this.now() - (w.deadT || 0) > BODY)) {
        const list = this.spectatable(), side = b ? b.team : null, next = list.find(r => r.team === side && side !== 'ffa') || list[0];
        if (next) this.watch = next.id;
      }
    }
    const w = get(this.watch);
    this.me.spectate = w && w.alive ? w.id : null;
    if (this.watch !== this.wasWatch) { this.wasWatch = this.watch; this.fresh = true; }
  }
  eyes() { return !!this.track && this.cams.eyes; }
  // the next player (dir 1) or the one before: in the same order as the scoreboard's teams
  cycle(dir) {
    const list = this.spectatable().sort((a, b) => (a.team < b.team ? -1 : a.team > b.team ? 1 : a.name < b.name ? -1 : 1));
    if (!list.length) return;
    const k = list.findIndex(r => r.id === this.watch);
    this.pick = this.watch = list[k < 0 ? 0 : (k + dir + list.length) % list.length].id;
    this.direct();
  }

  updateRemotes(dt) {
    const c = this.camera.position, P = this.me.pos;
    P.x = c.x; P.y = c.y - EYE; P.z = c.z;                // (what is heard, and how loud, is measured from here)
    if (this.track) for (const r of this.remotes.values()) {
      const q = this.rec.pose(r.id, this.t + LEAD, this.tmp, this.t);
      if (!q) { r.buf.length = 0; continue; }
      if (!r.buf.length || Math.hypot(q.x - r.rp.x, q.z - r.rp.z) > 3) { Object.assign(r.rp, q); Object.assign(r.vel, { x: 0, y: 0, z: 0 }); }
      r.buf.length = 0;
      r.buf.push({ t: this.now() - INTERP_DELAY, x: q.x, y: q.y, z: q.z, yaw: q.yaw, pitch: q.pitch });
    }
    super.updateRemotes(dt);
    const eyes = this.eyes(), w = this.remotes.get(this.watch);
    for (const r of this.remotes.values()) {
      if (!r.model || !r.buf.length) continue;
      const mine = !eyes && r.id === this.watch;
      // (not while the camera flies through their head)
      if (mine) r.model.root.visible = r.alive && Math.hypot(c.x - r.rp.x, c.y - r.rp.y - EYE, c.z - r.rp.z) > 0.75;
      // the names in the game's own picture: only through somebody's eyes, and only those they saw, their teammates' (from outside: replaymarks.js)
      if (r.model.label) r.model.label.visible = r.alive && eyes && Math.hypot(c.x - r.rp.x, c.z - r.rp.z) > 2 && !this.dm && !!w && r.team === w.team;
    }
  }

  // ---- the cameras (replaycam.js) ----
  freeCamera() { return this.track ? this.cams.view(this.real || 0) : null; }
  updateCamera(dt) {
    const cam = this.camera;
    if (this.eyeFov) cam.fov = this.eyeFov;      // (the zoom of their scope goes on by itself behind the other cameras)
    super.updateCamera(dt);
    if (!this.track) return;
    if (this.fresh) {
      // (just jumped here: zoomed in at once if they were)
      this.fresh = false;
      const V = this.view, w = V && itemDef(V.weapon);
      cam.fov = V && V.alive && V.zoom && w.zoom ? w.zoom[V.zoom - 1] : (this.settings.fov || 75);
    }
    this.eyeFov = cam.fov;
    const C = this.cams;
    if (!C.eyes && C.pose) cam.fov = C.pose.fov;
    // (a camera close to a wall looks past the lamps and signs on it)
    if (this.near == null) this.near = cam.near;
    cam.near = C.k < 1 ? this.near : C.kind === 'top' ? 1.3 : C.kind === 'film' ? 0.9 : this.near;
    cam.updateProjectionMatrix();
  }

  // through somebody's eyes at night: their flashlight is the one in front of the camera
  updateFlashlights() {
    const me = this.me, r = this.remotes.get(this.watch);
    me.light = this.eyes() && !!r.light; me.alive = me.light;
    super.updateFlashlights();
    me.alive = false;
    // (from behind somebody, or right in it, their beam would be a bright disc in the middle of the picture)
    if (!this.flash || !this.track || this.eyes()) return;
    const c = this.camera.position, y = this.camYaw || 0;
    for (const [id, f] of this.flash) {
      const q = this.remotes.get(id);
      if (q && f.group.visible && Math.hypot(c.x - q.rp.x, c.y - q.rp.y - EYE, c.z - q.rp.z) < 7 && (this.cams.kind === 'kill' || Math.cos(q.rp.yaw - y) > 0.6)) f.beam.material.uniforms.uOn.value *= 0.18;
    }
  }

  updateHud(dt) {
    const b = this.bomb, u = b.user && b.prog > 0 ? this.remotes.get(b.user) : null;
    if (!this.dm) this.me.team = u ? u.team : 'atk';      // (planting and defusing both show, and where the bomb is)
    super.updateHud(dt);
    if (this.track) this.marks.update();
    if (this.onFrame && this.track) this.onFrame();
  }

  // how dark the picture is (0–1): black at both ends of a piece that isn't joined to the next one
  dark() {
    const c = this.track && this.track.cuts[this.c];
    if (!c || this.over || !this.playing) return 0;
    const into = this.p - c.p0, left = c.len - into, last = this.c + 1 >= this.track.cuts.length;
    return Math.max(0, 1 - Math.min(into, last ? Infinity : left) / FADE);
  }
}

// ---------- the buttons ----------
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export class Replay {
  // rec: the tape; clips: its highlights; kind: 'reel' | 'full'
  constructor({ rec, clips, kind, settings, quality, onClose }) {
    this.rec = rec; this.clips = clips; this.settings = settings; this.onClose = onClose;
    this.shown = {}; this.wakeAt = performance.now();
    document.body.classList.add('replay-mode');
    this.ev = new AbortController();
    this.game = new ReplayGame({ rec, settings, quality, onFrame: () => this.frame(), onEnd: () => this.ended() });
    $('replay').classList.remove('hidden');
    this.bind();
    this.open(kind === 'full' || !clips.length ? 'full' : 'reel');
    this.game.playing = false;      // (main.js begin()s it once the loading screen is gone)
  }
  begin() { this.game.playing = true; this.wake(); }
  get renderer() { return this.game.renderer; }

  open(kind) {
    this.kind = kind;
    const reel = kind === 'reel', track = reel ? reelTrack(this.rec, this.clips) : fullTrack(this.rec), g = this.game;
    $('rp-end').classList.add('hidden');
    $('rp-switch').classList.toggle('hidden', !this.clips.length);
    for (const id of ['rp-switch', 'rp-other']) $(id).textContent = reel ? 'Full replay' : 'Highlights';
    $('rp-other').classList.toggle('hidden', !this.clips.length);
    $('rp-end-title').textContent = reel ? 'Those were the highlights' : 'That was the match';
    const S = $('rp-seek');
    S.max = String(Math.round(track.length)); S.value = '0';
    $('rp-len').textContent = clock(track.length);
    this.skip = reel ? 3 : 10;
    for (const [id, w, words] of [['rp-back', '−', 'back'], ['rp-fwd', '+', 'forward']]) { $(id).textContent = `${w}${this.skip} s`; $(id).setAttribute('aria-label', `${this.skip} seconds ${words}`); }
    const many = track.chapters.length > 1, word = reel ? 'highlight' : 'round';
    for (const [id, w] of [['rp-prev', 'Previous'], ['rp-next', 'Next']]) { $(id).classList.toggle('hidden', !many); $(id).title = `${w} ${word}`; $(id).setAttribute('aria-label', `${w} ${word}`); }
    // the marks: kills, the bomb and the rounds (highlights: where each clip begins)
    const marks = reel ? track.chapters.slice(1).map(c => ({ p: c.p, kind: 'round' })) : marksOf(this.rec, track);
    $('rp-marks').replaceChildren(...marks.map(m => { const i = document.createElement('i'); i.className = m.kind; i.style.left = `${m.p / track.length * 100}%`; return i; }));
    this.shown = {};
    g.speed = 1;
    g.setTrack(track, reel);
    this.wake();
  }

  // ---- what the buttons do ----
  toggle() { const g = this.game; if (g.over) { this.again(); return; } g.playing = !g.playing; this.wake(); }
  again() { $('rp-end').classList.add('hidden'); this.game.playing = true; this.game.want = { p: 0 }; this.wake(); }
  jump(s) { this.go(this.game.p + s * 1000); }
  go(p, quick = false) {
    const g = this.game;
    if (g.over) { g.playing = true; g.over = false; }
    $('rp-end').classList.add('hidden');
    g.want = { p: Math.max(0, Math.min(g.track.length - 1, p)), quick };
    this.wake();
  }
  // the next round / highlight, or back to the start of this one (again: the one before)
  chapter(dir) {
    const g = this.game, C = g.track.chapters, k = g.track.chapterAt(g.p);
    if (dir > 0) { if (k + 1 < C.length) this.go(C[k + 1].p); else this.go(g.track.length - 1); }
    else this.go(C[g.p - C[k].p > 1500 ? k : Math.max(0, k - 1)].p);
  }
  setSpeed(dir, round = false) {
    const g = this.game, i = SPEEDS.indexOf(g.speed);
    g.speed = SPEEDS[round ? (i + 1) % SPEEDS.length : Math.max(0, Math.min(SPEEDS.length - 1, i + dir))];
    this.wake();
  }
  // the cameras (replaycam.js): the button opens the list, C goes on to the next, 1 to 6 pick one
  pick(mode) {
    this.game.cams.set(mode);
    this.menu(false);
    const touch = this.settings.touch, tips = {
      follow: touch ? 'Drag to look round them, pinch to zoom' : 'Drag to look round them, mouse wheel to zoom',
      top: touch ? 'Drag to turn, pinch to zoom out over the whole map' : 'Drag to turn, mouse wheel to zoom out over the whole map',
      free: touch ? 'Left thumb flies, right thumb looks' : 'W A S D to fly, R and F up and down, Shift faster, drag to look',
    };
    $('rp-tip').textContent = tips[mode] || '';
    $('rp-tip').classList.toggle('hidden', !tips[mode]);
    clearTimeout(this.tipT); this.tipT = setTimeout(() => $('rp-tip').classList.add('hidden'), 4500);
    this.wake();
  }
  nextCamera() { const i = CAMS.findIndex(c => c[0] === this.game.cams.mode); this.pick(CAMS[(i + 1) % CAMS.length][0]); }
  menu(on) { $('rp-cams').classList.toggle('hidden', !on); $('rp-cam').setAttribute('aria-expanded', String(!!on)); this.wake(); }
  names() { this.game.marks.toggle(); this.wake(); }
  player(dir) { this.game.cycle(dir); this.wake(); }
  board(on) { this.game.input.scoreHeld = on; document.body.classList.toggle('rp-board', on); }
  ended() { $('rp-end').classList.remove('hidden'); this.wake(); }
  wake() { this.wakeAt = performance.now(); if (this.idle) { this.idle = false; document.body.classList.remove('rp-idle'); } }

  // once a picture: only what changed is written to the page
  set(key, v, fn) { if (this.shown[key] !== v) { this.shown[key] = v; fn(v); } }
  frame() {
    const g = this.game, now = performance.now();
    this.pads(now);
    const rest = !g.playing || g.over || this.dragging;
    if (rest) this.wakeAt = Math.max(this.wakeAt, now - 2000);
    if (!this.idle && now - this.wakeAt > 3000) { this.idle = true; document.body.classList.add('rp-idle'); }
    this.set('dark', Math.round(g.dark() * 20) / 20, v => { $('rp-fade').style.opacity = String(v); });
    this.set('time', clock(g.p), v => { $('rp-time').textContent = v; });
    if (!this.dragging) this.set('seek', Math.round(g.p / 100), () => { const S = $('rp-seek'); S.value = String(g.p); });
    this.set('fill', Math.round(g.p / g.track.length * 1000), v => { $('rp-seek').style.setProperty('--at', `${v / 10}%`); });
    this.set('play', g.playing && !g.over, v => { $('rp-play').innerHTML = icon(v ? 'pause' : 'play'); $('rp-play').setAttribute('aria-label', v ? 'Pause' : 'Play'); });
    this.set('speed', g.speed, v => { $('rp-speed').textContent = `${v}×`; $('rp-speed').classList.toggle('on', v !== 1); });
    const C = g.cams, cut = g.track.cuts[g.c];
    this.set('cam', C.mode, v => { $('rp-cam-words').textContent = CAMS.find(c => c[0] === v)[1]; for (const b of $('rp-cams').children) if (b.dataset.cam) b.classList.toggle('on', b.dataset.cam === v); });
    this.set('names', g.marks.on, v => { $('rp-names').textContent = `${v ? '✓' : '✕'} Names and outlines`; $('rp-names').classList.toggle('on', v); $('rp-names').setAttribute('aria-pressed', String(v)); });
    this.set('film', (C.bars ? 'f' : '') + (C.clean ? 'c' : ''), v => { document.body.classList.toggle('rp-film', v.includes('f')); document.body.classList.toggle('rp-clean', v.includes('c')); });
    const w = g.remotes.get(g.watch);
    this.set('who', w ? `${w.id}|${w.team}|${w.name}` : '', () => { const e = $('rp-who'); e.textContent = w ? w.name + (w.id === this.rec.myId ? ' (you)' : '') : ''; e.style.color = w ? (TEAM_COLORS[w.team] || TEAM_COLORS.ffa).css : ''; });
    this.set('nobody', !g.hudTarget(), v => document.body.classList.toggle('rp-nobody', v));
    this.set('chapter', `${g.chapter}|${cut.again ? 1 : 0}|${this.kind === 'full' && w ? w.name + w.team : ''}`, () => this.title(w));
    const bar = $('rp-bar').offsetHeight;
    this.set('bar', bar, v => document.body.style.setProperty('--rp-bar', `${v}px`));
  }
  title(w) {
    const g = this.game, c = g.track.chapters[g.chapter] || {}, n = g.track.chapters.length, reel = this.kind === 'reel';
    const small = g.track.cuts[g.c].again ? 'Instant replay' : reel ? (c.best ? 'Play of the match' : n > 1 ? `Highlight ${g.chapter + 1} of ${n}` : 'Highlight') : 'Full replay';
    const name = reel ? c.name + (c.mine ? ' (you)' : '') : '';
    const put = (at, ...words) => ['small', 'b', 'span'].forEach((sel, i) => { $(at).querySelector(sel).textContent = words[i]; });
    put('rp-title', small, reel ? `${name}: ${c.title}` : c.title, c.sub || '');
    // while the buttons are away: the highlight, or whose eyes these are
    const cap = $('rp-caption');
    if (reel) put('rp-caption', small, `${name}: ${c.title}`, c.sub || '');
    else put('rp-caption', this.rec.dm ? 'Full replay' : c.title, w ? w.name + (w.id === this.rec.myId ? ' (you)' : '') : '', '');
    cap.querySelector('b').style.color = w ? (TEAM_COLORS[w.team] || TEAM_COLORS.ffa).css : '';
    const again = reel ? `${g.chapter}` : '';
    if (again && again === this.capFor) return;
    this.capFor = again;
    cap.classList.toggle('best', !!c.best);
    cap.style.animation = 'none'; void cap.offsetWidth; cap.style.animation = '';
  }

  // ---- mouse, fingers, keys, a game controller ----
  bind() {
    const on = (el, t, f, o = {}) => el.addEventListener(t, f, { ...o, signal: this.ev.signal });
    const tap = (id, f) => on($(id), 'click', (e) => { f(); if (e.detail) $(id).blur(); });      // (a mouse click leaves the button, so Space plays and pauses again)
    tap('rp-play', () => this.toggle()); tap('rp-back', () => this.jump(-this.skip)); tap('rp-fwd', () => this.jump(this.skip));
    tap('rp-prev', () => this.chapter(-1)); tap('rp-next', () => this.chapter(1));
    tap('rp-speed', () => this.setSpeed(1, true)); tap('rp-cam', () => this.menu($('rp-cams').classList.contains('hidden')));
    $('rp-cams').replaceChildren(...CAMS.map(([id, words]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.cam = id; b.textContent = words; on(b, 'click', () => { this.pick(id); $('rp-cam').focus({ preventScroll: true }); $('rp-cam').blur(); }); return b; }));
    // (who is who: on or off)
    const N = document.createElement('button'); N.type = 'button'; N.id = 'rp-names'; on(N, 'click', () => { this.names(); if (N === document.activeElement) N.blur(); }); $('rp-cams').append(N);
    tap('rp-who-prev', () => this.player(-1)); tap('rp-who-next', () => this.player(1)); tap('rp-who', () => this.player(1));
    tap('rp-switch', () => this.open(this.kind === 'reel' ? 'full' : 'reel')); tap('rp-close', () => this.onClose());
    tap('rp-again', () => this.again()); tap('rp-other', () => this.open(this.kind === 'reel' ? 'full' : 'reel')); tap('rp-done', () => this.onClose());
    const S = $('rp-seek');
    // (a finger moves it smoothly; a controller's left / right, padnav.js, skips like the buttons do)
    S.stepUp = () => { S.value = String(this.game.p + this.skip * 1000); };
    S.stepDown = () => { S.value = String(this.game.p - this.skip * 1000); };
    on(S, 'pointerdown', () => { this.dragging = true; });
    on(S, 'input', () => this.go(Number(S.value), this.dragging));
    on(S, 'change', () => { this.go(Number(S.value)); });
    const drop = () => { if (!this.dragging) return; this.dragging = false; S.blur(); this.go(Number(S.value)); };
    on(window, 'pointerup', drop); on(window, 'pointercancel', drop);
    on(window, 'mousemove', (e) => { if (e.movementX || e.movementY) this.wake(); });
    on($('rp-bar'), 'pointerdown', () => this.wake());
    // the picture itself: drag = look round (behind, above, free), two fingers = zoom; a click = play / pause; a tap = show or
    // hide the buttons. The free camera on a touch screen: a finger on the left half flies, one on the right half looks
    const pad = $('rp-pad'), fingers = new Map(), cams = this.game.cams, turns = () => cams.mode === 'follow' || cams.mode === 'top' || cams.mode === 'free' || cams.kind === 'follow';
    const span = () => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
    on(pad, 'pointerdown', (e) => { this.menu(false); fingers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, far: 0, idle: !!this.idle, fly: cams.mode === 'free' && e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.45 }); try { pad.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } });
    on(pad, 'pointermove', (e) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      const dx = e.clientX - f.x, dy = e.clientY - f.y, two = fingers.size === 2 && cams.mode !== 'free', was = two ? span() : 0;
      f.far += Math.hypot(dx, dy); f.x = e.clientX; f.y = e.clientY;
      const put = (v) => Math.max(-1, Math.min(1, v / 55));
      if (f.fly) { cams.fly.x = put(f.x - f.x0); cams.fly.z = put(f.y0 - f.y); }
      else if (two) cams.zoom(was / span());
      else if (f.far > 8 && turns()) cams.turn(dx * 0.0065, dy * 0.0065);
    });
    on(pad, 'pointerup', (e) => {
      const f = fingers.get(e.pointerId);
      fingers.delete(e.pointerId);
      if (f && f.fly) cams.fly.x = cams.fly.z = 0;
      if (!f || f.far > 8 || e.button > 0) return;
      if (e.pointerType === 'mouse') this.toggle();
      else if (f.idle) this.wake();
      else this.wakeAt = -1e9;
    });
    on(pad, 'pointercancel', (e) => { const f = fingers.get(e.pointerId); if (f && f.fly) cams.fly.x = cams.fly.z = 0; fingers.delete(e.pointerId); });
    on(pad, 'contextmenu', (e) => e.preventDefault());
    // (the click a tap makes afterwards would land on whatever button has just come back under the finger)
    on(pad, 'touchend', (e) => { if (e.cancelable) e.preventDefault(); }, { passive: false });
    on(pad, 'wheel', (e) => { e.preventDefault(); cams.zoom(Math.exp(e.deltaY * 0.0012)); }, { passive: false });
    const KEYS = {
      Space: () => this.toggle(), KeyK: () => this.toggle(), ArrowLeft: () => this.jump(-this.skip), ArrowRight: () => this.jump(this.skip),
      ArrowUp: () => this.player(-1), ArrowDown: () => this.player(1), KeyQ: () => this.player(-1), KeyE: () => this.player(1),
      Comma: () => this.chapter(-1), Period: () => this.chapter(1), KeyC: () => this.nextCamera(), KeyN: () => this.names(), KeyZ: () => this.setSpeed(-1), KeyX: () => this.setSpeed(1),
      Tab: () => this.board(true), Escape: () => { if ($('rp-cams').classList.contains('hidden')) this.onClose(); else this.menu(false); },
    };
    CAMS.forEach(([id], i) => { KEYS[`Digit${i + 1}`] = () => this.pick(id); });
    // (flying: which keys are down)
    const WAYS = { KeyW: ['z', 1], KeyS: ['z', -1], KeyD: ['x', 1], KeyA: ['x', -1], KeyR: ['y', 1], KeyF: ['y', -1] }, down = new Set();
    const steer = () => { for (const q of ['x', 'y', 'z']) cams.fly[q] = 0; for (const k of down) cams.fly[WAYS[k][0]] += WAYS[k][1]; };
    on(window, 'keydown', (e) => { cams.fly.fast = e.shiftKey; if (WAYS[e.code] && cams.mode === 'free' && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); down.add(e.code); steer(); } });
    on(window, 'keyup', (e) => { cams.fly.fast = e.shiftKey; if (down.delete(e.code)) steer(); });
    on(window, 'blur', () => { down.clear(); steer(); });
    on(window, 'keydown', (e) => {
      const f = KEYS[e.code];
      if (!f || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target !== S) return;
      e.preventDefault(); e.stopPropagation();
      if (!e.repeat || /Arrow(Left|Right)/.test(e.code)) f();
    }, { capture: true });
    on(window, 'keyup', (e) => { if (e.code === 'Tab') this.board(false); });
    on(window, 'blur', () => this.board(false));
  }
  // A controller moves between the buttons like in every menu (padnav.js). Besides: X play / pause, Y camera, LB / RB player,
  // LT / RT skip (free camera: fly), right stick looks round, View the scoreboard
  pads(now) {
    const p = navigator.getGamepads ? [...navigator.getGamepads()].find(q => q && q.connected) : null;
    if (!p) return;
    const b = p.buttons.map(q => !!(q && q.pressed)), was = this.padWas || b, down = (i) => b[i] && !was[i];
    this.padWas = b;
    const rx = p.axes[2] || 0, ry = p.axes[3] || 0, dt = Math.min(0.05, (now - (this.padAt || now)) / 1000);
    this.padAt = now;
    if (b.some(Boolean) || p.axes.some(a => Math.abs(a) > 0.5)) this.wake();
    if (down(2)) this.toggle();
    if (down(3)) this.nextCamera();
    if (down(4)) this.player(-1);
    if (down(5)) this.player(1);
    // (the free camera: the triggers fly back and forward, where you look)
    const cams = this.game.cams, free = cams.mode === 'free';
    if (free) { const z = (b[7] ? p.buttons[7].value || 1 : 0) - (b[6] ? p.buttons[6].value || 1 : 0); if (z || this.padFly) cams.fly.z = z; this.padFly = z; }
    else { if (down(6)) this.jump(-this.skip); if (down(7)) this.jump(this.skip); }
    if (b[8] !== was[8]) this.board(b[8]);
    if (cams.mode !== 'auto' && cams.mode !== 'eyes' && Math.hypot(rx, ry) > 0.15) cams.turn(rx * 2.4 * dt, ry * 1.8 * dt);
  }

  destroy() {
    this.ev.abort();
    delete $('rp-seek').stepUp; delete $('rp-seek').stepDown;
    this.game.marks.destroy();
    this.game.destroy();
    $('replay').classList.add('hidden');
    $('rp-end').classList.add('hidden');
    $('rp-fade').style.opacity = '0';
    $('killfeed').replaceChildren(); $('center').classList.add('hidden'); $('scoreboard').classList.add('hidden');
    clearTimeout(this.tipT); $('rp-tip').classList.add('hidden'); $('rp-cams').classList.add('hidden');
    document.body.classList.remove('replay-mode', 'rp-idle', 'rp-nobody', 'rp-film', 'rp-clean', 'rp-board');
    document.body.style.removeProperty('--rp-bar');
  }
}
