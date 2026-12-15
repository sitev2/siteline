// The Skins screen: the case shop, opening a case (the reel), and the inventory where skins go on their guns.
// Money = the account's balance, earned only by playing (25 cents to $1.00 a reported match) — never bought, never
// cashed out. Every buy, every roll and every equip is done by the database (supabase.sql: skins_mine, buy_case,
// open_case, equip_skin, unequip_skin): this page only asks and shows the answer. The reel is a picture of a result
// the database has ALREADY decided; skipping it changes nothing.
// Room for later (not built): trading (a skin is its own row, skin_items, that can change owner) and other ways to
// spend the balance.
import * as THREE from 'three';
import * as acct from './accounts.js';
import { WEAPONS } from './weapons.js';
import { makeGunModel, skinGun } from './models.js';
import { skyEnv } from './envmap.js';
import { RARITIES, RARITY, SKINS, CASES, SKIN_GUNS, caseOdds, fakeRoll, skinLook, setMyLoadout, setSkinTicket, setLoadoutFetcher } from './skins.js';
import { fillIcons } from './icons.js';
import { playCase, initAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => '$' + ((c | 0) / 100).toFixed(2);
const gunName = (g) => (WEAPONS[g] && WEAPONS[g].name) || g;
const rarName = (r) => (RARITY[r] && RARITY[r].name) || r;

let hooks = { toast: () => {} };
let inv = null;            // { balance, cases: { id: n }, items: [{ id, skin, seed, at }], loadout: { gun: item id } } — the database's answer
let tab = 'cases', gunFilter = 'all', busy = false, openCaseId = null, reelCase = null;

// ---------- gun pictures (rendered once per skin, off screen) ----------
let R = null, scene = null, cam = null;
const pics = new Map();
function picOf(gun, skinId) {
  const key = gun + '|' + (skinId || '');
  if (pics.has(key)) return pics.get(key);
  let url = '';
  try {
    if (!R) {
      R = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      R.setPixelRatio(1);
      R.setSize(320, 180, false);
      scene = new THREE.Scene();
      scene.environment = skyEnv(R);
      scene.add(new THREE.HemisphereLight('#dfe8ff', '#3a3430', 1.1));
      const key = new THREE.DirectionalLight('#fff4e0', 2.2); key.position.set(3, 4, 2); scene.add(key);
      const rim = new THREE.DirectionalLight('#9fc4ff', 1.2); rim.position.set(-2, 1, -3); scene.add(rim);
      cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 20);
    }
    const g = makeGunModel(gun);
    if (skinId) skinGun(g, skinLook(skinId));
    // the gun's right side, barrel to the right, tipped a little towards us
    const holder = new THREE.Group();
    holder.add(g);
    holder.rotation.set(0.12, 0, 0.05);
    scene.add(holder);
    holder.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(g), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    const half = Math.max(size.z / 2 / (320 / 180), size.y / 2) * 1.12;
    cam.left = -half * 320 / 180; cam.right = half * 320 / 180; cam.top = half; cam.bottom = -half;
    cam.position.set(c.x + 5, c.y, c.z); cam.lookAt(c); cam.updateProjectionMatrix();
    R.render(scene, cam);
    url = R.domElement.toDataURL('image/png');
    scene.remove(holder);
    g.traverse(o => { if (o.isMesh && o.userData.skinMat) o.userData.skinMat.dispose(); });
  } catch (e) { url = ''; }
  pics.set(key, url);
  return url;
}
const picHTML = (gun, skinId) => { const u = picOf(gun, skinId); return u ? `<img src="${u}" alt="" draggable="false">` : '<i data-icon="star"></i>'; };

