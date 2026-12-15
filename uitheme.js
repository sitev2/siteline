// The look of the menus (UI revamp): the new style (ui.css, `html[data-ui="modern"]`) or the original one
// (`data-ui="classic"`: only style.css, exactly as it was), and the new style's theme colour.
// settings.ui = { style: 'modern' | 'classic', theme: one of UI_THEMES' ids or 'custom', custom: '#rrggbb' }
// (main.js keeps it in the player's settings: this device, and the account when logged in).
// applyUi() sets data-ui on <html> and the colour variables (--accent, --accent-rgb, --accent-2, --accent-ink, --glow-2-rgb),
// and remembers them in localStorage 'siteline-ui' so the script at the top of index.html paints the right look at once.

import { fillIcons } from './icons.js';

export const UI_STYLES = [['modern', 'New style'], ['classic', 'Original style']];

// accent = buttons, highlights and the home screen's glow; glow = the second, softer glow in the opposite corner
export const UI_THEMES = [
  { id: 'ember', name: 'Ember', accent: '#f0a040', glow: '#5aa0ff' },
  { id: 'azure', name: 'Azure', accent: '#4ea1ff', glow: '#8a6bff' },
  { id: 'jade', name: 'Jade', accent: '#34d399', glow: '#2fb6d3' },
  { id: 'violet', name: 'Violet', accent: '#a78bfa', glow: '#f472b6' },
  { id: 'crimson', name: 'Crimson', accent: '#f05264', glow: '#f0a040' },
  { id: 'rose', name: 'Rose', accent: '#f472b6', glow: '#a78bfa' },
  { id: 'cyan', name: 'Cyan', accent: '#22d3ee', glow: '#34d399' },
  { id: 'gold', name: 'Gold', accent: '#f5c542', glow: '#f97316' },
  { id: 'silver', name: 'Silver', accent: '#cbd5e1', glow: '#64748b' },
];
export const UI_DEFAULTS = { style: 'modern', theme: 'ember', custom: '#f0a040' };
const CACHE = 'siteline-ui';

const hexOk = (h) => typeof h === 'string' && /^#[0-9a-f]{6}$/i.test(h);
const rgbOf = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const hexOf = (rgb) => '#' + rgb.map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');

// a clean copy of whatever was saved (old or broken values fall back to the defaults)
export function uiCfg(u) {
  const s = { ...UI_DEFAULTS, ...(u && typeof u === 'object' ? u : {}) };
  if (s.style !== 'classic') s.style = 'modern';
  if (!hexOk(s.custom)) s.custom = UI_DEFAULTS.custom;
  if (s.theme !== 'custom' && !UI_THEMES.some(t => t.id === s.theme)) s.theme = UI_DEFAULTS.theme;
  return { style: s.style, theme: s.theme, custom: s.custom.toLowerCase() };
}

