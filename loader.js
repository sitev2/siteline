// The game in parts. The home screen loads only the files it needs (`home` at the top of index.html); everything else
// comes in quietly behind it, and at once when a button needs it (v14.2: before, the menu waited for all ~140 files,
// 12 seconds on a slow phone connection).
//   need('menus')      a promise: that part is here (main.js says what each part is, PARTS)
//   here('menus')      is it here already?
//   loadRest(files)    fetch every other file now, in order, without running it
// Why fetch everything instead of waiting until a mode is picked: an update can be published while someone has the menu
// open, and old and new files must never be mixed (that was once a black screen). It also means a mode starts at once and
// that Practice works without internet once the menu has been open for a moment.
let parts = {};
const coming = new Map(), done = new Set();
const pause = (ms) => new Promise(r => setTimeout(r, ms));

export function setParts(p) { parts = p; }
export const here = (...names) => names.every(n => done.has(n));

function one(name) {
  if (coming.has(name)) return coming.get(name);
  // (a lost connection for a moment: one more try by itself)
  const p = parts[name]().catch(() => pause(1200).then(() => parts[name]())).then(
    () => { done.add(name); },
    (e) => { coming.delete(name); throw e; });
  coming.set(name, p);
  return p;
}
export const need = (...names) => Promise.all(names.map(one));

// A part didn't come. No internet: say so (true = the player can just try again). Internet is fine: some browsers remember
// a file that failed for as long as the page is open, so only opening the page again helps: do that once, from the menu.
export async function afterFailure(store = sessionStorage) {
  let online = false;
  try { online = (await fetch(`${location.pathname}?vcheck=${Date.now()}`, { cache: 'no-store' })).ok; } catch (e) { online = false; }
  if (!online) return true;
  try {
    const last = Number(store.getItem('siteline-reopen')) || 0;
    if (Date.now() - last < 60000) return true;
    store.setItem('siteline-reopen', String(Date.now()));
  } catch (e) { return true; }
  return false;
}

// Fetch the files (their names without .js) a few at a time in this order, so what a tap may need next comes first.
// 'modulepreload' fetches and reads a file without running it, and the page then uses exactly that copy later on.
// Browsers without it (Safari before 17): bring the parts in one by one instead.
// A file (or part) that didn't come is tried again after each of WAITS, so a connection that drops for a moment leaves no
// hole that only shows once somebody is offline.
const WAITS = [1500, 4000, 10000, 30000];
export async function loadRest(files, version, atOnce = 10) {
  const links = document.createElement('link').relList;
  if (!(links && links.supports && links.supports('modulepreload'))) {
    let left = Object.keys(parts);
    for (let i = 0; left.length; i++) {
      const lost = [];
      for (const n of left) { try { await need(n); } catch (e) { lost.push(n); } await pause(50); }
      left = lost;
      if (!left.length || i >= WAITS.length) return;
      await pause(WAITS[i]);
    }
    return;
  }
  let todo = files.slice(), lost = [];
  const lane = async () => {
    for (let f; (f = todo.shift());) {
      await new Promise(next => {
        const l = document.createElement('link');
        l.rel = 'modulepreload'; l.href = `${f}.js${/^(three|cannon)/.test(f) ? '' : `?v=${version}`}`;
        l.setAttribute('fetchpriority', 'low');
        l.onload = next;
        l.onerror = () => { l.remove(); lost.push(f); next(); };
        document.head.appendChild(l);
      });
    }
  };
  for (let i = 0; ; i++) {
    await Promise.all(Array.from({ length: atOnce }, lane));
    if (!lost.length || i >= WAITS.length) return;
    await pause(WAITS[i]);
    todo = lost; lost = [];
  }
}
