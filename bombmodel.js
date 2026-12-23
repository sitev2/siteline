// The bomb (v14.9, our own design): four paper-wrapped charge blocks in a steel tray, held by two orange ratchet straps,
// with a control unit on top (screen, keypad, arming switch under a red cover, key switch, warning light in a cage),
// a battery pack and wires that really go from the unit's terminals into each block. All built and painted in code.
// 0.38 × 0.26 m, standing on y = 0, read from +z: the hands that carry it (`tray` in gloves.js) and check_gloves.mjs count on that.
// models.js uses it for both: makeBombModel() and bombInHand() (0.55 of the size).
//   makeBombModel({ hi })  -> the one on the ground; userData.light = everything that lights up on a beep (`.visible`)
//                             userData.setPlanted(on) = the screen between beeps: ARMED instead of SAFE
//   bombBody(hi)           -> the same without the lights (in somebody's hands)
// It is drawn as three meshes: painted things (one picture for all of them), metal, and the screen's glass.
import * as THREE from 'three';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const COL = {
  olive: '#5d5b38', tray: '#3c4035', dark: '#26282c', black: '#17181b', rubber: '#1a1b1d', orange: '#d2601f', red: '#b52a1e', steel: '#8f949b', gun: '#5c6169',
  brass: '#c19a45', bone: '#b9b4a2', wireR: '#c5301f', wireB: '#2a6fc4', wireY: '#e0b21c', wireW: '#d8d8d2',
};

