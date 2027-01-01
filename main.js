// App controller: menus, lobby, hosting/joining, starting and leaving games.
// Only what the home screen needs is imported here; the rest comes in behind it (PARTS below, loader.js).
import { HostNet, ClientNet, ServerNet, normaliseCode, deviceId } from './net.js';
import { STEPS as NET_STEPS, runNetTest, summarise as netVerdict, resultsText as netResultsText } from './nettest.js';
import { logEntries, logText, entryText, clearLog } from './netlog.js';
import { CONFIG, RULES } from './config.js';
import { fillIcons, setIconText } from './icons.js';
import { ACTIONS, DEFAULT_KEYS, keyMap, keyLabel } from './keys.js';
import { DEFAULT_CROSSHAIR, crosshairCfg, drawCrosshair, crosshairCode, parseCrosshairCode } from './crosshair.js';
import { applyTouchLayout, openLayoutEditor } from './touchlayout.js';
import { GFX_OPTIONS, PRESETS, resolveGraphics } from './graphics.js';
import * as acct from './accounts.js';
import { initFriends, openFriends, activityChanged } from './friends.js';
import { initPush, releaseDevice } from './push.js';
import { WEAPONS } from './weapons.js';
import { droneSettings, stickAxes, DRONE_DEFAULTS, STICK_MODES, BG_NAMES, BG_SETTINGS_DEFAULTS, tutorialDone } from './menudata.js';
import { initPadNav } from './padnav.js';
import { renderPatchNotes, setPatchDetail } from './patchnotes.js';
import { UI_DEFAULTS, uiCfg, applyUi, bindAppearance, showUiKit } from './uitheme.js';
import { checkDaily } from './dailyreward.js';
import { initAutoUpdate } from './update.js';
import * as adminp from './adminpanel.js';
import { initOpenGames, openOpenGames, serverReady, waiting, stillOpen } from './opengames.js';
import { setParts, need, here, afterFailure, loadRest } from './loader.js';

// ---------- the parts that come in after the home screen ----------
// 'menus' = what the Practice menu, the lobby and the results screens list (maps, courses, rules), the sound and the
// Skins / leaderboard / Admin screens; 'server' = the match rules, for a game hosted on this device; then one part per
// kind of game. The names below are empty until their part is here: `await ready(…)` before opening anything that uses
// them (hostGame, joinGame, practice and the menu buttons do), and beginGame waits for the game's own part.
let MAPS, mapsFor, isDmMap, isFlyMap, dmVariant, resolveMap, World, drawMinimap,
  DRONE_MAPS, existingMaps, droneMapName, droneKind, DR_MAPS, DR_MAP_IDS, DR_TEST_MAP_IDS, drMapName, DR,
  HD_MAPS, HD_MAP_IDS, hdMapName, HD, HD_MODES, HX_REASONS, ES_REASONS, BG_CARDS, paintBgCard, BG_GAMES, BG_REASONS,
  KD_MAPS, KD_MAP_IDS, kdReady, kdMapName, paintKdPreview, openShop, openDroneBoard, submitDroneResult, openAdmin,
  audio = null;
let Recorder, recordable, findHighlights, Replay, Server, Game, DroneGame, DeathrunGame, HideGame, KingdomsGame, BoardGame, EstatesGame, HexlandsGame, Tutorial;
setParts({
  menus: async () => {
    const [maps, world, mini, dmaps, drm, drh, hdm, hdl, hxh, esh, pics, bgh, kdm, shop, board, admin, snd] = await Promise.all([
      import('./maps.js'), import('./world.js'), import('./minimap.js'), import('./dronemaps.js'), import('./drmaps.js'), import('./drhost.js'), import('./hdmaps.js'), import('./hdlogic.js'),
      import('./hxhost.js'), import('./eshost.js'), import('./bgpics.js'), import('./bghost.js'), import('./kdmap.js'), import('./shop.js'), import('./droneboard.js'), import('./admin.js'), import('./audio.js'),
    ]);
    ({ MAPS, mapsFor, isDmMap, isFlyMap, dmVariant, resolveMap } = maps); ({ World } = world); ({ drawMinimap } = mini);
    ({ DRONE_MAPS, existingMaps, droneMapName, droneKind } = dmaps);
    ({ DR_MAPS, DR_MAP_IDS, DR_TEST_MAP_IDS, drMapName } = drm); ({ DR } = drh);
    ({ HD_MAPS, HD_MAP_IDS, hdMapName } = hdm); ({ HD, HD_MODES } = hdl);
    ({ HX_REASONS } = hxh); ({ ES_REASONS } = esh); ({ BG_CARDS, paintBgCard } = pics); ({ BG_GAMES, BG_REASONS } = bgh);
    ({ KD_MAPS, KD_MAP_IDS, kdReady, kdMapName, paintKdPreview } = kdm);
    ({ openShop } = shop); ({ openDroneBoard, submitDroneResult } = board); ({ openAdmin } = admin);
    audio = snd;
    audio.setVolume(settings.volume); audio.setAmbienceVolume(ambienceVolume());
    if (audioWanted) audio.initAudio();
    shop.initShop({ toast });
    board.initDroneBoard();
    admin.initAdmin({ isOpen: () => !$('admin').classList.contains('hidden') });
  },
  server: async () => { ({ Server } = await import('./server.js')); },
  game: async () => { ({ Game } = await import('./game.js')); },
  tape: async () => { ({ Recorder, recordable, findHighlights } = await import('./replay.js')); },
  replay: async () => { ({ Recorder, recordable, findHighlights } = await import('./replay.js')); ({ Replay } = await import('./replayplay.js')); },
  drone: async () => { ({ DroneGame } = await import('./drone.js')); },
  dr: async () => { ({ DeathrunGame } = await import('./drgame.js')); },
  hd: async () => { ({ HideGame } = await import('./hdgame.js')); },
  kd: async () => { ({ KingdomsGame } = await import('./kdgame.js')); },
  bg: async () => { ({ BoardGame } = await import('./bggame.js')); },
  es: async () => { ({ EstatesGame } = await import('./esgame.js')); },
  hx: async () => { ({ HexlandsGame } = await import('./hxgame.js')); },
  tutorial: async () => { ({ Tutorial } = await import('./tutorial.js')); },
});
// a game's own part, by its mode (the start message) or its kind (Practice)
const GAME_PART = { fpv: 'drone', lz: 'drone', cd: 'drone', dr: 'dr', hd: 'hd', kd: 'kd', bg: 'bg', es: 'es', hx: 'hx' };
const gamePart = (mode) => GAME_PART[mode] || 'game';

// Wait for parts before opening something. Usually they are here already; otherwise the loading box shows (Cancel works).
// false = cancelled, something else was tapped meanwhile, or they didn't come (the player has been told).
async function ready(...names) {
  const turn = app.turn = {};
  if (here(...names)) return true;
  loading('Loading…');
  try { await need(...names); } catch (e) {
    if (app.turn !== turn) return false;
    if (await partFailed()) loading(null);
    return false;
  }
  if (app.turn !== turn) return false;
  loading(null);
  return true;
}
// → true: the player can try again; otherwise the page is opening itself again (loader.js afterFailure)
async function partFailed() {
  if (!(await afterFailure())) { location.reload(); return false; }
  toast('That part of the game didn\'t load. Check your internet and try again.', 6000);
  return true;
}

// The sound comes with the menus. Browsers only switch it on during a tap or a key press, so keep trying on each until it runs.
let audioWanted = false;     // (asked for before it was here: switched on the moment it is, a game's sounds need it)
function initAudio() { audioWanted = true; if (audio) audio.initAudio(); }
const ambienceVolume = () => (settings.ambience == null ? 0.6 : settings.ambience);
function setVolume(v) { if (audio) audio.setVolume(v); }
function setAmbienceVolume(v) { if (audio) audio.setAmbienceVolume(v); }
function unlockAudio() {
  const evs = ['pointerdown', 'pointerup', 'keydown'];
  const go = () => {
    if (audio && audio.audioRunning()) { for (const e of evs) document.removeEventListener(e, go, true); return; }
    initAudio();
  };
  for (const e of evs) document.addEventListener(e, go, true);
}

const $ = (id) => document.getElementById(id);
const screens = ['menu', 'lobby', 'settings', 'practice', 'account', 'nettest', 'friends', 'admin', 'dboard', 'shop', 'opengames'];

