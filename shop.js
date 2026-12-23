// The Skins screen: the case shop, opening a case (the reel), and the inventory where skins go on their guns.
// Money = the account's balance, earned only by playing (25 cents to $1.00 a reported match) — never bought, never
// cashed out. Every buy, every roll and every equip is done by the database (supabase.sql: skins_mine, buy_case,
// open_case, equip_skin, unequip_skin): this page only asks and shows the answer. The reel is a picture of a result
// the database has ALREADY decided; skipping it changes nothing.
// Trading (friends only) and the Games tab (coin flip, dice, duels: supabase.sql gamble_* / duel_*) are here too; every
// bet is taken, decided and paid by the database.
import * as acct from './accounts.js';
import { WEAPONS } from './weapons.js';
import { RARITIES, RARITY, SKINS, CASES, SKIN_GUNS, caseOdds, fakeRoll, skinLook, setMyLoadout, setSkinTicket, setLoadoutFetcher, TRADE_UP, nextRarity, tradeUpOdds } from './skins.js';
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
// trading: the database's lists, my friends' names, the trade being put together, offers waiting for me
let stock = null;          // today's cases in the shop: { day, cases: [ids], next } (the database picks 3 a day, the same for everyone)
let games = null, gamesAt = 0, gBet = 25, gSide = 'heads', gChance = 50, gLast = null, gTo = '';
let gRoul = 'red', gNum = 7, gTarget = 200, gReels = [4, 4, 4], gSpin = null;   // Roulette pick, its number, Rocket's cash-out (hundredths), the slot reels
const SLOT_ICONS = ['coin', 'bell', 'gem', 'star', 'trophy'];
const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const GAME_NAMES = { coin: 'Coin flip', dice: 'Dice', duel: 'Duel', roulette: 'Roulette', rocket: 'Rocket', slots: 'Slots' };
let trades = null, friends = null, draft = null, waiting = 0, lastDone = null, tradesAt = 0;
let upRar = 'common', upSel = new Set();     // the trade-up: the rarity being traded up and the skins picked (item ids)

