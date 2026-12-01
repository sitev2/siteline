// Menus with a game controller (owner's request, v5.1). While no game is being played (the menus, the pause menu, the
// results), a controller moves a highlight round the buttons and fields on screen:
//   D-pad / left stick  move between them (the nearest one that way)
//   A / Cross           press it (a checkbox ticks, a text box gets the cursor)
//   B / Circle          back (the screen's Back / Done button, else Esc)
//   D-pad left / right  on a drop-down or a slider: change its value
//   Start / Options     in the pause menu: Play / Resume; in a game (not drones, which use it themselves): the pause menu
// Only buttons that go DOWN while the menus are showing count, so the press that opened a menu doesn't also press in it.

const SEL = 'button, select, input:not([type=hidden]), textarea, a[href], [data-pad], .card[tabindex], [tabindex="0"]';
let cur = null, prev = [], held = { dir: null, next: 0 }, wasActive = false;

function visible(el) {
  if (el.disabled || el.closest('.hidden')) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = getComputedStyle(el);
  return s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity !== 0;
}

// the top layer: the last open overlay (pause, results, pop-ups), else the whole page
function targets() {
  const layers = [...document.querySelectorAll('.overlay, [role=dialog], .popup, .modal')].filter(e => !e.classList.contains('hidden') && visible(e));
  const root = layers.length ? layers[layers.length - 1] : document;
  return [...root.querySelectorAll(SEL)].filter(visible);
}

function setCur(el) {
  if (cur) cur.classList.remove('pad-focus');
  cur = el;
  if (!el) return;
  el.classList.add('pad-focus');
  try { el.focus({ preventScroll: true }); } catch {}
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function move(dx, dy) {
  const list = targets();
  if (!list.length) return;
  if (!cur || !list.includes(cur)) return setCur(list[0]);
  const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bs = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    const along = (x - ax) * dx + (y - ay) * dy, side = Math.abs((x - ax) * dy - (y - ay) * dx);
    if (along <= 2) continue;
    const s = along + side * 2.5;
    if (s < bs) { bs = s; best = el; }
  }
  if (best) setCur(best);
}

// left / right on a drop-down or a slider changes it; true if it did
function adjust(dir) {
  const el = cur;
  if (!el) return false;
  if (el.tagName === 'SELECT') {
    const opts = [...el.options], i = el.selectedIndex;
    let j = i + dir;
    while (opts[j] && opts[j].disabled) j += dir;
    if (!opts[j]) return true;
    el.selectedIndex = j;
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (el.tagName === 'INPUT' && el.type === 'range') {
    if (dir > 0) el.stepUp(); else el.stepDown();
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  return false;
}

function back() {
  const list = targets();
  const b = list.find(e => e.classList.contains('back')) || list.find(e => /^(back|done|cancel|close|←)/i.test((e.textContent || '').trim()));
  if (b) { b.click(); return; }
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
  document.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
}

export function initPadNav({ active, onStart }) {
  const loop = () => {
    requestAnimationFrame(loop);
    const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(p => p && p.connected) : [];
    const p = pads[0];
    const on = active();
    if (!p) { prev = []; return; }
    const btn = p.buttons.map(b => !!(b && b.pressed));
    // a fresh menu: buttons already down don't count
    if (on && !wasActive) prev = btn.slice();
    const down = (i) => btn[i] && !prev[i];
    if (down(9) && onStart) onStart(on);
    wasActive = on;
    if (!on) { prev = btn; if (cur) setCur(null); return; }
    // direction: D-pad or left stick, repeating while held
    const lx = p.axes[0] || 0, ly = p.axes[1] || 0;
    let dir = btn[12] ? 'u' : btn[13] ? 'd' : btn[14] ? 'l' : btn[15] ? 'r' : null;
    if (!dir && Math.max(Math.abs(lx), Math.abs(ly)) > 0.6) dir = Math.abs(lx) > Math.abs(ly) ? (lx > 0 ? 'r' : 'l') : (ly > 0 ? 'd' : 'u');
    const now = performance.now();
    if (dir && (dir !== held.dir || now >= held.next)) {
      held.next = now + (dir !== held.dir ? 380 : 120); held.dir = dir;
      const d = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] }[dir];
      if (!(d[0] && adjust(d[0]))) move(d[0], d[1]);
    } else if (!dir) held.dir = null;
    if (down(0)) {
      if (!cur || !targets().includes(cur)) move(0, 1);
      else if (cur.tagName === 'SELECT') adjust(1);
      else cur.click();
    }
    if (down(1)) back();
    prev = btn;
  };
  requestAnimationFrame(loop);
}