// ---------- the picture: every painted surface has its own rectangle in it (in 1024ths; [x, y, w, h]) ----------
const R = {
  top: [4, 4, 248, 696], side: [260, 4, 248, 696], end: [4, 708, 248, 256], face: [516, 4, 504, 368], keys: [516, 380, 240, 192],
  strap: [764, 380, 72, 636], strapS: [764, 380, 72, 170], strapE: [764, 400, 72, 56], hazard: [844, 380, 176, 44], cell: [844, 432, 176, 132], sticker: [516, 580, 240, 136], amber: [517, 581, 3, 3], plate: [844, 572, 176, 76], tray: [260, 708, 248, 256], white: [1004, 1004, 16, 16],
};
for (let i = 0; i < 12; i++) { const x = 518 + (i % 4) * 60, y = 382 + Math.floor(i / 4) * 64; R['key' + i] = [x, y, 56, 60]; R['rim' + i] = [x + 2, y + 2, 5, 5]; }
let seed = 1;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), rr = (a, b) => a + (b - a) * rnd();
const FONT = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';
// `g` the colours, `b` the bumps (light = higher): crease() and the like draw into both
function paint(g, b) {
  seed = 90210;
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 1024, 1024); b.fillStyle = '#808080'; b.fillRect(0, 0, 1024, 1024);
  const inside = ([x, y, w, h], f) => { for (const c of [g, b]) { c.save(); c.beginPath(); c.rect(x - 3, y - 3, w + 6, h + 6); c.clip(); c.translate(x, y); } f(w, h); g.restore(); b.restore(); };
  const line = (c, col, w, ...p) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); c.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.stroke(); };
  const words = (s, x, y, px, col, { a = 'left', w = 'bold', gap = 0, max } = {}) => { g.font = `${w} ${px}px ${FONT}`; g.textAlign = a; g.textBaseline = 'middle'; g.fillStyle = col; if ('letterSpacing' in g) g.letterSpacing = gap + 'px'; g.fillText(s, x, y, max); if ('letterSpacing' in g) g.letterSpacing = '0px'; };
  const blotch = (w, h, n, r, cols) => { for (let i = 0; i < n; i++) { const x = rr(0, w), y = rr(0, h), q = rr(r * 0.4, r), s = g.createRadialGradient(x, y, 0, x, y, q), c = cols[i % cols.length]; s.addColorStop(0, c); s.addColorStop(1, c.replace(/[\d.]+\)$/, '0)')); g.fillStyle = s; g.fillRect(x - q, y - q, q * 2, q * 2); } };
  const specks = (w, h, n, cols) => { for (let i = 0; i < n; i++) { g.fillStyle = cols[i % cols.length]; const s = rr(0.6, 1.8); g.fillRect(rr(0, w), rr(0, h), s, s); } };
  // a fold in waxed paper: a light edge with its shade beside it
  const crease = (x0, y0, x1, y1, k = 1) => {
    const nx = y1 - y0, ny = x0 - x1, l = Math.hypot(nx, ny) || 1, ox = nx / l * 1.4, oy = ny / l * 1.4, mx = (x0 + x1) / 2 + rr(-5, 5), my = (y0 + y1) / 2 + rr(-5, 5);
    line(g, `rgba(255,250,215,${0.20 * k})`, 1.6, x0, y0, mx, my, x1, y1); line(g, `rgba(20,18,4,${0.28 * k})`, 2.2, x0 + ox, y0 + oy, mx + ox, my + oy, x1 + ox, y1 + oy);
    line(b, `rgba(255,255,255,${0.6 * k})`, 3, x0, y0, mx, my, x1, y1); line(b, `rgba(0,0,0,${0.55 * k})`, 3, x0 + ox * 2, y0 + oy * 2, mx + ox * 2, my + oy * 2, x1 + ox * 2, y1 + oy * 2);
  };
  const paper = (w, h) => {
    g.fillStyle = COL.olive; g.fillRect(-3, -3, w + 6, h + 6);
    blotch(w, h, 26, 70, ['rgba(134,128,82,0.22)', 'rgba(52,50,26,0.22)', 'rgba(112,104,60,0.25)']);
    specks(w, h, 420, ['rgba(30,28,12,0.28)', 'rgba(220,214,170,0.16)']);
    // worn, paler edges
    for (const [x0, y0, x1, y1] of [[0, 0, w, 0], [0, h, w, h], [0, 0, 0, h], [w, 0, w, h]]) for (let i = 0; i < 26; i++) { const t = rnd(), l = rr(4, 22), vx = x1 > x0 ? 1 : 0; g.strokeStyle = `rgba(206,198,150,${rr(0.1, 0.34)})`; g.lineWidth = rr(1.5, 5); g.beginPath(); const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; g.moveTo(x, y); g.lineTo(x + (vx ? l : 0), y + (vx ? 0 : l)); g.stroke(); }
  };
  const ink = 'rgba(24,23,12,0.86)';
  // a block from above, lengthways: the seam where the paper closes, the print, a coloured band
  inside(R.top, (w, h) => {
    paper(w, h);
    crease(w * 0.80, -3, w * 0.80, h + 3, 0.9); crease(w * 0.86, -3, w * 0.86, h + 3, 0.5);
    for (let i = 0; i < 15; i++) { const y = rr(20, h - 20), x = rr(0, w * 0.7); crease(x, y, x + rr(-50, 60), y + rr(-34, 34), rr(0.35, 0.9)); }
    for (let i = 0; i < 8; i++) { const x = rr(0, w); crease(x, 0, x + rr(-14, 14), rr(22, 60), 0.8); crease(x, h, x + rr(-14, 14), h - rr(22, 60), 0.8); }
    g.save(); g.translate(w / 2 - 14, h / 2); g.rotate(-Math.PI / 2);
    g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(-176, -56, 352, 112);
    words('CHARGE, BLOCK', -162, -31, 38, ink, { max: 230 }); words('SL-9', 162, -31, 38, ink, { a: 'right', max: 80 });
    line(g, ink, 3, -176, -6, 176, -6);
    words('LOT 0417-B', -162, 14, 24, ink, { w: 'normal', gap: 1 }); words('KEEP DRY', -162, 40, 24, ink, { w: 'normal', gap: 1 });
    // our own mark: a ringed site marker
    g.strokeStyle = ink; g.lineWidth = 5; g.beginPath(); g.arc(136, 26, 19, 0, 7); g.stroke(); g.fillStyle = ink; g.beginPath(); g.moveTo(136, 13); g.lineTo(147, 34); g.lineTo(125, 34); g.fill();
    g.restore();
    specks(w, h, 300, ['rgba(93,91,56,0.9)']);                 // (the print is a bit rubbed off)
  });
  inside(R.side, (w, h) => {
    paper(w, h);
    for (let i = 0; i < 16; i++) { const y = rr(10, h - 10), x = rr(0, w * 0.8); crease(x, y, x + rr(-60, 60), y + rr(-30, 30), rr(0.35, 0.9)); }
    for (let i = 0; i < 8; i++) { const x = rr(0, w); crease(x, 0, x + rr(-14, 14), rr(20, 50), 0.8); crease(x, h, x + rr(-14, 14), h - rr(20, 50), 0.8); }
    g.save(); g.translate(w / 2, h / 2); g.rotate(-Math.PI / 2); g.fillStyle = 'rgba(208,96,30,0.85)'; g.fillRect(-150, 16, 300, 30); words('SL-9  CHARGE, BLOCK', 0, -18, 34, ink, { a: 'center', max: 330 }); g.restore();
    specks(w, h, 260, ['rgba(93,91,56,0.9)']);
  });
  // an end: folded in like a parcel, taped shut
  inside(R.end, (w, h) => {
    paper(w, h);
    const m = w / 2, y0 = h * 0.44, y1 = h * 0.56;
    g.fillStyle = 'rgba(30,28,10,0.20)'; g.beginPath(); g.moveTo(0, 0); g.lineTo(m * 0.86, y0); g.lineTo(m * 0.86, y1); g.lineTo(0, h); g.fill(); g.beginPath(); g.moveTo(w, 0); g.lineTo(m * 1.14, y0); g.lineTo(m * 1.14, y1); g.lineTo(w, h); g.fill();
    for (const [x0, y, x1, z] of [[0, 0, m * 0.86, y0], [w, 0, m * 1.14, y0], [0, h, m * 0.86, y1], [w, h, m * 1.14, y1]]) crease(x0, y, x1, z, 1.3);
    crease(m * 0.86, y0, m * 1.14, y0, 1.2); crease(m * 0.86, y0, m * 0.86, y1, 1); crease(m * 1.14, y0, m * 1.14, y1, 1);
    for (let i = 0; i < 8; i++) { const x = rr(10, w - 30), y = rr(10, h - 20); crease(x, y, x + rr(-26, 26), y + rr(-22, 22), 0.6); }
    g.fillStyle = 'rgba(196,186,140,0.9)'; g.fillRect(m - 26, h * 0.20, 52, h * 0.60); b.fillStyle = '#a8a8a8'; b.fillRect(m - 26, h * 0.20, 52, h * 0.60);
    for (let i = 0; i < 12; i++) line(g, 'rgba(120,110,70,0.16)', 1, m - 26, h * (0.2 + i * 0.05), m + 26, h * (0.2 + i * 0.05) + rr(-3, 3));
  });
  // the control unit's face: anodised, silk-screened words, wear round the edges
  inside(R.face, (w, h) => {
    g.fillStyle = '#2c2f34'; g.fillRect(-3, -3, w + 6, h + 6);
    for (let i = 0; i < 900; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.030)' : 'rgba(0,0,0,0.05)'; g.fillRect(rr(0, w), rr(0, h), rr(4, 40), 1); }
    blotch(w, h, 14, 90, ['rgba(0,0,0,0.16)', 'rgba(120,126,136,0.10)']);
    const ivory = 'rgba(226,224,212,0.90)', dim = 'rgba(226,224,212,0.62)';
    g.strokeStyle = 'rgba(226,224,212,0.34)'; g.lineWidth = 2.5; g.strokeRect(12, 12, w - 24, h - 24);
    words('SITELINE', 34, 30, 21, ivory, { gap: 3 }); words('FIRING UNIT  MOD 2', 290, 30, 15, dim, { a: 'right', gap: 1 });
    // round the keypad
    g.strokeStyle = 'rgba(226,224,212,0.30)'; g.lineWidth = 2; g.strokeRect(24, 174, 256, 168);
    // the arming switch's hazard square, the key switch's ring
    g.save(); g.beginPath(); g.rect(296, 176, 84, 142); g.clip(); g.fillStyle = '#e0a21a'; g.fillRect(296, 176, 84, 142); g.strokeStyle = '#17181b'; g.lineWidth = 13; for (let i = -8; i < 14; i++) { g.beginPath(); g.moveTo(276, 176 + i * 34); g.lineTo(400, 176 + i * 34 - 124); g.stroke(); } g.restore();
    g.fillStyle = '#2c2f34'; g.fillRect(306, 186, 64, 122); words('ARM', 339, 337, 22, ivory, { a: 'center', gap: 2 });
    g.strokeStyle = ivory; g.lineWidth = 3; g.beginPath(); g.arc(436, 250, 36, Math.PI * 1.05, Math.PI * 1.75); g.stroke();
    words('OFF', 400, 208, 15, dim, { a: 'center' }); words('ON', 472, 208, 15, '#e8843c', { a: 'center' }); words('KEY', 437, 337, 22, ivory, { a: 'center', gap: 2 });
    words('FAULT', 332, 60, 13, dim, { gap: 1 }); words('LINK', 332, 86, 13, dim, { gap: 1 }); words('PWR', 332, 112, 13, dim, { gap: 1 });
    // knocks and scratches down to the bare metal
    for (let i = 0; i < 46; i++) { const e = Math.floor(rnd() * 4), t = rnd(), x = e === 0 ? t * w : e === 1 ? t * w : e === 2 ? rr(0, 5) : w - rr(0, 5), y = e === 0 ? rr(0, 5) : e === 1 ? h - rr(0, 5) : t * h; g.fillStyle = `rgba(170,176,184,${rr(0.2, 0.55)})`; g.beginPath(); g.ellipse(x, y, rr(2, 9), rr(1.5, 5), rr(0, 3), 0, 7); g.fill(); }
    for (let i = 0; i < 16; i++) { const x = rr(0, w), y = rr(0, h); line(g, `rgba(190,196,204,${rr(0.08, 0.26)})`, rr(0.7, 1.4), x, y, x + rr(-46, 46), y + rr(-18, 18)); }
  });
  // the keys' tops, 4 × 3
  inside(R.keys, (w, h) => {
    const kw = w / 4, kh = h / 3, K = ['1', '2', '3', 'CLR', '4', '5', '6', '0', '7', '8', '9', 'SET'];
    K.forEach((k, i) => {
      const x = (i % 4) * kw, y = Math.floor(i / 4) * kh, sp = k.length > 1;
      g.fillStyle = k === 'SET' ? '#c9591d' : k === 'CLR' ? '#6d7178' : '#d6d1c0'; g.fillRect(x, y, kw, kh);
      const s = g.createRadialGradient(x + kw / 2, y + kh / 2, 4, x + kw / 2, y + kh / 2, kw * 0.7); s.addColorStop(0, 'rgba(90,70,40,0.16)'); s.addColorStop(0.55, 'rgba(90,70,40,0.05)'); s.addColorStop(1, 'rgba(0,0,0,0.20)'); g.fillStyle = s; g.fillRect(x, y, kw, kh);
      words(k, x + kw / 2, y + kh / 2 + 2, sp ? 24 : 42, sp ? '#f4f1e6' : '#1c1d20', { a: 'center' });
    });
  });
  // webbing: a fine zigzag weave, two dark stripes and stitched edges
  inside(R.strap, (w, h) => {
    g.fillStyle = COL.orange; g.fillRect(-3, -3, w + 6, h + 6);
    for (let y = -10; y < h; y += 5) { line(g, 'rgba(70,20,0,0.15)', 1.8, 0, y, w / 4, y + 5, w / 2, y, w * 0.75, y + 5, w, y); line(b, 'rgba(0,0,0,0.30)', 2, 0, y, w / 4, y + 5, w / 2, y, w * 0.75, y + 5, w, y); }
    for (const x of [6, w - 6]) { line(g, 'rgba(60,18,0,0.45)', 3, x, 0, x, h); line(b, 'rgba(0,0,0,0.5)', 3, x, 0, x, h); }
    for (const x of [w / 2 - 11, w / 2 + 11]) line(g, 'rgba(34,26,20,0.55)', 3, x, 0, x, h);
    blotch(w, h, 16, 40, ['rgba(40,24,10,0.22)', 'rgba(255,214,170,0.08)']);
  });
  inside(R.hazard, (w, h) => { g.fillStyle = '#e0a21a'; g.fillRect(-3, -3, w + 6, h + 6); g.strokeStyle = '#17181b'; g.lineWidth = 14; for (let x = -60; x < w + 60; x += 38) { g.beginPath(); g.moveTo(x, h + 6); g.lineTo(x + h + 12, -6); g.stroke(); } blotch(w, h, 6, 40, ['rgba(40,30,10,0.35)']); specks(w, h, 60, ['rgba(40,34,20,0.6)', 'rgba(150,150,150,0.5)']); });
  // a battery's printed sleeve (x round it, y along it)
  inside(R.cell, (w, h) => { g.fillStyle = '#23594b'; g.fillRect(-3, -3, w + 6, h + 6); g.fillStyle = '#d9d4c3'; g.fillRect(-3, h * 0.72, w + 6, h * 0.12); for (const x of [w * 0.25, w * 0.75]) { g.save(); g.translate(x, h * 0.36); g.rotate(-Math.PI / 2); words('7.2 V', 0, 0, 30, '#e9e5d6', { a: 'center' }); g.restore(); } blotch(w, h, 6, 50, ['rgba(0,0,0,0.25)']); });
  inside(R.sticker, (w, h) => {
    g.fillStyle = '#e0a21a'; g.fillRect(-3, -3, w + 6, h + 6); g.strokeStyle = '#17181b'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.lineJoin = 'round'; g.lineWidth = 9; g.beginPath(); g.moveTo(54, 32); g.lineTo(92, 100); g.lineTo(16, 100); g.closePath(); g.stroke(); g.fillStyle = '#17181b'; g.fillRect(49, 52, 10, 26); g.fillRect(49, 84, 10, 9);
    words('DANGER', 106, 46, 36, '#17181b', { max: 116 }); words('LIVE CHARGE', 106, 77, 20, '#17181b', { max: 116 }); words('STAND CLEAR', 106, 100, 20, '#17181b', { max: 116 });
    blotch(w, h, 8, 60, ['rgba(70,50,10,0.26)']); specks(w, h, 120, ['rgba(60,50,20,0.5)', 'rgba(255,240,200,0.4)']);
  });
  inside(R.plate, (w, h) => { g.fillStyle = '#a9aeb4'; g.fillRect(-3, -3, w + 6, h + 6); for (let i = 0; i < 200; i++) { g.fillStyle = i % 2 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.10)'; g.fillRect(0, rr(0, h), w, 1); } g.strokeStyle = '#30333a'; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10); words('UNIT', 16, 26, 17, '#30333a'); words('009-417', w - 16, 26, 22, '#17181b', { a: 'right' }); words('MADE BY HAND', w / 2, 54, 16, '#30333a', { a: 'center', gap: 1 }); });
  // the tray's paint, chipped and scratched
  inside(R.tray, (w, h) => {
    g.fillStyle = COL.tray; g.fillRect(-3, -3, w + 6, h + 6); blotch(w, h, 20, 60, ['rgba(0,0,0,0.22)', 'rgba(120,126,100,0.20)', 'rgba(96,70,40,0.16)']);
    for (let i = 0; i < 60; i++) { const x = rr(0, w), y = rr(0, h); line(g, `rgba(170,174,170,${rr(0.06, 0.3)})`, rr(0.6, 1.6), x, y, x + rr(-36, 36), y + rr(-9, 9)); }
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(150,152,150,${rr(0.2, 0.6)})`; g.beginPath(); g.ellipse(rr(0, w), rr(0, h), rr(1, 4), rr(1, 3), 0, 0, 7); g.fill(); }
  });
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const texture = (c, colour) => { const t = new THREE.CanvasTexture(c); if (colour) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };
function atlas(hi) {
  const S = hi ? 1024 : 512, c = canvas(S, S), b = canvas(S, S), g = c.getContext('2d'), h = b.getContext('2d');
  g.scale(S / 1024, S / 1024); h.scale(S / 1024, S / 1024);
  paint(g, h);
  return { map: texture(c, true), bump: hi ? texture(b, false) : null };
}

// ---------- the screen: seven-segment digits behind smoked glass (never the real time: that would tell too much) ----------
const SEG = { '-': [6], 8: [0, 1, 2, 3, 4, 5, 6] };
// armed: the red flash of a beep; planted: between two beeps (never SAFE once it is planted)
function screenPicture(armed, planted = armed) {
  const W = 448, H = 152, c = canvas(W, H), g = c.getContext('2d'), on = planted ? '#ff4a2a' : '#ff9a3a', off = 'rgba(255,120,60,0.075)';
  g.fillStyle = armed ? '#1d0705' : planted ? '#0f0706' : '#0d0a08'; g.fillRect(0, 0, W, H);
  if (armed) { const s = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, W * 0.6); s.addColorStop(0, 'rgba(255,60,30,0.34)'); s.addColorStop(1, 'rgba(255,60,30,0)'); g.fillStyle = s; g.fillRect(0, 0, W, H); }
  const bar = (x, y, l, up) => { g.save(); g.translate(x, y); if (up) g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(0, 0); g.lineTo(5, -5); g.lineTo(l - 5, -5); g.lineTo(l, 0); g.lineTo(l - 5, 5); g.lineTo(5, 5); g.fill(); g.restore(); };
  const digit = (x, lit) => { const w = 44, h = 40, y = 22, P = [[2, 0, w, 0], [w + 4, 2, h, 1], [w + 4, h + 6, h, 1], [2, h * 2 + 8, w, 0], [0, h + 6, h, 1], [0, 2, h, 1], [2, h + 4, w, 0]]; P.forEach(([a, b, l, u], i) => { const o = lit.includes(i); g.fillStyle = o ? on : off; g.shadowColor = on; g.shadowBlur = o ? 14 : 0; bar(x + a, y + b, l, u); }); g.shadowBlur = 0; };
  g.setTransform(1, 0, -0.08, 1, 10, 0);
  [30, 102, 200, 272].forEach(x => digit(x, SEG[armed ? 8 : '-']));
  g.fillStyle = on; g.shadowColor = on; g.shadowBlur = 12; for (const y of [48, 84]) { g.beginPath(); g.arc(176, y, 6, 0, 7); g.fill(); } g.shadowBlur = 0;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.font = `bold 21px ${FONT}`; g.textAlign = 'left'; g.textBaseline = 'middle';
  [['SAFE', !planted], ['ARMED', planted], ['CODE', armed]].forEach(([t, l], i) => { g.fillStyle = l ? on : 'rgba(255,130,70,0.16)'; g.shadowColor = on; g.shadowBlur = l ? 10 : 0; g.fillText(t, 362, 34 + i * 36); });
  g.shadowBlur = 0; g.fillStyle = on; for (let i = 0; i < 22; i++) { g.globalAlpha = armed || i < 5 ? 0.9 : 0.13; g.fillRect(28 + i * 17.8, 132, 13, 7); } g.globalAlpha = 1;
  // a soft slanting reflection on the glass
  const s = g.createLinearGradient(0, 0, W, H); s.addColorStop(0.0, 'rgba(200,220,255,0.13)'); s.addColorStop(0.32, 'rgba(200,220,255,0.05)'); s.addColorStop(0.33, 'rgba(200,220,255,0)'); g.fillStyle = s; g.fillRect(0, 0, W, H);
  return texture(c, true);
}
function haloPicture() {
  const c = canvas(64, 64), g = c.getContext('2d'), s = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  s.addColorStop(0, 'rgba(255,120,90,0.95)'); s.addColorStop(0.16, 'rgba(255,50,30,0.55)'); s.addColorStop(0.5, 'rgba(255,30,15,0.14)'); s.addColorStop(1, 'rgba(255,20,10,0)');
  g.fillStyle = s; g.fillRect(0, 0, 64, 64);
  return texture(c, true);
}

// ---------- shapes ----------
// a box whose six sides are grids (so paper can bulge and shade can be baked into it), rounded by r; `soft` pushes its skin about
function rbox(w, h, d, r, n = [1, 1, 1], round = 2, soft = null) {
  const axis = (s, k) => { const a = s / 2, i = a - r, o = []; for (let j = 0; j < round; j++) o.push(-i - r * Math.tan(Math.PI / 4 * (1 - j / round))); for (let j = 0; j <= k; j++) o.push(-i + 2 * i * j / k); for (let j = 1; j <= round; j++) o.push(i + r * Math.tan(Math.PI / 4 * j / round)); return o; };
  const S = [w, h, d], A = S.map((s, i) => axis(s, n[i])), pos = [], uv = [], side = [];
  const put = (p, t) => {
    const c = p.map((v, i) => Math.max(-S[i] / 2 + r, Math.min(S[i] / 2 - r, v))), o = p.map((v, i) => v - c[i]), l = Math.hypot(...o) || 1, q = c.map((v, i) => v + o[i] / l * r);
    if (soft) { const k = soft(q[0] / w, q[1] / h, q[2] / d); for (let i = 0; i < 3; i++) q[i] += o[i] / l * k; }
    pos.push(...q); uv.push(...t);
  };
  // side f: 0 +x, 1 −x, 2 +y, 3 −y, 4 +z, 5 −z; its picture is upright seen from outside (+y: up is −z)
  const F = [[0, 1, 2, 1, -1, 1], [0, -1, 2, 1, 1, 1], [1, 1, 0, 2, 1, -1], [1, -1, 0, 2, 1, 1], [2, 1, 0, 1, 1, 1], [2, -1, 0, 1, -1, 1]];
  const groups = [];
  F.forEach(([ax, sg, ua, va, us, vs], f) => {
    if (f === 3 && soft) return;                                  // (nobody sees under a block)
    const from = pos.length / 3, U = A[ua], W = A[va];
    const at = (i, j) => { const p = [0, 0, 0]; p[ax] = sg * S[ax] / 2; p[ua] = U[i] * us; p[va] = W[j] * vs; return [p, [U[i] / S[ua] + 0.5, W[j] / S[va] + 0.5]]; };
    for (let i = 0; i < U.length - 1; i++) for (let j = 0; j < W.length - 1; j++) { const a = at(i, j), b = at(i + 1, j), c = at(i + 1, j + 1), e = at(i, j + 1); for (const q of [a, b, c, a, c, e]) put(...q); }
    groups.push([from, pos.length / 3 - from, f]);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.userData.sides = groups;
  return smooth(g);
}
// the same for small parts, 44 triangles: one flat cut along every edge
function cbox(w, h, d, r) {
  const g = new THREE.BufferGeometry(), S = [w / 2, h / 2, d / 2], pos = [], uv = [], sides = [];
  const at = (sg, ax) => sg.map((k, i) => k * (S[i] - (i === ax ? 0 : r)));                  // this corner's point on the side facing `ax`
  const tri = (a, b, c, out, f) => { const n = V(...b).sub(V(...a)).cross(V(...c).sub(V(...a))); for (const q of n.dot(V(...out)) >= 0 ? [a, b, c] : [a, c, b]) { pos.push(...q); const [ua, va, us, vs] = [[2, 1, -1, 1], [2, 1, 1, 1], [0, 2, 1, -1], [0, 2, 1, 1], [0, 1, 1, 1], [0, 1, -1, 1]][f]; uv.push(q[ua] * us / S[ua] / 2 + 0.5, q[va] * vs / S[va] / 2 + 0.5); } };
  const face = (f, F) => { const from = pos.length / 3; F(); sides.push([from, pos.length / 3 - from, f]); };
  for (let ax = 0; ax < 3; ax++) for (const s of [1, -1]) {
    const f = ax * 2 + (s < 0 ? 1 : 0), u = (ax + 1) % 3, v = (ax + 2) % 3, c = (a, b) => { const q = [0, 0, 0]; q[ax] = s; q[u] = a; q[v] = b; return q; }, out = c(0, 0);
    face(f, () => { const [a, b, e, h2] = [c(1, 1), c(1, -1), c(-1, -1), c(-1, 1)].map(q => at(q, ax)); tri(a, b, e, out, f); tri(a, e, h2, out, f); });
    // the edge towards +u and −u belongs to this side's picture too
    for (const k of [1, -1]) face(f, () => { const o = c(k, 0), [a, b] = [c(k, 1), c(k, -1)]; tri(at(a, ax), at(b, ax), at(b, u), o, f); tri(at(a, ax), at(b, u), at(a, u), o, f); });
  }
  for (const x of [1, -1]) for (const y of [1, -1]) for (const z of [1, -1]) face(y > 0 ? 2 : 3, () => { const q = [x, y, z]; tri(at(q, 0), at(q, 1), at(q, 2), q, y > 0 ? 2 : 3); });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.userData.sides = sides;
  return smooth(g);
}
// normals shared by every corner in the same spot (sharper turns than `deg` stay edges)
function smooth(g, deg = 50) {
  const p = g.attributes.position, n = p.count, F = [], at = new Map(), out = new Float32Array(n * 3), lim = Math.cos(deg * Math.PI / 180), a = V(), b = V(), c = V();
  for (let i = 0; i < n; i += 3) { a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2); const f = b.sub(a).cross(c.sub(a)).clone(); F.push([f, f.clone().normalize()]); for (let k = 0; k < 3; k++) { const key = [p.getX(i + k), p.getY(i + k), p.getZ(i + k)].map(v => Math.round(v * 2e5)).join(); if (!at.has(key)) at.set(key, []); at.get(key).push(i / 3); } }
  for (let i = 0; i < n; i++) { const f = F[(i / 3) | 0], key = [p.getX(i), p.getY(i), p.getZ(i)].map(v => Math.round(v * 2e5)).join(); a.set(0, 0, 0); for (const j of at.get(key)) if (F[j][1].dot(f[1]) > lim) a.add(F[j][0]); if (a.lengthSq() < 1e-20) a.copy(f[1]); a.normalize().toArray(out, i * 3); }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}
// an outline seen from above ([x, z] points) pushed up by h, its top edge cut off by `c`
function cutBlock(w, d, h, corner, c) {
  const ring = (k, y) => { const a = w / 2 - k, b = d / 2 - k, q = corner; return [[-a + q, -b], [a - q, -b], [a, -b + q], [a, b - q], [a - q, b], [-a + q, b], [-a, b - q], [-a, -b + q]].map(([x, z]) => [x, y, z]); };
  const rings = [ring(0, 0), ring(0, h - c), ring(c, h)], pos = [], uv = [], tri = (...q) => q.forEach(v => { pos.push(...v); uv.push(v[0] / w + 0.5, 0.5 - v[2] / d); });
  for (let r = 0; r < 2; r++) for (let i = 0; i < 8; i++) { const j = (i + 1) % 8, a = rings[r][i], b = rings[r][j], e = rings[r + 1][j], f = rings[r + 1][i]; tri(a, f, e); tri(a, e, b); }
  const T = rings[2]; for (let i = 1; i < 7; i++) tri(T[0], T[i + 1], T[i]);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return smooth(g, 20);
}
const cyl = (r0, r1, h, seg, open = false) => new THREE.CylinderGeometry(r0, r1, h, seg, 1, open);
const tube = (pts, r, n, seg) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'centripetal'), n, r, seg);
// a flat picture lying on y = 0 (up in the picture = −z)
const flat = (w, d) => new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);

// ---------- putting it together ----------
// everything of one kind goes into one long list of corners: place, normal, picture spot and colour
class Heap {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; }
  // rect: where in the picture (a name in R, or a list of them by side for an rbox); none = plain colour
  add(geo, color, place, { rect = null, wear = 0 } = {}) {
    const m = new THREE.Matrix4(); if (place) { const [x, y, z, rx = 0, ry = 0, rz = 0] = place; m.compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1)); }
    const sides = geo.userData.sides, g = geo.index ? geo.toNonIndexed() : geo, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, nm = new THREE.Matrix3().getNormalMatrix(m), c = new THREE.Color(color || '#ffffff'), v = V();
    const sideOf = i => { if (!sides) return 0; for (const [from, count, f] of sides) if (i < from + count) return f; return 0; };
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i); const edge = 1 - Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)); v.applyMatrix3(nm).normalize(); this.nor.push(v.x, v.y, v.z);
      let name = rect && (Array.isArray(rect) ? rect[sideOf(i)] : rect), a = t ? t.getX(i) : 0.5, b = t ? t.getY(i) : 0.5;
      if (name && name.endsWith('~')) { name = name.slice(0, -1); [a, b] = [1 - b, a]; }        // ('…~': the picture lies on its side)
      const r = name ? R[name] : null;
      if (r) this.uv.push((r[0] + a * r[2]) / 1024, 1 - (r[1] + (1 - b) * r[3]) / 1024); else this.uv.push((R.white[0] + 8) / 1024, 1 - (R.white[1] + 8) / 1024);
      // (edges rubbed down to something paler)
      const k = 1 + wear * Math.min(1, edge * 3.4); this.col.push(Math.min(1.6, c.r * k + wear * edge * 0.10), Math.min(1.6, c.g * k + wear * edge * 0.10), Math.min(1.6, c.b * k + wear * edge * 0.10));
    }
    return this;
  }
  // soft shade in corners and under things: a few rays from every corner against the big parts (boxes)
  shade(boxes, rays) {
    const seen = new Map(), dirs = []; for (let i = 0; i < rays; i++) { const y = 1 - 2 * (i + 0.5) / rays, q = Math.sqrt(1 - y * y), a = i * 2.39996; dirs.push([Math.cos(a) * q, y, Math.sin(a) * q]); }
    const P = this.pos, N = this.nor, FAR = 0.055;
    for (let i = 0; i < P.length; i += 3) {
      const key = `${Math.round(P[i] * 4000)},${Math.round(P[i + 1] * 4000)},${Math.round(P[i + 2] * 4000)},${Math.round(N[i] * 3)},${Math.round(N[i + 1] * 3)},${Math.round(N[i + 2] * 3)}`; let k = seen.get(key);
      if (k === undefined) {
        const ox = P[i] + N[i] * 0.0025, oy = P[i + 1] + N[i + 1] * 0.0025, oz = P[i + 2] + N[i + 2] * 0.0025; let sum = 0, hit = 0;
        for (const [dx, dy, dz] of dirs) {
          const w = dx * N[i] + dy * N[i + 1] + dz * N[i + 2]; if (w <= 0.05) continue; sum += w; let near = FAR;
          for (const b of boxes) { let t0 = 0, t1 = near; for (let a = 0; a < 3; a++) { const o = a ? a === 1 ? oy : oz : ox, d = a ? a === 1 ? dy : dz : dx, inv = 1 / (d || 1e-9); let u = (b[a] - o) * inv, v = (b[a + 3] - o) * inv; if (u > v) [u, v] = [v, u]; if (u > t0) t0 = u; if (v < t1) t1 = v; if (t0 > t1) break; } if (t0 <= t1 && t0 < near) near = t0; }
          hit += w * (1 - near / FAR);
        }
        k = 1 - 0.78 * Math.min(1, hit / (sum || 1)); seen.set(key, k);
      }
      for (let a = 0; a < 3; a++) this.col[i + a] *= k;
    }
    return this;
  }
  mesh(material) {
    const g = new THREE.BufferGeometry(); for (const [n, a, s] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    g.computeBoundingSphere(); const m = new THREE.Mesh(g, material); m.castShadow = true; return m;
  }
}

const TOP = 0.110;                                     // the top of the blocks
const U = { x: 0.0675, w: 0.207, d: 0.150, h: 0.036 };  // the control unit: middle, size (its underside on TOP + 2 mm)
const LAMP = [U.x + 0.079, TOP + U.h + 0.002, -0.047];
const SCREEN = [U.x - 0.0405, TOP + U.h + 0.0075, -0.0415, 0.104, 0.0353];
function build(hi) {
  const A = new Heap(), M = new Heap(), seg = hi ? 14 : 7, n = (a, b) => (hi ? a : b), boxes = [], solid = (x, y, z, w, h, d) => boxes.push([x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2]);
  // the tray: a steel plate with turned-up sides, slots in them, rubber feet
  A.add(cbox(0.372, 0.008, 0.252, 0.003), '#ffffff', [0, 0.012, 0], { rect: 'tray', wear: 0.8 });
  for (const s of [-1, 1]) {
    A.add(cbox(0.005, 0.046, 0.252, 0.002), '#ffffff', [s * 0.1845, 0.032, 0], { rect: 'tray', wear: 0.9 });
    if (hi) for (const z of [-0.078, 0, 0.078]) A.add(cbox(0.0056, 0.016, 0.044, 0.0024), COL.black, [s * 0.1845, 0.036, z]);
    A.add(cbox(0.36, 0.014, 0.004, 0.0015), '#ffffff', [0, 0.018, s * 0.1245], { rect: 'tray', wear: 0.9 });
    for (const z of [-0.1, 0.1]) A.add(cyl(0.013, 0.015, 0.010, n(12, 6)), COL.rubber, [s * 0.155, 0.005, z]);
    if (hi) for (const z of [-0.115, 0.115]) M.add(cyl(0.0035, 0.0040, 0.003, 6), COL.steel, [s * 0.1878, 0.045, z, 0, 0, Math.PI / 2]);
  }
  solid(0, 0.012, 0, 0.372, 0.008, 0.252);
  // the four blocks: paper pulled tight in the middle, puffy near the ends, each a little different
  for (let i = 0; i < 4; i++) {
    const x = -0.1365 + i * 0.091, ph = i * 2.1, dy = [0, 0.0012, -0.0008, 0.0006][i], dz = [0.002, -0.003, 0.0015, -0.001][i];
    const soft = hi ? (a, b, c) => 0.0011 * Math.sin(c * 17 + ph) * Math.cos(a * 7 + ph) + 0.0009 * Math.sin(b * 11 + c * 23 + ph * 2) + 0.0022 * Math.cos(c * Math.PI) * Math.cos(a * Math.PI) * Math.cos(b * Math.PI) - 0.0012 * (Math.exp(-(((Math.abs(c) - 0.36) / 0.05) ** 2))) : null;
    A.add(rbox(0.0885, 0.093, 0.238, 0.0085, hi ? [4, 3, 12] : [1, 1, 1], n(2, 1), soft), ['#ffffff', '#f4f0e2', '#fbfaf0', '#efeee6'][i], [x, 0.0165 + 0.0465 + dy, dz], { rect: ['side~', 'side~', 'top', 'top', 'end', 'end'] });
    solid(x, 0.063, 0, 0.086, 0.091, 0.236);
  }
  // straps: webbing over the top and down both sides into the tray, a ratchet buckle on the left, the loose end folded back
  for (const z of [-0.0905, 0.0905]) {
    const w = 0.025, t = 0.0032, len = 0.366;
    A.add(rbox(len, t, w, 0.0012, [8, 1, 1], 1), '#ffffff', [0, TOP + 0.0022, z], { rect: ['strapE', 'strapE', 'strap~', 'strap~', 'strap~', 'strap~'], wear: 0.2 });
    for (const s of [-1, 1]) A.add(rbox(t, 0.094, w, 0.0012, [1, 2, 1], 1), '#ffffff', [s * 0.1838, 0.0655, z], { rect: 'strapS', wear: 0.2 });
    solid(0, TOP + 0.002, z, len, t, w);
    const bx = -0.128;
    M.add(cbox(0.040, 0.004, 0.034, 0.0015), COL.gun, [bx, TOP + 0.0055, z], { wear: 0.8 });
    if (hi) {
      for (const s of [-1, 1]) M.add(cbox(0.036, 0.013, 0.0022, 0.001), COL.steel, [bx, TOP + 0.0125, z + s * 0.0158], { wear: 0.5 });
      M.add(cyl(0.0042, 0.0042, 0.034, 10), COL.steel, [bx - 0.006, TOP + 0.0135, z, Math.PI / 2]);
      M.add(cbox(0.021, 0.0035, 0.027, 0.0015), COL.gun, [bx + 0.013, TOP + 0.0165, z, 0, 0, -0.16], { wear: 1 });
      A.add(rbox(0.030, 0.0028, w - 0.002, 0.0012, [2, 1, 1], 1), '#ffffff', [bx + 0.036, TOP + 0.0052, z, 0, 0.05, 0.05], { rect: ['strapE', 'strapE', 'strapE~', 'strapE~', 'strapE~', 'strapE~'] });
      solid(bx, TOP + 0.010, z, 0.040, 0.014, 0.034);
    }
  }
  // the control unit
  const uy = TOP + 0.002;
  A.add(cutBlock(U.w, U.d, U.h, 0.012, 0.0045), COL.dark, [U.x, uy, 0], { wear: 1.5 });
  A.add(flat(U.w - 0.0105, U.d - 0.0105), '#ffffff', [U.x, uy + U.h + 0.0004, 0], { rect: 'face' });
  solid(U.x, uy + U.h / 2, 0, U.w - 0.004, U.h, U.d - 0.004);
  if (hi) {
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) M.add(cyl(0.0034, 0.0038, 0.0022, 6), COL.steel, [U.x + a * (U.w / 2 - 0.0115), uy + U.h + 0.0012, b * (U.d / 2 - 0.0115), 0, a * b, 0]);
    // cooling ribs along the front and the back
    for (const s of [-1, 1]) for (let i = 0; i < 9; i++) A.add(cbox(0.0035, 0.020, 0.0035, 0.001), COL.black, [U.x - 0.052 + i * 0.013, uy + 0.0155, s * (U.d / 2 + 0.0010)]);
  }
  // screen: a raised hood round smoked glass
  const [sx, sy, sz, sw, sd] = SCREEN;
  for (const [x, z, w, d] of [[0, -sd / 2 - 0.003, sw + 0.012, 0.006], [0, sd / 2 + 0.003, sw + 0.012, 0.006], [-sw / 2 - 0.003, 0, 0.006, sd], [sw / 2 + 0.003, 0, 0.006, sd]]) { A.add(cbox(w, 0.011, d, 0.0018), COL.black, [sx + x, uy + U.h + 0.0045, sz + z], { wear: 1.2 }); solid(sx + x, uy + U.h + 0.0045, sz + z, w, 0.011, d); }
  // keypad: 4 × 3 keys on a dark mat
  const kx = U.x - 0.0408, kz = 0.0305, kw = 0.0195, kd = 0.0152;
  A.add(cbox(0.0860, 0.0025, 0.0535, 0.001), COL.black, [kx, uy + U.h + 0.001, kz]);
  for (let i = 0; i < 12; i++) {
    const x = kx + (i % 4 - 1.5) * (kw + 0.0015), z = kz + (Math.floor(i / 4) - 1) * (kd + 0.0015);
    A.add(cbox(kw, 0.0058, kd, 0.0014), '#ffffff', [x, uy + U.h + 0.0045, z], { rect: ['rim' + i, 'rim' + i, 'key' + i, 'rim' + i, 'rim' + i, 'rim' + i] });
    if (hi) solid(x, uy + U.h + 0.004, z, kw, 0.005, kd);
  }
  // key switch, with its key in it on a bit of wire
  const qx = U.x + 0.0745, qz = 0.0275;
  M.add(cyl(0.0098, 0.0108, 0.006, seg), COL.steel, [qx, uy + U.h + 0.003, qz]);
  M.add(cyl(0.0068, 0.0072, 0.004, seg), COL.gun, [qx, uy + U.h + 0.0075, qz]);
  M.add(cbox(0.0024, 0.010, 0.0062, 0.0008), COL.brass, [qx, uy + U.h + 0.0135, qz, 0, 0.7, 0], { wear: 0.6 });
  M.add(new THREE.TorusGeometry(0.0062, 0.0021, 5, n(16, 8)).scale(1, 1, 0.7), COL.brass, [qx, uy + U.h + 0.0245, qz, 0, 0.7 + Math.PI / 2, 0]);
  // arming switch: red cover, thrown open, with the lever under it
  const ax = U.x + 0.0350, az = 0.0255;
  A.add(cbox(0.0235, 0.004, 0.044, 0.0015), COL.black, [ax, uy + U.h + 0.002, az]);
  M.add(cyl(0.0058, 0.0064, 0.005, seg), COL.steel, [ax, uy + U.h + 0.006, az + 0.006]);
  M.add(cyl(0.0033, 0.0021, 0.018, n(10, 6)), COL.steel, [ax, uy + U.h + 0.0155, az + 0.0025, -0.42]);
  for (const s of [-1, 1]) A.add(cbox(0.0024, 0.013, 0.036, 0.001), COL.red, [ax + s * 0.0098, uy + U.h + 0.0245, az - 0.0205, 1.22], { wear: 0.8 });
  A.add(cbox(0.0220, 0.0026, 0.037, 0.0011), COL.red, [ax, uy + U.h + 0.0262, az - 0.0265, 1.22], { wear: 0.8 });
  // three small status lights, one lit
  if (hi) for (let i = 0; i < 3; i++) A.add(cyl(0.0021, 0.0024, 0.0022, 8), ['#5a1a12', '#5a3a10', '#49d06a'][i], [U.x + 0.0265, uy + U.h + 0.0014, -0.0502 + i * 0.0104]);
  // warning light: a red dome in a steel cage
  M.add(cyl(0.0170, 0.0185, 0.0050, seg + 4), COL.gun, [LAMP[0], LAMP[1] + 0.0025, LAMP[2]], { wear: 0.4 });
  A.add(dome(0.0125, hi), '#8a1410', [LAMP[0], LAMP[1] + 0.005, LAMP[2]]);
  if (hi) { for (let i = 0; i < 2; i++) M.add(arch(0.0160, 0.0205, 0.0013), COL.steel, [LAMP[0], LAMP[1] + 0.004, LAMP[2], 0, Math.PI / 4 + i * Math.PI / 2, 0]); M.add(new THREE.TorusGeometry(0.0158, 0.0011, 6, 20).rotateX(Math.PI / 2), COL.steel, [LAMP[0], LAMP[1] + 0.0135, LAMP[2]]); }
  // stub aerial, folded down along the back
  A.add(cyl(0.0048, 0.0055, 0.016, n(10, 6)), COL.black, [U.x - 0.082, uy + 0.022, -U.d / 2 - 0.0065, Math.PI / 2]);
  A.add(tube([V(U.x - 0.082, uy + 0.022, -U.d / 2 - 0.013), V(U.x - 0.076, uy + 0.026, -U.d / 2 - 0.0165), V(U.x - 0.04, uy + 0.0275, -U.d / 2 - 0.0165), V(U.x + 0.062, uy + 0.0275, -U.d / 2 - 0.0165)], 0.0038, n(12, 4), n(8, 5)), COL.rubber);
  M.add(cyl(0.0043, 0.0043, 0.004, n(10, 6)), COL.steel, [U.x + 0.063, uy + 0.0275, -U.d / 2 - 0.0165, 0, 0, Math.PI / 2]);
  // battery pack on the left-hand block: two cells in a clip
  const bx = -0.1405, by = TOP + 0.002;
  A.add(cbox(0.056, 0.007, 0.112, 0.0025), COL.black, [bx, by + 0.0035, 0], { wear: 0.8 });
  solid(bx, by + 0.012, 0, 0.052, 0.022, 0.108);
  for (const s of [-1, 1]) {
    A.add(cyl(0.0118, 0.0118, 0.086, n(16, 8), true).rotateX(Math.PI / 2), '#ffffff', [bx + s * 0.0128, by + 0.0165, 0, 0, 0, s * 0.5], { rect: 'cell' });
    for (const e of [-1, 1]) { M.add(cyl(0.0118, 0.0118, 0.0012, n(16, 8)), COL.steel, [bx + s * 0.0128, by + 0.0165, e * 0.0432, Math.PI / 2]); M.add(cyl(0.004, 0.004, 0.0040, 8), COL.brass, [bx + s * 0.0128, by + 0.0165, e * 0.0450, Math.PI / 2]); }
  }
  for (const e of [-1, 1]) A.add(cbox(0.054, 0.0245, 0.0052, 0.002), COL.black, [bx, by + 0.0125, e * 0.0505], { wear: 0.8 });
  A.add(rbox(0.0545, 0.0032, 0.012, 0.0014, [3, 1, 1], 1), COL.dark, [bx, by + 0.0292, 0.012], { wear: 0.6 });
  // terminals on the unit's left side, and a detonator pushed into the block beside it
  const tx = U.x - U.w / 2 - 0.006, term = [];
  A.add(cbox(0.013, 0.014, 0.086, 0.0015), COL.bone, [tx, uy + 0.014, 0.002], { wear: 0.3 });
  for (let i = 0; i < 5; i++) { const z = -0.032 + i * 0.017; M.add(cyl(0.0034, 0.0034, 0.003, n(8, 5)), COL.brass, [tx, uy + 0.0222, z]); term.push(V(tx - 0.005, uy + 0.016, z)); }
  const cap = (x, y, z, rx = 0) => { const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, 0)), up = V(0, 1, 0).applyQuaternion(q), at = k => V(x, y, z).addScaledVector(up, k); let p = at(0.002); A.add(cyl(0.0088, 0.0098, 0.006, n(12, 6)), COL.black, [p.x, p.y, p.z, rx]); p = at(0.012); M.add(cyl(0.0050, 0.0050, 0.018, n(12, 6)), COL.steel, [p.x, p.y, p.z, rx], { wear: 0.5 }); p = at(0.023); A.add(cyl(0.0036, 0.0050, 0.006, n(10, 6)), COL.wireR, [p.x, p.y, p.z, rx]); return at(0.026); };
  const ws = n(6, 4), wire = (c, pts) => { let l = 0; for (let i = 1; i < pts.length; i++) l += pts[i].distanceTo(pts[i - 1]); A.add(tube(pts, 0.0021, Math.max(4, Math.round(l / n(0.0068, 0.02))), ws), c); };
  const c1 = cap(-0.0875, TOP, 0.050), c2 = cap(-0.0720, TOP, -0.052);
  // (wires leave the terminals sideways, sag, and come into the detonators from above)
  wire(COL.wireR, [term[4], V(term[4].x - 0.008, term[4].y + 0.004, term[4].z + 0.002), V(-0.070, TOP + 0.043, 0.047), V(c1.x + 0.002, c1.y + 0.011, c1.z), c1]);
  wire(COL.wireB, [term[0], V(term[0].x - 0.007, term[0].y + 0.005, term[0].z - 0.002), V(-0.058, TOP + 0.045, -0.045), V(c2.x + 0.003, c2.y + 0.009, c2.z), c2]);
  // power leads from the battery
  wire(COL.wireW, [V(bx + 0.0128, by + 0.0165, 0.046), V(bx + 0.024, by + 0.022, 0.044), V(-0.103, by + 0.010, 0.026), V(-0.080, by + 0.0075, 0.012), V(-0.060, by + 0.013, 0.006), term[2]]);
  wire('#1d1e21', [V(bx + 0.0128, by + 0.0165, -0.046), V(bx + 0.025, by + 0.022, -0.043), V(-0.104, by + 0.010, -0.022), V(-0.082, by + 0.0075, -0.012), V(-0.060, by + 0.012, -0.012), term[1]]);
  // two more wires round the front to the far blocks
  const f = 0.1205, c3 = cap(0.0455, 0.066, f, Math.PI / 2), c4 = cap(0.1365, 0.062, f, Math.PI / 2);
  wire(COL.wireY, [term[3], V(term[3].x - 0.010, term[3].y + 0.002, term[3].z + 0.012), V(-0.048, TOP + 0.012, 0.068), V(-0.040, TOP + 0.0095, 0.094), V(-0.018, TOP + 0.007, 0.119), V(0.004, 0.098, 0.137), V(0.024, 0.082, c3.z + 0.012), V(0.040, 0.0695, c3.z + 0.015), V(0.0455, 0.0662, c3.z + 0.007), c3]);
  wire(COL.wireR, [V(0.0468, 0.0646, c3.z - 0.002), V(0.0480, 0.0630, c3.z + 0.007), V(0.055, 0.053, c3.z + 0.012), V(0.074, 0.039, c3.z + 0.006), V(0.100, 0.036, c4.z + 0.006), V(0.123, 0.047, c4.z + 0.014), V(0.1355, 0.0600, c4.z + 0.010), c4]);
  // stickers and a maker's plate
  if (hi) {
    A.add(cbox(0.062, 0.0355, 0.004, 0.0008), '#ffffff', [-0.136, 0.064, 0.1246], { rect: ['amber', 'amber', 'amber', 'amber', 'sticker', 'amber'] });
    M.add(cbox(0.050, 0.0016, 0.0215, 0.0006), COL.steel, [0.137, 0.064, -0.1206, Math.PI / 2]);
    A.add(new THREE.PlaneGeometry(0.0485, 0.0205), '#ffffff', [0.137, 0.064, -0.1218, 0, Math.PI, 0], { rect: 'plate' });
  }
  A.shade(boxes, n(26, 14)); M.shade(boxes, n(20, 12));
  return [A, M];
}
const dome = (r, hi) => new THREE.SphereGeometry(r, hi ? 18 : 9, hi ? 9 : 5, 0, Math.PI * 2, 0, Math.PI / 2);
// a bar bent over the light, from one side of its ring to the other
const arch = (r, h, t) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(-r, 0, 0), V(-r, h * 0.55, 0), V(-r * 0.6, h * 0.93, 0), V(0, h, 0), V(r * 0.6, h * 0.93, 0), V(r, h * 0.55, 0), V(r, 0, 0)]), 16, t, 6);

// ---------- what the game asks for ----------
const made = new Map();
function parts(hi) {
  if (made.has(hi)) return made.get(hi);
  const { map, bump } = atlas(hi), [A, M] = build(hi), S = hi ? THREE.MeshStandardMaterial : THREE.MeshLambertMaterial;
  const P = {
    paint: A.mesh(new S(hi ? { map, bumpMap: bump, bumpScale: 1.1, vertexColors: true, roughness: 0.74, metalness: 0.02 } : { map, vertexColors: true })),
    metal: M.mesh(new S(hi ? { vertexColors: true, roughness: 0.36, metalness: 0.78 } : { vertexColors: true })),
    idle: new THREE.MeshBasicMaterial({ map: screenPicture(false) }), armed: new THREE.MeshBasicMaterial({ map: screenPicture(true) }), wait: new THREE.MeshBasicMaterial({ map: screenPicture(false, true) }),
    lamp: new THREE.MeshBasicMaterial({ color: '#ff5038' }), halo: new THREE.SpriteMaterial({ map: haloPicture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }),
    glass: flat(SCREEN[3], SCREEN[4]), dome: dome(0.0131, hi),
  };
  made.set(hi, P);
  return P;
}
export function bombBody(hi = true) {
  const P = parts(hi), g = new THREE.Group(), scr = new THREE.Mesh(P.glass, P.idle);
  scr.position.set(SCREEN[0], SCREEN[1], SCREEN[2]);
  g.add(P.paint.clone(), P.metal.clone(), scr);
  g.userData.setPlanted = on => { scr.material = on ? P.wait : P.idle; };
  return g;
}
export function makeBombModel({ hi = true } = {}) {
  const P = parts(hi), g = bombBody(hi), light = new THREE.Group();
  const scr = new THREE.Mesh(P.glass, P.armed), lamp = new THREE.Mesh(P.dome, P.lamp), halo = new THREE.Sprite(P.halo);
  scr.position.set(SCREEN[0], SCREEN[1] + 0.0006, SCREEN[2]); lamp.position.set(LAMP[0], LAMP[1] + 0.005, LAMP[2]); halo.position.set(LAMP[0], LAMP[1] + 0.013, LAMP[2]); halo.scale.setScalar(0.22);
  light.add(scr, lamp, halo); g.add(light);
  g.userData.light = light;
  return g;
}