// a case's picture: a crate in its colour with its name stencilled on (canvas, no files)
function casePic(id) {
  const c = CASES[id];
  const cv = document.createElement('canvas'); cv.width = 320; cv.height = 180;
  const g = cv.getContext('2d');
  const col = c.color;
  g.fillStyle = 'rgba(0,0,0,.25)'; g.beginPath(); g.ellipse(160, 158, 120, 12, 0, 0, Math.PI * 2); g.fill();
  const x = 50, y = 46, w = 220, h = 104;
  const grd = g.createLinearGradient(0, y, 0, y + h); grd.addColorStop(0, col); grd.addColorStop(1, shade(col, -0.2));
  g.fillStyle = grd; g.fillRect(x, y, w, h);
  g.fillStyle = shade(col, 0.15); g.fillRect(x, y - 16, w, 20);                         // lid
  g.fillStyle = shade(col, -0.5); g.fillRect(x, y + 2, w, 4);
  g.fillStyle = '#1a1c20'; for (const bx of [x + 14, x + w - 34]) g.fillRect(bx, y - 16, 20, h + 16);   // straps
  g.fillStyle = '#c8ccd2'; g.fillRect(150, y - 4, 20, 16); g.fillStyle = '#2a2c30'; g.fillRect(157, y + 2, 6, 6);  // latch
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '700 22px "Chakra Petch", system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText(c.name.replace(' Case', '').toUpperCase(), 160, y + 64);
  return cv.toDataURL('image/png');
}
function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16), ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k));
  return '#' + ch.map(v => v.toString(16).padStart(2, '0')).join('');
}
const casePics = {};
const casePicURL = (id) => casePics[id] || (casePics[id] = casePic(id));

// ---------- the database ----------
function loadoutSkins(l) {
  const out = {};
  if (!inv) return out;
  for (const [gun, itemId] of Object.entries(l || {})) {
    const it = inv.items.find(i => i.id === itemId);
    if (it && SKINS[it.skin] && SKINS[it.skin].gun === gun) out[gun] = it.skin;
  }
  return out;
}
// Called on start-up and whenever the account changes: what this player owns and has equipped.
export async function syncSkins() {
  if (!acct.loggedIn()) { inv = null; setMyLoadout({}); setSkinTicket(null); render(); return; }
  try {
    const r = await acct.skinsMine();
    inv = { balance: r.balance | 0, cases: r.cases || {}, items: r.items || [], loadout: r.loadout || {} };
    setSkinTicket(r.ticket);
    setMyLoadout(loadoutSkins(inv.loadout));
    msg('');
  } catch (e) {
    inv = null; setMyLoadout({}); setSkinTicket(null);
    msg(/could not find the function|schema cache|skins aren/i.test(e.raw || e.message) ? 'Skins aren\'t set up in the database yet: the owner needs to run supabase.sql again (see SUPABASE.md).' : e.message);
  }
  render();
}
function msg(t) { const el = $('shop-msg'); if (el) el.textContent = t || ''; }

export function initShop(h = {}) {
  hooks = { ...hooks, ...h };
  setLoadoutFetcher((tickets) => acct.skinLoadouts(tickets));
  for (const b of document.querySelectorAll('#shop-tabs .ui-seg-btn')) b.addEventListener('click', () => { tab = b.dataset.tab; render(); });
  $('shop-cases').addEventListener('click', onCasesClick);
  $('shop-inv').addEventListener('click', onInvClick);
  $('co-skip').addEventListener('click', () => { if (reel) reel.skip = true; });
  $('co-done').addEventListener('click', closeOpening);
  $('co-again').addEventListener('click', () => { const id = reelCase; closeOpening(); if (id) openOne(id); });
  $('co-equip').addEventListener('click', () => { if (lastWon) equip(lastWon.skin).then(() => showResultButtons()); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && openingShown()) { e.stopImmediatePropagation(); e.preventDefault(); closeOpening(); } }, true);
  // (only when who is logged in changes: the account also changes after every buy, which would ask again and again)
  let who = null;
  acct.onAccountChange((p) => { const id = acct.loggedIn() && p ? p.id : null; if (id !== who) { who = id; syncSkins(); } else { if (inv && p && typeof p.balance_cents === 'number') inv.balance = p.balance_cents; render(); } });
  who = acct.loggedIn() && acct.currentProfile() ? acct.currentProfile().id : null;
  syncSkins();
}

export function openShop(which) {
  if (which) tab = which;
  render();
  syncSkins();
}

// ---------- drawing the screen ----------
function render() {
  if (!$('shop')) return;
  const logged = acct.loggedIn();
  const bal = inv ? inv.balance : (acct.currentProfile() ? acct.currentProfile().balance_cents | 0 : 0);
  $('shop-balance').textContent = logged ? money(bal) : '—';
  for (const b of document.querySelectorAll('#shop-tabs .ui-seg-btn')) b.classList.toggle('selected', b.dataset.tab === tab);
  $('shop-cases').classList.toggle('hidden', tab !== 'cases');
  $('shop-inv').classList.toggle('hidden', tab !== 'inv');
  $('shop-login').classList.toggle('hidden', logged);
  if (tab === 'cases') renderCases(logged, bal); else renderInv(logged);
  fillIcons($('shop'));
}

