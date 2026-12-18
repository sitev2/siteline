// The tutorial for new players: a hands-on run on the practice range (Outpost, offline) with a coach card at the
// top of the screen. Each step asks for one thing (look, move, jump, walk, shoot, reload, buy, switch, plant,
// defuse) and moves on by itself once you've done it; the last card explains a real match and offers the next step.
// It only reads the game (app.game) and the local practice server (app.server): nothing here changes how the game
// plays, online or offline. main.js starts it (startTutorial), feeds it the server's messages (onMessage) and ends it.
import * as THREE from 'three';
import { iconHTML } from './icons.js';
import { keyMap, keyLabel } from './keys.js';
import { RULES } from './config.js';
import { MONEY } from './weapons.js';

const DONE_KEY = 'siteline-tutorial';      // '1' once the tutorial was finished or skipped on this device
export function tutorialDone() { try { return localStorage.getItem(DONE_KEY) === '1'; } catch (e) { return false; } }
function markDone() { try { localStorage.setItem(DONE_KEY, '1'); } catch (e) { /* storage blocked */ } }

const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class Tutorial {
  // app: main.js's app object (game, server, myId); settings: the player's settings (keys, touch);
  // onMatch(): start a bot match; onMenu(): leave to the menu
  constructor({ app, settings, onMatch, onMenu }) {
    this.app = app;
    this.settings = settings;
    this.onMatch = onMatch;
    this.onMenu = onMenu;
    this.touch = !!settings.touch;
    this.steps = this.makeSteps();
    this.i = -1;
    this.prog = 0;
    this.targets = [];
    this.beacon = null;
    this.last = performance.now();
    this.el = document.createElement('div');
    this.el.id = 'tut';
    this.el.className = 'tut';
    this.el.setAttribute('role', 'status');
    this.el.addEventListener('click', (e) => this.onClick(e));
    // (taps on the card must not reach the look / move area under it)
    for (const ev of ['touchstart', 'pointerdown', 'mousedown']) this.el.addEventListener(ev, (e) => e.stopPropagation());
    document.body.appendChild(this.el);
    document.body.classList.add('tut-mode');
    this.onKey = (e) => {
      if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
      const g = this.app.game;
      if (!g || g.paused || g.chatOpen || g.buyOpen) return;
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      const s = this.step();
      if (!s || s.kind === 'end') return;      // (the last card's buttons are clicked: a stray Enter starts nothing)
      e.preventDefault();
      this.next();
    };
    window.addEventListener('keydown', this.onKey);
    this.go(this.touch ? 0 : 1);    // (on a computer the "Tutorial" pause screen says hello, so it starts at "Look around")
    this.frame = requestAnimationFrame(() => this.tick());
  }

  key(act) { return keyLabel(keyMap(this.settings.keys)[act]); }
  kbd(act) { return `<kbd>${esc(this.key(act))}</kbd>`; }

  makeSteps() {
    const T = this.touch, k = (a) => this.kbd(a);
    return [
      { id: 'hello', kind: 'info', icon: 'help', title: 'Welcome to SITELINE',
        text: () => 'A quick run through the basics on the practice range. Nobody here shoots back.' },
      { id: 'look', kind: 'do', icon: 'eye', title: 'Look around', need: 4,
        text: () => T ? 'Drag on the right side of the screen to look around.' : 'Move the mouse to look around.' },
      { id: 'move', kind: 'do', icon: 'run', title: 'Move', need: 10,
        text: () => T ? 'Push the stick on the left to walk about.' : `Walk with ${k('moveF')} ${k('moveL')} ${k('moveB')} ${k('moveR')}.` },
      { id: 'jump', kind: 'do', icon: 'jump', title: 'Jump', need: 3,
        text: () => T ? 'Tap the jump button 3 times.' : `Press ${k('jump')} to jump. Jump 3 times.` },
      { id: 'walk', kind: 'do', icon: 'run', title: 'Walk quietly', need: 1.5,
        text: () => (T ? 'Push the stick only a little to walk slowly.' : `Hold ${k('walk')} while you move to walk slowly.`)
          + (T ? ' Enemies hear you run, not walk.' : ' Running makes footsteps that enemies can hear. Walking is silent.') },
      { id: 'shoot', kind: 'do', icon: 'target', title: 'Shoot the targets', need: 3,
        text: () => T ? 'Three targets ahead. Aim with the right side and tap the fire button. Headshots hit hardest.'
          : 'Three targets are standing in front of you. Aim and click to shoot. Headshots do the most damage, and standing still makes you more accurate.' },
      { id: 'reload', kind: 'do', icon: 'reload', title: 'Reload', need: 1,
        text: () => (T ? 'Tap the reload button.' : `Press ${k('reload')} to reload.`) + (T ? ' If it is full, fire a few shots first.' : ' If your gun is already full, fire a few shots first.') },
      { id: 'buy', kind: 'do', icon: 'cart', title: 'Buy a rifle', need: 1,
        text: () => (T ? 'Tap the cart, pick a rifle, then close the menu.' : `Press ${k('buy')} to open the buy menu, pick a rifle, then close it.`)
          + ' Everything is free here.' },
      { id: 'swap', kind: 'do', icon: 'swap', title: 'Switch weapons', need: 2,
        text: () => T ? 'Tap the switch button to change between rifle and pistol.' : `Press ${k('w2')} for your pistol and ${k('w1')} for your rifle (or use the mouse wheel).` },
      { id: 'plant', kind: 'do', icon: 'bomb', title: 'Plant at site A', need: 1,
        text: () => T ? 'Take the bomb to site A (follow the light) and hold the hand button until it\'s planted.'
          : `You're carrying the bomb. Go to bomb site A (follow the light), then hold ${k('use')} until it's planted. Stand still while you plant.` },
      { id: 'defuse', kind: 'do', icon: 'fuse', title: 'Defuse it', need: 1,
        text: () => T ? `Now defend. Look at the bomb and hold the hand button for ${RULES.defuseTime} seconds.`
          : `Now be the defender. Look at the bomb and hold ${k('use')} for ${RULES.defuseTime} seconds before it goes off.` },
      { id: 'end', kind: 'end', icon: 'trophy', title: "You're ready",
        text: () => `<ul class="tut-list">`
          + `<li>Matches are 2 against 2: Attackers plant the bomb at A or B, Defenders stop them or defuse it.</li>`
          + `<li>First team to ${RULES.winRounds} rounds wins. Teams switch sides after ${RULES.halftimeAfter}.</li>`
          + `<li>You start with $${MONEY.start}. Kills and every round, won or lost, earn more.</li>`
          + `<li>You can buy for the first ${RULES.buyTime} seconds of a round, near your spawn.</li>`
          + `<li>${T ? 'The list button shows the scores.' : `Hold ${k('score')} for the scores. ${k('alt')} zooms with a sniper rifle, ${k('drop')} drops your gun.`}</li>`
          + `</ul>` },
    ];
  }

  step() { return this.steps[this.i]; }

  go(i) {
    this.i = Math.min(i, this.steps.length - 1);
    this.prog = 0;
    this.note = '';
    const s = this.step();
    if (s.id === 'shoot') { this.kills = 0; this.spawnTargets(); }
    if (s.id === 'swap') { this.swaps = 0; this.lastW = this.app.game && this.app.game.me.weapon; }
    if (s.id === 'jump') this.wasGround = true;
    if (s.id === 'plant') this.showBeacon(true);
    else this.showBeacon(false);
    if (s.kind === 'end') {
      markDone();
      const g = this.app.game;
      if (g && !this.touch) g.input.releaseForMenu();      // (free the mouse for the buttons)
    }
    this.render();
  }

  next() {
    if (this.i < this.steps.length - 1) this.go(this.i + 1);
  }

  onClick(e) {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    e.preventDefault();
    this.act(b.dataset.act);
  }

  act(a) {
    if (a === 'next' || a === 'skip') return this.next();
    if (a === 'end') return this.go(this.steps.length - 1);
    if (a === 'match') return this.onMatch && this.onMatch();
    if (a === 'menu') return this.onMenu && this.onMenu();
    if (a === 'stay') {
      this.el.classList.add('hidden');
      document.body.classList.remove('tut-mode');
      const g = this.app.game;
      if (g && !this.touch && !g.paused) g.input.requestLock();
    }
  }

  render() {
    const s = this.step(), n = this.steps.length - 2;     // (the welcome and the last card don't count as steps)
    const num = this.steps.indexOf(s);
    const head = s.kind === 'do'
      ? `<span class="tut-count">Step ${num} of ${n}</span>`
      : `<span class="tut-count">${s.kind === 'end' ? 'Tutorial complete' : 'Tutorial'}</span>`;
    const close = s.kind === 'end' ? '' : '<button class="tut-x" data-act="end" aria-label="End the tutorial">✕</button>';
    let foot = '';
    if (s.kind === 'info') foot = `<button class="primary tut-go" data-act="next">${this.touch ? 'Start' : 'Next'}</button>`;
    else if (s.kind === 'do') foot = '<span class="tut-key"><kbd>Enter</kbd> skips this step</span>';      // (phones: a Skip button, below)
    else foot = `<button class="primary" data-act="match">${iconHTML('[[play]]')}Play a bot match</button>`
      + '<button class="secondary" data-act="stay">Stay here</button>'
      + '<button class="ghost" data-act="menu">Main menu</button>';
    this.el.className = `tut tut-${s.kind}`;
    if (this.touch && s.kind !== 'end') {
      // phones: one row for the title, the step number, Skip and close, so the card stays clear of the crosshair
      const skip = s.kind === 'do' ? '<button class="ghost tut-skip" data-act="skip">Skip</button>' : '';
      this.el.innerHTML = `<div class="tut-row">${iconHTML(`[[${s.icon}]]`)}<span class="tut-name">${esc(s.title)}</span>`
        + `${s.kind === 'do' ? `<span class="tut-count">${num}/${n}</span>` : ''}${skip}${close}</div>`
        + `<div class="tut-text">${s.text()}</div>`
        + `<div class="tut-note${this.note ? '' : ' hidden'}">${esc(this.note || '')}</div>`
        + (s.kind === 'do' ? '<div class="tut-bar"><i></i></div>' : `<div class="tut-foot">${foot}</div>`);
    } else this.el.innerHTML = `<div class="tut-head">${head}${close}</div>`
      + `<div class="tut-title">${iconHTML(`[[${s.icon}]]`)}<span>${esc(s.title)}</span></div>`
      + `<div class="tut-text">${s.text()}</div>`
      + `<div class="tut-note${this.note ? '' : ' hidden'}">${esc(this.note || '')}</div>`
      + (s.kind === 'do' ? '<div class="tut-bar"><i></i></div>' : '')
      + `<div class="tut-foot">${foot}</div>`;
    this.bar = this.el.querySelector('.tut-bar i');
    this.noteEl = this.el.querySelector('.tut-note');
    this.setBar();
  }

  setNote(t) {
    if (t === this.note) return;
    this.note = t;
    if (this.noteEl) { this.noteEl.textContent = t; this.noteEl.classList.toggle('hidden', !t); }
  }

  setBar() {
    const s = this.step();
    if (this.bar && s.need) this.bar.style.width = `${Math.round(Math.min(1, this.prog / s.need) * 100)}%`;
  }

  add(v) {
    const s = this.step();
    this.prog += v;
    this.setBar();
    if (this.prog >= s.need && !this.doneAt) {
      // a moment to see the full bar, then the next step
      this.doneAt = performance.now();
      this.el.classList.add('tut-done');
      // (after the defuse, time to read "Bomb defused" before the last card covers the middle of the screen)
      setTimeout(() => { this.doneAt = 0; if (this.step() === s) this.next(); }, s.id === 'defuse' ? 2200 : 650);
    }
  }

  // Every frame: watch what the player does for the current step.
  tick() {
    this.frame = requestAnimationFrame(() => this.tick());
    const now = performance.now(), dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const g = this.app.game, s = this.step();
    if (!g || !s || s.kind !== 'do' || this.doneAt) { this.prev = null; return; }
    const me = g.me;
    if (g.paused || !me.alive) { this.prev = null; return; }
    const p = this.prev;
    this.prev = { yaw: me.yaw, pitch: me.pitch, x: me.pos.x, z: me.pos.z, ground: me.onGround };
    if (!p) return;
    const speed = Math.hypot(me.vel.x, me.vel.z);
    switch (s.id) {
      case 'look': {
        let dy = me.yaw - p.yaw;
        dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        this.add(Math.min(1.2, Math.abs(dy) + Math.abs(me.pitch - p.pitch)));
        break;
      }
      case 'move':
        this.add(Math.min(3, Math.hypot(me.pos.x - p.x, me.pos.z - p.z)));     // (a respawn jump does not count)
        break;
      case 'jump':
        if (p.ground && !me.onGround && me.vel.y > 1) this.add(1);
        break;
      case 'walk': {
        const quiet = me.onGround && speed > 0.6 && speed < 3.4;
        if (quiet) this.add(dt);
        this.setNote(me.onGround && speed >= 3.4 ? 'That is running. Slow down a little.' : '');
        break;
      }
      case 'reload':
        if (me.reloading > 0) this.add(1);
        break;
      case 'buy':
        if (me.inv.primary && !g.buyOpen) this.add(1);
        this.setNote(me.inv.primary && g.buyOpen ? 'Nice. Now close the buy menu.' : '');
        break;
      case 'swap':
        if (me.weapon !== this.lastW) { this.lastW = me.weapon; this.add(1); }
        break;
      case 'plant': {
        const b = g.bomb, site = g.world.sites && g.world.sites.A;
        if (b.state === 'planted') { this.add(1); break; }
        if (b.state === 'dropped') this.setNote('You dropped the bomb. Walk over it to pick it up.');
        else if (b.state !== 'carried' || b.carrier !== this.app.myId) this.setNote('A new bomb is on its way.');
        else if (site) {
          const d = Math.hypot(me.pos.x - site.x, me.pos.z - site.z);
          this.setNote(g.world.siteAt(me.pos.x, me.pos.z) ? (me.using ? 'Planting… keep still.' : 'You are on the site. Plant now.') : `Site A is ${Math.round(d)} m away (marked A on the map).`);
        }
        break;
      }
      case 'defuse': {
        const b = g.bomb;
        if (b.state !== 'planted') break;
        const d = Math.hypot(me.pos.x - b.x, me.pos.z - b.z);
        this.setNote(d > 2 ? 'Go right up to the bomb.' : g.eligibleUse() === 'look' ? 'Look down at the bomb.' : '');
        break;
      }
    }
  }

  // The server's messages (main.js passes them on): kills, plants, defuses.
  onMessage(msg) {
    const s = this.step();
    if (!s || s.kind !== 'do' || !msg) return;
    if (s.id === 'shoot' && msg.t === 'kill' && msg.killer === this.app.myId && this.targets.includes(msg.victim)) {
      this.kills++;
      this.add(1);
    } else if (s.id === 'plant' && msg.t === 'planted') this.add(1);
    else if (s.id === 'defuse' && msg.t === 'defused') this.add(1);
    else if (s.id === 'defuse' && msg.t === 'explode') {
      // too late: back to planting the new bomb (the range brings one 3 s later)
      this.go(this.steps.findIndex(x => x.id === 'plant'));
      this.setNote('The bomb went off. Plant the new one and try again.');
    }
  }

  // Three still targets in front of the player, in plain sight, 7–20 m away (added to the local practice server).
  spawnTargets() {
    const srv = this.app.server, g = this.app.game;
    if (!srv || !g || !srv.world || this.targets.length) return;
    const w = srv.world, nav = srv.navGrid(), me = g.me;
    const px = me.pos.x, py = me.pos.y, pz = me.pos.z;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    const picked = [];
    const fits = (wide) => (x, y, z) => {
      const dx = x - px, dz = z - pz, d = Math.hypot(dx, dz);
      if (d < 7 || d > (wide ? 28 : 20) || Math.abs(y - py) > 1.5) return false;
      if (!wide && (dx * fx + dz * fz) / d < 0.6) return false;
      if (picked.some(([a, , b]) => Math.hypot(a - x, b - z) < 3)) return false;
      if (w.blocked(x, z, 0.4, y)) return false;
      return w.los(px, py + 1.6, pz, x, y + 1.3, z);
    };
    for (let k = 0; k < 3; k++) {
      let i = nav.randomNode(fits(false), 800);
      if (!fits(false)(nav.x[i], nav.y[i], nav.z[i])) i = nav.randomNode(fits(true), 800);
      picked.push([nav.x[i], nav.y[i], nav.z[i]]);
    }
    for (const [x, y, z] of picked) {
      const p = srv.addBot('def', {
        dummy: true, home: [x, z], x, y: w.groundAt(x, z, 0.38, y), z, alive: true,
        yaw: Math.atan2(-(px - x), -(pz - z)), armor: 0, helmet: false, inv: { primary: null, secondary: 'usp' },
      }, { kind: 'range', behavior: 'still', level: 'easy' }, ' (target)');
      p.w = 'usp';
      this.targets.push(p.id);
    }
    srv.broadcastRoster();
  }

  // A tall column of light over bomb site A, so it can be found from anywhere.
  showBeacon(on) {
    const g = this.app.game;
    if (!on) {
      if (this.beacon && this.beacon.parent) this.beacon.parent.remove(this.beacon);
      return;
    }
    if (!g || !g.world || !g.world.sites || !g.world.sites.A) return;
    if (!this.beacon) {
      const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#f0a040';
      const col = new THREE.Color();
      try { col.set(accent); } catch (e) { col.set('#f0a040'); }
      const grp = new THREE.Group();
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.9, 30, 20, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      beam.position.y = 15;
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2, 40),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.06;
      grp.add(beam, ring);
      grp.renderOrder = 5;
      this.beacon = grp;
    }
    const a = g.world.sites.A;
    this.beacon.position.set(a.x, g.world.groundAt ? g.world.groundAt(a.x, a.z, 0.3, 0) : 0, a.z);
    if (!this.beacon.parent) g.scene.add(this.beacon);
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    window.removeEventListener('keydown', this.onKey);
    this.showBeacon(false);
    if (this.beacon) this.beacon.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    this.el.remove();
    document.body.classList.remove('tut-mode');
  }
}
