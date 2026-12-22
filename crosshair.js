// Crosshair drawing and settings. Used by the HUD and by the editor in Settings.

export const DEFAULT_CROSSHAIR = {
  color: '#ffffff', length: 9, thickness: 2, gap: 4, outline: true, dot: false, opacity: 1, dynamic: true,
  recoil: false,     // follow recoil: the crosshair moves to where the next bullet will go while spraying
};

export function crosshairCfg(c) { return { ...DEFAULT_CROSSHAIR, ...(c || {}) }; }

// Screen pixels per CSS pixel: 1 on most monitors, 1.25 / 1.5 / 1.75 on laptops with display scaling, 2–3 on phones
// (and whatever the browser's own zoom makes of it).
export const crosshairScale = () => Math.max(0.25, Math.min(4, window.devicePixelRatio || 1));

// Draw onto a square canvas, centred in it. spread = extra gap in CSS pixels from movement / shooting
// (only used when "dynamic" is on); ox, oy = shift from the centre in CSS pixels (the settings preview
// uses it to show "follow recoil"; in game the HUD moves the whole canvas instead).
// Everything is worked out in whole screen pixels, so the lines are sharp and all four arms equal at any scaling.
export function drawCrosshair(canvas, cfg, spread = 0, ox = 0, oy = 0) {
  const c = crosshairCfg(cfg), dpr = crosshairScale(), px = (v) => Math.round(v * dpr);
  const n = px(canvas.clientWidth || 200);
  // (check BOTH sides: an untouched canvas is 300 x 150, and on a 150 % laptop n is exactly 300 — looking at the width
  //  alone left it 150 high, so the crosshair was stretched, cut in half and far below the middle)
  if (canvas.width !== n || canvas.height !== n) { canvas.width = n; canvas.height = n; }
  const g = canvas.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, n, n);
  const t = Math.max(1, px(c.thickness)), L = Math.max(0, px(c.length)), gap = px(c.gap + (c.dynamic ? spread : 0));
  const x = Math.round(n / 2 + ox * dpr - t / 2), y = Math.round(n / 2 + oy * dpr - t / 2);     // the middle t x t square
  const a = Math.floor(t / 2) - gap, b = Math.ceil(t / 2) + gap;      // where the arms begin, before and after the middle
  const rects = [];
  if (L > 0) {
    rects.push([x, y + a - L, t, L]);       // top
    rects.push([x, y + b, t, L]);           // bottom
    rects.push([x + a - L, y, L, t]);       // left
    rects.push([x + b, y, L, t]);           // right
  }
  if (c.dot) rects.push([x, y, t, t]);
  g.globalAlpha = Math.max(0.05, Math.min(1, c.opacity));
  if (c.outline) {
    const o = Math.max(1, px(1));
    g.fillStyle = 'rgba(0,0,0,0.85)';
    for (const [rx, ry, w, h] of rects) g.fillRect(rx - o, ry - o, w + 2 * o, h + 2 * o);
  }
  g.fillStyle = c.color;
  for (const [rx, ry, w, h] of rects) g.fillRect(rx, ry, w, h);
  g.globalAlpha = 1;
}

// Where the crosshair's canvas (n screen pixels wide) goes on one axis of a screen `size` CSS pixels long, shifted by
// `shift` CSS pixels: its near edge in CSS pixels, always on a whole screen pixel (in between, the lines blur).
export function crosshairEdge(size, n, dpr, shift = 0) { return Math.round((size / 2 + shift) * dpr - n / 2) / dpr; }

// Share codes: "SL-" + base64 of the settings, so friends can copy each other's crosshair
export function crosshairCode(cfg) {
  const c = crosshairCfg(cfg);
  const raw = [c.color.replace('#', ''), c.length, c.thickness, c.gap, c.outline ? 1 : 0, c.dot ? 1 : 0, Math.round(c.opacity * 100), c.dynamic ? 1 : 0, c.recoil ? 1 : 0].join('.');
  return 'SL-' + btoa(raw).replace(/=+$/, '');
}

export function parseCrosshairCode(code) {
  try {
    const s = String(code || '').trim().replace(/^SL-/i, '');
    const [color, length, thickness, gap, outline, dot, opacity, dynamic, recoil] = atob(s).split('.');
    if (!/^[0-9a-f]{6}$/i.test(color)) return null;
    const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Number(v) || 0));
    return {
      color: '#' + color.toLowerCase(), length: num(length, 0, 30), thickness: num(thickness, 1, 8), gap: num(gap, -5, 20),
      outline: outline === '1', dot: dot === '1', opacity: num(opacity, 5, 100) / 100, dynamic: dynamic === '1',
      recoil: recoil === '1',     // older codes don't have it: off
    };
  } catch (e) { return null; }
}