function renderCases(logged, bal) {
  const out = [];
  for (const [id, c] of Object.entries(CASES)) {
    const have = (inv && inv.cases[id]) | 0;
    const can = logged && inv && !busy;
    const afford = bal >= c.price;
    out.push(`<div class="ui-card shop-case" data-case="${id}" style="--case:${c.color}">
      <div class="shop-case-pic"><img src="${casePicURL(id)}" alt="" draggable="false"></div>
      <div class="ui-row shop-case-head"><b>${esc(c.name)}</b><span class="ui-price">${money(c.price)}</span>${have ? `<span class="ui-badge accent">${have} owned</span>` : ''}</div>
      <div class="ui-row shop-case-btns">
        <button class="primary small" data-act="buy" data-n="1" ${can && afford ? '' : 'disabled'}>Buy</button>
        <button class="secondary small" data-act="buy" data-n="5" ${can && bal >= c.price * 5 ? '' : 'disabled'}>Buy 5 (${money(c.price * 5)})</button>
        ${have ? `<button class="secondary small" data-act="open" ${can ? '' : 'disabled'}>Open (${have})</button>` : ''}
        <button class="ghost small" data-act="odds">${openCaseId === id ? 'Hide contents' : 'Contents'}</button>
      </div>
    </div>`);
  }
  // what's in a case and the odds of each tier, under the cases (the database rolls with the same numbers)
  const odds = openCaseId && CASES[openCaseId]
    ? `<div class="ui-panel shop-odds-panel"><div class="ui-head"><b>${esc(CASES[openCaseId].name)}: what's inside</b></div>${oddsHTML(openCaseId)}</div>` : '';
  $('shop-cases').innerHTML = `<p class="note">Buying a case doesn't open it: it waits in your Inventory until you want to open it (and it will be something you can trade once trading comes).</p>
    <div class="ui-grid shop-case-grid" style="--min: 260px">${out.join('')}</div>${odds}`;
}
function oddsHTML(id) {
  return `<div class="shop-odds">${caseOdds(id).slice().reverse().map(t => `
    <div class="shop-odds-tier"><span class="ui-badge" style="color: var(--ui-r-${t.rarity}); border-color: var(--ui-r-${t.rarity})">${rarName(t.rarity)} · ${(t.chance * 100).toFixed(t.chance < 0.01 ? 1 : 0)}%</span></div>
    <div class="ui-grid" style="--min: 120px">${t.skins.map(s => tileHTML(s)).join('')}</div>`).join('')}</div>`;
}
function tileHTML(skinId, extra = '', tag = 'div', attrs = '') {
  const s = SKINS[skinId];
  return `<${tag} class="ui-item shop-tile" data-rarity="${s.rarity}" ${attrs}><span class="ui-item-pic">${picHTML(s.gun, skinId)}</span><b>${esc(s.name)}</b><small>${esc(gunName(s.gun))} · ${rarName(s.rarity)}</small>${extra}</${tag}>`;
}