// The Backrooms is open to everyone (the owner made it public). Set this to false to show it only to the
// test accounts below again (friends who join their room play along; the lock is only in the page).
const BACKROOMS_OPEN = true;
const BACKROOMS_TESTERS = ['test123'];
// Level 1 of the Backrooms (the garage) is public. Set LEVEL1_OPEN to false to limit it to LEVEL1_TESTERS again.
const LEVEL1_OPEN = true;
const LEVEL1_TESTERS = ['test123'];
// How far you have got in the Backrooms: 1 = escaped Level 0 (Level 1 unlocked), 2 = escaped Level 1 (the
// Poolrooms unlocked), 3 = escaped the Poolrooms (a tick in the menu). Remembered on this device, and on the account
// when logged in (so it follows the player to other devices; guests only have the device).
const BR_UNLOCK = 'siteline-br-level';
function localBrLevel() {
  try { return Math.max(0, Math.min(3, parseInt(localStorage.getItem(BR_UNLOCK) || '0', 10) || 0)); } catch (e) { return 0; }
}
function brProgress() {
  const p = acct.currentProfile();
  return Math.max(localBrLevel(), p ? (p.br_level | 0) : 0);
}
const isTester = () => { const t = acct.currentProfile(); return !!(t && LEVEL1_TESTERS.includes(String(t.username || '').toLowerCase())); };
// test accounts (LEVEL1_TESTERS) can always play Levels 1 and 2, without escaping the level before first
function level1Unlocked() { return isTester() || brProgress() >= 1; }
function level2Unlocked() { return isTester() || brProgress() >= 2; }
function poolEscaped() { return brProgress() >= 3; }
// a level's name in the Level choosers (the Poolrooms get a small tick once you have got out of them)
function stageName(n, open) {
  const tick = courtyardEscaped() ? '  ✓ escaped' : '';
  if (n === 3) return open ? `The Courtyard${tick}` : 'The Courtyard: locked';
  if (n === 4) return open ? `The Courtyard (galleries)${tick}` : 'The Courtyard (galleries): locked';
  if (n === 5) return open ? `Green Hills${greenhillsEscaped() ? '  ✓ escaped' : ''}` : 'Green Hills: locked';
  if (n === 2) return open ? `Level 2: The Poolrooms${poolEscaped() ? '  ✓ escaped' : ''}` : 'Level 2: locked';
  return n === 1 ? 'Level 1: the garage' : 'Level 0: the yellow rooms';
}
// escaped a level: the next one is unlocked (escaping the Poolrooms earns its tick)
function unlockBrLevel(n) {
  if (localBrLevel() < n) { try { localStorage.setItem(BR_UNLOCK, String(n)); } catch (e) { /* storage blocked */ } }
  acct.unlockBrLevel(n);
}
// logged in: the device and the account tell each other what they know
function syncUnlock() {
  const p = acct.currentProfile();
  if (!p) return;
  const local = localBrLevel(), acc = p.br_level | 0;
  if (acc > local) { try { localStorage.setItem(BR_UNLOCK, String(Math.min(3, acc))); } catch (e) { /* storage blocked */ } }
  else if (local > acc) acct.unlockBrLevel(local);
}
function level1Allowed() {
  if (LEVEL1_OPEN) return true;
  const p = acct.currentProfile();
  return !!(p && LEVEL1_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// The Courtyard (the level after the garage): open to everyone (owner, v3.7), unlocked by escaping Level 1; the garage's
// lift carries the run on into it. Set COURTYARD_OPEN to false to limit it to COURTYARD_TESTERS again (friends who join
// their room play along: the lock is only in the page; the host's game tells its room: settings.cyOk / l3).
const COURTYARD_OPEN = true;
const COURTYARD_TESTERS = ['test123'];
function courtyardAllowed() {
  if (COURTYARD_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && COURTYARD_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// its first version, with galleries round the floors: only for the test account (owner, v3.7; friends in that room play
// along: settings.cyGal)
const GALLERIES_TESTERS = ['test123'];
function galleriesAllowed() {
  const p = acct.loggedIn() && acct.currentProfile();
  return courtyardAllowed() && !!(p && GALLERIES_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// may this player start in the Courtyard? (allowed, and Level 1 escaped — the test account always)
function courtyardOpen() { return courtyardAllowed() && level2Unlocked(); }
// escaped the Courtyard: a small tick after its name in the Level choosers (this device only)
const CY_ESCAPED = 'siteline-cy-escaped';
function courtyardEscaped() { try { return localStorage.getItem(CY_ESCAPED) === '1'; } catch (e) { return false; } }
// Green Hills (the level after the Poolrooms): open to everyone (owner, v4.6), unlocked by escaping the Poolrooms; escaping
// the Poolrooms carries the run on into it. Set GREENHILLS_OPEN to false to limit it to GREENHILLS_TESTERS again (friends
// who join their room play along: the lock is only in the page; the host's game tells its room: settings.ghOk / l5).
const GREENHILLS_OPEN = true;
const GREENHILLS_TESTERS = ['test123'];
const ghTester = () => { const p = acct.loggedIn() && acct.currentProfile(); return !!(p && GREENHILLS_TESTERS.includes(String(p.username || '').toLowerCase())); };
function greenhillsAllowed() { return GREENHILLS_OPEN || ghTester(); }
// may this player start in Green Hills? (allowed, and the Poolrooms escaped — the test account always)
function greenhillsOpen() { return greenhillsAllowed() && level1Allowed() && (ghTester() || poolEscaped()); }
// escaped Green Hills: a small tick after its name in the Level choosers (this device only)
const GH_ESCAPED = 'siteline-gh-escaped';
function greenhillsEscaped() { try { return localStorage.getItem(GH_ESCAPED) === '1'; } catch (e) { return false; } }
// FPV drones are public. Set DRONES_OPEN to false to limit them to these accounts (friends who join their room fly along; the lock is
// only in the page, and the host's game tells its room it may: settings.fpvOk).
const DRONES_OPEN = true;
const DRONE_TESTERS = ['test123'];
function dronesAllowed() {
  if (DRONES_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && DRONE_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// Deathrun: open to everyone (owner: "release it", v5.9). Set DEATHRUN_OPEN to false to limit it to DEATHRUN_TESTERS again
// (friends who join their room play along; the host's game tells its room it may: settings.drOk).
// Kingdoms (owner's request, v7.7; it replaced Empires): a real-time 3D medieval strategy game, 2–8 players free-for-all,
// last castle standing (kdgame.js / kdhost.js / kdmap.js). Public; set KINGDOMS_OPEN to false to limit it to
// KINGDOMS_TESTERS (friends who join a tester's room play along: the host's game tells its room, settings.kdOk).
// Detailed patch notes (owner's request, v7.5; for everyone since v7.6): a "Detailed patch notes" switch in the home screen's
// patch-notes box (patchnotes.js / patchdetails.js). Set PATCH_DETAIL_OPEN to false to limit it to PATCH_DETAIL_ACCOUNTS again.
const PATCH_DETAIL_OPEN = true;
const PATCH_DETAIL_ACCOUNTS = ['yikes', 'test123'];
function patchDetailAllowed() {
  if (PATCH_DETAIL_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && PATCH_DETAIL_ACCOUNTS.includes(String(p.username || '').toLowerCase()));
}
const KINGDOMS_OPEN = true;
const KINGDOMS_TESTERS = ['test123'];
function kingdomsAllowed() {
  if (KINGDOMS_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && KINGDOMS_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// Estates (owner's request, v8.9): the property-trading board game, our own names and look (estatesrules.js, eshost.js,
// esgame.js). Its own mode. Open to everyone; set ESTATES_OPEN to false to limit it to ESTATES_TESTERS (friends who join
// their room play along: the host's game tells its room, settings.esOk).
const ESTATES_OPEN = true;
const ESTATES_TESTERS = ['test123'];
function estatesAllowed() {
  if (ESTATES_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && ESTATES_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// Hexlands (owner's request, v12.9): the island trading game, our own names and look (hxrules.js, hxhost.js, hxgame.js,
// hxview.js, hxmodels.js). Its own mode, 2–6 players (5–6: the big island). Open to everyone; set HEXLANDS_OPEN to false to
// limit it to HEXLANDS_TESTERS (the host's game tells its room, settings.hxOk).
const HEXLANDS_OPEN = true;
const HEXLANDS_TESTERS = ['test123'];
function hexlandsAllowed() {
  if (HEXLANDS_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && HEXLANDS_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// Board Games (v8.5): chess, checkers and Connect 4 at a 3D table (bggame.js / bghost.js); Battleship since v8.6.
// Open to everyone; set BOARDGAMES_OPEN to false to limit it to BOARDGAMES_TESTERS (friends who join their
// room play along: the host's game tells its room, settings.bgOk).
const BOARDGAMES_OPEN = true;
const BOARDGAMES_TESTERS = ['test123'];
function boardgamesAllowed() {
  if (BOARDGAMES_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && BOARDGAMES_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// Blend In (hide among the townspeople; hdgame.js / hdhost.js / hdlogic.js / hdmaps.js): open to everyone. Set HIDE_OPEN to
// false to limit it to HIDE_TESTERS (friends who join their room play along: the host's game tells its room, settings.hdOk).
const HIDE_OPEN = true;
const HIDE_TESTERS = ['test123'];
function hideAllowed() {
  if (HIDE_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && HIDE_TESTERS.includes(String(p.username || '').toLowerCase()));
}
const DEATHRUN_OPEN = true;
const DEATHRUN_TESTERS = ['test123'];
function deathrunAllowed() {
  if (DEATHRUN_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && DEATHRUN_TESTERS.includes(String(p.username || '').toLowerCase()));
}
// Deathrun test courses (the Baseplate, Learn mode) and the speed readout: only the test account (owner's request, v7.1)
const DR_TEST_ACCOUNTS = ['test123'];
function drTestAllowed() {
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && DR_TEST_ACCOUNTS.includes(String(p.username || '').toLowerCase()));
}
const drMapOk = (id) => !!DR_MAPS[id] && (!DR_MAPS[id].test || drTestAllowed());
function backroomsAllowed() {
  if (BACKROOMS_OPEN) return true;
  const p = acct.loggedIn() && acct.currentProfile();
  return !!(p && BACKROOMS_TESTERS.includes(String(p.username || '').toLowerCase()));
}

// ---------- settings ----------
const STORE = 'siteline-settings';
const defaults = {
  name: '', sens: 1, fov: 75, volume: 0.7, ambience: 0.6, camShake: 0.5, headBob: 0.5, mapColor: 0, quality: 'auto', touchMode: 'auto', invert: false, showChat: true, openTell: true,
  keys: {}, crosshair: { ...DEFAULT_CROSSHAIR }, touchLayout: {}, graphics: { preset: 'auto', custom: {} },
  // last practice choices
  practice: { kind: 'range', map: 'outpost', bots: true, sprayGuide: true, count: 6, behavior: 'still', side: 'atk', level: 'normal', dmMap: 'quarry', dmCount: 3, fpvMap: 'meadow', fpvLaps: 3, lzBots: 3, lzRounds: 5, cdSize: 2, cdSide: 'carts', cdHalf: 2, hdMode: 'task', hdMap: 'random', hdBots: 3, hdRounds: 5, drLearn: false, drMap: 'random', drBots: 2, drRounds: 10, kdMap: 'crown', kdBots: 3, kdLevel: 'normal', bgGame: 'chess', bgLevel: 'normal', bgClock: 0, bgMove: 0 },
  drone: { ...DRONE_DEFAULTS },
  bgs: { ...BG_SETTINGS_DEFAULTS },
  ui: { ...UI_DEFAULTS },     // the menus' look: new / original style and the theme colour (uitheme.js)
};
function loadSettings() {
  try {
    const s = { ...defaults, ...JSON.parse(localStorage.getItem(STORE) || '{}') };
    s.practice = { ...defaults.practice, ...(s.practice || {}) };
    s.bgs = { ...BG_SETTINGS_DEFAULTS, ...(s.bgs || {}) };
    s.ui = uiCfg(s.ui);
    return s;
  } catch (e) { return { ...defaults, practice: { ...defaults.practice } }; }
}
// the settings that follow you to other devices when you're logged in
const SYNCED = ['keys', 'crosshair', 'touchLayout', 'graphics', 'sens', 'fov', 'invert', 'volume', 'ambience', 'showChat', 'openTell', 'camShake', 'headBob', 'drone', 'bgs', 'ui'];
function saveSettings() {
  try {
    const { touch, ...rest } = settings;
    localStorage.setItem(STORE, JSON.stringify(rest));
  } catch (e) { /* storage unavailable */ }
  const synced = {};
  for (const k of SYNCED) synced[k] = settings[k];
  acct.saveAccountSettings(synced);
}
const settings = loadSettings();
const isTouchDevice = () => (navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches) || /iPad|iPhone|Android/i.test(navigator.userAgent);
function resolvedTouch() { return settings.touchMode === 'on' || (settings.touchMode === 'auto' && isTouchDevice()); }
function resolvedQuality() { return resolveGraphics(settings.graphics, isTouchDevice()); }
applyUi(settings.ui);

// ---------- app state ----------
const app = {
  mode: null,          // 'host' | 'client' | 'practice'
  server: null, hostNet: null, clientNet: null,
  myId: null, roster: [], lobby: { map: 'outpost', winRounds: RULES.winRounds, mode: 'wingman' }, code: null,
  game: null, returnTo: 'menu',
};

function show(id) {
  for (const s of screens) $(s).classList.toggle('hidden', s !== id);
}
function hideScreens() { for (const s of screens) $(s).classList.add('hidden'); }

export function toast(text, ms = 3200) {
  const el = document.createElement('div');
  el.className = 'toast';
  setIconText(el, text);
  $('toasts').appendChild(el);
  setTimeout(() => el.remove(), ms);
}

function loading(text) {
  if (!text) { $('loading').classList.add('hidden'); return; }
  $('loading-text').textContent = text;
  $('loading').classList.remove('hidden');
}

function playerName() {
  let n = $('name').value.trim();
  if (!n) { n = `Player${Math.floor(100 + Math.random() * 900)}`; $('name').value = n; }
  settings.name = n.slice(0, 16);
  saveSettings();
  return settings.name;
}

function tryFullscreen() {
  if (!isTouchDevice()) return;
  const el = document.documentElement;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (req && !document.fullscreenElement) {
    try {
      const p = req.call(el, { navigationUI: 'hide' });
      if (p && p.then) p.then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {})).catch(() => {});
    } catch (e) { /* not supported */ }
  }
}

// ---------- transport ----------
function sendToServer(msg) {
  if (app.mode === 'client') app.clientNet && app.clientNet.send(msg);
  else if (app.server) app.server.receive('host', msg);
}

function makeLocalServer(practice) {
  return new Server({
    practice,
    send: (id, msg) => {
      if (id === 'host') queueMicrotask(() => deliver(msg));
      else if (app.hostNet) app.hostNet.send(id, msg);
    },
    onKick: (id) => { if (app.hostNet) app.hostNet.kick(id); },
  });
}

// Every message from the host (or local server) to this player lands here.
function deliver(msg) {
  if (!msg || typeof msg !== 'object') return;
  // the host removed you from the room
  if (msg.t === 'kicked') {
    const code = app.code;
    leaveToMenu();
    forgetRoom(code);
    showNetError('The host removed you from the room.');
    return;
  }
  record(msg);
  // the room plays again while you watch a replay: straight into the match
  if (msg.t === 'start') closeReplay(false);
  // the match starts (or the room goes back to its lobby) while you are warming up: that ends first
  if (app.warm && (msg.t === 'start' || msg.t === 'lobby')) stopWarm();
  // while a game is being built (beginGame) everything else waits its turn, so nothing is lost
  if (app.starting && !app.warm && msg.t !== 'ping') { app.starting.push(msg); return; }
  if (app.tutorial) app.tutorial.onMessage(msg);
  switch (msg.t) {
    case 'welcome':
      adminp.resetRoom();      // (admin panel: a new room's host has to confirm the account again)
      if (app.mode === 'client') rememberRoom();
      app.myId = msg.id;
      app.roster = msg.roster;
      app.lobby = msg.settings;
      if (app.mode !== 'practice' && msg.phase === 'lobby') { loading(null); showLobby(); }
      return;
    case 'roster':
      someoneJoined(msg.roster);
      app.roster = msg.roster;
      if (app.mode === 'client') app.botGame = msg.botGame || null;
      app.lobby = msg.settings;
      document.body.classList.toggle('is-host', isLeader());
      if (app.warm) renderPauseRoom();                // (the range has its own players)
      else if (app.game) { app.game.onMessage(msg); renderPauseRoom(); }
      else if (app.mode !== 'practice') renderLobby();
      return;
    case 'start':
      loading(null);
      beginGame(msg);
      return;
    case 'lobby':
      if (app.replay || app.opening) {      // (watching a replay: the lobby waits behind it)
        app.replayFrom = 'lobby';
        // (Play again goes by the lobby too: the match starts at once then, and there is nothing to say)
        setTimeout(() => { if (app.replay && app.replayFrom === 'lobby') toast('The host went back to the lobby. Close the replay to join them.', 5000); }, 700);
        return;
      }
      endGame();
      $('over').classList.add('hidden');
      showLobby();
      return;
    case 'over':
      showOver(msg);
      return;
    case 'toast':
      toast(msg.text);
      return;
    case 'room':
      app.code = app.serverIdx != null ? `${app.serverIdx + 1}${msg.code}` : msg.code;
      if (app.mode === 'client') rememberRoom();
      return;
    case 'ping':
      sendToServer({ t: 'pong', ts: msg.ts });
      return;
    case 'admNonce':
      adminClaim(msg.n);
      return;
    case 'admOk':
      adminp.setVerified(true);
      syncAdminPanel();
      toast('Admin panel ready: open it from the pause menu (Esc)');
      return;
    default:
      if (app.game && !app.warm) app.game.onMessage(msg);
  }
}

// ---------- replays and highlights (v15.1) ----------
// This screen writes down every 2v2 and deathmatch game it plays (replay.js Recorder), from the messages it gets anyway: the
// host does nothing for it. app.rec = the match being played, app.tape = the last finished one (kept until the next one is
// over or the page closes), app.clips = its highlights. app.replay = the replay on the screen (replayplay.js), which only opens
// once the finished game's 3D picture is gone. The recording must never get in the way of a match: any error just ends it.
function record(msg) {
  if (app.flushing) return;            // (beginGame hands over what waited: written down when it came)
  const now = performance.now(), X = app.rec;
  try {
    if (msg.t === 'start') {
      const Y = app.rec = { R: null, q: [] };
      const begin = () => {
        if (!recordable(msg)) { if (app.rec === Y) app.rec = null; Y.q = []; return; }
        Y.R = new Recorder(msg, app.myId);
        for (const [m, at, own] of Y.q) if (own) Y.R.sent(m, at); else Y.R.message(m, at);
        Y.q = [];
      };
      if (here('tape')) begin(); else need('tape').then(() => { if (app.rec === Y) begin(); }).catch(() => { if (app.rec === Y) app.rec = null; });
    } else if (msg.t === 'over') {
      app.rec = null;
      app.overTape = X && X.R ? X.R.finish(msg) : null;
      if (app.overTape) { app.tape = app.overTape; app.clips = null; for (const id of ['btn-last', 'btn-last-lobby']) $(id).classList.remove('hidden'); }
    } else if (msg.t === 'lobby') app.rec = null;
    else if (X) { if (X.R) X.R.message(msg, now); else X.q.push([msg, now]); }
  } catch (e) { console.warn('replay: not recorded', e); app.rec = null; }
}
function recordSent(m) {
  const X = app.rec;
  if (!X || (m.t !== 'shot' && m.t !== 'melee')) return;
  try { if (X.R) X.R.sent(m, performance.now()); else X.q.push([m, performance.now(), true]); } catch (e) { app.rec = null; }
}
function highlights() {
  if (!app.clips) { try { app.clips = findHighlights(app.tape); } catch (e) { console.warn('replay: no highlights', e); app.clips = []; } }
  return app.clips;
}

async function openReplay(kind) {
  if (app.replay || app.opening || app.starting || !app.tape) return;
  initAudio();
  tryFullscreen();
  const me = app.opening = {}, tape = app.tape;
  app.replayFrom = !$('over').classList.contains('hidden') ? 'over' : !$('lobby').classList.contains('hidden') ? 'lobby' : 'menu';
  app.warmAsk = true;                  // (Cancel on the loading box only stops this)
  const ok = await ready('menus', 'replay');
  app.warmAsk = false;
  if (app.opening !== me) return;      // (a match has started meanwhile, or you left)
  if (!ok) { app.opening = null; return; }
  gameLoading('Rewinding the match…', 0.3, { mode: tape.mode, map: tape.map });
  $('gl-sub').textContent = kind === 'reel' ? 'Highlights' : 'Full replay';
  await nextPaint(); await nextPaint();
  if (app.opening !== me) return;
  settings.touch = resolvedTouch();
  const clips = highlights();
  endGame();
  hideScreens();
  $('over').classList.add('hidden');
  let R = null;
  try { R = app.replay = new Replay({ rec: tape, clips, kind, settings, quality: resolvedQuality(), onClose: () => closeReplay() }); } catch (e) {
    app.opening = null; gameLoading(null); $('replay').classList.add('hidden'); document.body.classList.remove('replay-mode'); replayBack();
    toast('The replay couldn\'t be opened on this device.', 5000);
    throw e;
  }
  app.opening = null;
  if (window.__debug) window.__replay = R;
  watchPicture(R.renderer);
  gameLoading('Ready', 1);
  await nextPaint(); await nextPaint();
  if (app.replay !== R) return;
  gameLoading(null);
  R.begin();
}
// back: to where it was opened from (false: something else takes the screen)
function closeReplay(back = true) {
  if (app.opening) { app.opening = null; gameLoading(null); }
  const R = app.replay;
  if (!R) return;
  app.replay = null;
  const r = R.renderer;
  R.destroy();
  freeGraphics(r);
  if (back) replayBack();
}
function replayBack() {
  if (app.replayFrom === 'over') $('over').classList.remove('hidden');
  else if (app.replayFrom === 'lobby' && app.mode) showLobby();
  else show('menu');
}

// ---------- warming up in a lobby (v15.0) ----------
// "Warm up while you wait": the practice range on this device while you stay in the room. app.warm = { server } is a second,
// local match server next to the room's connection: the range's messages go to deliverWarm and nowhere else, the room's keep
// going through deliver(). The room notices nothing (friends still see "In a lobby"), so it works with every game server.
// It ends by itself when the match starts, and for a host who was alone when somebody joins (someoneJoined).
const inLobby = () => (app.mode === 'client' || app.mode === 'host') && !app.game && !app.starting && !$('lobby').classList.contains('hidden');
async function startWarm() {
  if (!inLobby() || app.warm) return;
  initAudio();
  tryFullscreen();
  need('game').catch(() => {});
  app.warmAsk = true;                  // (Cancel on the loading box then only stops this, you stay in the room)
  const ok = await ready('menus', 'server');
  app.warmAsk = false;
  if (!ok || !inLobby() || app.warm) return;      // (the match has started meanwhile, or you left)
  const p = settings.practice || {}, W = app.warm = { back: 0, server: null };
  W.server = new Server({ practice: true, onKick: () => {}, send: (id, m) => { if (id === 'host') queueMicrotask(() => { if (app.warm === W) deliverWarm(m); }); } });
  W.server.addPlayer('host', settings.name);
  W.server.startBotGame({ kind: 'range', map: app.lobby.mode === 'wingman' && practiceMaps('range', 0).includes(app.lobby.map) ? app.lobby.map : 'outpost', count: Math.max(3, Math.min(8, p.count || 6)), behavior: p.behavior || 'still', level: p.level || 'normal' });
}
function deliverWarm(msg) {
  if (msg.t === 'ping') { app.warm.server.receive('host', { t: 'pong', ts: msg.ts }); return; }
  if (app.starting) { app.starting.push(msg); return; }
  if (msg.t === 'start') beginGame(msg);
  else if (msg.t === 'toast') toast(msg.text);
  else if (msg.t === 'admNonce') adminClaim(msg.n, warmSend);      // (admin panel: the range's host checks the account too, for god mode)
  else if (msg.t === 'admOk') { if (adminp.isVerified() && adminp.isOn('god')) warmSend({ t: 'cheat', god: true }); }
  else if (app.game && !['welcome', 'room', 'over', 'lobby', 'kicked'].includes(msg.t)) app.game.onMessage(msg);
}
// the range is gone, you are still in the room (what shows next is up to the caller)
function stopWarm() {
  const W = app.warm;
  if (!W) return;
  app.warm = null;
  clearTimeout(W.back);
  W.server.destroy();
  app.starting = app.run = null;
  gameLoading(null);
  endGame();
}
function warmToLobby() {
  stopWarm();
  if (app.mode) showLobby();
}

// Admin panel (adminpanel.js): only an admin account (supabase.sql public.admins) registers the host's one-time code
// for its seat; the host checks it in the database and answers admOk. Everyone else does nothing here.
// `to`: which host gets the answer (the room's, or the lobby warm-up range's own, which checks its own code the same way)
async function adminClaim(nonce, to = sendToServer) {
  if (!acct.loggedIn() || typeof nonce !== 'string') return;
  try {
    if (!(await acct.isAdmin())) return;
    await acct.adminClaim(nonce);
    to({ t: 'adm' });
  } catch (e) { /* not an admin, or the database hasn't got the admin panel yet (re-run supabase.sql) */ }
}
// the warm-up range runs on its own host on this device: god mode has to reach it too
const warmSend = (m) => { if (app.warm) app.warm.server.receive('host', m); };

// the pause menu's admin section: built only once the host has confirmed the account, so no one else's page has it
function syncAdminPanel() {
  if (!adminp.isVerified()) { $('pause-admin')?.remove(); return; }
  if (!$('pause-admin')) buildAdminPanel();
  for (const [k] of adminp.CHEATS) { const c = $(`adm-${k}`); if (c) c.checked = adminp.isOn(k); }
}

function bindAdminPanel() {
  adminp.setSender((m) => { sendToServer(m); warmSend(m); });
}

function buildAdminPanel() {
  const resume = $('btn-resume');
  if (!resume) return;
  const box = document.createElement('div');
  box.id = 'pause-admin'; box.className = 'pause-admin';
  const head = document.createElement('span');
  head.className = 'eyebrow'; head.textContent = 'Admin panel';
  const list = document.createElement('div');
  box.append(head, list);
  resume.before(box);
  for (const [k, label, hint] of adminp.CHEATS) {
    const row = document.createElement('label');
    row.className = 'check';
    row.title = hint;
    const c = document.createElement('input');
    c.type = 'checkbox'; c.id = `adm-${k}`;
    c.addEventListener('change', () => adminp.set(k, c.checked));
    row.append(c, ` ${label}`);
    const small = document.createElement('small');
    small.className = 'note'; small.textContent = ` ${hint}`;
    row.append(small);
    list.append(row);
  }
}

// Is this player allowed to change settings and start the match?
function isLeader() {
  if (app.mode === 'host' || app.mode === 'practice') return true;
  const me = app.roster.find(p => p.id === app.myId);
  return !!(me && me.owner);
}

// ---------- dedicated servers ----------
// CONFIG.servers lists game servers in order of preference (e.g. the home PC first, Render as
// the backup); ?server=wss://… uses only that one. Hosting picks the first server that answers
// from this network; if none does, it falls back to a direct (peer-to-peer) room.
// Server rooms get the server's place in the list in front of their code ("1ABCDE" = first
// server), so whoever types the code reaches the same server. Direct rooms keep 5-letter codes.
// Free cloud hosts (e.g. Render) sleep when nobody plays: the first request wakes them, which
// can take a minute, so a server that doesn't answer is asked again every few seconds.
const WAKE_LIMIT = 90000;   // how long hosting/joining waits for a sleeping server
const serverState = new Map();   // url → { up, checkedAt, waking: Promise | null }

function serverList() {
  if (CONFIG.serverUrl) return [{ name: 'Game server', url: CONFIG.serverUrl }];
  return (CONFIG.servers || []).filter(s => s && s.url);
}
function stateOf(url) {
  if (!serverState.has(url)) serverState.set(url, { up: false, checkedAt: 0, waking: null });
  return serverState.get(url);
}
async function pingServer(url, ms) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(String(url).replace(/^ws(s?):\/\//i, 'http$1://'), { cache: 'no-store', signal: ctrl.signal });
    return res.ok && (await res.text()).includes('SITELINE server is running');
  } catch (e) {
    return false;
  } finally { clearTimeout(timer); }
}
// Keeps asking one server until it answers or `limit` ms pass. Calls for the same server share one attempt.
function wakeOne(url, limit = WAKE_LIMIT) {
  const st = stateOf(url);
  if (st.up && performance.now() - st.checkedAt < 5 * 60000) return Promise.resolve(true);
  if (st.waking) return st.waking;
  const t0 = performance.now();
  st.waking = (async () => {
    // (a sleeping server usually answers its second or third ask: try again soon, then a little less often)
    for (let wait = 1500; performance.now() - t0 < limit; wait = Math.min(8000, wait * 1.6)) {
      if (await pingServer(url, Math.min(20000, limit))) { st.up = true; st.checkedAt = performance.now(); serverReady(); return true; }
      st.up = false;
      await new Promise(r => setTimeout(r, wait));
    }
    return false;
  })().finally(() => { st.waking = null; refreshWakeRow(); });
  return st.waking;
}
// Index of the server to use: the first in the list that answers at once, otherwise the first
// to wake up within WAKE_LIMIT; -1 if none does. onTick(text) reports progress every second.
async function pickServer(onTick) {
  const list = serverList();
  const quick = await Promise.all(list.map(async s => {
    const st = stateOf(s.url);
    if (st.up && performance.now() - st.checkedAt < 5 * 60000) return true;
    st.up = await pingServer(s.url, 4000);
    if (st.up) { st.checkedAt = performance.now(); serverReady(); }
    return st.up;
  }));
  const i = quick.indexOf(true);
  // (none answered at once: go straight on to "Waking…" — refreshing the row here flashed "offline" first)
  if (i >= 0) { refreshWakeRow(); return i; }
  const t0 = performance.now();
  const tick = () => {
    const text = `Waking the game server… ${Math.round((performance.now() - t0) / 1000)} s (can take up to a minute)`;
    setWake('waking', text);
    if (onTick) onTick(text);
  };
  tick();
  const clock = setInterval(tick, 1000);
  try {
    return await new Promise(resolve => {
      let left = list.length;
      list.forEach((s, k) => wakeOne(s.url).then(ok => {
        if (ok) resolve(k);
        else if (--left === 0) resolve(-1);
      }));
    });
  } finally { clearInterval(clock); refreshWakeRow(); }
}

// ----- the status row on the menu (#server-wake) -----
function setWake(state, text) {
  const box = $('server-wake');
  box.dataset.state = state;
  $('server-wake-text').textContent = text;
  const btn = $('btn-wake');
  btn.disabled = state === 'waking';
  btn.textContent = state === 'waking' ? 'Waking…' : 'Check again';
}
function refreshWakeRow() {
  const list = serverList();
  if (!list.length) return;
  const up = list.findIndex(s => stateOf(s.url).up);
  if (up >= 0) {
    const name = list.length > 1 ? `: ${list[up].name}` : '';
    setWake('awake', `Game server ready${name} ✓${up > 0 ? ' (backup)' : ''}`);
  } else if (list.some(s => stateOf(s.url).waking)) {
    setWake('waking', 'Waking the game server… (can take up to a minute)');
  } else if (CONFIG.serverUrl) {
    setWake('failed', 'The game server is not answering. It may be offline, or this Wi-Fi blocks it.');
  } else {
    setWake('failed', 'Game servers are offline or blocked here. Hosting will use a direct connection, which may not work on school Wi-Fi.');
  }
}
function checkServers() {
  for (const s of serverList()) { const st = stateOf(s.url); st.up = false; st.checkedAt = 0; }
  pickServer().catch(() => {});
}
function initServerWake() {
  if (!serverList().length) return;
  $('server-wake').classList.remove('hidden');
  $('btn-wake').addEventListener('click', checkServers);
  checkServers();   // start waking them as soon as the menu opens
}

// The menu's "Connection check" button only shows when something is wrong (owner: "we don't need the connection check,
// keep it only if the internet fails"): the device is offline, the game server row says it failed, or a connection error
// box is up. Menu → Connection check (nettest.js) itself is unchanged.
function watchNetTestButton() {
  const btn = $('btn-nettest'), err = $('net-error'), wake = $('server-wake');
  const update = () => {
    const bad = navigator.onLine === false || (!err.classList.contains('hidden') && !err.classList.contains('plain'))
      || (!wake.classList.contains('hidden') && wake.dataset.state === 'failed');
    btn.classList.toggle('hidden', !bad);
  };
  const mo = new MutationObserver(update);
  mo.observe(err, { attributes: true, attributeFilter: ['class'] });
  mo.observe(wake, { attributes: true, attributeFilter: ['class', 'data-state'] });
  addEventListener('online', update);
  addEventListener('offline', update);
  update();
}

// Which server a typed room code belongs to: { server, code } or null for a direct room.
function roomRoute(code) {
  const list = serverList();
  if (/^[1-9][A-Z0-9]{5}$/.test(code) && +code[0] <= list.length) return { server: +code[0] - 1, code: code.slice(1) };
  if (CONFIG.serverUrl) return { server: 0, code };
  return null;
}

async function serverGame(index, action, code, open = false) {
  const name = playerName();
  const srv = serverList()[index];
  cleanup();
  app.mode = 'client';
  app.serverIdx = index;
  app.code = code ? `${index + 1}${code}` : null;
  document.body.classList.remove('is-host');
  hideNetError();
  loading(code ? `Joining room ${app.code}…` : 'Creating room…');
  app.clientNet = new ServerNet({
    onMessage: deliver,
    onClose: () => {
      if (app.reconnToast) { app.reconnToast.remove(); app.reconnToast = null; }
      if (app.mode !== 'client') return;
      toast('Lost connection to the game server.', 5000);
      leaveToMenu();
    },
    // the screen locked / the Wi-Fi blinked: it reconnects by itself and keeps your place (net.js ServerNet)
    onReconnect: (state) => {
      if (app.reconnToast) { app.reconnToast.remove(); app.reconnToast = null; }
      if (app.mode !== 'client') return;
      if (state === 'back') { toast('Reconnected', 2500); return; }
      toast('Connection lost: reconnecting…', 32000);
      app.reconnToast = $('toasts').lastElementChild;
    },
  });
  try {
    await app.clientNet.connect(srv.url, { t: action, code, name, dev: deviceId(), ...(open ? { open: true } : {}) });
  } catch (e) {
    loading(null);
    cleanup();
    showNetError(e.message || String(e));
  }
}

// ---------- connection problems ----------
// A failed host/join leaves its reason on the menu (a toast is gone before anyone reads it),
// with a button to test this Wi-Fi.
function showNetError(text) {
  $('net-error-text').textContent = text;
  $('net-error').classList.toggle('plain', /removed you|room is full/.test(text));      // (nothing wrong with the connection: no Wi-Fi check)
  $('net-error').classList.remove('hidden');
  // (it is on the home screen: go there if the join began somewhere else, and on phones scroll to it, it was below the edge)
  if (!app.mode && !app.game) { show('menu'); $('net-error').scrollIntoView({ block: 'center' }); }
}
function hideNetError() { $('net-error').classList.add('hidden'); }

let netTestRun = 0;
function openNetTest() {
  hideNetError();
  openSub('nettest');
  startNetTest();
}
async function startNetTest() {
  const run = ++netTestRun;
  const list = $('nettest-list');
  list.innerHTML = '';
  const rows = {};
  for (const s of NET_STEPS) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="mark" aria-hidden="true"></span><span class="name"></span><span class="detail"></span>';
    li.querySelector('.name').textContent = s.label;
    li.querySelector('.detail').textContent = s.what;
    list.appendChild(li);
    rows[s.id] = li;
  }
  $('nettest-verdict').classList.add('hidden');
  $('nettest-text').classList.add('hidden');
  $('nettest-run').disabled = true;
  renderNetLog();
  const marks = { ok: '✓', fail: '✕', skip: '–', wait: '', run: '' };
  const results = await runNetTest((id, state, detail) => {
    if (run !== netTestRun || !rows[id]) return;
    rows[id].dataset.state = state;
    rows[id].querySelector('.mark').textContent = marks[state] || '';
    if (detail) rows[id].querySelector('.detail').textContent = detail;
  });
  if (run !== netTestRun) return;
  const v = netVerdict(results);
  const box = $('nettest-verdict');
  box.textContent = v.text;
  box.className = `nettest-verdict ${v.good ? 'good' : 'bad'}`;
  lastCheck = netResultsText(results);
  try { localStorage.setItem('siteline-netcheck-v1', lastCheck); } catch (e) { /* storage blocked */ }
  $('nettest-run').disabled = false;
  renderNetLog();
}
let lastCheck = '';
// the saved host / join attempts (netlog.js), newest first
function renderNetLog() {
  const list = $('netlog-list');
  list.innerHTML = '';
  const entries = logEntries();
  if (!entries.length) { list.innerHTML = '<li><span class="empty">Nothing saved yet. Host or join a game and it will appear here.</span></li>'; return; }
  for (const e of entries) {
    const li = document.createElement('li');
    li.className = /failed|lost/.test(e.outcome) ? 'bad' : e.outcome === 'connected' ? 'good' : '';
    const kind = { join: 'Joined', host: 'Hosted', invite: 'Practice invite room', server: 'Game server' }[e.kind] || e.kind;
    const t = document.createElement('span'); t.textContent = `${new Date(e.at).toLocaleString()} · ${kind}${e.info && e.info.code ? ` ${e.info.code}` : ''} · ${e.outcome}`;
    li.appendChild(t);
    if (e.message) { const m = document.createElement('span'); m.className = 'msg'; m.textContent = e.message; li.appendChild(m); }
    list.appendChild(li);
  }
}
function everythingText() {
  let check = lastCheck;
  if (!check) { try { check = localStorage.getItem('siteline-netcheck-v1') || ''; } catch (e) { /* storage blocked */ } }
  return [check || '(connection check not run yet)', '', '=== Saved connection attempts (newest first) ===', logText()].join('\n');
}
// copy text; where the clipboard isn't allowed, show it in the Connection check screen to copy by hand
async function copyText(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch (e) {
    if ($('nettest').classList.contains('hidden')) openSub('nettest');
    renderNetLog();
    const ta = $('nettest-text');
    ta.value = text; ta.classList.remove('hidden'); ta.focus(); ta.select();
    toast('Select the text and copy it.');
  }
}

// ---------- host / join / practice ----------
// open: from the Open games screen: the room is on that list from the start (a room on a game server only)
async function hostGame(open = false) {
  initAudio();
  tryFullscreen();
  if (!(await ready('menus'))) return;
  if (serverList().length) {
    hideNetError();
    loading('Finding a game server…');
    const i = await pickServer(text => loading(text));
    if (i >= 0) return serverGame(i, 'create', undefined, open);
    loading(null);
    if (open) { show('menu'); showNetError('Open games need the game server, and it isn\'t answering. It may be offline, or this Wi-Fi blocks it. You can still use "Host a game" and share the code.'); return; }
    if (CONFIG.serverUrl) {
      showNetError('The game server did not answer. It may be offline, or this Wi-Fi blocks it. Try opening the server address in a new tab to check.');
      return;
    }
    toast('The game servers are offline or blocked here, so this room uses a direct connection. Friends on school Wi-Fi may not be able to join.', 9000);
  }
  if (!(await ready('server'))) return;
  const name = playerName();
  cleanup();
  app.mode = 'host';
  document.body.classList.add('is-host');
  loading('Creating room…');
  app.server = makeLocalServer(false);
  app.hostNet = new HostNet({
    onJoin: (id, n) => app.server && app.server.addPlayer(id, n),
    capacity: () => (app.server ? app.server.roomMax() : CONFIG.maxPlayers),
    onMessage: (id, m) => app.server && app.server.receive(id, m),
    onLeave: (id) => app.server && app.server.removePlayer(id),
    onError: (e) => toast(e),
  });
  hideNetError();
  try {
    app.code = await app.hostNet.open();
  } catch (e) {
    loading(null);
    cleanup();
    showNetError(e.message || String(e));
    return;
  }
  if (app.mode !== 'host') return; // cancelled
  app.server.addPlayer('host', name);
}

async function joinGame(rawCode) {
  initAudio();
  const code = normaliseCode(rawCode);
  if (code.length < 4) { toast('Enter the room code from the host.'); $('code').focus(); return; }
  tryFullscreen();
  if (!(await ready('menus'))) return;
  const route = roomRoute(code);
  if (route) {
    const srv = serverList()[route.server];
    hideNetError();
    const t0 = performance.now();
    const tick = () => loading(`Connecting to the game server… ${Math.round((performance.now() - t0) / 1000)} s`);
    tick();
    const clock = setInterval(tick, 1000);
    const ok = await wakeOne(srv.url).finally(() => clearInterval(clock));
    if (!ok) {
      loading(null);
      showNetError(`Room ${code} is on a game server (${srv.name}) that isn't answering. It may be offline, or this Wi-Fi blocks it.`);
      return;
    }
    return serverGame(route.server, 'join', route.code);
  }
  const name = playerName();
  cleanup();
  app.mode = 'client';
  app.code = code;
  document.body.classList.remove('is-host');
  hideNetError();
  loading(`Joining room ${code}…`);
  const net = app.clientNet = new ClientNet({
    onMessage: deliver,
    onStatus: (text) => { if (app.clientNet === net && !$('loading').classList.contains('hidden')) loading(text); },
    onClose: () => {
      if (app.reconnToast) { app.reconnToast.remove(); app.reconnToast = null; }
      if (app.mode !== 'client') return;
      toast('Disconnected from the host.', 5000);
      leaveToMenu();
    },
    // the screen locked / the Wi-Fi blinked: it reconnects by itself and the host keeps your seat 35 s (net.js ClientNet)
    onReconnect: (state) => {
      if (app.reconnToast) { app.reconnToast.remove(); app.reconnToast = null; }
      if (app.mode !== 'client' || app.clientNet !== net) return;
      if (state === 'back') { toast('Reconnected', 2500); return; }
      toast('Connection lost: reconnecting…', 32000);
      app.reconnToast = $('toasts').lastElementChild;
    },
  });
  try {
    // resolves once the host has answered (its welcome has already opened the lobby or the game)
    await net.connect(code, name);
  } catch (e) {
    if (app.clientNet !== net) return;   // left or started something else meanwhile
    loading(null);
    cleanup();
    forgetRoom(code);                    // that room can't be reached any more: stop offering it
    showNetError(e.message || String(e));
  }
}

// cfg: { kind: 'range' | 'match' | 'dm', map, count, behavior, side, level } — see Server.startBotGame
async function practice(cfg) {
  initAudio();
  tryFullscreen();
  need(gamePart(cfg.kind)).catch(() => {});      // (its own part comes at the same time; beginGame waits for it)
  if (!(await ready('menus', 'server'))) return;
  const name = playerName();
  cleanup();
  app.mode = 'practice';
  app.botGame = cfg.kind;
  app.tutorialOn = !!cfg.tutorial;     // (the tutorial: the range, alone, with the coach card; see tutorial.js)
  document.body.classList.add('is-host');
  app.server = makeLocalServer(cfg.kind === 'range');
  app.server.addPlayer('host', name);
  app.server.startBotGame(cfg);
  if (!app.tutorialOn) openInviteRoom();
  activityChanged();
}

// The tutorial for new players (tutorial.js): the Outpost practice range, empty and offline, with a coach card that
// walks through the basics step by step and ends with how a real match works.
function startTutorial() {
  practice({ kind: 'range', map: 'outpost', count: 0, behavior: 'still', level: 'easy', tutorial: true });
}
function updateTutorialBadge() {
  const b = $('btn-tutorial');
  if (b) b.classList.toggle('tut-new', !tutorialDone());
}

// Practice games also open a room (quietly) so friends can join with the code or link.
// If it can't be opened (offline, blocked network) practice still works, just without invites.
async function openInviteRoom() {
  if (CONFIG.serverUrl) return;
  const net = new HostNet({
    onJoin: (id, n) => app.server && app.server.addPlayer(id, n),
    capacity: () => (app.server ? app.server.roomMax() : CONFIG.maxPlayers),
    onMessage: (id, m) => app.server && app.server.receive(id, m),
    onLeave: (id) => app.server && app.server.removePlayer(id),
    onError: () => {},
    logKind: 'invite',
  });
  app.hostNet = net;
  try {
    const code = await net.open();
    if (app.hostNet !== net) { net.destroy(); return; }
    app.code = code;
    updatePauseInvite();
    activityChanged();   // friends get a Join button straight away
  } catch (e) {
    if (app.hostNet === net) { app.hostNet = null; net.destroy(); }
  }
}

function updatePauseInvite() {
  const show = (app.mode === 'practice' || !!app.warm) && !!app.code;
  $('pause-invite').classList.toggle('hidden', !show);
  if (show) $('pause-code').textContent = app.code;
}

// the Backrooms buttons show only for its testers (backroomsAllowed); for everyone else the other buttons close up.
// Checked at start-up and whenever someone logs in or out.
function hideBackrooms() {
  setPatchDetail(patchDetailAllowed());     // (the detailed patch notes: some accounts only)
  const ok = backroomsAllowed(), fpv = dronesAllowed(), dr = deathrunAllowed();
  // Deathrun: test account only (for now)
  for (const el of document.querySelectorAll('[data-mode="dr"], [data-pmode="dr"]')) el.classList.toggle('hidden', !dr);
  if (!dr && settings.practice.kind === 'dr') settings.practice.kind = 'range';
  // Blend In: open to everyone (HIDE_OPEN)
  const hdOk = hideAllowed();
  for (const el of document.querySelectorAll('[data-mode="hd"], [data-pmode="hd"]')) el.classList.toggle('hidden', !hdOk);
  if (!hdOk && settings.practice.kind === 'hd') settings.practice.kind = 'range';
  // Kingdoms: open to everyone (KINGDOMS_OPEN)
  const kd = kingdomsAllowed();
  for (const el of document.querySelectorAll('[data-mode="kd"], [data-pmode="kd"]')) el.classList.toggle('hidden', !kd);
  if (!kd && settings.practice.kind === 'kd') settings.practice.kind = 'range';
  // Board Games: open to everyone (BOARDGAMES_OPEN)
  const bgOk = boardgamesAllowed();
  for (const el of document.querySelectorAll('[data-mode="bg"], [data-pmode="bg"]')) el.classList.toggle('hidden', !bgOk);
  if (!bgOk && settings.practice.kind === 'bg') settings.practice.kind = 'range';
  // Estates: open to everyone (ESTATES_OPEN)
  const esOk = estatesAllowed();
  for (const el of document.querySelectorAll('[data-mode="es"], [data-pmode="es"]')) el.classList.toggle('hidden', !esOk);
  if (!esOk && settings.practice.kind === 'es') settings.practice.kind = 'range';
  // Hexlands: open to everyone (HEXLANDS_OPEN)
  const hxOk = hexlandsAllowed();
  for (const el of document.querySelectorAll('[data-mode="hx"], [data-pmode="hx"]')) el.classList.toggle('hidden', !hxOk);
  if (!hxOk && settings.practice.kind === 'hx') settings.practice.kind = 'range';
  for (const el of document.querySelectorAll('[data-mode="br"], [data-pmode="br"]')) el.classList.toggle('hidden', !ok);
  // FPV drones + Laser drones: the mode buttons and the Drones tab in Settings (open to everyone: DRONES_OPEN)
  for (const el of document.querySelectorAll('[data-mode="fpv"], [data-pmode="fpv"], [data-mode="lz"], [data-pmode="lz"], [data-mode="cd"], [data-pmode="cd"], .tab[data-tab="drones"], #btn-dboard')) el.classList.toggle('hidden', !fpv);
  // (lay the buttons out in rows that fit how many there are)
  for (const pick of [$('lobby').querySelector('.mode-pick'), $('practice').querySelector('.mode-pick')]) {
    const n = [...pick.children].filter(b => !b.classList.contains('hidden')).length;
    for (const c of ['four', 'five', 'six', 'seven']) pick.classList.toggle(c, c === ['four', 'five', 'six', 'seven'][Math.max(0, Math.min(3, n - 4))]);
  }
  if (!ok && settings.practice.kind === 'br') { settings.practice.kind = 'range'; if (!$('practice').classList.contains('hidden')) renderPracticeMenu(); }
  if (!fpv && (settings.practice.kind === 'fpv' || settings.practice.kind === 'lz' || settings.practice.kind === 'cd')) { settings.practice.kind = 'range'; if (!$('practice').classList.contains('hidden')) renderPracticeMenu(); }
  // (the Level choosers' test-account levels: Green Hills)
  if (!$('practice').classList.contains('hidden')) renderPracticeMenu();
}

// FPV drones: the maps to pick from, grouped (free flight / circuits / the game's other maps)
function fillDroneMaps(sel) {
  if (sel.options.length) return;
  const groups = [['Free flight', Object.keys(DRONE_MAPS).filter(id => DRONE_MAPS[id].kind === 'free')], ['Circuits (races)', Object.keys(DRONE_MAPS).filter(id => DRONE_MAPS[id].kind === 'race')], ['The game\'s other maps (free flight)', existingMaps().map(e => e.id)]];
  for (const [label, ids] of groups) {
    const g = document.createElement('optgroup');
    g.label = label;
    for (const id of ids) { const o = document.createElement('option'); o.value = id; o.textContent = droneMapName(id); g.appendChild(o); }
    sel.appendChild(g);
  }
}
function droneMapNote(id) { return DRONE_MAPS[id] ? DRONE_MAPS[id].desc : 'One of the game\'s own maps, to fly round freely.'; }

// ---------- practice menu ----------
function practiceMaps(kind, count) {
  return kind === 'dm' ? mapsFor('dm', 1 + count) : Object.keys(MAPS).filter(id => !isDmMap(id) && !isFlyMap(id));
}

// Blend In's map choice: a new random map each round, or one of the five
function fillHdMaps(sel) {
  if (sel.options.length === HD_MAP_IDS.length + 1) return;
  sel.textContent = '';
  for (const [v, t] of [['random', 'A different map each round'], ...HD_MAP_IDS.map(id => [id, `${HD_MAPS[id].name}${HD_MAPS[id].indoor ? ' (indoors)' : ''}`])]) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
}

function renderPracticeMenu() {
  const P = settings.practice;
  const el = $('practice');
  el.classList.remove('m-range', 'm-match', 'm-dm', 'm-br', 'm-fpv', 'm-dr', 'm-lz', 'm-cd', 'm-kd', 'm-bg', 'm-es', 'm-hx', 'm-hd');
  // Estates: how many bots, how good, the game's length, the short game, the Picnic Park house rule
  if (P.kind === 'es' && !estatesAllowed()) P.kind = 'range';
  $('p-esbots').value = String(Math.max(1, Math.min(5, P.esBots || 3)));
  $('p-eslevel').value = ['easy', 'normal', 'hard'].includes(P.esLevel) ? P.esLevel : 'normal';
  $('p-estime').value = String([0, 30, 60].includes(P.esTime) ? P.esTime : 0);
  $('p-esshort').checked = !!P.esShort;
  $('p-espark').checked = !!P.esPark;
  // Hexlands: how many bots (4–5 bots: the big island), how good, the turn timer
  if (P.kind === 'hx' && !hexlandsAllowed()) P.kind = 'range';
  $('p-hxbots').value = String(Math.max(1, Math.min(5, P.hxBots || 3)));
  $('p-hxlevel').value = ['easy', 'normal', 'hard'].includes(P.hxLevel) ? P.hxLevel : 'normal';
  $('p-hxturn').value = String([0, 60, 120].includes(P.hxTurn) ? P.hxTurn : 0);
  // Board Games: which game, the bot's level, the clock / move timer for the games that have one
  if (P.kind === 'bg' && !boardgamesAllowed()) P.kind = 'range';
  if (!BG_GAMES[P.bgGame]) P.bgGame = 'chess';
  renderBgPick($('p-bgpick'), P.bgGame, true, (id) => { settings.practice.bgGame = id; saveSettings(); renderPracticeMenu(); });
  $('p-bglevel').value = ['easy', 'normal', 'hard'].includes(P.bgLevel) ? P.bgLevel : 'normal';
  $('p-bgclock').value = String([0, 300, 600].includes(P.bgClock) ? P.bgClock : 0);
  $('p-bgmove').value = String(P.bgMove === 20 ? 20 : 0);
  el.querySelector('label.p-bgclock').classList.toggle('hidden', !BG_GAMES[P.bgGame].clock);
  el.querySelector('label.p-bgmove').classList.toggle('hidden', !BG_GAMES[P.bgGame].move);
  // Kingdoms: which map to build on (the ready ones)
  if (P.kind === 'em' || (P.kind === 'kd' && !kingdomsAllowed())) P.kind = 'range';     // ('em': Empires, removed in v7.7)
  if (!$('p-kdmap').options.length) for (const id of KD_MAP_IDS.filter(kdReady)) { const o = document.createElement('option'); o.value = id; o.textContent = `${KD_MAPS[id].name}: ${KD_MAPS[id].desc}`; $('p-kdmap').appendChild(o); }
  $('p-kdmap').value = kdReady(P.kdMap) ? P.kdMap : KD_MAP_IDS.find(kdReady);
  $('p-kdbots').value = String(Math.max(0, Math.min(7, P.kdBots ?? 3)));
  $('p-kdlevel').value = ['easy', 'normal', 'hard'].includes(P.kdLevel) ? P.kdLevel : 'normal';
  el.querySelectorAll('.p-kdlv').forEach(e => e.classList.toggle('hidden', !(P.kdBots ?? 3)));
  if ((P.kind === 'fpv' || P.kind === 'lz' || P.kind === 'cd') && !dronesAllowed()) P.kind = 'range';
  // Carts vs Drones: players a team (you + bots, against bots), the side you start on, rounds a side
  $('p-cdsize').value = String(Math.max(1, Math.min(4, P.cdSize || 2)));
  $('p-cdside').value = P.cdSide === 'drones' ? 'drones' : 'carts';
  $('p-cdhalf').value = String([1, 2, 3].includes(P.cdHalf) ? P.cdHalf : 2);
  // Laser drones: how many bot drones, how many rounds
  $('p-lzbots').value = String(Math.max(1, Math.min(5, P.lzBots || 3)));
  $('p-lzrounds').value = String([3, 5, 8].includes(P.lzRounds) ? P.lzRounds : 5);
  // Blend In: Task mode or Gem grab, the map (or a new random one each round), how many bots, rounds
  if (P.kind === 'hd' && !hideAllowed()) P.kind = 'range';
  fillHdMaps($('p-hdmap'));
  $('p-hdmode').value = HD_MODES[P.hdMode] ? P.hdMode : 'task';
  $('p-hdmap').value = P.hdMap === 'random' || HD_MAPS[P.hdMap] ? P.hdMap : 'random';
  $('p-hdbots').value = String(Math.max(1, Math.min(5, P.hdBots || 3)));
  $('p-hdrounds').value = String(HD.rounds.includes(P.hdRounds) ? P.hdRounds : 5);
  if (P.kind === 'dr' && !deathrunAllowed()) P.kind = 'range';
  // Deathrun: learn a course (which one), or run against the bot Killer (bot runners, rounds)
  el.classList.toggle('dr-learn', !!P.drLearn);
  const drIds = [...DR_MAP_IDS, ...(drTestAllowed() ? DR_TEST_MAP_IDS : [])];
  if ($('p-drmap').options.length !== drIds.length + 1) {
    $('p-drmap').textContent = '';
    for (const [v, t] of [['random', 'A random course'], ...drIds.map(id => [id, DR_MAPS[id].name + (DR_MAPS[id].test ? ' (test)' : '')])]) { const o = document.createElement('option'); o.value = v; o.textContent = t; $('p-drmap').appendChild(o); }
  }
  $('p-drlearn').checked = !!P.drLearn;
  $('p-drmap').value = P.drMap === 'random' || drMapOk(P.drMap) ? P.drMap : 'random';
  $('p-drbots').value = String(Math.max(0, Math.min(4, P.drBots ?? 2)));
  $('p-drrounds').value = String(DR.rounds.includes(P.drRounds) ? P.drRounds : 10);
  if (!document.querySelector(`.pmode-btn[data-pmode="${P.kind}"]`)) P.kind = 'range';      // (a saved choice of a mode that has been removed)
  el.classList.add(`m-${P.kind}`);
  el.classList.toggle('bots-on', !!P.bots);
  for (const b of document.querySelectorAll('.pmode-btn')) b.classList.toggle('selected', b.dataset.pmode === P.kind);
  const count = P.kind === 'dm' ? P.dmCount : P.count;
  const slider = $('p-count');
  slider.max = P.kind === 'dm' ? RULES.dm.maxPlayers - 1 : 8;
  slider.value = count;
  $('p-count-out').textContent = count;
  const maps = practiceMaps(P.kind, count);
  const cur = P.kind === 'dm' ? P.dmMap : P.map;
  const sel = $('p-map');
  sel.innerHTML = '';
  for (const id of maps) {
    const o = document.createElement('option');
    const def = MAPS[id];
    o.value = id;
    o.textContent = def.sizes ? `${def.name} (${dmVariant(1 + count) === 'large' ? 'large' : 'small'})` : def.name;
    sel.appendChild(o);
  }
  sel.value = maps.includes(cur) ? cur : maps[0];
  $('p-bots').checked = !!P.bots;
  $('p-sprayguide').checked = P.sprayGuide !== false;
  $('p-behavior').value = P.behavior;
  $('p-side').value = P.side;
  $('p-level').value = P.level;
  $('p-level-label').textContent = P.kind === 'br' ? 'Difficulty' : 'Bot difficulty';
  // FPV drones: the map (free flight, a circuit, or another map), laps for a circuit, the way you fly
  fillDroneMaps($('p-fpvmap'));
  $('p-fpvmap').value = P.fpvMap && (DRONE_MAPS[P.fpvMap] || existingMaps().some(e => e.id === P.fpvMap)) ? P.fpvMap : 'meadow';
  $('p-fpvlaps').value = String(P.fpvLaps || 3);
  $('p-fpvlaps').closest('label').classList.toggle('hidden', droneKind($('p-fpvmap').value) !== 'race');
  $('p-fpvnote').textContent = droneMapNote($('p-fpvmap').value);
  $('p-fpvfly').value = droneSettings(settings).fly;
  $('p-night').checked = !!P.night;
  // Levels 1 and 2: each locked until you escaped the one before
  const l1 = P.kind === 'br' && level1Allowed(), open = level1Unlocked(), open2 = level2Unlocked();
  document.querySelector('.p-stageopt').classList.toggle('hidden', !l1);
  if (!l1 || (P.stage === 1 && !open) || (P.stage === 2 && !open2)) P.stage = 0;
  $('p-stage').options[1].disabled = !open;
  $('p-stage').options[1].textContent = open ? 'Level 1: the garage' : 'Level 1: locked';
  $('p-stage').options[2].disabled = !open2;
  $('p-stage').options[2].textContent = stageName(2, open2);
  // the Courtyard: open to everyone (the galleries layout: test account only), locked until Level 1 is escaped
  // (two layouts: as in the owner's photo, and the first version with galleries)
  for (const v of [3, 4]) {
    const o = $('p-stage').querySelector(`option[value="${v}"]`);
    o.hidden = v === 4 ? !galleriesAllowed() : !courtyardAllowed(); o.disabled = !courtyardOpen(); o.textContent = stageName(v, courtyardOpen());
  }
  if ((P.stage === 3 || P.stage === 4) && !courtyardOpen()) P.stage = 0;
  if (P.stage === 4 && !galleriesAllowed()) P.stage = 3;
  // Green Hills: only where it is allowed (everyone since v4.6), locked until the Poolrooms are escaped
  { const o = $('p-stage').querySelector('option[value="5"]'); o.hidden = !greenhillsAllowed(); o.disabled = !greenhillsOpen(); o.textContent = stageName(5, greenhillsOpen()); }
  if (P.stage === 5 && !greenhillsOpen()) P.stage = 0;
  const ghLocked = l1 && open2 && greenhillsAllowed() && !greenhillsOpen();
  $('p-stage-note').textContent = !open ? 'Level 1 is locked: escape Level 0 first.' : ghLocked ? 'Green Hills is locked: escape the Poolrooms first.' : `The Poolrooms${courtyardAllowed() ? ' and the Courtyard are' : ' are'} locked: escape Level 1 first.`;
  $('p-stage-note').classList.toggle('hidden', !l1 || (open2 && !ghLocked));
  $('p-stage').value = String(P.stage || 0);
}

function bindPracticeMenu() {
  const P = () => settings.practice;
  const save = () => { saveSettings(); renderPracticeMenu(); };
  for (const b of document.querySelectorAll('.pmode-btn')) b.addEventListener('click', () => { P().kind = b.dataset.pmode; save(); });
  $('p-map').addEventListener('change', e => { if (P().kind === 'dm') P().dmMap = e.target.value; else P().map = e.target.value; save(); });
  $('p-bots').addEventListener('change', e => { P().bots = e.target.checked; save(); });
  $('p-sprayguide').addEventListener('change', e => { P().sprayGuide = e.target.checked; save(); });
  $('p-count').addEventListener('input', e => { if (P().kind === 'dm') P().dmCount = Number(e.target.value); else P().count = Number(e.target.value); save(); });
  $('p-fpvmap').addEventListener('change', e => { P().fpvMap = e.target.value; save(); });
  $('p-hdmode').addEventListener('change', e => { P().hdMode = e.target.value; save(); });
  $('p-hdmap').addEventListener('change', e => { P().hdMap = e.target.value; save(); });
  $('p-hdbots').addEventListener('change', e => { P().hdBots = Number(e.target.value) || 3; save(); });
  $('p-hdrounds').addEventListener('change', e => { P().hdRounds = Number(e.target.value) || 5; save(); });
  $('p-drlearn').addEventListener('change', e => { P().drLearn = e.target.checked; save(); });
  $('p-drmap').addEventListener('change', e => { P().drMap = e.target.value; save(); });
  $('p-drbots').addEventListener('change', e => { P().drBots = Number(e.target.value) || 0; save(); });
  $('p-drrounds').addEventListener('change', e => { P().drRounds = Number(e.target.value) || 10; save(); });
  $('p-kdmap').addEventListener('change', e => { P().kdMap = e.target.value; save(); });
  $('p-kdbots').addEventListener('change', e => { P().kdBots = Number(e.target.value) || 0; save(); document.querySelectorAll('.p-kdlv').forEach(x => x.classList.toggle('hidden', !P().kdBots)); });
  $('p-kdlevel').addEventListener('change', e => { P().kdLevel = e.target.value; save(); });
  $('p-bglevel').addEventListener('change', e => { P().bgLevel = e.target.value; save(); });
  $('p-bgclock').addEventListener('change', e => { P().bgClock = Number(e.target.value) || 0; save(); });
  $('p-bgmove').addEventListener('change', e => { P().bgMove = Number(e.target.value) || 0; save(); });
  $('p-esbots').addEventListener('change', e => { P().esBots = Number(e.target.value) || 3; save(); });
  $('p-eslevel').addEventListener('change', e => { P().esLevel = e.target.value; save(); });
  $('p-estime').addEventListener('change', e => { P().esTime = Number(e.target.value) || 0; save(); });
  $('p-esshort').addEventListener('change', e => { P().esShort = e.target.checked; save(); });
  $('p-espark').addEventListener('change', e => { P().esPark = e.target.checked; save(); });
  $('p-hxbots').addEventListener('change', e => { P().hxBots = Number(e.target.value) || 3; save(); });
  $('p-hxlevel').addEventListener('change', e => { P().hxLevel = e.target.value; save(); });
  $('p-hxturn').addEventListener('change', e => { P().hxTurn = Number(e.target.value) || 0; save(); });
  $('p-fpvlaps').addEventListener('change', e => { P().fpvLaps = Number(e.target.value) || 3; save(); });
  $('p-lzbots').addEventListener('change', e => { P().lzBots = Number(e.target.value) || 3; save(); });
  $('p-lzrounds').addEventListener('change', e => { P().lzRounds = Number(e.target.value) || 5; save(); });
  $('p-cdsize').addEventListener('change', e => { P().cdSize = Number(e.target.value) || 2; save(); });
  $('p-cdside').addEventListener('change', e => { P().cdSide = e.target.value; save(); });
  $('p-cdhalf').addEventListener('change', e => { P().cdHalf = Number(e.target.value) || 2; save(); });
  $('p-fpvfly').addEventListener('change', e => { settings.drone = { ...droneSettings(settings), fly: e.target.value }; save(); });
  $('p-behavior').addEventListener('change', e => { P().behavior = e.target.value; save(); });
  $('p-side').addEventListener('change', e => { P().side = e.target.value; save(); });
  $('p-level').addEventListener('change', e => { P().level = e.target.value; save(); });
  $('p-night').addEventListener('change', e => { P().night = e.target.checked; save(); });
  $('p-stage').addEventListener('change', e => { P().stage = Number(e.target.value) || 0; save(); });
  $('p-start').addEventListener('click', () => {
    const p = P();
    if (p.kind === 'lz') {
      if (!dronesAllowed()) return;
      practice({ kind: 'lz', bots: Math.max(1, Math.min(5, p.lzBots || 3)), rounds: [3, 5, 8].includes(p.lzRounds) ? p.lzRounds : 5, level: p.level });
      return;
    }
    if (p.kind === 'cd') {
      if (!dronesAllowed()) return;
      practice({ kind: 'cd', size: Math.max(1, Math.min(4, p.cdSize || 2)), side: p.cdSide === 'drones' ? 'drones' : 'carts', half: [1, 2, 3].includes(p.cdHalf) ? p.cdHalf : 2, level: p.level });
      return;
    }
    if (p.kind === 'bg') {
      if (!boardgamesAllowed()) return;
      const g = BG_GAMES[p.bgGame] ? p.bgGame : 'chess', G = BG_GAMES[g];
      practice({ kind: 'bg', game: g, level: ['easy', 'normal', 'hard'].includes(p.bgLevel) ? p.bgLevel : 'normal', bots: 1, clock: G.clock ? p.bgClock | 0 : 0, move: G.move ? p.bgMove | 0 : 0 });
      return;
    }
    if (p.kind === 'es') {
      if (!estatesAllowed()) return;
      practice({ kind: 'es', bots: Math.max(1, Math.min(5, p.esBots || 3)), level: ['easy', 'normal', 'hard'].includes(p.esLevel) ? p.esLevel : 'normal', time: [0, 30, 60].includes(p.esTime) ? p.esTime : 0, short: !!p.esShort, park: !!p.esPark });
      return;
    }
    if (p.kind === 'hx') {
      if (!hexlandsAllowed()) return;
      practice({ kind: 'hx', bots: Math.max(1, Math.min(5, p.hxBots || 3)), level: ['easy', 'normal', 'hard'].includes(p.hxLevel) ? p.hxLevel : 'normal', turn: [0, 60, 120].includes(p.hxTurn) ? p.hxTurn : 0 });
      return;
    }
    if (p.kind === 'kd') {
      if (!kingdomsAllowed()) return;
      const bots = Math.max(0, Math.min(7, p.kdBots ?? 3));
      practice({ kind: 'kd', map: kdReady(p.kdMap) ? p.kdMap : KD_MAP_IDS.find(kdReady), sandbox: !bots, bots, level: ['easy', 'normal', 'hard'].includes(p.kdLevel) ? p.kdLevel : 'normal' });
      return;
    }
    if (p.kind === 'fpv') {
      if (!dronesAllowed()) return;
      practice({ kind: 'fpv', map: $('p-fpvmap').value || 'meadow', laps: p.fpvLaps || 3 });
      return;
    }
    if (p.kind === 'hd') {
      if (!hideAllowed()) return;
      practice({ kind: 'hd', mode: HD_MODES[p.hdMode] ? p.hdMode : 'task', map: HD_MAPS[p.hdMap] ? p.hdMap : 'random', bots: Math.max(1, Math.min(5, p.hdBots || 3)), rounds: HD.rounds.includes(p.hdRounds) ? p.hdRounds : 5, level: p.level });
      return;
    }
    if (p.kind === 'dr') {
      if (!deathrunAllowed()) return;
      practice({ kind: 'dr', learn: !!p.drLearn, map: p.drLearn && drMapOk(p.drMap) ? p.drMap : 'random', bots: p.drBots ?? 2, rounds: p.drRounds || 10, level: p.level });
      return;
    }
    const maps = practiceMaps(p.kind, p.kind === 'dm' ? p.dmCount : p.count);
    const map = $('p-map').value || maps[0];
    const side = p.side === 'random' ? (Math.random() < 0.5 ? 'atk' : 'def') : p.side;
    practice({
      kind: p.kind, map, level: p.level, behavior: p.behavior, side, night: !!p.night,
      stage: p.kind === 'br' && level1Allowed() && ((p.stage === 1 && level1Unlocked()) || (p.stage === 2 && level2Unlocked()) || (p.stage === 3 && courtyardOpen()) || (p.stage === 4 && courtyardOpen() && galleriesAllowed()) || (p.stage === 5 && greenhillsOpen())) ? p.stage : 0,
      l1: level1Allowed(),          // (escaping Level 0 then carries straight on into Level 1, and Level 1 into the Poolrooms)
      l2: level1Allowed() && level2Unlocked(),
      l3: courtyardOpen(),          // (starting in the Courtyard: once Level 1 is escaped)
      cyOk: level1Allowed() && courtyardAllowed(),      // (the garage's lift then carries the run on into the Courtyard)
      cyGal: galleriesAllowed(),    // (its galleries version: the test account only)
      ghOk: level1Allowed() && greenhillsAllowed(),      // (escaping the Poolrooms carries the run on into Green Hills)
      l5: greenhillsOpen(),         // (starting in Green Hills: once the Poolrooms are escaped)
      count: p.kind === 'dm' ? p.dmCount : (p.bots ? p.count : 0),
    });
  });
}

function cleanup() {
  stopWarm();
  if (app.replay || app.opening) { closeReplay(false); show('menu'); }
  app.rec = null;
  app.starting = null;
  app.turn = null;           // (Cancel while a part was still loading)
  gameLoading(null);
  endGame();
  if (app.server) { app.server.destroy(); app.server = null; }
  if (app.hostNet) { app.hostNet.destroy(); app.hostNet = null; }
  if (app.clientNet) { app.clientNet.destroy(); app.clientNet = null; }
  app.mode = null; app.myId = null; app.roster = []; app.code = null; app.botGame = null; app.serverIdx = null;
  app.tutorialOn = false;
  updatePauseInvite();
}

// ---------- rejoin ----------
// The last room you were in as a guest is remembered on this device for half an hour, so after
// leaving (or losing the connection) the menu offers to go straight back in.
const LAST_ROOM = 'siteline-lastroom';
function rememberRoom() {
  if (!app.code) return;
  try { localStorage.setItem(LAST_ROOM, JSON.stringify({ code: app.code, t: Date.now() })); } catch (e) { /* storage unavailable */ }
}
function forgetRoom(code) {
  try {
    const r = JSON.parse(localStorage.getItem(LAST_ROOM) || 'null');
    if (!code || (r && r.code === code)) localStorage.removeItem(LAST_ROOM);
  } catch (e) { /* ignore */ }
  updateRejoin();
}
function lastRoom() {
  try {
    const r = JSON.parse(localStorage.getItem(LAST_ROOM) || 'null');
    return r && r.code && Date.now() - r.t < 30 * 60 * 1000 ? r.code : null;
  } catch (e) { return null; }
}
function updateRejoin() {
  const code = lastRoom(), btn = $('btn-rejoin');
  btn.classList.toggle('hidden', !code);
  if (code) (btn.querySelector('.ui-ml') || btn).textContent = `Rejoin your last game (${code})`;
}

// ---------- updating by itself (update.js) ----------
// Where the player is, for update.js: the home screen and a game-server (or direct-room guest) lobby may update
// (the room is joined again right after); a match, practice or hosting a direct room waits; anything else open
// (another menu screen, loading, the pause / results / case screens, a friend's invite pop-up) waits quietly.
function updateSpot() {
  const open = (id) => { const e = $(id); return !!e && !e.classList.contains('hidden'); };
  if (app.game || app.starting || app.replay || app.opening) return { kind: 'wait', why: 'game' };
  if (open('loading') || open('game-loading') || open('over') || open('pause') || open('case-open') || open('invite-pop')) return null;
  if (!app.mode) return open('menu') ? { kind: 'menu' } : null;
  if (open('lobby')) return app.mode === 'client' && app.code ? { kind: 'room', code: app.code } : { kind: 'wait', why: 'host' };
  return null;
}

function startAutoUpdate() {
  const upd = initAutoUpdate({
    version: window.SITELINE_NUMBER,
    spot: updateSpot,
    // no goodbye to the room: the seat stays held for 35 s and the same name takes it back after the reload
    beforeReload: () => { app.updating = true; },
    notice: (text) => {
      const el = document.createElement('div');
      el.className = 'toast update-note';
      el.textContent = text;
      $('toasts').appendChild(el);
      return { set: (t) => { el.textContent = t; }, remove: () => el.remove() };
    },
    toast,
  });
  if (upd.updated) toast(`Updated to version ${upd.updated}`, 4000);
  if (upd.rejoin) joinGame(upd.rejoin);
}

function leaveToMenu() {
  cleanup();
  $('pause').classList.add('hidden');
  $('over').classList.add('hidden');
  loading(null);
  show('menu');
  updateRejoin();
  activityChanged();
}

// ---------- lobby ----------
function showLobby() {
  show('lobby');
  renderLobby();
  activityChanged();
}

// what friends see next to your name (friends.js)
function activityText() {
  if (app.warm) return 'In a lobby';
  if (app.game && app.game.lz) return 'Playing Laser drones';
  if (app.game && app.game.cd) return 'Playing Carts vs Drones';
  if (app.game && app.game.fpvMode) return 'Flying FPV drones';
  if (app.game && app.game.drMode) return 'Playing Deathrun';
  if (app.game && app.game.hdMode) return 'Playing Blend In';
  if (app.game && app.game.kdMode) return 'Playing Kingdoms';
  if (app.game && app.game.esMode) return 'Playing Estates';
  if (app.game && app.game.hxMode) return 'Playing Hexlands';
  if (app.game && app.game.bgMode) return `Playing ${(BG_NAMES[app.game.game] || 'a board game').replace(/^(Chess|Checkers|Battleship)$/, m => m.toLowerCase())}`;
  if (app.mode === 'practice') return app.botGame === 'range' ? 'At the practice range' : app.botGame === 'br' ? 'In the Backrooms' : 'Playing against bots';
  if (app.game) return app.lobby.mode === 'dm' ? 'In a deathmatch' : app.lobby.mode === 'br' ? 'In the Backrooms' : 'In a 2v2 match';
  if (app.mode === 'host' || app.mode === 'client') return 'In a lobby';
  return 'In the menu';
}

function drawMapPreview(canvas, def) {
  canvas.width = canvas.height = 192;
  const g = canvas.getContext('2d');
  g.fillStyle = '#0b0c0e'; g.fillRect(0, 0, 192, 192);
  drawMinimap(canvas, new World(def));
}

function renderMapCards() {
  const wrap = $('map-cards');
  const isHost = isLeader();
  if (!wrap.children.length) {
    for (const [id, def] of Object.entries(MAPS)) {
      if (isFlyMap(id)) continue;      // (only drones fly there: never a card)
      const b = document.createElement('button');
      b.className = 'map-card';
      b.dataset.map = id;
      const c = document.createElement('canvas');
      drawMapPreview(c, resolveMap(id, 'large'));
      const info = document.createElement('div');
      info.innerHTML = `<b></b><span></span>`;
      info.querySelector('b').textContent = def.name;
      info.querySelector('span').textContent = def.description;
      if (def.sizes) {
        const sz = document.createElement('small');
        sz.className = 'map-size';
        info.appendChild(sz);
      }
      b.append(c, info);
      b.addEventListener('click', () => sendToServer({ t: 'settings', map: id }));
      wrap.appendChild(b);
    }
  }
  const mode = app.lobby.mode || 'wingman';
  const n = humans().length;
  const fits = mapsFor(mode, n);
  for (const b of wrap.children) {
    b.classList.toggle('hidden', !fits.includes(b.dataset.map));
    b.classList.toggle('selected', b.dataset.map === app.lobby.map);
    b.disabled = !isHost;
    const sz = b.querySelector('.map-size');
    if (sz) {
      const v = dmVariant(n), [w, d] = MAPS[b.dataset.map].sizes[v];
      sz.textContent = n >= 2 && n !== 3 && n <= RULES.dm.maxPlayers ? `${v === 'large' ? 'Large' : 'Small'} version for ${n} players (${w} × ${d} m)` : `Small for 2 players, large for 4 to ${RULES.dm.maxPlayers}`;
    }
  }
}

function humans() { return app.roster.filter(p => !p.dummy); }

// ---------- the room: open to everyone or not, and removing a player ----------
// Both are the leader's (server.js 'openRoom' / 'kick'). A game server from before v14.5 doesn't know them: settings.open is
// missing there, so nothing shows. Only rooms on a game server can be open: a direct room isn't on any list.
const roomTools = () => typeof app.lobby.open === 'boolean';
const canOpen = () => roomTools() && app.mode === 'client' && app.serverIdx != null;
const setOpen = (on) => sendToServer({ t: 'openRoom', on });
// a Remove button for one player: the first tap asks "Sure?", the second within 4 s does it
let kickAsk = null;
function removeButton(p) {
  if (!isLeader() || !roomTools() || p.id === app.myId || p.bot || p.dummy) return null;
  const b = document.createElement('button');
  const sure = () => !!kickAsk && kickAsk.id === p.id && performance.now() < kickAsk.until;
  const paint = () => { b.textContent = sure() ? 'Sure?' : 'Remove'; b.className = `${sure() ? 'danger' : 'ghost'} small kick`; };
  b.type = 'button';
  b.setAttribute('aria-label', `Remove ${p.name} from the room`);
  b.addEventListener('click', () => {
    if (sure()) { kickAsk = null; b.disabled = true; sendToServer({ t: 'kick', id: p.id }); return; }
    kickAsk = { id: p.id, until: performance.now() + 4000 };
    paint();
    setTimeout(() => { if (b.isConnected) paint(); }, 4050);
  });
  paint();
  return b;
}
// the pause menu's "Players" part: only for the leader, with somebody else in the room (or a room that can be opened)
function renderPauseRoom() {
  if ($('pause').classList.contains('hidden')) return;
  const others = humans().filter(p => p.id !== app.myId && !p.bot), box = $('pause-room');
  const on = !!app.game && !app.tutorial && isLeader() && roomTools() && (others.length > 0 || canOpen());
  box.classList.toggle('hidden', !on);
  if (!on) return;
  $('pause-roomsum').textContent = `Players: ${others.length + 1}${canOpen() && app.lobby.open ? ' · open game' : ''}`;
  $('pause-openrow').classList.toggle('hidden', !canOpen());
  $('pause-openbox').checked = !!app.lobby.open;
  const key = others.map(p => `${p.id} ${p.name}`).join('\n');
  if ($('pause-people').dataset.key === key) return;      // (the same people: a button being pressed stays under the finger)
  $('pause-people').dataset.key = key;
  $('pause-people').replaceChildren(...others.map(p => { const li = document.createElement('li'), n = document.createElement('span'); n.textContent = p.name; li.append(n, removeButton(p)); return li; }));
}
// waiting in a lobby: say who came in, and show it in the tab's title while you are looking at something else
let titleWas = '';
function someoneJoined(roster) {
  if (app.mode === 'practice' || !app.myId || !app.roster.length || (!app.warm && (app.game || app.starting || $('lobby').classList.contains('hidden')))) return;
  const had = new Set(app.roster.map(p => p.id)), alone = humans().length < 2;
  const fresh = roster.filter(p => !p.dummy && !p.bot && !had.has(p.id) && p.id !== app.myId);
  if (!fresh.length) return;
  // (warming up on your own in your own room: back to the lobby, you are the one who starts the match)
  const W = alone && isLeader() ? app.warm : null;
  for (const p of fresh) toast(`${p.name} joined${W && p === fresh[0] ? '. Back to the lobby in 5 seconds.' : ''}`, W ? 5000 : undefined);
  if (W && !W.back) W.back = setTimeout(() => { W.back = 0; if (app.warm === W && humans().length > 1) warmToLobby(); }, 5000);
  if (audio && audio.playCue) audio.playCue('count');
  if (document.hidden) {
    if (!titleWas) { titleWas = document.title; document.addEventListener('visibilitychange', () => { document.title = titleWas; titleWas = ''; }, { once: true }); }
    document.title = `${fresh[0].name} joined · SITELINE`;
  }
}

// ---------- open games: what the list says about a room (opengames.js) ----------
const OPEN_MODES = ['wingman', 'dm', 'br', 'fpv', 'lz', 'cd', 'dr', 'hd', 'bg', 'es', 'hx', 'kd'];
const BR_STAGES = ['Level 0: the yellow rooms', 'Level 1: the garage', 'Level 2: The Poolrooms', 'The Courtyard', 'The Courtyard', 'Green Hills'];
// joining a game that is already on, by mode
const JOIN_NOW = { dm: 'you play straight away', fpv: 'you fly straight away', wingman: 'you play from the next round', lz: 'you play from the next round', cd: 'you play from the next round', dr: 'you play from the next round', hd: 'you play from the next round' };
function describeRoom(r) {
  const what = r.what, map = (id) => (Object.hasOwn(MAPS, id) ? MAPS[id].name : '');
  const detail = r.mode === 'wingman' || r.mode === 'dm' ? map(String(what)) : r.mode === 'br' ? BR_STAGES[what] || '' : r.mode === 'fpv' ? (Object.hasOwn(DRONE_MAPS, String(what)) ? droneMapName(what) : map(String(what))) : '';
  const now = r.mode === 'br' ? (what === 2 ? 'you watch until they start again' : 'you join them inside') : JOIN_NOW[r.mode] || 'you watch until the next game';
  return {
    title: r.mode === 'br' ? 'The Backrooms' : r.mode === 'bg' && Object.hasOwn(BG_NAMES, String(what)) ? BG_NAMES[what] : MODE_NAMES[r.mode],
    detail, state: r.on ? `Playing now: ${now}` : 'Waiting to start',
  };
}
// playing Practice by yourself (not the tutorial, no friend in it): then a room waiting for players is worth telling about
const playingAlone = () => settings.openTell !== false && app.mode === 'practice' && !!app.game && !app.tutorialOn && !humans().some(p => p.id !== app.myId && !p.bot);
function renderPauseOffer() {
  const r = playingAlone() ? waiting() : null, b = $('btn-pause-open');
  b.classList.toggle('hidden', !r);
  if (!r) return;
  b.dataset.code = r.code;
  b.textContent = `Join ${r.host}: ${describeRoom(r).title} (${r.n} / ${r.max})`;
}
async function joinOffer() {
  const b = $('btn-pause-open'), code = b.dataset.code;
  b.disabled = true;
  const there = await stillOpen(code).finally(() => { b.disabled = false; });
  if (!there) { toast('That game is full or closed now.'); renderPauseOffer(); return; }
  leaveToMenu();
  joinGame(code);
}
function bindOpenGames() {
  $('btn-pause-open').addEventListener('click', joinOffer);
  initOpenGames({
    servers: () => serverList().map((s, index) => ({ index, url: s.url, up: stateOf(s.url).up })),
    wake: () => pickServer().catch(() => -1),
    modes: OPEN_MODES, describe: describeRoom,
    join: (code) => joinGame(code),
    host: () => hostGame(true),
    isOpen: () => !$('opengames').classList.contains('hidden'),
    onMenu: () => !app.mode && !$('menu').classList.contains('hidden'),
    alone: playingAlone, offer: renderPauseOffer,
    found: (r) => toast(`${r.host} is waiting for players: ${describeRoom(r).title}, ${r.n} of ${r.max}. ${settings.touch ? 'Open the menu' : 'Press Esc'} to join.`, 7000),
  });
  $('btn-open').addEventListener('click', async () => { if (await ready('menus')) { openSub('opengames'); openOpenGames(); } });
  $('btn-open').classList.toggle('hidden', !serverList().length);
  for (const id of ['lobby-openbox', 'pause-openbox']) $(id).addEventListener('change', e => setOpen(e.target.checked));
}

// the lobby's drone maps: the six drone maps as cards, then the game's other maps as a list
function renderDroneLobby(on) {
  const wrap = $('fpv-maps');
  if (!on) return;
  if (!wrap.children.length) {
    for (const id of Object.keys(DRONE_MAPS).filter(i => DRONE_MAPS[i].kind !== 'laser' && DRONE_MAPS[i].kind !== 'cart')) {
      const d = DRONE_MAPS[id];
      const b = document.createElement('button');
      b.className = 'map-card fpv-card';
      b.dataset.fpvmap = id;
      b.innerHTML = '<div><b></b><small class="map-size"></small><span></span></div>';
      b.querySelector('b').textContent = d.name;
      b.querySelector('small').textContent = d.kind === 'race' ? 'Circuit' : 'Free flight';
      b.querySelector('span').textContent = d.desc;
      b.addEventListener('click', () => sendToServer({ t: 'settings', fpvMap: id }));
      wrap.appendChild(b);
    }
    fillDroneMaps($('lobby-fpvother'));
    // (the other list only offers the game's other maps)
    for (const g of [...$('lobby-fpvother').querySelectorAll('optgroup')].slice(0, 2)) g.remove();
    const none = document.createElement('option'); none.value = ''; none.textContent = 'Or fly round one of the game\'s other maps…';
    $('lobby-fpvother').prepend(none);
  }
  const cur = app.lobby.fpvMap || 'meadow';
  for (const b of wrap.children) { b.classList.toggle('selected', b.dataset.fpvmap === cur); b.disabled = !isLeader(); }
  $('lobby-fpvother').value = DRONE_MAPS[cur] ? '' : cur;
  $('lobby-fpvother').disabled = !isLeader();
  $('lobby-fpvlaps').value = String(app.lobby.fpvLaps || 3);
  $('lobby-fpvlaps').disabled = !isLeader();
  $('lobby-fpvlaps').closest('label').classList.toggle('hidden', droneKind(cur) !== 'race');
}

function renderLobby() {
  if ($('lobby').classList.contains('hidden')) return;
  document.body.classList.toggle('is-host', isLeader());
  $('room-code').textContent = app.code || '-----';
  // open to everyone: the leader's switch; the others only see it while it is on
  $('lobby-openrow').classList.toggle('hidden', !canOpen() || (!isLeader() && !app.lobby.open));
  $('lobby-openbox').checked = !!app.lobby.open;
  $('lobby-openbox').disabled = !isLeader();
  $('lobby-opentext').textContent = app.lobby.open ? 'Anyone can find this room under Open games and join. People playing Practice alone are told about it too.' : 'Only people with the code can join. Tick this to let anyone find it.';
  $('warm-text').textContent = `Shoot targets on the practice range. ${!isLeader() ? 'When the host starts, you go straight into the match.' : humans().length < 2 ? 'You come back here as soon as somebody joins.' : 'Come back here when you want to start.'}`;
  const dm = app.lobby.mode === 'dm', br = app.lobby.mode === 'br', fpv = app.lobby.mode === 'fpv', dr = app.lobby.mode === 'dr', lz = app.lobby.mode === 'lz', kd = app.lobby.mode === 'kd', cd = app.lobby.mode === 'cd';
  // Carts vs Drones: two teams (Orange starts in the carts), rounds a side (the leader picks)
  $('lobby').classList.toggle('cd', cd);
  $('lobby-cdhalf').value = String([1, 2, 3].includes(app.lobby.cdHalf) ? app.lobby.cdHalf : 2);
  $('lobby-cdhalf').disabled = !isLeader();
  for (const [t, a, b] of [['atk', 'Orange', 'drives first'], ['def', 'Blue', 'flies first']]) {
    const h = document.querySelector(`.teams .team.${t} h3`), j = document.querySelector(`.team-join[data-team="${t}"]`);
    if (!h.dataset.orig) { h.dataset.orig = h.innerHTML; j.dataset.orig = j.textContent; }
    h.innerHTML = cd ? `${a} <small>${b}</small>` : h.dataset.orig;
    j.textContent = cd ? `Join ${a}` : j.dataset.orig;
  }
  // Kingdoms: the host's game tells the room whether this host may play it; everyone votes for the map
  if (isLeader() && !!app.lobby.kdOk !== kingdomsAllowed()) sendToServer({ t: 'settings', kdOk: kingdomsAllowed() });
  $('lobby').classList.toggle('kd', kd);
  if (kd) renderKdVote();
  // Estates: the host's game tells the room it may play it; the leader picks its options
  const es = app.lobby.mode === 'es';
  if (isLeader() && !!app.lobby.esOk !== estatesAllowed()) sendToServer({ t: 'settings', esOk: estatesAllowed() });
  $('lobby').classList.toggle('es', es);
  if (es) {
    $('lobby-estime').value = String(app.lobby.esTime || 0);
    $('lobby-esturn').value = String(app.lobby.esTurn || 0);
    $('lobby-esshort').checked = !!app.lobby.esShort;
    $('lobby-espark').checked = !!app.lobby.esPark;
    for (const id of ['lobby-estime', 'lobby-esturn', 'lobby-esshort', 'lobby-espark']) $(id).disabled = !isLeader();
  }
  // Hexlands: the same, with its turn timer
  const hxl = app.lobby.mode === 'hx';
  if (isLeader() && !!app.lobby.hxOk !== hexlandsAllowed()) sendToServer({ t: 'settings', hxOk: hexlandsAllowed() });
  $('lobby').classList.toggle('hx', hxl);
  if (hxl) { $('lobby-hxturn').value = String(app.lobby.hxTurn || 0); $('lobby-hxturn').disabled = !isLeader(); }
  // Board Games: the host's game tells the room it may play them; the leader picks the game and its options
  const bg = app.lobby.mode === 'bg';
  if (isLeader() && !!app.lobby.bgOk !== boardgamesAllowed()) sendToServer({ t: 'settings', bgOk: boardgamesAllowed() });
  $('lobby').classList.toggle('bg', bg);
  document.querySelector('#lobby .lobby-settings .eyebrow').textContent = bg ? 'Game' : es ? 'Estates' : hxl ? 'Hexlands' : 'Map';
  if (bg) {
    const g = BG_GAMES[app.lobby.bgGame] ? app.lobby.bgGame : 'chess';
    renderBgPick($('bg-pick'), g, isLeader(), (id) => sendToServer({ t: 'settings', bgGame: id }));
    $('lobby-bgclock').value = String(app.lobby.bgClock || 0);
    $('lobby-bgmove').value = String(app.lobby.bgMove || 0);
    $('lobby-bgcolor').value = app.lobby.bgColor === 'host' ? 'host' : 'random';
    for (const id of ['lobby-bgclock', 'lobby-bgmove', 'lobby-bgcolor']) $(id).disabled = !isLeader();
    document.querySelector('.bg-opt.bg-clock').classList.toggle('hidden', !BG_GAMES[g].clock);
    document.querySelector('.bg-opt.bg-move').classList.toggle('hidden', !BG_GAMES[g].move);
  }
  // Laser drones: rounds of 3, 5 or 8 (the leader picks)
  $('lobby').classList.toggle('lz', lz);
  $('lobby-lzrounds').value = String(app.lobby.lzRounds || 5);
  $('lobby-lzrounds').disabled = !isLeader();
  // Blend In: the host's game tells the room whether this host may play it; the leader picks Task mode / Gem grab, the map, rounds
  const hd = app.lobby.mode === 'hd';
  if (isLeader() && !!app.lobby.hdOk !== hideAllowed()) sendToServer({ t: 'settings', hdOk: hideAllowed() });
  $('lobby').classList.toggle('hd', hd);
  if (hd) {
    fillHdMaps($('lobby-hdmap'));
    $('lobby-hdmode').value = HD_MODES[app.lobby.hdMode] ? app.lobby.hdMode : 'task';
    $('lobby-hdmap').value = app.lobby.hdMap === 'random' || HD_MAPS[app.lobby.hdMap] ? app.lobby.hdMap : 'random';
    $('lobby-hdrounds').value = String(HD.rounds.includes(app.lobby.hdRounds) ? app.lobby.hdRounds : 8);
    for (const id of ['lobby-hdmode', 'lobby-hdmap', 'lobby-hdrounds']) $(id).disabled = !isLeader();
  }
  // Deathrun: the host's game tells the room whether this host may play it (test account only, for now)
  if (isLeader() && !!app.lobby.drOk !== deathrunAllowed()) sendToServer({ t: 'settings', drOk: deathrunAllowed() });
  $('lobby').classList.toggle('dr', dr);
  $('lobby-drrounds').value = String(app.lobby.drRounds || 10);
  $('lobby-drrounds').disabled = !isLeader();
  // FPV drones: the host's game tells the room whether this host may fly them (everyone since v5.0)
  if (isLeader() && !!app.lobby.fpvOk !== dronesAllowed()) sendToServer({ t: 'settings', fpvOk: dronesAllowed() });
  $('lobby').classList.toggle('fpv', fpv);
  renderDroneLobby(fpv);
  $('lobby').classList.toggle('dm', dm);
  $('lobby').classList.toggle('br', br);
  $('lobby-night').checked = !!app.lobby.night;
  $('lobby-night').disabled = !isLeader();
  $('lobby-level').value = app.lobby.level || 'normal';
  $('lobby-level').disabled = !isLeader();
  // the Backrooms level: the host tells the room whether Level 1 may be played at all (everyone now),
  // and can only choose it once they have escaped Level 0 themselves
  // (and the Poolrooms only once the host has escaped Level 1: the host's game says so, the host checks it)
  // (the Courtyard too: cyOk = it exists for this host, so the garage's lift carries the run on into it; l3 = the host may
  // start in it; cyGal = its galleries version, the test account only)
  const l1 = !!app.lobby.l1, st = $('lobby-stage'), l2 = level1Allowed() && level2Unlocked();
  const cyOk = level1Allowed() && courtyardAllowed(), l3 = cyOk && courtyardOpen(), cyGal = cyOk && galleriesAllowed();
  // (Green Hills: ghOk = it exists for this host; l5 = the host may start in it)
  const ghOk = level1Allowed() && greenhillsAllowed(), l5 = ghOk && greenhillsOpen();
  if (isLeader() && br && (l1 !== level1Allowed() || !!app.lobby.l2 !== l2 || !!app.lobby.cyOk !== cyOk || !!app.lobby.l3 !== l3 || !!app.lobby.cyGal !== cyGal || !!app.lobby.ghOk !== ghOk || !!app.lobby.l5 !== l5)) sendToServer({ t: 'settings', l1: level1Allowed(), l2, cyOk, l3, cyGal, ghOk, l5 });
  document.querySelector('.br-stage').classList.toggle('hidden', !l1);
  const mayPick = isLeader() && level1Unlocked();
  st.options[1].disabled = !mayPick && app.lobby.stage !== 1;
  st.options[1].textContent = isLeader() && !level1Unlocked() ? 'Level 1: locked (escape Level 0 first)' : 'Level 1: the garage';
  st.options[2].disabled = !(isLeader() && l2) && app.lobby.stage !== 2;
  st.options[2].textContent = isLeader() && !l2 ? 'Level 2: locked (escape Level 1 first)' : stageName(2, true);
  for (const v of [3, 4]) {
    const o = st.querySelector(`option[value="${v}"]`);
    o.hidden = !app.lobby.cyOk || (v === 4 && !app.lobby.cyGal);
    o.disabled = !(isLeader() && l3) && app.lobby.stage !== v;
    o.textContent = isLeader() && !l3 ? `${stageName(v, true).replace(/  ✓ escaped$/, '')}: locked (escape Level 1 first)` : stageName(v, true);
  }
  { const o = st.querySelector('option[value="5"]'); o.hidden = !app.lobby.ghOk; o.disabled = !(isLeader() && l5) && app.lobby.stage !== 5; o.textContent = isLeader() && !l5 ? 'Green Hills: locked (escape the Poolrooms first)' : stageName(5, true); }
  st.value = String(app.lobby.stage || 0);
  st.disabled = !isLeader();
  for (const b of document.querySelectorAll('.mode-btn[data-mode]')) {
    b.classList.toggle('selected', b.dataset.mode === (app.lobby.mode || 'wingman'));
    b.disabled = !isLeader();
  }
  // deathmatch: one list of everyone in the room
  const ffa = $('list-ffa');
  ffa.innerHTML = '';
  for (const p of humans()) {
    const li = document.createElement('li');
    li.textContent = p.name + (p.id === app.myId ? '  (you)' : '') + (p.owner ? '  · host' : '');
    ffa.appendChild(li);
    const rm = removeButton(p);
    if (rm) li.appendChild(rm);
  }
  // Board Games: the first ones in join order sit down, the rest watch
  if (app.lobby.mode === 'bg') {
    const seats = (BG_GAMES[app.lobby.bgGame] || BG_GAMES.chess).seats[1];
    [...ffa.children].forEach((li, i) => { const t = document.createElement('span'); t.className = `bg-tag${i < seats ? ' seat' : ''}`; t.textContent = i < seats ? 'plays' : 'watches'; li.appendChild(t); });
  }
  for (const team of ['atk', 'def']) {
    const ul = $(`list-${team}`);
    ul.innerHTML = '';
    const members = app.roster.filter(p => p.team === team && !p.dummy);
    for (const p of members) {
      const li = document.createElement('li');
      const name = document.createElement('span');
      name.textContent = p.name;
      li.appendChild(name);
      const tags = [];
      if (p.owner) tags.push('host');
      if (p.id === app.myId) tags.push('you');
      if (tags.length) {
        const t = document.createElement('span');
        t.className = 'tagme';
        t.textContent = tags.join(' · ');
        li.appendChild(t);
      }
      const rm = removeButton(p);
      if (rm) li.appendChild(rm);
      ul.appendChild(li);
    }
    if (!members.length) {
      const li = document.createElement('li');
      li.style.opacity = '.5';
      li.textContent = 'Empty';
      ul.appendChild(li);
    }
  }
  const me = app.roster.find(p => p.id === app.myId);
  for (const b of document.querySelectorAll('.team-join')) {
    const full = app.roster.filter(p => p.team === b.dataset.team && !p.dummy).length >= (cd ? RULES.cd.teamSize : RULES.teamSize);
    b.classList.toggle('hidden', (!!me && me.team === b.dataset.team) || full);
  }
  renderMapCards();
  const n = humans().length;
  const counts = { atk: app.roster.filter(p => p.team === 'atk').length, def: app.roster.filter(p => p.team === 'def').length };
  const D = RULES.dm;
  const fk = droneKind(app.lobby.fpvMap || 'meadow');
  const bgG = BG_GAMES[app.lobby.bgGame] || BG_GAMES.chess, bgSeats = bgG.seats[1];
  $('match-rules').innerHTML = app.lobby.mode === 'hx'
    ? `<b>Hexlands</b> · ${RULES.hx.minPlayers}–${RULES.hx.maxPlayers} players · settle, trade and build · first to 10 points wins · 5–6 players: the big island and builders' rounds${app.lobby.hxTurn ? ` · ${app.lobby.hxTurn} s a turn` : ''}`
    : app.lobby.mode === 'es'
    ? `<b>Estates</b> · ${RULES.es.minPlayers}–${RULES.es.maxPlayers} players · $1,500 each · buy, build and trade · ${app.lobby.esTime ? `after ${app.lobby.esTime} minutes the richest wins` : 'the last one with money wins'}${app.lobby.esTurn ? ` · ${app.lobby.esTurn} s a turn` : ''}${app.lobby.esShort ? ' · short game' : ''}`
    : app.lobby.mode === 'bg'
    ? `<b>Board Games: ${BG_NAMES[app.lobby.bgGame] || 'Chess'}</b> · ${bgSeats} play, up to ${RULES.bg.maxPlayers - bgSeats} more watch · ${bgG.clock && app.lobby.bgClock ? `${app.lobby.bgClock / 60} minutes each on the clock` : bgG.move && app.lobby.bgMove ? `${app.lobby.bgMove} s a move` : 'no clock'} · chat and quick messages for everyone`
    : kd
    ? `<b>Kingdoms</b> · ${RULES.kd.minPlayers}–${RULES.kd.maxPlayers} players, everyone for themselves · build your kingdom, then take the others' castles · last castle standing wins · no time limit`
    : cd
    ? `<b>Carts vs Drones</b> · ${RULES.cd.minPlayers}–${RULES.cd.maxPlayers} players in two teams on Ridgeway · ${([1, 2, 3].includes(app.lobby.cdHalf) ? app.lobby.cdHalf : 2) * 2} rounds of 2:30 · one team drives golf carts to the finish line, the other flies kamikaze drones that blow up on contact · the sides swap at half time · most rounds won wins`
    : lz
    ? `<b>Laser drones</b> · ${RULES.lz.minPlayers}–${RULES.fpv.maxPlayers} pilots on the Laser Arena · ${app.lobby.lzRounds || 5} rounds of 2:30 · no lasers in the first 5 s of a round · then one every 3 s, one hit blows a drone up · out until the round ends (watch, or fly in the waiting room) · the last drone flying wins the round`
    : hd
    ? `<b>Blend In</b> · ${RULES.hd.minPlayers}–${RULES.hd.maxPlayers} players, everyone for themselves · ${HD.rounds.includes(app.lobby.hdRounds) ? app.lobby.hdRounds : 8} rounds of ${app.lobby.hdMode === 'gem' ? 'Gem grab' : 'Task mode'} · each round one of you hunts (everyone takes turns) and the rest hide in the crowd · ${HD.points.catch} points a catch · ${app.lobby.hdMode === 'gem' ? 'a point a gem' : 'a point a job'} · +${HD.points.survive} for surviving the round`
    : dr
    ? `<b>Deathrun</b> · ${RULES.dr.minPlayers}–${RULES.dr.maxPlayers} players · ${app.lobby.drRounds || 10} rounds · each round one of you is the Killer (everyone takes turns) and the rest run a random course · 1st to the finish 3 points, 2nd 2, 3rd 1 · the Killer 1 a kill`
    : fpv
    ? `<b>FPV drones</b> · 1–${RULES.fpv.maxPlayers} pilots · ${droneMapName(app.lobby.fpvMap || 'meadow')}: ${fk === 'race' ? `a race of ${app.lobby.fpvLaps || 3} lap${(app.lobby.fpvLaps || 3) > 1 ? 's' : ''} through the gates` : 'free flight'} · each pilot picks Casual, Angle or Acro in Settings → Drones`
    : br
    ? (app.lobby.stage === 5 && app.lobby.l5 ? '<b>The Backrooms: Green Hills</b> · 2–6 players together · endless green hills under a noon sky · nothing alive · find the door on the farthest hill'
      : (app.lobby.stage === 3 || app.lobby.stage === 4) && app.lobby.l3 ? '<b>The Backrooms: The Courtyard</b> · 2–6 players together · a tall courtyard at dusk · find the keys, open the trapdoor · something tall walks the floors'
      : app.lobby.stage === 2 && app.lobby.l2 ? `<b>The Backrooms, Level 2: The Poolrooms</b> · 2–6 players together · bright tiled halls and still water · nothing lives here${app.lobby.ghOk ? ' · then on into Green Hills' : ''}`
      : app.lobby.stage === 1 && app.lobby.l1 ? '<b>The Backrooms, Level 1</b> · 2–6 players together · the garage · find the fuses, wind the shutter up, take the lift'
      : '<b>The Backrooms</b> · 2–6 players together · a new random maze every game · no guns · find the exit before it finds you')
    : dm ? `<b>Deathmatch</b> · everyone for themselves · first to <b>${D.killLimit}</b> kills or <b>${D.timeLimit / 60}</b> minutes · ${n === 3 ? 'played on a 2v2 map with 3 players' : `small map for 2, large for 4 to ${D.maxPlayers}`}`
    : '<b>2v2</b> · first to <b>9</b> · sides swap after round <b>8</b> · 8–8 is a draw';
  let note, ready;
  if (app.lobby.mode === 'hx') {
    const E = RULES.hx;
    ready = n >= E.minPlayers && n <= E.maxPlayers && !!app.lobby.hxOk;
    note = !isLeader() ? (n < E.minPlayers ? 'Hexlands needs at least 2 players. Waiting for one more…' : 'Waiting for the host to start…')
      : n < E.minPlayers ? 'Hexlands needs at least 2 players online. Share the room code or invite link (alone, play bots from Practice).'
        : n > E.maxPlayers ? `Hexlands takes ${E.maxPlayers} players at most.` : `${n} players ready${n >= 5 ? ': the big island' : ''}. Friends who join once it has started watch.`;
  } else if (app.lobby.mode === 'es') {
    const E = RULES.es;
    ready = n >= E.minPlayers && n <= E.maxPlayers && !!app.lobby.esOk;
    note = !isLeader() ? (n < E.minPlayers ? 'Estates needs at least 2 players. Waiting for one more…' : 'Waiting for the host to start…')
      : n < E.minPlayers ? 'Estates needs at least 2 players online. Share the room code or invite link (alone, play bots from Practice).'
        : n > E.maxPlayers ? `Estates takes ${E.maxPlayers} players at most.` : `${n} players ready. Friends who join once it has started watch.`;
  } else if (app.lobby.mode === 'bg') {
    const B = RULES.bg;
    ready = n >= B.minPlayers && n <= B.maxPlayers && !!app.lobby.bgOk;
    note = !isLeader() ? (n < B.minPlayers ? 'Board Games need at least 2 people. Waiting for one more…' : 'Waiting for the host to start…')
      : n < B.minPlayers ? 'Board Games need at least 2 people online. Share the room code or invite link (alone, play a bot from Practice).'
        : n > B.maxPlayers ? `Board Games take ${B.maxPlayers} people at most.` : `${n} in the room: the first ${Math.min(n, bgSeats)} play${n > bgSeats ? `, ${n - bgSeats} watch${n - bgSeats > 1 ? '' : 'es'}` : ''}.`;
  } else if (kd) {
    const C = RULES.kd;
    ready = n >= C.minPlayers && n <= C.maxPlayers && !!app.lobby.kdOk;
    note = !isLeader() ? (n < C.minPlayers ? 'Kingdoms needs at least 2 players. Waiting for one more…' : 'Vote for a map. Waiting for the host to start…')
      : n < C.minPlayers ? 'Kingdoms needs at least 2 players online. Share the room code or invite link (alone, build from Practice).'
        : n > C.maxPlayers ? `Kingdoms takes ${C.maxPlayers} players at most.` : `${n} players ready. The map with the most votes is played (a tie: one of them at random). Friends who join during the setup get a castle too.`;
  } else if (cd) {
    const C = RULES.cd;
    ready = n >= C.minPlayers && n <= C.maxPlayers && counts.atk > 0 && counts.def > 0 && counts.atk <= C.teamSize && counts.def <= C.teamSize && !!app.lobby.fpvOk;
    note = !isLeader() ? (n < C.minPlayers ? 'Carts vs Drones needs at least 2 players. Waiting for one more…' : 'Pick a team. Waiting for the host to start…')
      : n < C.minPlayers ? 'Carts vs Drones needs at least 2 players online, one on each team. Share the room code or invite link (alone, play it from Practice against bots).'
        : n > C.maxPlayers ? `Carts vs Drones takes ${C.maxPlayers} players at most.` : !(counts.atk > 0 && counts.def > 0) ? 'Each team needs at least one player.' : `${n} players ready. Friends who join later play from the next round.`;
  } else if (lz) {
    const Z = RULES.lz;
    ready = n >= Z.minPlayers && n <= RULES.fpv.maxPlayers && !!app.lobby.fpvOk;
    note = !isLeader() ? (n < Z.minPlayers ? 'Laser drones need at least 2 pilots. Waiting for one more…' : 'Waiting for the host to start…')
      : n < Z.minPlayers ? 'Laser drones need at least 2 pilots online. Share the room code or invite link (alone, play it from Practice against bot drones).'
        : n > RULES.fpv.maxPlayers ? `Laser drones take ${RULES.fpv.maxPlayers} pilots at most.` : `${n} pilots ready. Friends who join later wait in the waiting room for the next round.`;
  } else if (hd) {
    const D = RULES.hd;
    ready = n >= D.minPlayers && n <= D.maxPlayers && !!app.lobby.hdOk;
    note = !isLeader() ? (n < D.minPlayers ? `Blend In needs ${D.minPlayers} to ${D.maxPlayers} players. Waiting for one more…` : 'Waiting for the host to start…')
      : n < D.minPlayers ? `Blend In needs ${D.minPlayers} to ${D.maxPlayers} players online. Share the room code or invite link (alone, play it from Practice against bots).`
        : n > D.maxPlayers ? `Blend In takes ${D.maxPlayers} players at most.` : `${n} players ready. Friends who join later watch until the next round.`;
  } else if (dr) {
    const D = RULES.dr;
    ready = n >= D.minPlayers && n <= D.maxPlayers && !!app.lobby.drOk;
    note = !isLeader() ? (n < D.minPlayers ? `Deathrun needs ${D.minPlayers} to ${D.maxPlayers} players. Waiting for one more…` : 'Waiting for the host to start…')
      : n < D.minPlayers ? `Deathrun needs ${D.minPlayers} to ${D.maxPlayers} players online. Share the room code or invite link (alone, play it from Practice against the bot Killer).`
        : n > D.maxPlayers ? `Deathrun takes ${D.maxPlayers} players at most.` : `${n} players ready. Friends who join later play from the next round.`;
  } else if (fpv) {
    const F = RULES.fpv;
    ready = n >= F.minPlayers && n <= F.maxPlayers && !!app.lobby.fpvOk;
    note = !isLeader() ? 'Waiting for the host to start…'
      : n > F.maxPlayers ? `FPV drones take ${F.maxPlayers} pilots at most.` : `${n} pilot${n > 1 ? 's' : ''} ready. Friends can join after it has started too.`;
  } else if (br) {
    // online it takes at least two (alone, play it from Practice)
    const B = RULES.br;
    ready = n >= B.minPlayers && n <= B.maxPlayers;
    note = !isLeader() ? (n < 2 ? `The Backrooms needs 2 to ${B.maxPlayers} players. Waiting for one more…` : 'Waiting for the host to start…')
      : n < 2 ? `The Backrooms needs 2 to ${B.maxPlayers} players online. Share the room code or invite link (to play alone, use Practice).`
        : `${n} players ready. Friends can also join after it has started.`;
  } else if (dm) {
    ready = n >= D.minPlayers && n <= D.maxPlayers;
    note = !isLeader() ? 'Waiting for the host to start the match…'
      : n < D.minPlayers ? `Deathmatch needs ${D.minPlayers} to ${D.maxPlayers} players. Share the room code or invite link.`
        : `${n} players ready. Start when everyone's in.`;
  } else {
    ready = counts.atk > 0 && counts.def > 0 && n <= CONFIG.maxPlayers;
    if (isLeader()) {
      note = n < 2 ? 'Share the room code or invite link with a friend or three. You need at least one player on each team.'
        : n > CONFIG.maxPlayers ? `2v2 takes ${CONFIG.maxPlayers} players at most (${n} are here). Pick deathmatch or the Backrooms, or ask someone to leave.`
        : !ready ? 'Each team needs at least one player.' : `${n} players ready. Start when everyone's in.`;
    } else note = 'Waiting for the host to start the match…';
  }
  $('lobby-note').textContent = note;
  $('btn-start').disabled = !ready;
}

function inviteLink() {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('join', app.code);
  // keep a custom signalling server in the link if one is in use
  const cur = new URLSearchParams(location.search);
  for (const k of ['peerhost', 'peerport', 'peerpath', 'peersecure', 'server']) if (cur.get(k)) u.searchParams.set(k, cur.get(k));
  return u.toString();
}

async function shareInvite() {
  const link = inviteLink();
  if (navigator.share && isTouchDevice()) {
    try { await navigator.share({ title: 'SITELINE', text: `Join my SITELINE game — room ${app.code}`, url: link }); return; } catch (e) { /* cancelled */ }
  }
  try {
    await navigator.clipboard.writeText(link);
    toast('Invite link copied');
  } catch (e) {
    prompt('Copy this invite link:', link);
  }
}

// ---------- game ----------
// The loading screen: building a map (and baking the Backrooms' lighting) can take a moment, so the
// screen says what is loading and the bar moves on as each step is done.
const MODE_NAMES = { hx: 'Hexlands', es: 'Estates', bg: 'Board Games', kd: 'Kingdoms', wingman: '2v2 Bomb', dm: 'Deathmatch', br: 'Co-op escape', fpv: 'FPV drones', dr: 'Deathrun', lz: 'Laser drones', cd: 'Carts vs Drones', hd: 'Blend In' };
const nextPaint = () => new Promise(r => {
  let done = false;
  const go = () => { if (!done) { done = true; setTimeout(r, 0); } };
  requestAnimationFrame(go);
  setTimeout(go, 300);          // (a hidden tab draws nothing: don't wait for it)
});
function gameLoading(step, frac, msg = null) {
  const el = $('game-loading');
  if (step == null) {
    if (el.classList.contains('hidden')) return;
    el.classList.add('fade');
    setTimeout(() => { if (el.classList.contains('fade')) el.classList.add('hidden'); }, 380);
    return;
  }
  if (msg) {
    const def = msg.mode === 'hx' ? { name: 'Hexlands' } : msg.mode === 'es' ? { name: 'Estates' } : msg.mode === 'bg' ? { name: BG_NAMES[msg.bg && msg.bg.g] || 'Board Games' } : msg.mode === 'kd' ? { name: kdMapName(msg.map) } : msg.mode === 'dr' ? { name: drMapName(msg.map) } : msg.mode === 'hd' ? { name: hdMapName(msg.map) } : msg.mode === 'fpv' ? { name: droneMapName(msg.map) } : msg.map === 'backrooms' ? { name: 'The Backrooms' } : msg.map === 'garage' ? { name: 'Level 1: The Garage' } : msg.map === 'pool' ? { name: 'The Poolrooms' } : msg.map === 'arena' ? { name: 'The Pool Hall' } : MAPS[msg.map];
    const lv = msg.mode === 'br' && typeof msg.variant === 'string' ? msg.variant.split(':').pop() : '';
    $('gl-title').textContent = def ? def.name : 'Loading';
    $('gl-sub').textContent = [app.warm ? 'Warm-up' : msg.practice ? 'Practice' : '', app.warm ? '' : MODE_NAMES[msg.mode === 'fpv' ? (droneKind(msg.map) === 'laser' ? 'lz' : droneKind(msg.map) === 'cart' ? 'cd' : 'fpv') : msg.mode] || '', msg.mode === 'fpv' ? (droneKind(msg.map) === 'race' ? 'Race' : droneKind(msg.map) === 'laser' ? `${(msg.fpv && msg.fpv.rounds) || 5} rounds` : droneKind(msg.map) === 'cart' ? `${(msg.fpv && msg.fpv.rounds) || 4} rounds` : 'Free flight') : '', lv ? lv[0].toUpperCase() + lv.slice(1) : ''].filter(Boolean).join(' · ');
    el.dataset.mode = msg.mode || '';
    el.dataset.map = msg.map || '';
    $('gl-fill').style.transition = 'none'; $('gl-fill').style.width = '0';
    void el.offsetWidth;
    $('gl-fill').style.transition = '';
  }
  el.classList.remove('hidden', 'fade');
  $('gl-step').textContent = step;
  $('gl-fill').style.width = `${Math.round(frac * 100)}%`;
}
async function beginGame(msg) {
  adminp.newGame();      // (admin panel: this game counts as cheated if a cheat is on during it)
  const queue = app.starting = app.run = [], hand = app.warm ? deliverWarm : deliver;
  gameLoading(msg.mode === 'hx' ? 'Raising the island…' : msg.mode === 'es' ? 'Laying out the board…' : msg.mode === 'bg' ? 'Setting up the table…' : msg.map === 'pool' ? 'Filling the pools…' : msg.map === 'garage' ? 'Pouring the concrete…' : msg.mode === 'br' ? 'Building the maze…' : 'Building the map…', 0.15, msg);
  // the game's own files, if they aren't here yet (a slow connection, straight from an invite link)
  const parts = [gamePart(msg.mode), ...(app.tutorialOn ? ['tutorial'] : [])];
  if (!here(...parts)) {
    gameLoading('Loading the game…', 0.1);
    try { await need(...parts); } catch (e) {
      if (app.starting !== queue) return;
      if (app.warm) warmToLobby(); else leaveToMenu();
      partFailed();
      return;
    }
    if (app.starting !== queue) return;
  }
  await nextPaint(); await nextPaint();
  if (app.starting !== queue) return;            // left before it was ready
  try {
    gameLoading(msg.map === 'pool' ? 'Letting the light in…' : msg.mode === 'br' ? 'Wiring the lights…' : 'Lighting the map…', 0.45);
    startGame(msg);
    if (app.game && app.game.renderer) watchPicture(app.game.renderer);
  } catch (e) {
    app.starting = null;
    gameLoading(null);
    if (app.warm) warmToLobby();
    throw e;
  }
  app.starting = null;
  gameLoading('Getting ready…', 0.85);
  app.flushing = true;
  try { for (const m of queue) hand(m); } finally { app.flushing = false; }      // what arrived meanwhile (your spawn, other players…)
  await nextPaint(); await nextPaint();          // the first pictures are drawn (graphics warmed up)
  if (app.run && app.run !== queue) return;      // (another game has begun: the loading screen is that one's)
  if (!app.game) { gameLoading(null); return; }
  gameLoading('Ready', 1);
  setTimeout(() => { if (app.run && app.run !== queue) return; gameLoading(null); if (app.game && app.game.onLoaded) app.game.onLoaded(); }, 250);
}

function startGame(msg) {
  endGame();
  app.playStart = performance.now();     // (how long a game lasted: very short ones earn nothing, playReward)
  hideScreens();
  $('over').classList.add('hidden');
  settings.touch = resolvedTouch();
  document.body.classList.add('in-game');
  if (msg.mode === 'bg') {
    // Board Games: its own game (bggame.js), a table seen from above: no mouse lock, no "Ready?" menu
    app.game = new BoardGame({ transport: { send: sendToServer }, myId: app.myId, roster: msg.roster, practice: !!msg.practice, settings, quality: resolvedQuality(), onPause: showPause, bg: msg.bg });
    if (window.__debug) window.__game = app.game;
    activityChanged();
    return;
  }
  if (msg.mode === 'hx') {
    // Hexlands: its own game (hxgame.js), an island seen from above: no mouse lock, no "Ready?" menu
    app.game = new HexlandsGame({ transport: { send: sendToServer }, myId: app.myId, roster: msg.roster, practice: !!msg.practice, settings, quality: resolvedQuality(), onPause: showPause, hx: msg.hx });
    if (window.__debug) window.__game = app.game;
    activityChanged();
    return;
  }
  if (msg.mode === 'es') {
    // Estates: its own game (esgame.js), a sunny board seen from above: no mouse lock, no "Ready?" menu
    app.game = new EstatesGame({ transport: { send: sendToServer }, myId: app.myId, roster: msg.roster, practice: !!msg.practice, settings, quality: resolvedQuality(), onPause: showPause, es: msg.es });
    if (window.__debug) window.__game = app.game;
    activityChanged();
    return;
  }
  if (msg.mode === 'kd') {
    // Kingdoms: its own game (kdgame.js), seen from above: no mouse lock, no "Ready?" menu
    app.game = new KingdomsGame({ transport: { send: sendToServer }, myId: app.myId, roster: msg.roster, practice: !!msg.practice, settings, quality: resolvedQuality(), onPause: showPause, kd: msg.kd });
    if (window.__debug) window.__game = app.game;
    activityChanged();
    return;
  }
  if (msg.mode === 'hd') {
    // Blend In: its own game (hdgame.js); it opens on the abilities screen (no "Ready?" menu until that is done)
    app.game = new HideGame({ transport: { send: sendToServer }, myId: app.myId, roster: msg.roster, map: msg.map, practice: !!msg.practice, settings, quality: resolvedQuality(), isHost: app.mode !== 'client', onPause: showPause, hd: msg.hd });
    if (window.__debug) window.__game = app.game;
    if (!settings.touch && !(msg.hd && (msg.hd.ph === 'wait' || msg.hd.ph === 'pick'))) showPause(true);
    activityChanged();
    return;
  }
  if (msg.mode === 'dr') {
    // Deathrun: its own game (drgame.js)
    app.game = new DeathrunGame({ transport: { send: sendToServer }, myId: app.myId, showSpeed: drTestAllowed(), roster: msg.roster, map: msg.map, practice: !!msg.practice, settings, quality: resolvedQuality(), isHost: app.mode !== 'client', onPause: showPause, dr: msg.dr });
    if (window.__debug) window.__game = app.game;
    if (!settings.touch) showPause(true);
    activityChanged();
    return;
  }
  if (msg.mode === 'fpv') {
    // FPV drones: their own game (drone.js)
    app.game = new DroneGame({ transport: { send: sendToServer }, myId: app.myId, roster: msg.roster, map: msg.map, practice: !!msg.practice, settings, quality: resolvedQuality(), isHost: app.mode !== 'client', onPause: showPause, fpv: msg.fpv });
    app.game.mapId = msg.map;
    if (window.__debug) window.__game = app.game;
    if (!settings.touch) showPause(true);
    activityChanged();
    return;
  }
  const W = app.warm;
  app.game = new Game({
    transport: { send: W ? (m) => W.server.receive('host', m) : (m) => { recordSent(m); sendToServer(m); } },
    myId: W ? 'host' : app.myId,
    roster: msg.roster,
    map: msg.map,
    practice: !!msg.practice,
    mode: msg.mode,
    variant: msg.variant,
    doors: msg.doors,
    notes: msg.notes,
    key: msg.key,
    crossed: msg.crossed,
    gar: msg.gar,
    cy: msg.cy,
    gh: msg.gh,
    arrive: !!msg.arrive,
    pool: msg.pool,
    // (escaped Level n: Level n + 1 is unlocked; the Poolrooms: their tick; the Courtyard (3): its own tick)
    onEscape: (stage) => { if (stage === 3 || stage === 5) { try { localStorage.setItem(stage === 5 ? GH_ESCAPED : CY_ESCAPED, '1'); } catch (e) { /* storage blocked */ } } else unlockBrLevel(stage + 1); },
    night: !!(msg.settings && msg.settings.night),
    settings,
    quality: resolvedQuality(),
    isHost: !!W || app.mode !== 'client',
    onPause: showPause,
  });
  if (window.__debug) window.__game = app.game;
  if (app.tutorialOn && msg.practice) {
    app.game.noSprayWall = true;       // (the tutorial puts its own targets in front of you)
    app.tutorial = new Tutorial({
      app, settings,
      onMatch: () => practice({ kind: 'match', map: 'outpost', level: 'easy', behavior: 'move', side: 'atk', count: 0 }),
      onMenu: () => leaveToMenu(),
    });
  }
  if (!settings.touch) showPause(true);
  else if (W) toast(`You are still in room ${app.code}. Open the menu to go back to the lobby.`, 6000);
  activityChanged();
}

// Give a finished game's 3D picture back to the browser. renderer.dispose() alone doesn't: textures and shapes that all games
// share still point at it, so every game left its whole picture behind (a phone or iPad closes the page after enough of them).
function freeGraphics(renderer) {
  if (!renderer) return;
  try { renderer.forceContextLoss(); } catch (e) { /* already gone */ }
  renderer.domElement.width = renderer.domElement.height = 0;      // (iPads keep a canvas's memory until it is this small)
}

// The 3D picture can also go while you play: a phone takes it when you are in another app, or when it is short of memory.
// Nearly always it comes back by itself (three.js, envmap.js whenBack). If not, say what helps instead of staying black.
function watchPicture(renderer) {
  renderer.domElement.addEventListener('webglcontextlost', () => {
    const look = () => {
      const now = app.game || app.replay;
      if (!now || now.renderer !== renderer || !renderer.getContext().isContextLost()) return;
      if (document.hidden) { document.addEventListener('visibilitychange', () => setTimeout(look, 4000), { once: true }); return; }
      toast(app.replay ? 'Your device stopped the 3D picture. Close the replay and open it again to get it back.' : 'Your device stopped the 3D picture. Leave this game and start it again to get it back.', 9000);
    };
    setTimeout(look, 4000);
  });
}

function endGame() {
  if (app.tutorial) { app.tutorial.destroy(); app.tutorial = null; updateTutorialBadge(); }
  if (app.game) { const r = app.game.renderer; app.game.destroy(); app.game = null; freeGraphics(r); saveSettings(); }
  document.body.classList.remove('in-game');
  $('pause').classList.add('hidden');
}

function showPause(first = false) {
  if (!app.game) return;
  app.game.paused = true;
  const titles = { cd: 'Carts vs Drones', hd: 'Blend In', bg: 'Board Games', kd: 'Kingdoms', range: 'Practice range', match: 'Bot match', dm: 'Bot deathmatch', fpv: 'FPV drones', dr: 'Deathrun', lz: 'Laser drones', cd: 'Carts vs Drones' };
  const drm = !!app.game.drMode, kn = (a) => keyLabel(keyMap(settings.keys)[a]);
  const fpv = !!app.game.fpvMode;
  // FPV drones: the leader can end free flight online; the flight mode can be changed right here
  const lz = fpv && !!app.game.lz, cdm = fpv && !!app.game.cd;
  $('btn-fpv-end').classList.toggle('hidden', !(fpv && !app.game.race && isLeader() && app.mode !== 'practice'));
  $('btn-fpv-end').textContent = lz || cdm ? 'End the match (show the results)' : 'End free flight (back to the lobby)';
  $('pause-fpv').classList.toggle('hidden', !fpv || cdm);
  if (fpv) $('pause-fly').value = droneSettings(settings).fly;
  // (Laser drones fly their own easier mode: no flight-mode choice)
  $('pause-fly-row').classList.toggle('hidden', lz);
  // change map without leaving (the leader, or you in Practice): the game restarts on the new map
  const canMap = fpv && (isLeader() || app.mode === 'practice');
  // ... or switch between Laser drones and the normal FPV drones
  $('pause-fpvgame-row').classList.toggle('hidden', !canMap);
  if (canMap) $('pause-fpvgame').value = lz ? 'lz' : 'fpv';
  $('pause-fpvmap-row').classList.toggle('hidden', !canMap || lz);
  if (canMap) { fillDroneMaps($('pause-fpvmap')); $('pause-fpvmap').value = app.game.mapId || app.lobby.fpvMap || 'meadow'; }
  $('btn-leave').textContent = app.warm ? 'Back to the lobby' : 'Leave match';
  $('btn-leave').className = app.warm ? 'secondary' : 'danger';
  $('pause-title').textContent = app.warm ? 'Warm-up' : first === true ? (app.tutorial ? 'Tutorial' : titles[app.botGame] || 'Ready?') : 'Paused';
  const bgm = !!app.game.bgMode, esm = !!app.game.esMode, hxm = !!app.game.hxMode;
  $('btn-bg-resign').classList.toggle('hidden', !((bgm || esm || hxm) && app.game.canResign()));
  $('btn-bg-resign').textContent = esm || hxm ? 'Give up' : 'Resign';
  $('pause-sub').textContent = app.warm ? `You are still in the room. ${!isLeader() ? 'When the host starts, you go straight into the match.' : humans().length < 2 ? 'When somebody joins, you go back to the lobby by yourself.' : 'Go back to the lobby to start the match.'} Everything in the buy menu is free.`
    : hxm ? (settings.touch ? 'The game keeps going while you\'re in this menu. One finger turns the camera, two fingers zoom and move it. Tap Road, Village or Town, then tap a glowing spot twice to build there. Trade makes offers to the others or trades with the bank and your harbours; tap a charter to play it.' : 'The game keeps going while you\'re in this menu. Drag to turn the camera, right drag to move it, wheel to zoom (V top view, H reset). Space rolls / ends your turn; 1 road, 2 village, 3 town (then click a glowing spot), 4 buys a charter, T trade, G quick messages, Enter chat.')
    : esm ? (settings.touch ? 'The game keeps going while you\'re in this menu. One finger turns the camera, two fingers zoom and move it. Tap a square for its card. The big buttons roll, buy and end your turn; My properties builds, sells and mortgages; Trade makes an offer.' : 'The game keeps going while you\'re in this menu. Drag to turn the camera, right drag to move it, wheel to zoom (V top view, H reset). Click a square for its card. Space rolls / ends your turn, B buys, N sends it to auction, P your properties, T trade, G quick messages, Enter chat.')
    : bgm ? (settings.touch ? 'The game keeps going while you\'re in this menu. One finger turns the camera, two fingers zoom and move it. Tap a piece, then where it goes (Connect 4: tap a column; Battleship: tap a ship, then your sea, then fire at theirs).' : 'The game keeps going while you\'re in this menu. Drag to turn the camera, right drag to move it, wheel to zoom (V top view, H reset). Click a piece, then where it goes (Connect 4: click a column; Battleship: click a ship, then your sea, R turns it, then fire at theirs). G quick messages, Enter chat, M the move list.')
    : app.game.kdMode ? (settings.touch ? 'The match keeps going while you\'re in this menu. One finger moves the map, two fingers zoom and turn. Tap a troop to select it (the box button selects several, the swords button your army), then tap the ground to send them, an enemy to attack it, a tree, rock or building to put workers to work, or your boat to board it. The hammer builds, the flask researches.' : 'The match keeps going while you\'re in this menu. Left click selects (drag a box, double click for every one of a kind, F for your army); right click sends them, attacks an enemy, puts workers to work, boards your boat (or, with a boat selected, lands its troops). B builds (R turns, Shift keeps building), U researches, right drag or W A S D moves the map, wheel zooms, Q / E turn, Space goes home, C your castle, X stop, V home, G quick messages, Enter chat.')
    : app.game.hdMode ? (first === true ? (settings.touch ? 'Left side of the screen: move. Right side: look. Hiding: the hand button does a job or grabs a gem, the run button runs (it gives you away), the wave button gestures, the ability button uses your ability. Hunting: the fire button shoots.'
        : `Click Play. Move with ${kn('moveF')} ${kn('moveL')} ${kn('moveB')} ${kn('moveR')}. Hiding: ${kn('use')} does a job or grabs a gem, hold ${kn('walk')} to run (it gives you away), 1–4 gesture, ${kn('alt')} uses your ability, the mouse wheel zooms. Hunting: click shoots, ${kn('alt')} uses your ability. Esc for this menu.`)
      : 'The round keeps going while you\'re in this menu.')
    : drm ? (first === true ? (settings.touch ? 'Left side of the screen: move. Right side: look. Jump and slide buttons on the right.' : `Click Play. Move with ${kn('moveF')} ${kn('moveL')} ${kn('moveB')} ${kn('moveR')}, jump with ${kn('jump')}, slide with ${kn('slide')} (change them in Settings). Press Esc any time for this menu.`) : 'The round keeps going while you\'re in this menu.')
    : cdm ? (first === true ? (settings.touch ? 'Tap Play. Driving: left stick steers, right stick is gas / brake, hold the boost button for speed. Flying: your drone blows up when it touches a cart (the red button sets it off). The sides swap at half time.' : 'Click Play. Driving: W / S gas and brake, A / D steer, Space boost, R back to the checkpoint. Flying: fly into a cart to blow it up (click sets it off). The sides swap at half time. Esc: this menu.') : 'The round keeps going while you\'re in this menu.')
    : lz ? (first === true ? (settings.touch ? 'Tap Play, then fly. Lasers start 5 s into a round: get to cover first. The red button fires yours (once every 3 s). One hit blows a drone up; the last drone flying wins the round.' : 'Click Play, then fly. Lasers start 5 s into a round: get to cover first. Click fires yours (once every 3 s); the mouse turns and aims. One hit blows a drone up; the last drone flying wins the round. Esc: this menu.') : 'The round keeps going while you\'re in this menu.')
    : fpv ? (first === true ? 'Click Play, then fly. Change the controls in Settings → Drones. Press Esc any time for this menu.' : 'Your drone keeps hovering while you\'re in this menu.')
    : app.tutorial && first === true ? 'Click Play, then follow the card at the top of the screen. Press Esc any time for this menu.'
    : app.tutorial ? 'The range keeps going while you\'re in this menu.'
    : first === true
    ? 'Click Play, then use your mouse to aim. Press Esc any time for this menu.'
    : (app.botGame === 'range' ? 'Bots respawn after 3 seconds. Bots marked (armour) wear a vest and helmet. Everything in the buy menu is free.'
      : 'The match keeps running while you\'re in this menu.');
  updatePauseInvite();
  syncAdminPanel();
  $('btn-resume').textContent = first === true ? 'Play' : 'Resume';
  $('btn-fullscreen').classList.toggle('hidden', !(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen));
  $('pause').classList.remove('hidden');
  $('pause-room').open = false;
  delete $('pause-people').dataset.key;
  renderPauseRoom();
  renderPauseOffer();
  app.pauseAt = performance.now();
}

function resume() {
  initAudio();
  $('pause').classList.add('hidden');
  if (!app.game) return;
  app.game.paused = false;
  app.game.input.requestLock();
}

function showOver(msg) {
  reportToAccount(msg);
  const names = { atk: 'Attackers', def: 'Defenders' };
  if (msg.mode === 'dm') return showDmOver(msg);
  if (msg.mode === 'br') return showBrOver(msg);
  if (msg.mode === 'fpv') return showFpvOver(msg);
  if (msg.mode === 'dr') return showDrOver(msg);
  if (msg.mode === 'hd') return showHdOver(msg);
  if (msg.mode === 'kd') return showKdOver(msg);
  if (msg.mode === 'bg') return showBgOver(msg);
  if (msg.mode === 'es') return showEsOver(msg);
  if (msg.mode === 'hx') return showHxOver(msg);
  $('over-title').textContent = msg.reason === 'draw' ? 'Draw — 8 rounds each'
    : msg.reason === 'forfeit' ? `${names[msg.winner]} win — the other team left` : `${names[msg.winner]} win the match`;
  $('over-title').style.color = msg.winner === 'atk' ? 'var(--atk)' : msg.winner === 'def' ? 'var(--def)' : 'var(--text)';
  $('over-score').innerHTML = `<span class="c-atk">${msg.score.atk}</span><span style="opacity:.5">–</span><span class="c-def">${msg.score.def}</span>`;
  const rows = msg.stats.slice().sort((a, b) => b.kills - a.kills).map(s => {
    const tr = document.createElement('tr');
    for (const v of [s.name, names[s.team], s.kills, s.deaths, s.hs || 0, s.dmg || 0]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    tr.firstChild.style.color = s.team === 'atk' ? 'var(--atk)' : 'var(--def)';
    return tr;
  });
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>Player</th><th>Team</th><th>Kills</th><th>Deaths</th><th>HS</th><th>Damage</th></tr>';
  rows.forEach(r => table.appendChild(r));
  $('over-stats').replaceChildren(table);
  finishOver();
}

// shared end of the match-over screen: bot games offer "Play again" instead of the lobby
function finishOver() {
  $('btn-to-lobby').textContent = app.botGame ? 'Play again' : 'Back to lobby';
  // online rooms get both: Play again (same game, same settings) and Back to lobby; practice already has Play again
  $('btn-play-again').classList.toggle('hidden', !!app.botGame);
  $('over-wait').classList.toggle('hidden', isLeader());
  $('over-replay').classList.toggle('hidden', !app.overTape);
  if (app.overTape) $('btn-reel').classList.toggle('hidden', !highlights().length);
  if (document.pointerLockElement) document.exitPointerLock();
  if (app.game) app.game.paused = true;
  $('pause').classList.add('hidden');
  $('over').classList.remove('hidden');
}

function showBrOver(msg) {
  const me = msg.stats.find(s => s.id === app.myId);
  const clock = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
  // out of the Poolrooms (the last level): "Run complete", with each level's time and the whole run's
  const done = (msg.map === 'pool' || msg.map === 'courtyard' || msg.map === 'greenhills') && msg.winner === 'escaped' && Array.isArray(msg.run) && msg.run.length;
  $('over-title').textContent = done ? 'Run complete' : msg.reason === 'all' ? (msg.stats.length > 1 ? 'Everyone escaped!' : 'You escaped!')
    : msg.reason === 'some' ? (me && me.escaped ? 'You escaped!' : 'Some of you escaped') : 'Nobody made it out';
  $('over-title').style.color = msg.winner === 'escaped' ? '#9dffb5' : '#ff6b4a';
  // (the whole run: its clock when the last one got out — the same clock as everyone's own time below)
  const total = done ? (msg.runTotal ?? msg.run.reduce((a, r) => a + (r.time | 0), 0)) : msg.time;
  $('over-score').innerHTML = `<span>${clock(total)}</span>`;
  const parts = [];
  if (done) {
    const NAMES = ['Level 0: the yellow rooms', 'Level 1: the garage', 'Level 2: The Poolrooms', 'The Courtyard', 'Green Hills'];
    const levels = document.createElement('table');
    levels.className = 'run-levels';
    levels.innerHTML = '<tr><th>Level</th><th>Time</th></tr>';
    for (const r of msg.run) { const tr = document.createElement('tr'); for (const v of [NAMES[r.level] || `Level ${r.level}`, clock(r.time)]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); } levels.appendChild(tr); }
    const tr = document.createElement('tr'); tr.className = 'run-total';
    for (const v of ['The whole run', clock(total)]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    levels.appendChild(tr);
    parts.push(levels);
  }
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>Player</th><th>What happened</th></tr>';
  for (const s of msg.stats.slice().sort((a, b) => (b.escaped - a.escaped) || ((a.time || 0) - (b.time || 0)))) {
    const tr = document.createElement('tr');
    const how = s.escaped ? `${msg.map === 'garage' ? 'Took the lift' : msg.map === 'pool' ? 'Climbed out' : msg.map === 'courtyard' ? 'Dropped through the trapdoor' : msg.map === 'greenhills' ? 'Went through the door' : 'Escaped'} (${clock(s.time)})` : s.how === 'fell' ? 'Fell into a pit' : s.how === 'poolfall' ? 'Fell too far' : s.how === 'late' ? 'Joined to watch' : s.how === 'monster' ? 'Caught by it'
      : s.how === 'ceiling' ? 'Taken by the ceiling' : s.how === 'corner' ? 'Vanished' : 'Left the game';
    for (const v of [s.name, how]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    tr.lastChild.style.color = s.escaped ? '#9dffb5' : '#ff8a6a';
    table.appendChild(tr);
  }
  parts.push(table);
  $('over-stats').replaceChildren(...parts);
  finishOver();
}

// Board Games: who won and why, the players, how many moves
function showBgOver(msg) {
  const me = (msg.seats || []).indexOf(app.myId), won = msg.winner && msg.winner === app.myId;
  // account stats: online games only, never Practice or games with a bot
  if (me >= 0 && msg.online && app.mode !== 'practice' && !app.botGame && acct.loggedIn() && acct.bgReport) acct.bgReport(msg.game, !!won, !!msg.draw);
  const why = BG_REASONS[msg.reason] || msg.reason || '';
  $('over-title').textContent = msg.draw ? 'Draw' : won ? 'You win!' : me >= 0 ? `${msg.winnerName} wins` : `${msg.winnerName || 'Nobody'} wins`;
  $('over-title').style.color = won ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = `<span style="font-size:.42em">${BG_NAMES[msg.game] || ''}${why ? ` · ${why}` : ''}</span>`;
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>#</th><th>Player</th><th></th></tr>';
  for (const r of (msg.standings || []).slice().sort((a, b) => a.place - b.place)) {
    const tr = document.createElement('tr');
    for (const v of [r.place, r.name + (r.bot ? ' (bot)' : ''), msg.draw ? 'draw' : r.place === 1 ? 'winner' : '']) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (r.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  }
  const moves = document.createElement('p');
  moves.className = 'note';
  moves.textContent = msg.game === 'ships' ? `${msg.moves || 0} shots fired` : `${Math.ceil((msg.moves || 0) / (msg.game === 'c4' ? 1 : 2))} ${msg.game === 'c4' ? 'discs dropped' : 'moves'}`;
  $('over-stats').replaceChildren(table, moves);
  finishOver();
}

// Hexlands: everyone by place (points), why it ended
function showHxOver(msg) {
  const list = (msg.standings || []).slice().sort((a, b) => a.place - b.place);
  const won = msg.winner && msg.winner === app.myId;
  $('over-title').textContent = won ? 'You win!' : msg.winnerName ? `${msg.winnerName} wins` : 'Game over';
  $('over-title').style.color = won ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = `<span style="font-size:.42em">Hexlands${HX_REASONS[msg.reason] ? ` · ${HX_REASONS[msg.reason]}` : ''}${msg.big ? ' · the big island' : ''}</span>`;
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>#</th><th>Player</th><th>Points</th><th></th></tr>';
  for (const r of list) {
    const tr = document.createElement('tr');
    const notes = [r.place === 1 && !r.out ? 'winner' : '', r.road ? 'Great Road' : '', r.army ? 'Ranger Corps' : '', r.mon ? `${r.mon} Monument${r.mon > 1 ? 's' : ''}` : '', r.out ? 'left' : ''].filter(Boolean).join(', ');
    for (const v of [r.place, r.name + (r.bot ? ' (bot)' : ''), r.out ? '-' : r.vp, notes]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (r.col) tr.firstChild.style.color = r.col;
    if (r.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  }
  const info = document.createElement('p');
  info.className = 'note';
  { const t = msg.turns || 0, m = Math.max(1, Math.round((msg.time || 0) / 60)); info.textContent = `${t} turn${t === 1 ? '' : 's'} in ${m} minute${m === 1 ? '' : 's'}`; }
  $('over-stats').replaceChildren(table, info);
  finishOver();
}

// Estates: everyone by place (last ones standing first, then by money), why it ended
function showEsOver(msg) {
  const list = (msg.standings || []).slice().sort((a, b) => a.place - b.place);
  const mine = list.find(r => r.id === app.myId), won = msg.winner && msg.winner === app.myId;
  // account stats: online games only, never Practice or games with a bot
  if (mine && msg.online && app.mode !== 'practice' && !app.botGame && acct.loggedIn() && acct.esReport) acct.esReport(!!won, mine.place);
  $('over-title').textContent = won ? 'You win!' : msg.winnerName ? `${msg.winnerName} wins` : 'Game over';
  $('over-title').style.color = won ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = `<span style="font-size:.42em">Estates${ES_REASONS[msg.reason] ? ` · ${ES_REASONS[msg.reason]}` : ''}</span>`;
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>#</th><th>Player</th><th>Cash</th><th>Worth</th><th></th></tr>';
  const $$ = (n) => `$${Math.round(n || 0).toLocaleString('en-US')}`;
  for (const r of list) {
    const tr = document.createElement('tr');
    for (const v of [r.place, r.name + (r.bot ? ' (bot)' : ''), r.out ? '-' : $$(r.cash), r.out ? '-' : $$(r.worth), r.place === 1 ? 'winner' : r.out ? 'bankrupt' : '']) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (r.col) tr.firstChild.style.color = r.col;
    if (r.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  }
  const info = document.createElement('p');
  info.className = 'note';
  info.textContent = `${msg.turns || 0} turns in ${Math.max(1, Math.round((msg.time || 0) / 60))} minute${Math.round((msg.time || 0) / 60) === 1 ? '' : 's'}`;
  $('over-stats').replaceChildren(table, info);
  finishOver();
}

// Kingdoms: every kingdom, best first (standing ones, then the last to fall)
function showKdOver(msg) {
  const list = msg.standings || [], win = list.find(r => r.id === msg.winner);
  // account stats (online matches only, never Practice): my kingdom's numbers, or the one I joined
  const myRow = list.find(r => r.id === app.myId) || list.find(r => (r.mates || []).includes(app.myId));
  if (myRow && msg.online && app.mode !== 'practice' && !app.botGame && acct.loggedIn()) acct.kdReport((msg.winners || []).includes(app.myId), myRow.kills, myRow.lost, myRow.built, myRow.wrecked);
  const why = { last: 'the last castle standing', time: 'the best castle and the most buildings when time ran out', none: 'nobody was left', fallen: 'your castle fell' }[msg.reason] || '';
  const won = (msg.winners || []).includes(app.myId);
  $('over-title').textContent = !win ? 'Game over' : won ? 'Your kingdom wins!' : `${win.name} wins`;
  $('over-title').style.color = won ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = why ? `<span>${why}</span>` : '';
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>#</th><th>Kingdom</th><th>Castle</th><th>Buildings</th><th>Kills</th><th>Lost</th><th>Score</th><th></th></tr>';
  const clockOf = (s) => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;
  list.forEach((r, i) => {
    const tr = document.createElement('tr');
    for (const v of [i + 1, r.name + (r.bot ? ' (bot)' : '') + (win && r.id === win.id ? ' ★' : '') + ((r.mates || []).length ? ' +' + r.mates.length : ''), `${r.hp}%`, r.bld || 0, r.kills || 0, r.lost || 0, r.score, r.out ? `fell at ${clockOf(r.outAt)}` : r.gone ? 'left' : 'standing']) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (r.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  });
  $('over-stats').replaceChildren(table);
  finishOver();
}
// Board Games: the game cards (a picture drawn in code, the name, a line); `pick(id)` when one is chosen
function renderBgPick(box, cur, canPick, pick) {
  if (box.children.length !== BG_CARDS.length) {
    box.textContent = '';
    for (const [id, name, desc] of BG_CARDS) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'bg-card'; b.dataset.game = id;
      const cv = document.createElement('canvas'); paintBgCard(cv, id);
      const t = document.createElement('div');
      t.innerHTML = '<b></b><small></small>';
      t.querySelector('b').textContent = name; t.querySelector('small').textContent = desc;
      b.append(cv, t);
      b.addEventListener('click', () => { if (box._pick) box._pick(id); });
      box.appendChild(b);
    }
  }
  box._pick = canPick ? pick : null;
  for (const b of box.children) { b.classList.toggle('selected', b.dataset.game === cur); b.disabled = !canPick; }
}

// Kingdoms: the lobby's map vote (everyone votes; the cards show the votes so far; every map is ready)
function renderKdVote() {
  const box = $('kd-vote');
  if (!box.children.length) {
    for (const id of KD_MAP_IDS) {
      const M = KD_MAPS[id], b = document.createElement('button');
      b.className = 'kd-card'; b.dataset.map = id;
      const cv = document.createElement('canvas'); cv.width = 96; cv.height = 96;
      const g = cv.getContext('2d');
      paintKdPreview(g, id, 96, 96);
      const t = document.createElement('div');
      t.innerHTML = '<b></b><small></small><span class="kd-votes"></span>';
      t.querySelector('b').textContent = M.name;
      t.querySelector('small').textContent = M.desc;
      b.append(cv, t);
      b.addEventListener('click', () => { const mine = (app.roster.find(p => p.id === app.myId) || {}).kv; sendToServer({ t: 'kdVote', map: mine === id ? null : id }); });
      box.appendChild(b);
    }
  }
  const mine = (app.roster.find(p => p.id === app.myId) || {}).kv;
  const votes = app.roster.filter(p => !p.dummy && !p.bot).map(p => p.kv).filter(Boolean);
  const best = Math.max(0, ...KD_MAP_IDS.map(id => votes.filter(v => v === id).length));
  for (const b of box.children) {
    const id = b.dataset.map, n = votes.filter(v => v === id).length;
    b.classList.toggle('mine', mine === id);
    b.classList.toggle('lead', !!best && n === best);
    b.querySelector('.kd-votes').textContent = !KD_MAPS[id].ready ? '' : `${n} vote${n === 1 ? '' : 's'}${mine === id ? ' · your vote' : ''}`;
  }
}

// Deathrun: everyone's points (finishing 1st / 2nd / 3rd, and the Killer's kills), best first; a tie is a shared win
function showDrOver(msg) {
  const list = msg.standings || [], top = list[0];
  const winners = top ? list.filter(e => e.pts === top.pts) : [];
  const mine = winners.some(e => e.id === app.myId);
  $('over-title').textContent = !top ? 'Deathrun over' : winners.length > 1 ? (mine ? `A shared win! ${winners.length} of you on ${top.pts} points` : `A shared win on ${top.pts} points`) : mine ? 'You win Deathrun!' : `${top.name} wins Deathrun`;
  $('over-title').style.color = mine ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = top ? `<span>${top.pts} point${top.pts === 1 ? '' : 's'}</span>` : '';
  const table = document.createElement('table');
  table.innerHTML = '<tr><th></th><th>Player</th><th>Points</th><th>Kills</th><th>Finishes</th><th>As the Killer</th></tr>';
  let place = 0, last = null;
  list.forEach((e, k) => {
    if (e.pts !== last) { place = k + 1; last = e.pts; }
    const tr = document.createElement('tr');
    for (const v of [place, e.name, e.pts, e.kills, e.fins, `${e.krounds} round${e.krounds === 1 ? '' : 's'}`]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (e.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  });
  $('over-stats').replaceChildren(table);
  finishOver();
}

// Blend In: points, catches as the hunter, jobs or gems, rounds survived, best first
function showHdOver(msg) {
  const list = msg.standings || [], top = list[0];
  const winners = top ? list.filter(e => e.pts === top.pts) : [];
  const mine = winners.some(e => e.id === app.myId);
  const gem = msg.hdMode === 'gem';
  $('over-title').textContent = !top ? 'Blend In over' : winners.length > 1 ? (mine ? `A shared win! ${winners.length} of you on ${top.pts} points` : `A shared win on ${top.pts} points`) : mine ? 'You win Blend In!' : `${top.name} wins Blend In`;
  $('over-title').style.color = mine ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = top ? `<span>${top.pts} point${top.pts === 1 ? '' : 's'}</span>` : '';
  const table = document.createElement('table');
  table.innerHTML = `<tr><th></th><th>Player</th><th>Points</th><th>Caught as the hunter</th><th>${gem ? 'Gems' : 'Jobs'}</th><th>Rounds survived</th><th>Times caught</th></tr>`;
  let place = 0, last = null;
  list.forEach((e, k) => {
    if (e.pts !== last) { place = k + 1; last = e.pts; }
    const tr = document.createElement('tr');
    for (const v of [place, e.name + (e.left ? ' (left)' : ''), e.pts, e.catches, gem ? e.gems : e.tasks, e.surv, e.caught]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (e.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  });
  const note = document.createElement('p'); note.className = 'note';
  note.textContent = `${msg.rounds || 0} round${msg.rounds === 1 ? '' : 's'} of ${gem ? 'Gem grab' : 'Task mode'}.`;
  $('over-stats').replaceChildren(table, note);
  finishOver();
}

// FPV drones: the race's places, times and best laps (or, when the leader ended free flight, just that)
// Laser drones: rounds won, kills and deaths, best first
function showLzOver(msg) {
  const st = msg.standings || [], top = st[0];
  const tie = top && st[1] && st[1].wins === top.wins && st[1].kills === top.kills;
  $('over-title').textContent = !top ? 'Match over' : tie ? 'A draw at the top' : top.id === app.myId ? 'You win the match!' : `${top.name} wins the match`;
  $('over-title').style.color = top && !tie && top.id === app.myId ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = top ? `<span>${top.wins} round${top.wins === 1 ? '' : 's'} won</span>` : '';
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>#</th><th>Pilot</th><th>Rounds won</th><th>Kills</th><th>Deaths</th></tr>';
  st.forEach((r, i) => {
    const tr = document.createElement('tr');
    for (const v of [i + 1, r.name + (r.left ? ' (left)' : ''), r.wins, r.kills, r.deaths]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (r.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  });
  const note = document.createElement('p'); note.className = 'note';
  note.textContent = `${msg.rounds || 0} of ${msg.of || msg.rounds || 0} rounds played on the Laser Arena.`;
  $('over-stats').replaceChildren(table, note);
  finishOver();
  boardLine(msg);
}
// the drone leaderboard: add my result (logged in) and say so under the results (Menu → Drone leaderboard shows it)
function boardLine(msg) {
  const stats = $('over-stats').firstChild;
  submitDroneResult(msg, app.myId, app.mode === 'practice').then(text => {
    if (!text || $('over').classList.contains('hidden') || $('over-stats').firstChild !== stats) return;
    const p = document.createElement('p'); p.className = 'note';
    p.textContent = text + ' (Menu → Drone leaderboard)';
    $('over-stats').appendChild(p);
  });
}
// Carts vs Drones: rounds won by each team, then every player's carts blown up, wrecks, damage and finishes
function showCdOver(msg) {
  const st = msg.standings || [], sc = msg.score || { A: 0, B: 0 }, me = st.find(r => r.id === app.myId);
  const names = { A: 'Orange', B: 'Blue' }, cols = { A: '#ff8a2a', B: '#3aa0ff' };
  $('over-title').textContent = !msg.winner ? 'A draw' : me && me.team === msg.winner ? 'Your team wins!' : `${names[msg.winner]} wins`;
  $('over-title').style.color = msg.winner ? cols[msg.winner] : 'var(--text)';
  $('over-score').innerHTML = `<span style="color:${cols.A}">${sc.A}</span> – <span style="color:${cols.B}">${sc.B}</span>`;
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>Team</th><th>Player</th><th>Carts blown up</th><th>Damage</th><th>Wrecked</th><th>Finishes</th></tr>';
  for (const r of st) {
    const tr = document.createElement('tr');
    for (const v of [names[r.team] || '', r.name + (r.left ? ' (left)' : ''), r.kills, r.dmg, r.wrecks, r.fin]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    tr.style.color = r.id === app.myId ? 'var(--accent)' : cols[r.team];
    table.appendChild(tr);
  }
  const note = document.createElement('p'); note.className = 'note';
  note.textContent = `${msg.rounds || 0} of ${msg.of || msg.rounds || 0} rounds played on Ridgeway.${msg.winner || !msg.prog ? '' : ' Level on rounds: the team whose carts got further down the road wins (none did).'}`;
  $('over-stats').replaceChildren(table, note);
  finishOver();
}
function showFpvOver(msg) {
  if (msg.lz) return showLzOver(msg);
  if (msg.cd) return showCdOver(msg);
  const fmt = (s) => { if (!(s >= 0)) return '—'; const m = Math.floor(s / 60), r = s - m * 60; return `${m}:${r < 10 ? '0' : ''}${r.toFixed(2)}`; };
  const res = msg.results || [];
  const win = res.find(r => r.pos === 1 && r.time != null);
  $('over-title').textContent = !msg.race ? 'Free flight over' : !win ? 'Race over' : win.id === app.myId ? (res.length > 1 ? 'You win the race!' : 'Finished!') : `${win.name} wins the race`;
  $('over-title').style.color = win && win.id === app.myId ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = win ? `<span>${fmt(win.time)}</span>` : '';
  if (!msg.race) { $('over-stats').replaceChildren(); finishOver(); return; }
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>#</th><th>Pilot</th><th>Time</th><th>Best lap</th><th>Laps</th></tr>';
  for (const r of res) {
    const tr = document.createElement('tr');
    const laps = r.laps && r.laps.length ? r.laps.map(fmt).join('  ') : '—';
    for (const v of [r.pos || '–', r.name + (r.left ? ' (left)' : r.late ? ' (joined late)' : ''), r.time != null ? fmt(r.time) : 'did not finish', fmt(r.best), laps]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    if (r.id === app.myId) tr.style.color = 'var(--accent)';
    table.appendChild(tr);
  }
  $('over-stats').replaceChildren(table);
  finishOver();
  boardLine(msg);
}

function showDmOver(msg) {
  const winner = msg.stats.find(s => s.id === msg.winner);
  $('over-title').textContent = msg.reason === 'draw' ? 'Draw — tied on kills'
    : msg.reason === 'forfeit' ? `${winner ? winner.name : 'Nobody'} wins — everyone else left`
      : `${winner ? (winner.id === app.myId ? 'You win' : `${winner.name} wins`) : 'Match over'}${msg.reason === 'time' ? ' (time)' : ''}`;
  $('over-title').style.color = winner && winner.id === app.myId ? 'var(--accent)' : 'var(--text)';
  $('over-score').innerHTML = winner ? `<span>${winner.kills} kill${winner.kills === 1 ? '' : 's'}</span>` : '';
  const table = document.createElement('table');
  table.innerHTML = '<tr><th>Player</th><th>Kills</th><th>Deaths</th><th>HS</th><th>Damage</th></tr>';
  for (const s of msg.stats.slice().sort((a, b) => b.kills - a.kills || a.deaths - b.deaths)) {
    const tr = document.createElement('tr');
    for (const v of [s.name, s.kills, s.deaths, s.hs || 0, s.dmg || 0]) { const td = document.createElement('td'); td.textContent = v; tr.appendChild(td); }
    table.appendChild(tr);
  }
  $('over-stats').replaceChildren(table);
  finishOver();
}

// ---------- settings screen ----------
function bindSettings() {
  // ---- tabs ----
  for (const t of document.querySelectorAll('#settings .tab')) {
    t.addEventListener('click', () => {
      for (const o of document.querySelectorAll('#settings .tab')) o.classList.toggle('selected', o === t);
      for (const p of document.querySelectorAll('#settings .tab-page')) p.classList.toggle('hidden', p.dataset.page !== t.dataset.tab);
      if (t.dataset.tab === 'crosshair') syncCrosshair();
    });
  }
  // ---- FPV drones ----
  for (const sel of document.querySelectorAll('select.dr-axis')) for (const [v, t] of [['thr', 'Throttle (up / down)'], ['yaw', 'Turn (yaw)'], ['pitch', 'Tilt forward / back (pitch)'], ['roll', 'Roll left / right'], ['none', 'Nothing']]) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
  const syncDrones = app.syncDrones = () => {
    const d = droneSettings(settings);
    $('dr-fly').value = d.fly; $('dr-cam').value = d.cam;
    $('dr-tilt').value = d.tilt; $('dr-tilt-out').textContent = `${d.tilt}°`;
    $('dr-fov').value = d.fov; $('dr-fov-out').textContent = `${d.fov}°`;
    $('dr-sticks').value = d.sticks; $('dr-spring').checked = !!d.spring; $('dr-pad').value = d.pad;
    $('dr-size').value = d.size; $('dr-size-out').textContent = `${Math.round(d.size * 100)}%`;
    $('dr-thrmid').value = d.thrMid; $('dr-thrmid-out').textContent = Number(d.thrMid).toFixed(2);
    $('dr-threxpo').value = d.thrExpo; $('dr-threxpo-out').textContent = Number(d.thrExpo).toFixed(2);
    $('dr-rate').value = d.rate; $('dr-rate-out').textContent = `${d.rate}°/s`;
    $('dr-expo').value = d.expo; $('dr-expo-out').textContent = Number(d.expo).toFixed(2);
    const ax = d.sticks === 'custom' ? d.axes : STICK_MODES[d.sticks] || STICK_MODES.mode2;
    // (the four boxes are always open: changing one while on Mode 1–4 turns the layout into Custom, starting from that
    // mode. They used to be greyed out unless Custom was picked, and a change made anyway did nothing: owner, Dec 2026)
    for (const k of ['ly', 'lx', 'ry', 'rx']) { $(`dr-${k}`).value = ax[k]; $(`dr-${k}`).disabled = false; $(`dr-inv-${k}`).checked = !!d.inv[k]; }
    drawStickPreview(d);
  };
  const setDrone = (patch) => { settings.drone = { ...droneSettings(settings), ...patch }; saveSettings(); syncDrones(); };
  $('dr-fly').addEventListener('change', e => setDrone({ fly: e.target.value }));
  $('dr-cam').addEventListener('change', e => setDrone({ cam: e.target.value }));
  $('dr-tilt').addEventListener('input', e => setDrone({ tilt: Number(e.target.value) }));
  $('dr-fov').addEventListener('input', e => setDrone({ fov: Number(e.target.value) }));
  $('dr-size').addEventListener('input', e => setDrone({ size: Number(e.target.value) }));
  $('dr-thrmid').addEventListener('input', e => setDrone({ thrMid: Number(e.target.value) }));
  $('dr-threxpo').addEventListener('input', e => setDrone({ thrExpo: Number(e.target.value) }));
  $('dr-rate').addEventListener('input', e => setDrone({ rate: Number(e.target.value) }));
  $('dr-expo').addEventListener('input', e => setDrone({ expo: Number(e.target.value) }));
  $('dr-spring').addEventListener('change', e => setDrone({ spring: e.target.checked }));
  $('dr-pad').addEventListener('change', e => setDrone({ pad: e.target.value }));
  $('dr-sticks').addEventListener('change', e => {
    const d = droneSettings(settings), v = e.target.value;
    // switching to Custom starts from the layout you had
    setDrone(v === 'custom' ? { sticks: v, axes: { ...(d.sticks === 'custom' ? d.axes : STICK_MODES[d.sticks] || STICK_MODES.mode2) } } : { sticks: v });
  });
  for (const k of ['ly', 'lx', 'ry', 'rx']) {
    $(`dr-${k}`).addEventListener('change', e => {
      const d = droneSettings(settings), axes = { ...stickAxes(d) }, v = e.target.value, was = axes[k];
      // each job on one axis only: whatever had this job takes the one this axis had
      if (v !== 'none') for (const o of ['ly', 'lx', 'ry', 'rx']) if (o !== k && axes[o] === v) axes[o] = was;
      axes[k] = v;
      setDrone({ sticks: 'custom', axes });
    });
    $(`dr-inv-${k}`).addEventListener('change', e => setDrone({ inv: { ...droneSettings(settings).inv, [k]: e.target.checked } }));
  }
  $('btn-dr-reset').addEventListener('click', () => { settings.drone = { ...DRONE_DEFAULTS }; saveSettings(); syncDrones(); });
  $('pause-fly').addEventListener('change', e => { setDrone({ fly: e.target.value }); if (app.game && app.game.setFly) app.game.setFly(e.target.value); });
  syncDrones();
  // ---- general ----
  const sync = () => {
    $('set-sens').value = settings.sens; $('sens-out').textContent = Number(settings.sens).toFixed(2);
    $('set-fov').value = settings.fov; $('fov-out').textContent = `${settings.fov}°`;
    $('set-vol').value = settings.volume; $('vol-out').textContent = `${Math.round(settings.volume * 100)}%`;
    const amb = settings.ambience == null ? 0.6 : settings.ambience;
    $('set-amb').value = amb; $('amb-out').textContent = amb > 0 ? `${Math.round(amb * 100)}%` : 'off';
    const shk = settings.camShake == null ? 0.5 : settings.camShake;
    $('set-shake').value = shk; $('shake-out').textContent = shk > 0 ? `${Math.round(shk * 100)}%` : 'off';
    const bob = settings.headBob == null ? 0.5 : settings.headBob;
    $('set-bob').value = bob; $('bob-out').textContent = bob > 0 ? `${Math.round(bob * 100)}%` : 'off';
    $('set-touch').value = settings.touchMode;
    $('set-mapcol').value = String(settings.mapColor | 0);
    $('set-invert').checked = settings.invert;
    $('set-chat').checked = settings.showChat !== false;
    $('set-opentell').checked = settings.openTell !== false;
    document.body.classList.toggle('no-chat', settings.showChat === false);
  };
  app.syncGeneral = sync;
  sync();
  $('set-sens').addEventListener('input', e => { settings.sens = Number(e.target.value); sync(); saveSettings(); });
  $('set-fov').addEventListener('input', e => { settings.fov = Number(e.target.value); sync(); saveSettings(); });
  $('set-vol').addEventListener('input', e => { settings.volume = Number(e.target.value); setVolume(settings.volume); sync(); saveSettings(); });
  $('set-shake').addEventListener('input', e => { settings.camShake = Number(e.target.value); sync(); saveSettings(); });
  ['Red', 'Blue', 'Green', 'Orange', 'Purple', 'White'].forEach((n, i) => { const o = document.createElement('option'); o.value = String(i); o.textContent = n; $('set-mapcol').appendChild(o); });
  $('set-mapcol').addEventListener('change', e => { settings.mapColor = Number(e.target.value); saveSettings(); });
  $('set-bob').addEventListener('input', e => { settings.headBob = Number(e.target.value); sync(); saveSettings(); });
  $('set-amb').addEventListener('input', e => { settings.ambience = Number(e.target.value); setAmbienceVolume(settings.ambience); sync(); saveSettings(); });
  $('set-touch').addEventListener('change', e => { settings.touchMode = e.target.value; saveSettings(); });
  $('set-invert').addEventListener('change', e => { settings.invert = e.target.checked; saveSettings(); });
  $('set-opentell').addEventListener('change', e => { settings.openTell = e.target.checked; sync(); saveSettings(); renderPauseOffer(); });
  $('set-chat').addEventListener('change', e => { settings.showChat = e.target.checked; sync(); saveSettings(); });
  // ---- Board games ----
  const bgSync = () => {
    const B = settings.bgs = { ...BG_SETTINGS_DEFAULTS, ...(settings.bgs || {}) };
    $('bgs-legal').checked = B.showLegal !== false;
    $('bgs-queen').checked = !!B.autoQueen;
    $('bgs-pieces').value = B.pieces === 'modern' ? 'modern' : 'classic';
    $('bgs-board').value = ['wood', 'green', 'blue'].includes(B.board) ? B.board : 'wood';
    $('bgs-cam').value = B.camSens || 1; $('bgs-cam-out').textContent = `${Math.round((B.camSens || 1) * 100)}%`;
  };
  app.syncBg = bgSync;
  bgSync();
  const bgSet = (k, v) => { settings.bgs = { ...settings.bgs, [k]: v }; bgSync(); saveSettings(); if (app.game && app.game.bgMode) app.game.applyBgSettings(settings.bgs); };
  $('bgs-legal').addEventListener('change', e => bgSet('showLegal', e.target.checked));
  $('bgs-queen').addEventListener('change', e => bgSet('autoQueen', e.target.checked));
  $('bgs-pieces').addEventListener('change', e => bgSet('pieces', e.target.value));
  $('bgs-board').addEventListener('change', e => bgSet('board', e.target.value));
  $('bgs-cam').addEventListener('input', e => bgSet('camSens', Number(e.target.value)));
  // ---- Appearance: the menus' style and colour (uitheme.js) ----
  app.syncUi = bindAppearance($('ui-appearance'), () => settings.ui, (ui) => { settings.ui = ui; saveSettings(); });

  // ---- key bindings ----
  let listening = null;
  const renderKeys = () => {
    const k = keyMap(settings.keys);
    const used = {};
    for (const code of Object.values(k)) used[code] = (used[code] || 0) + 1;
    $('keybinds').innerHTML = ACTIONS.map(([act, label]) =>
      `<div class="kb-row"><span>${label}</span><button class="kb-key${listening === act ? ' listening' : ''}${used[k[act]] > 1 ? ' conflict' : ''}" data-act="${act}">${listening === act ? 'Press a key…' : keyLabel(k[act])}</button></div>`).join('');
    $('ctrl-warning').classList.toggle('hidden', !Object.values(k).some(c => /^Control/.test(c)));
  };
  app.renderKeys = renderKeys;
  $('keybinds').addEventListener('click', e => {
    const b = e.target.closest('.kb-key');
    if (!b) return;
    listening = listening === b.dataset.act ? null : b.dataset.act;
    renderKeys();
  });
  window.addEventListener('keydown', e => {
    if (!listening) return;
    e.preventDefault(); e.stopPropagation();
    if (e.code === 'Escape' && listening !== 'menu') { listening = null; renderKeys(); return; }
    const k = keyMap(settings.keys);
    // the key was used by another action: swap them
    const clash = Object.keys(k).find(a => a !== listening && k[a] === e.code);
    const next = { ...k, [listening]: e.code };
    if (clash) next[clash] = k[listening];
    settings.keys = next;
    listening = null;
    renderKeys();
    saveSettings();
  }, true);
  $('btn-keys-reset').addEventListener('click', () => { settings.keys = { ...DEFAULT_KEYS }; listening = null; renderKeys(); saveSettings(); });
  renderKeys();

  // ---- crosshair ----
  const XH = ['length', 'thickness', 'gap', 'opacity'];
  let demoT = 0;
  const syncCrosshair = () => {
    const c = settings.crosshair = crosshairCfg(settings.crosshair);
    $('xh-color').value = c.color;
    for (const k of XH) { $(`xh-${k}`).value = c[k]; $(`xh-${k}-out`).textContent = k === 'opacity' ? `${Math.round(c[k] * 100)}%` : c[k]; }
    $('xh-outline').checked = c.outline; $('xh-dot').checked = c.dot; $('xh-dynamic').checked = c.dynamic; $('xh-recoil').checked = c.recoil;
    $('xh-code').value = crosshairCode(c);
    // the preview "fires" a spray: the gap opens, and with follow recoil the crosshair climbs and sways
    const demo = $('xh-demo').checked, k = Math.sin(demoT) * 0.5 + 0.5;
    drawCrosshair($('xh-preview'), c, demo ? k * 18 : 0, demo && c.recoil ? Math.sin(demoT * 2.7) * 9 * k : 0, demo && c.recoil ? -k * 38 : 0);
  };
  const xhChange = () => {
    const c = settings.crosshair;
    c.color = $('xh-color').value;
    for (const k of XH) c[k] = Number($(`xh-${k}`).value);
    c.outline = $('xh-outline').checked; c.dot = $('xh-dot').checked; c.dynamic = $('xh-dynamic').checked; c.recoil = $('xh-recoil').checked;
    syncCrosshair();
    saveSettings();
  };
  for (const id of ['xh-color', ...XH.map(k => `xh-${k}`), 'xh-outline', 'xh-dot', 'xh-dynamic', 'xh-recoil']) $(id).addEventListener('input', xhChange);
  $('xh-demo').addEventListener('change', () => {
    const tick = () => {
      if (!$('xh-demo').checked || $('settings').classList.contains('hidden')) { syncCrosshair(); return; }
      demoT += 0.08; syncCrosshair(); requestAnimationFrame(tick);
    };
    tick();
  });
  $('btn-xh-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('xh-code').value); toast('Crosshair code copied'); } catch (e) { $('xh-code').select(); }
  });
  $('btn-xh-import').addEventListener('click', () => {
    const c = parseCrosshairCode($('xh-import').value);
    if (!c) { toast('That code doesn\'t look right.'); return; }
    settings.crosshair = c; $('xh-import').value = ''; syncCrosshair(); saveSettings(); toast('Crosshair imported');
  });
  $('btn-xh-reset').addEventListener('click', () => { settings.crosshair = { ...DEFAULT_CROSSHAIR }; syncCrosshair(); saveSettings(); });
  app.syncCrosshair = syncCrosshair;

  // ---- phone layout ----
  $('btn-layout-edit').addEventListener('click', () => {
    if (app.game) app.game.input.enabled = false;
    $('settings').classList.add('hidden');
    openLayoutEditor(settings.touchLayout, (layout) => {
      settings.touchLayout = layout;
      saveSettings();
      if (app.game) app.game.input.enabled = true;
      $('settings').classList.remove('hidden');
      applyTouchLayout(settings.touchLayout);
    });
  });
  $('btn-layout-reset').addEventListener('click', () => { settings.touchLayout = {}; applyTouchLayout({}); saveSettings(); toast('Phone layout reset'); });

  // ---- graphics ----
  const renderGfx = () => {
    const g = settings.graphics = { preset: 'auto', custom: {}, ...(settings.graphics || {}) };
    $('set-preset').value = g.preset;
    const cur = resolveGraphics(g, isTouchDevice());
    const custom = g.preset === 'custom';
    $('gfx-custom').innerHTML = GFX_OPTIONS.map(([key, label, choices]) =>
      `<label class="field"><span>${label}</span><select data-gfx="${key}" ${custom ? '' : 'disabled'}>${choices.map(([v, t]) =>
        `<option value="${v}" ${String(cur[key]) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`).join('');
  };
  app.renderGfx = renderGfx;
  // changed during a game: the game takes it straight away (no need to leave and start again)
  const liveGfx = app.liveGfx = () => { if (app.game && app.game.applyGraphics) { try { app.game.applyGraphics(resolvedQuality()); } catch (err) { console.warn('graphics change', err); } } };
  $('set-preset').addEventListener('change', e => {
    const g = settings.graphics;
    // switching to Custom starts from whatever was showing
    if (e.target.value === 'custom' && g.preset !== 'custom') { const { preset, ...cur } = resolveGraphics(g, isTouchDevice()); g.custom = cur; void preset; }
    g.preset = e.target.value;
    renderGfx(); saveSettings(); liveGfx();
  });
  $('gfx-custom').addEventListener('change', e => {
    const key = e.target.dataset.gfx;
    if (!key) return;
    const opt = GFX_OPTIONS.find(o => o[0] === key);
    const raw = e.target.value;
    const val = opt[2].map(c => c[0]).find(v => String(v) === raw);
    settings.graphics.custom = { ...settings.graphics.custom, [key]: val };
    saveSettings(); liveGfx();
  });
  renderGfx();
  void PRESETS;
}

// ---------- account screen ----------
function bindAccount() {
  let mode = 'login';
  const setMode = (m) => {
    mode = m;
    for (const t of document.querySelectorAll('#account .tab')) t.classList.toggle('selected', t.dataset.acct === m);
    for (const el of document.querySelectorAll('#account .acct-signup')) el.classList.toggle('hidden', m !== 'signup');
    $('btn-acct-forgot').classList.toggle('hidden', m !== 'login');
    $('btn-acct-go').textContent = m === 'signup' ? 'Create account' : 'Log in';
    $('acct-pass').autocomplete = m === 'signup' ? 'new-password' : 'current-password';
    $('acct-msg').textContent = '';
  };
  for (const t of document.querySelectorAll('#account .tab')) t.addEventListener('click', () => setMode(t.dataset.acct));
  const go = async () => {
    const user = $('acct-user').value.trim(), pass = $('acct-pass').value;
    if (mode === 'signup' && pass !== $('acct-pass2').value) { $('acct-msg').textContent = 'The two passwords are different. Type them again.'; return; }
    $('acct-msg').textContent = mode === 'signup' ? 'Creating your account…' : 'Logging in…';
    try {
      if (mode === 'signup') await acct.signUp(user, pass);
      else await acct.logIn(user, pass);
      $('acct-pass').value = $('acct-pass2').value = '';
      $('acct-msg').textContent = '';
    } catch (e) { $('acct-msg').textContent = e.message || String(e); }
  };
  $('btn-acct-go').addEventListener('click', go);
  for (const id of ['acct-user', 'acct-pass', 'acct-pass2']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter') go(); });
  $('btn-acct-forgot').addEventListener('click', () => {
    $('acct-msg').textContent = "Ask the game's owner to reset your password. They'll give you a temporary one: log in with it, then press \"Change password\" to pick your own.";
  });
  $('btn-acct-changepass').addEventListener('click', showNewPassword);
  $('btn-acct-newpass').addEventListener('click', async () => {
    $('acct-newpass-msg').textContent = 'Saving…';
    try {
      await acct.setNewPassword($('acct-newpass-input').value);
      $('acct-newpass-input').value = '';
      $('acct-newpass').classList.add('hidden');
      $('btn-acct-changepass').classList.remove('hidden');
      toast('New password saved');
    } catch (e) { $('acct-newpass-msg').textContent = e.message || String(e); }
  });
  $('btn-acct-logout').addEventListener('click', () => releaseDevice().finally(() => acct.logOut()));
  acct.onAccountChange(() => { renderAccount(); onLogin(); hideBackrooms(); syncUnlock(); renderLobby(); if (!$('practice').classList.contains('hidden')) renderPracticeMenu(); });
  setMode('login');
}

function showNewPassword() {
  $('acct-newpass-msg').textContent = '';
  $('acct-newpass').classList.remove('hidden');
  $('btn-acct-changepass').classList.add('hidden');
  $('acct-newpass-input').focus();
}

function renderAccount() {
  const on = acct.accountsEnabled(), p = acct.currentProfile();
  $('acct-off').classList.toggle('hidden', on);
  $('acct-out').classList.toggle('hidden', !on || !!p);
  $('acct-in').classList.toggle('hidden', !p);
  ($('btn-account').querySelector('.ui-ml') || $('btn-account')).textContent = p ? `Account (${p.username})` : 'Account';
  { const ms = $('btn-account').querySelector('.ui-ms'); if (ms) ms.textContent = p ? p.username : 'Log in'; }   // the new style's top bar shows just the name
  if (!p) return;
  $('acct-name').textContent = p.username;
  $('acct-balance').textContent = `Balance $${(p.balance_cents / 100).toFixed(2)}`;
  const fav = acct.favouriteWeapon(p);
  const kd = p.deaths ? (p.kills / p.deaths).toFixed(2) : String(p.kills);
  const hsp = p.kills ? `${Math.round(p.headshots / p.kills * 100)}%` : '—';
  const stats = [
    ['Kills', p.kills], ['Deaths', p.deaths], ['K/D', kd], ['Headshots', `${p.headshots} (${hsp})`], ['Damage', p.damage],
    ['Matches played', p.matches_played], ['Matches won', p.matches_won], ['Rounds won', p.rounds_won], ['Deathmatch wins', p.dm_wins],
    ['Favourite weapon', fav && WEAPONS[fav] ? WEAPONS[fav].name : '—'],
  ];
  // Kingdoms (once played)
  // Board Games (once played)
  for (const [g, name] of [['chess', 'Chess'], ['check', 'Checkers'], ['c4', 'Connect 4'], ['ships', 'Battleship']]) if (p[`bg_${g}_played`]) stats.push([`${name}: played`, p[`bg_${g}_played`]], [`${name}: won`, p[`bg_${g}_won`] || 0]);
  // Estates (its own mode since v8.9; once played)
  if (p.es_played) stats.push(['Estates: played', p.es_played], ['Estates: won', p.es_won || 0], ['Estates: top 3', p.es_podium || 0]);
  if (p.cd_played) stats.push(['Carts vs Drones: played', p.cd_played], ['Carts vs Drones: won', p.cd_won || 0], ['Carts vs Drones: carts blown up', p.cd_wrecked || 0]);
  if (p.kd_matches) stats.push(['Kingdoms matches', p.kd_matches], ['Kingdoms wins', p.kd_wins], ['Kingdoms: enemy troops killed', p.kd_kills], ['Kingdoms: buildings built', p.kd_built], ['Kingdoms: buildings destroyed', p.kd_wrecked]);
  $('acct-stats').innerHTML = stats.map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('');
}

// logged in: use the account's username and its saved settings
let loadedFor = null;
function onLogin() {
  const p = acct.currentProfile();
  if (!p) { loadedFor = null; return; }
  checkDaily(p.id, () => !!app.game);   // daily login-streak reward (v10.6): waits until you are out of a game
  $('name').value = p.username;
  settings.name = p.username;
  if (loadedFor === p.id) return;
  loadedFor = p.id;
  const remote = p.settings || {};
  if (Object.keys(remote).length) {
    for (const k of SYNCED) if (remote[k] !== undefined) settings[k] = remote[k];
    settings.crosshair = crosshairCfg(settings.crosshair);
    settings.ui = applyUi(settings.ui);
    app.syncUi && app.syncUi();
    setVolume(settings.volume);
    setAmbienceVolume(ambienceVolume());
    try { const { touch, ...rest } = settings; localStorage.setItem(STORE, JSON.stringify(rest)); } catch (e) { /* ignore */ }
    app.syncGeneral && app.syncGeneral(); app.syncDrones && app.syncDrones(); app.renderKeys && app.renderKeys(); app.syncCrosshair && app.syncCrosshair(); app.renderGfx && app.renderGfx(); app.liveGfx && app.liveGfx();
    applyTouchLayout(settings.touchLayout);
    toast('Loaded your saved settings');
  } else saveSettings();   // first login: upload this device's settings
}

// After a real online match, add it to the account (practice and bot games never count for the stats).
// Every other game that ends (any mode, Practice and bot games too: owner's request, v10.5) still pays money into
// the balance through earn_play (playReward below), without touching any stats.
async function reportToAccount(msg) {
  if (!acct.loggedIn()) return;
  // admin panel: a game with any cheat switched on pays no coins and saves no stats
  if (adminp.usedThisGame()) { toast('No coins or stats for this game: admin cheats were on', 5000); return; }
  const real = !app.botGame && app.mode !== 'practice';
  const full = real && (msg.mode === 'hd' ? !!msg.online : msg.mode === 'fpv' && msg.cd ? !!msg.online
    : !!app.game && !['br', 'fpv', 'dr', 'kd', 'bg', 'es', 'hx'].includes(msg.mode));
  if (!full) return earnForPlay(msg);
  // Blend In: online matches only; pays like a match (catches as kills, rounds survived as rounds won), no shooter stats
  if (msg.mode === 'hd') {
    if (!acct.loggedIn() || app.botGame || app.mode === 'practice' || !msg.online) return;
    const list = msg.standings || [], me = list.find(e => e.id === app.myId);
    if (!me) return;
    try {
      const r = await acct.reportMatch({ mode: 'hd', won: !!list[0] && me.pts === list[0].pts, kills: me.catches, deaths: me.caught, headshots: 0, damage: 0, roundsWon: me.surv, weaponKills: {} });
      if (r && r.bonus_cents) toast(`[[coin]] +$${(r.bonus_cents / 100).toFixed(2)} added to your balance (spend it on cases under Skins)`, 5000);
    } catch (e) { toast(`Couldn't save the match: ${e.message}`); }
    return;
  }
  if (msg.mode === 'fpv' && msg.cd) return reportCd(msg);
  if (!acct.loggedIn() || app.botGame || app.mode === 'practice' || !app.game || msg.mode === 'br' || msg.mode === 'fpv' || msg.mode === 'dr' || msg.mode === 'kd' || msg.mode === 'bg' || msg.mode === 'es' || msg.mode === 'hx') return;
  const me = msg.stats.find(s => s.id === app.myId);
  if (!me) return;
  const dm = msg.mode === 'dm';
  const won = dm ? msg.winner === app.myId : msg.winner === me.team;
  try {
    const r = await acct.reportMatch({
      mode: dm ? 'dm' : 'wingman', won, kills: me.kills, deaths: me.deaths, headshots: me.hs, damage: me.dmg,
      roundsWon: dm ? 0 : (msg.score && msg.score[me.team]) || 0, weaponKills: app.game.weaponKills || {},
    });
    if (r && r.bonus_cents) toast(`[[coin]] +$${(r.bonus_cents / 100).toFixed(2)} added to your balance (spend it on cases under Skins)`, 5000);
    else toast('Stats saved to your account');
  } catch (e) { toast(`Couldn't save stats: ${e.message}`); }
}

// Money for any other finished game: { mode, won, points } for the database's earn_play (25 cents for playing, + 25 for
// a win, + up to 25 for how well you did there; points capped by the database). Null = nothing to pay for.
function playReward(msg) {
  const me = app.myId, cap = (n) => Math.max(0, Math.round(n || 0));
  const row = (list) => (list || []).find(r => r.id === me);
  if (msg.mode === 'fpv') {
    if (msg.lz) { const st = msg.standings || [], r = row(st), top = st[0], tie = top && st[1] && st[1].wins === top.wins && st[1].kills === top.kills; return r && { mode: 'lz', won: !!top && !tie && top.id === me, points: cap(r.wins * 5 + r.kills * 2) }; }
    if (msg.cd) { const r = row(msg.standings); return r && { mode: 'cd', won: !!msg.winner && msg.winner === r.team, points: cap(r.kills * 3 + (r.dmg || 0) / 50) }; }
    if (!msg.race) return { mode: 'fpv', won: false, points: 0 };
    const r = row(msg.results);
    return r && { mode: 'race', won: r.pos === 1 && r.time != null, points: r.time == null ? 3 : cap(25 - (r.pos - 1) * 5) };
  }
  if (msg.mode === 'br') { const r = (msg.stats || []).find(s => s.id === me); return r && { mode: 'br', won: !!r.escaped, points: r.escaped ? 20 : 5 }; }
  if (msg.mode === 'dr' || msg.mode === 'hd') {
    const st = msg.standings || [], r = row(st), top = st[0];
    return r && { mode: msg.mode, won: !!top && r.pts === top.pts, points: cap(r.pts) };
  }
  if (msg.mode === 'kd') {
    const list = msg.standings || [], r = row(list) || list.find(x => (x.mates || []).includes(me));
    return r && { mode: 'kd', won: (msg.winners || []).includes(me), points: cap((r.kills || 0) / 3 + (r.built || 0)) };
  }
  if (msg.mode === 'bg') { if (!(msg.seats || []).includes(me)) return null; return { mode: 'bg', won: msg.winner === me, points: msg.draw ? 12 : 4 }; }
  if (msg.mode === 'es') { const r = row(msg.standings); return r && { mode: 'es', won: msg.winner === me, points: cap(25 - (r.place - 1) * 6) }; }
  // Hexlands: paid like a board game (earn_play knows 'bg'; money only, no stats), more for a better place
  if (msg.mode === 'hx') { const r = row(msg.standings); return r && { mode: 'bg', won: msg.winner === me, points: cap(20 - (r.place - 1) * 5) }; }
  if (msg.mode === 'dm') { const r = (msg.stats || []).find(s => s.id === me); return r && { mode: 'dm', won: msg.winner === me, points: cap(r.kills * 2) }; }
  if (msg.stats) { const r = msg.stats.find(s => s.id === me); return r && { mode: 'wingman', won: msg.winner === r.team, points: cap(r.kills * 2 + ((msg.score && msg.score[r.team]) || 0)) }; }
  return null;
}
async function earnForPlay(msg) {
  const r = playReward(msg);
  // (a game over in under 45 s earns nothing: no ending a game at once again and again)
  if (!r || !app.playStart || performance.now() - app.playStart < 45000) return;
  try {
    const res = await acct.earnPlay(r.mode, r.won, r.points);
    if (res && res.bonus_cents) toast(`[[coin]] +$${(res.bonus_cents / 100).toFixed(2)} added to your balance (spend it on cases under Skins)`, 5000);
  } catch (e) { if (!/too soon|could not find the function|schema cache/i.test((e.raw || '') + e.message)) toast(`Couldn't add the money: ${e.message}`); }
}

// Carts vs Drones: online matches pay out like a 2v2 match (report_match, mode 'cd': carts blown up, blast damage, rounds
// won; it has its own counters on the account, not the shooter stats)
async function reportCd(msg) {
  if (!acct.loggedIn() || app.botGame || app.mode === 'practice' || !msg.online) return;
  const me = (msg.standings || []).find(s => s.id === app.myId);
  if (!me) return;
  try {
    const r = await acct.reportMatch({ mode: 'cd', won: !!msg.winner && msg.winner === me.team, kills: me.kills, deaths: me.wrecks, headshots: 0, damage: me.dmg, roundsWon: (msg.score && msg.score[me.team]) || 0, weaponKills: {} });
    if (r && r.bonus_cents) toast(`[[coin]] +$${(r.bonus_cents / 100).toFixed(2)} added to your balance (spend it on cases under Skins)`, 5000);
  } catch (e) { toast(`Couldn't save stats: ${e.message}`); }
}

// Settings → Drones: a picture of the two sticks with what each direction does
const DRONE_JOBS = { thr: ['Throttle', 'more', 'less'], yaw: ['Turn', 'right', 'left'], pitch: ['Tilt', 'forward', 'back'], roll: ['Roll', 'right', 'left'], none: ['Nothing', '', ''] };
function drawStickPreview(d) {
  const c = $('dr-preview');
  if (!c) return;
  const g = c.getContext('2d'), W = c.width = 420, H = c.height = 190;
  g.clearRect(0, 0, W, H);
  const ax = d.sticks === 'custom' ? d.axes : STICK_MODES[d.sticks] || STICK_MODES.mode2;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  [['l', 105], ['r', 315]].forEach(([s, x]) => {
    const y = 80, v = DRONE_JOBS[ax[s + 'y']] || DRONE_JOBS.none, h = DRONE_JOBS[ax[s + 'x']] || DRONE_JOBS.none;
    const iy = d.inv[s + 'y'], ix = d.inv[s + 'x'];
    g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 2; g.beginPath(); g.arc(x, y, 44, 0, 7); g.stroke();
    g.fillStyle = 'rgba(240,160,64,.9)'; g.beginPath(); g.arc(x, y, 12, 0, 7); g.fill();
    g.font = '700 11px system-ui, sans-serif'; g.fillStyle = '#a7a39a';
    g.fillText(s === 'l' ? 'LEFT STICK' : 'RIGHT STICK', x, 12);
    g.font = '600 11px system-ui, sans-serif'; g.fillStyle = '#f2efe8';
    if (v[1]) { g.fillText(iy ? v[2] : v[1], x, y - 55); g.fillText(iy ? v[1] : v[2], x, y + 55); }
    if (h[1]) { g.textAlign = 'right'; g.fillText(ix ? h[1] : h[2], x - 50, y); g.textAlign = 'left'; g.fillText(ix ? h[2] : h[1], x + 50, y); g.textAlign = 'center'; }
    g.font = '700 12px system-ui, sans-serif'; g.fillStyle = '#f0a040';
    g.fillText(`↕ ${v[0]}   ↔ ${h[0]}`, x, 160);
  });
  if (d.fly === 'easy') { g.font = '500 11px system-ui, sans-serif'; g.fillStyle = '#a7a39a'; g.fillText('Casual: the throttle stick climbs / sinks and springs back.', W / 2, 181); }
}

function openSub(id) {
  app.returnTo = app.game ? 'game' : (!$('lobby').classList.contains('hidden') ? 'lobby' : 'menu');
  if (app.game) $('pause').classList.add('hidden');
  show(id);
  // flying a drone: Settings opens on the Drones tab
  if (id === 'settings' && app.game && app.game.fpvMode) document.querySelector('#settings .tab[data-tab="drones"]').click();
}

function closeSub() {
  if (app.returnTo === 'game' && app.game) { hideScreens(); showPause(); }
  else show(app.returnTo === 'lobby' ? 'lobby' : 'menu');
}

// Phones: no pinch or double-tap zooming of the page (the game can't be un-zoomed with its own
// controls), and if the page does end up zoomed in, snap it back.
function stopPageZoom() {
  const typing = (e) => e.target && e.target.closest && e.target.closest('input, select, textarea');
  for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, e => e.preventDefault(), { passive: false });
  document.addEventListener('dblclick', e => { if (!typing(e)) e.preventDefault(); }, { passive: false });
  let lastTap = 0;
  document.addEventListener('touchend', e => {
    const now = Date.now(), quick = now - lastTap < 350;
    lastTap = now;
    // a second tap straight after the first would zoom: cancel that, but still press whatever was tapped
    if (quick && !typing(e) && e.cancelable && e.touches.length === 0) {
      e.preventDefault();
      const b = e.target.closest && e.target.closest('button, a, label, summary');
      if (b && !b.closest('#touch')) b.click();
    }
  }, { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
  const vv = window.visualViewport, meta = document.querySelector('meta[name="viewport"]');
  if (vv && meta) {
    const base = meta.getAttribute('content');
    vv.addEventListener('resize', () => {
      if (vv.scale > 1.02) {
        // re-stating the page scale makes the browser zoom back out
        meta.setAttribute('content', base + ', minimum-scale=1');
        setTimeout(() => meta.setAttribute('content', base), 300);
      }
    });
  }
}

// ---------- wire up ----------
function init() {
  fillIcons();   // white icons (icons.js) into every <i data-icon> in the page
  if (new URLSearchParams(location.search).has('uikit')) showUiKit();   // developer page: every shared piece of the style system
  renderPatchNotes($('patch-notes'));   // every update, top left of the home screen (patchnotes.js)
  hideBackrooms();
  $('name').value = settings.name || '';
  const params = new URLSearchParams(location.search);
  const invite = normaliseCode(params.get('join'));
  if (invite) {
    $('code').value = invite;
    $('invite-code').textContent = invite;
    $('invite').classList.remove('hidden');
    $('btn-join').classList.replace('secondary', 'primary');
    $('btn-host').classList.replace('primary', 'secondary');
  }

  $('btn-host').addEventListener('click', () => hostGame());
  bindOpenGames();
  initServerWake();
  $('btn-rejoin').addEventListener('click', () => { const code = lastRoom(); if (code) joinGame(code); else updateRejoin(); });
  updateRejoin();
  stopPageZoom();
  $('btn-join').addEventListener('click', () => joinGame($('code').value));
  $('code').addEventListener('keydown', e => { if (e.key === 'Enter') joinGame($('code').value); });
  $('code').addEventListener('input', e => { e.target.value = normaliseCode(e.target.value); });
  $('btn-practice').addEventListener('click', async () => { if (await ready('menus')) { renderPracticeMenu(); openSub('practice'); } });
  $('btn-tutorial').addEventListener('click', () => startTutorial());
  updateTutorialBadge();
  $('btn-settings').addEventListener('click', () => openSub('settings'));
  $('btn-nettest').addEventListener('click', openNetTest);
  watchNetTestButton();
  $('btn-net-check').addEventListener('click', openNetTest);
  $('btn-net-dismiss').addEventListener('click', hideNetError);
  $('nettest-run').addEventListener('click', startNetTest);
  $('nettest-copy').addEventListener('click', () => copyText(everythingText(), 'Copied — paste it into a message.'));
  $('btn-net-copy').addEventListener('click', () => { const last = logEntries()[0]; copyText(last ? entryText(last) : logText(), 'Details copied — paste them into a message.'); });
  $('netlog-clear').addEventListener('click', () => { clearLog(); renderNetLog(); toast('Saved attempts cleared.'); });
  for (const b of document.querySelectorAll('.back')) b.addEventListener('click', () => { netTestRun++; closeSub(); });

  $('btn-share').addEventListener('click', shareInvite);
  $('btn-leave-lobby').addEventListener('click', leaveToMenu);
  for (const b of document.querySelectorAll('.team-join')) b.addEventListener('click', () => sendToServer({ t: 'team', team: b.dataset.team }));
  $('btn-shuffle').addEventListener('click', () => sendToServer({ t: 'shuffle' }));
  for (const b of document.querySelectorAll('.mode-btn[data-mode]')) b.addEventListener('click', () => sendToServer(b.dataset.mode === 'fpv' || b.dataset.mode === 'lz' || b.dataset.mode === 'cd' ? { t: 'settings', fpvOk: dronesAllowed(), mode: b.dataset.mode } : b.dataset.mode === 'dr' ? { t: 'settings', drOk: deathrunAllowed(), mode: 'dr' } : b.dataset.mode === 'hd' ? { t: 'settings', hdOk: hideAllowed(), mode: 'hd' } : b.dataset.mode === 'kd' ? { t: 'settings', kdOk: kingdomsAllowed(), mode: 'kd' } : b.dataset.mode === 'bg' ? { t: 'settings', bgOk: boardgamesAllowed(), mode: 'bg' } : b.dataset.mode === 'es' ? { t: 'settings', esOk: estatesAllowed(), mode: 'es' } : b.dataset.mode === 'hx' ? { t: 'settings', hxOk: hexlandsAllowed(), mode: 'hx' } : { t: 'settings', mode: b.dataset.mode }));
  $('lobby-hdmode').addEventListener('change', e => sendToServer({ t: 'settings', hdMode: e.target.value }));
  $('lobby-hdmap').addEventListener('change', e => sendToServer({ t: 'settings', hdMap: e.target.value }));
  $('lobby-hdrounds').addEventListener('change', e => sendToServer({ t: 'settings', hdRounds: Number(e.target.value) || 8 }));
  $('lobby-drrounds').addEventListener('change', e => sendToServer({ t: 'settings', drRounds: Number(e.target.value) || 10 }));
  $('lobby-fpvlaps').addEventListener('change', e => sendToServer({ t: 'settings', fpvLaps: Number(e.target.value) || 3 }));
  $('lobby-lzrounds').addEventListener('change', e => sendToServer({ t: 'settings', lzRounds: Number(e.target.value) || 5 }));
  $('lobby-cdhalf').addEventListener('change', e => sendToServer({ t: 'settings', cdHalf: Number(e.target.value) || 2 }));
  $('lobby-bgclock').addEventListener('change', e => sendToServer({ t: 'settings', bgClock: Number(e.target.value) || 0 }));
  $('lobby-bgmove').addEventListener('change', e => sendToServer({ t: 'settings', bgMove: Number(e.target.value) || 0 }));
  $('lobby-bgcolor').addEventListener('change', e => sendToServer({ t: 'settings', bgColor: e.target.value }));
  $('lobby-estime').addEventListener('change', e => sendToServer({ t: 'settings', esTime: Number(e.target.value) || 0 }));
  $('lobby-esturn').addEventListener('change', e => sendToServer({ t: 'settings', esTurn: Number(e.target.value) || 0 }));
  $('lobby-hxturn').addEventListener('change', e => sendToServer({ t: 'settings', hxTurn: Number(e.target.value) || 0 }));
  $('lobby-esshort').addEventListener('change', e => sendToServer({ t: 'settings', esShort: e.target.checked }));
  $('lobby-espark').addEventListener('change', e => sendToServer({ t: 'settings', esPark: e.target.checked }));
  // Board Games: resign from the pause menu (asks "Sure?" first)
  $('btn-bg-resign').addEventListener('click', () => {
    const b = $('btn-bg-resign');
    if (!app.game || !(app.game.bgMode || app.game.esMode || app.game.hxMode)) return;
    const sure = `Sure? Tap again to ${app.game.esMode || app.game.hxMode ? 'give up' : 'resign'}`;
    if (b.textContent !== sure) { b.textContent = sure; return; }
    if (app.game.esMode || app.game.hxMode) app.game.quit(); else app.game.resign();
    resume();
  });
  // the pause menu: switch between Laser drones and the normal FPV drones (the leader, or you in Practice)
  $('pause-fpvgame').addEventListener('change', e => { const g = e.target.value; $('pause').classList.add('hidden'); sendToServer({ t: 'fpvGame', game: g }); });
  $('lobby-fpvother').addEventListener('change', e => { if (e.target.value) sendToServer({ t: 'settings', fpvMap: e.target.value }); });
  $('pause-fpvmap').addEventListener('change', e => { const m = e.target.value; if (!m) return; if (app.mode === 'practice') { settings.practice.fpvMap = m; saveSettings(); } $('pause').classList.add('hidden'); sendToServer({ t: 'fpvMap', map: m }); });
  $('btn-fpv-end').addEventListener('click', () => sendToServer({ t: 'fpvEnd' }));
  $('lobby-night').addEventListener('change', e => sendToServer({ t: 'settings', night: e.target.checked }));
  $('lobby-level').addEventListener('change', e => sendToServer({ t: 'settings', level: e.target.value }));
  $('lobby-stage').addEventListener('change', e => { const v = Number(e.target.value) || 0; sendToServer({ t: 'settings', stage: (v === 1 && level1Unlocked()) || (v === 2 && level2Unlocked()) || (v === 3 && courtyardOpen()) || (v === 4 && courtyardOpen() && galleriesAllowed()) || (v === 5 && greenhillsOpen()) ? v : 0 }); });
  $('btn-start').addEventListener('click', () => { initAudio(); tryFullscreen(); sendToServer({ t: 'startMatch' }); });

  $('btn-resume').addEventListener('click', resume);
  bindAdminPanel();
  $('btn-fullscreen').addEventListener('click', () => {
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (document.fullscreenElement) document.exitFullscreen();
    else if (req) req.call(el).catch?.(() => toast('Full screen is not available here.'));
  });
  $('btn-pause-settings').addEventListener('click', () => openSub('settings'));
  $('btn-leave').addEventListener('click', () => (app.warm ? warmToLobby() : leaveToMenu()));
  $('btn-warm').addEventListener('click', startWarm);
  $('btn-to-lobby').addEventListener('click', () => sendToServer({ t: app.botGame ? 'restart' : 'toLobby' }));
  $('btn-play-again').addEventListener('click', () => sendToServer({ t: 'playAgain' }));
  $('btn-pause-invite').addEventListener('click', shareInvite);
  $('btn-over-leave').addEventListener('click', leaveToMenu);
  $('btn-reel').addEventListener('click', () => openReplay('reel'));
  $('btn-replay').addEventListener('click', () => openReplay('full'));
  for (const id of ['btn-last', 'btn-last-lobby']) $(id).addEventListener('click', () => openReplay('reel'));
  $('btn-cancel-load').addEventListener('click', () => { if (app.warmAsk) { app.turn = null; loading(null); } else leaveToMenu(); });
  // a tap on the dark background resumes, but not the tap that just opened the menu: on phones the same tap on the
  // pause button arrives here as a click on the background, so the menu used to shut at once (no way to Leave)
  $('pause').addEventListener('click', e => { if (e.target === $('pause') && app.game && performance.now() - (app.pauseAt || 0) > 500) resume(); });

  bindSettings();
  bindPracticeMenu();
  bindAccount();
  renderAccount();
  acct.initAccounts().then(() => { renderAccount(); onLogin(); });
  applyTouchLayout(settings.touchLayout);
  $('btn-account').addEventListener('click', () => { renderAccount(); openSub('account'); });
  $('btn-friends').addEventListener('click', () => { openSub('friends'); openFriends(); });
  $('btn-invite-friends').addEventListener('click', () => { openSub('friends'); openFriends(); });
  $('btn-admin').addEventListener('click', async () => { if (await ready('menus')) { openSub('admin'); openAdmin(); } });
  $('btn-dboard').addEventListener('click', async () => { if (await ready('menus')) { openSub('dboard'); openDroneBoard(); } });
  $('btn-shop').addEventListener('click', async () => { if (await ready('menus')) { openSub('shop'); openShop(); } });
  initFriends({
    joinGame: (code) => { if (app.mode) leaveToMenu(); joinGame(code); },
    activity: activityText,
    roomCode: () => app.code,
    toast,
    // a friend's message: the usual pop-up, now with what they wrote
    friendMessage: (name, text) => toast(`[[chat]] New message from ${name}: ${text}`, 6000),
    openAccount: () => { renderAccount(); show('account'); },
    isOpen: () => !$('friends').classList.contains('hidden'),
  });
  // notifications for friends' messages and invites when the game is closed (the switch in the lobby and Friends screens)
  initPush({ toast, wake: activityChanged });
  unlockAudio();
  window.addEventListener('beforeunload', () => { if (!app.updating) cleanup(); });
  show('menu');
  if (window.SITELINE_BOOTED) window.SITELINE_BOOTED();      // (the top of index.html: it all arrived, no need to open again)
  startAutoUpdate();
  // the home screen works: now the rest, quietly (loader.js); the menus first, they are what a tap needs next
  need('menus').catch(() => {}).then(() => loadRest(window.SITELINE_REST || [], window.SITELINE_V)).then(() => audio && audio.fetchSounds());      // (the recorded sounds last)
}

window.__debug = new URLSearchParams(location.search).has('debug');
// a game controller works the menus too (padnav.js)
initPadNav({
  active: () => !app.game || !!app.replay || app.game.paused || app.game.buyOpen || !$('over').classList.contains('hidden'),
  onStart: (inMenu) => {
    if (app.replay) app.replay.toggle();
    else if (inMenu) { if (app.game && !$('pause').classList.contains('hidden')) resume(); }
    else if (app.game && !app.game.fpvMode) { if (document.pointerLockElement) document.exitPointerLock(); showPause(); }
  },
});

window.__app = { deliver: (m) => deliver(m), get game() { return app.game; }, get state() { return app; } };
if (window.__debug) window.__app.practice = (cfg) => practice(cfg);      // (tests start any practice game straight away)
init();
