// Empires (experimental, test account only): the game on your screen. A flat map seen from above on a 2D canvas: the
// land, every nation's territory, names and armies, buildings, boats, warships, missiles in flight, blasts and fallout.
// You pick where you start, then click (tap) land to send that share of your army at it. Build, research, strike, sail,
// and deal with the other nations. Everything is decided by the host (emhost.js); this only draws it and sends orders.
// Its HUD: the #emp root and its emp-* / em-* classes (style.css).
import { unrle, waterBodies, WATER, PLAIN, HILL, TERRAIN_NAME } from './emmap.js';
import { EM, EM_BUILD_KINDS, EM_TECH_IDS, EM_STRIKES, EM_SAYS, SAY_ALLIES, emMapName } from './emhost.js';
import { icon } from './icons.js';
import * as sfx from './audio.js';

// the nations' colours (index = nation)
export const EM_COLORS = ['#e8524a', '#3f8ff0', '#4fc25b', '#f2b233', '#a66cf0', '#2fc7c0', '#f07ad0', '#ff8b3d', '#9bd14a', '#3a4fc2', '#d9d24a', '#c9774f', '#e0e0e0', '#7a2fbf', '#1f9e6e', '#b8325a'];
const NC = EM_COLORS.length;
const RGB = EM_COLORS.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
const S = 4;
const RATIOS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const TOOL_KEYS = { KeyQ: 'attack', KeyC: 'city', KeyF: 'fort', KeyP: 'port', KeyO: 'silo', KeyV: 'sam', KeyN: 'ship', KeyM: 'missile', KeyK: 'nuke', KeyH: 'hbomb', KeyL: 'ally' };
const GROUP = { city: 'build', fort: 'build', port: 'build', silo: 'build', sam: 'build', missile: 'strike', nuke: 'strike', hbomb: 'strike' };
const TOOL_ICON = { attack: 'swords', city: 'city', fort: 'fort', port: 'anchor', silo: 'rocket', sam: 'radar', ship: 'ship', missile: 'rocket', nuke: 'blast', hbomb: 'blast', ally: 'ally' };
const TOOL_NAME = { attack: 'Attack', city: 'City', fort: 'Fort', port: 'Port', silo: 'Silo', sam: 'SAM', ship: 'Navy', missile: 'Missile', nuke: 'Nuke', hbomb: 'H-bomb', ally: 'Ally' };
const TOOL_TIP = {
  city: 'City (C): +troop limit and gold', fort: 'Fort (F): land round it is much harder to take', port: 'Port (P): send boats, build warships',
  silo: 'Missile silo (O): launches your missiles and nukes', sam: `SAM site (V): shoots down missiles within ${EM.samR} tiles`,
  missile: `Missile (M): wrecks buildings and troops (radius ${EM.strike.missile.r})`, nuke: `Nuke (K): wipes out land (radius ${EM.strike.nuke.r}), fallout for ${EM.strike.nuke.fall} s`,
  hbomb: `Hydrogen bomb (H): radius ${EM.strike.hbomb.r}, fallout for ${EM.strike.hbomb.fall} s`,
};
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => { v = Math.max(0, Math.floor(v || 0)); return v < 1000 ? String(v) : v < 10000 ? (v / 1000).toFixed(1) + 'k' : v < 1e6 ? Math.round(v / 1000) + 'k' : (v / 1e6).toFixed(1) + 'M'; };
const clock = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class EmpiresGame {
  constructor({ transport, myId, roster, practice, settings, onPause, em }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings; this.onPause = onPause;
    this.emMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.input = { enabled: true, requestLock() {}, destroy() {} };
    const s = em;
    this.W = s.map.W; this.H = s.map.H; this.land = s.map.land; this.mapName = s.map.name || emMapName(s.map.id);
    this.t = unrle(s.map.t, this.W * this.H);
    this.own = unrle(s.own, this.W * this.H, Int16Array);
    const wb = waterBodies({ W: this.W, H: this.H, t: this.t });
    this.coast = new Uint8Array(this.W * this.H);
    for (let i = 0; i < this.t.length; i++) {
      if (this.t[i] === WATER) continue;
      for (const n of [i - 1, i + 1, i - this.W, i + this.W]) if (this.t[n] === WATER && wb.sizes[wb.body[n]] >= 40) { this.coast[i] = 1; break; }
    }
    this.nations = []; this.nums = []; this.attacks = []; this.fronts = new Map(); this.boats = new Map(); this.ships = new Map(); this.missiles = new Map();
    this.bld = new Map(); this.reload = new Map(); this.zones = [];
    this.booms = []; this.bubbles = new Map();
    this.ph = s.ph; this.phT = s.t; this.clockT = s.clock; this.stAt = performance.now() / 1000;
    this.spawnTime = s.spawnTime || EM.spawnTime; this.matchTime = s.matchTime || EM.matchTime;
    this.ratio = clamp(Number(localStorage.getItem('siteline-em-ratio')) || 0.3, 0.1, 1);
    this.tool = 'attack'; this.sub = null; this.panel = null;
    this.goldRate = 0; this.lastGold = null;
    this.applyState(s);

    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game-canvas';
    this.canvas.classList.add('emp-canvas');
    document.getElementById('stage').appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');
    this.terrain = this.drawTerrain();
    this.ownCv = document.createElement('canvas'); this.ownCv.width = this.W; this.ownCv.height = this.H;
    this.ownG = this.ownCv.getContext('2d');
    this.ownImg = this.ownG.createImageData(this.W, this.H);
    for (let i = 0; i < this.t.length; i++) this.paintTile(i);
    this.ownDirty = true;
    this.labels = []; this.labelT = 0;

    this.root = document.getElementById('emp');
    this.root.classList.remove('hidden');
    this.buildHud();
    document.body.classList.add('emp-mode');
    document.body.classList.toggle('touch', !!settings.touch);
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    this.bindInput();
    this.bindChat();
    this.onResize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      this.vw = Math.max(1, window.innerWidth); this.vh = Math.max(1, window.innerHeight); this.dpr = dpr;
      this.canvas.width = Math.round(this.vw * dpr); this.canvas.height = Math.round(this.vh * dpr);
      this.fitZ = Math.min(this.vw / this.W, this.vh / this.H);
      if (!this.cam) this.cam = { x: this.W / 2, y: this.H / 2, z: this.fitZ * 0.96 };
      this.clampCam();
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    this.centered = false;
  }

  now() { return performance.now() / 1000; }
  get me() { return this.nations.find(n => n.id === this.myId) || null; }
  num(i) { const k = i * 5, a = this.nums; return { troops: a[k] || 0, gold: a[k + 1] || 0, tiles: a[k + 2] || 0, cap: a[k + 3] || 1, mul: (a[k + 4] || 100) / 100 }; }
  allied(a, b) { const n = this.nations[a]; return !!(n && n.allies.includes(b)); }
  has(k) { const me = this.me; return !!(me && me.tech.includes(k)); }
  onLoaded() {}
  applyGraphics() {}

  // ---------- messages ----------
  applyState(s) {
    this.nations = s.nations || this.nations;
    if (s.bld) { this.bld = new Map(s.bld); }
    if (s.zones) { const now = this.now(), c = s.clock ?? this.clockT; this.zones = s.zones.map(([x, y, r, until]) => ({ x, y, r, end: now + (until - c), len: Math.max(1, until - c) })); for (const z of this.zones) { const old = (this.oldZones || []).find(q => q.x === z.x && q.y === z.y); if (old) z.len = old.len; } this.oldZones = this.zones; }
    if (s.ph) { if (s.ph !== this.ph && s.ph === 'play') this.started(); this.ph = s.ph; }
    if (s.t != null) { this.phT = s.t; this.clockT = s.clock ?? this.clockT; this.stAt = this.now(); }
    if (this.panel === 'tech') this.renderTech();
  }
  started() { sfx.playChime(true); }
  onMessage(m) {
    switch (m.t) {
      case 'em': this.applyState(m.s); this.renderBoard(); return;
      case 'emt': {
        const c = m.c || [], now = this.now();
        for (let k = 0; k < c.length; k += 2) {
          const i = c[k], was = this.own[i], o = c[k + 1] - 1;
          this.own[i] = o; this.paintAround(i);
          if (o >= 0 && was !== o) this.addFront(o, was, i, now);
        }
        if (c.length) { this.ownDirty = true; this.labelT = Math.min(this.labelT, 0.15); }
        this.nums = m.n || this.nums;
        this.attacks = [];
        for (let k = 0; k < (m.a || []).length; k += 3) this.attacks.push({ from: m.a[k], to: m.a[k + 1], troops: m.a[k + 2] });
        this.track(this.boats, m.b || [], now, (o, v) => { o.troops = v; });
        this.track(this.ships, m.w || [], now, (o, v) => { o.hp = v; });
        // missiles in flight
        const seen = new Set(), ms = m.m || [];
        for (let k = 0; k < ms.length; k += 7) {
          const id = ms[k]; seen.add(id);
          const o = this.missiles.get(id) || {};
          Object.assign(o, { n: ms[k + 1], kind: EM_STRIKES[ms[k + 2]], from: ms[k + 3], to: ms[k + 4], t: ms[k + 5] / 100, dur: ms[k + 6] / 100, at: now });
          this.missiles.set(id, o);
        }
        for (const id of [...this.missiles.keys()]) if (!seen.has(id)) this.missiles.delete(id);
        this.reload = new Map();
        for (let k = 0; k < (m.r || []).length; k += 2) this.reload.set(m.r[k], { left: m.r[k + 1] / 10, at: now });
        if (m.ph && m.ph !== this.ph) { if (m.ph === 'play') this.started(); this.ph = m.ph; }
        this.phT = m.pt; this.clockT = m.clock; this.stAt = now;
        const me = this.me;
        if (me) {
          const g = this.num(me.i).gold;
          if (this.lastGold != null && this.lastGoldAt) { const r = (g - this.lastGold) / Math.max(0.05, now - this.lastGoldAt); if (r >= 0) this.goldRate = this.goldRate * 0.9 + r * 0.1; }
          this.lastGold = g; this.lastGoldAt = now;
        }
        return;
      }
      case 'emEv': this.event(m); return;
      case 'emAsk': this.askPop(m.from); return;
      case 'chat': if (this.settings.showChat !== false) this.addFeed(`<b>${esc(m.name)}:</b> ${esc(m.text)}`, 9); return;
      case 'roster': this.roster = m.roster || this.roster; return;
    }
  }
  // the fronts: the tiles each attack took in the last moments (who took them from whom), where its soldiers are drawn
  addFront(from, to, i, now) {
    const key = from * 64 + to + 1;
    let f = this.fronts.get(key);
    if (!f) { f = { from, to, tiles: [] }; this.fronts.set(key, f); }
    f.tiles.push(i, now);
    if (f.tiles.length > 600) f.tiles.splice(0, f.tiles.length - 600);
  }
  // boats and warships: [id, nation, x·10, y·10, value]; carried smoothly from the last spot to the new one
  track(map, list, now, set) {
    const seen = new Set();
    for (let k = 0; k < list.length; k += 5) {
      const id = list[k], x = list[k + 2] / 10, y = list[k + 3] / 10;
      seen.add(id);
      const b = map.get(id);
      if (b) { const p = this.movePos(b, now); Object.assign(b, { px: p.x, py: p.y, x, y, at: now }); }
      else map.set(id, { n: list[k + 1], px: x, py: y, x, y, at: now });
      set(map.get(id), list[k + 4]);
    }
    for (const id of [...map.keys()]) if (!seen.has(id)) map.delete(id);
  }
  nm(i) { const n = this.nations[i]; return n ? `<span style="color:${EM_COLORS[i % NC]}">${esc(n.name)}</span>` : 'empty land'; }
  event(e) {
    const me = this.me, mine = (i) => me && me.i === i;
    switch (e.k) {
      case 'go': this.addFeed('The war begins: click land to send your army', 6); break;
      case 'out':
        this.addFeed(e.by >= 0 ? `${this.nm(e.n)} was conquered by ${this.nm(e.by)}` : `${this.nm(e.n)} is gone`);
        if (mine(e.n)) { sfx.playChime(false); this.flash(e.by >= 0 ? `Conquered by ${this.nations[e.by].name}` : 'Your empire has fallen', 'You can keep watching (Esc for the menu)'); }
        else if (mine(e.by)) sfx.playChime(true);
        break;
      case 'ally': this.addFeed(`${this.nm(e.a)} and ${this.nm(e.b)} are now allies`); if (mine(e.a) || mine(e.b)) sfx.playChime(true); break;
      case 'break': this.addFeed(`${this.nm(e.a)} betrayed ${this.nm(e.b)}!`); if (mine(e.b)) { sfx.playDeny(); this.flash('Betrayed!', `${this.nations[e.a].name} broke your alliance`); } break;
      case 'left': this.addFeed(`${this.nm(e.n)}'s player left: a bot rules it now`); break;
      case 'back': this.addFeed(`${this.nm(e.n)}'s player is back`); break;
      case 'failed': if (mine(e.n)) this.addFeed('Your landing failed: too few troops on the boat'); break;
      case 'sunk': if (mine(e.n)) this.addFeed(e.by >= 0 ? `${this.nm(e.by)} sank one of your boats` : 'One of your boats sank'); else if (mine(e.by)) this.addFeed(`You sank a boat of ${this.nm(e.n)}`); break;
      case 'shipSunk':
        if (mine(e.n)) { this.addFeed(e.by >= 0 ? `${this.nm(e.by)} sank one of your warships` : 'One of your warships sank'); sfx.playDeny(); }
        else if (mine(e.by)) this.addFeed(`You sank a warship of ${this.nm(e.n)}`);
        this.booms.push({ x: e.x + 0.5, y: e.y + 0.5, r: 1.5, kind: 'ship', at: this.now() });
        break;
      case 'gift':
        if (mine(e.b)) { this.addFeed(`${this.nm(e.a)} sent you ${e.gold ? `${fmt(e.gold)} gold` : `${fmt(e.troops)} troops`}`); sfx.playBuy(); }
        else if (mine(e.a)) this.addFeed(`Sent ${e.gold ? `${fmt(e.gold)} gold` : `${fmt(e.troops)} troops`} to ${this.nm(e.b)}`);
        break;
      case 'embargo': if (mine(e.a) || mine(e.b)) this.addFeed(e.on ? `${this.nm(e.a)} cut trade with ${this.nm(e.b)}` : `${this.nm(e.a)} trades with ${this.nm(e.b)} again`); break;
      case 'tech': this.addFeed(`${this.nm(e.n)} has researched ${e.tech === 'hydrogen' ? 'the HYDROGEN BOMB' : 'NUCLEAR WEAPONS'}`, 10); break;
      case 'launch': {
        const what = e.kind === 'hbomb' ? 'a HYDROGEN BOMB' : 'a NUKE';
        this.addFeed(`${this.nm(e.n)} launched ${what}${e.at >= 0 ? ` at ${this.nm(e.at)}` : ''}!`, 10);
        if (mine(e.at)) { this.warn(`${e.kind === 'hbomb' ? 'Hydrogen bomb' : 'Nuke'} incoming from ${this.nations[e.n].name}!`, e.x, e.y); this.siren(); }
        break;
      }
      case 'incoming': this.warn(`Missile incoming from ${this.nations[e.n] ? this.nations[e.n].name : '?'}!`, e.x, e.y); sfx.playBeep(null); break;
      case 'shot':
        this.booms.push({ x: e.x + 0.5, y: e.y + 0.5, r: 1.6, kind: 'shot', at: this.now(), sx: e.sx + 0.5, sy: e.sy + 0.5 });
        if (mine(e.by)) { this.addFeed(`Your SAM shot down ${e.kind === 'missile' ? 'a missile' : 'a NUKE'} from ${this.nm(e.n)}`); sfx.playChime(true); }
        else if (mine(e.n)) this.addFeed(`${this.nm(e.by)}'s SAM shot down your ${e.kind === 'missile' ? 'missile' : e.kind === 'nuke' ? 'nuke' : 'hydrogen bomb'}`);
        else if (e.kind !== 'missile') this.addFeed(`${this.nm(e.by)} shot down ${this.nm(e.n)}'s ${e.kind === 'nuke' ? 'nuke' : 'hydrogen bomb'}`);
        sfx.playExplosion(null);
        break;
      case 'boom': {
        this.booms.push({ x: e.x + 0.5, y: e.y + 0.5, r: e.r, kind: e.kind, at: this.now() });
        if (e.kind === 'missile') sfx.playExplosion(null); else { sfx.playExplosion(null); setTimeout(() => sfx.playExplosion(null), 180); this.shake = this.now(); }
        if (this.warnAt && Math.abs(this.warnAt.x - e.x) < 2 && Math.abs(this.warnAt.y - e.y) < 2) this.clearWarn();
        break;
      }
      case 'say': {
        const text = EM_SAYS[e.m].replace('{n}', this.nations[e.n] ? this.nations[e.n].name : '?');
        this.bubbles.set(e.from, { text, at: this.now() });
        this.addFeed(`${this.nm(e.from)}: ${esc(text)}${e.m === SAY_ALLIES ? ' <small>(to allies)</small>' : ''}`, 7);
        if (!mine(e.from)) sfx.playClick();
        break;
      }
    }
  }
  siren() { let k = 0; const beep = () => { if (!this.running || k++ >= 4) return; sfx.playBeep(null); setTimeout(beep, 420); }; beep(); }

  // ---------- the map pictures ----------
  drawTerrain() {
    const { W, H, t } = this, cv = document.createElement('canvas');
    cv.width = W * S; cv.height = H * S;
    const g = cv.getContext('2d'), img = g.createImageData(W * S, H * S), d = img.data;
    const dist = new Float32Array(W * H).fill(99), q = [];
    for (let i = 0; i < W * H; i++) if (t[i] !== WATER) { dist[i] = 0; q.push(i); }
    for (let k = 0; k < q.length; k++) {
      const i = q[k], x = i % W;
      for (const n of [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (n >= 0 && n < W * H && dist[n] > dist[i] + 1) { dist[n] = dist[i] + 1; q.push(n); }
    }
    const h = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) h[i] = t[i] === WATER ? -0.5 : t[i] === PLAIN ? 0.3 : t[i] === HILL ? 1.2 : 2.6;
    const hb = new Float32Array(W * H);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += h[(y + dy) * W + x + dx]; hb[y * W + x] = s / 9; }
    const hAt = (fx, fy) => {
      const x = clamp(fx, 0, W - 1.001), y = clamp(fy, 0, H - 1.001), xi = x | 0, yi = y | 0, u = x - xi, v = y - yi;
      const a = hb[yi * W + xi], b = hb[yi * W + Math.min(W - 1, xi + 1)], c = hb[Math.min(H - 1, yi + 1) * W + xi], e = hb[Math.min(H - 1, yi + 1) * W + Math.min(W - 1, xi + 1)];
      return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
    };
    let seed = 1;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let py = 0; py < H * S; py++) {
      for (let px = 0; px < W * S; px++) {
        const fx = (px + 0.5) / S - 0.5, fy = (py + 0.5) / S - 0.5, i = ((py / S) | 0) * W + ((px / S) | 0), ty = t[i];
        let r, gg, b;
        const nz = (rnd() - 0.5) * 10;
        if (ty === WATER) {
          const k = clamp((dist[i] - 1) / 9, 0, 1);
          r = 46 - 24 * k; gg = 118 - 50 * k; b = 160 - 46 * k;
          if (dist[i] <= 1) { r += 14; gg += 18; b += 10; }
        } else {
          const shade = clamp((hAt(fx - 0.6, fy - 0.6) - hAt(fx + 0.6, fy + 0.6)) * 34, -40, 40);
          if (ty === PLAIN) { r = 132; gg = 164; b = 92; }
          else if (ty === HILL) { r = 156; gg = 146; b = 98; }
          else { const k = clamp((hAt(fx, fy) - 2.1) / 0.5, 0, 1); r = 128 + 105 * k; gg = 120 + 110 * k; b = 108 + 122 * k; }
          r += shade; gg += shade; b += shade * 0.8;
          const x = i % W, y = (i / W) | 0, sx = px - x * S, sy = py - y * S;
          if ((sx === 0 && t[i - 1] === WATER) || (sx === S - 1 && t[i + 1] === WATER) || (sy === 0 && t[i - W] === WATER) || (sy === S - 1 && t[i + W] === WATER)) { r = 214; gg = 200; b = 146; }
        }
        const o = (py * W * S + px) * 4;
        d[o] = clamp(r + nz, 0, 255); d[o + 1] = clamp(gg + nz, 0, 255); d[o + 2] = clamp(b + nz, 0, 255); d[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    return cv;
  }
  paintTile(i) {
    const o = this.own[i], d = this.ownImg.data, k = i * 4;
    if (o < 0 || this.t[i] === WATER) { d[k + 3] = 0; return; }
    const W = this.W, own = this.own, t = this.t;
    const border = (t[i - 1] !== WATER && own[i - 1] !== o) || (t[i + 1] !== WATER && own[i + 1] !== o) || (t[i - W] !== WATER && own[i - W] !== o) || (t[i + W] !== WATER && own[i + W] !== o);
    const c = RGB[o % NC];
    if (border) { d[k] = Math.min(255, c[0] * 0.8 + 30); d[k + 1] = Math.min(255, c[1] * 0.8 + 30); d[k + 2] = Math.min(255, c[2] * 0.8 + 30); d[k + 3] = 245; }
    else { d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 120; }
  }
  paintAround(i) { const W = this.W; this.paintTile(i); this.paintTile(i - 1); this.paintTile(i + 1); this.paintTile(i - W); this.paintTile(i + W); }
  findLabels() {
    const { W, H, own } = this, d = this.dmap || (this.dmap = new Float32Array(W * H));
    for (let i = 0; i < W * H; i++) d[i] = own[i] < 0 ? 0 : 1e6;
    const R2 = 1.414;
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x, o = own[i];
      if (o < 0) continue;
      const v = (j, c) => (own[j] === o ? d[j] + c : c);
      d[i] = Math.min(d[i], v(i - 1, 1), v(i - W, 1), v(i - W - 1, R2), v(i - W + 1, R2));
    }
    for (let y = H - 2; y > 0; y--) for (let x = W - 2; x > 0; x--) {
      const i = y * W + x, o = own[i];
      if (o < 0) continue;
      const v = (j, c) => (own[j] === o ? d[j] + c : c);
      d[i] = Math.min(d[i], v(i + 1, 1), v(i + W, 1), v(i + W + 1, R2), v(i + W - 1, R2));
    }
    const best = new Map();
    for (let i = 0; i < W * H; i++) { const o = own[i]; if (o >= 0 && (!best.has(o) || d[i] > best.get(o)[1])) best.set(o, [i, d[i]]); }
    this.labels = [...best].map(([o, [i, r]]) => ({ o, x: (i % W) + 0.5, y: ((i / W) | 0) + 0.5, r }));
  }

  // ---------- the camera ----------
  clampCam() {
    const c = this.cam;
    c.z = clamp(c.z, this.fitZ * 0.8, 48);
    const hw = this.vw / 2 / c.z, hh = this.vh / 2 / c.z;
    c.x = this.W / 2 <= hw ? this.W / 2 : clamp(c.x, hw - 4, this.W - hw + 4);
    c.y = this.H / 2 <= hh ? this.H / 2 : clamp(c.y, hh - 4, this.H - hh + 4);
  }
  toTile(sx, sy) { const c = this.cam; return [(sx - this.vw / 2) / c.z + c.x, (sy - this.vh / 2) / c.z + c.y]; }
  tileAt(sx, sy) { const [x, y] = this.toTile(sx, sy); if (x < 0 || y < 0 || x >= this.W || y >= this.H) return -1; return (y | 0) * this.W + (x | 0); }
  zoomAt(sx, sy, f) {
    const [x, y] = this.toTile(sx, sy), c = this.cam;
    c.z = clamp(c.z * f, this.fitZ * 0.8, 48);
    c.x = x - (sx - this.vw / 2) / c.z; c.y = y - (sy - this.vh / 2) / c.z;
    this.clampCam();
  }
  centerOnMe() {
    const me = this.me;
    if (!me) return;
    const l = this.labels.find(q => q.o === me.i);
    const at = l ? [l.x, l.y] : me.spawn >= 0 ? [me.spawn % this.W, (me.spawn / this.W) | 0] : null;
    if (!at) return;
    this.lookAt(at[0], at[1]);
  }
  lookAt(x, y) { this.cam.x = x; this.cam.y = y; this.cam.z = Math.max(this.cam.z, this.fitZ * 2.2); this.clampCam(); }

  // ---------- input ----------
  bindInput() {
    const cv = this.canvas, ptrs = new Map();
    let drag = null, pinch = null, press = null;
    const pos = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    this.h = {
      down: (e) => {
        if (this.paused) return;
        cv.setPointerCapture && cv.setPointerCapture(e.pointerId);
        const [x, y] = pos(e);
        ptrs.set(e.pointerId, { x, y });
        this.closePop();
        if (ptrs.size === 1) {
          drag = { x, y, cx: this.cam.x, cy: this.cam.y, moved: false, button: e.button };
          clearTimeout(press);
          if (e.pointerType !== 'mouse') press = setTimeout(() => { if (drag && !drag.moved) { drag.moved = true; this.nationPop(this.tileAt(x, y), x, y); } }, 520);
        } else if (ptrs.size === 2) {
          clearTimeout(press);
          const [a, b] = [...ptrs.values()];
          pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.cam.z, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
          if (drag) drag.moved = true;
        }
      },
      move: (e) => {
        const [x, y] = pos(e);
        if (e.pointerType === 'mouse') this.hover = { x, y };
        if (!ptrs.has(e.pointerId)) return;
        ptrs.set(e.pointerId, { x, y });
        if (pinch && ptrs.size >= 2) {
          const [a, b] = [...ptrs.values()];
          const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
          this.zoomAt(mx, my, (pinch.z * d / Math.max(10, pinch.d)) / this.cam.z);
          this.cam.x -= (mx - pinch.mx) / this.cam.z; this.cam.y -= (my - pinch.my) / this.cam.z;
          pinch.mx = mx; pinch.my = my;
          this.clampCam();
        } else if (drag) {
          if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) > 7) { drag.moved = true; clearTimeout(press); }
          if (drag.moved) { this.cam.x = drag.cx - (x - drag.x) / this.cam.z; this.cam.y = drag.cy - (y - drag.y) / this.cam.z; this.clampCam(); }
        }
        // on a touch screen the target ring follows your finger for strikes / buildings
        if (e.pointerType !== 'mouse') this.hover = { x, y, touch: true };
      },
      up: (e) => {
        clearTimeout(press);
        const [x, y] = pos(e);
        ptrs.delete(e.pointerId);
        if (ptrs.size < 2) pinch = null;
        if (drag && ptrs.size === 0) {
          if (!drag.moved && !this.paused) {
            if (drag.button === 2) this.nationPop(this.tileAt(x, y), x, y);
            else if (drag.button === 0) this.tap(this.tileAt(x, y));
          }
          drag = null;
        }
        if (e.pointerType !== 'mouse') this.hover = null;
      },
      wheel: (e) => { e.preventDefault(); if (this.paused) return; const [x, y] = pos(e); this.zoomAt(x, y, Math.exp(-clamp(e.deltaY, -200, 200) * 0.0016)); },
      ctx: (e) => e.preventDefault(),
      leave: () => { this.hover = null; },
      key: (e) => {
        if (/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
        const down = e.type === 'keydown';
        this.keys = this.keys || new Set();
        if (down) this.keys.add(e.code); else this.keys.delete(e.code);
        if (!down) return;
        if (e.code === 'Escape') {
          if (this.pop) this.closePop(); else if (this.panel) this.closePanel(); else if (this.chatOpen) this.closeChat();
          else if (this.sub || this.tool !== 'attack') { this.sub = null; this.setTool('attack'); }
          else if (this.paused) { const b = document.getElementById('btn-resume'); if (b && !document.getElementById('pause').classList.contains('hidden')) b.click(); }
          else if (this.onPause) this.onPause();
          return;
        }
        if (this.paused || this.chatOpen) return;
        if (e.code === 'Enter' || e.code === 'KeyY' || e.code === 'KeyT') { e.preventDefault(); this.openChat(); return; }
        const dig = /^Digit(\d)$/.exec(e.code);
        if (dig) { this.setRatio(RATIOS[(Number(dig[1]) + 9) % 10]); return; }
        if (TOOL_KEYS[e.code]) { this.setTool(TOOL_KEYS[e.code]); return; }
        if (e.code === 'KeyB') { this.toggleSub('build'); return; }
        if (e.code === 'KeyX') { this.toggleSub('strike'); return; }
        if (e.code === 'KeyR') { this.togglePanel('tech'); return; }
        if (e.code === 'KeyG') { this.togglePanel('talk'); return; }
        if (e.code === 'Space') { e.preventDefault(); this.centerOnMe(); return; }
        if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomAt(this.vw / 2, this.vh / 2, 1.25);
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomAt(this.vw / 2, this.vh / 2, 0.8);
        if (e.code === 'Tab') { e.preventDefault(); this.root.classList.toggle('emp-board-open'); }
      },
      blur: () => { if (this.keys) this.keys.clear(); },
    };
    cv.addEventListener('pointerdown', this.h.down);
    cv.addEventListener('pointermove', this.h.move);
    cv.addEventListener('pointerup', this.h.up);
    cv.addEventListener('pointercancel', this.h.up);
    cv.addEventListener('pointerleave', this.h.leave);
    cv.addEventListener('wheel', this.h.wheel, { passive: false });
    cv.addEventListener('contextmenu', this.h.ctx);
    window.addEventListener('keydown', this.h.key);
    window.addEventListener('keyup', this.h.key);
    window.addEventListener('blur', this.h.blur);
  }
  setRatio(r) {
    this.ratio = clamp(r, 0.1, 1);
    localStorage.setItem('siteline-em-ratio', String(this.ratio));
    this.el.ratio.value = String(Math.round(this.ratio * 100));
    this.el.ratioTxt.textContent = `${Math.round(this.ratio * 100)}%`;
  }
  setTool(tool) {
    this.tool = this.tool === tool && tool !== 'attack' ? 'attack' : tool;
    if (GROUP[this.tool]) this.sub = GROUP[this.tool];
    else if (this.tool !== 'attack') this.sub = null;
    this.renderTools();
    sfx.playClick();
  }
  toggleSub(g) { this.sub = this.sub === g ? null : g; if (GROUP[this.tool] && GROUP[this.tool] !== this.sub) this.tool = 'attack'; this.renderTools(); sfx.playClick(); }
  renderTools() {
    for (const b of this.root.querySelectorAll('[data-tool]')) b.classList.toggle('on', b.dataset.tool === this.tool);
    for (const b of this.root.querySelectorAll('[data-group]')) b.classList.toggle('on', this.sub === b.dataset.group || GROUP[this.tool] === b.dataset.group);
    for (const s of this.root.querySelectorAll('.em-sub')) s.classList.toggle('hidden', s.dataset.sub !== this.sub);
  }
  // a click / tap on the map
  tap(i) {
    if (i < 0) return;
    const me = this.me, o = this.own[i];
    if (!me || !me.alive) return;
    if (this.ph === 'spawn') { this.transport.send({ t: 'emSpawn', i }); sfx.playClick(); return; }
    if (this.ph !== 'play') return;
    const tool = this.tool;
    if (tool === 'attack') {
      if (this.t[i] === WATER || o === me.i) return;
      if (o >= 0 && this.allied(me.i, o)) { this.hint(`You are allied with ${this.nations[o].name}`); return; }
      this.transport.send({ t: 'emAttack', i, r: this.ratio });
      this.ping = { i, at: this.now() };
      return;
    }
    if (tool === 'ally') { if (o >= 0 && o !== me.i) this.allyAction(o); this.setTool('attack'); return; }
    if (tool === 'ship') {
      const ok = this.canShip(i);
      if (ok !== true) { this.hint(ok); sfx.playDeny(); return; }
      this.transport.send({ t: 'emShip', i });
      if (this.t[i] !== WATER) { sfx.playBuy(); } else { sfx.playClick(); this.ping = { i, at: this.now() }; }
      return;
    }
    if (EM.strike[tool]) {
      const ok = this.canStrike(i, tool);
      if (ok !== true) { this.hint(ok); sfx.playDeny(); return; }
      if (tool !== 'missile') {
        // a nuke on land touching your own or an ally's: ask first
        const hurt = this.blastHits(i, EM.strike[tool].r);
        if (hurt) { this.confirmPop(`The blast would hit ${hurt}. Launch anyway?`, 'Launch', () => this.fire(i, tool)); return; }
      }
      this.fire(i, tool);
      return;
    }
    const ok = this.canBuild(i, tool);
    if (ok !== true) { this.hint(ok); sfx.playDeny(); return; }
    this.transport.send({ t: 'emBuild', i, k: tool });
    sfx.playBuy();
    this.sub = null;
    this.setTool('attack');
  }
  fire(i, kind) { this.transport.send({ t: 'emStrike', i, k: kind }); sfx.playBuy(); this.ping = { i, at: this.now() }; }
  blastHits(i, R) {
    const me = this.me, W = this.W, cx = i % W, cy = (i / W) | 0, names = new Set();
    for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
      if (dx * dx + dy * dy > R * R) continue;
      const x = cx + dx, y = cy + dy;
      if (x < 0 || y < 0 || x >= W || y >= this.H) continue;
      const o = this.own[y * W + x];
      if (o === me.i) names.add('your own land'); else if (o >= 0 && this.allied(me.i, o)) names.add(`your ally ${this.nations[o].name}`);
    }
    return [...names].join(' and ');
  }
  price(kind) {
    const me = this.me, b = EM.build[kind] || EM.ship;
    return Math.round(b.cost * (1 + b.step * ((me && me.bought && me.bought[kind]) || 0)) * (this.has('industry') ? 0.75 : 1));
  }
  canBuild(i, kind) {
    const me = this.me, W = this.W, b = EM.build[kind];
    if (!me || !b) return 'Nothing to build';
    if (b.tech && !this.has(b.tech)) return `Research ${EM.tech[b.tech].name} first (R)`;
    if (i < 0 || this.t[i] === WATER || this.own[i] !== me.i) return 'Build on your own land';
    if (kind === 'port' && !this.coast[i]) return 'A port goes on the coast';
    const x = i % W, y = (i / W) | 0;
    for (const q of this.bld.keys()) if (Math.abs(q % W - x) <= 2 && Math.abs(((q / W) | 0) - y) <= 2) return 'Too close to another building';
    if (this.num(me.i).gold < this.price(kind)) return `Not enough gold (${fmt(this.price(kind))} needed)`;
    return true;
  }
  myShips() { const me = this.me; return [...this.ships.values()].filter(s => me && s.n === me.i); }
  canShip(i) {
    const me = this.me;
    if (this.t[i] !== WATER) {
      if (this.bld.get(i) !== 3 || this.own[i] !== me.i) return 'Navy: tap one of your ports to build a warship, or the sea to send one';
      if (this.myShips().length >= EM.ship.max) return `At most ${EM.ship.max} warships`;
      if (this.num(me.i).gold < this.price('ship')) return `Not enough gold (${fmt(this.price('ship'))} needed)`;
      return true;
    }
    if (!this.myShips().length) return 'You have no warships: tap one of your ports to build one';
    return true;
  }
  silosReady() { const me = this.me; return [...this.bld].filter(([i, k]) => k === 4 && this.own[i] === me.i && !this.reloading(i)).length; }
  reloading(i) { const r = this.reload.get(i); return r ? Math.max(0, r.left - (this.now() - r.at)) : 0; }
  canStrike(i, kind) {
    const me = this.me, S = EM.strike[kind];
    if (!this.has(S.tech)) return `Research ${EM.tech[S.tech].name} first (R)`;
    if (![...this.bld].some(([j, k]) => k === 4 && this.own[j] === me.i)) return 'Build a missile silo first';
    if (!this.silosReady()) return 'Your silos are reloading';
    const o = this.own[i];
    if (o === me.i && kind === 'missile') return 'That is your own land';
    if (o >= 0 && o !== me.i && this.allied(me.i, o)) return `You are allied with ${this.nations[o].name}`;
    if (this.num(me.i).gold < S.cost) return `Not enough gold (${fmt(S.cost)} needed)`;
    return true;
  }
  allyAction(o) {
    const me = this.me;
    if (!me) return;
    if (this.allied(me.i, o)) this.confirmPop(`Break your alliance with ${this.nations[o].name}? Everyone will know: for ${EM.traitorTime} s your land is easier to take, your gold halves and nobody will ally with you.`, 'Betray them', () => this.transport.send({ t: 'emBreak', n: o }));
    else { this.transport.send({ t: 'emAlly', n: o }); sfx.playClick(); }
  }

  // ---------- the HUD ----------
  buildHud() {
    const r = this.root;
    const sub = (name, kinds) => `<div class="em-sub hidden" data-sub="${name}">${kinds.map(k => `<button type="button" data-tool="${k}" title="${esc(TOOL_TIP[k] || '')}">${icon(TOOL_ICON[k])}<span>${TOOL_NAME[k]}</span><small></small></button>`).join('')}</div>`;
    r.innerHTML = `
      <div class="emp-top"><div class="emp-phase"></div><div class="emp-goal"></div></div>
      <div class="emp-me"></div>
      <div class="emp-side"><button class="emp-board-btn" type="button" aria-label="Nations">${icon('list')}</button><div class="emp-board"></div><div class="emp-feed"></div></div>
      <div class="emp-btns"><button type="button" data-emp="center" aria-label="Your land">${icon('map')}</button><button type="button" data-emp="chat" aria-label="Chat">${icon('chat')}</button><button type="button" data-emp="menu" aria-label="Menu">${icon('pause')}</button></div>
      <div class="emp-attacks"></div>
      <div class="em-warn hidden"></div>
      <div class="emp-big"></div>
      <div class="emp-hint"></div>
      <div class="emp-asks"></div>
      <div class="emp-bottom">
        ${sub('build', ['city', 'fort', 'port', 'silo', 'sam'])}
        ${sub('strike', ['missile', 'nuke', 'hbomb'])}
        <label class="emp-ratio"><span>Send <b class="emp-ratio-txt"></b> of your army</span><input type="range" min="10" max="100" step="5"></label>
        <div class="emp-tools">
          <button type="button" data-tool="attack" title="Attack (Q)">${icon('swords')}<span>Attack</span></button>
          <button type="button" data-group="build" title="Build (B)">${icon('city')}<span>Build</span></button>
          <button type="button" data-tool="ship" title="Navy (N): tap your port to build a warship, the sea to send one">${icon('ship')}<span>Navy</span><small></small></button>
          <button type="button" data-group="strike" title="Strike (X)">${icon('rocket')}<span>Strike</span></button>
          <button type="button" data-panel="tech" title="Research (R)">${icon('flask')}<span>Research</span></button>
          <button type="button" data-panel="talk" title="Quick messages (G)">${icon('chat')}<span>Talk</span></button>
          <button type="button" data-tool="ally" title="Alliance (L): tap a nation to ask, or to break one">${icon('ally')}<span>Ally</span></button>
        </div>
      </div>
      <div class="em-panel hidden"></div>
      <div class="emp-pop hidden"></div>`;
    const q = (c) => r.querySelector(c);
    this.el = { phase: q('.emp-phase'), sub: q('.emp-goal'), me: q('.emp-me'), board: q('.emp-board'), feed: q('.emp-feed'), attacks: q('.emp-attacks'), big: q('.emp-big'), hint: q('.emp-hint'), asks: q('.emp-asks'), ratio: q('.emp-ratio input'), ratioTxt: q('.emp-ratio-txt'), tools: q('.emp-bottom'), pop: q('.emp-pop'), panel: q('.em-panel'), warn: q('.em-warn') };
    this.setRatio(this.ratio);
    this.el.ratio.addEventListener('input', () => this.setRatio(Number(this.el.ratio.value) / 100));
    for (const b of r.querySelectorAll('[data-tool]')) b.addEventListener('click', () => this.setTool(b.dataset.tool));
    for (const b of r.querySelectorAll('[data-group]')) b.addEventListener('click', () => this.toggleSub(b.dataset.group));
    for (const b of r.querySelectorAll('[data-panel]')) b.addEventListener('click', () => this.togglePanel(b.dataset.panel));
    this.renderTools();
    r.querySelector('.emp-board-btn').addEventListener('click', () => r.classList.toggle('emp-board-open'));
    r.querySelector('[data-emp="center"]').addEventListener('click', () => this.centerOnMe());
    r.querySelector('[data-emp="chat"]').addEventListener('click', () => this.openChat());
    r.querySelector('[data-emp="menu"]').addEventListener('click', () => this.onPause && this.onPause());
    this.el.attacks.addEventListener('click', (e) => { const b = e.target.closest('[data-cancel]'); if (b) { this.transport.send({ t: 'emCancel', to: Number(b.dataset.cancel) }); sfx.playClick(); } });
    this.el.board.addEventListener('click', (e) => { const row = e.target.closest('[data-n]'); if (!row) return; const l = this.labels.find(q2 => q2.o === Number(row.dataset.n)); if (l) this.lookAt(l.x, l.y); });
    this.el.warn.addEventListener('click', () => { if (this.warnAt) this.lookAt(this.warnAt.x, this.warnAt.y); });
    this.el.panel.addEventListener('click', (e) => this.panelClick(e));
    this.hudT = 0;
  }
  renderHud() {
    const me = this.me, now = this.now();
    const t = this.phT + (this.ph === 'over' ? 0 : now - this.stAt);
    if (this.ph === 'spawn') {
      this.el.phase.textContent = `Pick where you start · ${Math.max(0, Math.ceil(this.spawnTime - t))}`;
      this.el.sub.textContent = me ? (me.spawn >= 0 ? 'Tap again somewhere else to move' : 'Tap empty land on the map') : 'Nations are picking where they start';
    } else if (this.ph === 'play') {
      this.el.phase.textContent = clock(this.matchTime - t);
      this.el.sub.textContent = t < 30 ? `Most land at the end wins (with your allies) · ${Math.round(EM.winShare * 100)}% of the land wins at once` : '';
    } else { this.el.phase.textContent = 'Game over'; this.el.sub.textContent = ''; }
    if (me) {
      const n = this.num(me.i), pct = 100 * n.tiles / this.land, trade = Math.round((n.mul - 1) * 100);
      this.el.me.innerHTML = `<div class="emp-name"><i style="background:${EM_COLORS[me.i % NC]}"></i>${esc(me.name)}${me.alive ? '' : ' <small>(conquered)</small>'}</div>`
        + (me.alive ? `<div class="emp-row"><span>Troops</span><b>${fmt(n.troops)}</b><small>/ ${fmt(n.cap)}</small></div><div class="emp-bar"><i style="width:${clamp(100 * n.troops / n.cap, 0, 100)}%"></i></div>`
          + `<div class="emp-row"><span>Gold</span><b>${fmt(n.gold)}</b><small>+${Math.round(this.goldRate)}/s</small></div><div class="emp-row"><span>Land</span><b>${pct.toFixed(1)}%</b><small>${me.tech.length ? `${me.tech.length} research` : ''}</small></div>`
          + `<div class="emp-row"><span>Trade</span><b>${me.partners || 0}</b><small>partner${me.partners === 1 ? '' : 's'} · gold ${trade >= 0 ? '+' : ''}${trade}%</small></div>`
          + (me.traitor ? `<div class="emp-row em-bad"><span>Traitor</span><small>${me.traitor} s: gold halved, land easier to take</small></div>` : '') : '<div class="emp-row"><span>Watching the rest of the game</span></div>');
      for (const b of this.root.querySelectorAll('[data-tool]')) {
        const k = b.dataset.tool, sm = b.querySelector('small');
        if (!sm) continue;
        const cost = EM.build[k] ? this.price(k) : k === 'ship' ? this.price('ship') : EM.strike[k] ? EM.strike[k].cost : 0;
        const tech = EM.build[k] ? EM.build[k].tech : EM.strike[k] ? EM.strike[k].tech : null;
        const locked = tech && !this.has(tech);
        sm.textContent = locked ? 'locked' : fmt(cost);
        b.classList.toggle('poor', !locked && n.gold < cost);
        b.classList.toggle('locked', !!locked);
      }
    } else {
      this.el.me.innerHTML = '<div class="emp-name">Watching</div><div class="emp-row"><span>You joined after the start: you play the next game</span></div>';
    }
    this.root.classList.toggle('emp-out', !me || !me.alive || this.ph !== 'play');
    if (me && me.alive) {
      const rows = this.attacks.filter(a => a.from === me.i).map(a => `<div class="emp-atk">${icon('swords')}<span>${a.to >= 0 ? this.nm(a.to) : 'Empty land'}</span><b>${fmt(a.troops)}</b><button type="button" data-cancel="${a.to}" aria-label="Pull back">✕</button></div>`);
      for (const b of this.boats.values()) if (b.n === me.i) rows.push(`<div class="emp-atk">${icon('boat')}<span>Boat at sea</span><b>${fmt(b.troops)}</b></div>`);
      const ships = this.myShips();
      if (ships.length) rows.push(`<div class="emp-atk">${icon('ship')}<span>Warships</span><b>${ships.length}</b></div>`);
      const on = this.attacks.filter(a => a.to === me.i);
      for (const a of on) rows.push(`<div class="emp-atk emp-in">${icon('warn')}<span>${this.nm(a.from)} attacks</span><b>${fmt(a.troops)}</b></div>`);
      this.el.attacks.innerHTML = rows.join('');
    } else this.el.attacks.innerHTML = '';
    this.renderBoard();
    this.el.hint.classList.toggle('show', now < (this.hintUntil || 0));
    if (this.warnAt && now > this.warnAt.until) this.clearWarn();
    if (this.panel === 'tech') this.renderTechMoney();
  }
  renderBoard() {
    if (!this.el) return;
    const me = this.me;
    const list = this.nations.map(n => ({ n, ...this.num(n.i) })).sort((a, b) => (b.n.alive - a.n.alive) || (b.tiles - a.tiles));
    const top = list.slice(0, 10);
    if (me && !top.some(r => r.n === me)) { const mine = list.find(r => r.n === me); if (mine) top.push(mine); }
    this.el.board.innerHTML = top.map((r) => {
      const ally = me && this.allied(me.i, r.n.i), emb = me && (me.embargo.includes(r.n.i) || r.n.embargo.includes(me.i));
      const nuke = r.n.tech.includes('hydrogen') ? 'H' : r.n.tech.includes('atomics') ? 'N' : '';
      return `<div class="emp-nrow${r.n === me ? ' me' : ''}${r.n.alive ? '' : ' dead'}" data-n="${r.n.i}"><em>${list.indexOf(r) + 1}</em><i style="background:${EM_COLORS[r.n.i % NC]}"></i><span>${esc(r.n.name)}${ally ? ` ${icon('ally')}` : ''}${r.n.traitor ? ` ${icon('warn')}` : ''}${emb ? ` ${icon('lock')}` : ''}${nuke ? ` <b class="em-nk">${nuke}</b>` : ''}</span><b>${(100 * r.tiles / this.land).toFixed(1)}%</b><small>${r.n.alive ? fmt(r.troops) : 'out'}</small></div>`;
    }).join('');
  }
  addFeed(html, secs = 8) {
    const el = document.createElement('div');
    el.className = 'emp-line';
    el.innerHTML = html;
    this.el.feed.appendChild(el);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => el.classList.add('fade'), secs * 1000);
    setTimeout(() => el.remove(), secs * 1000 + 600);
  }
  hint(text) { this.el.hint.textContent = text; this.hintUntil = this.now() + 2.5; }
  flash(big, sub = '') { this.el.big.innerHTML = `<b>${esc(big)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`; this.el.big.classList.add('show'); clearTimeout(this.bigT); this.bigT = setTimeout(() => this.el.big.classList.remove('show'), 4500); }
  warn(text, x, y) {
    this.warnAt = { x: x + 0.5, y: y + 0.5, until: this.now() + 14 };
    this.el.warn.innerHTML = `${icon('warn')}<span>${esc(text)}</span><small>tap to look</small>`;
    this.el.warn.classList.remove('hidden');
  }
  clearWarn() { this.warnAt = null; this.el.warn.classList.add('hidden'); }

  // ---------- panels: research, quick messages ----------
  togglePanel(name) {
    if (this.panel === name) { this.closePanel(); return; }
    this.panel = name;
    this.el.panel.classList.remove('hidden');
    if (name === 'tech') this.renderTech(); else this.renderTalk();
    sfx.playClick();
  }
  closePanel() { this.panel = null; this.el.panel.classList.add('hidden'); }
  renderTech() {
    const me = this.me;
    if (!me) { this.closePanel(); return; }
    const cards = EM_TECH_IDS.map(k => {
      const T = EM.tech[k], have = me.tech.includes(k), need = T.needs && !me.tech.includes(T.needs);
      return `<button type="button" class="em-card${have ? ' have' : need ? ' need' : ''}" data-tech="${k}"><b>${esc(T.name)}</b><small>${esc(T.line)}</small><em>${have ? '✓ done' : need ? `needs ${esc(EM.tech[T.needs].name)}` : `${fmt(T.cost)} gold`}</em></button>`;
    }).join('');
    this.el.panel.innerHTML = `<div class="em-head"><b>${icon('flask')} Research</b><span class="em-gold"></span><button type="button" data-close aria-label="Close">✕</button></div><div class="em-cards">${cards}</div>`;
    this.renderTechMoney();
  }
  renderTechMoney() {
    const me = this.me;
    if (!me) return;
    const g = this.num(me.i).gold, el = this.el.panel.querySelector('.em-gold');
    if (el) el.textContent = `${fmt(g)} gold`;
    for (const b of this.el.panel.querySelectorAll('[data-tech]')) { const T = EM.tech[b.dataset.tech]; b.classList.toggle('poor', !me.tech.includes(b.dataset.tech) && g < T.cost); }
  }
  renderTalk() {
    const says = EM_SAYS.map((s, k) => k === SAY_ALLIES ? '' : `<button type="button" class="em-say" data-say="${k}">${esc(s)}</button>`).join('');
    this.el.panel.innerHTML = `<div class="em-head"><b>${icon('chat')} Quick messages</b><span>everyone sees them</span><button type="button" data-close aria-label="Close">✕</button></div><div class="em-says">${says}</div><small class="em-note">To ask your allies to attack someone: right-click (long-press) that nation.</small>`;
  }
  panelClick(e) {
    if (e.target.closest('[data-close]')) { this.closePanel(); return; }
    const t = e.target.closest('[data-tech]');
    if (t) {
      const me = this.me, k = t.dataset.tech, T = EM.tech[k];
      if (!me || !me.alive || this.ph !== 'play') { this.hint('Research once the war has begun'); return; }
      if (me.tech.includes(k)) return;
      if (T.needs && !me.tech.includes(T.needs)) { this.hint(`Research ${EM.tech[T.needs].name} first`); sfx.playDeny(); return; }
      if (this.num(me.i).gold < T.cost) { this.hint(`Not enough gold (${fmt(T.cost)} needed)`); sfx.playDeny(); return; }
      this.transport.send({ t: 'emTech', k }); sfx.playBuy();
      return;
    }
    const s = e.target.closest('[data-say]');
    if (s) { this.transport.send({ t: 'emSay', m: Number(s.dataset.say) }); this.closePanel(); }
  }

  // someone asks us for an alliance
  askPop(from) {
    const n = this.nations[from];
    if (!n) return;
    sfx.playChime(true);
    const el = document.createElement('div');
    el.className = 'emp-ask';
    el.innerHTML = `${icon('ally')}<span>${this.nm(from)} asks for an alliance (until one of you breaks it; you win together)</span><button type="button" class="yes">Accept</button><button type="button" class="no">No</button>`;
    const done = () => { clearTimeout(el.timer); el.remove(); };
    el.querySelector('.yes').addEventListener('click', () => { this.transport.send({ t: 'emAlly', n: from }); done(); });
    el.querySelector('.no').addEventListener('click', () => { this.transport.send({ t: 'emDeny', n: from }); done(); });
    el.timer = setTimeout(done, EM.askTime * 1000);
    this.el.asks.appendChild(el);
  }
  // a nation's card (right click / long press): numbers, alliance, gifts, embargo, a call to your allies
  nationPop(i, x, y) {
    if (i < 0) return;
    const o = this.own[i], me = this.me;
    const terr = TERRAIN_NAME[this.t[i]];
    let html;
    if (o < 0) html = `<b>${this.t[i] === WATER ? 'Water' : 'Empty land'}</b><small>${terr}</small>`;
    else {
      const n = this.nations[o], v = this.num(o);
      const techs = n.tech.length ? n.tech.map(k => EM.tech[k].name).join(', ') : 'no research yet';
      html = `<b style="color:${EM_COLORS[o % NC]}">${esc(n.name)}${n.bot && !n.human ? ' <small>(bot)</small>' : ''}</b><small>${fmt(v.troops)} troops · ${(100 * v.tiles / this.land).toFixed(1)}% of the land · ${terr}</small><small>${esc(techs)}</small>`;
      if (me && me.alive && o !== me.i && this.ph === 'play') {
        const al = this.allied(me.i, o), emb = me.embargo.includes(o), btn = (act, ic, label) => `<button type="button" data-act="${act}">${icon(ic)} ${label}</button>`;
        const b = [];
        if (!al) b.push(btn('attack', 'swords', `Attack (${Math.round(this.ratio * 100)}%)`));
        b.push(btn('ally', 'ally', al ? 'Break the alliance' : 'Ask for an alliance'));
        if (al) { b.push(btn('gold', 'cart', `Send ${Math.round(this.ratio * 100)}% of your gold`)); b.push(btn('troops', 'team', `Send ${Math.round(this.ratio * 100)}% of your troops`)); }
        else {
          b.push(btn('embargo', 'lock', emb ? 'Trade with them again' : 'Embargo: stop trading'));
          if (me.allies.length) b.push(btn('call', 'flag', 'Ask your allies to attack them'));
        }
        html += `<div class="emp-pop-btns">${b.join('')}</div>`;
      }
    }
    const p = this.el.pop;
    p.innerHTML = html;
    p.classList.remove('hidden');
    p.style.left = `${clamp(x + 10, 6, this.vw - 260)}px`; p.style.top = `${clamp(y + 10, 6, this.vh - 260)}px`;
    this.pop = { i, o };
    p.onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const a = b.dataset.act;
      if (a === 'attack') { const prev = this.tool; this.tool = 'attack'; this.tap(i); this.tool = prev; }
      else if (a === 'ally') { this.allyAction(o); if (this.allied(me.i, o)) return; }
      else if (a === 'gold' || a === 'troops') { this.transport.send({ t: 'emGive', n: o, k: a, r: this.ratio }); sfx.playBuy(); }
      else if (a === 'embargo') { this.transport.send({ t: 'emEmbargo', n: o }); sfx.playClick(); }
      else if (a === 'call') { this.transport.send({ t: 'emSay', m: SAY_ALLIES, n: o }); sfx.playClick(); }
      this.closePop();
    };
  }
  confirmPop(text, yes, fn) {
    const p = this.el.pop;
    p.innerHTML = `<small>${esc(text)}</small><div class="emp-pop-btns"><button type="button" data-y>${esc(yes)}</button><button type="button" data-n>Cancel</button></div>`;
    p.classList.remove('hidden');
    p.style.left = `${this.vw / 2 - 130}px`; p.style.top = `${this.vh / 2 - 60}px`;
    this.pop = {};
    p.onclick = (e) => { if (e.target.closest('[data-y]')) fn(); if (e.target.closest('button')) this.closePop(); };
  }
  closePop() { if (!this.pop) return; this.pop = null; this.el.pop.classList.add('hidden'); }

  // ---------- drawing ----------
  loop(ts) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, Math.max(0, (ts - this.last) / 1000));
    this.last = ts;
    if (this.keys && this.keys.size && !this.paused && !this.chatOpen) {
      const k = this.keys, sp = 700 * dt / this.cam.z;
      if (k.has('KeyW') || k.has('ArrowUp')) this.cam.y -= sp;
      if (k.has('KeyS') || k.has('ArrowDown')) this.cam.y += sp;
      if (k.has('KeyA') || k.has('ArrowLeft')) this.cam.x -= sp;
      if (k.has('KeyD') || k.has('ArrowRight')) this.cam.x += sp;
      this.clampCam();
    }
    this.labelT -= dt;
    if (this.labelT <= 0) { this.labelT = 0.5; this.findLabels(); if (!this.centered && this.ph === 'play' && this.me) { this.centered = true; this.centerOnMe(); } }
    this.hudT -= dt;
    if (this.hudT <= 0) { this.hudT = 0.2; this.renderHud(); }
    this.draw();
  }
  draw() {
    const g = this.g, c = this.cam, dpr = this.dpr, now = this.now();
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    // a nuclear blast shakes the screen for a moment
    if (this.shake && now - this.shake < 0.7) { const k = (0.7 - (now - this.shake)) * 9; g.translate((Math.random() - 0.5) * k, (Math.random() - 0.5) * k); }
    g.fillStyle = '#143a57';
    g.fillRect(-20, -20, this.vw + 40, this.vh + 40);
    const ox = this.vw / 2 - c.x * c.z, oy = this.vh / 2 - c.y * c.z;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.terrain, ox, oy, this.W * c.z, this.H * c.z);
    if (this.ownDirty) { this.ownG.putImageData(this.ownImg, 0, 0); this.ownDirty = false; }
    g.imageSmoothingEnabled = false;
    g.drawImage(this.ownCv, ox, oy, this.W * c.z, this.H * c.z);
    const sx = (x) => ox + x * c.z, sy = (y) => oy + y * c.z;
    const me = this.me;
    // fallout: a sickly glow that fades as it clears
    for (const z of this.zones) {
      const left = z.end - now;
      if (left <= 0) continue;
      const a = clamp(left / z.len, 0, 1), x = sx(z.x + 0.5), y = sy(z.y + 0.5), r = z.r * c.z;
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(190,240,60,${0.42 * a})`); gr.addColorStop(0.7, `rgba(150,210,40,${0.3 * a})`); gr.addColorStop(1, 'rgba(120,180,30,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      if (r > 18) { g.setLineDash([5, 5]); g.strokeStyle = `rgba(220,255,90,${0.6 * a})`; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
      if (r > 30) this.text(g, `fallout ${Math.ceil(left)}s`, x, y, 11, '#eaffb0');
    }
    // SAM ranges: yours while placing one; the enemy's while aiming a strike
    const strikeTool = !!EM.strike[this.tool];
    if (me && (this.tool === 'sam' || strikeTool)) {
      for (const [i, k] of this.bld) {
        if (k !== 5) continue;
        const o = this.own[i], mine = o === me.i || this.allied(me.i, o);
        if (strikeTool === mine) continue;
        const x = sx((i % this.W) + 0.5), y = sy(((i / this.W) | 0) + 0.5);
        g.fillStyle = mine ? 'rgba(127,208,255,.1)' : 'rgba(255,80,60,.12)'; g.strokeStyle = mine ? 'rgba(127,208,255,.6)' : 'rgba(255,110,90,.7)';
        g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, EM.samR * c.z, 0, Math.PI * 2); g.fill(); g.stroke();
      }
    }
    // buildings (silos and SAMs show their reload as a ring)
    const bs = clamp(c.z * 2.2, 9, 26);
    for (const [i, k] of this.bld) {
      const o = this.own[i], x = sx((i % this.W) + 0.5), y = sy(((i / this.W) | 0) + 0.5);
      if (x < -bs || y < -bs || x > this.vw + bs || y > this.vh + bs) continue;
      this.drawBuilding(g, k, x, y, bs, o);
      if (k >= 4) {
        const left = this.reloading(i);
        if (left > 0) { const full = k === 4 ? EM.siloReload : EM.samReload; g.strokeStyle = '#ffd76a'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, bs * 0.68, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (1 - left / full)); g.stroke(); }
      }
    }
    // the troops: soldiers marching where an attack is pushing the border, and how many are left in it
    this.drawFronts(g, sx, sy, now);
    // boats
    for (const b of this.boats.values()) {
      const p = this.movePos(b, now), x = sx(p.x + 0.5), y = sy(p.y + 0.5), s = clamp(c.z * 1.8, 8, 20);
      g.fillStyle = EM_COLORS[b.n % NC]; g.strokeStyle = '#000'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - s * 0.7, y); g.lineTo(x + s * 0.7, y); g.lineTo(x + s * 0.45, y + s * 0.4); g.lineTo(x - s * 0.45, y + s * 0.4); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s * 0.75); g.lineTo(x + s * 0.45, y - s * 0.15); g.closePath(); g.fillStyle = '#f4f1e8'; g.fill(); g.stroke();
      this.text(g, fmt(b.troops), x, y + s * 0.95, 11, '#fff');
    }
    // warships: a grey hull with a stripe of the nation's colour, a turret, and their health
    for (const s of this.ships.values()) {
      const p = this.movePos(s, now), x = sx(p.x + 0.5), y = sy(p.y + 0.5), z = clamp(c.z * 2, 10, 24);
      const dx = s.x - s.px, ang = Math.abs(dx) > 0.01 ? (dx > 0 ? 0 : Math.PI) : 0;
      g.save(); g.translate(x, y); if (ang) g.scale(-1, 1);
      g.fillStyle = '#5d6670'; g.strokeStyle = '#000'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(-z * 0.8, -z * 0.12); g.lineTo(z * 0.55, -z * 0.12); g.lineTo(z * 0.85, z * 0.05); g.lineTo(z * 0.6, z * 0.3); g.lineTo(-z * 0.7, z * 0.3); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = EM_COLORS[s.n % NC]; g.fillRect(-z * 0.65, z * 0.04, z * 1.2, z * 0.12);
      g.fillStyle = '#7d8790'; g.fillRect(-z * 0.3, -z * 0.38, z * 0.45, z * 0.26); g.strokeRect(-z * 0.3, -z * 0.38, z * 0.45, z * 0.26);
      g.strokeStyle = '#2b3036'; g.lineWidth = 2; g.beginPath(); g.moveTo(z * 0.15, -z * 0.27); g.lineTo(z * 0.55, -z * 0.32); g.stroke();
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.6)'; g.fillRect(x - z * 0.6, y + z * 0.45, z * 1.2, 3);
      g.fillStyle = s.hp > 50 ? '#6fe08a' : s.hp > 25 ? '#ffd76a' : '#ff6b5a'; g.fillRect(x - z * 0.6, y + z * 0.45, z * 1.2 * s.hp / 100, 3);
    }
    // the names, armies and quick messages (faint where they would sit under the buttons at the bottom)
    if (!this.barAt || now - this.barAt > 0.5) { this.barAt = now; const r = this.el.tools.getBoundingClientRect(); this.bar = r.height ? r : null; }
    const bar = this.bar;
    for (const l of this.labels) {
      const n = this.nations[l.o];
      if (!n) continue;
      const size = clamp(l.r * c.z * 0.5, 0, 40);
      const x = sx(l.x), y = sy(l.y);
      const bub = this.bubbles.get(l.o);
      if (bub && now - bub.at < 4.5) this.bubble(g, bub.text, x, y - Math.max(size, 8) * 0.9 - 6, 1 - clamp((now - bub.at - 3.8) / 0.7, 0, 1));
      if (x < -200 || y < -60 || x > this.vw + 200 || y > this.vh + 60) continue;
      const v = this.num(l.o);
      if (size < 7) {
        // too small for the name: just the army, in a little badge of the nation's colour
        if (bar && y + 10 > bar.top && y - 10 < bar.bottom && x > bar.left - 30 && x < bar.right + 30) g.globalAlpha = 0.3;
        this.badge(g, fmt(v.troops), x, y, EM_COLORS[l.o % NC], me && me.i === l.o);
        g.globalAlpha = 1;
        continue;
      }
      const under = bar && y + size * 1.2 > bar.top && y - size * 0.7 < bar.bottom && Math.abs(x - (bar.left + bar.right) / 2) < bar.width / 2 + size * n.name.length * 0.3;
      if (under) g.globalAlpha = 0.3;
      this.text(g, n.name, x, y - size * 0.15, size, me && me.i === l.o ? '#fff6c8' : '#fff', true);
      this.text(g, fmt(v.troops), x, y + Math.max(size * 0.8, 12), Math.max(11, size * 0.7), '#fff', size < 10);
      g.globalAlpha = 1;
    }
    // missiles in flight: an arc from the silo, a trail, and the target ringed
    for (const m of this.missiles.values()) {
      const W = this.W, f = clamp((m.t + (now - m.at)) / m.dur, 0, 1);
      const ax = sx((m.from % W) + 0.5), ay = sy(((m.from / W) | 0) + 0.5), bx = sx((m.to % W) + 0.5), by = sy(((m.to / W) | 0) + 0.5);
      const dist = Math.hypot(bx - ax, by - ay), hx = (ax + bx) / 2, hy = (ay + by) / 2 - Math.max(30, dist * 0.35);
      const at = (u) => [(1 - u) * (1 - u) * ax + 2 * (1 - u) * u * hx + u * u * bx, (1 - u) * (1 - u) * ay + 2 * (1 - u) * u * hy + u * u * by];
      const big = m.kind !== 'missile', col = big ? '#ffec5a' : '#ffffff';
      g.strokeStyle = big ? 'rgba(255,90,60,.55)' : 'rgba(255,255,255,.35)'; g.lineWidth = big ? 2 : 1.2; g.setLineDash([4, 5]);
      g.beginPath(); for (let k = 0; k <= 24; k++) { const [x, y] = at(f + (1 - f) * k / 24); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke(); g.setLineDash([]);
      g.strokeStyle = big ? 'rgba(255,200,120,.9)' : 'rgba(255,255,255,.8)'; g.lineWidth = big ? 3 : 2;
      g.beginPath(); for (let k = 0; k <= 12; k++) { const [x, y] = at(Math.max(0, f - 0.12) + Math.min(f, 0.12) * k / 12); if (k) g.lineTo(x, y); else g.moveTo(x, y); } g.stroke();
      const [px, py] = at(f);
      g.fillStyle = col; g.beginPath(); g.arc(px, py, big ? 4.5 : 3, 0, Math.PI * 2); g.fill();
      const R = EM.strike[m.kind].r * c.z, pulse = 0.55 + 0.45 * Math.sin(now * 10);
      g.strokeStyle = `rgba(255,70,50,${big ? pulse : 0.6})`; g.lineWidth = 2; g.setLineDash(big ? [] : [4, 4]);
      g.beginPath(); g.arc(bx, by, Math.max(6, R), 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
      if (big) { g.beginPath(); g.moveTo(bx - 7, by); g.lineTo(bx + 7, by); g.moveTo(bx, by - 7); g.lineTo(bx, by + 7); g.stroke(); }
    }
    // blasts: a white flash, a fireball, a shockwave ring; SAM hits: a burst and the SAM's tracer
    this.booms = this.booms.filter(b => now - b.at < (b.kind === 'missile' || b.kind === 'shot' || b.kind === 'ship' ? 1.2 : 3));
    for (const b of this.booms) {
      const k = now - b.at, x = sx(b.x), y = sy(b.y), R = b.r * c.z;
      if (b.kind === 'shot' || b.kind === 'ship') {
        const u = k / 1.2;
        if (b.kind === 'shot' && u < 0.25) { g.strokeStyle = `rgba(160,230,255,${1 - u * 4})`; g.lineWidth = 2; g.beginPath(); g.moveTo(sx(b.sx), sy(b.sy)); g.lineTo(x, y); g.stroke(); }
        g.fillStyle = `rgba(255,220,140,${0.9 * (1 - u)})`; g.beginPath(); g.arc(x, y, 4 + u * 16, 0, Math.PI * 2); g.fill();
        continue;
      }
      const T = b.kind === 'missile' ? 1.2 : 3, u = k / T;
      if (b.kind !== 'missile' && k < 0.25) { g.fillStyle = `rgba(255,255,255,${0.55 * (1 - k / 0.25)})`; g.fillRect(-20, -20, this.vw + 40, this.vh + 40); }
      const fr = R * (0.3 + 0.7 * Math.min(1, u * 3));
      const gr = g.createRadialGradient(x, y, 0, x, y, Math.max(2, fr));
      gr.addColorStop(0, `rgba(255,255,220,${1 - u})`); gr.addColorStop(0.4, `rgba(255,170,60,${0.85 * (1 - u)})`); gr.addColorStop(1, 'rgba(200,50,20,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, Math.max(2, fr), 0, Math.PI * 2); g.fill();
      g.strokeStyle = `rgba(255,255,255,${0.8 * (1 - u)})`; g.lineWidth = 2 + (1 - u) * 3;
      g.beginPath(); g.arc(x, y, R * (0.4 + u * 1.3), 0, Math.PI * 2); g.stroke();
    }
    if (this.ping && now - this.ping.at < 0.6) {
      const k = (now - this.ping.at) / 0.6, x = sx((this.ping.i % this.W) + 0.5), y = sy(((this.ping.i / this.W) | 0) + 0.5);
      g.strokeStyle = `rgba(255,255,255,${1 - k})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6 + k * 18, 0, Math.PI * 2); g.stroke();
    }
    // the mouse (or finger): what you would do here
    if (this.hover && !this.paused && !this.pop) {
      const i = this.tileAt(this.hover.x, this.hover.y);
      if (i >= 0) {
        const x = sx((i % this.W) + 0.5), y = sy(((i / this.W) | 0) + 0.5);
        if (this.ph === 'spawn' && this.t[i] !== WATER) {
          g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, EM.startR * c.z, 0, Math.PI * 2); g.stroke();
        } else if (this.ph === 'play' && me && me.alive && EM.build[this.tool]) {
          const ok = this.canBuild(i, this.tool) === true;
          g.globalAlpha = 0.75; this.drawBuilding(g, EM.build[this.tool].k, x, y, bs, me.i); g.globalAlpha = 1;
          g.strokeStyle = ok ? '#7dff9a' : '#ff6b5a'; g.lineWidth = 2; g.strokeRect(x - bs * 0.7, y - bs * 0.7, bs * 1.4, bs * 1.4);
          if (this.tool === 'sam') { g.strokeStyle = 'rgba(127,208,255,.7)'; g.setLineDash([4, 4]); g.beginPath(); g.arc(x, y, EM.samR * c.z, 0, Math.PI * 2); g.stroke(); g.setLineDash([]); }
        } else if (this.ph === 'play' && me && me.alive && strikeTool) {
          const ok = this.canStrike(i, this.tool) === true, R = EM.strike[this.tool].r * c.z;
          g.strokeStyle = ok ? 'rgba(255,90,60,.95)' : 'rgba(255,255,255,.5)'; g.fillStyle = ok ? 'rgba(255,60,40,.15)' : 'rgba(255,255,255,.06)'; g.lineWidth = 2;
          g.beginPath(); g.arc(x, y, Math.max(5, R), 0, Math.PI * 2); g.fill(); g.stroke();
          g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.moveTo(x, y - 9); g.lineTo(x, y + 9); g.stroke();
        }
        if (!this.hover.touch) {
          const o = this.own[i];
          const label = this.t[i] === WATER ? '' : o >= 0 ? `${this.nations[o] ? this.nations[o].name : ''} · ${fmt(this.num(o).troops)} · ${TERRAIN_NAME[this.t[i]]}` : `Empty land · ${TERRAIN_NAME[this.t[i]]}`;
          if (label) this.text(g, label, this.hover.x + 14, this.hover.y + 24, 12, '#fff', false, 'left');
        }
      }
    }
  }
  movePos(b, now) { const k = clamp((now - b.at) / 0.1, 0, 1); return { x: b.px + (b.x - b.px) * k, y: b.py + (b.y - b.py) * k }; }
  text(g, s, x, y, size, col, bold = false, align = 'center') {
    g.font = `${bold ? '700 ' : '600 '}${Math.round(size)}px system-ui, sans-serif`;
    g.textAlign = align; g.textBaseline = 'middle';
    g.lineWidth = Math.max(2, size * 0.18); g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineJoin = 'round';
    g.strokeText(s, x, y);
    g.fillStyle = col; g.fillText(s, x, y);
  }
  // a small rounded badge: dark, with a border of the nation's colour
  badge(g, s, x, y, col, mine = false, size = 11) {
    g.font = `700 ${size}px system-ui, sans-serif`;
    const w = g.measureText(s).width + 10, h = size + 7, r = h / 2;
    g.beginPath();
    g.moveTo(x - w / 2 + r, y - h / 2); g.lineTo(x + w / 2 - r, y - h / 2); g.arc(x + w / 2 - r, y, r, -Math.PI / 2, Math.PI / 2);
    g.lineTo(x - w / 2 + r, y + h / 2); g.arc(x - w / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5); g.closePath();
    g.fillStyle = 'rgba(8,14,22,.82)'; g.fill();
    g.lineWidth = mine ? 2.2 : 1.5; g.strokeStyle = col; g.stroke();
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = mine ? '#fff6c8' : '#fff'; g.fillText(s, x, y + 0.5);
    return w;
  }
  // soldiers on the newest tiles of every front (a dozen at most each, walking, facing the way they push), and a badge
  // at the front with the troops still in that attack (red when it is coming at you)
  drawFronts(g, sx, sy, now) {
    const c = this.cam, me = this.me, LIFE = 1.6, KEEP = 28, s = clamp(c.z * 1.7, 9, 20);
    for (const [key, f] of this.fronts) {
      const t = f.tiles, atk = this.attacks.find(a => a.from === f.from && a.to === f.to);
      // (while the attack goes on, its last tiles keep their soldiers even when the front stalls)
      let cut = 0;
      while (cut < t.length - (atk ? KEEP : 0) && now - t[cut + 1] > LIFE) cut += 2;
      if (cut) t.splice(0, cut);
      if (!t.length) { if (!atk) this.fronts.delete(key); continue; }
      const n = t.length / 2, step = Math.max(1, Math.ceil(n / 12)), col = EM_COLORS[f.from % NC];
      const home = this.labels.find(l => l.o === f.from);
      let cx = 0, cy = 0;
      for (let k = 0; k < t.length; k += 2) { cx += t[k] % this.W; cy += (t[k] / this.W) | 0; }
      cx /= n; cy /= n;
      for (let k = t.length - 2, m = 0; k >= 0; k -= 2 * step, m++) {
        const i = t[k], age = atk ? 0 : now - t[k + 1], h = ((i * 2654435761) >>> 0) / 4294967296;
        if (this.own[i] !== f.from) continue;
        const tx = (i % this.W) + 0.25 + h * 0.5, ty = ((i / this.W) | 0) + 0.25 + ((h * 7.13) % 1) * 0.5;
        const x = sx(tx), y = sy(ty);
        if (x < -s || y < -s || x > this.vw + s || y > this.vh + s) continue;
        const face = home ? (tx >= home.x ? 1 : -1) : 1;
        g.globalAlpha = clamp((LIFE - age) / 0.6, 0, 1);
        this.soldier(g, x, y, s, col, face, now * 9 + h * 6.3);
      }
      g.globalAlpha = 1;
      if (atk && atk.troops >= 1) {
        const x = sx(cx + 0.5), y = sy(cy + 0.5) - s * 1.3, hit = me && f.to === me.i;
        if (x > -40 && y > -20 && x < this.vw + 40 && y < this.vh + 20) this.badge(g, fmt(atk.troops), x, y, hit ? '#ff5a4a' : col, me && f.from === me.i, 10);
      }
    }
  }
  // one little soldier: helmet and coat in the nation's colour, a rifle, legs that walk (phase)
  soldier(g, x, y, s, col, face, phase) {
    const step = Math.sin(phase), bob = Math.abs(Math.cos(phase)) * s * 0.08;
    // a shadow on the ground and a pale halo, so they stand out on their own nation's colour
    g.fillStyle = 'rgba(0,0,0,.35)';
    g.beginPath(); g.ellipse(x, y + s * 0.52, s * 0.32, s * 0.1, 0, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(x, y - bob); g.scale(face, 1);
    g.fillStyle = 'rgba(255,255,255,.55)';
    g.beginPath(); g.ellipse(0, -s * 0.05, s * 0.34, s * 0.6, 0, 0, Math.PI * 2); g.fill();
    g.lineCap = 'round'; g.strokeStyle = '#11161c';
    // legs
    g.lineWidth = Math.max(1.4, s * 0.16);
    g.beginPath(); g.moveTo(0, s * 0.1); g.lineTo(step * s * 0.22, s * 0.5); g.moveTo(0, s * 0.1); g.lineTo(-step * s * 0.22, s * 0.5); g.stroke();
    // body
    g.fillStyle = col; g.lineWidth = Math.max(1.2, s * 0.08);
    g.beginPath(); g.moveTo(-s * 0.2, s * 0.14); g.lineTo(-s * 0.17, -s * 0.28); g.lineTo(s * 0.17, -s * 0.28); g.lineTo(s * 0.2, s * 0.14); g.closePath(); g.fill(); g.stroke();
    // rifle, held forwards
    g.lineWidth = Math.max(1.2, s * 0.1);
    g.beginPath(); g.moveTo(-s * 0.05, -s * 0.05); g.lineTo(s * 0.5, -s * 0.24); g.stroke();
    // head and helmet
    g.fillStyle = '#e9c9a4'; g.lineWidth = 1;
    g.beginPath(); g.arc(0, -s * 0.4, s * 0.14, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = col;
    g.beginPath(); g.arc(0, -s * 0.44, s * 0.17, Math.PI, 0); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }
  bubble(g, s, x, y, a) {
    g.globalAlpha = a;
    g.font = '700 13px system-ui, sans-serif';
    const w = g.measureText(s).width + 14;
    g.fillStyle = 'rgba(255,255,255,.95)'; g.strokeStyle = 'rgba(0,0,0,.5)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect ? g.roundRect(x - w / 2, y - 22, w, 20, 8) : g.rect(x - w / 2, y - 22, w, 20); g.fill(); g.stroke();
    g.beginPath(); g.moveTo(x - 5, y - 2); g.lineTo(x, y + 5); g.lineTo(x + 5, y - 2); g.fill();
    g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y - 12);
    g.globalAlpha = 1;
  }
  // a city, a fort, a port, a missile silo (a rocket in a ring), a SAM site (a dish): white on a disc of the owner's colour
  drawBuilding(g, k, x, y, s, o) {
    const r = s * 0.55;
    g.fillStyle = o >= 0 ? EM_COLORS[o % NC] : '#888'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.2, s * 0.08);
    const u = r * 0.6;
    g.beginPath();
    if (k === 1) {
      g.moveTo(x - u, y + u * 0.8); g.lineTo(x - u, y - u * 0.1); g.lineTo(x - u * 0.3, y - u * 0.7); g.lineTo(x + u * 0.4, y - u * 0.1); g.lineTo(x + u * 0.4, y - u * 0.5); g.lineTo(x + u, y - u * 0.5); g.lineTo(x + u, y + u * 0.8); g.closePath(); g.fill();
    } else if (k === 2) {
      g.moveTo(x - u * 0.8, y + u * 0.85); g.lineTo(x - u * 0.8, y - u * 0.8); g.lineTo(x - u * 0.45, y - u * 0.8); g.lineTo(x - u * 0.45, y - u * 0.5); g.lineTo(x - u * 0.15, y - u * 0.5); g.lineTo(x - u * 0.15, y - u * 0.8);
      g.lineTo(x + u * 0.15, y - u * 0.8); g.lineTo(x + u * 0.15, y - u * 0.5); g.lineTo(x + u * 0.45, y - u * 0.5); g.lineTo(x + u * 0.45, y - u * 0.8); g.lineTo(x + u * 0.8, y - u * 0.8); g.lineTo(x + u * 0.8, y + u * 0.85); g.closePath(); g.fill();
    } else if (k === 3) {
      g.arc(x, y - u * 0.6, u * 0.25, 0, Math.PI * 2); g.moveTo(x, y - u * 0.35); g.lineTo(x, y + u * 0.85);
      g.moveTo(x - u * 0.45, y - u * 0.1); g.lineTo(x + u * 0.45, y - u * 0.1);
      g.moveTo(x - u * 0.8, y + u * 0.25); g.quadraticCurveTo(x - u * 0.6, y + u * 0.9, x, y + u * 0.85); g.quadraticCurveTo(x + u * 0.6, y + u * 0.9, x + u * 0.8, y + u * 0.25);
      g.stroke();
    } else if (k === 4) {
      g.moveTo(x, y - u * 1.05); g.quadraticCurveTo(x + u * 0.38, y - u * 0.6, x + u * 0.32, y + u * 0.35); g.lineTo(x + u * 0.65, y + u * 0.85); g.lineTo(x - u * 0.65, y + u * 0.85); g.lineTo(x - u * 0.32, y + u * 0.35); g.quadraticCurveTo(x - u * 0.38, y - u * 0.6, x, y - u * 1.05); g.closePath(); g.fill();
    } else {
      g.moveTo(x - u * 0.85, y - u * 0.55); g.quadraticCurveTo(x - u * 0.2, y + u * 0.45, x + u * 0.75, y + u * 0.05); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(x - u * 0.05, y - u * 0.05); g.lineTo(x + u * 0.45, y - u * 0.6); g.moveTo(x - u * 0.1, y + u * 0.2); g.lineTo(x - u * 0.1, y + u * 0.9); g.moveTo(x - u * 0.55, y + u * 0.9); g.lineTo(x + u * 0.35, y + u * 0.9); g.stroke();
    }
  }

  // ---------- chat (the shared chat box) ----------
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
    if (this.keys) this.keys.clear();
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
    clearTimeout(this.bigT);
    this.root.innerHTML = '';
    this.root.classList.add('hidden');
    this.root.classList.remove('emp-board-open', 'emp-out');
    document.body.classList.remove('emp-mode');
    cv.remove();
  }
}