function renderInv(logged) {
  if (!logged || !inv) { $('shop-inv').innerHTML = ''; return; }
  const bySkin = new Map();
  for (const it of inv.items) { if (!SKINS[it.skin]) continue; if (!bySkin.has(it.skin)) bySkin.set(it.skin, []); bySkin.get(it.skin).push(it); }
  const on = loadoutSkins(inv.loadout);
  const guns = SKIN_GUNS.filter(g => [...bySkin.keys()].some(s => SKINS[s].gun === g));
  if (gunFilter !== 'all' && !guns.includes(gunFilter)) gunFilter = 'all';
  const list = [...bySkin.keys()].filter(s => gunFilter === 'all' || SKINS[s].gun === gunFilter)
    .sort((a, b) => RARITY[SKINS[b].rarity].rank - RARITY[SKINS[a].rarity].rank || SKIN_GUNS.indexOf(SKINS[a].gun) - SKIN_GUNS.indexOf(SKINS[b].gun) || a.localeCompare(b));
  const owned = Object.keys(CASES).filter(id => (inv.cases[id] | 0) > 0);
  const casesHTML = owned.length ? `<div class="ui-head"><b>Your cases</b></div>
    <div class="ui-grid shop-owned" style="--min: 200px">${owned.map(id => `<div class="ui-card shop-case shop-owned-case" data-case="${id}" style="--case:${CASES[id].color}">
      <div class="shop-case-pic"><img src="${casePicURL(id)}" alt="" draggable="false"></div>
      <div class="ui-row shop-case-head"><b>${esc(CASES[id].name)}</b><span class="ui-badge accent">×${inv.cases[id]}</span></div>
      <div class="ui-row shop-case-btns"><button class="primary small" data-act="open" ${busy ? 'disabled' : ''}>Open</button></div></div>`).join('')}</div>
    <div class="ui-head"><b>Your skins</b></div>` : '';
  const loadout = SKIN_GUNS.filter(g => on[g]).map(g => `<span class="ui-chip">${esc(gunName(g))}: <b>${esc(SKINS[on[g]].name)}</b></span>`).join('');
  $('shop-inv').innerHTML = casesHTML + (!bySkin.size
    ? `<div class="ui-card ui-empty"><i data-icon="star"></i><span>No skins yet. ${owned.length ? 'Open one of your cases above.' : 'Buy a case in the Cases tab, then open it here.'}</span></div>`
    : `<p class="note">Tap a skin to put it on its gun. Tap it again to take it off. You see it in your hands, and other players see it too.</p>
      <div class="ui-row shop-loadout">${loadout || '<span class="note">Every gun has its own look.</span>'}</div>
      <div class="ui-row shop-filter">${['all', ...guns].map(g => `<button class="ui-chip ${g === gunFilter ? 'selected' : ''}" data-gun="${g}">${g === 'all' ? 'All' : esc(gunName(g))}</button>`).join('')}</div>
      <div class="ui-grid" style="--min: 140px">${list.map(s => {
        const n = bySkin.get(s).length, eq = on[SKINS[s].gun] === s;
        return tileHTML(s, `<span class="ui-row shop-tile-tags">${eq ? '<span class="ui-badge good">Equipped</span>' : ''}${n > 1 ? `<span class="ui-badge">×${n}</span>` : ''}</span>`, 'button', `data-skin="${s}" ${busy ? 'disabled' : ''}`);
      }).join('')}</div>`);
}

// ---------- actions ----------
function onCasesClick(e) {
  const b = e.target.closest('button[data-act]'), card = e.target.closest('[data-case]');
  if (!b || !card || busy) return;
  const id = card.dataset.case;
  if (b.dataset.act === 'odds') { openCaseId = openCaseId === id ? null : id; render(); return; }
  if (b.dataset.act === 'buy') buy(id, +b.dataset.n || 1);
  if (b.dataset.act === 'open') openOne(id);
}
function onInvClick(e) {
  const o = e.target.closest('[data-case] button[data-act="open"]');
  if (o) { if (!busy) openOne(o.closest('[data-case]').dataset.case); return; }
  const f = e.target.closest('[data-gun]');
  if (f) { gunFilter = f.dataset.gun; render(); return; }
  const t = e.target.closest('[data-skin]');
  if (!t || busy) return;
  const s = t.dataset.skin, on = loadoutSkins(inv.loadout);
  if (on[SKINS[s].gun] === s) unequip(SKINS[s].gun); else equip(s);
}

async function buy(id, count = 1) {
  busy = true; render();
  try {
    const r = await acct.buyCase(id, count);
    inv.balance = r.balance; inv.cases[id] = r.n;
    initAudio(); playCase('buy');
    hooks.toast(`Bought ${count} × ${CASES[id].name} (${money(CASES[id].price * count)}). ${count === 1 ? "It's" : "They're"} in your Inventory: open ${count === 1 ? 'it' : 'them'} whenever you like.`, 4000);
  } catch (e) { hooks.toast(e.message, 4000); }
  busy = false; render();
}

async function equip(skinId) {
  const it = inv && inv.items.find(i => i.skin === skinId);
  if (!it) return;
  busy = true; render();
  try {
    inv.loadout = await acct.equipSkin(it.id) || {};
    setMyLoadout(loadoutSkins(inv.loadout));
    hooks.toast(`${gunName(SKINS[skinId].gun)}: ${SKINS[skinId].name} equipped`);
  } catch (e) { hooks.toast(e.message, 4000); }
  busy = false; render();
}
async function unequip(gun) {
  busy = true; render();
  try {
    inv.loadout = await acct.unequipSkin(gun) || {};
    setMyLoadout(loadoutSkins(inv.loadout));
    hooks.toast(`${gunName(gun)}: back to its own look`);
  } catch (e) { hooks.toast(e.message, 4000); }
  busy = false; render();
}