// ---------- gun pictures (rendered once per skin, off screen) ----------
// The 3D code they need comes in when the Skins screen is first opened: this file loads with the menus (your skins and
// your trades are asked for from there) and must not bring three.js along. Until it is here: a plain star.
let THREE = null, makeGunModel, skinGun, skyEnv, picsComing = null;
function needPics() {
  if (!picsComing) picsComing = Promise.all([import('three'), import('./models.js'), import('./envmap.js')])
    .then(([t, m, e]) => { ({ makeGunModel, skinGun } = m); skyEnv = e.skyEnv; THREE = t; render(); })
    .catch(() => { picsComing = null; });      // (no internet: asked again the next time the screen opens)
  return picsComing;
}
let R = null, scene = null, cam = null;
const pics = new Map();
function picOf(gun, skinId) {
  if (!THREE) return '';
  const key = gun + '|' + (skinId || '');
  if (pics.has(key)) return pics.get(key);
  let url = '';
  try {
    if (R && R.getContext().isContextLost()) { R.dispose(); R = null; }      // (taken away by the phone meanwhile)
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
  if (url) pics.set(key, url);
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
  if (!acct.loggedIn()) {
    inv = null; games = gLast = null; trades = friends = draft = lastDone = null; waiting = 0; setMyLoadout({}); setSkinTicket(null); render();
    try { setStock(await acct.caseStock()); } catch { /* the database isn't updated yet: no cases shown */ }
    render(); return;
  }
  try {
    const r = await acct.skinsMine();
    setStock(r.stock);
    inv = { balance: r.balance | 0, cases: r.cases || {}, items: r.items || [], loadout: r.loadout || {} };
    setSkinTicket(r.ticket);
    waiting = r.trades | 0;
    setMyLoadout(loadoutSkins(inv.loadout));
    msg('');
  } catch (e) {
    inv = null; setMyLoadout({}); setSkinTicket(null);
    msg(/could not find the function|schema cache|skins aren/i.test(e.raw || e.message) ? 'Skins aren\'t set up in the database yet: the owner needs to run supabase.sql again (see SUPABASE.md).' : e.message);
  }
  render();
}
function setStock(st) {
  if (st && Array.isArray(st.cases)) stock = { day: st.day, cases: st.cases.filter(id => CASES[id]), next: Date.parse(st.next) || 0,
    weekly: (st.weekly || []).filter(w => CASES[w.id]).map(w => ({ id: w.id, left: w.left | 0, next: Date.parse(w.next) || 0 })) };
}
// "3 d 4 h" / "5 h 12 min" / "12 min" until a time
function untilTime(t) {
  const s = Math.max(0, (t || 0) - Date.now()) / 1000;
  return s >= 86400 ? Math.floor(s / 86400) + ' d ' + Math.floor(s % 86400 / 3600) + ' h' : s < 60 ? 'under a minute' : s < 3600 ? Math.ceil(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min';
}
const stockOld = () => !stock || (stock.next && Date.now() > stock.next) || stock.weekly.some(w => w.next && Date.now() > w.next);
function untilNext() {
  const s = Math.max(0, ((stock && stock.next) || 0) - Date.now()) / 1000;
  return s < 60 ? 'under a minute' : s < 3600 ? Math.ceil(s / 60) + ' min' : Math.floor(s / 3600) + ' h ' + Math.floor(s % 3600 / 60) + ' min';
}
function msg(t) { const el = $('shop-msg'); if (el) el.textContent = t || ''; }

export function initShop(h = {}) {
  hooks = { ...hooks, ...h };
  setLoadoutFetcher((tickets) => acct.skinLoadouts(tickets));
  for (const b of document.querySelectorAll('#shop-tabs .ui-seg-btn')) b.addEventListener('click', () => { tab = b.dataset.tab; render(); if (tab === 'trades') loadTrades(); if (tab === 'games') loadGames(); });
  $('shop-games').addEventListener('click', onGamesClick);
  $('shop-games').addEventListener('input', onGamesInput);
  $('shop-cases').addEventListener('click', onCasesClick);
  $('shop-inv').addEventListener('click', onInvClick);
  $('shop-trades').addEventListener('click', onTradesClick);
  $('shop-up').addEventListener('click', onUpClick);
  setInterval(checkTrades, 60000);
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
  needPics();
  render();
  syncSkins();
  if (tab === 'trades') loadTrades();
  if (tab === 'games') loadGames();
}
// the stock changes at midnight (UTC): ask again when it is out of date
setInterval(() => { if (stock && stockOld() && $('shop') && !$('shop').classList.contains('hidden')) syncSkins(); else if (tab === 'cases' && stock) { const el = $('shop-restock'); if (el) el.textContent = untilNext(); } }, 30000);

// ---------- drawing the screen ----------
function render() {
  if (!$('shop')) return;
  const logged = acct.loggedIn();
  const bal = inv ? inv.balance : (acct.currentProfile() ? acct.currentProfile().balance_cents | 0 : 0);
  $('shop-balance').textContent = logged ? money(bal) : '—';
  for (const b of document.querySelectorAll('#shop-tabs .ui-seg-btn')) b.classList.toggle('selected', b.dataset.tab === tab);
  $('shop-cases').classList.toggle('hidden', tab !== 'cases');
  $('shop-inv').classList.toggle('hidden', tab !== 'inv');
  $('shop-trades').classList.toggle('hidden', tab !== 'trades');
  $('shop-up').classList.toggle('hidden', tab !== 'up');
  $('shop-games').classList.toggle('hidden', tab !== 'games');
  const tb = document.querySelector('#shop-tabs [data-tab="trades"]');
  if (tb) tb.innerHTML = `Trades${waiting ? ` <span class="ui-badge accent">${waiting}</span>` : ''}`;
  $('shop-login').classList.toggle('hidden', logged);
  if (tab === 'cases') renderCases(logged, bal); else if (tab === 'up') renderUp(logged); else if (tab === 'trades') renderTrades(logged); else if (tab === 'games') renderGames(logged, bal); else renderInv(logged);
  fillIcons($('shop'));
}

function caseCard(id, logged, bal, w) {
  const c = CASES[id];
  const have = (inv && inv.cases[id]) | 0;
  const can = logged && inv && !busy;
  const afford = bal >= c.price;
  const tags = w ? (w.left > 0 ? `<span class="ui-badge warn">${w.left} left this week</span>` : '<span class="ui-badge bad">Sold out</span>') : '';
  return `<div class="ui-card shop-case ${w ? 'shop-rare' : ''}" data-case="${id}" style="--case:${c.color}">
    <div class="shop-case-pic"><img src="${casePicURL(id)}" alt="" draggable="false"></div>
    <div class="ui-row shop-case-head"><b>${esc(c.name)}</b><span class="ui-price">${money(c.price)}</span>${tags}${have ? `<span class="ui-badge accent">${have} owned</span>` : ''}</div>
    ${w ? `<p class="note shop-rare-note">Rare skins only. ${c.weekly === 1 ? 'Just one' : c.weekly} for the whole game each week: the first player to buy it gets it. ${w.left > 0 ? 'The week ends' : 'A new one comes'} in <b>${untilTime(w.next)}</b>.</p>` : ''}
    <div class="ui-row shop-case-btns">
      ${!w || w.left > 0 ? `<button class="primary small" data-act="buy" data-n="1" ${can && afford ? '' : 'disabled'}>Buy</button>` : ''}
      ${w ? '' : `<button class="secondary small" data-act="buy" data-n="5" ${can && bal >= c.price * 5 ? '' : 'disabled'}>Buy 5 (${money(c.price * 5)})</button>`}
      ${have ? `<button class="secondary small" data-act="open" ${can ? '' : 'disabled'}>Open (${have})</button>` : ''}
      <button class="ghost small" data-act="odds">${openCaseId === id ? 'Hide contents' : 'Contents'}</button>
    </div>
  </div>`;
}
function renderCases(logged, bal) {
  const out = (stock ? stock.cases : []).map(id => caseCard(id, logged, bal, null));
  const rare = stock && stock.weekly.length ? `<div class="ui-head shop-stock"><b>This week's rare case</b><span class="note">New every Monday (UTC)</span></div>
    <div class="ui-grid shop-case-grid" style="--min: 260px">${stock.weekly.map(w => caseCard(w.id, logged, bal, w)).join('')}</div>` : '';
  // what's in a case and the odds of each tier, under the cases (the database rolls with the same numbers)
  const odds = openCaseId && CASES[openCaseId]
    ? `<div class="ui-panel shop-odds-panel"><div class="ui-head"><b>${esc(CASES[openCaseId].name)}: what's inside</b></div>${oddsHTML(openCaseId)}</div>` : '';
  const head = stock ? `<div class="ui-head shop-stock"><b>Today's cases</b><span class="note">3 cases a day, the same for everyone. New cases in <b id="shop-restock">${untilNext()}</b></span></div>` : '';
  $('shop-cases').innerHTML = rare + head + `<p class="note">Buying a case doesn't open it: it waits in your Inventory until you want to open it (or you can trade it with a friend under Trades). Cases you bought on other days stay yours.</p>
    ${stock ? `<div class="ui-grid shop-case-grid" style="--min: 260px">${out.join('')}</div>` : '<div class="ui-skeleton" style="height: 120px"></div>'}${odds}`;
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
    if (CASES[id].weekly) syncSkins();   // the weekly stock changed for everyone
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

function showReel(caseId, item, title = null, filler = null) {
  $('co-title').textContent = title || CASES[caseId].name;
  $('co-result').classList.add('hidden');
  $('co-skip').classList.remove('hidden');
  $('case-open').classList.remove('hidden');
  const strip = $('co-reel');
  const skins = [];
  for (let i = 0; i < REEL_N; i++) skins.push(i === WIN_AT ? item.skin : filler ? filler() : fakeRoll(caseId));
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

// ---------- trade-ups: 10 skins of one rarity → 1 of the next (the database rolls it: supabase.sql trade_up) ----------
function renderUp(logged) {
  const el = $('shop-up');
  if (!logged || !inv) { el.innerHTML = '<p class="ui-empty">Log in to trade skins up.</p>'; return; }
  const on = new Set(Object.values(inv.loadout || {}));
  const items = inv.items.filter(it => SKINS[it.skin]);
  for (const id of [...upSel]) { const it = items.find(i => i.id === id); if (!it || SKINS[it.skin].rarity !== upRar) upSel.delete(id); }
  const count = (r) => items.filter(it => SKINS[it.skin].rarity === r).length;
  const tiers = RARITIES.slice(0, -1).map(r => r.id);
  const list = items.filter(it => SKINS[it.skin].rarity === upRar)
    .sort((a, b) => SKIN_GUNS.indexOf(SKINS[a.skin].gun) - SKIN_GUNS.indexOf(SKINS[b.skin].gun) || a.skin.localeCompare(b.skin) || a.id - b.id);
  const nxt = nextRarity(upRar), n = upSel.size;
  const picked = items.filter(it => upSel.has(it.id)).map(it => it.skin);
  const odds = n ? tradeUpOdds(picked) : [];
  const eqPicked = items.some(it => upSel.has(it.id) && on.has(it.id));
  el.innerHTML = `<p class="note">Trade ${TRADE_UP} skins of the same rarity for 1 skin of the next rarity up (Common → Uncommon → Rare → Epic → Legendary → Mythic). The ${TRADE_UP} skins are gone afterwards. The new skin comes from the cases your skins came from.</p>
    <div class="ui-row shop-filter">${tiers.map(r => `<button class="ui-chip ${r === upRar ? 'selected' : ''}" data-rar="${r}" style="color: var(--ui-r-${r})">${rarName(r)} (${count(r)})</button>`).join('')}</div>
    <div class="ui-panel shop-up-panel">
      <div class="ui-head"><b>${n} of ${TRADE_UP} picked</b><span class="note">${rarName(upRar)} → <b style="color: var(--ui-r-${nxt})">${rarName(nxt)}</b></span></div>
      <div class="ui-progress"><i style="width: ${n / TRADE_UP * 100}%"></i></div>
      <div class="ui-row shop-up-btns">
        <button class="secondary small" data-act="fill" ${busy || list.length < TRADE_UP ? 'disabled' : ''}>Pick ${TRADE_UP} for me</button>
        <button class="ghost small" data-act="clear" ${busy || !n ? 'disabled' : ''}>Clear</button>
        <button class="primary" data-act="up" ${busy || n !== TRADE_UP ? 'disabled' : ''}>Trade up</button>
      </div>
      ${eqPicked ? '<p class="note">Some of these are on your guns: trading them up takes them off.</p>' : ''}
      ${odds.length ? `<p class="note">You could get:</p><div class="ui-grid" style="--min: 120px">${odds.map(o => tileHTML(o.skin, `<span class="ui-row shop-tile-tags"><span class="ui-badge">${(o.chance * 100).toFixed(o.chance < 0.1 ? 1 : 0)}%</span></span>`)).join('')}</div>` : ''}
    </div>
    ${list.length < TRADE_UP ? `<p class="note">You have ${list.length} ${rarName(upRar).toLowerCase()} skin${list.length === 1 ? '' : 's'}: you need ${TRADE_UP} to trade up.</p>` : ''}
    ${list.length ? `<p class="note">Tap skins to pick them (tap again to put one back).</p><div class="ui-grid" style="--min: 130px">${list.map(it => tileHTML(it.skin,
      `<span class="ui-row shop-tile-tags">${upSel.has(it.id) ? '<span class="ui-badge accent">Picked</span>' : ''}${on.has(it.id) ? '<span class="ui-badge good">Equipped</span>' : ''}</span>`,
      'button', `data-item="${it.id}" aria-pressed="${upSel.has(it.id)}" ${busy ? 'disabled' : ''}`)).join('')}</div>` : ''}`;
}
function onUpClick(e) {
  if (busy || !inv) return;
  const r = e.target.closest('[data-rar]');
  if (r) { upRar = r.dataset.rar; upSel.clear(); render(); return; }
  const t = e.target.closest('[data-item]');
  if (t) { const id = +t.dataset.item; if (upSel.has(id)) upSel.delete(id); else if (upSel.size < TRADE_UP) upSel.add(id); render(); return; }
  const b = e.target.closest('button[data-act]');
  if (!b) return;
  if (b.dataset.act === 'clear') { upSel.clear(); render(); }
  if (b.dataset.act === 'fill') {
    // skins not on a gun first, and the ones you have most copies of
    const on = new Set(Object.values(inv.loadout || {}));
    const copies = new Map();
    for (const it of inv.items) copies.set(it.skin, (copies.get(it.skin) || 0) + 1);
    const pool = inv.items.filter(it => SKINS[it.skin] && SKINS[it.skin].rarity === upRar && !upSel.has(it.id))
      .sort((a, b) => (on.has(a.id) - on.has(b.id)) || (copies.get(b.skin) - copies.get(a.skin)) || a.id - b.id);
    for (const it of pool) { if (upSel.size >= TRADE_UP) break; upSel.add(it.id); }
    render();
  }
  if (b.dataset.act === 'up') doTradeUp();
}
async function doTradeUp() {
  if (upSel.size !== TRADE_UP || busy) return;
  const ids = [...upSel], picked = inv.items.filter(it => upSel.has(it.id)).map(it => it.skin);
  const pool = tradeUpOdds(picked);
  busy = true; render();
  initAudio();
  let r;
  try { r = await acct.tradeUp(ids); } catch (e) { hooks.toast(e.message, 4000); busy = false; render(); return; }
  const used = new Set((r.used || ids).map(Number));
  inv.items = inv.items.filter(it => !used.has(it.id));
  inv.items.unshift({ id: r.item.id, skin: r.item.skin, seed: r.item.seed, at: r.item.at });
  if (r.loadout) { inv.loadout = r.loadout; setMyLoadout(loadoutSkins(inv.loadout)); }
  upSel.clear();
  lastWon = r.item; reelCase = null;
  busy = false; render();
  playCase('open');
  // the reel shows what this trade-up could have given, landing on what the database rolled
  const pick = () => { let x = Math.random(); for (const o of pool) { x -= o.chance; if (x <= 0) return o.skin; } return pool.length ? pool[0].skin : r.item.skin; };
  showReel(null, r.item, 'Trade up', pick);
}

// ---------- trading with friends (skins and unopened cases; never balance) ----------
const STATUS = { done: 'Done', declined: 'Declined', cancelled: 'Cancelled', failed: 'Didn\'t go through', expired: 'Ran out' };
const MAX_SIDE = 20;
const shopVisible = () => $('shop') && !$('shop').classList.contains('hidden');
const myName = () => ((acct.currentProfile() || {}).username || '').toLowerCase();
const sumCases = (c) => Object.values(c || {}).reduce((a, n) => a + (n | 0), 0);
function when(at) {
  const d = new Date(at); if (isNaN(d)) return '';
  const s = (Date.now() - d) / 1000;
  return s < 90 ? 'just now' : s < 5400 ? Math.round(s / 60) + ' min ago' : s < 129600 ? Math.round(s / 3600) + ' h ago' : Math.round(s / 86400) + ' days ago';
}
const byRarity = (a, b) => RARITY[SKINS[b.skin].rarity].rank - RARITY[SKINS[a.skin].rarity].rank || a.skin.localeCompare(b.skin) || a.id - b.id;

// once a minute while logged in: tell the player about new offers, and pick up trades that went through
async function checkTrades() {
  if (!acct.loggedIn() || document.visibilityState !== 'visible' || !inv) return;
  let r; try { r = await acct.tradeWaiting(); } catch { return; }
  const w = r.waiting | 0, last = r.last | 0;
  if (w > waiting) hooks.toast(`[[cart]] You have ${w === 1 ? 'a trade offer' : w + ' trade offers'} waiting (Skins → Trades)`);
  waiting = w;
  if (lastDone !== null && last !== lastDone) { syncSkins(); if (tab === 'trades' && shopVisible()) loadTrades(); }
  lastDone = last;
  render();
}
async function loadTrades() {
  if (!acct.loggedIn()) return;
  try {
    const [t, f] = await Promise.all([acct.tradeList(), acct.friendList().catch(() => null)]);
    trades = t; tradesAt = Date.now();
    waiting = (t.incoming || []).length;
    if (f) friends = f.filter(x => x.state === 'friend').map(x => x.username);
    msg('');
  } catch (e) { msg(/could not find the function|schema cache/i.test(e.raw || e.message) ? 'Trading isn\'t set up in the database yet: the owner needs to run supabase.sql again (see SUPABASE.md).' : e.message); }
  render();
}
// while the Trades tab is open, its lists are kept fresh
setInterval(() => { if (tab === 'trades' && shopVisible() && !draft && !busy && Date.now() - tradesAt > 15000) loadTrades(); }, 5000);

function caseTile(id, sub, attrs = '', extra = '') {
  return `<div class="ui-item shop-tile trade-case" ${attrs}><span class="ui-item-pic"><img src="${casePicURL(id)}" alt="" draggable="false"></span><b>${esc(CASES[id].name)}</b><small>${sub}</small>${extra}</div>`;
}
function thingsHTML(items, cases) {
  const parts = [];
  for (const [id, n] of Object.entries(cases || {})) if (CASES[id]) parts.push(caseTile(id, `Case ×${n | 0}`));
  for (const it of (items || []).filter(i => SKINS[i.skin]).sort(byRarity)) parts.push(tileHTML(it.skin));
  return parts.length ? `<div class="ui-grid trade-things" style="--min: 108px">${parts.join('')}</div>` : '<p class="note trade-none">Nothing</p>';
}
function offerHTML(t, mine) {
  const give = mine ? [t.give, t.give_cases] : [t.get, t.get_cases];
  const get = mine ? [t.get, t.get_cases] : [t.give, t.give_cases];
  return `<div class="ui-card trade-offer" data-trade="${t.id | 0}">
    <div class="ui-row trade-offer-head"><b>${mine ? 'To' : 'From'} ${esc(mine ? t.to : t.from)}</b><small class="note">${when(t.at)}</small>${t.ok === false ? '<span class="ui-badge warn">No longer possible</span>' : ''}</div>
    <div class="trade-sides"><div><span class="trade-label">You give</span>${thingsHTML(...give)}</div><div><span class="trade-label">You get</span>${thingsHTML(...get)}</div></div>
    <div class="ui-row shop-case-btns">${mine
      ? `<button class="ghost small" data-act="cancel" ${busy ? 'disabled' : ''}>Cancel offer</button>`
      : `<button class="primary small" data-act="accept" ${busy || t.ok === false ? 'disabled' : ''}>Accept</button><button class="ghost small" data-act="decline" ${busy ? 'disabled' : ''}>Decline</button>`}</div>
  </div>`;
}
function renderTrades(logged) {
  const el = $('shop-trades');
  if (!logged || !inv) { el.innerHTML = ''; return; }
  if (draft) { el.innerHTML = draftHTML(); return; }
  const fr = friends || [];
  let h = `<p class="note">Swap skins and unopened cases with your friends. Balance can't be traded. Nothing changes hands until your friend accepts, and then everything moves at once. Offers last 7 days.</p>
    <div class="ui-row trade-new"><label class="field inline"><span>Trade with</span><select id="trade-friend" ${fr.length ? '' : 'disabled'}>${fr.length ? fr.map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('') : '<option value="">No friends yet</option>'}</select></label>
    <button class="primary small" data-act="new" ${fr.length && !busy ? '' : 'disabled'}>New trade</button></div>`;
  if (friends && !fr.length) h += '<p class="note">Add friends on the Friends screen to trade with them.</p>';
  if (!trades) { el.innerHTML = h + '<div class="ui-skeleton" style="height: 90px"></div>'; return; }
  const sec = (title, list, mine, empty) => `<div class="ui-head"><b>${title}</b></div>` +
    (list.length ? `<div class="trade-list">${list.map(t => offerHTML(t, mine)).join('')}</div>` : `<p class="note">${empty}</p>`);
  h += sec('Offers to you', trades.incoming || [], false, 'No offers waiting for you.');
  h += sec('Your offers', trades.outgoing || [], true, 'You have no offers waiting for an answer.');
  const past = trades.past || [];
  if (past.length) h += `<div class="ui-head"><b>Recent trades</b></div><div class="ui-list trade-past">${past.map(t => {
    const out = String(t.from).toLowerCase() === myName();
    return `<div class="ui-row"><span>${out ? 'To' : 'From'} ${esc(out ? t.to : t.from)}</span><span class="ui-badge ${t.status === 'done' ? 'good' : ''}">${STATUS[t.status] || esc(t.status)}</span><small class="note">${when(t.at)}</small></div>`;
  }).join('')}</div>`;
  el.innerHTML = h;
}
function sideHTML(side, title, items, cases, picked, pickedCases) {
  const caseIds = Object.keys(CASES).filter(id => (cases[id] | 0) > 0);
  const full = picked.size >= MAX_SIDE;
  const on = side === 'give' ? loadoutSkins(inv.loadout) : {};
  const caseTiles = caseIds.map(id => {
    const n = pickedCases[id] | 0, max = Math.min(cases[id] | 0, 50);
    return caseTile(id, `${n} of ${cases[id] | 0} in the trade`,
      `data-side="${side}" data-tcase="${id}"`,
      `<span class="ui-row trade-count"><button class="secondary small" data-d="-1" ${n ? '' : 'disabled'} aria-label="One less">−</button><button class="secondary small" data-d="1" ${n < max ? '' : 'disabled'} aria-label="One more">+</button></span>`);
  });
  const list = items.filter(i => SKINS[i.skin]).sort(byRarity);
  const tiles = list.map(it => {
    const sel = picked.has(it.id), eq = on[SKINS[it.skin].gun] === it.skin;
    return tileHTML(it.skin, `<span class="ui-row shop-tile-tags">${sel ? '<span class="ui-badge accent">In the trade</span>' : ''}${eq ? '<span class="ui-badge good">Equipped</span>' : ''}</span>`,
      'button', `data-side="${side}" data-item="${it.id | 0}" aria-pressed="${sel}" ${!sel && full ? 'disabled' : ''}`);
  });
  return `<div class="ui-panel trade-side">
    <div class="ui-head"><b>${title}</b><small class="note">${picked.size + sumCases(pickedCases)} picked</small></div>
    ${caseTiles.length ? `<span class="trade-label">Cases</span><div class="ui-grid" style="--min: 130px">${caseTiles.join('')}</div>` : ''}
    <span class="trade-label">Skins${full ? ' (20 at most)' : ''}</span>
    ${tiles.length ? `<div class="ui-grid" style="--min: 118px">${tiles.join('')}</div>` : '<p class="note">No skins.</p>'}
  </div>`;
}
function draftHTML() {
  const d = draft;
  const nothing = !d.give.size && !d.get.size && !sumCases(d.giveCases) && !sumCases(d.getCases);
  return `<div class="ui-head trade-draft-head"><b>Trade with ${esc(d.name)}</b><button class="ghost small" data-act="back">Cancel</button></div>
    <p class="note">Tap what you want to give and what you want from ${esc(d.name)}. You can also ask for something for nothing, or give a gift.</p>
    <div class="trade-cols">${sideHTML('give', 'You give', inv.items, inv.cases, d.give, d.giveCases)}${sideHTML('get', `${esc(d.name)} gives`, d.theirs.items, d.theirs.cases, d.get, d.getCases)}</div>
    <div class="ui-row trade-send"><button class="primary" data-act="send" ${nothing || busy ? 'disabled' : ''}>Send offer</button><span class="note">${esc(d.name)} sees it under Skins → Trades.</span></div>`;
}

async function onTradesClick(e) {
  const b = e.target.closest('button');
  if (!b || busy) return;
  const act = b.dataset.act;
  if (act === 'new') {
    const name = ($('trade-friend') || {}).value;
    if (!name) return;
    busy = true; render();
    try { const r = await acct.tradeInventory(name); draft = { name: r.name || name, theirs: { items: r.items || [], cases: r.cases || {} }, give: new Set(), giveCases: {}, get: new Set(), getCases: {} }; }
    catch (err) { hooks.toast(err.message); }
    busy = false; render(); return;
  }
  if (act === 'back') { draft = null; render(); loadTrades(); return; }
  if (act === 'send' && draft) {
    const d = draft;
    busy = true; render();
    try {
      await acct.tradeOffer(d.name, [...d.give], d.giveCases, [...d.get], d.getCases);
      playCase('buy');
      hooks.toast(`Offer sent to ${d.name}`);
      draft = null;
    } catch (err) { hooks.toast(err.message); }
    busy = false; await loadTrades(); return;
  }
  if (draft && b.dataset.item) {
    const set = b.dataset.side === 'give' ? draft.give : draft.get, id = +b.dataset.item;
    if (set.has(id)) set.delete(id); else if (set.size < MAX_SIDE) set.add(id);
    render(); return;
  }
  const tc = b.closest('[data-tcase]');
  if (draft && tc && b.dataset.d) {
    const give = tc.dataset.side === 'give', id = tc.dataset.tcase;
    const pick = give ? draft.giveCases : draft.getCases, have = ((give ? inv.cases : draft.theirs.cases)[id] | 0);
    const n = Math.max(0, Math.min(Math.min(have, 50), (pick[id] | 0) + (+b.dataset.d)));
    if (n) pick[id] = n; else delete pick[id];
    render(); return;
  }
  const card = b.closest('[data-trade]');
  if (!card) return;
  const id = +card.dataset.trade;
  busy = true; render();
  try {
    if (act === 'accept') {
      const r = await acct.tradeAccept(id);
      if (r && r.ok) { playCase('reveal2'); hooks.toast('Trade done: the skins and cases are in your Inventory'); await syncSkins(); }
      else hooks.toast((r && r.error) || 'That trade didn\'t go through.');
    } else if (act === 'decline' || act === 'cancel') {
      await acct.tradeClose(id);
      hooks.toast(act === 'decline' ? 'Offer declined' : 'Offer cancelled');
    }
  } catch (err) { hooks.toast(err.message); }
  busy = false; await loadTrades();
}

// ---------- games of chance (the database takes the bet, decides and pays; this page only asks and shows) ----------
// Coin flip: pays 1.9× (95 % back on average). Dice: pick your chance (5–90 %), a win pays 95 ÷ chance ×.
// Duels: put a bet up (open to anyone, or for one friend); whoever takes it puts the same in, a coin decides, the
// winner gets both. Duels not taken in 10 minutes go back. Bets $0.05 to $5.00 (the database's limits).
async function loadGames() {
  if (!acct.loggedIn()) return;
  if (!friends) acct.friendList().then(f => { if (f) { friends = f.filter(x => x.state === 'friend').map(x => x.username); if (tab === 'games') render(); } }).catch(() => {});
  try { games = await acct.duelList(); gamesAt = Date.now(); } catch (e) { msg(e.message || 'Could not load the games'); }
  if (tab === 'games') render();
}
setInterval(() => { if (tab === 'games' && $('shop') && !$('shop').classList.contains('hidden') && Date.now() - gamesAt > 9000) loadGames(); }, 10000);

function betLimits() { return { min: games ? games.min | 0 : 5, max: games ? games.max | 0 : 500 }; }
function clampBet(b, bal) { const { min, max } = betLimits(); return Math.max(min, Math.min(max, Math.round(b) || min)); }
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(t)) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };

function renderGames(logged, bal) {
  const el = $('shop-games');
  if (!logged) { el.innerHTML = '<p class="ui-empty">Log in to play. You bet the balance you earned by playing matches.</p>'; return; }
  const { min, max } = betLimits();
  gBet = clampBet(gBet, bal);
  const off = busy || !games ? 'disabled' : '';
  const short = gBet > bal ? 'disabled' : '';
  const mult = (95 / gChance);
  const res = gLast ? `<div class="ui-panel shop-gres ${gLast.win ? 'win' : 'lose'}"><b>${esc(gLast.text)}</b></div>` : '';
  const duels = games ? games.open.map(d => `<div class="ui-row shop-gline"><span>${esc(d.from)}${d.private ? ' <span class="ui-badge accent">to you</span>' : ''}</span><span class="ui-price">${money(d.bet)}</span><span class="note">${ago(d.at)}</span><button class="primary small" data-act="dtake" data-id="${d.id}" ${off} ${d.bet > bal ? 'disabled' : ''}>Take it</button></div>`).join('') : '';
  const mine = games ? games.mine.map(d => `<div class="ui-row shop-gline"><span>${d.to ? 'To ' + esc(d.to) : 'Open to anyone'}</span><span class="ui-price">${money(d.bet)}</span><span class="note">${ago(d.at)}</span><button class="secondary small" data-act="dcancel" data-id="${d.id}" ${off}>Cancel</button></div>`).join('') : '';
  const past = games ? games.past.map(d => `<div class="ui-row shop-gline"><span>vs ${esc(d.other || '?')}</span><span class="ui-price">${money(d.bet)}</span><span class="ui-badge ${d.won ? 'good' : 'bad'}">${d.won ? 'Won ' + money(d.bet * 2) : 'Lost'}</span></div>`).join('') : '';
  const hist = games ? games.history.map(h => `<div class="ui-row shop-gline"><span>${GAME_NAMES[h.game] || h.game}</span><span class="ui-price">${money(h.bet)}</span><span class="ui-badge ${h.payout > 0 ? 'good' : 'bad'}">${h.payout > 0 ? '+' + money(h.payout) : 'Lost'}</span><span class="note">${ago(h.at)}</span></div>`).join('') : '';
  const fr = (friends || []).map(n => `<option value="${esc(n)}" ${n === gTo ? 'selected' : ''}>${esc(n)}</option>`).join('');
  el.innerHTML = `
    <p class="note">Bet the balance you earned by playing: ${money(min)} to ${money(max)} a bet. The game's server decides every result. It's earn-only money: it can't be bought or cashed out.</p>
    <div class="ui-row shop-gbet"><span>Your bet</span>
      <button class="secondary small" data-act="bet" data-d="-25" ${off}>−</button>
      <input id="g-bet" type="range" min="${min}" max="${max}" step="5" value="${gBet}" ${off}>
      <button class="secondary small" data-act="bet" data-d="25" ${off}>+</button>
      <span class="ui-price">${money(gBet)}</span></div>
    ${gBet > bal ? '<p class="note">That is more than your balance.</p>' : ''}
    ${res}
    <div class="ui-grid shop-games-grid">
      <div class="ui-card"><div class="ui-head"><b>Coin flip</b><span class="ui-badge">pays 1.9×</span></div>
        <div class="ui-seg"><button class="ui-seg-btn ${gSide === 'heads' ? 'selected' : ''}" data-act="side" data-v="heads">Heads</button><button class="ui-seg-btn ${gSide === 'tails' ? 'selected' : ''}" data-act="side" data-v="tails">Tails</button></div>
        <button class="primary" data-act="coin" ${off} ${short}>Flip for ${money(gBet)}</button></div>
      <div class="ui-card"><div class="ui-head"><b>Dice</b><span class="ui-badge">${gChance} % chance</span></div>
        <input id="g-chance" type="range" min="5" max="90" step="1" value="${gChance}" ${off}>
        <p class="note">Win ${money(Math.floor(gBet * 95 / gChance))} (${mult.toFixed(2)}×) if the roll is under ${gChance}.</p>
        <button class="primary" data-act="dice" ${off} ${short}>Roll for ${money(gBet)}</button></div>
      <div class="ui-card"><div class="ui-head"><b>Roulette</b><span class="ui-badge">${/^\d+$/.test(gRoul) ? 'pays 35×' : 'pays 1.95×'}</span></div>
        <div class="ui-seg shop-roul">${[['red', 'Red'], ['black', 'Black'], ['even', 'Even'], ['odd', 'Odd'], ['low', '1–18'], ['high', '19–36']].map(([v, t]) => `<button class="ui-seg-btn ${gRoul === v ? 'selected' : ''}" data-act="roul" data-v="${v}">${t}</button>`).join('')}</div>
        <div class="ui-row"><button class="ui-seg-btn ${/^\d+$/.test(gRoul) ? 'selected' : ''}" data-act="roul" data-v="num">One number</button><label class="field shop-gnum"><select id="g-num" ${off}>${Array.from({ length: 37 }, (_, k) => `<option value="${k}" ${k === gNum ? 'selected' : ''}>${k} ${k === 0 ? 'green' : RED.has(k) ? 'red' : 'black'}</option>`).join('')}</select></label></div>
        <p class="note">0 is green: only a bet on 0 itself wins there.</p>
        <button class="primary" data-act="roulette" ${off} ${short}>Spin for ${money(gBet)}</button></div>
      <div class="ui-card"><div class="ui-head"><b>Rocket</b><span class="ui-badge">cash out at ${(gTarget / 100).toFixed(2)}×</span></div>
        <input id="g-target" type="range" min="0" max="100" step="1" value="${targetToSlider(gTarget)}" ${off}>
        <p class="note">The rocket climbs and blows up at a random point. If it gets to ${(gTarget / 100).toFixed(2)}× you win ${money(Math.floor(gBet * gTarget / 100))}. Higher = bigger win, less likely (${(95 / gTarget * 100).toFixed(1)} % chance).</p>
        <button class="primary" data-act="rocket" ${off} ${short}>Launch for ${money(gBet)}</button></div>
      <div class="ui-card"><div class="ui-head"><b>Slots</b><span class="ui-badge">up to 250×</span></div>
        <div class="shop-reels ${gSpin ? 'spin' : ''}">${gReels.map(r => `<span class="shop-reel"><i data-icon="${SLOT_ICONS[r]}"></i></span>`).join('')}</div>
        <p class="note">Three the same: ${SLOT_ICONS.map((ic, k) => `<i data-icon="${ic}" class="shop-slot-ico"></i>${[5, 10, 30, 80, 250][k]}×`).join(' ')}. Two <i data-icon="gem" class="shop-slot-ico"></i> 1× (money back), two <i data-icon="star" class="shop-slot-ico"></i> 2×, two <i data-icon="trophy" class="shop-slot-ico"></i> 4×.</p>
        <button class="primary" data-act="slots" ${off} ${short}>Spin for ${money(gBet)}</button></div>
      <div class="ui-card"><div class="ui-head"><b>Duel</b><span class="ui-badge">winner takes both</span></div>
        <p class="note">Put ${money(gBet)} up. Whoever takes it puts the same in and a coin decides. Not taken in 10 minutes: your bet comes back.</p>
        <label class="field"><span>Who can take it</span><select id="g-to" ${off}><option value="">Anyone</option>${fr}</select></label>
        <button class="primary" data-act="duel" ${off} ${short}>Start a duel</button></div>
    </div>
    <h3>Duels you can take</h3>${duels || '<p class="ui-empty">None right now.</p>'}
    ${mine ? `<h3>Your duels</h3>${mine}` : ''}
    ${past ? `<h3>Finished duels</h3>${past}` : ''}
    ${hist ? `<h3>Your last bets</h3>${hist}` : ''}`;
}

// Rocket's slider: 0…100 → 1.10× … 50× on a curve (small cash-outs get most of the slider)
function sliderToTarget(v) { return Math.round(110 * Math.pow(5000 / 110, Math.max(0, Math.min(100, v)) / 100)); }
function targetToSlider(t) { return Math.round(100 * Math.log(t / 110) / Math.log(5000 / 110)); }
function onGamesInput(e) {
  if (e.target.id === 'g-target') { gTarget = sliderToTarget(+e.target.value); render(); return; }
  if (e.target.id === 'g-num') { gNum = Math.max(0, Math.min(36, Math.round(+e.target.value) || 0)); gRoul = String(gNum); render(); return; }
  if (e.target.id === 'g-bet') { gBet = +e.target.value; const p = e.target.parentNode.querySelector('.ui-price'); if (p) p.textContent = money(gBet); }
  if (e.target.id === 'g-chance') { gChance = +e.target.value; render(); }
  if (e.target.id === 'g-to') gTo = e.target.value;
}
document.addEventListener('change', (e) => { if (e.target && (e.target.id === 'g-bet')) render(); });

async function onGamesClick(e) {
  const b = e.target.closest('[data-act]'); if (!b || b.disabled || busy) return;
  const act = b.dataset.act;
  if (act === 'bet') { gBet = clampBet(gBet + +b.dataset.d); render(); return; }
  if (act === 'side') { gSide = b.dataset.v; render(); return; }
  if (act === 'roul') { gRoul = b.dataset.v === 'num' ? String(gNum) : b.dataset.v; render(); return; }
  busy = true; msg(''); render();
  try {
    initAudio();
    if (act === 'coin') {
      const r = await acct.gambleCoin(gBet, gSide);
      gLast = { win: r.win, pay: r.payout | 0, text: `${r.flip === 'heads' ? 'Heads' : 'Tails'}: ${r.win ? 'you won ' + money(r.payout) : 'you lost ' + money(gBet)}` };
    } else if (act === 'dice') {
      const r = await acct.gambleDice(gBet, gChance);
      gLast = { win: r.win, pay: r.payout | 0, text: `Rolled ${(r.roll / 100).toFixed(2)}: ${r.win ? 'you won ' + money(r.payout) : 'you lost ' + money(gBet)}` };
    } else if (act === 'roulette') {
      const r = await acct.gambleRoulette(gBet, gRoul);
      const col = r.number === 0 ? 'green' : RED.has(r.number) ? 'red' : 'black';
      gLast = { win: r.win, pay: r.payout | 0, text: `The ball landed on ${r.number} (${col}): ${r.win ? 'you won ' + money(r.payout) : 'you lost ' + money(gBet)}` };
    } else if (act === 'rocket') {
      const r = await acct.gambleRocket(gBet, gTarget);
      const at = (r.crash / 100).toFixed(2) + '×';
      gLast = { win: r.win, pay: r.payout | 0, text: r.win ? `It flew to ${at}: you cashed out at ${(gTarget / 100).toFixed(2)}× and won ${money(r.payout)}` : `It blew up at ${at}, before ${(gTarget / 100).toFixed(2)}×: you lost ${money(gBet)}` };
    } else if (act === 'slots') {
      const r = await acct.gambleSlots(gBet);
      await spinReels(r.reels);
      gLast = { win: r.win, pay: r.payout | 0, text: r.mult > 1 ? `${r.mult}×: you won ${money(r.payout)}` : r.mult === 1 ? 'A pair of gems: your bet back' : `No luck: you lost ${money(gBet)}` };
    } else if (act === 'duel') {
      await acct.duelCreate(gBet, gTo || null);
      gLast = null; hooks.toast(gTo ? `Duel sent to ${gTo}` : 'Duel started: waiting for someone to take it');
    } else if (act === 'dcancel') {
      await acct.duelCancel(+b.dataset.id); gLast = null;
    } else if (act === 'dtake') {
      const r = await acct.duelAccept(+b.dataset.id);
      gLast = { win: r.win, pay: r.payout | 0, text: `Duel with ${r.other}: ${r.win ? 'you won ' + money(r.payout) : 'you lost'}` };
    }
    if (gLast) playCase(gLast.win ? 'reveal2' : 'tick');
    if (inv) { const p = acct.currentProfile(); if (p) inv.balance = p.balance_cents | 0; }
    // only duels change the duel lists: a plain bet doesn't ask for them again (fast betting sent twice the requests)
    if (act === 'duel' || act === 'dcancel' || act === 'dtake') { games = await acct.duelList().catch(() => games); gamesAt = Date.now(); }
    else if (games && gLast) games.history = [{ game: act === 'roulette' ? 'roulette' : act, bet: gBet, payout: gLast.pay | 0, at: new Date().toISOString() }, ...(games.history || [])].slice(0, 20);
  } catch (err) { msg(err.message || 'That did not work'); gSpin = null; }
  await new Promise(r => setTimeout(r, 250)); // a short pause between bets, so mashing the button can't pile up requests
  busy = false; render();
}

// the slot reels: the database has ALREADY decided; this only shows random symbols for a moment, then stops each reel in turn
function spinReels(final) {
  return new Promise((done) => {
    const t0 = performance.now();
    gSpin = true;
    const step = () => {
      const t = performance.now() - t0;
      gReels = gReels.map((r, k) => t > 500 + k * 300 ? final[k] : Math.floor(Math.random() * 5));
      render();
      if (t > 500 + 2 * 300) { gSpin = null; gReels = final.slice(); render(); done(); return; }
      playCase('tick', 0.4);
      setTimeout(step, 90);
    };
    step();
  });
}
