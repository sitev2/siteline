// Authoritative game state. Runs inside the host player's browser.
// Clients send their own movement and shots; the host validates hits,
// owns health, armour, money, the bomb, rounds and score, and broadcasts snapshots.
import { World, CELL, EYE, blastField, blastDamage } from './world.js';
import { MAPS, resolveMap, mapsFor, isDmMap, isVbMap, dmVariant } from './maps.js';
import { RULES, CONFIG } from './config.js';
import { NavGrid, BotBrain, BOT_NAMES } from './bots.js';
import { MonsterBrain, outerCorners } from './monster.js';
import { ShifterBrain } from './shifter.js';
import { FigureBrain } from './figure.js';
import { garLevel, crankRule, FUSES } from './garmap.js';
import { cyVariant, keysFor, pickKeys, setTrapOpen, onTrap, KEY_REACH, TRAP_REACH, TRAP_DELAY } from './cymap.js';
import { POOL } from './poolmap.js';
import { GH, hx, hz } from './ghmap.js';
import { GhHost } from './ghhost.js';
import { CART, seatPos, exitSpot, isCartJinx, CART_BOOM } from './ghcart.js';
import { PoolHost } from './poolhost.js';
import { MiniHost, MiniBot } from './mghost.js';
import { MG_GAMES } from './mgmap.js';
import { BR_LEVELS, brLevel, brVariant, wallFace, brSection } from './brmap.js';
import { cleanChat, CHAT_LIMIT } from './filter.js';
import { DroneHost, FPV } from './dronehost.js';
import { LaserHost, LZ } from './laserhost.js';
import { CartHost, CD } from './cdhost.js';
import { isDroneMapId, droneKind, LASER_MAP, CD_MAP } from './dronemaps.js';
import { DeathrunHost, DR } from './drhost.js';
import { KingdomHost, tallyVotes } from './kdhost.js';
import { kdReady } from './kdmap.js';
import { BoardHost, BG_GAMES, BG } from './bghost.js';
import { EstatesHost, EH } from './eshost.js';
import { HexlandsHost, HH } from './hxhost.js';
import { HideHost } from './hdhost.js';
import { HD, HD_MODES } from './hdlogic.js';
import { isHdMap } from './hdmaps.js';

const BR_LIVES = 3;            // Backrooms: lives each player has (a caught player comes back in the start room)
import {
  WEAPONS, EQUIPMENT, MONEY, STARTER_PISTOL, canTeamBuy, rawDamage, applyArmor, isArmored, penMetres, HITGROUPS,
  SPOON, hasSpoon, itemDef,
} from './weapons.js';

const r2 = v => Math.round(v * 100) / 100;
const BOMB_STATES = ['none', 'carried', 'dropped', 'planted', 'defused', 'exploded'];
// guns you start a deathmatch with (change them any time in the buy menu)
const DM_LOADOUT = { primary: 'ak47', secondary: 'deagle' };
const PICK_AUTO = 0.9;   // walk this close to a dropped gun with a free slot to pick it up
const PICK_USE = 2.2;    // how far away you can swap for a gun with E / ✋
const REJOIN_WAIT = 60;   // seconds a match waits for a team that left before it is forfeited
const eyeOf = p => p.y + EYE;

// Admin cheat panel (adminpanel.js, owner's request): a one-time code per seat that only an admin account can
// register in the database (supabase.sql admin_claim); the host asks the database (admin_check, single use) before it
// trusts the seat as admin. Works the same in a host's browser and on the home server (Node 18+ has fetch).
function adminNonce() {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789', b = new Uint8Array(24);
  if (globalThis.crypto && globalThis.crypto.getRandomValues) globalThis.crypto.getRandomValues(b);
  else for (let i = 0; i < b.length; i++) b[i] = Math.floor(Math.random() * 256);
  let s = '';
  for (const v of b) s += abc[v % abc.length];
  return s;
}
export async function checkAdminNonce(nonce) {
  if (!CONFIG.supabaseUrl || !CONFIG.supabaseAnonKey || typeof fetch !== 'function') return false;
  const key = CONFIG.supabaseAnonKey;
  const res = await fetch(CONFIG.supabaseUrl.replace(/\/$/, '') + '/rest/v1/rpc/admin_check', {
    method: 'POST',
    headers: { apikey: key, ...(/^sb_/.test(key) ? {} : { Authorization: `Bearer ${key}` }), 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_nonce: nonce }),
  });
  if (!res.ok) return false;
  return (await res.json()) === true;
}

export function cleanName(n) {
  const s = String(n || '').replace(/[^\p{L}\p{N} _.\-!?]/gu, '').trim().slice(0, 16);
  return s || 'Player';
}

// deathmatch's automatic doors (autoDoors): open when someone is this close (m), shut after this long (s) with nobody near
const AUTO_DOOR = { reach: 2.6, shut: 3 };

export class Server {
  // ownerId: the player allowed to change settings and start the match.
  // localId: a player running in the same browser (no ping needed) — null on a dedicated server.
  constructor({ send, practice = false, ownerId = 'host', localId = 'host' }) {
    // messages to bots go nowhere: their state lives right here on the host
    this.send = (id, msg) => { if (!this.bots.has(id)) send(id, msg); };
    this.bots = new Map();         // bot id → BotBrain (practice games only)
    this.botCfg = null;            // { kind: 'range' | 'match' | 'dm', map, level, behavior, count, side }
    this.practice = practice;
    this.ownerId = ownerId;
    this.localId = localId;
    this.players = new Map();
    this.settings = { map: 'outpost', winRounds: RULES.winRounds, mode: 'wingman', level: 'normal', mgRun: 'party', mgGame: 'dodge', mgRounds: 3, mgTeams: false, vbSets: 3, fpvMap: 'meadow', fpvLaps: 3, fpvOk: false, lzRounds: 5, cdHalf: 2, drRounds: 10, drOk: false, kdOk: false, bgOk: false, bgGame: 'chess', bgClock: 0, bgMove: 0, bgTurn: 0, bgColor: 'random', esOk: false, esTime: 0, esShort: false, esPark: false, esTurn: 0, hxOk: false, hxTurn: 0, hdOk: false, hdRounds: 8, hdMode: 'task', hdMap: 'random' };   // hd: Blend In (hdhost.js): hdOk = the host's game says this host may play it; rounds (5 / 8 / 12), Task mode or Gem grab, the map (or a random one each round)   // es: Estates (eshost.js): esOk = the host's game says this host may play it; a timed game (minutes), the short game (properties dealt at the start), taxes into the Picnic Park pot, a turn timer (s)   // bg: Board Games (bghost.js): the game, its options, bgOk = the host's game says this host may play them   // kd: Kingdoms (kdhost.js; test account only: kdOk; the map is voted for: p.kdVote)   // dr: Deathrun (drhost.js): drRounds; drOk = the host's game says this host may play it (test account only for now)
      // fpv: FPV drones (dronehost.js): fpvMap, fpvLaps; fpvOk = the host's game says this host may play it (public since v5.0)   // level: Backrooms difficulty   // mode: 'wingman' (2v2 bomb), 'dm' (deathmatch), 'br' (Backrooms) or 'mg' (Minigames: mgRun 'party' | 'single', mgGame, mgRounds 1–5, mgTeams: Dodgeball in two teams)
    this.dm = false;               // true while a deathmatch is being played
    this.br = false;               // true while a Backrooms escape is being played
    this.mg = false;               // true while the Minigames are being played (mghost.js: this.mgHost)
    this.fpv = false;              // true while FPV drones are flying (dronehost.js: this.droneHost)
    this.cd = false;               // Carts vs Drones (cdhost.js; runs on the drones' engine: fpv is true too)
    this.dr = false;               // true while Deathrun is being played (drhost.js: this.drHost)
    this.hd = false;               // true while Blend In is being played (hdhost.js: this.hdHost)
    this.bg = false;               // true while Board Games are being played (bghost.js: this.bgHost)
    this.kd = false;               // true while Kingdoms is being played (kdhost.js: this.kdHost)
    this.es = false;               // true while Estates is being played (eshost.js: this.esHost)
    this.hx = false;               // true while Hexlands is being played (hxhost.js: this.hxHost)
    this.variant = null;           // deathmatch map size: 'small' or 'large'
    this.swapped = false;          // true after the halftime side swap
    this.squadScore = [0, 0];      // squad 0 starts as attackers, squad 1 as defenders
    this.ladder = [1, 1];          // loss-bonus step per squad
    this.phase = 'lobby';
    this.score = { atk: 0, def: 0 };
    this.round = 0;
    this.timer = 0;
    this.bomb = this.freshBomb();
    this.roundPlanted = false;
    this.world = null;
    this.last = performance.now();
    this.pending = [];   // delayed actions [time, fn]
    this.drops = new Map();   // guns and defuse kits lying on the ground
    this.dropSeq = 0;
    this.interval = setInterval(() => this.tick(), 50);
  }

  destroy() { clearInterval(this.interval); }

  freshBomb() {
    return { state: 'none', carrier: null, x: 0, y: 0, z: 0, site: null, prog: 0, user: null, timer: 0, planter: null };
  }

  broadcast(msg, except) {
    for (const p of this.players.values()) if (!p.dummy && p.id !== except) this.send(p.id, msg);
  }

  later(sec, fn) { this.pending.push([performance.now() + sec * 1000, fn]); }

  roster() {
    return [...this.players.values()].map(p => ({ id: p.id, name: p.name, team: p.team, dummy: p.dummy, bot: !!p.bot, ping: p.ping, owner: p.id === this.ownerId, xh: p.xh || null, sk: p.sk || null, gs: this.gunsOf(p), mc: this.mapColors().get(p.id), kv: p.kdVote || null }));
  }
  // A gun keeps the look of whoever bought it: on the floor, and in the hands of whoever picks it up. p.gs = { slot: { w, sk } } =
  // the guns a player carries that were somebody else's (sk = that person's gun-skin ticket, null = a plain gun: a bot's or a guest's)
  gunTicket(p, slot) {
    const g = p.gs && p.gs[slot];
    return g && g.w === p.inv[slot] ? g.sk : p.bot ? null : p.sk || null;
  }
  // the same for the screens: { slot: [gun, ticket] }, or null if every gun is their own
  gunsOf(p) {
    let out = null;
    for (const slot in p.gs || {}) { const g = p.gs[slot]; if (g && p.inv && g.w === p.inv[slot]) (out || (out = {}))[slot] = [g.w, g.sk]; }
    return out;
  }
  // each player's map pointer colour (Level 0): their own pick if free, else the first free one, in join order
  mapColors() {
    const out = new Map(), used = new Set(), list = [...this.players.values()];
    for (const p of list) if (Number.isInteger(p.mcol) && !used.has(p.mcol)) { out.set(p.id, p.mcol); used.add(p.mcol); }
    for (const p of list) if (!out.has(p.id)) { let c = 0; while (used.has(c)) c++; out.set(p.id, c); used.add(c); }
    return out;
  }

  broadcastRoster() {
    if (this.phase === 'lobby' && !this.practice) this.fixMap();
    this.broadcast({ t: 'roster', roster: this.roster(), settings: this.settings, phase: this.phase, practice: this.practice, botGame: this.botCfg && this.botCfg.kind });
  }

  // which squad is currently playing a side
  squadOf(team) { return (team === 'atk') !== this.swapped ? 0 : 1; }
  sideOf(squad) { return (squad === 0) !== this.swapped ? 'atk' : 'def'; }
  updateScore() {
    this.score = { atk: this.squadScore[this.squadOf('atk')], def: this.squadScore[this.squadOf('def')] };
  }

  // how many real people this room takes right now: 4 for 2v2, more for deathmatch and the Backrooms
  // (HostNet and the home server turn the next one away)
  roomMax() {
    if (this.cd || this.settings.mode === 'cd') return RULES.cd.maxPlayers;
    if (this.fpv || this.settings.mode === 'fpv' || this.settings.mode === 'lz') return RULES.fpv.maxPlayers;
    if (this.dr || this.settings.mode === 'dr') return RULES.dr.maxPlayers;
    if (this.hd || this.settings.mode === 'hd') return RULES.hd.maxPlayers;
    if (this.kd || this.settings.mode === 'kd') return RULES.kd.maxPlayers;
    if (this.bg || this.settings.mode === 'bg') return RULES.bg.maxPlayers;
    if (this.es || this.settings.mode === 'es') return RULES.es.maxPlayers;
    if (this.hx || this.settings.mode === 'hx') return RULES.hx.maxPlayers;
    if (this.mg || this.settings.mode === 'mg' || this.settings.mode === 'vb') return RULES.mg.maxPlayers;
    if (this.br || this.settings.mode === 'br') return RULES.br.maxPlayers;
    if (this.dm || this.settings.mode === 'dm') return RULES.dm.maxPlayers;
    return CONFIG.maxPlayers;
  }

  humanCount() { let n = 0; for (const p of this.players.values()) if (!p.dummy) n++; return n; }

  teamCount(team, aliveOnly = false) {
    let n = 0;
    for (const p of this.players.values()) if (!p.dummy && p.team === team && (!aliveOnly || p.alive)) n++;
    return n;
  }

