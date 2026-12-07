// Conquest (experimental, test account only): the game on your screen. A flat map seen from above, drawn on a 2D
// canvas: the land, every nation's territory, names and armies, buildings and boats. You pick where you start, then
// click (tap) land to send that share of your army at it: empty land to grow, a neighbour to invade, a far coast by boat.
// Everything is decided by the host (cqhost.js); this only draws it and sends what you ask for.
import { unrle, waterBodies, WATER, PLAIN, HILL, MOUNT, TERRAIN_NAME, cqMapName } from './cqmap.js';
import { CQ, BUILD_KINDS } from './cqhost.js';
import { icon, iconHTML } from './icons.js';
import * as sfx from './audio.js';

// the nations' colours (index = nation)
export const CQ_COLORS = ['#e8524a', '#3f8ff0', '#4fc25b', '#f2b233', '#a66cf0', '#2fc7c0', '#f07ad0', '#ff8b3d', '#9bd14a', '#26357d', '#d9d24a', '#c9774f'];
const RGB = CQ_COLORS.map(h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]);
const S = 4;                     // terrain picture: pixels a tile
const RATIOS = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1];
const TOOL_KEYS = { KeyQ: 'attack', KeyC: 'city', KeyF: 'fort', KeyP: 'port', KeyL: 'ally' };
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v) => { v = Math.max(0, Math.floor(v || 0)); return v < 1000 ? String(v) : v < 10000 ? (v / 1000).toFixed(1) + 'k' : v < 1e6 ? Math.round(v / 1000) + 'k' : (v / 1e6).toFixed(1) + 'M'; };
const clock = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export class ConquestGame {
  constructor({ transport, myId, roster, practice, settings, onPause, cq }) {
    this.transport = transport; this.myId = myId; this.practice = practice; this.settings = settings; this.onPause = onPause;
    this.cqMode = true;
    this.running = true; this.paused = false;
    this.roster = roster || [];
    this.input = { enabled: true, requestLock() {}, destroy() {} };     // (main.js calls these on every game)
    const s = cq;
    this.W = s.map.W; this.H = s.map.H; this.land = s.map.land; this.mapName = s.map.name || cqMapName(s.map.id);
    this.t = unrle(s.map.t, this.W * this.H);
    this.own = unrle(s.own, this.W * this.H, Int16Array);
    const wb = waterBodies({ W: this.W, H: this.H, t: this.t });
    this.coast = new Uint8Array(this.W * this.H);
    for (let i = 0; i < this.t.length; i++) {
      if (this.t[i] === WATER) continue;
      for (const n of [i - 1, i + 1, i - this.W, i + this.W]) if (this.t[n] === WATER && wb.sizes[wb.body[n]] >= 40) { this.coast[i] = 1; break; }
    }
    this.nations = []; this.nums = []; this.attacks = []; this.boats = new Map();
    this.bld = new Map();
    this.ph = s.ph; this.phT = s.t; this.clockT = s.clock; this.stAt = performance.now() / 1000;
    this.spawnTime = s.spawnTime || CQ.spawnTime; this.matchTime = s.matchTime || CQ.matchTime;
    this.ratio = clamp(Number(localStorage.getItem('siteline-cq-ratio')) || 0.3, 0.1, 1);
    this.tool = 'attack';
    this.feed = [];
    this.goldRate = 0; this.lastGold = null;
    this.applyState(s);

    // ---- the canvas ----
    this.canvas = document.createElement('canvas');
    this.canvas.id = 'game-canvas';
    this.canvas.classList.add('cq-canvas');
    document.getElementById('stage').appendChild(this.canvas);
    this.g = this.canvas.getContext('2d');
    this.terrain = this.drawTerrain();
    this.ownCv = document.createElement('canvas'); this.ownCv.width = this.W; this.ownCv.height = this.H;
    this.ownG = this.ownCv.getContext('2d');
    this.ownImg = this.ownG.createImageData(this.W, this.H);
    for (let i = 0; i < this.t.length; i++) this.paintTile(i);
    this.ownDirty = true;
    this.labels = []; this.labelT = 0;

    // ---- the screen ----
    this.root = document.getElementById('cq');
    this.root.classList.remove('hidden');
    this.buildHud();
    document.body.classList.add('cq-mode');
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
  num(i) { const k = i * 4, a = this.nums; return { troops: a[k] || 0, gold: a[k + 1] || 0, tiles: a[k + 2] || 0, cap: a[k + 3] || 1 }; }
  allied(a, b) { const n = this.nations[a]; return !!(n && n.allies.some(([j]) => j === b)); }
  onLoaded() {}
  applyGraphics() {}

  // ---------- messages ----------
  applyState(s) {
    this.nations = s.nations || this.nations;
    if (s.bld) { this.bld = new Map(s.bld); this.bldVer = (this.bldVer || 0) + 1; }
    if (s.ph) { if (s.ph !== this.ph && s.ph === 'play') this.started(); this.ph = s.ph; }
    if (s.t != null) { this.phT = s.t; this.clockT = s.clock ?? this.clockT; this.stAt = this.now(); }
  }
  started() { sfx.playChime(true); }
  onMessage(m) {
    switch (m.t) {
      case 'cq': this.applyState(m.s); this.renderBoard(); return;
      case 'cqt': {
        const c = m.c || [];
        for (let k = 0; k < c.length; k += 2) { const i = c[k]; this.own[i] = c[k + 1] - 1; this.paintAround(i); }
        if (c.length) { this.ownDirty = true; this.labelT = Math.min(this.labelT, 0.15); }
        this.nums = m.n || this.nums;
        this.attacks = [];
        for (let k = 0; k < (m.a || []).length; k += 3) this.attacks.push({ from: m.a[k], to: m.a[k + 1], troops: m.a[k + 2] });
        const now = this.now(), seen = new Set();
        for (let k = 0; k < (m.b || []).length; k += 5) {
          const id = m.b[k], x = m.b[k + 2] / 10, y = m.b[k + 3] / 10;
          seen.add(id);
          const b = this.boats.get(id);
          if (b) { const p = this.boatPos(b, now); Object.assign(b, { px: p.x, py: p.y, x, y, at: now, troops: m.b[k + 4] }); }
          else this.boats.set(id, { n: m.b[k + 1], px: x, py: y, x, y, at: now, troops: m.b[k + 4] });
        }
        for (const id of [...this.boats.keys()]) if (!seen.has(id)) this.boats.delete(id);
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
      case 'cqEv': this.event(m); return;
      case 'cqAsk': this.askPop(m.from, m.time); return;
      case 'chat': if (this.settings.showChat !== false) this.addFeed(`<b>${esc(m.name)}:</b> ${esc(m.text)}`, 9); return;
      case 'roster': this.roster = m.roster || this.roster; return;
    }
  }
  nm(i) { const n = this.nations[i]; return n ? `<span style="color:${CQ_COLORS[i % 12]}">${esc(n.name)}</span>` : 'empty land'; }
  event(e) {
    const me = this.me, mine = (i) => me && me.i === i;
    switch (e.k) {
      case 'go': this.addFeed('The war begins: click land to send your army', 6); break;
      case 'out':
        this.addFeed(e.by >= 0 ? `${this.nm(e.n)} was conquered by ${this.nm(e.by)}` : `${this.nm(e.n)} is gone`);
        if (mine(e.n)) { sfx.playChime(false); this.flash(e.by >= 0 ? `Conquered by ${this.nations[e.by].name}` : 'Your nation has fallen', 'You can keep watching (Esc for the menu)'); }
        else if (mine(e.by)) sfx.playChime(true);
        break;
      case 'ally': this.addFeed(`${this.nm(e.a)} and ${this.nm(e.b)} are allies (${Math.round(CQ.allyTime / 60)} min)`); if (mine(e.a) || mine(e.b)) sfx.playChime(true); break;
      case 'break': this.addFeed(`${this.nm(e.a)} broke their alliance with ${this.nm(e.b)}!`); if (mine(e.b)) sfx.playDeny(); break;
      case 'end': this.addFeed(`The alliance of ${this.nm(e.a)} and ${this.nm(e.b)} has ended`); break;
      case 'left': this.addFeed(`${this.nm(e.n)}'s player left: a bot rules it now`); break;
      case 'back': this.addFeed(`${this.nm(e.n)}'s player is back`); break;
      case 'sunk': if (mine(e.n)) this.addFeed('Your landing failed: too few troops on the boat'); break;
    }
  }

  // ---------- the map pictures ----------
  drawTerrain() {
    const { W, H, t } = this, cv = document.createElement('canvas');
    cv.width = W * S; cv.height = H * S;
    const g = cv.getContext('2d'), img = g.createImageData(W * S, H * S), d = img.data;
    // distance from the coast (water depth) and a smooth height (relief shading)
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
          r = 52 - 26 * k; gg = 130 - 52 * k; b = 168 - 48 * k;
          if (dist[i] <= 1) { r += 14; gg += 18; b += 10; }
        } else {
          const shade = clamp((hAt(fx - 0.6, fy - 0.6) - hAt(fx + 0.6, fy + 0.6)) * 34, -40, 40);
          if (ty === PLAIN) { r = 124; gg = 168; b = 88; }
          else if (ty === HILL) { r = 150; gg = 150; b = 96; }
          else { const k = clamp((hAt(fx, fy) - 2.1) / 0.5, 0, 1); r = 128 + 105 * k; gg = 120 + 110 * k; b = 108 + 122 * k; }
          r += shade; gg += shade; b += shade * 0.8;
          // a pale beach on the edge that meets the sea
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
    const c = RGB[o % 12];
    if (border) { d[k] = Math.min(255, c[0] * 0.8 + 30); d[k + 1] = Math.min(255, c[1] * 0.8 + 30); d[k + 2] = Math.min(255, c[2] * 0.8 + 30); d[k + 3] = 245; }
    else { d[k] = c[0]; d[k + 1] = c[1]; d[k + 2] = c[2]; d[k + 3] = 120; }
  }
  paintAround(i) { const W = this.W; this.paintTile(i); this.paintTile(i - 1); this.paintTile(i + 1); this.paintTile(i - W); this.paintTile(i + W); }

  // where each nation's name goes: its tile farthest from its edge (a distance map over the whole grid)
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
    this.cam.x = at[0]; this.cam.y = at[1]; this.cam.z = Math.max(this.cam.z, this.fitZ * 2.2);
    this.clampCam();
  }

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
          drag = { x, y, cx: this.cam.x, cy: this.cam.y, moved: false, button: e.button, at: performance.now() };
          // a long press (phones) opens the nation's card, like a right click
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
          if (this.pop) this.closePop(); else if (this.chatOpen) this.closeChat();
          else if (this.paused) { const b = document.getElementById('btn-resume'); if (b && !document.getElementById('pause').classList.contains('hidden')) b.click(); }
          else if (this.onPause) this.onPause();
          return;
        }
        if (this.paused || this.chatOpen) return;
        if (e.code === 'Enter' || e.code === 'KeyY' || e.code === 'KeyT') { e.preventDefault(); this.openChat(); return; }
        const dig = /^Digit(\d)$/.exec(e.code);
        if (dig) { this.setRatio(RATIOS[(Number(dig[1]) + 9) % 10]); return; }
        if (TOOL_KEYS[e.code]) { this.setTool(TOOL_KEYS[e.code]); return; }
        if (e.code === 'Space') { e.preventDefault(); this.centerOnMe(); return; }
        if (e.code === 'Equal' || e.code === 'NumpadAdd') this.zoomAt(this.vw / 2, this.vh / 2, 1.25);
        if (e.code === 'Minus' || e.code === 'NumpadSubtract') this.zoomAt(this.vw / 2, this.vh / 2, 0.8);
        if (e.code === 'Tab') { e.preventDefault(); this.root.classList.toggle('cq-board-open'); }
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
    localStorage.setItem('siteline-cq-ratio', String(this.ratio));
    this.el.ratio.value = String(Math.round(this.ratio * 100));
    this.el.ratioTxt.textContent = `${Math.round(this.ratio * 100)}%`;
  }
  setTool(tool) {
    this.tool = this.tool === tool && tool !== 'attack' ? 'attack' : tool;
    for (const b of this.el.tools.querySelectorAll('button')) b.classList.toggle('on', b.dataset.tool === this.tool);
    sfx.playClick();
  }
  // a click / tap on the map
  tap(i) {
    if (i < 0) return;
    const me = this.me, o = this.own[i];
    if (!me || !me.alive) return;
    if (this.ph === 'spawn') { this.transport.send({ t: 'cqSpawn', i }); sfx.playClick(); return; }
    if (this.ph !== 'play') return;
    if (this.tool === 'attack') {
      if (this.t[i] === WATER || o === me.i) return;
      if (o >= 0 && this.allied(me.i, o)) { this.hint(`You are allied with ${this.nations[o].name}`); return; }
      this.transport.send({ t: 'cqAttack', i, r: this.ratio });
      this.ping = { i, at: this.now() };
      return;
    }
    if (this.tool === 'ally') {
      if (o >= 0 && o !== me.i) this.allyAction(o);
      this.setTool('attack');
      return;
    }
    // a building
    const ok = this.canBuild(i, this.tool);
    if (ok !== true) { this.hint(ok); sfx.playDeny(); return; }
    this.transport.send({ t: 'cqBuild', i, k: this.tool });
    sfx.playBuy();
    this.setTool('attack');
  }
  price(kind) { const me = this.me, b = CQ.build[kind]; return Math.round(b.cost * (1 + b.step * ((me && me.bought && me.bought[kind]) || 0))); }
  canBuild(i, kind) {
    const me = this.me, W = this.W;
    if (!me || i < 0 || this.t[i] === WATER || this.own[i] !== me.i) return 'Build on your own land';
    if (kind === 'port' && !this.coast[i]) return 'A port goes on the coast';
    const x = i % W, y = (i / W) | 0;
    for (const b of this.bld.keys()) if (Math.abs(b % W - x) <= 2 && Math.abs(((b / W) | 0) - y) <= 2) return 'Too close to another building';
    if (this.num(me.i).gold < this.price(kind)) return `Not enough gold (${this.price(kind)} needed)`;
    return true;
  }
  allyAction(o) {
    const me = this.me;
    if (!me) return;
    if (this.allied(me.i, o)) this.confirmPop(`Break your alliance with ${this.nations[o].name}? Everyone will know, and your land is easier to take for ${CQ.traitorTime} s.`, 'Break it', () => this.transport.send({ t: 'cqBreak', n: o }));
    else { this.transport.send({ t: 'cqAlly', n: o }); sfx.playClick(); }
  }

  // ---------- the HUD ----------
  buildHud() {
    const r = this.root;
    r.innerHTML = `
      <div class="cq-top"><div class="cq-phase"></div><div class="cq-sub"></div></div>
      <div class="cq-me"></div>
      <div class="cq-side"><button class="cq-board-btn" type="button" aria-label="Nations">${icon('list')}</button><div class="cq-board"></div><div class="cq-feed"></div></div>
      <div class="cq-btns"><button type="button" data-cq="center" aria-label="Your land">${icon('map')}</button><button type="button" data-cq="chat" aria-label="Chat">${icon('chat')}</button><button type="button" data-cq="menu" aria-label="Menu">${icon('pause')}</button></div>
      <div class="cq-attacks"></div>
      <div class="cq-big"></div>
      <div class="cq-hint"></div>
      <div class="cq-asks"></div>
      <div class="cq-bottom">
        <label class="cq-ratio"><span>Send <b class="cq-ratio-txt"></b> of your army</span><input type="range" min="10" max="100" step="5"></label>
        <div class="cq-tools">
          <button type="button" data-tool="attack" title="Attack (Q)">${icon('swords')}<span>Attack</span></button>
          <button type="button" data-tool="city" title="City (C): more troops and gold">${icon('city')}<span>City</span><small></small></button>
          <button type="button" data-tool="fort" title="Fort (F): land round it is much harder to take">${icon('fort')}<span>Fort</span><small></small></button>
          <button type="button" data-tool="port" title="Port (P): send boats from it">${icon('anchor')}<span>Port</span><small></small></button>
          <button type="button" data-tool="ally" title="Alliance (L): tap a nation to ask, or to break one">${icon('ally')}<span>Ally</span></button>
        </div>
      </div>
      <div class="cq-pop hidden"></div>`;
    const q = (c) => r.querySelector(c);
    this.el = { phase: q('.cq-phase'), sub: q('.cq-sub'), me: q('.cq-me'), board: q('.cq-board'), feed: q('.cq-feed'), attacks: q('.cq-attacks'), big: q('.cq-big'), hint: q('.cq-hint'), asks: q('.cq-asks'), ratio: q('.cq-ratio input'), ratioTxt: q('.cq-ratio-txt'), tools: q('.cq-tools'), pop: q('.cq-pop') };
    this.setRatio(this.ratio);
    this.el.ratio.addEventListener('input', () => this.setRatio(Number(this.el.ratio.value) / 100));
    for (const b of this.el.tools.querySelectorAll('button')) b.addEventListener('click', () => this.setTool(b.dataset.tool));
    this.el.tools.querySelector('[data-tool="attack"]').classList.add('on');
    r.querySelector('.cq-board-btn').addEventListener('click', () => r.classList.toggle('cq-board-open'));
    r.querySelector('[data-cq="center"]').addEventListener('click', () => this.centerOnMe());
    r.querySelector('[data-cq="chat"]').addEventListener('click', () => this.openChat());
    r.querySelector('[data-cq="menu"]').addEventListener('click', () => this.onPause && this.onPause());
    this.el.attacks.addEventListener('click', (e) => { const b = e.target.closest('[data-cancel]'); if (b) { this.transport.send({ t: 'cqCancel', to: Number(b.dataset.cancel) }); sfx.playClick(); } });
    this.el.board.addEventListener('click', (e) => { const row = e.target.closest('[data-n]'); if (!row) return; const l = this.labels.find(q2 => q2.o === Number(row.dataset.n)); if (l) { this.cam.x = l.x; this.cam.y = l.y; this.clampCam(); } });
    this.hudT = 0;
  }
  renderHud() {
    const me = this.me, now = this.now();
    const t = this.phT + (this.ph === 'over' ? 0 : now - this.stAt);
    // the phase and the clock
    if (this.ph === 'spawn') {
      this.el.phase.textContent = `Pick where you start · ${Math.max(0, Math.ceil(this.spawnTime - t))}`;
      this.el.sub.textContent = me ? (me.spawn >= 0 ? 'Tap again somewhere else to move' : 'Tap empty land on the map') : 'Nations are picking where they start';
    } else if (this.ph === 'play') {
      this.el.phase.textContent = clock(this.matchTime - t);
      this.el.sub.textContent = t < 25 ? `Most land at the end wins · ${Math.round(CQ.winShare * 100)}% of the land wins at once` : '';
    } else { this.el.phase.textContent = 'Game over'; this.el.sub.textContent = ''; }
    // you
    if (me) {
      const n = this.num(me.i), pct = 100 * n.tiles / this.land;
      this.el.me.innerHTML = `<div class="cq-name"><i style="background:${CQ_COLORS[me.i % 12]}"></i>${esc(me.name)}${me.alive ? '' : ' <small>(conquered)</small>'}</div>`
        + (me.alive ? `<div class="cq-row"><span>Troops</span><b>${fmt(n.troops)}</b><small>/ ${fmt(n.cap)}</small></div><div class="cq-bar"><i style="width:${clamp(100 * n.troops / n.cap, 0, 100)}%"></i></div>`
          + `<div class="cq-row"><span>Gold</span><b>${fmt(n.gold)}</b><small>+${Math.round(this.goldRate)}/s</small></div><div class="cq-row"><span>Land</span><b>${pct.toFixed(1)}%</b></div>` : '<div class="cq-row"><span>Watching the rest of the game</span></div>');
      for (const kind of BUILD_KINDS) {
        const b = this.el.tools.querySelector(`[data-tool="${kind}"]`);
        b.querySelector('small').textContent = fmt(this.price(kind));
        b.classList.toggle('poor', n.gold < this.price(kind));
      }
    } else {
      this.el.me.innerHTML = '<div class="cq-name">Watching</div><div class="cq-row"><span>You joined after the start: you play the next game</span></div>';
    }
    this.root.classList.toggle('cq-out', !me || !me.alive || this.ph !== 'play');
    // my armies on the move, my boats
    if (me && me.alive) {
      const rows = this.attacks.filter(a => a.from === me.i).map(a => `<div class="cq-atk">${icon('swords')}<span>${a.to >= 0 ? this.nm(a.to) : 'Empty land'}</span><b>${fmt(a.troops)}</b><button type="button" data-cancel="${a.to}" aria-label="Pull back">✕</button></div>`);
      for (const b of this.boats.values()) if (b.n === me.i) rows.push(`<div class="cq-atk">${icon('boat')}<span>Boat at sea</span><b>${fmt(b.troops)}</b></div>`);
      this.el.attacks.innerHTML = rows.join('');
      // attacks on me
      const on = this.attacks.filter(a => a.to === me.i);
      if (on.length) this.el.attacks.innerHTML += on.map(a => `<div class="cq-atk cq-in">${icon('warn')}<span>${this.nm(a.from)} attacks</span><b>${fmt(a.troops)}</b></div>`).join('');
    } else this.el.attacks.innerHTML = '';
    this.renderBoard();
    this.el.hint.classList.toggle('show', now < (this.hintUntil || 0));
  }
  renderBoard() {
    if (!this.el) return;
    const me = this.me;
    const list = this.nations.map(n => ({ n, ...this.num(n.i) })).sort((a, b) => (b.n.alive - a.n.alive) || (b.tiles - a.tiles));
    const top = list.slice(0, 8);
    if (me && !top.some(r => r.n === me)) { const mine = list.find(r => r.n === me); if (mine) top.push(mine); }
    this.el.board.innerHTML = top.map((r, k) => {
      const ally = me && this.allied(me.i, r.n.i);
      return `<div class="cq-nrow${r.n === me ? ' me' : ''}${r.n.alive ? '' : ' dead'}" data-n="${r.n.i}"><em>${list.indexOf(r) + 1}</em><i style="background:${CQ_COLORS[r.n.i % 12]}"></i><span>${esc(r.n.name)}${ally ? ` ${icon('ally')}` : ''}${r.n.traitor ? ` ${icon('warn')}` : ''}</span><b>${(100 * r.tiles / this.land).toFixed(1)}%</b><small>${r.n.alive ? fmt(r.troops) : 'out'}</small></div>`;
    }).join('');
  }
  addFeed(html, secs = 8) {
    const el = document.createElement('div');
    el.className = 'cq-line';
    el.innerHTML = html;
    this.el.feed.appendChild(el);
    while (this.el.feed.children.length > 6) this.el.feed.firstChild.remove();
    setTimeout(() => el.classList.add('fade'), secs * 1000);
    setTimeout(() => el.remove(), secs * 1000 + 600);
  }
  hint(text) { this.el.hint.textContent = text; this.hintUntil = this.now() + 2.5; }
  flash(big, sub = '') { this.el.big.innerHTML = `<b>${esc(big)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}`; this.el.big.classList.add('show'); clearTimeout(this.bigT); this.bigT = setTimeout(() => this.el.big.classList.remove('show'), 4500); }

  // someone asks us for an alliance
  askPop(from, time) {
    const n = this.nations[from];
    if (!n) return;
    sfx.playChime(true);
    const el = document.createElement('div');
    el.className = 'cq-ask';
    el.innerHTML = `${icon('ally')}<span>${this.nm(from)} asks for an alliance (${Math.round((time || CQ.allyTime) / 60)} min: you can't attack each other)</span><button type="button" class="yes">Accept</button><button type="button" class="no">No</button>`;
    const done = () => { clearTimeout(el.timer); el.remove(); };
    el.querySelector('.yes').addEventListener('click', () => { this.transport.send({ t: 'cqAlly', n: from }); done(); });
    el.querySelector('.no').addEventListener('click', () => { this.transport.send({ t: 'cqDeny', n: from }); done(); });
    el.timer = setTimeout(done, CQ.askTime * 1000);
    this.el.asks.appendChild(el);
  }
  // a nation's card (right click / long press): numbers, alliance
  nationPop(i, x, y) {
    if (i < 0) return;
    const o = this.own[i], me = this.me;
    const terr = TERRAIN_NAME[this.t[i]];
    let html;
    if (o < 0) html = `<b>${this.t[i] === WATER ? 'Water' : 'Empty land'}</b><small>${terr}</small>`;
    else {
      const n = this.nations[o], v = this.num(o);
      html = `<b style="color:${CQ_COLORS[o % 12]}">${esc(n.name)}${n.bot && !n.human ? ' <small>(bot)</small>' : ''}</b><small>${fmt(v.troops)} troops · ${(100 * v.tiles / this.land).toFixed(1)}% of the land · ${terr}</small>`;
      if (me && me.alive && o !== me.i && this.ph === 'play') {
        const al = this.allied(me.i, o);
        html += `<div class="cq-pop-btns">${al ? '' : `<button type="button" data-act="attack">${icon('swords')} Attack (${Math.round(this.ratio * 100)}%)</button>`}<button type="button" data-act="ally">${icon('ally')} ${al ? 'Break the alliance' : 'Ask for an alliance'}</button></div>`;
      }
    }
    const p = this.el.pop;
    p.innerHTML = html;
    p.classList.remove('hidden');
    p.style.left = `${clamp(x + 10, 6, this.vw - 260)}px`; p.style.top = `${clamp(y + 10, 6, this.vh - 140)}px`;
    this.pop = { i, o };
    p.onclick = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b) return;
      if (b.dataset.act === 'attack') { const prev = this.tool; this.tool = 'attack'; this.tap(i); this.tool = prev; }
      else this.allyAction(o);
      this.closePop();
    };
  }
  confirmPop(text, yes, fn) {
    const p = this.el.pop;
    p.innerHTML = `<small>${esc(text)}</small><div class="cq-pop-btns"><button type="button" data-y>${esc(yes)}</button><button type="button" data-n>Cancel</button></div>`;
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
    // keys pan the map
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
    const g = this.g, c = this.cam, dpr = this.dpr;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#16405f';
    g.fillRect(0, 0, this.vw, this.vh);
    const ox = this.vw / 2 - c.x * c.z, oy = this.vh / 2 - c.y * c.z;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.terrain, ox, oy, this.W * c.z, this.H * c.z);
    if (this.ownDirty) { this.ownG.putImageData(this.ownImg, 0, 0); this.ownDirty = false; }
    g.imageSmoothingEnabled = false;
    g.drawImage(this.ownCv, ox, oy, this.W * c.z, this.H * c.z);
    const sx = (x) => ox + x * c.z, sy = (y) => oy + y * c.z;
    const me = this.me;
    // buildings
    const bs = clamp(c.z * 2.2, 9, 26);
    for (const [i, k] of this.bld) {
      const o = this.own[i], x = sx((i % this.W) + 0.5), y = sy(((i / this.W) | 0) + 0.5);
      if (x < -bs || y < -bs || x > this.vw + bs || y > this.vh + bs) continue;
      this.drawBuilding(g, k, x, y, bs, o);
    }
    // boats
    const now = this.now();
    for (const b of this.boats.values()) {
      const p = this.boatPos(b, now), x = sx(p.x + 0.5), y = sy(p.y + 0.5), s = clamp(c.z * 1.8, 8, 20);
      g.fillStyle = CQ_COLORS[b.n % 12]; g.strokeStyle = '#000'; g.lineWidth = 1.5;
      g.beginPath(); g.moveTo(x - s * 0.7, y); g.lineTo(x + s * 0.7, y); g.lineTo(x + s * 0.45, y + s * 0.4); g.lineTo(x - s * 0.45, y + s * 0.4); g.closePath(); g.fill(); g.stroke();
      g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - s * 0.75); g.lineTo(x + s * 0.45, y - s * 0.15); g.closePath(); g.fillStyle = '#f4f1e8'; g.fill(); g.stroke();
      this.text(g, fmt(b.troops), x, y + s * 0.95, 11, '#fff');
    }
    // the names and armies
    for (const l of this.labels) {
      const n = this.nations[l.o];
      if (!n) continue;
      const size = clamp(l.r * c.z * 0.5, 0, 40);
      if (size < 7) continue;
      const x = sx(l.x), y = sy(l.y);
      if (x < -200 || y < -60 || x > this.vw + 200 || y > this.vh + 60) continue;
      const v = this.num(l.o);
      this.text(g, n.name, x, y - size * 0.15, size, me && me.i === l.o ? '#fff6c8' : '#fff', true);
      if (size >= 10) this.text(g, fmt(v.troops), x, y + size * 0.8, size * 0.7, '#fff');
    }
    // where you clicked last (a ring that fades)
    if (this.ping && now - this.ping.at < 0.6) {
      const k = (now - this.ping.at) / 0.6, x = sx((this.ping.i % this.W) + 0.5), y = sy(((this.ping.i / this.W) | 0) + 0.5);
      g.strokeStyle = `rgba(255,255,255,${1 - k})`; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 6 + k * 18, 0, Math.PI * 2); g.stroke();
    }
    // the mouse: what you would do here
    if (this.hover && !this.paused && !this.pop) {
      const i = this.tileAt(this.hover.x, this.hover.y);
      if (i >= 0) {
        const x = sx((i % this.W) + 0.5), y = sy(((i / this.W) | 0) + 0.5);
        if (this.ph === 'spawn' && this.t[i] !== WATER) {
          g.strokeStyle = 'rgba(255,255,255,.85)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, CQ.startR * c.z, 0, Math.PI * 2); g.stroke();
        } else if (this.ph === 'play' && me && me.alive && BUILD_KINDS.includes(this.tool)) {
          const ok = this.canBuild(i, this.tool) === true;
          g.globalAlpha = 0.75; this.drawBuilding(g, CQ.build[this.tool].k, x, y, bs, me.i); g.globalAlpha = 1;
          g.strokeStyle = ok ? '#7dff9a' : '#ff6b5a'; g.lineWidth = 2; g.strokeRect(x - bs * 0.7, y - bs * 0.7, bs * 1.4, bs * 1.4);
        }
        // the tile's owner, under the mouse
        const o = this.own[i];
        const label = this.t[i] === WATER ? '' : o >= 0 ? `${this.nations[o] ? this.nations[o].name : ''} · ${fmt(this.num(o).troops)} · ${TERRAIN_NAME[this.t[i]]}` : `Empty land · ${TERRAIN_NAME[this.t[i]]}`;
        if (label) this.text(g, label, this.hover.x + 14, this.hover.y + 24, 12, '#fff', false, 'left');
      }
    }
  }
  boatPos(b, now) { const k = clamp((now - b.at) / 0.1, 0, 1); return { x: b.px + (b.x - b.px) * k, y: b.py + (b.y - b.py) * k }; }
  text(g, s, x, y, size, col, bold = false, align = 'center') {
    g.font = `${bold ? '700 ' : '600 '}${Math.round(size)}px system-ui, sans-serif`;
    g.textAlign = align; g.textBaseline = 'middle';
    g.lineWidth = Math.max(2, size * 0.18); g.strokeStyle = 'rgba(0,0,0,.75)'; g.lineJoin = 'round';
    g.strokeText(s, x, y);
    g.fillStyle = col; g.fillText(s, x, y);
  }
  // a city (houses), a fort (a tower with battlements), a port (an anchor): white on a disc of the owner's colour
  drawBuilding(g, k, x, y, s, o) {
    const r = s * 0.55;
    g.fillStyle = o >= 0 ? CQ_COLORS[o % 12] : '#888'; g.strokeStyle = 'rgba(0,0,0,.8)'; g.lineWidth = 1.5;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = Math.max(1.2, s * 0.08);
    const u = r * 0.6;
    g.beginPath();
    if (k === 1) {
      g.moveTo(x - u, y + u * 0.8); g.lineTo(x - u, y - u * 0.1); g.lineTo(x - u * 0.3, y - u * 0.7); g.lineTo(x + u * 0.4, y - u * 0.1); g.lineTo(x + u * 0.4, y - u * 0.5); g.lineTo(x + u, y - u * 0.5); g.lineTo(x + u, y + u * 0.8); g.closePath(); g.fill();
    } else if (k === 2) {
      g.moveTo(x - u * 0.8, y + u * 0.85); g.lineTo(x - u * 0.8, y - u * 0.8); g.lineTo(x - u * 0.45, y - u * 0.8); g.lineTo(x - u * 0.45, y - u * 0.5); g.lineTo(x - u * 0.15, y - u * 0.5); g.lineTo(x - u * 0.15, y - u * 0.8);
      g.lineTo(x + u * 0.15, y - u * 0.8); g.lineTo(x + u * 0.15, y - u * 0.5); g.lineTo(x + u * 0.45, y - u * 0.5); g.lineTo(x + u * 0.45, y - u * 0.8); g.lineTo(x + u * 0.8, y - u * 0.8); g.lineTo(x + u * 0.8, y + u * 0.85); g.closePath(); g.fill();
    } else {
      g.arc(x, y - u * 0.6, u * 0.25, 0, Math.PI * 2); g.moveTo(x, y - u * 0.35); g.lineTo(x, y + u * 0.85);
      g.moveTo(x - u * 0.45, y - u * 0.1); g.lineTo(x + u * 0.45, y - u * 0.1);
      g.moveTo(x - u * 0.8, y + u * 0.25); g.quadraticCurveTo(x - u * 0.6, y + u * 0.9, x, y + u * 0.85); g.quadraticCurveTo(x + u * 0.6, y + u * 0.9, x + u * 0.8, y + u * 0.25);
      g.stroke();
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
    this.root.classList.remove('cq-board-open', 'cq-out');
    document.body.classList.remove('cq-mode');
    cv.remove();
  }
}
