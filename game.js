// The in-game client: rendering, local player, remote players, effects, HUD.
import * as THREE from 'three';
import {
  World, EYE, PLAYER_RADIUS, PLAYER_HEIGHT, GRAVITY, CELL,
  rayVsPlayer, penFactor, blastField, blastDamage, blastDistance,
} from './world.js';
import { resolveMap } from './maps.js';
import { buildMapScene, THEMES } from './mapview.js';
import { WEAPONS, SPOON, U, TOP_SPEED, ACCURATE_SPEED, TAGGING, tagAmount, STARTER_PISTOL, runSpeed, penMetres, patternAt, recoilRecover, itemDef, itemName } from './weapons.js';
import { SprayWall } from './spraywall.js';
import { DEFAULT_CROSSHAIR, crosshairCode, parseCrosshairCode } from './crosshair.js';
import { SKINS as GUN_SKINS, RARITIES, mySkin, otherSkin, skinLook, skinTicket, wantLoadouts } from './skins.js';
import { RULES } from './config.js';
import { makePlayerModel, setModelWeapon, setModelSkin, skinGun, animateModel, modelRecoil, modelSwing, makeViewModel, makeBombModel, makeDropModel, setModelDetail, TEAM_COLORS, makeMonsterModel, animateMonster, hazmatMat, modelDetailHigh } from './models.js';
import { makeGlove, makeCuff, warmGloves } from './gloves.js';
import { makeFigureModel, animateFigure } from './figmodel.js';
import { fuseMesh } from './garprops.js';
import { FlashShadow, FLASH_GLSL } from './flashshadow.js';
import { Ragdolls } from './ragdoll.js';
import { keyMap, keyLabel, reverseMap } from './keys.js';
import { radialTexture } from './textures.js';
import { resolveGraphics } from './graphics.js';
import { skyEnv } from './envmap.js';
import { PostFX } from './post.js';
import { inspectLength, drawPose, swingPose, poseViewModel } from './anim.js';
import * as sfx from './audio.js';
import { Input } from './input.js';
import { Hud, TEAM_NAMES } from './hud.js';
import { BuyMenu } from './buy.js';
import { icon } from './icons.js';
import { BackroomsFX, LOGS } from './brfx.js';
import { BR, wallFace } from './brmap.js';
import { FUSES, GAR } from './garmap.js';
import { CY, floorY, floorOf as cyFloorOf, setTrapOpen } from './cymap.js';
import { houseAt as ghHouseAt, hx as ghx, hz as ghz } from './ghmap.js';
import { GhClient } from './ghplay.js';
import { GhCarts } from './ghcartview.js';
import { CART } from './ghcart.js';
import { keyMesh } from './cyview.js';
import { POOL, poolUnstickSpot } from './poolmap.js';
import { PoolHands, PoolClient, poolTint } from './poolplay.js';
import { FALL_KILL } from './poolhost.js';
import { makeShifterModel, animateShifter, TAKE, takePull } from './shiftmodel.js';
import { MiniClient } from './mgplay.js';
import { MG } from './mghost.js';
import { cheat, SPEED_K } from './adminpanel.js';

const BOMB_STATES = ['none', 'carried', 'dropped', 'planted', 'defused', 'exploded'];
const INTERP_DELAY = 110; // ms
// a skin's name and how rare it is, for the pick-up hint: "Deep Woods (Epic)"
const skinTitle = id => { const s = GUN_SKINS[id], r = s && RARITIES.find(q => q.id === s.rarity); return s ? `${s.name}${r ? ` (${r.name})` : ''}` : ''; };
const TMP = new THREE.Vector3();

// ---- movement tuning (CS-style; 1 game unit = 0.0254 m) ----
const JUMP_V = Math.sqrt(2 * GRAVITY * 54 * U);   // a normal jump reaches ~54 units
const FRICTION = 5.2;
const STOP_SPEED = 80 * U;
const ACCEL = 5.5;
const COUNTER_STRAFE = 2.5;     // extra braking when you press the opposite key
const AIR_ACCEL = 12;
const AIR_CAP = 30 * U;         // air-strafing can only add a little speed per tick
const MAX_SPEED = 1.3 * TOP_SPEED * U;   // hard cap so bunny-hop chains stay short
const WALK = 0.52;
const WADE = 0.72;              // knee-deep canal water (canal map)
const BOOST_R = 0.5;            // stand on a teammate whose head is this close (horizontally)
const STEP_SPEED = 140 * U;     // faster than this on the ground = audible footsteps
const BLAST_SPEED = 45;         // m/s the shockwave travels (matches the server's delay)

function angleLerp(a, b, t) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// 83 → "1:23"
const fmtClock = s => `${Math.floor((s || 0) / 60)}:${String(Math.floor((s || 0) % 60)).padStart(2, '0')}`;

// footsteps (and landings) quieter on these maps: 0.6 = 40 % quieter (owner's request)
const STEP_VOLUME = { outpost: 0.6, flame: 0.6 };

// the Courtyard's arrival (arriveStep): the car starts `depth` m down the shaft and stops after `rise` s; its doors open
// at `doors`; you step `out` m out of it from `step`; look up at the walls `lookUp`…`lookDown`; control at `end` (s)
const ARRIVE = { depth: 8, rise: 2.5, doors: 2.75, step: 3.2, out: 2.8, lookUp: 3.6, lookDown: 4.8, end: 5.7 };
// the Courtyard's figure pulling someone apart (s from the catch; figmodel.js's 'catch' pose keeps the same time):
// lifted between its hands (the chest's middle `high` m up, `reach` m in front of it), torn; on the victim's own
// screen black from `black` until `end`
const RIP = { lift: 0.35, tear: 0.72, black: 0.68, end: 2.4, reach: 0.95, high: 1.55 };

// the ending scene's spot: in the exit doorway
const d0 = (esc) => ({ x: esc.door.x + esc.door.nx * 0.15, z: esc.door.z + esc.door.nz * 0.15 });
const smoothstep = t => t * t * (3 - 2 * t);