  // ---------- players ----------
  addPlayer(id, name) {
    if (this.players.has(id)) return;
    const team = this.practice ? 'atk' : (this.teamCount('atk') <= this.teamCount('def') ? 'atk' : 'def');
    const squad = this.squadOf(team);
    const p = {
      id, name: cleanName(name), team, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, w: STARTER_PISTOL[team],
      hp: 100, alive: false, kills: 0, deaths: 0, lastShot: 0, use: false, moved: 0, dummy: false, ping: 0, squad,
      money: this.practice ? MONEY.max : MONEY.start, inv: { primary: null, secondary: STARTER_PISTOL[team] },
      armor: 0, helmet: false, kit: false, hs: 0, dmg: 0,
      ammo: {},
    };
    p.spoon = hasSpoon(p.name);    // the secret spoon: only for the player with that name
    this.players.set(id, p);
    const back = this.phase !== 'lobby' && this.phase !== 'over' && !this.fpv && !this.dr && !this.hd && !this.kd && !this.bg && !this.es && !this.hx ? this.restoreLeaver(p) : false;
    if (this.botCfg && this.phase !== 'lobby' && !this.br && !this.mg && !this.fpv && !this.dr && !this.hd && !this.kd && !this.bg && !this.es && !this.hx) this.replaceBotWith(p);
    this.send(id, { t: 'welcome', id, settings: this.settings, phase: this.phase, roster: this.roster(), practice: this.practice });
    if (!p.dummy) { p.admNonce = adminNonce(); this.send(id, { t: 'admNonce', n: p.admNonce }); }      // (admin panel: only to this seat)
    if (this.practice && this.phase === 'practice') {
      // practice range: start shooting straight away
      this.send(id, this.startMsg());
      this.send(id, this.dropsMsg());
      this.later(0.3, () => this.respawn(p));
    } else if (this.bg && this.phase === 'bg') {
      // Board Games: back in your own seat, a bot's seat in Practice, or you watch (bghost.js join)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false });
      const how = this.bgHost.join(p);
      this.send(id, this.startMsg(id));
      this.later(0.5, () => this.send(id, { t: 'toast', text: how === 'back' ? 'Welcome back: your seat is yours again' : how === 'seat' ? 'You took a bot\'s seat: your move when it is your turn' : 'A game is on: you are watching' }));
    } else if (this.es && this.phase === 'es') {
      // Estates: back in your own seat (within 30 s), a bot's seat in Practice, or you watch (eshost.js join)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false });
      const how = this.esHost.join(p);
      this.send(id, this.startMsg(id));
      this.later(0.5, () => this.send(id, { t: 'toast', text: how === 'back' ? 'Welcome back: your seat is yours again' : how === 'seat' ? 'You took a bot\'s seat' : 'A game is on: you are watching' }));
    } else if (this.hx && this.phase === 'hx') {
      // Hexlands: back in your own seat (within 45 s), a bot's seat in Practice, or you watch (hxhost.js join)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false });
      const how = this.hxHost.join(p);
      this.send(id, this.startMsg(id));
      this.later(0.5, () => this.send(id, { t: 'toast', text: how === 'back' ? 'Welcome back: your seat is yours again' : how === 'seat' ? 'You took a bot\'s seat' : 'A game is on: you are watching' }));
    } else if (this.kd && this.phase === 'kd') {
      // Kingdoms: in the setup phase a friend gets a castle; later they watch (or get their own kingdom back)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false });
      const how = this.kdHost.join(p);
      this.send(id, this.startMsg());
      this.later(0.5, () => this.send(id, { t: 'toast', text: how === 'back' ? 'Welcome back: your kingdom is yours again' : how === 'play' ? 'Your castle is ready: move it now if you like' : 'The match is on: you watch this one' }));
    } else if (this.hd && this.phase === 'hd') {
      // Blend In: a friend who joins watches until the next round (someone coming back gets their points back)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false });
      const again = this.hdHost.join(p);
      this.send(id, this.startMsg());
      this.later(0.5, () => this.send(id, { t: 'toast', text: again ? 'Welcome back: your points are kept. You play from the next round' : 'A round is on: you play from the next one' }));
    } else if (this.dr && this.phase === 'dr') {
      // Deathrun: a friend who joins watches until the next round (someone coming back gets their points back)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false });
      const again = this.drHost.join(p);
      this.send(id, this.startMsg());
      if (!this.drHost.learn) this.later(0.5, () => this.send(id, { t: 'toast', text: again ? 'Welcome back: your points are kept. You play from the next round' : 'A round is on: you play from the next one' }));
    } else if (this.fpv && this.phase === 'fpv') {
      // FPV drones: a friend who joins gets a pad and flies straight away (in a race already on: not in the standings)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: true });
      this.droneHost.join(p, true);
      this.send(id, this.startMsg());
      if (this.droneHost.race && this.droneHost.ph === 'race') this.later(0.5, () => this.send(id, { t: 'toast', text: 'A race is on: fly round the course, you race in the next one' }));
      if (this.droneHost.laser && (this.droneHost.ph === 'fight' || this.droneHost.ph === 'end')) this.later(0.5, () => this.send(id, { t: 'toast', text: 'A round is on: fly round the waiting room, you join in the next one' }));
      if (this.droneHost.cd) this.later(0.5, () => this.send(id, { t: 'toast', text: `You're on the ${this.droneHost.team.get(id) === 'B' ? 'Blue' : 'Orange'} team` }));
    } else if (this.mg && this.phase === 'mg') {
      // the Minigames: a friend who joins watches until the next round starts (mghost.js startRound)
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, money: 0, alive: false, mgLate: true });
      this.send(id, this.startMsg());
      this.later(0.5, () => this.send(id, { t: 'toast', text: 'A round is on: you join in from the next one' }));
    } else if (this.br) {
      // a friend joins a running Backrooms game: they start in the starting room with nothing
      this.brPrepare(p);
      const rec = this.brGone && this.brGone.get(p.name.toLowerCase());
      if (rec) { this.brGone.delete(p.name.toLowerCase()); Object.assign(p, { lives: rec.lives, escaped: rec.escaped, escapeTime: rec.escapeTime, brDeath: rec.brDeath }); }
      this.send(id, this.startMsg());
      // (the Poolrooms: no joining mid-game. Newcomers watch the others until it is over, or until it starts again)
      if (this.phase === 'br' && this.gh && !(rec && rec.escaped)) this.ghJoin(p);
      else if (this.phase === 'br' && this.pool && !rec) { p.brDeath = 'late'; this.later(0.5, () => this.send(id, { t: 'toast', text: 'The others are already in the Poolrooms: you are watching them' })); }
      else if (this.phase === 'br' && !rec) this.later(0.3, () => this.brSpawn(p));
      else if (rec && this.phase === 'br') this.brRejoin(p, rec);
    } else if (this.phase === 'dm') {
      // jump straight into a running deathmatch
      p.team = 'ffa';
      p.dmLoadout = p.rejoinLoadout || { ...DM_LOADOUT };
      p.money = 0;
      this.send(id, this.startMsg());
      this.later(0.3, () => this.respawn(p));
    } else if (this.phase !== 'lobby') {
      p.squad = this.squadOf(p.team);
      // joined during buy time (and the round isn't about to be replayed): play this round straight away
      const now = this.phase === 'freeze' && !this.hold && !this.botCfg && this.world;
      this.send(id, this.startMsg());
      this.send(id, { t: 'snapScore', score: this.score, round: this.round, now: !!now });
      this.send(id, this.dropsMsg());
      if (now) {
        this.later(0.3, () => {
          if (this.phase !== 'freeze' || !this.players.has(id) || p.alive) return;
          this.resetLoadout(p); p.ammo = {}; p.bought = {};
          p.w = p.inv.secondary = STARTER_PISTOL[p.team];
          this.respawn(p);
          this.broadcastRoster();
        });
      }
    }
    this.broadcastRoster();
    if (back) this.broadcast({ t: 'toast', text: `${p.name} is back in the game` }, id);
    // the match was waiting for this team to have a player again: play the round again from the start
    if (this.hold && this.teamCount('atk') > 0 && this.teamCount('def') > 0) {
      this.hold = null;
      this.later(0.6, () => {
        if (['freeze', 'live', 'planted', 'end'].includes(this.phase) && this.teamCount('atk') > 0 && this.teamCount('def') > 0) { this.round--; this.newRound(); }
      });
    }
  }

  // ---------- leaving and coming back ----------
  // Someone who leaves a running match is remembered by name, so if they rejoin they get their
  // team, score and money back.
  rememberLeaver(p) {
    if (p.bot || p.dummy || this.practice || this.br || this.mg || this.fpv || this.dr || this.hd || this.kd || this.bg || this.es || this.hx || this.phase === 'lobby' || this.phase === 'over') return;
    if (!this.gone) this.gone = new Map();
    this.gone.set(p.name.toLowerCase(), {
      dm: this.dm, squad: p.squad, kills: p.kills, deaths: p.deaths, hs: p.hs, dmg: p.dmg, money: p.money, dmLoadout: p.dmLoadout,
    });
  }

  restoreLeaver(p) {
    const rec = this.gone && this.gone.get(p.name.toLowerCase());
    if (!rec || rec.dm !== this.dm || this.botCfg) return false;
    this.gone.delete(p.name.toLowerCase());
    Object.assign(p, { kills: rec.kills, deaths: rec.deaths, hs: rec.hs, dmg: rec.dmg });
    if (this.dm) { if (rec.dmLoadout) p.rejoinLoadout = rec.dmLoadout; return true; }
    // back on the same squad (it may have swapped sides since) if there is room
    const team = this.sideOf(rec.squad);
    if (this.teamCount(team) - (p.team === team ? 1 : 0) < RULES.teamSize) { p.team = team; p.squad = rec.squad; p.inv.secondary = STARTER_PISTOL[team]; p.w = STARTER_PISTOL[team]; }
    p.money = rec.money;
    return true;
  }

  removePlayer(id) {
    const p = this.players.get(id);
    if (!p) return;
    if (this.brKey) this.dropKey(p);
    if (this.pool && this.poolHost) this.poolHost.drop(p);
    if (this.gar && this.garSt) this.garDrop(p);
    if (this.cy && this.cySt) this.cyDrop(p);
    if (this.gh && this.ghSt) this.ghRelease(p);
    if (this.mg && this.mgHost) this.mgHost.leave(p);
    this.bots.delete(id);
    // a friend left a practice game: a bot takes their place again
    if (this.botCfg && !this.fpv && !this.dr && !this.hd && !this.kd && !this.bg && !this.es && !this.hx && !p.bot && id !== this.localId && this.phase !== 'lobby' && this.phase !== 'over') {
      this.later(0.1, () => this.refillBot(p.team));
    }
    if (this.bomb.carrier === id && this.bomb.state === 'carried') this.dropBomb(p);
    this.rememberLeaver(p);
    if (this.br && !p.bot && !p.dummy && this.phase === 'br') {
      // (leaving and coming back costs one life: brRejoin)
      if (!this.brGone) this.brGone = new Map();
      this.brGone.set(p.name.toLowerCase(), { lives: p.lives ?? BR_LIVES, escaped: !!p.escaped, escapeTime: p.escapeTime, brDeath: p.brDeath, alive: !!p.alive, respawning: !!p.respawning });
    }
    this.players.delete(id);
    if (this.fpv && this.droneHost) this.droneHost.leave(p);
    if (this.dr && this.drHost && this.phase === 'dr') this.drHost.leave(p);
    if (this.hd && this.hdHost && this.phase === 'hd') this.hdHost.leave(p);
    if (this.kd && this.kdHost && this.phase === 'kd') this.kdHost.leave(p);
    if (this.bg && this.bgHost && (this.phase === 'bg' || this.phase === 'over')) this.bgHost.leave(p);
    if (this.es && this.esHost && (this.phase === 'es' || this.phase === 'over')) this.esHost.leave(p);
    if (this.hx && this.hxHost && (this.phase === 'hx' || this.phase === 'over')) this.hxHost.leave(p);
    if (id === this.ownerId) {
      const next = [...this.players.values()].find(q => !q.dummy && !q.bot);
      if (next) {
        this.ownerId = next.id;
        this.send(next.id, { t: 'toast', text: 'You are now the room leader.' });
      }
    }
    this.broadcastRoster();
    this.broadcast({ t: 'toast', text: `${p.name} left the game` });
    if (this.phase === 'br') {
      this.brCheck();
    } else if (this.phase === 'mg') {
      if (this.mgHost) this.mgHost.check();
    } else if (this.phase === 'dm' && this.humanCount() < RULES.dm.minPlayers) {
      const last = [...this.players.values()].find(q => !q.dummy);
      this.matchOver(last ? last.id : null, 'forfeit');
    } else if (!this.practice && ['freeze', 'live', 'planted', 'end'].includes(this.phase)) {
      if (this.teamCount('atk') === 0 || this.teamCount('def') === 0) {
        // a whole team is gone: hold the match for a minute so they can rejoin, then it's a forfeit
        if (this.humanCount() === 0 || this.botCfg) this.matchOver(this.teamCount('atk') === 0 ? 'def' : 'atk', 'forfeit');
        else if (!this.hold) {
          this.hold = { until: performance.now() + REJOIN_WAIT * 1000 };
          this.broadcast({ t: 'toast', text: `The other team left — waiting ${REJOIN_WAIT} seconds for them to rejoin` });
        }
      } else this.checkRoundEnd();
    }
  }

  receive(id, msg) {
    const p = this.players.get(id);
    if (!p || !msg || typeof msg !== 'object') return;
    // admin panel: the seat says it registered its code; the database decides (once per seat)
    if (msg.t === 'adm') {
      if (p.admin || p.admChecking || !p.admNonce) return;
      p.admChecking = true;
      const nonce = p.admNonce;
      p.admNonce = null;
      checkAdminNonce(nonce).then(ok => {
        if (!ok || this.players.get(id) !== p) return;
        p.admin = true;
        this.send(id, { t: 'admOk' });
      }).catch(() => {}).finally(() => { p.admChecking = false; });
      return;
    }
    if (msg.t === 'cheat') { if (p.admin) p.god = !!msg.god; return; }      // (the only cheat the host applies)
    // the Minigames: no guns, nothing to buy or drop; E and fire go to the minigames' host (mghost.js)
    if (this.mg && ['shot', 'melee', 'buy', 'refund', 'drop', 'pick', 'note', 'door', 'switch', 'boost', 'fell', 'slide', 'valve', 'drain'].includes(msg.t)) return;
    if (this.mg && (msg.t === 'ring' || msg.t === 'throw')) { if (this.phase === 'mg' && this.mgHost) this.mgHost.msg(p, msg); return; }
    if (msg.t === 'mgReady') { if (this.mg && this.mgHost) this.mgHost.ready(p); return; }      // (their game has loaded: mghost.js)
    // FPV drones: where your drone is, gates, crashes go to dronehost.js; the room's leader can end free flight
    // Deathrun: positions, trap buttons, deaths and the finish go to drhost.js
    // Kingdoms: orders go to kdhost.js; nothing of the shooter applies
    // Board Games: intents go to bghost.js; nothing of the shooter applies
    if (this.bg) {
      if (typeof msg.t === 'string' && msg.t.startsWith('bg')) { if (this.phase === 'bg' && this.bgHost) this.bgHost.msg(p, msg); return; }
      if (msg.t !== 'chat' && msg.t !== 'pong' && msg.t !== 'restart' && msg.t !== 'toLobby') return;
    }
    // Estates: intents go to eshost.js; nothing of the shooter applies
    if (this.es) {
      if (typeof msg.t === 'string' && msg.t.startsWith('es')) { if (this.phase === 'es' && this.esHost) this.esHost.msg(p, msg); return; }
      if (msg.t !== 'chat' && msg.t !== 'pong' && msg.t !== 'restart' && msg.t !== 'toLobby' && msg.t !== 'playAgain') return;
    }
    // Hexlands: intents go to hxhost.js; nothing of the shooter applies
    if (this.hx) {
      if (typeof msg.t === 'string' && msg.t.startsWith('hx')) { if (this.phase === 'hx' && this.hxHost) this.hxHost.msg(p, msg); return; }
      if (msg.t !== 'chat' && msg.t !== 'pong' && msg.t !== 'restart' && msg.t !== 'toLobby' && msg.t !== 'playAgain') return;
    }
    // Blend In: positions, tasks, gems, shots and powers go to hdhost.js; nothing of the shooter applies
    if (this.hd) {
      if (typeof msg.t === 'string' && msg.t.startsWith('hd')) { if (this.phase === 'hd' && this.hdHost) this.hdHost.msg(p, msg); return; }
      if (msg.t !== 'chat' && msg.t !== 'pong' && msg.t !== 'restart' && msg.t !== 'toLobby' && msg.t !== 'playAgain') return;
    }
    if (this.kd) {
      if (typeof msg.t === 'string' && msg.t.startsWith('kd')) { if (this.phase === 'kd' && this.kdHost) this.kdHost.msg(p, msg); return; }
      if (msg.t !== 'chat' && msg.t !== 'pong' && msg.t !== 'restart' && msg.t !== 'toLobby') return;
    }
    if (this.dr) {
      if (msg.t === 'dst' || msg.t === 'drFire' || msg.t === 'drDie' || msg.t === 'drFin' || msg.t === 'drTele' || msg.t === 'drReady') { if (this.phase === 'dr' && this.drHost) this.drHost.msg(p, msg); return; }
      if (['shot', 'melee', 'buy', 'refund', 'drop', 'pick', 'note', 'door', 'switch', 'boost', 'fell', 'slide', 'valve', 'drain', 'ring', 'throw', 'st', 'light'].includes(msg.t)) return;
    }
    if (this.fpv) {
      if (msg.t === 'ds' || msg.t === 'gate' || msg.t === 'crash' || msg.t === 'reset' || msg.t === 'fpvReady' || msg.t === 'zap' || msg.t === 'cs' || msg.t === 'boom') { if (this.phase === 'fpv' && this.droneHost) this.droneHost.msg(p, msg); return; }
      // the leader changes map from the pause menu: the drone game starts again on the new map, same room
      if (msg.t === 'fpvMap') { if (id === this.ownerId && this.phase === 'fpv' && !this.lz && !this.cd && isDroneMapId(msg.map) && droneKind(msg.map) !== 'laser' && droneKind(msg.map) !== 'cart') { this.settings.fpvMap = msg.map; this.droneHost = null; this.startDrones(); } return; }
      // ... or switches between Laser drones and the normal FPV drones (free flight / races), same room
      if (msg.t === 'fpvGame') {
        if (id === this.ownerId && this.phase === 'fpv' && !this.cd && (msg.game === 'lz' || msg.game === 'fpv') && (msg.game === 'lz') !== this.lz) {
          this.settings.mode = msg.game;
          if (this.botCfg) this.botCfg = { ...this.botCfg, kind: msg.game, bots: this.botCfg.bots ?? 3, rounds: this.botCfg.rounds ?? this.settings.lzRounds };
          this.droneHost = null; this.startDrones();
        }
        return;
      }
      if (msg.t === 'fpvEnd') { if (id === this.ownerId && this.phase === 'fpv' && this.droneHost) this.droneHost.end(); return; }
      if (['shot', 'melee', 'buy', 'refund', 'drop', 'pick', 'note', 'door', 'switch', 'boost', 'fell', 'slide', 'valve', 'drain', 'ring', 'throw', 'st'].includes(msg.t)) return;
    }
    switch (msg.t) {
      case 'st': return this.onState(p, msg);
      case 'shot': return this.onShot(p, msg);
      case 'melee': return this.onMelee(p, msg);
      case 'buy': return this.onBuy(p, String(msg.item || ''));
      case 'refund': return this.onRefund(p, String(msg.item || ''));
      case 'drop': return this.onDrop(p, msg);
      case 'kdVote':
        // Kingdoms: everyone in the lobby votes for a map (most votes wins when the match starts)
        if (this.phase !== 'lobby' || (msg.map !== null && !kdReady(msg.map))) return;
        p.kdVote = msg.map || null;
        this.broadcastRoster();
        return;
      case 'chat': return this.onChat(p, msg);
      case 'light': p.light = !!msg.on && p.hide == null; return;      // (no flashlight inside a closet)
      case 'xh': {
        // their crosshair style (a share code from crosshair.js), so spectators can see it
        const c = typeof msg.c === 'string' && /^SL-[A-Za-z0-9+/]{4,60}$/.test(msg.c) ? msg.c : null;
        if (c && c !== p.xh) { p.xh = c; this.broadcastRoster(); }
        return;
      }
      case 'sk': {
        // their gun-skin ticket (supabase.sql skin_ticket): other screens look up what they have equipped with it in the
        // database, so nobody can show a skin they don't own. Only the ticket's shape is checked here.
        const k = typeof msg.k === 'string' && /^[a-z0-9]{16}$/.test(msg.k) ? msg.k : null;
        if (k !== (p.sk || null)) { p.sk = k; this.broadcastRoster(); }
        return;
      }
      case 'mcol': {
        // the colour they want for their pointer on the Level 0 map (0–5)
        const c = Number.isInteger(msg.c) && msg.c >= 0 && msg.c < 6 ? msg.c : null;
        if (c !== null && c !== p.mcol) { p.mcol = c; this.broadcastRoster(); }
        return;
      }
      case 'pick': return this.onPick(p, msg);
      case 'note': return this.onNote(p, msg);
      case 'door':
        if (this.phase === 'br' && p.alive && !p.escaped && Number.isInteger(msg.i)) {      // (deathmatch doors are automatic: autoDoors)
          if (this.gh) { this.ghDoor(p, msg.i); return; }        // (Green Hills: closets, locks)
          const d = this.world.doors[msg.i];
          if (d && Math.hypot(d.cx - p.x, d.cz - p.z) < 2.4 && Math.abs((d.y || 0) - p.y) < 1.5) { if (d.lock === 'shutter') return; if (d.lock) this.teamDoor(msg.i, p); else this.toggleDoor(msg.i, !d.open, p); }
        }
        return;
      case 'switch':
        if (this.phase === 'br' && p.alive && !p.escaped && Number.isInteger(msg.i)) this.pressSwitch(p, msg.i);
        return;
      // Level 1 (the garage): take a fuse, put it in the box, and the crank's rhythm game
      case 'fuseTake': case 'fuseIn': case 'crankOn': case 'crankOff': case 'crankTap':
        if (this.phase === 'br' && this.gar && this.garSt && p.alive && !p.escaped) this.garMsg(p, msg);
        return;
      case 'boost':
        if (this.phase === 'br' && p.alive && !p.escaped) this.tryBoost(p);
        return;
      // Green Hills: hide in a closet / come out of it; lock or unlock a house's front door from inside
      // (and golf carts: get in, drive (the driver's game sends where it is), get out)
      case 'hide': case 'unhide': case 'lock': case 'cartIn': case 'cartOut': case 'cart':
        if (this.phase === 'br' && this.gh && this.ghSt && p.alive && !p.escaped) this.ghMsg(p, msg);
        return;
      // the Courtyard: take a key, put it in the trapdoor
      case 'keyTake': case 'keyIn':
        if (this.phase === 'br' && this.cy && this.cySt && p.alive && !p.escaped) this.cyMsg(p, msg);
        return;
      // the Poolrooms (poolhost.js): valves, the drain wheel, a long fall, a slide, the floaties
      case 'valve': case 'drain': case 'fell': case 'slide': case 'ring': case 'throw':
        if (this.phase === 'br' && this.pool && this.poolHost) this.poolHost.msg(p, msg);
        return;
      case 'pong':
        if (Number.isFinite(msg.ts)) {
          const rtt = Math.max(0, performance.now() - msg.ts);
          p.ping = Math.round(p.ping ? p.ping * 0.6 + rtt * 0.4 : rtt);
        }
        return;
      case 'team':
        if ((this.phase === 'lobby') && (msg.team === 'atk' || msg.team === 'def') && p.team !== msg.team) {
          const size = this.settings.mode === 'cd' ? RULES.cd.teamSize : RULES.teamSize;      // (Carts vs Drones: up to 4 a team)
          if (this.teamCount(msg.team) >= size) { this.send(id, { t: 'toast', text: `That team is full (${size} max).` }); return; }
          p.team = msg.team; this.broadcastRoster();
        }
        return;
      case 'settings':
        if (id !== this.ownerId || this.phase !== 'lobby') return;
        // FPV drones: only when the host's game says this host may play them (everyone since v5.0)
        if (typeof msg.fpvOk === 'boolean') { this.settings.fpvOk = msg.fpvOk; if (!msg.fpvOk && this.settings.mode === 'fpv') this.settings.mode = 'wingman'; }
        // Deathrun: the same, while it is being tested (settings.drOk)
        if (typeof msg.drOk === 'boolean') { this.settings.drOk = msg.drOk; if (!msg.drOk && this.settings.mode === 'dr') this.settings.mode = 'wingman'; }
        // Blend In: the same lock (settings.hdOk), its rounds, Task mode / Gem grab, the map
        if (typeof msg.hdOk === 'boolean') { this.settings.hdOk = msg.hdOk; if (!msg.hdOk && this.settings.mode === 'hd') this.settings.mode = 'wingman'; }
        if (HD.rounds.includes(msg.hdRounds)) this.settings.hdRounds = msg.hdRounds;
        if (HD_MODES[msg.hdMode]) this.settings.hdMode = msg.hdMode;
        if (msg.hdMap === 'random' || isHdMap(msg.hdMap)) this.settings.hdMap = msg.hdMap;
        // Kingdoms: the same lock (settings.kdOk); its map is voted for by everyone (kdVote)
        if (typeof msg.kdOk === 'boolean') { this.settings.kdOk = msg.kdOk; if (!msg.kdOk && this.settings.mode === 'kd') this.settings.mode = 'wingman'; }
        // Board Games: the same lock (settings.bgOk), the game and its options
        if (typeof msg.bgOk === 'boolean') { this.settings.bgOk = msg.bgOk; if (!msg.bgOk && this.settings.mode === 'bg') this.settings.mode = 'wingman'; }
        if (BG_GAMES[msg.bgGame]) this.settings.bgGame = msg.bgGame;
        if (BG.clocks.includes(msg.bgClock)) this.settings.bgClock = msg.bgClock;
        if (BG.moves.includes(msg.bgMove)) this.settings.bgMove = msg.bgMove;
        if (BG.turns.includes(msg.bgTurn)) this.settings.bgTurn = msg.bgTurn;
        if (msg.bgColor === 'random' || msg.bgColor === 'host') this.settings.bgColor = msg.bgColor;
        // Estates: the same lock (settings.esOk) and its options
        if (typeof msg.esOk === 'boolean') { this.settings.esOk = msg.esOk; if (!msg.esOk && this.settings.mode === 'es') this.settings.mode = 'wingman'; }
        if (EH.times.includes(msg.esTime)) this.settings.esTime = msg.esTime;
        if (EH.turns.includes(msg.esTurn)) this.settings.esTurn = msg.esTurn;
        if (typeof msg.esShort === 'boolean') this.settings.esShort = msg.esShort;
        if (typeof msg.esPark === 'boolean') this.settings.esPark = msg.esPark;
        // Hexlands: the same lock (settings.hxOk) and its turn timer
        if (typeof msg.hxOk === 'boolean') { this.settings.hxOk = msg.hxOk; if (!msg.hxOk && this.settings.mode === 'hx') this.settings.mode = 'wingman'; }
        if (HH.turns.includes(msg.hxTurn)) this.settings.hxTurn = msg.hxTurn;
        if (typeof msg.fpvOk === 'boolean' && !msg.fpvOk && (this.settings.mode === 'lz' || this.settings.mode === 'cd')) this.settings.mode = 'wingman';
        // Carts vs Drones (cdhost.js): rides on the drones' lock (fpvOk); rounds each side before half time
        if (CD.halves.includes(msg.cdHalf)) this.settings.cdHalf = msg.cdHalf;
        if (msg.mode === 'wingman' || msg.mode === 'dm' || msg.mode === 'br' || msg.mode === 'mg' || msg.mode === 'vb' || ((msg.mode === 'fpv' || msg.mode === 'lz' || msg.mode === 'cd') && this.settings.fpvOk) || (msg.mode === 'dr' && this.settings.drOk) || (msg.mode === 'hd' && this.settings.hdOk) || (msg.mode === 'kd' && this.settings.kdOk) || (msg.mode === 'bg' && this.settings.bgOk) || (msg.mode === 'es' && this.settings.esOk) || (msg.mode === 'hx' && this.settings.hxOk)) this.settings.mode = msg.mode;
        if (LZ.rounds.includes(msg.lzRounds)) this.settings.lzRounds = msg.lzRounds;
        if (DR.rounds.includes(msg.drRounds)) this.settings.drRounds = msg.drRounds;
        if (isDroneMapId(msg.fpvMap) && droneKind(msg.fpvMap) !== 'laser' && droneKind(msg.fpvMap) !== 'cart') this.settings.fpvMap = msg.fpvMap;
        if (FPV.laps.includes(msg.fpvLaps)) this.settings.fpvLaps = msg.fpvLaps;
        // the Volleyball mode: a match of 1 set, or the best of 3 or 5
        if (msg.vbSets === 1 || msg.vbSets === 3 || msg.vbSets === 5) this.settings.vbSets = msg.vbSets;
        // the Minigames: a party run or one game, how many rounds of it, Dodgeball in teams (4 or 6 players)
        if (msg.mgRun === 'party' || msg.mgRun === 'single') this.settings.mgRun = msg.mgRun;
        if (MG_GAMES[msg.mgGame]) this.settings.mgGame = msg.mgGame;
        if (Number.isInteger(msg.mgRounds) && msg.mgRounds >= 1 && msg.mgRounds <= 5) this.settings.mgRounds = msg.mgRounds;
        if (typeof msg.mgTeams === 'boolean') this.settings.mgTeams = msg.mgTeams;
        if (typeof msg.night === 'boolean') this.settings.night = msg.night;
        if (BR_LEVELS[msg.level]) this.settings.level = msg.level;
        // the Backrooms level to start at (0 or 1), and whether this host may play Level 1 at all (their game
        // says so: Level 1 is public now, so every host's does)
        if (typeof msg.l1 === 'boolean') { this.settings.l1 = msg.l1; if (!msg.l1) this.settings.stage = 0; }
        // the Poolrooms (Level 2): only if the host's game says they have escaped Level 1 (the host checks it)
        if (typeof msg.l2 === 'boolean') { this.settings.l2 = msg.l2 && !!this.settings.l1; if (!this.settings.l2 && this.settings.stage === 2) this.settings.stage = 0; }
        // the Courtyard: whether it exists for this host (cyOk: then the garage's lift carries the run on into it, not into
        // the Poolrooms) and whether the host may start in it (l3: they have escaped Level 1). The photo layout is public.
        if (typeof msg.cyOk === 'boolean') this.settings.cyOk = msg.cyOk && !!this.settings.l1;
        if (typeof msg.l3 === 'boolean') this.settings.l3 = msg.l3 && !!this.settings.cyOk;
        // (its galleries version, stage 4: only the test account's game says so: cyGal)
        if (typeof msg.cyGal === 'boolean') this.settings.cyGal = msg.cyGal && !!this.settings.cyOk;
        if (!this.settings.l1) { this.settings.cyOk = false; this.settings.l3 = false; }
        if (!this.settings.cyOk) this.settings.cyGal = false;
        if (!this.settings.l3 && (this.settings.stage === 3 || this.settings.stage === 4)) this.settings.stage = 0;
        if (this.settings.stage === 4 && !this.settings.cyGal) this.settings.stage = 3;
        // Green Hills (after the Poolrooms): whether it exists for this host (ghOk: the host's game says so; everyone's
        // since v4.6) and whether the host may start in it (l5: they have escaped the Poolrooms, or the test account)
        if (typeof msg.ghOk === 'boolean') this.settings.ghOk = msg.ghOk && !!this.settings.l1;
        if (typeof msg.l5 === 'boolean') this.settings.l5 = msg.l5 && !!this.settings.ghOk;
        if (!this.settings.l1) this.settings.ghOk = false;
        if (!this.settings.ghOk) this.settings.l5 = false;
        if (!this.settings.l5 && this.settings.stage === 5) this.settings.stage = 0;
        if (msg.stage === 0 || (msg.stage === 1 && this.settings.l1) || (msg.stage === 2 && this.settings.l2) || (msg.stage === 3 && this.settings.l3) || (msg.stage === 4 && this.settings.l3 && this.settings.cyGal) || (msg.stage === 5 && this.settings.l5)) this.settings.stage = msg.stage;
        if (MAPS[msg.map]) this.settings.map = msg.map;
        this.broadcastRoster();
        return;
      case 'shuffle':
        if (id !== this.ownerId || this.phase !== 'lobby') return;
        this.shuffleTeams();
        return;
      case 'startMatch':
        if (id === this.ownerId) this.startMatch();
        return;
      case 'restart':
        if (id === this.ownerId && this.botCfg && this.phase === 'over') this.startBotGame(this.botCfg);
        return;
      case 'toLobby':
        if (id === this.ownerId && !this.practice && !this.botCfg) this.toLobby();
        return;
      case 'playAgain':
        // online rooms: the leader starts the same game again with the same settings (same checks as Start)
        if (id === this.ownerId && !this.practice && !this.botCfg && this.phase === 'over') { this.toLobby(); this.startMatch(); }
        return;
    }
  }

  shuffleTeams() {
    const list = [...this.players.values()].filter(p => !p.dummy).sort(() => Math.random() - 0.5);
    list.forEach((p, i) => { p.team = i % 2 ? 'def' : 'atk'; });
    this.broadcastRoster();
  }

  // ---------- buying ----------
  canBuy(p) {
    if (!p.alive) return false;
    if (this.practice || this.dm) return true;
    if (this.phase !== 'freeze' && this.phase !== 'live') return false;
    if ((performance.now() - this.roundStart) / 1000 >= RULES.buyTime) return false;
    return this.world.nearSpawn(p.team, p.x, p.z, 14);
  }

  // a 2v2 round is being played (the round's extra money only counts then)
  inRound() { return !this.br && !this.dm && !this.mg && !this.fpv && !this.dr && !this.hd && ['freeze', 'live', 'planted'].includes(this.phase); }

  addMoney(p, amount, label, items) {
    if (this.practice || this.dm || p.dummy) return;
    const before = p.money;
    p.money = Math.max(0, Math.min(MONEY.max, p.money + amount));
    const got = p.money - before;
    if (items) items.push([label, amount]);
    else if (got || amount) this.send(p.id, { t: 'income', items: [[label, amount]], money: p.money });
  }

  sendInv(p, fresh = [], extra = null) {
    if (p.dummy) return;
    // (somebody else's gun in their hands now, or no longer: everyone is told first, so it never shows the wrong skin)
    const gs = JSON.stringify(this.gunsOf(p));
    if (gs !== (p.gsSent || 'null')) { p.gsSent = gs; this.broadcastRoster(); }
    this.send(p.id, {
      t: 'inv', inv: p.inv, w: p.w, money: p.money, armor: p.armor, helmet: p.helmet, kit: p.kit, fresh,
      refunds: this.refundList(p), melee: p.spoon ? 'spoon' : null, ...(extra || {}),
    });
  }

  // ---------- refunds ----------
  // Everything bought this round is remembered on a small stack per slot
  // ('primary', 'secondary', 'armor', 'kit'), so a refund can give back the money
  // and restore whatever the purchase replaced.
  refundKey(item) {
    if (WEAPONS[item]) return WEAPONS[item].slot;
    if (item === 'vest' || item === 'vesthelm' || item === 'helmet') return 'armor';
    if (item === 'kit') return 'kit';
    return null;
  }

  canRefund(p, entry) {
    if (!entry || entry.fired) return false;
    // armour has to be untouched
    if (entry.key === 'armor') return p.armor === entry.after.armor && p.helmet === entry.after.helmet;
    if (entry.key === 'kit') return p.kit;
    return p.inv[entry.key] === entry.item;
  }

  // { item: price } for every purchase that can be refunded right now
  refundList(p) {
    const out = {};
    if (!p.bought || !this.canBuy(p)) return out;
    for (const stack of Object.values(p.bought)) {
      const top = stack[stack.length - 1];
      if (this.canRefund(p, top)) out[top.item] = top.price;
    }
    return out;
  }

  remember(p, key, entry) {
    if (!p.bought) p.bought = {};
    (p.bought[key] = p.bought[key] || []).push({ key, ...entry });
  }

  onRefund(p, item) {
    const key = this.refundKey(item);
    const stack = key && p.bought && p.bought[key];
    const top = stack && stack[stack.length - 1];
    if (!top || top.item !== item || !this.canBuy(p) || !this.canRefund(p, top)) {
      this.send(p.id, { t: 'toast', text: 'That can’t be refunded any more.' });
      this.sendInv(p);
      return;
    }
    stack.pop();
    if (!this.practice) p.money = Math.min(MONEY.max, p.money + top.price);
    if (key === 'armor') { p.armor = top.prev.armor; p.helmet = top.prev.helmet; }
    else if (key === 'kit') p.kit = false;
    else {
      p.inv[key] = top.prev;
      if (top.prevGs) p.gs = { ...p.gs, [key]: top.prevGs };
      if (p.w === item) p.w = p.inv[key] || this.bestWeapon(p);
    }
    this.sendInv(p);
  }

  // a gun stops being refundable once it has been fired
  markFired(p, weapon) {
    const stack = p.bought && p.bought[WEAPONS[weapon].slot];
    const top = stack && stack[stack.length - 1];
    if (top && top.item === weapon && !top.fired) { top.fired = true; this.sendInv(p); }
  }

  onBuy(p, item) {
    if (!this.canBuy(p)) { this.send(p.id, { t: 'toast', text: 'You can only buy in your spawn area during buy time.' }); return; }
    if (this.dm) return this.onDmPick(p, item);
    const pay = (price) => {
      if (this.practice) return true;
      if (p.money < price) { this.send(p.id, { t: 'toast', text: 'Not enough money.' }); return false; }
      p.money -= price;
      return true;
    };
    const w = WEAPONS[item];
    if (w) {
      if (!this.practice && !canTeamBuy(w, p.team)) return;
      if (p.inv[w.slot] === item) { p.w = item; this.sendInv(p); return; }
      if (!pay(w.price)) return;
      this.remember(p, w.slot, { item, price: this.practice ? 0 : w.price, prev: p.inv[w.slot], prevGs: p.gs && p.gs[w.slot] });
      if (p.gs) delete p.gs[w.slot];
      p.inv[w.slot] = item;
      p.w = item;
      this.sendInv(p, [item]);
      return;
    }
    if (!EQUIPMENT[item]) return;
    const before = { armor: p.armor, helmet: p.helmet }, money0 = p.money;
    if (item === 'vest') {
      if (p.armor >= 100) return;
      if (!pay(EQUIPMENT.vest.price)) return;
      p.armor = 100;
    } else if (item === 'vesthelm') {
      const needVest = p.armor < 100, needHelm = !p.helmet;
      if (!needVest && !needHelm) return;
      const price = needVest && needHelm ? EQUIPMENT.vesthelm.price : needVest ? EQUIPMENT.vest.price : EQUIPMENT.helmet.price;
      if (!pay(price)) return;
      p.armor = 100; p.helmet = true;
    } else if (item === 'helmet') {
      if (p.helmet) return;
      if (p.armor < 100) { this.send(p.id, { t: 'toast', text: 'The helmet needs a full vest first.' }); return; }
      if (!pay(EQUIPMENT.helmet.price)) return;
      p.helmet = true;
    } else if (item === 'kit') {
      if (p.kit || (p.team !== 'def' && !this.practice)) return;
      if (!pay(EQUIPMENT.kit.price)) return;
      p.kit = true;
    }
    const paid = money0 - p.money;
    if (item === 'kit') this.remember(p, 'kit', { item, price: paid });
    else this.remember(p, 'armor', { item, price: paid, prev: before, after: { armor: p.armor, helmet: p.helmet } });
    this.sendInv(p);
  }

  // ---------- movement + shooting ----------
  onState(p, m) {
    if (m.rd !== this.round || !p.alive) return;
    if (![m.x, m.y, m.z, m.yaw, m.pitch].every(Number.isFinite)) return;
    if (p.hide != null || p.cart) { p.yaw = m.yaw; p.pitch = m.pitch; p.moved = 0; return; }      // (hidden in a closet: you stay in it; in a golf cart: you sit in it)
    p.moved += Math.hypot(m.x - p.x, m.z - p.z);
    p.x = m.x; p.y = m.y; p.z = m.z; p.yaw = m.yaw; p.pitch = m.pitch;
    p.use = !!m.u;
    p.zm = Math.max(0, Math.min(2, m.zm | 0));     // scope level and reloading: everyone sees them reload
    p.rl = Math.max(0, Math.min(2, m.rl | 0));      // (1 = with rounds left, 2 = from empty: then it is racked too)
    if (this.canHold(p, m.w)) p.w = m.w;
    // remember ammo so a dropped gun keeps what was left in it
    if (Array.isArray(m.am) && m.am.length === 4) {
      for (const [i, slot] of [[0, 'primary'], [2, 'secondary']]) {
        const w = WEAPONS[p.inv[slot]];
        if (w && Number.isFinite(m.am[i]) && Number.isFinite(m.am[i + 1])) p.ammo[slot] = this.clampAmmo(w, m.am[i], m.am[i + 1]);
      }
    }
  }

  canHold(p, id) {
    if (id === 'c4') return this.bomb.state === 'carried' && this.bomb.carrier === p.id;
    if (id === 'spoon') return !!p.spoon;
    return !!WEAPONS[id] && (id === p.inv.primary || id === p.inv.secondary);
  }

  clampAmmo(w, mag, res) {
    return [Math.max(0, Math.min(w.mag, Math.round(mag))), Math.max(0, Math.min(w.reserve, Math.round(res)))];
  }

  // weapon to hold when the current one goes away
  // (you can't drop your last gun, so there is always one)
  bestWeapon(p) { return p.inv.primary || p.inv.secondary || STARTER_PISTOL[p.team]; }

  onShot(p, m) {
    if (!p.alive || !this.world) return;
    if (!['live', 'planted', 'end', 'practice', 'dm'].includes(this.phase)) return;
    const w = WEAPONS[m.w];
    if (!w || (m.w !== p.inv.primary && m.w !== p.inv.secondary)) return;
    p.w = m.w;
    const now = performance.now();
    const minGap = (w.burstInterval || w.interval) * 1000 * 0.6;
    if (now - p.lastShot < minGap) return;
    p.lastShot = now;
    const o = Array.isArray(m.o) ? m.o.map(Number) : null;
    if (!o || o.length !== 3 || !o.every(Number.isFinite)) return;
    if (Math.hypot(o[0] - p.x, o[2] - p.z) > 4) return;

    this.markFired(p, w.id);
    const silenced = !!m.s && !!w.silenced;
    const ends = Array.isArray(m.e) ? m.e.slice(0, 3) : [];
    this.broadcast({ t: 'shot', id: p.id, w: w.id, o, e: ends, s: silenced ? 1 : 0 }, p.id);

    // add up every pellet per target, applying armour hit by hit
    const totals = new Map();
    const hits = Array.isArray(m.hits) ? m.hits.slice(0, w.pellets) : [];
    for (const h of hits) {
      const tgt = this.players.get(h && h.id);
      if (!tgt || !tgt.alive || tgt === p) continue;
      const pt = Array.isArray(h.p) ? h.p.map(Number) : null;
      if (!pt || pt.length !== 3 || !pt.every(Number.isFinite)) continue;
      if (Math.hypot(pt[0] - tgt.x, pt[2] - tgt.z) > 3.5 || pt[1] < tgt.y - 1 || pt[1] > tgt.y + 3) continue;
      // solid walls block; boxes, crates and barrels let bullets through with less damage
      const factor = this.world.traceFactor(o[0], o[1], o[2], pt[0], pt[1], pt[2], penMetres(w));
      if (factor <= 0) continue;
      const part = HITGROUPS.includes(h.part) ? h.part : 'chest';
      const dist = Math.hypot(pt[0] - o[0], pt[1] - o[1], pt[2] - o[2]);
      const team = this.mates(tgt, p);
      let dmg = rawDamage(w, part, dist) * factor * (team ? RULES.friendlyFire : 1);
      const t = totals.get(tgt.id) || { hp: 0, armor: 0, head: false, part, armored: false, left: tgt.armor };
      const split = applyArmor(dmg, part, t.left, tgt.helmet, w.armorPen);
      t.hp += split.hp; t.armor += split.armor; t.left = Math.max(0, t.left - split.armor);
      t.head = t.head || part === 'head';
      t.armored = t.armored || isArmored(part, tgt.armor, tgt.helmet);
      if (part === 'head' && isArmored(part, tgt.armor, tgt.helmet)) t.helm = true;      // a headshot the helmet took (its own hit sound)
      if (dmg > (t.best || 0)) { t.best = dmg; t.part = part; }
      totals.set(tgt.id, t);
    }
    for (const [tid, t] of totals) this.damage(this.players.get(tid), p, t, w.id, o);
  }

  // The secret spoon: a swing (slash) or a stab. m: { stab, o: [x, y, z], hit: { id, part, p: [x, y, z] } | null, wall }
  // Works like a knife: short reach, no ammo, and much more damage from behind.
  onMelee(p, m) {
    if (!p.spoon || !p.alive || !this.world) return;
    if (!['live', 'planted', 'end', 'practice', 'dm'].includes(this.phase)) return;
    const stab = !!m.stab, a = stab ? SPOON.stab : SPOON.slash;
    const now = performance.now();
    const since = now - (p.meleeAt || -1e9);
    if (since < (p.meleeGap || 0) * 0.6) return;
    const o = Array.isArray(m.o) ? m.o.map(Number) : null;
    if (!o || o.length !== 3 || !o.every(Number.isFinite)) return;
    if (Math.hypot(o[0] - p.x, o[2] - p.z) > 4) return;
    const first = since > (p.meleeGap || 0) + 400;    // swings straight after one another hit softer
    p.w = 'spoon';

    let tgt = null, pt = null;
    const h = m.hit;
    if (h && typeof h === 'object') {
      tgt = this.players.get(h.id);
      pt = Array.isArray(h.p) ? h.p.map(Number) : null;
      const ok = tgt && tgt.alive && tgt !== p && pt && pt.length === 3 && pt.every(Number.isFinite)
        && Math.hypot(pt[0] - tgt.x, pt[2] - tgt.z) <= 3.5 && pt[1] >= tgt.y - 1 && pt[1] <= tgt.y + 3
        && Math.hypot(pt[0] - o[0], pt[1] - o[1], pt[2] - o[2]) <= a.range + 0.35
        && this.world.traceFactor(o[0], o[1], o[2], pt[0], pt[1], pt[2], 0.05) > 0;   // nothing in the way, not even a crate
      if (!ok) tgt = null;
    }
    p.meleeAt = now;
    p.meleeGap = (tgt ? a.hit : a.miss) * 1000;
    this.broadcast({ t: 'swing', id: p.id, stab: stab ? 1 : 0, hit: tgt ? 2 : m.wall ? 1 : 0 }, p.id);
    if (!tgt) return;

    // from behind? (the victim is facing away from the attacker)
    const dx = tgt.x - p.x, dz = tgt.z - p.z, d = Math.hypot(dx, dz) || 1;
    const back = (dx * -Math.sin(tgt.yaw) + dz * -Math.cos(tgt.yaw)) / d > 0.475;
    const dmg = (back ? a.back : first ? a.damage : a.quick) * (this.mates(tgt, p) ? RULES.friendlyFire : 1);
    const part = HITGROUPS.includes(h.part) ? h.part : 'chest';
    // armour takes the edge off wherever the spoon lands (no headshot bonus)
    const split = applyArmor(dmg, 'chest', tgt.armor, tgt.helmet, SPOON.armorPen);
    this.damage(tgt, p, { hp: split.hp, armor: split.armor, head: false, part, armored: tgt.armor > 0 }, 'spoon', o);
  }

  // ---------- dropped guns, kits and the bomb ----------
  dropsMsg(fresh = null, from = null) {
    const list = [...this.drops.values()].map(d => [d.id, d.kind, d.w, r2(d.x), r2(d.y), r2(d.z), r2(d.yaw), d.sk || null]);
    return { t: 'drops', list, fresh, from };
  }

  broadcastDrops(fresh = null, from = null) { this.broadcast(this.dropsMsg(fresh, from)); }

  clearDrops() {
    this.drops.clear();
    this.broadcastDrops();
  }

  // a spot on the floor a little in front of the player (stops short of walls and cover)
  throwSpot(p, dist = 1.6, yawOff = 0) {
    const yaw = p.yaw + yawOff;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const oy = p.y + 1.0;
    const tr = this.world.trace(p.x, oy, p.z, fx, 0, fz, dist + 0.5);
    let t = Math.min(dist, tr.t - 0.35);
    if (tr.pen.length) t = Math.min(t, tr.pen[0][0] - 0.35);
    t = Math.max(0, t);
    const x = p.x + fx * t, z = p.z + fz * t;
    return { x, y: this.world.groundAt(x, z, 0.1, p.y + 0.5), z };
  }

  // sk: the gun-skin ticket of whoever bought the gun (null = a plain one)
  addDrop(kind, w, spot, by, ammo, from, sk = null) {
    const id = ++this.dropSeq;
    const d = { id, kind, w, x: spot.x, y: spot.y, z: spot.z, yaw: Math.random() * Math.PI * 2, by, until: performance.now() + 1000, sk };
    if (kind === 'gun') {
      const def = WEAPONS[w];
      const [mag, res] = ammo || [def.mag, def.reserve];
      d.mag = mag; d.res = res;
    }
    this.drops.set(id, d);
    // the practice range never starts a new round, so don't let guns pile up forever
    if (this.drops.size > 24) this.drops.delete(this.drops.keys().next().value);
    this.broadcastDrops(id, from ? from.map(r2) : null);
    return d;
  }

  // G: drop the gun (or bomb) in your hands. m: { w, am: [mag, res] }
  onDrop(p, m) {
    if (this.dm) return;   // guns are free in deathmatch — nothing to drop or pick up
    if (!p.alive || !this.world || ['lobby', 'over', 'starting'].includes(this.phase)) return;
    const from = [p.x, eyeOf(p) - 0.3, p.z];
    if (m.w === 'c4') {
      if (this.bomb.state !== 'carried' || this.bomb.carrier !== p.id) return;
      this.dropBomb(p, this.throwSpot(p), from);
      return;
    }
    const w = WEAPONS[m.w];
    if (!w) return;
    const slot = w.slot;
    if (p.inv[slot] !== m.w) return;
    // your last gun stays in your hands
    if (!p.inv[slot === 'primary' ? 'secondary' : 'primary']) { this.send(p.id, { t: 'toast', text: 'You can’t drop your last weapon.' }); return; }
    const ammo = Array.isArray(m.am) && m.am.every(Number.isFinite) ? this.clampAmmo(w, m.am[0], m.am[1]) : p.ammo[slot];
    const sk = this.gunTicket(p, slot);
    p.inv[slot] = null;
    delete p.ammo[slot];
    if (p.gs) delete p.gs[slot];
    if (p.w === m.w) p.w = this.bestWeapon(p);
    this.addDrop('gun', m.w, this.throwSpot(p), p.id, ammo, from, sk);
    this.sendInv(p);
  }

  // E / ✋ near a dropped gun: swap it for the one in the same slot. m: { id, am: [mag, res] }
  onPick(p, m) {
    if (this.dm) return;
    if (!p.alive || !this.world) return;
    const d = this.drops.get(Number(m.id));
    if (!d || d.kind !== 'gun') return;
    if (Math.hypot(d.x - p.x, d.z - p.z) > PICK_USE + 0.6 || Math.abs(d.y - p.y) > 1.6) return;
    const w = WEAPONS[d.w];
    const old = p.inv[w.slot];
    if (old) {
      const ow = WEAPONS[old];
      const ammo = Array.isArray(m.am) && m.am.every(Number.isFinite) ? this.clampAmmo(ow, m.am[0], m.am[1]) : p.ammo[w.slot];
      this.addDrop('gun', old, this.throwSpot(p, 0.5), p.id, ammo, [p.x, p.y + 1, p.z], this.gunTicket(p, w.slot));
    }
    this.takeDrop(p, d, true);
  }

  takeDrop(p, d, equip) {
    this.drops.delete(d.id);
    if (d.kind === 'kit') {
      p.kit = true;
      this.send(p.id, { t: 'toast', text: 'You picked up a defuse kit' });
      this.sendInv(p);
    } else {
      const slot = WEAPONS[d.w].slot;
      p.inv[slot] = d.w;
      p.gs = { ...p.gs, [slot]: { w: d.w, sk: d.sk } };
      if (d.sk === (p.bot ? null : p.sk || null)) delete p.gs[slot];      // (their own gun back)
      p.ammo[slot] = [d.mag, d.res];
      if (equip) p.w = d.w;
      this.sendInv(p, [], { ammo: { [d.w]: [d.mag, d.res] }, eq: equip ? d.w : null });
    }
    this.broadcastDrops();
  }

  // walking over a gun with a free slot, or (defenders) over a kit, picks it up
  autoPickup() {
    if (!this.drops.size) return;
    const now = performance.now();
    for (const p of this.players.values()) {
      if (!p.alive || p.dummy) continue;
      for (const d of this.drops.values()) {
        if (d.by === p.id && now < d.until) continue;
        if (Math.hypot(d.x - p.x, d.z - p.z) > PICK_AUTO || Math.abs(d.y - p.y) > 1.0) continue;
        if (d.kind === 'kit') {
          if (p.kit || (p.team !== 'def' && !this.practice)) continue;
        } else if (p.inv[WEAPONS[d.w].slot]) continue;
        this.takeDrop(p, d, false);
        break;
      }
    }
  }

  // t: { hp, armor, head, part, armored, helm (a headshot the helmet took) }. from: where the attack came from (for the ragdoll push)
  damage(tgt, attacker, t, weapon, from) {
    if (!tgt || !tgt.alive) return;
    if (tgt.god && tgt.admin) return;      // admin panel's god mode
    const before = tgt.hp;
    const hpLoss = Math.max(0, Math.round(t.hp));
    tgt.hp = Math.max(0, tgt.hp - hpLoss);
    const armorBefore = tgt.armor;
    tgt.armor = Math.max(0, Math.round(tgt.armor - t.armor));
    if (tgt.armor !== armorBefore && tgt.bought && tgt.bought.armor && tgt.bought.armor.length) this.sendInv(tgt);
    if (attacker && attacker !== tgt) {
      attacker.dmg += before - tgt.hp;
      // this round's damage to enemies (round-end money, assists)
      if (this.rDmg && this.inRound() && !this.mates(attacker, tgt)) {
        const d = before - tgt.hp;
        this.rDmg.set(attacker.id, (this.rDmg.get(attacker.id) || 0) + d);
        let m = this.rHits.get(tgt.id);
        if (!m) this.rHits.set(tgt.id, m = new Map());
        m.set(attacker.id, (m.get(attacker.id) || 0) + d);
      }
    }
    if (!tgt.dummy) {
      this.send(tgt.id, {
        t: 'hurt', hp: tgt.hp, armor: tgt.armor, part: t.part || 'chest', armored: !!t.armored, helm: t.helm ? 1 : 0,
        from: attacker ? [r2(attacker.x), r2(attacker.z)] : null,
      });
    }
    if (attacker && !attacker.dummy && attacker !== tgt) {
      this.send(attacker.id, { t: 'hit', id: tgt.id, head: !!t.head, helm: t.helm ? 1 : 0, kill: tgt.hp <= 0, dmg: hpLoss, mate: this.mates(tgt, attacker) });
    }
    const brain = this.bots.get(tgt.id);
    if (brain) brain.onHurt(attacker);
    if (tgt.hp <= 0) this.kill(tgt, attacker, weapon, t.head, from, t.part);
  }

  kill(tgt, attacker, weapon, head, from = null, part = 'chest', extra = null) {
    if (!tgt.alive || this.mg) return;      // (the Minigames put people out themselves: mghost.js out())
    tgt.alive = false;
    if (this.brKey) this.dropKey(tgt);
    if (this.pool && this.poolHost) this.poolHost.drop(tgt);
    if (this.gar && this.garSt) this.garDrop(tgt);
    if (this.cy && this.cySt) this.cyDrop(tgt);
    if (this.gh && this.ghSt) this.ghRelease(tgt);
    tgt.deaths++;
    tgt.use = false;
    if (attacker && attacker !== tgt) {
      if (this.mates(attacker, tgt)) {
        this.addMoney(attacker, MONEY.teamkill, 'Killed a teammate');
      } else {
        attacker.kills++;
        if (head) attacker.hs++;
        const w = itemDef(weapon), X = MONEY.extra, items = [];
        if (w && w.reward) this.addMoney(attacker, w.reward, `Kill with ${w.name}`, items);
        if (this.rKills && this.inRound()) {
          if (head) this.addMoney(attacker, X.headshot, 'Headshot', items);
          if (!this.rKills.size) this.addMoney(attacker, X.firstKill, 'First kill of the round', items);
          if (this.bomb.carrier === tgt.id && this.bomb.state === 'carried') this.addMoney(attacker, X.carrier, 'Killed the bomb carrier', items);
          if (this.bomb.state === 'planted' && this.bomb.user === tgt.id) this.addMoney(attacker, X.defuser, 'Stopped the defuse', items);
          const n = (this.rKills.get(attacker.id) || 0) + 1;
          this.rKills.set(attacker.id, n);
          const foes = [...this.players.values()].filter(q => !q.dummy && q.team !== attacker.team && (q.team === 'atk' || q.team === 'def'));
          if (foes.length >= 2 && n === foes.length) this.addMoney(attacker, X.ace, 'Ace: you killed them all', items);
          // assists: teammates who did 40+ damage to the one who died
          const hits = this.rHits.get(tgt.id);
          if (hits) for (const [id, d] of hits) {
            const q = this.players.get(id);
            if (q && q !== attacker && d >= 40 && this.mates(q, attacker)) this.addMoney(q, X.assist, `Assist on ${tgt.name}`);
          }
        }
        if (items.length && !attacker.dummy) this.send(attacker.id, { t: 'income', items, money: attacker.money });
      }
    }
    this.broadcast({
      t: 'kill', killer: attacker ? attacker.id : null, victim: tgt.id, w: weapon, head: !!head,
      from: from ? from.map(r2) : null, part: part || 'chest', ...(extra || {}),
    });
    if (this.bomb.carrier === tgt.id && this.bomb.state === 'carried') this.dropBomb(tgt, this.throwSpot(tgt, 0.4, Math.PI));
    if (this.br && this.gh) {
      // Green Hills: one life a night. Caught, you watch the others until morning, then you come back where you fell
      // (ghhost.js morning). Everyone left caught in the same night: the level is lost (ghhost.js tick → brCheck).
      if (!tgt.dummy && !tgt.bot && weapon === 'cartboom' && !(this.ghHost && this.ghHost.dark())) {
        // blown up in a golf cart by day: back on your feet beside the wreck a few seconds later
        tgt.respawning = true; tgt.ghWait = 'boom'; tgt.ghBack = { x: tgt.x, y: tgt.y, z: tgt.z, yaw: tgt.yaw };
        const c = this.ghSt.carts[tgt.cartBoomed], round = this.round;
        this.later(CART_BOOM.back, () => {
          if (tgt.ghWait !== 'boom' || tgt.alive || !this.players.has(tgt.id) || this.round !== round || !this.gh) return;
          if (this.ghHost && this.ghHost.dark()) { tgt.ghWait = 'night'; return; }      // (dusk came first: back in the morning)
          tgt.ghWait = null;
          const at = (c && (exitSpot(this.world, c, 0, 1.4) || exitSpot(this.world, c, 0))) || { x: tgt.x, y: tgt.y, z: tgt.z };
          this.ghRespawn(tgt, { ...at, yaw: tgt.yaw });
        });
      } else if (!tgt.dummy && !tgt.bot) {
        tgt.respawning = true; tgt.ghWait = 'night'; tgt.ghBack = { x: tgt.x, y: tgt.y, z: tgt.z, yaw: tgt.yaw };
        this.send(tgt.id, { t: 'toast', text: "They got you. You'll be back in the morning." });
      }
      this.brCheck();
      return;
    }
    if (this.br) {
      // the Backrooms: everyone has 3 lives; a caught player comes back in the start room after a few seconds
      // (not in the Poolrooms: there, when everyone is dead, the Poolrooms start again: brCheck)
      if (!tgt.dummy && !tgt.bot && tgt.id !== 'monster' && !this.pool) {
        tgt.lives = Math.max(0, (tgt.lives ?? BR_LIVES) - 1);
        if (tgt.lives > 0) {
          tgt.respawning = true;
          this.send(tgt.id, { t: 'toast', text: `You will be back in a moment. Lives left: ${tgt.lives}` });
          this.later(7, () => {
            tgt.respawning = false;
            if (this.phase !== 'br' || this.brDone || !this.players.has(tgt.id) || tgt.alive || tgt.escaped) return;
            this.brSpawn(tgt);
            this.send(tgt.id, { t: 'toast', text: `Back in the start room. Lives left: ${tgt.lives}` });
          });
        } else this.send(tgt.id, { t: 'toast', text: 'No lives left.' });
      }
      this.brCheck();
      return;
    }
    if (this.dm) {
      if (attacker && attacker !== tgt && attacker.kills >= RULES.dm.killLimit) this.dmOver('kills');
      else this.later(RULES.dm.respawn, () => { if (this.phase === 'dm') this.respawn(tgt); });
      return;
    }
    this.dropOnDeath(tgt);
    if (this.practice) {
      this.later(3, () => this.respawn(tgt));
      return;
    }
    this.checkRoundEnd();
  }

  // teammates? (nobody is a teammate in deathmatch; practice targets never are)
  mates(a, b) { return !this.dm && !!a && !!b && a.team === b.team && !a.dummy && !b.dummy; }

  // the dead drop their main gun (or pistol if they had no main gun) and, defenders, their kit
  dropOnDeath(p) {
    if (p.dummy || !this.world) return;
    const slot = p.inv.primary ? 'primary' : p.inv.secondary ? 'secondary' : null;
    const from = [p.x, p.y + 1.2, p.z];
    if (slot) {
      const w = p.inv[slot];
      this.addDrop('gun', w, this.throwSpot(p, 0.7, (Math.random() - 0.5) * 1.2), null, p.ammo[slot], from, this.gunTicket(p, slot));
      p.inv[slot] = null;
      delete p.ammo[slot];
      if (p.gs) delete p.gs[slot];
    }
    if (p.kit) {
      p.kit = false;
      this.addDrop('kit', null, this.throwSpot(p, 0.5, Math.PI + (Math.random() - 0.5)), null, null, from);
    }
    this.sendInv(p);
  }

  dropBomb(p, spot = null, from = null) {
    const s = spot || { x: p.x, y: p.y, z: p.z };
    Object.assign(this.bomb, { state: 'dropped', carrier: null, x: s.x, y: s.y, z: s.z, prog: 0, user: null, droppedBy: p.id, dropUntil: performance.now() + 1000 });
    if (p.w === 'c4') p.w = this.bestWeapon(p);
    this.broadcast({ t: 'bombDrop', x: r2(s.x), y: r2(s.y), z: r2(s.z), from: from ? from.map(r2) : null, by: p.id });
  }

  // ---------- match flow ----------
  // (id: who it is for. Board Games send each player their own view: startBoardGames / addPlayer pass it)
  startMsg(id = null) {
    return {
      t: 'start', map: this.hx ? 'hexlands' : this.es ? 'estates' : this.bg ? 'table' : this.fpv ? this.fpvMap : this.dr && this.drHost ? this.drHost.mapId : this.hd && this.hdHost ? this.hdHost.mapId : this.kd && this.kdHost ? this.kdHost.mapId : this.settings.map, settings: this.settings, roster: this.roster(), practice: this.practice, phase: this.phase,
      mode: this.hx ? 'hx' : this.es ? 'es' : this.bg ? 'bg' : this.fpv ? 'fpv' : this.dr ? 'dr' : this.hd ? 'hd' : this.kd ? 'kd' : this.mg ? 'mg' : this.br ? 'br' : this.dm ? 'dm' : 'wingman', variant: this.variant,
      es: this.es && this.esHost ? this.esHost.stateFor(id) : undefined,
      hx: this.hx && this.hxHost ? this.hxHost.stateFor(id) : undefined,          // Hexlands: the island's seed, the seats, this player's own view, the timers          // Estates: the board, the seats (me = this player's seat), the timers
      bg: this.bg && this.bgHost ? this.bgHost.stateFor(id) : undefined,          // Board Games: this player's own view (seats, the board, clocks)
      kd: this.kd && this.kdHost ? this.kdHost.state(true) : undefined,           // Kingdoms: the phase, the clock, every castle and troop
      dr: this.dr && this.drHost ? this.drHost.state() : undefined,               // Deathrun: the round, who is the Killer, the traps
      hd: this.hd && this.hdHost ? this.hdHost.state() : undefined,               // Blend In: the round, the hunter, the crowd's looks, gems, points
      fpv: this.fpv && this.droneHost ? this.droneHost.state() : undefined,       // FPV drones: the race so far, everyone's pad
      doors: (this.br || this.dm) && this.world && this.world.doors.length ? this.world.doors.map(d => (d.broken ? 2 : d.open ? 1 : 0)) : undefined,     // 2 = kicked in
      notes: this.br ? this.notes : undefined,
      key: this.br && this.brKey ? (this.brKey.holder ? 1 : 0) : undefined,      // the red key isn't on its shelf
      crossed: this.br && !this.gar && !this.pool && !this.cy && !this.gh && this.brCrossed ? 1 : undefined,      // someone has crossed the pit hall
      gar: this.gar && this.garSt ? this.garState() : undefined,      // Level 1's order so far: fuses, power, the shutter
      cy: this.cy && this.cySt ? this.cyState() : undefined,
      gh: this.gh && this.ghSt ? { ...this.ghState(), time: this.ghHost ? this.ghHost.state() : null } : undefined,      // Green Hills: who hides where, which doors are locked, the time of day, what is out there          // the Courtyard: the keys (where, who has one, how many in), the trapdoor
      arrive: this.cy && this.cyArrive ? 1 : undefined,               // (the Courtyard has just started: everyone's screen plays the lift coming up)
      pool: this.pool && this.poolHost ? this.poolHost.state() : undefined,      // Level 2: bridges, valves, heat, the drain, the floaties
      mg: this.mg && this.mgHost ? this.mgHost.state() : undefined,            // the Minigames: the round, the floaties, scores, standings
    };
  }

  // keep the chosen map valid for the mode and the number of players in the room
  fixMap() {
    if (this.settings.mode === 'fpv' || this.settings.mode === 'lz' || this.settings.mode === 'cd') return;          // (drones keep their own map choice: fpvMap; Laser drones: the Laser Arena)
    if (this.settings.mode === 'dr') return;           // (Deathrun: a random course every round)
    if (this.settings.mode === 'hd') return;           // (Blend In: its own maps: hdMap)
    if (this.settings.mode === 'bg') return;           // (Board Games: the table, no map)
    if (this.settings.mode === 'es') return;           // (Estates: its own board, no map)
    if (this.settings.mode === 'hx') return;           // (Hexlands: its own island, no map)
    if (this.settings.mode === 'kd') return;           // (Kingdoms: its own maps, voted for: kdVote)
    if (this.settings.mode === 'br') { this.settings.map = 'backrooms'; return; }
    if (this.settings.mode === 'mg') { this.settings.map = 'arena'; return; }
    if (this.settings.mode === 'vb') { if (!isVbMap(this.settings.map)) this.settings.map = mapsFor('vb')[0]; return; }
    if (this.settings.map === 'backrooms' || this.settings.map === 'arena' || isVbMap(this.settings.map)) this.settings.map = 'outpost';
    const ok = mapsFor(this.settings.mode, this.humanCount());
    if (!ok.includes(this.settings.map)) this.settings.map = ok[0];
  }

  // ---------- chat ----------
  // m: { text, team }. 100 characters, at most 3 messages every 5 seconds, swear words starred out.
  onChat(p, m) {
    const now = performance.now();
    p.chatTimes = (p.chatTimes || []).filter(t => now - t < CHAT_LIMIT.seconds * 1000);
    if (p.chatTimes.length >= CHAT_LIMIT.count) {
      this.send(p.id, { t: 'toast', text: `Slow down — ${CHAT_LIMIT.count} messages every ${CHAT_LIMIT.seconds} seconds.` });
      return;
    }
    const text = cleanChat(m.text);
    if (!text) return;
    p.chatTimes.push(now);
    const team = !!m.team && !this.dm;
    const out = { t: 'chat', id: p.id, name: p.name, team: p.team, text, toTeam: team, dead: !p.alive && this.phase !== 'lobby' };
    // (Blend In: while a round is on, someone caught talks only to the others who are out)
    const H = this.hd && this.phase === 'hd' && this.hdHost && (this.hdHost.ph === 'play' || this.hdHost.ph === 'intro') ? this.hdHost : null;
    const outOnly = H && ['caught', 'w'].includes(H.role.get(p.id));
    for (const q of this.players.values()) {
      if (q.dummy || q.bot) continue;
      if (team && q.team !== p.team) continue;
      if (outOnly && !['caught', 'w'].includes(H.role.get(q.id))) continue;
      this.send(q.id, out);
    }
  }

  // ---------- bots (practice games only) ----------
  // walking grid for the current map (built once per map)
  navGrid() {
    if (!this.nav || this.nav.world !== this.world) this.nav = new NavGrid(this.world);
    return this.nav;
  }

  addBot(team, extra = {}, cfg = null, suffix = '') {
    const used = new Set([...this.players.values()].map(p => p.botName));
    const name = BOT_NAMES.map(n => `BOT ${n}`).find(n => !used.has(n)) || `BOT ${this.players.size}`;
    let n = 1;
    while (this.players.has(`bot${n}`)) n++;
    const id = `bot${n}`;
    const p = {
      id, name: name + suffix, botName: name, team, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, w: STARTER_PISTOL[team] || 'glock',
      hp: 100, alive: false, kills: 0, deaths: 0, lastShot: 0, use: false, moved: 0, dummy: false, bot: true, ping: 0,
      squad: this.squadOf(team), money: MONEY.start, inv: { primary: null, secondary: STARTER_PISTOL[team] || 'glock' },
      armor: 0, helmet: false, kit: false, hs: 0, dmg: 0, ammo: {}, ...extra,
    };
    this.players.set(id, p);
    this.bots.set(id, new BotBrain(this, p, cfg || { kind: this.botCfg.kind, level: this.botCfg.level, behavior: this.botCfg.behavior }));
    return p;
  }

  // Start a practice game. cfg: { kind: 'range' | 'match' | 'dm', map, level, behavior, count, side }
  //   range: practice range with `count` bots (0 = none) that stand still / move / shoot back
  //   match: 2v2 bomb match, you and a bot against two bots (side: 'atk' | 'def')
  //   dm:    deathmatch against `count` bots (1–3)
  startBotGame(cfg) {
    this.botCfg = { ...cfg };
    this.settings.night = !!cfg.night;
    for (const id of [...this.bots.keys()]) { this.bots.delete(id); this.players.delete(id); }
    for (const [id, p] of [...this.players]) if (p.dummy) this.players.delete(id);
    this.phase = 'lobby';
    this.dm = false;
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    const humans = [...this.players.values()];
    if (cfg.kind === 'bg') {
      // Board Games in Practice: you against bots (cfg.bots seats; Estates 1–3), cfg.level, cfg.game and its options
      this.settings.mode = 'bg';
      this.startBoardGames(cfg);
      return;
    }
    if (cfg.kind === 'es') {
      // Estates in Practice: you against cfg.bots bot players (1–5) at cfg.level, with the game's options
      this.settings.mode = 'es';
      this.startEstates(cfg);
      return;
    }
    if (cfg.kind === 'hx') {
      // Hexlands in Practice: you against cfg.bots bot players (1–5) at cfg.level
      this.settings.mode = 'hx';
      this.startHexlands(cfg);
      return;
    }
    if (cfg.kind === 'kd') {
      // Kingdoms in Practice: build alone on an empty map (sandbox), or against cfg.bots bot kingdoms (cfg.level)
      this.settings.mode = 'kd';
      this.startKingdoms(cfg);
      return;
    }
    if (cfg.kind === 'hd') {
      // Blend In in Practice: you and cfg.bots bots (1–5) take turns hunting; the bots hide and hunt too
      this.settings.mode = 'hd';
      this.startHide(cfg);
      return;
    }
    if (cfg.kind === 'dr') {
      // Deathrun in Practice: you run against the bot Killer (and cfg.bots bot runners), or learn a course alone
      this.settings.mode = 'dr';
      this.startDeathrun(cfg);
      return;
    }
    if (cfg.kind === 'lz') {
      // Laser drones in Practice: you against cfg.bots bots (1–5) for cfg.rounds rounds
      this.settings.mode = 'lz';
      this.settings.lzRounds = LZ.rounds.includes(cfg.rounds) ? cfg.rounds : 5;
      this.settings.level = brLevel(cfg.level);
      this.startDrones();
      return;
    }
    if (cfg.kind === 'cd') {
      // Carts vs Drones in Practice: your team against a bot team (cfg.size players a team), cfg.half rounds a side,
      // cfg.side = the side you start on
      this.settings.mode = 'cd';
      this.settings.cdHalf = CD.halves.includes(cfg.half) ? cfg.half : 2;
      this.settings.level = brLevel(cfg.level);
      this.startDrones();
      return;
    }
    if (cfg.kind === 'fpv') {
      // FPV drones in Practice: on your own (friends can join from the pause menu); a circuit is a time trial
      this.settings.mode = 'fpv';
      this.settings.fpvMap = isDroneMapId(cfg.map) && droneKind(cfg.map) !== 'cart' ? cfg.map : 'meadow';
      this.settings.fpvLaps = FPV.laps.includes(cfg.laps) ? cfg.laps : 3;
      this.startDrones();
      return;
    }
    if (cfg.kind === 'vb') {
      // the Volleyball mode against bots: cfg.count bots (one more if the teams would be uneven), cfg.map, cfg.sets
      this.settings.mode = 'vb';
      this.settings.map = isVbMap(cfg.map) ? cfg.map : mapsFor('vb')[0];
      this.settings.vbSets = [1, 3, 5].includes(cfg.sets) ? cfg.sets : 3;
      this.settings.level = brLevel(cfg.level);
      let n = Math.max(1, Math.min(RULES.mg.maxPlayers - humans.length, cfg.count || 3));
      if ((humans.length + n) % 2 && humans.length + n < RULES.mg.maxPlayers) n++;
      for (let i = 0; i < n; i++) this.addMiniBot(false);
      this.startMinigames(true);
      return;
    }
    if (cfg.kind === 'mg') {
      // the Minigames against bots: cfg.count bots (1–5), the party run or one game, the bots' difficulty
      this.settings.mode = 'mg';
      Object.assign(this.settings, { mgRun: cfg.run === 'single' ? 'single' : 'party', mgGame: MG_GAMES[cfg.game] ? cfg.game : 'dodge', mgRounds: Math.max(1, Math.min(5, cfg.rounds | 0 || 3)), mgTeams: !!cfg.teams, level: brLevel(cfg.level) });
      const n = Math.max(1, Math.min(RULES.mg.maxPlayers - humans.length, cfg.count || 3));
      for (let i = 0; i < n; i++) this.addMiniBot(false);
      this.startMinigames();
      return;
    }
    if (cfg.kind === 'range') {
      for (const p of humans) p.team = 'atk';
      this.startPractice(cfg.map, cfg.count || 0, cfg.behavior || 'still', cfg.level);
      return;
    }
    if (cfg.kind === 'br') {
      this.settings.mode = 'br';
      this.settings.level = brLevel(cfg.level);
      if (cfg.stage === 5 && cfg.l5) this.startGreenHills(); else if ((cfg.stage === 3 || cfg.stage === 4) && cfg.l3) this.startCourtyard(false, false, cfg.stage === 4 && cfg.cyGal ? 'galleries' : 'photo'); else if (cfg.stage === 2 && cfg.l2 !== false) this.startPool(); else if (cfg.stage === 1) this.startGarage(); else this.startBackrooms();
      return;
    }
    if (cfg.kind === 'dm') {
      this.settings.mode = 'dm';
      this.settings.map = cfg.map;
      const n = Math.max(1, Math.min(RULES.dm.maxPlayers - humans.length, cfg.count || 3));
      for (let i = 0; i < n; i++) this.addBot('atk');
      this.startMatch();
      return;
    }
    // 2v2 bomb match: fill both teams up to two with bots, humans on the chosen side first
    this.settings.mode = 'wingman';
    this.settings.map = cfg.map;
    const side = cfg.side === 'def' ? 'def' : 'atk', other = side === 'atk' ? 'def' : 'atk';
    humans.forEach((p, i) => { p.team = i < RULES.teamSize ? side : other; });
    for (const team of [side, other]) while (this.teamCount(team) < RULES.teamSize) this.addBot(team);
    this.startMatch();
  }

  // a friend joined: they take a bot's place (your team's bot first)
  replaceBotWith(p) {
    const ownerTeam = (this.players.get(this.ownerId) || {}).team;
    const list = [...this.bots.entries()].filter(([, b]) => !b.leaving);
    if (!list.length) return;
    const pick = (this.botCfg.kind === 'match' && list.find(([, b]) => b.p.team === ownerTeam)) || list[list.length - 1];
    const [id, brain] = pick;
    if (this.botCfg.kind === 'match') {
      // the bot finishes this round; the friend plays from the next one
      brain.leaving = true;
      p.team = brain.p.team;
      p.squad = brain.p.squad;
      p.money = brain.p.money;
    } else {
      this.bots.delete(id);
      this.players.delete(id);
      if (this.botCfg.kind === 'range') p.team = 'atk';
    }
    this.broadcast({ t: 'toast', text: `${p.name} joined and takes ${brain.p.name}'s place` });
  }

  // a friend left: put a bot back in their place
  refillBot(team) {
    if (!this.botCfg) return;
    const cfg = this.botCfg;
    if (cfg.kind === 'match') {
      const leaving = [...this.bots.values()].find(b => b.leaving && b.p.team === team);
      if (leaving) { leaving.leaving = false; return; }
      if (this.teamCount(team) >= RULES.teamSize) return;
      const p = this.addBot(team);
      p.money = MONEY.start;
    } else if (cfg.kind === 'dm') {
      if (this.humanCount() >= RULES.dm.maxPlayers) return;
      const p = this.addBot('ffa', { dmLoadout: { ...DM_LOADOUT } });
      this.respawn(p);
    } else if (cfg.kind === 'range' && cfg.count) {
      const nav = this.navGrid();
      const i = nav.randomNode((x, y, z) => y < 0.1 && !this.world.nearSpawn('atk', x, z, 14));
      const x = nav.x[i], z = nav.z[i];
      const p = this.addBot('def', { dummy: true, home: [x, z], x, z, y: 0, alive: true, inv: { primary: 'ak47', secondary: 'usp' }, w: 'ak47' });
      void p;
    }
    this.broadcastRoster();
  }

  // ---------- deathmatch ----------
  startDeathmatch() {
    const n = this.humanCount();
    if (n < RULES.dm.minPlayers || n > RULES.dm.maxPlayers) {
      this.send(this.ownerId, { t: 'toast', text: `Deathmatch needs ${RULES.dm.minPlayers} to ${RULES.dm.maxPlayers} players.` });
      return;
    }
    this.fixMap();
    this.variant = isDmMap(this.settings.map) ? dmVariant(n) : null;
    this.world = new World(resolveMap(this.settings.map, this.variant));
    // maps with doors (Backrooms deathmatch): the bots' walking grid is made with every door open (they open the
    // ones in their way), then the doors that start shut are shut
    if (this.world.doors.length) {
      this.navGrid();
      this.world.doors.forEach((d, i) => this.world.setDoor(i, d.open));
      this.doorAt = this.world.doors.map(() => 0);
      this.doorNear = [];
    }
    this.dm = true;
    this.round = 1;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      p.lobbyTeam = p.team;
      p.team = 'ffa';
      Object.assign(p, { kills: 0, deaths: 0, hs: 0, dmg: 0, alive: false, money: 0, bought: {}, dmLoadout: { ...DM_LOADOUT } });
      if (p.bot) {
        const guns = ['ak47', 'm4a4', 'm4a1s', 'galil', 'mp9', 'mac10', 'ak47', 'm4a4'];
        p.dmLoadout = { primary: guns[Math.floor(Math.random() * guns.length)], secondary: Math.random() < 0.5 ? 'deagle' : 'usp' };
      }
    }
    this.phase = 'dm';
    this.timer = RULES.dm.timeLimit;
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    for (const p of this.players.values()) if (!p.dummy) this.respawn(p);
  }

  // Safest deathmatch spawn: as far as possible from everyone alive, avoiding spots they can see
  dmSpawn(p) {
    const others = [...this.players.values()].filter(q => q !== p && q.alive);
    let best = null, bestScore = -Infinity;
    for (const s of this.world.spawns.dm) {
      let score = 1000;
      for (const q of others) {
        const d = Math.hypot(q.x - s.x, q.z - s.z);
        score = Math.min(score, d);
        if (d < 30 && this.world.los(s.x, 1.6, s.z, q.x, q.y + 1.6, q.z)) score -= 15;
      }
      score += Math.random() * 2;   // don't always use the same spot
      if (score > bestScore) { bestScore = score; best = s; }
    }
    return best || this.world.spawns.atk[0];
  }

  // pick a gun from the menu: free, any team, equipped straight away and kept on respawn
  onDmPick(p, item) {
    const w = WEAPONS[item];
    if (!w) return;
    p.dmLoadout[w.slot] = item;
    const fresh = p.inv[w.slot] !== item;
    p.inv[w.slot] = item;
    p.w = item;
    this.sendInv(p, fresh ? [item] : []);
  }

  // ---------- the Backrooms: co-op escape from a random maze, with a monster ----------
  startBackrooms() {
    if (!this.humans().length) return;
    for (const id of [...this.bots.keys()]) { this.bots.delete(id); this.players.delete(id); }
    this.br = true;
    this.dm = false;
    this.brDone = false;
    this.pool = false; this.gar = false; this.cy = false; this.gh = false;
    this.settings.map = 'backrooms';
    this.run = []; this.levelAt = 0; this.levelEnd = null;      // (one run: each level's time, for "Run complete")
    // the maze's seed and the difficulty ("12345:hard"): a new maze every game
    this.variant = brVariant(1 + Math.floor(Math.random() * 2147483000), this.settings.level);
    this.world = new World(resolveMap('backrooms', this.variant));
    this.round = 1;
    this.timer = 0;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.humans()) { p.lobbyTeam = p.team; this.brPrepare(p); this.brGone = null; p.kills = 0; p.deaths = 0; }
    const m = this.world.spawns.def[0];
    const mp = {
      id: 'monster', name: 'It', team: 'monster', x: m.x, y: 0, z: m.z, yaw: 0, pitch: 0, w: 'none', hp: 100, alive: true,
      kills: 0, deaths: 0, lastShot: 0, use: false, moved: 0, dummy: false, bot: true, ping: 0, squad: 0, money: 0,
      inv: { primary: null, secondary: null }, armor: 0, helmet: false, kit: false, hs: 0, dmg: 0, ammo: {},
    };
    this.players.set(mp.id, mp);
    this.bots.set(mp.id, new MonsterBrain(this, mp));     // (its walking grid is made with every door open)
    // then the doors that start shut are shut
    this.world.doors.forEach((d, i) => this.world.setDoor(i, d.open));
    this.doorAt = this.world.doors.map(() => 0);
    this.corners = outerCorners(this.world);       // for the corner snatch and the monster's peeking
    this.cornerUsed = false;                        // the corner snatch happens at most once a game
    this.notes = [];                                // paper notes people have left
    this.noteSeq = 0;
    // the gates (owner's design): the key on its high shelf, the two levers, someone on someone's shoulders
    const plan = this.world.def.br;
    const spot = (r, out) => { const f = wallFace(r.x, r.z, r.wx, r.wz); return { x: f.x + f.nx * out, z: f.z + f.nz * out }; };
    this.keySpot = plan.key ? spot(plan.key, 0.55) : null;      // where you stand to reach it
    this.switchSpots = (plan.switches || []).map(s => spot(s, 0.5));
    this.brKey = { holder: null };                  // null: on its shelf; a player id; 'used': the locked door is open
    this.brCrossed = false;                         // someone has crossed the pit hall into section D
    this.switchDown = {};
    this.switchAt = this.switchSpots.map(() => -1e9);
    this.boost = null;                              // { climber, lifter, t0, given }
    this.phase = 'br';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    this.humans().forEach((p, i) => this.brSpawn(p, i));
  }

  // ---------- Level 1 of the Backrooms: the garage (garmap.js) and the thing in it (shifter.js) ----------
  // The order (owner's design): find the 4 fuses (side rooms) → the fuse box (power) → wind the shutter up at the
  // crank (a rhythm game) → the lift. See CLAUDE.md.
  // carry: straight on from Level 0's exit, as one run (the clock keeps going, everyone is alive again)
  startGarage(carry = false) {
    if (!this.humans().length) return;
    for (const id of [...this.bots.keys()]) { this.bots.delete(id); this.players.delete(id); }
    const fresh = !this.br;
    this.br = true; this.gar = true; this.pool = false; this.cy = false; this.gh = false; this.dm = false; this.brDone = false;
    this.settings.map = 'garage';
    this.variant = brLevel(this.settings.level);
    this.world = new World(resolveMap('garage', this.variant));
    this.round = (this.round || 0) + 1;
    if (!carry) this.timer = 0;
    this.levelStart(carry, 0);
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.humans()) { if (fresh) p.lobbyTeam = p.team; this.brPrepare(p); this.brGone = null; p.kills = 0; p.deaths = 0; }
    const m = this.world.def.gar.monster;
    const mp = {
      id: 'monster', name: 'It', team: 'monster', x: m.x, y: m.y, z: m.z, yaw: 0, pitch: 0, w: 's:copy:~:still', hp: 100, alive: true, light: false,
      kills: 0, deaths: 0, lastShot: 0, use: false, moved: 0, dummy: false, bot: true, ping: 0, squad: 0, money: 0,
      inv: { primary: null, secondary: null }, armor: 0, helmet: false, kit: false, hs: 0, dmg: 0, ammo: {},
    };
    this.players.set(mp.id, mp);
    this.bots.set(mp.id, new ShifterBrain(this, mp));        // (its walking grid is made with every door open)
    this.world.doors.forEach((d, i) => this.world.setDoor(i, d.open));
    this.doorAt = this.world.doors.map(() => 0);
    this.corners = null; this.cornerUsed = true;
    this.notes = []; this.noteSeq = 0;
    this.keySpot = null; this.switchSpots = []; this.brKey = { holder: null }; this.switchDown = {}; this.switchAt = []; this.boost = null;
    // the order (owner's design): 1 four fuses, each in a different side room (4 of the 7, picked at random) and on
    // one of its spots (a shelf, the desk, a hook), into the fuse box → the power; 2 wind the shutter up; 3 the lift
    const plan = this.world.def.gar;
    const rooms = plan.rooms.map((r, i) => i).sort(() => Math.random() - 0.5).slice(0, FUSES).sort((a, b) => a - b);
    const fuses = rooms.map(room => {
      const spot = Math.floor(Math.random() * plan.rooms[room].spots.length), S = plan.rooms[room].spots[spot], y = plan.rooms[room].floor ? plan.start.y : 0;
      return { room, spot, x: S.x, y: y + S.y, z: S.z, state: 0, holder: null, slot: -1 };       // state 0 in its room, 1 carried, 2 in the box
    });
    this.garSt = { power: false, crank: 0, fuses, inBox: 0, rings: new Map(), at: performance.now(), heardAt: 0, loudUntil: 0, loudAt: 0, toldAt: 0 };
    this.phase = 'br';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    this.humans().forEach((p, i) => this.brSpawn(p, i));
  }

  // ---------- Level 2 of the Backrooms: the Poolrooms (poolmap.js, poolhost.js). No creature: only water, and falls ----------
  // carry: straight on from Level 1's lift, as one run (the clock keeps going, everyone is alive again)
  // (again: everyone died and the Poolrooms start over: the same level, its clock keeps going)
  startPool(carry = false, again = false) {
    if (!this.humans().length) return;
    for (const id of [...this.bots.keys()]) { this.bots.delete(id); this.players.delete(id); }
    const fresh = !this.br;
    this.br = true; this.gar = false; this.pool = true; this.cy = false; this.gh = false; this.dm = false; this.brDone = false;
    this.settings.map = 'pool';
    this.variant = brLevel(this.settings.level);
    this.world = new World(resolveMap('pool', this.variant));
    this.round = (this.round || 0) + 1;
    if (!carry) this.timer = 0;
    if (!again) this.levelStart(carry, 1);
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.humans()) { if (fresh) p.lobbyTeam = p.team; this.brPrepare(p); this.brGone = null; p.kills = 0; p.deaths = 0; }
    this.doorAt = [];
    this.corners = null; this.cornerUsed = true;
    this.notes = []; this.noteSeq = 0;
    this.keySpot = null; this.switchSpots = []; this.brKey = { holder: null }; this.switchDown = {}; this.switchAt = []; this.boost = null;
    this.poolHost = new PoolHost(this);       // the order: plates and bridges, valves, the drain, the exit; falls; floaties
    this.phase = 'br';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    this.humans().forEach((p, i) => this.brSpawn(p, i));
  }

  poolTick() { if (this.poolHost) this.poolHost.tick(); }

  // ---------- the Courtyard (cymap.js): after Level 1, a tall courtyard at dusk with flats all round ----------
  // (being built in stages: so far the place itself — the keys, the trapdoor and the figure come next)
  // carry: straight on from Level 1's lift, as one run; again: everyone died and it starts over (the clock keeps going)
  // style: 'photo' (the default, as in the owner's reference photo: cyphoto.js) or 'galleries' (the first version: cymap.js)
  startCourtyard(carry = false, again = false, style = null) {
    if (!this.humans().length) return;
    for (const id of [...this.bots.keys()]) { this.bots.delete(id); this.players.delete(id); }
    const fresh = !this.br;
    this.br = true; this.gar = false; this.pool = false; this.cy = true; this.gh = false; this.dm = false; this.brDone = false;
    this.settings.map = 'courtyard';
    this.cyStyle = style || this.cyStyle || 'photo';
    this.variant = cyVariant(this.cyStyle, this.settings.level);
    this.world = new World(resolveMap('courtyard', this.variant));
    this.round = (this.round || 0) + 1;
    if (!carry && !again) this.timer = 0;
    if (!again) this.levelStart(carry, 1);
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.humans()) { if (fresh) p.lobbyTeam = p.team; this.brPrepare(p); this.brGone = null; p.kills = 0; p.deaths = 0; }
    // the figure (figure.js): a tall black thing that roams every floor; it starts high up, far from the lift
    const m = this.world.def.cy.monster;
    const mp = {
      id: 'monster', name: 'It', team: 'monster', x: m.x, y: m.y, z: m.z, yaw: 0, pitch: 0, w: 'm:idle:1', hp: 100, alive: true, light: false,
      kills: 0, deaths: 0, lastShot: 0, use: false, moved: 0, dummy: false, bot: true, ping: 0, squad: 0, money: 0,
      inv: { primary: null, secondary: null }, armor: 0, helmet: false, kit: false, hs: 0, dmg: 0, ammo: {},
    };
    this.players.set(mp.id, mp);
    this.bots.set(mp.id, new FigureBrain(this, mp));         // (its walking grid is made with every door open)
    this.world.doors.forEach((d, i) => this.world.setDoor(i, d.open));
    this.doorAt = this.world.doors.map(() => 0);
    this.corners = null; this.cornerUsed = true;
    this.notes = []; this.noteSeq = 0;
    this.keySpot = null; this.switchSpots = []; this.brKey = { holder: null }; this.switchDown = {}; this.switchAt = []; this.boost = null;
    // the keys (owner's design): 2 for each player, each in a different room, a few on every floor. You carry one at
    // a time to the trapdoor; once every key is in, it opens, and everyone who drops through it gets out.
    const plan = this.world.def.cy, total = keysFor(this.humans().length);
    const keys = pickKeys(plan, total).map(({ room, spot }) => {
      const S = plan.rooms[room].spots[spot];
      return { room, spot, x: S.x, y: S.y, z: S.z, state: 0, holder: null };      // state 0 in its room, 1 carried, 2 in the trapdoor
    });
    this.cySt = { keys, total: keys.length, n: 0, open: false };
    this.phase = 'br';
    this.cyArrive = true;                      // (this start message only: everyone's screen plays the lift coming up)
    this.broadcast(this.startMsg());
    this.cyArrive = false;
    this.broadcastRoster();
    this.humans().forEach((p, i) => this.brSpawn(p, i));
  }

  // the Courtyard's state for a late joiner (and for the start): each key (its room, spot, where it is, who has it),
  // how many are in the trapdoor out of how many, whether it is open
  cyState() {
    const st = this.cySt;
    return { keys: st.keys.map(k => [k.room, k.spot, k.state, k.holder]), n: st.n, total: st.total, open: st.open ? 1 : 0 };
  }

  // a player takes a key (one at a time, within reach, still where it was found) or puts the one they carry in the trapdoor
  cyMsg(p, msg) {
    const st = this.cySt, plan = this.world.def.cy;
    if (msg.t === 'keyTake') {
      const k = st.keys[msg.i];
      if (!k || k.state !== 0 || st.keys.some(o => o.holder === p.id)) return;
      if (Math.hypot(p.x - k.x, p.z - k.z) > KEY_REACH || k.y - p.y < -0.3 || k.y - p.y > 2.3) return;
      k.state = 1; k.holder = p.id;
      this.broadcast({ t: 'keyTake', i: msg.i, id: p.id });
    } else if (msg.t === 'keyIn') {
      const i = st.keys.findIndex(o => o.holder === p.id), T = plan.trap;
      if (i < 0 || st.open || Math.hypot(p.x - (T.x0 + T.x1) / 2, p.z - (T.z0 + T.z1) / 2) > TRAP_REACH || Math.abs(p.y) > 0.6) return;
      const k = st.keys[i];
      k.state = 2; k.holder = null; st.n++;
      this.broadcast({ t: 'keyIn', i, id: p.id, n: st.n });
      const fig = this.bots.get('monster'); if (fig) fig.hearNoise(p.x, p.z, 16, 0);
      // every key in: the bolts go back and it swings up a moment later
      if (st.n >= st.total) this.later(TRAP_DELAY, () => { if (this.phase === 'br' && this.cy && this.cySt === st) this.cyOpen(); });
    }
  }

  cyOpen() {
    const st = this.cySt;
    if (st.open) return;
    st.open = true;
    setTrapOpen(this.world, true);
    this.broadcast({ t: 'trap', open: 1 });
    const T = this.world.def.cy.trap, fig = this.bots.get('monster');
    if (fig) fig.hearNoise((T.x0 + T.x1) / 2, (T.z0 + T.z1) / 2, 40, 0);      // (the bolts and the lid are loud)
  }

  // whoever carried a key is gone (caught, out or left): it is back where it was found
  cyDrop(p) {
    this.cySt.keys.forEach((k, i) => { if (k.holder === p.id) { k.state = 0; k.holder = null; this.broadcast({ t: 'keyBack', i }); } });
  }

  // the trapdoor open: anyone who drops through it is out
  cyTick() {
    const st = this.cySt, plan = this.world.def.cy;
    if (!st || !st.open) return;
    for (const p of this.humans()) {
      if (!p.alive || p.escaped || p.y > 0.5 || !onTrap(plan, p.x, p.z, -0.2)) continue;
      p.escaped = true; p.alive = false; p.escapeTime = Math.round(this.timer);
      this.cyDrop(p);
      this.broadcast({ t: 'escaped', id: p.id, name: p.name, time: p.escapeTime, trap: 1 });
      this.brCheck();
    }
  }

  // ---------- Green Hills (ghmap.js): after the Poolrooms, a huge open land of green hills under a noon sky ----------
  // (built in stages: so far the place itself and the door out — the houses' closets, the day and the night and what
  // comes down out of the sky at night come next)
  // carry: straight on from the Poolrooms, as one run; again: everyone died and it starts over (the clock keeps going)
  startGreenHills(carry = false, again = false) {
    if (!this.humans().length) return;
    for (const id of [...this.bots.keys()]) { this.bots.delete(id); this.players.delete(id); }
    const fresh = !this.br;
    this.br = true; this.gar = false; this.pool = false; this.cy = false; this.gh = true; this.dm = false; this.brDone = false;
    this.poolHost = null;
    this.settings.map = 'greenhills';
    this.variant = brLevel(this.settings.level);
    this.world = new World(resolveMap('greenhills', this.variant));
    this.round = (this.round || 0) + 1;
    if (!carry && !again) this.timer = 0;
    if (!again) this.levelStart(carry, 2);
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.humans()) { if (fresh) p.lobbyTeam = p.team; this.brPrepare(p); this.brGone = null; p.kills = 0; p.deaths = 0; p.ghLast = null; }
    this.world.doors.forEach((d, i) => this.world.setDoor(i, d.open));
    this.doorAt = this.world.doors.map(() => 0);
    this.corners = null; this.cornerUsed = true;
    this.notes = []; this.noteSeq = 0;
    this.keySpot = null; this.switchSpots = []; this.brKey = { holder: null }; this.switchDown = {}; this.switchAt = []; this.boost = null;
    this.ghSt = { exit: this.world.doors.findIndex(d => d.role === 'exit'), openAt: 0, shutAt: 0, hide: new Map(), empty: new Map() };
    // the golf carts (ghcart.js), each with a full tank, nobody in them
    this.ghSt.carts = this.world.def.gh.carts.map(c => ({ x: c.x, y: c.y, z: c.z, yaw: c.yaw, v: 0, fuel: CART.fuel, seats: [null, null], at: 0, dirty: false }));
    for (const p of this.humans()) p.cart = null;
    for (const p of this.humans()) { p.ghWait = null; p.ghBack = null; }
    this.ghHost = new GhHost(this);           // (it starts at noon on the first day)
    this.phase = 'br';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    this.humans().forEach((p, i) => this.brSpawn(p, i));
  }

  // ---- Green Hills: closets and locks (owner's design) ----
  // Every house has two closets (one downstairs, one upstairs). E at a free closet's door hides you in it: the host puts
  // you inside with the door shut (nobody walks into a closet: its doorway stays shut in the world), and nothing else can
  // open it while you are in there (nobody else; it — stage 3 — never). One player a closet. E again, and you step back out.
  // A house's front door can be locked from inside (R / the lock button) once it is shut: everyone outside is kept out;
  // only someone inside can unlock it (opening it from inside unlocks it too). A locked house nobody is in any more
  // unlocks itself after 3 s (someone who locked it and left the game can't keep everyone out for good).
  ghState() {
    const st = this.ghSt;
    return { hide: [...st.hide].map(([i, id]) => [i, id]), locks: this.world.doors.map((d, i) => (d.locked ? i : -1)).filter(i => i >= 0), carts: (st.carts || []).map(c => this.cartRow(c)) };
  }
  ghHouse(id) { return this.world.def.gh.houses.find(h => h.id === id) || null; }
  // is this player inside this house (on either floor, hidden in one of its closets included)?
  ghInside(p, id) {
    const h = this.ghHouse(id);
    return !!h && p.x > h.x0 && p.x < h.x1 && p.z > h.z0 && p.z < h.z1 && p.y > h.b - 0.25 && p.y < h.b + GH.wallTop;
  }
  ghDoor(p, i) {
    const d = this.world.doors[i];
    if (!d || p.hide != null || p.cart || d.role === 'closet') return;          // (closets: hide / unhide; in a golf cart: no doors)
    if (Math.hypot(d.cx - p.x, d.cz - p.z) > 2.4 || Math.abs((d.y || 0) - p.y) > 1.5) return;
    if (d.role === 'front' && d.locked) {
      // locked: from outside it won't budge; from inside, opening it draws the bolt back first
      if (!this.ghInside(p, d.house)) { this.send(p.id, { t: 'toast', text: 'Locked from inside' }); this.broadcast({ t: 'doorRattle', i }); return; }
      this.ghLock(i, false, p);
    }
    this.toggleDoor(i, !d.open, p);
  }
  ghLock(i, on, by) {
    const d = this.world.doors[i];
    if (!d || !!d.locked === on) return;
    d.locked = on;
    this.ghSt.empty.delete(i);
    this.broadcast({ t: 'lock', i, on: on ? 1 : 0, by: by ? by.id : null });
  }
  ghMsg(p, msg) {
    const st = this.ghSt;
    if (msg.t === 'cartIn' || msg.t === 'cartOut' || msg.t === 'cart') return this.cartMsg(p, msg);
    if (p.cart) return;                  // (in a golf cart: no closets, no locks)
    if (msg.t === 'unhide') {
      const i = p.hide, d = this.world.doors[i];
      if (i == null || !d) return;
      // out in front of the closet door, in the hall
      const h = this.ghHouse(d.house), x = h ? hx(h, 6, 5.25) : d.cx, z = h ? hz(h, 6, 5.25) : d.cz;
      st.hide.delete(i); p.hide = null;
      Object.assign(p, { x, y: d.y, z });
      this.broadcast({ t: 'unhide', id: p.id, i, x: r2(x), y: d.y, z: r2(z) });
      return;
    }
    if (p.hide != null || !Number.isInteger(msg.i)) return;
    const d = this.world.doors[msg.i];
    if (!d || Math.hypot(d.cx - p.x, d.cz - p.z) > (msg.t === 'hide' ? 1.8 : 2.4) || Math.abs((d.y || 0) - p.y) > 1.1) return;
    if (msg.t === 'hide') {
      if (d.role !== 'closet') return;
      if (st.hide.has(msg.i)) { this.send(p.id, { t: 'toast', text: 'Someone is already hiding in there' }); return; }
      st.hide.set(msg.i, p.id); p.hide = msg.i; p.light = false; p.use = false;
      Object.assign(p, { x: d.inside.x, y: d.y, z: d.inside.z });
      this.broadcast({ t: 'hide', id: p.id, i: msg.i });
    } else if (msg.t === 'lock') {
      // only from inside the house, with the door shut
      if (d.role !== 'front' || d.open || !this.ghInside(p, d.house)) return;
      this.ghLock(msg.i, !d.locked, p);
    }
  }
  // someone hiding is gone (caught, out, left, back at the start): their closet is free again
  ghRelease(p) {
    const st = this.ghSt;
    if (p.cart) this.cartLeave(p, false);
    if (p.hide == null) return;
    const i = p.hide;
    p.hide = null;
    if (st.hide.get(i) === p.id) { st.hide.delete(i); this.broadcast({ t: 'unhide', id: p.id, i, gone: 1 }); }
  }

  // ---- Green Hills: golf carts (ghcart.js; v5.4, owner's request) ----
  // E by one: the first one in drives, the next rides beside them. The driver's game drives it (ghcart.js cartStep) and
  // sends where it is ({t:'cart'}); the host keeps both riders on their seats, counts the fuel down while the
  // accelerator is down (2 minutes in a tank) and tells everyone. E again: out beside your seat.
  cartRow(c) { return [r2(c.x), r2(c.y), r2(c.z), r2(c.yaw), r2(c.v), Math.round(c.fuel * 10) / 10, c.seats[0], c.seats[1], c.wreck ? 1 : 0]; }
  cartSeats(i, out) {
    const c = this.ghSt.carts[i];
    this.broadcast({ t: 'cartSeat', i, s: [c.seats[0], c.seats[1]], f: Math.round(c.fuel * 10) / 10, ...(out ? { out } : {}) });
  }
  cartMsg(p, msg) {
    const carts = this.ghSt.carts || [];
    if (msg.t === 'cartIn') {
      const c = carts[msg.i];
      if (!c || p.cart || p.hide != null) return;
      if (c.wreck) { this.send(p.id, { t: 'toast', text: 'It is a burnt-out wreck' }); return; }
      if (Math.hypot(c.x - p.x, c.z - p.z) > CART.reach + 0.6 || Math.abs(c.y - p.y) > 1.6) return;
      const seat = c.seats[0] == null ? 0 : c.seats[1] == null ? 1 : -1;
      if (seat < 0) { this.send(p.id, { t: 'toast', text: 'The golf cart is full' }); return; }
      c.seats[seat] = p.id; p.cart = { i: msg.i, seat };
      // (owner's joke: a player called FDD has a 1 in 10 chance that the cart blows up as they try to drive it;
      // rolled as they take the wheel, it goes off the moment they put their foot down)
      p.cartJinx = seat === 0 && isCartJinx(p.name) && Math.random() < CART_BOOM.chance;
      if (seat === 0) { c.at = performance.now(); c.v = 0; }
      Object.assign(p, seatPos(c, seat));
      this.cartSeats(msg.i);
      return;
    }
    if (!p.cart) return;
    const i = p.cart.i, c = carts[i];
    if (msg.t === 'cartOut') { this.cartLeave(p, true); return; }
    // the driver's game: where the cart is now
    if (p.cart.seat !== 0 || ![msg.x, msg.y, msg.z, msg.yaw, msg.v].every(Number.isFinite)) return;
    const now = performance.now(), dt = Math.min(0.5, Math.max(0.01, (now - (c.at || now)) / 1000));
    c.at = now;
    // (no further than it could have gone; a jump too far is not taken)
    if (Math.hypot(msg.x - c.x, msg.z - c.z) > Math.max(1.5, (CART.road + 2) * dt * 1.6) || Math.abs(msg.y - c.y) > 3) return;
    c.x = msg.x; c.y = msg.y; c.z = msg.z; c.yaw = msg.yaw; c.v = Math.max(-CART.back - 1, Math.min(CART.road + 1, msg.v));
    if (msg.g && c.fuel > 0) c.fuel = Math.max(0, c.fuel - dt);
    if (msg.g && p.cartJinx) { this.cartBoom(i); return; }
    c.dirty = true;
    for (let s = 0; s < 2; s++) { const q = c.seats[s] && this.players.get(c.seats[s]); if (q) Object.assign(q, seatPos(c, s)); }
  }
  // the cart blows up (FDD at the wheel, 1 in 10): a burnt-out wreck for good; the driver is killed by the blast
  // (by day back on their feet beside it a few seconds later; in the dark, in the morning as usual), whoever sat
  // beside them is thrown clear, unhurt
  cartBoom(i) {
    const c = this.ghSt.carts[i];
    if (!c || c.wreck) return;
    c.wreck = true; c.v = 0; c.dirty = true;
    this.broadcast({ t: 'cartBoom', i, x: r2(c.x), y: r2(c.y), z: r2(c.z) });
    const [d, q] = c.seats.map(id => (id ? this.players.get(id) : null));
    if (q) this.cartLeave(q, true);
    if (d) { d.cartJinx = false; d.cartBoomed = i; this.kill(d, null, 'cartboom', false, [r2(c.x), r2(c.y + 0.2), r2(c.z)], 'chest'); }
  }
  // out of the cart: E (beside your seat), or caught / gone / back at the start (just the seat freed)
  cartLeave(p, step) {
    if (!p.cart || !this.ghSt || !this.ghSt.carts) { p.cart = null; return; }
    const i = p.cart.i, c = this.ghSt.carts[i], seat = p.cart.seat;
    p.cart = null;
    if (!c || c.seats[seat] !== p.id) return;
    c.seats[seat] = null;
    if (seat === 0) { c.v = 0; c.dirty = true; }
    let out = null;
    if (step) {
      const at = exitSpot(this.world, c, seat) || seatPos(c, seat);
      Object.assign(p, { x: at.x, y: at.y, z: at.z });
      out = { id: p.id, x: r2(at.x), y: r2(at.y), z: r2(at.z) };
    }
    this.cartSeats(i, out);
  }

  // ---- Green Hills: the night (ghhost.js) ----
  // one of them caught someone
  ghCatch(m, q) {
    this.kill(q, null, 'ghmon', false, [r2(m.x), r2(m.y + 1.5), r2(m.z)], 'chest', { yaw: r2(m.yaw) });
  }
  // a friend joins (or comes back): by day straight in, next to someone; in the dark, when the sun is back (no lives
  // here: leaving and coming back costs nothing but the time)
  ghJoin(p) {
    p.ghWait = null; p.ghBack = null;
    if (this.ghHost && this.ghHost.dark()) {
      p.respawning = true; p.ghWait = 'late';
      this.later(0.5, () => this.send(p.id, { t: 'toast', text: 'It is night out there. You come in when the sun is back.' }));
      return;
    }
    this.later(0.3, () => { if (!this.players.has(p.id) || p.alive) return; const at = this.ghMateSpot(p); if (at) this.ghRespawn(p, at); else this.brSpawn(p); });
  }
  // next to a teammate (just behind them, or in the hall by the closet they hide in); null if nobody is left
  ghMateSpot(p) {
    const live = this.humans().filter(q => q !== p && q.alive && !q.escaped);
    const mate = live.find(q => q.hide == null) || live[0];
    if (!mate) return null;
    if (mate.hide != null) { const d = this.world.doors[mate.hide], h = this.ghHouse(d.house); return { x: hx(h, 6, 5.25), y: d.y, z: hz(h, 6, 5.25), yaw: mate.yaw }; }
    const bx = mate.x + Math.sin(mate.yaw) * 1.5, bz = mate.z + Math.cos(mate.yaw) * 1.5;
    if (!this.world.blocked(bx, bz, 0.36, mate.y)) return { x: bx, y: this.world.groundAt(bx, bz, 0.36, mate.y + 0.3), z: bz, yaw: mate.yaw };
    return { x: mate.x, y: mate.y, z: mate.z, yaw: mate.yaw };
  }
  ghRespawn(p, at) {
    if (!this.players.has(p.id) || this.phase !== 'br') return;
    this.ghRelease(p);
    Object.assign(p, { x: at.x, y: at.y, z: at.z, yaw: at.yaw || 0, pitch: 0, hp: 100, alive: true, escaped: false, respawning: false, moved: 0, ghLast: null, spawnedAt: performance.now() / 1000 });
    this.send(p.id, { t: 'spawn', x: r2(at.x), y: at.y, z: r2(at.z), yaw: r2(at.yaw || 0), rd: this.round });
  }

  // the door on the farthest hilltop: open it (E) and step through it from the front, and you are out (each on your own);
  // it shuts behind you, and by itself when nobody has been near it for a while
  ghTick(dt = 0.05) {
    const st = this.ghSt, ex = this.world.exit, now = performance.now();
    if (!st || !ex) return;
    if (this.ghHost) this.ghHost.tick(dt);      // (the day and the night, and what comes at night: ghhost.js)
    if (this.phase !== 'br' || !this.gh) return;
    // the golf carts that moved: where they are now and how much fuel is left (to everyone)
    const moved = (st.carts || []).map((c, i) => (c.dirty ? [i, ...this.cartRow(c)] : null)).filter(Boolean);
    if (moved.length) { for (const c of st.carts) c.dirty = false; this.broadcast({ t: 'carts', c: moved }); }
    const d = this.world.doors[st.exit];
    for (const p of this.humans()) {
      // (where they were last time: going through means their path crossed the doorway itself, front to back)
      const last = p.ghLast;
      p.ghLast = p.alive && !p.escaped ? { x: p.x, z: p.z } : null;
      if (!p.alive || p.escaped || !last || Math.abs(p.y - ex.y) > 1.2) continue;
      const front = (p.x - ex.x) * ex.nx + (p.z - ex.z) * ex.nz, f0 = (last.x - ex.x) * ex.nx + (last.z - ex.z) * ex.nz;
      if (!(f0 > 0 && front <= 0)) continue;
      const k = f0 / (f0 - front), sx = last.x + (p.x - last.x) * k, sz = last.z + (p.z - last.z) * k;
      const side = Math.abs((sx - ex.x) * -ex.nz + (sz - ex.z) * ex.nx);
      if (d && d.open && side < 0.55 && f0 < 2.5) {
        p.escaped = true; p.alive = false; p.escapeTime = Math.round(this.timer);
        this.broadcast({ t: 'escaped', id: p.id, name: p.name, time: p.escapeTime, door: 1 });
        st.shutAt = now + 900;
        this.brCheck();
      }
    }
    // a locked house that nobody is in any more unlocks itself after 3 s
    this.world.doors.forEach((o, i) => {
      if (!o.locked) return;
      const anyone = this.humans().some(p => p.alive && !p.escaped && this.ghInside(p, o.house));
      if (anyone) { st.empty.delete(i); return; }
      if (!st.empty.has(i)) st.empty.set(i, now);
      else if (now - st.empty.get(i) > 3000) this.ghLock(i, false, null);
    });
    if (d && d.open) {
      const near = this.humans().some(p => p.alive && !p.escaped && Math.hypot(p.x - ex.x, p.z - ex.z) < 4);
      if (near && !st.shutAt) st.openAt = now;
      if ((st.shutAt && now > st.shutAt) || (!near && now - (st.openAt || now) > 6000)) { this.doorAt[st.exit] = 0; this.toggleDoor(st.exit, false, null); st.shutAt = 0; }
    } else { st.openAt = now; st.shutAt = 0; }
  }

  // ---------- the Minigames (mgmap.js: the arena; mghost.js: the rules, the floaties, the bots) ----------
  // A party run (5 rounds of random games) or one game for 1–5 rounds. Online 2–6 players; in Practice bots fill in.
  // vb: the Volleyball mode instead (one of its maps, a match of sets: the same engine, mghost.js, with only Volleyball)
  // ---------- Deathrun (drhost.js) ----------
  // cfg (Practice only): { level, bots, rounds, learn, map }. Online: 2–6 players, settings.drRounds rounds.
  startDeathrun(cfg = null) {
    const n = this.humans().length, D = RULES.dr;
    if (!cfg && (n < D.minPlayers || n > D.maxPlayers || !this.settings.drOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.drOk ? 'Deathrun is still being tested.' : n < D.minPlayers ? 'Deathrun needs at least 2 players online. Alone, play it from Practice against the bot Killer.' : `Deathrun takes ${D.maxPlayers} players at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.dr = true;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0, drReady: false });
    }
    this.drHost = new DeathrunHost(this, cfg ? { ...cfg, practice: true } : { rounds: this.settings.drRounds, practice: false });
    this.phase = 'dr';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
  }
  drEnd() {
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.alive = false; }
    this.dr = false; this.drHost = null;
  }
  // the last round is over: everyone's points, best first (also those who left)
  drOver(standings, rounds) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'dr', standings, rounds });
  }

  // ---------- Blend In (hdhost.js) ----------
  // cfg (Practice only): { mode, map, rounds, bots, level }. Online: 2–8 players, settings.hdRounds / hdMode / hdMap.
  startHide(cfg = null) {
    const n = this.humans().length, R = RULES.hd;
    if (!cfg && (n < R.minPlayers || n > R.maxPlayers || !this.settings.hdOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.hdOk ? 'Blend In is not available in this room.' : n < R.minPlayers ? 'Blend In needs at least 2 players online. Alone, play it from Practice against bots.' : `Blend In takes ${R.maxPlayers} players at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.hd = true;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0, hdReady: false });
    }
    this.hdHost = new HideHost(this, cfg ? { ...cfg, practice: true } : { rounds: this.settings.hdRounds, mode: this.settings.hdMode, map: this.settings.hdMap, practice: false });
    this.phase = 'hd';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    for (const p of this.humans()) this.hdHost.sendMe(p);
  }
  hdEnd() {
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.alive = false; }
    this.hd = false; this.hdHost = null;
  }
  // the last round is over: everyone's points, best first (also those who left)
  hdOver(standings, rounds) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'hd', standings, rounds, hdMode: this.hdHost ? this.hdHost.mode : this.settings.hdMode, online: !this.practice && !this.botCfg ? 1 : 0 });
  }

  // ---------- Board Games (bghost.js) ----------
  // cfg (Practice only): { game, level, bots, clock, move, turn }. Online: 2–6 in the room, the first ones in join order sit down.
  startBoardGames(cfg = null) {
    const n = this.humans().length, R = RULES.bg;
    if (!cfg && (n < R.minPlayers || n > R.maxPlayers || !this.settings.bgOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.bgOk ? 'Board Games are not available in this room.' : n < R.minPlayers ? 'Board Games need at least 2 players online. Alone, play from Practice against bots.' : `Board Games take ${R.maxPlayers} people at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.bg = true;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0 });
    }
    const S = this.settings;
    if (cfg && BG_GAMES[cfg.game]) S.bgGame = cfg.game;
    this.bgHost = new BoardHost(this, cfg
      ? { game: S.bgGame, practice: true, level: cfg.level, bots: cfg.bots, clock: cfg.clock | 0, move: cfg.move | 0, turn: cfg.turn | 0, color: 'host', rng: cfg.rng }
      : { game: S.bgGame, practice: false, clock: S.bgClock, move: S.bgMove, turn: S.bgTurn, color: S.bgColor });
    this.phase = 'bg';
    // (each player gets their own view: Battleship's fleets are secret)
    for (const p of this.humans()) this.send(p.id, this.startMsg(p.id));
    this.broadcastRoster();
  }
  bgEnd() {
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.alive = false; }
    this.bg = false; this.bgHost = null;
  }
  bgOver(res) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'bg', ...res });
  }

  // ---------- Estates (eshost.js; the rules: estatesrules.js) ----------
  // cfg (Practice only): { level, bots, time, short, park, turn, seed }. Online: 2–6 players, everyone in the room plays.
  startEstates(cfg = null) {
    const n = this.humans().length, E = RULES.es;
    if (!cfg && (n < E.minPlayers || n > E.maxPlayers || !this.settings.esOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.esOk ? 'Estates is not available in this room.' : n < E.minPlayers ? 'Estates needs at least 2 players online. Alone, play it from Practice against bots.' : `Estates takes ${E.maxPlayers} players at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.es = true;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0 });
    }
    const S = this.settings;
    this.esHost = new EstatesHost(this, cfg
      ? { practice: true, level: cfg.level, bots: cfg.bots, time: cfg.time | 0, short: !!cfg.short, park: !!cfg.park, turn: cfg.turn | 0, seed: cfg.seed, rng: cfg.rng, fast: !!cfg.fast }
      : { practice: false, time: S.esTime, short: S.esShort, park: S.esPark, turn: S.esTurn });
    this.phase = 'es';
    for (const p of this.humans()) this.send(p.id, this.startMsg(p.id));
    this.broadcastRoster();
  }
  esEnd() {
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.alive = false; }
    this.es = false; this.esHost = null;
  }
  esOver(res) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'es', ...res });
  }

  // ---------- Hexlands (hxhost.js; the rules: hxrules.js) ----------
  // cfg (Practice only): { level, bots, turn, seed }. Online: 2–6 players, everyone in the room plays (5–6: the big island).
  startHexlands(cfg = null) {
    const n = this.humans().length, E = RULES.hx;
    if (!cfg && (n < E.minPlayers || n > E.maxPlayers || !this.settings.hxOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.hxOk ? 'Hexlands is not available in this room.' : n < E.minPlayers ? 'Hexlands needs at least 2 players online. Alone, play it from Practice against bots.' : `Hexlands takes ${E.maxPlayers} players at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.hx = true;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0 });
    }
    this.hxHost = new HexlandsHost(this, cfg
      ? { practice: true, level: cfg.level, bots: cfg.bots, turn: cfg.turn | 0, seed: cfg.seed, rng: cfg.rng, fast: !!cfg.fast }
      : { practice: false, turn: this.settings.hxTurn });
    this.phase = 'hx';
    for (const p of this.humans()) this.send(p.id, this.startMsg(p.id));
    this.broadcastRoster();
  }
  hxEnd() {
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.alive = false; }
    this.hx = false; this.hxHost = null;
  }
  hxOver(res) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'hx', ...res });
  }

  // ---------- Kingdoms (kdhost.js; public since v8.1) ----------
  // cfg (Practice only): { map, sandbox, bots, level }. Online: 2–8 players, the map with the most votes (kdVote in the lobby).
  startKingdoms(cfg = null) {
    const n = this.humans().length, R = RULES.kd;
    if (!cfg && (n < R.minPlayers || n > R.maxPlayers || !this.settings.kdOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.kdOk ? 'Kingdoms is not available in this room. Ask the host to update the game page and try again.' : n < R.minPlayers ? 'Kingdoms needs at least 2 players online. Alone, build from Practice.' : `Kingdoms takes ${R.maxPlayers} players at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.fpv) this.fpvEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.kd = true;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0 });
    }
    const map = cfg ? cfg.map : this.voteMap();
    this.kdHost = new KingdomHost(this, { map, practice: !!cfg, sandbox: !!(cfg && cfg.sandbox !== false), setupTime: cfg && cfg.setupTime, turn: Math.floor(Math.random() * 8), bots: cfg ? cfg.bots | 0 : 0, level: cfg && cfg.level });
    this.phase = 'kd';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
  }
  // the Kingdoms map with the most votes (a tie: one of them at random)
  voteMap() { return tallyVotes(this.humans().map(p => p.kdVote).filter(Boolean)); }
  kdEnd() {
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.alive = false; }
    this.kd = false; this.kdHost = null;
  }
  kdOver(res) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'kd', ...res });
  }

  // ---------- FPV drones (dronehost.js) ----------
  startDrones() {
    const n = this.humans().length, cd = this.settings.mode === 'cd', F = cd ? RULES.cd : RULES.fpv, laser = this.settings.mode === 'lz';
    if (!this.botCfg && (n < (laser ? RULES.lz.minPlayers : F.minPlayers) || n > F.maxPlayers || !this.settings.fpvOk)) {
      this.send(this.ownerId, { t: 'toast', text: !this.settings.fpvOk ? 'FPV drones are not available in this room. Ask the host to update the game page and try again.' : laser && n < RULES.lz.minPlayers ? 'Laser drones need at least 2 pilots online. Alone, play it from Practice against bots.' : cd && n < F.minPlayers ? 'Carts vs Drones needs at least 2 players online. Alone, play it from Practice against bots.' : `${cd ? 'Carts vs Drones' : 'FPV drones'} take${cd ? 's' : ''} ${F.maxPlayers} players at most.` });
      return;
    }
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    if (!isDroneMapId(this.settings.fpvMap) || droneKind(this.settings.fpvMap) === 'laser' || droneKind(this.settings.fpvMap) === 'cart') this.settings.fpvMap = 'meadow';
    this.dm = false; this.fpv = true; this.lz = laser; this.cd = cd; this.fpvMap = laser ? LASER_MAP : cd ? CD_MAP : this.settings.fpvMap;
    this.world = null; this.variant = null;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (this.phase === 'lobby') p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: true, kills: 0, deaths: 0, hs: 0, dmg: 0, q: null });
    }
    // (Laser drones: rounds on the Laser Arena, with bots in Practice: laserhost.js)
    // (Carts vs Drones: two teams on Ridgeway, bot teams in Practice: cdhost.js)
    this.droneHost = laser ? new LaserHost(this, { rounds: this.settings.lzRounds, bots: this.botCfg ? Math.max(1, Math.min(5, this.botCfg.bots ?? 3)) : 0, level: this.settings.level })
      : cd ? new CartHost(this, { half: this.settings.cdHalf, size: this.botCfg ? this.botCfg.size : 0, side: this.botCfg ? this.botCfg.side : 'carts', level: this.settings.level })
        : new DroneHost(this, { map: this.fpvMap, laps: this.settings.fpvLaps });
    this.phase = 'fpv';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
  }
  fpvEnd() {
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.q = null; p.alive = false; }
    this.fpv = false; this.lz = false; this.cd = false; this.droneHost = null;
  }
  // Carts vs Drones: the match is over (res: standings, score, winner 'A' | 'B' | null, rounds), or the leader ended it.
  // online = a real match (no Practice, no bots): only those pay out and count in the account's stats
  cdOver(res) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'fpv', cd: 1, map: this.fpvMap, ...res, online: !this.practice && !this.botCfg });
  }
  // Laser drones: the match is over (standings: rounds won, kills, best first), or the leader ended it
  lzOver(standings, rounds) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'fpv', lz: 1, map: this.fpvMap, standings, rounds, of: this.droneHost ? this.droneHost.rounds : 0 });
  }
  // the race is over (results: everyone's place, time, best lap), or the leader ended free flight (results null)
  fpvOver(results) {
    this.phase = 'over';
    this.broadcast({ t: 'over', mode: 'fpv', map: this.fpvMap, race: !!results, results: results || [], laps: this.droneHost ? this.droneHost.laps : 0 });
  }

  startMinigames(vb = false) {
    const n = this.humans().length, total = [...this.players.values()].filter(p => !p.dummy).length, M = RULES.mg;
    const what = vb ? 'Volleyball' : 'The Minigames';
    if (!this.botCfg && (n < M.minPlayers || n > M.maxPlayers)) {
      this.send(this.ownerId, { t: 'toast', text: n < M.minPlayers ? `${what} need${vb ? 's' : ''} at least 2 players online. Alone, play ${vb ? 'it' : 'them'} from Practice with bots.` : `${what} take${vb ? 's' : ''} ${M.maxPlayers} players at most.` });
      return;
    }
    if (total < 2) return;
    if (this.br) this.brEnd();
    for (const [id, b] of [...this.bots]) if (!(b instanceof MiniBot)) { this.bots.delete(id); this.players.delete(id); }
    this.dm = false; this.mg = true; this.vbMatch = vb;
    if (vb) { if (!isVbMap(this.settings.map)) this.settings.map = mapsFor('vb')[0]; } else this.settings.map = 'arena';
    this.variant = null;
    this.world = new World(resolveMap(this.settings.map));
    this.round = 1;
    this.timer = 0;
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      if (!p.bot) p.lobbyTeam = p.team;
      Object.assign(p, { team: 'ffa', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false, money: 0, alive: false, kills: 0, deaths: 0, hs: 0, dmg: 0, mgLate: false, mgOut: false, mgReady: false });
    }
    this.mgHost = vb ? new MiniHost(this, { vb: true, rounds: this.settings.vbSets || 3 })
      : new MiniHost(this, { run: this.settings.mgRun, game: this.settings.mgGame, rounds: this.settings.mgRounds, teams: this.settings.mgTeams });
    this.phase = 'mg';
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    this.mgHost.startRound();
  }

  // a bot for the Minigames (Practice only). sub: only for this round (Pool Ball with an odd number of players)
  addMiniBot(sub = false) {
    const used = new Set([...this.players.values()].map(p => p.botName));
    const name = BOT_NAMES.map(n => `BOT ${n}`).find(n => !used.has(n)) || `BOT ${this.players.size}`;
    let k = 1;
    while (this.players.has(`bot${k}`)) k++;
    const id = `bot${k}`;
    const p = {
      id, name, botName: name, team: 'ffa', x: 0, y: 0, z: 0, yaw: 0, pitch: 0, w: 'none', hp: 100, alive: false,
      kills: 0, deaths: 0, lastShot: 0, use: false, moved: 0, dummy: false, bot: true, ping: 0, squad: 0, money: 0,
      inv: { primary: null, secondary: null }, armor: 0, helmet: false, kit: false, hs: 0, dmg: 0, ammo: {}, mgSub: sub,
    };
    this.players.set(id, p);
    this.bots.set(id, new MiniBot(this, p, this.settings.level));
    return p;
  }
  removeMiniSubs() {
    for (const p of [...this.players.values()]) if (p.mgSub) { this.bots.delete(p.id); this.players.delete(p.id); if (this.mgHost) this.mgHost.table.delete(p.id); }
  }

  mgEnd() {
    for (const [id, p] of [...this.players]) if (p.bot) { this.bots.delete(id); this.players.delete(id); }
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.w = STARTER_PISTOL[p.team]; p.inv = { primary: null, secondary: STARTER_PISTOL[p.team] }; p.mgLate = false; p.mgOut = false; }
    this.mg = false; this.mgHost = null; this.vbMatch = false;
  }

  // a new level of the Backrooms begins: carried on from the one before (its time goes in the run), or a run starts
  levelStart(carry, prev) {
    if (carry && this.run) this.run.push({ level: prev, time: Math.round((this.levelEnd ?? this.timer) - (this.levelAt || 0)) });
    else this.run = [];
    this.levelAt = this.timer; this.levelEnd = null;
  }

  // the thing in the garage forced a side room's door: it is open (and can't be shut again for a moment)
  forceDoor(i, m) {
    const d = this.world.doors[i];
    if (!d || d.open) return;
    this.world.setDoor(i, true);
    this.doorAt[i] = performance.now() + 2500;
    const s = Math.sign((m.x - d.cx) * d.nx + (m.z - d.cz) * d.nz) || 1;
    this.broadcast({ t: 'door', i, open: true, forced: true, swing: -s, by: m.id });
  }

  // Level 1's state for a late joiner (and for the start): the fuses (room, spot, where it is, who has it), the power,
  // how far the shutter is wound
  garState() {
    const st = this.garSt;
    return { power: st.power, crank: r2(st.crank), n: st.inBox, fuses: st.fuses.map(f => [f.room, f.spot, f.state, f.holder]) };
  }

  // Level 1's messages from a player: take a fuse / put it in the box / the crank's ring (open, shut, a press)
  garMsg(p, msg) {
    const st = this.garSt, plan = this.world.def.gar, now = performance.now();
    if (msg.t === 'fuseTake') {
      // one fuse at a time, within reach, still in its room
      const f = st.fuses[msg.i];
      if (!f || f.state !== 0 || st.fuses.some(o => o.holder === p.id)) return;
      if (Math.hypot(p.x - f.x, p.z - f.z) > 2.0 || f.y - p.y < -0.3 || f.y - p.y > 2.3) return;
      f.state = 1; f.holder = p.id;
      this.broadcast({ t: 'fuseTake', i: msg.i, id: p.id });
    } else if (msg.t === 'fuseIn') {
      const F = plan.fuse, i = st.fuses.findIndex(o => o.holder === p.id);
      if (i < 0 || st.inBox >= FUSES || Math.hypot(p.x - F.x, p.z - (F.z + 0.7)) > 2.4 || Math.abs(p.y - F.y) > 1.5) return;
      const f = st.fuses[i];
      f.state = 2; f.holder = null; f.slot = st.inBox++;
      this.broadcast({ t: 'fuseIn', i, id: p.id, n: st.inBox });
      const m = this.bots.get('monster'); if (m) m.hearNoise(F.x, F.z, 14, F.y);
      if (st.inBox >= FUSES) this.garPower(p);
    } else if (msg.t === 'crankOn') {
      const sh = this.world.doors.find(d => d.lock === 'shutter');
      if (!sh || sh.open || !this.nearCrank(p)) return;
      if (!st.power) {
        // (the brake: as before, a toast)
        if (p.brakeAt == null || now - p.brakeAt > 2500) { p.brakeAt = now; this.send(p.id, { t: 'toast', text: "The crank won't turn: its brake needs the power" }); }
        return;
      }
      if (st.rings.has(p.id)) return;
      // the ring: the mark goes round once every `lap` seconds; the good arc starts at `zone` (a share of the ring).
      // Alone, the arc is wider and a mistake slips less (crankRule).
      const R = crankRule(garLevel(this.variant), this.brSolo());
      const zone = 0.25 + Math.random() * (0.7 - R.zone);
      st.rings.set(p.id, { t0: now, zone, w: R.zone, lap: R.lap, turns: R.turns, scored: new Set(), checked: 0, lastPress: 0 });
      this.send(p.id, { t: 'crankRing', zone: r2(zone * 1000) / 1000, w: R.zone, lap: R.lap, turns: R.turns });
    } else if (msg.t === 'crankOff') {
      if (st.rings.delete(p.id)) this.send(p.id, { t: 'crankRing', off: 1 });
    } else if (msg.t === 'crankTap') this.crankPress(p, now - Math.max(0, Math.min(120, Number(msg.ago) || 0)));      // (ago: how long the key / tap waited for a busy frame on their screen, at most 0.12 s)
  }

  nearCrank(p) { const c = this.world.def.gar.crank; return Math.hypot(p.x - c.x, p.z - (c.z + 0.6)) < 2.4 && Math.abs(p.y - c.y) < 1.5; }

  // one press at the crank, checked against the host's own clock for that player's ring (allowing for their ping):
  // in the good arc = one turn (once per trip round the ring); anywhere else, or a second press in the same trip,
  // is a mistake. Presses closer together than 0.15 s don't count at all (no machine-gunning the button).
  crankPress(p, now) {
    const st = this.garSt, ring = st.rings.get(p.id);
    if (!ring) return;
    if (now - ring.lastPress < 150) return;
    ring.lastPress = now;
    if (now < ring.t0) return;
    const rtt = p.id === this.localId ? 0 : Math.min(400, p.ping || 0);
    const phase = (now - rtt - ring.t0) / 1000 / ring.lap, k = Math.floor(phase), f = phase - k;
    const tol = (0.05 + rtt / 4000) / ring.lap;           // a little slack for the network
    const inZone = f >= ring.zone - tol && f <= ring.zone + ring.w + tol;
    if (inZone && !ring.scored.has(k)) {
      ring.scored.add(k);
      this.crankMove(p, 1 / ring.turns);
      this.send(p.id, { t: 'crankTap', ok: 1 });
    } else {
      this.send(p.id, { t: 'crankTap', ok: 0 });
      this.crankSlip(p, ring, false);
    }
  }

  // a mistake: the shutter slips back (one good turn's worth for a bad press, half for a missed turn; gentler alone),
  // with a loud clank that it hears from 35 m for 2 s
  crankSlip(p, ring, miss) {
    const st = this.garSt, R = crankRule(garLevel(this.variant), this.brSolo());
    this.crankMove(p, -(miss ? 0.5 : 1) * R.slip / ring.turns, true);
    this.broadcast({ t: 'crankSlip', id: p.id, p: r2(st.crank), miss: miss ? 1 : 0 });
    st.loudUntil = performance.now() + 2000; st.loudAt = 0;
  }

  crankMove(p, by, slip = false) {
    const st = this.garSt;
    if (st.crank >= 1) return;
    st.crank = Math.max(0, Math.min(1, st.crank + by));
    if (st.crank > 0.9999) st.crank = 1;
    if (!slip) this.broadcast({ t: 'crank', p: r2(st.crank), by: p.id });
    if (st.crank >= 1) {
      const si = this.world.doors.findIndex(d => d.lock === 'shutter');
      this.world.setDoor(si, true);
      this.broadcast({ t: 'door', i: si, open: true, swing: 1, by: p.id });
      this.broadcast({ t: 'toast', text: 'The shutter is up: the lift is behind it' });
      for (const id of st.rings.keys()) this.send(id, { t: 'crankRing', off: 1 });
      st.rings.clear();
    }
  }

  // all four fuses are in: the power comes on (the white tubes, the crank's brake, the lift)
  garPower(p) {
    const st = this.garSt, F = this.world.def.gar.fuse;
    if (st.power) return;
    st.power = true;
    this.broadcast({ t: 'power', id: p.id, name: p.name });
    const m = this.bots.get('monster'); if (m) m.hearNoise(F.x, F.z, 20, F.y);      // the breaker going over is loud
  }

  // whoever had a fuse is gone (taken, out or left): it is back where it was found
  garDrop(p) {
    const st = this.garSt;
    st.fuses.forEach((f, i) => { if (f.holder === p.id) { f.state = 0; f.holder = null; this.broadcast({ t: 'fuseBack', i }); } });
    if (st.rings.delete(p.id)) this.send(p.id, { t: 'crankRing', off: 1 });
  }

  garTick() {
    const plan = this.world.def.gar, st = this.garSt, now = performance.now();
    st.at = now;
    const si = this.world.doors.findIndex(d => d.lock === 'shutter'), shutter = this.world.doors[si];
    // step 2: the crank's rings. Each one stays open while its player is at the crank; a trip of the mark past the
    // good arc with no press is a (small) mistake. Anyone cranking is heard, once a second.
    if (shutter && !shutter.open) {
      const c = plan.crank, m = this.bots.get('monster');
      for (const [id, ring] of st.rings) {
        const p = this.players.get(id);
        if (!p || !p.alive || p.escaped || !st.power || !this.nearCrank(p)) { st.rings.delete(id); if (p) this.send(id, { t: 'crankRing', off: 1 }); continue; }
        const rtt = id === this.localId ? 0 : Math.min(400, p.ping || 0), tol = 0.05 + rtt / 4000;
        // (the first trip is free: it is how you find the beat)
        for (;;) {
          const k = Math.max(1, ring.checked), end = ring.t0 + ((k + ring.zone + ring.w) * ring.lap + tol + 0.12) * 1000 + rtt;      // (+0.12 s: a press held back by a busy frame may still be on its way)
          if (now < end) break;
          ring.checked = k + 1;
          if (!ring.scored.has(k)) this.crankSlip(p, ring, true);
          if (!st.rings.has(id)) break;
        }
      }
      if (st.rings.size && m) {
        if (now - st.heardAt > 1000) { st.heardAt = now; m.hearNoise(c.x, c.z + 1, 26, c.y); }
        if (now < st.loudUntil && now - st.loudAt > 500) { st.loudAt = now; m.hearNoise(c.x, c.z + 1, 35, c.y, true); }
      }
    }
    // step 3: the goods lift. With the power on and the shutter up, getting in is getting out.
    if (st.power && shutter && shutter.open) {
      const L = plan.lift;
      for (const p of this.humans()) {
        if (!p.alive || p.escaped || Math.abs(p.y - L.y) > 0.6) continue;
        if (p.x > L.x0 && p.x < L.x1 && p.z > L.z0 && p.z < L.z1 - 0.4) {
          p.escaped = true; p.alive = false; p.escapeTime = Math.round(this.timer);
          this.garDrop(p);
          this.broadcast({ t: 'escaped', id: p.id, name: p.name, time: p.escapeTime, lift: 1 });
          this.brCheck();
        }
      }
    }
  }

  humans() { return [...this.players.values()].filter(p => !p.dummy && !p.bot); }

  // no guns, no money: just you and your torch-less hands
  brPrepare(p) {
    Object.assign(p, {
      team: 'atk', w: 'none', inv: { primary: null, secondary: null }, ammo: {}, armor: 0, helmet: false, kit: false,
      money: 0, alive: false, escaped: false, escapeTime: null, brDeath: null, use: false, lives: BR_LIVES, respawning: false, hide: null,
    });
  }

  // someone who left a running Backrooms game comes back (owner's rule): leaving costs one life, nothing more.
  // Alive when they left: one life less, then back in the start room if they have any left. Caught and waiting to come
  // back when they left (that life is already gone): back in the start room. Out of lives, or already out: they watch.
  // The Poolrooms have no lives: whoever was in there when they left comes back in at the start.
  brRejoin(p, rec) {
    const say = (text) => this.later(0.5, () => this.send(p.id, { t: 'toast', text }));
    const back = () => { p.respawning = true; this.later(0.3, () => { p.respawning = false; this.brSpawn(p); }); };
    if (rec.escaped) { say('You already got out.'); return; }
    if (this.gh) return;            // (Green Hills: ghJoin has it in hand)
    if (this.pool) {
      if (rec.alive || rec.respawning) { p.brDeath = null; back(); say('Back in the Poolrooms.'); }
      else say('You left this game, so you watch until it starts again.');
      return;
    }
    if (rec.alive) p.lives = Math.max(0, (rec.lives ?? BR_LIVES) - 1);
    if ((rec.alive || rec.respawning) && p.lives > 0) {
      p.brDeath = null;
      back();
      say(rec.alive ? `You left the game, so you lost a life. Lives left: ${p.lives}` : `Back in the start room. Lives left: ${p.lives}`);
    } else {
      say('No lives left: you watch the others.');
      this.later(0.4, () => this.brCheck());
    }
  }

  brSpawn(p, i = Math.floor(Math.random() * this.world.spawns.atk.length)) {
    if (!this.players.has(p.id) || this.phase !== 'br') return;
    const s = this.world.spawns.atk[i % this.world.spawns.atk.length];
    const y = this.gar ? this.world.def.gar.start.y : this.pool ? POOL.G : this.gh ? s.y : 0;
    if (this.gh && this.ghSt) this.ghRelease(p);
    Object.assign(p, { x: s.x, y, z: s.z, yaw: s.yaw, pitch: 0, hp: 100, alive: true, escaped: false, moved: 0, spawnedAt: performance.now() / 1000 });
    this.send(p.id, { t: 'spawn', x: r2(s.x), y, z: r2(s.z), yaw: r2(s.yaw), rd: this.round });
  }

  brTick(dt = 0.05) {
    if (this.gar) return this.garTick();
    if (this.pool) return this.poolTick();
    if (this.cy) return this.cyTick();
    if (this.gh) return this.ghTick(dt);
    const door = this.world.exit, now = performance.now();
    this.boostTick(now);
    // where everyone has been in the last second or so (for the corner snatch)
    for (const p of this.humans()) {
      if (!p.alive || p.escaped) continue;
      const tr = p.trail || (p.trail = []);
      tr.push({ x: p.x, z: p.z, t: now });
      while (tr.length > 30) tr.shift();
    }
    if (!this.cornerUsed && this.timer > 45 && now >= (this.cornerCheckAt || 0)) { this.cornerCheckAt = now + 200; this.cornerSnatch(now); }
    // the pit hall has no door: its task is done once someone is across it, in section D (the task list ticks it off,
    // and the monster's home moves on)
    if (!this.brCrossed && this.humans().some(p => p.alive && !p.escaped && brSection(this.world.def.br, p.x, p.z) >= 3)) {
      this.brCrossed = true;
      this.broadcast({ t: 'crossed' });
    }
    const holes = (this.world.def.br && this.world.def.br.holes) || [];
    for (const p of this.humans()) {
      if (!p.alive || p.escaped) continue;
      // walked under a hole in the ceiling: something up there takes you
      // (it reaches 0.63 m out from the middle of the hole: half as far again as the tile's own edge + 12 cm)
      const h = holes.find(o => Math.abs(p.x - o.x) < (o.size / 2 + 0.12) * 1.5 && Math.abs(p.z - o.z) < (o.size / 2 + 0.12) * 1.5 && Math.abs(p.y) < 0.6);
      if (h) { this.snatch(p, 'ceiling', h.x, h.z); continue; }
      // down a pitfall
      if (p.y < -3) { p.brDeath = 'fell'; this.kill(p, null, 'fall', false); continue; }
      // through the exit door
      if (door) {
        const dx = p.x - door.x, dz = p.z - door.z;
        const ahead = dx * door.nx + dz * door.nz, side = Math.abs(-dx * door.nz + dz * door.nx);
        if (ahead > -0.3 && ahead < 0.9 && side < 1.1 && Math.abs(p.y) < 0.5) {     // (not from behind its wall)
          p.escaped = true; p.alive = false; p.escapeTime = Math.round(this.timer);
          this.dropKey(p);
          this.broadcast({ t: 'escaped', id: p.id, name: p.name, time: p.escapeTime });
          this.brCheck();
        }
      }
    }
  }

  // Deathmatch doors are automatic (owner's request): a door opens by itself when anyone alive comes within
  // AUTO_DOOR.reach of it (early enough that nobody runs into it, even with some lag), and shuts by itself once
  // nobody has been that close for AUTO_DOOR.shut seconds. Nobody opens or shuts them by hand.
  autoDoors(now) {
    const last = this.doorNear || (this.doorNear = []);
    this.world.doors.forEach((d, i) => {
      if (d.lock || d.broken) return;
      let near = null, nd = AUTO_DOOR.reach;
      for (const p of this.players.values()) {
        if (!p.alive || p.dummy || Math.abs((d.y || 0) - (p.y || 0)) > 1.5) continue;
        const dd = Math.hypot(d.cx - p.x, d.cz - p.z);
        if (dd < nd) { nd = dd; near = p; }
      }
      if (near) { last[i] = now; if (!d.open) this.toggleDoor(i, true, near); }
      else if (d.open && now - (last[i] || 0) > AUTO_DOOR.shut * 1000) this.toggleDoor(i, false, null);
    });
  }

  // open or shut a door (players with E / the hand button, the monster when one is in its way)
  toggleDoor(i, open, by) {
    const d = this.world.doors[i], now = performance.now();
    if (d && d.broken) { if (by && !by.bot) this.send(by.id, { t: 'toast', text: 'It kicked this door in. It won\'t shut any more' }); return false; }
    if (!d || d.open === open || now - (this.doorAt[i] || 0) < 450) return false;
    this.doorAt[i] = now;
    this.world.setDoor(i, open);
    // it shuts even with someone in the doorway (owner's rule): they're pushed out to the side they're more on.
    // Players move themselves (game.js does the same on their screen); the monster is moved here.
    if (!open) for (const q of this.players.values()) if (q.bot && q.alive) this.world.pushOutOfDoor(i, q);
    // the door swings away from whoever moved it (a door to nowhere always opens outwards)
    const s = by ? Math.sign((by.x - d.cx) * d.nx + (by.z - d.cz) * d.nz) || 1 : 1;
    this.broadcast({ t: 'door', i, open, swing: d.kind === 'blank' ? 1 : -s, by: by ? by.id : null });
    // it hears doors
    const m = this.bots.get('monster');
    if (m && by && !by.bot) m.hearNoise(d.cx, d.cz, 14, d.y || 0);
    return true;
  }

  // ---------- the gates (owner's design: the order everyone has to follow; brmap.js step 5b) ----------
  // heavy door (two push at once) -> the key, up on its shelf -> the locked door ('red' in the code: the key opens it)
  // -> the big pit room -> the lever room: both levers together open the exit room's door ('twin'). Once open they
  // stay open. Alone (one player left inside), each two-player part works for one: brSolo().
  brSolo() { return this.humans().filter(q => q.alive && !q.escaped).length < 2; }
  // which section the players' current task is in (the monster's home, monster.js): 0 A until the heavy door is
  // open, 1 B until the locked door is open, 2 C until someone has crossed the pit hall, then 3 D
  brStage() {
    const open = (l) => { const d = this.world.doors.find(o => o.lock === l); return !d || d.open; };
    return !open('heavy') ? 0 : !open('red') ? 1 : !this.brCrossed ? 2 : 3;
  }

  teamDoor(i, p) {
    const d = this.world.doors[i], now = performance.now();
    if (d.open) return;
    const near = (q) => q && q.alive && !q.escaped && Math.hypot(q.x - d.cx, q.z - d.cz) < 2.6;
    if (d.lock === 'red') {
      if (this.brKey.holder !== p.id) { this.send(p.id, { t: 'toast', text: 'Locked. It needs the key: look for a high shelf on this side' }); this.broadcast({ t: 'doorRattle', i }); return; }
      this.brKey.holder = 'used'; p.key = false;
      this.openTeamDoor(i, p, `${p.name} unlocked the door`);
    } else if (d.lock === 'heavy') {
      d.pushes = d.pushes || {};
      d.pushes[p.id] = now;
      const helper = Object.entries(d.pushes).some(([id, t]) => id !== p.id && now - t < 1500 && near(this.players.get(id)));
      if (this.brSolo()) this.openTeamDoor(i, p, 'You put your shoulder to the heavy door and it gives');
      else if (helper) this.openTeamDoor(i, p, 'Together you push the heavy door open');
      else { this.send(p.id, { t: 'toast', text: 'Too heavy for one. Two of you: push at the same moment' }); this.broadcast({ t: 'doorRattle', i }); }
    } else if (d.lock === 'twin') {
      this.send(p.id, { t: 'toast', text: "It won't move. The two levers open it: find the lever room" });
      this.broadcast({ t: 'doorRattle', i });
    }
  }

  openTeamDoor(i, p, text) {
    const d = this.world.doors[i];
    this.world.setDoor(i, true);
    this.doorAt[i] = performance.now();
    const s = p ? Math.sign((p.x - d.cx) * d.nx + (p.z - d.cz) * d.nz) || 1 : 1;
    this.broadcast({ t: 'door', i, open: true, swing: -s, by: p ? p.id : null });
    this.broadcast({ t: 'toast', text });
    // a door that heavy is loud
    const mb = this.bots.get('monster'); if (mb) mb.hearNoise(d.cx, d.cz, 18);
  }

  // one of the two levers (in one room): both pulled within 2 s of each other open the exit room's door.
  // Alone, a pulled lever stays down, so one player can pull one and then the other.
  pressSwitch(p, i) {
    const s = this.switchSpots && this.switchSpots[i];
    if (!s || Math.hypot(p.x - s.x, p.z - s.z) > 2) return;
    const now = performance.now();
    this.switchAt[i] = now;
    this.broadcast({ t: 'switch', i });
    const di = this.world.doors.findIndex(d => d.lock === 'twin');
    if (di < 0 || this.world.doors[di].open) return;
    const solo = this.brSolo();
    if (solo) { this.switchDown = this.switchDown || {}; this.switchDown[i] = true; }
    const other = this.switchAt.some((t, j) => j !== i && (solo ? this.switchDown[j] : now - t < 2000));
    if (other) this.openTeamDoor(di, null, 'Both levers are down: the exit room is open');
    else this.send(p.id, { t: 'toast', text: solo ? 'Clunk. One lever is down. Now the other one' : 'Clunk. Nothing happens. The other lever has to go at the same moment' });
  }

  // the red key is too high to reach: one climbs onto another's shoulders (both must stand under it)
  tryBoost(p) {
    const k = this.keySpot;
    if (!k || this.brKey.holder || this.boost || Math.hypot(p.x - k.x, p.z - k.z) > 1.6) return;
    const lifter = this.humans().find(q => q !== p && q.alive && !q.escaped && Math.hypot(q.x - k.x, q.z - k.z) < 1.8);
    if (!lifter && this.brSolo()) {
      // alone: nobody to climb on, so you jump for it and get it
      this.brKey.holder = p.id; p.key = true;
      this.broadcast({ t: 'key', id: p.id, name: p.name });
      return;
    }
    if (!lifter) { this.send(p.id, { t: 'toast', text: "Too high to reach. Someone has to lift you: both stand here, then press E" }); return; }
    this.boost = { climber: p.id, lifter: lifter.id, t0: performance.now(), given: false };
    this.broadcast({ t: 'boost', climber: p.id, lifter: lifter.id, x: r2(k.x), z: r2(k.z), dur: 2.6 });
  }

  boostTick(now) {
    const b = this.boost;
    if (!b) return;
    const c = this.players.get(b.climber), l = this.players.get(b.lifter);
    if (!c || !l || !c.alive || !l.alive) { this.boost = null; this.broadcast({ t: 'boost', end: true }); return; }
    if (!b.given && now - b.t0 > 1300) {
      b.given = true;
      this.brKey.holder = c.id; c.key = true;
      this.broadcast({ t: 'key', id: c.id, name: c.name });
    }
    if (now - b.t0 > 2600) this.boost = null;
  }

  // whoever had the red key is gone (dead, out or left): it is back up on its shelf
  dropKey(p) {
    if (!this.br || !p || this.brKey.holder !== p.id) return;
    this.brKey.holder = null; p.key = false;
    this.broadcast({ t: 'keyBack' });
  }

  // the monster kicked a shut door in: it falls off its hinges and stays open for good
  breakDoor(i, m) {
    const d = this.world.doors[i];
    if (!d || d.broken) return;
    d.broken = true;
    this.world.setDoor(i, true);
    this.doorAt[i] = performance.now();
    const s = Math.sign((m.x - d.cx) * d.nx + (m.z - d.cz) * d.nz) || 1;
    this.broadcast({ t: 'door', i, open: true, broken: true, swing: -s, by: m.id });
  }

  // taken: by the thing in the ceiling, or by something round a corner. The body is never seen again.
  snatch(p, kind, x, z) {
    if (!p.alive || this.phase !== 'br') return;
    this.broadcast({ t: 'snatch', id: p.id, kind, x: r2(x), z: r2(z) });
    p.brDeath = kind;
    p.hp = 0;
    this.kill(p, null, kind, false);
  }

  // The corner snatch (once a game): two or more people walking together, the one behind watching the
  // one in front. As the one behind passes close to the outside corner of a wall, something reaches out
  // from just round the corner and takes them — but only if nobody at all is looking at that spot.
  cornerSnatch(now) {
    const hs = this.humans().filter(p => p.alive && !p.escaped);
    if (hs.length < 2 || !this.corners) return;
    const w = this.world, eye = q => q.y + EYE;
    const facing = (q, x, z) => { const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz) || 1; return (-Math.sin(q.yaw) * dx - Math.cos(q.yaw) * dz) / d; };
    for (const v of hs) {
      const tr = v.trail || [];
      if (tr.length < 12) continue;
      const back = tr[tr.length - 12], speed = Math.hypot(v.x - back.x, v.z - back.z) / Math.max(0.1, (now - back.t) / 1000);
      if (speed < 0.6) continue;
      // following someone: they're 1.5–8 m away, in front, and v is watching them
      const lead = hs.find(l => l !== v && Math.hypot(l.x - v.x, l.z - v.z) > 1.5 && Math.hypot(l.x - v.x, l.z - v.z) < 8
        && facing(v, l.x, l.z) > Math.cos(0.6) && (l.x - v.x) * (v.x - back.x) + (l.z - v.z) * (v.z - back.z) > 0
        && w.los(v.x, eye(v), v.z, l.x, l.y + 1.2, l.z));
      if (!lead) continue;
      for (const c of this.corners.near(v.x, v.z, 0.85)) {
        const key = `${c.x},${c.z}`;
        if (v.cornerTried === key) continue;     // one chance per corner as you pass it
        v.cornerTried = key;
        // just round the corner: beside one wall face, on the side v couldn't see a moment ago
        const spots = [[c.qx, -c.qz], [-c.qx, c.qz]].map(([sx, sz]) => ({ x: c.x + sx * 0.75, z: c.z + sz * 0.75 }))
          .filter(h => !w.blocked(h.x, h.z, 0.2, 0) && !w.isPit(h.x, h.z) && !w.los(back.x, 1.4, back.z, h.x, 1.2, h.z));
        const h = spots[0];
        if (!h || facing(v, h.x, h.z) > Math.cos(0.9)) continue;
        // nobody may be looking at that spot
        if (hs.some(q => q !== v && facing(q, h.x, h.z) > Math.cos(0.95) && w.los(q.x, eye(q), q.z, h.x, 1.2, h.z))) continue;
        if (Math.random() > 0.15) continue;      // only a chance, at each corner
        this.cornerUsed = true;
        this.snatch(v, 'corner', h.x, h.z);
        return;
      }
    }
  }

  // a paper note left on the floor or taped to a wall. m: { x, y, z, wall, nx, nz, yaw, text, img }
  onNote(p, m) {
    if (this.phase !== 'br' || !p.alive || p.escaped) return;
    const now = performance.now();
    if (now - (p.noteAt || 0) < 2500) { this.send(p.id, { t: 'toast', text: 'Wait a moment before leaving another note' }); return; }
    if (this.notes.filter(n => n.by === p.id).length >= 10) { this.send(p.id, { t: 'toast', text: 'You have left 10 notes already' }); return; }
    if (this.notes.length >= 80 || ![m.x, m.y, m.z, m.yaw].every(Number.isFinite)) return;
    // (within reach, at the height of the floor you stand on: Level 1 and the Poolrooms have floors higher up)
    if (Math.hypot(m.x - p.x, m.z - p.z) > 3 || m.y < p.y - 0.7 || m.y > p.y + 2.6) return;
    const img = typeof m.img === 'string' && m.img.startsWith('data:image/png;base64,') && m.img.length < 60000 ? m.img : '';
    const text = cleanChat(String(m.text || ''), 140);
    if (!text && !img) return;
    p.noteAt = now;
    const wall = !!m.wall;
    const note = {
      id: ++this.noteSeq, by: p.id, name: p.name, x: r2(m.x), y: r2(m.y), z: r2(m.z), wall, yaw: r2(m.yaw),
      nx: wall ? Math.sign(Number(m.nx) || 0) : 0, nz: wall ? Math.sign(Number(m.nz) || 0) : 0, text, img,
    };
    this.notes.push(note);
    this.broadcast({ t: 'note', note });
  }

  // the monster caught someone
  monsterKill(m, q) {
    if (!q.alive || this.phase !== 'br') return;
    q.brDeath = 'monster';
    q.hp = 0;
    if (this.cy) {
      // the Courtyard: the figure grabs them and tears them apart (every screen: the ragdoll, then its limbs come
      // off; no blood). They lose a life (back in the lift after 7 s).
      const b = this.bots.get('monster'); if (b) b.startCatch(q);
      this.brCaught = true;
      this.kill(q, m, 'figure', false, [r2(m.x), r2(m.y + 1.4), r2(m.z)], 'chest', { rip: 1, yaw: r2(m.yaw) });
      this.brCaught = false;
      return;
    }
    if (this.gar) {
      // Level 1: the take-over. It pulls them inside (~3 s; every screen that can see it plays it) and stands up as
      // them. They lose a life (back in the start room after 7 s); no body, no kill feed.
      const b = this.bots.get('monster'); if (b) b.startCatch(q);
      this.brCaught = true;
      this.kill(q, m, 'shifter', false, [m.x, m.y + 1.2, m.z], 'chest', { take: 1 });
      this.brCaught = false;
      return;
    }
    // what it does with them (owner's numbers; MonsterBrain.planCatch): grabbed by an arm or a leg, slammed once or
    // twice on the floor or into a wall, then 1 in 3 hung on a wall, 1 in 3 dragged about, otherwise left there.
    // The kill message carries it all, so every screen can show the body as a ragdoll in its hand.
    const brain = this.bots.get('monster');
    const c = brain && brain.planCatch ? brain.planCatch(q) : null;
    this.brCaught = !!c;
    this.kill(q, m, 'monster', false, [m.x, m.y + 1.4, m.z], 'chest', c ? {
      fate: c.then || 'slam', by: c.by, on: c.on, n: c.n,
      wall: c.wall ? [r2(c.wall.x), r2(c.wall.z), r2(c.wall.nx), r2(c.wall.nz)] : null,
    } : null);
    this.brCaught = false;
    if (c) brain.startCatch(q, c);
  }

  // the monster has just spotted this player: they hear it scream
  monsterAlert(m, q) { this.send(q.id, { t: 'spotted' }); }

  // is anyone still inside? if not, the game is over (won if anyone got out)
  brCheck() {
    if (this.phase !== 'br' || this.brDone) return;
    const hs = this.humans();
    if (!hs.length || hs.some(p => (p.alive || p.respawning) && !p.escaped)) return;
    this.brDone = true;
    const out = hs.filter(p => p.escaped).length;
    // (when the last one out has just escaped, give their ending scene time to play: ~7 s; when the last one
    // inside has just been caught by the tall one, let them see what it does to them: ~6 s)
    // Level 0 escaped, and this host may play Level 1: the run carries straight on into the garage, everyone alive
    // again (also those who died in Level 0), once the last one's ending scene has played
    // the Poolrooms: if everyone died, the Poolrooms start again (the run's clock keeps going)
    if (!out && this.pool) {
      this.brDone = false;
      this.broadcast({ t: 'toast', text: 'Everyone is out. The Poolrooms start again…' });
      this.later(5, () => { if (this.phase === 'br' && this.pool && this.humans().length) this.startPool(true, true); });
      return;
    }
    if (out) this.levelEnd = this.timer;          // (when the last one got out: this level's time in the run)
    // Level 1 escaped (with Level 1 allowed here): the run carries straight on into the Poolrooms, everyone alive
    // again, once the lift's ending has played
    // (where the Courtyard exists for this host — its test account, for now — the run goes on into the Courtyard instead;
    // the Poolrooms are then only their own choice)
    if (out && this.gar && (this.botCfg ? this.botCfg.l1 : this.settings.l1)) {
      const cy = this.botCfg ? !!this.botCfg.cyOk : !!this.settings.cyOk;
      this.later(9.5, () => { if (this.phase === 'br' && this.gar && this.humans().length) { if (cy) this.startCourtyard(true, false, 'photo'); else this.startPool(true); } });
      return;
    }
    // the Poolrooms escaped, where Green Hills exists for this host (ghOk; everyone's since v4.6): the run carries straight on
    // into Green Hills, everyone alive again, once the hatch's ending has played (elsewhere the run ends here, as before)
    if (out && this.pool && (this.botCfg ? !!this.botCfg.ghOk : !!this.settings.ghOk)) {
      this.later(7, () => { if (this.phase === 'br' && this.pool && this.humans().length) this.startGreenHills(true); });
      return;
    }
    if (out && !this.gar && !this.pool && !this.cy && !this.gh && (this.botCfg ? this.botCfg.l1 : this.settings.l1)) {
      this.later(7, () => { if (this.phase === 'br' && !this.gar && this.humans().length) this.startGarage(true); });
      return;
    }
    this.later(out ? (this.gar ? 9.5 : 7) : this.brCaught ? 6 : 2, () => {
      if (this.phase !== 'br') return;
      this.matchOver(out ? 'escaped' : 'lost', out === hs.length ? 'all' : out ? 'some' : 'none');
      // everyone died: after 5 s on the results screen the same level starts again
      if (!out) {
        this.broadcast({ t: 'toast', text: 'Starting this level again in 5 seconds…' });
        this.later(5, () => {
          if (this.phase !== 'over' || !this.br || !this.humans().length) return;
          if (this.pool) this.startPool(); else if (this.gar) this.startGarage(); else if (this.cy) this.startCourtyard(); else if (this.gh) this.startGreenHills(); else this.startBackrooms();
        });
      }
    });
  }

  brEnd() {
    this.bots.delete('monster'); this.players.delete('monster');
    for (const p of this.humans()) { p.team = p.lobbyTeam === 'def' ? 'def' : 'atk'; p.escaped = false; p.w = STARTER_PISTOL[p.team]; }
    this.br = false; this.gar = false; this.pool = false; this.cy = false; this.gh = false; this.poolHost = null; this.ghSt = null; this.ghHost = null;
  }

  dmOver(reason) {
    const humans = [...this.players.values()].filter(p => !p.dummy).sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
    const tie = humans.length > 1 && humans[0].kills === humans[1].kills && humans[0].deaths === humans[1].deaths;
    this.matchOver(tie ? null : humans[0] && humans[0].id, tie ? 'draw' : reason);
  }

  resetLoadout(p) {
    p.inv = { primary: null, secondary: null };
    p.ammo = {}; p.gs = null;
    p.armor = 0; p.helmet = false; p.kit = false;
  }

  startMatch() {
    if (this.phase !== 'lobby') return;
    if (this.settings.mode === 'br' && !this.practice) {
      // online the Backrooms takes 2 to 6 players (alone it is played from Practice: startBotGame)
      const n = this.humans().length, B = RULES.br;
      if (n < B.minPlayers || n > B.maxPlayers) { this.send(this.ownerId, { t: 'toast', text: n < B.minPlayers ? 'The Backrooms needs at least 2 players online. Alone, play it from Practice.' : `The Backrooms takes ${B.maxPlayers} players at most.` }); return; }
      if (this.settings.stage === 2 && this.settings.l2) return this.startPool();
      if (this.settings.stage === 5 && this.settings.l5) return this.startGreenHills();
      if ((this.settings.stage === 3 || this.settings.stage === 4) && this.settings.l3) return this.startCourtyard(false, false, this.settings.stage === 4 && this.settings.cyGal ? 'galleries' : 'photo');
      return this.settings.stage === 1 && this.settings.l1 ? this.startGarage() : this.startBackrooms();
    }
    if (this.settings.mode === 'dm' && !this.practice) return this.startDeathmatch();
    if ((this.settings.mode === 'fpv' || this.settings.mode === 'lz' || this.settings.mode === 'cd') && !this.practice) return this.startDrones();
    if (this.settings.mode === 'dr' && !this.practice) return this.startDeathrun();
    if (this.settings.mode === 'hd' && !this.practice) return this.startHide();
    if (this.settings.mode === 'kd' && !this.practice) return this.startKingdoms();
    if (this.settings.mode === 'bg' && !this.practice) return this.startBoardGames();
    if (this.settings.mode === 'es' && !this.practice) return this.startEstates();
    if (this.settings.mode === 'hx' && !this.practice) return this.startHexlands();
    if (this.settings.mode === 'mg' && !this.practice) return this.startMinigames();
    if (this.settings.mode === 'vb' && !this.practice) return this.startMinigames(true);
    this.dm = false;
    this.variant = null;
    if (!this.practice && this.humanCount() > CONFIG.maxPlayers) {
      // a room filled for deathmatch or the Backrooms, then switched to 2v2
      this.send(this.ownerId, { t: 'toast', text: `2v2 takes ${CONFIG.maxPlayers} players at most.` });
      return;
    }
    if (!this.practice && (this.teamCount('atk') === 0 || this.teamCount('def') === 0)) {
      this.send(this.ownerId, { t: 'toast', text: 'You need at least one player on each team.' });
      return;
    }
    this.fixMap();
    this.world = new World(MAPS[this.settings.map]);
    this.swapped = false;
    this.squadScore = [0, 0];
    this.ladder = [1, 1];
    this.updateScore();
    this.round = 0;
    for (const p of this.players.values()) {
      p.kills = 0; p.deaths = 0; p.hs = 0; p.dmg = 0; p.alive = false; p.squad = this.squadOf(p.team);
      p.money = MONEY.start;
      this.resetLoadout(p);
    }
    this.phase = 'starting';
    this.drops.clear();
    this.broadcast(this.startMsg());
    this.newRound();
  }

  // practice range: the map to yourself (and invited friends) plus bot targets.
  // bots: how many (0 = none); behavior: 'still' targets, 'move' around, or 'shoot' back
  startPractice(map, bots = 7, behavior = 'still', level = 'normal') {
    this.settings.map = MAPS[map] && !isDmMap(map) && !isVbMap(map) ? map : 'outpost';
    this.world = new World(MAPS[this.settings.map]);
    this.phase = 'practice';
    this.round = 1;
    const spots = [];
    const w = this.world;
    for (const s of w.spawns.def.slice(0, 2)) spots.push([s.x, s.z]);
    const site = w.sites.A;
    for (const [dx, dz] of [[-4, -3], [4, 1], [0, 5], [-6, 4]]) spots.push([site.x + dx, site.z + dz]);
    spots.push([w.centre.x, w.centre.z - 3]);
    const ok = spots.filter(([x, z]) => !w.blocked(x, z, 0.4, 0) && this.navGrid().nearest(x, 0, z) >= 0);
    // more bots than spots: add random places on the map, away from the attacker spawn
    const nav = this.navGrid();
    while (ok.length < bots) {
      const i = nav.randomNode((x, y, z) => y < 0.1 && !w.nearSpawn('atk', x, z, 14));
      ok.push([nav.x[i], nav.z[i]]);
    }
    const guns = ['ak47', 'm4a4', 'mp9', 'deagle', 'galil', 'm4a1s', 'mac10', 'usp'];
    ok.slice(0, bots).forEach(([x, z], i) => {
      const armor = i % 2 === 0;
      const p = this.addBot('def', {
        dummy: true, home: [x, z], x, y: w.groundAt(x, z, 0.38, 0), z, alive: true,
        yaw: Math.atan2(x - w.centre.x, z - w.centre.z), armor: armor ? 100 : 0, helmet: armor,
        inv: { primary: guns[i % guns.length] === 'usp' || guns[i % guns.length] === 'deagle' ? null : guns[i % guns.length], secondary: 'usp' },
      }, { kind: 'range', behavior, level }, armor ? ' (armour)' : '');
      p.w = p.inv.primary || p.inv.secondary;
    });
    this.broadcast(this.startMsg());
    this.broadcastRoster();
    for (const p of this.players.values()) if (!p.dummy) this.respawn(p);
    this.bomb = this.freshBomb();
    this.giveBomb();
  }

  giveBomb() {
    const atk = [...this.players.values()].filter(p => p.team === 'atk' && p.alive && !p.dummy);
    if (!atk.length) return;
    const c = atk[Math.floor(Math.random() * atk.length)];
    Object.assign(this.bomb, { state: 'carried', carrier: c.id, prog: 0, user: null });
  }

  respawn(p) {
    if (!this.players.has(p.id)) return;
    p.hp = 100; p.alive = true;
    const brain = this.bots.get(p.id);
    if (brain) p.light = !!this.settings.night;
    if (p.dummy) {
      p.x = p.home[0]; p.z = p.home[1]; p.y = this.world.groundAt(p.x, p.z, 0.38, 0);
      p.armor = p.helmet ? 100 : 0;
      p.ammo = {};
      if (brain) brain.reset();
      return;
    }
    if (brain) this.later(0, () => brain.reset());
    if (this.dm) {
      // deathmatch: your chosen guns, full armour and a helmet, at the safest spawn
      const lo = p.dmLoadout || DM_LOADOUT;
      p.inv = { primary: lo.primary, secondary: lo.secondary };
      p.w = p.inv.primary || p.inv.secondary;
      p.armor = 100; p.helmet = true; p.kit = false; p.ammo = {};
      const s = this.dmSpawn(p);
      p.x = s.x; p.y = 0; p.z = s.z;
      p.yaw = Number.isFinite(s.yaw) ? s.yaw : 0;
      this.send(p.id, { t: 'spawn', x: r2(s.x), y: 0, z: r2(s.z), yaw: p.yaw, rd: this.round });
      this.sendInv(p, [p.inv.primary, p.inv.secondary].filter(Boolean));
      return;
    }
    if (!p.inv.secondary) p.inv.secondary = STARTER_PISTOL[p.team];
    if (!p.inv.primary && !p.inv.secondary) p.inv.secondary = STARTER_PISTOL[p.team];
    if (p.w !== p.inv.primary && p.w !== p.inv.secondary) p.w = p.inv.primary || p.inv.secondary;
    const list = this.world.spawns[p.team];
    const s = list[Math.floor(Math.random() * list.length)];
    p.x = s.x; p.y = 0; p.z = s.z;
    this.send(p.id, { t: 'spawn', x: r2(s.x), y: 0, z: r2(s.z), yaw: this.world.spawnYaw(p.team), rd: this.round });
    this.sendInv(p, [p.inv.primary, p.inv.secondary].filter(Boolean));
    if (this.practice && this.bomb.state === 'none') this.giveBomb();
  }

  newRound() {
    // bots whose spot a friend has taken leave now, before the round starts
    for (const [id, brain] of [...this.bots]) if (brain.leaving) { this.bots.delete(id); this.players.delete(id); }
    if (this.botCfg) this.broadcastRoster();
    this.round++;
    this.phase = 'freeze';
    this.timer = RULES.freezeTime;
    this.roundStart = performance.now();
    this.bomb = this.freshBomb();
    this.roundPlanted = false;
    this.rDmg = new Map(); this.rHits = new Map(); this.rKills = new Map();      // this round's damage / kills (money)
    this.clearDrops();
    for (const p of this.players.values()) { p.bought = {}; if (p.bot) p.light = !!this.settings.night; }
    const spawns = {};
    for (const team of ['atk', 'def']) {
      const list = this.world.spawns[team].slice().sort(() => Math.random() - 0.5);
      const members = [...this.players.values()].filter(p => p.team === team && !p.dummy);
      members.forEach((p, i) => {
        // survivors keep their weapons and whatever armour is left; the dead start over
        if (!p.alive) { this.resetLoadout(p); p.ammo = {}; }
        if (!p.inv.secondary) p.inv.secondary = STARTER_PISTOL[team];
        p.w = p.inv.primary || p.inv.secondary;
        const s = list[i % list.length];
        const ring = Math.floor(i / list.length);
        const x = s.x + (ring ? Math.cos(i) * 1.1 : 0), z = s.z + (ring ? Math.sin(i) * 1.1 : 0);
        Object.assign(p, { x, y: 0, z, hp: 100, alive: true, use: false, moved: 0 });
        spawns[p.id] = [r2(x), 0, r2(z), r2(this.world.spawnYaw(team))];
      });
    }
    this.giveBomb();
    this.broadcast({ t: 'round', round: this.round, spawns, carrier: this.bomb.carrier, score: this.score });
    for (const p of this.players.values()) if (!p.dummy) this.sendInv(p, [p.inv.primary, p.inv.secondary].filter(Boolean));
  }

  checkRoundEnd() {
    if (this.phase !== 'live' && this.phase !== 'planted' && this.phase !== 'freeze') return;
    // once the bomb is down, dead attackers don't end the round (it can still be defused or explode),
    // but with every defender down nobody can defuse it: the attackers win straight away
    if (this.phase === 'planted') {
      if (this.teamCount('def', true) === 0) { this.bomb.state = 'defused'; this.endRound('atk', 'elim'); }   // the bomb goes quiet
      return;
    }
    const atkAlive = this.teamCount('atk', true), defAlive = this.teamCount('def', true);
    if (atkAlive === 0) this.endRound('def', 'elim');
    else if (defAlive === 0) this.endRound('atk', 'elim');
  }

  endRound(winner, reason) {
    if (this.phase === 'end' || this.phase === 'over') return;
    const winSquad = this.squadOf(winner), loseSquad = 1 - winSquad;
    this.squadScore[winSquad]++;
    this.updateScore();
    this.phase = 'end';
    this.timer = RULES.endTime;

    // ---- money ----
    this.ladder[loseSquad] = Math.min(MONEY.lossLadder.length, this.ladder[loseSquad] + 1);
    const lossBonus = MONEY.lossLadder[this.ladder[loseSquad] - 1];
    this.ladder[winSquad] = Math.max(0, this.ladder[winSquad] - 1);
    const mates = [...this.players.values()].filter(q => !q.dummy && q.team === winner);
    let mvp = null, best = 0;
    for (const q of mates) { const d = (this.rDmg && this.rDmg.get(q.id)) || 0; if (d > best) { best = d; mvp = q.id; } }
    const winLabel = { elim: 'Won the round', time: 'Won the round (time)', bomb: 'Bomb exploded', defuse: 'Bomb defused' };
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      const items = [];
      if (p.team === winner) this.addMoney(p, MONEY.win[reason] || MONEY.win.elim, winLabel[reason] || 'Won the round', items);
      else {
        // attackers still alive when time runs out without a plant get nothing
        const saved = reason === 'time' && p.team === 'atk' && p.alive && !this.roundPlanted;
        this.addMoney(p, saved ? 0 : lossBonus, saved ? 'No loss bonus (survived without planting)' : 'Loss bonus', items);
        if (p.team === 'atk' && this.roundPlanted) this.addMoney(p, MONEY.plantTeamBonus, 'Team planted the bomb', items);
      }
      // the extras: damage dealt, surviving, a clutch, the round's MVP
      const X = MONEY.extra, d = Math.round((this.rDmg && this.rDmg.get(p.id)) || 0);
      if (d > 0) this.addMoney(p, d * X.perDamage, `Damage dealt (${d})`, items);
      if (p.alive) this.addMoney(p, X.survive, 'Survived the round', items);
      if (p.team === winner && p.alive && mates.length > 1 && mates.filter(q => q.alive).length === 1) this.addMoney(p, X.clutch, 'Clutch', items);
      if (p.id === mvp) this.addMoney(p, X.mvp, 'Round MVP (most damage)', items);
      if (items.length) this.send(p.id, { t: 'income', items, money: p.money });
    }
    this.broadcast({ t: 'roundEnd', winner, reason, score: this.score });
  }

  // swap sides: everyone changes team, scores follow their squad, economy resets
  halftime() {
    this.swapped = true;
    this.ladder = [1, 1];
    for (const p of this.players.values()) {
      if (p.dummy) continue;
      p.team = p.team === 'atk' ? 'def' : 'atk';
      p.money = MONEY.start;
      this.resetLoadout(p);
      p.alive = false;
    }
    this.updateScore();
    this.broadcastRoster();
    this.broadcast({ t: 'halftime', score: this.score });
  }

  // winner: a team ('atk' / 'def') in 2v2, a player id in deathmatch, null for a draw
  matchOver(winner, reason) {
    this.phase = 'over';
    const stats = [...this.players.values()].filter(p => !p.dummy && !(this.br && p.bot) && !p.mgSub)
      .map(p => ({ id: p.id, name: p.name, team: p.team, kills: p.kills, deaths: p.deaths, hs: p.hs, dmg: p.dmg }));
    if (this.br) for (const s of stats) { const p = this.players.get(s.id); s.escaped = !!(p && p.escaped); s.time = p && p.escapeTime; s.how = p && p.brDeath; }
    // (the Minigames: everyone's points, best first, also those who left during the match)
    const standings = this.mg && this.mgHost ? this.mgHost.standings().map(e => ({ id: e.id, name: e.name, pts: e.pts, bot: e.bot })) : undefined;
    const vb = this.mg && this.mgHost && this.mgHost.cfg.vb ? this.mgHost.summary : undefined;      // (the Volleyball mode: the sets, the teams)
    // (the Backrooms: each level of this run and its time, for "Run complete")
    const run = this.br ? [...(this.run || []), { level: this.gh ? 4 : this.cy ? 3 : this.pool ? 2 : this.gar ? 1 : 0, time: Math.round((this.levelEnd ?? this.timer) - (this.levelAt || 0)) }] : undefined;
    this.broadcast({ t: 'over', winner, reason, score: this.score, stats, standings, vb, map: this.settings.map, mode: this.mg ? 'mg' : this.br ? 'br' : this.dm ? 'dm' : 'wingman', time: this.br ? Math.round(this.timer) : undefined, run, runTotal: this.br ? Math.round(this.levelEnd ?? this.timer) : undefined });      // (runTotal: the run's clock when the last one got out, rides between levels included)
  }

  toLobby() {
    this.phase = 'lobby';
    if (this.fpv) this.fpvEnd();
    if (this.dr) this.drEnd();
    if (this.hd) this.hdEnd();
    if (this.kd) this.kdEnd();
    if (this.bg) this.bgEnd();
    if (this.es) this.esEnd();
    if (this.hx) this.hxEnd();
    if (this.br) this.brEnd();
    if (this.mg) this.mgEnd();
    if (this.dm) {
      // back to the 2v2 teams everyone had before the deathmatch
      for (const p of this.players.values()) if (!p.dummy) p.team = p.lobbyTeam === 'def' ? 'def' : 'atk';
      this.dm = false;
    }
    this.bomb = this.freshBomb();
    this.drops.clear();
    for (const p of this.players.values()) p.alive = false;
    this.broadcast({ t: 'lobby' });
    this.broadcastRoster();
  }

  // ---------- simulation ----------
  tick() {
    const now = performance.now();
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (this.pending.length) {
      const due = this.pending.filter(([t]) => t <= now);
      this.pending = this.pending.filter(([t]) => t > now);
      due.forEach(([, fn]) => fn());
    }
    // measure round-trip time to every remote player every 2 s (works in the lobby too)
    this.pingTimer = (this.pingTimer || 0) - dt;
    if (this.pingTimer <= 0) {
      this.pingTimer = 2;
      for (const p of this.players.values()) if (!p.dummy && p.id !== this.localId) this.send(p.id, { t: 'ping', ts: now });
    }
    // FPV drones: the race and everyone's drones (dronehost.js); nothing else runs
    if (this.fpv) { if (this.phase === 'fpv' && this.droneHost) this.droneHost.tick(dt); return; }
    // Deathrun: rounds, traps, the bots (drhost.js); nothing else runs
    if (this.dr) { if (this.phase === 'dr' && this.drHost) this.drHost.tick(dt); return; }
    // Blend In: rounds, the crowd, the bots (hdhost.js); nothing else runs
    if (this.hd) { if (this.phase === 'hd' && this.hdHost) this.hdHost.tick(dt); return; }
    // Board Games: turns, clocks, bots (bghost.js); the results screen waits for it too
    if (this.bg) { if ((this.phase === 'bg') && this.bgHost) this.bgHost.tick(); return; }
    // Estates: turns, timers, bots (eshost.js)
    if (this.es) { if (this.phase === 'es' && this.esHost) this.esHost.tick(); return; }
    // Hexlands: turns, timers, bots (hxhost.js)
    if (this.hx) { if (this.phase === 'hx' && this.hxHost) this.hxHost.tick(); return; }
    // Kingdoms: the castles, the clock (kdhost.js); nothing else runs
    if (this.kd) { if (this.phase === 'kd' && this.kdHost) this.kdHost.tick(dt); return; }
    if (!this.world || this.phase === 'lobby') return;
    if (this.bots.size) for (const brain of this.bots.values()) brain.update(dt, now / 1000);
    if (this.phase !== 'over') this.autoPickup();
    if (this.phase === 'dm' && this.world.doors.length) this.autoDoors(now);
    // waiting for a team that left: the clocks stand still until they are back or the minute is up
    if (this.hold) {
      if (!['freeze', 'live', 'planted', 'end'].includes(this.phase)) this.hold = null;
      else if (now >= this.hold.until) {
        this.hold = null;
        if (this.teamCount('atk') === 0 || this.teamCount('def') === 0) { this.matchOver(this.teamCount('atk') === 0 ? 'def' : 'atk', 'forfeit'); return; }
      } else { this.snapshot(); for (const p of this.players.values()) p.moved = 0; return; }
    }

    switch (this.phase) {
      case 'freeze':
        this.timer -= dt;
        if (this.timer <= 0) {
          this.phase = 'live';
          this.timer = RULES.roundTime;
          this.broadcast({ t: 'phase', phase: 'live' });
        }
        break;
      case 'live':
        this.timer -= dt;
        this.bombLogic(dt);
        if (this.phase === 'live' && this.timer <= 0) this.endRound('def', 'time');
        break;
      case 'planted':
        this.bombLogic(dt);
        break;
      case 'practice':
        this.bombLogic(dt);
        break;
      case 'dm':
        this.timer -= dt;
        if (this.timer <= 0) this.dmOver('time');
        break;
      case 'br':
        this.timer += dt;      // the clock counts up: how long you have been in there
        this.brTick(dt);
        break;
      case 'mg':
        if (this.mgHost) this.mgHost.tick();
        break;
      case 'end':
        this.timer -= dt;
        if (this.timer <= 0) {
          const win = this.squadScore.findIndex(v => v >= this.settings.winRounds);
          if (win >= 0) this.matchOver(this.sideOf(win), 'score');
          else if (this.round >= RULES.maxRounds) this.matchOver(null, 'draw');
          else {
            if (!this.swapped && this.round === RULES.halftimeAfter) this.halftime();
            this.newRound();
          }
        }
        break;
    }
    this.snapshot();
    for (const p of this.players.values()) p.moved = 0;
  }

  // is the player looking roughly at the bomb? (looking away cancels a defuse)
  lookingAt(p, b) {
    const ex = p.x, ey = p.y + 1.5, ez = p.z;
    const dx = b.x - ex, dy = b.y + 0.15 - ey, dz = b.z - ez;
    const d = Math.hypot(dx, dy, dz) || 1;
    const fx = -Math.sin(p.yaw) * Math.cos(p.pitch), fy = Math.sin(p.pitch), fz = -Math.cos(p.yaw) * Math.cos(p.pitch);
    return (dx * fx + dy * fy + dz * fz) / d > 0.5;
  }

  bombLogic(dt) {
    const b = this.bomb;
    const w = this.world;
    if (b.state === 'dropped') {
      for (const p of this.players.values()) {
        if (p.id === b.droppedBy && performance.now() < (b.dropUntil || 0)) continue;
        if (p.team === 'atk' && p.alive && !p.dummy && Math.hypot(p.x - b.x, p.z - b.z) < 1.2 && Math.abs(p.y - b.y) < 2) {
          Object.assign(b, { state: 'carried', carrier: p.id });
          this.send(p.id, { t: 'toast', text: 'You picked up the bomb' });
          break;
        }
      }
    } else if (b.state === 'carried') {
      const c = this.players.get(b.carrier);
      if (c && c.alive && c.use && w.siteAt(c.x, c.z) && c.moved < 0.3) {
        b.user = c.id;
        b.prog += dt;
        if (b.prog >= RULES.plantTime) {
          const site = w.siteAt(c.x, c.z);
          Object.assign(b, { state: 'planted', carrier: null, x: c.x, y: c.y, z: c.z, site, prog: 0, user: null, timer: RULES.bombTime, planter: c.id });
          if (c.w === 'c4') c.w = this.bestWeapon(c);
          this.roundPlanted = true;
          if (!this.practice) this.phase = 'planted';
          this.addMoney(c, MONEY.plantBonus, 'Planted the bomb');
          this.broadcast({ t: 'planted', site, by: c.id, x: r2(c.x), y: r2(c.y), z: r2(c.z) });
        }
      } else { b.prog = 0; b.user = null; }
    } else if (b.state === 'planted') {
      b.timer -= dt;
      let defuser = null;
      for (const p of this.players.values()) {
        if ((p.team === 'def' || this.practice) && p.alive && !p.dummy && p.use && Math.hypot(p.x - b.x, p.z - b.z) < 2.2
          && Math.abs(p.y - b.y) < 2.2 && p.moved < 0.3 && this.lookingAt(p, b)) {
          if (!defuser || p.id === b.user) defuser = p;
        }
      }
      if (defuser) {
        if (b.user !== defuser.id) { b.user = defuser.id; b.prog = 0; }
        b.prog += dt;
        b.need = defuser.kit ? RULES.defuseKitTime : RULES.defuseTime;
        // a defuse that finishes on the same tick as the explosion still counts
        if (b.prog >= b.need) {
          b.state = 'defused';
          this.broadcast({ t: 'defused', by: defuser.id });
          this.addMoney(defuser, MONEY.defuseBonus, 'Defused the bomb');
          if (this.practice) this.later(3, () => { this.bomb = this.freshBomb(); this.giveBomb(); });
          else this.endRound('def', 'defuse');
          return;
        }
      } else { b.prog = 0; b.user = null; }
      if (b.timer <= 0) this.explode();
    }
  }

  explode() {
    const b = this.bomb;
    b.state = 'exploded';
    this.broadcast({ t: 'explode', x: r2(b.x), y: r2(b.y), z: r2(b.z) });
    const bf = blastField(this.world, b.x, b.y, b.z, RULES.blastMax * 1.6);
    // the shockwave travels outwards, so people further away are hit a moment later
    for (const p of this.players.values()) {
      if (!p.alive || (p.god && p.admin)) continue;
      const dmg = blastDamage(bf, p.x, p.y, p.z, p.armor, RULES);
      if (dmg < 1) continue;
      const delay = Math.min(0.6, Math.hypot(p.x - b.x, p.z - b.z) / 45);
      this.later(delay, () => {
        if (!p.alive) return;
        p.hp = Math.max(0, p.hp - dmg);
        if (!p.dummy) this.send(p.id, { t: 'hurt', hp: p.hp, armor: p.armor, part: 'chest', armored: true, from: [r2(b.x), r2(b.z)], blast: 1 });
        if (p.hp <= 0) this.kill(p, null, 'bomb', false, [b.x, b.y + 0.3, b.z]);
      });
    }
    if (this.practice) this.later(3, () => { this.bomb = this.freshBomb(); this.giveBomb(); });
    else this.endRound('atk', 'bomb');
  }

  snapshot() {
    const ps = [];
    for (const p of this.players.values()) {
      ps.push([p.id, r2(p.x), r2(p.y), r2(p.z), r2(p.yaw), r2(p.pitch), p.alive ? 1 : 0, p.hp, p.w, p.kills, p.deaths,
        p.team === 'atk' ? 0 : p.team === 'def' ? 1 : p.team === 'monster' ? 3 : 2, p.use ? 1 : 0, p.ping, p.armor | 0,
        (p.helmet ? 1 : 0) | (p.kit ? 2 : 0) | (p.light ? 4 : 0) | (p.escaped ? 8 : 0) | (p.alive ? ((p.zm | 0) << 4) | (p.rl ? 64 : 0) | (p.hide != null ? 128 : 0) | (p.rl === 2 ? 256 : 0) : 0), p.money | 0]);
    }
    const b = this.bomb;
    const timeLeft = this.phase === 'planted' || (this.practice && b.state === 'planted') ? b.timer : this.timer;
    this.broadcast({
      t: 'snap', ph: this.phase, tl: r2(Math.max(0, timeLeft)), rd: this.round, sc: [this.score.atk, this.score.def],
      bs: Math.round((performance.now() - (this.roundStart || 0)) / 100) / 10,
      b: [BOMB_STATES.indexOf(b.state), b.carrier, r2(b.x), r2(b.y), r2(b.z), r2(b.prog), b.user, b.site, b.need || RULES.defuseTime],
      p: ps,
    });
  }
}

export { BOMB_STATES, CELL };