// rgb → hsl and back (for a custom colour's second glow and the hover shade)
function toHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}
function fromHsl([h, s, l]) {
  const f = (n) => { const k = (n + h / 30) % 12, a = s * Math.min(l, 1 - l); return 255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return [f(0), f(8), f(4)];
}
const luminance = (rgb) => {
  const [r, g, b] = rgb.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

// the CSS variables for a theme
export function themeVars(u) {
  const c = uiCfg(u);
  const t = c.theme === 'custom' ? null : UI_THEMES.find(x => x.id === c.theme);
  const accent = t ? t.accent : c.custom, rgb = rgbOf(accent), hsl = toHsl(rgb);
  // too dark to read on the dark menus: lift it a little (a custom colour can be anything)
  const lifted = hsl[2] < 0.42 ? fromHsl([hsl[0], hsl[1], 0.42]) : rgb;
  const a = hexOf(lifted), al = toHsl(lifted);
  const glow = t ? rgbOf(t.glow) : fromHsl([(hsl[0] + 140) % 360, Math.min(0.75, Math.max(0.35, hsl[1])), 0.62]);
  return {
    '--accent': a,
    '--accent-rgb': lifted.map(Math.round).join(', '),
    '--accent-2': hexOf(fromHsl([al[0], al[1], Math.min(0.86, al[2] + 0.08)])),
    '--accent-ink': luminance(lifted) > 0.32 ? '#14110c' : '#ffffff',
    '--glow-2-rgb': glow.map(Math.round).join(', '),
  };
}

// put the look on the page (and remember it for the next start)
export function applyUi(u) {
  const c = uiCfg(u), root = document.documentElement;
  root.dataset.ui = c.style;
  const vars = c.style === 'modern' ? themeVars(c) : {};
  // the original style keeps style.css's own orange: no colour variables on <html>
  for (const k of ['--accent', '--accent-rgb', '--accent-2', '--accent-ink', '--glow-2-rgb']) {
    if (vars[k]) root.style.setProperty(k, vars[k]); else root.style.removeProperty(k);
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', c.style === 'modern' ? '#0b0d12' : '#121316');
  try { localStorage.setItem(CACHE, JSON.stringify({ style: c.style, vars })); } catch (e) { /* storage unavailable */ }
  return c;
}

// Settings → Appearance: the style switch, the colour swatches, a custom colour and a small preview.
// get() returns settings.ui, set(ui) saves it (main.js). Returns sync(), to call after the account's settings load.
export function bindAppearance(root, get, set) {
  if (!root) return () => {};
  const styles = root.querySelector('[data-ui-styles]'), sw = root.querySelector('[data-ui-swatches]');
  const custom = root.querySelector('[data-ui-custom]'), note = root.querySelector('[data-ui-note]');
  styles.innerHTML = UI_STYLES.map(([id, name]) => `<button type="button" class="ui-seg-btn" data-style="${id}" role="radio">${name}</button>`).join('');
  sw.innerHTML = UI_THEMES.map(t => `<button type="button" class="ui-swatch" data-theme="${t.id}" role="radio" title="${t.name}" aria-label="${t.name}" style="--sw:${t.accent}"><span>${t.name}</span></button>`).join('')
    + `<button type="button" class="ui-swatch custom" data-theme="custom" role="radio" title="Your own colour" aria-label="Your own colour"><span>Your own</span></button>`;
  const sync = () => {
    const c = uiCfg(get());
    for (const b of styles.children) { const on = b.dataset.style === c.style; b.classList.toggle('selected', on); b.setAttribute('aria-checked', String(on)); }
    for (const b of sw.children) { const on = b.dataset.theme === c.theme; b.classList.toggle('selected', on); b.setAttribute('aria-checked', String(on)); b.disabled = c.style === 'classic'; }
    sw.querySelector('.custom').style.setProperty('--sw', c.custom);
    custom.value = c.custom; custom.disabled = c.style === 'classic';
    root.classList.toggle('ui-classic', c.style === 'classic');
    if (note) note.textContent = c.style === 'classic' ? 'The original style keeps its own orange colours. Switch to the new style to pick a colour.' : 'The colour is used for buttons, highlights and the glow on the home screen.';
  };
  const change = (patch) => { set(applyUi({ ...uiCfg(get()), ...patch })); sync(); };
  styles.addEventListener('click', e => { const b = e.target.closest('[data-style]'); if (b) change({ style: b.dataset.style }); });
  sw.addEventListener('click', e => {
    const b = e.target.closest('[data-theme]');
    if (!b || b.disabled) return;
    if (b.dataset.theme === 'custom' && uiCfg(get()).theme === 'custom') { custom.click(); return; }
    change({ theme: b.dataset.theme });
  });
  custom.addEventListener('input', e => { if (hexOk(e.target.value)) change({ theme: 'custom', custom: e.target.value.toLowerCase() }); });
  root.querySelector('[data-ui-reset]').addEventListener('click', () => change({ ...UI_DEFAULTS }));
  sync();
  return sync;
}

// ?uikit: every shared piece of the style system on one page, to check how they look (developer page, not linked anywhere)
export function showUiKit() {
  const el = document.createElement('section');
  el.className = 'overlay ui-kit';
  const rar = ['common', 'uncommon', 'rare', 'epic', 'legendary', 'mythic'];
  el.innerHTML = `<div class="panel wide">
    <div class="ui-head"><h2>Style kit</h2><button type="button" class="ghost small" data-close>Close</button></div>
    <p class="note">The shared pieces in ui.css. Settings → Appearance switches the style and colour.</p>
    <h3>Buttons</h3>
    <div class="ui-row"><button class="primary">Primary</button><button class="secondary">Secondary</button><button class="ghost">Ghost</button><button class="danger">Danger</button><button class="link">Link</button><button class="primary small">Small</button><button class="primary" disabled>Disabled</button><button class="ui-icon-btn" aria-label="Settings"><i data-icon="list"></i></button></div>
    <h3>Badges and chips</h3>
    <div class="ui-row"><span class="ui-badge">New</span><span class="ui-badge accent">Accent</span><span class="ui-badge good">Online</span><span class="ui-badge warn">Busy</span><span class="ui-badge bad">Offline</span><span class="ui-chip">Chip</span><span class="ui-chip selected">Selected chip</span><span class="ui-price">1,250</span></div>
    <h3>Segmented and tabs</h3>
    <div class="ui-seg"><button class="ui-seg-btn selected">Daily</button><button class="ui-seg-btn">Weekly</button><button class="ui-seg-btn">All time</button></div>
    <h3>Stats</h3>
    <div class="ui-grid" style="--min: 130px"><div class="ui-stat"><small>Kills</small><b>128</b></div><div class="ui-stat"><small>Wins</small><b>42</b></div><div class="ui-stat"><small>Balance</small><b class="ui-money">$1,900</b></div></div>
    <h3>Items (rarity)</h3>
    <div class="ui-grid" style="--min: 140px">${rar.map((r, i) => `<button class="ui-item" data-rarity="${r}"><span class="ui-item-pic"><i data-icon="star"></i></span><b>Item ${i + 1}</b><small>${r[0].toUpperCase() + r.slice(1)}</small><span class="ui-price">${(i + 1) * 250}</span></button>`).join('')}</div>
    <h3>Cards and lists</h3>
    <div class="ui-grid" style="--min: 220px"><button class="ui-card selected"><b>Selected card</b><small>A card you can pick</small></button><button class="ui-card"><b>Card</b><small>Something to choose</small></button><div class="ui-card ui-empty"><i data-icon="search"></i><span>Nothing here yet</span></div></div>
    <ul class="ui-list"><li><span>Row one</span><span class="ui-badge good">Ready</span></li><li><span>Row two</span><button class="secondary small">Action</button></li></ul>
    <h3>Progress and loading</h3>
    <div class="ui-progress"><i style="width: 62%"></i></div>
    <div class="ui-skeleton" style="height: 44px"></div>
  </div>`;
  document.body.appendChild(el);
  fillIcons(el);
  el.querySelector('[data-close]').addEventListener('click', () => el.remove());
  return el;
}