// ---------- opening a case: the reel ----------
const REEL_N = 52, WIN_AT = 44, REEL_SECS = 5.5;
let reel = null, lastWon = null;
async function openOne(id) {
  if (busy || !inv) return;
  busy = true; render();
  initAudio();
  let r;
  try {
    if (!((inv.cases[id] | 0) > 0)) { busy = false; render(); return; }
    r = await acct.openCase(id, false);    // the database rolls it here (and only opens a case you own)
  } catch (e) { hooks.toast(e.message, 4000); busy = false; render(); return; }
  const item = r.item;
  inv.balance = r.balance; inv.cases[id] = r.n;
  inv.items.unshift({ id: item.id, skin: item.skin, seed: item.seed, at: item.at });
  lastWon = item;
  reelCase = id;
  busy = false;
  render();
  playCase('open');
  showReel(id, item);
}

function showReel(caseId, item) {
  $('co-title').textContent = CASES[caseId].name;
  $('co-result').classList.add('hidden');
  $('co-skip').classList.remove('hidden');
  $('case-open').classList.remove('hidden');
  const strip = $('co-reel');
  const skins = [];
  for (let i = 0; i < REEL_N; i++) skins.push(i === WIN_AT ? item.skin : fakeRoll(caseId));
  strip.innerHTML = skins.map(s => tileHTML(s)).join('');
  strip.style.transform = 'translateX(0px)';
  requestAnimationFrame(() => {
    const tiles = strip.children, win = $('co-window');
    if (!tiles.length) return;
    const step = tiles[1].offsetLeft - tiles[0].offsetLeft, w = tiles[0].offsetWidth;
    const target = tiles[WIN_AT].offsetLeft + w / 2 - win.clientWidth / 2 + (Math.random() - 0.5) * w * 0.7;
    reel = { t0: performance.now(), target, step, lastTile: 0, skip: false, item };
    const frame = (now) => {
      if (!reel || reel.item !== item) return;
      const k = reel.skip ? 1 : Math.min(1, (now - reel.t0) / 1000 / REEL_SECS);
      const ease = 1 - Math.pow(1 - k, 3.2);
      const x = reel.target * ease;
      strip.style.transform = `translateX(${-x}px)`;
      const tile = Math.floor((x + win.clientWidth / 2) / reel.step);
      if (tile !== reel.lastTile && !reel.skip) { reel.lastTile = tile; playCase('tick', 0.6); }
      if (k < 1) requestAnimationFrame(frame); else revealWon(item);
    };
    requestAnimationFrame(frame);
  });
}
function revealWon(item) {
  reel = null;
  const s = SKINS[item.skin];
  playCase('reveal' + (RARITY[item.rarity || s.rarity] ? RARITY[item.rarity || s.rarity].rank : 0));
  $('co-skip').classList.add('hidden');
  $('co-won').innerHTML = tileHTML(item.skin, `<span class="ui-row shop-tile-tags"><span class="ui-badge" style="color: var(--ui-r-${s.rarity}); border-color: var(--ui-r-${s.rarity})">${rarName(s.rarity)}</span></span>`);
  $('co-result').classList.remove('hidden');
  showResultButtons();
}
function showResultButtons() {
  if (!lastWon || !inv) return;
  const s = SKINS[lastWon.skin], on = loadoutSkins(inv.loadout)[s.gun] === lastWon.skin;
  $('co-equip').disabled = on || busy;
  $('co-equip').textContent = on ? `Equipped on the ${gunName(s.gun)}` : `Equip on the ${gunName(s.gun)}`;
  const id = reelCase, have = (inv.cases[id] | 0) > 0;
  $('co-again').classList.toggle('hidden', !have);
  $('co-again').textContent = `Open another (${inv.cases[id] | 0} left)`;
  $('co-balance').textContent = money(inv.balance);
}
function closeOpening() {
  if (reel) { reel.skip = true; return; }
  $('case-open').classList.add('hidden');
  render();
}
export const openingShown = () => !$('case-open').classList.contains('hidden');
export { closeOpening };