export class Game {
  constructor({ transport, myId, roster, map, practice, settings, quality, isHost, onPause, mode, variant, night, doors, notes, key, crossed, gar, cy, gh, arrive, pool, mg, onEscape }) {
    this.transport = transport;
    this.myId = myId;
    this.practice = practice;
    this.settings = settings;
    this.isHost = isHost;
    this.onPause = onPause;
    this.onEscape = onEscape || null;      // (main.js: escaping Level 0 unlocks Level 1)
    this.mapId = map;
    this.dm = mode === 'dm';   // deathmatch: free-for-all, guns free, quick respawns
    this.br = mode === 'br';   // the Backrooms: co-op escape from a random maze, no guns, a monster
    this.world = new World(resolveMap(map, variant));
    this.gar = this.br && this.world.def.theme === 'garage';   // Backrooms Level 1: the garage, and the thing that copies you
    this.pool = this.br && this.world.def.theme === 'pool';    // Backrooms Level 2: the Poolrooms (no creature: water and falls)
    this.cy = this.br && this.world.def.theme === 'courtyard';   // the Courtyard (after Level 1): flats round a tall courtyard, the keys, the trapdoor
    this.gh = this.br && this.world.def.theme === 'greenhills';  // Green Hills (after the Poolrooms): open hills, houses, the door on the farthest hill
    this.mg = mode === 'mg';   // the Minigames (mgplay.js): party games with the floaties, no guns, in the Pool Hall
    this.water = this.world.def.theme === 'pool';             // swimming in deep water (the Poolrooms and the Minigames' pool)
    this.hud = new Hud();
    this.running = true;
    this.paused = false;
    this.clock = 0;

    // ---- renderer (graphics settings: graphics.js) ----
    const G = this.gfx = quality && typeof quality === 'object' ? quality : resolveGraphics(null, !!settings.touch);
    this.night = !!night && this.world.def.theme !== 'backrooms' && !this.mg;     // (the Backrooms deathmatch map has its own baked light; the Minigames are always played by day)
    const usePost = G.ao || G.bloom || G.look || G.aa === 'fxaa';
    this.nativeAA = G.aa === 'msaa' && !usePost;     // (the screen's own MSAA can only be chosen now; applyGraphics uses PostFX's instead)
    this.renderer = new THREE.WebGLRenderer({ antialias: this.nativeAA, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))));
    this.renderer.setSize(window.innerWidth, window.innerHeight, false);   // false: the canvas keeps filling the page (style.css)
    this.renderer.shadowMap.enabled = G.shadows !== 'off';
    this.renderer.shadowMap.type = G.shadows === 'high' || G.shadows === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    this.renderer.autoClear = false;
    setModelDetail(G.modelDetail);
    this.warm = this.br || this.mg ? null : warmGloves(modelDetailHigh());      // (the gloves for every gun, built bit by bit in loop())
    // soft reflections for metal and plastic (guns, gear): a tiny sky-and-sun scene baked once
    if (G.modelDetail !== 'low') this.envMap = skyEnv(this.renderer, { night: this.night });
    this.post = usePost ? new PostFX(this.renderer, { ao: !!G.ao, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    this.canvas = this.renderer.domElement;
    this.canvas.id = 'game-canvas';
    document.getElementById('stage').appendChild(this.canvas);

    this.scene = new THREE.Scene();
    const built = buildMapScene(this.world, this.renderer, G, this.night);
    // (Green Hills' land is kilometres long: a nearer near plane keeps far-off roads off the grass in the depth buffer)
    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, this.gh ? 0.1 : 0.05, Math.max(120, built.far + 40));
    this.camera.rotation.order = 'YXZ';
    this.sky = [];
    built.group.traverse(o => { if (o.userData.sky) this.sky.push(o); });
    this.mapGroup = built.group;
    this.mapUpdate = built.group.userData.update || null;     // flickering lights (Backrooms)
    // doors that open and shut (Backrooms): the host says which are shut
    this.setDoorView = built.group.userData.setDoor || null;
    // (2 = kicked in by the monster: open for good, lying on the floor)
    if (doors) doors.forEach((o, i) => { this.world.setDoor(i, !!o); if (o === 2 && this.world.doors[i]) this.world.doors[i].broken = true; if (this.setDoorView) this.setDoorView(i, !!o, 1, true, o === 2); });
    this.builtMap = built;
    this.pendingNotes = notes;
    // the team shortcuts: where you stand for the red key and for the two switches (the same sums as the host)
    const plan = this.br && this.world.def.br;
    const spot = (r, out) => { const f = wallFace(r.x, r.z, r.wx, r.wz); return { x: f.x + f.nx * out, z: f.z + f.nz * out, fx: f.x, fz: f.z }; };
    this.keySpot = plan && plan.key ? spot(plan.key, 0.55) : null;
    this.switchSpots = plan ? (plan.switches || []).map(s => spot(s, 0.5)) : [];
    this.keyTaken = !!key;
    this.brCrossed = !!crossed;            // someone has crossed the pit hall into the last section (the host says)
    if (built.group.userData.setKey) built.group.userData.setKey(!this.keyTaken);
    // this map's acoustics and background sound
    sfx.setRoom(this.world.def.theme);
    sfx.setStepVolume(STEP_VOLUME[this.mapId] ?? 1);
    // (the Courtyard's arrival scene: its dusk sounds come in once the lift doors have opened: arriveEnd)
    if (!(this.cy && arrive)) sfx.startAmbience(this.world.def.theme, this.night, { x: this.world.width / 2, z: this.world.depth / 2 }, Math.max(this.world.width, this.world.depth) * 0.6);
    this.scene.add(built.group);
    this.scene.fog = built.fog;
    this.billboards = [];
    built.group.traverse(o => { if (o.userData.billboard) this.billboards.push(o); });

    // first-person weapon is drawn in its own pass so it never clips walls
    this.vmScene = new THREE.Scene();
    if (this.envMap) { this.vmScene.environment = this.envMap; this.scene.environment = this.envMap; this.scene.environmentIntensity = 0.6; }
    this.vmCamera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.01, 10);
    this.vmScene.add(new THREE.HemisphereLight('#ffffff', '#776655', this.night ? 0.9 : 1.9));
    const vmSun = new THREE.DirectionalLight(this.night ? '#c8d4f0' : '#fff6e8', this.night ? 0.9 : 2.4);
    vmSun.position.set(1, 2, 1.5);
    const vmFill = new THREE.DirectionalLight('#cfe0ff', this.night ? 0.4 : 0.9);
    vmFill.position.set(-2, 0.5, 0.5);
    this.vmScene.add(vmSun, vmFill);
    this.viewModel = null;
    this.vmKick = 0; this.vmBob = 0; this.vmLand = 0;
    this.flashTex = radialTexture('rgba(255,240,200,1)', 'rgba(255,160,40,0)');
    this.vmFlash = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.vmFlash.visible = false;
    this.muzzleLight = new THREE.PointLight('#ffcc88', 0, 12, 2);
    this.scene.add(this.muzzleLight);

    this.setupEffects();
    this.setupFlashlights();
    // the Backrooms on this screen: snatches, notes, hallucinations, flashlights on the baked walls
    this.fx = this.br ? new BackroomsFX(this, this.builtMap) : null;
    if (this.fx) this.fx.startNotes(this.pendingNotes);
    // dead: the ◀ ▶ buttons under "Watching …" switch who you watch (a tap on a phone, a click on a PC without the mouse lock)
    document.getElementById('spec-prev').onclick = (e) => { e.preventDefault(); if (!this.me.alive) this.cycleSpectate(-1); };
    document.getElementById('spec-next').onclick = (e) => { e.preventDefault(); if (!this.me.alive) this.cycleSpectate(1); };

    // ---- state ----
    this.me = {
      pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, onGround: true,
      alive: false, hp: 100, armor: 0, helmet: false, kit: false, money: 800, team: 'atk',
      inv: { primary: null, secondary: STARTER_PISTOL.atk }, weapon: STARTER_PISTOL.atk,
      melee: null, swingAt: -10, swingStab: false, swingDir: 1,     // the secret spoon (only if the host gives you one)
      ammo: {}, reloading: 0, nextShot: 0, deployUntil: 0, autoReloadAt: 0,
      zoom: 0, rezoom: 0, rezoomAt: 0,
      recoilIdx: 0, recP: 0, recY: 0, fireInacc: 0, lastFire: -10,
      hurtP: 0, hurtY: 0, tag: 0, landPen: 0, landSlow: 0,
      burst: false, burstLeft: 0, burstNext: 0,
      peakY: 0, airTime: 0, jumpAt: -1, landedAt: -1,
      using: false, useCooldown: 0,
      eyeOff: EYE, standingOn: null, mateLast: null,
      deathTime: 0, spectate: null, killedBy: '', stepTimer: 0, clickedEmpty: false, kills: 0, deaths: 0,
    };
    this.round = 0;
    this.phase = 'freeze';
    this.timeLeft = 0;
    this.roundElapsed = 0;
    this.score = [0, 0];
    this.bomb = { state: 'none', carrier: null, x: 0, y: 0, z: 0, prog: 0, user: null, site: null, need: RULES.defuseTime };
    this.bombModel = makeBombModel();
    this.bombModel.visible = false;
    this.scene.add(this.bombModel);
    this.beepTimer = 0;
    this.blast = null;
    this.remotes = new Map();
    this.ragdolls = new Ragdolls(this.scene, this.world);
    if (this.br && !this.gar && !this.pool && !this.cy && !this.gh) this.ragdolls.setCeiling(BR.ceiling);       // (bodies swung about by the tall one stay under it)
    this.drops = new Map();     // id → { kind, w, model, ... }
    this.buyOpen = false;
    this.weaponKills = {};      // kills per gun this match (for account stats)
    this.chatOpen = false;
    this.chatTeam = false;
    this.bindChat();
    this.sendTimer = 0;
    this.shake = 0;
    this.setRoster(roster);

    this.input = new Input(this.canvas, document.getElementById('touch'), settings);
    this.input.onPauseRequest = () => { if (this.running && !this.settings.touch) this.onPause(); };
    // some embedded browsers never lock the mouse: say once how to look around without it
    this.input.onLockError = (hadLock) => { if (this.running && !this.settings.touch && !hadLock) this.hud.lockHint(this.settings.keys); };
    document.body.classList.toggle('touch', !!settings.touch);
    this.hud.prepareRadar(this.world);
    this.hud.show(true);
    this.buyMenu = new BuyMenu(item => this.transport.send({ t: 'buy', item }), item => this.transport.send({ t: 'refund', item }));
    this.closeHandler = () => this.toggleBuy(false);
    document.getElementById('buy-close').addEventListener('click', this.closeHandler);
    this.setViewModel();

    // Keep the picture the size of the screen. Phones don't always say when the screen changed
    // (turning the phone, the address bar sliding away, going full screen), so besides listening
    // for it the game also looks a few times a second (see loop). The canvas itself always fills
    // the page (style.css); only the drawing size is changed here.
    this.onResize = () => {
      const w = Math.max(1, window.innerWidth), h = Math.max(1, window.innerHeight);
      this.viewW = w; this.viewH = h;
      this.renderer.setSize(w, h, false);
      this.camera.aspect = this.vmCamera.aspect = w / h;
      this.camera.updateProjectionMatrix(); this.vmCamera.updateProjectionMatrix();
    };
    this.onResize();
    window.addEventListener('resize', this.onResize);
    window.addEventListener('orientationchange', this.onResize);
    if (window.visualViewport) window.visualViewport.addEventListener('resize', this.onResize);
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    requestAnimationFrame(this.loop);
    // spawn somewhere sensible until the host places us
    const s = this.world.spawns.atk[0] || this.world.spawns.dm[0];
    this.me.pos.x = s.x; this.me.pos.z = s.z;
    this.me.yaw = s && Number.isFinite(s.yaw) ? s.yaw : 0;
    if (this.dm) this.hud.center('Deathmatch', `Everyone for themselves — first to ${RULES.dm.killLimit} kills`, TEAM_COLORS.ffa.css, 4);
    document.body.classList.toggle('br-mode', this.br);
    if (this.gar) {
      const ud = this.builtMap.group.userData;
      // the order so far (a late joiner gets it in the start message): the fuses (which side room each is in, where it
      // lies, whether it is still there, carried or in the box), the power, how far the shutter is wound
      const P = this.world.def.gar;
      this.garSt = { power: !!(gar && gar.power), crank: (gar && gar.crank) || 0, n: (gar && gar.n) || 0, fuses: [] };
      for (const [room, spot, state, holder] of (gar && gar.fuses) || []) {
        const R = P.rooms[room], S = R && R.spots[spot];
        if (!S) continue;
        const f = (R.furn || []).find(o => Math.abs(S.x - (o.x0 + o.x1) / 2) <= (o.x1 - o.x0) / 2 + 0.06 && Math.abs(S.z - (o.z0 + o.z1) / 2) <= (o.z1 - o.z0) / 2 + 0.06);
        this.garSt.fuses.push({ room, spot, state, holder, x: S.x, y: (R.floor ? P.start.y : 0) + S.y, z: S.z, on: S.on, yaw: f ? Math.atan2(f.n[0], f.n[1]) : 0 });
      }
      ud.placeFuses(this.garSt.fuses);
      this.garSt.fuses.forEach((f, i) => ud.showFuse(i, f.state === 0));
      ud.setFuses(this.garSt.n);
      ud.setPower(this.garSt.power);
      this.setupCarry();
      const sh = this.world.doors.find(d => d.lock === 'shutter');
      ud.setShutter(sh && sh.open ? 1 : this.garSt.crank);
      // the one explorer log, by the start
      const L = this.world.def.gar.log;
      this.fx.addNote({ id: -1, wall: true, log: 12, x: L.x + L.nx * 0.012, y: L.y, z: L.z + L.nz * 0.012, nx: L.nx, nz: L.nz, text: LOGS[12].text, name: 'attendant, nights', size: 0.46 });
      ud.onDrip = (x, y, z) => { sfx.playBR('drip', { x, y: y + 0.05, z }, this.occlusion(x, y + 0.3, z), 0.7); if (y < 0.1) this.addRipple(x, z, 0.35, 0.7); };
    }
    if (this.cy) {
      const ud = this.builtMap.group.userData, P = this.world.def.cy;
      // the keys so far (a late joiner gets them in the start message): which room each is in, where it lies, whether it
      // is still there, carried or in the trapdoor; how many are in out of how many; whether the trapdoor is open
      this.cySt = { keys: [], n: (cy && cy.n) || 0, total: (cy && cy.total) || 0, open: !!(cy && cy.open) };
      for (const [room, spot, state, holder] of (cy && cy.keys) || []) {
        const R = P.rooms[room], S = R && R.spots[spot];
        if (S) this.cySt.keys.push({ room, spot, state, holder, x: S.x, y: S.y, z: S.z, on: S.on });
      }
      ud.placeKeys(this.cySt.keys);
      this.cySt.keys.forEach((k, i) => ud.showKey(i, k.state === 0));
      ud.setTrapKeys(this.cySt.n, this.cySt.total);
      if (this.cySt.open) { setTrapOpen(this.world, true); ud.setTrap(1); }
      this.setupCarry(keyMesh);
      // the arrival (owner's design): the lift comes up the shaft into the courtyard, its doors open, everyone steps out
      // and looks up at the walls; ~5.7 s, no control meanwhile, any key or tap skips it after 2 s (arriveStep)
      if (arrive) this.arriveStart();
    }
    if (this.gh) {
      // Green Hills: who is hiding in which closet, which front doors are locked (a late joiner gets them in the start message)
      this.ghHides = new Map((gh && gh.hide) || []);
      this.ghMine = null;
      for (const i of (gh && gh.locks) || []) if (this.world.doors[i]) this.world.doors[i].locked = true;
      // the day and the night, and what comes at night (ghplay.js; the host's clock: ghhost.js)
      this.ghc = new GhClient(this, gh && gh.time);
      // the golf carts (ghcartview.js): where they are, who sits in them, their fuel
      this.carts = new GhCarts(this, gh && gh.carts);
    }
    document.body.classList.toggle('pool-mode', this.pool);
    if (this.pool) {
      // Level 2: no creature, no tasks on screen, no flashlight. Ladders are the way out of deep water.
      this.poolLadders = [...this.world.def.pool.ladders, this.world.def.pool.exit.ladder];
      this.poolHands = new PoolHands(this.vmScene);          // your own arms when you swim or climb
      this.poolc = new PoolClient(this);                     // bridges, valves, the drain, floaties, slides, wet suits
      if (pool) this.poolc.apply(pool);
      this.hud.center('Level 2', 'The Poolrooms', '#bfe9e2', 6);
      // you can jump in here, so on phones the sprint button is its own (the inspect button, held)
      const rb = document.getElementById('btn-inspect');
      rb.innerHTML = icon('run'); rb.setAttribute('aria-label', 'Sprint');
      this.brHintUntil = 12;
    } else if (this.mg) {
      // the Minigames: your arms when you swim, the floaties, the goals, the rounds' HUD (mgplay.js)
      this.poolLadders = [];
      this.poolHands = new PoolHands(this.vmScene);
      this.mgc = new MiniClient(this);
      if (mg) this.mgc.apply(mg);
      this.mgReadyAt = -1;                        // (the host waits for everyone before the first round: see updateHud)
    } else if (this.br) {
      if (this.gar) this.hud.center('Level 1', 'The garage. Stay with the others.', '#e8b46a', 7);
      else if (this.cy) this.hud.center('The Courtyard', '', '#e9c79a', 6);
      else if (this.gh) this.hud.center('Green Hills', '', '#d8f0b0', 6);
      else this.hud.center('The Backrooms', 'Heavy door, key, locked door, pits, levers, exit. Walking is quiet: it hears you sprint.', '#e8dc8a', 7);
      // the jump button becomes a hold-to-sprint button (no jumping in here)
      const jb = document.getElementById('btn-jump');
      jb.innerHTML = icon('run'); jb.setAttribute('aria-label', 'Sprint');
      this.brHintUntil = 14;
    }
  }

  // the loading screen has gone (main.js beginGame): the game is on screen
  onLoaded() { this.loadedAt = performance.now(); }

  // Settings → Graphics changed during a game: apply it now, no need to leave (owner's request). Render scale, FPS cap,
  // anti-aliasing, AO, bloom, picture shaders and effects take effect at once. On the 2v2 / deathmatch maps a change of
  // shadows, textures, view distance or model detail rebuilds the map's picture (a second or so). The Backrooms levels
  // keep their light (it is baked when the level loads, and the doors, fuses, notes… live in it): there only the
  // texture sharpness and how far you can see change.
  applyGraphics(G) {
    const old = this.gfx || {}, R = this.renderer;
    const changed = (k) => String(old[k]) !== String(G[k]);
    this.gfx = G;
    if (changed('renderScale')) R.setPixelRatio(Math.max(0.5, Math.min(3, Math.min(window.devicePixelRatio || 1, 2) * (G.renderScale || 1))));
    if (['ao', 'bloom', 'look', 'aa'].some(changed)) {
      if (this.post) this.post.dispose();
      const msaa = G.aa === 'msaa' && !this.nativeAA;
      const usePost = G.ao || G.bloom || G.look || G.aa === 'fxaa' || msaa;
      this.post = usePost ? new PostFX(R, { ao: !!G.ao, bloom: !!G.bloom, fxaa: G.aa === 'fxaa', msaa: G.aa === 'msaa', look: !!G.look }) : null;
    }
    if (changed('modelDetail')) { setModelDetail(G.modelDetail); if (!this.br && !this.mg) this.warm = warmGloves(modelDetailHigh()); }      // (players and guns made from now on)
    const shadowsChanged = changed('shadows');
    if (shadowsChanged) {
      R.shadowMap.enabled = G.shadows !== 'off';
      R.shadowMap.type = G.shadows === 'high' || G.shadows === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    }
    // (the Backrooms deathmatch map is baked like the Backrooms levels: its doors live in the picture)
    const baked = this.br || this.world.def.theme === 'backrooms';
    if (!baked && ['shadows', 'textures', 'viewDistance', 'modelDetail', 'effects'].some(changed)) this.rebuildMap();
    else if (changed('textures') || changed('viewDistance')) {
      const aniso = { low: 1, medium: 4, high: R.capabilities.getMaxAnisotropy() }[G.textures || 'medium'] || 4;
      this.mapGroup.traverse(o => { const m = o.material; if (m && m.map && m.map.anisotropy !== aniso) { m.map.anisotropy = aniso; m.map.needsUpdate = true; } });
    }
    if (shadowsChanged) {
      // night lamps throw shadows too when shadows are on (2v2 only)
      this.lampShadows = !this.br && R.shadowMap.enabled;
      const lamp = (l) => { if (!l) return; l.castShadow = this.lampShadows; if (this.lampShadows) { l.shadow.mapSize.set(512, 512); l.shadow.bias = -0.0008; l.shadow.normalBias = 0.03; l.shadow.camera.near = 0.3; } };
      lamp(this.myLight);
      for (const f of this.flash.values()) lamp(f.spot);
      // every material works out its shaders again (with or without shadows)
      for (const sc of [this.scene, this.vmScene]) sc.traverse(o => { const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const m of ms) m.needsUpdate = true; });
    }
  }

  // build the (2v2 / deathmatch) map's picture again with the current graphics settings; the collision world stays
  rebuildMap() {
    const oldGroup = this.mapGroup;
    const built = buildMapScene(this.world, this.renderer, this.gfx, this.night);
    this.scene.remove(oldGroup);
    if (oldGroup.userData.dispose) oldGroup.userData.dispose();
    oldGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    this.scene.add(built.group);
    this.scene.fog = built.fog;
    this.builtMap = built;
    this.mapGroup = built.group;
    this.mapUpdate = built.group.userData.update || null;
    this.setDoorView = built.group.userData.setDoor || null;
    this.sky = [];
    this.billboards = [];
    built.group.traverse(o => { if (o.userData.sky) this.sky.push(o); if (o.userData.billboard) this.billboards.push(o); });
    this.camera.far = Math.max(120, built.far + 40);
    this.camera.updateProjectionMatrix();
  }

  destroy() {
    if (this.sprayWall) { this.sprayWall.dispose(); this.sprayWall = null; }
    this.running = false;
    document.body.classList.remove('br-mode', 'pool-mode');
    // (Level 1's own HUD bits)
    if (this.gar) { this.closeRing(false); for (const id of ['br-mates', 'br-carry']) document.getElementById(id).classList.add('hidden'); }
    if (this.cy) { this.arriveListen(false); document.body.classList.remove('cy-arrive'); document.getElementById('br-carry').classList.add('hidden'); }
    if (this.gh) { document.getElementById('gh-closet').classList.add('hidden'); document.getElementById('btn-lock').classList.add('hidden'); if (this.ghc) this.ghc.destroy(); if (this.carts) this.carts.destroy(); document.getElementById('gh-fuel').classList.add('hidden'); }
    if (this.pool) { const rb = document.getElementById('btn-inspect'); rb.innerHTML = icon('search'); rb.setAttribute('aria-label', 'Inspect weapon'); }
    if (this.builtMap && this.builtMap.group.userData.dispose) this.builtMap.group.userData.dispose();
    if (this.br && !this.pool) { const jb = document.getElementById('btn-jump'); jb.innerHTML = icon('jump'); jb.setAttribute('aria-label', 'Jump'); }
    if (this.fx) this.fx.destroy();
    if (this.poolc) this.poolc.destroy();
    if (this.mgc) this.mgc.destroy();
    document.getElementById('spec-bar').classList.add('hidden');
    document.getElementById('spec-prev').onclick = document.getElementById('spec-next').onclick = null;
    sfx.stopAmbience();
    this.cancelReloadSfx();
    this.closeChat();
    document.getElementById('chat-box').removeEventListener('submit', this.chatHandlers.submit);
    document.getElementById('chat-input').removeEventListener('keydown', this.chatHandlers.key);
    document.getElementById('chat-mode').removeEventListener('click', this.chatHandlers.mode);
    document.getElementById('chat-close').removeEventListener('click', this.chatHandlers.close);
    document.getElementById('btn-chat').removeEventListener('touchend', this.chatHandlers.tap);
    document.getElementById('chat-feed').replaceChildren();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onResize);
    if (window.visualViewport) window.visualViewport.removeEventListener('resize', this.onResize);
    this.input.destroy();
    document.getElementById('buy-close').removeEventListener('click', this.closeHandler);
    this.buyMenu.update({ open: false });
    this.buyMenu.destroy();
    this.hud.blastPreview(null);
    this.ragdolls.clear();
    if (this.post) this.post.dispose();
    if (this.envMap) this.envMap.dispose();
    this.renderer.dispose();
    this.canvas.remove();
    this.hud.show(false);
    this.hud.scope(false);
    document.body.classList.remove('touch');
  }

  ammoOf(id) {
    if (!WEAPONS[id]) return { mag: 0, res: 0 };   // bomb
    if (!this.me.ammo[id]) this.me.ammo[id] = { mag: WEAPONS[id].mag, res: WEAPONS[id].reserve };
    return this.me.ammo[id];
  }

  // can I hold this item right now?
  owns(id) {
    const me = this.me;
    if (id === 'c4') return this.bomb.state === 'carried' && this.bomb.carrier === this.myId;
    return !!id && (id === me.inv.primary || id === me.inv.secondary || id === me.melee);
  }

  // the gun skin a player has on this gun (skins.js): mine from my loadout, others' from the database by their ticket.
  // A gun they picked up keeps the look of whoever bought it (gs, from the roster: { slot: [gun, that person's ticket] })
  skinOf(who, weapon) {
    if (!who || !weapon) return null;
    const g = who.gs && WEAPONS[weapon] && who.gs[WEAPONS[weapon].slot];
    if (g && g[0] === weapon) return this.ticketSkin(g[1], weapon);
    if (who === this.me || who.id === this.myId) return mySkin(weapon);
    return who.bot ? null : otherSkin(who.sk, weapon);
  }
  ticketSkin(ticket, weapon) { return !ticket ? null : ticket === skinTicket() ? mySkin(weapon) : otherSkin(ticket, weapon); }
  // everyone whose skins can be seen: the players', and those of the guns lying about or picked up (their owner may have left)
  askSkins() {
    const t = [];
    for (const r of this.roster || []) { if (r.sk) t.push(r.sk); for (const k in r.gs || {}) if (r.gs[k][1]) t.push(r.gs[k][1]); }
    for (const d of this.drops.values()) if (d.sk) t.push(d.sk);
    wantLoadouts(t);
  }
  vmKeyOf(V, team) { return V.weapon + '|' + team + '|' + (this.skinOf(V, V.weapon) || ''); }

  setViewModel(weapon = this.me.weapon, team = this.me.team, who = this.me) {
    if (this.viewModel) this.vmScene.remove(this.viewModel);
    const skin = this.skinOf(who, weapon);
    this.vmKey = weapon + '|' + team + '|' + (skin || '');
    this.viewModel = makeViewModel(weapon, team);
    if (skin) skinGun(this.viewModel.userData.gun, skinLook(skin));
    this.viewModel.scale.setScalar(0.85);
    // the muzzle flash rides on the gun's muzzle point (so it follows reload / recoil motion)
    this.viewModel.userData.muzzle.add(this.vmFlash);
    this.vmFlash.position.set(0, 0, -0.02);
    this.vmFlash.scale.setScalar(0.42);
    this.vmScene.add(this.viewModel);
  }

  // ---------- roster / remotes ----------
  setRoster(roster) {
    this.roster = roster;
    const ids = new Set();
    for (const r of roster) {
      ids.add(r.id);
      if (r.id === this.myId) {
        if (this.me.team !== r.team) { this.me.team = r.team; this.setViewModel(); }
        this.mapCol = r.mc;
        this.me.gs = r.gs || null;
        continue;
      }
      let rem = this.remotes.get(r.id);
      // (a new team: a new uniform. The model's own team too: the Minigames change teams each round, and a snapshot may have
      //  told us the new team before the roster did)
      if (rem && (rem.team !== r.team || (rem.model && rem.model.team && rem.model.team !== r.team && r.team !== 'monster'))) { if (rem.model) this.scene.remove(rem.model.root); rem = null; this.remotes.delete(r.id); }
      if (!rem) {
        rem = {
          id: r.id, name: r.name, team: r.team, dummy: r.dummy, buf: [], alive: false, hp: 100, w: STARTER_PISTOL[r.team] || 'glock',
          kills: 0, deaths: 0, rp: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 }, model: null, stepTimer: 0, deadT: 0, use: 0,
          armor: 0, money: 0, vy: 0, fallFrom: null, speed: 0, vel: { x: 0, y: 0, z: 0 },
        };
        this.remotes.set(r.id, rem);
      }
      rem.name = r.name;
      rem.bot = !!r.bot;
      rem.mapCol = r.mc;
      if (rem.xhCode !== r.xh) { rem.xhCode = r.xh; rem.xh = r.xh ? parseCrosshairCode(r.xh) : null; }
      rem.sk = r.bot ? null : (r.sk || null);
      rem.gs = r.gs || null;
      if (!rem.model && r.team === 'monster') {
        rem.model = this.gar ? makeShifterModel(this.builtMap.group.userData) : this.cy ? makeFigureModel() : makeMonsterModel();
        rem.model.root.visible = false;
        this.scene.add(rem.model.root);
      }
      if (!rem.model) {
        // the Backrooms: hazmat suits, with the name on the back instead of a tag over the head
        rem.model = this.br ? makePlayerModel(r.team, r.name, false, 'hazmat') : makePlayerModel(r.team, r.name, this.mg || this.isMate(r));
        if (this.water) { rem.model.root.traverse(o => o.layers.enable(this.builtMap.group.userData.castLayer)); poolTint(rem.model.root); }      // (they throw shadows in the sun, and are seen through the water)
        rem.model.root.visible = false;
        this.scene.add(rem.model.root);
      }
    }
    for (const [id, rem] of this.remotes) {
      if (!ids.has(id)) { this.scene.remove(rem.model.root); this.remotes.delete(id); }
    }
    // what everyone has equipped (asked from the database; again for a newcomer, and once a minute)
    this.askSkins();
    // teammates' name tags depend on our team
    for (const rem of this.remotes.values()) {
      if (rem.model.monster || this.br) continue;
      const shouldLabel = this.mg || this.isMate(rem);
      if (!!rem.model.label !== shouldLabel) {
        this.scene.remove(rem.model.root);
        rem.model = makePlayerModel(rem.team, rem.name, shouldLabel);
        if (this.water) { rem.model.root.traverse(o => o.layers.enable(this.builtMap.group.userData.castLayer)); poolTint(rem.model.root); }
        this.scene.add(rem.model.root);
      }
    }
  }

  // name of the key bound to an action, for on-screen hints
  key(action) { return keyLabel(keyMap(this.settings.keys)[action]); }

  // ---------- chat ----------
  bindChat() {
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input'), mode = document.getElementById('chat-mode');
    this.chatHandlers = {
      submit: (e) => {
        e.preventDefault();
        const text = input.value.trim();
        if (text) this.transport.send({ t: 'chat', text: text.slice(0, 100), team: this.chatTeam });
        this.closeChat();
      },
      key: (e) => { if (e.key === 'Escape') { e.preventDefault(); this.closeChat(); } e.stopPropagation(); },
      mode: () => { this.chatTeam = !this.chatTeam; this.syncChatMode(); input.focus(); },
      close: () => this.closeChat(),
      // phones only open the keyboard when focus happens during the tap itself, so the 💬 button
      // focuses the box on touchend (the game loop opening it a frame later is too late)
      tap: () => { if (!this.chatOpen) this.openChat(false); input.focus(); },
    };
    box.addEventListener('submit', this.chatHandlers.submit);
    input.addEventListener('keydown', this.chatHandlers.key);
    mode.addEventListener('click', this.chatHandlers.mode);
    document.getElementById('chat-close').addEventListener('click', this.chatHandlers.close);
    document.getElementById('btn-chat').addEventListener('touchend', this.chatHandlers.tap);
  }

  syncChatMode() {
    const mode = document.getElementById('chat-mode');
    const team = this.chatTeam && !this.dm;
    mode.textContent = team ? 'TEAM' : 'ALL';
    mode.classList.toggle('team', team);
  }

  openChat(team) {
    if (this.chatOpen) return;
    this.chatOpen = true;
    this.chatTeam = !!team;
    this.syncChatMode();
    this.input.held.clear(); this.input.updateMove(); this.input.fire = false;
    if (!this.settings.touch) this.input.releaseForMenu();
    const box = document.getElementById('chat-box'), input = document.getElementById('chat-input');
    box.classList.remove('hidden');
    input.value = '';
    input.placeholder = this.settings.touch ? 'Say something…' : 'Say something… (Enter to send, Esc to cancel)';
    input.focus();
    setTimeout(() => input.focus(), 0);
  }

  closeChat() {
    if (!this.chatOpen) return;
    this.chatOpen = false;
    const input = document.getElementById('chat-input');
    input.blur();
    document.getElementById('chat-box').classList.add('hidden');
    if (!this.settings.touch && !this.paused && !this.buyOpen) this.input.requestLock();
  }

  // is this remote player on my team? (nobody is in deathmatch)
  isMate(r) { return !this.dm && r.team === this.me.team && !r.dummy; }

  playerById(id) {
    if (id === this.myId) return { id, name: this.settings.name, team: this.me.team };
    const r = this.remotes.get(id);
    return r ? { id, name: r.name, team: r.team } : { id, name: '?', team: 'atk' };
  }

  // ---------- network messages ----------
  onMessage(m) {
    switch (m.t) {
      case 'snap': return this.onSnap(m);
      case 'roster': return this.setRoster(m.roster);
      case 'round': return this.onRound(m);
      case 'spawn': if (this.gh) this.ghOut(); return this.onSpawn(m);
      // Green Hills: someone hid in a closet / came out of one; a front door locked or unlocked
      case 'hide': case 'unhide': return this.ghHideMsg(m);
      case 'ghTime': if (this.ghc) this.ghc.onTime(m); return;
      case 'ghm': if (this.ghc) this.ghc.onMons(m.m); return;
      // Green Hills' golf carts: someone got in or out; where the moving ones are now
      case 'cartSeat': if (this.carts) this.carts.onSeat(m); return;
      case 'carts': if (this.carts) this.carts.onMove(m.c); return;
      case 'cartBoom': return this.cartBoom(m);
      case 'lock': {
        const d = this.world.doors[m.i];
        if (!d) return;
        d.locked = !!m.on;
        sfx.playDoor({ x: d.cx, y: (d.y || 0) + 1.1, z: d.cz }, 'bolt', this.occlusion(d.cx, (d.y || 0) + 1.1, d.cz));
        return;
      }
      case 'inv': return this.onInv(m);
      case 'income':
        this.hud.income(m.items);
        if (Number.isFinite(m.money)) this.me.money = m.money;
        return;
      case 'phase':
        if (m.phase === 'live') {
          this.hud.center('GO!', this.me.team === 'atk' ? 'Plant the bomb at the site' : 'Defend the site', '#fff', 1.6);
          sfx.playChime(true);
        }
        return;
      case 'spotted':
        // the monster has seen you
        this.shake = Math.min(1.2, this.shake + 0.8);
        if (this.cy) { for (const r of this.remotes.values()) if (r.id === 'monster') sfx.playBR('figSee', { x: r.rp.x, y: r.rp.y + 2.4, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 2, r.rp.z), 1.4); }
        else if (!this.gar) for (const r of this.remotes.values()) if (r.id === 'monster') sfx.playScreech({ x: r.rp.x, y: r.rp.y + 2.4, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 2, r.rp.z));
        this.hud.center('', 'It has seen you — RUN', '#ff6b4a', 2);
        return;
      case 'snatch': case 'note': case 'lure': case 'dropBody': case 'hangBody':
        if (this.fx) this.fx.onMessage(m);
        return;
      case 'power': {
        // Level 1: the fourth fuse is in, the breaker goes over and the white tubes come on
        if (!this.gar) return;
        this.garSt.power = true;
        this.builtMap.group.userData.setPower(true);
        const f = this.world.def.gar.fuse;
        sfx.playBR('power', { x: f.x, y: f.y + 1.3, z: f.z }, 0, 1.6);
        this.hud.center('', m.id === this.myId ? 'The power is back' : `${m.name} got the power back on`, '#cfe6ff', 4);
        return;
      }
      case 'keyTake': case 'keyIn': case 'keyBack': {
        // the Courtyard: a key taken from its room, put in the trapdoor, or back where it was found (its carrier was caught)
        if (!this.cy) return;
        const k = this.cySt.keys[m.i], ud = this.builtMap.group.userData, T = this.world.def.cy.trap;
        if (!k) return;
        if (m.t === 'keyTake') {
          k.state = 1; k.holder = m.id; ud.showKey(m.i, false);
          if (Math.hypot(k.x - this.me.pos.x, k.z - this.me.pos.z) < 20) sfx.playBR('keyPick', { x: k.x, y: k.y, z: k.z }, this.occlusion(k.x, k.y, k.z), 0.9);
        } else if (m.t === 'keyBack') { k.state = 0; k.holder = null; ud.showKey(m.i, true); }
        else {
          k.state = 2; k.holder = null; this.cySt.n = m.n; ud.setTrapKeys(m.n, this.cySt.total);
          const at = { x: (T.x0 + T.x1) / 2, y: 0.2, z: (T.z0 + T.z1) / 2 };
          sfx.playBR('keyIn', at, this.occlusion(at.x, 0.5, at.z), 1.1);
        }
        return;
      }
      case 'trap': {
        // every key is in: the bolts shoot back and the trapdoor swings up (its square is a hole now: drop through it)
        if (!this.cy) return;
        const T = this.world.def.cy.trap, at = { x: (T.x0 + T.x1) / 2, y: 0.3, z: (T.z0 + T.z1) / 2 };
        this.cySt.open = true; setTrapOpen(this.world, true); this.trapAnim = this.clock;
        sfx.playBR('trapOpen', at, this.occlusion(at.x, 0.6, at.z), 1.3);
        if (Math.hypot(at.x - this.me.pos.x, at.z - this.me.pos.z) < 14) this.shake = Math.max(this.shake, 0.5);
        return;
      }
      case 'fuseTake': case 'fuseIn': case 'fuseBack': {
        // Level 1: a fuse taken from its room, put in the box, or back where it was found (its carrier was taken)
        if (!this.gar) return;
        const f = this.garSt.fuses[m.i], ud = this.builtMap.group.userData;
        if (!f) return;
        if (m.t === 'fuseTake') { f.state = 1; f.holder = m.id; ud.showFuse(m.i, false); if (Math.hypot(f.x - this.me.pos.x, f.z - this.me.pos.z) < 20) sfx.playBR('fusePick', { x: f.x, y: f.y, z: f.z }, this.occlusion(f.x, f.y, f.z), 0.9); }
        else if (m.t === 'fuseBack') { f.state = 0; f.holder = null; ud.showFuse(m.i, true); }
        else {
          f.state = 2; f.holder = null; this.garSt.n = m.n; ud.setFuses(m.n);
          const F = this.world.def.gar.fuse;
          sfx.playBR('fuseIn', { x: F.x, y: F.y + 1.35, z: F.z + 0.2 }, this.occlusion(F.x, F.y + 1.35, F.z + 0.4), 1.1);
        }
        return;
      }
      case 'crank': case 'crankSlip': {
        // the shutter wound up a turn (anyone's good press), or slipping back (someone's mistake: a loud clank)
        if (!this.gar) return;
        const c = this.world.def.gar.crank, ud = this.builtMap.group.userData, at = { x: c.x, y: c.y + 1.1, z: c.z + 0.3 }, occ = this.occlusion(c.x, c.y + 1.2, c.z + 0.5);
        this.garSt.crank = m.p;
        ud.setShutter(m.p);
        if (m.t === 'crank') { this.garSt.crankBy = m.by; this.garSt.crankAt = this.clock; sfx.playBR('ratchet', at, occ, 1.2); ud.crankTurn(1); }
        else {
          sfx.playBR('crankSlip', at, occ, m.miss ? 1.1 : 1.6); ud.crankTurn(-1);
          if (m.id === this.myId) { this.shake = Math.min(1.2, this.shake + (m.miss ? 0.3 : 0.6)); if (this.ring) this.ring.flash = { ok: 0, miss: !!m.miss, at: performance.now() }; }
        }
        return;
      }
      case 'crankRing':
        // the host opened my ring at the crank (its beat starts now), or shut it
        if (!this.gar) return;
        if (m.off) { this.closeRing(false); return; }
        this.ring = { t0: performance.now(), zone: m.zone, w: m.w, lap: m.lap, turns: m.turns, flash: null, pressAt: -9e9 };
        return;
      case 'crankTap':
        if (this.ring && m.ok) this.ring.flash = { ok: 1, at: performance.now() };
        return;
      case 'door': {
        const d = this.world.doors[m.i];
        if (!d) return;
        this.world.setDoor(m.i, m.open);
        if (m.broken) d.broken = true;
        // shut on me while I stood in the doorway: I'm pushed out to the side I was more on
        if (!m.open && this.me.alive && this.world.pushOutOfDoor(m.i, this.me.pos)) { this.me.vel.x = this.me.vel.z = 0; }
        if (this.setDoorView) this.setDoorView(m.i, m.open, m.swing, false, !!m.broken);
        sfx.playDoor({ x: d.cx, y: (d.y || 0) + 1.2, z: d.cz }, m.broken || m.forced ? 'break' : m.open ? 'open' : 'shut', this.occlusion(d.cx, (d.y || 0) + 1.2, d.cz));
        if (m.broken && Math.hypot(d.cx - this.me.pos.x, d.cz - this.me.pos.z) < 8) this.shake = Math.min(1.5, this.shake + 0.9);
        return;
      }
      case 'switch': {
        // someone pulled one of the two switches: its lamp goes green for 2 s
        if (this.builtMap && this.builtMap.group.userData.setSwitch) this.builtMap.group.userData.setSwitch(m.i, this.clock);
        const s = this.switchSpots[m.i];
        if (s && Math.hypot(s.fx - this.me.pos.x, s.fz - this.me.pos.z) < 12) sfx.playClick();
        return;
      }
      case 'boost': {
        if (m.end) { this.boostMe = null; return; }
        if (m.climber === this.myId || m.lifter === this.myId) this.boostMe = { t0: this.clock, dur: m.dur || 2.6, x: m.x, z: m.z, climber: m.climber === this.myId };
        return;
      }
      case 'key': {
        this.keyTaken = true;
        if (this.builtMap && this.builtMap.group.userData.setKey) this.builtMap.group.userData.setKey(false);
        if (m.id === this.myId) this.me.key = true;
        this.hud.center('', m.id === this.myId ? 'You have the key: find the locked door' : `${m.name} got the key`, '#e8c873', 3);
        sfx.playClick();
        return;
      }
      case 'crossed': {
        this.brCrossed = true;
        return;
      }
      case 'keyBack': {
        this.keyTaken = false; this.me.key = false;
        if (this.builtMap && this.builtMap.group.userData.setKey) this.builtMap.group.userData.setKey(true);
        this.hud.center('', 'The key is back up on its shelf', '#e8c873', 3);
        return;
      }
      case 'doorRattle': {
        const d = this.world.doors[m.i];
        if (d) sfx.playDoor({ x: d.cx, y: 1.2, z: d.cz }, 'rattle', this.occlusion(d.cx, 1.2, d.cz));
        return;
      }
      case 'doorKick': {
        // it is kicking a shut door in: a boom, the door jumping in its frame
        const d = this.world.doors[m.i];
        if (!d) return;
        const ky = (d.y || 0) + 1.2;
        sfx.playDoor({ x: d.cx, y: ky, z: d.cz }, 'kick', this.occlusion(d.cx, ky, d.cz));
        if (this.builtMap && this.builtMap.group.userData.kickDoor) this.builtMap.group.userData.kickDoor(m.i, m.swing || 1);
        if (Math.hypot(d.cx - this.me.pos.x, d.cz - this.me.pos.z) < 7) this.shake = Math.min(1.2, this.shake + 0.5);
        return;
      }
      case 'pool': if (this.poolc) this.poolc.apply(m.s); return;
      case 'mg': if (this.mgc) this.mgc.apply(m.s); return;
      case 'mgfx': if (this.mgc) this.mgc.fx(m); return;
      case 'pfx': if (this.poolc) this.poolc.fx(m); return;
      case 'slide': if (this.poolc) this.poolc.remoteSlide(m); return;
      case 'escaped':
        if (m.id === this.myId) {
          this.me.alive = false; this.me.escaped = true; this.me.deathTime = performance.now();
          sfx.playEscape();
          // the ending: you walk up to the door and into the white, then your time (updateCamera plays it)
          const ex = this.world.exit;
          if (!this.gar && !this.pool && !this.cy && !this.gh && this.onEscape) this.onEscape(0);      // out of Level 0: Level 1 is unlocked for me
          if (m.hatch && this.pool) {
            // the Poolrooms' ending: up the last rungs into the white light; the water's sounds give way to wind and birds
            this.escapeScene = { t0: this.clock, x: this.me.pos.x, y: this.me.pos.y, z: this.me.pos.z, yaw: this.me.yaw, pitch: this.me.pitch, hatch: true, delay: 0.2, door: { x: this.me.pos.x, z: this.me.pos.z, nx: 0, nz: 1 } };
            document.getElementById('br-escape-time').textContent = `${fmtClock(m.time)} in the Poolrooms`;
            sfx.stopAmbience();
            setTimeout(() => { if (this.running) sfx.startAmbience('poolout', false, { x: this.me.pos.x, z: this.me.pos.z }, 30); }, 600);
            if (this.onEscape) this.onEscape(2);
          } else if (m.lift && this.gar) {
            if (this.onEscape) this.onEscape(1);      // out of Level 1: the Poolrooms are unlocked for me
            // Level 1's ending: you step into the lift and turn round, its doors shut, it rides up, then the white
            const L = this.world.def.gar.lift;
            this.escapeScene = { t0: this.clock, x: this.me.pos.x, z: this.me.pos.z, yaw: this.me.yaw, pitch: this.me.pitch, lift: true, y: L.y, delay: 2.4, door: { x: (L.x0 + L.x1) / 2, z: (L.z0 + L.z1) / 2 - 0.3, nx: 0, nz: 1 } };
            document.getElementById('br-escape-time').textContent = `${fmtClock(m.time)} in the garage`;
            sfx.playBR('liftRide', null, 0, 1.2);
          } else if (m.trap && this.cy) {
            // the Courtyard's ending: you drop through the trapdoor into the dark, look up at its square of dusk light
            // shrinking away above you, then the white
            const T = this.world.def.cy.trap;
            this.escapeScene = { t0: this.clock, x: this.me.pos.x, y: Math.max(0, this.me.pos.y), z: this.me.pos.z, yaw: this.me.yaw, pitch: this.me.pitch, trap: true, delay: 0.4, door: { x: (T.x0 + T.x1) / 2, z: (T.z0 + T.z1) / 2, nx: 0, nz: 1 } };
            document.getElementById('br-escape-time').textContent = `${fmtClock(m.time)} in the Courtyard`;
            if (this.onEscape) this.onEscape(3);      // out of the Courtyard: its tick in the Level choosers
          } else if (m.door && this.gh && ex) {
            // Green Hills' ending: you step into the doorway on the hilltop, turn round for a last look back over the hills,
            // then the white (the door shuts behind you on everyone else's screen)
            this.escapeScene = { t0: this.clock, x: this.me.pos.x, z: this.me.pos.z, y: ex.y, yaw: this.me.yaw, pitch: this.me.pitch, door: ex };
            document.getElementById('br-escape-time').textContent = `${fmtClock(m.time)} in Green Hills`;
            if (this.onEscape) this.onEscape(5);      // out of Green Hills: its tick in the Level choosers
          } else if (ex) {
            this.escapeScene = { t0: this.clock, x: this.me.pos.x, z: this.me.pos.z, yaw: this.me.yaw, pitch: this.me.pitch, door: ex };
            document.getElementById('br-escape-time').textContent = `${fmtClock(m.time)} in the Backrooms`;
          } else this.hud.center('You escaped!', `${fmtClock(m.time)} in the Backrooms`, '#9dffb5', 5);
        } else this.hud.center('', this.pool ? `${m.name} climbed out into the light` : this.gar ? `${m.name} took the lift` : this.cy ? `${m.name} dropped through the trapdoor` : this.gh ? `${m.name} went through the door` : `${m.name} found the exit and escaped!`, '#9dffb5', 3);
        return;
      case 'shot': return this.onRemoteShot(m);
      case 'swing': return this.onRemoteSwing(m);
      case 'drops': return this.onDrops(m);
      case 'hit':
        this.hud.hitmarker(m.head, m.kill);
        if (m.kill && !m.mate) sfx.playKill(m.head, m.helm); else sfx.playHit(m.head, m.helm);      // body / bare head / helmet each sound different
        if (this.practice) this.hud.damagePop(m.dmg, m.head);
        if (m.mate) this.hud.center('', 'Careful — that\'s your teammate!', '#ff6b4a', 1.2);
        return;
      case 'hurt': return this.onHurt(m);
      case 'kill': return this.onKill(m);
      case 'chat':
        if (this.settings.showChat !== false) this.hud.chatLine(m, this.me.team);
        sfx.playClick();
        return;
      case 'bombDrop':
        if (this.me.team === 'atk' && m.by !== this.myId) this.hud.center('', 'The bomb was dropped', '#ffb347', 2);
        if (m.from) this.bombThrow = { from: m.from, to: [m.x, m.y, m.z], t: 0 };
        sfx.playDrop(m.from ? { x: m.x, y: m.y, z: m.z } : null);
        return;
      case 'planted': {
        this.hud.center('Bomb planted', `Site ${m.site} — ${this.me.team === 'def' ? 'defuse it!' : 'defend it!'}`, '#ff6b4a', 3);
        sfx.playChime(false);
        this.bomb.state = 'planted'; this.bomb.x = m.x; this.bomb.y = m.y; this.bomb.z = m.z;
        this.prepareBlast();
        return;
      }
      case 'defused':
        this.hud.center('Bomb defused', '', TEAM_COLORS.def.css, 3);
        this.clearBlast();
        return;
      case 'explode': return this.onExplode(m);
      case 'roundEnd': {
        const mine = m.winner === this.me.team;
        const reasons = { elim: 'Enemy team eliminated', time: 'Time ran out', bomb: 'The bomb exploded', defuse: 'The bomb was defused' };
        this.hud.center(`${TEAM_NAMES[m.winner]} win the round`, reasons[m.reason] || '', TEAM_COLORS[m.winner].css, 5);
        this.score = [m.score.atk, m.score.def];
        sfx.playChime(mine);
        return;
      }
      case 'halftime':
        this.score = [m.score.atk, m.score.def];
        this.hud.center('Switching sides', `You are now ${TEAM_NAMES[this.me.team] || ''} — money reset to $800`.trim(), '#fff', 5);
        this.me.ammo = {};
        sfx.playChime(true);
        return;
      case 'snapScore':
        this.score = [m.score.atk, m.score.def];
        this.round = m.round;
        this.me.alive = false;
        this.me.deathTime = performance.now() - 5000;
        if (m.now) this.hud.center('Joined the match', 'Buy time: get ready', '#fff', 3);
        else this.hud.center('Joined mid-round', 'You will spawn next round', '#fff', 4);
        return;
    }
  }

  onSnap(m) {
    this.phase = m.ph;
    this.timeLeft = m.tl;
    this.timeLeftAt = performance.now();
    this.score = m.sc;
    this.roundElapsed = m.bs;
    const now = performance.now();
    for (const p of m.p) {
      const [id, x, y, z, yaw, pitch, alive, hp, w, kills, deaths, teamIdx, use, ping, armor, flags, money] = p;
      if (id === this.myId) {
        this.me.hp = hp;
        this.me.kills = kills; this.me.deaths = deaths; this.me.ping = ping;
        this.me.armor = armor || 0; this.me.helmet = !!(flags & 1); this.me.kit = !!(flags & 2);
        if (Number.isFinite(money)) this.me.money = money;
        if (!alive && this.me.alive) { this.me.alive = false; this.me.deathTime = now; }
        this.me.escaped = !!(flags & 8);
        continue;
      }
      const r = this.remotes.get(id);
      if (!r) continue;
      const last = r.buf[r.buf.length - 1];
      if (last && Math.hypot(last.x - x, last.z - z) > 6) r.buf.length = 0;
      r.buf.push({ t: now, x, y, z, yaw, pitch });
      if (r.buf.length > 30) r.buf.shift();
      if (r.alive && !alive) r.deadT = now;
      if (!r.alive && alive) this.ragdolls.remove(id);   // respawned (practice)
      r.alive = !!alive; r.hp = hp; r.w = w; r.kills = kills; r.deaths = deaths; r.use = use; r.ping = ping;
      r.armor = armor || 0; r.money = money;
      r.light = !!(flags & 4);
      r.zm = (flags >> 4) & 3; r.rl = flags & 256 ? 2 : flags & 64 ? 1 : 0;     // zoomed in (scope level) / reloading (2 = from empty)
      r.team = teamIdx === 0 ? 'atk' : teamIdx === 1 ? 'def' : teamIdx === 3 ? 'monster' : 'ffa';
      r.escaped = !!(flags & 8);
      r.hidden = !!(flags & 128);       // (Green Hills: hiding in a closet: not seen)
    }
    const [bs, carrier, bx, by, bz, prog, user, site, need] = m.b;
    Object.assign(this.bomb, { state: BOMB_STATES[bs], carrier, x: bx, y: by, z: bz, prog, user, site, need: need || RULES.defuseTime });
    // lost the bomb (dropped or planted) while holding it
    if (this.me.weapon === 'c4' && !this.owns('c4')) this.equip(this.bestWeapon(), true);
  }

  bestWeapon() { return this.me.inv.primary || this.me.inv.secondary || STARTER_PISTOL[this.me.team]; }

  onRound(m) {
    this.round = m.round;
    this.phase = 'freeze';
    this.roundElapsed = 0;
    this.score = [m.score.atk, m.score.def];
    const sp = m.spawns[this.myId];
    for (const r of this.remotes.values()) { r.buf.length = 0; r.alive = !!m.spawns[r.id]; if (r.model) r.model.root.visible = false; }
    this.ragdolls.clear();
    this.bombThrow = null;
    if (sp) {
      this.placeMe(sp[0], sp[1], sp[2], sp[3]);
    } else {
      this.me.alive = false;
      this.me.deathTime = performance.now() - 5000;
    }
    this.bomb.state = 'none';
    this.clearBlast();
    const buyKey = this.settings.touch ? 'Tap [[cart]] to buy' : `Press ${this.key('buy')} to buy`;
    this.hud.center(`Round ${m.round}`, m.carrier === this.myId ? `You have the bomb [[bomb]] · ${buyKey}` : buyKey, '#fff', 3);
    this.toggleBuy(false);
  }

  onSpawn(m) {
    this.round = m.rd;
    this.placeMe(m.x, m.y, m.z, m.yaw);
  }

  onInv(m) {
    const me = this.me;
    const bought = this.buyOpen && m.fresh && m.fresh.length;
    me.inv = m.inv; me.money = m.money; me.armor = m.armor; me.helmet = m.helmet; me.kit = m.kit;
    // the first time the spoon turns up in a game, remind its owner how to pull it out
    if (m.melee && !me.melee && !this.spoonHinted) { this.spoonHinted = true; this.spoonHintUntil = this.clock + 10; }
    me.melee = m.melee || null;
    me.refunds = m.refunds || {};
    for (const id of m.fresh || []) if (WEAPONS[id]) me.ammo[id] = { mag: WEAPONS[id].mag, res: WEAPONS[id].reserve };
    // a picked-up gun keeps the ammo that was left in it
    if (m.ammo) for (const [id, [mag, res]] of Object.entries(m.ammo)) if (WEAPONS[id]) me.ammo[id] = { mag, res };
    if (m.eq && this.owns(m.eq)) this.equip(m.eq, true);
    else if ((m.fresh && m.fresh.length) || !this.owns(me.weapon)) this.equip(this.owns(m.w) ? m.w : this.bestWeapon(), true);
    if (bought) sfx.playBuy();
    else if (m.ammo || m.eq) sfx.playEquip();
  }

  placeMe(x, y, z, yaw) {
    this.spawnedAt = this.clock;
    // the practice range: a spray wall in front of where you first start (see spraywall.js; not in the tutorial)
    if (this.practice && !this.dm && !this.br && !this.water && !this.sprayWall && !this.noSprayWall && this.world.def.mode !== 'dm') {
      try { this.sprayWall = new SprayWall(this.scene, this.world, x, y, z, yaw); } catch (e) { this.sprayWall = null; }
    }
    Object.assign(this.me, {
      alive: true, hp: 100, yaw, pitch: 0, spectate: null, zoom: 0, rezoom: 0, recoilIdx: 0, recP: 0, recY: 0,
      fireInacc: 0, hurtP: 0, hurtY: 0, tag: 0, landPen: 0, landSlow: 0, using: false, burstLeft: 0, reloading: 0,
      onGround: true, jumpAt: -1, eyeOff: EYE, standingOn: null, mateLast: null, swingAt: -10,
    });
    this.ragdolls.remove(this.myId);
    Object.assign(this.me.pos, { x, y, z });
    Object.assign(this.me.vel, { x: 0, y: 0, z: 0 });
    this.me.peakY = y;
    this.hud.death(null);
  }

  onHurt(m) {
    const me = this.me;
    const lost = Number.isFinite(m.hp) ? me.hp - m.hp : 0;
    me.hp = m.hp;
    if (Number.isFinite(m.armor)) me.armor = m.armor;
    sfx.playHurt(m.part, m.helm || (m.part === 'head' && m.armored));
    if (m.blast) {
      this.shake = Math.min(2.5, this.shake + 2);
    } else {
      // getting shot slows you down ("tagging", harder hits slow you more: TAGGING in weapons.js) and, without armour, knocks your aim
      me.tag = Math.max(me.tag, tagAmount(lost));
      const strong = !m.armored;
      const amt = strong ? 0.07 : 0.01;
      me.hurtP += amt * (0.7 + Math.random() * 0.6);
      me.hurtY += (Math.random() - 0.5) * amt * 0.8;
      this.shake = Math.min(1, this.shake + (strong ? 0.5 : 0.15));
    }
    if (m.from) {
      const dx = m.from[0] - me.pos.x, dz = m.from[1] - me.pos.z;
      const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
      const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
      const ang = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz);
      this.hud.hurt(ang * 180 / Math.PI);
    }
  }

  onKill(m) {
    // the Minigames: out of the round (hit, caught, popped): a puff of smoke, no body, no kill feed
    if (m.w === 'mg') {
      if (m.victim === this.myId) { this.me.alive = false; this.me.deathTime = performance.now(); this.me.spectate = null; }
      else { const r = this.remotes.get(m.victim); if (r) { r.alive = false; r.deadT = performance.now(); } }
      if (this.mgc) this.mgc.onOut(m);
      return;
    }
    if (m.killer === this.myId && m.victim !== this.myId && WEAPONS[m.w]) this.weaponKills[m.w] = (this.weaponKills[m.w] || 0) + 1;
    const killer = m.killer ? this.playerById(m.killer) : null;
    const victim = this.playerById(m.victim);
    this.hud.killfeed(killer, victim, m.w, m.head);
    if (m.victim === this.myId) {
      this.me.alive = false;
      this.cancelReloadSfx();
      this.me.deathTime = performance.now();
      this.me.zoom = 0;
      this.me.using = false;
      this.toggleBuy(false);
      this.me.killedBy = m.w === 'ghmon' ? 'them' : m.w === 'monster' || m.w === 'shifter' || m.w === 'figure' ? 'It' : m.w === 'fall' || m.w === 'poolfall' ? 'the fall' : m.w === 'cartboom' ? 'the golf cart' : m.w === 'ceiling' ? 'the ceiling' : m.w === 'corner' ? 'something' : killer && m.killer !== this.myId ? `${killer.name} (${itemName(m.w)}${m.head ? ', headshot' : ''})` : (m.w === 'bomb' ? 'the bomb' : '');
      if (m.w === 'monster') { sfx.playGrab(); this.shake = 2.5; this.hud.center('', 'It got you', '#ff4a3a', 3); }
      // the Courtyard's figure: it lifts you up in front of it, then black (updateCamera); the usual death view after
      if (m.w === 'figure') { sfx.playGrab(); this.shake = 2.2; this.ripMe = { t0: performance.now() }; this.hud.center('', 'It got you', '#ff4a3a', 3); }
      if (m.w === 'fall') this.hud.center('', 'You fell into the dark', '#cfc28a', 3);
      // Green Hills: one of them at night (back in the morning)
      if (m.w === 'ghmon') { sfx.playGrab(); this.shake = 2.2; this.hud.center('', 'They got you', '#ff4a3a', 3.5); if (this.me.light) { this.me.light = false; } }
      if (m.w === 'poolfall') this.hud.center('', 'You fell too far', '#cfe6e0', 3);
      if (m.w === 'cartboom') { this.hud.center('', 'The golf cart exploded', '#ffb347', 3.5); this.boomAt = this.clock; }
      if (m.w === 'ceiling' || m.w === 'corner') this.hud.center('', m.w === 'ceiling' ? 'Something in the ceiling took you' : 'Something took you', '#ff4a3a', 3);
      // Level 1: the take-over. It grabs you and opens up; you are pulled in, then nothing (updateCamera).
      if (m.w === 'shifter') { this.shake = 2.5; this.engulfMe = { t0: performance.now() }; this.hud.center('', 'It got you', '#ff4a3a', 3); this.closeRing(); }
      if (m.w !== 'fall' && m.w !== 'ceiling' && m.w !== 'corner' && m.w !== 'shifter' && m.w !== 'figure' && !m.fate) this.spawnRagdoll(this.myId, m);
    } else {
      const r = this.remotes.get(m.victim);
      if (r) {
        r.alive = false; r.deadT = performance.now();
        if (m.w === 'shifter') r.engulf = performance.now() / 1000;        // (witnesses see them pulled into it: updateRemotes; real time, as the host)
        if (r.model && r.buf.length && m.w !== 'fall' && m.w !== 'ceiling' && m.w !== 'corner' && m.w !== 'shifter' && m.w !== 'figure' && !m.fate && !r.model.monster) this.spawnRagdoll(r.id, m);
      }
    }
    // (Green Hills: a scream out in the dark where they caught someone)
    if (m.w === 'ghmon' && m.from) sfx.playScreech({ x: m.from[0], y: m.from[1], z: m.from[2] }, this.occlusion(m.from[0], m.from[1], m.from[2]));
    // caught by the Courtyard's figure: held up in front of it, then pulled apart (ripStart / ripStep)
    if (m.rip) this.ripStart(m);
    // caught by the tall one: the body is a ragdoll in its hand (slammed, then dragged off, hung up or dropped)
    if (m.fate && this.fx) { this.fx.takeBody(m); if (m.victim === this.myId) this.fx.caughtMe(m); }
    else if (m.fate) this.spawnRagdoll(m.victim, m);
  }

  // ---------- the Courtyard's figure pulls the one it caught apart (owner's brief: the limbs come off, no blood) ----------
  // On every screen that has them: their body becomes a ragdoll held up by the collar between its hands (RIP.lift),
  // shaken, then the arms and legs are torn off and flung out (ragdoll.js dismember), and what is left drops.
  ripStart(m) {
    const id = m.victim;
    if (id !== this.myId && !(this.remotes.get(id) && this.remotes.get(id).buf.length)) return;
    this.spawnRagdoll(id, { ...m, from: null });
    if (!this.ragdolls.grip(id)) return;
    const c = this.ragdolls.chestOf(id);
    (this.rips || (this.rips = new Map())).set(id, { t0: performance.now(), from: { x: c.x, y: c.y, z: c.z }, yaw: Number(m.yaw) || 0, at: m.from, torn: false, off: { x: 0, y: 0, z: 0 } });
  }
  ripStep(dt) {
    if (!this.rips || !this.rips.size) return;
    const mon = this.remotes.get('monster');
    for (const [id, R] of this.rips) {
      const t = (performance.now() - R.t0) / 1000;           // (real time, like the host)
      if (!R.torn) {
        // lifted stiff by the shoulders to in front of it at about its chest (its arms reach there: figmodel.js),
        // shaken, ... (no faster than 4 m/s, so a slow frame does not throw it about)
        const at = mon ? [mon.rp.x, mon.rp.y, mon.rp.z] : R.at ? [R.at[0], R.at[1] - 1.4, R.at[2]] : [R.from.x, 0, R.from.z];
        const fx = -Math.sin(R.yaw), fz = -Math.cos(R.yaw);
        const k = Math.min(1, t / RIP.lift), e = k * k * (3 - 2 * k), shake = t > RIP.lift ? Math.sin(t * 47) * 0.04 : 0;
        const tx = (at[0] + fx * RIP.reach - R.from.x) * e + shake, ty = (at[1] + RIP.high - R.from.y) * e, tz = (at[2] + fz * RIP.reach - R.from.z) * e;
        const O = R.off, step = 4 * Math.min(dt, 0.05), dx = tx - O.x, dy = ty - O.y, dz = tz - O.z, d = Math.hypot(dx, dy, dz), mv = d > step ? step / d : 1;
        O.x += dx * mv; O.y += dy * mv; O.z += dz * mv;
        this.ragdolls.carry(id, O.x, O.y, O.z, Math.sin(t * 31) * 0.05 * k, R.from.x, R.from.z);
      }
      // ... then pulled apart: the arms and legs come off and fly, what is left drops
      if (!R.torn && t > RIP.tear) {
        R.torn = true;
        this.ragdolls.letGo(id);
        this.ragdolls.dismember(id, R.yaw);
        const p = this.ragdolls.chestOf(id) || R.from;
        sfx.playBR('rip', { x: p.x, y: p.y, z: p.z }, this.occlusion(p.x, p.y, p.z), 1.3);
        if (id !== this.myId && Math.hypot(p.x - this.me.pos.x, p.z - this.me.pos.z) < 9) this.shake = Math.min(1.6, this.shake + 0.8);
      }
      if (t > RIP.tear + 1) this.rips.delete(id);
    }
  }

  // ---------- ragdolls ----------
  // Pose a model exactly as the player was when they died, then let physics take over.
  spawnRagdoll(id, m) {
    let model, pos, vel, yaw, pitch;
    if (id === this.myId) {
      const me = this.me;
      if (!this.myModel || this.myModel.team !== me.team) this.myModel = this.br ? makePlayerModel(me.team, this.settings.name, false, 'hazmat') : makePlayerModel(me.team, '', false);
      model = this.myModel;
      pos = me.pos; vel = me.vel; yaw = me.yaw; pitch = me.pitch;
      setModelWeapon(model, me.weapon);
      setModelSkin(model, this.skinOf(me, me.weapon), skinLook(this.skinOf(me, me.weapon)));
      animateModel(model, 0.016, { speed: Math.hypot(me.vel.x, me.vel.z), pitch });
    } else {
      const r = this.remotes.get(id);
      model = r.model; pos = r.rp; vel = r.vel; yaw = r.rp.yaw;
      animateModel(model, 0.016, { speed: r.speed, pitch: r.rp.pitch, reload: model.rlBusy && r.rlNow && r.rlNow.name ? r.rlNow : null });
    }
    model.gunHolder.visible = false;      // the gun drops separately
    model.root.position.set(pos.x, pos.y, pos.z);
    model.root.rotation.set(0, yaw, 0);
    let push = null;
    const def = itemDef(m.w);
    const force = m.w === 'bomb' || m.w === 'cartboom' ? 150 : !def ? 40
      : def.type === 'sniper' ? 120 : def.type === 'shotgun' ? 95 : def.type === 'rifle' ? 60 : def.type === 'smg' ? 45 : 40;
    if (m.from) {
      const cy = pos.y + 1.1;
      let dx = pos.x - m.from[0], dy = cy - m.from[1], dz = pos.z - m.from[2];
      if (m.w === 'bomb' || m.w === 'cartboom') dy = Math.max(dy, 0) + 2.5;
      const len = Math.hypot(dx, dy, dz) || 1;
      push = { dir: [dx / len, dy / len, dz / len], force, part: m.head ? 'head' : m.part };
    }
    this.ragdolls.spawn(id, model, vel || { x: 0, y: 0, z: 0 }, push);
    model.gunHolder.visible = true;
    if (id !== this.myId) model.root.visible = false;
  }

  onRemoteShot(m) {
    const r = this.remotes.get(m.id);
    if (r && r.model && WEAPONS[m.w]) modelRecoil(r.model, Math.min(1.2, 0.35 + WEAPONS[m.w].damage / 90));
    if (r && WEAPONS[m.w]) {
      r.lastShotAt = this.clock;
      // their spray (automatic guns): counted from the shots we see, reset like theirs, so watching them shows their pattern
      { const w = WEAPONS[m.w]; r.sprayIdx = w.auto ? Math.min(w.mag, (r.sprayW === m.w ? r.sprayIdx || 0 : 0) + 1) : 0; r.sprayW = m.w; r.sprayAt = this.clock; }
      if (r === this.specTarget) {
        const w = WEAPONS[m.w], R = this.vmRec || (this.vmRec = { z: 0, zv: 0, p: 0, pv: 0, r: 0, rv: 0 });
        const k = Math.min(1.7, 0.45 + (w.damage * w.pellets) / 70);
        R.zv += 0.65 * k; R.pv += 0.3 * k; R.rv += (Math.random() - 0.5) * 1.6 * k;
        this.vmKick = 1;
        this.vmFlash.visible = !r.zm && !m.s;
        this.vmFlash.material.rotation = Math.random() * Math.PI;
        this.muzzleTimer = Math.max(this.muzzleTimer || 0, 0.05);
      }
    }
    const [ox, oy, oz] = m.o;
    const d = Math.hypot(ox - this.me.pos.x, oz - this.me.pos.z);
    const silenced = !!m.s;
    sfx.playShot(m.w, { pos: { x: ox, y: oy - 0.2, z: oz }, silenced, occ: this.occlusion(ox, oy, oz) });
    // tracers and the flash start at the end of their gun's barrel (if we can see their model)
    const mz = r && r.model && r.model.root.visible ? this.remoteMuzzle(r) : null;
    // silencers hide tracers and the muzzle flash
    for (const e of m.e || []) {
      if (!Array.isArray(e)) continue;
      if (!silenced) {
        if (mz) this.addTracer(mz.x, mz.y, mz.z, e[0], e[1], e[2]);
        else {
          const dx = e[0] - ox, dy = e[1] - oy, dz = e[2] - oz;
          const len = Math.hypot(dx, dy, dz) || 1;
          this.addTracer(ox + dx / len * 0.8, oy - 0.15 + dy / len * 0.8, oz + dz / len * 0.8, e[0], e[1], e[2]);
        }
      }
      { const bx = ox - e[0], by = oy - e[1], bz = oz - e[2], bl = Math.hypot(bx, by, bz) || 1; this.impactFx(e[0], e[1], e[2], [bx / bl, by / bl, bz / bl]); }
    }
    if (r && !silenced) {
      if (mz) this.muzzleLight.position.copy(mz); else this.muzzleLight.position.set(ox, oy, oz);
      this.muzzleLight.intensity = 6;
      this.muzzleTimer = 0.05;
      if (mz) this.remoteFlash(r);
    }
  }

  // another player swung the spoon. m: { id, stab, hit: 0 air / 1 wall / 2 somebody }
  onRemoteSwing(m) {
    const r = this.remotes.get(m.id);
    if (!r || !r.buf.length) return;
    if (r.model) modelSwing(r.model, !!m.stab);
    r.swingAt = this.clock; r.swingStab = !!m.stab; r.swingDir = -(r.swingDir || -1);
    const eye = r.rp.y + EYE - 0.2;
    const pos = { x: r.rp.x - Math.sin(r.rp.yaw) * 0.6, y: eye, z: r.rp.z - Math.cos(r.rp.yaw) * 0.6 };
    const o = { pos, occ: this.occlusion(pos.x, pos.y, pos.z) };
    sfx.playSwing(o);
    if (m.hit === 2) sfx.playSpoonHit(o);
    else if (m.hit === 1) sfx.playSpoonWall(o);
  }

  // where another player's gun barrel ends, in the world
  remoteMuzzle(r) {
    const gun = r.model.gunHolder.children[0];
    const mz = gun && gun.userData && gun.userData.muzzle;
    if (!mz || !r.model.gunHolder.visible) return null;
    r.model.root.updateMatrixWorld(true);
    return mz.getWorldPosition(new THREE.Vector3());
  }

  // a quick flash at the end of another player's gun
  remoteFlash(r) {
    const gun = r.model.gunHolder.children[0];
    const mz = gun && gun.userData && gun.userData.muzzle;
    if (!mz) return;
    let f = mz.userData.flash;
    if (!f) {
      f = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.flashTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
      f.scale.setScalar(0.45);
      f.position.z = -0.08;
      mz.add(f);
      mz.userData.flash = f;
    }
    f.visible = true;
    f.material.rotation = Math.random() * Math.PI;
    f.userData.until = this.clock + 0.05;
    (this.remoteFlashes || (this.remoteFlashes = new Set())).add(f);
  }

  // ---------- dropped guns and kits ----------
  onDrops(m) {
    const seen = new Set();
    for (const [id, kind, w, x, y, z, yaw, sk] of m.list || []) {
      seen.add(id);
      let d = this.drops.get(id);
      if (!d) {
        if (kind === 'gun' && !WEAPONS[w]) continue;
        const model = makeDropModel(kind, w);
        this.scene.add(model);
        d = { id, kind, w, model, x, y, z, yaw, throwT: 1, from: null, sk: sk || null, skin: null };
        this.drops.set(id, d);
        if (id === m.fresh && m.from) {
          d.from = m.from; d.throwT = 0;
          sfx.playDrop({ x, y, z });
        }
      }
      Object.assign(d, { x, y, z, yaw });
    }
    for (const [id, d] of this.drops) {
      if (!seen.has(id)) { if (d.skin) skinGun(d.model, null); this.scene.remove(d.model); this.drops.delete(id); }
    }
    this.askSkins();
  }

  updateDrops(dt) {
    for (const d of this.drops.values()) {
      const m = d.model;
      // its skin (the database's answer may come a moment later)
      const skin = d.kind === 'gun' ? this.ticketSkin(d.sk, d.w) : null;
      if (skin !== d.skin) { d.skin = skin; skinGun(m, skinLook(skin)); }
      if (d.throwT < 1 && d.from) {
        // short arc from the thrower's hands to the floor
        d.throwT = Math.min(1, d.throwT + dt / 0.35);
        const k = d.throwT;
        m.position.set(d.from[0] + (d.x - d.from[0]) * k, d.from[1] + (d.y - d.from[1]) * k + Math.sin(Math.PI * k) * 0.4, d.from[2] + (d.z - d.from[2]) * k);
        m.rotation.set(0, d.yaw + (1 - k) * 4, 0);
      } else {
        m.position.set(d.x, d.y, d.z);
        m.rotation.set(0, d.yaw, 0);
      }
    }
    // the bomb flying out of someone's hands
    if (this.bombThrow) {
      const bt = this.bombThrow;
      bt.t = Math.min(1, bt.t + dt / 0.35);
      if (bt.t >= 1 || this.bomb.state !== 'dropped') this.bombThrow = null;
    }
  }

  // The dropped gun you'd pick up with E / ✋ (looking at it, or standing on it), if any
  pickTarget() {
    const me = this.me;
    if (!me.alive || me.using) return null;
    const ex = me.pos.x, ey = me.pos.y + me.eyeOff, ez = me.pos.z;
    const fx = -Math.sin(me.yaw) * Math.cos(me.pitch), fy = Math.sin(me.pitch), fz = -Math.cos(me.yaw) * Math.cos(me.pitch);
    let best = null, bestScore = -Infinity;
    for (const d of this.drops.values()) {
      if (d.kind !== 'gun') continue;
      const horiz = Math.hypot(d.x - me.pos.x, d.z - me.pos.z);
      if (horiz > 2.2 || Math.abs(d.y - me.pos.y) > 1.5) continue;
      const dx = d.x - ex, dy = d.y + 0.05 - ey, dz = d.z - ez;
      const len = Math.hypot(dx, dy, dz) || 1;
      const look = (dx * fx + dy * fy + dz * fz) / len;
      if (look < 0.85 && horiz > 0.8) continue;
      const score = look - horiz * 0.3;
      if (score > bestScore) { best = d; bestScore = score; }
    }
    return best;
  }

  tryPick() {
    const d = this.pickTarget();
    if (!d) return false;
    const w = WEAPONS[d.w];
    const cur = this.me.inv[w.slot];
    const a = cur ? this.ammoOf(cur) : null;
    this.transport.send({ t: 'pick', id: d.id, am: a ? [a.mag, a.res] : null });
    return true;
  }

  dropWeapon() {
    const me = this.me;
    if (!me.alive || me.using) return;
    const id = me.weapon;
    if (id === 'c4') { this.transport.send({ t: 'drop', w: 'c4' }); return; }
    if (id === me.melee) { this.hud.center('', 'The spoon stays with you', '#fff', 1); sfx.playDeny(); return; }
    if (!WEAPONS[id]) return;
    const slot = WEAPONS[id].slot;
    if (!me.inv[slot === 'primary' ? 'secondary' : 'primary']) { this.hud.center('', 'You can\'t drop your last weapon', '#fff', 1); sfx.playDeny(); return; }
    const a = this.ammoOf(id);
    this.transport.send({ t: 'drop', w: id, am: [a.mag, a.res] });
    // switch straight away; the host confirms with a new inventory
    me.inv = { ...me.inv, [slot]: null };
    this.equip(this.bestWeapon(), true);
  }

  // ---------- sound helpers ----------
  // what's underfoot at a spot: sand, snow, gravel, hard, metal, wood or water
  surfaceAt(x, y, z) {
    const theme = this.world.def.theme;
    if (this.gh) {
      // Green Hills: the houses' wooden floors and stairs, the roads, and grass everywhere else
      const spans = this.world.cellSpans(Math.floor(x / CELL), Math.floor(z / CELL));
      if (spans.some(sp => (sp.m === 'gh_floor' || sp.m === 'gh_stairs') && Math.abs(sp.y1 - y) < 0.25)) return 'wood';
      return this.world.def.gh.roadNear(x, z).d < 2.7 ? 'hard' : 'grass';
    }
    const ground = { desert: 'sand', industrial: 'hard', snow: 'snow', harbour: 'hard', quarry: 'gravel', railyard: 'gravel', village: 'hard', tuscan: 'hard' }[theme] || 'hard';
    if (this.water ? this.world.waterAt(x, z) > y + 0.05 : y < 0.3 && this.world.waterAt(x, z) > 0) return 'water';
    if (y < 0.1) return ground;
    const spans = this.world.cellSpans(Math.floor(x / CELL), Math.floor(z / CELL));
    let best = null;
    for (const sp of spans) if (Math.abs(sp.y1 - y) < 0.25) best = sp;
    if (!best) return ground;
    if (best.prop >= 0) return best.m === 'barrel' ? 'metal' : 'wood';
    const kind = (THEMES[theme] && THEMES[theme].mats[best.m] || ['blocks'])[0];
    return kind === 'metal' ? 'metal' : kind === 'crate' ? 'wood' : kind === 'sand' ? (theme === 'snow' ? 'snow' : 'sand') : 'hard';
  }
  // how much a wall is in the way between your ears and a sound (0 clear … 1 solid wall)
  occlusion(x, y, z) {
    const c = this.camera.position;
    const dx = x - c.x, dy = y - c.y, dz = z - c.z, d = Math.hypot(dx, dy, dz);
    if (d < 1) return 0;
    const tr = this.world.trace(c.x, c.y, c.z, dx / d, dy / d, dz / d, d);
    if (tr.solid && tr.t < d - 0.4) return 1;
    return tr.pen.some(([a]) => a < d - 0.4) ? 0.35 : 0;
  }
  // is there a roof over this spot?
  roofOver(x, y, z) {
    const spans = this.world.cellSpans(Math.floor(x / CELL), Math.floor(z / CELL));
    return spans.some(sp => sp.y0 > y + 0.2 && sp.y0 < y + 7);
  }
  cancelReloadSfx() {
    if (this.reloadSfx) { this.reloadSfx(); this.reloadSfx = null; }
    if (this.boltSfx) { this.boltSfx(); this.boltSfx = null; }
    if (this.inspectSfx) { this.inspectSfx(); this.inspectSfx = null; }
  }

  panTo(x, z) {
    const dx = x - this.me.pos.x, dz = z - this.me.pos.z;
    const len = Math.hypot(dx, dz) || 1;
    return (dx * Math.cos(this.camYaw || 0) - dz * Math.sin(this.camYaw || 0)) / len;
  }

  // ---------- night mode: flashlights ----------
  // Every player has a flashlight (L / 🔦). Others see the beam, the light it throws on walls
  // and the glow of the lens. The lights stay in the scene and only change brightness, so
  // switching them on and off never makes the game stutter.
  setupFlashlights() {
    this.flash = new Map();   // (my own flashlight state is me.light, off at the start)
    if (!this.night && !this.br) return;
    // flashlights stop at walls (owner's request): each lamp's shadow ring (flashshadow.js)
    this.flashShadow = new FlashShadow(this.world);
    this.flashRows = new Map();
    // (the Backrooms' flashlight reaches further and wider: it is what you have in the dark areas)
    this.myLight = this.br ? new THREE.SpotLight('#fff1d2', 0, 48, 0.36, 0.9, 1.0) : new THREE.SpotLight('#fff1d2', 0, 38, 0.36, 0.55, 1.1);
    // (2v2 night maps have real shadows when they are switched on: the lamps throw them too, so light stops at walls)
    this.lampShadows = !this.br && this.renderer.shadowMap.enabled;
    this.myLight.castShadow = this.lampShadows;
    if (this.lampShadows) { this.myLight.shadow.mapSize.set(512, 512); this.myLight.shadow.bias = -0.0008; this.myLight.shadow.normalBias = 0.03; this.myLight.shadow.camera.near = 0.3; }
    this.scene.add(this.myLight, this.myLight.target);
    this.beamTex = radialTexture('rgba(255,244,214,1)', 'rgba(255,230,180,0)');
  }

  flashlightFor(r) {
    let f = this.flash.get(r.id);
    if (f) return f;
    const spot = this.br ? new THREE.SpotLight('#fff1d2', 0, 42, 0.36, 0.9, 1.0) : new THREE.SpotLight('#fff1d2', 0, 32, 0.36, 0.55, 1.1);
    spot.userData.max = spot.distance;
    if (this.lampShadows) { spot.castShadow = true; spot.shadow.mapSize.set(512, 512); spot.shadow.bias = -0.0008; spot.shadow.normalBias = 0.03; spot.shadow.camera.near = 0.3; }
    const L = 8;
    const geo = new THREE.ConeGeometry(1.9, L, 20, 1, true);
    geo.translate(0, -L / 2, 0);
    geo.rotateX(Math.PI / 2);   // tip at the lens, widening forward (-z)
    // (the beam stops at walls: its lamp's shadow ring, flashshadow.js)
    const beam = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
      uniforms: { uOn: { value: 0 }, uRing: { value: this.flashShadow.tex }, uRow: { value: -1 }, uL: { value: new THREE.Vector3() }, uYR: { value: new THREE.Vector2(-1000, 1000) } },
      vertexShader: 'varying float vL; varying vec3 vW; void main() { vL = clamp(-position.z / 8.0, 0.0, 1.0); vW = (modelMatrix * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uOn; uniform sampler2D uRing; uniform float uRow; uniform vec3 uL; uniform vec2 uYR; varying float vL; varying vec3 vW; ${FLASH_GLSL}
        void main() { float a = pow(1.0 - vL, 1.7) * 0.16 * uOn * flashSeen(uRing, uRow, uL, uYR, vW); gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * a, 1.0); }`,
    }));
    beam.frustumCulled = false;
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.beamTex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    glow.scale.setScalar(0.45);
    const group = new THREE.Group();
    group.add(beam, glow);
    this.scene.add(spot, spot.target, group);
    f = { spot, beam, glow, group };
    this.flash.set(r.id, f);
    return f;
  }

  toggleFlashlight() {
    if ((!this.night && !this.br) || this.pool || !this.me.alive) return;      // (the Poolrooms are bright: no flashlight)
    if (this.ghMine != null) { this.hud.center('', 'No room for the flashlight in here', '#cfd6c0', 1.4); return; }      // (Green Hills: not in a closet)
    this.me.light = !this.me.light;
    this.transport.send({ t: 'light', on: this.me.light });
    sfx.playClick();
  }

  updateFlashlights() {
    if (!this.night && !this.br) return;
    const me = this.me, cam = this.camera;
    const on = me.alive && me.light;
    this.flashK = 1;
    this.myLight.intensity = on ? (this.br ? (this.gh ? 20 : 12.8) : 9) * this.flashK : 0;
    if (on) {
      const fwd = TMP.set(0, 0, -1).applyQuaternion(cam.quaternion);
      this.myLight.position.copy(cam.position).addScaledVector(fwd, 0.2).y -= 0.12;
      this.myLight.target.position.copy(cam.position).addScaledVector(fwd, 10);
      // (it reaches no further than the first wall its middle meets, plus a little: nothing behind that wall is lit)
      const P = this.myLight.position, max = this.br ? 48 : 38;
      this.myLight.distance = Math.min(max, this.flashShadow.reach(P.x, P.y, P.z, fwd.x, fwd.y, fwd.z, max) * 1.25 + 1.5);
    }
    // everyone else's lamps: their shadow rings (nearest first), so their light and beams stop at walls
    const lamps = [];
    for (const r of this.remotes.values()) {
      if (!r.model || !(r.alive && r.light && r.model.root.visible)) continue;
      lamps.push({ id: r.id, x: r.rp.x, y: r.rp.y + EYE - 0.15, z: r.rp.z, d: Math.hypot(r.rp.x - cam.position.x, r.rp.z - cam.position.z) });
    }
    lamps.sort((a, b) => a.d - b.d);
    this.flashRows = this.flashShadow.update(lamps);
    for (const r of this.remotes.values()) {
      if (!r.model) continue;
      const f = this.flashlightFor(r);
      const lit = r.alive && r.light && r.model.root.visible;
      f.spot.intensity = lit ? (this.br ? (this.gh ? 17 : 11.2) : 9) : 0;
      f.group.visible = lit;
      if (!lit) continue;
      const eye = r.rp.y + EYE - 0.15;
      const cy = Math.cos(r.rp.pitch);
      const dx = -Math.sin(r.rp.yaw) * cy, dy = Math.sin(r.rp.pitch), dz = -Math.cos(r.rp.yaw) * cy;
      const x = r.rp.x + dx * 0.35, y = eye + dy * 0.35, z = r.rp.z + dz * 0.35;
      f.spot.position.set(x, y, z);
      f.spot.target.position.set(x + dx * 10, y + dy * 10, z + dz * 10);
      f.spot.distance = Math.min(f.spot.userData.max, this.flashShadow.reach(x, y, z, dx, dy, dz, f.spot.userData.max) * 1.25 + 1.5);
      f.group.position.set(x, y, z);
      f.group.lookAt(x - dx, y - dy, z - dz);   // the cone points along the group's -z
      const u = f.beam.material.uniforms, row = this.flashRows.get(r.id), yr = this.flashHeights(r.rp.y, r.rp.x, r.rp.z);
      u.uOn.value = this.br ? 0.8 : 1;
      u.uRow.value = row == null ? -1 : row;
      u.uL.value.set(r.rp.x, eye, r.rp.z);
      u.uYR.value.set(yr ? yr[0] : -1000, yr ? yr[1] : 1000);
    }
  }

  // the heights a lamp held at floor height y can light: in the garage only its own floor (the deck between the
  // floors is solid); everywhere else, any (null)
  flashHeights(y, x, z) {
    // (the Courtyard: in a flat or the stairwell only its own storey; out on a gallery, a stair or in the courtyard, any)
    if (this.cy) { const C = CY.court; return x != null && x > C.x0 && x < C.x1 && z > C.z0 && z < C.z1 ? null : [floorY(cyFloorOf(y)) - 0.1, floorY(cyFloorOf(y)) + CY.clear + 0.1]; }
    if (!this.gar) return null;
    return y > GAR.FL - 1.2 ? [GAR.FL - 0.1, GAR.top + 0.1] : [-1, GAR.clear + 0.1];
  }

  // ---------- effects ----------
  setupEffects() {
    this.tracers = [];
    const tgeo = new THREE.BoxGeometry(0.02, 0.02, 1);
    tgeo.translate(0, 0, -0.5);
    for (let i = 0; i < 24; i++) {
      const m = new THREE.Mesh(tgeo, new THREE.MeshBasicMaterial({ color: '#ffe9a8', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false;
      this.scene.add(m);
      this.tracers.push({ mesh: m, life: 0 });
    }
    this.puffs = [];
    const puffTex = radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)');
    const fxQ = this.gfx.effects || 'medium';
    for (let i = 0; i < (fxQ === 'low' ? 24 : fxQ === 'high' ? 96 : 56); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, transparent: true, depthWrite: false }));
      s.visible = false;
      this.scene.add(s);
      this.puffs.push({ sprite: s, life: 0, max: 1, size: 1, rise: 0.4 });
    }
    this.tracerIdx = 0; this.puffIdx = 0;
    // brass casings flying out of the gun (high effects only)
    this.casings = [];
    if (fxQ === 'high') {
      const geo = new THREE.CylinderGeometry(0.006, 0.006, 0.024, 6);
      geo.rotateZ(Math.PI / 2);
      const mat = new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.85, roughness: 0.3 });
      for (let i = 0; i < 16; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.visible = false;
        this.scene.add(m);
        this.casings.push({ mesh: m, life: 0, vel: new THREE.Vector3(), spin: new THREE.Vector3(), floor: 0 });
      }
    }
    this.casingIdx = 0;
    // bullet impacts (v9.4): chips / splinters / droplets as little points, sparks off metal as short glowing streaks
    const nChips = fxQ === 'low' ? 48 : fxQ === 'high' ? 160 : 96, nSparks = fxQ === 'low' ? 24 : fxQ === 'high' ? 64 : 40;
    const chipGeo = new THREE.BufferGeometry();
    chipGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nChips * 3).fill(-1e4), 3));
    chipGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nChips * 3), 3));
    this.chips = new THREE.Points(chipGeo, new THREE.PointsMaterial({ size: 0.018, vertexColors: true, sizeAttenuation: true, depthWrite: false }));
    this.chips.frustumCulled = false;
    this.chipState = Array.from({ length: nChips }, () => ({ life: 0, v: [0, 0, 0], floor: 0 }));
    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nSparks * 6).fill(-1e4), 3));
    sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nSparks * 6), 3));
    this.sparks = new THREE.LineSegments(sparkGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparks.frustumCulled = false;
    // each spark's glowing head (a soft dot, so it reads at any screen size; the line behind it is its streak)
    const headGeo = new THREE.BufferGeometry();
    headGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nSparks * 3).fill(-1e4), 3));
    headGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(nSparks * 3), 3));
    this.sparkHeads = new THREE.Points(headGeo, new THREE.PointsMaterial({ size: 0.07, map: puffTex, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.sparkHeads.frustumCulled = false;
    this.sparkState = Array.from({ length: nSparks }, () => ({ life: 0, max: 1, p: [0, 0, 0], v: [0, 0, 0] }));
    this.scene.add(this.chips, this.sparks, this.sparkHeads);
    this.chipIdx = 0; this.sparkIdx = 0; this.debrisLive = false;
    this.impactSfx = { at: 0, n: 0 };
    // rings spreading on canal water (wading feet, bullets)
    this.ripples = [];
    if (this.world.water.length) {
      const rgeo = new THREE.RingGeometry(0.8, 1, 24).rotateX(-Math.PI / 2);
      for (let i = 0; i < 14; i++) {
        const m = new THREE.Mesh(rgeo, new THREE.MeshBasicMaterial({ color: '#e8f4f2', transparent: true, opacity: 0, depthWrite: false }));
        m.visible = false; this.scene.add(m);
        this.ripples.push({ mesh: m, life: 0, max: 1, size: 1 });
      }
    }
    this.rippleIdx = 0;
    this.muzzleTimer = 0;
    // explosion fireball
    this.fireball = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: '#ffb35a', transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.fireball.visible = false;
    this.scene.add(this.fireball);
    this.blastLight = new THREE.PointLight('#ffb070', 0, 60, 1.5);
    this.scene.add(this.blastLight);
  }

  addTracer(x0, y0, z0, x1, y1, z1) {
    const t = this.tracers[this.tracerIdx++ % this.tracers.length];
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    t.mesh.position.set(x0, y0, z0);
    t.mesh.lookAt(x1, y1, z1);
    t.mesh.rotateY(Math.PI);  // lookAt points +Z toward target for non-cameras; our geometry extends along -Z
    t.mesh.scale.set(1, 1, len);
    t.mesh.visible = true;
    t.life = 0.07;
    t.mesh.material.opacity = 0.9;
  }

  spawnPuff(x, y, z, size, color, life, additive, rise = 0.4) {
    const p = this.puffs[this.puffIdx++ % this.puffs.length];
    p.sprite.position.set(x, y, z);
    p.sprite.material.color.set(color);
    p.sprite.material.blending = additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.sprite.visible = true;
    p.life = p.max = life; p.size = size; p.rise = rise;
    p.sprite.scale.setScalar(size * 0.3);
  }

  // a ring on the water at (x, z); does nothing away from water
  addRipple(x, z, size = 0.6, life = 0.9) {
    if (this.water) { if (!this.world.bodyAt(x, z)) return false; this.builtMap.group.userData.addRipple(x, z, size); return true; }      // (rings drawn by the water itself)
    const wy = this.world.waterAt(x, z);
    if (!wy || !this.ripples.length) return false;
    const r = this.ripples[this.rippleIdx++ % this.ripples.length];
    r.mesh.position.set(x, wy + 0.01, z); r.mesh.visible = true;
    r.life = r.max = life; r.size = size;
    return true;
  }
  // what a bullet hit at this spot: stone, metal, wood, water, dirt, snow, or null (nothing solid here: a player, the sky)
  impactSurface(x, y, z) {
    const world = this.world, theme = world.def.theme;
    const wy = world.waterAt(x, z);
    if (wy > 0 && y < wy + 0.15) return 'water';
    const ground = { desert: 'dirt', snow: 'snow', quarry: 'dirt', railyard: 'dirt', beach: 'dirt' }[theme] || 'stone';
    const kindOf = sp => {
      if (sp.prop >= 0) return sp.m === 'barrel' ? 'metal' : 'wood';
      const m = String(sp.m || '');
      if (m[0] === '_' || this.gh) {
        if (/floor|stair|door|furn|desk|fence|crate|wood|ply|bench|frame|ladder/.test(m)) return 'wood';
        if (/shelf|post|rail|metal|car|pipe|truck|steel|lift/.test(m)) return 'metal';
        return 'stone';
      }
      const kind = (THEMES[theme] && THEMES[theme].mats[m] || ['blocks'])[0];
      return kind === 'metal' ? 'metal' : kind === 'crate' ? 'wood' : kind === 'sand' ? (theme === 'snow' ? 'snow' : 'dirt') : 'stone';
    };
    // the span at (or right next to) this point: impact points sit just outside the face they hit
    for (const [ox, oz] of [[0, 0], [0.12, 0], [-0.12, 0], [0, 0.12], [0, -0.12]]) {
      for (const sp of world.cellSpans(Math.floor((x + ox) / CELL), Math.floor((z + oz) / CELL))) {
        if (y >= sp.y0 - 0.08 && y <= sp.y1 + 0.08) return kindOf(sp);
      }
    }
    if (this.gh) return y - world.def.ground(x, z) < 0.2 ? (world.def.gh.roadNear(x, z).d < 2.7 ? 'stone' : 'dirt') : null;
    if (y < 0.12) return ground;
    return null;
  }
  // where a bullet stops: each surface has its own little burst and sound (v9.4). n = the way out of the surface
  // (the face's normal, or back towards the shooter); opts: { own (your shot), sound (false = no sound) }
  impactFx(x, y, z, n = null, opts = {}) {
    const surf = this.impactSurface(x, y, z);
    const nx = n ? n[0] : 0, ny = n ? n[1] : 1, nz = n ? n[2] : 0;
    const fewer = this.gfx.effects === 'low' ? 0.5 : 1;
    if (surf === 'water') {
      const wy = this.world.waterAt(x, z);
      this.spawnPuff(x, wy + 0.1, z, 0.55, '#dcecef', 0.4, false, 1.4);
      this.spawnPuff(x, wy + 0.25, z, 0.3, '#f4fbfc', 0.3, false, 2.4);
      this.addRipple(x, z, 0.5, 0.7);
      this.addChips(x, wy + 0.05, z, 0, 1, 0, Math.round(8 * fewer), [0.86, 0.93, 0.95], 2.4, 0.6);
    } else if (surf === 'metal') {
      this.spawnPuff(x, y, z, 0.35, '#70716f', 0.3, false);
      this.addSparks(x, y, z, nx, ny, nz, Math.round(7 * fewer));
    } else if (surf === 'wood') {
      this.spawnPuff(x, y, z, 0.45, '#b4905c', 0.45, false);
      this.addChips(x, y, z, nx, ny, nz, Math.round(6 * fewer), [0.55, 0.38, 0.2], 2.6, 0.9);
    } else if (surf === 'dirt') {
      this.spawnPuff(x, y, z, 0.8, '#c4ac84', 0.6, false, 0.3);
      this.addChips(x, y, z, nx, ny, nz, Math.round(5 * fewer), [0.5, 0.42, 0.3], 2.2, 0.8);
    } else if (surf === 'snow') {
      this.spawnPuff(x, y, z, 0.85, '#f2f6fa', 0.6, false, 0.3);
      this.addChips(x, y, z, nx, ny, nz, Math.round(6 * fewer), [0.95, 0.97, 1], 2, 0.8);
    } else {
      this.spawnPuff(x, y, z, 0.6, '#d8c8a8', 0.45, false);
      if (surf) this.addChips(x, y, z, nx, ny, nz, Math.round(5 * fewer), [0.52, 0.5, 0.46], 3, 0.7);
    }
    if (!surf || opts.sound === false) return;
    // the sound: a few at most at once (a shotgun's pellets would pile up), only within earshot
    const now = this.clock, S = this.impactSfx;
    if (now - S.at > 0.06) { S.at = now; S.n = 0; }
    if (S.n >= 3) return;
    const c = this.camera.position;
    if (Math.hypot(x - c.x, y - c.y, z - c.z) > 32) return;
    S.n++;
    sfx.playImpact(surf, { x, y, z }, { near: !!opts.own, occ: this.occlusion(x, y, z) });
  }
  // little bits flying off along n (chips, splinters, droplets), falling, gone after a moment
  addChips(x, y, z, nx, ny, nz, count, col, speed, life) {
    if (!this.chips) return;
    const pos = this.chips.geometry.attributes.position, cols = this.chips.geometry.attributes.color;
    const floor = this.world.groundAt(x, z, 0.05, y + 0.05) + 0.02;
    for (let k = 0; k < count; k++) {
      const i = this.chipIdx++ % this.chipState.length, c = this.chipState[i];
      const sp = speed * (0.5 + Math.random() * 0.7);
      c.v = [(nx + (Math.random() - 0.5) * 1.3) * sp, (ny * 0.8 + 0.5 + Math.random() * 0.6) * sp, (nz + (Math.random() - 0.5) * 1.3) * sp];
      c.life = life * (0.6 + Math.random() * 0.6); c.floor = floor;
      pos.setXYZ(i, x, y, z);
      const sh = 0.8 + Math.random() * 0.4;      // (colours are given as on screen; the points take linear light)
      cols.setXYZ(i, (col[0] * sh) ** 2.2, (col[1] * sh) ** 2.2, (col[2] * sh) ** 2.2);
    }
    pos.needsUpdate = true; cols.needsUpdate = true;
    this.debrisLive = true;
  }
  // sparks off metal: short bright streaks that fly out, drop and fade from yellow-white to dark orange
  addSparks(x, y, z, nx, ny, nz, count) {
    if (!this.sparks) return;
    for (let k = 0; k < count; k++) {
      const i = this.sparkIdx++ % this.sparkState.length, s = this.sparkState[i];
      const sp = 3 + Math.random() * 3.5;
      s.p = [x, y, z];
      s.v = [(nx + (Math.random() - 0.5) * 1.6) * sp, (ny + 0.15 + (Math.random() - 0.5) * 1.2) * sp, (nz + (Math.random() - 0.5) * 1.6) * sp];
      s.life = s.max = 0.15 + Math.random() * 0.2;
    }
    this.debrisLive = true;
  }
  updateDebris(dt) {
    if (!this.debrisLive) return;
    let live = false;
    const pos = this.chips.geometry.attributes.position;
    for (let i = 0; i < this.chipState.length; i++) {
      const c = this.chipState[i];
      if (c.life <= 0) continue;
      c.life -= dt;
      if (c.life <= 0) { pos.setXYZ(i, 0, -1e4, 0); continue; }
      live = true;
      c.v[1] -= 9.8 * dt;
      let px = pos.getX(i) + c.v[0] * dt, py = pos.getY(i) + c.v[1] * dt, pz = pos.getZ(i) + c.v[2] * dt;
      if (py < c.floor) { py = c.floor; c.v[0] *= 0.3; c.v[2] *= 0.3; c.v[1] = Math.abs(c.v[1]) * 0.2; }
      pos.setXYZ(i, px, py, pz);
    }
    pos.needsUpdate = true;
    const sp = this.sparks.geometry.attributes.position, sc = this.sparks.geometry.attributes.color;
    const hp = this.sparkHeads.geometry.attributes.position, hc = this.sparkHeads.geometry.attributes.color;
    for (let i = 0; i < this.sparkState.length; i++) {
      const s = this.sparkState[i];
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { sp.setXYZ(i * 2, 0, -1e4, 0); sp.setXYZ(i * 2 + 1, 0, -1e4, 0); hp.setXYZ(i, 0, -1e4, 0); continue; }
      live = true;
      s.v[1] -= 9.8 * dt;
      for (let a = 0; a < 3; a++) s.p[a] += s.v[a] * dt;
      const k = s.life / s.max, tl = 0.012;
      sp.setXYZ(i * 2, s.p[0], s.p[1], s.p[2]);
      sp.setXYZ(i * 2 + 1, s.p[0] - s.v[0] * tl, s.p[1] - s.v[1] * tl, s.p[2] - s.v[2] * tl);
      sc.setXYZ(i * 2, k * 1.6, k * (0.6 + k * 0.8), k * k * 0.6);
      sc.setXYZ(i * 2 + 1, k * 0.8, k * 0.25, 0);
      hp.setXYZ(i, s.p[0], s.p[1], s.p[2]);
      hc.setXYZ(i, k * 1.4, k * (0.5 + k * 0.7), k * k * 0.4);
    }
    sp.needsUpdate = true; sc.needsUpdate = true; hp.needsUpdate = true; hc.needsUpdate = true;
    this.debrisLive = live;
  }

  ejectCasing(muzzle, yaw) {
    const c = this.casings[this.casingIdx++ % this.casings.length];
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    c.mesh.position.set(muzzle.x * 0.5 + this.me.pos.x * 0.5, muzzle.y - 0.05, muzzle.z * 0.5 + this.me.pos.z * 0.5);
    c.vel.set(rx * (1.6 + Math.random()) + this.me.vel.x, 1.6 + Math.random(), rz * (1.6 + Math.random()) + this.me.vel.z);
    c.spin.set(Math.random() * 20, Math.random() * 20, Math.random() * 20);
    c.floor = this.world.groundAt(c.mesh.position.x, c.mesh.position.z, 0.05, c.mesh.position.y) + 0.006;
    c.life = 2.5; c.bounced = false;
    c.mesh.visible = true;
  }

  updateEffects(dt) {
    this.updateDebris(dt);
    for (const c of this.casings) {
      if (c.life <= 0) continue;
      c.life -= dt;
      const p = c.mesh.position;
      if (p.y > c.floor || c.vel.y > 0) {
        c.vel.y -= 14 * dt;
        p.addScaledVector(c.vel, dt);
        c.mesh.rotation.x += c.spin.x * dt; c.mesh.rotation.y += c.spin.y * dt; c.mesh.rotation.z += c.spin.z * dt;
        if (p.y <= c.floor) {
          p.y = c.floor;
          if (!c.bounced) { c.bounced = true; c.vel.multiplyScalar(0.35); c.vel.y = 1.2; if (Math.hypot(p.x - this.me.pos.x, p.z - this.me.pos.z) < 6) sfx.playCasing({ x: p.x, y: p.y, z: p.z }); } else c.vel.set(0, 0, 0);
        }
      }
      if (c.life <= 0) c.mesh.visible = false;
    }
    for (const r of this.ripples) {
      if (r.life <= 0) continue;
      r.life -= dt;
      const k = 1 - r.life / r.max;
      r.mesh.scale.setScalar(r.size * (0.25 + k * 1.1));
      r.mesh.material.opacity = Math.max(0, 1 - k) * 0.55;
      if (r.life <= 0) r.mesh.visible = false;
    }
    for (const t of this.tracers) {
      if (t.life <= 0) continue;
      t.life -= dt;
      t.mesh.material.opacity = Math.max(0, t.life / 0.07) * 0.9;
      if (t.life <= 0) t.mesh.visible = false;
    }
    for (const p of this.puffs) {
      if (p.life <= 0) continue;
      p.life -= dt;
      const k = 1 - p.life / p.max;
      p.sprite.scale.setScalar(p.size * (0.3 + k * 0.9));
      p.sprite.material.opacity = Math.max(0, 1 - k) * 0.8;
      p.sprite.position.y += dt * p.rise;
      if (p.life <= 0) p.sprite.visible = false;
    }
    if (this.remoteFlashes && this.remoteFlashes.size) {
      for (const f of this.remoteFlashes) if (this.clock > f.userData.until) { f.visible = false; this.remoteFlashes.delete(f); }
    }
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) { this.muzzleLight.intensity = 0; this.vmFlash.visible = false; }
    }
    this.updateBlast(dt);
  }

  // ---------- bomb blast: preview + shockwave ----------
  prepareBlast() {
    this.clearBlast();
    const b = this.bomb;
    const bf = blastField(this.world, b.x, b.y, b.z, RULES.blastMax * 1.6);
    // one glowing floor tile per cell the shockwave reaches
    const cells = [];
    for (let iz = 0; iz < bf.H; iz++) for (let ix = 0; ix < bf.W; ix++) {
      const path = bf.field[iz * bf.W + ix];
      if (!(path <= RULES.blastMax * 1.6)) continue;
      const cx = (ix + 0.5) * CELL, cz = (iz + 0.5) * CELL;
      const gy = this.world.groundAt(cx, cz, 0.05, b.y + 0.6);
      cells.push([cx, gy, cz, path, blastDistance(bf, cx, b.y, cz)]);
    }
    const geo = new THREE.PlaneGeometry(CELL, CELL);
    geo.rotateX(-Math.PI / 2);
    const aPath = new Float32Array(cells.length), aEff = new Float32Array(cells.length);
    cells.forEach((c, i) => { aPath[i] = c[3]; aEff[i] = c[4]; });
    geo.setAttribute('aPath', new THREE.InstancedBufferAttribute(aPath, 1));
    geo.setAttribute('aEff', new THREE.InstancedBufferAttribute(aEff, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: {
        uMode: { value: 0 }, uR: { value: 0 }, uHp: { value: 100 }, uArmor: { value: 0 }, uAlpha: { value: 0.5 },
        uLethal: { value: RULES.blastLethal }, uMax: { value: RULES.blastMax }, uArmorMul: { value: RULES.blastArmor },
      },
      vertexShader: `
        attribute float aPath; attribute float aEff;
        varying float vPath; varying float vEff;
        void main() {
          vPath = aPath; vEff = aEff;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform float uMode, uR, uHp, uArmor, uAlpha, uLethal, uMax, uArmorMul;
        varying float vPath; varying float vEff;
        float dmg(float d) {
          if (d >= uMax) return 0.0;
          if (d <= uLethal) return 500.0;
          float v = 200.0 * pow((uMax - d) / (uMax - uLethal), 1.6);
          return uArmor > 0.5 ? v * uArmorMul : v;
        }
        void main() {
          if (uMode < 0.5) {
            float d = dmg(vEff);
            if (d <= 0.0) discard;
            bool lethal = d >= uHp;
            vec3 col = lethal ? vec3(1.0, 0.12, 0.08) : vec3(1.0, 0.55, 0.1);
            float a = lethal ? 0.28 : 0.05 + 0.12 * clamp(d / max(uHp, 1.0), 0.0, 1.0);
            gl_FragColor = vec4(col * a * uAlpha, 1.0);
          } else {
            float band = exp(-pow((vPath - uR) / 1.4, 2.0));
            float behind = vPath < uR ? exp(-(uR - vPath) * 0.18) * 0.35 : 0.0;
            float fade = clamp(1.0 - uR / (uMax * 1.6), 0.0, 1.0);
            vec3 col = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.95, 0.75), band);
            gl_FragColor = vec4(col * (band * 1.2 + behind) * fade, 1.0);
          }
        }`,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, cells.length));
    const m4 = new THREE.Matrix4();
    cells.forEach((c, i) => { m4.makeTranslation(c[0], c[1] + 0.03, c[2]); mesh.setMatrixAt(i, m4); });
    mesh.count = cells.length;
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.blast = { bf, mesh, mat, mode: 0, t: 0 };
  }

  clearBlast() {
    if (!this.blast) return;
    this.scene.remove(this.blast.mesh);
    this.blast.mesh.geometry.dispose();
    this.blast.mat.dispose();
    this.blast = null;
    this.hud.blastPreview(null);
  }

  onExplode(m) {
    this.bomb.state = 'exploded';
    if (!this.blast) { Object.assign(this.bomb, { x: m.x, y: m.y, z: m.z }); this.prepareBlast(); }
    this.blast.mode = 1; this.blast.t = 0;
    this.fireball.position.set(m.x, m.y + 0.5, m.z);
    this.fireball.visible = true;
    this.fireballT = 0;
    this.blastLight.position.set(m.x, m.y + 2, m.z);
    this.blastLight.intensity = 60;
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 3;
      this.spawnPuff(m.x + Math.cos(a) * r, m.y + 0.5 + Math.random() * 2, m.z + Math.sin(a) * r, 10 + Math.random() * 10, i < 4 ? '#ffb347' : '#4a4540', 1.5 + Math.random() * 1.5, i < 4, 1.2);
    }
    const d = Math.hypot(m.x - this.me.pos.x, m.z - this.me.pos.z);
    sfx.playExplosion({ x: m.x, y: m.y + 1, z: m.z });
    this.shake = Math.min(2.5, this.shake + 2.5 * Math.max(0.2, 1 - d / 60));
    this.hud.blastPreview(null);
  }

  // Green Hills: a golf cart blew up (FDD at the wheel: server.js cartBoom) — a small fireball, smoke, the bang, a shake
  cartBoom(m) {
    if (this.carts) { this.carts.wreck(m.i); this.carts.boom(m); }
    sfx.playBigBoom({ x: m.x, y: m.y + 1, z: m.z });
    const d = Math.hypot(m.x - this.me.pos.x, m.z - this.me.pos.z);
    this.shake = Math.min(3, this.shake + 3 * Math.max(0, 1 - d / 130));
  }

  updateBlast(dt) {
    if (this.fireball.visible) {
      this.fireballT += dt;
      const k = this.fireballT / 0.7;
      this.fireball.scale.setScalar(0.5 + Math.sqrt(Math.min(1, k)) * RULES.blastLethal);
      this.fireball.material.opacity = Math.max(0, 0.85 * (1 - k));
      this.blastLight.intensity = Math.max(0, 60 * (1 - k));
      if (k >= 1) { this.fireball.visible = false; this.blastLight.intensity = 0; }
    }
    const bl = this.blast;
    if (!bl) return;
    const u = bl.mat.uniforms;
    if (bl.mode === 1) {
      bl.t += dt;
      u.uMode.value = 1;
      u.uR.value = bl.t * BLAST_SPEED;
      if (u.uR.value > RULES.blastMax * 1.7) this.clearBlast();
      return;
    }
    // preview while the bomb ticks: tiles glow where the blast would hurt (red = it would kill you)
    const me = this.me;
    u.uMode.value = 0;
    u.uHp.value = me.alive ? me.hp : 100;
    u.uArmor.value = me.armor > 0 ? 1 : 0;
    const tl = Math.max(0, this.timeLeft - (performance.now() - (this.timeLeftAt || 0)) / 1000);
    const urgency = 1 - Math.min(1, tl / RULES.bombTime);
    u.uAlpha.value = (0.35 + urgency * 0.65) * (0.75 + 0.25 * Math.max(0, this.bombModel.userData.light.visible ? 1 : 0));
    if (me.alive) this.hud.blastPreview(blastDamage(bl.bf, me.pos.x, me.pos.y, me.pos.z, me.armor, RULES), me.hp);
    else this.hud.blastPreview(null);
  }

  // ---------- local player ----------
  canBuy() {
    if (!this.me.alive || this.mg) return false;
    if (this.practice || this.dm) return true;
    if (this.phase !== 'freeze' && this.phase !== 'live') return false;
    if (this.roundElapsed >= RULES.buyTime) return false;
    return this.world.nearSpawn(this.me.team, this.me.pos.x, this.me.pos.z, 14);
  }

  toggleBuy(open = !this.buyOpen) {
    if (open && !this.canBuy()) { if (this.me.alive) sfx.playDeny(); return; }
    if (open === this.buyOpen) return;
    this.buyOpen = open;
    // free the mouse so you can click the menu, then grab it again
    if (!this.settings.touch) {
      if (open) this.input.releaseForMenu();
      else if (!this.paused) this.input.requestLock();
    }
  }

  equip(id, quiet = false) {
    const w = itemDef(id);
    if (!w) return;
    const me = this.me;
    if (id === me.weapon && !quiet) return;
    if (this.sprayWall && id !== me.weapon) this.sprayWall.clear();     // (a new gun: a clean spray wall)
    me.weapon = id;
    Object.assign(me, { reloading: 0, zoom: 0, rezoom: 0, recoilIdx: 0, recP: 0, recY: 0, burstLeft: 0, fireInacc: 0, autoReloadAt: 0, inspectAt: -1, swingAt: -10 });
    me.deployUntil = this.clock + w.deploy;
    this.ammoOf(id);
    this.setViewModel();
    this.sendTimer = 0;     // tell the host straight away
    this.cancelReloadSfx();
    sfx.playEquip(id);
  }

  // mouse wheel / touch ⇄: primary → pistol → (spoon) → bomb → …
  cycleWeapon(dir) {
    const order = [this.me.inv.primary, this.me.inv.secondary, this.me.melee, 'c4'].filter(id => this.owns(id));
    const i = order.indexOf(this.me.weapon);
    return order[(i + dir + order.length) % order.length];
  }

  eligibleUse() {
    const me = this.me, b = this.bomb;
    if (!me.alive || this.phase === 'freeze') return null;
    if (me.team === 'atk' && b.state === 'carried' && b.carrier === this.myId && this.world.siteAt(me.pos.x, me.pos.z) && me.onGround) return 'plant';
    if ((me.team === 'def' || this.practice) && b.state === 'planted' && Math.hypot(me.pos.x - b.x, me.pos.z - b.z) < 2.0 && Math.abs(me.pos.y - b.y) < 2.2) {
      return this.lookingAtBomb() ? 'defuse' : 'look';
    }
    return null;
  }

  lookingAtBomb() {
    const me = this.me, b = this.bomb;
    const dx = b.x - me.pos.x, dy = b.y + 0.15 - (me.pos.y + me.eyeOff), dz = b.z - me.pos.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    const fx = -Math.sin(me.yaw) * Math.cos(me.pitch), fy = Math.sin(me.pitch), fz = -Math.cos(me.yaw) * Math.cos(me.pitch);
    return (dx * fx + dy * fy + dz * fz) / d > 0.55;
  }

  updateLocal(dt) {
    const me = this.me, inp = this.input;
    const [lx, ly] = inp.takeLook(this.chatOpen || this.buyOpen ? 0 : dt);
    // the Courtyard's arrival scene: nothing moves you but it (Esc still opens the menu)
    if (this.arrive) {
      if (inp.consume('menu')) this.onPause();
      for (const a of ['jump', 'reload', 'alt', 'w1', 'w2', 'w3', 'w5', 'next', 'prev', 'swap', 'drop', 'use', 'inspect', 'flashlight', 'click', 'buy', 'note', 'map', 'chatAll', 'chatTeam', 'escape']) inp.consume(a);
      this.arriveStep(dt);
      return;
    }
    const w = itemDef(me.weapon);
    const zoomK = me.zoom ? w.zoom[me.zoom - 1] / (this.settings.fov || 75) : 1;
    if (me.alive) {
      me.yaw -= lx * zoomK;
      me.yaw = Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw));      // (kept within −π…π; everything that blends yaws takes the short way round)
      me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch - ly * zoomK));
      if (cheat('aim')) this.adminAim(dt);
    }
    if (inp.consume('flashlight')) this.toggleFlashlight();
    if (inp.consume('chatAll')) this.openChat(false);
    if (inp.consume('chatTeam')) this.openChat(true);
    if (inp.consume('buy')) this.toggleBuy();
    const closedBuy = inp.consume('escape') && this.buyOpen;
    if (closedBuy) this.toggleBuy(false);
    if (inp.consume('menu') && !closedBuy && !this.buyOpen) this.onPause();
    if (this.buyOpen && !this.canBuy()) this.toggleBuy(false);

    if (!me.alive) {
      // spectating: a click (or the mouse wheel down) watches the next player, a right-click (or wheel up) the one before;
      // on phones the ◀ ▶ buttons (spec-bar) do it
      const canSwitch = performance.now() - me.deathTime > 1500;
      const fwd = inp.consume('click') | inp.consume('next'), back = inp.consume('alt') | inp.consume('prev');
      if (canSwitch && fwd) this.cycleSpectate(1);
      else if (canSwitch && back) this.cycleSpectate(-1);
      for (const a of ['jump', 'reload', 'alt', 'w1', 'w2', 'w3', 'w5', 'next', 'prev', 'swap', 'drop', 'use', 'inspect', 'flashlight']) inp.consume(a);
      return;
    }

    if (this.mg) {
      // the Minigames: E / the hand button picks a floatie up (or catches one thrown at you), fire / the aim button
      // throws it; jumping works; no guns, nothing to buy. Nobody moves during the countdown.
      if (inp.consume('click') && this.mgc) this.mgc.throw();
      if (inp.consume('use') && this.mgc) this.mgc.use();
      for (const a of ['reload', 'alt', 'w1', 'w2', 'w3', 'w5', 'next', 'prev', 'swap', 'drop', 'buy', 'note', 'map', 'inspect']) inp.consume(a);
      this.updateMovement(dt, !!(this.mgc && this.mgc.frozen()));
      if (this.mgc) this.mgc.clamp(me.pos);
      return;
    }
    if (this.br) {
      // the Poolrooms: fire / tap throws the floatie you hold; on a slide nothing else happens
      if (this.pool && this.poolc) {
        if (inp.consume('click')) this.poolc.throw();
        if (this.poolc.rideStep()) { for (const a of ['use', 'jump', 'note', 'inspect']) inp.consume(a); return; }
      }
      // Level 1: at the crank, E, a click or a tap is a press: sent the moment it happens (Input.onPress), not on the
      // next frame, so a slow frame rate doesn't make you late
      if (this.ring) { inp.consume('click'); inp.consume('use'); }
      // Green Hills: R (the reload key) / the lock button locks or unlocks the front door you are at, from inside
      if (this.gh && inp.consume('reload')) { const li = this.lockTarget(); if (li >= 0) this.transport.send({ t: 'lock', i: li }); }
      // no guns, no bomb: just moving (any weapon keys do nothing)
      for (const a of ['reload', 'alt', 'w1', 'w2', 'w3', 'w5', 'next', 'prev', 'swap', 'drop', 'click', 'buy']) inp.consume(a);
      // N / the note button: write or draw a note; nothing else happens while the note is open
      if (inp.consume('note') && this.fx) this.fx.openEditor();
      // M / the map button: the map you've drawn by walking (open or shut)
      if (inp.consume('map') && this.fx && !this.gar && !this.pool && !this.cy && !this.gh) this.fx.toggleMap();      // (no self-drawn map in Levels 1 and 2, the Courtyard or Green Hills)
      if (this.fx && this.fx.editing) { inp.consume('use'); inp.consume('inspect'); if (inp.consume('escape')) this.fx.closeEditor(); return; }
      // F (the inspect key) is the flashlight in here, as well as L
      if (inp.consume('inspect') && !this.pool) this.toggleFlashlight();
      // E / the hand button: a door, a switch, climbing up for the red key; Level 1: a fuse, the fuse box, the crank
      if (inp.consume('use')) {
        const u = this.useTarget();
        if (this.pool) this.poolc.use(u);
        else if (u && u.kind === 'fuse') this.transport.send({ t: 'fuseTake', i: u.i });
        else if (u && u.kind === 'box') {
          if (this.myFuse() >= 0) this.transport.send({ t: 'fuseIn' });
          else { this.hud.center('', this.settings.touch ? 'Tap [[hand]] to put in a fuse' : `Press ${this.key('use')} to put in a fuse`, '#d8d2c0', 1.6); sfx.playBR('fuseEmpty', { x: this.world.def.gar.fuse.x, y: 1.35, z: this.world.def.gar.fuse.z + 0.2 }, 0, 0.7); }
        } else if (u && u.kind === 'crank') this.openRing();
        else if (u && u.kind === 'ckey') this.transport.send({ t: 'keyTake', i: u.i });
        else if (u && u.kind === 'closet') { if (this.ghHides.has(u.i)) this.hud.center('', 'Someone is hiding in there', '#cfd6c0', 1.6); else this.transport.send({ t: 'hide', i: u.i }); }
        else if (u && u.kind === 'unhide') this.transport.send({ t: 'unhide' });
        else if (u && u.kind === 'cart') { if (this.carts.full(u.i)) this.hud.center('', 'The golf cart is full', '#cfd6c0', 1.6); else this.transport.send({ t: 'cartIn', i: u.i }); }
        else if (u && u.kind === 'cartOut') this.transport.send({ t: 'cartOut' });
        else if (u && u.kind === 'trap') {
          if (this.myKey() >= 0) this.transport.send({ t: 'keyIn' });
          else { const T = this.world.def.cy.trap; sfx.playBR('fuseEmpty', { x: (T.x0 + T.x1) / 2, y: 0.2, z: (T.z0 + T.z1) / 2 }, 0, 0.6); }
        }
        else if (u) this.transport.send(u.kind === 'door' ? { t: 'door', i: u.i } : u.kind === 'switch' ? { t: 'switch', i: u.i } : { t: 'boost' });
      }
      // Level 1: walked away from the crank (or the shutter is up): its ring goes
      if (this.ring || this.ringAsk) this.ringCheck();
      // up on someone's shoulders (or holding someone up): nobody moves until it's done
      const b = this.boostMe;
      if (b) {
        const t = this.clock - b.t0;
        if (t > b.dur) this.boostMe = null;
        else {
          me.vel.x = me.vel.y = me.vel.z = 0;
          if (b.climber) {
            const up = Math.min(1, t / 0.45, (b.dur - t) / 0.45);
            me.pos.x += (b.x - me.pos.x) * Math.min(1, dt * 6); me.pos.z += (b.z - me.pos.z) * Math.min(1, dt * 6);
            me.pos.y = 0.95 * up * up * (3 - 2 * up);
          }
          return;
        }
      }
      // (hidden in a closet: you stay where you are)
      if (this.gh && this.ghMine != null) { this.ghHold(); this.updateMovement(dt, true); this.ghHold(); return; }
      // (in a golf cart: the driver drives it with the move keys / the left stick; the one beside them rides along)
      if (this.gh && this.carts && this.carts.mine) { inp.consume('jump'); this.carts.drive(dt, inp); return; }
      this.updateMovement(dt, false);
      if (this.gh && this.carts) this.carts.pushOut(me.pos);      // (walking into a cart: you stop against it)
      return;
    }
    const use = this.eligibleUse();
    // E / ✋ with nothing to plant or defuse: swap for the gun you're looking at (deathmatch doors open by themselves)
    if (inp.consume('use') && use !== 'plant' && use !== 'defuse' && use !== 'look') this.tryPick();
    if (inp.consume('drop')) this.dropWeapon();
    const wasUsing = me.using;
    me.using = (use === 'plant' || use === 'defuse') && inp.useHeld;
    if (me.using) { me.zoom = 0; me.rezoom = 0; }
    if (wasUsing && !me.using) me.useCooldown = this.clock + 0.15;   // short delay before you can shoot again
    const frozen = this.phase === 'freeze' || me.using;

    this.updateMovement(dt, frozen);
    this.updateWeapon(dt, frozen);
  }

  // Backrooms: Shift (the walk key) or holding the run button on a phone sprints
  sprinting() { return !!(this.input.walk || (this.pool ? this.input.runHeld : this.input.jumpHeld)); }      // (the Poolrooms: the jump button jumps, the run button sprints)

  // CS-style ground friction + acceleration, air-strafing and bunny-hop timing
  // Teammates' heads you could stand on: [{ x, z, r, top, id }]
  boostPlatforms() {
    const out = [];
    for (const r of this.remotes.values()) {
      if (!r.alive || !this.isMate(r) || !r.buf.length) continue;
      out.push({ id: r.id, x: r.rp.x, z: r.rp.z, r: BOOST_R, top: r.rp.y + PLAYER_HEIGHT });
    }
    return out;
  }

  updateMovement(dt, frozen) {
    const me = this.me, inp = this.input, now = this.clock;
    const w = itemDef(me.weapon);
    // (no jumping in the Backrooms)
    if (inp.consume('jump') && (!this.br || this.pool)) me.jumpAt = now;   // remembered briefly so a press just before landing counts

    const mx = frozen ? 0 : inp.move.x, my = frozen ? 0 : inp.move.y;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    const rx = Math.cos(me.yaw), rz = -Math.sin(me.yaw);
    let wx = fx * my + rx * mx, wz = fz * my + rz * mx;
    const wl = Math.hypot(wx, wz);
    const amount = Math.min(1, wl);
    if (wl > 0) { wx /= wl; wz /= wl; }
    const gait = inp.walk ? WALK : 1;
    const wading = me.pos.y < 0.3 && this.world.waterAt(me.pos.x, me.pos.z) > 0;   // knee-deep canal water
    // the Backrooms: you walk (quietly) unless you hold Shift / the run button to sprint
    // the Poolrooms: on a ladder nothing else moves you; in deep water you swim (80 % of a walk); knee-deep water
    // hardly slows you, waist-deep a little more
    const pw = this.water ? this.poolWater() : null;
    if (pw && this.poolLadder(dt, wx, wz, amount, pw)) return;
    // no climbing out over a pool's edge any more (owner's request): only ladders and the lane pool's steps
    const EDGE_CLIMB = false;
    if (EDGE_CLIMB && pw && this.poolEdge(dt, wx, wz, amount, pw)) return;
    const swim = !!(pw && pw.swim);
    const maxSpeed = this.mg ? (swim ? MG.speed.swim : MG.speed.run * gait) * (this.mgc ? this.mgc.speedK() : 1)      // (the Minigames: running is the normal pace)
      : pw ? (swim ? BR.walk * 0.8 : (this.sprinting() ? BR.sprint : BR.walk) * (pw.depth > 0.62 ? 0.8 : pw.depth > 0.05 ? 0.95 : 1))
      : this.br ? (this.sprinting() ? BR.sprint : BR.walk) * (wading ? 0.8 : 1)      // (Level 1's puddles slow you a little)
      : runSpeed(w, me.zoom > 0) * gait * (1 - TAGGING.slow * me.tag) * (1 - me.landSlow) * (wading ? WADE : 1);
    const wish = maxSpeed * amount * (cheat('speed') ? SPEED_K : 1);      // (admin panel: speed boost)
    const v = me.vel;

    if (me.onGround || swim) {
      let jumped = false;
      if (!frozen && !swim && me.jumpAt >= 0 && now - me.jumpAt < 0.1) {
        v.y = JUMP_V; me.onGround = false; me.jumpAt = -1; jumped = true;
        me.peakY = me.pos.y; me.airTime = 0;
      }
      if (!jumped) {
        // friction
        const sp = Math.hypot(v.x, v.z);
        if (sp < 0.02) { v.x = 0; v.z = 0; } else {
          const drop = swim ? sp * 2.2 * dt : Math.max(sp, STOP_SPEED) * FRICTION * dt;      // (water: you glide to a stop)
          const k = Math.max(0, sp - drop) / sp;
          v.x *= k; v.z *= k;
        }
      }
      if (wish > 0) {
        const sp = Math.hypot(v.x, v.z);
        const cur = v.x * wx + v.z * wz;
        let A = swim ? 3.2 : ACCEL;
        if (cur < -0.2 * sp && !swim) A *= COUNTER_STRAFE;     // counter-strafe: stop in a frame or two
        const add = wish - cur;
        if (add > 0) {
          const acc = Math.min(A * dt * Math.max(wish, maxSpeed * 0.5), add);
          v.x += wx * acc; v.z += wz * acc;
        }
      }
    } else if (wish > 0) {
      const cur = v.x * wx + v.z * wz;
      const add = Math.min(wish, AIR_CAP) - cur;
      if (add > 0) {
        const acc = Math.min(AIR_ACCEL * wish * dt, add);
        v.x += wx * acc; v.z += wz * acc;
      }
    }
    const hs = Math.hypot(v.x, v.z);
    if (hs > MAX_SPEED) { v.x *= MAX_SPEED / hs; v.z *= MAX_SPEED / hs; }

    // standing on a teammate: they carry you along as they move
    const plats = this.boostPlatforms();
    if (me.standingOn) {
      const mate = plats.find(pl => pl.id === me.standingOn);
      if (mate && me.mateLast) {
        const dx = mate.x - me.mateLast.x, dz = mate.z - me.mateLast.z;
        if (Math.hypot(dx, dz) < 1 && !this.world.blocked(me.pos.x + dx, me.pos.z + dz, PLAYER_RADIUS, me.pos.y, 0.1, PLAYER_HEIGHT)) {
          me.pos.x += dx; me.pos.z += dz;
        }
      }
      me.mateLast = mate ? { x: mate.x, z: mate.z } : null;
    }
    const wasGround = me.onGround;
    me.onGround = this.world.move(me.pos, v, dt, PLAYER_RADIUS, me.onGround || swim, PLAYER_HEIGHT, plats);
    if (pw) this.poolFloat(dt);
    // (dropped in right at a pool's edge, e.g. off the drained Great Pool's lip: out of its side, poolmap.js)
    if (pw && !me.swim) { const sp = poolUnstickSpot(this.world, me.pos.x, me.pos.y, me.pos.z, PLAYER_RADIUS, PLAYER_HEIGHT); if (sp) { me.pos.x = sp.x; me.pos.z = sp.z; } }
    const under = me.onGround ? plats.find(pl => Math.abs(pl.top - me.pos.y) < 0.02 && (me.pos.x - pl.x) ** 2 + (me.pos.z - pl.z) ** 2 < pl.r * pl.r) : null;
    if ((under && under.id) !== me.standingOn) { me.standingOn = under ? under.id : null; me.mateLast = under ? { x: under.x, z: under.z } : null; }
    if (!me.onGround) {
      if (wasGround && v.y <= 0) { me.peakY = me.pos.y; me.airTime = 0; }   // walked off a ledge
      me.peakY = Math.max(me.peakY, me.pos.y);
      me.airTime += dt;
    } else if (!wasGround) this.onLand(now);

    me.tag = Math.max(0, me.tag - dt / TAGGING.time);
    me.landSlow = Math.max(0, me.landSlow - dt * 2.2);
    me.landPen = Math.max(0, me.landPen - dt * 3);

    const speed = Math.hypot(v.x, v.z);
    // wading can't be done quietly: even walking splashes
    const inWater = this.water ? !!(pw && pw.depth > 0.05 && me.onGround) : me.onGround && me.pos.y < 0.3 && this.world.waterAt(me.pos.x, me.pos.z) > 0;
    if (me.onGround && (inWater ? speed > 0.8 : speed > STEP_SPEED && (this.br || !inp.walk))) {
      me.stepTimer -= dt;
      if (me.stepTimer <= 0) {
        me.stepTimer = inWater ? 0.42 : 0.34;
        sfx.playStep({ surface: inWater ? 'water' : this.surfaceAt(me.pos.x, me.pos.y, me.pos.z) });
        if (inWater) this.addRipple(me.pos.x, me.pos.z, 0.7);
      }
    }
    // swimming: a stroke every so often sends rings out (and so does just floating there, now and then)
    if (me.swim) {
      me.stepTimer -= dt * (speed > 0.5 ? 1 : 0.22);
      if (me.stepTimer <= 0) { me.stepTimer = 0.62; this.addRipple(me.pos.x, me.pos.z, speed > 0.5 ? 1 : 0.5); if (speed > 0.5) sfx.playStep({ surface: 'water' }); }
    }
    this.vmBob += dt * speed * 1.6 * (me.onGround ? 1 : 0);
  }

  // ---- the Poolrooms: water ----
  // the water where I am: how deep it is over the floor under me, where a swimmer floats, and whether I am swimming
  poolWater() {
    const me = this.me, b = this.world.bodyAt(me.pos.x, me.pos.z);
    if (!b) return { depth: 0, swim: false, y: 0 };
    const floor = this.world.groundAt(me.pos.x, me.pos.z, PLAYER_RADIUS, me.pos.y, 0.05);
    const depth = b.y - floor, floatY = b.y - POOL.swim;
    return { depth: Math.max(0, b.y - me.pos.y), y: b.y, floatY, deep: depth > POOL.deep, swim: depth > POOL.deep && me.pos.y <= floatY + 0.03 };
  }
  // after moving: deep water holds you up (your head never goes under), and falling into it is a splash, not a landing
  poolFloat(dt) {
    const me = this.me, w = this.poolWater();
    const was = !!me.swim;
    if (w.deep && me.pos.y <= w.floatY + 0.03) {
      if (!was && me.vel.y < -2.5) { this.addRipple(me.pos.x, me.pos.z, 2.2); sfx.playLand({ surface: 'water', hard: Math.min(1, -me.vel.y / 9) }); this.vmLand = 0.5; me.vel.x *= 0.4; me.vel.z *= 0.4; me.dunk = this.clock; }
      else if (!was) this.addRipple(me.pos.x, me.pos.z, 1.2);
      me.pos.y = w.floatY; me.vel.y = 0;
      me.swim = true; me.onGround = false; me.airTime = 0; me.peakY = me.pos.y;
      this.poolUnstick();
    } else me.swim = false;
  }
  // Falling in close to a pool's side (or a wall) could leave you inside its edge: the edge only blocks below the
  // deck, so you dropped into it from above and then every stroke was blocked (owner: "you get stuck"). If the
  // spot you float at is blocked, move to the nearest free spot of water (poolmap.js poolUnstickSpot).
  poolUnstick() {
    const me = this.me, sp = poolUnstickSpot(this.world, me.pos.x, me.pos.y, me.pos.z, PLAYER_RADIUS, PLAYER_HEIGHT, true);
    if (sp) { me.pos.x = sp.x; me.pos.z = sp.z; }
  }
  // a ladder: push towards it (from the water, or from a drained pool's floor) to climb; step off the deck at one
  // and you catch it; pull away to go down. Returns true while you are on one.
  // Out over a pool's edge (owner's request: not only at the ladders): swim up against the side and keep pushing
  // towards it, and you pull yourself up onto the floor beyond (hands on the edge, up, then over), in under a second.
  // Not where the plan says no (poolmap.js noClimb). Returns true while you are climbing out.
  poolEdge(dt, wx, wz, amount, pw) {
    const me = this.me, W = this.world, P = W.def.pool;
    let c = me.edgeClimb;
    if (!c) {
      if (!me.swim || amount < 0.5 || this.clock < (me.edgeFree || 0)) return false;
      // the side has to be right in front of you (no more open water there)
      const nx = me.pos.x + wx * (PLAYER_RADIUS + 0.22), nz = me.pos.z + wz * (PLAYER_RADIUS + 0.22);
      if (W.bodyAt(nx, nz) && !W.blocked(nx, nz, 0.05, me.pos.y, 0.05, PLAYER_HEIGHT)) return false;
      // and dry floor just beyond it, no higher than you can pull yourself up, with room to stand
      for (const d of [0.7, 0.95, 1.2]) {
        const x = me.pos.x + wx * d, z = me.pos.z + wz * d, g = W.groundAt(x, z, PLAYER_RADIUS, pw.y, 0.6), b = W.bodyAt(x, z);
        if (g < pw.y - 0.05 || g - me.pos.y > 1.7 || (b && b.y > g + 0.05) || W.blocked(x, z, PLAYER_RADIUS, g, 0.1) || !P.climbOK(x, z)) continue;
        c = me.edgeClimb = { t0: this.clock, x0: me.pos.x, y0: me.pos.y, z0: me.pos.z, x1: x, y1: g, z1: z, dx: wx, dz: wz, dur: 0.8 };
        sfx.playPool('stroke', null, 0, 0.9, 1.2);
        this.addRipple(me.pos.x, me.pos.z, 1.3);
        break;
      }
      if (!c) return false;
    }
    const k = Math.min(1, (this.clock - c.t0) / c.dur);
    // up first (pulling on the edge), then forward over it
    const up = smoothstep(Math.min(1, k / 0.6)), fwd = smoothstep(Math.max(0, (k - 0.35) / 0.65));
    me.pos.x = c.x0 + (c.x1 - c.x0) * fwd; me.pos.z = c.z0 + (c.z1 - c.z0) * fwd; me.pos.y = c.y0 + (c.y1 - c.y0) * up;
    me.vel.x = me.vel.y = me.vel.z = 0; me.swim = false; me.onGround = false; me.airTime = 0; me.peakY = me.pos.y;
    if (k >= 1) {
      me.pos.x = c.x1; me.pos.y = c.y1; me.pos.z = c.z1; me.onGround = true; me.edgeClimb = null; me.edgeFree = this.clock + 0.4;
      sfx.playStep({ surface: 'tile' });
      return false;
    }
    return true;
  }

  poolLadder(dt, wx, wz, amount, pw) {
    const me = this.me;
    let L = me.ladder || null;
    if (!L) {
      if (this.clock < (me.ladderFree || 0)) return false;
      for (const c of this.poolLadders) {
        if (me.pos.y > c.top - 0.25 || me.pos.y < c.bottom - 0.6) continue;
        const fx = c.x - c.nx * 0.36, fz = c.z - c.nz * 0.36;
        if ((me.pos.x - fx) ** 2 + (me.pos.z - fz) ** 2 > 0.6 * 0.6) continue;
        const toward = (wx * c.nx + wz * c.nz) * amount;
        if (toward > 0.3 || (!me.onGround && !me.swim && me.vel.y < -0.5 && me.pos.y > c.top - 1.3 && Math.hypot(me.vel.x, me.vel.z) < 3.2)) { L = c; break; }
      }
      if (!L) return false;
      me.ladder = L; me.climbed = 0;
    }
    const toward = (wx * L.nx + wz * L.nz) * amount, side = Math.abs(-wx * L.nz + wz * L.nx) * amount;
    const fx = L.x - L.nx * 0.36, fz = L.z - L.nz * 0.36;
    me.pos.x += (fx - me.pos.x) * Math.min(1, dt * 10); me.pos.z += (fz - me.pos.z) * Math.min(1, dt * 10);
    me.vel.x = me.vel.y = me.vel.z = 0;
    const dir = toward > 0.2 ? 1 : toward < -0.2 ? -1 : 0;
    me.pos.y += dir * 1.7 * dt; me.climbed += Math.abs(dir) * 1.7 * dt;
    me.onGround = false; me.swim = false; me.airTime = 0; me.peakY = me.pos.y; me.climbDir = dir;
    // a rung under your hands every 27 cm
    if (me.climbed > 0.27) { me.climbed -= 0.27; sfx.playStep({ surface: 'metal' }); }
    const b = this.world.bodyAt(fx, fz), floor = this.world.groundAt(fx, fz, 0.2, me.pos.y, 0.05);
    const low = b && b.y - floor > POOL.deep ? b.y - POOL.swim : floor;
    const jump = this.input.consume('jump');
    if (me.pos.y >= L.top - 0.02 && !L.wall) {
      // over the top: onto the deck
      me.pos.x = L.x + L.nx * 0.5; me.pos.z = L.z + L.nz * 0.5; me.pos.y = L.top; me.onGround = true; me.ladder = null; me.ladderFree = this.clock + 0.5;
      return false;
    }
    if (L.wall) me.pos.y = Math.min(me.pos.y, L.top - 0.05);
    if (me.pos.y <= low + 0.01) {
      me.pos.y = low;
      // at the foot: let go by pulling away, moving sideways, or jumping
      if (dir < 0 || side > 0.4 || jump) { me.ladder = null; me.ladderFree = this.clock + 0.4; return false; }
    } else if (jump) { me.ladder = null; me.ladderFree = this.clock + 0.5; return false; }
    return true;
  }

  onLand(now) {
    const me = this.me;
    const fall = Math.max(0, me.peakY - me.pos.y);
    me.landedAt = now;
    // the Poolrooms: more than 6 m onto a hard floor kills (the host decides; deep water never lands you here)
    if (this.pool && fall > FALL_KILL && me.alive) { this.transport.send({ t: 'fell', h: Math.round(fall * 100) / 100 }); this.shake = 2; sfx.playLand({ surface: 'tile', hard: 1 }); }
    if (me.airTime < 0.12 && fall < 0.3) return;
    const hop = me.jumpAt >= 0 && now - me.jumpAt < 0.08;
    const fallLoss = Math.max(0, fall - 1.4) * 0.08;
    if (hop) {
      // a well-timed jump keeps nearly all your speed; the later the press, the more you lose
      const loss = Math.min(0.5, 0.04 + (now - me.jumpAt) * 0.6 + fallLoss);
      me.vel.x *= 1 - loss; me.vel.z *= 1 - loss;
    } else {
      me.landSlow = Math.min(0.6, 0.2 + Math.max(0, fall - 0.6) * 0.12 + fallLoss);
      me.landPen = Math.min(2, 1 + fall * 0.3);
    }
    this.vmLand = Math.min(1, 0.4 + fall * 0.25);
    // (the Poolrooms: only a real drop thumps — its stairs' small steps banged on every step)
    if (fall > (this.water ? 1.2 : 0.4) && !this.input.walk) sfx.playLand({ surface: this.surfaceAt(me.pos.x, me.pos.y, me.pos.z), hard: Math.min(1, fall / 3) });
  }

  updateWeapon(dt, frozen) {
    const me = this.me, inp = this.input, now = this.clock;
    // switching: 1 main gun, 2 pistol, 5 bomb, wheel cycles; touch ⇄ swaps guns (and the bomb)
    if (inp.consume('w1') && me.inv.primary) this.equip(me.inv.primary);
    if (inp.consume('w2') && me.inv.secondary) this.equip(me.inv.secondary);
    if (inp.consume('w3') && me.melee) this.equip(me.melee);
    if (inp.consume('w5') && this.owns('c4')) this.equip('c4');
    if (inp.consume('next')) this.equip(this.cycleWeapon(1));
    if (inp.consume('prev')) this.equip(this.cycleWeapon(-1));
    if (inp.consume('swap')) this.equip(this.cycleWeapon(1));
    if (inp.consume('inspect') && me.reloading <= 0 && !me.zoom && !me.using && this.clock >= me.deployUntil) { me.inspectAt = this.clock; me.show = null; }
    if (me.weapon === 'c4') { this.updateBombHeld(dt); return; }
    if (me.weapon === me.melee) { this.updateMelee(dt, frozen); return; }
    const w = WEAPONS[me.weapon];
    const a = this.ammoOf(me.weapon);

    if (inp.consume('alt')) this.altAction();
    if (inp.consume('reload')) this.startReload();
    if (me.autoReloadAt && now >= me.autoReloadAt) { me.autoReloadAt = 0; this.startReload(); }

    // reloading
    if (me.reloading > 0) {
      me.reloading -= dt;
      if (me.reloading <= 0) {
        if (w.reloadType === 'shell') {
          if (a.res > 0 && a.mag < w.mag) { a.mag++; a.res--; }
          me.reloading = a.mag < w.mag && a.res > 0 ? w.reload : 0;
          if (me.reloading > 0) this.reloadSfx = sfx.reloadSequence(me.weapon, false);   // the next shell
          else if (me.reloadEmpty) { me.inspectAt = this.clock; me.show = 'rack'; }      // (it was empty: racked, only for show)
        } else {
          const take = Math.min(w.mag - a.mag, a.res);
          a.mag += take; a.res -= take;
          me.reloading = 0;
        }
      }
    }
    // snipers scope back in after the bolt is worked
    if (me.rezoom && now >= me.rezoomAt) {
      if (me.reloading <= 0 && !me.using) me.zoom = me.rezoom;
      me.rezoom = 0;
    }

    // shooting
    const blocked = frozen || this.buyOpen || me.using || now < me.useCooldown;
    const clicked = inp.consume('click');
    if (w.alt === 'burst' && me.burst) {
      if (clicked && !blocked && now >= me.nextShot && now >= me.deployUntil && me.burstLeft === 0) { me.burstLeft = 3; me.burstNext = now; }
      if (me.burstLeft > 0 && now >= me.burstNext) {
        if (blocked || !this.fireOnce(true)) me.burstLeft = 0;
        else {
          me.burstLeft--;
          me.burstNext = now + w.burstInterval;
          if (me.burstLeft === 0) me.nextShot = now + w.burstCooldown;
        }
      }
    } else if (inp.fire && !blocked && (w.auto || clicked)) this.fireOnce(false);
    if (!inp.fire) me.clickedEmpty = false;

    // recoil + inaccuracy recovery
    const since = now - me.lastFire;
    if (w.auto) {
      me.recoilIdx = recoilRecover(w, me.recoilIdx, since, dt);     // (each gun resets at its own speed: `reset` in weapons.js)
      const [ry, rp] = patternAt(w, me.recoilIdx);
      me.recY = ry; me.recP = rp;
    } else {
      const k = Math.exp(-dt * 7);
      me.recP *= k; me.recY *= k;
    }
    me.fireInacc *= Math.exp(-dt * 3 / w.recover);
    const hk = Math.exp(-dt * 9);
    me.hurtP *= hk; me.hurtY *= hk;
  }

  // The bomb in your hands (key 5) can't shoot; aim punch still settles.
  updateBombHeld(dt) {
    const me = this.me, inp = this.input;
    inp.consume('click'); inp.consume('alt'); inp.consume('reload');
    me.recP *= Math.exp(-dt * 7); me.recY *= Math.exp(-dt * 7);
    me.fireInacc = 0;
    const hk = Math.exp(-dt * 9);
    me.hurtP *= hk; me.hurtY *= hk;
  }

  // The spoon in your hands (key 3): fire slashes (hold to keep swinging), alt (right-click / 🥄) stabs.
  updateMelee(dt, frozen) {
    const me = this.me, inp = this.input, now = this.clock;
    inp.consume('reload');
    const clicked = inp.consume('click'), alt = inp.consume('alt');
    const blocked = frozen || this.buyOpen || me.using || now < me.useCooldown || now < me.deployUntil || now < me.nextShot;
    if (!blocked) {
      if (alt) this.swing(true);
      else if (inp.fire || clicked) this.swing(false);
    }
    me.recP *= Math.exp(-dt * 7); me.recY *= Math.exp(-dt * 7);
    me.fireInacc = 0;
    const hk = Math.exp(-dt * 9);
    me.hurtP *= hk; me.hurtY *= hk;
  }

  // One swing of the spoon. Like a knife it has a short reach and is forgiving about aim:
  // straight ahead is tried first, then a small ring round the crosshair.
  swing(stab) {
    const me = this.me, a = stab ? SPOON.stab : SPOON.slash, now = this.clock;
    me.inspectAt = -1;
    const ex = me.pos.x, ey = me.pos.y + me.eyeOff, ez = me.pos.z;
    const pitch = me.pitch + me.hurtP, yaw = me.yaw + me.hurtY;
    const fwd = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    const RING = [[0, 0], [0.15, 0], [-0.15, 0], [0, 0.15], [0, -0.15], [0.11, 0.11], [-0.11, 0.11], [0.11, -0.11], [-0.11, -0.11]];
    let best = null, wall = null;
    for (const [ax, ay] of RING) {
      const dir = fwd.clone().addScaledVector(right, ax).addScaledVector(up, ay).normalize();
      const tr = this.world.trace(ex, ey, ez, dir.x, dir.y, dir.z, a.range + 0.2);
      // walls, crates and barrels all stop a spoon
      let stop = tr.solid ? tr.t : Infinity;
      if (tr.pen.length) stop = Math.min(stop, tr.pen[0][0]);
      for (const r of this.remotes.values()) {
        if (!r.alive || !r.buf.length) continue;
        const h = rayVsPlayer(ex, ey, ez, dir.x, dir.y, dir.z, r.rp.x, r.rp.y, r.rp.z, r.rp.yaw);
        if (h && h.t <= a.range && h.t < stop && (!best || h.t < best.t)) best = { ...h, id: r.id, dir };
      }
      if (best) break;
      if (!wall && stop <= a.range) wall = { t: stop, dir };
    }
    const r2 = v => Math.round(v * 100) / 100;
    let hit = null;
    sfx.playSwing();
    if (best) {
      const p = [ex + best.dir.x * best.t, ey + best.dir.y * best.t, ez + best.dir.z * best.t].map(r2);
      hit = { id: best.id, part: best.part, p };
      this.spawnPuff(p[0], p[1], p[2], 0.6, '#c0201a', 0.35, false);
      sfx.playSpoonHit();
      this.shake = Math.min(1, this.shake + 0.25);
    } else if (wall) {
      const t = Math.max(0, wall.t - 0.05);
      this.impactFx(ex + wall.dir.x * t, ey + wall.dir.y * t, ez + wall.dir.z * t, [-wall.dir.x, -wall.dir.y, -wall.dir.z], { sound: false });
      sfx.playSpoonWall();
    }
    this.transport.send({ t: 'melee', stab: stab ? 1 : 0, o: [ex, ey, ez].map(r2), hit, wall: wall ? 1 : 0 });
    me.nextShot = now + (best ? a.hit : a.miss);
    me.swingAt = now; me.swingStab = stab; me.swingDir = -me.swingDir;
  }

  altAction() {
    const me = this.me, w = WEAPONS[me.weapon], now = this.clock;
    if (me.using) return;
    me.inspectAt = -1;
    if (w.alt === 'scope') {
      if (me.reloading > 0) return;
      me.zoom = (me.zoom + 1) % 3;
      me.rezoom = 0;
      sfx.playClick();
    } else if (w.alt === 'burst') {
      me.burst = !me.burst;
      sfx.playClick();
      this.hud.center('', me.burst ? 'Burst fire' : 'Semi-automatic', '#fff', 1);
    }
  }

  startReload() {
    const me = this.me, w = WEAPONS[me.weapon], a = this.ammoOf(me.weapon);
    if (me.reloading > 0 || a.mag >= w.mag || a.res <= 0 || me.using) return;
    me.inspectAt = -1;
    me.reloading = w.reload;
    me.reloadEmpty = a.mag === 0;
    if (this.sprayWall) this.sprayWall.clear(a.mag === 0);     // (an empty magazine: kept until your next shot)
    me.zoom = 0; me.rezoom = 0;
    me.burstLeft = 0;
    this.cancelReloadSfx();
    this.reloadSfx = sfx.reloadSequence(me.weapon, me.reloadEmpty);
  }

  currentSpread() {
    const me = this.me, w = WEAPONS[me.weapon];
    if (!w) return 0.01;    // bomb in hand
    let s = w.type === 'sniper' && me.zoom ? w.scoped : w.stand;
    // accurate again once you're below 34 % of this gun's top speed
    const max = runSpeed(w, false);
    const thr = max * ACCURATE_SPEED;
    const hs = Math.hypot(me.vel.x, me.vel.z);
    const moveK = Math.max(0, Math.min(1, (hs - thr) / (max - thr)));
    s += w.move * moveK;
    if (!me.onGround) s += w.air;
    s += w.air * 0.35 * me.landPen;
    s += me.fireInacc;
    if (w.alt === 'burst' && me.burst) s += w.burstSpread;
    return s;
  }

  // on the ground, not landing, and slower than the speed where this gun is accurate
  standingStill(w) {
    const me = this.me;
    return me.onGround && me.landPen < 0.05 && Math.hypot(me.vel.x, me.vel.z) <= runSpeed(w, false) * ACCURATE_SPEED;
  }

  // returns true if a bullet was fired
  fireOnce() {
    const me = this.me, w = WEAPONS[me.weapon], a = this.ammoOf(me.weapon);
    const now = this.clock;
    if (now < me.deployUntil) return false;
    if (!(w.alt === 'burst' && me.burst) && now < me.nextShot) return false;
    if (me.reloading > 0) {
      // shotguns that load shell by shell can fire mid-reload
      if (w.reloadType === 'shell' && a.mag > 0) { me.reloading = 0; this.cancelReloadSfx(); } else return false;
    }
    if (a.mag <= 0) {
      if (!me.clickedEmpty) { sfx.playDryFire(); me.clickedEmpty = true; }
      if (a.res > 0) this.startReload();
      return false;
    }
    if (!cheat('ammo')) a.mag--;      // (admin panel: infinite ammo)
    me.nextShot = now + w.interval;
    me.lastFire = now;
    me.inspectAt = -1;

    const ex = me.pos.x, ey = me.pos.y + me.eyeOff, ez = me.pos.z;
    // the first bullet goes where you aim; recoil only affects the ones after it
    const pitch = me.pitch + me.recP + me.hurtP;
    const yaw = me.yaw - me.recY + me.hurtY;
    const fwd = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = new THREE.Vector3().crossVectors(right, fwd).normalize();
    let spread = this.currentSpread();
    // an automatic gun's first bullet (its spray fully reset) goes exactly on the crosshair when you stand still
    if (w.auto && w.pellets === 1 && me.recoilIdx < 0.05 && this.standingStill(w)) spread = 0;
    if (cheat('recoil')) spread = 0;      // (admin panel: no recoil, no spread)
    const penM = penMetres(w);
    const silenced = !!w.silenced;

    const hits = [], ends = [];
    const muzzle = this.muzzleWorld();
    const board = this.sprayWall;
    if (board) board.shot(w, ex, ey, ez, me.yaw + me.hurtY, me.pitch + me.hurtP, me.recoilIdx < 0.05);
    for (let i = 0; i < w.pellets; i++) {
      const ang = Math.random() * Math.PI * 2, rad = Math.sqrt(Math.random()) * spread;
      const dir = fwd.clone().addScaledVector(right, Math.cos(ang) * rad).addScaledVector(up, Math.sin(ang) * rad).normalize();
      const tr = this.world.trace(ex, ey, ez, dir.x, dir.y, dir.z, 300);
      // cover that is too thick for this weapon stops the bullet inside it
      let wallT = tr.t;
      if (tr.pen.length) {
        let used = 0;
        for (const [p0, p1] of tr.pen) {
          if (p0 >= wallT) break;
          used += p1 - p0;
          if (used >= penM) { wallT = Math.min(wallT, p1 - (used - penM)); break; }
        }
      }
      let best = null;
      for (const r of this.remotes.values()) {
        if (!r.alive || !r.buf.length) continue;
        const h = rayVsPlayer(ex, ey, ez, dir.x, dir.y, dir.z, r.rp.x, r.rp.y, r.rp.z, r.rp.yaw);
        if (h && h.t < wallT && (!best || h.t < best.t)) best = { ...h, id: r.id };
      }
      // the practice range's spray wall: the bullet stops on it and leaves a hole there (on your screen only)
      const boardT = board ? board.hit(ex, ey, ez, dir.x, dir.y, dir.z) : Infinity;
      if (boardT < (best ? best.t : wallT)) {
        board.addHole(ex + dir.x * boardT, ey + dir.y * boardT, ez + dir.z * boardT);
        const bend = [ex + dir.x * boardT, ey + dir.y * boardT, ez + dir.z * boardT].map(v => Math.round(v * 100) / 100);
        if (ends.length < 3) ends.push(bend);
        if (i < 3 && !me.zoom) this.addTracer(muzzle.x, muzzle.y, muzzle.z, bend[0], bend[1], bend[2]);
        continue;
      }
      const t = best ? best.t : wallT;
      const end = [ex + dir.x * t, ey + dir.y * t, ez + dir.z * t].map(v => Math.round(v * 100) / 100);
      // splinters where the bullet enters cover
      if (tr.pen.length && tr.pen[0][0] < t && i < 3) {
        const p0 = tr.pen[0][0];
        this.spawnPuff(ex + dir.x * p0, ey + dir.y * p0, ez + dir.z * p0, 0.5, '#b08850', 0.4, false);
      }
      if (best) {
        hits.push({ id: best.id, part: best.part, p: end });
        const f = penFactor(tr.pen, best.t, penM);
        this.spawnPuff(end[0], end[1], end[2], 0.7 * Math.max(0.4, f), '#c0201a', 0.35, false);
      } else if (tr.solid && wallT >= tr.t) {
        this.impactFx(end[0] + tr.nx * 0.05, end[1] + tr.ny * 0.05, end[2] + tr.nz * 0.05, [tr.nx, tr.ny, tr.nz], { own: true });
      }
      if (ends.length < 3) ends.push(end);
      if (i < 3 && !me.zoom) this.addTracer(muzzle.x, muzzle.y, muzzle.z, end[0], end[1], end[2]);
    }
    this.transport.send({ t: 'shot', w: w.id, o: [ex, ey, ez].map(v => Math.round(v * 100) / 100), e: ends, hits, s: silenced ? 1 : 0 });

    sfx.playShot(w.id, { silenced });
    if (w.id === 'mag7') { this.cancelReloadSfx(); this.boltSfx = sfx.pumpSequence(w.id); }
    // springy view-model recoil: harder-hitting guns kick more
    const R = this.vmRec || (this.vmRec = { z: 0, zv: 0, p: 0, pv: 0, r: 0, rv: 0 });
    const s = Math.min(1.7, 0.45 + (w.damage * w.pellets) / 70);
    R.zv += 0.65 * s; R.pv += 0.3 * s; R.rv += (Math.random() - 0.5) * 1.6 * s;   // mostly a push back; the climb comes from the real recoil
    this.vmKick = 1;
    this.vmFlash.visible = !me.zoom && !silenced;
    this.vmFlash.material.rotation = Math.random() * Math.PI;
    if (!silenced && this.gfx.effects !== 'low') {
      this.muzzleLight.position.copy(muzzle);
      this.muzzleLight.intensity = 5;
      this.muzzleTimer = 0.05;
    } else { this.muzzleTimer = 0.03; }
    if (this.casings.length && w.type !== 'shotgun' && !w.bolt) this.ejectCasing(muzzle, yaw);

    // recoil: automatic guns follow their fixed pattern, the rest kick randomly
    if (w.auto) me.recoilIdx = Math.min(w.mag, me.recoilIdx + 1);
    else {
      me.recP += w.kick[0] * (0.85 + Math.random() * 0.3);
      me.recY += (Math.random() - 0.5) * 2 * w.kick[1];
    }
    me.fireInacc = Math.min(w.fire * 6 + 0.001, me.fireInacc + w.fire);
    if (cheat('recoil')) { me.recoilIdx = 0; me.recP = 0; me.recY = 0; me.fireInacc = 0; }
    if (w.bolt) {
      if (me.zoom) { me.rezoom = me.zoom; me.zoom = 0; }
      me.rezoomAt = now + w.interval * 0.8;
      this.cancelReloadSfx();
      this.boltSfx = sfx.boltSequence(w.id);
    }
    if (a.mag === 0 && a.res > 0) me.autoReloadAt = now + 0.25;
    return true;
  }

  muzzleWorld() {
    if (!this.viewModel || this.me.zoom) {
      return TMP.set(this.me.pos.x, this.me.pos.y + this.me.eyeOff - 0.1, this.me.pos.z).clone();
    }
    // project the view-model muzzle into the world camera
    const p = this.viewModel.userData.muzzle.getWorldPosition(new THREE.Vector3());
    p.project(this.vmCamera);
    p.z = 0.9;
    p.unproject(this.camera);
    const eye = new THREE.Vector3(this.me.pos.x, this.me.pos.y + this.me.eyeOff, this.me.pos.z);
    return eye.lerp(p, 0.9);
  }

  // ---------- admin panel (adminpanel.js; only the admin account, once the host has confirmed it) ----------
  // enemies the admin cheats may look at: alive, seen, not a teammate (everyone in deathmatch), no monsters
  adminTargets() {
    const out = [];
    for (const r of this.remotes.values()) {
      if (!r.alive || r.dummy || !r.buf.length || !r.rp || r.id === 'monster' || r.team === 'monster' || r.escaped || this.isMate(r)) continue;
      out.push(r);
    }
    return out;
  }

  // Aim assist: turns you onto the head of the enemy nearest your crosshair (within 25 degrees) that no wall hides,
  // allowing for the recoil, so the bullets land on the head
  adminAim(dt) {
    const me = this.me;
    if (!WEAPONS[me.weapon] || !this.world) return;
    const ex = me.pos.x, ey = me.pos.y + me.eyeOff, ez = me.pos.z;
    const fx = -Math.sin(me.yaw) * Math.cos(me.pitch), fy = Math.sin(me.pitch), fz = -Math.cos(me.yaw) * Math.cos(me.pitch);
    const cone = Math.cos(25 * Math.PI / 180);
    let best = null;
    for (const r of this.adminTargets()) {
      const dx = r.rp.x - ex, dy = r.rp.y + 1.6 - ey, dz = r.rp.z - ez, d = Math.hypot(dx, dy, dz);
      if (d < 0.5 || d > 150) continue;
      const c = (dx * fx + dy * fy + dz * fz) / d;
      if (c < cone) continue;
      const tr = this.world.trace(ex, ey, ez, dx / d, dy / d, dz / d, d);
      if (tr.solid && tr.t < d - 0.3) continue;
      if (!best || c > best.c) best = { dx, dy, dz, c };
    }
    if (!best) return;
    const yaw = Math.atan2(-best.dx, -best.dz) + me.recY - me.hurtY;
    const pitch = Math.atan2(best.dy, Math.hypot(best.dx, best.dz)) - me.recP - me.hurtP;
    const k = 1 - Math.exp(-dt * 30);
    me.yaw += Math.atan2(Math.sin(yaw - me.yaw), Math.cos(yaw - me.yaw)) * k;
    me.yaw = Math.atan2(Math.sin(me.yaw), Math.cos(me.yaw));
    me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch + (pitch - me.pitch) * k));
  }

  // Wall hack: a red see-through figure over every enemy, drawn on top of everything
  updateXray() {
    const on = cheat('wall');
    if (!this.xray) { if (!on) return; this.xray = new Map(); }
    const seen = new Set();
    if (on) {
      for (const r of this.adminTargets()) {
        let g = this.xray.get(r.id);
        if (!g) {
          g = new THREE.Group();
          const mat = new THREE.MeshBasicMaterial({ color: 0xff3b3b, transparent: true, opacity: 0.55, depthTest: false, depthWrite: false });
          const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.9, 4, 10), mat);
          body.position.y = 0.85;
          const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), mat);
          head.position.y = 1.6;
          g.add(body, head);
          g.traverse(o => { o.renderOrder = 999; o.frustumCulled = false; });
          this.scene.add(g);
          this.xray.set(r.id, g);
        }
        g.position.set(r.rp.x, r.rp.y, r.rp.z);
        seen.add(r.id);
      }
    }
    for (const [id, g] of this.xray) {
      if (seen.has(id)) continue;
      this.scene.remove(g);
      g.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      this.xray.delete(id);
    }
  }

  // who you can watch while dead: your living teammates (anyone alive if none)
  spectatable() {
    const list = [...this.remotes.values()].filter(r => r.alive && !r.dummy && r.team !== 'monster' && !r.escaped);
    const mates = list.filter(r => this.isMate(r));
    return mates.length ? mates : list;
  }

  // dir 1: the next player, -1: the one before
  cycleSpectate(dir = 1) {
    const pool = this.spectatable();
    if (!pool.length) { this.me.spectate = null; return; }
    const i = pool.findIndex(r => r.id === this.me.spectate);
    const k = i < 0 ? (dir > 0 ? 0 : pool.length - 1) : (i + (dir > 0 ? 1 : -1) + pool.length) % pool.length;
    this.me.spectate = pool[k].id;
  }

  // ---------- remote interpolation ----------
  updateRemotes(dt) {
    const rt = performance.now() - INTERP_DELAY;
    for (const r of this.remotes.values()) {
      if (r.sprayIdx > 0) { const sw = WEAPONS[r.sprayW]; r.sprayIdx = sw ? recoilRecover(sw, r.sprayIdx, this.clock - r.sprayAt, dt) : 0; }
      const b = r.buf;
      if (!b.length) { r.model.root.visible = false; continue; }
      let s0 = b[0], s1 = b[b.length - 1];
      for (let i = b.length - 1; i >= 0; i--) {
        if (b[i].t <= rt) { s0 = b[i]; s1 = b[i + 1] || b[i]; break; }
      }
      const span = s1.t - s0.t;
      const k = span > 0 ? Math.min(1, Math.max(0, (rt - s0.t) / span)) : 1;
      const px = r.rp.x, py = r.rp.y, pz = r.rp.z;
      r.rp.x = s0.x + (s1.x - s0.x) * k;
      r.rp.y = s0.y + (s1.y - s0.y) * k;
      r.rp.z = s0.z + (s1.z - s0.z) * k;
      r.rp.yaw = angleLerp(s0.yaw, s1.yaw, k);
      r.rp.pitch = s0.pitch + (s1.pitch - s0.pitch) * k;
      const speed = dt > 0 ? Math.hypot(r.rp.x - px, r.rp.z - pz) / dt : 0;
      const vy = dt > 0 ? (r.rp.y - py) / dt : 0;
      if (dt > 0) {
        const kv = Math.min(1, dt * 12);
        r.vel.x += ((r.rp.x - px) / dt - r.vel.x) * kv; r.vel.y += (vy - r.vel.y) * kv; r.vel.z += ((r.rp.z - pz) / dt - r.vel.z) * kv;
      }
      r.speed = Math.min(Math.hypot(r.vel.x, r.vel.z), 8);

      const m = r.model;
      const hidden = this.me.spectate === r.id && !this.me.alive;
      // the dead are shown as ragdolls instead
      m.root.visible = !hidden && r.alive && !r.hidden;
      if (!m.monster) m.root.position.set(r.rp.x, r.rp.y, r.rp.z);
      if (this.arrive && this.arrive.carY && this.inLiftCar(r.rp.x, r.rp.z)) m.root.position.y += this.arrive.carY;      // (in the car with me on the way up)
      // Level 1: taken over. Held by its tendrils, then pulled into the opening in its body (shiftmodel.js TAKE), gone
      if (!m.monster && r.engulf != null) {
        // (on the creature's own take-over clock, so the pull matches what it does on this screen)
        const mon = this.remotes.get('monster'), mk = mon && mon.model && mon.model.key, mine = mk && mk.startsWith(`take:${r.id}:`);
        const T = mine ? mon.model.modeT : performance.now() / 1000 - r.engulf < 2 ? 0 : 9, k = takePull(T);
        if (T < TAKE.close && !r.alive && mon) {
          if (!r.takeFrom) r.takeFrom = { x: r.rp.x, y: r.rp.y, z: r.rp.z, yaw: r.rp.yaw };
          const F = r.takeFrom, mx = mon.rp.x - Math.sin(mon.rp.yaw) * 0.15, mz = mon.rp.z - Math.cos(mon.rp.yaw) * 0.15, jerk = T < 0.5 ? Math.sin(T * 40) * 0.02 : 0;
          m.root.visible = !hidden && k < 0.97;
          m.root.position.set(F.x + (mx - F.x) * k + jerk, F.y + (mon.rp.y + 0.75 - F.y) * k + Math.min(1, T * 6) * 0.05, F.z + (mz - F.z) * k);
          const sc = 1 - 0.88 * Math.pow(k, 1.3);
          m.root.scale.set(sc, sc, sc);
          m.root.rotation.set(-1.1 * k, Math.atan2(-(mon.rp.x - F.x), -(mon.rp.z - F.z)) + Math.PI, Math.sin(T * 23) * 0.06 * (1 - k));
          animateModel(m, dt, { speed: 0, pitch: 0.3, air: true });
          continue;
        }
        r.engulf = null; r.takeFrom = null; m.root.scale.set(1, 1, 1); m.root.rotation.set(0, r.rp.yaw, 0);
      }
      if (m.shifter) { this.updateShifter(r, dt, speed, vy, py); continue; }
      if (m.monster) {
        m.root.visible = r.alive;
        const mode = String(r.w || '').split(':');      // the host sends 'm:<mode>:<n>[:id of the body in its hand]'
        r.mode = mode[1] || 'walk'; r.modeN = Number(mode[2]) || 0; r.dragId = mode[3] || null;
        let fdt = dt;
        if (r.mode === 'freeze') fdt = 0;                // frozen: it holds the pose it was caught in
        m.root.position.set(r.rp.x, r.rp.y, r.rp.z);
        m.root.rotation.set(0, r.rp.yaw, 0);
        // taller than the doors: it ducks to get through a doorway
        let duck = 0;
        for (const d of this.world.doors || []) {
          const along = (r.rp.x - d.cx) * d.nx + (r.rp.z - d.cz) * d.nz, lat = Math.abs(-(r.rp.x - d.cx) * d.nz + (r.rp.z - d.cz) * d.nx);
          if (lat < 1.2) duck = Math.max(duck, 1 - Math.max(0, Math.abs(along) - 0.4) / 1.1);
        }
        // the Courtyard's figure (figmodel.js): its own walk, stare, window, doors and catch
        if (m.figure) {
          animateFigure(m, fdt, { speed: r.speed, mode: r.mode, duck: Math.max(0, duck), lookYaw: r.rp.pitch });
          if (r.mode === 'notice' && r.lastMode !== 'notice') this.shake = Math.max(this.shake, Math.hypot(r.rp.x - this.me.pos.x, r.rp.z - this.me.pos.z) < 14 ? 0.4 : 0);
          r.lastMode = r.mode;
          this.monsterSounds(r, dt, speed);
          continue;
        }
        // its eyes: barely there in the light, two burning points in the dark or in your flashlight
        if (m.setGlow && this.fx) m.setGlow(this.fx.eyeGlow(r));
        // (its head: the host sends where its target is, as an angle from straight ahead, in the pitch field)
        animateMonster(m, fdt, { speed: r.speed, mode: r.mode, side: Number(mode[2]) || 0, duck: Math.max(0, duck), lookYaw: r.rp.pitch });
        // its head snapping onto someone: a short whine from the motor in its neck
        if (m.tall && r.mode === 'notice' && r.lastMode !== 'notice') sfx.playBR('servo', { x: r.rp.x, y: r.rp.y + 2.5, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 2, r.rp.z), 1.2);
        r.lastMode = r.mode;
        this.monsterSounds(r, dt, speed);
        continue;
      }
      if (r.w === 'none') setModelWeapon(m, 'none');
      else if (itemDef(r.w)) { setModelWeapon(m, r.w); const sk = this.skinOf(r, r.w); setModelSkin(m, sk, skinLook(sk)); }
      if (this.gar) this.setHandFuse(m, r.alive && this.fuseHeldBy(r.id));
      if (this.cy) this.setHandKey(m, r.alive && this.keyHeldBy(r.id));
      // Green Hills: sitting in a golf cart (drawn on its seat, where the cart is drawn, not where the last update said)
      const seat = r.alive && this.carts ? this.carts.seatOf(r.id) : null;
      if (seat) {
        m.root.position.set(seat.x, seat.y, seat.z);
        m.root.rotation.set(0, seat.yaw, 0);
        animateModel(m, dt, { speed: 0, pitch: r.rp.pitch, sit: CART.seatY });
        if (m.label) m.label.visible = true;
        continue;
      }
      if (r.alive) {
        m.root.rotation.set(0, r.rp.yaw, 0);
        const fx = -Math.sin(r.rp.yaw), fz = -Math.cos(r.rp.yaw);
        // the Poolrooms (and the Minigames' pool): swimming in deep water, or on a ladder
        let swim = false, climb = null;
        if (this.water) {
          const b = this.world.bodyAt(r.rp.x, r.rp.z);
          if (b) { const fl = this.world.groundAt(r.rp.x, r.rp.z, 0.3, r.rp.y + 0.05, 0.05); swim = b.y - fl > POOL.deep && r.rp.y < b.y - POOL.swim + 0.15; }
          if (m.root.userData.setWaterY) m.root.userData.setWaterY(b ? b.y : -1000);
          for (const L of this.poolLadders) if (Math.hypot(r.rp.x - (L.x - L.nx * 0.36), r.rp.z - (L.z - L.nz * 0.36)) < 0.15 && r.rp.y < L.top - 0.05 && !swim) climb = r.rp.y;
        }
        animateModel(m, dt, {
          speed: r.speed, fwd: r.vel.x * fx + r.vel.z * fz, side: r.vel.x * -fz + r.vel.z * fx,
          pitch: r.rp.pitch, air: Math.abs(r.vel.y) > 1.2 && !swim && climb == null, use: !!r.use, swim, climb, reload: this.reloadOf(r),
        });
      }
      if (m.label) m.label.visible = r.alive;
      if (!r.alive || r.dummy) continue;
      this.remoteSteps(r, speed, vy, py, dt);
    }
  }

  // How far someone else is into a reload: { name: which clip (vmclips.js), k: 0-1 }, or null. Their game only says whether they
  // are reloading (r.rl: 1 with rounds left, 2 from empty), so the time runs from the moment that is first seen here
  reloadOf(r) {
    const w = WEAPONS[r.w], now = this.clock;
    if (r.rlW !== r.w || !r.alive) { r.rlW = r.w; r.rlAt = r.rackAt = null; }
    if (!w || !r.alive) return null;
    const shell = w.reloadType === 'shell';
    if (r.rl) { if (r.rlAt == null) { r.rlAt = now; r.rackAt = null; } r.rlEmpty = r.rl === 2; }
    else if (r.rlAt != null) { r.rlAt = null; if (shell && r.rlEmpty) r.rackAt = now; }      // (a shotgun fed from empty is racked after its last shell)
    if (r.rackAt != null && (now - r.rackAt > inspectLength(r.w, 'rack') || r.lastShotAt > r.rackAt - 0.15)) r.rackAt = null;
    const o = r.rlNow || (r.rlNow = { name: null, k: 0 });
    if (r.rlAt != null) { const t = (now - r.rlAt) / w.reload; o.name = shell ? 'shell' : r.rlEmpty ? 'empty' : 'tac'; o.k = shell ? t % 1 : Math.min(1, t); return o; }
    if (r.rackAt != null) { o.name = 'rack'; o.k = (now - r.rackAt) / inspectLength(r.w, 'rack'); return o; }
    o.name = null;
    return null;
  }

  // a player's footsteps (running ones: walking is silent) and landings, as everyone else hears them
  // (Level 1: its copy of a player goes through here too, so it sounds exactly like them)
  remoteSteps(r, speed, vy, py, dt) {
    {
      const d = Math.hypot(r.rp.x - this.me.pos.x, r.rp.z - this.me.pos.z);
      const wet = this.water ? this.world.waterAt(r.rp.x, r.rp.z) > r.rp.y + 0.05 : r.rp.y < 0.3 && this.world.waterAt(r.rp.x, r.rp.z) > 0;
      if ((wet ? speed > 0.8 : speed > STEP_SPEED) && Math.abs(vy) < 0.5) {
        r.stepTimer -= dt;
        if (r.stepTimer <= 0) {
          r.stepTimer = wet ? 0.42 : 0.34;
          if (d < 35) sfx.playStep({ pos: { x: r.rp.x, y: r.rp.y + 0.05, z: r.rp.z }, surface: this.surfaceAt(r.rp.x, r.rp.y, r.rp.z), occ: this.occlusion(r.rp.x, r.rp.y + 0.3, r.rp.z) });
          if (wet && d < 60) this.addRipple(r.rp.x, r.rp.z, 0.7);
        }
      }
      // landings are audible too
      if (vy < -2) { if (r.fallFrom == null) r.fallFrom = py; }
      else if (r.fallFrom != null && vy > -0.3) {
        const fall = r.fallFrom - r.rp.y;
        r.fallFrom = null;
        if (fall > (this.water ? 1.2 : 0.5) && d < 30) sfx.playLand({ pos: { x: r.rp.x, y: r.rp.y + 0.05, z: r.rp.z }, surface: this.surfaceAt(r.rp.x, r.rp.y, r.rp.z), hard: Math.min(1, fall / 3), occ: this.occlusion(r.rp.x, r.rp.y + 0.3, r.rp.z) });
      }
    }
  }

  liftOpen() { const sh = this.world.doors.find(d => d.lock === 'shutter'); return !!(sh && sh.open && this.garSt && this.garSt.power); }

  // ---------- Level 1: the fuses ----------
  myFuse() { return this.garSt ? this.garSt.fuses.findIndex(f => f.state === 1 && f.holder === this.myId) : -1; }
  fuseHeldBy(id) { return !!(this.garSt && id && this.garSt.fuses.some(f => f.state === 1 && f.holder === id)); }
  // the fuse in reach in front of you (still where it was found), or -1
  fuseTarget() {
    const me = this.me, fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    let best = -1, bd = Infinity;
    this.garSt.fuses.forEach((f, i) => {
      if (f.state !== 0 || Math.abs(f.y - (me.pos.y + 1.0)) > 1.2) return;
      const dx = f.x - me.pos.x, dz = f.z - me.pos.z, d = Math.hypot(dx, dz);
      if (d > 1.55 || (d > 0.8 && (dx * fx + dz * fz) / d < 0.25)) return;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  // ---------- the Courtyard: the keys ----------
  myKey() { return this.cySt ? this.cySt.keys.findIndex(k => k.state === 1 && k.holder === this.myId) : -1; }
  keyHeldBy(id) { return !!(this.cySt && id && this.cySt.keys.some(k => k.state === 1 && k.holder === id)); }
  // the key in reach in front of you (still where it was found), or -1
  keyTarget() {
    const me = this.me, fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    let best = -1, bd = Infinity;
    this.cySt.keys.forEach((k, i) => {
      if (k.state !== 0 || Math.abs(k.y - (me.pos.y + 1.0)) > 1.2) return;
      const dx = k.x - me.pos.x, dz = k.z - me.pos.z, d = Math.hypot(dx, dz);
      if (d > 1.55 || (d > 0.8 && (dx * fx + dz * fz) / d < 0.25)) return;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }
  // a player's model holding a key in its right hand
  setHandKey(model, on) {
    if (!model || !model.armR || !model.armR.hand) return;
    if (on && !model.handKey) { model.handKey = keyMesh(); model.handKey.scale.setScalar(1.4); model.handKey.rotation.set(0, 0, Math.PI / 2); model.handKey.position.set(0, 0.012, 0); model.armR.hand.add(model.handKey); }
    if (model.handKey) model.handKey.visible = !!on;
    model.armR.hand.userData.carry = !!on;      // (a closed fist: animateModel)
  }
  inLiftCar(x, z) { const L = this.world.def.cy.lift; return x > L.x0 - 0.1 && x < L.x1 + 0.1 && z > L.z0 - 0.6 && z < L.z1 + 0.1; }

  // ---------- the Courtyard's arrival: the lift comes up into the courtyard (owner's design) ----------
  // On every screen at the start of the level (not after a catch, not for someone joining later): the car rises out
  // of the shaft and stops level with the courtyard, its doors slide open, you step out and look up at the walls.
  // No control meanwhile; after 2 s any key or tap skips to the end. Its clock only runs while the game is (not
  // paused behind the "Ready?" menu).
  arriveStart() {
    const ud = this.builtMap.group.userData;
    this.arrive = { t: 0, carY: -ARRIVE.depth, base: null };
    ud.setCar(-ARRIVE.depth); ud.setCarDoors(0);
    document.body.classList.add('cy-arrive');
    this.arriveListen(true);
  }
  arriveListen(on) {
    if (on && !this.arriveSkip) {
      this.arriveSkip = (e) => { if (!this.arrive || this.paused || this.arrive.t < 2 || (e.type === 'keydown' && e.key === 'Escape')) return; this.arriveEnd(); };
      for (const ev of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(ev, this.arriveSkip, true);
    } else if (!on && this.arriveSkip) {
      for (const ev of ['keydown', 'pointerdown', 'touchstart']) window.removeEventListener(ev, this.arriveSkip, true);
      this.arriveSkip = null;
    }
  }
  arriveStep(dt) {
    const A = this.arrive, me = this.me, ud = this.builtMap.group.userData, T = ARRIVE;
    me.vel.x = me.vel.y = me.vel.z = 0;
    if (!me.alive) return;                                   // (waiting for the host to put us in the car)
    if (!A.base) { A.base = { x: me.pos.x, z: me.pos.z, yaw: me.yaw }; sfx.playBR('liftArrive', null, 0, 1.1); }
    A.t += dt;
    const t = A.t, cl = v => Math.max(0, Math.min(1, v));
    // the car slows as it comes up and stops dead level with the courtyard
    A.carY = -T.depth * Math.pow(1 - cl(t / T.rise), 2.2);
    ud.setCar(A.carY);
    if (t >= T.rise && !A.stopped) { A.stopped = true; this.shake = Math.max(this.shake || 0, 0.9); }
    if (t >= T.doors && !A.doorsSnd) { A.doorsSnd = true; const L = this.world.def.cy.lift; sfx.playBR('liftDoors', { x: (L.x0 + L.x1) / 2, y: 1.2, z: L.z0 + 0.2 }, 0, 0.9); }
    ud.setCarDoors(smoothstep(cl((t - T.doors) / 0.8)));
    // out of the car, and a long look up at the walls
    const sk = smoothstep(cl((t - T.step) / 1.3));
    me.pos.x = A.base.x; me.pos.z = A.base.z - T.out * sk; me.pos.y = 0;
    me.yaw = A.base.yaw;
    me.pitch = 0.62 * (smoothstep(cl((t - T.lookUp) / 0.9)) - smoothstep(cl((t - T.lookDown) / 0.9)));
    if (t >= T.end) this.arriveEnd();
  }
  arriveEnd() {
    const A = this.arrive, me = this.me, ud = this.builtMap.group.userData;
    if (!A) return;
    this.arrive = null;
    this.arriveListen(false);
    document.body.classList.remove('cy-arrive');
    ud.setCar(0); ud.setCarDoors(1);
    if (A.base && me.alive) { me.pos.x = A.base.x; me.pos.z = A.base.z - ARRIVE.out; me.pos.y = 0; me.yaw = A.base.yaw; }
    me.pitch = 0;
    sfx.startAmbience('courtyard', false, { x: this.world.width / 2, z: this.world.depth / 2 }, Math.max(this.world.width, this.world.depth) * 0.6);
    this.hud.center('The Courtyard', '', '#e9c79a', 4);
    this.brHintUntil = this.clock + 14;
  }

  // a player's model holding a fuse in its right hand (others see it; a copy of a carrier carries one too)
  setHandFuse(model, on) {
    if (!model || !model.armR || !model.armR.hand) return;
    if (on && !model.handFuse) { model.handFuse = fuseMesh(); model.handFuse.rotation.set(0, 0, Math.PI / 2); model.armR.hand.add(model.handFuse); }
    if (model.handFuse) model.handFuse.visible = !!on;
    model.armR.hand.userData.carry = !!on;      // (a closed fist: animateModel)
  }
  // your own gloved hand holding the fuse you carry, at the bottom right of the screen
  // (make: what is in it — the garage's fuse, the Courtyard's key)
  setupCarry(make = fuseMesh) {
    this.input.onPress = (a, at) => { if (this.ring && this.running && !this.paused && (a === 'use' || a === 'click')) this.crankPress(at); };
    // (a fist round it, its two ends — or the key's bit — showing; the hand's own y runs along what it holds)
    const g = new THREE.Group(), rubber = '#141414', hi = modelDetailHigh(), hand = makeGlove({ side: 1, pose: 'hook', rubber, hi }), w = hand.userData.wrist;
    const cuff = makeCuff({ rubber, hi, k: 1.2 }), way = new THREE.Vector3(0.30, -0.62, 0.72).normalize();
    cuff.position.copy(w); cuff.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), way);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.050, 0.0345, 0.32, 16), hazmatMat());
    arm.quaternion.copy(cuff.quaternion); arm.position.copy(w).addScaledVector(way, 0.19);
    const held = make();
    held.rotation.set(0, 0, Math.PI / 2);
    if (make !== fuseMesh) { held.scale.setScalar(1.25); held.position.y = 0.02; }
    g.add(hand, cuff, arm, held);
    g.visible = false;
    this.vmScene.add(g);
    this.carryVM = g;
  }
  updateCarry(dt) {
    const g = this.carryVM, me = this.me;
    if (!g) return;
    g.visible = me.alive && (this.cy ? this.myKey() >= 0 : this.myFuse() >= 0) && !this.ring;
    if (!g.visible) return;
    const t = this.clock, sp = Math.min(1, Math.hypot(me.vel.x, me.vel.z) / 4.5), b = t * (sp > 0.7 ? 11 : 7.5);
    g.position.set(0.25 + Math.sin(b) * 0.012 * sp, -0.25 - Math.abs(Math.cos(b)) * 0.01 * sp + Math.sin(t * 1.7) * 0.003, -0.52);
    g.scale.setScalar(0.8);
    g.rotation.set(-0.45, 0.35, 0.30);
    // (lit by the garage's light where you stand, and your flashlight)
    const ud = this.builtMap.group.userData, k = Math.max(0.12, Math.min(1, (ud.lightAt ? ud.lightAt(me.pos.x, me.pos.z, me.pos.y) : 0.5) * 1.2 + (me.light ? 0.4 : 0)));
    for (const L of this.vmScene.children) if (L.isLight) { if (L.userData.base == null) L.userData.base = L.intensity; L.intensity = L.userData.base * k; }
  }

  // ---------- Level 1: the crank's rhythm game ----------
  // E / the hand button at the crank asks the host for a ring (it starts the beat); then every press of E, a click or
  // the big tap button is one try: in the bright arc = one turn, anywhere else a mistake (the host decides)
  openRing() {
    const now = performance.now();
    if (this.ring || (this.ringAsk && now - this.ringAsk < 1200)) return;
    this.ringAsk = now;
    const b = document.getElementById('btn-use').getBoundingClientRect();
    this.ringAt = b.width > 0 ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : null;
    this.transport.send({ t: 'crankOn' });
  }
  closeRing(send = true) {
    if (this.ring && send) this.transport.send({ t: 'crankOff' });
    this.ring = null; this.ringAsk = 0;
    document.getElementById('crank-ring').classList.add('hidden');
    document.getElementById('btn-crank').classList.add('hidden');
  }
  ringCheck() {
    const me = this.me, c = this.world.def.gar.crank, sh = this.world.doors.find(d => d.lock === 'shutter');
    const away = !me.alive || Math.hypot(me.pos.x - c.x, me.pos.z - (c.z + 0.6)) > 2.3 || Math.abs(me.pos.y - c.y) > 1.4 || !sh || sh.open;
    if (away) this.closeRing();
    else if (!this.ring && this.ringAsk && performance.now() - this.ringAsk > 1500) this.ringAsk = 0;
  }
  // at: when the key / tap really happened (a busy frame can hold the event back): the host allows up to 0.12 s for it
  crankPress(at) {
    const r = this.ring;
    if (!r) return;
    const now = performance.now(), ago = Number.isFinite(at) && at <= now ? Math.min(120, Math.round(now - at)) : 0;
    r.pressAt = now;
    this.transport.send(ago > 0 ? { t: 'crankTap', ago } : { t: 'crankTap' });
  }
  // the ring, drawn in code: the track, the bright good arc, the mark going round, an inner line for how far the
  // shutter is up; it flashes green for a good turn, red (and shakes) for a mistake. On phones it sits round one big
  // tap button, where the hand button is.
  drawRing() {
    // (paused at the crank: the ring goes, or missed turns would keep slipping the shutter back)
    if (this.paused && (this.ring || this.ringAsk)) this.closeRing();
    const cv = document.getElementById('crank-ring'), btn = document.getElementById('btn-crank'), r = this.ring;
    if (!r) { cv.classList.add('hidden'); btn.classList.add('hidden'); return; }
    const touch = this.settings.touch, W = innerWidth, H = innerHeight, now = performance.now();
    const R = Math.round(Math.min(H * (touch ? 0.21 : 0.18), W * 0.3, 150));
    let cx = W / 2, cy = H / 2;
    if (touch && this.ringAt) { cx = this.ringAt.x; cy = this.ringAt.y; }
    cx = Math.max(R + 8, Math.min(W - R - 8, cx)); cy = Math.max(R + 8, Math.min(H - R - 8, cy));
    const dpr = Math.min(2, window.devicePixelRatio || 1), size = Math.round(R * 2 * dpr);
    if (cv.width !== size || cv.height !== size) { cv.width = size; cv.height = size; }      // (both: an untouched canvas is 300 x 150)
    const f = r.flash, fa = f ? (now - f.at) / 1000 : 9, bad = f && !f.ok && fa < 0.4, good = f && f.ok && fa < 0.3;
    const jx = bad ? (Math.random() - 0.5) * 10 * (1 - fa / 0.4) : 0, jy = bad ? (Math.random() - 0.5) * 10 * (1 - fa / 0.4) : 0;
    cv.style.width = cv.style.height = `${R * 2}px`;
    cv.style.left = `${cx - R + jx}px`; cv.style.top = `${cy - R + jy}px`;
    cv.classList.remove('hidden');
    if (touch) {
      const d = Math.round(R * 1.15);
      btn.style.width = btn.style.height = `${d}px`; btn.style.left = `${cx - d / 2}px`; btn.style.top = `${cy - d / 2}px`;
      btn.classList.remove('hidden');
    } else btn.classList.add('hidden');
    const g = cv.getContext('2d'), c = size / 2, TR = c * 0.8, lw = c * 0.13;
    g.clearRect(0, 0, size, size);
    g.lineCap = 'round';
    const arc = (rad, a0, a1, col, w) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.arc(c, c, rad, a0, a1); g.stroke(); };
    g.fillStyle = 'rgba(0,0,0,0.42)'; g.beginPath(); g.arc(c, c, c * 0.97, 0, Math.PI * 2); g.fill();
    arc(TR, 0, Math.PI * 2, bad ? `rgba(255,70,50,${0.35 + 0.5 * (1 - fa / 0.4)})` : 'rgba(255,255,255,0.22)', lw);
    const A = (k) => -Math.PI / 2 + k * Math.PI * 2;
    arc(TR, A(r.zone), A(r.zone + r.w), good ? '#c8ffd9' : '#e8b46a', lw * 1.25);
    // how far the shutter is up
    arc(c * 0.56, A(0), A(0) + Math.max(0.001, this.garSt.crank) * Math.PI * 2, 'rgba(255,255,255,0.6)', c * 0.04);
    // the mark
    const ph = (((now - r.t0) / 1000) / r.lap) % 1, a = A(ph), pulse = Math.max(0, 1 - (now - r.pressAt) / 150);
    const mx = c + Math.cos(a) * TR, my = c + Math.sin(a) * TR;
    g.strokeStyle = '#fff'; g.lineWidth = c * 0.035; g.beginPath(); g.moveTo(c + Math.cos(a) * TR * 0.78, c + Math.sin(a) * TR * 0.78); g.lineTo(c + Math.cos(a) * TR * 1.18, c + Math.sin(a) * TR * 1.18); g.stroke();
    g.fillStyle = good ? '#c8ffd9' : '#ffffff'; g.beginPath(); g.arc(mx, my, c * (0.075 + 0.04 * pulse), 0, Math.PI * 2); g.fill();
  }

  // Level 1's creature: the host sends who it looks like ('s:copy:<id>:walk', 's:take:<victim>:<was>', 's:form:…')
  updateShifter(r, dt, speed, vy, py) {
    const m = r.model, parts = String(r.w || 's:copy:~:still').split(':'), form = parts[1], A = parts[2];
    m.root.visible = r.alive;
    m.root.position.set(r.rp.x, r.rp.y, r.rp.z);
    m.root.rotation.set(0, r.rp.yaw, 0);
    r.mode = form;
    // (only once it shows itself do you feel it near: a copy gives nothing away at all)
    r.revealed = form === 'take' || (form === 'copy' && (parts[3] === 'hunt' || parts[3] === 'force'));
    r.ident = form === 'take' || form === 'copy' || form === 'form' ? A : null;
    const fx = -Math.sin(r.rp.yaw), fz = -Math.cos(r.rp.yaw);
    // (where the victim stood when it grabbed them: its tendrils go there)
    let victim = null;
    if (form === 'take') {
      if (!r.takeAt || r.takeAt.id !== A || r.takeAt.key !== parts[3]) {
        const v = A === this.myId ? this.me.pos : (this.remotes.get(A) || {}).takeFrom || (this.remotes.get(A) || {}).rp;
        r.takeAt = v ? { id: A, key: parts[3], x: v.x, y: v.y, z: v.z } : null;
      }
      if (r.takeAt) { m.root.updateMatrixWorld(); victim = m.root.worldToLocal(new THREE.Vector3(r.takeAt.x, r.takeAt.y + 1.0, r.takeAt.z)); }
    } else if (form !== 'copy' || !(m.key || '').startsWith('take:')) r.takeAt = null;
    if (!m.onCopy) m.onCopy = (c) => { c.root.traverse(o => { o.castShadow = true; }); };
    animateShifter(m, dt, { parts, speed: r.speed, fwd: r.vel.x * fx + r.vel.z * fz, side: r.vel.x * -fz + r.vel.z * fx, pitch: r.rp.pitch, nameOf: id => this.identName(id), victim });
    // a copy of someone carrying a fuse carries one too
    if (m.copy) this.setHandFuse(m.copy, form === 'copy' && this.fuseHeldBy(A));
    const d = Math.hypot(r.rp.x - this.me.pos.x, r.rp.z - this.me.pos.z) + Math.abs(r.rp.y - this.me.pos.y) * 2;
    for (const e of m.events) if (d < 45) sfx.playBR(e.kind, { x: r.rp.x, y: r.rp.y + 1.2, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 1.2, r.rp.z), e.gain);
    m.events.length = 0;
    if (r.revealed && r.alive) this.monsterDist = Math.min(this.monsterDist ?? Infinity, d);
    // its footsteps are a player's footsteps
    if (r.alive && form === 'copy') this.remoteSteps(r, speed, vy, py, dt);
  }

  // the name on the back of whoever it looks like (a player in the game, or a made-up teammate: '~Name')
  identName(id) {
    if (!id || id === '~') return '';
    if (id[0] === '~') return id.slice(1);
    if (id === this.myId) return this.settings.name;
    const r = this.remotes.get(id);
    if (r && r.name) (this.knownNames || (this.knownNames = new Map())).set(id, r.name);
    return r && r.name ? r.name : (this.knownNames && this.knownNames.get(id)) || '';
  }

  // the door you could open or shut right now: close by and in front of you (or right next to you), or -1
  // what E / the hand button would do where you stand: climb up for the red key, press a switch, or a door
  useTarget() {
    const me = this.me;
    if (this.pool) return this.poolc ? this.poolc.useTarget() : null;
    if (!me.alive || !this.br) return null;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    if (this.gar) {
      // Level 1: a fuse in reach (one at a time), the fuse box (until the power is on), the crank (until the shutter is up), then doors
      const P = this.world.def.gar, near = (o, r) => Math.abs(o.y - me.pos.y) < 1.5 && Math.hypot(o.x + o.nx * 0.7 - me.pos.x, o.z + o.nz * 0.7 - me.pos.z) < r;
      const sh = this.world.doors.find(d => d.lock === 'shutter');
      const fi = this.myFuse() < 0 ? this.fuseTarget() : -1;
      if (fi >= 0) return { kind: 'fuse', i: fi };
      if (!this.garSt.power && near(P.fuse, 1.7)) return { kind: 'box' };
      if (sh && !sh.open && near(P.crank, 1.7)) return { kind: 'crank' };
    }
    if (this.gh) {
      // Green Hills: hidden in a closet, E brings you out; a closet's door hides you in it; other doors open and shut
      if (this.ghMine != null) return { kind: 'unhide' };
      if (this.carts && this.carts.mine) return { kind: 'cartOut' };          // (in a golf cart: E gets you out)
      const di = this.doorTarget();
      if (di >= 0 && this.world.doors[di].role === 'closet') return { kind: 'closet', i: di };
      if (di >= 0) return { kind: 'door', i: di };
      const ci = this.carts ? this.carts.target(me.pos) : -1;
      return ci >= 0 ? { kind: 'cart', i: ci } : null;
    }
    if (this.cy) {
      // the Courtyard: a key in reach (one at a time), the trapdoor (until it is open), then doors
      const ki = this.myKey() < 0 ? this.keyTarget() : -1;
      if (ki >= 0) return { kind: 'ckey', i: ki };
      const T = this.world.def.cy.trap;
      if (!this.cySt.open && Math.abs(me.pos.y) < 0.6 && Math.hypot(me.pos.x - (T.x0 + T.x1) / 2, me.pos.z - (T.z0 + T.z1) / 2) < 2.1) return { kind: 'trap' };
    }
    if (this.keySpot && !this.keyTaken && Math.hypot(this.keySpot.x - me.pos.x, this.keySpot.z - me.pos.z) < 1.4) return { kind: 'key' };
    for (let i = 0; i < this.switchSpots.length; i++) {
      const s = this.switchSpots[i], dx = s.fx - me.pos.x, dz = s.fz - me.pos.z, d = Math.hypot(dx, dz);
      if (d < 1.8 && (dx * fx + dz * fz) / (d || 1) > 0.3) return { kind: 'switch', i };
    }
    const di = this.doorTarget();
    return di >= 0 ? { kind: 'door', i: di } : null;
  }

  doorTarget() {
    const me = this.me, ds = this.world.doors;
    if (!me.alive || !ds || !ds.length) return -1;
    const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
    let best = -1, bd = Infinity;
    ds.forEach((d, i) => {
      if (d.broken) return;                    // kicked in: nothing left to shut
      if (d.lock && d.open) return;            // a team door, once open, stays open
      if (d.lock === 'shutter' || Math.abs((d.y || 0) - me.pos.y) > 1.5) return;      // (Level 1: the shutter is wound by its crank; doors on the other floor)
      const dx = d.cx - me.pos.x, dz = d.cz - me.pos.z, dist = Math.hypot(dx, dz);
      if (dist > 1.9) return;
      const facing = (dx * fx + dz * fz) / (dist || 1);
      if (dist > 0.9 && facing < 0.3) return;
      const score = dist - facing;
      if (score < bd) { bd = score; best = i; }
    });
    return best;
  }

  // ---- Green Hills: closets and locks ----
  // the front door I can lock or unlock: one within reach, shut, and I am inside its house (-1 if none)
  lockTarget() {
    const me = this.me, plan = this.world.def.gh;
    if (!this.gh || !me.alive || this.ghMine != null || (this.carts && this.carts.mine)) return -1;
    const at = ghHouseAt(plan, me.pos.x, me.pos.z, me.pos.y);
    if (!at) return -1;
    const i = this.world.doors.findIndex(d => d.role === 'front' && d.house === at.h.id);
    const d = this.world.doors[i];
    return d && !d.open && Math.abs((d.y || 0) - me.pos.y) < 1.2 && Math.hypot(d.cx - me.pos.x, d.cz - me.pos.z) < 2.2 ? i : -1;
  }
  // hidden: keep me in the closet
  ghHold() {
    const V = this.ghView, me = this.me;
    if (!V) return;
    me.pos.x = V.ix; me.pos.y = V.iy; me.pos.z = V.iz; me.vel.x = me.vel.y = me.vel.z = 0; me.onGround = true;
  }
  ghHideMsg(m) {
    const d = this.world.doors[m.i];
    if (!d) return;
    const ud = this.builtMap.group.userData;
    if (m.t === 'hide') this.ghHides.set(m.i, m.id); else if (this.ghHides.get(m.i) === m.id) this.ghHides.delete(m.i);
    // the closet door opens and shuts again behind them (only in the picture: nobody else can walk in)
    if (!m.gone && this.setDoorView) { this.setDoorView(m.i, true, 1, false); setTimeout(() => { if (this.running) this.setDoorView(m.i, false, 1, false); }, 650); }
    if (!m.gone) {
      const at = { x: d.cx, y: (d.y || 0) + 1.1, z: d.cz }, occ = this.occlusion(at.x, at.y, at.z);
      sfx.playDoor(at, 'open', occ);
      setTimeout(() => { if (this.running) sfx.playDoor(at, 'shut', occ); }, 600);
    }
    if (m.id !== this.myId) return;
    if (m.t === 'hide') {
      // in: you stand inside, looking out at the door (its leaf isn't drawn for you: you see through the gap)
      const h = this.world.def.gh.houses.find(o => o.id === d.house);
      const wd = h ? h.wd : [0, 1];
      this.ghMine = m.i;
      this.ghView = { ix: d.inside.x, iy: d.y, iz: d.inside.z, x: h ? ghx(h, 6, 6.28) : d.cx, z: h ? ghz(h, 6, 6.28) : d.cz, y: d.y, yaw: Math.atan2(wd[0], wd[1]) };
      this.me.yaw = this.ghView.yaw; this.me.pitch = 0;
      this.ghHold();
      if (this.me.light) { this.me.light = false; this.transport.send({ t: 'light', on: false }); }
      if (ud.hideDoorLeaf) ud.hideDoorLeaf(m.i, true);
      document.getElementById('gh-closet').classList.remove('hidden');
    } else {
      this.ghOut();
      if (!m.gone && Number.isFinite(m.x)) { Object.assign(this.me.pos, { x: m.x, y: m.y, z: m.z }); this.me.vel.x = this.me.vel.y = this.me.vel.z = 0; }
    }
  }
  // no longer hidden (came out, or back at the start)
  ghOut() {
    if (this.ghMine == null) return;
    const ud = this.builtMap.group.userData;
    if (ud.hideDoorLeaf) ud.hideDoorLeaf(this.ghMine, false);
    this.ghMine = null; this.ghView = null;
    document.getElementById('gh-closet').classList.add('hidden');
  }

  // the monster's footsteps, and how close it is (the lights dip and buzz when it's near)
  monsterSounds(r, dt, speed) {
    const d = Math.hypot(r.rp.x - this.me.pos.x, r.rp.z - this.me.pos.z);
    this.monsterDist = Math.min(this.monsterDist ?? Infinity, r.alive ? d : Infinity);
    if (r.model && r.model.figure) {
      // the Courtyard's figure: a soft heavy step each time a foot comes down (its own step clock says when)
      if (r.model.stepHit) {
        r.model.stepHit = false;
        if (r.alive && d < 30) sfx.playBR('figStep', { x: r.rp.x, y: r.rp.y + 0.05, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 0.5, r.rp.z), r.use ? 1.4 : 0.85);
      }
      return;
    }
    if (r.model && r.model.tall) {
      // the tall one: a clank of metal each time a foot comes down (its own step clock says when)
      if (r.model.stepHit) {
        r.model.stepHit = false;
        if (r.alive && d < 34) sfx.playBR('clank', { x: r.rp.x, y: r.rp.y + 0.05, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 0.5, r.rp.z), r.use ? 1.5 : 1.0);
      }
      return;
    }
    if (!r.alive || speed < 0.6) return;
    r.stepTimer -= dt;
    if (r.stepTimer > 0) return;
    r.stepTimer = r.use ? 0.26 : 0.55;
    if (d < 32) sfx.playMonsterStep({ x: r.rp.x, y: r.rp.y + 0.05, z: r.rp.z }, this.occlusion(r.rp.x, r.rp.y + 0.5, r.rp.z), !!r.use);
  }

  // ---------- camera + view-model ----------
  updateCamera(dt) {
    const me = this.me, cam = this.camera;
    let x = me.pos.x, y = me.pos.y + me.eyeOff, z = me.pos.z;
    if (this.gh && this.carts && this.carts.mine && me.alive) y = me.pos.y + CART.eye;      // (sitting in a golf cart)
    if (this.arrive) y += this.arrive.carY;      // (the Courtyard's arrival: in the car, coming up the shaft)
    // you see about half of the recoil; bullets go where the full recoil puts them
    let yaw = me.yaw - me.recY * 0.5 + me.hurtY, pitch = me.pitch + me.recP * 0.5 + me.hurtP;
    let spec = null;     // the player we're watching from their eyes (their gun, scope and crosshair are shown)
    const esc = this.escapeScene, escT = esc ? this.clock - esc.t0 : 0;      // (game time: it runs with the frames)
    if (esc) {
      // the ending scene: up to the door, the white swallows everything, your time, then it fades back to watching the others
      const el = document.getElementById('br-escape'), d = esc.door;
      const wT = escT - (esc.delay || 0);          // (the lift: its doors shut and it sets off first)
      el.classList.toggle('hidden', wT > 7);
      el.style.opacity = String(wT < 1.9 ? 0 : wT < 2.9 ? (wT - 1.9) : wT < 6 ? 1 : Math.max(0, 1 - (wT - 6)));
      el.classList.toggle('words', wT > 3.1 && wT < 6.2);
      if (esc.lift) {
        this.builtMap.group.userData.setLiftDoors(wT > 6 ? 0 : smoothstep(Math.max(0, Math.min(1, (escT - 1.1) / 1.2))));
        if (escT > 2.5 && wT < 3) this.shake = Math.max(this.shake, 0.5);      // riding up
      }
      if (wT > 7) { this.escapeScene = null; me.deathTime = performance.now() - 2000; }
    }
    if (!me.alive && esc && esc.trap && escT < 6.5 + (esc.delay || 0)) {
      // the Courtyard: over the open trapdoor and down through it; looking down at first, then up at its square of dusk
      // light getting smaller above you
      const k = smoothstep(Math.min(1, escT / 0.35)), fall = Math.max(0, escT - 0.25);
      const dr = esc.door;
      x = esc.x + (dr.x - esc.x) * k * 0.85; z = esc.z + (dr.z - esc.z) * k * 0.85;
      y = esc.y + EYE - Math.min(28, 4.9 * fall * fall);
      yaw = esc.yaw;
      pitch = esc.pitch + (-1.1 - esc.pitch) * smoothstep(Math.min(1, escT / 0.45));
      pitch += (1.45 + 1.1) * smoothstep(Math.max(0, Math.min(1, (escT - 0.6) / 0.9)));
    } else if (!me.alive && esc && esc.hatch && escT < 6.5 + (esc.delay || 0)) {
      // the Poolrooms: the last rungs, up into the white square of light
      const k = smoothstep(Math.min(1, escT / 2.2)), h = this.world.def.pool.exit.hatch;
      x = esc.x; z = esc.z + (h.z - esc.z) * k * 0.6; y = esc.y + EYE + (h.y - 0.2 - esc.y - EYE) * k;      // (up to just under the light)
      yaw = esc.yaw; pitch = esc.pitch + (1.3 - esc.pitch) * smoothstep(Math.min(1, escT / 1.2));
    } else if (!me.alive && esc && escT < 6.5 + (esc.delay || 0)) {
      // you are in the doorway: step into it, turn round for one last look back at the Backrooms, then the white
      const s = smoothstep(Math.min(1, escT / 0.6)), tx = d0(esc).x, tz = d0(esc).z;
      x = esc.x + (tx - esc.x) * s; z = esc.z + (tz - esc.z) * s; y = (esc.y || 0) + EYE;
      const back = Math.atan2(-esc.door.nx, -esc.door.nz), k = smoothstep(Math.max(0, Math.min(1, (escT - 0.35) / 1.3)));
      let dy = back - esc.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      if (Math.abs(dy) < 0.4) dy += Math.PI * 2 * Math.sign(dy || 1);      // (always a real turn)
      yaw = esc.yaw + dy * k; pitch = esc.pitch * (1 - k) - 0.05 * k;
    } else if (!me.alive) {
      const since = (performance.now() - me.deathTime) / 1000;
      if (since > 2 && !me.spectate) this.cycleSpectate();
      const target = me.spectate && this.remotes.get(me.spectate);
      const body = this.ragdolls.chestOf(this.myId);
      if (target && target.alive && since > 2) {
        x = target.rp.x; y = target.rp.y + EYE; z = target.rp.z; yaw = target.rp.yaw; pitch = target.rp.pitch;
        // their spray: you see half of it, like they do (their own aim already moved against the rest)
        const sw = WEAPONS[target.sprayW];
        if (sw && sw.auto && target.sprayIdx > 0 && target.w === target.sprayW) {
          const [ry, rp] = patternAt(sw, target.sprayIdx);
          yaw -= ry * 0.5; pitch += rp * 0.5;
        }
        spec = target;
      } else if (body) {
        if (target && !target.alive) me.spectate = null;
        // watch your own body fall from a little way behind where you were looking
        const back = Math.min(2.6, 0.6 + since * 3);
        const fx = -Math.sin(me.yaw), fz = -Math.cos(me.yaw);
        const ox = body.x, oy = body.y + 0.4, oz = body.z;
        let dx = -fx, dy = 0.55, dz = -fz;
        const len = Math.hypot(dx, dy, dz);
        dx /= len; dy /= len; dz /= len;
        const tr = this.world.trace(ox, oy, oz, dx, dy, dz, back + 0.3);
        const d = Math.max(0.3, Math.min(back, tr.t - 0.3));
        x = ox + dx * d; y = oy + dy * d; z = oz + dz * d;
        yaw = Math.atan2(-(ox - x), -(oz - z));
        pitch = Math.atan2(oy - 0.3 - y, Math.hypot(ox - x, oz - z));
      } else {
        if (target && !target.alive) me.spectate = null;
        y = me.pos.y + 0.5 + Math.max(0, 1.1 - since * 1.5);
        pitch = me.pitch * 0.5 - Math.min(0.4, since * 0.3);
        yaw = me.yaw;
      }
    }
    if (this.gar) {
      // the ramps are small steps underfoot: the camera glides over them
      if (me.alive) { this.feetY = this.feetY == null || Math.abs(me.pos.y - this.feetY) > 0.6 ? me.pos.y : this.feetY + (me.pos.y - this.feetY) * Math.min(1, dt * 14); y = this.feetY + me.eyeOff; }
      else this.feetY = null;
      // taken over: you see it grab you and open up, you are pulled towards the dark inside it, then black
      // (shiftmodel.js TAKE), then the usual death view
      const eg = this.engulfMe;
      if (eg) {
        const T = (performance.now() - eg.t0) / 1000, mon = this.remotes.get('monster'), black = document.getElementById('br-black');
        black.classList.remove('hidden');
        black.style.opacity = String(T < 0.9 ? 0 : T < TAKE.swallow + 0.25 ? (T - 0.9) / (TAKE.swallow + 0.25 - 0.9) : T < TAKE.end + 0.3 ? 1 : Math.max(0, 1 - (T - TAKE.end - 0.3) / 0.5));
        if (T > TAKE.end + 0.8) { this.engulfMe = null; black.classList.add('hidden'); me.deathTime = performance.now() - 2000; }
        else if (mon && mon.model && mon.model.mouth) {
          const look = (T < TAKE.open ? mon.model.head : mon.model.mouth).getWorldPosition(new THREE.Vector3()), k = takePull(T);
          if (!eg.from) eg.from = { x: me.pos.x, y: me.pos.y + EYE, z: me.pos.z };
          x = eg.from.x + (look.x - eg.from.x) * k * 0.85; z = eg.from.z + (look.z - eg.from.z) * k * 0.85; y = eg.from.y + (look.y - eg.from.y) * k * 0.85 + (T < 0.5 ? 0.04 : 0);
          yaw = Math.atan2(-(look.x - x), -(look.z - z)); pitch = Math.atan2(look.y - y, Math.hypot(look.x - x, look.z - z) + 0.05); spec = null;
        }
      }
    }
    // the Courtyard: caught by the figure. You are lifted up in front of it, looking at its head; black as it pulls
    // (RIP), then the usual death view
    if (this.ripMe) {
      const T = (performance.now() - this.ripMe.t0) / 1000, mon = this.remotes.get('monster'), black = document.getElementById('br-black');
      const hp = this.ragdolls.partPos(this.myId, 'head');
      if (T > RIP.end || !hp) {
        this.ripMe = null; black.style.opacity = '0'; black.classList.add('hidden');
        this.ragdolls.showPart(this.myId, 'head', true); me.deathTime = performance.now() - 2000;
      } else {
        black.classList.remove('hidden');
        black.style.opacity = String(T < RIP.black ? 0 : T < RIP.end - 0.4 ? 1 : (RIP.end - T) / 0.4);
        if (T < RIP.black + 0.1) {
          this.ragdolls.showPart(this.myId, 'head', false);         // (your own hood would be in the way)
          const look = mon && mon.model && mon.model.head ? mon.model.head.getWorldPosition(new THREE.Vector3()) : null;
          x = hp.x; y = Math.max(0.3, hp.y + 0.05); z = hp.z;
          if (look) { yaw = Math.atan2(-(look.x - x), -(look.z - z)); pitch = Math.atan2(look.y + 0.12 - y, Math.hypot(look.x - x, look.z - z) + 0.05); }
          spec = null;
        }
      }
    }
    // Green Hills: hidden in a closet. You look out through the thin gap by its door (the rest is black: #gh-closet); you
    // can turn your head a little to peek
    if (this.gh && this.ghMine != null && me.alive && this.ghView) {
      const V = this.ghView, lim = 0.6;
      let dy = me.yaw - V.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      me.yaw = V.yaw + Math.max(-lim, Math.min(lim, dy)); me.pitch = Math.max(-0.45, Math.min(0.35, me.pitch));
      x = V.x; y = V.y + EYE - 0.05; z = V.z; yaw = me.yaw; pitch = me.pitch; spec = null;
    }
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      yaw += (Math.random() - 0.5) * 0.02 * this.shake;
      pitch += (Math.random() - 0.5) * 0.02 * this.shake;
    }
    // the Backrooms: a hand-held camera that never quite keeps still (more when running, or when it is near)
    let roll = 0;
    if (this.br) {
      const k = this.settings.camShake == null ? 0.5 : this.settings.camShake;
      if (k > 0) {
        const t = this.clock, run = Math.min(1, Math.hypot(me.vel.x, me.vel.z) / 6), dread = this.dread || 0;
        const a = k * (1 + run * 1.2 + dread * 2.2);
        const n = (f, p) => Math.sin(t * f + p) * 0.6 + Math.sin(t * f * 2.37 + p * 1.7) * 0.3 + Math.sin(t * f * 5.1 + p * 0.3) * 0.1;
        yaw += n(0.9, 1.3) * 0.006 * a;
        pitch += n(1.1, 4.2) * 0.005 * a + Math.abs(Math.sin(t * 9)) * 0.004 * run * k;
        roll = n(0.7, 2.6) * 0.008 * a;
        y += n(1.3, 0.4) * 0.006 * a;
        if (dread > 0.5) { yaw += (Math.random() - 0.5) * 0.004 * dread * k; pitch += (Math.random() - 0.5) * 0.004 * dread * k; }
      }
      // head bobbing: your head rises and falls with each step and sways a little from side to side
      // (Settings → General "Head bobbing in the Backrooms": 0 = off … 1 = strong)
      const hb = this.settings.headBob == null ? 0.5 : this.settings.headBob;
      const sp = Math.hypot(me.vel.x, me.vel.z);
      this.bobAmt = (this.bobAmt || 0) + ((me.alive && me.onGround ? Math.min(1, sp / 3) : 0) - (this.bobAmt || 0)) * Math.min(1, dt * 8);
      if (hb > 0 && this.bobAmt > 0.001 && me.alive) {
        this.bobPhase = (this.bobPhase || 0) + dt * sp * 2.2;
        const a = hb * this.bobAmt, s = Math.sin(this.bobPhase);
        y -= Math.abs(s) * 0.07 * a;
        x += Math.cos(yaw) * s * 0.018 * a; z -= Math.sin(yaw) * s * 0.018 * a;
        roll += s * 0.008 * a;
        pitch += (Math.abs(s) - 0.5) * 0.006 * a;
      }
    }
    if (this.water && me.alive && me.swim) {
      // afloat: the camera rides the water gently (and dips for a moment when you drop in)
      const t = this.clock, d = t - (me.dunk == null ? -9 : me.dunk);
      y += Math.sin(t * 1.7) * 0.028 + Math.sin(t * 2.9 + 1) * 0.011;
      roll += Math.sin(t * 0.85) * 0.006;
      if (d < 0.8) y -= 0.15 * Math.sin(d / 0.8 * Math.PI) * (1 - d / 0.8);
    }
    const sn = (this.fx && this.fx.camera(cam)) || (this.poolc && me.alive && this.poolc.rideCamera());
    if (sn) { x = sn.x; y = sn.y; z = sn.z; yaw = sn.yaw; pitch = sn.pitch; roll = sn.roll; spec = null; }
    // the Backrooms' low ceilings: the camera never pokes up through the ceiling over it (it did when you were lifted
    // up by the tall one, held up near the ceiling, or watched someone on the stairs). Not while a ceiling hole pulls
    // you up into it (that is the snatch: fx.mine). Levels 0 and 1 only (the Poolrooms' slides and hatch go through on purpose).
    if (this.br && !this.pool && !(this.fx && this.fx.mine)) {
      const ceil = this.world.ceilingAt(x, z, 0.12, y - 1);
      if (y > ceil - 0.15) y = ceil - 0.15;
    }
    if (spec && !itemDef(spec.w)) spec = null;
    this.specTarget = spec;
    cam.position.set(x, y, z);
    cam.rotation.set(pitch, yaw, roll);
    this.camYaw = yaw;
    sfx.setListener(x, y, z, yaw, pitch);
    this.indoorT = (this.indoorT || 0) - dt;
    if (this.indoorT <= 0) { this.indoorT = 0.3; sfx.setIndoor(this.roofOver(x, y, z) ? 1 : 0); }
    // whose gun is in front of the camera: ours, or the spectated player's (built from what the server tells us)
    let V = me;
    if (spec) {
      const sw = itemDef(spec.w);
      if (spec.vmW !== spec.w) { spec.vmW = spec.w; spec.drawUntil = this.clock + (sw.deploy || 0.5); }
      const rl = this.reloadOf(spec), rlLeft = !rl || rl.name === 'rack' ? 0 : Math.max(0.001, sw.reload * (1 - rl.k));
      const vel = spec.vel || { x: 0, y: 0, z: 0 };
      V = {
        id: spec.id, sk: spec.sk, gs: spec.gs, bot: spec.bot,
        alive: true, zoom: spec.zm || 0, weapon: spec.w, team: spec.team, yaw: spec.rp.yaw, pitch: spec.rp.pitch, vel,
        onGround: Math.abs(vel.y || 0) < 1.2, reloading: rlLeft, reloadEmpty: spec.rl === 2, deployUntil: spec.drawUntil || 0,
        inspectAt: rl && rl.name === 'rack' ? spec.rackAt : -1, show: 'rack',
        swingAt: spec.swingAt == null ? -10 : spec.swingAt, swingStab: !!spec.swingStab, swingDir: spec.swingDir || 1,
        recP: 0, recY: 0, lastFire: spec.lastShotAt == null ? -10 : spec.lastShotAt,
      };
    }
    this.view = V;
    const w = itemDef(V.weapon);
    const targetFov = V.alive && V.zoom && w.zoom ? w.zoom[V.zoom - 1] : (this.settings.fov || 75);
    if (Math.abs(cam.fov - targetFov) > 0.1) {
      cam.fov += (targetFov - cam.fov) * Math.min(1, dt * 18);
      cam.updateProjectionMatrix();
    }
    for (const b of this.billboards) b.quaternion.copy(cam.quaternion);
    if (this.mapGroup && this.mapGroup.userData.tick) this.mapGroup.userData.tick(this.clock);   // moving water

    // view-model: draw, reload, recoil, bob, landing dip
    const vTeam = V === me ? me.team : V.team;
    if (this.vmKeyOf(V, vTeam) !== this.vmKey) this.setViewModel(V.weapon, vTeam, V);
    const vm = this.viewModel;
    if (vm) {
      vm.visible = V.alive && !V.zoom;
      this.vmKick = Math.max(0, this.vmKick - dt * 9);
      // recoil springs back
      const R = this.vmRec || (this.vmRec = { z: 0, zv: 0, p: 0, pv: 0, r: 0, rv: 0 });
      for (const [x, v, k, c] of [['z', 'zv', 190, 17], ['p', 'pv', 150, 13], ['r', 'rv', 110, 11]]) {
        R[v] += (-k * R[x] - c * R[v]) * dt;
        R[x] += R[v] * dt;
      }
      // sway: the gun lags behind when you turn or look up and down
      let dYaw = V.yaw - (this.vmPrevYaw == null ? V.yaw : this.vmPrevYaw);
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      const dPitch = V.pitch - (this.vmPrevPitch == null ? V.pitch : this.vmPrevPitch);
      this.vmPrevYaw = V.yaw; this.vmPrevPitch = V.pitch;
      const SW = this.vmSway || (this.vmSway = { x: 0, y: 0 });
      const sk = Math.min(1, dt * 9), rate = dt > 0 ? 1 / dt : 0;
      SW.x += (Math.max(-0.07, Math.min(0.07, dYaw * rate * 0.012)) - SW.x) * sk;
      SW.y += (Math.max(-0.05, Math.min(0.05, dPitch * rate * 0.01)) - SW.y) * sk;
      this.vmLand = Math.max(0, this.vmLand - dt * 4);
      const hs = Math.hypot(V.vel.x, V.vel.z);
      const bobAmt = Math.min(1, hs / 5);
      const draw = Math.max(0, Math.min(1, (V.deployUntil - this.clock) / w.deploy));
      const drawK = draw;
      // pull-out (draw) and inspect poses for this weapon
      const dp = drawPose(w.type, drawK);
      // looking the gun over (a clip in vmclips.js): over once it has played, or as soon as you do something else
      const show = V.show || 'inspect';
      if (V.inspectAt >= 0 && (!V.alive || this.clock - V.inspectAt >= inspectLength(V.weapon, show))) V.inspectAt = -1;
      const looking = V.inspectAt >= 0 ? this.clock - V.inspectAt : -1;
      if (V === me && (this.inspectOn ?? -1) !== V.inspectAt) {
        if (this.inspectSfx) this.inspectSfx();
        this.inspectOn = V.inspectAt; this.inspectSfx = looking >= 0 ? sfx.inspectSequence(V.weapon, show) : null;
      }
      let P = dp;
      // swinging the spoon
      const sp = w.type === 'melee' ? swingPose(V.swingStab, this.clock - V.swingAt, V.swingDir) : null;
      if (sp) P = P.map((v, i) => v + sp[i]);
      // breathing while standing still
      this.vmBreathe = (this.vmBreathe ?? 1) + ((looking >= 0 ? 0 : 1) - (this.vmBreathe ?? 1)) * Math.min(1, dt * 4);
      const breathe = (1 - bobAmt) * this.vmBreathe;
      const t = this.clock;
      // where each kind of gun sits on screen: x, y, z, then the turn the arms are posed for (the elbows
      // are anchored to it). The gun itself is NOT turned: its barrel stays parallel to the view so it
      // points exactly at the crosshair, where the bullets go.
      const HOLD = { pistol: [0.088, -0.088, -0.28, 0.1], smg: [0.11, -0.11, -0.25, 0.15], shotgun: [0.13, -0.125, -0.25, 0.18], rifle: [0.14, -0.13, -0.26, 0.2], sniper: [0.14, -0.135, -0.25, 0.18], bomb: [0.0, -0.14, -0.3], melee: [0.115, -0.135, -0.3, 0.1] };
      const H = HOLD[(vm.userData.parts && vm.userData.parts.kind) || 'rifle'] || HOLD.rifle;
      // walking: a figure-8 bob; strafing tilts the gun; jumping lets it float
      const b = this.vmBob;
      const rx = Math.cos(V.yaw), rz = -Math.sin(V.yaw);
      const strafe = (V.vel.x * rx + V.vel.z * rz);
      const airY = V.onGround ? 0 : Math.max(-0.025, Math.min(0.025, -V.vel.y * 0.004));
      vm.position.set(
        H[0] + Math.sin(b) * 0.011 * bobAmt + P[0] + Math.sin(t * 1.1) * 0.003 * breathe + SW.x * 0.25,
        H[1] - Math.abs(Math.cos(b)) * 0.009 * bobAmt + P[1] - this.vmLand * 0.035 + Math.sin(t * 2.2) * 0.002 * breathe - SW.y * 0.2 + airY,
        H[2] + R.z + P[2],
      );
      // the camera shows half the recoil; the gun takes the other half so it keeps pointing where the
      // next bullet goes (converted between the two cameras' fields of view)
      const fovK = Math.tan(this.vmCamera.fov * Math.PI / 360) / Math.tan(this.camera.fov * Math.PI / 360);
      const aimP = Math.atan(Math.tan(V.recP * 0.5) * fovK), aimY = Math.atan(Math.tan(-V.recY * 0.5) * fovK);
      vm.rotation.set(R.p + aimP + P[3] + Math.sin(t * 1.1) * 0.003 * breathe - SW.y * 0.8,
        aimY + P[4] + Math.sin(t * 0.7) * 0.004 * breathe - SW.x * 1.1,
        R.r + P[5] + Math.sin(b) * 0.022 * bobAmt - strafe * 0.006);
      // hands and moving parts: holding, reloading, slides, bolts and pumps
      const am = V === me && WEAPONS[me.weapon] ? this.ammoOf(me.weapon) : null;
      const canRel = V !== me || !!am;
      const sinceShot = this.clock - V.lastFire;
      poseViewModel(vm, {
        reload: V.reloading > 0 && canRel && w.reloadType !== 'shell' ? 1 - V.reloading / w.reload : -1,
        shell: V.reloading > 0 && canRel && w.reloadType === 'shell' ? 1 - V.reloading / w.reload : -1,
        reloadEmpty: !!V.reloadEmpty,
        empty: !!am && am.mag === 0,
        fireT: sinceShot,
        hold: H,
        dt,
        cam: this.camera,     // (where the view is in the world: a hanging sling swings in world space)
        inspect: looking, show,
        bolt: w.bolt && sinceShot < w.interval ? sinceShot / w.interval : -1,
        pump: V.weapon === 'mag7' && sinceShot > 0.12 && sinceShot < 0.12 + w.interval * 0.7 ? (sinceShot - 0.12) / (w.interval * 0.7) : -1,
      });
    }
  }

  // ---------- HUD ----------
  updateHud(dt) {
    const me = this.me, hud = this.hud, w = itemDef(me.weapon);
    hud.tick(dt);
    const elapsed = (performance.now() - (this.timeLeftAt || performance.now())) / 1000;
    const tl = Math.max(0, this.timeLeft - (this.phase === 'end' || this.phase === 'over' ? 0 : elapsed));
    const planted = this.bomb.state === 'planted';
    if (this.br) hud.setTimer(this.timeLeft + (this.phase === 'br' ? elapsed : 0), false);
    else if (this.practice && !planted) hud.setTimer(0, false), document.getElementById('timer').textContent = '∞';
    else hud.setTimer(tl, planted);
    const alive = { atk: 0, def: 0 };
    for (const r of this.remotes.values()) if (r.alive && !r.dummy) alive[r.team]++;
    if (me.alive) alive[me.team]++;
    if (this.pool) {
      // the Poolrooms' four steps (owner's request: a list on the side like the other levels; short, no how-to)
      const dn = (this.poolc && this.poolc.done) || {};
      hud.setBackrooms([
        { text: 'Cross the channel', done: !!dn.bridge },
        { text: 'Heat the pool', done: !!dn.heat },
        { text: 'Drain the pool', done: !!dn.drain },
        { text: 'Get out', done: !!me.escaped },
      ]);
    }
    else if (this.gh) {
      // Green Hills: get across the hills to the door on the farthest one (stage 1: the place; more comes)
      const ex = this.world.exit, seen = !!ex && me.alive && Math.hypot(ex.x - me.pos.x, ex.z - me.pos.z) < 160;
      this.ghSeen = this.ghSeen || seen;
      hud.setBackrooms([
        { text: 'Cross the hills', done: !!this.ghSeen || !!me.escaped },
        { text: 'Go through the door on the farthest hill', done: !!me.escaped },
      ]);
    }
    else if (this.cy) {
      // the Courtyard's order (owner's design): find the keys (found = carried or in the trapdoor), take them all to the
      // trapdoor (one at a time), it opens, get out through it
      const C = this.cySt, found = C.keys.filter(k => k.state > 0).length;
      hud.setBackrooms([
        { text: `Find the keys (${C.n >= C.total ? C.total : found} of ${C.total})`, done: C.n >= C.total || found >= C.total },
        { text: 'Take the keys to the trapdoor', done: C.n >= C.total },
        { text: 'Open the trapdoor', done: C.open },
        { text: 'Get out', done: !!me.escaped },
      ]);
      hud.setCarry(me.alive && this.myKey() >= 0 ? 'key' : null);
    } else if (this.gar) {
      // Level 1's order: the fuses (found = carried or in the box), the power, the shutter, the lift
      const sh = (this.world.doors || []).find(d => d.lock === 'shutter'), found = this.garSt.fuses.filter(f => f.state > 0).length;
      hud.setBackrooms([
        { text: `Find the fuses (${this.garSt.power ? FUSES : found} of ${FUSES})`, done: this.garSt.power || found >= FUSES },
        { text: 'Switch the power on', done: this.garSt.power },
        { text: 'Wind the shutter up', done: !!(sh && sh.open) },
        { text: 'Get out', done: !!me.escaped },
      ]);
    } else if (this.br) {
      // the task list (owner's design: everything in one order); finished tasks are crossed out
      const gate = (l) => (this.world.doors || []).find(d => d.lock === l);
      const hv = gate('heavy'), kd = gate('red'), ex = gate('twin');
      const opened = (d) => !d || d.open;
      // (the pit hall has no door: it is ticked off once someone is across it, in the last section)
      hud.setBackrooms([
        { text: 'Open the heavy door', done: opened(hv) },
        { text: 'Find the key', done: this.keyTaken || opened(kd) },
        { text: 'Unlock the door', done: opened(kd) },
        { text: 'Cross the pit hall', done: this.brCrossed || opened(ex) },
        { text: 'Pull both levers together', done: opened(ex) },
        { text: 'Get out', done: !!me.escaped },
      ]);
    } else if (this.dm) {
      let best = null;
      for (const r of this.remotes.values()) if (!r.dummy && (!best || r.kills > best.kills)) best = r;
      hud.setDeathmatch(me.kills || 0, best ? best.kills : 0, best ? best.name : '', RULES.dm.killLimit);
    } else hud.setScore(this.score, this.round, alive, me.team, this.practice);
    // Level 1: how many of you there are (it counts as one of you: after a take-over the number stays the same),
    // and the fuse in your hand
    if (this.gar) {
      const ids = new Set();
      if (me.alive && !me.escaped) ids.add(this.myId);
      for (const r of this.remotes.values()) if (r.team !== 'monster' && !r.dummy && r.alive && !r.escaped) ids.add(r.id);
      const mon = this.remotes.get('monster'), I = mon && mon.alive && mon.ident;
      // (a made-up teammate only while you are on your own in here: it is about to become one of you)
      const alone = ![...this.remotes.values()].some(r => r.team !== 'monster' && !r.dummy);
      if (I && I !== '~' && (I[0] !== '~' || alone) && !(I === this.myId ? me.escaped : (this.remotes.get(I) || {}).escaped)) ids.add(I);
      hud.setMates(me.alive ? ids.size : null);
      hud.setCarry(me.alive && this.myFuse() >= 0 ? 'fuse' : null);
      this.drawRing();
    }
    const sp0 = this.specTarget;     // spectating: their health, armour and gun
    hud.setHealth(sp0 ? sp0.hp : me.alive ? me.hp : 0);
    hud.setArmor(sp0 ? sp0.armor : me.alive ? me.armor : 0, sp0 ? false : me.helmet);
    hud.setMoney(me.money, this.practice, this.dm);
    hud.kitIcon(me.alive && me.kit);
    const a = this.ammoOf(me.weapon);
    let mode = '';
    if (w.alt === 'burst') mode = me.burst ? 'burst' : 'semi';
    else if (w.silenced) mode = 'silenced';
    if (sp0) hud.setAmmo(sp0.w, null, null, false, '');
    else if (WEAPONS[me.weapon]) hud.setAmmo(me.weapon, a.mag, a.res, me.reloading > 0, mode);
    else hud.setAmmo(me.weapon, null, null, false, '');
    hud.bombIcon(me.alive && this.owns('c4'));
    const spec = this.specTarget;      // watching someone: their scope and their crosshair
    hud.scope(spec ? spec.zm > 0 : me.alive && me.zoom > 0);

    if (this.sprayWall) this.sprayWall.setGuide(!this.settings.practice || this.settings.practice.sprayGuide !== false);
    // crosshair gap from spread
    const fovR = this.camera.fov * Math.PI / 180;
    const gap = Math.tan(this.currentSpread()) / Math.tan(fovR / 2) * (window.innerHeight / 2);
    // follow recoil: the camera only shows half the recoil, so put the crosshair where the next bullet
    // really goes (the same direction fireOnce uses), projected onto the screen
    let rox = 0, roy = 0;
    const xc = this.settings.crosshair;
    if (xc && xc.recoil && me.alive && !me.zoom) {
      // the camera was just turned in updateCamera, but its matrices only refresh when the frame is
      // drawn: refresh them now, or the crosshair lags a frame behind the mouse and jitters when turning
      this.camera.updateMatrixWorld();
      const pitch = me.pitch + me.recP + me.hurtP, yaw = me.yaw - me.recY + me.hurtY;
      const p = TMP.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(50).add(this.camera.position).project(this.camera);
      if (p.z < 1) {
        rox = Math.max(-0.45, Math.min(0.45, p.x)) * window.innerWidth / 2;
        roy = -Math.max(-0.45, Math.min(0.45, p.y)) * window.innerHeight / 2;
      }
    }
    if (spec) {
      // their crosshair style; it opens up when they move or jump like theirs would (their exact spray isn't known here)
      const sw = WEAPONS[spec.w], sxc = spec.xh || DEFAULT_CROSSHAIR;
      let sprd = 0.01;
      if (sw) {
        const max = runSpeed(sw, false), thr = max * ACCURATE_SPEED, hs = spec.speed || 0;
        sprd = (sw.type === 'sniper' && spec.zm ? sw.scoped : sw.stand) + sw.move * Math.max(0, Math.min(1, (hs - thr) / (max - thr)))
          + (Math.abs((spec.vel && spec.vel.y) || 0) > 1.2 ? sw.air : 0);
      }
      const sgap = Math.tan(sprd) / Math.tan(fovR / 2) * (window.innerHeight / 2);
      // their "follow recoil": the crosshair goes where their next bullet goes in their spray (the camera shows half of it)
      let sox = 0, soy = 0;
      if (sxc.recoil && sw && sw.auto && !spec.zm && spec.sprayIdx > 0 && spec.sprayW === spec.w) {
        this.camera.updateMatrixWorld();
        const [ry, rp] = patternAt(sw, spec.sprayIdx), pitch = spec.rp.pitch + rp, yaw = spec.rp.yaw - ry;
        const p = TMP.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(50).add(this.camera.position).project(this.camera);
        if (p.z < 1) { sox = Math.max(-0.45, Math.min(0.45, p.x)) * window.innerWidth / 2; soy = -Math.max(-0.45, Math.min(0.45, p.y)) * window.innerHeight / 2; }
      }
      hud.crosshair(Math.max(0, Math.min(60, (sgap - 4) * 0.7)), !spec.zm, sxc, sox, soy);
    } else hud.crosshair(Math.max(0, Math.min(60, (gap - 4) * 0.7)), me.alive && !me.zoom, xc, rox, roy);

    // plant / defuse
    const use = this.eligibleUse();
    const pick = use ? null : this.pickTarget();
    const b = this.bomb;
    const total = b.state === 'planted' ? b.need : RULES.plantTime;
    if (b.user === this.myId && b.prog > 0) {
      hud.progress(b.state === 'planted' ? `Defusing${me.kit ? ' (kit)' : ''}…` : 'Planting…', b.prog / total);
    } else if (b.user && b.prog > 0 && b.user !== this.myId) {
      const who = this.playerById(b.user);
      if (who.team === me.team) hud.progress(`${who.name} is ${b.state === 'planted' ? 'defusing' : 'planting'}`, b.prog / total);
      else hud.progress(null);
    } else hud.progress(null);
    // Level 1: the shutter going up (someone else winding it: your own ring shows it)
    if (this.gar && !this.ring && this.garSt.crankBy !== this.myId && this.garSt.crank < 1 && this.garSt.crank > 0 && this.clock - (this.garSt.crankAt || -9) < 1.5) {
      const who = this.garSt.crankBy === this.myId ? null : this.playerById(this.garSt.crankBy);
      hud.progress(who ? `${who.name} is winding the shutter` : 'Winding the shutter…', this.garSt.crank);
    }
    const touch = this.settings.touch;
    const canBuy = this.canBuy();
    let hint = '';
    if (me.using) hint = '';
    else if (use === 'plant') hint = touch ? 'Hold [[hand]] to plant the bomb' : `Hold ${this.key('use')} to plant the bomb`;
    else if (use === 'defuse') {
      const left = tl;
      hint = (touch ? 'Hold [[hand]] to defuse' : `Hold ${this.key('use')} to defuse`) + (left < b.need ? ' — not enough time!' : '');
    } else if (use === 'look') hint = 'Look at the bomb to defuse it';
    else if (pick) {
      const cur = me.inv[WEAPONS[pick.w].slot];
      hint = `${touch ? 'Tap [[hand]]' : `Press ${this.key('use')}`} to ${cur ? `swap your ${itemName(cur)} for` : 'pick up'} the ${itemName(pick.w)}${pick.skin ? ` · ${skinTitle(pick.skin)}` : ''}`;
    } else if (me.alive && me.melee && me.weapon !== me.melee && this.clock < (this.spoonHintUntil || 0)) {
      const rm = reverseMap(this.settings.keys), code = Object.keys(rm).find(c => rm[c] === 'w3');
      hint = touch ? '[[spoon]] Tap [[swap]] for the spoon' : code ? `[[spoon]] Press ${keyLabel(code)} for the spoon` : '[[spoon]] Scroll the mouse wheel for the spoon';
    } else if (me.alive && this.phase === 'freeze') hint = touch ? 'Tap [[cart]] to buy' : `Press ${this.key('buy')} to buy`;
    else if (me.alive && this.dm && this.clock - (this.spawnedAt || 0) < 3) hint = touch ? 'Tap [[cart]] to change guns' : `Press ${this.key('buy')} to change guns`;
    // the Minigames: tell the host my game is ready (once I have left the first "Play" menu, or after 8 s anyway)
    if (this.mg && this.mgReadyAt === -1 && this.loadedAt) this.mgReadyAt = performance.now();      // (from when the loading screen went: main.js onLoaded)
    if (this.mg && this.mgReadyAt > 0 && (!this.paused || performance.now() - this.mgReadyAt > 8000)) { this.mgReadyAt = 0; this.transport.send({ t: 'mgReady' }); }
    if (this.mg) {
      // the Minigames: what E / the hand button and fire / the aim button do right now
      const u = me.alive && this.mgc ? this.mgc.useTarget() : null, press = touch ? 'Tap [[hand]]' : `Press ${this.key('use')}`;
      hint = !me.alive || !this.mgc ? ''
        : this.mgc.holdHint() ? this.mgc.holdHint()
        : u && u.kind === 'catch' ? `${press} to catch it!`
        : this.mgc.s && this.mgc.s.g === 'volley' ? ''
        : this.mgc.canThrow() ? (touch ? 'Tap [[aim]] to throw it' : 'Click to throw it')
        : u && u.kind === 'ring' ? `${press} to pick it up` : '';
    } else if (this.pool) {
      // (only how to move, for the first few seconds; never what to do)
      const u = me.alive && this.poolc ? this.poolc.useTarget() : null, hold = touch ? 'Hold [[hand]]' : `Hold ${this.key('use')}`, press = touch ? 'Tap [[hand]]' : `Press ${this.key('use')}`;
      hint = !me.alive ? (me.escaped && !this.escapeScene ? 'You got out. Watching the others…' : '')
        : this.poolc && this.poolc.holding() ? (touch ? 'Tap [[aim]] to throw it' : 'Click to throw it')
        : u && u.kind === 'valve' ? (this.poolc.turning ? '' : `${hold} to turn the wheel`)
        : u && u.kind === 'drain' ? (this.poolc.turning ? '' : `${hold} to turn the wheel`)
        : u && u.kind === 'ring' ? `${press} to pick it up`
        : this.clock < (this.brHintUntil || 0) ? (touch ? 'Hold [[run]] to sprint · tap [[jump]] to jump' : `Hold ${this.key('walk')} to sprint · ${this.key('jump')} to jump`) : '';
    } else if (this.br) {
      hint = '';
      const u = this.useTarget(), door = u && u.kind === 'door' ? this.world.doors[u.i] : null, press = touch ? 'Tap [[hand]]' : `Press ${this.key('use')}`;
      // (alone in there, the two-player parts work for one: the host's brSolo)
      const alone = (me.alive && !me.escaped ? 1 : 0) + [...this.remotes.values()].filter(r => r.team !== 'monster' && r.alive && !r.escaped).length < 2;
      if (this.ring) hint = touch ? 'Tap [[hand]] as the mark crosses the bright part' : `Press ${this.key('use')} or click as the mark crosses the bright part`;
      else if (this.arrive) hint = this.arrive.t > 2 ? (touch ? 'Tap to skip' : 'Press any key to skip') : '';
      else if (this.gh && door && door.role === 'exit') hint = door.open ? 'Go through the door' : `${press} to open the door`;
      else if (this.gh && this.ghMine != null) hint = `Hidden in the closet · ${press} to come out`;
      else if (this.gh && u && u.kind === 'cartOut') {
        // (the driver: how to drive; with the tank empty it only says so)
        const f = this.carts.fuel(), out = `${press} to get out`;
        hint = this.carts.mine.seat !== 0 ? out : f <= 0 ? `Out of fuel · ${out}`
          : touch ? `Left stick to drive and steer · ${out}` : `${this.key('moveF')} / ${this.key('moveB')} to drive · ${this.key('moveL')} / ${this.key('moveR')} to steer · ${out}`;
      }
      else if (this.gh && u && u.kind === 'cart') hint = this.carts.full(u.i) ? 'The golf cart is full' : `${press} to get in the golf cart`;
      else if (this.gh && u && u.kind === 'closet') hint = this.ghHides.has(u.i) ? 'Someone is hiding in there' : `${press} to hide in the closet`;
      else if (this.gh && door && door.role === 'front') {
        // (from inside: lock it; from outside a locked one won't open)
        const inside = this.lockTarget() === u.i, lk = touch ? 'tap [[lock]]' : this.key('reload');
        hint = door.locked ? (inside ? `Locked · ${press} to open it · ${lk} to unlock it` : 'Locked from inside')
          : `${press} to ${door.open ? 'shut' : 'open'} the door${inside ? ` · ${lk} to lock it` : ''}`;
      }
      else if (u && u.kind === 'ckey') hint = `${press} to take the key`;
      else if (u && u.kind === 'trap') hint = this.myKey() >= 0 ? `${press} to put the key in` : `Keys: ${this.cySt.n} of ${this.cySt.total}`;
      else if (u && u.kind === 'fuse') hint = `${press} to take the fuse`;
      else if (u && u.kind === 'box') hint = this.myFuse() >= 0 ? `${press} to put in the fuse` : `${press} to put in a fuse`;
      else if (u && u.kind === 'crank') hint = !this.garSt.power ? "The crank's brake is on: it needs the power" : `${press} to turn the crank (it will hear it)`;
      else if (this.boostMe) hint = this.boostMe.climber ? 'Up on their shoulders… reaching for the key' : 'Holding them up…';
      else if (u && u.kind === 'key') hint = alone ? `The key is up on that shelf. ${press} to jump for it` : `The key is up on that shelf. ${press} to climb on a teammate's shoulders (they stand here too)`;
      else if (u && u.kind === 'switch') hint = alone ? `${press} to pull the lever (then the other one)` : `${press} to pull the lever (both levers at the same moment)`;
      else if (door && door.lock && !door.open) hint = door.lock === 'red' ? (me.key ? `${press} to unlock the door` : 'Locked. Its key is on a high shelf somewhere on this side')
        : door.lock === 'heavy' ? (alone ? `${press} to force the heavy door` : `Too heavy for one: two of you ${touch ? 'tap [[hand]]' : `press ${this.key('use')}`} at the same moment`) : 'The exit room is shut. Both levers in the lever room open it';
      else if (door && !door.lock) hint = `${press} to ${door.open ? 'shut' : 'open'} the door`;
      else if (me.alive && me.key && (this.world.doors || []).some(d => d.lock === 'red' && !d.open)) hint = 'You have the key: find the locked door';
      else if (me.alive && this.gar && this.liftOpen() && Math.abs(me.pos.y - this.world.def.gar.lift.y) < 1 && Math.hypot(me.pos.x - 3.5, me.pos.z - 7.5) < 7) hint = 'The lift! Get in';
      else if (me.alive && this.gh && this.ghc && this.ghc.k < 0.05 && !me.light && this.ghMine == null) hint = touch ? 'Pitch black: tap [[light]] for your flashlight' : `Pitch black: press ${this.key('inspect')} for your flashlight`;
      else if (!me.alive && this.gh && !me.escaped && this.clock - (this.boomAt ?? -99) < 8 && !(this.ghc && this.ghc.darkPh())) hint = 'Back on your feet in a moment';
      else if (!me.alive && this.gh && !me.escaped) hint = "They got you. You'll be back in the morning";
      else if (me.alive && this.gh && this.clock < (this.brHintUntil || 0)) hint = touch ? 'Hold [[run]] to sprint' : `Hold ${this.key('walk')} to sprint`;
      else if (me.alive && this.gh) hint = '';
      else if (me.alive && this.clock < (this.brHintUntil || 0)) hint = touch ? 'Hold [[run]] to sprint, but it hears you' : `Hold ${this.key('walk')} to sprint, but it hears you`;
      else if (me.alive && this.gar) hint = '';
      else if (me.alive && this.clock < (this.brHintUntil || 0) + 9) hint = touch ? 'Tap [[note]] to leave a note for the others' : `Press ${this.key('note')} to leave a note for the others`;
      else if (me.alive && this.clock < (this.brHintUntil || 0) + 16 && this.fx && this.fx.dim < 0.3) hint = touch ? 'Dark in here: tap [[light]] for your flashlight' : `Dark in here: press ${this.key('inspect')} for your flashlight`;
      else if (me.alive && this.world.exit && Math.hypot(this.world.exit.x - me.pos.x, this.world.exit.z - me.pos.z) < 6 && (me.pos.x - this.world.exit.x) * this.world.exit.nx + (me.pos.z - this.world.exit.z) * this.world.exit.nz > 0) hint = 'The exit! Go through the door';
      else if (!me.alive && me.escaped && !this.escapeScene) hint = 'You got out. Watching the others…';
    }
    hud.hint(hint);
    const useBtn = document.getElementById('btn-use');
    useBtn.classList.toggle('hidden', use !== 'plant' && use !== 'defuse' && !pick);
    useBtn.classList.toggle('pick', !!pick && use !== 'plant' && use !== 'defuse');
    if (this.br) useBtn.classList.toggle('hidden', !this.useTarget() || !!this.ring);
    if (this.mg) { const u = this.mgc && this.mgc.useTarget(); useBtn.classList.toggle('hidden', !u); useBtn.classList.toggle('pick', !!u && u.kind === 'ring'); }
    const altBtn = document.getElementById('btn-alt');
    altBtn.classList.toggle('hidden', !w.alt);
    const altLabel = w.alt === 'scope' ? 'scope' : w.alt === 'stab' ? 'spoon' : 'burst';
    if (altBtn.dataset.icon !== altLabel) { altBtn.dataset.icon = altLabel; altBtn.innerHTML = icon(altLabel); }
    document.getElementById('btn-swap').classList.toggle('hidden', !(me.inv.primary && me.inv.secondary) && !this.owns('c4') && !me.melee);
    const lightBtn = document.getElementById('btn-light');
    lightBtn.classList.toggle('hidden', (!this.night && !this.br) || this.pool);
    document.getElementById('btn-note').classList.toggle('hidden', !this.br || !me.alive);
    if (this.gh) {
      // (Green Hills: lock / unlock the front door you are at, from inside)
      const lb = document.getElementById('btn-lock'), li = me.alive ? this.lockTarget() : -1, on = li >= 0 && this.world.doors[li].locked;
      lb.classList.toggle('hidden', li < 0);
      // (in a golf cart: how much fuel is left)
      hud.setFuel(me.alive && this.carts && this.carts.mine ? this.carts.fuel() / CART.fuel : null);
      if (li >= 0 && lb.dataset.icon !== (on ? 'unlock' : 'lock')) { lb.dataset.icon = on ? 'unlock' : 'lock'; lb.innerHTML = icon(on ? 'unlock' : 'lock'); lb.setAttribute('aria-label', on ? 'Unlock the door' : 'Lock the door'); }
    }
    document.getElementById('btn-map').classList.toggle('hidden', !this.br || this.gar || this.pool || this.cy || this.gh || !me.alive);
    document.getElementById('btn-map').classList.toggle('on', !!(this.fx && this.fx.mapOpen));
    lightBtn.classList.toggle('on', !!me.light);
    document.getElementById('btn-drop').classList.toggle('hidden', !me.alive || this.dm || me.weapon === me.melee || (!!WEAPONS[me.weapon] && !(me.inv.primary && me.inv.secondary)));
    hud.buyButton(canBuy && !touch && !this.buyOpen && !this.dm);
    document.getElementById('btn-buy').classList.toggle('hidden', !canBuy);
    this.buyMenu.update({
      open: this.buyOpen, money: me.money, team: me.team, inv: me.inv, armor: me.armor, helmet: me.helmet, kit: me.kit,
      canBuy, timeLeft: Math.max(0, RULES.buyTime - this.roundElapsed), practice: this.practice, dm: this.dm, refunds: me.refunds,
    });

    if (!me.alive) {
      const target = me.spectate && this.remotes.get(me.spectate);
      const since = (performance.now() - me.deathTime) / 1000;
      let text = me.killedBy ? `Killed by ${me.killedBy}` : 'You are dead';
      const watching = !!(target && target.alive && since > 2 && !this.escapeScene && !this.engulfMe);
      if (watching) text = touch ? 'Tap the arrows to watch someone else' : 'Click / right-click to watch someone else';
      if ((this.practice || this.dm) && !this.br) text = me.killedBy ? `Killed by ${me.killedBy} — respawning…` : 'Respawning…';
      if (this.mg) text = watching ? text : me.killedBy === 'pop' ? 'Popped! You are out this round' : me.killedBy ? 'You are out this round' : 'You play from the next round';
      if (this.br && this.escapeScene) text = null;     // (the ending scene says it)
      else if (this.br && !(target && since > 2)) text = me.escaped ? 'You escaped!' : me.killedBy === 'It' ? 'It caught you' : me.killedBy === 'the fall' ? 'You fell into the dark' : 'You are out';
      hud.death(text);
      // the ◀ name ▶ bar (practice ranges and deathmatch respawn you in a moment: no bar there)
      const bar = document.getElementById('spec-bar'), showBar = watching && (this.br || (!this.practice && !this.dm));
      bar.classList.toggle('hidden', !showBar);
      if (showBar) {
        const nm = document.getElementById('spec-name'), many = this.spectatable().length > 1;
        if (nm.textContent !== target.name) nm.textContent = target.name;
        document.getElementById('spec-prev').classList.toggle('hidden', !many);
        document.getElementById('spec-next').classList.toggle('hidden', !many);
      }
    } else { hud.death(null); document.getElementById('spec-bar').classList.add('hidden'); }

    // scoreboard
    // (Level 1: whoever it looks like shows as alive, and nobody's catches are counted: the list gives nothing away)
    const fake = this.gar ? (this.remotes.get('monster') || {}).ident : null, kd = (n) => (this.gar ? '' : n);
    const list = [{ id: this.myId, name: this.settings.name, team: me.team, kills: kd(me.kills || 0), deaths: kd(me.deaths || 0), alive: me.alive || (fake === this.myId && !me.escaped), me: true, ping: this.myId === 'host' ? 'host' : me.ping, money: me.money }];
    for (const r of this.remotes.values()) {
      if (r.team === 'monster') continue;
      list.push({ name: r.name, team: r.team, kills: kd(r.kills), deaths: kd(r.deaths), alive: r.alive || (fake === r.id && !r.escaped), dummy: r.dummy, ping: r.bot ? 'bot' : r.id === 'host' ? 'host' : r.ping, money: r.money });
    }
    hud.scoreboard(this.input.scoreHeld && !this.mg, list, this.score, me.team, this.dm || this.br);      // (the Minigames show their own standings: mgplay.js)

    // radar
    this.radarTimer = (this.radarTimer || 0) - dt;
    if (this.radarTimer <= 0) {
      this.radarTimer = 0.1;
      const mates = [...this.remotes.values()].filter(r => r.alive && this.isMate(r) && r.buf.length)
        .map(r => ({ x: r.rp.x, z: r.rp.z, color: TEAM_COLORS[r.team].css }));
      let bomb = null;
      if (b.state === 'planted') bomb = { x: b.x, z: b.z, planted: true };
      else if (me.team === 'atk' && b.state === 'dropped') bomb = { x: b.x, z: b.z };
      else if (me.team === 'atk' && b.state === 'carried' && b.carrier !== this.myId) {
        const c = this.remotes.get(b.carrier);
        if (c) bomb = { x: c.rp.x, z: c.rp.z };
      }
      hud.drawRadar({ x: this.camera.position.x, z: this.camera.position.z, yaw: this.camYaw }, mates, bomb);
    }
  }

  updateBomb(dt) {
    const b = this.bomb, m = this.bombModel;
    // keypad beeps while someone plants, tool clicks while someone defuses
    if (b.user && b.prog > 0) {
      this.useTick = (this.useTick || 0) - dt;
      if (this.useTick <= 0) {
        const planting = b.state !== 'planted';
        this.useTick = planting ? 0.38 : 0.55;
        const u = b.user === this.myId ? this.me.pos : (this.remotes.get(b.user) || {}).rp;
        if (u) (planting ? sfx.playKeypad : sfx.playDefuseTick)({ x: u.x, y: u.y + 0.6, z: u.z });
      }
    } else this.useTick = 0;
    const visible = b.state === 'planted' || b.state === 'dropped';
    m.visible = visible;
    if (b.state === 'planted' && !this.blast) this.prepareBlast();   // joined after the plant
    if (b.state !== 'planted' && this.blast && this.blast.mode === 0) this.clearBlast();
    if (!visible) return;
    m.position.set(b.x, b.y, b.z);
    if (this.bombThrow && b.state === 'dropped') {
      const { from, to, t } = this.bombThrow;
      m.position.set(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t + Math.sin(Math.PI * t) * 0.4, from[2] + (to[2] - from[2]) * t);
    }
    if (b.state === 'planted') {
      // beeps speed up as the timer runs down
      const tl = Math.max(0, this.timeLeft - (performance.now() - (this.timeLeftAt || 0)) / 1000);
      const interval = Math.max(0.12, Math.min(1, tl / RULES.bombTime));
      this.beepTimer -= dt;
      m.userData.light.visible = this.beepTimer > interval * 0.6;
      if (this.beepTimer <= 0) {
        this.beepTimer = interval;
        const d = Math.hypot(b.x - this.me.pos.x, b.z - this.me.pos.z);
        sfx.playBeep({ x: b.x, y: b.y + 0.2, z: b.z });
      }
    } else m.userData.light.visible = false;
  }

  sendState(dt) {
    this.sendTimer -= dt;
    if (this.sendTimer > 0) return;
    this.sendTimer = 0.05;
    const me = this.me;
    // our crosshair style, so people spectating us see it (sent again whenever it's changed in Settings)
    this.xhTimer = (this.xhTimer || 0) - 0.05;
    if (this.xhTimer <= 0) {
      this.xhTimer = 1;
      const code = crosshairCode(this.settings.crosshair);
      if (code !== this.sentXh) { this.sentXh = code; this.transport.send({ t: 'xh', c: code }); }
      // our gun-skin ticket (others look up what we have equipped with it, in the database)
      const sk = skinTicket();
      if (sk !== (this.sentSk || null)) { this.sentSk = sk; this.transport.send({ t: 'sk', k: sk }); }
      this.askSkins();     // (others' changes show within a minute)
      const mc = this.settings.mapColor | 0;
      if (mc !== this.sentMc) { this.sentMc = mc; this.transport.send({ t: 'mcol', c: mc }); }
    }
    if (!me.alive) return;
    const r = v => Math.round(v * 100) / 100;
    this.transport.send({
      t: 'st', rd: this.round, x: r(me.pos.x), y: r(me.pos.y), z: r(me.pos.z),
      yaw: r(me.yaw), pitch: r(me.pitch), w: me.weapon, u: me.using ? 1 : 0, zm: me.zoom | 0, rl: me.reloading > 0 ? (me.reloadEmpty ? 2 : 1) : 0,
      am: [me.inv.primary, me.inv.secondary].flatMap(id => { const a = this.ammoOf(id); return id ? [a.mag, a.res] : [0, 0]; }),
    });
  }

  loop(now) {
    if (!this.running) return;
    requestAnimationFrame(this.loop);
    // FPS cap: skip frames that come too soon
    if (this.gfx.fpsCap && now - this.last < 1000 / this.gfx.fpsCap - 1.5) return;
    // (never below 0: a frame's timestamp can come before the moment the game finished loading, which used to
    // wind the game clock back by seconds and freeze anything timed by it, like the monsters' jerky steps)
    const dt = Math.max(0, Math.min(0.05, (now - this.last) / 1000));
    this.last = now;
    this.clock += dt;
    // the screen changed size without telling us (phones): catch up
    this.sizeCheck = (this.sizeCheck || 0) - dt;
    if (this.sizeCheck <= 0) { this.sizeCheck = 0.3; if (window.innerWidth !== this.viewW || window.innerHeight !== this.viewH) this.onResize(); }
    if (this.paused) { this.input.takeLook(); }
    else this.updateLocal(dt);
    this.sendState(dt);
    if (this.carts) this.carts.update(dt);
    this.updateRemotes(dt);
    this.updateXray();
    if (this.fx) this.fx.update(dt);
    if (this.poolc) this.poolc.update(dt);
    if (this.mgc) this.mgc.update(dt);
    this.ripStep(dt);
    this.ragdolls.update(dt);
    this.updateDrops(dt);
    this.updateBomb(dt);
    this.updateEffects(dt);
    this.updateCamera(dt);
    this.updateFlashlights();
    if (this.builtMap && this.builtMap.group.userData.switchTick) this.builtMap.group.userData.switchTick(this.clock);
    // the Courtyard: the trapdoor swinging up once its bolts have gone back (trapOpen's sound: bolts, then the creak)
    if (this.cy && this.trapAnim != null) {
      const k = smoothstep(Math.max(0, Math.min(1, (this.clock - this.trapAnim - 0.9) / 1.3)));
      this.builtMap.group.userData.setTrap(k);
      if (k >= 1) this.trapAnim = null;
    }
    this.updateHud(dt);
    if (this.warm && this.warm(this.paused ? 10 : Math.max(2, Math.min(8, dt * 120)))) this.warm = null;
    if (this.ghc) { this.ghc.update(dt); this.monsterDist = Math.min(this.monsterDist ?? Infinity, this.ghc.near ?? Infinity); }
    if (this.mapUpdate) {
      const d = this.monsterDist ?? Infinity;
      this.monsterDist = Infinity;
      this.dread = Math.max(0, Math.min(1, (16 - d) / 12));
      this.mapUpdate(dt, this.dread, this.camera.position, this.camera);
    }
    // the sky follows the camera (so a short view distance never cuts it off)
    const skyK = (this.camera.far * 0.9) / 500;
    for (const s of this.sky) { s.position.copy(this.camera.position); s.scale.setScalar(skyK); }
    // the Poolrooms (and the Minigames' hall): the water's mirror picture and people's shadows are drawn first
    if (this.water) {
      const ud = this.builtMap.group.userData, me = this.me, blobs = [];
      if (me.alive && !me.swim && !me.ladder) blobs.push({ x: me.pos.x, y: me.pos.y, z: me.pos.z });
      for (const r of this.remotes.values()) if (r.alive && r.model && r.model.root.visible && !(this.world.waterAt(r.rp.x, r.rp.z) > r.rp.y + 0.9)) blobs.push({ x: r.rp.x, y: r.rp.y, z: r.rp.z });
      ud.setBlobs(blobs);
      // my own shadow in the sun: a simple shape only the shadow picture sees
      if (!this.shadowMe) { this.shadowMe = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 1.2, 3, 8), new THREE.MeshBasicMaterial()); this.shadowMe.layers.set(ud.castLayer); this.scene.add(this.shadowMe); }
      this.shadowMe.visible = me.alive; this.shadowMe.position.set(me.pos.x, me.pos.y + 0.86, me.pos.z);
      ud.preRender(this.renderer, this.scene, this.camera);
    }
    if (this.post) this.post.render(this.scene, this.camera);
    else {
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
    }
    // no gun in your hands in the Backrooms (in the Poolrooms: your arms while you swim or climb)
    if (this.water && this.poolHands) {
      const me = this.me;
      const k = Math.tan(this.vmCamera.fov * Math.PI / 360) / Math.tan(this.camera.fov * Math.PI / 360);      // (so a hand on a rail lines up with the rail)
      this.poolHands.update(dt, { swim: me.alive && me.swim, speed: Math.hypot(me.vel.x, me.vel.z), climb: me.alive && me.ladder ? { eyeY: this.camera.position.y, L: me.ladder, camera: this.camera, k } : null, ledge: me.alive && me.edgeClimb ? { c: me.edgeClimb, camera: this.camera, k } : null });
      if (this.poolHands.root.visible) {
        if (this.viewModel) this.viewModel.visible = false;
        this.renderer.clearDepth();
        this.renderer.render(this.vmScene, this.vmCamera);
      }
      return;
    }
    // (Level 1: the fuse in your hand; the Minigames: empty hands)
    if (this.br || this.mg) {
      if (this.carryVM) { this.updateCarry(dt); if (this.carryVM.visible) { if (this.viewModel) this.viewModel.visible = false; this.renderer.clearDepth(); this.renderer.render(this.vmScene, this.vmCamera); } }
      return;
    }
    this.renderer.clearDepth();
    this.renderer.render(this.vmScene, this.vmCamera);
  }
}
